/**
 * Changement de mot de passe — une seule unite de travail.
 *
 * Ecrire le nouveau mot de passe puis revoquer les sessions en deux appels
 * laisse une fenetre ou l'ancien mot de passe vient d'etre remplace mais ou les
 * sessions ouvertes avant restent valides. Le lot ci-dessous supprime cette
 * fenetre : soit les deux effets ont lieu, soit aucun.
 *
 * Politique retenue : la session courante est CONSERVEE (l'utilisateur vient de
 * prouver son mot de passe actuel), toutes les autres sont revoquees.
 */
import type { Db } from '../db/contract.ts';
import { expectExactlyOne } from '../db/guards.ts';
import { revokeAllSessionsStatement } from './sessions.ts';

export const PASSWORD_CHANGE_POLICY = { keepCurrentSession: true } as const;

export interface PasswordChangeInput {
  adminId: string;
  passwordHash: string;
  /** Session a conserver (celle qui effectue le changement). */
  keepSessionId?: string;
  now?: number;
}

export async function applyPasswordChange(db: Db, input: PasswordChangeInput): Promise<{ revokedOthers: number }> {
  const stamp = new Date(input.now ?? Date.now()).toISOString();
  const results = await db.batch([
    {
      // Le changement remet aussi a zero les compteurs d'echecs et leve le
      // verrouillage : l'ancien mot de passe n'existe plus, les echecs qui le
      // concernaient n'ont plus de sens.
      sql: `UPDATE admin_users
               SET password_hash = ?, failed_password = 0, failed_totp = 0, locked_until = NULL,
                   updated_at = ?, version = version + 1
             WHERE id = ?`,
      params: [input.passwordHash, stamp, input.adminId],
    },
    revokeAllSessionsStatement(input.adminId, input.keepSessionId, input.now),
  ]);
  expectExactlyOne(results[0], 'not_found', 'Administrateur introuvable.');
  return { revokedOthers: Number(results[1]?.changes ?? 0) };
}
