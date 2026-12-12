/**
 * Permissions et autorisation par requête.
 * Principe : toute route doit déclarer une permission ; une route sans
 * déclaration est refusée, jamais ouverte (refus par défaut).
 */
import type { Db } from '../db/contract.ts';
import { HttpError } from '../config.ts';
import { permissionsFor, rolesFor, findById } from '../repositories/admin.ts';
import { resolveSession } from './sessions.ts';
import type { PortableRequest } from '../http/context.ts';

export const SESSION_COOKIE = 'ldm_admin_session';
export const CSRF_COOKIE = 'ldm_admin_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export interface AuthenticatedAdmin {
  adminId: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: Set<string>;
  sessionId: string;
}

/** Lit un cookie précis, sans décoder n'importe quoi. */
export function readCookie(req: PortableRequest, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      return value.length > 0 && value.length < 256 ? value : undefined;
    }
  }
  return undefined;
}

/**
 * Authentifie une requête : session `active` + administrateur actif.
 * Lève 401 si le second facteur n'a pas été validé, ou si la session a expiré.
 */
export async function authenticate(db: Db, req: PortableRequest, now = Date.now()): Promise<AuthenticatedAdmin> {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) throw new HttpError(401, 'auth_required', 'Connexion requise.');

  const result = await resolveSession(db, token, now);
  if (!result.ok) {
    const message =
      result.reason === 'idle'
        ? 'Session expirée par inactivité. Reconnectez-vous.'
        : result.reason === 'inactive'
          ? 'Ce compte est désactivé.'
          : 'Connexion requise.';
    throw new HttpError(401, 'auth_required', message);
  }

  const admin = await findById(db, result.adminId);
  if (!admin) throw new HttpError(401, 'auth_required', 'Connexion requise.');

  return {
    adminId: admin.id,
    email: admin.email,
    displayName: admin.display_name,
    roles: await rolesFor(db, admin.id),
    permissions: await permissionsFor(db, admin.id),
    sessionId: result.session.id,
  };
}

/** Exige une permission précise. 403 explicite, sans révéler les permissions de l'utilisateur. */
export function requirePermission(admin: AuthenticatedAdmin, permission: string): void {
  if (!admin.permissions.has(permission)) {
    throw new HttpError(403, 'forbidden', "Action non autorisée pour ce compte.");
  }
}

/**
 * Vérification anti-CSRF en double barrière :
 *  - le cookie est `SameSite=Strict` (première barrière) ;
 *  - l'en-tête `X-CSRF-Token` doit correspondre au cookie lisible (seconde barrière).
 */
export function assertCsrf(req: PortableRequest): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? 'GET')) return;
  const cookie = readCookie(req, CSRF_COOKIE);
  const header = req.headers[CSRF_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  // Un visiteur sans session ni jeton n'est pas « interdit » : il est anonyme.
  // On renvoie 401 pour rester cohérent avec toutes les autres routes.
  if (!cookie && !value) {
    throw new HttpError(401, 'auth_required', 'Connexion requise.');
  }
  if (!cookie || !value || cookie !== value) {
    throw new HttpError(403, 'csrf_invalid', 'Jeton anti-CSRF manquant ou invalide. Rechargez la page.');
  }
}

/** État sain de la dépendance TOTP, utilisé par le tableau de bord. */
export async function totpStatus(db: Db, adminId: string): Promise<'enrolled' | 'pending' | 'none'> {
  const row = await db.get<{ confirmed_at: string | null }>(`SELECT confirmed_at FROM admin_totp WHERE admin_id = ?`, [adminId]);
  if (!row) return 'none';
  return row.confirmed_at ? 'enrolled' : 'pending';
}
