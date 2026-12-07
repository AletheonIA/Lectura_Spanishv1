import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Transform } from 'node:stream';
import { normalize, isSpanishWord, convertWord } from './kaikki-converter.mjs';
import { validateLexicalInput } from '../translation-service/src/lexical.ts';

// Read only the retained, pinned bilingual source. Corpus text ranks needs;
// it is never used to invent dictionary meanings.
export async function loadDictionarySource(directory = new URL('../.local/sources/', import.meta.url), log = () => {}) {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8'));
  const dictionary = manifest.find(source => source.name === 'kaikki-spanish.jsonl.gz');
  const frequencySource = manifest.find(source => source.name === 'es-frequency.txt');
  if (!dictionary || !frequencySource) throw new Error('Pinned dictionary source manifest is incomplete.');
  const check = (source, bytes, digest) => {
    if (bytes !== source.uncompressedBytes || digest !== source.uncompressedSha256) throw new Error(`Integrity mismatch for ${source.name}. No entries may be imported.`);
  };
  const frequencyBytes = await readFile(new URL(frequencySource.name, directory));
  check(frequencySource, frequencyBytes.length, createHash('sha256').update(frequencyBytes).digest('hex'));
  const frequency = frequencyBytes.toString('utf8').split(/\r?\n/u).flatMap((line, index) => {
    const [word, count] = line.split(' ');
    const form = normalize(word || '');
    return isSpanishWord(form) && Number(count) > 0 ? [{ form, count: Number(count), rank: index + 1 }] : [];
  });
  const records = new Map();
  let rows = 0, bytes = 0;
  const hash = createHash('sha256');
  const meter = new Transform({ transform(chunk, _encoding, callback) { hash.update(chunk); bytes += chunk.length; callback(null, chunk); } });
  const input = createReadStream(new URL(dictionary.name, directory));
  const unzip = createGunzip();
  input.on('error', error => unzip.destroy(error));
  unzip.on('error', error => meter.destroy(error));
  for await (const line of createInterface({ input: input.pipe(unzip).pipe(meter), crlfDelay: Infinity })) {
    const entry = JSON.parse(line); rows++;
    if (entry.lang_code !== 'es' || !isSpanishWord(entry.word)) continue;
    const form = normalize(entry.word);
    if (!records.has(form)) records.set(form, []);
    records.get(form).push({ word: entry.word, pos: entry.pos, tags: entry.tags,
      senses: (entry.senses ?? []).map(sense => ({ glosses: sense.glosses, raw_glosses: sense.raw_glosses, tags: sense.tags, form_of: sense.form_of, alt_of: sense.alt_of })) });
    if (rows % 100_000 === 0) log(`Read ${rows.toLocaleString('en-US')} pinned dictionary records`);
  }
  check(dictionary, bytes, hash.digest('hex'));
  log(`Verified ${rows.toLocaleString('en-US')} source records against the retained checksum`);
  const cache = new Map();
  return {
    frequency,
    fingerprint: dictionary.uncompressedSha256,
    entry(form) {
      form = normalize(form);
      if (!cache.has(form)) {
        const source = `English Wiktionary contributors via Kaikki/Wiktextract; CC-BY-SA-4.0; snapshot ${dictionary.uncompressedSha256.slice(0, 16)}; https://en.wiktionary.org/wiki/${encodeURIComponent(form)}#Spanish`;
        const entry = convertWord(form, records, source);
        cache.set(form, entry && validateLexicalInput(entry) ? entry : null);
      }
      return cache.get(form);
    },
  };
}
