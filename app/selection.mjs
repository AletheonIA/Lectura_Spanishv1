export const spanishWordPattern = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const hasLetterPattern = /\p{L}/u;

export function selectionLimitError(text) {
  if (text.length > 500 || [...text.matchAll(spanishWordPattern)].length > 40) {
    return 'Select a shorter passage: up to 40 words and 500 characters at a time.';
  }
  return null;
}

export function splitTokens(text) {
  return text.split(/(\s+|[^\p{L}\p{M}’'-]+)/u).filter(Boolean);
}

export function isWord(token) {
  return hasLetterPattern.test(token);
}

export function splitParagraphs(text) {
  let cursor = 0;
  return text.split(/\n\s*\n/).map((paragraph) => {
    const start = text.indexOf(paragraph, cursor);
    cursor = start + paragraph.length;
    return { text: paragraph, start };
  });
}

export function tokenizeWithOffsets(paragraph) {
  let cursor = 0;
  return splitTokens(paragraph.text).map((token) => {
    const localStart = paragraph.text.indexOf(token, cursor);
    const start = paragraph.start + localStart;
    const end = start + token.length;
    cursor = localStart + token.length;
    return { token, start, end, isWord: isWord(token) };
  });
}

export function normalizeSelectionRange(text, startOffset, endOffset) {
  if (!Number.isFinite(startOffset) || !Number.isFinite(endOffset)) return null;
  const start = Math.min(text.length, Math.max(0, Math.min(startOffset, endOffset)));
  const end = Math.max(0, Math.min(text.length, Math.max(startOffset, endOffset)));
  const selected = text.slice(start, end);

  if (!hasLetterPattern.test(selected)) return null;

  const words = [...text.matchAll(spanishWordPattern)]
    .map((match) => ({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
    }))
    .filter((word) => word.end > start && word.start < end);

  if (!words.length) return null;

  const first = words[0];
  const last = words[words.length - 1];
  return { text: text.slice(first.start, last.end), range: { start: first.start, end: last.end } };
}

export function normalizeSelectionText(text, startOffset, endOffset) {
  return normalizeSelectionRange(text, startOffset, endOffset)?.text ?? null;
}
