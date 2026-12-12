/**
 * Sessions administratives.
 *
 * Règles confirmées par le propriétaire :
 *  - durée absolue : 8 heures ;
 *  - inactivité : 30 minutes ;
 *  - aucun accès aux données avant validation du second facteur.
 *
 * Le jeton n'est jamais stocké : seule son empreinte SHA-256 est en base.
 */
import type { BatchStatement, Db } from '../db/contract.ts';
import { expectExactlyOne } from '../db/guards.ts';
import { newId, randomToken, sha256Hex } from '../ids.ts';

export const SESSION_RULES = {
  absoluteMs: 8 * 60 * 60 * 1000,
  idleMs: 30 * 60 * 1000,
} as const;

export type SessionState = 'pending_totp' | 'active';

export interface SessionRecord {
  id: string;
  admin_id: string;
  state: SessionState;
  created_at: string;
  expires_at: string;
  idle_expires_at: string;
  revoked_at: string | null;
}

export interface CreatedSession {
  /** Jeton en clair : renvoyé UNE fois pour le cookie, jamais stocké. */
  token: string;
  record: SessionRecord;
}

export async function createSession(
  db: Db,
  adminId: string,
  state: SessionState,
  context: { ip?: string; userAgent?: string },
  now = Date.now(),
): Promise<CreatedSession> {
  const token = randomToken(32);
  const id = newId();
  await db.run(
    `INSERT INTO sessions (id, token_hash, admin_id, state, created_at, last_seen_at, expires_at, idle_expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      sha256Hex(token),
      adminId,
      state,
      new Date(now).toISOString(),
      new Date(now).toISOString(),
      new Date(now + SESSION_RULES.absoluteMs).toISOString(),
      new Date(now + SESSION_RULES.idleMs).toISOString(),
      context.ip ?? null,
      (context.userAgent ?? '').slice(0, 200) || null,
    ],
  );
  const record = (await db.get<SessionRecord>(`SELECT * FROM sessions WHERE id = ?`, [id]))!;
  return { token, record };
}

export type SessionLookup =
  | { ok: true; session: SessionRecord; adminId: string }
  | { ok: false; reason: 'absent' | 'expired' | 'idle' | 'revoked' | 'inactive' };

/**
 * Valide un jeton et prolonge l'inactivité si la session est utilisable.
 * L'état `active` est exigé : une session `pending_totp` n'ouvre aucun accès.
 */
export async function resolveSession(db: Db, token: string, now = Date.now()): Promise<SessionLookup> {
  if (!token || token.length < 20) return { ok: false, reason: 'absent' };
  const row = await db.get<SessionRecord & { token_hash: string }>(`SELECT * FROM sessions WHERE token_hash = ?`, [
    sha256Hex(token),
  ]);
  if (!row) return { ok: false, reason: 'absent' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };
  if (row.state !== 'active') return { ok: false, reason: 'absent' };
  if (Date.parse(row.expires_at) <= now) return { ok: false, reason: 'expired' };
  if (Date.parse(row.idle_expires_at) <= now) return { ok: false, reason: 'idle' };

  const admin = await db.get<{ is_active: number }>(`SELECT is_active FROM admin_users WHERE id = ?`, [row.admin_id]);
  if (!admin || admin.is_active !== 1) return { ok: false, reason: 'inactive' };

  await db.run(`UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?`, [
    new Date(now).toISOString(),
    new Date(now + SESSION_RULES.idleMs).toISOString(),
    row.id,
  ]);
  return { ok: true, session: row, adminId: row.admin_id };
}

/** Session en attente de TOTP : utilisée uniquement par l'étape de vérification. */
export async function resolvePendingSession(db: Db, token: string, now = Date.now()): Promise<SessionRecord | null> {
  if (!token) return null;
  const row = await db.get<SessionRecord>(`SELECT * FROM sessions WHERE token_hash = ?`, [sha256Hex(token)]);
  if (!row || row.revoked_at || row.state !== 'pending_totp') return null;
  if (Date.parse(row.expires_at) <= now) return null;
  return row;
}

/** Instruction de promotion, composable dans un lot atomique. */
export function promoteSessionStatement(sessionId: string): BatchStatement {
  return {
    sql: `UPDATE sessions SET state = 'active' WHERE id = ? AND state = 'pending_totp' AND revoked_at IS NULL`,
    params: [sessionId],
  };
}

/**
 * Promeut une session en attente. L'UPDATE est conditionnel : une session deja
 * active ou revoquee ne peut pas etre promue une seconde fois.
 */
export async function promoteSession(db: Db, sessionId: string): Promise<void> {
  const result = await db.run(`UPDATE sessions SET state = 'active' WHERE id = ? AND state = 'pending_totp' AND revoked_at IS NULL`, [
    sessionId,
  ]);
  expectExactlyOne(result, 'session_non_promouvable', 'Session déjà validée ou expirée.');
}

export async function revokeSession(db: Db, sessionId: string, now = Date.now()): Promise<void> {
  await db.run(`UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, [new Date(now).toISOString(), sessionId]);
}

/** Instruction de revocation massive, composable dans un lot atomique. */
export function revokeAllSessionsStatement(adminId: string, exceptId?: string, now = Date.now()): BatchStatement {
  const stamp = new Date(now).toISOString();
  if (exceptId) {
    return {
      sql: `UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL AND id <> ?`,
      params: [stamp, adminId, exceptId],
    };
  }
  return {
    sql: `UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL`,
    params: [stamp, adminId],
  };
}

export async function revokeAllSessions(db: Db, adminId: string, exceptId?: string, now = Date.now()): Promise<number> {
  const stamp = new Date(now).toISOString();
  if (exceptId) {
    return (await db.run(`UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL AND id <> ?`, [
      stamp,
      adminId,
      exceptId,
    ])).changes;
  }
  return (await db.run(`UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL`, [stamp, adminId])).changes;
}

export interface SessionView {
  id: string;
  state: SessionState;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  ip: string | null;
  user_agent: string | null;
}

export async function listSessions(db: Db, adminId: string): Promise<SessionView[]> {
  return db.query<SessionView>(
    `SELECT id, state, created_at, last_seen_at, expires_at, revoked_at, ip, user_agent
     FROM sessions WHERE admin_id = ? ORDER BY created_at DESC LIMIT 50`,
    [adminId],
  );
}
