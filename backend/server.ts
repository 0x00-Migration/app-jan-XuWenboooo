import { existsSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

const sibling = fileURLToPath(new URL('./payload/', import.meta.url));
const source = fileURLToPath(new URL('../payload/', import.meta.url));
const payload = process.env.JAN_PAYLOAD_DIR || (existsSync(sibling) ? sibling : source);
const configuredData = process.env.ACDE_APP_DATA;
if (!configuredData) throw new Error('ACDE_APP_DATA is required by Jan');

function persistentData(directory: string) {
  const apps = dirname(directory);
  const acde = dirname(apps);
  if (basename(directory) !== 'jan-offline' || basename(apps) !== 'apps' || basename(acde) !== 'acde') {
    return directory;
  }
  const storage = join(acde, 'storage', 'app-jan-offline');
  if (!existsSync(storage)) return directory;
  // The stock guest mounts this app's storage separately from its temporary home.
  const homeDevice = statSync(acde).dev;
  const explicitMount = existsSync(directory) && statSync(directory).dev !== homeDevice;
  return statSync(storage).dev !== homeDevice && !explicitMount ? storage : directory;
}

const app = await createApp(persistentData(configuredData), payload);

let stopping: Promise<never> | undefined;
function stop() {
  stopping ??= app.close({ hostEnding: true }).then(
    () => process.exit(0),
    error => {
      console.error('Jan shutdown failed.', error);
      process.exit(1);
    },
  );
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);

export default { fetch: app.fetch };
