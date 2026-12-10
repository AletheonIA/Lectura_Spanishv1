import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import worker from '../translation-service/src/index.ts';
import { importLexical, lookupWords, ingestChunk, corpusStats, hashKey } from '../translation-service/src/lexical.ts';
import { wordResponse } from '../app/api/translate/word-response.ts';
import { normalizeCacheText } from '../app/api/translate/runtime.ts';
import { textChunks } from '../scripts/corpus-stream.mjs';

function adapter(sqlite) {
  return {
    prepare(sql) {
      let values = [];
      return { bind(...args) { values = args; return this; },
        async all() { return { results: sqlite.prepare(sql).all(...values) }; },
        async run() { return sqlite.prepare(sql).run(...values); },
      };
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try { for (const statement of statements) await statement.run(); sqlite.exec('COMMIT'); }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
}
const grammar = { gender: null, number: null, tense: null, mood: null, person: null };
const entry = (form, meanings = [form], extra = {}) => ({ form, source: 'test fixture', reviewStatus: 'reviewed', analyses: [{ lemma: form, partOfSpeech: 'noun', grammar, meanings }], ...extra });

test('local storage: migrations, literal alternatives, corpus retries, review gate and restart', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lectura-'));
  const filename = path.join(dir, 'test.sqlite');
  let sqlite = new DatabaseSync(filename);
  try {
    sqlite.exec('PRAGMA foreign_keys=ON');
    for (const migration of ['0001_initial.sql', '0002_lexical_corpus.sql', '0003_definition_order.sql', '0004_analysis_order.sql']) sqlite.exec(await readFile(new URL(`../translation-service/migrations/${migration}`, import.meta.url), 'utf8'));
    let db = adapter(sqlite);
    assert.equal((await lookupWords(db, ['banco']))[0].status, 'missing');
    await importLexical(db, [entry('banco', ['bank', 'bench']), entry('sí', ['yes']), entry('si', ['if']), entry('fui', [], {
      analyses: ['ser', 'ir'].map((lemma, i) => ({ lemma, partOfSpeech: 'verb', grammar: { ...grammar, tense: 'preterite', person: 'first', number: 'singular' }, meanings: [i ? 'went' : 'was'] })),
    })]);
    const [banco, si, accented, fui] = await lookupWords(db, ['banco', 'si', 'sí', 'fui']);
    assert.deepEqual(banco.analyses[0].meanings, ['bank', 'bench']);
    assert.equal(si.analyses[0].meanings[0], 'if'); assert.equal(accented.analyses[0].meanings[0], 'yes');
    assert.equal(fui.analyses.length, 2);
    const result = wordResponse('fui', fui);
    assert.equal(result.kind, 'word'); assert.equal(result.words.length, 2);
    assert.equal('contextualTranslation' in result, false);
    assert.equal('contextualMeaning' in result.words[0], false);
    assert.notEqual(normalizeCacheText('año'), normalizeCacheText('ano'));
    await ingestChunk(db, 'book-hash', 'chunk-0', 'banco banco árbol sí si fui');
    await ingestChunk(db, 'book-hash', 'chunk-0', 'banco banco árbol sí si fui');
    assert.equal((await corpusStats(db)).tokens, 6);
    assert.equal((await corpusStats(db)).coveredTokens, 5);
    await importLexical(db, [entry('árbol', ['tree'], { reviewStatus: 'unreviewed' })]);
    assert.equal((await lookupWords(db, ['árbol']))[0].status, 'missing');
    await importLexical(db, [entry('árbol', ['tree'])]);
    assert.equal((await corpusStats(db)).tokenCoverage, 1);
    await importLexical(db, [entry('banco', ['bench'])]);
    assert.deepEqual((await lookupWords(db, ['banco']))[0].analyses[0].meanings, ['bench']);
    sqlite.close(); sqlite = new DatabaseSync(filename); db = adapter(sqlite);
    assert.equal((await corpusStats(db)).tokens, 6);
    assert.equal((await lookupWords(db, ['árbol']))[0].status, 'found');
    const env = { DB: db, SERVICE_TOKEN: 'test', DICTIONARY_IMPORT_TOKEN: 'admin', LECTURA_ALLOW_MODEL_REQUESTS: 'false' };
    const send = (endpoint, body, token = 'test', admin = false) => worker.fetch(new Request(`http://localhost${endpoint}`, {
      method: 'POST', headers: { 'content-type': 'application/json', [admin ? 'x-dictionary-import-token' : 'x-service-token']: token }, body: JSON.stringify(body),
    }), env);
    assert.equal((await send('/v1/words/lookup', { forms: ['banco'] }, 'wrong')).status, 401);
    assert.equal((await send('/v1/lexicon/import', { entries: [entry('nuevo'), entry('bad', [])] }, 'admin', true)).status, 400);
    assert.equal((await lookupWords(db, ['nuevo']))[0].status, 'missing');
    assert.equal((await send('/v1/words/lookup', { forms: Array(501).fill('banco') })).status, 400);
    assert.equal((await send('/v1/words/lookup', { forms: Array(500).fill('banco') })).status, 200);
    const uniqueForms = Array.from({ length: 500 }, (_, i) => `palabra${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + i % 26)}`);
    let queries = 0;
    const counted = { ...db, prepare(sql) { queries++; return db.prepare(sql); } };
    assert.equal((await lookupWords(counted, uniqueForms)).length, 500);
    assert.equal(queries, 10);
    const word = await send('/v1/translate', { text: 'banco' });
    assert.equal((await word.json()).lexical.kind, 'word');
    const contextualWord = await send('/v1/translate', { text: 'banco', context: 'Deposité dinero en el banco.' });
    assert.equal((await contextualWord.json()).lexical.kind, 'word');
    const offline = await send('/v1/translate', { text: 'un texto desconocido', context: 'un texto desconocido' });
    assert.equal(offline.status, 503);
  } finally { sqlite.close(); await rm(dir, { recursive: true, force: true }); }
});

test('dictionary migration keeps existing data and reimport restores source sense order', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec('PRAGMA foreign_keys=ON');
    for (const migration of ['0001_initial.sql', '0002_lexical_corpus.sql']) sqlite.exec(await readFile(new URL(`../translation-service/migrations/${migration}`, import.meta.url), 'utf8'));
    const formId = await hashKey('es:gato');
    const lemmaId = await hashKey(JSON.stringify(['es', 'gato', 'noun']));
    sqlite.exec(`INSERT INTO word_forms VALUES('${formId}','es','gato');
      INSERT INTO lemmas VALUES('${lemmaId}','es','gato','noun');
      INSERT INTO form_analyses(id,form_id,lemma_id,grammar_json,source,review_status)
      VALUES('gato-analysis','${formId}','${lemmaId}','{"gender":null,"number":null,"tense":null,"mood":null,"person":null}','legacy source','reviewed');
      INSERT INTO definitions VALUES('gato-analysis','en','cat');`);
    sqlite.exec(await readFile(new URL('../translation-service/migrations/0003_definition_order.sql', import.meta.url), 'utf8'));
    sqlite.exec(await readFile(new URL('../translation-service/migrations/0004_analysis_order.sql', import.meta.url), 'utf8'));
    const db = adapter(sqlite);
    assert.deepEqual((await lookupWords(db, ['gato']))[0].analyses[0].meanings, ['cat']);
    const common = 'cat (unspecified gender)';
    const regional = '(Argentina, slang, vulgar) a prostitute woman';
    await importLexical(db, [entry('gato', [common, regional, common], { source: 'legacy source' })]);
    let lookup = (await lookupWords(db, ['gato']))[0];
    assert.deepEqual(lookup.analyses[0].meanings, [common, regional]);
    assert.equal(wordResponse('gato', lookup).full, common);
    assert.equal(lookup.version, 'lexical-v3');
    // Corrections replace this source's order and definitions without losing
    // independently sourced evidence or duplicating senses on repeated import.
    await importLexical(db, [entry('gato', ['feline'], { source: 'independent source' })]);
    await importLexical(db, [entry('gato', [regional, common], { source: 'legacy source' })]);
    await importLexical(db, [entry('gato', [regional, common], { source: 'legacy source' })]);
    lookup = (await lookupWords(db, ['gato']))[0];
    assert.equal(lookup.analyses.length, 2);
    assert.deepEqual(lookup.analyses.find(a => a.source === 'legacy source').meanings, [regional, common]);
    assert.deepEqual(lookup.analyses.find(a => a.source === 'independent source').meanings, ['feline']);
  } finally { sqlite.close(); }
});

