import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('reader persistence survives a database close and reopen', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lectura-reader-'));
  const file = join(directory, 'reader.sqlite');
  const migration = await readFile(new URL('../drizzle/0000_slippery_nekra.sql', import.meta.url), 'utf8');
  const first = new DatabaseSync(file);
  first.exec(migration.replaceAll(/--> statement-breakpoint/g, ''));
  first.prepare('INSERT INTO reader_documents (id,name,content,created_at,updated_at,position) VALUES (?,?,?,?,?,?)').run('doc-1', 'Test reading', 'Cuando era niño.', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 18);
  first.prepare('INSERT INTO learning_events (id,document_id,selection,kind,payload,created_at) VALUES (?,?,?,?,?,?)').run('event-1', 'doc-1', 'niño', 'word_lookup', '{"lemma":"niño"}', '2026-01-01T00:00:01Z');
  first.close();
  const reopened = new DatabaseSync(file);
  assert.deepEqual(reopened.prepare('SELECT id,name,content,position FROM reader_documents').all().map(row => ({ ...row })), [{ id: 'doc-1', name: 'Test reading', content: 'Cuando era niño.', position: 18 }]);
  assert.deepEqual(reopened.prepare('SELECT document_id,selection,kind FROM learning_events').all().map(row => ({ ...row })), [{ document_id: 'doc-1', selection: 'niño', kind: 'word_lookup' }]);
  reopened.prepare('UPDATE reader_documents SET position=? WHERE id=?').run(42, 'doc-1');
  reopened.close();
  const final = new DatabaseSync(file);
  assert.equal(final.prepare('SELECT position FROM reader_documents WHERE id=?').get('doc-1').position, 42);
  final.close();
  await rm(directory, { recursive: true, force: true });
});
