import test from 'node:test';
import assert from 'node:assert/strict';
import { grammarGuide } from '../app/grammar-guide.ts';
import { wordResponse } from '../app/api/translate/word-response.ts';

test('explains only supplied grammar and preserves ambiguous person values', () => {
  assert.deepEqual(grammarGuide({ tense: null, gender: null }), []);
  const guide = grammarGuide({ tense: 'imperfect', person: 'first-person / third-person' });
  assert.equal(guide.length, 2);
  assert.match(guide[0].explanation, /past habits/);
  assert.match(guide[1].explanation, /speaker/);
  assert.match(guide[1].explanation, /usted/);
});
test('compact word response keeps every sense and prefers direct lemma over an inflection', () => {
  const response = wordResponse('banco', { kind: 'word', status: 'found', form: 'banco', version: 'test', analyses: [
    { lemma: 'bancar', partOfSpeech: 'verb', grammar: { tense: 'present' }, meanings: ['support (base meaning)'], source: 'test' },
    { lemma: 'banco', partOfSpeech: 'noun', grammar: { gender: 'masculine' }, meanings: ['bank', 'bench', 'pew', 'shoal'], source: 'test' },
  ] });
  assert.equal(response.full, 'bank');
  assert.deepEqual(response.words[0].meanings, ['bank', 'bench', 'pew', 'shoal']);
  assert.equal(response.words[1].lemma, 'bancar');
  assert.deepEqual(response.words[0].grammar, { gender: 'masculine' });
  assert.equal('contextualTranslation' in response, false);
});

test('word response preserves pronoun alternatives and particle before reflexive pronoun', () => {
  const analysis = (lemma, partOfSpeech, meaning) => ({ lemma, partOfSpeech, grammar: {}, meanings: [meaning], source: 'test' });
  const lookup = (form, analyses) => ({ kind: 'word', status: 'found', form, version: 'test', analyses });
  const me = wordResponse('me', lookup('me', [analysis('yo', 'pronoun', 'me'), analysis('me', 'pronoun', 'emphatic or expletive usage')]));
  assert.equal(me.full, 'me');
  assert.deepEqual(me.words.map(w => w.lemma), ['yo', 'me']);
  const si = wordResponse('sí', lookup('sí', [analysis('sí', 'particle', 'yes'), analysis('sí', 'pronoun', 'himself or herself')]));
  assert.equal(si.full, 'yes');
  assert.deepEqual(si.words.map(w => w.partOfSpeech), ['particle', 'pronoun']);
});
