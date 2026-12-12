-- Phase 1 — inventaire des médias (les fichiers vivent hors base, dans DATA_DIR).

CREATE TABLE media (
  id          TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL CHECK (bytes > 0),
  sha256      TEXT NOT NULL,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  uploaded_by TEXT
);
