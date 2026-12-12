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
import type { Db } from '../db.ts';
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

export function createSession(
  db: Db,
  adminId: string,
  state: SessionState,
  context: { ip?: string; userAgent?: string },
  now = Date.now(),
): CreatedSession {
  const token = randomToken(32);
  const id = newId();
  db.run(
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
  const record = db.get<SessionRecord>(`SELECT * FROM sessions WHERE id = ?`, [id])!;
  return { token, record };
}

export type SessionLookup =
  | { ok: true; session: SessionRecord; adminId: string }
  | { ok: false; reason: 'absent' | 'expired' | 'idle' | 'revoked' | 'inactive' };

/**
 * Valide un jeton et prolonge l'inactivité si la session est utilisable.
 * L'état `active` est exigé : une session `pending_totp` n'ouvre aucun accès.
 */
export function resolveSession(db: Db, token: string, now = Date.now()): SessionLookup {
  if (!token || token.length < 20) return { ok: false, reason: 'absent' };
  const row = db.get<SessionRecord & { token_hash: string }>(`SELECT * FROM sessions WHERE token_hash = ?`, [
    sha256Hex(token),
  ]);
  if (!row) return { ok: false, reason: 'absent' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };
  if (row.state !== 'active') return { ok: false, reason: 'absent' };
  if (Date.parse(row.expires_at) <= now) return { ok: false, reason: 'expired' };
  if (Date.parse(row.idle_expires_at) <= now) return { ok: false, reason: 'idle' };

  const admin = db.get<{ is_active: number }>(`SELECT is_active FROM admin_users WHERE id = ?`, [row.admin_id]);
  if (!admin || admin.is_active !== 1) return { ok: false, reason: 'inactive' };

  db.run(`UPDATE sessions SET last_seen_at = ?, idle_expires_at = ? WHERE id = ?`, [
    new Date(now).toISOString(),
    new Date(now + SESSION_RULES.idleMs).toISOString(),
    row.id,
  ]);
  return { ok: true, session: row, adminId: row.admin_id };
}

/** Session en attente de TOTP : utilisée uniquement par l'étape de vérification. */
export function resolvePendingSession(db: Db, token: string, now = Date.now()): SessionRecord | null {
  if (!token) return null;
  const row = db.get<SessionRecord>(`SELECT * FROM sessions WHERE token_hash = ?`, [sha256Hex(token)]);
  if (!row || row.revoked_at || row.state !== 'pending_totp') return null;
  if (Date.parse(row.expires_at) <= now) return null;
  return row;
}

export function promoteSession(db: Db, sessionId: string): void {
  db.run(`UPDATE sessions SET state = 'active' WHERE id = ?`, [sessionId]);
}

export function revokeSession(db: Db, sessionId: string, now = Date.now()): void {
  db.run(`UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, [new Date(now).toISOString(), sessionId]);
}

export function revokeAllSessions(db: Db, adminId: string, exceptId?: string, now = Date.now()): number {
  const stamp = new Date(now).toISOString();
  if (exceptId) {
    return db.run(`UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL AND id <> ?`, [
      stamp,
      adminId,
      exceptId,
    ]).changes;
  }
  return db.run(`UPDATE sessions SET revoked_at = ? WHERE admin_id = ? AND revoked_at IS NULL`, [stamp, adminId]).changes;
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

export function listSessions(db: Db, adminId: string): SessionView[] {
  return db.query<SessionView>(
    `SELECT id, state, created_at, last_seen_at, expires_at, revoked_at, ip, user_agent
     FROM sessions WHERE admin_id = ? ORDER BY created_at DESC LIMIT 50`,
    [adminId],
  );
}
