import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const readerDocuments = sqliteTable("reader_documents", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  content: text("content").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  position: integer("position").notNull().default(0),
});

export const learningEvents = sqliteTable("learning_events", {
  id: text("id").primaryKey(),
  documentId: text("document_id").notNull(),
  selection: text("selection").notNull(),
  kind: text("kind").notNull(),
  payload: text("payload").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => ({
  documentCreatedIndex: uniqueIndex("learning_events_document_created_idx").on(table.documentId, table.createdAt, table.id),
}));
