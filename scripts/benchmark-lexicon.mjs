import { DatabaseSync } from 'node:sqlite';
import { readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { lookupWords } from '../translation-service/src/lexical.ts';

const directory = new URL('../.local/state/v3/d1/miniflare-D1DatabaseObject/', import.meta.url);
let database;
for (const name of await readdir(directory)) {
  if (!name.endsWith('.sqlite') || name === 'metadata.sqlite') continue;
  const candidate = new DatabaseSync(new URL(name, directory), { readOnly: true });
  if (candidate.prepare("SELECT name FROM sqlite_master WHERE name='word_forms'").get()) { database = candidate; break; }
  candidate.close();
}
if (!database) throw new Error('No local lexical database found.');
try {
  const forms = database.prepare('SELECT form FROM word_forms ORDER BY form').all().map(row => row.form);
  let newRows = 0; let newBytes = 0;
  const adapter = { prepare(sql) { let args = []; return { bind(...values) { args = values; return this; }, async all() {
    const results = database.prepare(sql).all(...args);
    newRows += results.length; newBytes += Buffer.byteLength(JSON.stringify(results));
    return { results };
  } }; } };
  const actual = await lookupWords(adapter, forms);
  let oldRows = 0; let oldBytes = 0; const expected = [];
  for (let i = 0; i < forms.length; i += 50) {
    const batch = forms.slice(i, i + 50);
    const rows = database.prepare(`SELECT w.form,a.id,l.lemma,l.part_of_speech AS partOfSpeech,a.grammar_json AS grammarJson,a.source,d.meaning
      FROM word_forms w JOIN form_analyses a ON a.form_id=w.id JOIN lemmas l ON l.id=a.lemma_id JOIN definitions d ON d.analysis_id=a.id
      WHERE w.language='es' AND d.target_language='en' AND a.review_status='reviewed' AND w.form IN (${batch.map(() => '?').join(',')}) ORDER BY w.form,a.id,d.meaning`).all(...batch);
    oldRows += rows.length; oldBytes += Buffer.byteLength(JSON.stringify(rows));
    expected.push(...rows.map(r => JSON.stringify([r.form,r.lemma,r.partOfSpeech,r.grammarJson,r.source,r.meaning])));
  }
  const observed = actual.flatMap(word => word.analyses.flatMap(a => a.meanings.map(m => JSON.stringify([word.form,a.lemma,a.partOfSpeech,JSON.stringify(a.grammar),a.source,m]))));
  assert.deepEqual(observed.sort(), expected.sort());
  console.log(JSON.stringify({ words: forms.length, identicalDefinitions: observed.length, before: { rows: oldRows, bytes: oldBytes }, after: { rows: newRows, bytes: newBytes }, databaseResultBytesReduction: `${((1 - newBytes / oldBytes) * 100).toFixed(1)}%` }, null, 2));
} finally { database.close(); }
