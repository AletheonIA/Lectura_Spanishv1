import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";

type Body = { id?: string; name?: string; content?: string; position?: number; selection?: string; kind?: string; payload?: unknown };
type LocalStore = { documents: Array<{ id: string; name: string; content: string; createdAt: string; updatedAt: string; position: number }>; events: Array<{ id: string; documentId: string; selection: string; kind: string; payload: string; createdAt: string }> };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
function db() { return env.DB; }
async function localStore(): Promise<{ value: LocalStore; save: (value: LocalStore) => Promise<void> }> {
  const { mkdir, readFile, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const file = join(process.cwd(), ".local", "reader-store.json");
  await mkdir(join(process.cwd(), ".local"), { recursive: true });
  let value: LocalStore = { documents: [], events: [] };
  try { value = JSON.parse(await readFile(file, "utf8")) as LocalStore; } catch { /* First local run. */ }
  return { value, save: async (next) => writeFile(file, JSON.stringify(next, null, 2) + "\n", "utf8") };
}

export async function GET(request: NextRequest) {
  try {
    const database = db();
    const documentId = new URL(request.url).searchParams.get("id");
    if (!database) {
      const store = await localStore();
      if (documentId) return json({ document: store.value.documents.find(document => document.id === documentId) ?? null, events: store.value.events.filter(event => event.documentId === documentId).slice(-100).reverse() });
      return json({ documents: [...store.value.documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(({ content, ...document }) => ({ ...document, characters: content.length })) });
    }
    if (documentId) {
      const documentRows = await database.prepare("SELECT id,name,content,position,created_at AS createdAt,updated_at AS updatedAt FROM reader_documents WHERE id=?").bind(documentId).all();
      const document = documentRows.results[0] ?? null;
      const events = await database.prepare("SELECT id,selection,kind,payload,created_at AS createdAt FROM learning_events WHERE document_id=? ORDER BY created_at DESC LIMIT 100").bind(documentId).all();
      return json({ document, events: events.results });
    }
    const documents = await database.prepare("SELECT id,name,length(content) AS characters,position,created_at AS createdAt,updated_at AS updatedAt FROM reader_documents ORDER BY updated_at DESC").all();
    return json({ documents: documents.results });
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Reader storage unavailable." }, 503); }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as Body;
    if (!body.name?.trim() || !body.content?.trim() || body.content.length > 200_000) return json({ error: "A document name and content up to 200,000 characters are required." }, 400);
    const timestamp = now(); const documentId = body.id?.trim() || id();
    const database = db();
    if (!database) { const store = await localStore(); const existing = store.value.documents.find(document => document.id === documentId); if (existing) Object.assign(existing, { name: body.name.trim(), content: body.content, updatedAt: timestamp, position: Math.max(0, Math.floor(body.position ?? 0)) }); else store.value.documents.push({ id: documentId, name: body.name.trim(), content: body.content, createdAt: timestamp, updatedAt: timestamp, position: Math.max(0, Math.floor(body.position ?? 0)) }); await store.save(store.value); return json({ id: documentId }, 201); }
    await database.prepare("INSERT INTO reader_documents(id,name,content,created_at,updated_at,position) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,content=excluded.content,updated_at=excluded.updated_at,position=excluded.position").bind(documentId, body.name.trim(), body.content, timestamp, timestamp, Math.max(0, Math.floor(body.position ?? 0))).run();
    return json({ id: documentId }, 201);
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Could not save document." }, 503); }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json() as Body;
    const position = body.position;
    if (!body.id || typeof position !== "number" || !Number.isSafeInteger(position) || position < 0) return json({ error: "Document id and non-negative position are required." }, 400);
    const database = db();
    if (!database) { const store = await localStore(); const document = store.value.documents.find(item => item.id === body.id); if (document) { document.position = position; document.updatedAt = now(); await store.save(store.value); } return json({ saved: true }); }
    await database.prepare("UPDATE reader_documents SET position=?,updated_at=? WHERE id=?").bind(position, now(), body.id).run();
    return json({ saved: true });
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Could not save position." }, 503); }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json() as Body;
    if (!body.id || !body.selection?.trim() || !body.kind?.trim()) return json({ error: "Document id, selection, and event kind are required." }, 400);
    const database = db();
    if (!database) { const store = await localStore(); store.value.events.push({ id: id(), documentId: body.id, selection: body.selection.trim(), kind: body.kind.trim(), payload: JSON.stringify(body.payload ?? null), createdAt: now() }); await store.save(store.value); return json({ saved: true }, 201); }
    await database.prepare("INSERT INTO learning_events(id,document_id,selection,kind,payload,created_at) VALUES(?,?,?,?,?,?)").bind(id(), body.id, body.selection.trim(), body.kind.trim(), JSON.stringify(body.payload ?? null), now()).run();
    return json({ saved: true }, 201);
  } catch (error) { return json({ error: error instanceof Error ? error.message : "Could not save learning event." }, 503); }
}
