import { selectionLimitError, spanishWordPattern } from './selection.mjs';
import type { Translation } from './types';

// Shared by the live hook and deterministic request/cancellation checks.
export async function translateSelectedSpan(text: string, context: string, signal: AbortSignal, request: typeof fetch = fetch): Promise<Translation> {
  const error = selectionLimitError(text);
  if (error) throw new Error(error);
  const expected = text.match(spanishWordPattern) ?? [];
  if (expected.length < 2 || context.length > 2_000) throw new Error('Select a valid Spanish phrase within the selection limits.');
  const response = await request('/api/translate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ text, context, mode: 'selection' }),
  });
  const payload = await response.json() as Translation & { error?: string };
  signal.throwIfAborted();
  if (!response.ok) throw new Error(payload.error || 'This phrase could not be translated. Please try again.');
  if (typeof payload.full !== 'string' || !payload.full.trim() || !Array.isArray(payload.words) || payload.words.length !== expected.length
    || payload.words.some((word, index) => typeof word.source !== 'string' || word.source.normalize('NFC') !== expected[index].normalize('NFC'))) {
    throw new Error('The translation did not match the selected phrase. Please try again.');
  }
  return payload;
}
