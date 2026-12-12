/** Petits utilitaires partages pour journaliser les actions sensibles. */
import type { Db } from '../db/contract.ts';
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
 * Journalise une action. Ne leve jamais : une panne d'audit ne doit pas
 * interrompre une reponse deja calculee, mais elle est signalee dans les logs.
 */
export async function auditActor(db: Db, input: ActorInput): Promise<void> {
  try {
    await writeAudit(db, input);
  } catch (error) {
    console.error(
      JSON.stringify({ level: 'error', msg: 'audit_ecriture_impossible', action: input.action, error: String(error) }),
    );
  }
}


