import assert from "node:assert/strict";
import test from "node:test";
import { checkLocalTranslationService } from "../scripts/check-local-service.mjs";
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

test("reports an actionable failure when the local translation service is inactive", async () => {
  const result = await checkLocalTranslationService(new URL("./fixtures/missing-runtime.json", import.meta.url));
  assert.equal(result.ok, false);
  assert.match(result.message, /dev:local/);
});

test('distinguishes a reachable but empty dictionary from usable storage', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'lectura-health-'));
  try {
    const file = join(directory, 'runtime.json');
    await writeFile(file, JSON.stringify({ url: 'http://127.0.0.1:8787', serviceToken: 'fixture' }));
    let forms = 0;
    t.mock.method(globalThis, 'fetch', async url => Response.json(url.endsWith('/health') ? { storageConfigured: true } : { forms }));
    assert.match((await checkLocalTranslationService(pathToFileURL(file))).message, /dictionary is empty/);
    forms = 12000;
    const result = await checkLocalTranslationService(pathToFileURL(file));
    assert.equal(result.ok, true);
    assert.match(result.message, /12,000/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
