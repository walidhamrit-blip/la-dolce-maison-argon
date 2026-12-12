/**
 * Adaptateur D1 — implemente le contrat commun `Db` (server/db/contract.ts).
 *
 * Aucune dependance a `node:sqlite`, `node:fs` ou `node:http` : ce fichier
 * tourne dans le runtime Workers. La validation des parametres et du SQL est
 * partagee avec l'adaptateur SQLite : une seule implementation, donc un seul
 * comportement observable.
 *
 * Pas de transaction generique a callback : D1 refuse BEGIN/COMMIT, l'unite de
 * travail atomique est `batch()`.
 */
import {
  assertParams,
  assertSql,
  assertStatements,
  type BatchStatement,
  type Db,
  type RunResult,
  type SqlParam,
} from '../server/db/contract.ts';

// Re-exporte le contrat : les appelants n'importent qu'un seul module.
export type { BatchStatement, Db, RunResult, SqlParam };

/** Sous-ensemble de l'API D1 reellement utilise (facilite les doubles de test). */
export interface D1LikeStatement {
  bind(...values: SqlParam[]): D1LikeStatement;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[]; meta?: { changes?: number } }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface D1LikeDatabase {
  prepare(sql: string): D1LikeStatement;
  batch(statements: D1LikeStatement[]): Promise<{ meta?: { changes?: number } }[]>;
}

function prepare(db: D1LikeDatabase, sql: string, params?: SqlParam[]): D1LikeStatement {
  const bound = assertParams(params);
  const statement = db.prepare(assertSql(sql));
  return bound.length > 0 ? statement.bind(...bound) : statement;
}

function changesOf(result: { meta?: { changes?: number } } | undefined): number {
  const value = result?.meta?.changes;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

class D1Db implements Db {
  readonly engine = 'd1';
  readonly #db: D1LikeDatabase;

  constructor(db: D1LikeDatabase) {
    this.#db = db;
  }

  async query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    const result = await prepare(this.#db, sql, params).all<T>();
    return Array.isArray(result.results) ? result.results : [];
  }

  async get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    const rows = await this.query<T>(sql, params);
    return rows.length > 0 ? rows[0] : undefined;
  }

  async run(sql: string, params?: SqlParam[]): Promise<RunResult> {
    const result = await prepare(this.#db, sql, params).run();
    return { changes: changesOf(result) };
  }

  /**
   * D1 execute le lot dans une seule transaction implicite : si une instruction
   * echoue, aucune n'est appliquee et la promesse est rejetee.
   */
  async batch(statements: BatchStatement[]): Promise<RunResult[]> {
    const list = assertStatements(statements);
    if (list.length === 0) return [];
    const prepared = list.map((statement) => prepare(this.#db, statement.sql, statement.params));
    const results = await this.#db.batch(prepared);
    if (!Array.isArray(results) || results.length !== prepared.length) {
      throw new Error(
        `Lot incoherent : ${prepared.length} instruction(s) envoyee(s), ${results?.length ?? 0} resultat(s) recu(s).`
      );
    }
    return results.map((result) => ({ changes: changesOf(result) }));
  }

  /** Sans effet sur D1 : le runtime gere le cycle de vie des connexions. */
  async close(): Promise<void> {
    /* rien a fermer */
  }
}

/** Fabrique l'adaptateur D1 a partir du binding `env.DB`. */
export function d1Adapter(db: D1LikeDatabase): Db {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('Binding D1 invalide : prepare() est absent.');
  }
  return new D1Db(db);
}
