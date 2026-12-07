export type SelectionType = "word" | "phrase" | "sentence";

export type GrammarAnalysis = {
  gender: string | null;
  number: string | null;
  tense: string | null;
  mood: string | null;
  person: string | null;
};

export type TranslationToken = {
  surface: string;
  lemma: string | null;
  standaloneMeaning: string | null;
  contextualMeaning: string | null;
  partOfSpeech: string | null;
  grammar: GrammarAnalysis;
};

export type TranslationAnalysis = {
  selectionType: SelectionType;
  contextualTranslation: string;
  literalTranslation: string | null;
  isIdiom: boolean;
  phraseExplanation: string | null;
  tokens: TranslationToken[];
  teachingExplanation: string | null;
  confidence: "high" | "medium" | "low";
  uncertaintyNote: string | null;
};

export type TranslationSummaryToken = {
  surface: string;
  standaloneMeaning: string | null;
  contextualMeaning: string | null;
};

export type TranslationSummary = {
  selectionType: SelectionType;
  contextualTranslation: string;
  literalTranslation: string | null;
  isIdiom: boolean;
  phraseExplanation: string | null;
  tokens: TranslationSummaryToken[];
  confidence: "high" | "medium" | "low";
  uncertaintyNote: string | null;
};

export const TRANSLATION_ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    selectionType: {
      type: "string",
      enum: ["word", "phrase", "sentence"],
    },
    contextualTranslation: { type: "string" },
    literalTranslation: { type: ["string", "null"] },
    isIdiom: { type: "boolean" },
    phraseExplanation: { type: ["string", "null"] },
    tokens: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          surface: { type: "string" },
          lemma: { type: ["string", "null"] },
          standaloneMeaning: { type: ["string", "null"] },
          contextualMeaning: { type: ["string", "null"] },
          partOfSpeech: { type: ["string", "null"] },
          grammar: {
            type: "object",
            additionalProperties: false,
            properties: {
              gender: { type: ["string", "null"] },
              number: { type: ["string", "null"] },
              tense: { type: ["string", "null"] },
              mood: { type: ["string", "null"] },
              person: { type: ["string", "null"] },
            },
            required: ["gender", "number", "tense", "mood", "person"],
          },
        },
        required: [
          "surface",
          "lemma",
          "standaloneMeaning",
          "contextualMeaning",
          "partOfSpeech",
          "grammar",
        ],
      },
    },
    teachingExplanation: { type: ["string", "null"] },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
    },
    uncertaintyNote: { type: ["string", "null"] },
  },
  required: [
    "selectionType",
    "contextualTranslation",
    "literalTranslation",
    "isIdiom",
    "phraseExplanation",
    "tokens",
    "teachingExplanation",
    "confidence",
    "uncertaintyNote",
  ],
} as const;

export const TRANSLATION_SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    selectionType: {
      type: "string",
      enum: ["word", "phrase", "sentence"],
    },
    contextualTranslation: { type: "string" },
    literalTranslation: { type: ["string", "null"] },
    isIdiom: { type: "boolean" },
    phraseExplanation: { type: ["string", "null"] },
    tokens: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          surface: { type: "string" },
          standaloneMeaning: { type: ["string", "null"] },
          contextualMeaning: { type: ["string", "null"] },
        },
        required: ["surface", "standaloneMeaning", "contextualMeaning"],
      },
    },
    confidence: {
      type: "string",
      enum: ["high", "medium", "low"],
    },
    uncertaintyNote: { type: ["string", "null"] },
  },
  required: [
    "selectionType",
    "contextualTranslation",
    "literalTranslation",
    "isIdiom",
    "phraseExplanation",
    "tokens",
    "confidence",
    "uncertaintyNote",
  ],
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isGrammarAnalysis(value: unknown): value is GrammarAnalysis {
  return (
    isRecord(value) &&
    isNullableString(value.gender) &&
    isNullableString(value.number) &&
    isNullableString(value.tense) &&
    isNullableString(value.mood) &&
    isNullableString(value.person)
  );
}

function isTranslationToken(value: unknown): value is TranslationToken {
  return (
    isRecord(value) &&
    typeof value.surface === "string" &&
    isNullableString(value.lemma) &&
    isNullableString(value.standaloneMeaning) &&
    isNullableString(value.contextualMeaning) &&
    isNullableString(value.partOfSpeech) &&
    isGrammarAnalysis(value.grammar)
  );
}

function isTranslationSummaryToken(
  value: unknown,
): value is TranslationSummaryToken {
  return (
    isRecord(value) &&
    typeof value.surface === "string" &&
    isNullableString(value.standaloneMeaning) &&
    isNullableString(value.contextualMeaning)
  );
}

export function isTranslationAnalysis(
  value: unknown,
): value is TranslationAnalysis {
  return (
    isRecord(value) &&
    (value.selectionType === "word" ||
      value.selectionType === "phrase" ||
      value.selectionType === "sentence") &&
    typeof value.contextualTranslation === "string" &&
    isNullableString(value.literalTranslation) &&
    typeof value.isIdiom === "boolean" &&
    isNullableString(value.phraseExplanation) &&
    Array.isArray(value.tokens) &&
    value.tokens.every(isTranslationToken) &&
    isNullableString(value.teachingExplanation) &&
    (value.confidence === "high" ||
      value.confidence === "medium" ||
      value.confidence === "low") &&
    isNullableString(value.uncertaintyNote)
  );
}

export function isTranslationSummary(
  value: unknown,
): value is TranslationSummary {
  return (
    isRecord(value) &&
    (value.selectionType === "word" ||
      value.selectionType === "phrase" ||
      value.selectionType === "sentence") &&
    typeof value.contextualTranslation === "string" &&
    isNullableString(value.literalTranslation) &&
    typeof value.isIdiom === "boolean" &&
    isNullableString(value.phraseExplanation) &&
    Array.isArray(value.tokens) &&
    value.tokens.every(isTranslationSummaryToken) &&
    (value.confidence === "high" ||
      value.confidence === "medium" ||
      value.confidence === "low") &&
    isNullableString(value.uncertaintyNote)
  );
}
