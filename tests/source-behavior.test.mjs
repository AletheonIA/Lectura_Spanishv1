import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("routes translation through the server-side structured model workflow", async () => {
  const route = await readFile("app/api/translate/route.ts", "utf8");
  const prompt = await readFile("app/api/translate/prompt.ts", "utf8");
  const schema = await readFile("app/api/translate/schema.ts", "utf8");

  assert.match(route, /client\.responses\.create/);
  assert.match(route, /TRANSLATION_ANALYSIS_SCHEMA/);
  assert.match(route, /TRANSLATION_SUMMARY_SCHEMA/);
  assert.match(route, /OPENAI_API_KEY/);
  assert.match(route, /mode === "selection"/);
  assert.match(route, /mode === "details"/);
  assert.match(route, /checkRequestLimits/);
  assert.match(route, /getCached/);
  assert.match(route, /recordUsage/);
  assert.match(route, /prompt_cache_key/);
  assert.match(route, /gpt-5\.4-mini/);
  assert.match(route, /reasoning: \{ effort: "none" \}/);
  assert.doesNotMatch(route, /api\.mymemory|langpair/i);
  assert.match(prompt, /surrounding context/i);
  assert.match(prompt, /Translate only the selected text/i);
  assert.match(prompt, /exactly one token record for every item/i);
  assert.match(prompt, /non-empty standalone English meaning/i);
  assert.doesNotMatch(prompt, /List all possible meanings/i);
  assert.match(prompt, /phraseExplanation and teachingExplanation to null/i);
  assert.match(prompt, /Return translation data only/i);
  assert.match(prompt, /TRANSLATION_PROMPT_VERSION/);
  assert.match(schema, /additionalProperties: false/);
});

test("keeps the translation panel accessible when collapsed and reopened", async () => {
  const page = await readFile("app/page.tsx", "utf8");

  assert.match(page, /aria-label="Collapse translation panel"/);
  assert.match(page, /aria-label="Open translation panel"/);
  assert.match(page, /aria-expanded="true"/);
  assert.match(page, /aria-expanded="false"/);
  assert.match(page, /useReaderSelection/);
});

test("prepares passage context separately and loads dictionary details on demand", async () => {
  const page = await readFile("app/page.tsx", "utf8");

  assert.equal((page.match(/fetch\("\/api\/translate"/g) || []).length, 2);
  assert.match(page, /mode: "selection"/);
  assert.match(page, /mode: "details"/);
  assert.match(page, /preparePassage\(text/);
  assert.match(page, /useSpanTranslation/);
  assert.match(page, /detailCacheRef/);
  assert.match(page, /setSelection\(""\)/);
  assert.doesNotMatch(page, /requestTranslation\(initialSelection/);
  assert.doesNotMatch(page, /mode: "document"/);
  assert.doesNotMatch(page, /documentAnalysis/);
});
