import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve(process.argv[2] || 'data/spanish-expanded-10000');
const parse = text => text.trim().split('\n').map(JSON.parse);
const previous = parse(await readFile(new URL('../data/spanish-seed-1500/lexicon.jsonl', import.meta.url), 'utf8'));
const replacement = parse(await readFile(path.join(directory, 'lexicon.jsonl'), 'utf8'));
const identities = new Set(replacement.map(e => JSON.stringify([e.form, e.source])));
const quarantined = previous.filter(e => !identities.has(JSON.stringify([e.form, e.source]))).map(e => ({ ...e, reviewStatus: 'unreviewed' }));
await writeFile(path.join(directory, 'quarantined-starter.jsonl'), quarantined.map(e => JSON.stringify(e)).join('\n') + (quarantined.length ? '\n' : ''));
console.log(JSON.stringify({ quarantinedStarterForms: quarantined.length, forms: quarantined.map(e => e.form) }));
