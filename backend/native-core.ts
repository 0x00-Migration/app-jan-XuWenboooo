import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeProgram } from './native-program';

type Metadata = { version: number; tensorCount: number; architecture: string | null; size: number };

export class NativeCore {
  readonly program: ReturnType<typeof nativeProgram>;

  constructor(payload: string, binary: string) {
    this.program = nativeProgram(payload, binary);
  }

  static forPayload(payload: string) {
    const bundled = join(payload, 'bin', 'jan-core');
    if (existsSync(bundled)) return new NativeCore(payload, bundled);
    return new NativeCore(payload, resolve(import.meta.dir, '../rust-core/target/release/jan-core'));
  }

  private run<T>(command: string, args: string[]): T {
    const { executable, prefix, environment } = this.program;
    const child = Bun.spawnSync([executable, ...prefix, command, ...args], {
      stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout: 8_000,
      env: { ...process.env, ...environment },
    });
    if (!child.success) throw new Error(`Jan Rust core ${command} failed: ${child.stderr.toString().trim()}`);
    return JSON.parse(child.stdout.toString()) as T;
  }

  modelInfo(path: string) { return this.run<Metadata>('model-info', [path]); }
  selectedModel(database: string) { return this.run<string | null>('selected-model', [database]); }
  rememberModel(database: string, model: string) { this.run<null>('remember-model', [database, model]); }
}
