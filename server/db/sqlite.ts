/**
 * Adaptateur SQLite asynchrone — implemente le contrat commun `Db`.
 *
 * Le moteur reste `node:sqlite` (base fichier locale), mais la surface exposee
 * est asynchrone, exactement comme D1. La couche metier peut donc etre ecrite
 * une seule fois pour les deux environnements.
 *
 * `batch()` est la seule unite de travail : elle ouvre une transaction
 * IMMEDIATE reelle sur SQLite, la valide ou l'annule integralement. La semantique
 * (tout ou rien, resultats dans l'ordre, `changes` par instruction) est
 * identique a celle de D1.
 */
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../migrations.ts';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  assertParams,
  assertSql,
  assertStatements,
  type BatchStatement,
  type Db,
  type RunResult,
  type SqlParam,
} from './contract.ts';

/** Resultat brut de `StatementSync.run()`. */
interface SqliteRunOutput {
  changes?: number | bigint;
  lastInsertRowid?: number | bigint;
}

/**
 * `node:sqlite` renvoie des ligne a PROTOTYPE NUL, la ou D1 renvoie des objets
 * ordinaires. Sans normalisation, les deux moteurs n'offrent pas le meme objet
 * a la couche metier (deepEqual, `instanceof Object`, methodes d'Object...).
 * On rend donc systematiquement un objet ordinaire.
 */
function toPlainRow<T>(row: unknown): T {
  return { ...(row as Record<string, unknown>) } as T;
}

function toChanges(output: SqliteRunOutput | undefined): number {
  const value = output?.changes;
  return typeof value === 'number' ? value : Number(value ?? 0);
}

class SqliteDb implements FileBackedDb {
  readonly engine = 'sqlite';
  readonly path: string;
  readonly #db: DatabaseSync;
  /** Profondeur de transaction : empeche un lot imbrique (impossible sur D1). */
  #batchDepth = 0;
  /** Fermeture idempotente : `close()` deux fois ne doit pas lever. */
  #closed = false;

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.path = path;
    this.#db = new DatabaseSync(path);
    if (path !== ':memory:') {
      // WAL : lectures concurrentes pendant les ecritures. Ignore en memoire.
      this.#db.exec('PRAGMA journal_mode = WAL');
    }
    this.#db.exec('PRAGMA synchronous = NORMAL');
    this.#db.exec('PRAGMA foreign_keys = ON');
    this.#db.exec('PRAGMA busy_timeout = 5000');
  }

  async query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]> {
    const statement = this.#db.prepare(assertSql(sql));
    const rows = statement.all(...assertParams(params));
    return rows.map((row) => toPlainRow<T>(row));
  }

  async get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    const statement = this.#db.prepare(assertSql(sql));
    const row = statement.get(...assertParams(params));
    return row === undefined || row === null ? undefined : toPlainRow<T>(row);
  }

  async run(sql: string, params?: SqlParam[]): Promise<RunResult> {
    return this.#runSync(sql, params);
  }

  /** Execution synchrone interne, reutilisee par `batch()` dans sa transaction. */
  #runSync(sql: string, params?: SqlParam[]): RunResult {
    const statement = this.#db.prepare(assertSql(sql));
    return { changes: toChanges(statement.run(...assertParams(params)) as SqliteRunOutput) };
  }

  async batch(statements: BatchStatement[]): Promise<RunResult[]> {
    const list = assertStatements(statements);
    if (list.length === 0) return [];
    if (this.#batchDepth > 0) {
      throw new Error('Lot imbrique refuse : une seule unite de travail a la fois.');
    }

    this.#batchDepth += 1;
    // `inTransaction` distingue trois situations : BEGIN a echoue (rien a
    // annuler), lot en cours (annulation necessaire), COMMIT deja passe.
    let inTransaction = false;
    try {
      this.#db.exec('BEGIN IMMEDIATE');
      inTransaction = true;
      const results = list.map((statement) => this.#runSync(statement.sql, statement.params));
      this.#db.exec('COMMIT');
      inTransaction = false;
      return results;
    } catch (error) {
      if (inTransaction) {
        try {
          this.#db.exec('ROLLBACK');
        } catch {
          // SQLite a deja annule la transaction (erreur fatale) : rien a faire.
        }
      }
      throw error;
    } finally {
      this.#batchDepth -= 1;
    }
  }

  /**
   * Force l'ecriture du journal WAL dans le fichier principal.
   * Capacite PROPRE au moteur fichier, hors contrat commun : D1 n'en a pas
   * besoin, et un appelant generique ne doit pas en dependre.
   */
  async checkpoint(): Promise<void> {
    if (this.#closed) return;
    this.#db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#db.close();
  }
}

/** Capacites propres au moteur fichier, hors contrat commun. */
export interface FileBackedDb extends Db {
  readonly path: string;
  checkpoint(): Promise<void>;
}

/** Ouvre une base SQLite asynchrone (fichier ou `:memory:`). */
export function openSqliteDb(path: string): FileBackedDb {
  return new SqliteDb(path);
}

/**
 * Base en memoire deja migree — reservee aux tests et aux outils.
 * Le nom est conserve depuis l'ancien adaptateur pour ne pas disperser les
 * points d'entree ; seule la signature est asynchrone.
 */
export async function openMemoryDatabase(): Promise<FileBackedDb> {
  const db = openSqliteDb(':memory:');
  await migrate(db);
  return db;
}

/**
 * Ouvre une base locale et garantit le schema (migrations idempotentes).
 * Reprend le comportement de l'ancien `openDatabase` sans le cacher : les
 * commandes locales savent qu'elles ouvrent une base prete a l'emploi.
 */
export async function openMigratedDb(path: string): Promise<FileBackedDb> {
  const db = openSqliteDb(path);
  await migrate(db);
  return db;
}
