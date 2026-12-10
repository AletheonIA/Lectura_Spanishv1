export type TranslationSegment = { text: string; sourceTokenIndices: number[] };

export const TRANSLATION_SEGMENTS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object', additionalProperties: false,
    properties: {
      text: { type: 'string' },
      sourceTokenIndices: { type: 'array', items: { type: 'integer' } },
    },
    required: ['text', 'sourceTokenIndices'],
  },
} as const;

export const PASSAGE_ALIGNMENT_INSTRUCTIONS = `
This is a passage prepared for later selection, not a dictionary lookup.
Choose a fluent, natural contextualTranslation FIRST, independently of alignment.
Only then align its English pieces back to Spanish source indices. Never change
natural English word order to match the order of expected_tokens. English
descriptive adjectives normally precede their noun, even when Spanish puts them after it.
For example, expected_tokens ["El","coche","azul"] translates as "The blue car",
with segments [{"text":"The ","sourceTokenIndices":[0]},
{"text":"blue ","sourceTokenIndices":[2]}, {"text":"car","sourceTokenIndices":[1]}].
The index order 0,2,1 is correct here; "The car blue" is not natural English.
Also return translationSegments: contiguous pieces of the natural English translation,
in English reading order, including spaces and punctuation. Joining every segment's
text with no separator MUST exactly reproduce contextualTranslation.
For each segment, give sourceTokenIndices: the zero-based expected_tokens indices
that contribute to that English piece. Use the smallest independently translatable
pieces; group a whole idiom or inseparable construction in one segment with all its
source indices. Preserve natural English word order. Never construct the translation
by concatenating standalone dictionary glosses. Every source token must be represented
in at least one segment; a silent source token may have an empty-text segment.
Punctuation or inserted English words may share the indices of their associated phrase.
Translate the selected passage only; surrounding_context is evidence, not extra text to translate.`;

// Validate alignment before storing or showing it. Indices refer to source
// tokens, so English word order can differ without fabricating a gloss chain.
export function hasPassageAlignment(value: unknown, expected: string[]): value is { translationSegments: TranslationSegment[] } {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  if (!Array.isArray(data.tokens) || data.tokens.length !== expected.length || !data.tokens.every((token, i) =>
    token && typeof token.surface === 'string' && token.surface.normalize('NFC') === expected[i].normalize('NFC'))) return false;
  if (!Array.isArray(data.translationSegments) || !data.translationSegments.length || data.translationSegments.length > expected.length * 4 + 10) return false;
  const covered = new Set<number>();
  let translation = '';
  for (const segment of data.translationSegments) {
    if (!segment || typeof segment.text !== 'string' || !Array.isArray(segment.sourceTokenIndices) || !segment.sourceTokenIndices.length) return false;
    for (const index of segment.sourceTokenIndices) {
      if (!Number.isInteger(index) || index < 0 || index >= expected.length) return false;
      covered.add(index);
    }
    translation += segment.text;
  }
  return covered.size === expected.length && translation.length <= 8_000 && !!translation.trim() && translation === data.contextualTranslation;
}
