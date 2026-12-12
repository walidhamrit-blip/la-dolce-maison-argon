/**
 * Changement de mot de passe par HTTP (revue du bloc 2, correction 5)
 * et traçabilité de la création d'administrateur (correction 7).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshOwner, makeClient, PASSWORD, signIn } from '../helpers/auth.mjs';

const NEW_PASSWORD = 'MotDePasse-Encore-Plus-Solide-2027';

test('changer le mot de passe révoque les autres sessions, pas la sienne', async () => {
  const { app, email, secret, admin } = await freshOwner();
  try {
    const first = makeClient(app.base);
    const second = makeClient(app.base);
    await signIn(first, email, secret);

    // Le code TOTP est à usage unique : pour simuler une seconde connexion
    // réelle, on recule le pas de temps mémorisé (comme si 30 s s'étaient
    // écoulées). L'anti-rejeu reste donc actif pendant ce test.
    await app.app.db.run(`UPDATE admin_totp SET last_step = last_step - 1 WHERE admin_id = ?`, [admin.id]);
    await signIn(second, email, secret);

    // Les deux sessions sont actives avant le changement.
    assert.equal((await first.request('/api/admin/account')).status, 200);
    assert.equal((await second.request('/api/admin/account')).status, 200);

    const changed = await first.request('/api/auth/password', {
      method: 'POST',
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
    });
    assert.equal(changed.status, 201, JSON.stringify(changed.json));
    assert.equal(changed.json.revokedSessions, 1, 'seule l’autre session doit être révoquée');

    // La session qui a changé le mot de passe survit, l'autre tombe.
    assert.equal((await first.request('/api/admin/account')).status, 200);
    const dead = await second.request('/api/admin/account');
    assert.equal(dead.status, 401, 'l’autre session doit être révoquée immédiatement');

    // Ancien mot de passe inutilisable, nouveau opérationnel.
    const oldLogin = await makeClient(app.base).request('/api/auth/login', {
      method: 'POST',
      body: { email, password: PASSWORD },
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await makeClient(app.base).request('/api/auth/login', {
      method: 'POST',
      body: { email, password: NEW_PASSWORD },
    });
    assert.equal(newLogin.status, 201, JSON.stringify(newLogin.json));

    const row = await app.app.db.get(`SELECT failed_password, failed_totp, locked_until FROM admin_users WHERE id = ?`, [admin.id]);
    assert.equal(row.failed_password, 0, 'les compteurs repartent de zéro');
    assert.equal(row.failed_totp, 0);
    assert.equal(row.locked_until, null);
  } finally {
    await app.close();
  }
});

test('la création d’un administrateur laisse une trace d’audit atomique', async () => {
  // `freshOwner` passe par `createAdmin` : la trace doit donc exister.
  const { app, admin } = await freshOwner();
  try {
    const rows = await app.app.db.query(
      `SELECT action, entity_type, entity_id, actor_label FROM audit_events WHERE action = 'admin.created'`,
    );
    assert.equal(rows.length, 1, 'exactement une trace pour une création');
    assert.equal(rows[0].entity_type, 'admin_user');
    assert.equal(rows[0].entity_id, admin.id);
    assert.equal(rows[0].actor_label, 'system');
  } finally {
    await app.close();
  }
});

test('une création d’administrateur qui échoue ne laisse ni compte ni trace', async () => {
  const { app } = await freshOwner();
  try {
    const { createAdmin } = await import('../../server/repositories/admin.ts');
    const before = await app.app.db.get(`SELECT count(*) AS c FROM admin_users`);
    // Rôle inexistant : la contrainte de clé étrangère annule le lot entier.
    await assert.rejects(
      async () =>
        createAdmin(app.app.db, {
          email: 'impossible@exemple.ly',
          displayName: 'Impossible',
          passwordHash: 'scrypt$faux$faux',
        }, ['role-inexistant']),
    );
    const after = await app.app.db.get(`SELECT count(*) AS c FROM admin_users`);
    assert.equal(after.c, before.c, 'aucun compte partiel');
    const traces = await app.app.db.get(`SELECT count(*) AS c FROM audit_events WHERE action = 'admin.created'`);
    assert.equal(traces.c, 1, 'la trace de la création réussie reste la seule');
  } finally {
    await app.close();
  }
});
