// Authorized live service-handler check. Browser verification is a separate step.
// This local phase can consume at most $0.10; $0.90 is reserved for Cloud checks.
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import worker from '../translation-service/src/index.ts';
import { requestBudgetStatus } from '../translation-service/src/request-budget.ts';
import { passageChunks, preparedSelection } from '../app/passage-translation.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = parseEnv(await readFile(path.join(root, '.env.local'), 'utf8'));
if (!config.OPENAI_API_KEY?.trim()) throw new Error('The authorized existing key is unavailable. No provider call was made.');
const directory = path.join(root, '.local/state/v3/d1/miniflare-D1DatabaseObject');
const candidates = [];
for (const name of await readdir(directory)) {
  if (!name.endsWith('.sqlite') || name === 'metadata.sqlite') continue;
  const sqlite = new DatabaseSync(path.join(directory, name), { readOnly: true });
  try {
    if (sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='word_forms'").get()) candidates.push(path.join(directory, name));
  } finally { sqlite.close(); }
}
if (candidates.length !== 1) throw new Error('Could not uniquely identify the local translation-service database. No provider call was made.');
const sqlite = new DatabaseSync(candidates[0]);
sqlite.exec('PRAGMA busy_timeout=5000');
sqlite.exec(await readFile(path.join(root, 'translation-service/migrations/0005_request_budget.sql'), 'utf8'));
const db = {
  prepare(sql) { let values = []; return { bind(...args) { values = args; return this; }, async all() { return { results: sqlite.prepare(sql).all(...values) }; }, async run() { return sqlite.prepare(sql).run(...values); } }; },
  async batch(statements) {
    sqlite.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  },
};
const env = { DB: db, SERVICE_TOKEN: 'in-process-check', OPENAI_API_KEY: config.OPENAI_API_KEY, OPENAI_TRANSLATION_MODEL: 'gpt-5.4-mini',
  LECTURA_ALLOW_MODEL_REQUESTS: 'true', LECTURA_REQUEST_BUDGET_ID: 'multiword-selection-2026-12-04-local', LECTURA_REQUEST_BUDGET_USD: '0.10' };
const report = { startedAt: new Date().toISOString(), environment: 'local service handler; not a Cloud or browser check', cases: [], budget: null, error: '' };
async function translate(text, context, passage) {
  const response = await worker.fetch(new Request('http://service-check/v1/translate', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': 'in-process-check' }, body: JSON.stringify({ text, context, passage }),
  }), env);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Service failed (${response.status})`);
  report.cases.push({ text, passage, translation: result.analysis.contextualTranslation, cacheHit: result.cacheHit, usage: result.usage });
  return result.analysis;
}
try {
  const source = 'La casa roja es grande.\n\nEl banco está cerrado.';
  const prepared = [];
  for (const chunk of passageChunks(source)) {
    const analysis = await translate(chunk.text, chunk.context, true);
    if (chunk.text === 'La casa roja es grande.' && (!/red house/iu.test(analysis.contextualTranslation) || /house red/iu.test(analysis.contextualTranslation))) throw new Error('The provider did not preserve natural English adjective order.');
    prepared.push({ ...chunk, result: { ...analysis, full: analysis.contextualTranslation, words: analysis.tokens.map(token => ({ source: token.surface, translation: token.contextualMeaning })) } });
  }
  const projected = preparedSelection(prepared, { start: 0, end: source.length }, source);
  if (!projected || projected.words.length !== 9) throw new Error('The live prepared results could not project the complete selection.');
  report.projectedAcrossParagraphs = projected.full;
  await translate('que estudiar', 'Mañana tengo que estudiar para el examen.', false);
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.budget = await requestBudgetStatus(env);
  await writeFile(path.join(root, '.local/multiword-live-test-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  sqlite.close();
}
