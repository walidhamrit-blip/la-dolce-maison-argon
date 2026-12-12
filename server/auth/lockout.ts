/**
 * Verrouillage progressif après échecs répétés.
 * Règle confirmée : 5 échecs → verrouillage 15 minutes.
 * Deux portées indépendantes : par compte et par adresse IP.
 */
import type { BatchStatement, Db } from '../db/contract.ts';

export const LOCKOUT = {
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
  ipMaxFailures: 20,
} as const;

/** Instruction de journalisation d'une tentative, composable dans un lot. */
export function recordAttemptStatement(input: {
  email: string;
  kind: 'password' | 'totp' | 'recovery';
  outcome: 'success' | 'failure' | 'locked';
  reason?: string;
  ip?: string;
}): BatchStatement {
  return {
    sql: `INSERT INTO login_attempts (email, kind, outcome, reason, ip, occurred_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    params: [
      input.email.slice(0, 254),
      input.kind,
      input.outcome,
      input.reason?.slice(0, 120) ?? null,
      input.ip ?? null,
      new Date().toISOString(),
    ],
  };
}

export async function recordAttempt(
  db: Db,
  input: { email: string; kind: 'password' | 'totp' | 'recovery'; outcome: 'success' | 'failure' | 'locked'; reason?: string; ip?: string },
): Promise<void> {
  await db.run(
    `INSERT INTO login_attempts (email, kind, outcome, reason, ip, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [input.email.slice(0, 254), input.kind, input.outcome, input.reason?.slice(0, 120) ?? null, input.ip ?? null, new Date().toISOString()],
  );
}

async function countFailures(db: Db, field: 'email' | 'ip', value: string, now: number): Promise<number> {
  const since = new Date(now - LOCKOUT.windowMs).toISOString();
  const row = await db.get<{ c: number }>(
    `SELECT count(*) AS c FROM login_attempts
     WHERE ${field === 'email' ? 'email' : 'ip'} = ? AND kind = 'password' AND outcome = 'failure' AND occurred_at >= ?`,
    [value, since],
  );
  return Number(row?.c ?? 0);
}

export type LockState =
  | { locked: false }
  | { locked: true; until: string; reason: 'account' | 'ip'; retryAfterSeconds: number };

/** État de verrouillage avant toute tentative. */
export async function checkLockout(db: Db, email: string, ip: string | undefined, now = Date.now()): Promise<LockState> {
  const admin = await db.get<{ locked_until: string | null }>(`SELECT locked_until FROM admin_users WHERE email = ?`, [email]);
  if (admin?.locked_until && Date.parse(admin.locked_until) > now) {
    return {
      locked: true,
      until: admin.locked_until,
      reason: 'account',
      retryAfterSeconds: Math.ceil((Date.parse(admin.locked_until) - now) / 1000),
    };
  }
  if (ip && (await countFailures(db, 'ip', ip, now)) >= LOCKOUT.ipMaxFailures) {
    const until = new Date(now + LOCKOUT.lockMs).toISOString();
    return { locked: true, until, reason: 'ip', retryAfterSeconds: LOCKOUT.lockMs / 1000 };
  }
  return { locked: false };
}

/**
 * Enregistre un échec de mot de passe et verrouille le compte si le seuil est
 * atteint. Renvoie l'instant de déverrouillage s'il vient d'être posé.
 */
export async function registerPasswordFailure(db: Db, email: string, now = Date.now()): Promise<{ lockedUntil?: string }> {
  const failures = await countFailures(db, 'email', email, now);
  if (failures >= LOCKOUT.maxFailures) {
    const until = new Date(now + LOCKOUT.lockMs).toISOString();
    await db.run(`UPDATE admin_users SET locked_until = ?, failed_password = ?, updated_at = ? WHERE email = ?`, [
      until,
      failures,
      new Date(now).toISOString(),
      email,
    ]);
    return { lockedUntil: until };
  }
  return {};
}

export async function clearFailures(db: Db, email: string): Promise<void> {
  await db.run(`UPDATE admin_users SET failed_password = 0, locked_until = NULL, updated_at = ? WHERE email = ?`, [
    new Date().toISOString(),
    email,
  ]);
}
