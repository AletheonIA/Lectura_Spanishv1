import type { GrammarAnalysis, ServiceEnv } from './types.ts';

export const LEXICAL_VERSION = 'lexical-v3';
export const normalizeForm = (value: string) => value.normalize('NFC').toLocaleLowerCase('es').trim();
const wordPattern = /^[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*$/u;
const grammarKeys = ['gender', 'number', 'tense', 'mood', 'person'] as const;
export type LexicalInput = {
  form: string;
  source: string;
  reviewStatus: 'reviewed' | 'unreviewed';
  analyses: { lemma: string; partOfSpeech: string; grammar: GrammarAnalysis; meanings: string[] }[];
};
export type LexicalResult = {
  kind: 'word'; status: 'found' | 'missing'; sourceLanguage: 'es'; targetLanguage: 'en';
  form: string; version: string;
  analyses: { lemma: string; partOfSpeech: string; grammar: GrammarAnalysis; meanings: string[]; source: string }[];
};
const response = (body: unknown, status = 200) => Response.json(body, { status });
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const short = (value: unknown, max = 120): value is string => typeof value === 'string' && !!value.trim() && value.length <= max;
export function validateLexicalInput(value: unknown): value is LexicalInput {
  if (!record(value) || !short(value.form) || !wordPattern.test(value.form.normalize('NFC')) || !short(value.source, 500) || !['reviewed', 'unreviewed'].includes(String(value.reviewStatus))) return false;
  if (!Array.isArray(value.analyses) || !value.analyses.length || value.analyses.length > 20) return false;
  return value.analyses.every(a => {
    if (!record(a) || !short(a.lemma) || !short(a.partOfSpeech, 80) || !record(a.grammar)) return false;
    const grammar = a.grammar;
    return grammarKeys.every(k => grammar[k] === null || short(grammar[k], 100))
      && Object.keys(grammar).every(k => grammarKeys.includes(k as typeof grammarKeys[number]))
      && Array.isArray(a.meanings) && a.meanings.length > 0 && a.meanings.length <= 20 && a.meanings.every(m => short(m, 300));
  });
}
export async function hashKey(value: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function importLexical(db: D1Database, entries: LexicalInput[]) {
  // Each entry is replaced atomically for this form/source. Other sources remain independent.
  for (const entry of entries) {
    const form = normalizeForm(entry.form);
    const formId = await hashKey(`es:${form}`);
    const source = entry.source.trim();
    const statements = [db.prepare('INSERT OR IGNORE INTO word_forms(id,language,form) VALUES(?,?,?)').bind(formId, 'es', form),
      db.prepare('DELETE FROM definitions WHERE analysis_id IN (SELECT id FROM form_analyses WHERE form_id=? AND source=?)').bind(formId, source),
      db.prepare('DELETE FROM form_analyses WHERE form_id=? AND source=?').bind(formId, source)];
    for (const [position, analysis] of entry.analyses.entries()) {
      const lemma = normalizeForm(analysis.lemma);
      const pos = analysis.partOfSpeech.trim();
      const lemmaId = await hashKey(JSON.stringify(['es', lemma, pos]));
      const grammar = JSON.stringify(Object.fromEntries(grammarKeys.map(k => [k, analysis.grammar[k]])));
      const analysisId = await hashKey(JSON.stringify([formId, lemmaId, grammar, source]));
      statements.push(db.prepare('INSERT OR IGNORE INTO lemmas(id,language,lemma,part_of_speech) VALUES(?,?,?,?)').bind(lemmaId, 'es', lemma, pos));
      statements.push(db.prepare('INSERT OR IGNORE INTO form_analyses(id,form_id,lemma_id,grammar_json,source,review_status,position) VALUES(?,?,?,?,?,?,?)').bind(analysisId, formId, lemmaId, grammar, source, entry.reviewStatus, position));
      // First-seen source order matters: a dictionary's leading common sense
      // must not be displaced by an alphabetically earlier regional/slang sense.
      const meanings = [...new Set(analysis.meanings.map(m => m.trim()))];
      for (const [position, meaning] of meanings.entries()) statements.push(db.prepare('INSERT OR IGNORE INTO definitions(analysis_id,target_language,meaning,position) VALUES(?,?,?,?)').bind(analysisId, 'en', meaning, position));
    }
    await db.batch(statements);
  }
}
export async function lookupWords(db: D1Database, forms: string[]): Promise<LexicalResult[]> {
  const unique = [...new Set(forms.map(normalizeForm))];
  const results = new Map<string, LexicalResult>(unique.map(form => [form, { kind: 'word', status: 'missing', sourceLanguage: 'es', targetLanguage: 'en', form, version: LEXICAL_VERSION, analyses: [] }]));
  for (let start = 0; start < unique.length; start += 50) {
    const batch = unique.slice(start, start + 50);
    // The definitions primary key supports this correlated lookup. Aggregate before
    // crossing the database boundary so source/grammar travel once per analysis.
    const rows = await db.prepare(`SELECT w.form, a.id, l.lemma, l.part_of_speech AS partOfSpeech, a.grammar_json AS grammarJson, a.source,
      (SELECT json_group_array(meaning) FROM
        (SELECT meaning FROM definitions WHERE analysis_id=a.id AND target_language='en' ORDER BY position,meaning)) AS meaningsJson
      FROM word_forms w JOIN form_analyses a ON a.form_id=w.id JOIN lemmas l ON l.id=a.lemma_id
      WHERE w.language='es' AND a.review_status='reviewed' AND w.form IN (${batch.map(() => '?').join(',')})
      AND EXISTS (SELECT 1 FROM definitions WHERE analysis_id=a.id AND target_language='en')
      ORDER BY w.form,a.position,a.id`).bind(...batch).all<{ form: string; id: string; lemma: string; partOfSpeech: string; grammarJson: string; source: string; meaningsJson: string }>();
    for (const row of rows.results) {
      const result = results.get(row.form)!;
      result.status = 'found';
      result.analyses.push({ lemma: row.lemma, partOfSpeech: row.partOfSpeech, grammar: JSON.parse(row.grammarJson), source: row.source, meanings: JSON.parse(row.meaningsJson) });
    }
  }
  return [...results.values()];
}
export async function ingestChunk(db: D1Database, source: string, chunk: string, text: string) {
  const id = await hashKey(JSON.stringify([source, chunk]));
  const counts = new Map<string, number>();
  for (const word of text.normalize('NFC').match(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu) ?? []) {
    const form = normalizeForm(word);
    if (form.length <= 120) counts.set(form, (counts.get(form) ?? 0) + 1);
  }
  await db.prepare('INSERT OR IGNORE INTO corpus_chunks(id,source) VALUES(?,?)').bind(id, source).run();
  const statements = [...counts].map(([form, count]) => db.prepare('INSERT OR IGNORE INTO corpus_chunk_forms(chunk_id,form,occurrences) VALUES(?,?,?)').bind(id, form, count));
  for (let i = 0; i < statements.length; i += 50) await db.batch(statements.slice(i, i + 50));
  return { uniqueForms: counts.size, tokens: [...counts.values()].reduce((a, b) => a + b, 0) };
}
const known = `EXISTS (SELECT 1 FROM word_forms w JOIN form_analyses a ON a.form_id=w.id JOIN definitions d ON d.analysis_id=a.id WHERE w.form=c.form AND w.language='es' AND a.review_status='reviewed' AND d.target_language='en')`;
export async function corpusStats(db: D1Database) {
  const result = await db.prepare(`SELECT COUNT(*) AS uniqueForms, COALESCE(SUM(occurrences),0) AS tokens, COALESCE(SUM(CASE WHEN ${known} THEN 1 ELSE 0 END),0) AS knownForms, COALESCE(SUM(CASE WHEN ${known} THEN occurrences ELSE 0 END),0) AS coveredTokens FROM corpus_forms c`).all<{ uniqueForms: number; tokens: number; knownForms: number; coveredTokens: number }>();
  const stats = result.results[0];
  return { ...stats, tokenCoverage: stats.tokens ? stats.coveredTokens / stats.tokens : 0 };
}
export async function dictionaryStats(db: D1Database) {
  const result = await db.prepare(`SELECT
    (SELECT COUNT(DISTINCT a.form_id) FROM form_analyses a WHERE a.review_status='reviewed' AND EXISTS (SELECT 1 FROM definitions d WHERE d.analysis_id=a.id AND d.target_language='en')) AS forms,
    (SELECT COUNT(*) FROM form_analyses a WHERE a.review_status='reviewed' AND EXISTS (SELECT 1 FROM definitions d WHERE d.analysis_id=a.id AND d.target_language='en')) AS analyses,
    (SELECT COUNT(*) FROM definitions d JOIN form_analyses a ON a.id=d.analysis_id WHERE a.review_status='reviewed' AND d.target_language='en') AS definitions,
    (SELECT MAX(updated_at) FROM form_analyses) AS lastUpdatedAt`).all<{ forms: number; analyses: number; definitions: number; lastUpdatedAt: string | null }>();
  return { ...result.results[0], version: LEXICAL_VERSION };
}

export async function textCoverage(db: D1Database, text: string, observe = false) {
  // Page labels added by the PDF importer are not Spanish vocabulary.
  text = text.replace(/^— Page \d+ —\s*$/gmu, '');
  const counts = new Map<string, number>();
  for (const word of text.normalize('NFC').match(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu) ?? []) {
    const form = normalizeForm(word);
    if (form.length <= 120) counts.set(form, (counts.get(form) ?? 0) + 1);
  }
  if (observe && counts.size) await ingestChunk(db, `reading:${await hashKey(text)}`, 'document-v1', text);
  const entries = await lookupWords(db, [...counts.keys()]);
  const missing = entries.filter(entry => entry.status === 'missing').map(entry => ({ form: entry.form, occurrences: counts.get(entry.form)! })).sort((a, b) => b.occurrences - a.occurrences || a.form.localeCompare(b.form));
  const tokens = [...counts.values()].reduce((a, b) => a + b, 0);
  const missingTokens = missing.reduce((a, b) => a + b.occurrences, 0);
  return { tokens, uniqueForms: counts.size, coveredTokens: tokens - missingTokens, tokenCoverage: tokens ? (tokens - missingTokens) / tokens : null,
    missingForms: missing.length, missing: missing.slice(0, 100), observed: observe };
}
export async function lexicalEndpoint(request: Request, env: ServiceEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!['/v1/words/lookup', '/v1/words/status', '/v1/words/coverage', '/v1/lexicon/import', '/v1/lexicon/review-state', '/v1/corpus/ingest', '/v1/corpus/stats', '/v1/corpus/pending'].includes(url.pathname)) return null;
  const admin = !url.pathname.startsWith('/v1/words/');
  const token = admin ? env.DICTIONARY_IMPORT_TOKEN : env.SERVICE_TOKEN;
  if (!token || request.headers.get(admin ? 'x-dictionary-import-token' : 'x-service-token') !== token) return response({ error: 'Unauthorized.' }, 401);
  if (!env.DB) return response({ error: 'Database is not configured.' }, 503);
  if (request.method === 'GET' && url.pathname === '/v1/words/status') return response(await dictionaryStats(env.DB));
  if (request.method === 'GET' && url.pathname === '/v1/corpus/stats') return response(await corpusStats(env.DB));
  if (request.method === 'GET' && url.pathname === '/v1/corpus/pending') {
    const limit = Number(url.searchParams.get('limit') ?? 100);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) return response({ error: 'Invalid pagination.' }, 400);
    const rows = await env.DB.prepare(`SELECT form,occurrences FROM corpus_forms c WHERE NOT ${known} ORDER BY occurrences DESC,form LIMIT ? OFFSET ?`).bind(limit, offset).all();
    return response({ entries: rows.results, nextOffset: rows.results.length === limit ? offset + limit : null });
  }
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);
  // Bound bytes before parsing, including requests without Content-Length.
  const reader = request.body?.getReader();
  if (!reader) return response({ error: 'JSON body required.' }, 400);
  const decoder = new TextDecoder(); let raw = ''; let size = 0;
  for (;;) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.byteLength;
    if (size > 1_000_000) { await reader.cancel(); return response({ error: 'Request too large.' }, 413); }
    raw += decoder.decode(part.value, { stream: true });
  }
  let body: unknown;
  try { body = JSON.parse(raw + decoder.decode()); } catch { return response({ error: 'Invalid JSON.' }, 400); }
  if (!record(body)) return response({ error: 'Invalid body.' }, 400);
  if (url.pathname === '/v1/lexicon/review-state') {
    if (!Array.isArray(body.forms) || !body.forms.length || body.forms.length > 500 || !body.forms.every(form => short(form) && wordPattern.test(form.normalize('NFC')))) return response({ error: 'Supply 1–500 word forms.' }, 400);
    const forms = [...new Set((body.forms as string[]).map(normalizeForm))];
    const results = [];
    for (let start = 0; start < forms.length; start += 50) {
      const batch = forms.slice(start, start + 50);
      const rows = await env.DB.prepare(`SELECT DISTINCT w.form,a.source FROM word_forms w JOIN form_analyses a ON a.form_id=w.id WHERE w.language='es' AND a.review_status='unreviewed' AND w.form IN (${batch.map(() => '?').join(',')})`).bind(...batch).all<{ form: string; source: string }>();
      results.push(...rows.results);
    }
    return response({ quarantined: results });
  }
  if (url.pathname === '/v1/words/coverage') {
    if (typeof body.text !== 'string' || body.text.length > 200_000 || (body.observe !== undefined && typeof body.observe !== 'boolean')) return response({ error: 'Supply text up to 200,000 characters and an optional observe flag.' }, 400);
    return response(await textCoverage(env.DB, body.text, body.observe === true));
  }
  if (url.pathname === '/v1/words/lookup') {
    if (!Array.isArray(body.forms) || !body.forms.length || body.forms.length > 500 || !body.forms.every(f => short(f) && wordPattern.test(f.normalize('NFC')))) return response({ error: 'Supply 1–500 word forms.' }, 400);
    return response({ entries: await lookupWords(env.DB, body.forms as string[]) });
  }
  if (url.pathname === '/v1/lexicon/import') {
    if (!Array.isArray(body.entries) || !body.entries.length || body.entries.length > 25 || !body.entries.every(validateLexicalInput)) return response({ error: 'Supply 1–25 valid lexical entries with provenance and review status.' }, 400);
    await importLexical(env.DB, body.entries);
    return response({ imported: body.entries.length }, 201);
  }
  if (url.pathname === '/v1/corpus/ingest') {
    if (!short(body.source, 500) || !short(body.chunk, 150) || typeof body.text !== 'string' || body.text.length > 32_000) return response({ error: 'Supply source, chunk and at most 32000 characters of text.' }, 400);
    // Content identity makes retries safe even when a caller reuses a chunk label.
    const chunk = `${body.chunk}:${await hashKey(body.text)}`;
    return response(await ingestChunk(env.DB, body.source, chunk, body.text), 201);
  }
  return response({ error: 'Method not allowed.' }, 405);
}
