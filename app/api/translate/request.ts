import { selectionLimitError } from "../../selection.mjs";

export type TranslationRequest = { text: string; context: string; mode: "selection" | "details" | "passage"; legacy: boolean; tokens: string[] };
const WORD_PATTERN = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

export function validateTranslationRequest(body: unknown): { request: TranslationRequest } | { error: string } {
  if (typeof body !== "object" || body === null || !("text" in body) || typeof body.text !== "string") return { error: "Invalid selection" };
  const input = body as Record<string, unknown>;
  if ("context" in input && input.context !== undefined && input.context !== null && typeof input.context !== "string") return { error: "Invalid context" };
  const legacy = input.mode === undefined;
  if (!legacy && input.mode !== "selection" && input.mode !== "details" && input.mode !== 'passage') return { error: "Use a word lookup or a bounded passage translation section." };
  const text = body.text.trim();
  const context = typeof input.context === "string" && input.context.trim() ? input.context.trim() : text;
  const tokens = text.match(WORD_PATTERN) ?? [];
  if (!text || context.length > 2_000 || !tokens.length) return { error: "Invalid selection" };
  const limitError = selectionLimitError(text);
  return limitError ? { error: limitError } : { request: { text, context, mode: legacy || input.mode === "details" ? "details" : input.mode === 'passage' ? 'passage' : "selection", legacy, tokens } };
}
