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
import { openDatabase } from '../../server/db.ts';
import { startTestApp, TEST_SECRET } from '../helpers/app.mjs';

test('une transaction imbriquée rejoint la transaction extérieure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-tx-'));
  const db = openDatabase(join(dir, 'test.db'));
  try {
    db.exec('CREATE TABLE t (n INTEGER)');
    db.transaction(() => {
      db.run('INSERT INTO t (n) VALUES (1)');
      db.transaction(() => {
        db.run('INSERT INTO t (n) VALUES (2)');
      });
      db.run('INSERT INTO t (n) VALUES (3)');
    });
    assert.equal(db.get('SELECT count(*) AS c FROM t').c, 3);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('une erreur dans une transaction imbriquée annule tout', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-tx-'));
  const db = openDatabase(join(dir, 'test.db'));
  try {
    db.exec('CREATE TABLE t (n INTEGER)');
    assert.throws(() =>
      db.transaction(() => {
        db.run('INSERT INTO t (n) VALUES (1)');
        db.transaction(() => {
          db.run('INSERT INTO t (n) VALUES (2)');
          throw new Error('échec volontaire');
        });
      }),
    );
    assert.equal(db.get('SELECT count(*) AS c FROM t').c, 0, 'la transaction extérieure doit être annulée');
  } finally {
    db.close();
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

test('les commandes d’administration échouent proprement hors terminal', () => {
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

test('aucun compte ni secret n’est créé par un lancement CLI avorté', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ldm-cli-'));
  try {
    runCli('migrate.ts', dir);
    runCli('admin-create.ts', dir);
    const db = openDatabase(join(dir, 'shop.db'));
    try {
      assert.equal(db.get('SELECT count(*) AS c FROM admin_users').c, 0);
      assert.equal(db.get('SELECT count(*) AS c FROM admin_totp').c, 0);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
