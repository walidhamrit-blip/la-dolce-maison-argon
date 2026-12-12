/**
 * Outillage des tests Worker — B3.1 Bloc A.
 *
 * Tout se passe en local : `getPlatformProxy` demarre le runtime workerd avec
 * la configuration `wrangler.jsonc` et une base D1 sur disque temporaire.
 * Aucune base distante n'est contactee, aucun compte Cloudflare n'est requis.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MIGRATIONS_DIR = join(ROOT, 'migrations', 'd1');
export const CONFIG_PATH = join(ROOT, 'wrangler.jsonc');

/** Ouvre un environnement D1 local isole (dossier temporaire jetable). */
export async function openLocalDb(prefix = 'ldm-b3-') {
  const persist = mkdtempSync(join(tmpdir(), prefix));
  const proxy = await getPlatformProxy({
    configPath: CONFIG_PATH,
    persist: { path: persist },
  });
  return {
    db: proxy.env.DB,
    persist,
    async dispose() {
      await proxy.dispose();
      rmSync(persist, { recursive: true, force: true });
    },
  };
}

/**
 * Decoupe un fichier SQL en instructions individuelles.
 *
 * POURQUOI CE DECOUPEUR EXISTE : `D1Database.exec()` separe le SQL sur les
 * retours a la ligne, ce qui casse toute instruction multiligne
 * (`incomplete input`). On ne peut donc pas lui confier nos migrations.
 * Ici : on respecte les chaines '...', les commentaires -- et les corps
 * BEGIN ... END des triggers (qui contiennent des points-virgules internes).
 */
export function splitStatements(sql) {
  const chunks = [];
  let current = '';
  let inString = false;

  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (char === "'") {
      inString = !inString;
      current += char;
      continue;
    }
    if (!inString && char === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      current += '\n';
      continue;
    }
    if (!inString && char === ';') {
      chunks.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim() !== '') chunks.push(current);

  // Recompose les triggers : tant que le bloc BEGIN n'est pas clos par END,
  // on continue d'agreger (les ';' internes sont conserves).
  const statements = [];
  let buffer = null;
  for (const chunk of chunks) {
    const candidate = (buffer ?? '') + chunk;
    const isTrigger = /^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(candidate);
    const isClosed = /\bEND\s*$/i.test(candidate.trim());
    if (isTrigger && !isClosed) {
      buffer = `${candidate};`;
      continue;
    }
    buffer = null;
    if (candidate.trim() !== '') statements.push(candidate.trim());
  }
  if (buffer && buffer.trim() !== '') statements.push(buffer.trim());
  return statements;
}

/** Applique un fichier SQL en un seul lot atomique. */
export async function applySqlFile(db, sql) {
  const statements = splitStatements(sql);
  await db.batch(statements.map((statement) => db.prepare(statement)));
  return statements.length;
}

/** Liste les migrations D1 dans l'ordre alphabetique (identique a Wrangler). */
export function listMigrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

/**
 * Applique les migrations en respectant le journal `d1_migrations` — le meme
 * principe que `wrangler d1 migrations apply`. Reproduit ici pour pouvoir
 * tester la re-execution sans lancer la CLI.
 */
export async function applyMigrations(db, { bookkeeping = true } = {}) {
  if (bookkeeping) {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS d1_migrations (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           name TEXT NOT NULL UNIQUE,
           applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         )`
      )
      .run();
  }

  const applied = new Set();
  if (bookkeeping) {
    const rows = await db.prepare('SELECT name FROM d1_migrations').all();
    for (const row of rows.results ?? []) applied.add(row.name);
  }

  const executed = [];
  for (const name of listMigrationFiles()) {
    if (applied.has(name)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
    const statements = splitStatements(sql);
    if (bookkeeping) {
      // ATOMICITE : le SQL de la migration ET l'ecriture au journal partent dans
      // le MEME lot. Si une instruction echoue, rien n'est applique et le journal
      // reste coherent — aucune migration partiellement enregistree.
      await db.batch([
        ...statements.map((statement) => db.prepare(statement)),
        db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name),
      ]);
    } else {
      await db.batch(statements.map((statement) => db.prepare(statement)));
    }
    executed.push(name);
  }
  return executed;
}

/** Compte les lignes d'une table (helper de test). */
export async function count(db, table) {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first();
  return row?.n ?? -1;
}
