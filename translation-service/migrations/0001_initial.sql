CREATE TABLE IF NOT EXISTS translations (
  id TEXT PRIMARY KEY NOT NULL,
  source_hash TEXT NOT NULL,
  source_text TEXT NOT NULL,
  contextual_translation TEXT NOT NULL,
  literal_translation TEXT,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  token_count INTEGER NOT NULL,
  analysis_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS translations_source_hash_idx
  ON translations (source_hash);

CREATE TABLE IF NOT EXISTS dictionary_entries (
  id TEXT PRIMARY KEY NOT NULL,
  spanish TEXT NOT NULL,
  english TEXT NOT NULL,
  part_of_speech TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (spanish, english, part_of_speech)
);

CREATE INDEX IF NOT EXISTS dictionary_entries_spanish_idx
  ON dictionary_entries (spanish);

CREATE TABLE IF NOT EXISTS translation_cache (
  cache_key TEXT PRIMARY KEY NOT NULL,
  source_text TEXT NOT NULL,
  context_text TEXT NOT NULL,
  selection_type TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_hit_at TEXT
);

CREATE INDEX IF NOT EXISTS translation_cache_source_idx
  ON translation_cache (source_text, context_text);

CREATE TABLE IF NOT EXISTS translation_usage (
  id TEXT PRIMARY KEY NOT NULL,
  cache_key TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  cache_hit INTEGER NOT NULL DEFAULT 0,
  dictionary_hit INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS translation_usage_created_idx
  ON translation_usage (created_at);

CREATE TABLE IF NOT EXISTS translation_daily_usage (
  usage_day TEXT PRIMARY KEY NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
