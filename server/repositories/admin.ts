/**
 * Depot des comptes administrateurs, de leur TOTP et de leurs codes de secours.
 *
 * Toutes les operations sensibles sont soit un `batch()` atomique, soit un
 * UPDATE conditionnel dont le nombre de lignes est verifie explicitement :
 * sur D1, un UPDATE qui ne correspond a aucune ligne ne fait PAS echouer le lot.
 */
import type { BatchStatement, Db } from '../db/contract.ts';
import { auditStatement } from './audit.ts';
import { expectExactlyOne, tookExactlyOne } from '../db/guards.ts';
import { newId, sha256Hex } from '../ids.ts';
import { sealSecret, openSecret, type SealedSecret } from '../auth/crypto.ts';

export interface AdminUser {
  id: string;
  email: string;
  display_name: string;
  is_active: number;
  totp_enrolled_at: string | null;
  last_login_at: string | null;
  created_at: string;
}

export interface TotpRow {
  admin_id: string;
  secret_cipher: string;
  secret_iv: string;
  secret_tag: string;
  last_step: number;
  confirmed_at: string | null;
}

export async function findByEmail(db: Db, email: string): Promise<(AdminUser & { password_hash: string }) | undefined> {
  return db.get<AdminUser & { password_hash: string }>(`SELECT * FROM admin_users WHERE email = ?`, [
    email.trim().toLowerCase(),
  ]);
}

export async function findById(db: Db, id: string): Promise<AdminUser | undefined> {
  return db.get<AdminUser>(
    `SELECT id, email, display_name, is_active, totp_enrolled_at, last_login_at, created_at FROM admin_users WHERE id = ?`,
    [id],
  );
}

export async function countActiveOwners(db: Db): Promise<number> {
  const row = await db.get<{ c: number }>(
    `SELECT count(*) AS c FROM admin_users a
     JOIN admin_user_roles r ON r.admin_id = a.id AND r.role_key = 'owner'
     WHERE a.is_active = 1`,
  );
  return Number(row?.c ?? 0);
}

/** Creation atomique : le compte et ses roles apparaissent ensemble, ou pas du tout. */
export async function createAdmin(
  db: Db,
  input: { email: string; displayName: string; passwordHash: string },
  roles: string[] = ['owner'],
): Promise<AdminUser> {
  const id = newId();
  const stamp = new Date().toISOString();
  await db.batch([
    {
      sql: `INSERT INTO admin_users (id, email, display_name, password_hash, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)`,
      params: [id, input.email.trim().toLowerCase(), input.displayName.trim(), input.passwordHash, stamp, stamp],
    },
    ...roles.map((role) => ({
      sql: `INSERT INTO admin_user_roles (admin_id, role_key, granted_at, granted_by) VALUES (?, ?, ?, ?)`,
      params: [id, role, stamp, 'system'],
    })),
    // L'audit fait partie de LA MEME unite de travail : jamais de compte sans
    // trace, jamais de trace sans compte. (Le rapport du bloc 2 annoncait cet
    // audit alors qu'il etait absent du code : ecart corrige ici.)
    auditStatement({
      actorId: id,
      actorLabel: 'system',
      action: 'admin.created',
      entityType: 'admin_user',
      entityId: id,
      summary: `Création du compte administrateur ${input.email.trim().toLowerCase()} avec les rôles : ${roles.join(', ')}.`,
    }),
  ]);
  const created = await findById(db, id);
  if (!created) throw new Error('admin_creation_incoherente');
  return created;
}

/** Instruction de mise a jour de la derniere connexion, composable. */
export function touchLastLoginStatement(adminId: string): BatchStatement {
  const stamp = new Date().toISOString();
  return {
    sql: `UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?`,
    params: [stamp, stamp, adminId],
  };
}

export async function touchLastLogin(db: Db, adminId: string): Promise<void> {
  const stamp = new Date().toISOString();
  const result = await db.run(`UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?`, [
    stamp,
    stamp,
    adminId,
  ]);
  expectExactlyOne(result, 'not_found', 'Administrateur introuvable.');
}

/** Permissions effectives : union des permissions des roles attribues. */
export async function permissionsFor(db: Db, adminId: string): Promise<Set<string>> {
  const rows = await db.query<{ permission_key: string }>(
    `SELECT DISTINCT rp.permission_key
     FROM admin_user_roles aur
     JOIN role_permissions rp ON rp.role_key = aur.role_key
     WHERE aur.admin_id = ?`,
    [adminId],
  );
  return new Set(rows.map((row) => row.permission_key));
}

export async function rolesFor(db: Db, adminId: string): Promise<string[]> {
  const rows = await db.query<{ role_key: string }>(
    `SELECT role_key FROM admin_user_roles WHERE admin_id = ? ORDER BY role_key`,
    [adminId],
  );
  return rows.map((row) => row.role_key);
}

