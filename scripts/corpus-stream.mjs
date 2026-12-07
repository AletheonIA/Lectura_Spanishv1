import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';

export async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Keep a trailing word between chunks, including combining accents and apostrophes.
export async function* textChunks(file, size = 16_000) {
  let buffer = '';
  for await (const part of createReadStream(file, { encoding: 'utf8', highWaterMark: 16_000 })) {
    buffer += part;
    while (buffer.length >= size) {
      let end = size;
      while (end > 0 && /[\p{L}\p{M}'’-]/u.test(buffer[end - 1])) end--;
      if (!end) throw new Error('Corpus contains a token longer than the supported chunk size.');
      yield buffer.slice(0, end);
      buffer = buffer.slice(end);
    }
  }
  if (buffer) yield buffer;
}
