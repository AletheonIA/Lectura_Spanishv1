import type { SelectionRange } from "./types";

export const MAX_CONTEXT_LENGTH = 2_000;
const SENTENCE_BOUNDARY = /[.!?؟]+(?:["'»”’\)]*)?(?=\s|$)/gu;

export function containingSentence(source: string, range: SelectionRange): string {
  const start = Math.max(0, Math.min(range.start, range.end));
  const end = Math.min(source.length, Math.max(range.start, range.end));
  let sentenceStart = 0;
  let sentenceEnd = source.length;
  for (const match of source.matchAll(SENTENCE_BOUNDARY)) {
    const boundary = (match.index ?? 0) + match[0].length;
    if (boundary <= start) sentenceStart = boundary;
    if (boundary >= end) { sentenceEnd = boundary; break; }
  }
  return source.slice(sentenceStart, sentenceEnd).trim();
}

export function contextForSelection(source: string, selected: string, range: SelectionRange | null): string {
  const directStart = range?.start ?? source.indexOf(selected);
  const start = directStart >= 0 ? directStart : 0;
  const end = range?.end ?? start + selected.length;
  const sentence = range ? containingSentence(source, range) : selected;
  const nearby = source.slice(Math.max(0, start - 600), Math.min(source.length, end + 600));
  return `${sentence}\n\n${nearby}`.slice(0, MAX_CONTEXT_LENGTH).trim();
}

export function wordContextForSelection(source: string, selected: string, range: SelectionRange | null): string {
  // Without offsets, repeated occurrences cannot be located reliably.
  if (!range) return selected;
  const sentence = containingSentence(source, range);
  if (sentence.length <= MAX_CONTEXT_LENGTH) return sentence;
  // In unusually long sentences, keep the selected occurrence inside the cap.
  const start = Math.max(0, Math.min(range.start - Math.floor((MAX_CONTEXT_LENGTH - selected.length) / 2), source.length - MAX_CONTEXT_LENGTH));
  return source.slice(start, start + MAX_CONTEXT_LENGTH).trim();
}

export function selectionCacheKey(selected: string, context: string): string {
  return JSON.stringify([selected.normalize("NFC"), context.normalize("NFC")]);
}

export function boundedSelectionContext(source: string, range: SelectionRange): string {
  const width = Math.min(MAX_CONTEXT_LENGTH, source.length);
  const padding = Math.max(0, Math.floor((width - (range.end - range.start)) / 2));
  const start = Math.max(0, Math.min(range.start - padding, source.length - width));
  return source.slice(start, start + width).trim();
}

export function detailCacheKey(selected: string, source: string, documentText: string): string {
  return `${documentText}::${selected.toLocaleLowerCase("es")}::${source.toLocaleLowerCase("es")}`;
}
