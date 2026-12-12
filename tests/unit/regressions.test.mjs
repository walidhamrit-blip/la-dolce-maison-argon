/**
 * Non-régression des défauts corrigés pendant la Phase 2 :
 *  - transactions imbriquées qui faisaient échouer toute confirmation TOTP ;
 *  - détails d'erreur perdus (délai de verrouillage) ;
 *  - requête POST sans corps refusée en 415 ;
 *  - commandes CLI interactives qui réussissaient sans rien faire hors terminal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteDb } from '../../server/db/sqlite.ts';
import { startTestApp, TEST_SECRET } from '../helpers/app.mjs';

test('un lot de plusieurs écritures est appliqué en une fois', async () => {
  // Ancien défaut : les transactions imbriquées faisaient échouer la
  // confirmation TOTP. Le contrat ne propose plus de transaction par callback :
  // un lot est une liste plate d'instructions, donc l'imbrication est
  // impossible par construction.
  const dir = mkdtempSync(join(tmpdir(), 'ldm-tx-'));
  const db = openSqliteDb(join(dir, 'test.db'));
  try {
    await db.run('CREATE TABLE t (n INTEGER)');
    assert.equal(db.transaction, undefined, 'aucune transaction par callback ne doit subsister');
    await db.batch([
      { sql: 'INSERT INTO t (n) VALUES (?)', params: [1] },
      { sql: 'INSERT INTO t (n) VALUES (?)', params: [2] },
      { sql: 'INSERT INTO t (n) VALUES (?)', params: [3] },
    ]);
    assert.equal((await db.get('SELECT count(*) AS c FROM t')).c, 3);
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('une erreur dans un lot annule toutes ses écritures', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-tx-'));
  const db = openSqliteDb(join(dir, 'test.db'));
  try {
    await db.run('CREATE TABLE t (n INTEGER)');
    await assert.rejects(async () =>
      await db.batch([
        { sql: 'INSERT INTO t (n) VALUES (?)', params: [1] },
        { sql: 'INSERT INTO t (n) VALUES (?)', params: [2] },
        { sql: 'INSERT INTO table_inexistante (n) VALUES (?)', params: [3] },
      ]),
    );
    assert.equal((await db.get('SELECT count(*) AS c FROM t')).c, 0, 'le lot doit être annulé intégralement');
  } finally {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('le délai de verrouillage est renvoyé dans le corps et en en-tête', async () => {
  const app = await startTestApp();
  try {
    const body = { email: 'personne@exemple.ly', password: 'MotDePasse-Quelconque-1' };
    let last;
    for (let i = 0; i < 21; i++) {
      last = await app.request('/api/auth/login', { method: 'POST', body });
    }
    assert.equal(last.status, 429);
    assert.ok(last.json.retryAfterSeconds > 0, 'le corps doit exposer retryAfterSeconds');
    assert.ok(Number(last.headers.get('retry-after')) > 0, 'l’en-tête Retry-After doit être présent');
  } finally {
    await app.close();
  }
});

test('une requête POST sans corps n’exige pas d’en-tête JSON', async () => {
  const app = await startTestApp();
  try {
    const response = await fetch(`${app.base}/api/auth/logout`, {
      method: 'POST',
      headers: { origin: 'http://localhost:5173' },
    });
    assert.notEqual(response.status, 415);
    // Anonyme : refusé en 401, mais la route est bien atteinte.
    assert.equal(response.status, 401);
  } finally {
    await app.close();
  }
});

test('une requête POST avec corps non JSON reste refusée en 415', async () => {
  const app = await startTestApp();
  try {
    const response = await fetch(`${app.base}/api/auth/login`, {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'text/plain' },
      body: 'bonjour',
    });
    assert.equal(response.status, 415);
  } finally {
    await app.close();
  }
});

/** Lance une commande CLI dans un répertoire de données neuf, sans terminal. */
function runCli(script, dataDir) {
  return spawnSync(process.execPath, [`server/cli/${script}`], {
    cwd: process.cwd(),
    env: { ...process.env, APP_SECRET: TEST_SECRET, DATA_DIR: dataDir, NODE_ENV: 'test' },
    input: '',
    encoding: 'utf8',
    timeout: 30000,
  });
}

test('les commandes d’administration échouent proprement hors terminal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-cli-'));
  try {
    const migrate = runCli('migrate.ts', dir);
    assert.equal(migrate.status, 0, migrate.stderr);

    for (const script of ['admin-create.ts', 'admin-enroll-totp.ts', 'admin-reset-password.ts', 'admin-reset-totp.ts']) {
      const result = runCli(script, dir);
      assert.equal(result.status, 1, `${script} doit échouer sans terminal`);
      assert.match(result.stderr, /pas interactif/, script);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('aucun compte ni secret n’est créé par un lancement CLI avorté', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-cli-'));
  try {
    runCli('migrate.ts', dir);
    runCli('admin-create.ts', dir);
    const db = openSqliteDb(join(dir, 'shop.db'));
    try {
      assert.equal((await db.get('SELECT count(*) AS c FROM admin_users')).c, 0);
      assert.equal((await db.get('SELECT count(*) AS c FROM admin_totp')).c, 0);
    } finally {
      await db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
