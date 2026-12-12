/**
 * Executeur de migrations locales.
 *
 * Chaque fichier `NNN_nom.sql` s'execute une seule fois. Le SQL de la migration
 * ET l'ecriture au journal partent dans LE MEME `batch()` : la migration est
 * donc atomique. Un echec laisse la base ET le journal dans l'etat precedent —
 * jamais une migration a moitie appliquee, jamais un journal desynchronise.
 *
 * Le decoupage en instructions vient de `db/sql-split.ts` : le meme code sert
 * pour SQLite et pour D1 (`D1Database.exec()` ne sait pas lire du SQL multiligne).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db/contract.ts';
import { splitStatements } from './db/sql-split.ts';

/**
 * Repertoire des migrations locales, calcule PARESSEUSEMENT.
 *
 * `import.meta.dirname` n'existe pas dans le runtime Workers : l'évaluer au
 * chargement du module faisait planter le Worker au demarrage, avant meme la
 * premiere requete. Le Worker n'execute jamais cet executeur (D1 est migre par
 * Wrangler), donc le chemin n'a pas besoin d'exister la-bas.
 */
let migrationsDir: string | undefined;

function migrationsDirectory(): string {
  if (!migrationsDir) {
    const base = import.meta.dirname;
    if (!base) throw new Error('migrations_locales_indisponibles');
    migrationsDir = join(base, 'migrations');
  }
  return migrationsDir;
}

/**
 * Table de journal selon le moteur.
 *
 * SQLite local journalise dans `schema_migrations` (notre exécuteur).
 * D1 journalise dans `d1_migrations`, la table de Wrangler — c'est lui qui
 * applique les migrations D1, pas nous. Lire la mauvaise table faisait échouer
 * toute route qui affiche l'état des migrations dans le Worker.
 */
export function migrationsJournal(db: Db): string {
  return db.engine === 'd1' ? 'd1_migrations' : 'schema_migrations';
}

export async function migrate(db: Db): Promise<string[]> {
  if (db.engine === 'd1') {
    throw new Error(
      'Sur D1, les migrations sont appliquées par `wrangler d1 migrations apply` — pas par cet exécuteur.',
    );
  }
  await db.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);

  const appliedRows = await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
  const applied = new Set(appliedRows.map((row) => row.version));

  const files = readdirSync(migrationsDirectory())
    .filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file))
    .sort();

  const newlyApplied: string[] = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) continue;
    const sql = readFileSync(join(migrationsDirectory(), file), 'utf8');
    const statements = splitStatements(sql);
    // Unite de travail : SQL de la migration + journal, atomiquement.
    await db.batch([
      ...statements.map((statement) => ({ sql: statement })),
      { sql: 'INSERT INTO schema_migrations (version) VALUES (?)', params: [version] },
    ]);
    newlyApplied.push(version);
  }
  return newlyApplied;
}

export async function appliedMigrations(db: Db): Promise<string[]> {
  // D1 n'a pas encore de journal tant que `wrangler d1 migrations apply` n'a pas
  // tourné : l'absence de table signifie « aucune migration », pas une panne.
  try {
    if (db.engine === 'd1') {
      const rows = await db.query<{ name: string }>('SELECT name FROM d1_migrations ORDER BY id');
      return rows.map((row) => String(row.name).replace(/\.sql$/, ''));
    }
    const rows = await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
    return rows.map((row) => row.version);
  } catch {
    return [];
  }
}
