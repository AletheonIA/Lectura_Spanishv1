import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const seed = new URL('../data/spanish-seed-1500/', import.meta.url);
const entries = (await readFile(new URL('lexicon.jsonl', seed), 'utf8')).trim().split('\n').map(JSON.parse);
const runtime = JSON.parse(await readFile(new URL('../.local/runtime.json', import.meta.url), 'utf8'));
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(runtime.url).hostname));
assert.equal(entries.length, 1500);
assert.equal(new Set(entries.map(e => e.form)).size, 1500);
let verified = 0;
for (let i = 0; i < entries.length; i += 50) {
  const batch = entries.slice(i, i + 50);
  const response = await fetch(`${runtime.url}/v1/words/lookup`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': runtime.serviceToken },
    body: JSON.stringify({ forms: batch.map(e => e.form) }), signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.entries.length, batch.length);
  for (const expected of batch) {
    const actual = data.entries.find(e => e.form === expected.form);
    assert.equal(actual.status, 'found', expected.form);
    assert.equal(actual.kind, 'word');
    const canonical = analyses => analyses.map(a => JSON.stringify({ lemma: a.lemma, partOfSpeech: a.partOfSpeech, grammar: a.grammar, meanings: [...a.meanings].sort() })).sort();
    assert.deepEqual(canonical(actual.analyses), canonical(expected.analyses), expected.form);
    verified++;
  }
}
const samples = [];
for (const word of ['sí', 'si', 'él', 'el', 'fui', 'estaban', 'banco', 'tengo', 'casa', 'año']) {
  const response = await fetch('http://127.0.0.1:3000/api/translate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: word, context: `Otro contexto para ${word}.`, mode: 'selection' }), signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, word);
  const result = await response.json();
  assert.equal(result.kind, 'word'); assert.equal(result.status, 'found');
  assert.equal('contextualTranslation' in result, false);
  samples.push({ word, analyses: result.words.length, lemmas: [...new Set(result.words.map(w => w.lemma))] });
}
const report = { verifiedWords: verified, readerSamples: samples, verifiedAt: new Date().toISOString(), liveModelCalls: 0 };
await writeFile(new URL('../.local/seed-verification.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
