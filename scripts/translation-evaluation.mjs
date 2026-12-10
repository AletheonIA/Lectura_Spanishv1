import { readFile } from "node:fs/promises";

const endpoint = process.env.LECTURA_TRANSLATION_URL || "http://localhost:3000/api/translate";
const model = process.env.OPENAI_TRANSLATION_MODEL || "gpt-5.4-mini";
const limit = Number(process.env.LECTURA_EVAL_LIMIT || 0);
if (!process.env.OPENAI_API_KEY?.trim()) {
  console.error("Translation evaluation requires OPENAI_API_KEY in the server environment.");
  process.exit(2);
}
const fixtures = JSON.parse(await readFile(new URL("../eval/translation-fixtures.json", import.meta.url)));
const selected = limit > 0 ? fixtures.slice(0, limit) : fixtures;
const comparable = (value) => String(value ?? "").toLocaleLowerCase("en").replace(/[^\p{L}\p{M}\d]+/gu, " ").trim();

function grade(fixture, result, status) {
  const failures = [];
  if (status !== 200 || !result || typeof result !== "object") return [`request failed (${status})`];
  if (typeof result.contextualTranslation !== "string" || !result.contextualTranslation.trim()) failures.push("missing contextual translation");
  if (!Array.isArray(result.tokens) || result.tokens.length !== (fixture.selectedText.match(/[\p{L}\p{M}]+/gu) || []).length) failures.push("word-level output does not align with selection");
  if (!Array.isArray(result.words)) failures.push("missing words array");
  if (!["high", "medium", "low"].includes(result.confidence)) failures.push("invalid confidence");
  if (result.confidence === "high" && fixture.expectedAmbiguity === true && !result.uncertaintyNote) failures.push("ambiguous fixture was marked high confidence without a note");
  if (fixture.expectedIdiom === true && (!result.isIdiom || !result.phraseExplanation)) failures.push("idiom explanation missing");
  if (fixture.expectedContextualTranslation && !comparable(result.contextualTranslation).includes(comparable(fixture.expectedContextualTranslation))) failures.push("translation intent mismatch");
  for (const [surface, expected] of Object.entries(fixture.expectedTokens || {})) {
    const token = (result.tokens || []).find((item) => comparable(item.surface) === comparable(surface));
    if (!token) { failures.push("expected token missing"); continue; }
    if (expected.lemma && comparable(token.lemma) !== comparable(expected.lemma)) failures.push("lemma mismatch");
    if (expected.tense && comparable(token.grammar?.tense) !== comparable(expected.tense)) failures.push("tense mismatch");
    if (expected.partOfSpeech && !comparable(token.partOfSpeech).includes(comparable(expected.partOfSpeech))) failures.push("part-of-speech mismatch");
  }
  return failures;
}

let passed = 0;
const failures = [];
for (const fixture of selected) {
  try {
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: fixture.selectedText, sentence: fixture.sentenceContext, context: fixture.nearbyContext, learnerLevel: fixture.learnerLevel, mode: "selection" }) });
    const result = await response.json();
    const errors = grade(fixture, result, response.status);
    if (!errors.length) passed += 1; else failures.push({ id: fixture.id, errors });
  } catch (error) { failures.push({ id: fixture.id, errors: [error instanceof Error ? error.name : "request error"] }); }
}
console.log(JSON.stringify({ endpoint, model, fixtures: selected.length, passed, failed: failures.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
