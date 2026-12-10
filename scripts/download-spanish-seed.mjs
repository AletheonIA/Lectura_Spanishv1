import { mkdir, writeFile, rename } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { createHash } from 'node:crypto';

const directory = new URL('../.local/sources/', import.meta.url);
await mkdir(directory, { recursive: true });
const sources = [
  { name: 'es-frequency.txt', url: 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2016/es/es_50k.txt', license: 'CC-BY-SA-4.0', attribution: 'Hermit Dave / FrequencyWords, OpenSubtitles 2016' },
  { name: 'kaikki-spanish.jsonl.gz', url: 'https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl', license: 'CC-BY-SA-4.0', attribution: 'English Wiktionary contributors; Kaikki.org / Wiktextract', gzip: true },
];
const manifest = [];
for (const source of sources) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(900_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed: ${response.status} ${source.url}`);
  const hash = createHash('sha256'); let bytes = 0; let last = Date.now();
  const meter = new Transform({ transform(chunk, encoding, callback) {
    hash.update(chunk); bytes += chunk.length;
    if (Date.now() - last > 20_000) { console.log(`${source.name}: ${Math.round(bytes / 1_000_000)} MB received`); last = Date.now(); }
    callback(null, chunk);
  } });
  const temporary = new URL(`${source.name}.part`, directory);
  const stages = [Readable.fromWeb(response.body), meter];
  if (source.gzip) stages.push(createGzip({ level: 1 }));
  stages.push(createWriteStream(temporary));
  await pipeline(stages);
  await rename(temporary, new URL(source.name, directory));
  manifest.push({ ...source, downloadedAt: new Date().toISOString(), lastModified: response.headers.get('last-modified'), uncompressedBytes: bytes, uncompressedSha256: hash.digest('hex') });
  console.log(`Saved ${source.name}: ${bytes} uncompressed bytes`);
}
await writeFile(new URL('manifest.json', directory), JSON.stringify(manifest, null, 2) + '\n');
