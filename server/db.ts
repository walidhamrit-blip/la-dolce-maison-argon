/**
 * Adaptateur de base de données.
 *
 * Décision (voir docs/BACKOFFICE-02-PHASE-1-RAPPORT.md) : SQLite via `node:sqlite`
 * pour l'environnement local de la Phase 1, derrière une interface étroite.
 * Toute la couche métier n'utilise que cette interface, afin qu'un adaptateur
 * PostgreSQL puisse être ajouté plus tard sans réécrire le métier.
 *
 * Construction de requêtes : identifiants entre guillemets doubles (validés),
 * valeurs systématiquement en paramètres liés. Aucune donnée utilisateur n'est
 * concaténée dans le SQL.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from './migrations.ts';

export type Row = Record<string, unknown>;
export type SqlParam = string | number | null;

export interface Db {
  query<T = Row>(sql: string, params?: SqlParam[]): T[];
  get<T = Row>(sql: string, params?: SqlParam[]): T | undefined;
  run(sql: string, params?: SqlParam[]): { changes: number };
  /** Exécute `fn` dans une transaction exclusive. Annule tout si `fn` lève une erreur. */
  transaction<T>(fn: () => T): T;
  /** Exécute du SQL brut de migration (plusieurs instructions). */
  exec(sql: string): void;
  /** État de santé consultable par /api/health. */
  readonly engine: string;
  readonly path: string;
  close(): void;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Construit un identifiant SQL sûr. Refuse tout ce qui n'est pas un nom simple. */
export function id(name: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new Error(`Identifiant SQL refusé : ${name}`);
  }
  return `"${name}"`;
}

export function openDatabase(path: string): Db {
  mkdirSync(join(path, '..'), { recursive: true });
  const db = new DatabaseSync(path);
  // WAL : lectures concurrentes pendant les écritures ; sincronisation durable.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  const engine = 'sqlite';
  // Profondeur d'imbrication des transactions (0 = aucune transaction ouverte).
  let depth = 0;

  const query = <T>(sql: string, params: SqlParam[] = []): T[] =>
    db.prepare(sql).all(...params) as T[];

  const adapter: Db = {
    engine,
    path,
    query,
    get: <T>(sql: string, params: SqlParam[] = []) =>
      db.prepare(sql).get(...params) as T | undefined,
    run: (sql, params = []) => {
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes ?? 0) };
    },
    /**
     * Transaction réentrante : un appel imbriqué rejoint la transaction
     * extérieure au lieu d'en ouvrir une seconde (SQLite refuse BEGIN dans
     * BEGIN). Seul le niveau le plus externe valide ou annule.
     */
    transaction: <T>(fn: () => T): T => {
      if (depth > 0) {
        depth += 1;
        try {
          return fn();
        } finally {
          depth -= 1;
        }
      }
      db.exec('BEGIN IMMEDIATE');
      depth = 1;
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // La transaction était déjà annulée par SQLite : on propage l'erreur d'origine.
        }
        throw error;
      } finally {
        depth = 0;
      }
    },
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  };

  migrate(adapter);
  return adapter;
}

/** Réservé aux tests : base en mémoire, ou fichier temporaire. */
export function openMemoryDatabase(): Db {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const adapter: Db = {
    engine: 'sqlite-memory',
    path: ':memory:',
    query: <T>(sql: string, params: SqlParam[] = []) => db.prepare(sql).all(...params) as T[],
    get: <T>(sql: string, params: SqlParam[] = []) => db.prepare(sql).get(...params) as T | undefined,
    run: (sql, params = []) => {
      const result = db.prepare(sql).run(...params);
      return { changes: Number(result.changes ?? 0) };
    },
    transaction: <T>(fn: () => T): T => {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    exec: (sql) => db.exec(sql),
    close: () => db.close(),
  };
  migrate(adapter);
  return adapter;
}

export function countMigrationFiles(): number {
  return readdirSync(join(import.meta.dirname, 'migrations')).length;
}
