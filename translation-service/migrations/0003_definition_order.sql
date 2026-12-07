-- Preserve dictionary sense order. Existing rows remain available; reimport
-- their original source to restore ordering that older imports did not store.
ALTER TABLE definitions ADD COLUMN position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0);
