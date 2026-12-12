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
import type { Db } from '../db/contract.ts';
import type { AppConfig } from '../config.ts';
import { HttpError } from '../config.ts';
import type { Route } from '../http/router.ts';
import { parseJsonObject, assertAllowedKeys, requiredString } from '../http/validate.ts';
import { newId, randomToken, sha256Hex } from '../ids.ts';
import { verifyPassword, verifyAgainstDummy, checkPasswordPolicy, hashPassword } from '../auth/password.ts';
import { verifyTotp, qrDataUrl, createSecret, generateRecoveryCodes } from '../auth/totp.ts';
import {
  checkLockout,
  recordAttempt,
  registerPasswordFailure,
  registerTotpFailure,
  clearFailures,
  accountLockedUntil,
  recordAttemptStatement,
  LOCKOUT,
} from '../auth/lockout.ts';
import {
  createSession,
  resolvePendingSession,
  promoteSession,
  revokeSession,
  resolveSession,
  SESSION_RULES, promoteSessionStatement, revokeAllSessionsStatement } from '../auth/sessions.ts';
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
  rolesFor, touchLastLoginStatement, confirmTotpStatements, replaceRecoveryCodesStatements } from '../repositories/admin.ts';
import {
  authenticate,
  readCookie,
  assertCsrf,
  SESSION_COOKIE,
  CSRF_COOKIE,
} from '../auth/permissions.ts';
import { auditActor } from '../services/audit-helpers.ts';
import { applyPasswordChange } from '../auth/password-change.ts';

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

        const lock = await checkLockout(db, email, ip, now);
        if (lock.locked) {
          await recordAttempt(db, { email, kind: 'password', outcome: 'locked', reason: lock.reason, ip });
          throw new HttpError(429, 'locked', 'Trop de tentatives. Réessayez dans quelques minutes.', {
            retryAfterSeconds: lock.retryAfterSeconds,
          });
        }

        const admin = await findByEmail(db, email);
        if (!admin) {
          // Délai constant : on vérifie quand même un mot de passe factice.
          await verifyAgainstDummy(password);
          await recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'unknown_account', ip });
          throw genericError;
        }
        if (admin.is_active !== 1) {
          await recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'inactive', ip });
          throw genericError;
        }

        const valid = await verifyPassword(password, admin.password_hash);
        if (!valid) {
          await recordAttempt(db, { email, kind: 'password', outcome: 'failure', reason: 'bad_password', ip });
          await registerPasswordFailure(db, email, now);
          throw genericError;
        }

        const totp = await getTotp(db, admin.id);
        if (!totp) {
          throw new HttpError(409, 'totp_missing', "Ce compte n'a pas encore activé la double authentification. Utilisez l'enrôlement local.");
        }

        await clearFailures(db, email);
        await recordAttempt(db, { email, kind: 'password', outcome: 'success', ip });
        const session = await createSession(db, admin.id, 'pending_totp', { ip, userAgent: req.headers['user-agent'] ?? '' }, now);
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
      handler: async ({ body, req, res }) => {
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['code']);
        const code = requiredString(payload, 'code', { max: 6, label: 'code' }).replace(/\s/g, '');
        const token = readCookie(req, SESSION_COOKIE);
        const pending = await resolvePendingSession(db, token ?? '');
        if (!pending) {
          // Cookie perime : on le retire, sinon le navigateur continue de
          // l'envoyer et l'utilisateur reste bloque sur un message d'erreur.
          clearSessionCookies(res);
          throw new HttpError(401, 'totp_session_invalid', 'Session de vérification expirée. Reconnectez-vous.');
        }

        const admin = await findById(db, pending.admin_id);
        if (!admin || admin.is_active !== 1) {
          await revokeSession(db, pending.id);
          clearSessionCookies(res);
          throw new HttpError(401, 'invalid_credentials', 'Connexion impossible.');
        }

        // Un compte verrouille ne peut pas valider un second facteur, meme avec
        // le bon code : le verrouillage porte sur le compte, pas sur un facteur.
        const lockedUntil = await accountLockedUntil(db, admin.id);
        if (lockedUntil) {
          await revokeSession(db, pending.id);
          clearSessionCookies(res);
          throw new HttpError(429, 'locked', 'Compte temporairement verrouillé.', {
            retryAfterSeconds: Math.max(1, Math.ceil((Date.parse(lockedUntil) - Date.now()) / 1000)),
          });
        }

        const secret = await readTotpSecret(db, admin.id, config.appSecret);
        const totpRow = await getTotp(db, admin.id);
        if (!secret || !totpRow) throw new HttpError(409, 'totp_missing', 'Double authentification non configurée.');

        const ip = clientIp(req);
        const result = verifyTotp(secret, admin.email, code, totpRow.last_step);
        if (!result.ok) {
          const outcome = await registerTotpFailure(db, admin.id);
          await recordAttempt(db, {
            email: admin.email,
            kind: 'totp',
            outcome: 'failure',
            reason: result.reason,
            ip,
          });

          // Décision B1 : la cinquième erreur verrouille le compte ET révoque la
          // session en attente. Les tentatives 1 à 4 laissent la session valide
          // pour que l'utilisateur puisse réessayer sans se reconnecter.
          if (outcome.lockedUntil) {
            await revokeSession(db, pending.id);
            clearSessionCookies(res);
            await auditActor(db, {
              actorId: admin.id,
              actorLabel: admin.display_name,
              action: 'auth.totp_locked',
              entityType: 'admin_user',
              entityId: admin.id,
              summary: `Compte verrouillé après ${outcome.failures} codes de second facteur erronés.`,
            });
            throw new HttpError(429, 'locked', 'Trop de codes erronés. Compte verrouillé 15 minutes.', {
              retryAfterSeconds: Math.round(LOCKOUT.lockMs / 1000),
            });
          }

          throw new HttpError(401, 'totp_invalid', 'Code incorrect.', {
            attemptsRemaining: outcome.attemptsRemaining,
          });
        }

        // 1) Anti-rejeu : la consommation du pas de temps est une unite de travail
        //    a part, verifiee AVANT toute autre ecriture. Sur D1, un UPDATE sans
        //    effet ne fait pas echouer le lot : sans ce controle, un code deja
        //    utilise ouvrirait une session.
        const consumed = await consumeTotpStep(db, admin.id, result.step);
        if (!consumed) {
          await revokeSession(db, pending.id);
          clearSessionCookies(res);
          throw new HttpError(401, 'totp_replay', 'Code déjà utilisé. Reconnectez-vous.');
        }

        // 2) Promotion VERIFIEE, seule : le resultat conditionnel est controle.
        //    Une session revoquee, expiree ou deja promue ne doit jamais produire
        //    une reponse de connexion reussie.
        try {
          await promoteSession(db, pending.id);
        } catch {
          await revokeSession(db, pending.id);
          clearSessionCookies(res);
          throw new HttpError(401, 'totp_session_invalid', 'Session de vérification expirée. Reconnectez-vous.');
        }

        // 3) Ecritures de SUCCES : uniquement apres promotion confirmee.
        await db.batch([
          touchLastLoginStatement(admin.id),
          recordAttemptStatement({ email: admin.email, kind: 'totp', outcome: 'success', ip }),
          { sql: `UPDATE admin_users SET failed_totp = 0 WHERE id = ?`, params: [admin.id] },
        ]);
        await auditActor(db, {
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
      handler: async ({ req }) => {
        const admin = await authenticate(db, req);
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
      handler: async ({ req, res }) => {
        assertCsrf(req);
        const token = readCookie(req, SESSION_COOKIE);
        if (token) {
          const result = await resolveSession(db, token);
          if (result.ok) {
            await revokeSession(db, result.session.id);
            await auditActor(db, {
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
        const admin = await authenticate(db, req);
        const secret = createSecret();
        const base32 = secret.base32;
        await saveTotpSecret(db, admin.adminId, base32, config.appSecret);
        const qr = await qrDataUrl(base32, admin.email);
        await auditActor(db, {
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
      handler: async ({ body, req }) => {
        assertCsrf(req);
        const admin = await authenticate(db, req);
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['code']);
        const code = requiredString(payload, 'code', { max: 6, label: 'code' }).replace(/\s/g, '');
        const secret = await readTotpSecret(db, admin.adminId, config.appSecret);
        const row = await getTotp(db, admin.adminId);
        if (!secret || !row) throw new HttpError(409, 'totp_missing', 'Aucun enrôlement en cours.');
        const result = verifyTotp(secret, admin.email, code, 0);
        if (!result.ok) throw new HttpError(422, 'totp_invalid', 'Code incorrect ou déjà utilisé.');

        const codes = generateRecoveryCodes(10);
        // Confirmation TOTP + codes de secours : un seul lot, tout ou rien.
        await db.batch([
          ...confirmTotpStatements(admin.adminId, result.step),
          ...replaceRecoveryCodesStatements(admin.adminId, codes),
        ]);
        await auditActor(db, {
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
      handler: async ({ body, req }) => {
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['email', 'code']);
        const email = requiredString(payload, 'email', { max: 254, pattern: EMAIL, label: 'e-mail' }).toLowerCase();
        const code = requiredString(payload, 'code', { max: 11, label: 'code de secours' });
        const token = readCookie(req, SESSION_COOKIE);
        const pending = await resolvePendingSession(db, token ?? '');
        if (!pending) throw new HttpError(401, 'totp_session_invalid', 'Session expirée. Reconnectez-vous.');
        const admin = await findById(db, pending.admin_id);
        // Etat du compte verifie ICI AUSSI : un code de secours ne doit pas
        // contourner la desactivation d'un compte.
        if (!admin || admin.email !== email || admin.is_active !== 1) {
          await revokeSession(db, pending.id);
          throw new HttpError(401, 'invalid_credentials', 'Connexion impossible.');
        }
        if (await accountLockedUntil(db, admin.id)) {
          await revokeSession(db, pending.id);
          throw new HttpError(429, 'locked', 'Compte temporairement verrouillé.', {
            retryAfterSeconds: Math.round(LOCKOUT.lockMs / 1000),
          });
        }

        if (!await consumeRecoveryCode(db, admin.id, code)) {
          await recordAttempt(db, { email, kind: 'recovery', outcome: 'failure', reason: 'bad_code', ip: clientIp(req) });
          throw new HttpError(401, 'recovery_invalid', 'Code de secours invalide ou déjà utilisé.');
        }
        const remaining = await countUnusedRecoveryCodes(db, admin.id);
        // Promotion verifiee : echec => aucune ecriture de succes.
        try {
          await promoteSession(db, pending.id);
        } catch {
          await revokeSession(db, pending.id);
          throw new HttpError(401, 'totp_session_invalid', 'Session expirée. Reconnectez-vous.');
        }
        await db.batch([
          recordAttemptStatement({ email, kind: 'recovery', outcome: 'success', ip: clientIp(req) }),
          { sql: `UPDATE admin_users SET failed_totp = 0 WHERE id = ?`, params: [admin.id] },
        ]);
        await auditActor(db, {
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
        const admin = await authenticate(db, req);
        const payload = parseJsonObject(body);
        assertAllowedKeys(payload, ['currentPassword', 'newPassword', 'confirmPassword']);
        const current = requiredString(payload, 'currentPassword', { max: 256, label: 'mot de passe actuel' });
        const next = requiredString(payload, 'newPassword', { max: 256, label: 'nouveau mot de passe' });
        const confirm = requiredString(payload, 'confirmPassword', { max: 256, label: 'confirmation' });
        if (next !== confirm) throw new HttpError(422, 'password_mismatch', 'Les deux mots de passe ne correspondent pas.');
        const policy = checkPasswordPolicy(next);
        if (!policy.ok) throw new HttpError(422, 'password_policy', policy.errors.join(' '));

        const user = await findByEmail(db, admin.email);
        if (!user || !(await verifyPassword(current, user.password_hash))) {
          throw new HttpError(401, 'invalid_credentials', 'Mot de passe actuel incorrect.');
        }
        const hash = await hashPassword(next);
        // Unite de travail unique : nouveau mot de passe ET revocation de toutes
        // les autres sessions. La session courante est conservee (politique
        // retenue : l'utilisateur qui vient de prouver son mot de passe actuel
        // ne se deconnecte pas lui-meme), les autres tombent immediatement.
        const { revokedOthers } = await applyPasswordChange(db, {
          adminId: admin.adminId,
          passwordHash: hash,
          keepSessionId: admin.sessionId,
        });
        await auditActor(db, {
          actorId: admin.adminId,
          action: 'auth.password_changed',
          entityType: 'admin_user',
          entityId: admin.adminId,
          summary: `Mot de passe modifié ; ${revokedOthers} autre(s) session(s) révoquée(s).`,
        });
        return { ok: true, revokedSessions: revokedOthers };
      },
    },

    // --- 8. Statut de configuration (public, minimal) ----------------------
    {
      method: 'GET',
      pattern: '/api/auth/status',
      handler: async () => {
        const owners = await db.get<{ c: number }>(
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
export async function sessionSummary(db: Db, adminId: string) {
  return { permissions: [...(await permissionsFor(db, adminId))].sort(), roles: await rolesFor(db, adminId) };
}

export { newId, sha256Hex };
