/** Identifiants opaques et empreintes. Aucune dépendance externe. */
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';

/** Identifiant UUID v4 pour toutes les entités. */
export function newId(): string {
  return randomUUID();
}

/** Jeton aléatoire URL-safe de `bytes` octets (32 octets = 256 bits par défaut). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Empreinte SHA-256 d'un contenu binaire (fichiers, sauvegardes). */
export function sha256Bytes(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Comparaison à temps constant de deux chaînes (même longueur attendue). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function nowIso(): string {
  return new Date().toISOString();
}
