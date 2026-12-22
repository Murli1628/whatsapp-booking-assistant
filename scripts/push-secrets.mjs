// Sends the Worker's secrets from .env to Wrangler over stdin. Prints names only.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const NAMES = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'ADMIN_PASSWORD', 'OWNER_PHONE'];
const env = parseEnv(readFileSync('.env', 'utf8'));
const missing = NAMES.filter((n) => !env[n]);
if (missing.length) console.log('Not set, skipped:', missing.join(', '));
const secrets = Object.fromEntries(NAMES.filter((n) => env[n]).map((n) => [n, env[n]]));
const r = spawnSync('npx wrangler secret bulk', {
  shell: true, input: JSON.stringify(secrets), stdio: ['pipe', 'inherit', 'inherit'], env: { ...process.env, ...env },
});
process.exit(r.status ?? 1);
