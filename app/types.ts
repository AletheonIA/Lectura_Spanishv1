export type Conjugation = { tense: string; forms: string[] };
export type Grammar = { lemma?: string; form?: string; partOfSpeech?: string; conjugations?: Conjugation[] };
export type SelectionRange = { start: number; end: number };
export type Paragraph = { text: string; start: number };

export type WordResult = {
  source: string;
  translation: string;
  standaloneMeaning?: string | null;
  contextualMeaning?: string | null;
  lemma?: string;
  form?: string;
  partOfSpeech?: string;
  conjugations?: Conjugation[];
  provenance?: string;
  meanings?: string[];
  grammar?: Record<string, string | null>;
  literalDetails?: WordResult[];
};

export type Translation = {
  kind?: "word";
  status?: "found" | "missing";
  full: string;
  words: WordResult[];
  note?: string;
};