test('source dictionary analyses and senses roundtrip in order, including me and sí headlines', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    for (const migration of ['0001_initial.sql', '0002_lexical_corpus.sql', '0003_definition_order.sql', '0004_analysis_order.sql']) sqlite.exec(await readFile(new URL(`../translation-service/migrations/${migration}`, import.meta.url), 'utf8'));
    const db = adapter(sqlite);
    const seed = (await readFile(new URL('../data/spanish-seed-1500/lexicon.jsonl', import.meta.url), 'utf8')).trim().split('\n').map(JSON.parse);
    await importLexical(db, seed);
    const lookedUp = await lookupWords(db, seed.map(e => e.form));
    for (let i = 0; i < seed.length; i++) {
      assert.deepEqual(lookedUp[i].analyses, seed[i].analyses.map(a => ({ ...a, source: seed[i].source })), `source order for ${seed[i].form}`);
    }
    for (const form of ['me', 'sí', 'lo', 'nos']) {
      const source = seed.find(e => e.form === form);
      const result = lookedUp.find(e => e.form === form);
      assert.equal(wordResponse(form, result).full, source.analyses[0].meanings[0], `${form} headline preserves source order`);
    }
  } finally { sqlite.close(); }
});

test('large UTF-8 corpus streaming retains exact text across word boundaries', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'lectura-stream-'));
  try {
    const original = 'Árbol sí si año ano dámelo. '.repeat(10_000);
    const file = path.join(dir, 'corpus.txt'); await writeFile(file, original);
    const chunks = []; for await (const chunk of textChunks(file)) { assert.ok(chunk.length <= 16_000); chunks.push(chunk); }
    assert.ok(chunks.length > 10); assert.equal(chunks.join(''), original);
    assert.ok(chunks.slice(0, -1).every(chunk => !/[\p{L}\p{M}]$/u.test(chunk)));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
