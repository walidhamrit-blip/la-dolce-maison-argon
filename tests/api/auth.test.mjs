/**
 * Flux d'authentification complet, par HTTP réel :
 * mot de passe → session en attente → TOTP → session active → déconnexion.
 * Vérifie aussi le verrouillage, le rejeu et l'absence de fuite d'information.
 *
 * Chaque test dispose de sa propre application et de son propre compte : le
 * second facteur est à usage unique, un compte partagé fausserait le rejeu.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.mjs';
import { currentCode } from '../../server/auth/totp.ts';

export { ORIGIN, PASSWORD, freshOwner, makeClient, signIn } from '../helpers/auth.mjs';
import { ORIGIN, PASSWORD, freshOwner, makeClient, signIn } from '../helpers/auth.mjs';

test('l’état public ne révèle aucune donnée personnelle', async () => {
  const { app, email } = await freshOwner();
  try {
    const res = await app.request('/api/auth/status');
    assert.equal(res.status, 200);
    assert.equal(res.json.setupRequired, false);
    assert.equal(JSON.stringify(res.json).includes(email), false);
    assert.equal(res.json.lockout.maxFailures, 5);
    assert.equal(res.json.session.absoluteHours, 8);
  } finally {
    await app.close();
  }
});

test('un mauvais mot de passe renvoie un message uniforme et aucun cookie', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    const res = await client.request('/api/auth/login', { method: 'POST', body: { email, password: 'mauvais-mot-de-passe' } });
    assert.equal(res.status, 401);
    assert.equal(res.json.message, 'E-mail ou mot de passe incorrect.');
    assert.equal(client.csrf(), '', 'aucun cookie ne doit être posé');
  } finally {
    await app.close();
  }
});

test('un compte inexistant donne exactement le même message', async () => {
  const { app } = await freshOwner();
  try {
    const client = makeClient(app.base);
    const res = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'inconnu@exemple.ly', password: 'peu-importe-le-mot-de-passe' },
    });
    assert.equal(res.status, 401);
    assert.equal(res.json.message, 'E-mail ou mot de passe incorrect.');
  } finally {
    await app.close();
  }
});

test('le mot de passe seul n’ouvre aucun accès', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    const login = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(login.status, 201);
    assert.equal(login.json.step, 'totp_required');

    for (const path of ['/api/admin/dashboard', '/api/admin/audit', '/api/admin/security/sessions', '/api/auth/session']) {
      const res = await client.request(path);
      assert.equal(res.status, 401, path);
    }
  } finally {
    await app.close();
  }
});

test('un code TOTP erroné annule la session en attente', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    const res = await client.request('/api/auth/totp', { method: 'POST', body: { code: '000000' } });
    assert.equal(res.status, 401);
    assert.equal(res.json.error, 'totp_invalid');
    const after = await client.request('/api/auth/session');
    assert.equal(after.status, 401);
  } finally {
    await app.close();
  }
});

test('le parcours complet mot de passe + TOTP ouvre une session active', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await signIn(client, email, secret);

    const session = await client.request('/api/auth/session');
    assert.equal(session.status, 200);
    assert.equal(session.json.admin.email, email);
    assert.ok(session.json.permissions.includes('audit.read'));
    assert.equal(session.json.session.absoluteHours, 8);
    assert.equal(session.json.session.idleMinutes, 30);

    const dashboard = await client.request('/api/admin/dashboard');
    assert.equal(dashboard.status, 200);
    assert.equal(dashboard.json.totp, 'enrolled');
    assert.equal(dashboard.json.system.ordersEnabled, false);
  } finally {
    await app.close();
  }
});

test('le même code TOTP ne peut pas être rejoué', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const first = makeClient(app.base);
    await signIn(first, email, secret);

    const second = makeClient(app.base);
    const login = await second.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(login.status, 201);
    const code = currentCode(secret);
    const replay = await second.request('/api/auth/totp', { method: 'POST', body: { code } });
    assert.equal(replay.status, 401, 'un code déjà consommé doit être refusé');
    assert.equal(replay.json.error, 'totp_invalid');
  } finally {
    await app.close();
  }
});

test('une écriture sans jeton anti-CSRF est refusée', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await signIn(client, email, secret);

    // Requête authentifiée mais forgée : aucun en-tête anti-CSRF.
    const forged = await client.request('/api/admin/security/recovery-codes', { method: 'POST', body: {}, withCsrf: false });
    assert.equal(forged.status, 403);
    assert.equal(forged.json.error, 'csrf_invalid');

    // Origine extérieure refusée en amont.
    const crossOrigin = await fetch(`${app.base}/api/auth/login`, {
      method: 'POST',
      headers: { origin: 'https://attaque.example', 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(crossOrigin.status, 403);
  } finally {
    await app.close();
  }
});

test('le verrouillage bloque après 5 échecs, y compris le bon mot de passe', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await client.request('/api/auth/login', { method: 'POST', body: { email, password: 'faux-mot-de-passe' } });
      statuses.push(res.status);
    }
    assert.equal(statuses.filter((s) => s === 401).length, 5);
    assert.equal(statuses.at(-1), 429, 'la 6e tentative doit être verrouillée');

    const locked = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(locked.status, 429, 'même le bon mot de passe est refusé pendant le verrouillage');
    assert.ok(locked.json.retryAfterSeconds > 0);
  } finally {
    await app.close();
  }
});

test('la déconnexion révoque la session', async () => {
  const { app, email, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await signIn(client, email, secret);
    assert.equal((await client.request('/api/auth/session')).status, 200);

    const logout = await client.request('/api/auth/logout', { method: 'POST' });
    assert.equal(logout.status, 201);
    assert.equal((await client.request('/api/auth/session')).status, 401);
  } finally {
    await app.close();
  }
});

test('un compte sans TOTP ne peut pas ouvrir de session', async () => {
  const { app, email } = await freshOwner({ email: 'sans-totp@exemple.ly', totp: false });
  try {
    const client = makeClient(app.base);
    const res = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    assert.equal(res.status, 409);
    assert.equal(res.json.error, 'totp_missing');
  } finally {
    await app.close();
  }
});

test('aucun secret ni mot de passe n’est enregistré en clair', async () => {
  const { app, secret } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email: 'proprietaire@exemple.ly', password: 'faux-mot-de-passe' } });

    const attempts = JSON.stringify(await app.app.db.query('SELECT * FROM login_attempts'));
    assert.equal(attempts.includes(PASSWORD), false);
    assert.equal(attempts.includes(secret), false);

    const totpRow = JSON.stringify(await app.app.db.get('SELECT * FROM admin_totp'));
    assert.equal(totpRow.includes(secret), false, 'le secret TOTP doit rester chiffré');

    const userRow = JSON.stringify(await app.app.db.get('SELECT * FROM admin_users'));
    assert.equal(userRow.includes(PASSWORD), false, 'seule l’empreinte scrypt est stockée');
    assert.ok(userRow.includes('scrypt$'));
  } finally {
    await app.close();
  }
});

test('les échecs de second facteur sont tracés', async () => {
  const { app, email } = await freshOwner();
  try {
    const client = makeClient(app.base);
    await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
    await client.request('/api/auth/totp', { method: 'POST', body: { code: '111111' } });
    const rows = await app.app.db.query(`SELECT * FROM login_attempts WHERE kind = 'totp' AND outcome = 'failure'`);
    assert.ok(rows.length > 0);
  } finally {
    await app.close();
  }
});
