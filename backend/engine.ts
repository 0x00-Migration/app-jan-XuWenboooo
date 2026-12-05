import { closeSync, existsSync, openSync } from 'node:fs';
import { mkdtemp, open, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AppError, type Message, type Settings } from './domain';
import { openProcess } from './process-session.mjs';
import { NativeCore } from './native-core';

const qwenFile = 'qwen2.5-0.5b-instruct-q4_k_m.gguf';
const processArgs = (file: string, id: string, socket: string, keyFile: string) => [
  '--host', socket, '--model', file, '--alias', id,
  '--ctx-size', '4096', '--parallel', '1', '--threads', String(Math.min(4, availableParallelism())),
  '--n-gpu-layers', '0', '--no-webui', '--api-key-file', keyFile, '--slots',
];

export type Log = (event: string, fields?: Record<string, unknown>) => void;
export interface Model {
  id: string;
  name: string;
  filename: string;
  size: number;
  description: string;
  capabilities: string[];
  path: string;
  source: 'bundled';
}
interface EngineProcess {
  child: ReturnType<typeof openProcess>;
  modelId: string;
  socket: string;
  key: string;
  finished: Promise<void>;
}

export async function bundledModels(directory: string, core: NativeCore, log: Log) {
  const modelDir = join(directory, 'models');
  const entries = await readdir(modelDir, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const models: Model[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !/^[a-z0-9._-]+\.gguf$/i.test(entry.name)) continue;
    const file = await open(join(modelDir, entry.name), 'r');
    try {
      const header = Buffer.alloc(4);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      if (bytesRead !== 4 || header.toString('ascii') !== 'GGUF') continue;
      const { size, architecture, tensorCount, version } = core.modelInfo(join(modelDir, entry.name));
      log('jan_core_model_discovered', { filename: entry.name, architecture, tensorCount, version });
      models.push({
        id: entry.name === qwenFile ? 'qwen-offline' : entry.name.slice(0, -5),
        name: entry.name === qwenFile ? 'Qwen2.5-0.5B-Instruct Q4_K_M' : entry.name.slice(0, -5),
        filename: entry.name, size,
        description: entry.name === qwenFile ? 'Bundled Qwen instruction model · GGUF Q4_K_M · CPU' : 'Bundled GGUF model',
        capabilities: ['completion'], path: `models/${entry.name}`, source: 'bundled',
      });
    } finally { await file.close(); }
  }
  return models;
}

async function memory(pid: number) {
  if (process.platform !== 'linux') return {};
  try {
    const fields = await Bun.file(`/proc/${pid}/status`).text();
    return { peakRssKiB: Number(/^VmHWM:\s+(\d+)/m.exec(fields)?.[1]) || undefined };
  } catch { return {}; }
}

export class Engine {
  #process?: EngineProcess;
  #start?: Promise<void>;
  #loadingId?: string;
  #error?: string;
  #closed = false;
  #hostEnding = false;

  constructor(readonly directory: string, readonly data: string, readonly log: Log) {}

