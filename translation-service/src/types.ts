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
  selectionType: "word" | "phrase" | "sentence";
  contextualTranslation: string;
  literalTranslation: string | null;
  isIdiom: boolean;
  phraseExplanation: string | null;
  tokens: TranslationToken[];
  teachingExplanation: string | null;
  confidence: "high" | "medium" | "low";
  uncertaintyNote: string | null;
};

export type DictionaryEntry = {
  spanish: string;
  english: string;
  partOfSpeech?: string;
  notes?: string;
  source?: string;
};

export type ServiceEnv = {
  DB: D1Database;
  VECTOR_INDEX?: VectorIndexLike;
  OPENAI_API_KEY?: string;
  OPENAI_TRANSLATION_MODEL?: string;
  OPENAI_EMBEDDING_MODEL?: string;
  TRANSLATION_PROMPT_VERSION?: string;
  LECTURA_RATE_LIMIT_REQUESTS?: string;
  LECTURA_RATE_LIMIT_WINDOW_MS?: string;
  LECTURA_DAILY_SPEND_CAP_USD?: string;
  LECTURA_REQUEST_BUDGET_ID?: string;
  LECTURA_REQUEST_BUDGET_USD?: string;
  SERVICE_TOKEN?: string;
  LECTURA_ALLOW_MODEL_REQUESTS?: string;
  DICTIONARY_IMPORT_TOKEN?: string;
};

export type VectorMatch = {
  id: string;
  score: number;
  metadata?: Record<string, unknown>;
};

export type VectorIndexLike = {
  query(
    vector: number[],
    options?: { topK?: number; returnMetadata?: "none" | "indexed" | "all" },
  ): Promise<{ matches?: VectorMatch[] }>;
  upsert(
    records: Array<{
      id: string;
      values: number[];
      metadata?: Record<string, string | number | boolean>;
    }>,
  ): Promise<unknown>;
};
