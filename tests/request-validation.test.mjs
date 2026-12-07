import assert from "node:assert/strict";
import test from "node:test";
const { validateTranslationRequest } = await import("../app/api/translate/request.ts");

test("validates bounded translation requests and derives tokens", () => {
  const result = validateTranslationRequest({ text: "Tengo que estudiar", context: "Mañana tengo que estudiar." });
  assert.deepEqual(result.request.tokens, ["Tengo", "que", "estudiar"]);
  assert.equal(result.request.mode, "details");
});
test("rejects unsupported modes and invalid context", () => {
  assert.equal("error" in validateTranslationRequest({ text: "casa", mode: "document" }), true);
  assert.deepEqual(validateTranslationRequest({ text: "casa", context: 3 }), { error: "Invalid context" });
});
