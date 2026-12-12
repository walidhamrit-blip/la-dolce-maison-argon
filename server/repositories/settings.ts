/** Depot des reglages de la maison (une seule ligne) et des jetons de theme. */
import type { Db, SqlParam } from '../db/contract.ts';
import { expectExactlyOne } from '../db/guards.ts';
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

export async function getSettings(db: Db): Promise<Settings> {
  const row = await db.get<Settings>(`SELECT * FROM settings WHERE id = 1`);
  if (!row) throw new Error('Réglages introuvables : la migration initiale est incomplète.');
  return row;
}

/**
 * Met a jour les reglages par liste blanche. La version sert de controle de
 * concurrence optimiste : l'UPDATE est conditionne par `version = ?` et
 * l'absence de ligne modifiee est traitee comme un conflit, jamais comme un
 * succes silencieux.
 */
export async function updateSettings(
  db: Db,
  patch: Partial<Record<SettingsField, SqlParam>>,
  context: { expectedVersion: number; actorId: string | null },
): Promise<Settings> {
  const fields = Object.keys(patch).filter((key): key is SettingsField =>
    (SETTINGS_MUTABLE_FIELDS as readonly string[]).includes(key),
  );
  if (fields.length === 0) return getSettings(db);

  const current = await getSettings(db);
  if (current.version !== context.expectedVersion) {
    throw new Error('version_conflict');
  }

  const assignments = fields.map((field) => `"${field}" = ?`).join(', ');
  const values: SqlParam[] = fields.map((field) => patch[field] ?? null);
  const result = await db.run(
    `UPDATE settings SET ${assignments}, version = version + 1, updated_at = ?, updated_by = ? WHERE id = 1 AND version = ?`,
    [...values, nowIso(), context.actorId, context.expectedVersion],
  );
  expectExactlyOne(result, 'version_conflict', 'Réglages modifiés entre-temps : rechargez puis réessayez.');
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

export async function listThemeTokens(db: Db): Promise<ThemeToken[]> {
  return db.query<ThemeToken>(
    `SELECT key, value, label_fr, label_ar, sort_order, updated_at, updated_by
     FROM theme_tokens ORDER BY sort_order, key`,
  );
}

export async function updateThemeToken(
  db: Db,
  key: string,
  value: string,
  actorId: string | null,
): Promise<ThemeToken> {
  const existing = await db.get<ThemeToken>(`SELECT * FROM theme_tokens WHERE key = ?`, [key]);
  if (!existing) throw new Error('not_found');
  const result = await db.run(`UPDATE theme_tokens SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?`, [
    value,
    nowIso(),
    actorId,
    key,
  ]);
  expectExactlyOne(result, 'not_found', 'Jeton de thème introuvable.');
  return (await db.get<ThemeToken>(`SELECT * FROM theme_tokens WHERE key = ?`, [key]))!;
}

/** Projection publique : uniquement les informations destinees a la vitrine. */
export async function publicTheme(db: Db): Promise<{ tokens: Record<string, string>; mode: string }> {
  const settings = await getSettings(db);
  const tokens: Record<string, string> = {};
  for (const token of await listThemeTokens(db)) tokens[token.key] = token.value;
  return { tokens, mode: settings.theme_mode };
}
