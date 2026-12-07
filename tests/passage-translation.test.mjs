import test from 'node:test';
import assert from 'node:assert/strict';
import { passageChunks, preparedSelection, preparePassage, hasPreparedRange, MAX_PASSAGE_CHUNKS } from '../app/passage-translation.ts';
import { boundedSelectionContext } from '../app/selection-context.ts';
import { translateSelectedSpan } from '../app/selection-translation.ts';
import { hasPassageAlignment } from '../translation-service/src/passage.ts';
import { spanishWordPattern, selectionLimitError } from '../app/selection.mjs';

function response(text, full, segments) {
  const tokens = (text.match(spanishWordPattern) ?? []).map(surface => ({ surface, standaloneMeaning: 'dictionary alternative', contextualMeaning: 'contextual meaning' }));
  return { full, contextualTranslation: full, words: tokens.map(token => ({ source: token.surface, translation: token.contextualMeaning })), tokens, translationSegments: segments };
}

test('passage chunks preserve every source token, repeated occurrences, and service bounds', () => {
  const text = '¿Fui al banco?\n\nMe senté en el banco. ' + 'palabra '.repeat(100) + 'final.';
  const chunks = passageChunks(text);
  assert.deepEqual(chunks.flatMap(chunk => chunk.text.match(spanishWordPattern)), text.match(spanishWordPattern));
  for (const chunk of chunks) {
    assert.equal(text.slice(chunk.start, chunk.end), chunk.text);
    assert.equal(selectionLimitError(chunk.text), null);
    assert.ok(chunk.context.length <= 2000);
    assert.ok(chunk.context.includes(chunk.text));
  }
  assert.equal(chunks[0].text, '¿Fui al banco?');
  assert.equal(chunks[1].text, 'Me senté en el banco.');
  assert.throws(() => passageChunks('Hola. '.repeat(MAX_PASSAGE_CHUNKS + 1)), /shorter excerpt/);
  assert.throws(() => passageChunks('x'.repeat(501)), /too long/);
  const pdf = '— Page 1 —\nLa casa roja es grande.\n\n— Page 2 —\nHola mundo.';
  const pdfChunks = passageChunks(pdf);
  assert.deepEqual(pdfChunks.map(chunk => chunk.text), ['La casa roja es grande.', 'Hola mundo.']);
  assert.equal(pdfChunks[0].start, pdf.indexOf('La casa'));
});

test('span selection extracts natural English in English order, not standalone glosses', () => {
  const text = 'La casa roja es grande.';
  const segments = [
    { text: 'The ', sourceTokenIndices: [0] },
    { text: 'red ', sourceTokenIndices: [2] },
    { text: 'house ', sourceTokenIndices: [1] },
    { text: 'is ', sourceTokenIndices: [3] },
    { text: 'big.', sourceTokenIndices: [4] },
  ];
  const result = response(text, 'The red house is big.', segments);
  const chunks = [{ ...passageChunks(text)[0], result }];
  assert.equal(preparedSelection(chunks, { start: 3, end: 12 }).full, 'red house');
  assert.equal(preparedSelection(chunks, { start: 0, end: text.length }).full, 'The red house is big.');
  assert.equal(hasPassageAlignment(result, text.match(spanishWordPattern)), true);
  assert.equal(hasPassageAlignment({ ...result, translationSegments: [{ text: 'wrong', sourceTokenIndices: [9] }] }, text.match(spanishWordPattern)), false);
  assert.equal(hasPassageAlignment({ ...result, tokens: [...result.tokens].reverse() }, text.match(spanishWordPattern)), false);
  assert.equal(hasPassageAlignment({ ...result, translationSegments: segments.slice(1) }, text.match(spanishWordPattern)), false);
});

test('inseparable phrases and cross-section selections require a complete supported span', () => {
  const text = 'Tengo que estudiar.';
  const result = response(text, 'I have to study.', [
    { text: 'I have to ', sourceTokenIndices: [0, 1] },
    { text: 'study.', sourceTokenIndices: [2] },
  ]);
  const chunks = [{ ...passageChunks(text)[0], result }];
  assert.equal(preparedSelection(chunks, { start: 6, end: 17 }), null);
  assert.equal(preparedSelection(chunks, { start: 0, end: 9 }).full, 'I have to');
  assert.equal(preparedSelection(chunks, { start: 0, end: 30 }), null);
});

