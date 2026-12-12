/**
 * Exécuteur de migrations SQL locales.
 * Chaque fichier `NNN_nom.sql` s'exécute une seule fois, dans une transaction,
 * et son nom est enregistré dans `schema_migrations`. Une migration en échec est
 * annulée intégralement : la base reste dans l'état précédent.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';

const MIGRATIONS_DIR = join(import.meta.dirname, 'migrations');

export function migrate(db: Db): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`);

  const applied = new Set(
    db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version').map((row) => row.version),
  );

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file))
    .sort();

  const newlyApplied: string[] = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.run('INSERT INTO schema_migrations (version) VALUES (?)', [version]);
    });
    newlyApplied.push(version);
  }
  return newlyApplied;
}

export function appliedMigrations(db: Db): string[] {
  return db
    .query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')
    .map((row) => row.version);
}
