CREATE TABLE IF NOT EXISTS word_forms (
  id TEXT PRIMARY KEY,
  language TEXT NOT NULL,
  form TEXT NOT NULL,
  UNIQUE(language, form)
);
CREATE TABLE IF NOT EXISTS lemmas (
  id TEXT PRIMARY KEY,
  language TEXT NOT NULL,
  lemma TEXT NOT NULL,
  part_of_speech TEXT NOT NULL,
  UNIQUE(language, lemma, part_of_speech)
);
CREATE TABLE IF NOT EXISTS form_analyses (
  id TEXT PRIMARY KEY,
  form_id TEXT NOT NULL REFERENCES word_forms(id),
  lemma_id TEXT NOT NULL REFERENCES lemmas(id),
  grammar_json TEXT NOT NULL,
  source TEXT NOT NULL,
  review_status TEXT NOT NULL CHECK(review_status IN ('reviewed', 'unreviewed')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS form_analyses_form_idx ON form_analyses(form_id, review_status);
CREATE TABLE IF NOT EXISTS definitions (
  analysis_id TEXT NOT NULL REFERENCES form_analyses(id),
  target_language TEXT NOT NULL,
  meaning TEXT NOT NULL,
  PRIMARY KEY(analysis_id, target_language, meaning)
);
CREATE TABLE IF NOT EXISTS corpus_chunks (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS corpus_forms (
  form TEXT PRIMARY KEY,
  occurrences INTEGER NOT NULL DEFAULT 0 CHECK(occurrences >= 0)
);
CREATE TABLE IF NOT EXISTS corpus_chunk_forms (
  chunk_id TEXT NOT NULL REFERENCES corpus_chunks(id),
  form TEXT NOT NULL,
  occurrences INTEGER NOT NULL CHECK(occurrences > 0),
  PRIMARY KEY(chunk_id, form)
);
CREATE TRIGGER IF NOT EXISTS corpus_count_insert AFTER INSERT ON corpus_chunk_forms
BEGIN
  INSERT INTO corpus_forms(form, occurrences) VALUES(NEW.form, NEW.occurrences)
  ON CONFLICT(form) DO UPDATE SET occurrences = occurrences + NEW.occurrences;
END;
CREATE INDEX IF NOT EXISTS corpus_frequency_idx ON corpus_forms(occurrences DESC, form);
