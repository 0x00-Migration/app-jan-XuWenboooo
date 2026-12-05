import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { AppError, object, parseSettings, requiredText, type Settings, type Status, type Thread } from './domain';
import { bundledModels, Engine, type Model } from './engine';
import { outgoingSse, sseData } from './sse';
import { Store } from './store';
import { budget, compareSampling, sharePreview, verifyBundledModel } from './workbench';
import { withAbort } from './process-session.mjs';
import { GenerationStreams } from './generation-stream';
import { NativeCore } from './native-core';

type NativeFrame = {
  id?: string;
  error?: { message?: string };
  choices?: { delta?: { content?: string }; finish_reason?: string }[];
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  timings?: Record<string, number>;
};
type Active = {
  threadId: string;
  abort: AbortController;
  finished: Promise<void>;
  stopping: boolean;
  finalizing: boolean;
};

const json = (value: unknown, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

async function requestData(request: Request) {
  if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AppError('Content-Type must be application/json.', 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new AppError('Expected a JSON request.');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 100_000) {
        await reader.cancel();
        throw new AppError('The request is too large.', 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally { reader.releaseLock(); }
  try { return object(JSON.parse(body)); }
  catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Expected a JSON request.');
  }
}

function fail(error: unknown) {
  return error instanceof AppError ? error.message : 'The Jan backend could not complete this request.';
}

export async function createApp(dataRoot: string, directory: string) {
  const data = resolve(dataRoot, 'jan');
  const payload = resolve(directory);
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const launchId = crypto.randomUUID();
  function log(event: string, fields: Record<string, unknown> = {}) {
    const line = JSON.stringify({ at: new Date().toISOString(), monotonicMs: performance.now(), launchId, event, ...fields });
    try { appendFileSync(resolve(data, 'backend.jsonl'), line + '\n', { mode: 0o600 }); }
    catch (error) { console.error('Jan runtime log write failed:', error); }
    if (event !== 'engine_chunk') console.log(line);
  }

  const core = NativeCore.forPayload(payload);
  const store = new Store(data, core);
  const engine = new Engine(payload, data, log);
  const streams = new GenerationStreams();
  const models = await bundledModels(payload, core, log).catch(error => {
    store.close();
    throw error;
  });
  let closed = false;
  let comparing = false;
  let integrity: ReturnType<typeof verifyBundledModel> | undefined;
  let active: Active | undefined;
  const expireStreams = setInterval(() => streams.prune(), 30_000);
  expireStreams.unref();

  function modelInfo() {
    const engineState = engine.state();
    return {
      ...engineState, lastModelId: store.lastModel(),
      models: models.map(model => ({
        ...model, loaded: engineState.state === 'ready' && engineState.modelId === model.id,
      })),
    };
  }

  function selectModel(value: unknown) {
    const model = models.find(model => model.id === value);
    if (!model) throw new AppError('The requested bundled model does not exist.', 404);
    return model;
  }

  function parameters(data: unknown) {
    return data === undefined ? store.settings() : parseSettings(data, store.settings());
  }

  function chat(request: Request, thread: Thread, content: string, model: Model, settings: Settings, poll: boolean) {
    if (active || comparing) throw new AppError('Jan is already running the local model.', 409);
    const generationId = crypto.randomUUID();
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(600_000), ...(poll ? [] : [request.signal])]);
    const messages = store.startTurn(thread.id, content, model.id, generationId);
    const ids = { generationId, threadId: thread.id, modelId: model.id };
    const startTime = performance.now();
    let callback: () => void;
    const finished = new Promise<void>(resolve => { callback = resolve; });
    const run = { threadId: thread.id, abort, finished, stopping: false, finalizing: false };
    active = run;

    async function produce(send: (value: string) => void, comment?: (value: string) => void) {
        comment?.('jan generation accepted');
        const heartbeat = comment ? setInterval(() => comment('jan heartbeat'), 5000) : undefined;
        let status: Status = 'completed';
        let output = '';
        let usage: NativeFrame['usage'];
        let timings: NativeFrame['timings'];
        let frames = 0;
        let visibleDeltas = 0;
        let firstDeltaMs: number | undefined;
        let startNative = startTime;
        let lastSave = startTime;
        let finishReason: string | undefined;
        let terminal: NativeFrame | undefined;
        let completed = false;
        try {
          log('generation_started', { ...ids, messages: messages.length, transport: poll ? 'poll' : 'sse' });
          await withAbort(() => engine.load(model), signal);
          signal.throwIfAborted();
          store.setLastModel(model.id);
          startNative = performance.now();
          log('generation_dispatch', { ...ids, settings });
          const response = await engine.complete(model.id, messages, settings, signal);
          for await (const event of sseData(response)) {
            if (event === '[DONE]') {
              completed = true;
              log('engine_done', { ...ids, elapsedMs: performance.now() - startNative });
              break;
            }
            const now = performance.now();
            const frame: NativeFrame = JSON.parse(event);
            if (frame.error) throw new AppError(frame.error.message || 'The local model reported an error.', 503);
            const delta = frame.choices?.[0]?.delta?.content;
            const length = delta?.length ?? 0;
            usage = frame.usage ?? usage;
            timings = frame.timings ?? timings;
            finishReason = frame.choices?.[0]?.finish_reason ?? finishReason;
            if (frame.choices?.[0]?.finish_reason) terminal = frame;
            else send(event);
            if (delta) {
              firstDeltaMs ??= now - startNative;
              visibleDeltas++;
              output += delta;
              if (now - lastSave >= 650) {
                store.saveReply(generationId, output, 'generating');
                lastSave = performance.now();
              }
            }
            log('engine_chunk', {
              ...ids, sequence: ++frames, elapsedMs: now - startNative, nativeCompletionId: frame.id,
              contentCharacters: length, finishReason: frame.choices?.[0]?.finish_reason, usage: frame.usage ?? undefined,
            });
          }
          signal.throwIfAborted();
          if (!completed || !finishReason) throw new Error('llama-server closed its SSE stream without a terminal event');
        } catch (error) {
          if (abort.signal.aborted || (!poll && request.signal.aborted)) status = 'stopped';
          else {
            status = 'failed';
            log('generation_error', { ...ids, message: String(error) });
            send(JSON.stringify({ error: { message: fail(error) } }));
          }
        } finally {
          run.finalizing = true;
          try {
            store.saveReply(generationId, output, status);
            if (frames > 0) {
              try {
                const slot = await engine.slotParameters();
                if (slot?.params) {
                  const params = Object.fromEntries(Object.keys(settings).map(name => [name, slot.params[name]]));
                  log('engine_slot_parameters', { ...ids, taskId: slot.id_task, isProcessing: slot.is_processing, params });
                }
              } catch (error) { log('engine_slot_unavailable', { ...ids, message: String(error) }); }
            }
            log('generation_finished', {
              ...ids, status, frames, visibleDeltas, firstDeltaMs, durationMs: performance.now() - startTime,
              contentCharacters: output.length, usage, timings, finishReason,
            });
            if (status === 'completed') send(JSON.stringify({ ...terminal, jan_status: status, usage, timings }));
            if (status === 'stopped') send(JSON.stringify({
              id: generationId, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: model.id,
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], jan_status: status,
            }));
            send('[DONE]');
          } catch (error) {
            log('generation_finalize_error', { ...ids, message: String(error) });
            send(JSON.stringify({ error: { message: 'Jan could not save the generated reply.' } }));
            send('[DONE]');
          } finally {
            clearInterval(heartbeat);
            active = undefined;
            callback!();
          }
        }
    }

    if (poll) {
      const stream = streams.create(generationId, thread.id);
      void produce(value => stream.push(value)).catch(error => {
        log('generation_transport_error', { ...ids, message: String(error) });
        stream.push(JSON.stringify({ error: { message: fail(error) } }));
        stream.push('[DONE]');
      });
      return json({ generationId, cursor: 0 }, 202);
    }
    return outgoingSse(produce, () => abort.abort(), {
      'X-Accel-Buffering': 'no', 'X-Jan-Generation-Id': generationId,
    });
  }

  const app = {
    async fetch(request: Request) {
      if (closed) return json({ error: 'Jan is shutting down.' }, 503);
      const site = request.headers.get('sec-fetch-site');
      if (site === 'cross-site' || site === 'same-site') return json({ error: 'This API is same-origin.' }, 403);
      const { pathname, searchParams } = new URL(request.url);
      const method = request.method;
      try {
        if (pathname === '/api/health' && method === 'GET') return json({ ok: true, launchId });
        if (pathname === '/api/models' && method === 'GET') return json(modelInfo());
        if (pathname === '/api/models/load' && method === 'POST') {
          if (comparing) throw new AppError('Wait for the comparison to finish.', 409);
          const model = selectModel((await requestData(request)).modelId);
          if (active && engine.state().modelId !== model.id) throw new AppError('Wait for the current reply or stop it first.', 409);
          await engine.load(model);
          store.setLastModel(model.id);
          return json(modelInfo());
        }
        if (pathname === '/api/workbench' && method === 'POST') {
          const input = await requestData(request);
          const thread = () => store.get(requiredText(input.threadId, 'Conversation ID', 80));
          if (input.kind === 'integrity') {
            integrity ??= verifyBundledModel(directory, selectModel('qwen-offline')).finally(() => { integrity = undefined; });
            return json(await integrity);
          }
          if (input.kind === 'share') return json(sharePreview(thread(), input.privateText));
          if (input.kind === 'budget') return json(await budget(engine, input.threadId ? thread() : undefined, input.prompt, store.settings().max_tokens));
          if (input.kind === 'compare') {
            if (active || comparing) throw new AppError('Wait for the current generation to finish.', 409);
            comparing = true;
            try {
              return json(await compareSampling(engine, input.prompt, input.first, input.second,
                AbortSignal.any([request.signal, AbortSignal.timeout(45_000)])));
            } finally { comparing = false; }
          }
          throw new AppError('Unknown Jan workbench operation.');
        }
        if (pathname === '/api/settings') {
          if (method === 'GET') return json(store.settings());
          if (method === 'PATCH') {
            const next = parseSettings(await requestData(request), store.settings());
            store.setSettings(next);
            log('settings_saved', { settings: next });
            return json(next);
          }
        }
        if (pathname === '/api/threads') {
          if (method === 'GET') return json({ threads: store.list() });
          if (method === 'POST') {
            const input = await requestData(request);
            const title = input.title === undefined ? undefined : requiredText(input.title, 'Title', 256).trim();
            const modelId = input.modelId == null ? null : selectModel(input.modelId).id;
            const thread = store.create(title, modelId);
            log('thread_created', { threadId: thread.id });
            return json(thread, 201);
          }
        }
        const poll = /^\/api\/threads\/([\w-]+)\/chat\/([\w-]+)$/.exec(pathname);
        if (poll && method === 'GET') {
          const raw = searchParams.get('cursor') ?? '0';
          if (!/^\d{1,12}$/.test(raw)) throw new AppError('Invalid stream cursor.');
          return json(await streams.get(poll[2], poll[1]).read(Number(raw), request.signal));
        }
        const match = /^\/api\/threads\/([\w-]+)(?:\/(chat|stop))?$/.exec(pathname);
        if (!match) return json({ error: 'Route not found.' }, 404);
        const [, id, action] = match;
        if (action === 'stop' && method === 'POST') {
          store.get(id);
          if (active?.threadId !== id) return json({ stopped: false });
          const running = active;
          if (!running.finalizing) {
            running.stopping = true;
            running.abort.abort();
          }
          await running.finished;
          return json({ stopped: running.stopping });
        }
        if (action === 'chat' && method === 'POST') {
          const input = await requestData(request);
          const thread = store.get(id);
          const model = selectModel(input.modelId ?? thread.modelId ?? engine.state().modelId ?? store.lastModel() ?? models[0]?.id);
          return chat(request, thread, requiredText(input.content, 'Message', 20_000), model, parameters(input.settings),
            searchParams.get('transport') === 'poll');
        }
        if (!action && method === 'GET') return json(store.get(id));
        if (!action && method === 'PATCH') {
          const input = await requestData(request);
          const title = input.title === undefined ? undefined : requiredText(input.title, 'Title', 256).trim();
          const modelId = input.modelId == null ? input.modelId : selectModel(input.modelId).id;
          const thread = store.edit(id, { title, modelId });
          log('thread_updated', { threadId: id });
          return json(thread);
        }
        if (!action && method === 'DELETE') {
          if (active?.threadId === id) throw new AppError('Wait for the current reply or stop it first.', 409);
          store.remove(id);
          streams.deleteThread(id);
          log('thread_deleted', { threadId: id });
          return new Response(null, { status: 204 });
        }
        return json({ error: 'Method not allowed.' }, 405);
      } catch (error) {
        if (!(error instanceof AppError)) log('request_error', { pathname, message: String(error) });
        return json({ error: fail(error) }, error instanceof AppError ? error.status : 500);
      }
    },
    async close({ hostEnding = false } = {}) {
      if (closed) return;
      closed = true;
      clearInterval(expireStreams);
      const running = active;
      running?.abort.abort();
      await engine.close({ hostEnding });
      await running?.finished;
      store.close();
      log('app_stopped');
    },
  };
  log('app_started', { bundledModels: models.map(model => ({ id: model.id, size: model.size })) });
  return app;
}
