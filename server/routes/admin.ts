/**
 * Routes d'administration protégées.
 * Chaque route déclare une permission ; le contrôle a lieu à chaque requête.
 */
import type { Db } from '../db/contract.ts';
import type { AppConfig } from '../config.ts';
import type { Route } from '../http/router.ts';
import { parseJsonObject, assertAllowedKeys, requiredString } from '../http/validate.ts';
import {
  authenticate,
  requirePermission,
  assertCsrf,
  totpStatus,
  readCookie,
  SESSION_COOKIE,
} from '../auth/permissions.ts';
import { resolveSession, listSessions, revokeSession, revokeAllSessions } from '../auth/sessions.ts';
import { listAudit } from '../repositories/audit.ts';
import { getSettings } from '../repositories/settings.ts';
import { countUnusedRecoveryCodes, findById, permissionsFor, rolesFor, countActiveOwners } from '../repositories/admin.ts';
import { auditActor } from '../services/audit-helpers.ts';
import { appliedMigrations } from '../migrations.ts';
import { generateRecoveryCodes } from '../auth/totp.ts';
import { replaceRecoveryCodes } from '../repositories/admin.ts';

export function adminRoutes(db: Db, config: AppConfig): Route[] {
  return [
    // --- Tableau de bord ---------------------------------------------------
    {
      method: 'GET',
      pattern: '/api/admin/dashboard',
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'dashboard.read');
        const settings = await getSettings(db);
        const audit = await db.get<{ c: number }>(`SELECT count(*) AS c FROM audit_events`);
        return {
          admin: { email: admin.email, displayName: admin.displayName, roles: admin.roles },
          totp: await totpStatus(db, admin.adminId),
          recoveryCodesRemaining: await countUnusedRecoveryCodes(db, admin.adminId),
          system: {
            engine: db.engine,
            migrations: await appliedMigrations(db),
            demo: true,
            ordersEnabled: settings.orders_enabled === 1,
            currency: { code: settings.currency_code, scale: settings.currency_scale },
          },
          counters: {
            // Aucun module métier en Phase 2 : les compteurs sont réels, donc à zéro.
            products: null,
            orders: null,
            auditEvents: Number(audit?.c ?? 0),
          },
          notice:
            'Phase 2 : authentification et audit. Les modules catalogue, commandes et contenus arrivent aux phases suivantes. Commandes et paiements désactivés.',
        };
      },
    },

    // --- Mes sessions ------------------------------------------------------
    {
      method: 'GET',
      pattern: '/api/admin/security/sessions',
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'session.manage');
        return {
          current: admin.sessionId,
          sessions: (await listSessions(db, admin.adminId)).map((session) => ({
            ...session,
            current: session.id === admin.sessionId,
          })),
          recoveryCodesRemaining: await countUnusedRecoveryCodes(db, admin.adminId),
        };
      },
    },
    {
      method: 'POST',
      pattern: '/api/admin/security/sessions/revoke',
      write: true,
      handler: async ({ body, req }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'session.manage');
        assertCsrf(req);
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['sessionId', 'all']);
        if (payload.all === true) {
          const count = await revokeAllSessions(db, admin.adminId, admin.sessionId);
          await auditActor(db, {
            actorId: admin.adminId,
            action: 'security.sessions_revoked',
            entityType: 'admin_user',
            entityId: admin.adminId,
            summary: `${count} session(s) révoquée(s), session courante conservée.`,
          });
          return { ok: true, revoked: count };
        }
        const sessionId = requiredString(payload, 'sessionId', { max: 64, label: 'session' });
        await revokeSession(db, sessionId);
        await auditActor(db, {
          actorId: admin.adminId,
          action: 'security.session_revoked',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: 'Une session a été révoquée.',
          after: { sessionId },
        });
        return { ok: true };
      },
    },

    // --- Codes de secours --------------------------------------------------
    {
      method: 'POST',
      pattern: '/api/admin/security/recovery-codes',
      write: true,
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'session.manage');
        assertCsrf(req);
        const codes = generateRecoveryCodes(10);
        await replaceRecoveryCodes(db, admin.adminId, codes);
        await auditActor(db, {
          actorId: admin.adminId,
          action: 'security.recovery_codes_rotated',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: '10 nouveaux codes de secours générés ; les anciens sont invalidés.',
        });
        return { codes, warning: 'Les anciens codes ne fonctionnent plus. Conservez ceux-ci hors ligne.' };
      },
    },

    // --- Journal d'audit ---------------------------------------------------
    {
      method: 'GET',
      pattern: '/api/admin/audit',
      handler: async ({ req, search }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'audit.read');
        const rawLimit = Number(search.get('limit') ?? '50');
        const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
        const rawBefore = search.get('before');
        const beforeId = rawBefore && /^\d+$/.test(rawBefore) ? Number(rawBefore) : undefined;
        return {
          entries: await listAudit(db, { limit, beforeId }),
          note: 'Journal en écriture seule : aucune entrée ne peut être modifiée ni supprimée depuis le panneau.',
        };
      },
    },

    // --- Informations de sécurité du compte --------------------------------
    {
      method: 'GET',
      pattern: '/api/admin/account',
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
        const user = (await findById(db, admin.adminId))!;
        return {
          email: user.email,
          displayName: user.display_name,
          createdAt: user.created_at,
          lastLoginAt: user.last_login_at,
          totp: await totpStatus(db, admin.adminId),
          roles: await rolesFor(db, admin.adminId),
          permissions: [...(await permissionsFor(db, admin.adminId))].sort(),
          recoveryCodesRemaining: await countUnusedRecoveryCodes(db, admin.adminId),
          activeOwners: await countActiveOwners(db),
        };
      },
    },

    // --- État de sécurité global ------------------------------------------
    {
      method: 'GET',
      pattern: '/api/admin/security/status',
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
        requirePermission(admin, 'session.manage');
        const activeSessions = await db.get<{ c: number }>(
          `SELECT count(*) AS c FROM sessions WHERE admin_id = ? AND revoked_at IS NULL AND state = 'active'`,
          [admin.adminId],
        );
        return {
          totp: await totpStatus(db, admin.adminId),
          activeSessions: Number(activeSessions?.c ?? 0),
          recoveryCodesRemaining: await countUnusedRecoveryCodes(db, admin.adminId),
          rules: {
            sessionAbsoluteHours: 8,
            sessionIdleMinutes: 30,
            lockoutFailures: 5,
            lockoutMinutes: 15,
          },
          environment: { env: config.env, demo: true },
        };
      },
    },
  ];
}

/** Réexporté pour les tests : récupère la session courante sans lever d'erreur. */
export async function peekSession(db: Db, cookieHeader: string | undefined): Promise<string | null> {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
  if (!match) return null;
  const result = await resolveSession(db, match[1]);
  return result.ok ? result.adminId : null;
}

export { readCookie };
