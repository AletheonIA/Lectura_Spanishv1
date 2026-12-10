import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { localTranslationOptions } from './local-translation-options.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const projectEnvAvailable = await access(path.join(root, '.env.local')).then(() => true, () => false);
const translation = localTranslationOptions(process.argv.slice(2), root, projectEnvAvailable);
const local = path.join(root, '.local');
await mkdir(local, { recursive: true });
let runtime;
try { runtime = JSON.parse(await readFile(path.join(local, 'runtime.json'), 'utf8')); } catch {
  runtime = { url: 'http://127.0.0.1:8787', serviceToken: randomBytes(24).toString('hex'), importToken: randomBytes(24).toString('hex') };
  await writeFile(path.join(local, 'runtime.json'), JSON.stringify(runtime), { mode: 0o600 });
}
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false',
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME || path.join(local, 'tool-config'),
  MINIFLARE_REGISTRY_PATH: process.env.MINIFLARE_REGISTRY_PATH || path.join(root, '.wrangler', 'registry') };
const wrangler = path.join(root, 'node_modules/wrangler/bin/wrangler.js');
const serviceRoot = path.join(root, 'translation-service');
const state = path.join(local, 'state');
const children = new Set();
let stopping = false;
function run(script, args, extra = {}) {
  const child = spawn(process.execPath, [script, ...args], { cwd: script === wrangler ? serviceRoot : root, env: { ...env, ...extra }, stdio: 'inherit', windowsHide: true });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}
const migration = run(wrangler, ['d1', 'migrations', 'apply', 'lectura-local', '--local', '--config', 'wrangler.local.jsonc', '--persist-to', state]);
await new Promise((resolve, reject) => { migration.on('exit', code => code === 0 ? resolve() : reject(new Error('Local database migration failed.'))); migration.on('error', reject); });
// Vite's reader binding has its own local database, separate from the service.
// Apply its schema before a fresh workspace tries to save or restore readings.
const readerMigration = run(wrangler, ['d1', 'migrations', 'apply', 'site-creator-d1', '--local',
  '--config', path.join(root, 'wrangler.reader.local.jsonc'),
  '--persist-to', path.join(root, '.wrangler', 'state')]);
await new Promise((resolve, reject) => { readerMigration.on('exit', code => code === 0 ? resolve() : reject(new Error('Local reader database migration failed.'))); readerMigration.on('error', reject); });
if (process.argv.includes('--migrate-only')) process.exit(0);
const online = translation.online;
const service = run(wrangler, ['dev', '--local', '--config', 'wrangler.local.jsonc', '--persist-to', state,
  '--var', `SERVICE_TOKEN:${runtime.serviceToken}`, '--var', `DICTIONARY_IMPORT_TOKEN:${runtime.importToken}`,
  ...translation.serviceArgs]);
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
service.on('exit', code => { if (!stopping) stop(code || 1); });
let ready = false;
for (let i = 0; i < 80 && !stopping; i++) {
  try { ready = (await fetch(`${runtime.url}/health`, { signal: AbortSignal.timeout(500) })).ok; } catch { /* Starting. */ }
  if (ready) break;
  await new Promise(resolve => setTimeout(resolve, 250));
}
if (!ready) { stop(1); throw new Error('Local translation service did not start.'); }
const app = run(path.join(root, 'node_modules/vite/bin/vite.js'), ['--host', '127.0.0.1', '--port', '3000', '--strictPort'], {
  CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
  LECTURA_TRANSLATION_SERVICE_URL: runtime.url,
  LECTURA_TRANSLATION_SERVICE_TOKEN: runtime.serviceToken,
});
app.on('exit', code => { if (!stopping) stop(code || 1); });
if (!process.argv.includes('--no-dictionary-growth')) {
  // Let document restoration become available before choosing required readings.
  // Starting the worker alongside a cold Vite build can otherwise miss the
  // latest saved reading on its first coverage pass.
  void (async () => {
    for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
      try {
        const response = await fetch('http://127.0.0.1:3000/api/reader', { signal: AbortSignal.timeout(500) });
        if (response.ok) { run(path.join(root, 'scripts/dictionary-growth.mjs'), ['--watch']); return; }
      } catch { /* Reader is still starting. */ }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!stopping) console.warn('Dictionary growth did not start because reader storage was unavailable. Run npm run dictionary:watch when ready.');
  })();
}
console.log(`Local dictionary ready. Context model requests ${online ? 'enabled' : 'disabled'}. Reader: http://127.0.0.1:3000`);
