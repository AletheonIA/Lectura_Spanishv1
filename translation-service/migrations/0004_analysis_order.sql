-- Preserve the source dictionary's order of grammatical alternatives.
ALTER TABLE form_analyses ADD COLUMN position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0);
