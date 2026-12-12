/** Dépôt des réglages de la maison (une seule ligne) et des jetons de thème. */
import type { Db, SqlParam } from '../db.ts';
import { nowIso } from '../ids.ts';

export interface Settings {
  shop_name: string;
  tagline: string;
  contact_email: string;
  contact_phone: string;
  address_en: string;
  address_ar: string;
  currency_code: string;
  currency_scale: number;
  locale_default: 'en' | 'ar';
  theme_mode: 'light' | 'dark' | 'system';
  orders_enabled: number;
  version: number;
  updated_at: string;
  updated_by: string | null;
}

export const SETTINGS_MUTABLE_FIELDS = [
  'shop_name',
  'tagline',
  'contact_email',
  'contact_phone',
  'address_en',
  'address_ar',
  'currency_code',
  'currency_scale',
  'locale_default',
  'theme_mode',
] as const;

export type SettingsField = (typeof SETTINGS_MUTABLE_FIELDS)[number];

export function getSettings(db: Db): Settings {
  const row = db.get<Settings>(`SELECT * FROM settings WHERE id = 1`);
  if (!row) throw new Error('Réglages introuvables : la migration initiale est incomplète.');
  return row;
}

/**
 * Met à jour les réglages par liste blanche. Utilise la version comme contrôle
 * de concurrence optimiste : si `expectedVersion` ne correspond pas, une
 * HttpError 409 est levée et rien n'est modifié.
 */
export function updateSettings(
  db: Db,
  patch: Partial<Record<SettingsField, SqlParam>>,
  context: { expectedVersion: number; actorId: string | null },
): Settings {
  const fields = Object.keys(patch).filter((key): key is SettingsField =>
    (SETTINGS_MUTABLE_FIELDS as readonly string[]).includes(key),
  );
  if (fields.length === 0) return getSettings(db);

  const current = getSettings(db);
  if (current.version !== context.expectedVersion) {
    throw new Error('version_conflict');
  }

  const assignments = fields.map((field) => `"${field}" = ?`).join(', ');
  const values: SqlParam[] = fields.map((field) => patch[field] ?? null);
  db.run(
    `UPDATE settings SET ${assignments}, version = version + 1, updated_at = ?, updated_by = ? WHERE id = 1 AND version = ?`,
    [...values, nowIso(), context.actorId, context.expectedVersion],
  );
  return getSettings(db);
}

export interface ThemeToken {
  key: string;
  value: string;
  label_fr: string;
  label_ar: string;
  sort_order: number;
  updated_at: string;
  updated_by: string | null;
}

export function listThemeTokens(db: Db): ThemeToken[] {
  return db.query<ThemeToken>(
    `SELECT key, value, label_fr, label_ar, sort_order, updated_at, updated_by
     FROM theme_tokens ORDER BY sort_order, key`,
  );
}

export function updateThemeToken(
  db: Db,
  key: string,
  value: string,
  actorId: string | null,
): ThemeToken {
  const existing = db.get<ThemeToken>(`SELECT * FROM theme_tokens WHERE key = ?`, [key]);
  if (!existing) throw new Error('not_found');
  db.run(`UPDATE theme_tokens SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?`, [
    value,
    nowIso(),
    actorId,
    key,
  ]);
  return db.get<ThemeToken>(`SELECT * FROM theme_tokens WHERE key = ?`, [key])!;
}

/** Projection publique : uniquement les informations destinées à la vitrine. */
export function publicTheme(db: Db): { tokens: Record<string, string>; mode: string } {
  const settings = getSettings(db);
  const tokens: Record<string, string> = {};
  for (const token of listThemeTokens(db)) tokens[token.key] = token.value;
  return { tokens, mode: settings.theme_mode };
}
