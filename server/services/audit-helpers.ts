/** Petits utilitaires partagés pour journaliser les actions sensibles. */
import type { Db } from '../db.ts';
import { writeAudit } from '../repositories/audit.ts';

interface ActorInput {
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

/**
 * Journalise une action. Ne lève jamais : une panne d'audit ne doit pas
 * interrompre une réponse déjà calculée, mais elle est signalée dans les logs.
 */
export function auditActor(db: Db, input: ActorInput): void {
  try {
    writeAudit(db, input);
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'audit_ecriture_impossible', action: input.action, error: String(error) }));
  }
}
