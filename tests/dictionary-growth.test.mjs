import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import worker from '../translation-service/src/index.ts';
import { importLexical, dictionaryStats, textCoverage, corpusStats } from '../translation-service/src/lexical.ts';
import { loadDictionarySource } from '../scripts/dictionary-source.mjs';
import { wordCounts, weightedCoverage, coverageTargetsMet, validateGrowthPolicy, importVerifiedBatch, respectSourceQuarantine, localDictionaryClient } from '../scripts/dictionary-growth.mjs';

const grammar = { gender: null, number: null, tense: null, mood: null, person: null };
const entry = (form, reviewStatus = 'reviewed') => ({ form, source: 'fixture', reviewStatus, analyses: [{ lemma: form, partOfSpeech: 'noun', grammar, meanings: ['fixture meaning'] }] });
function adapter(sqlite) {
  return {
    prepare(sql) {
      let values = [];
      return { bind(...args) { values = args; return this; }, async all() { return { results: sqlite.prepare(sql).all(...values) }; }, async run() { return sqlite.prepare(sql).run(...values); } };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { for (const statement of statements) await statement.run(); sqlite.exec('COMMIT'); }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
}

test('coverage observes reading gaps once and immediately reflects verified imports', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const file of ['0001_initial.sql', '0002_lexical_corpus.sql', '0003_definition_order.sql', '0004_analysis_order.sql']) sqlite.exec(await readFile(new URL(`../translation-service/migrations/${file}`, import.meta.url), 'utf8'));
  const db = adapter(sqlite);
  await importLexical(db, [entry('hola'), entry('sí'), entry('si'), entry('pendiente', 'unreviewed')]);
  assert.equal((await dictionaryStats(db)).forms, 3);
  const text = '— Page 1 —\nhola hola sí si ausente';
  const coverage = await textCoverage(db, text, true);
  assert.equal(coverage.tokenCoverage, 0.8);
  assert.deepEqual(coverage.missing, [{ form: 'ausente', occurrences: 1 }]);
  await textCoverage(db, text, true);
  assert.equal((await corpusStats(db)).tokens, 5);
  const client = async (endpoint, body) => {
    const response = await worker.fetch(new Request(`http://localhost${endpoint}`, {
      method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-service-token': 'test', 'x-dictionary-import-token': 'admin' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), { DB: db, SERVICE_TOKEN: 'test', DICTIONARY_IMPORT_TOKEN: 'admin', LECTURA_ALLOW_MODEL_REQUESTS: 'false' });
    assert.equal(response.ok, true);
    return response.json();
  };
  await importVerifiedBatch(client, [entry('ausente')]);
  const review = await respectSourceQuarantine(client, [entry('pendiente'), entry('nueva')]);
  assert.deepEqual(review.eligible.map(item => item.form), ['nueva']);
  assert.deepEqual(review.blocked.map(item => item.form), ['pendiente']);
  assert.equal((await client('/v1/words/status')).forms, 4);
  assert.equal((await client('/v1/words/coverage', { text, observe: false })).tokenCoverage, 1);
  assert.equal((await corpusStats(db)).tokens, 5);
  assert.equal((await corpusStats(db)).tokenCoverage, 1);
  const unauthorized = await worker.fetch(new Request('http://localhost/v1/words/status'), { DB: db, SERVICE_TOKEN: 'test' });
  assert.equal(unauthorized.status, 401);
  const invalid = await worker.fetch(new Request('http://localhost/v1/words/coverage', { method: 'POST', headers: { 'x-service-token': 'test', 'content-type': 'application/json' }, body: JSON.stringify({ text: 'x'.repeat(200001) }) }), { DB: db, SERVICE_TOKEN: 'test' });
  assert.equal(invalid.status, 400);
});

test('growth targets are measured by token frequency and mandatory examples, not dictionary size', async () => {
  const policy = JSON.parse(await readFile(new URL('../data/dictionary-growth-policy.json', import.meta.url), 'utf8'));
  validateGrowthPolicy(policy);
  assert.deepEqual([...wordCounts('Sí sí si — hola')], [['sí', 2], ['si', 1], ['hola', 1]]);
  assert.equal(weightedCoverage([{ form: 'hola', count: 99 }, { form: 'raro', count: 1 }], new Set(['hola'])), 0.99);
  const metrics = { readings: [{ coverage: 1 }], corpus: { tokenCoverage: 0.99 }, referenceCoverage: 0.96 };
  assert.equal(coverageTargetsMet(metrics, policy), true);
  assert.equal(coverageTargetsMet({ ...metrics, readings: [{ coverage: 0.999 }] }, policy), false);
  assert.equal(coverageTargetsMet({ ...metrics, referenceCoverage: 0.94 }, policy), false);
  assert.throws(() => validateGrowthPolicy({ ...policy, maxNewFormsPerRun: Infinity }), /limits/);
  assert.throws(() => validateGrowthPolicy({ ...policy, corpusTokenCoverage: 1.1 }), /coverage/);
});

test('a round-trip mismatch quarantines the candidate batch', async () => {
  const writes = [];
  await assert.rejects(importVerifiedBatch(async (endpoint, body) => {
    if (endpoint === '/v1/lexicon/import') { writes.push(body.entries); return { imported: 1 }; }
    return { entries: [{ form: 'casa', status: 'missing', analyses: [] }] };
  }, [entry('casa')]), /quarantined/);
  assert.equal(writes.length, 2);
  assert.equal(writes[1][0].reviewStatus, 'unreviewed');
});

test('source integrity is checked before conversion, local failures retry, and remote growth targets are rejected', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'lectura-source-'));
  try {
    const dictionary = JSON.stringify({ word: 'casa', lang_code: 'es', pos: 'noun', senses: [{ glosses: ['house'] }] }) + '\n';
    const frequency = 'casa 100\n';
    const info = (name, value) => ({ name, uncompressedBytes: Buffer.byteLength(value), uncompressedSha256: createHash('sha256').update(value).digest('hex') });
    const manifest = [info('kaikki-spanish.jsonl.gz', dictionary), info('es-frequency.txt', frequency)];
    await writeFile(join(directory, 'kaikki-spanish.jsonl.gz'), gzipSync(dictionary));
    await writeFile(join(directory, 'es-frequency.txt'), frequency);
    await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
    const source = await loadDictionarySource(pathToFileURL(directory + '/'));
    assert.equal(source.entry('casa').analyses[0].meanings[0], 'house');
    assert.equal(source.entry('desconocida'), null);
    manifest[0].uncompressedSha256 = 'invalid';
    await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest));
    await assert.rejects(loadDictionarySource(pathToFileURL(directory + '/')), /Integrity mismatch/);
    const runtime = join(directory, 'runtime.json');
    await writeFile(runtime, JSON.stringify({ url: 'https://external.example' }));
    await assert.rejects(localDictionaryClient(pathToFileURL(runtime)), /local service/);
    await writeFile(runtime, JSON.stringify({ url: 'http://127.0.0.1:8787', serviceToken: 'fixture' }));
    let attempts = 0;
    t.mock.method(globalThis, 'fetch', async () => ++attempts === 1 ? new Response('') : Response.json({ forms: 1 }));
    const client = await localDictionaryClient(pathToFileURL(runtime));
    assert.equal((await client('/v1/words/status')).forms, 1);
    assert.equal(attempts, 2);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
