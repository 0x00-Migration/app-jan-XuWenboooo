export class AppError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export const defaultTitle = 'New Conversation';
export const defaults = {
  temperature: 0.7, top_p: 0.95, top_k: 40, max_tokens: 256, seed: -1,
  repeat_penalty: 1.1, frequency_penalty: 0, presence_penalty: 0, min_p: 0.05,
  stop: [] as string[],
};
export type Settings = typeof defaults;

const ranges = {
  temperature: [0, 2], top_p: [0, 1], top_k: [0, 1000], max_tokens: [1, 2048],
  seed: [-1, 4294967295], repeat_penalty: [0, 2], frequency_penalty: [-2, 2],
  presence_penalty: [-2, 2], min_p: [0, 1],
};

export function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Expected a JSON object.');
  }
  return input as Record<string, unknown>;
}

export function parseSettings(input: unknown, previous: Settings = defaults): Settings {
  const next = { ...previous };
  for (const [name, value] of Object.entries(object(input))) {
    if (name === 'stop') {
      if (!Array.isArray(value) || value.length > 8 ||
        value.some(item => typeof item !== 'string' || !item.length || item.length > 256)) {
        throw new AppError('Stop sequences must be 1–256 characters, up to eight sequences.');
      }
      next.stop = value;
      continue;
    }
    if (!Object.hasOwn(ranges, name)) throw new AppError(`Unknown setting: ${name}`);
    const key = name as keyof typeof ranges;
    const [minimum, maximum] = ranges[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum ||
      (['top_k', 'max_tokens', 'seed'].includes(key) && !Number.isInteger(value))) {
      throw new AppError(`Invalid ${name}. Enter a value between ${minimum} and ${maximum}.`);
    }
    next[key] = value;
  }
  return next;
}

export function requiredText(value: unknown, label: string, maximum: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new AppError(`${label} must contain 1–${maximum} characters.`);
  }
  return value;
}

export type Status = 'generating' | 'completed' | 'stopped' | 'failed';
export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  status: Status;
}
export interface ThreadSummary {
  id: string;
  title: string;
  modelId: string | null;
  createdAt: number;
  updatedAt: number;
}
export interface Thread extends ThreadSummary { messages: Message[] }
