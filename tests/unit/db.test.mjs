/** Base locale : migrations idempotentes, contraintes, transactions, audit immuable. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDatabase } from '../../server/db/sqlite.ts';
import { id } from '../../server/db/contract.ts';
import { appliedMigrations, migrate } from '../../server/migrations.ts';
import { getSettings, listThemeTokens, updateSettings } from '../../server/repositories/settings.ts';
import { auditStatement, writeAudit, listAudit } from '../../server/repositories/audit.ts';

test('les migrations s’appliquent une seule fois', async () => {
  const db = await openMemoryDatabase();
  const first = await appliedMigrations(db);
  assert.deepEqual(first, ['001_socle', '002_media', '003_acces', '004_audit_index', '005_totp_lockout']);
  // Réexécuter migrate ne réapplique rien et ne lève pas d'erreur.
  assert.deepEqual(await migrate(db), []);
  await db.close();
});

test('les identifiants de thème correspondent exactement au design actuel', async () => {
  const db = await openMemoryDatabase();
  const tokens = Object.fromEntries((await listThemeTokens(db)).map((t) => [t.key, t.value]));
  assert.equal(tokens.gold, '#C6A15B');
  assert.equal(tokens.ink, '#1C1611');
  assert.equal(tokens.cream, '#FBF7F0');
  assert.equal(tokens.burgundy, '#2A0E14');
  assert.equal(Object.keys(tokens).length, 10);
  await db.close();
});

test('les réglages démarrent vides et sans données inventées', async () => {
  const db = await openMemoryDatabase();
  const settings = await getSettings(db);
  assert.equal(settings.shop_name, 'La Dolce Maison');
  assert.equal(settings.tagline, null);
  assert.equal(settings.contact_email, null);
  assert.equal(settings.address_en, null);
  assert.equal(settings.currency_code, 'USD');
  assert.equal(settings.orders_enabled, 0);
  await db.close();
});

test('le contrôle de version empêche l’écrasement concurrent', async () => {
  const db = await openMemoryDatabase();
  const current = await getSettings(db);
  const updated = await updateSettings(db, { tagline: 'Nouveau' }, { expectedVersion: current.version, actorId: 'test' });
  assert.equal(updated.tagline, 'Nouveau');
  assert.equal(updated.version, current.version + 1);
  await assert.rejects(async () => await updateSettings(db, { tagline: 'Concurrent' }, { expectedVersion: current.version, actorId: 'test' }),
    /version_conflict/,
  );
  assert.equal((await getSettings(db)).tagline, 'Nouveau');
  await db.close();
});

test('la liste blanche des réglages ignore les champs inconnus', async () => {
  const db = await openMemoryDatabase();
  const current = await getSettings(db);
  const updated = await updateSettings(db, { tagline: 'x', contact_email: 'a@b.co', admin_users: 'hack' }, {
    expectedVersion: current.version,
    actorId: 'test',
  });
  assert.equal(updated.contact_email, 'a@b.co');
  assert.equal('admin_users' in updated, false);
  await db.close();
});

test('le journal d’audit est en écriture seule', async () => {
  const db = await openMemoryDatabase();
  await writeAudit(db, { action: 'test', entityType: 'settings', summary: 'ok' });
  assert.equal((await listAudit(db, { limit: 10 })).length, 1);
  await assert.rejects(async () => await db.run('UPDATE audit_events SET summary = ?', ['modifié']), /écriture seule/);
  await assert.rejects(async () => await db.run('DELETE FROM audit_events'), /écriture seule/);
  await db.close();
});

test('l’audit masque mot de passe, jeton et secret', async () => {
  const db = await openMemoryDatabase();
  await writeAudit(db, {
    action: 'test',
    entityType: 'x',
    summary: 'test',
    after: { passwordHash: 'h', token: 't', normal: 'visible' },
  });
  const row = await db.get('SELECT after_json FROM audit_events ORDER BY id DESC LIMIT 1');
  const after = JSON.parse(row.after_json);
  assert.equal(after.passwordHash, '[masqué]');
  assert.equal(after.token, '[masqué]');
  assert.equal(after.normal, 'visible');
  await db.close();
});

test('les contraintes refusent une devise inconnue et une échelle hors bornes', async () => {
  const db = await openMemoryDatabase();
  await assert.rejects(async () => await db.run(`UPDATE settings SET locale_default = 'fr' WHERE id = 1`), /CHECK/);
  await assert.rejects(async () => await db.run(`UPDATE settings SET currency_scale = 9 WHERE id = 1`), /CHECK/);
  await db.close();
});

test('un lot annulé ne laisse aucune trace', async () => {
  const db = await openMemoryDatabase();
  const before = (await listAudit(db, { limit: 10 })).length;
  // Une instruction invalide annule le lot entier : aucune trace partielle.
  await assert.rejects(async () =>
    await db.batch([
      auditStatement({ action: 'test', entityType: 'x', summary: 'ne doit pas rester' }),
      { sql: 'INSERT INTO table_inexistante (x) VALUES (1)' },
    ]),
  );
  assert.equal((await listAudit(db, { limit: 10 })).length, before);
  await db.close();
});

test('les identifiants SQL dangereux sont refusés', async () => {
  await assert.rejects(async () => id('settings; DROP TABLE settings'), /refusé/);
  assert.equal(id('audit_events'), '"audit_events"');
});
