/** Sauvegarde : manifeste cohérent, vérification d'intégrité, détection d'altération. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMigratedDb } from '../../server/db/sqlite.ts';
import { createBackup, verifyBackup } from '../../server/services/backup.ts';

async function withDb(fn) {
  const dataDir = mkdtempSync(join(tmpdir(), 'ldm-backup-'));
  // Base deja migree : le schema doit exister avant la sauvegarde.
  const db = await openMigratedDb(join(dataDir, 'shop.db'));
  try {
    return await fn(db, dataDir);
  } finally {
    await db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

test('une sauvegarde contient un manifeste et passe la vérification', async () => {
  await withDb(async (db, dataDir) => {
    await db.run(`INSERT INTO media (id, original_name, storage_key, mime, bytes, sha256) VALUES (?,?,?,?,?,?)`, [
      'm1',
      'a.jpg',
      'media/a.jpg',
      'image/jpeg',
      10,
      'abc',
    ]);
    const { directory, manifest } = await createBackup(db, dataDir);
    assert.equal(manifest.engine, 'sqlite');
    assert.equal(manifest.tables.media, 1);
    assert.equal(manifest.tables.theme_tokens, 10);
    assert.equal(manifest.sha256.length, 64);
    assert.ok(manifest.bytes > 0);
    const check = verifyBackup(directory);
    assert.deepEqual(check, { ok: true, problems: [] });
  });
});

test('toute altération du fichier est détectée', async () => {
  await withDb(async (db, dataDir) => {
    const { directory, manifest } = await createBackup(db, dataDir);
    const target = join(directory, manifest.file);
    const original = readFileSync(target);
    // Modification d'un octet au milieu du fichier.
    const altered = Buffer.from(original);
    altered[Math.floor(altered.length / 2)] ^= 0xff;
    writeFileSync(target, altered);
    const check = verifyBackup(directory);
    assert.equal(check.ok, false);
    assert.ok(check.problems.some((p) => p.includes('SHA-256')));
  });
});

test('un manifeste absent est signalé', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-empty-'));
  try {
    const check = verifyBackup(dir);
    assert.equal(check.ok, false);
    assert.match(check.problems[0], /manifeste/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la sauvegarde ne quitte jamais le dossier de données', async () => {
  await withDb(async (db, dataDir) => {
    const { directory } = await createBackup(db, dataDir);
    assert.ok(directory.startsWith(dataDir));
    assert.ok(statSync(join(directory, 'manifest.json')).size > 0);
  });
});
