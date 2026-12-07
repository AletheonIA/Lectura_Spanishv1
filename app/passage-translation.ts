import { selectionLimitError, spanishWordPattern } from './selection.mjs';
import type { SelectionRange, Translation } from './types';
import { hasPassageAlignment, type TranslationSegment } from '../translation-service/src/passage.ts';

export const MAX_PASSAGE_CHUNKS = 24;
export type PassageChunk = { start: number; end: number; text: string; context: string };
export type PreparedChunk = PassageChunk & { result: Translation & { translationSegments: TranslationSegment[] } };
export type PassageProgress = { completed: number; total: number; chunks: PreparedChunk[]; error: string; pending: boolean; errorCode?: string; errorStatus?: number };

function tokensWithOffsets(text: string) {
  return [...text.matchAll(spanishWordPattern)].map(match => ({ surface: match[0], start: match.index, end: match.index + match[0].length }));
}

export function passageChunks(source: string): PassageChunk[] {
  const chunks: PassageChunk[] = [];
  // Prefer sentences/paragraphs. Long sentences split at token boundaries so
  // every service request retains the existing 40-word/500-character limit.
  const sentences = source.matchAll(/[^.!?؟\n]+(?:[.!?؟]+["'»”’)]*)?/gu);
  const append = (start: number, end: number) => {
    while (start < end && /\s/u.test(source[start])) start++;
    while (end > start && /\s/u.test(source[end - 1])) end--;
    const text = source.slice(start, end);
    if (!text || !tokensWithOffsets(text).length) return;
    if (selectionLimitError(text)) throw new Error('A word or sentence is too long to translate. Shorten it and open the text again.');
    const contextStart = Math.max(0, start - Math.floor((2_000 - text.length) / 2));
    chunks.push({ start, end, text, context: source.slice(contextStart, contextStart + 2_000) });
  };
  for (const sentence of sentences) {
    // PDF page labels are reader navigation, not Spanish passage content.
    if (/^— Page \d+ —$/u.test(sentence[0].trim())) continue;
    const start = sentence.index;
    const end = start + sentence[0].length;
    const tokens = tokensWithOffsets(sentence[0]);
    if (!tokens.length) continue;
    let chunkStart = start;
    let count = 0;
    for (const token of tokens) {
      if (count && (count === 40 || start + token.end - chunkStart > 500)) {
        append(chunkStart, start + token.start);
        chunkStart = start + token.start;
        count = 0;
      }
      count++;
    }
    append(chunkStart, end);
  }
  if (chunks.length > MAX_PASSAGE_CHUNKS) throw new Error(`This passage needs more than ${MAX_PASSAGE_CHUNKS} translation sections. Open a shorter excerpt; dictionary lookups still work.`);
  return chunks;
}

function projectChunk(chunk: PreparedChunk, range: SelectionRange): Translation | null {
  const tokens = tokensWithOffsets(chunk.text);
  const indices = tokens.flatMap((token, index) => token.end + chunk.start > range.start && token.start + chunk.start < range.end ? [index] : []);
  if (!indices.length) return null;
  if (indices.length === tokens.length) return { ...chunk.result };
  const selected = new Set(indices);
  const segments = chunk.result.translationSegments;
  const included = segments.flatMap((segment, index) => segment.sourceTokenIndices.some(i => selected.has(i)) ? [index] : []);
  if (!included.length) return null;
  const first = included[0], last = included[included.length - 1];
  const span = segments.slice(first, last + 1);
  // Do not borrow meanings from unselected tokens or split an idiom. This is
  // an aligned excerpt of natural translation, never joined dictionary glosses.
  if (span.some(segment => segment.sourceTokenIndices.some(i => !selected.has(i)))) return null;
  const full = span.map(segment => segment.text).join('').trim();
  return full ? { full, words: indices.map(i => chunk.result.words[i]) } : null;
}

function coveringChunks(chunks: PreparedChunk[], range: SelectionRange, source?: string): PreparedChunk[] | null {
  if (!Number.isFinite(range.start) || !Number.isFinite(range.end)) return null;
  range = { start: Math.min(range.start, range.end), end: Math.max(range.start, range.end) };
  const intersecting = chunks.filter(chunk => chunk.end > range.start && chunk.start < range.end).sort((a, b) => a.start - b.start);
  if (!intersecting.length || range.start < intersecting[0].start || range.end > intersecting[intersecting.length - 1].end) return null;
  for (let index = 0; index < intersecting.length; index++) {
    const chunk = intersecting[index];
    const previous = intersecting[index - 1];
    if (previous) {
      // Never bridge an unprepared sentence. Source offsets, not just array
      // adjacency, prove that only whitespace/punctuation lies between chunks.
      if (previous.end > chunk.start || source === undefined || (source.slice(previous.end, chunk.start).match(spanishWordPattern)?.length ?? 0) > 0) return null;
    }
  }
  return intersecting;
}

export function hasPreparedRange(chunks: PreparedChunk[], range: SelectionRange, source: string): boolean {
  return coveringChunks(chunks, range, source) !== null;
}

export function preparedSelection(chunks: PreparedChunk[], range: SelectionRange, source?: string): Translation | null {
  range = { start: Math.min(range.start, range.end), end: Math.max(range.start, range.end) };
  const intersecting = coveringChunks(chunks, range, source);
  if (!intersecting) return null;
  const translations: Translation[] = [];
  for (const chunk of intersecting) {
    const projected = projectChunk(chunk, { start: Math.max(range.start, chunk.start), end: Math.min(range.end, chunk.end) });
    if (!projected) return null;
    translations.push(projected);
  }
  if (translations.length === 1) return translations[0];
  const full = translations.map((translation, index) => {
    let text = translation.full.trim();
    // Providers sometimes omit a final stop in an otherwise valid chunk. Keep
    // an existing sentence boundary when connecting natural English chunks.
    const stop = intersecting[index].text.match(/([.!?؟])["'»”’)]*\s*$/u)?.[1];
    if (index < translations.length - 1 && stop && !/[.!?؟]["'»”’)]*$/u.test(text)) text += stop === '؟' ? '?' : stop;
    if (!index) return text;
    const gap = source!.slice(intersecting[index - 1].end, intersecting[index].start);
    return `${gap.includes('\n') ? '\n\n' : ' '}${text}`;
  }).join('');
  return { full, words: translations.flatMap(translation => translation.words) };
}

export async function preparePassage(source: string, signal: AbortSignal, update: (progress: PassageProgress) => void, request: typeof fetch = fetch): Promise<void> {
  const chunks: PreparedChunk[] = [];
  let plan: PassageChunk[];
  try { plan = passageChunks(source); }
  catch (error) {
    if (!signal.aborted) update({ completed: 0, total: 0, chunks, pending: false, error: error instanceof Error ? error.message : 'Could not prepare this passage.' });
    return;
  }
  const report = (pending: boolean, error = '', errorCode?: string, errorStatus?: number) => { if (!signal.aborted) update({ completed: chunks.length, total: plan.length, chunks: [...chunks], pending, error, errorCode, errorStatus }); };
  report(true);
  try {
    for (const chunk of plan) {
      signal.throwIfAborted();
      const response = await request('/api/translate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal,
        body: JSON.stringify({ text: chunk.text, context: chunk.context, mode: 'passage' }),
      });
      const payload = await response.json() as Translation & { error?: string; errorCode?: string; contextualTranslation?: string; translationSegments?: TranslationSegment[] };
      signal.throwIfAborted();
      if (!response.ok) {
        const offline = payload.errorCode === 'model_disabled' || /disabled.*offline/iu.test(payload.error ?? '');
        report(false, offline ? 'Contextual translation is turned off in offline mode.' : payload.error || 'Passage translation is temporarily unavailable.', offline ? 'model_disabled' : payload.errorCode, response.status);
        return;
      }
      const expected = tokensWithOffsets(chunk.text).map(token => token.surface);
      if (!hasPassageAlignment(payload, expected) || !Array.isArray(payload.words) || payload.words.length !== expected.length || payload.full !== payload.contextualTranslation) throw new Error('The passage translation could not be aligned reliably. Please try again.');
      chunks.push({ ...chunk, result: payload as PreparedChunk['result'] });
      report(true);
    }
    report(false);
  } catch (error) {
    if (!signal.aborted) report(false, error instanceof Error ? error.message : 'Passage translation is unavailable.');
  }
}
