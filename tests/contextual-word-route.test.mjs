import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Match the bundler's extensionless TypeScript imports without loading the
// Cloudflare-only production entry point in Node.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') return nextResolve('next/server.js', context);
    try { return nextResolve(specifier, context); }
    catch (error) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

test('translation API separates explicit passage preparation from every word lookup', async (t) => {
  const originalUrl = process.env.LECTURA_TRANSLATION_SERVICE_URL;
  const originalToken = process.env.LECTURA_TRANSLATION_SERVICE_TOKEN;
  process.env.LECTURA_TRANSLATION_SERVICE_URL = 'https://dictionary.test';
  process.env.LECTURA_TRANSLATION_SERVICE_TOKEN = 'test-only';
  t.after(() => {
    if (originalUrl === undefined) delete process.env.LECTURA_TRANSLATION_SERVICE_URL;
    else process.env.LECTURA_TRANSLATION_SERVICE_URL = originalUrl;
    if (originalToken === undefined) delete process.env.LECTURA_TRANSLATION_SERVICE_TOKEN;
    else process.env.LECTURA_TRANSLATION_SERVICE_TOKEN = originalToken;
  });
  const { POST } = await import('../app/api/translate/route.ts');
  hooks.deregister();
  const grammar = { gender: null, number: null, tense: null, mood: null, person: null };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    if (url === 'https://dictionary.test/v1/words/lookup') return Response.json({ entries: [{
      kind: 'word', status: 'found', form: 'banco', version: 'fixture',
      analyses: [{ lemma: 'banco', partOfSpeech: 'noun', grammar, meanings: ['bank', 'bench'], source: 'fixture' }],
    }] });
    assert.equal(url, 'https://dictionary.test/v1/translate');
    assert.equal(body.text, 'banco');
    assert.equal(body.passage, true);
    if (body.context.includes('desconocido')) return Response.json({ error: 'Context translation is disabled.' }, { status: 503 });
    const meaning = body.context.includes('senté') ? 'bench' : 'bank';
    return Response.json({ model: 'fixture', analysis: {
      selectionType: 'word', contextualTranslation: meaning, literalTranslation: null, isIdiom: false,
      phraseExplanation: null, teachingExplanation: null, confidence: 'high', uncertaintyNote: null,
      tokens: [{ surface: 'banco', lemma: 'banco', standaloneMeaning: 'bank', contextualMeaning: meaning, partOfSpeech: 'noun', grammar }],
      translationSegments: [{ text: meaning, sourceTokenIndices: [0] }],
    } });
  });
  const send = body => POST(new Request('http://localhost/api/translate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }));

  const bank = { text: 'banco', context: 'Deposité dinero en el banco.', mode: 'passage' };
  let response = await send(bank);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).full, 'bank');
  assert.equal(calls.length, 1);
  response = await send({ ...bank, context: 'Me senté en el banco.' });
  const bench = await response.json();
  assert.equal(bench.full, 'bench');
  assert.equal(bench.words.length, 1);
  assert.equal(bench.words[0].contextualMeaning, 'bench');
  assert.equal(bench.kind, undefined);
  assert.equal((await (await send(bank)).json()).cacheHit, true);
  assert.equal(calls.length, 2);
  for (const body of [{ text: 'banco', mode: 'selection' }, { ...bank, mode: 'selection' }, { ...bank, mode: 'details' }]) {
    const dictionary = await (await send(body)).json();
    assert.equal(dictionary.kind, 'word');
    assert.deepEqual(dictionary.words[0].meanings, ['bank', 'bench']);
    assert.equal(calls.at(-1).url, 'https://dictionary.test/v1/words/lookup');
  }
  response = await send({ ...bank, context: 'Un banco desconocido.' });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /disabled/);
});
