/**
 * Contrat Db asynchrone commun — refonte B3.1.
 *
 * Un seul contrat pour deux moteurs :
 * - SQLite local (`node:sqlite`, adaptateur `server/db/sqlite.ts`) ;
 * - Cloudflare D1 (`worker/d1-adapter.ts`).
 *
 * Regles structurantes :
 * 1. Toute la surface est asynchrone : le code appelant n'a pas a savoir si le
 *    stockage est local ou distant.
 * 2. Aucune transaction generique a callback n'est exposee. D1 refuse
 *    BEGIN/COMMIT, donc l'unite de travail atomique est `batch()` — et
 *    l'adaptateur SQLite l'implemente avec une transaction interne reelle.
 * 3. Seuls des parametres lies sont acceptes : string, number, null.
 *
 * Ce fichier est volontairement pur (aucun import `node:*`) : il est partage
 * avec le runtime Workers.
 */

export type SqlParam = string | number | null;

/** Une instruction d'un lot : SQL + parametres eventuels. */
export interface BatchStatement {
  sql: string;
  params?: SqlParam[];
}

/** Resultat d'une instruction d'ecriture. */
export interface RunResult {
  changes: number;
}

/**
 * Contrat commun.
 * `path` est facultatif : il n'a de sens que pour un moteur fichier.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<RunResult>;
  /**
   * Unite de travail atomique : tout ou rien, resultats dans l'ordre.
   * Un lot ne franchit jamais une frontiere d'invocation (requete HTTP).
   */
  batch(statements: BatchStatement[]): Promise<RunResult[]>;
  readonly engine: string;
  readonly path?: string;
  close(): Promise<void>;
}

const PARAM_TYPES = new Set(['string', 'number']);

/** Valide un parametre lie avant qu'il n'atteigne la base. */
export function assertParam(value: unknown, index: number): SqlParam {
  if (value === null) return null;
  const type = typeof value;
  if (PARAM_TYPES.has(type)) {
    if (type === 'number' && !Number.isFinite(value as number)) {
      throw new TypeError(`Parametre ${index} invalide : nombre non fini.`);
    }
    return value as SqlParam;
  }
  throw new TypeError(
    `Parametre ${index} invalide : ${type}. Types acceptes : string, number, null.`
  );
}

/** Valide et normalise une liste de parametres. */
export function assertParams(params: SqlParam[] | undefined): SqlParam[] {
  if (params === undefined) return [];
  if (!Array.isArray(params)) {
    throw new TypeError('Les parametres doivent etre un tableau (ou omis).');
  }
  return params.map(assertParam);
}

/** Valide le SQL avant execution. */
export function assertSql(sql: unknown): string {
  if (typeof sql !== 'string' || sql.trim() === '') {
    throw new TypeError('Le SQL doit etre une chaine non vide.');
  }
  return sql;
}

/** Valide une liste d'instructions de lot. */
export function assertStatements(statements: BatchStatement[]): BatchStatement[] {
  if (!Array.isArray(statements)) {
    throw new TypeError('batch() attend un tableau d instructions.');
  }
  return statements;
}

/** Identifiant SQL sur : refuse tout ce qui n'est pas un nom sur. */
const SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function id(name: string): string {
  if (!SQL_IDENTIFIER.test(name)) {
    throw new Error(`Identifiant SQL refusé : ${name}`);
  }
  return `"${name}"`;
}
