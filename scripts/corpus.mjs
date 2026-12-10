import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { fileHash, textChunks } from './corpus-stream.mjs';

const [command, file] = process.argv.slice(2);
if (!['ingest', 'import', 'pending', 'stats', 'lookup'].includes(command)) {
  console.error('Usage: npm run corpus -- ingest TEXT.txt | import LEXICON.jsonl | pending | stats | lookup WORD');
  process.exit(1);
}
let runtime;
try { runtime = JSON.parse(await readFile(new URL('../.local/runtime.json', import.meta.url), 'utf8')); }
catch { throw new Error('Start npm run dev:local first.'); }
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(runtime.url).hostname)) throw new Error('Corpus tools only connect to a local service.');
async function request(endpoint, body, service = false) {
  const response = await fetch(`${runtime.url}${endpoint}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', [service ? 'x-service-token' : 'x-dictionary-import-token']: service ? runtime.serviceToken : runtime.importToken },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60_000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Request failed: ${response.status}`);
  return payload;
}
if (command === 'ingest') {
  if (!file) throw new Error('Supply a UTF-8 Spanish text file.');
  const digest = await fileHash(file);
  let chunks = 0;
  for await (const text of textChunks(file)) {
    await request('/v1/corpus/ingest', { source: `sha256:${digest}`, chunk: `stream-v1:${chunks}`, text });
    chunks++;
    if (chunks % 100 === 0) console.error(`Processed ${chunks} chunks. Rerunning safely resumes an interrupted import.`);
  }
  console.log(JSON.stringify({ chunks, ...(await request('/v1/corpus/stats')) }));
} else if (command === 'import') {
  if (!file) throw new Error('Supply a lexical JSONL file.');
  let batch = []; let imported = 0; let line = 0;
  for await (const text of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    line++; if (!text.trim()) continue;
    try { batch.push(JSON.parse(text)); } catch { throw new Error(`Invalid JSON on line ${line}; ${imported} earlier entries were imported. Correct the file and rerun.`); }
    if (batch.length === 25) { await request('/v1/lexicon/import', { entries: batch }); imported += batch.length; batch = []; }
  }
  if (batch.length) { await request('/v1/lexicon/import', { entries: batch }); imported += batch.length; }
  console.log(JSON.stringify({ imported }));
} else if (command === 'pending') {
  let offset = 0;
  do {
    const page = await request(`/v1/corpus/pending?limit=500&offset=${offset}`);
    for (const entry of page.entries) console.log(JSON.stringify(entry));
    offset = page.nextOffset;
  } while (offset !== null);
} else if (command === 'lookup') {
  if (!file) throw new Error('Supply a Spanish word.');
  console.log(JSON.stringify(await request('/v1/words/lookup', { forms: [file] }, true), null, 2));
} else console.log(JSON.stringify(await request('/v1/corpus/stats'), null, 2));
