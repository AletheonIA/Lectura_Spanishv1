import assert from "node:assert/strict";
import test from "node:test";
const { analyzeSpanish } = await import("../app/linguistics.ts");

test("uses explicit fallback metadata for known irregular forms", () => {
  const result = analyzeSpanish("tengo");
  assert.equal(result.lemma, "tener");
  assert.equal(result.conjugations?.[0].forms[0], "tengo");
});
test("uses a conservative regular-verb fallback and leaves unknown text empty", () => {
  assert.equal(analyzeSpanish("cantar").conjugations?.length, 4);
  assert.deepEqual(analyzeSpanish("xyz"), {});
});
