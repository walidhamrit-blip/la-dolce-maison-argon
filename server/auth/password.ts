/**
 * Mots de passe : scrypt natif de Node (recommandation OWASP), sel aléatoire,
 * comparaison à temps constant. Aucun algorithme maison.
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const KEY_LENGTH = 64;
const SALT_BYTES = 16;
// N=2^15 (32768), r=8, p=1 : paramètres OWASP pour scrypt, coût mémoire ~32 Mo.
const PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/** Format : scrypt$N$r$p$selBase64url$empreinteBase64url */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const derived = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64url'), derived.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltValue, hashValue] = parts;
  const salt = Buffer.from(saltValue, 'base64url');
  const expected = Buffer.from(hashValue, 'base64url');
  const derived = await scrypt(password.normalize('NFKC'), salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/**
 * Empreinte factice utilisée pour vérifier un mot de passe même quand le compte
 * n'existe pas : le temps de réponse ne révèle pas l'existence du compte.
 */
let dummyHash: string | undefined;
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= await hashPassword('mot-de-passe-factice-pour-délai-constant');
  await verifyPassword(password, dummyHash);
}

/** Liste locale des mots de passe les plus courants : refusés. */
const COMMON = new Set([
  '123456', '12345678', '123456789', '1234567890', 'password', 'motdepasse', 'azerty', 'qwerty',
  'qwerty123', 'admin', 'administrateur', 'letmein', 'welcome', 'iloveyou', 'monkey', 'dragon',
  'sunshine', 'princess', 'football', 'baseball', 'abc123', 'password1', 'password123',
  '000000', '111111', '123123', '654321', 'senha', 'contraseña', 'كلمةالسر', 'باسورد',
  'ladolcemaison', 'dolce', 'maison', 'tripoli', 'parfum', 'perfume', 'libya', 'ليبيا',
]);

export interface PasswordPolicyResult {
  ok: boolean;
  errors: string[];
}

/**
 * Politique : 12 caractères minimum, pas de mot de passe courant, pas de
 * caractère répété indéfiniment, pas de suite évidente. Aucune exigence de
 * symboles imposés (contre-productive en pratique).
 */
export function checkPasswordPolicy(password: string): PasswordPolicyResult {
  const errors: string[] = [];
  const normalized = password.normalize('NFKC');
  if (normalized.length < 12) errors.push('Le mot de passe doit contenir au moins 12 caractères.');
  if (normalized.length > 256) errors.push('Le mot de passe ne doit pas dépasser 256 caractères.');
  if (COMMON.has(normalized.toLowerCase().trim())) errors.push('Ce mot de passe figure parmi les plus courants ; choisissez-en un autre.');
  if (/^(.)\1+$/.test(normalized)) errors.push('Le mot de passe ne peut pas être un seul caractère répété.');
  // Chiffres ou lettres répétés en boucle (ex. 123456789012).
  if (/^(\d{2,6})\1+$/.test(normalized)) errors.push('Évitez les répétitions de chiffres.');
  // Séquence croissante ou décroissante de chiffres (123456…, 987654…).
  if (/^(\d)\1*$/.test(normalized) === false && normalized.length >= 8 && /^[0-9]+$/.test(normalized)) {
    const digits = [...normalized].map(Number);
    const ascending = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 1) % 10);
    const descending = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 9) % 10);
    if (ascending || descending) errors.push('Évitez les suites de chiffres.');
  }
  if (/^(0123456789|abcdefghij|azertyuiop|qwertyuiop)/i.test(normalized)) errors.push('Évitez les suites de clavier ou de chiffres.');
  return { ok: errors.length === 0, errors };
}
