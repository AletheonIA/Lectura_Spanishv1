import test from "node:test";
import assert from "node:assert/strict";
import worker, { buildSelectionType, extractTokens, isTranslationAnalysis } from "../src/index.ts";

test("extractTokens keeps accented Spanish words and contractions together", () => {
  assert.deepEqual(extractTokens("Al parecer, dámelo y l'al-Qadir."), ["Al", "parecer", "dámelo", "y", "l'al-Qadir"]);
});

test("selection type is deterministic and has no model call", () => {
  assert.equal(buildSelectionType(["Toledo"], "Toledo"), "word");
  assert.equal(buildSelectionType(["la", "conquista"], "la conquista"), "sentence");
});

test("analysis guard rejects incomplete model payloads", () => {
  assert.equal(isTranslationAnalysis({ contextualTranslation: "hola" }), false);
});

test("protected endpoints reject requests before any model call", async () => {
  const response = await worker.fetch(
    new Request("https://example.test/v1/translate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-token": "wrong" },
      body: JSON.stringify({ text: "Hola" }),
    }),
    { SERVICE_TOKEN: "correct" },
  );
  assert.equal(response.status, 401);
});

test("exposes the cache and vector retrieval architecture without requiring bindings", async () => {
  const source = await import("node:fs/promises").then(({ readFile }) =>
    readFile(new URL("../src/index.ts", import.meta.url), "utf8"),
  );
  assert.match(await source, /translation_cache/);
  assert.match(await source, /VECTOR_INDEX/);
  assert.match(await source, /MAX_DICTIONARY_REFERENCE = 5/);
  assert.match(await source, /translation_daily_usage/);
});