test('preparation requests each section once, stops on offline errors, and ignores aborted responses', async () => {
  const calls = [], progress = [];
  const controller = new AbortController();
  await preparePassage('Hola mundo. Adiós mundo.', controller.signal, state => progress.push(state), async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json(response(body.text, 'Hello world.', [{ text: 'Hello world.', sourceTokenIndices: [0, 1] }]));
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].mode, 'passage');
  assert.equal(progress.at(-1).pending, false);
  assert.equal(progress.at(-1).chunks.length, 2);
  const offline = [];
  let count = 0;
  await preparePassage('Hola mundo. Adiós mundo.', controller.signal, state => offline.push(state), async () => {
    count++;
    return Response.json({ error: 'Context translation is disabled.' }, { status: 503 });
  });
  assert.equal(count, 1);
  assert.match(offline.at(-1).error, /disabled/);
  const stale = [];
  await preparePassage('Hola mundo.', controller.signal, state => stale.push(state), async () => {
    controller.abort();
    return Response.json(response('Hola mundo.', 'Hello world.', [{ text: 'Hello world.', sourceTokenIndices: [0, 1] }]));
  });
  assert.equal(stale.length, 1);
  assert.equal(stale[0].completed, 0);
});

test('selections span prepared sentences and paragraphs without joining standalone glosses', () => {
  const source = 'Casa roja.\n\nCasa azul.';
  const chunks = passageChunks(source).map((chunk, index) => ({ ...chunk, result: response(chunk.text, index ? 'Blue house.' : 'Red house.', [
    { text: index ? 'Blue ' : 'Red ', sourceTokenIndices: [1] }, { text: 'house.', sourceTokenIndices: [0] },
  ]) }));
  const full = preparedSelection(chunks, { start: 0, end: source.length }, source);
  assert.equal(full.full, 'Red house.\n\nBlue house.');
  assert.equal(full.words.length, 4);
  assert.equal(hasPreparedRange(chunks, { start: 0, end: source.length }, source), true);
  const withoutStops = chunks.map(chunk => ({ ...chunk, result: { ...chunk.result, full: chunk.result.full.replace(/\.$/u, '') } }));
  assert.equal(preparedSelection(withoutStops, { start: 0, end: source.length }, source).full, 'Red house.\n\nBlue house');
  const missing = 'Casa roja. Falta algo. Casa azul.';
  const incomplete = [{ ...chunks[0] }, { ...chunks[1], start: missing.indexOf('Casa azul'), end: missing.length }];
  assert.equal(preparedSelection(incomplete, { start: 0, end: missing.length }, missing), null);
  assert.equal(hasPreparedRange(incomplete, { start: 0, end: missing.length }, missing), false);
});

test('context windows always retain the selected occurrence near the end of a long sentence', () => {
  const source = 'antes '.repeat(1000) + 'casa roja' + ' después'.repeat(1000);
  const start = source.indexOf('casa roja');
  const context = boundedSelectionContext(source, { start, end: start + 9 });
  assert.ok(context.length <= 2000);
  assert.ok(context.includes('casa roja'));
});

test('a selected-span fallback sends only the bounded selection, rejects mismatches, and honors cancellation', async () => {
  const controller = new AbortController();
  const calls = [];
  const request = async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ full: 'red house', words: [{ source: 'casa', translation: 'house' }, { source: 'roja', translation: 'red' }] });
  };
  const translated = await translateSelectedSpan('casa roja', 'La casa roja es grande.', controller.signal, request);
  assert.equal(translated.full, 'red house');
  assert.deepEqual(calls, [{ text: 'casa roja', context: 'La casa roja es grande.', mode: 'selection' }]);
  await assert.rejects(translateSelectedSpan('casa roja', 'La casa roja.', controller.signal, async () => Response.json({ full: 'wrong', words: [] })), /did not match/);
  await assert.rejects(translateSelectedSpan('casa '.repeat(41), 'context', controller.signal, request), /40 words/);
  await assert.rejects(translateSelectedSpan('casa roja', 'La casa roja.', controller.signal, async () => {
    controller.abort(); return Response.json(translated);
  }), /abort/iu);
  assert.equal(calls.length, 1);
});
