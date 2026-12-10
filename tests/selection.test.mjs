import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeSelectionText,
  normalizeSelectionRange,
  selectionLimitError,
  splitParagraphs,
  tokenizeWithOffsets,
} from "../app/selection.mjs";

test('selection limits accept boundaries and reject entire oversized passages', () => {
  assert.equal(selectionLimitError(Array(40).fill('sí').join(' ')), null);
  assert.match(selectionLimitError(Array(41).fill('sí').join(' ')), /40 words/);
  assert.equal(selectionLimitError('a'.repeat(500)), null);
  assert.match(selectionLimitError('a'.repeat(501)), /500 characters/);
});

test('canonical selection keeps source range and text together for backward and repeated selections', () => {
  const text = 'La casa roja.\n\nOtra casa roja.';
  const start = text.lastIndexOf('casa');
  const selected = normalizeSelectionRange(text, start + 7, start + 1);
  assert.deepEqual(selected, { text: 'casa roja', range: { start, end: start + 9 } });
  assert.equal(text.slice(selected.range.start, selected.range.end), selected.text);
  assert.equal(normalizeSelectionRange(text, NaN, 4), null);
  assert.equal(normalizeSelectionRange(text, -10, 0), null);
});

test("expands a partial letter selection to the containing Spanish word", () => {
  const text = "El pingüino camina por la mañana.";
  const start = text.indexOf("ü");

  assert.equal(normalizeSelectionText(text, start, start + 1), "pingüino");
});

test("supports accented Spanish letters and ñ within whole-word expansion", () => {
  const text = "Los niños salíamos temprano.";
  const start = text.indexOf("ñ");

  assert.equal(normalizeSelectionText(text, start, start + 1), "niños");
});

test("preserves deliberate multi-word selections while trimming punctuation edges", () => {
  const text = "Dijo: “Todo viaje comienza con una pregunta.”";
  const start = text.indexOf("odo");
  const end = text.indexOf("preg") + "preg".length;

  assert.equal(
    normalizeSelectionText(text, start, end),
    "Todo viaje comienza con una pregunta",
  );
});

test("ignores whitespace-only selection", () => {
  const text = "casa   verde";
  const start = text.indexOf("   ");

  assert.equal(normalizeSelectionText(text, start, start + 3), null);
});

test("token offsets survive paragraph breaks for selection mapping", () => {
  const text = "Casa azul.\n\nCada mañana.";
  const secondParagraph = splitParagraphs(text)[1];
  const cada = tokenizeWithOffsets(secondParagraph).find(
    (part) => part.token === "Cada",
  );

  assert.deepEqual(cada, {
    token: "Cada",
    start: text.indexOf("Cada"),
    end: text.indexOf("Cada") + "Cada".length,
    isWord: true,
  });
});
