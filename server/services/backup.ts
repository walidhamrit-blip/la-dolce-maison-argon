/**
 * Service de sauvegarde locale.
 * - `manifest.json` : version, date, comptage des lignes, empreinte SHA-256 du fichier.
 * - `shop.db` : copie cohérente (checkpoint WAL + copie).
 * Les fichiers sont écrits dans DATA_DIR/backups/<horodatage>/ — jamais dans Git.
 */
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { id, type Db } from '../db/contract.ts';
import { sha256Bytes } from '../ids.ts';
import { appliedMigrations } from '../migrations.ts';

export interface BackupManifest {
  created_at: string;
  schema_version: string;
  engine: string;
  tables: Record<string, number>;
  file: string;
  bytes: number;
  sha256: string;
  note: string;
}

const TRACKED_TABLES = [
  'settings',
  'theme_tokens',
  'media',
  'schema_migrations',
  'audit_events',
] as const;

/**
 * Sauvegarde locale : necessite un moteur fichier. Sur D1, la sauvegarde passe
 * par `d1 export` — ce service n'a donc pas vocation a y tourner.
 */
export async function createBackup(
  db: Db & { path: string; checkpoint?: () => Promise<void> },
  dataDir: string,
): Promise<{ directory: string; manifest: BackupManifest }> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = join(dataDir, 'backups', stamp);
  mkdirSync(directory, { recursive: true });

  // Rend le fichier principal complet avant la copie.
  try {
    await db.checkpoint?.();
  } catch {
    // En memoire (tests) : aucun checkpoint possible, la copie est sans objet.
  }

  const target = join(directory, 'shop.db');
  copyFileSync(db.path, target);
  const bytes = statSync(target).size;
  const sha256 = sha256Bytes(readFileSync(target));

  const tables: Record<string, number> = {};
  for (const table of TRACKED_TABLES) {
    const row = await db.get<{ c: number }>(`SELECT count(*) AS c FROM ${id(table)}`);
    tables[table] = Number(row?.c ?? 0);
  }

  const migrations = await appliedMigrations(db);
  const manifest: BackupManifest = {
    created_at: new Date().toISOString(),
    schema_version: migrations.at(-1) ?? 'none',
    engine: db.engine,
    tables,
    file: 'shop.db',
    bytes,
    sha256,
    note: 'Sauvegarde locale de démonstration — aucune donnée réelle, aucun envoi distant.',
  };
  writeFileSync(join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { directory, manifest };
}

/** Vérifie qu'une sauvegarde n'a pas été altérée : taille, empreinte, complétude. */
export function verifyBackup(directory: string): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')) as BackupManifest;
  } catch {
    return { ok: false, problems: ['manifeste absent ou illisible (manifest.json)'] };
  }
  const file = join(directory, manifest.file ?? 'shop.db');
  try {
    const bytes = statSync(file).size;
    if (bytes !== manifest.bytes) problems.push(`taille inattendue : ${bytes} octets au lieu de ${manifest.bytes}`);
    const sha256 = sha256Bytes(readFileSync(file));
    if (sha256 !== manifest.sha256) problems.push('empreinte SHA-256 différente du manifeste');
  } catch {
    problems.push('fichier de base absent');
  }
  return { ok: problems.length === 0, problems };
}