export async function setAdminActive(db: Db, adminId: string, active: boolean): Promise<void> {
  const result = await db.run(
    `UPDATE admin_users SET is_active = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
    [active ? 1 : 0, new Date().toISOString(), adminId],
  );
  expectExactlyOne(result, 'not_found', 'Administrateur introuvable.');
}

// --- TOTP ------------------------------------------------------------------

/** Enregistre (ou remplace) le secret TOTP et remet l'enrolement a zero, atomiquement. */
export async function saveTotpSecret(db: Db, adminId: string, secretBase32: string, appSecret: string): Promise<void> {
  const sealed = sealSecret(secretBase32, appSecret);
  const stamp = new Date().toISOString();
  const results = await db.batch([
    {
      sql: `INSERT INTO admin_totp (admin_id, secret_cipher, secret_iv, secret_tag, last_step, created_at, confirmed_at)
            VALUES (?, ?, ?, ?, 0, ?, NULL)
            ON CONFLICT(admin_id) DO UPDATE SET
              secret_cipher = excluded.secret_cipher,
              secret_iv = excluded.secret_iv,
              secret_tag = excluded.secret_tag,
              last_step = 0,
              created_at = excluded.created_at,
              confirmed_at = NULL`,
      params: [adminId, sealed.cipher, sealed.iv, sealed.tag, stamp],
    },
    {
      sql: `UPDATE admin_users SET totp_enrolled_at = NULL WHERE id = ?`,
      params: [adminId],
    },
  ]);
  expectExactlyOne(results[1], 'not_found', 'Administrateur introuvable.');
}

export async function getTotp(db: Db, adminId: string): Promise<TotpRow | undefined> {
  return db.get<TotpRow>(`SELECT * FROM admin_totp WHERE admin_id = ?`, [adminId]);
}

export async function readTotpSecret(db: Db, adminId: string, appSecret: string): Promise<string | undefined> {
  const row = await getTotp(db, adminId);
  if (!row) return undefined;
  const sealed: SealedSecret = { cipher: row.secret_cipher, iv: row.secret_iv, tag: row.secret_tag };
  return openSecret(sealed, appSecret);
}

/** Instructions atomiques de confirmation TOTP (reutilisables dans un lot plus large). */
export function confirmTotpStatements(adminId: string, step: number): BatchStatement[] {
  const stamp = new Date().toISOString();
  return [
    {
      sql: `UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`,
      params: [stamp, step, adminId],
    },
    {
      sql: `UPDATE admin_users SET totp_enrolled_at = ?, updated_at = ? WHERE id = ?`,
      params: [stamp, stamp, adminId],
    },
  ];
}

/** Confirme l'enrolement et consomme le pas de temps, en un seul lot. */
export async function confirmTotp(db: Db, adminId: string, step: number): Promise<void> {
  const results = await db.batch(confirmTotpStatements(adminId, step));
  expectExactlyOne(results[0], 'totp_absent', 'Aucun secret TOTP à confirmer.');
  expectExactlyOne(results[1], 'not_found', 'Administrateur introuvable.');
}

/**
 * Anti-rejeu : consomme un pas de temps TOTP.
 * Renvoie false si le pas a deja ete consomme (rejeu) — le code est alors refuse.
 */
export async function consumeTotpStep(db: Db, adminId: string, step: number): Promise<boolean> {
  const result = await db.run(`UPDATE admin_totp SET last_step = ? WHERE admin_id = ? AND last_step < ?`, [
    step,
    adminId,
    step,
  ]);
  return tookExactlyOne(result);
}

/** Supprime le TOTP et remet l'enrolement a zero, atomiquement. */
export async function deleteTotp(db: Db, adminId: string): Promise<void> {
  await db.batch([
    { sql: `DELETE FROM admin_totp WHERE admin_id = ?`, params: [adminId] },
    { sql: `UPDATE admin_users SET totp_enrolled_at = NULL WHERE id = ?`, params: [adminId] },
  ]);
}

// --- Codes de secours ------------------------------------------------------

/** Instructions de remplacement des codes (reutilisables dans un lot plus large). */
export function replaceRecoveryCodesStatements(adminId: string, codes: string[]): BatchStatement[] {
  const stamp = new Date().toISOString();
  return [
    { sql: `DELETE FROM admin_recovery_codes WHERE admin_id = ?`, params: [adminId] },
    ...codes.map((code) => ({
      sql: `INSERT INTO admin_recovery_codes (id, admin_id, code_hash, created_at) VALUES (?, ?, ?, ?)`,
      params: [newId(), adminId, sha256Hex(code.trim().toUpperCase()), stamp],
    })),
  ];
}

/** Remplace l'ensemble des codes, atomiquement (suppression + insertion). */
export async function replaceRecoveryCodes(db: Db, adminId: string, codes: string[]): Promise<void> {
  await db.batch(replaceRecoveryCodesStatements(adminId, codes));
}

/** Instruction de reinitialisation du mot de passe (mot de passe + deverrouillage). */
export function resetPasswordStatement(adminId: string, passwordHash: string): BatchStatement {
  return {
    sql: `UPDATE admin_users SET password_hash = ?, failed_password = 0, locked_until = NULL, updated_at = ?, version = version + 1 WHERE id = ?`,
    params: [passwordHash, new Date().toISOString(), adminId],
  };
}

export async function countUnusedRecoveryCodes(db: Db, adminId: string): Promise<number> {
  const row = await db.get<{ c: number }>(
    `SELECT count(*) AS c FROM admin_recovery_codes WHERE admin_id = ? AND used_at IS NULL`,
    [adminId],
  );
  return Number(row?.c ?? 0);
}

/**
 * Consomme un code de secours — une seule fois, meme en concurrence.
 *
 * L'UPDATE est conditionne par `used_at IS NULL` : deux requetes simultanees ne
 * peuvent pas reussir toutes les deux. Renvoie true seulement si CE code vient
 * d'etre marque utilise par cet appel.
 */
export async function consumeRecoveryCode(db: Db, adminId: string, code: string): Promise<boolean> {
  const hash = sha256Hex(code.trim().toUpperCase());
  const result = await db.run(
    `UPDATE admin_recovery_codes SET used_at = ? WHERE admin_id = ? AND code_hash = ? AND used_at IS NULL`,
    [new Date().toISOString(), adminId, hash],
  );
  return tookExactlyOne(result);
}
