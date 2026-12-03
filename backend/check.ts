import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from './app';
import { sseData } from './sse';

const root = process.env.JAN_TEST_DATA || await mkdtemp(join(tmpdir(), 'jan-http-'));
const payload = resolve(process.env.JAN_PAYLOAD_DIR || join(import.meta.dir, '../payload'));
const preload = process.env.JAN_ACDE_PRELOAD;
const usePoll = process.env.JAN_TEST_TRANSPORT !== 'sse';

async function startServer(): Promise<{
  fetch: (path: string, options?: RequestInit) => Promise<Response>;
  close: () => Promise<void>;
}> {
  if (!preload) {
    const app = await createApp(root, payload);
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 120, fetch: app.fetch });
    return {
      fetch: (path, options) => fetch(new URL(path, server.url), options),
      async close() { await app.close(); await server.stop(true); },
    };
  }
  const port = 3109;
  const socketDir = join(root, 'acde-sockets');
  await mkdir(socketDir, { recursive: true, mode: 0o700 });
  const socket = join(socketDir, `${port}.sock`);
  const entry = process.env.JAN_TEST_BACKEND || join(import.meta.dir, 'server.ts');
  const child = Bun.spawn([process.execPath, '--preload', preload, entry], {
    stdout: 'inherit', stderr: 'inherit', stdin: 'ignore', env: {
      ...process.env, BUN_PORT: String(port), PORT: String(port), ACDE_APP_DATA: root,
      ACDE_APP_SOCKETS: socketDir, JAN_PAYLOAD_DIR: payload,
    },
  });
  const query = (path: string, options?: RequestInit) => fetch(`http://localhost${path}`, { ...options, unix: socket });
  try {
    for (let attempt = 0; attempt < 160; attempt++) {
      const response = await query('/api/health').catch(() => null);
      if (response?.ok) {
        await response.json();
        return {
          fetch: query,
          async close() {
            if (child.exitCode === null) child.kill('SIGTERM');
            assert.equal(await child.exited, 0);
          },
        };
      }
      if (child.exitCode !== null) throw new Error(`ACDE backend exited ${child.exitCode}`);
      await Bun.sleep(250);
    }
    throw new Error('Timed out waiting for the ACDE backend socket.');
  } catch (error) {
    child.kill('SIGTERM');
    await child.exited;
    throw error;
  }
}

let server = await startServer();

