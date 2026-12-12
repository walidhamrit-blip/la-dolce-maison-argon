/**
 * Verrouillage progressif après échecs répétés.
 * Règle confirmée : 5 échecs → verrouillage 15 minutes.
 * Deux portées indépendantes : par compte et par adresse IP.
 */
import type { BatchStatement, Db } from '../db/contract.ts';
import { tookExactlyOne } from '../db/guards.ts';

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

/**
 * Politique du second facteur — décision B1.
 *
 * Tentatives 1 à 4 : la session en attente RESTE valide, l'utilisateur réessaie
 * sans se reconnecter. Cinquième erreur : verrouillage du compte et révocation
 * de la session en attente.
 *
 * Le compteur est `admin_users.failed_totp`, distinct de `failed_password` :
 * se tromper de code TOTP ne doit pas verrouiller la connexion par mot de passe,
 * et inversement.
 */
export const TOTP_POLICY = { maxFailures: 5 } as const;

export interface TotpFailureOutcome {
  /** Nombre d'échecs après cette tentative. */
  failures: number;
  /** Renseigné si CETTE tentative vient de déclencher le verrouillage. */
  lockedUntil?: string;
  /** Tentatives restantes avant verrouillage (0 quand verrouillé). */
  attemptsRemaining: number;
}

/** Verrouillage courant du compte, ou null. */
export async function accountLockedUntil(db: Db, adminId: string, now = Date.now()): Promise<string | null> {
  const row = await db.get<{ locked_until: string | null }>(`SELECT locked_until FROM admin_users WHERE id = ?`, [adminId]);
  const until = row?.locked_until ?? null;
  return until && Date.parse(until) > now ? until : null;
}

/**
 * Enregistre un échec de second facteur, atomiquement :
 * incrément du compteur dédié, puis verrouillage conditionnel si le seuil est
 * atteint. La seconde instruction porte elle-même sa condition : sur D1, un
 * `UPDATE` sans effet ne fait pas échouer le lot, donc c'est `changes` qui
 * indique si le verrouillage a réellement eu lieu.
 */
export async function registerTotpFailure(db: Db, adminId: string, now = Date.now()): Promise<TotpFailureOutcome> {
  const stamp = new Date(now).toISOString();
  const until = new Date(now + LOCKOUT.lockMs).toISOString();
  const results = await db.batch([
    {
      sql: `UPDATE admin_users SET failed_totp = failed_totp + 1, updated_at = ? WHERE id = ?`,
      params: [stamp, adminId],
    },
    {
      sql: `UPDATE admin_users SET locked_until = ?, updated_at = ?
             WHERE id = ? AND failed_totp >= ? AND (locked_until IS NULL OR locked_until <= ?)`,
      params: [until, stamp, adminId, TOTP_POLICY.maxFailures, stamp],
    },
  ]);
  const row = await db.get<{ failed_totp: number }>(`SELECT failed_totp FROM admin_users WHERE id = ?`, [adminId]);
  const failures = Number(row?.failed_totp ?? 0);
  const justLocked = tookExactlyOne(results[1]);
  return {
    failures,
    lockedUntil: justLocked ? until : undefined,
    attemptsRemaining: Math.max(0, TOTP_POLICY.maxFailures - failures),
  };
}

/** Remet le compteur de second facteur à zéro (connexion réussie). */
export async function clearTotpFailures(db: Db, adminId: string, now = Date.now()): Promise<void> {
  await db.run(`UPDATE admin_users SET failed_totp = 0, updated_at = ? WHERE id = ?`, [new Date(now).toISOString(), adminId]);
}
