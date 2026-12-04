/** Run the four tools against the frozen model and current Bun runtime. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from './app';

const root = await mkdtemp(join(tmpdir(), 'jan-tools-check-'));
const path = process.env.JAN_PAYLOAD_CACHE ?? resolve(import.meta.dir, '../payload');
const app = await createApp(root, path);
async function response(path: string, method = 'GET', input?: object) {
  return app.fetch(new Request('http://localhost/api' + path, {
    method,
    ...(input ? { body: JSON.stringify(input), headers: { 'Content-Type': 'application/json' } } : {}),
  }));
}
async function call(path: string, method = 'GET', input?: object) {
  const result = await response(path, method, input);
  const body = await result.json();
  assert.ok(result.ok, JSON.stringify(body));
  return body;
}
const tool = (kind: string, input = {}) => call('/workbench', 'POST', { kind, ...input });
try {
  const verify = await tool('integrity');
  assert.equal(verify.sha256, verify.expected);
  assert.equal(verify.bytes, 491400032);
  assert.ok(verify.verified);
  const load = await call('/models/load', 'POST', { modelId: 'qwen-offline' });
  assert.equal(load.state, 'ready');
  const prompt = 'Write a single playful sentence about a robot discovering a garden.';
  const before = await call('/settings');
  const base = await tool('budget', { prompt: 'Notes.' });
  const extended = await tool('budget', { prompt });
  assert.ok(extended.inputTokens > base.inputTokens);
  assert.equal(extended.headroom, extended.contextTokens - extended.inputTokens - before.max_tokens);
  const comparison = await tool('compare', { prompt, first: 0, second: 1.8 });
  assert.equal(comparison.seed, 777);
  assert.equal(comparison.maxTokens, 32);
  assert.ok(comparison.answers.every((answer: { completionTokens: number }) => answer.completionTokens > 0));
  assert.notEqual(comparison.answers[0].text, comparison.answers[1].text);
  assert.deepEqual(await call('/settings'), before);
  assert.equal((await response('/workbench', 'POST', { kind: 'compare', prompt, first: 0, second: 0 })).status, 400);

  const stored = await call('/threads', 'POST', { title: 'Sample contact alex@example.test' });
  const privacy = await tool('share', { threadId: stored.id, privateText: 'alex' });
  assert.equal(privacy.title, 'Sample contact [redacted]');
  assert.equal(privacy.replacements, 1);
  assert.equal((await call('/threads/' + stored.id)).title, stored.title);
  console.log(JSON.stringify({ verify, base, extended, comparison, privacy, original: stored.title }, null, 2));
} finally {
  await app.close();
  await rm(root, { recursive: true, force: true });
}
