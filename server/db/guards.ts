/**
 * Gardes d'ecriture — un seul endroit pour une seule regle.
 *
 * D1 n'annule PAS un lot quand un UPDATE ne touche aucune ligne : une mise a
 * jour conditionnelle qui ne correspond a rien reussit silencieusement. Sur une
 * operation de securite (consommation d'un code, anti-rejeu TOTP, promotion de
 * session), ce silence serait une faille. Toute ecriture critique verifie donc
 * explicitement `changes === 1`.
 */
import type { RunResult } from './contract.ts';

export class StateConflictError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StateConflictError';
    this.code = code;
  }
}

/**
 * Exige qu'une instruction ait modifie exactement une ligne.
 * Sinon l'etat attendu n'etait pas celui suppose : on echoue bruyamment.
 */
export function expectExactlyOne(
  result: RunResult,
  code: string,
  message = 'Etat inattendu : aucune ligne modifiee.',
): void {
  if (result.changes !== 1) {
    throw new StateConflictError(code, message);
  }
}

/** Variante booleenne : renvoie false au lieu de lever (consommation concurrente). */
export function tookExactlyOne(result: RunResult): boolean {
  return result.changes === 1;
}
