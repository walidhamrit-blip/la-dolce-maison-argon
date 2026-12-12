/** Dépôt des comptes administrateurs, de leur TOTP et de leurs codes de secours. */
import type { Db } from '../db.ts';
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

export function findByEmail(db: Db, email: string): (AdminUser & { password_hash: string }) | undefined {
  return db.get(`SELECT * FROM admin_users WHERE email = ?`, [email.trim().toLowerCase()]);
}

export function findById(db: Db, id: string): AdminUser | undefined {
  return db.get<AdminUser>(
    `SELECT id, email, display_name, is_active, totp_enrolled_at, last_login_at, created_at FROM admin_users WHERE id = ?`,
    [id],
  );
}

export function countActiveOwners(db: Db): number {
  const row = db.get<{ c: number }>(
    `SELECT count(*) AS c FROM admin_users a
     JOIN admin_user_roles r ON r.admin_id = a.id AND r.role_key = 'owner'
     WHERE a.is_active = 1`,
  );
  return Number(row?.c ?? 0);
}

export function createAdmin(
  db: Db,
  input: { email: string; displayName: string; passwordHash: string },
  roles: string[] = ['owner'],
): AdminUser {
  const id = newId();
  const stamp = new Date().toISOString();
  db.transaction(() => {
    db.run(
      `INSERT INTO admin_users (id, email, display_name, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.email.trim().toLowerCase(), input.displayName.trim(), input.passwordHash, stamp, stamp],
    );
    for (const role of roles) {
      db.run(`INSERT INTO admin_user_roles (admin_id, role_key, granted_at, granted_by) VALUES (?, ?, ?, ?)`, [
        id,
        role,
        stamp,
        'system',
      ]);
    }
  });
  return findById(db, id)!;
}

export function touchLastLogin(db: Db, adminId: string): void {
  db.run(`UPDATE admin_users SET last_login_at = ?, updated_at = ? WHERE id = ?`, [
    new Date().toISOString(),
    new Date().toISOString(),
    adminId,
  ]);
}

/** Permissions effectives : union des permissions des rôles attribués. */
export function permissionsFor(db: Db, adminId: string): Set<string> {
  const rows = db.query<{ permission_key: string }>(
    `SELECT DISTINCT rp.permission_key
     FROM admin_user_roles aur
     JOIN role_permissions rp ON rp.role_key = aur.role_key
     WHERE aur.admin_id = ?`,
    [adminId],
  );
  return new Set(rows.map((row) => row.permission_key));
}

export function rolesFor(db: Db, adminId: string): string[] {
  return db.query<{ role_key: string }>(`SELECT role_key FROM admin_user_roles WHERE admin_id = ? ORDER BY role_key`, [
    adminId,
  ]).map((row) => row.role_key);
}

export function setAdminActive(db: Db, adminId: string, active: boolean): void {
  db.run(`UPDATE admin_users SET is_active = ?, updated_at = ?, version = version + 1 WHERE id = ?`, [
    active ? 1 : 0,
    new Date().toISOString(),
    adminId,
  ]);
}

// --- TOTP ------------------------------------------------------------------

export function saveTotpSecret(db: Db, adminId: string, secretBase32: string, appSecret: string): void {
  const sealed = sealSecret(secretBase32, appSecret);
  db.run(
    `INSERT INTO admin_totp (admin_id, secret_cipher, secret_iv, secret_tag, last_step, created_at, confirmed_at)
     VALUES (?, ?, ?, ?, 0, ?, NULL)
     ON CONFLICT(admin_id) DO UPDATE SET
       secret_cipher = excluded.secret_cipher,
       secret_iv = excluded.secret_iv,
       secret_tag = excluded.secret_tag,
       last_step = 0,
       created_at = excluded.created_at,
       confirmed_at = NULL`,
    [adminId, sealed.cipher, sealed.iv, sealed.tag, new Date().toISOString()],
  );
  db.run(`UPDATE admin_users SET totp_enrolled_at = NULL WHERE id = ?`, [adminId]);
}

export function getTotp(db: Db, adminId: string): TotpRow | undefined {
  return db.get<TotpRow>(`SELECT * FROM admin_totp WHERE admin_id = ?`, [adminId]);
}

export function readTotpSecret(db: Db, adminId: string, appSecret: string): string | undefined {
  const row = getTotp(db, adminId);
  if (!row) return undefined;
  const sealed: SealedSecret = { cipher: row.secret_cipher, iv: row.secret_iv, tag: row.secret_tag };
  return openSecret(sealed, appSecret);
}

export function confirmTotp(db: Db, adminId: string, step: number): void {
  const stamp = new Date().toISOString();
  db.run(`UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`, [stamp, step, adminId]);
  db.run(`UPDATE admin_users SET totp_enrolled_at = ?, updated_at = ? WHERE id = ?`, [stamp, stamp, adminId]);
}

export function consumeTotpStep(db: Db, adminId: string, step: number): void {
  db.run(`UPDATE admin_totp SET last_step = ? WHERE admin_id = ? AND last_step < ?`, [step, adminId, step]);
}

export function deleteTotp(db: Db, adminId: string): void {
  db.run(`DELETE FROM admin_totp WHERE admin_id = ?`, [adminId]);
  db.run(`UPDATE admin_users SET totp_enrolled_at = NULL WHERE id = ?`, [adminId]);
}

// --- Codes de secours ------------------------------------------------------

export function replaceRecoveryCodes(db: Db, adminId: string, codes: string[]): void {
  db.transaction(() => {
    db.run(`DELETE FROM admin_recovery_codes WHERE admin_id = ?`, [adminId]);
    for (const code of codes) {
      db.run(`INSERT INTO admin_recovery_codes (id, admin_id, code_hash, created_at) VALUES (?, ?, ?, ?)`, [
        newId(),
        adminId,
        sha256Hex(code.trim().toUpperCase()),
        new Date().toISOString(),
      ]);
    }
  });
}

export function countUnusedRecoveryCodes(db: Db, adminId: string): number {
  const row = db.get<{ c: number }>(`SELECT count(*) AS c FROM admin_recovery_codes WHERE admin_id = ? AND used_at IS NULL`, [
    adminId,
  ]);
  return Number(row?.c ?? 0);
}

/** Consomme un code de secours. Renvoie true si le code était valide et inutilisé. */
export function consumeRecoveryCode(db: Db, adminId: string, code: string): boolean {
  const hash = sha256Hex(code.trim().toUpperCase());
  const row = db.get<{ id: string }>(
    `SELECT id FROM admin_recovery_codes WHERE admin_id = ? AND code_hash = ? AND used_at IS NULL`,
    [adminId, hash],
  );
  if (!row) return false;
  db.run(`UPDATE admin_recovery_codes SET used_at = ? WHERE id = ?`, [new Date().toISOString(), row.id]);
  return true;
}
