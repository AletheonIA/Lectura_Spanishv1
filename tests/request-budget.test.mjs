import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reserveRequestBudget, requestBudgetStatus, worstCaseMicroUsd } from '../translation-service/src/request-budget.ts';
import { localTranslationOptions } from '../scripts/local-translation-options.mjs';
import worker from '../translation-service/src/index.ts';

function adapter(sqlite) {
  return { prepare(sql) {
    let values = [];
    return { bind(...args) { values = args; return this; }, async all() { return { results: sqlite.prepare(sql).all(...values) }; }, async run() { return sqlite.prepare(sql).run(...values); } };
  } };
}
const migration = await readFile(new URL('../translation-service/migrations/0005_request_budget.sql', import.meta.url), 'utf8');

test('atomic reservations admit only requests covered by the shared cap and settle unused allowance', async () => {
  const sqlite = new DatabaseSync(':memory:'); sqlite.exec(migration);
  const env = { DB: adapter(sqlite), LECTURA_REQUEST_BUDGET_ID: 'fixture', LECTURA_REQUEST_BUDGET_USD: '0.03' };
  try {
    const reservations = await Promise.allSettled(Array.from({ length: 3 }, () => reserveRequestBudget(env, 'gpt-5.4-mini', '{}', 2800)));
    assert.equal(reservations.filter(result => result.status === 'fulfilled').length, 1);
    const before = await requestBudgetStatus(env);
    assert.ok(before.reservedUsd > 0 && before.reservedUsd <= 0.03);
    const ticket = reservations.find(result => result.status === 'fulfilled').value;
    await ticket.settle({ inputTokens: 10, outputTokens: 5, cachedTokens: 0 });
    await ticket.settle();
    const after = await requestBudgetStatus(env);
    assert.equal(after.reservedUsd, 0);
    assert.equal(after.recordedUsd, 0.00003);
    const next = await reserveRequestBudget(env, 'gpt-5.4-mini', '{}', 2800);
    await next.settle();
    const unknown = await requestBudgetStatus(env);
    assert.ok(unknown.recordedUsd <= unknown.capUsd);
    assert.ok(unknown.recordedUsd > after.recordedUsd);
    await assert.rejects(reserveRequestBudget(env, 'gpt-5.4-mini', '{}', 2800), /insufficient/);
  } finally { sqlite.close(); }
});

test('a restart retains outstanding reservations and never resets the named budget', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lectura-budget-'));
  let sqlite = new DatabaseSync(join(directory, 'budget.sqlite')); sqlite.exec(migration);
  const config = { LECTURA_REQUEST_BUDGET_ID: 'persistent-fixture', LECTURA_REQUEST_BUDGET_USD: '0.02' };
  try {
    await reserveRequestBudget({ ...config, DB: adapter(sqlite) }, 'gpt-5.4-mini', '{}', 2800);
    sqlite.close(); sqlite = new DatabaseSync(join(directory, 'budget.sqlite'));
    const env = { ...config, DB: adapter(sqlite) };
    await assert.rejects(reserveRequestBudget(env, 'gpt-5.4-mini', '{}', 2800), /insufficient/);
    assert.ok((await requestBudgetStatus(env)).reservedUsd > 0);
  } finally { sqlite.close(); await rm(directory, { recursive: true, force: true }); }
});

test('budgeted preview rejects unpriced models, excessive output and caps above one dollar', async () => {
  assert.throws(() => worstCaseMicroUsd('unpriced-model', '{}', 2800), /priced/);
  assert.throws(() => worstCaseMicroUsd('gpt-5.4-mini', '{}', 5000), /output-token/);
  assert.throws(() => localTranslationOptions(['--online', '--budget', '2'], 'C:/fixture', true), /no greater than \$1/);
  const options = localTranslationOptions(['--online', '--budget-id', 'multiword-fixture'], 'C:/fixture', true);
  assert.equal(options.budgetUsd, 1);
  assert.equal(options.budgetId, 'multiword-fixture');
  assert.ok(options.serviceArgs.includes('--env-file'));
  assert.equal(localTranslationOptions([], 'C:/fixture', true).serviceArgs.includes('--env-file'), false);
});

test('the translation service rejects an unaffordable request before contacting the provider', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    for (const file of ['0001_initial.sql', '0002_lexical_corpus.sql', '0003_definition_order.sql', '0004_analysis_order.sql', '0005_request_budget.sql']) {
      sqlite.exec(await readFile(new URL(`../translation-service/migrations/${file}`, import.meta.url), 'utf8'));
    }
    let providerCalls = 0;
    t.mock.method(globalThis, 'fetch', async () => { providerCalls++; throw new Error('Provider must not be called'); });
    const env = { DB: adapter(sqlite), SERVICE_TOKEN: 'fixture', OPENAI_API_KEY: 'fixture', LECTURA_ALLOW_MODEL_REQUESTS: 'true',
      LECTURA_RATE_LIMIT_REQUESTS: '0', LECTURA_REQUEST_BUDGET_ID: 'blocked-fixture', LECTURA_REQUEST_BUDGET_USD: '0.00001' };
    const response = await worker.fetch(new Request('http://localhost/v1/translate', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': 'fixture' },
      body: JSON.stringify({ text: 'casa roja', context: 'La casa roja es grande.' }),
    }), env);
    assert.equal(response.status, 429);
    assert.equal((await response.json()).errorCode, 'request_budget_exceeded');
    assert.equal(providerCalls, 0);
    const status = await requestBudgetStatus(env);
    assert.equal(status.recordedUsd, 0);
    assert.equal(status.reservedUsd, 0);
  } finally { sqlite.close(); }
});
