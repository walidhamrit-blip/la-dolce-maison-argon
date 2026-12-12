/**
 * TOTP : utilise la bibliothèque `otpauth` (MIT, maintenue, conforme RFC 6238),
 * vérifiée dans les tests contre les vecteurs officiels du RFC.
 *
 * Décision propriétaire : aucune implémentation cryptographique maison.
 * Ce module ne fait qu'orchestrer la bibliothèque : génération de secret,
 * vérification avec fenêtre ±1 pas, prévention du rejeu par étape consommée,
 * QR code généré côté serveur par `qrcode` (jamais par un service externe).
 *
 * Note de sécurité : la spécification TOTP impose SHA-1 ; ce n'est pas un choix
 * de conception mais une contrainte de compatibilité des applications
 * d'authentification. La génération de codes n'exploite pas de collision SHA-1.
 */
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { randomBytes } from 'node:crypto';

export const TOTP_CONFIG = {
  issuer: 'La Dolce Maison',
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  /** ±1 pas : tolère une horloge décalée de 30 s sans ouvrir une large fenêtre. */
  window: 1,
} as const;

export function createSecret(): OTPAuth.Secret {
  // 20 octets (160 bits) : longueur recommandée par le RFC 4226.
  return new OTPAuth.Secret({ size: 20 });
}

function buildTotp(secretBase32: string, label: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: TOTP_CONFIG.issuer,
    label,
    algorithm: TOTP_CONFIG.algorithm,
    digits: TOTP_CONFIG.digits,
    period: TOTP_CONFIG.period,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/** URI otpauth:// à encoder dans le QR code. */
export function provisioningUri(secretBase32: string, label: string): string {
  return buildTotp(secretBase32, label).toString();
}

/** QR code PNG encodé en data URL. Généré en local, aucune requête réseau. */
export async function qrDataUrl(secretBase32: string, label: string): Promise<string> {
  return QRCode.toDataURL(provisioningUri(secretBase32, label), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: { dark: '#1C1611', light: '#FBF7F0' },
  });
}

/**
 * Vérifie un code. Renvoie l'étape (période) validée, ou null.
 * Le rejeu est empêché par l'appelant : l'étape renvoyée doit être strictement
 * supérieure à `lastStep` enregistré en base.
 */
export function verifyTotp(
  secretBase32: string,
  label: string,
  token: string,
  lastStep: number,
  now: number = Date.now(),
): { ok: true; step: number } | { ok: false; reason: 'format' | 'invalid' | 'replay' } {
  if (!/^\d{6}$/.test(token.trim())) return { ok: false, reason: 'format' };
  const delta = buildTotp(secretBase32, label).validate({
    token: token.trim(),
    timestamp: now,
    window: TOTP_CONFIG.window,
  });
  if (delta === null) return { ok: false, reason: 'invalid' };

  const step = Math.floor(now / 1000 / TOTP_CONFIG.period) + delta;
  if (step <= lastStep) return { ok: false, reason: 'replay' };
  return { ok: true, step };
}

/** Code courant — utilisé uniquement par les tests et les commandes d'administration. */
export function currentCode(secretBase32: string, now: number = Date.now()): string {
  return buildTotp(secretBase32, 'verification').generate({ timestamp: now });
}

/** Codes de secours : 10 codes lisibles, à usage unique. */
export function generateRecoveryCodes(count = 10): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans caractères ambigus
  const codes: string[] = [];
  while (codes.length < count) {
    let code = '';
    const bytes = randomBytes(10);
    for (const byte of bytes) code += alphabet[byte % alphabet.length];
    const formatted = `${code.slice(0, 5)}-${code.slice(5)}`;
    if (!codes.includes(formatted)) codes.push(formatted);
  }
  return codes;
}
