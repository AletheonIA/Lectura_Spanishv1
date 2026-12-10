import { readFile } from "node:fs/promises";

const endpoint =
  process.env.LECTURA_TRANSLATION_URL || "http://localhost:3000/api/translate";
const fixtures = JSON.parse(
  await readFile(
    new URL("../eval/translation-fixtures.json", import.meta.url),
    "utf8",
  ),
);

function comparable(value) {
  return String(value ?? "")
    .toLocaleLowerCase("en")
    .replace(/[^\p{L}\p{M}\d]+/gu, " ")
    .trim();
}

function tokensBySurface(tokens) {
  return new Map(tokens.map((token) => [comparable(token.surface || token.source), token]));
}

function hasValidSchema(result) {
  return (
    result &&
    typeof result === "object" &&
    typeof result.contextualTranslation === "string" &&
    typeof result.confidence === "string" &&
    Array.isArray(result.tokens) &&
    result.tokens.every(
      (token) =>
        token &&
        typeof token.surface === "string" &&
        token.grammar &&
        typeof token.grammar === "object",
    )
  );
}

function checkFixture(fixture, result) {
  const failures = [];
  if (!result || typeof result !== "object") {
    return ["response was not an object"];
  }
  if (typeof result.contextualTranslation !== "string") {
    failures.push("missing contextualTranslation");
  } else if (
    fixture.expectedContextualTranslation &&
    !comparable(result.contextualTranslation).includes(
      comparable(fixture.expectedContextualTranslation),
    ) &&
    !comparable(fixture.expectedContextualTranslation).includes(
      comparable(result.contextualTranslation),
    )
  ) {
    failures.push(
      `translation mismatch: expected “${fixture.expectedContextualTranslation}”, got “${result.contextualTranslation}”`,
    );
  }
  if (!Array.isArray(result.words)) failures.push("missing words array");
  if (
    fixture.expectedIdiom !== undefined &&
    result.isIdiom !== fixture.expectedIdiom
  ) {
    failures.push(
      `idiom mismatch: expected ${fixture.expectedIdiom}, got ${result.isIdiom}`,
    );
  }
  if (
    fixture.expectedConfidence &&
    result.confidence !== fixture.expectedConfidence
  ) {
    failures.push(
      `confidence mismatch: expected ${fixture.expectedConfidence}, got ${result.confidence}`,
    );
  }

  const bySurface = tokensBySurface(result.tokens || result.words || []);
  for (const [surface, expected] of Object.entries(
    fixture.expectedTokens || {},
  )) {
    const actual = bySurface.get(comparable(surface));
    if (!actual) {
      failures.push(`missing token: ${surface}`);
      continue;
    }
    const grammar = actual.grammar || {};
    if (
      expected.lemma &&
      comparable(actual.lemma) !== comparable(expected.lemma)
    ) {
      failures.push(`${surface} lemma mismatch`);
    }
    if (
      expected.partOfSpeech &&
      comparable(actual.partOfSpeech) !== comparable(expected.partOfSpeech)
    ) {
      failures.push(`${surface} part of speech mismatch`);
    }
    for (const field of ["tense", "person"]) {
      if (expected[field] && comparable(grammar[field]) !== comparable(expected[field])) {
        failures.push(`${surface} ${field} mismatch`);
      }
    }
  }
  return failures;
}

let passed = 0;
let schemaValid = 0;
const failures = [];

for (const fixture of fixtures) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: fixture.selectedText,
        context: fixture.context,
      }),
    });
    const result = await response.json();
    if (hasValidSchema(result)) schemaValid += 1;
    const fixtureFailures = response.ok
      ? checkFixture(fixture, result)
      : [`HTTP ${response.status}: ${result?.error || "unknown error"}`];
    if (!fixtureFailures.length) passed += 1;
    else failures.push({ name: fixture.name, failures: fixtureFailures });
  } catch (error) {
    failures.push({ name: fixture.name, failures: [error.message] });
  }
}

console.log(
  JSON.stringify(
    {
      fixtures: fixtures.length,
      schemaValidityRate: `${schemaValid}/${fixtures.length}`,
      translationPassRate: `${passed}/${fixtures.length}`,
      failures,
    },
    null,
    2,
  ),
);

if (failures.length) process.exitCode = 1;
