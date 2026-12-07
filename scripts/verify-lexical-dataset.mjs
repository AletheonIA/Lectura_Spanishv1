import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { wordResponse } from '../app/api/translate/word-response.ts';

const directory = path.resolve(process.argv[2] || 'data/spanish-expanded-10000');
const entries = (await readFile(path.join(directory, 'lexicon.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
assert.equal(new Set(entries.map(e => e.form)).size, entries.length);
const runtime = JSON.parse(await readFile(new URL('../.local/runtime.json', import.meta.url), 'utf8'));
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(runtime.url).hostname));
let verified = 0;
const canonical = analyses => analyses.map(a => JSON.stringify({ lemma: a.lemma, partOfSpeech: a.partOfSpeech, grammar: a.grammar, meanings: a.meanings }));
for (let i = 0; i < entries.length; i += 50) {
  const batch = entries.slice(i, i + 50);
  const response = await fetch(`${runtime.url}/v1/words/lookup`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-service-token': runtime.serviceToken },
    body: JSON.stringify({ forms: batch.map(e => e.form) }), signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  for (const expected of batch) {
    const actual = result.entries.find(e => e.form === expected.form);
    assert.equal(actual?.status, 'found', expected.form);
    // Other source groups remain independent; verify this dataset exactly, including sense order.
    assert.deepEqual(canonical(actual.analyses.filter(a => a.source === expected.source)), canonical(expected.analyses), expected.form);
    verified++;
  }
}
const readerSamples = [];
for (const word of ['al', 'del', 'me', 'nos', 'lo', 'ellos', 'sí', 'si', 'él', 'el', 'fui', 'estaban', 'gato', 'tengo', 'tener', 'banco']) {
  const response = await fetch('http://127.0.0.1:3000/api/translate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: word, context: `Otro contexto para ${word}.`, mode: 'selection' }), signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, 200, word);
  const result = await response.json();
  assert.equal(result.kind, 'word', word);
  assert.equal(result.status, 'found', word);
  assert.equal('contextualTranslation' in result, false);
  const expected = entries.find(e => e.form === word);
  const expectedResponse = wordResponse(word, { kind: 'word', status: 'found', form: word, analyses: expected.analyses.map(a => ({ ...a, source: expected.source })), version: result.version });
  assert.equal(result.full, expectedResponse.full, word);
  assert.deepEqual(result.words, expectedResponse.words, word);
  readerSamples.push({ word, words: result.words });
}
const report = { verifiedWords: verified, senseOrderVerified: true, analysisOrderVerified: true, readerSamples, verifiedAt: new Date().toISOString(), liveModelCalls: 0 };
await writeFile(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ verifiedWords: verified, senseOrderVerified: true, readerSamples: readerSamples.length, liveModelCalls: 0 }));
