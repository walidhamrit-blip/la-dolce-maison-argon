/** Dépôt du journal d'audit : append-only, sans donnée secrète. */
import type { Db } from '../db.ts';
import { nowIso, sha256Hex } from '../ids.ts';

export interface AuditInput {
  actorId?: string | null;
  actorLabel?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  before?: unknown;
  after?: unknown;
  requestId?: string | null;
}

/** Valeurs sensibles jamais écrites dans l'audit, même par erreur. */
const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'secret',
  'totpsecret',
  'totp_secret',
  'token',
  'tokenhash',
  'token_hash',
  'recoverycodes',
]);

function sanitize(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitize(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      result[key] = '[masqué]';
    } else {
      result[key] = sanitize(item, depth + 1);
    }
  }
  return result;
}

export function writeAudit(db: Db, input: AuditInput): void {
  db.run(
    `INSERT INTO audit_events (occurred_at, actor_id, actor_label, action, entity_type, entity_id, summary, before_json, after_json, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      nowIso(),
      input.actorId ?? null,
      input.actorLabel ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      input.summary.slice(0, 500),
      input.before === undefined ? null : JSON.stringify(sanitize(input.before)),
      input.after === undefined ? null : JSON.stringify(sanitize(input.after)),
      input.requestId ?? null,
    ],
  );
}

export interface AuditRow {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_label: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  request_id: string | null;
}

export function listAudit(db: Db, options: { limit: number; beforeId?: number }): AuditRow[] {
  const limit = Math.min(Math.max(options.limit, 1), 200);
  if (options.beforeId && Number.isInteger(options.beforeId)) {
    return db.query<AuditRow>(
      `SELECT id, occurred_at, actor_id, actor_label, action, entity_type, entity_id, summary, request_id
       FROM audit_events WHERE id < ? ORDER BY id DESC LIMIT ?`,
      [options.beforeId, limit],
    );
  }
  return db.query<AuditRow>(
    `SELECT id, occurred_at, actor_id, actor_label, action, entity_type, entity_id, summary, request_id
     FROM audit_events ORDER BY id DESC LIMIT ?`,
    [limit],
  );
}

/** Empreinte stable d'un contenu JSON, utile pour vérifier l'intégrité d'une sauvegarde. */
export function jsonChecksum(value: unknown): string {
  return sha256Hex(JSON.stringify(value));
}
