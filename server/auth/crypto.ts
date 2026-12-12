/**
 * Chiffrement des secrets stockés (secret TOTP).
 *
 * Décision propriétaire : ne pas écrire d'algorithme cryptographique maison.
 * On n'implémente ici que l'assemblage de primitives natives vérifiées :
 * HKDF (RFC 5869) via node:crypto pour dériver la clé, AES-256-GCM natif
 * pour le chiffrement authentifié. Aucune boîte de substitution, aucun mode
 * maison, aucune constante inventée.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // taille recommandée pour GCM
const TAG_BYTES = 16;
const KEY_CONTEXT = 'la-dolce-maison/totp-secret/v1';

export interface SealedSecret {
  cipher: string;
  iv: string;
  tag: string;
}

/** Dérive une clé de 256 bits à partir de APP_SECRET (HKDF-SHA256). */
export function deriveKey(appSecret: string): Buffer {
  const key = hkdfSync('sha256', Buffer.from(appSecret, 'utf8'), Buffer.from(KEY_CONTEXT), Buffer.from('aes-256-gcm'), 32);
  return Buffer.from(key);
}

export function sealSecret(plaintext: string, appSecret: string): SealedSecret {
  const key = deriveKey(appSecret);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    cipher: encrypted.toString('base64url'),
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
  };
}

/**
 * Déchiffre et vérifie l'authenticité. Une clé différente ou un secret altéré
 * lève une erreur : le résultat n'est jamais partiel ni « réparé ».
 */
export function openSecret(sealed: SealedSecret, appSecret: string): string {
  const key = deriveKey(appSecret);
  const iv = Buffer.from(sealed.iv, 'base64url');
  if (iv.length !== IV_BYTES) throw new Error('secret_totp_invalide');
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(sealed.cipher, 'base64url')), decipher.final()]).toString('utf8');
}
