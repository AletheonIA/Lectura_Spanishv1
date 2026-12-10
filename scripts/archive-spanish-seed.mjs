import { mkdir, readFile, copyFile, writeFile } from 'node:fs/promises';
const local = new URL('../.local/seed-1500/', import.meta.url);
const destination = new URL('../data/spanish-seed-1500/', import.meta.url);
await mkdir(destination, { recursive: true });
for (const name of ['lexicon.jsonl', 'report.json', 'selection.json', 'excluded.json', 'verification.json']) await copyFile(new URL(name, local), new URL(name, destination));
const rows = (await readFile(new URL('lexicon.jsonl', local), 'utf8')).trim().split('\n').map(JSON.parse);
const words = [...new Set(rows.flatMap(row => [row.form, ...row.analyses.map(a => a.lemma)]))].sort();
await writeFile(new URL('source-pages.json', destination), JSON.stringify(words.map(word => ({ word, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}#Spanish` })), null, 2) + '\n');
console.log('Archived the reusable seed, source pages and validation reports.');
