export type Paragraph = { text: string; start: number };
export type TokenPart = {
  token: string;
  start: number;
  end: number;
  isWord: boolean;
};

export function splitTokens(text: string): string[];
export function selectionLimitError(text: string): string | null;
export function isWord(token: string): boolean;
export function splitParagraphs(text: string): Paragraph[];
export function tokenizeWithOffsets(paragraph: Paragraph): TokenPart[];
export function normalizeSelectionText(
  text: string,
  startOffset: number,
  endOffset: number,
): string | null;
export function normalizeSelectionRange(text: string, startOffset: number, endOffset: number): { text: string; range: { start: number; end: number } } | null;
