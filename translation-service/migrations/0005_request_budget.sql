CREATE TABLE IF NOT EXISTS translation_request_budgets (
  id TEXT PRIMARY KEY NOT NULL,
  cap_micro INTEGER NOT NULL CHECK(cap_micro >= 0),
  spent_micro INTEGER NOT NULL DEFAULT 0 CHECK(spent_micro >= 0),
  reserved_micro INTEGER NOT NULL DEFAULT 0 CHECK(reserved_micro >= 0),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
