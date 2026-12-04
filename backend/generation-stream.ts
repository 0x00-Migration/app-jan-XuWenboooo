import { AppError } from './domain';

const maxFrames = 4096;
const maxBytes = 3 * 1024 * 1024;
const outputBatch = 48;
const waitMs = 8_000;

export class GenerationStream {
  readonly #frames: { value: string; bytes: number }[] = [];
  readonly #waiters = new Set<() => void>();
  #base = 0;
  #bytes = 0;
  finishedAt?: number;

  constructor(readonly threadId: string) {}

  push(value: string) {
    if (this.finishedAt !== undefined) return;
    const bytes = Buffer.byteLength(value);
    this.#frames.push({ value, bytes });
    this.#bytes += bytes;
    while (this.#frames.length > maxFrames || this.#bytes > maxBytes) {
      this.#bytes -= this.#frames.shift()!.bytes;
      this.#base++;
    }
    if (value === '[DONE]') this.finishedAt = performance.now();
    for (const wake of this.#waiters) wake();
  }

  async read(cursor: number, signal: AbortSignal) {
    signal.throwIfAborted();
    let offset = this.#offset(cursor);
    if (offset === this.#frames.length && this.finishedAt === undefined) {
      await this.#wait(signal);
      signal.throwIfAborted();
      offset = this.#offset(cursor);
    }
    const events = this.#frames.slice(offset, offset + outputBatch).map(frame => frame.value);
    return {
      events, cursor: cursor + events.length,
      done: this.finishedAt !== undefined && offset + events.length === this.#frames.length,
    };
  }

  #offset(cursor: number) {
    const offset = cursor - this.#base;
    if (offset < 0) throw new AppError('Earlier deltas have expired. Reload this conversation to recover the saved reply.', 410);
    if (offset > this.#frames.length) throw new AppError('The stream cursor is ahead of generation.', 400);
    return offset;
  }

  async #wait(signal: AbortSignal) {
    if (this.#waiters.size >= 16) throw new AppError('Too many readers for this generation.', 429);
    await new Promise<void>(resolve => {
      const wake = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', wake);
        this.#waiters.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, waitMs);
      this.#waiters.add(wake);
      signal.addEventListener('abort', wake, { once: true });
      if (signal.aborted) wake();
    });
  }
}

const retentionMs = 5 * 60_000;
const retainedCompletions = 6;

export class GenerationStreams {
  readonly #streams = new Map<string, GenerationStream>();

  create(generationId: string, threadId: string) {
    this.prune();
    const stream = new GenerationStream(threadId);
    this.#streams.set(generationId, stream);
    return stream;
  }

  get(generationId: string, threadId: string) {
    const stream = this.#streams.get(generationId);
    if (!stream || stream.threadId !== threadId) throw new AppError('This generation has expired. Reload the conversation for the saved reply.', 404);
    return stream;
  }

  deleteThread(threadId: string) {
    for (const [id, stream] of this.#streams) if (stream.threadId === threadId) this.#streams.delete(id);
  }

  prune() {
    const now = performance.now();
    const finished = [...this.#streams].filter(([, stream]) => stream.finishedAt !== undefined);
    finished.forEach(([id, stream], index) => {
      if (index < finished.length - retainedCompletions || now - stream.finishedAt! > retentionMs) this.#streams.delete(id);
    });
  }
}
