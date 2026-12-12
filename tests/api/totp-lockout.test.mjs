/**
 * Règles du second facteur par HTTP réel (revue du bloc 2, corrections 1 à 3).
 *
 * Décision B1 : les tentatives 1 à 4 laissent la session en attente utilisable ;
 * la cinquième erreur verrouille le compte ET révoque cette session. Le compteur
 * est dédié au TOTP et ne touche pas au compteur mot de passe.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshOwner, makeClient, PASSWORD } from '../helpers/auth.mjs';
import { currentCode } from '../../server/auth/totp.ts';
import { SESSION_RULES } from '../../server/auth/sessions.ts';

/** Code à 6 chiffres qui n'est pas celui attendu. */
function wrongCode(secret) {
  const good = currentCode(secret);
  return good === '000000' ? '111111' : '000000';
}

test('quatre codes erronés laissent réessayer, le cinquième verrouille', async () => {
  const { app, email, secret, admin } = await freshOwner();
  try {
    const client = makeClient(app.base);
    const login = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(login.status, 201);

    // Tentatives 1 à 4 : refusées, session en attente conservée.
    for (const remaining of [4, 3, 2, 1]) {
      const attempt = await client.request('/api/auth/totp', { method: 'POST', body: { code: wrongCode(secret) } });
      assert.equal(attempt.status, 401, `tentative refusée ${JSON.stringify(attempt.json)}`);
      assert.equal(attempt.json.error, 'totp_invalid');
      assert.equal(attempt.json.attemptsRemaining, remaining, 'le nombre de tentatives restantes doit être exact');
      assert.notEqual(client.csrf(), '', 'la session en attente doit survivre aux erreurs 1 à 4');
    }

    // Cinquième erreur : verrouillage + révocation de la session en attente.
    const fifth = await client.request('/api/auth/totp', { method: 'POST', body: { code: wrongCode(secret) } });
    assert.equal(fifth.status, 429, JSON.stringify(fifth.json));
    assert.equal(fifth.json.error, 'locked');
    assert.equal(client.csrf(), '', 'la session en attente doit être révoquée au verrouillage');

    const row = await app.app.db.get(`SELECT failed_totp, failed_password, locked_until FROM admin_users WHERE id = ?`, [admin.id]);
    assert.equal(row.failed_totp, 5, 'le compteur TOTP dédié atteint 5');
    assert.equal(row.failed_password, 0, 'le compteur mot de passe ne doit pas être touché');
    assert.ok(Date.parse(row.locked_until) > Date.now(), 'le verrouillage doit être posé');

    // Compte verrouillé : même le bon mot de passe est refusé.
    const retry = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(retry.status, 429);
  } finally {
    await app.close();
  }
});

test('la cinquième tentative avec le bon code réussit encore', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    for (let i = 0; i < 4; i += 1) {
      const attempt = await client.request('/api/auth/totp', { method: 'POST', body: { code: wrongCode(secret) } });
      assert.equal(attempt.status, 401);
    }
    // Quatre échecs consommés, la cinquième tentative est encore permise.
    const success = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(success.status, 201, JSON.stringify(success.json));
    assert.equal(success.json.step, 'active');

    const row = await app.app.db.get(`SELECT failed_totp FROM admin_users WHERE email = ?`, [email]);
    assert.equal(row.failed_totp, 0, 'une connexion réussie remet le compteur TOTP à zéro');
  } finally {
    await app.close();
  }
});

test('une session en attente a une fenêtre courte, distincte d’une session active', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });

    const pending = await app.app.db.get(`SELECT expires_at, idle_expires_at, created_at FROM sessions ORDER BY created_at DESC LIMIT 1`);
    const absolute = Date.parse(pending.expires_at) - Date.parse(pending.created_at);
    const idle = Date.parse(pending.idle_expires_at) - Date.parse(pending.created_at);
    assert.equal(absolute, SESSION_RULES.pendingAbsoluteMs, 'expiration absolue courte pour une session en attente');
    assert.equal(idle, SESSION_RULES.pendingIdleMs, 'inactivité courte pour une session en attente');
    assert.ok(absolute < SESSION_RULES.absoluteMs, 'strictement plus court qu’une session authentifiée');
  } finally {
    await app.close();
  }
});

test('une session en attente expirée ne peut plus valider de code', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    // Simule l'écoulement du temps sur la seule inactivité.
    await app.app.db.run(`UPDATE sessions SET idle_expires_at = ? WHERE state = 'pending_totp'`, [
      new Date(Date.now() - 1000).toISOString(),
    ]);
    const res = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(res.status, 401);
    assert.equal(res.json.error, 'totp_session_invalid');
  } finally {
    await app.close();
  }
});

test('une session révoquée pendant la saisie ne produit jamais un succès', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    // Révocation concurrente (déconnexion depuis un autre onglet, purge...).
    await app.app.db.run(`UPDATE sessions SET revoked_at = ? WHERE state = 'pending_totp'`, [new Date().toISOString()]);

    const res = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(res.status, 401, 'une session révoquée ne doit pas donner une connexion réussie');
    assert.notEqual(res.json.step, 'active');
    assert.equal(client.csrf(), '');

    const active = await app.app.db.get(`SELECT count(*) AS c FROM sessions WHERE state = 'active'`);
    assert.equal(active.c, 0, 'aucune session ne doit avoir été promue');
  } finally {
    await app.close();
  }
});

test('la session en attente est promue avec les durées d’une session active', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    const res = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(res.status, 201);

    const row = await app.app.db.get(`SELECT state, created_at, expires_at, idle_expires_at FROM sessions`);
    assert.equal(row.state, 'active');
    const absolute = Date.parse(row.expires_at) - Date.parse(row.created_at);
    assert.ok(absolute > SESSION_RULES.pendingAbsoluteMs, 'la promotion rend les durées normales');
    assert.ok(absolute <= SESSION_RULES.absoluteMs + 1000);
  } finally {
    await app.close();
  }
});

test('un code de secours ne contourne pas la désactivation du compte', async () => {
  const { app, email, admin } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    // Codes de secours réels (format 5-5), puis compte désactivé.
    const { replaceRecoveryCodes } = await import('../../server/repositories/admin.ts');
    const { generateRecoveryCodes } = await import('../../server/auth/totp.ts');
    const codes = generateRecoveryCodes(2);
    await replaceRecoveryCodes(app.app.db, admin.id, codes);
    await app.app.db.run(`UPDATE admin_users SET is_active = 0 WHERE id = ?`, [admin.id]);

    const res = await client.request('/api/auth/recovery', { method: 'POST', body: { email, code: codes[0] } });
    assert.equal(res.status, 401);
    assert.equal(res.json.error, 'invalid_credentials');

    const active = await app.app.db.get(`SELECT count(*) AS c FROM sessions WHERE state = 'active'`);
    assert.equal(active.c, 0);
  } finally {
    await app.close();
  }
});
