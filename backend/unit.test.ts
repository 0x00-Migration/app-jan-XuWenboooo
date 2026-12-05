import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseSettings } from './domain';
import { outgoingSse, sseData } from './sse';
import { Store } from './store';
import { GenerationStream } from './generation-stream';

test('preserves SSE fields and Unicode across arbitrary byte boundaries', async () => {
  const bytes = new TextEncoder().encode(': heartbeat\r\ndata: {"text":"中文"}\r\n\r\ndata: one\ndata: two\n\ndata: [DONE]\n\n');
  const streamed = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const events = [];
  for await (const frame of sseData(streamed)) events.push(frame);
  expect(events).toEqual(['{"text":"中文"}', 'one\ntwo', '[DONE]']);
});

test('emits outgoing deltas before completion and cancels the producer on disconnect', async () => {
  const release = Promise.withResolvers<void>();
  const response = outgoingSse(async send => {
    send('{"delta":"first"}');
    await release.promise;
  }, () => release.resolve(), {});
  const reader = response.body!.getReader();
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toBe('data: {"delta":"first"}\n\n');
  await reader.cancel();
  await release.promise;
});

test('wakes a waiting cursor on a native delta and supports replay after disconnect', async () => {
  const stream = new GenerationStream('thread');
  const abandoned = new AbortController();
  const waiting = stream.read(0, abandoned.signal);
  abandoned.abort();
  await expect(waiting).rejects.toThrow();
  const signal = new AbortController().signal;
  const resumed = stream.read(0, signal);
  stream.push('first');
  expect(await resumed).toEqual({ events: ['first'], cursor: 1, done: false });
  const next = stream.read(1, signal);
  stream.push('second');
  stream.push('[DONE]');
  expect(await next).toEqual({ events: ['second', '[DONE]'], cursor: 3, done: true });
  expect(await stream.read(0, signal)).toEqual({ events: ['first', 'second', '[DONE]'], cursor: 3, done: true });
});

test('merges sampling settings with prior values and rejects unknown settings', () => {
  const stored = parseSettings({ top_p: 0.3, max_tokens: 19, stop: ['Stop'] });
  expect(parseSettings({ temperature: 0 }, stored)).toMatchObject({
    temperature: 0, max_tokens: 19, top_p: 0.3, stop: ['Stop'],
  });
  expect(() => parseSettings({ seed: 11.5 })).toThrow('Invalid seed');
  expect(() => parseSettings({ unsafeOption: true })).toThrow('Unknown setting');
});

test('retains a partial assistant message through an interrupted session and supports cascade removal', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jan-store-test-'));
  let store = new Store(directory);
  try {
    const thread = store.create();
    const id = crypto.randomUUID();
    expect(store.startTurn(thread.id, '你好', 'qwen-offline', id)).toEqual([
      { role: 'user', content: '你好' },
    ]);
    store.saveReply(id, '已收到', 'generating');
    store.setSettings(parseSettings({ max_tokens: 57 }));
    store.setLastModel('qwen-offline');
    store.close();
    store = new Store(directory);
    expect(store.get(thread.id)).toMatchObject({
      title: '你好', modelId: 'qwen-offline',
      messages: [
        { role: 'user', status: 'completed', content: '你好' },
        { id, role: 'assistant', status: 'stopped', content: '已收到' },
      ],
    });
    store.remove(thread.id);
    expect(store.list()).toEqual([]);
    expect(store.settings().max_tokens).toBe(57);
    expect(store.lastModel()).toBe('qwen-offline');
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
