import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPdfText, pdfImportError } from '../app/pdf-import.ts';

test('PDF extraction preserves page boundaries and releases each page', async () => {
  const cleaned = [];
  const text = await extractPdfText({
    numPages: 2,
    async getPage(i) {
      return {
        async getTextContent() { return { items: i === 1 ? [{ str: 'El niño' }, { str: '.' }] : [{ str: 'Sí, mañana.' }] }; },
        cleanup() { cleaned.push(i); },
      };
    },
  });
  assert.equal(text, '— Page 1 —\nEl niño.\n\n— Page 2 —\nSí, mañana.');
  assert.deepEqual(cleaned, [1, 2]);
});

test('PDF extraction cleans failed pages and distinguishes failure causes', async () => {
  let cleaned = false;
  await assert.rejects(extractPdfText({ numPages: 1, async getPage() {
    return { async getTextContent() { throw new Error('read failure'); }, cleanup() { cleaned = true; } };
  } }), /read failure/);
  assert.equal(cleaned, true);
  await assert.rejects(extractPdfText({ numPages: 0, async getPage() {} }), /PDF_NO_TEXT/);
  assert.match(pdfImportError(new Error('PDF_NO_TEXT')), /OCR/);
  assert.match(pdfImportError({ name: 'PasswordException' }), /password-protected/);
  assert.match(pdfImportError({ name: 'InvalidPDFException' }), /damaged/);
  assert.match(pdfImportError(new Error('network')), /Try again/);
});
