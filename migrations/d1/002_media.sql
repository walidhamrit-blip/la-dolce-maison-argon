-- Migrations D1 — B3.1 Preview
-- Source : server/migrations/002_media.sql (non modifiee).
-- Adaptations D1 : aucune. Les fichiers restent hors base (R2 a l etape suivante) ; seule l empreinte est stockee.
-- Aucune difference de dialecte SQL n a ete necessaire ; voir
-- docs/BACKOFFICE-08-B3.1-D1-PREP.md pour le rapport de compatibilite.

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
