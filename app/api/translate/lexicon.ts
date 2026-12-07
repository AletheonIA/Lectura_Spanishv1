import type {
  SelectionType,
  TranslationSummary,
  TranslationSummaryToken,
} from "./schema";
import { normalizeCacheText } from "./runtime";

type ExactEntry = {
  english: string;
  partOfSpeech?: string;
  tokenMeanings?: string[];
};

// Conservative, high-confidence entries. Context-sensitive or polysemous
// words are intentionally left to the model or the cloud dictionary.
const EXACT_ENTRIES: Record<string, ExactEntry> = {
  adiós: { english: "goodbye", partOfSpeech: "Interjection" },
  bienvenido: { english: "welcome", partOfSpeech: "Adjective" },
  botella: { english: "bottle", partOfSpeech: "Noun" },
  gracias: { english: "thank you", partOfSpeech: "Interjection" },
  hola: { english: "hello", partOfSpeech: "Interjection" },
  pregunta: { english: "question", partOfSpeech: "Noun" },
  rocas: { english: "rocks", partOfSpeech: "Noun" },
  viaje: { english: "journey", partOfSpeech: "Noun" },
  verde: { english: "green", partOfSpeech: "Adjective" },
  "de nada": { english: "you're welcome", tokenMeanings: ["of", "nothing"] },
  "buenos días": { english: "good morning", tokenMeanings: ["good", "days"] },
  "buenas noches": { english: "good night", tokenMeanings: ["good", "nights"] },
  no: { english: "no", partOfSpeech: "Adverb" },
  y: { english: "and", partOfSpeech: "Conjunction" },
  o: { english: "or", partOfSpeech: "Conjunction" },
  "tener que": { english: "to have to", tokenMeanings: ["have", "that/to"] },
};

export function exactSummary(
  text: string,
  tokens: string[],
  selectionType: SelectionType,
): TranslationSummary | null {
  const entry = EXACT_ENTRIES[normalizeCacheText(text)];
  if (!entry || (selectionType === "word" && tokens.length !== 1)) return null;

  const tokenResults: TranslationSummaryToken[] =
    tokens.length === 1
      ? [
          {
            surface: tokens[0],
            standaloneMeaning: entry.english,
            contextualMeaning: entry.english,
          },
        ]
      : tokens.map((surface, index) => ({
          surface,
          standaloneMeaning: entry.tokenMeanings?.[index] || null,
          contextualMeaning: entry.tokenMeanings?.[index] || null,
        }));

  return {
    selectionType,
    contextualTranslation: entry.english,
    literalTranslation: null,
    isIdiom: tokens.length > 1,
    phraseExplanation: null,
    tokens: tokenResults,
    confidence: "high",
    uncertaintyNote: null,
  };
}

export function exactPartOfSpeech(text: string) {
  return EXACT_ENTRIES[normalizeCacheText(text)]?.partOfSpeech;
}
