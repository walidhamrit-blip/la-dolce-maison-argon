-- Migrations D1 — B3.1 Preview
-- Source : server/migrations/001_socle.sql (non modifiee).
-- Adaptations D1 : aucune. FK toujours actives dans D1 (pas de PRAGMA). Triggers RAISE(ABORT) pris en charge.
-- Aucune difference de dialecte SQL n a ete necessaire ; voir
-- docs/BACKOFFICE-08-B3.1-D1-PREP.md pour le rapport de compatibilite.

-- Phase 1 — socle : réglages, jetons de thème, migrations, journal d'audit.

-- Réglages généraux de la maison (une seule ligne, id = 1).
-- Toutes les valeurs commerciales restent vides par défaut : aucune donnée n'est inventée.
CREATE TABLE settings (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  shop_name     TEXT    NOT NULL DEFAULT 'La Dolce Maison',
  tagline       TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  address_en    TEXT,
  address_ar    TEXT,
  currency_code TEXT    NOT NULL DEFAULT 'USD',
  currency_scale INTEGER NOT NULL DEFAULT 2 CHECK (currency_scale BETWEEN 0 AND 4),
  locale_default TEXT   NOT NULL DEFAULT 'en' CHECK (locale_default IN ('en', 'ar')),
  theme_mode    TEXT    NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light', 'dark', 'system')),
  orders_enabled INTEGER NOT NULL DEFAULT 0 CHECK (orders_enabled IN (0, 1)),
  version       INTEGER NOT NULL DEFAULT 1,
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by    TEXT
);

INSERT INTO settings (id) VALUES (1);

-- Jetons de thème : les 10 couleurs actuelles du design, valeurs identiques au départ.
CREATE TABLE theme_tokens (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  label_fr   TEXT NOT NULL,
  label_ar   TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT
);

INSERT INTO theme_tokens (key, value, label_fr, label_ar, sort_order) VALUES
  ('gold',      '#C6A15B', 'Or principal',        'الذهبي الأساسي',     1),
  ('gold_deep', '#B9975B', 'Or profond',          'الذهبي الغامق',      2),
  ('gold_pale', '#E9D9B8', 'Or pâle',             'الذهبي الفاتح',      3),
  ('ink',       '#1C1611', 'Encre',               'الحبر',              4),
  ('ink_soft',  '#17110C', 'Encre douce',         'الحبر الناعم',       5),
  ('cream',     '#FBF7F0', 'Crème',               'الكريمي',            6),
  ('cream_deep','#EFE6D6', 'Crème profonde',      'الكريمي الداكن',     7),
  ('burgundy',  '#2A0E14', 'Bordeaux',            'العنابي',            8),
  ('danger',    '#C0392B', 'Rouge alerte',        'الأحمر',             9),
  ('sale',      '#9A5B43', 'Terre de vente',      'لون التخفيض',       10);

-- Registre des migrations : créé par l'exécuteur (server/migrations.ts).

-- Journal d'audit append-only : les mises à jour et suppressions sont refusées.
CREATE TABLE audit_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actor_id      TEXT,
  actor_label   TEXT,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     TEXT,
  summary       TEXT NOT NULL,
  before_json   TEXT,
  after_json    TEXT,
  request_id    TEXT
);

CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_events est en écriture seule');
END;

CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_events est en écriture seule');
END;
