/** Migrations D1 : application, re-execution, contraintes, index, triggers. */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMigrations, count, listMigrationFiles, openLocalDb } from './helpers.mjs';

let env;
let db;

before(async () => {
  env = await openLocalDb('ldm-b3-migrations-');
  db = env.db;
});

after(async () => {
  await env?.dispose();
});

const UUID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UUID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

async function objects(type) {
  const { results } = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'")
    .bind(type)
    .all();
  return (results ?? []).map((r) => r.name);
}

describe('application des migrations', () => {
  test('les migrations sont decouvertes dans l ordre', () => {
    assert.deepEqual(listMigrationFiles(), [
      '001_socle.sql',
      '002_media.sql',
      '003_acces.sql',
      '004_audit_index.sql',
      '005_totp_lockout.sql',
    ]);
  });

  test('la premiere application execute tous les fichiers', async () => {
    const executed = await applyMigrations(db);
    assert.deepEqual(executed, [
      '001_socle.sql',
      '002_media.sql',
      '003_acces.sql',
      '004_audit_index.sql',
      '005_totp_lockout.sql',
    ]);
  });

  test('la re-execution n applique plus rien (idempotence par journal)', async () => {
    const again = await applyMigrations(db);
    assert.deepEqual(again, []);
    const rows = await db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first();
    // Une ligne de journal par fichier de migration applique.
    assert.equal(rows.n, listMigrationFiles().length);
  });

  test('rejouer un fichier sans journal echoue : le suivi est indispensable', async () => {
    await assert.rejects(() => db.exec('CREATE TABLE settings (id INTEGER);'), /already exists/i);
  });
});

describe('objets crees', () => {
  test('tables attendues', async () => {
    const tables = await objects('table');
    for (const t of [
      'settings', 'theme_tokens', 'audit_events', 'media',
      'admin_users', 'admin_totp', 'admin_recovery_codes', 'sessions',
      'login_attempts', 'roles', 'permissions', 'role_permissions', 'admin_user_roles',
    ]) {
      assert.ok(tables.includes(t), `table manquante : ${t}`);
    }
  });

  test('index attendus', async () => {
    const indexes = await objects('index');
    for (const i of [
      'idx_recovery_admin', 'idx_sessions_admin', 'idx_sessions_hash',
      'idx_attempts_email', 'idx_attempts_ip',
      'idx_audit_occurred', 'idx_audit_entity', 'idx_audit_actor', 'idx_audit_action',
    ]) {
      assert.ok(indexes.includes(i), `index manquant : ${i}`);
    }
  });

  test('triggers attendus', async () => {
    const triggers = await objects('trigger');
    assert.ok(triggers.includes('audit_events_no_update'));
    assert.ok(triggers.includes('audit_events_no_delete'));
  });
});

describe('donnees initiales', () => {
  test('une seule ligne de reglages, valeurs par defaut neutres', async () => {
    assert.equal(await count(db, 'settings'), 1);
    const row = await db.prepare('SELECT shop_name, currency_code, orders_enabled, version FROM settings').first();
    assert.equal(row.shop_name, 'La Dolce Maison');
    assert.equal(row.orders_enabled, 0);
    assert.equal(row.version, 1);
  });

  test('10 jetons de theme', async () => {
    assert.equal(await count(db, 'theme_tokens'), 10);
  });

  test('4 roles, 13 permissions, proprietaire complet', async () => {
    assert.equal(await count(db, 'roles'), 4);
    assert.equal(await count(db, 'permissions'), 13);
    const owner = await db
      .prepare("SELECT COUNT(*) AS n FROM role_permissions WHERE role_key = 'owner'")
      .first();
    assert.equal(owner.n, 13);
  });
});

describe('contraintes', () => {
  test('settings refuse une seconde ligne (id = 1 impose)', async () => {
    await assert.rejects(() => db.prepare('INSERT INTO settings (id) VALUES (2)').run(), /CHECK|constraint/i);
  });

  test('e-mail administrateur unique sans tenir compte de la casse', async () => {
    await db
      .prepare('INSERT INTO admin_users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)')
      .bind(UUID_A, 'Admin@Ldm.test', 'Test A', 'empreinte-fictive')
      .run();
    await assert.rejects(
      () =>
        db
          .prepare('INSERT INTO admin_users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)')
          .bind(UUID_B, 'admin@LDM.TEST', 'Test B', 'empreinte-fictive')
          .run(),
      /UNIQUE|constraint/i
    );
  });

  test('etat de session limite a pending_totp / active', async () => {
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO sessions (id, token_hash, admin_id, state, expires_at, idle_expires_at)
             VALUES ('s1', 'h1', ?, 'bogus', '2030-01-01T00:00:00Z', '2030-01-01T00:00:00Z')`
          )
          .bind(UUID_A)
          .run(),
      /CHECK|constraint/i
    );
  });

  test('cle etrangere active d office et cascade a la suppression', async () => {
    const fk = await db.prepare('PRAGMA foreign_keys').first();
    assert.equal(Object.values(fk)[0], 1, 'D1 doit avoir les FK actives sans PRAGMA');

    await db
      .prepare('INSERT INTO admin_totp (admin_id, secret_cipher, secret_iv, secret_tag) VALUES (?, ?, ?, ?)')
      .bind(UUID_A, 'c', 'i', 't')
      .run();
    await db.prepare('DELETE FROM admin_users WHERE id = ?').bind(UUID_A).run();
    const left = await db
      .prepare('SELECT COUNT(*) AS n FROM admin_totp WHERE admin_id = ?')
      .bind(UUID_A)
      .first();
    assert.equal(left.n, 0);
  });

  test('media refuse un fichier de taille nulle', async () => {
    await assert.rejects(
      () =>
        db
          .prepare('INSERT INTO media (id, original_name, storage_key, mime, bytes, sha256) VALUES (?, ?, ?, ?, ?, ?)')
          .bind('m1', 'a.jpg', 'k1', 'image/jpeg', 0, 'x')
          .run(),
      /CHECK|constraint/i
    );
  });
});

describe('journal d audit', () => {
  test('horodatage ISO 8601 par defaut', async () => {
    await db
      .prepare("INSERT INTO audit_events (action, entity_type, summary) VALUES ('migration.test', 'test', 'B3.1')")
      .run();
    const row = await db
      .prepare("SELECT occurred_at FROM audit_events WHERE action = 'migration.test'")
      .first();
    assert.match(row.occurred_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  test('mise a jour et suppression refusees', async () => {
    await assert.rejects(
      () => db.prepare("UPDATE audit_events SET summary = 'x' WHERE action = 'migration.test'").run(),
      /criture seule/
    );
    await assert.rejects(
      () => db.prepare("DELETE FROM audit_events WHERE action = 'migration.test'").run(),
      /criture seule/
    );
  });

  test('l index de consultation est reellement utilise', async () => {
    const { results } = await db
      .prepare('EXPLAIN QUERY PLAN SELECT * FROM audit_events ORDER BY occurred_at DESC, id DESC')
      .all();
    const plan = JSON.stringify(results);
    assert.match(plan, /idx_audit_occurred/);
  });
});
