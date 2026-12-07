import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import worker from '../translation-service/src/index.ts';
import { importLexical } from '../translation-service/src/lexical.ts';
import { wordContextForSelection, selectionCacheKey } from '../app/selection-context.ts';

const grammar = { gender: null, number: null, tense: null, mood: null, person: null };

test('word context uses the actual occurrence and bounds long sentences around the selection', () => {
  const text = 'Fui al banco. Me senté en el banco. Luego salí.';
  const start = text.lastIndexOf('banco');
  const context = wordContextForSelection(text, 'banco', { start, end: start + 5 });
  assert.equal(context, 'Me senté en el banco.');
  assert.notEqual(selectionCacheKey('banco', context), selectionCacheKey('banco', 'Fui al banco.'));
  assert.equal(wordContextForSelection(text, 'banco', null), 'banco');
  const long = 'antes '.repeat(600) + 'banco ' + 'después '.repeat(600);
  const offset = long.indexOf('banco');
  const bounded = wordContextForSelection(long, 'banco', { start: offset, end: offset + 5 });
  assert.ok(bounded.length <= 2000);
  assert.ok(bounded.includes('banco'));
});

async function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const migration of ['0001_initial.sql', '0002_lexical_corpus.sql', '0003_definition_order.sql', '0004_analysis_order.sql']) {
    sqlite.exec(await readFile(new URL(`../translation-service/migrations/${migration}`, import.meta.url), 'utf8'));
  }
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async all() { return { results: sqlite.prepare(sql).all(...values) }; },
        async run() { return sqlite.prepare(sql).run(...values); },
      };
    },
    async batch(statements) { for (const statement of statements) await statement.run(); },
  };
  await importLexical(db, [{ form: 'banco', source: 'fixture', reviewStatus: 'reviewed', analyses: [
    { lemma: 'banco', partOfSpeech: 'noun', grammar, meanings: ['bank', 'bench'] },
  ] }]);
  const env = { DB: db, SERVICE_TOKEN: 'test', LECTURA_ALLOW_MODEL_REQUESTS: 'false', LECTURA_RATE_LIMIT_REQUESTS: '0' };
  const send = (body) => worker.fetch(new Request('https://example.test/v1/translate', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': 'test' }, body: JSON.stringify(body),
  }), env);
  return { sqlite, env, send };
}

test('word lookups remain standalone offline while explicit passage preparation reports unavailability', async () => {
  const { sqlite, send } = await fixture();
  try {
    const exact = await send({ text: 'banco', context: 'Me senté en el banco.' });
    assert.equal(exact.status, 200);
    assert.deepEqual((await exact.json()).lexical.analyses[0].meanings, ['bank', 'bench']);
    for (const text of ['banco', 'desconocidísima']) {
      const response = await send({ text, context: `Vi una ${text} ayer.`, passage: true });
      assert.equal(response.status, 503);
      const result = await response.json();
      assert.match(result.error, /disabled/);
      assert.equal('analysis' in result, false);
    }
    const details = await send({ text: 'banco', context: 'Me senté en el banco.', detail: true });
    assert.deepEqual((await details.json()).lexical.analyses[0].meanings, ['bank', 'bench']);
    const standalone = await send({ text: 'banco', context: 'banco.' });
    assert.equal((await standalone.json()).lexical.kind, 'word');
    assert.equal((await send({ text: 'banco', context: 'a'.repeat(2001) })).status, 413);
    assert.equal((await send({ text: 'banco', context: {} })).status, 400);
  } finally { sqlite.close(); }
});

test('explicit passage preparation stores aligned results separately for different contexts', async (t) => {
  const { sqlite, env, send } = await fixture();
  env.LECTURA_ALLOW_MODEL_REQUESTS = 'true';
  env.OPENAI_API_KEY = 'test-only';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const input = JSON.parse(JSON.parse(options.body).input);
    calls++;
    assert.deepEqual(input.expected_tokens, [input.selected_text]);
    assert.ok(input.surrounding_context.includes(input.selected_text));
    const meaning = input.selected_text === 'banco' ? (input.surrounding_context.includes('senté') ? 'bench' : 'bank') : 'unusual';
    return Response.json({ status: 'completed', output_text: JSON.stringify({
      selectionType: 'word', contextualTranslation: meaning, literalTranslation: null, isIdiom: false,
      phraseExplanation: null, teachingExplanation: null, confidence: 'high', uncertaintyNote: null,
      tokens: [{ surface: input.selected_text, lemma: input.selected_text, standaloneMeaning: meaning,
        contextualMeaning: meaning, partOfSpeech: 'noun', grammar }],
      translationSegments: [{ text: meaning, sourceTokenIndices: [0] }],
    }) });
  });
  try {
    const first = { text: 'banco', context: 'Deposité dinero en el banco.', passage: true };
    assert.equal((await (await send(first)).json()).analysis.contextualTranslation, 'bank');
    assert.equal((await (await send({ text: 'banco', context: 'Me senté en el banco.', passage: true })).json()).analysis.contextualTranslation, 'bench');
    assert.equal((await (await send(first)).json()).cacheHit, true);
    assert.equal(calls, 2);
    assert.equal((await (await send({ text: 'desconocidísima', context: 'Es una palabra desconocidísima.', passage: true })).json()).analysis.contextualTranslation, 'unusual');
    assert.equal(calls, 3);
    env.LECTURA_ALLOW_MODEL_REQUESTS = 'false';
    assert.equal((await (await send(first)).json()).analysis.contextualTranslation, 'bank');
    env.LECTURA_ALLOW_MODEL_REQUESTS = 'true';
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'unavailable' }, { status: 503 }));
    const failed = await send({ text: 'banco', context: 'Otro banco diferente.', passage: true });
    assert.equal(failed.status, 500);
    assert.equal('analysis' in await failed.json(), false);
  } finally { sqlite.close(); }
});