  state() {
    if (this.#loadingId) return { state: 'loading' as const, modelId: this.#loadingId };
    if (this.#process) return { state: 'ready' as const, modelId: this.#process.modelId };
    if (this.#error) return { state: 'error' as const, error: this.#error };
    return { state: 'idle' as const };
  }

  async load(model: Model) {
    if (this.#closed) throw new AppError('Jan is shutting down.', 503);
    if (this.#loadingId) {
      if (this.#loadingId !== model.id) throw new AppError('A different model is loading.', 409);
      return this.#start;
    }
    if (this.#process?.modelId === model.id && !this.#process.child.status()) return;
    this.#loadingId = model.id;
    this.#error = undefined;
    this.#start = this.#launch(model).catch(error => {
      this.#error = 'The local model could not be loaded. See the Jan runtime log.';
      this.log('model_error', { modelId: model.id, message: String(error) });
      throw new AppError(this.#error, 503);
    }).finally(() => {
      this.#start = undefined;
      this.#loadingId = undefined;
    });
    return this.#start;
  }

  async #launch(model: Model) {
    const previous = this.#process;
    this.#process = undefined;
    if (previous) {
      await previous.child.stop({ graceMs: 1800 });
      await previous.finished;
    }
    if (this.#closed) throw new Error('Service terminated');

    if (process.platform !== 'linux' || process.arch !== 'x64') {
      throw new Error('The bundled llama-server requires Linux x86-64.');
    }
    const binary = resolve(this.directory, 'bin', 'llama-server');
    const lib = join(this.directory, 'lib');
    const hasBundledLib = existsSync(lib);
    const nixLib = '/run/current-system/sw/share/nix-ld/lib';
    const nixLoader = join(nixLib, 'ld.so');
    // The stock Nix guest exposes its loader under /run/current-system inside the app.
    const useNixLoader = !existsSync('/lib64/ld-linux-x86-64.so.2') && existsSync(nixLoader);
    const file = join(this.directory, 'models', model.filename);
    const started = performance.now();
    const key = crypto.randomUUID() + crypto.randomUUID();
    const socketRoot = Buffer.byteLength(this.data) <= 80 ? this.data : tmpdir();
    const runtime = await mkdtemp(join(socketRoot, 'engine-'));
    const socket = join(runtime, 's.sock');
    const keyFile = join(runtime, 'key');
    const clean = () => rm(runtime, { recursive: true, force: true }).catch(error => {
      this.log('socket_cleanup_error', { code: error.code });
    });
    let child: ReturnType<typeof openProcess> | undefined;
    let adopted = false;
    try {
      if (Buffer.byteLength(socket) >= 104) throw new Error('The private native socket path is too long.');
      await writeFile(keyFile, key + '\n', { mode: 0o600, flag: 'wx' });
      const nativeLog = openSync(join(this.data, 'llama-server.log'), 'a', 0o600);
      try {
        const args = processArgs(file, model.id, socket, keyFile);
        const prefix = useNixLoader ? ['--library-path', hasBundledLib ? `${lib}:${nixLib}` : nixLib, binary] : [];
        child = openProcess(useNixLoader ? nixLoader : binary, [...prefix, ...args], {
          logFd: nativeLog,
          cwd: this.directory,
          env: {
            LANG: 'C.UTF-8', PATH: process.env.PATH ?? '/usr/bin:/bin',
            ...(!useNixLoader && hasBundledLib ? { LD_LIBRARY_PATH: lib } : {}),
          },
        });
      } finally { closeSync(nativeLog); }
      const connection = { socket, key };
      this.log('model_starting', { modelId: model.id, pid: child.pid, transport: 'unix', modelBytes: model.size,
        context: 4096, loader: useNixLoader ? nixLoader : 'system ELF interpreter' });
      while (performance.now() - started < 120_000 && !child.status() && !this.#closed) {
        const health = await this.#request(connection, '/health', { signal: AbortSignal.timeout(1000) }).catch(() => null);
        if (health?.ok && (await health.json().catch(() => null))?.status === 'ok') {
          const result = await this.#request(connection, '/v1/models', { signal: AbortSignal.timeout(1000) });
          if (!result.ok || !(await result.json()).data?.some((item: { id: string }) => item.id === model.id)) {
            throw new Error('llama-server returned a different loaded model');
          }
          const proof = await this.#request(connection, '/slots', { signal: AbortSignal.timeout(1000) });
          if (!proof.ok || !Array.isArray(await proof.json())) throw new Error('llama-server did not open its authenticated slots endpoint');
          const rss = await memory(child.pid);
          if (this.#closed || child.status()) break;
          const finished: Promise<void> = child.done.then(async result => {
            this.log('model_exited', { modelId: model.id, pid: running.child.pid, code: result.exitCode, signal: result.signal });
            if (this.#process === running) {
              this.#process = undefined;
              if (!this.#closed) this.#error = 'The local model process exited. Load the model to continue.';
            }
            await clean();
          });
          const running: EngineProcess = { ...connection, child, modelId: model.id, finished };
          this.#process = running;
          adopted = true;
          this.log('model_ready', { modelId: model.id, pid: child.pid, loadMs: performance.now() - started, ...rss });
          return;
        }
        await health?.body?.cancel().catch(() => {});
        await Bun.sleep(180);
      }
      const stopped = child.status();
      if (stopped) throw new Error(`llama-server exited (${stopped.spawnError ?? stopped.exitCode ?? stopped.signal})`);
      throw new Error('llama-server startup cancelled or timed out');
    } catch (error) {
      if (child) await this.#stopChild(child);
      throw error;
    } finally {
      if (!adopted) await clean();
      else await unlink(keyFile).catch(error => { if (error.code !== 'ENOENT') this.log('key_cleanup_error', { code: error.code }); });
    }
  }

  #request(engine: Pick<EngineProcess, 'socket' | 'key'>, path: string,
    request: RequestInit & { headers?: Record<string, string> } = {}) {
    return fetch('http://localhost' + path, {
      ...request, unix: engine.socket, proxy: false,
      headers: { ...request.headers, Connection: 'close', Authorization: `Bearer ${engine.key}` },
    });
  }

  async complete(modelId: string, messages: Pick<Message, 'role' | 'content'>[], settings: Settings, signal: AbortSignal) {
    const engine = this.#process;
    if (!engine || engine.modelId !== modelId) throw new AppError('The local model is unavailable.', 503);
    const native = {
      model: modelId, messages, ...settings,
      stream: true, stream_options: { include_usage: true },
    };
    const response = await this.#request(engine, '/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(native), signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new AppError(`The local model rejected the generation request (HTTP ${response.status}).`, 503);
    }
    return response.body;
  }

  async slotParameters() {
    const engine = this.#process;
    if (!engine) return null;
    const response = await this.#request(engine, '/slots', { signal: AbortSignal.timeout(1000) });
    if (!response.ok) { await response.body?.cancel(); return null; }
    return (await response.json())[0];
  }

  private async diagnostic(path: string, body: object, signal = AbortSignal.timeout(15_000)) {
    const engine = this.#process;
    if (!engine) throw new AppError('Load the bundled model first.', 409);
    const response = await this.#request(engine, path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AppError(`The local model returned HTTP ${response.status}.`, 503);
    }
    return response.json();
  }

  async countTokens(messages: Pick<Message, 'role' | 'content'>[]) {
    const { prompt } = await this.diagnostic('/apply-template', { messages, add_generation_prompt: true });
    if (typeof prompt !== 'string') throw new AppError('The model did not render a chat template.', 503);
    const { tokens } = await this.diagnostic('/tokenize', { content: prompt, add_special: true, parse_special: true });
    if (!Array.isArray(tokens)) throw new AppError('The model did not return tokens.', 503);
    return tokens.length;
  }

  async sample(content: string, temperature: number, signal: AbortSignal) {
    const result = await this.diagnostic('/v1/chat/completions', {
      messages: [{ role: 'user', content }], temperature, seed: 777, max_tokens: 32,
      top_k: 0, top_p: 1, min_p: 0, cache_prompt: false, stream: false,
    }, signal);
    const choice = result.choices?.[0];
    if (typeof choice?.message?.content !== 'string' || !Number.isInteger(result.usage?.completion_tokens)) {
      throw new AppError('The local model did not return a full sample.', 503);
    }
    return { temperature, text: choice.message.content, completionTokens: result.usage.completion_tokens,
      reason: choice.finish_reason };
  }

  async #stopChild(child: ReturnType<typeof openProcess>) {
    // acdes can signal the app's process group before the Bun handler runs.
    if (this.#hostEnding) await Promise.race([child.done, Bun.sleep(800)]);
    await child.stop({ graceMs: 1800 });
  }

  async close({ hostEnding = false } = {}) {
    this.#closed = true;
    this.#hostEnding = hostEnding;
    const engine = this.#process;
    this.#process = undefined;
    if (engine) {
      await this.#stopChild(engine.child);
      await engine.finished;
    }
    await this.#start?.catch(() => {});
  }
}
