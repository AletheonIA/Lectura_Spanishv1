import { createReadStream } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { resolve } from 'node:path';
import { normalize, isSpanishWord, convertWord } from './kaikki-converter.mjs';
import { validateLexicalInput } from '../translation-service/src/lexical.ts';

const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const target = Number(option('--target') ?? 1500);
if (!Number.isSafeInteger(target) || target < 1 || target > 50000) throw new Error('--target must be an integer from 1 to 50000');
const sources = new URL('../.local/sources/', import.meta.url);
const out = option('--output') ? resolve(option('--output')) : new URL(`../.local/seed-${target}/`, import.meta.url);
const output = name => typeof out === 'string' ? resolve(out, name) : new URL(name, out);
await mkdir(out, { recursive: true });
const manifest = JSON.parse(await readFile(new URL('manifest.json', sources), 'utf8'));
const dictionary = manifest.find(s => s.name === 'kaikki-spanish.jsonl.gz');
const frequencySource = manifest.find(s => s.name === 'es-frequency.txt');
if (!dictionary || !frequencySource) throw new Error('Pinned source manifest incomplete');
const frequencyBytes = await readFile(new URL('es-frequency.txt', sources));
function check(source, bytes, digest) {
  if (bytes !== source.uncompressedBytes || digest !== source.uncompressedSha256) throw new Error(`Integrity mismatch for ${source.name}; no dataset emitted`);
}
check(frequencySource, frequencyBytes.length, createHash('sha256').update(frequencyBytes).digest('hex'));
const frequency = frequencyBytes.toString('utf8').split(/\r?\n/u).map((line, index) => {
  const [word, count] = line.split(' '); return { form: normalize(word || ''), count: Number(count), rank: index + 1 };
}).filter(row => isSpanishWord(row.form) && Number.isFinite(row.count) && row.count > 0);
const records = new Map(); let rows = 0; let dictionaryBytes = 0;
const hash = createHash('sha256');
const meter = new Transform({ transform(chunk, encoding, callback) { hash.update(chunk); dictionaryBytes += chunk.length; callback(null, chunk); } });
const stream = createReadStream(new URL(dictionary.name, sources)).pipe(createGunzip()).pipe(meter);
// Keep source evidence needed for morphology and qualified meanings; omit examples/audio.
for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
  const entry = JSON.parse(line); rows++;
  if (entry.lang_code !== 'es' || !isSpanishWord(entry.word)) continue;
  const word = normalize(entry.word);
  if (!records.has(word)) records.set(word, []);
  records.get(word).push({ word: entry.word, pos: entry.pos, tags: entry.tags, raw_tags: entry.raw_tags, qualifier: entry.qualifier, forms: entry.forms,
    senses: (entry.senses ?? []).map(s => ({ id: s.id, glosses: s.glosses, raw_glosses: s.raw_glosses, tags: s.tags, raw_tags: s.raw_tags, qualifier: s.qualifier, info_templates: s.info_templates, topics: s.topics, form_of: s.form_of, alt_of: s.alt_of })) });
  if (rows % 200_000 === 0) console.log(`Processed ${rows} dictionary records`);
}
check(dictionary, dictionaryBytes, hash.digest('hex'));
const provenance = form => `English Wiktionary contributors via Kaikki/Wiktextract; CC-BY-SA-4.0; snapshot ${dictionary.uncompressedSha256.slice(0, 16)}; https://en.wiktionary.org/wiki/${encodeURIComponent(form)}#Spanish`;
const selected = []; const excluded = []; const selectedForms = new Set();
for (const row of frequency) {
  if (selectedForms.has(row.form)) continue;
  const converted = convertWord(row.form, records, provenance(row.form));
  if (!converted || !validateLexicalInput(converted)) { excluded.push({ ...row, reason: 'No supported, validated dictionary analysis' }); continue; }
  selected.push({ ...row, kind: 'frequency', entry: converted }); selectedForms.add(row.form);
  if (selected.length === target) break;
}
if (selected.length !== target) throw new Error(`Only ${selected.length} valid words found; no dataset emitted`);
const frequencySelected = selected.length;
// Expansion includes attested lemma records, never algorithmically invented lemmas.
if (target > 1500 || args.includes('--include-lemmas')) {
  const lemmas = [...new Set(selected.flatMap(s => s.entry.analyses.map(a => a.lemma)))].sort();
  for (const form of lemmas) {
    if (selectedForms.has(form)) continue;
    const entry = convertWord(form, records, provenance(form));
    if (!entry || !validateLexicalInput(entry) || !entry.analyses.some(a => a.lemma === form)) {
      excluded.push({ form, reason: 'Linked lemma lacks a validated direct dictionary entry' }); continue;
    }
    selected.push({ form, kind: 'linked-lemma', entry }); selectedForms.add(form);
  }
}
const tokens = frequency.reduce((n, row) => n + row.count, 0);
const coveredTokens = frequency.reduce((n, row) => n + (selectedForms.has(row.form) ? row.count : 0), 0);
const report = { targetFrequencyForms: target, frequencyForms: frequencySelected, linkedLemmaForms: selected.length - frequencySelected,
  words: selected.length, distinctLemmas: new Set(selected.flatMap(s => s.entry.analyses.map(a => a.lemma))).size,
  analyses: selected.reduce((n, s) => n + s.entry.analyses.length, 0), definitions: selected.reduce((n, s) => n + s.entry.analyses.reduce((a, b) => a + b.meanings.length, 0), 0),
  lastFrequencyRank: selected[frequencySelected - 1].rank, excluded: excluded.length, sourceRecords: rows, sourceManifest: manifest,
  sourceIntegrityVerified: true, frequencyListCoverage: { eligibleForms: frequency.length, eligibleTokens: tokens, coveredTokens, weightedPercent: 100 * coveredTokens / tokens, uniqueCoveredForms: frequency.filter(r => selectedForms.has(r.form)).length },
  meaningLimitAnalyses: selected.flatMap(s => s.entry.analyses.filter(a => a.meanings.length === 20).map(a => ({ form: s.form, lemma: a.lemma, partOfSpeech: a.partOfSpeech }))),
  policy: 'Source-backed automatic validation with linguistic regression audit, not individual human review. Inflections preserve attested grammar and labelled base meanings. Coverage refers only to the pinned subtitle frequency list, not all Spanish. Analyses at the 20-meaning cap are reported as potential truncation.' };
await writeFile(output('lexicon.jsonl'), selected.map(s => JSON.stringify(s.entry)).join('\n') + '\n');
await writeFile(output('selection.json'), JSON.stringify(selected.map(({ form, rank, count, kind }) => ({ form, rank, count, kind })), null, 2) + '\n');
await writeFile(output('excluded.json'), JSON.stringify(excluded, null, 2) + '\n');
await writeFile(output('report.json'), JSON.stringify(report, null, 2) + '\n');
const words = [...new Set(selected.flatMap(s => [s.form, ...s.entry.analyses.map(a => a.lemma)]))].sort();
await writeFile(output('source-pages.json'), JSON.stringify(words.map(word => ({ word, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}#Spanish` })), null, 2) + '\n');
const { meaningLimitAnalyses, ...summary } = report;
console.log(JSON.stringify({ ...summary, potentialMeaningCapAnalyses: meaningLimitAnalyses.length }, null, 2));
