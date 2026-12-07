import assert from "node:assert/strict";
import test from "node:test";

const { buildTranslationInput } = await import(
  "../app/api/translate/prompt.ts"
);
const { isTranslationAnalysis, isTranslationSummary } = await import(
  "../app/api/translate/schema.ts"
);

test("includes selection, context, type, and expected tokens in model input", () => {
  const input = JSON.parse(
    buildTranslationInput({
      selectedText: "tengo que estudiar",
      context: "Mañana tengo que estudiar para el examen.",
      selectionType: "phrase",
      tokens: ["tengo", "que", "estudiar"],
    }),
  );

  assert.deepEqual(input, {
    selection_type: "phrase",
    expected_tokens: ["tengo", "que", "estudiar"],
    selected_text: "tengo que estudiar",
    surrounding_context: "Mañana tengo que estudiar para el examen.",
  });
});

test("accepts complete analysis and rejects invalid enum values", () => {
  const analysis = {
    selectionType: "phrase",
    contextualTranslation: "I have to study.",
    literalTranslation: "I have that to study.",
    isIdiom: false,
    phraseExplanation: "Tener que + infinitive expresses obligation.",
    tokens: [
      {
        surface: "tengo",
        lemma: "tener",
        standaloneMeaning: "have",
        contextualMeaning: "have",
        partOfSpeech: "Verb",
        grammar: {
          gender: null,
          number: "singular",
          tense: "present",
          mood: "indicative",
          person: "first",
        },
      },
    ],
    teachingExplanation: null,
    confidence: "high",
    uncertaintyNote: null,
  };

  assert.equal(isTranslationAnalysis(analysis), true);
  assert.equal(
    isTranslationAnalysis({ ...analysis, confidence: "certain" }),
    false,
  );
});

test("accepts the compact immediate translation summary", () => {
  assert.equal(
    isTranslationSummary({
      selectionType: "phrase",
      contextualTranslation: "I have to study.",
      literalTranslation: null,
      isIdiom: false,
      phraseExplanation: null,
      tokens: [
        { surface: "tengo", standaloneMeaning: "have", contextualMeaning: "have" },
        { surface: "que", standaloneMeaning: "that", contextualMeaning: "to" },
      ],
      confidence: "high",
      uncertaintyNote: null,
    }),
    true,
  );
  assert.equal(
    isTranslationSummary({
      selectionType: "phrase",
      contextualTranslation: "I have to study.",
      tokens: [],
    }),
    false,
  );
});
