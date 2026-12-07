type PdfDocument = {
  numPages: number;
  getPage(page: number): Promise<{
    getTextContent(): Promise<{ items: Array<unknown> }>;
    cleanup(): unknown;
  }>;
};

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 300;
export class PdfImportLimitError extends Error { constructor(message: string) { super(message); this.name = 'PdfImportLimitError'; } }

export async function extractPdfText(pdf: PdfDocument): Promise<string> {
  if (pdf.numPages > MAX_PDF_PAGES) throw new PdfImportLimitError(`This PDF has ${pdf.numPages} pages. Lectura supports up to ${MAX_PDF_PAGES} pages at a time.`);
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    try {
      const content = await page.getTextContent();
      const pageText = content.items.map(item => {
        if (!item || typeof item !== 'object' || !('str' in item)) return '';
        return typeof item.str === 'string' ? item.str : '';
      }).join(' ').replace(/\s+([,.;:!?])/g, '$1').trim();
      if (pageText) pages.push(`— Page ${i} —\n${pageText}`);
    } finally {
      page.cleanup();
    }
  }
  const text = pages.join('\n\n').trim();
  if (!text) throw new Error('PDF_NO_TEXT');
  return text;
}

export function pdfImportError(error: unknown): string {
  if (error instanceof Error && error.message === 'PDF_NO_TEXT') {
    return 'This PDF has no readable text. For a scanned PDF, extract its text with OCR and paste it here.';
  }
  if (error instanceof PdfImportLimitError) return error.message;
  const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (name === 'PasswordException') return 'This PDF is password-protected. Open an unlocked copy or paste its text here.';
  if (name === 'InvalidPDFException') return 'This PDF is damaged or is not a valid PDF. Choose another file or paste its text here.';
  return 'Could not read this PDF. Try again, choose another file, or paste its text here.';
}
