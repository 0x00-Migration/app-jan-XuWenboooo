import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';

// DOPAME_MIGRATION_LAB_V3_WORK/adapters/process-session.mjs. Jan adds file-backed engine diagnostics.

export class ProcessFailure extends Error {
  constructor(code, message, details = {}, options) {
    super(message, options);
    this.name = 'ProcessFailure';
    this.code = code;
    this.details = details;
  }
}

export function withAbort(work, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => work(signal)).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

export function openProcess(command, argv, { cwd, env, logLimit = 128, onLine, logFd } = {}) {
  if (typeof command !== 'string' || !isAbsolute(command) || /[\0]/u.test(command)) {
    throw new TypeError('An absolute executable path is required');
  }
  if (!Array.isArray(argv) || argv.some(value => typeof value !== 'string' || value.includes('\0'))) {
    throw new TypeError('argv must be an array of NUL-free strings');
  }
  if (!Number.isSafeInteger(logLimit) || logLimit < 0) throw new RangeError('Invalid log limit');
  const stdio = logFd === undefined ? ['pipe', 'pipe', 'pipe'] : ['ignore', logFd, logFd];
  const child = spawn(command, argv, { cwd, env, shell: false, windowsHide: true, stdio });
  const logs = [];
  let spawnError;
  let callbackError;
  let result;
  let stopOperation;
  child.stdin?.on('error', () => {});
  child.once('error', error => { spawnError = error; });

  for (const stream of ['stdout', 'stderr']) {
    if (!child[stream]) continue;
    const lines = createInterface({ input: child[stream], crlfDelay: Infinity, terminal: false });
    lines.on('line', line => {
      const entry = { stream, text: line.slice(0, 8192), time: new Date().toISOString() };
      if (logLimit > 0) {
        logs.push(entry);
        if (logs.length > logLimit) logs.shift();
      }
      try { onLine?.(stream, line); } catch (error) { callbackError ??= error; }
    });
  }

  const done = new Promise(resolve => child.once('close', (exitCode, signal) => {
    result = { exitCode, signal, spawnError, callbackError };
    resolve(result);
  }));

  return {
    pid: child.pid,
    done,
    status: () => result,
    logging: () => logs.map(entry => ({ ...entry })),
    stop({ graceMs = 1200, stopMessage } = {}) {
      stopOperation ??= (async () => {
        if (result) return result;
        if (typeof stopMessage === 'string' && child.stdin) child.stdin.end(`${stopMessage}\n`);
        else child.kill('SIGTERM');
        const timer = setTimeout(() => {
          if (!result) child.kill('SIGKILL');
        }, graceMs);
        try { return await done; }
        finally { clearTimeout(timer); }
      })();
      return stopOperation;
    }
  };
}
