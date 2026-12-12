-- Migrations D1 — B3.1 Preview
-- Source : server/migrations/003_acces.sql (non modifiee).
-- Adaptations D1 : aucune. COLLATE NOCASE, CHECK et ON DELETE CASCADE sont pris en charge ; FK actives d office.
-- Aucune difference de dialecte SQL n a ete necessaire ; voir
-- docs/BACKOFFICE-08-B3.1-D1-PREP.md pour le rapport de compatibilite.

-- Phase 2 — accès administrateur, sessions, rôles et permissions.

-- Comptes administrateurs. Aucun mot de passe en clair : uniquement une empreinte scrypt.
CREATE TABLE admin_users (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name       TEXT NOT NULL,
  password_hash      TEXT NOT NULL,
  is_active          INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  failed_password    INTEGER NOT NULL DEFAULT 0 CHECK (failed_password >= 0),
  locked_until       TEXT,
  totp_enrolled_at   TEXT,
  last_login_at      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  version            INTEGER NOT NULL DEFAULT 1
);

-- Secret TOTP chiffré (AES-256-GCM). La clé est dérivée de APP_SECRET, jamais stockée ici.
CREATE TABLE admin_totp (
  admin_id     TEXT PRIMARY KEY REFERENCES admin_users(id) ON DELETE CASCADE,
  secret_cipher TEXT NOT NULL,
  secret_iv     TEXT NOT NULL,
  secret_tag    TEXT NOT NULL,
  last_step     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  confirmed_at  TEXT
);

-- Codes de secours : hachés, usage unique, jamais affichable après création.
CREATE TABLE admin_recovery_codes (
  id         TEXT PRIMARY KEY,
  admin_id   TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  used_at    TEXT
);

CREATE INDEX idx_recovery_admin ON admin_recovery_codes (admin_id, used_at);

-- Sessions : seul l'empreinte du jeton est stockée. Deux états distincts.
CREATE TABLE sessions (
  id             TEXT PRIMARY KEY,
  token_hash     TEXT NOT NULL UNIQUE,
  admin_id       TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  state          TEXT NOT NULL CHECK (state IN ('pending_totp', 'active')),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_seen_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at     TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  revoked_at     TEXT,
  ip             TEXT,
  user_agent     TEXT
);

CREATE INDEX idx_sessions_admin ON sessions (admin_id, revoked_at);
CREATE INDEX idx_sessions_hash ON sessions (token_hash);

-- Tentatives de connexion : sert au verrouillage et à l'audit.
CREATE TABLE login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  email      TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('password', 'totp', 'recovery')),
  outcome    TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'locked')),
  reason     TEXT,
  ip         TEXT
);

CREATE INDEX idx_attempts_email ON login_attempts (email, occurred_at);
CREATE INDEX idx_attempts_ip ON login_attempts (ip, occurred_at);

-- Rôles et permissions : contrôle serveur, refus par défaut.
CREATE TABLE roles (
  key         TEXT PRIMARY KEY,
  label_fr    TEXT NOT NULL,
  label_ar    TEXT NOT NULL,
  is_system   INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE permissions (
  key         TEXT PRIMARY KEY,
  label_fr    TEXT NOT NULL,
  label_ar    TEXT NOT NULL
);

CREATE TABLE role_permissions (
  role_key       TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_key, permission_key)
);

CREATE TABLE admin_user_roles (
  admin_id   TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  role_key   TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  granted_by TEXT,
  PRIMARY KEY (admin_id, role_key)
);

INSERT INTO roles (key, label_fr, label_ar, is_system, sort_order) VALUES
  ('owner',   'Propriétaire', 'المالك',        1, 1),
  ('manager', 'Gestionnaire', 'المدير',        1, 2),
  ('editor',  'Éditeur',      'المحرر',        1, 3),
  ('viewer',  'Lecture seule','قراءة فقط',     1, 4);

INSERT INTO permissions (key, label_fr, label_ar) VALUES
  ('dashboard.read', 'Voir le tableau de bord', 'عرض لوحة التحكم'),
  ('audit.read',     'Consulter le journal',    'عرض السجل'),
  ('session.manage', 'Gérer ses sessions',      'إدارة الجلسات'),
  ('catalog.read',   'Lire le catalogue',       'قراءة الكتالوج'),
  ('catalog.write',  'Modifier le catalogue',   'تعديل الكتالوج'),
  ('content.read',   'Lire les contenus',       'قراءة المحتويات'),
  ('content.write',  'Modifier les contenus',   'تعديل المحتويات'),
  ('orders.read',    'Lire les commandes',      'قراءة الطلبات'),
  ('orders.write',   'Modifier les commandes',  'تعديل الطلبات'),
  ('settings.read',  'Lire les réglages',       'قراءة الإعدادات'),
  ('settings.write', 'Modifier les réglages',   'تعديل الإعدادات'),
  ('admins.manage',  'Gérer les administrateurs','إدارة المسؤولين'),
  ('backup.run',     'Lancer une sauvegarde',   'تشغيل نسخة احتياطية');

-- Propriétaire : toutes les permissions.
INSERT INTO role_permissions (role_key, permission_key)
SELECT 'owner', key FROM permissions;

INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('manager', 'dashboard.read'), ('manager', 'audit.read'), ('manager', 'session.manage'),
  ('manager', 'catalog.read'),   ('manager', 'catalog.write'),
  ('manager', 'content.read'),   ('manager', 'content.write'),
  ('manager', 'orders.read'),    ('manager', 'orders.write'),
  ('manager', 'settings.read'),
  ('editor', 'dashboard.read'),  ('editor', 'catalog.read'), ('editor', 'catalog.write'),
  ('editor', 'content.read'),    ('editor', 'content.write'),
  ('viewer', 'dashboard.read'),  ('viewer', 'catalog.read'), ('viewer', 'content.read'),
  ('viewer', 'orders.read'),     ('viewer', 'settings.read');
