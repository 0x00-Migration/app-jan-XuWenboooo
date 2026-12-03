import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

const sibling = fileURLToPath(new URL('./payload/', import.meta.url));
const source = fileURLToPath(new URL('../payload/', import.meta.url));
const payload = process.env.JAN_PAYLOAD_DIR || (existsSync(sibling) ? sibling : source);
const data = process.env.ACDE_APP_DATA;
if (!data) throw new Error('ACDE_APP_DATA is required by Jan');
const app = await createApp(data, payload);

async function stop() {
  await app.close();
  process.exit(0);
}

process.once('SIGTERM', () => void stop());
process.once('SIGINT', () => void stop());

export default { fetch: app.fetch };
