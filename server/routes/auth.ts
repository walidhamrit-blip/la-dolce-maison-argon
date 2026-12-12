/**
 * Routes d'authentification.
 *
 * Séquence imposée :
 *   1. POST /api/auth/login        (e-mail + mot de passe) → session pending_totp
 *   2. POST /api/auth/totp         (code à 6 chiffres)     → session active
 *   3. GET  /api/auth/session      (état courant)
 *   4. POST /api/auth/logout       (révocation immédiate)
 *
 * Aucune donnée métier n'est accessible avant l'étape 2.
 */
import type { Db } from '../db.ts';
import type { AppConfig } from '../config.ts';
import { HttpError } from '../config.ts';
import type { Route } from '../http/router.ts';
import { parseJsonObject, assertAllowedKeys, requiredString } from '../http/validate.ts';
import { newId, randomToken, sha256Hex } from '../ids.ts';
import { verifyPassword, verifyAgainstDummy, checkPasswordPolicy, hashPassword } from '../auth/password.ts';
import { verifyTotp, qrDataUrl, createSecret, generateRecoveryCodes } from '../auth/totp.ts';
import { checkLockout, recordAttempt, registerPasswordFailure, clearFailures, LOCKOUT } from '../auth/lockout.ts';
import {
  createSession,
  resolvePendingSession,
  promoteSession,
  revokeSession,
  resolveSession,
  SESSION_RULES,
} from '../auth/sessions.ts';
import {
  findByEmail,
  findById,
  getTotp,
  saveTotpSecret,
  readTotpSecret,
  confirmTotp,
  consumeTotpStep,
  replaceRecoveryCodes,
  consumeRecoveryCode,
  countUnusedRecoveryCodes,
  touchLastLogin,
  permissionsFor,
  rolesFor,
} from '../repositories/admin.ts';
import {
  authenticate,
  readCookie,
  assertCsrf,
  SESSION_COOKIE,
  CSRF_COOKIE,
} from '../auth/permissions.ts';
import { auditActor } from '../services/audit-helpers.ts';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function clientIp(req: { socket: { remoteAddress?: string }; headers: Record<string, unknown> }): string | undefined {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.socket.remoteAddress;
  return raw?.replace(/^::ffff:/, '');
}

function setSessionCookies(
  res: { setHeader: (name: string, value: string | string[]) => void },
  token: string,
  secure: boolean,
): string {
  const csrf = randomToken(24);
  const maxAge = Math.floor(SESSION_RULES.absoluteMs / 1000);
  const common = `Path=/; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=${token}; HttpOnly; ${common}`,
    // Le jeton CSRF doit être lisible par le client pour être renvoyé en en-tête.
    `${CSRF_COOKIE}=${csrf}; ${common}`,
  ]);
  return csrf;
}