function request(path: string, method = 'GET', body?: object) {
  return server.fetch(path, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
}

async function json(path: string, method = 'GET', body?: object, status = 200) {
  const response = await request(path, method, body);
  assert.equal(response.status, status, `${method} ${path}`);
  return response.json();
}

async function runCompletion(threadId: string, content: string, settings?: object, stop = false) {
  const path = `/api/threads/${threadId}/chat`;
  const start = performance.now();
  const response = await request(path + (usePoll ? '?transport=poll' : ''), 'POST', { content, settings });
  assert.equal(response.status, usePoll ? 202 : 200);
  if (!usePoll) assert.match(response.headers.get('content-type')!, /text\/event-stream/);
  const generationId = usePoll ? (await response.json()).generationId : response.headers.get('x-jan-generation-id');
  assert.ok(generationId);
  const events = [];
  const receivedAtMs: number[] = [];
  let text = '';
  let stopped = false;
  let done = false;
  async function* dataFrames() {
    if (!usePoll) { yield* sseData(response.body!); return; }
    let cursor = 0;
    for (;;) {
      const result = await json(`${path}/${generationId}?cursor=${cursor}`);
      assert.equal(result.cursor, cursor + result.events.length);
      cursor = result.cursor;
      yield* result.events;
      if (result.done) return;
    }
  }
  for await (const data of dataFrames()) {
    if (data === '[DONE]') { done = true; continue; }
    const event = JSON.parse(data);
    assert.equal(event.error, undefined, JSON.stringify(event.error));
    events.push(event);
    const delta = event.choices?.[0]?.delta?.content;
    if (delta) {
      receivedAtMs.push(performance.now() - start);
      text += delta;
      if (stop && !stopped) {
        assert.equal((await json(`/api/threads/${threadId}/stop`, 'POST')).stopped, true);
        stopped = true;
      }
    }
  }
  assert.ok(done);
  assert.ok(text);
  const last = events.at(-1);
  assert.equal(last.jan_status, stop ? 'stopped' : 'completed');
  if (usePoll) {
    const replay = await json(`${path}/${generationId}?cursor=0`);
    assert.deepEqual(JSON.parse(replay.events[0]), events[0]);
    await json(`${path}/${generationId}?cursor=-1`, 'GET', undefined, 400);
  }
  return { text, events, generationId, last, receivedAtMs };
}

try {
  const listing = await json('/api/models');
  assert.equal(listing.state, 'idle');
  const modelId = listing.models[0].id;
  assert.equal(modelId, 'qwen-offline');
  assert.equal(listing.models[0].size, 491400032);
  assert.equal(listing.models[0].loaded, false);
  await json('/api/models/load', 'POST', { modelId: '..' }, 404);
  const loaded = await json('/api/models/load', 'POST', { modelId });
  assert.equal(loaded.state, 'ready');
  assert.equal(loaded.models[0].loaded, true);
  const t1 = await json('/api/threads', 'POST', { modelId }, 201);
  const t2 = await json('/api/threads', 'POST', { title: 'Parameter proof' }, 201);
  const t3 = await json('/api/threads', 'POST', { title: 'Abort proof' }, 201);
  const t4 = await json('/api/threads', 'POST', { title: 'Temperature proof' }, 201);
  assert.ok(t1.createdAt && t2.createdAt);
  assert.equal((await json(`/api/threads/${t1.id}`, 'PATCH', { title: 'Renamed offline' })).title, 'Renamed offline');
  await json('/api/settings', 'PATCH', { temperature: 3 }, 400);
  const settings = await json('/api/settings', 'PATCH', { temperature: 0, max_tokens: 7, seed: 41, top_p: 0.72, top_k: 24, min_p: 0.03 });
  assert.equal(settings.temperature, 0);
  assert.equal(settings.max_tokens, 7);
  const prompt = 'List the integers from 1 to 100 slowly, separated by commas. Do not add any explanation.';
  const limit7 = await runCompletion(t1.id, prompt);
  const limit17 = await runCompletion(t2.id, prompt, { max_tokens: 17 });
  const temperature = await runCompletion(t4.id, prompt, { max_tokens: 17, temperature: 1.4 });
  const abort = await runCompletion(t3.id, prompt, { max_tokens: 300 }, true);
  assert.equal(limit7.last.usage.completion_tokens, 7);
  assert.equal(limit17.last.usage.completion_tokens, 17);
  assert.notEqual(temperature.text, limit17.text);
  assert.ok(limit17.events.filter(event => event.choices?.[0]?.delta?.content).length > 2);
  assert.equal((await json(`/api/threads/${t1.id}`)).messages[1].content, limit7.text);
  assert.equal((await json(`/api/threads/${t3.id}`)).messages[1].status, 'stopped');
  assert.equal((await request(`/api/threads/${t2.id}`, 'DELETE')).status, 204);
  await json(`/api/threads/${t2.id}`, 'GET', undefined, 404);

  await server.close();
  assert.ok(!(await readdir(join(root, 'jan'))).some(entry => entry.startsWith('engine-')));
  server = await startServer();
  assert.equal((await json(`/api/threads/${t1.id}`)).title, 'Renamed offline');
  assert.equal((await json(`/api/threads/${t1.id}`)).messages[1].content, limit7.text);
  assert.equal((await json(`/api/threads/${t3.id}`)).messages[1].status, 'stopped');
  await json(`/api/threads/${t2.id}`, 'GET', undefined, 404);
  assert.equal((await json('/api/settings')).max_tokens, 7);

  const log = (await readFile(join(root, 'jan', 'backend.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const runs = [limit7, limit17, temperature, abort];
  for (const run of runs) {
    const frames = log.filter(event => event.event === 'engine_chunk' && event.generationId === run.generationId);
    assert.ok(frames.every((frame, index) => frame.sequence === index + 1 && (!index || frame.monotonicMs >= frames[index - 1].monotonicMs)));
    assert.ok(frames.some(frame => frame.contentCharacters > 0));
  }
  for (const [run, expected] of [
    [limit7, { temperature: 0, max_tokens: 7, seed: 41 }],
    [limit17, { temperature: 0, max_tokens: 17, seed: 41 }],
    [temperature, { temperature: 1.4, max_tokens: 17, seed: 41 }],
  ] as const) {
    const slot = log.find(event => event.event === 'engine_slot_parameters' && event.generationId === run.generationId);
    for (const [name, value] of Object.entries(expected)) {
      assert.ok(slot && Math.abs(slot.params[name] - value) < 0.0001, `engine slot ${name}: ${JSON.stringify(slot)}`);
    }
  }
  const ready = log.find(event => event.event === 'model_ready');
  assert.ok(ready.peakRssKiB > 0 && ready.loadMs > 0);
  assert.throws(() => process.kill(ready.pid, 0), { code: 'ESRCH' });
  const fingerprint = (text: string) => createHash('sha256').update(text).digest('hex');
  console.log(JSON.stringify({
    status: 'PASS', transport: preload ? 'acde-unix' : 'loopback-test', clientTransport: usePoll ? 'poll' : 'sse', data: root, modelId,
    completed: [limit7, limit17, temperature].map(run => ({
      generationId: run.generationId, usage: run.last.usage, outputSHA256: fingerprint(run.text),
      finishReason: run.last.choices[0].finish_reason,
      firstClientDeltaMs: run.receivedAtMs[0], lastClientDeltaMs: run.receivedAtMs.at(-1),
    })),
    stopped: abort.generationId, loadMs: ready.loadMs, peakRssKiB: ready.peakRssKiB,
  }));
} finally {
  await server.close();
}
