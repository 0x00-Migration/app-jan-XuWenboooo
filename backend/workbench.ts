import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { AppError, parseSettings, requiredText, type Thread } from './domain';
import { type Engine, type Model } from './engine';

const expected = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db';

export async function verifyBundledModel(directory: string, model: Model) {
  const digest = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(join(directory, model.path))) {
    digest.update(chunk);
    bytes += chunk.length;
  }
  const sha256 = digest.digest('hex');
  return { filename: model.filename, sha256, expected, bytes, verified: model.id === 'qwen-offline' && sha256 === expected };
}

export function sharePreview(thread: Thread, literal: unknown) {
  const term = literal === undefined || literal === '' ? '' : requiredText(literal, 'Private text', 100);
  let replacements = 0;
  function clean(value: string) {
    const email = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(term ? `${email.source}|${escaped}` : email.source, 'g');
    const mask = () => { replacements++; return '[redacted]'; };
    return value.replace(pattern, mask);
  }
  const title = clean(thread.title);
  const messages = thread.messages
    .filter(message => message.status !== 'generating')
    .map(message => ({ role: message.role, body: clean(message.content) }));
  return { title, messages, replacements };
}

export async function budget(engine: Engine, thread: Thread | undefined, prompt: unknown, cap: number) {
  const content = requiredText(prompt, 'Draft', 20_000);
  const messages = (thread?.messages ?? []).filter(m => m.content && m.status !== 'generating' && m.status !== 'failed')
    .map(({ role, content }) => ({ role, content }));
  const inputTokens = await engine.countTokens([...messages, { role: 'user', content }]);
  return { inputTokens, outputTokens: cap, contextTokens: 4096, headroom: 4096 - inputTokens - cap };
}

export async function compareSampling(engine: Engine, prompt: unknown, first: unknown, second: unknown, signal: AbortSignal) {
  const content = requiredText(prompt, 'Prompt', 4000);
  const temperatures = [parseSettings({ temperature: first }).temperature, parseSettings({ temperature: second }).temperature];
  if (temperatures[0] === temperatures[1]) throw new AppError('Enter two different temperatures.');
  const answers = [];
  for (const temperature of temperatures) {
    signal.throwIfAborted();
    answers.push(await engine.sample(content, temperature, signal));
  }
  return { seed: 777, maxTokens: 32, answers };
}