function clearSessionCookies(res: { setHeader: (name: string, value: string | string[]) => void }): void {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`,
    `${CSRF_COOKIE}=; Path=/; SameSite=Strict; Max-Age=0`,
  ]);
}

export function authRoutes(db: Db, config: AppConfig): Route[] {
  const secureCookies = config.env === 'production';

  return [
    // --- 1. Mot de passe ---------------------------------------------------
    {
      method: 'POST',
      pattern: '/api/auth/login',
      write: true,
      handler: async ({ body, req, res }) => {
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['email', 'password']);
        const email = requiredString(payload, 'email', { max: 254, pattern: EMAIL, label: 'e-mail' }).toLowerCase();
        const password = requiredString(payload, 'password', { max: 256, label: 'mot de passe' });
        const ip = clientIp(req);
        const now = Date.now();

        // Message uniforme : ne révèle jamais si le compte existe.
        const genericError = new HttpError(401, 'invalid_credentials', 'E-mail ou mot de passe incorrect.');

        const lock = checkLockout(db, email, ip, now);
        if (lock.locked) {
          recordAttempt(db, { email, kind: 'password', outcome: 'locked', reason: lock.reason, ip });
          throw new HttpError(429, 'locked', 'Trop de tentatives. Réessayez dans quelques minutes.', {
            retryAfterSeconds: lock.retryAfterSeconds,
          });
        }

        const admin = findByEmail(db, email);
        if (!admin) {
          // Délai constant : on vérifie quand même un mot de passe factice.
          await verifyAgainstDummy(password);
          recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'unknown_account', ip });
          throw genericError;
        }
        if (admin.is_active !== 1) {
          recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'inactive', ip });
          throw genericError;
        }

        const valid = await verifyPassword(password, admin.password_hash);
        if (!valid) {
          recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'bad_password', ip });
          registerPasswordFailure(db, email, now);
          throw genericError;
        }

        const totp = getTotp(db, admin.id);
        if (!totp) {
          throw new HttpError(409, 'totp_missing', "Ce compte n'a pas encore activé la double authentification. Utilisez l'enrôlement local.");
        }

        clearFailures(db, email);
        recordAttempt(db, { email, kind: 'password', outcome: 'success', ip });
        const session = createSession(db, admin.id, 'pending_totp', { ip, userAgent: req.headers['user-agent'] ?? '' }, now);
        const csrf = setSessionCookies(res, session.token, secureCookies);
        return {
          step: 'totp_required',
          csrf,
          expiresAt: session.record.expires_at,
          note: "Aucun accès aux données n'est accordé avant la validation du code.",
        };
      },
    },

    // --- 2. Second facteur -------------------------------------------------
    {
      method: 'POST',
      pattern: '/api/auth/totp',
      write: true,
      handler: ({ body, req, res }) => {
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['code']);
        const code = requiredString(payload, 'code', { max: 6, label: 'code' }).replace(/\s/g, '');
        const token = readCookie(req, SESSION_COOKIE);
        const pending = resolvePendingSession(db, token ?? '');
        if (!pending) throw new HttpError(401, 'totp_session_invalid', 'Session de vérification expirée. Reconnectez-vous.');

        const admin = findById(db, pending.admin_id);
        if (!admin || admin.is_active !== 1) throw new HttpError(401, 'invalid_credentials', 'Connexion impossible.');
        const secret = readTotpSecret(db, admin.id, config.appSecret);
        const totpRow = getTotp(db, admin.id);
        if (!secret || !totpRow) throw new HttpError(409, 'totp_missing', 'Double authentification non configurée.');

        const ip = clientIp(req);
        const result = verifyTotp(secret, admin.email, code, totpRow.last_step);
        if (!result.ok) {
          recordAttempt(db, {
            email: admin.email,
            kind: 'totp',
            outcome: 'failure',
            reason: result.reason,
            ip,
          });
          revokeSession(db, pending.id);
          clearSessionCookies(res);
          throw new HttpError(401, 'totp_invalid', 'Code incorrect. Reconnectez-vous.');
        }

        db.transaction(() => {
          consumeTotpStep(db, admin.id, result.step);
          promoteSession(db, pending.id);
          touchLastLogin(db, admin.id);
          recordAttempt(db, { email: admin.email, kind: 'totp', outcome: 'success', ip });
        });
        auditActor(db, {
          actorId: admin.id,
          actorLabel: admin.display_name,
          action: 'auth.login',
          entityType: 'admin_user',
          entityId: admin.id,
          summary: 'Connexion administrateur réussie (mot de passe + TOTP).',
          requestId: undefined,
        });
        return { step: 'active', admin: { email: admin.email, displayName: admin.display_name } };
      },
    },

    // --- 3. État de session ------------------------------------------------
    {
      method: 'GET',
      pattern: '/api/auth/session',
      handler: ({ req }) => {
        const admin = authenticate(db, req);
        return {
          admin: { email: admin.email, displayName: admin.displayName, roles: admin.roles },
          permissions: [...admin.permissions].sort(),
          session: { idleMinutes: SESSION_RULES.idleMs / 60000, absoluteHours: SESSION_RULES.absoluteMs / 3600000 },
        };
      },
    },

    // --- 4. Déconnexion ----------------------------------------------------
    {
      method: 'POST',
      pattern: '/api/auth/logout',
      write: true,
      handler: ({ req, res }) => {
        assertCsrf(req);
        const token = readCookie(req, SESSION_COOKIE);
        if (token) {
          const result = resolveSession(db, token);
          if (result.ok) {
            revokeSession(db, result.session.id);
            auditActor(db, {
              actorId: result.adminId,
              action: 'auth.logout',
              entityType: 'admin_user',
              entityId: result.adminId,
              summary: 'Déconnexion.',
            });
          }
        }
        clearSessionCookies(res);
        return { ok: true };
      },
    },

    // --- 5. Enrôlement TOTP (administrateur déjà connecté) -----------------
    {
      method: 'POST',
      pattern: '/api/auth/totp/enroll',
      write: true,
      handler: async ({ req }) => {
        assertCsrf(req);
        const admin = authenticate(db, req);
        const secret = createSecret();
        const base32 = secret.base32;
        saveTotpSecret(db, admin.adminId, base32, config.appSecret);
        const qr = await qrDataUrl(base32, admin.email);
        auditActor(db, {
          actorId: admin.adminId,
          action: 'auth.totp_enrolled',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: 'Nouveau secret TOTP généré (non encore confirmé).',
        });
        // Le secret n'est affiché qu'une seule fois, dans cette réponse.
        return {
          qr,
          secret: base32,
          issuer: 'La Dolce Maison',
          digits: 6,
          period: 30,
          next: 'Confirmez avec un code à 6 chiffres via POST /api/auth/totp/confirm (session active requise).',
        };
      },
    },
    {
      method: 'POST',
      pattern: '/api/auth/totp/confirm',
      write: true,
      handler: ({ body, req }) => {
        assertCsrf(req);
        const admin = authenticate(db, req);
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['code']);
        const code = requiredString(payload, 'code', { max: 6, label: 'code' }).replace(/\s/g, '');
        const secret = readTotpSecret(db, admin.adminId, config.appSecret);
        const row = getTotp(db, admin.adminId);
        if (!secret || !row) throw new HttpError(409, 'totp_missing', 'Aucun enrôlement en cours.');
        const result = verifyTotp(secret, admin.email, code, 0);
        if (!result.ok) throw new HttpError(422, 'totp_invalid', 'Code incorrect ou déjà utilisé.');

        const codes = generateRecoveryCodes(10);
        db.transaction(() => {
          confirmTotp(db, admin.adminId, result.step);
          replaceRecoveryCodes(db, admin.adminId, codes);
        });
        auditActor(db, {
          actorId: admin.adminId,
          action: 'auth.totp_confirmed',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: 'Double authentification confirmée ; codes de secours générés.',
        });
        return {
          ok: true,
          recoveryCodes: codes,
          warning: 'Conservez ces codes hors ligne. Ils ne seront plus jamais affichés.',
        };
      },
    },

    // --- 6. Code de secours ------------------------------------------------
    {
      method: 'POST',
      pattern: '/api/auth/recovery',
      write: true,
      handler: ({ body, req }) => {
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['email', 'code']);
        const email = requiredString(payload, 'email', { max: 254, pattern: EMAIL, label: 'e-mail' }).toLowerCase();
        const code = requiredString(payload, 'code', { max: 11, label: 'code de secours' });
        const token = readCookie(req, SESSION_COOKIE);
        const pending = resolvePendingSession(db, token ?? '');
        if (!pending) throw new HttpError(401, 'totp_session_invalid', 'Session expirée. Reconnectez-vous.');
        const admin = findById(db, pending.admin_id);
        if (!admin || admin.email !== email) throw new HttpError(401, 'invalid_credentials', 'Connexion impossible.');

        if (!consumeRecoveryCode(db, admin.id, code)) {
          recordAttempt(db, { email, kind: 'recovery', outcome: 'failure', reason: 'bad_code', ip: clientIp(req) });
          throw new HttpError(401, 'recovery_invalid', 'Code de secours invalide ou déjà utilisé.');
        }
        const remaining = countUnusedRecoveryCodes(db, admin.id);
        promoteSession(db, pending.id);
        recordAttempt(db, { email, kind: 'recovery', outcome: 'success', ip: clientIp(req) });
        auditActor(db, {
          actorId: admin.id,
          action: 'auth.recovery_used',
          entityType: 'admin_user',
          entityId: admin.id,
          summary: `Connexion par code de secours. Codes restants : ${remaining}.`,
        });
        return { ok: true, remainingCodes: remaining, warning: remaining <= 2 ? 'Regénérez vos codes de secours.' : undefined };
      },
    },

    // --- 7. Changement de mot de passe -------------------------------------
    {
      method: 'POST',
      pattern: '/api/auth/password',
      write: true,
      handler: async ({ body, req }) => {
        assertCsrf(req);
        const admin = authenticate(db, req);
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['currentPassword', 'newPassword', 'confirmPassword']);
        const current = requiredString(payload, 'currentPassword', { max: 256, label: 'mot de passe actuel' });
        const next = requiredString(payload, 'newPassword', { max: 256, label: 'nouveau mot de passe' });
        const confirm = requiredString(payload, 'confirmPassword', { max: 256, label: 'confirmation' });
        if (next !== confirm) throw new HttpError(422, 'password_mismatch', 'Les deux mots de passe ne correspondent pas.');
        const policy = checkPasswordPolicy(next);
        if (!policy.ok) throw new HttpError(422, 'password_policy', policy.errors.join(' '));

        const user = findByEmail(db, admin.email);
        if (!user || !(await verifyPassword(current, user.password_hash))) {
          throw new HttpError(401, 'invalid_credentials', 'Mot de passe actuel incorrect.');
        }
        const hash = await hashPassword(next);
        db.run(`UPDATE admin_users SET password_hash = ?, updated_at = ?, version = version + 1 WHERE id = ?`, [
          hash,
          new Date().toISOString(),
          admin.adminId,
        ]);
        auditActor(db, {
          actorId: admin.adminId,
          action: 'auth.password_changed',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: 'Mot de passe modifié ; autres sessions à révoquer.',
        });
        return { ok: true, note: 'Révoquez les autres sessions depuis la page Sécurité.' };
      },
    },

    // --- 8. Statut de configuration (public, minimal) ----------------------
    {
      method: 'GET',
      pattern: '/api/auth/status',
      handler: () => {
        const owners = db.get<{ c: number }>(
          `SELECT count(*) AS c FROM admin_users a
           JOIN admin_user_roles r ON r.admin_id = a.id AND r.role_key = 'owner'
           WHERE a.is_active = 1`,
        );
        return {
          // Aucune donnée personnelle : uniquement de quoi afficher la bonne page.
          setupRequired: Number(owners?.c ?? 0) === 0,
          lockout: { maxFailures: LOCKOUT.maxFailures, minutes: LOCKOUT.lockMs / 60000 },
          session: { idleMinutes: SESSION_RULES.idleMs / 60000, absoluteHours: SESSION_RULES.absoluteMs / 3600000 },
        };
      },
    },
  ];
}

/** Utilitaire partagé : permissions d'un administrateur, pour l'interface. */
export function sessionSummary(db: Db, adminId: string) {
  return { permissions: [...permissionsFor(db, adminId)].sort(), roles: rolesFor(db, adminId) };
}

export { newId, sha256Hex };
