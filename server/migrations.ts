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

const MIGRATIONS_DIR = join(import.meta.dirname, 'migrations');

export async function migrate(db: Db): Promise<string[]> {
  await db.run(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);

  const appliedRows = await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
  const applied = new Set(appliedRows.map((row) => row.version));

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file))
    .sort();

  const newlyApplied: string[] = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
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
  const rows = await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
  return rows.map((row) => row.version);
}
