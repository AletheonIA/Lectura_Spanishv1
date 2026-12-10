import test from 'node:test';
import assert from 'node:assert/strict';
import { convertWord, grammarFromTags, cleanGloss } from '../scripts/kaikki-converter.mjs';

test('dictionary converter preserves accents, particle meanings and explicit grammar', () => {
  const records = new Map([
    ['sí', [{ word: 'sí', pos: 'particle', senses: [{ glosses: ['yes'] }] }]],
    ['el', [{ word: 'el', pos: 'article', senses: [{ glosses: ['masculine singular definite article; the'] }, { glosses: ['feminine singular definite article before stressed a'] }] }]],
  ]);
  assert.equal(convertWord('si', records, 'fixture'), null);
  assert.equal(convertWord('sí', records, 'fixture').analyses[0].meanings[0], 'yes');
  assert.equal(convertWord('el', records, 'fixture').analyses.length, 2);
  assert.equal(convertWord('el', records, 'fixture').analyses[0].grammar.gender, 'masculine');
  assert.equal(convertWord('el', records, 'fixture').analyses[1].grammar.gender, 'feminine');
});
test('resolves both fui lemmas and labels inherited meanings without inventing a translation', () => {
  const records = new Map(['ser', 'ir'].map((word, i) => [word, [{ word, pos: 'verb', senses: [{ glosses: [i ? 'to go' : 'to be'] }] }]]));
  records.set('fui', [{ word: 'fui', pos: 'verb', senses: ['ser', 'ir'].map(word => ({ form_of: [{ word }], tags: ['form-of', 'first-person', 'singular', 'preterite', 'indicative'], glosses: [`inflection of ${word}`] })) }]);
  const entry = convertWord('fui', records, 'fixture');
  assert.deepEqual(entry.analyses.map(a => a.lemma), ['ser', 'ir']);
  assert.equal(entry.analyses[0].meanings[0], 'to be (base meaning)');
  assert.equal(entry.analyses[0].grammar.tense, 'preterite');
});
test('quarantines unresolved references and obsolete senses; preserves hierarchy and register', () => {
  const records = new Map([['prueba', [{ word: 'prueba', pos: 'noun', senses: [
    { form_of: [{ word: 'missing' }], glosses: ['plural of missing'] },
    { tags: ['obsolete'], glosses: ['old interpretation'] },
    { tags: ['slang'], glosses: ['general meaning', 'specific meaning'] },
  ] }]]]);
  assert.deepEqual(convertWord('prueba', records, 'fixture').analyses[0].meanings, ['(slang) general meaning — specific meaning']);
  assert.equal(cleanGloss('plural of missing'), null);
  assert.equal(grammarFromTags(['first-person', 'third-person']).person, 'first-person / third-person');
});

test('source-backed object pronouns retain form-specific meanings rather than nominative base glosses', () => {
  const records = new Map([
    ['yo', [{ word: 'yo', pos: 'pron', senses: [{ glosses: ['I'] }] }]],
    ['me', [{ word: 'me', pos: 'pron', senses: [
      { tags: ['accusative', 'form-of'], form_of: [{ word: 'yo', extra: 'me' }], glosses: ['accusative of yo: me'] },
      { tags: ['dative', 'form-of'], form_of: [{ word: 'yo', extra: 'to me, for me' }], glosses: ['dative of yo: to me, for me'] },
      { tags: ['reflexive', 'form-of'], form_of: [{ word: 'yo', extra: 'myself' }], glosses: ['reflexive of yo: myself'] },
    ] }]],
    ['lo', [{ word: 'lo', pos: 'pron', senses: [{ tags: ['accusative', 'form-of'], form_of: [{ word: 'él and usted' }], glosses: ['accusative of él and usted; him, you (formal), it, that'] }] }]],
  ]);
  const me = convertWord('me', records, 'fixture');
  assert.equal(me.analyses[0].lemma, 'yo');
  assert.deepEqual(me.analyses[0].meanings, ['accusative of yo: me', 'dative of yo: to me, for me', 'reflexive of yo: myself']);
  assert.equal(convertWord('lo', records, 'fixture').analyses[0].lemma, 'lo');
  assert.ok(convertWord('lo', records, 'fixture').analyses[0].meanings[0].includes('him, you (formal), it, that'));
});

test('contractions use direct source glosses even when component references have a different POS', () => {
  const records = new Map([
    ['al', [{ word: 'al', pos: 'contraction', senses: [{ tags: ['alt-of', 'contraction'], alt_of: [{ word: 'a' }], glosses: ['contraction of a + el, literally “at the, to the”'] }] }]],
    ['del', [{ word: 'del', pos: 'contraction', senses: [{ glosses: ['of the, from the (+ a masculine noun in singular).'] }] }]],
  ]);
  assert.equal(convertWord('al', records, 'fixture').analyses[0].partOfSpeech, 'contraction');
  assert.equal(convertWord('del', records, 'fixture').analyses[0].meanings[0], 'of the, from the (+ a masculine noun in singular).');
});

test('raw hierarchy preserves construction and negation restrictions inherited by an inflection', () => {
  const records = new Map([
    ['tener', [{ word: 'tener', pos: 'verb', senses: [{ glosses: ['to have to', 'must not'], raw_glosses: ['to have to [with que (+ infinitive)]', '(in the negative) must not'] }] }]],
    ['tengo', [{ word: 'tengo', pos: 'verb', senses: [{ tags: ['form-of', 'first-person', 'singular', 'present', 'indicative'], form_of: [{ word: 'tener' }], glosses: ['first-person singular present indicative of tener'] }] }]],
  ]);
  assert.equal(convertWord('tengo', records, 'fixture').analyses[0].meanings[0], 'to have to [with que (+ infinitive)] — (in the negative) must not (base meaning)');
});

test('generic parent inflection is omitted when detailed children carry identical meanings', () => {
  const records = new Map([
    ['ser', [{ word: 'ser', pos: 'verb', senses: [{ glosses: ['to be'] }] }]],
    ['sé', [{ word: 'sé', pos: 'verb', senses: [
      { tags: ['form-of'], form_of: [{ word: 'ser' }], glosses: ['inflection of ser'] },
      { tags: ['form-of', 'imperative', 'second-person', 'singular'], form_of: [{ word: 'ser' }], glosses: ['inflection of ser:', 'second-person singular imperative'] },
    ] }]],
  ]);
  const entry = convertWord('sé', records, 'fixture');
  assert.equal(entry.analyses.length, 1);
  assert.equal(entry.analyses[0].grammar.mood, 'imperative');
});

test('ellos uses its explicit source reference translation, never the singular base gloss', () => {
  const records = new Map([
    ['él', [{ word: 'él', pos: 'pron', senses: [{ glosses: ['he, him'] }] }]],
    ['ellos', [{ word: 'ellos', pos: 'pron', senses: [{ glosses: ['plural of él (“they, them”)'], tags: ['form-of', 'masculine', 'plural'], form_of: [{ word: 'él', extra: 'they, them' }] }] }]],
  ]);
  const entry = convertWord('ellos', records, 'fixture');
  assert.equal(entry.analyses[0].lemma, 'él');
  assert.equal(entry.analyses[0].grammar.number, 'plural');
  assert.deepEqual(entry.analyses[0].meanings, ['they, them']);
  records.get('ellos')[0].senses[0].form_of[0].extra = undefined;
  assert.equal(convertWord('ellos', records, 'fixture'), null);
});
