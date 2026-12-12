/** Base locale : migrations idempotentes, contraintes, transactions, audit immuable. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDatabase, id } from '../../server/db.ts';
import { appliedMigrations, migrate } from '../../server/migrations.ts';
import { getSettings, listThemeTokens, updateSettings } from '../../server/repositories/settings.ts';
import { writeAudit, listAudit } from '../../server/repositories/audit.ts';

test('les migrations s’appliquent une seule fois', () => {
  const db = openMemoryDatabase();
  const first = appliedMigrations(db);
  assert.deepEqual(first, ['001_socle', '002_media', '003_acces', '004_audit_index']);
  // Réexécuter migrate ne réapplique rien et ne lève pas d'erreur.
  assert.deepEqual(migrate(db), []);
  db.close();
});

test('les identifiants de thème correspondent exactement au design actuel', () => {
  const db = openMemoryDatabase();
  const tokens = Object.fromEntries(listThemeTokens(db).map((t) => [t.key, t.value]));
  assert.equal(tokens.gold, '#C6A15B');
  assert.equal(tokens.ink, '#1C1611');
  assert.equal(tokens.cream, '#FBF7F0');
  assert.equal(tokens.burgundy, '#2A0E14');
  assert.equal(Object.keys(tokens).length, 10);
  db.close();
});

test('les réglages démarrent vides et sans données inventées', () => {
  const db = openMemoryDatabase();
  const settings = getSettings(db);
  assert.equal(settings.shop_name, 'La Dolce Maison');
  assert.equal(settings.tagline, null);
  assert.equal(settings.contact_email, null);
  assert.equal(settings.address_en, null);
  assert.equal(settings.currency_code, 'USD');
  assert.equal(settings.orders_enabled, 0);
  db.close();
});

test('le contrôle de version empêche l’écrasement concurrent', () => {
  const db = openMemoryDatabase();
  const current = getSettings(db);
  const updated = updateSettings(db, { tagline: 'Nouveau' }, { expectedVersion: current.version, actorId: 'test' });
  assert.equal(updated.tagline, 'Nouveau');
  assert.equal(updated.version, current.version + 1);
  assert.throws(
    () => updateSettings(db, { tagline: 'Concurrent' }, { expectedVersion: current.version, actorId: 'test' }),
    /version_conflict/,
  );
  assert.equal(getSettings(db).tagline, 'Nouveau');
  db.close();
});

test('la liste blanche des réglages ignore les champs inconnus', () => {
  const db = openMemoryDatabase();
  const current = getSettings(db);
  const updated = updateSettings(db, { tagline: 'x', contact_email: 'a@b.co', admin_users: 'hack' }, {
    expectedVersion: current.version,
    actorId: 'test',
  });
  assert.equal(updated.contact_email, 'a@b.co');
  assert.equal('admin_users' in updated, false);
  db.close();
});

test('le journal d’audit est en écriture seule', () => {
  const db = openMemoryDatabase();
  writeAudit(db, { action: 'test', entityType: 'settings', summary: 'ok' });
  assert.equal(listAudit(db, { limit: 10 }).length, 1);
  assert.throws(() => db.run('UPDATE audit_events SET summary = ?', ['modifié']), /écriture seule/);
  assert.throws(() => db.run('DELETE FROM audit_events'), /écriture seule/);
  db.close();
});

test('l’audit masque mot de passe, jeton et secret', () => {
  const db = openMemoryDatabase();
  writeAudit(db, {
    action: 'test',
    entityType: 'x',
    summary: 'test',
    after: { passwordHash: 'h', token: 't', normal: 'visible' },
  });
  const row = db.get('SELECT after_json FROM audit_events ORDER BY id DESC LIMIT 1');
  const after = JSON.parse(row.after_json);
  assert.equal(after.passwordHash, '[masqué]');
  assert.equal(after.token, '[masqué]');
  assert.equal(after.normal, 'visible');
  db.close();
});

test('les contraintes refusent une devise inconnue et une échelle hors bornes', () => {
  const db = openMemoryDatabase();
  assert.throws(() => db.run(`UPDATE settings SET locale_default = 'fr' WHERE id = 1`), /CHECK/);
  assert.throws(() => db.run(`UPDATE settings SET currency_scale = 9 WHERE id = 1`), /CHECK/);
  db.close();
});

test('une transaction annulée ne laisse aucune trace', () => {
  const db = openMemoryDatabase();
  const before = listAudit(db, { limit: 10 }).length;
  assert.throws(() =>
    db.transaction(() => {
      writeAudit(db, { action: 'test', entityType: 'x', summary: 'ne doit pas rester' });
      throw new Error('échec volontaire');
    }),
  );
  assert.equal(listAudit(db, { limit: 10 }).length, before);
  db.close();
});

test('les identifiants SQL dangereux sont refusés', () => {
  assert.throws(() => id('settings; DROP TABLE settings'), /refusé/);
  assert.equal(id('audit_events'), '"audit_events"');
});
