import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function nativeProgram(payload: string, binary: string) {
  const lib = join(payload, 'lib');
  const bundledLoader = join(lib, 'ld-linux-x86-64.so.2');
  if (existsSync(bundledLoader)) {
    return { executable: bundledLoader, prefix: ['--inhibit-cache', '--library-path', lib, binary],
      environment: {}, loader: bundledLoader };
  }

  // Source checkouts can still run their locally built binaries without an installation archive.
  const hasLocalLib = existsSync(lib);
  const nixLib = '/run/current-system/sw/share/nix-ld/lib';
  const nixLoader = join(nixLib, 'ld.so');
  if (!existsSync('/lib64/ld-linux-x86-64.so.2') && existsSync(nixLoader)) {
    return { executable: nixLoader, prefix: ['--library-path', hasLocalLib ? `${lib}:${nixLib}` : nixLib, binary],
      environment: {}, loader: nixLoader };
  }
  return { executable: binary, prefix: [], environment: hasLocalLib ? { LD_LIBRARY_PATH: lib } : {},
    loader: 'system ELF interpreter' };
}
