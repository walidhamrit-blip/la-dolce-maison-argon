/**
 * Validation des entrées, sans dépendance externe.
 * Règles strictes : types, longueurs, formats autorisés ; rien n'est « réparé » silencieusement.
 */
import { HttpError } from '../config.ts';

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export const LIMITS = {
  shortText: 120,
  mediumText: 500,
  longText: 5000,
  slug: 80,
  color: 9,
} as const;

export function parseJsonObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'body_not_object', 'Le corps de la requête doit être un objet JSON.');
  }
  return body as Record<string, unknown>;
}

/** Champs inconnus refusés : une faute de frappe ne peut pas modifier une donnée. */
export function assertAllowedKeys(body: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw new HttpError(400, 'unknown_field', `Champ non reconnu : ${key}`);
    }
  }
}

export function requiredString(
  body: Record<string, unknown>,
  field: string,
  options: { min?: number; max?: number; pattern?: RegExp; label?: string } = {},
): string {
  const { min = 1, max = LIMITS.mediumText, pattern, label } = options;
  const value = body[field];
  if (typeof value !== 'string') {
    throw new HttpError(422, 'invalid_string', `Le champ « ${label ?? field} » doit être un texte.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(
      422,
      'invalid_length',
      `Le champ « ${label ?? field} » doit contenir entre ${min} et ${max} caractères.`,
    );
  }
  if (pattern && !pattern.test(trimmed)) {
    throw new HttpError(422, 'invalid_format', `Le format du champ « ${label ?? field} » est invalide.`);
  }
  return trimmed;
}

export function optionalString(
  body: Record<string, unknown>,
  field: string,
  options: { max?: number; pattern?: RegExp; label?: string } = {},
): string | undefined {
  const value = body[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new HttpError(422, 'invalid_string', `Le champ « ${options.label ?? field} » doit être un texte.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return '';
  if (options.max !== undefined && trimmed.length > options.max) {
    throw new HttpError(422, 'invalid_length', `Le champ « ${options.label ?? field} » est trop long.`);
  }
  if (options.pattern && !options.pattern.test(trimmed)) {
    throw new HttpError(422, 'invalid_format', `Le format du champ « ${options.label ?? field} » est invalide.`);
  }
  return trimmed;
}

export function integer(
  body: Record<string, unknown>,
  field: string,
  { min, max, label }: { min: number; max: number; label?: string },
): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(422, 'invalid_integer', `Le champ « ${label ?? field} » doit être un entier entre ${min} et ${max}.`);
  }
  return value;
}

export function optionalInteger(
  body: Record<string, unknown>,
  field: string,
  { min, max, label }: { min: number; max: number; label?: string },
): number | undefined {
  if (body[field] === undefined || body[field] === null) return undefined;
  return integer(body, field, { min, max, label });
}

export function enumeration<T extends string>(
  body: Record<string, unknown>,
  field: string,
  values: readonly T[],
  label?: string,
): T {
  const value = body[field];
  if (typeof value !== 'string' || !values.includes(value as T)) {
    throw new HttpError(422, 'invalid_choice', `Le champ « ${label ?? field} » doit être l'une des valeurs : ${values.join(', ')}.`);
  }
  return value as T;
}

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export function hexColor(body: Record<string, unknown>, field: string, label?: string): string {
  return requiredString(body, field, { max: LIMITS.color, pattern: HEX_COLOR, label });
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slug(body: Record<string, unknown>, field: string): string {
  return requiredString(body, field, { max: LIMITS.slug, pattern: SLUG, label: 'slug' }).toLowerCase();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function optionalEmail(body: Record<string, unknown>, field: string): string | undefined {
  return optionalString(body, field, { max: 254, pattern: EMAIL, label: 'email' });
}

const PHONE = /^[+0-9 ().-]{6,32}$/;

export function optionalPhone(body: Record<string, unknown>, field: string): string | undefined {
  return optionalString(body, field, { max: 32, pattern: PHONE, label: 'téléphone' });
}

export function parseIdParam(value: string | undefined, label = 'identifiant'): string {
  if (!value || !/^[0-9a-fA-F-]{8,40}$/.test(value)) {
    throw new HttpError(400, 'invalid_id', `${label} invalide.`);
  }
  return value;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}
