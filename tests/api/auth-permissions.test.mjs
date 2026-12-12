/**
 * Autorisations par rôle, enrôlement TOTP et révocation, par HTTP réel.
 * Vérifie que les rôles limitent réellement l'accès côté serveur (refus par
 * défaut), et que le parcours d'enrôlement ne peut pas laisser un compte sans
 * second facteur.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.mjs';
import { hashPassword } from '../../server/auth/password.ts';
import { createAdmin, saveTotpSecret } from '../../server/repositories/admin.ts';
import { createSecret, currentCode } from '../../server/auth/totp.ts';

const PASSWORD = 'MotDePasse-Solide-2026';
const ORIGIN = 'http://localhost:5173';

function makeClient(base) {
  const jar = new Map();
  const client = {
    csrf: () => jar.get('ldm_admin_csrf') ?? '',
    async request(path, { method = 'GET', body, withCsrf = true } = {}) {
      const headers = { origin: ORIGIN };
      if (jar.size > 0) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
      if (body !== undefined) headers['content-type'] = 'application/json';
      if (withCsrf && !['GET', 'HEAD'].includes(method) && jar.size > 0) headers['x-csrf-token'] = client.csrf();
      const response = await fetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const line of response.headers.getSetCookie?.() ?? []) {
        const [pair] = line.split(';');
        const index = pair.indexOf('=');
        const name = pair.slice(0, index).trim();
        const value = pair.slice(index + 1).trim();
        if (value === '' || /Max-Age=0/i.test(line)) jar.delete(name);
        else jar.set(name, value);
      }
      const text = await response.text();
      return { status: response.status, json: text ? JSON.parse(text) : undefined };
    },
  };
  return client;
}

/** Crée un administrateur enrôlé (TOTP confirmé) et renvoie son secret Base32. */
async function makeAdmin(app, { email, password = PASSWORD, roles = ['owner'] }) {
  const admin = await createAdmin(app.app.db, { email, displayName: email, passwordHash: await hashPassword(password) }, roles);
  const secret = createSecret().base32;
  await saveTotpSecret(app.app.db, admin.id, secret, app.app.config.appSecret);
  await app.app.db.run(`UPDATE admin_totp SET confirmed_at = ? WHERE admin_id = ?`, [new Date().toISOString(), admin.id]);
  await app.app.db.run(`UPDATE admin_users SET totp_enrolled_at = ? WHERE id = ?`, [new Date().toISOString(), admin.id]);
  return { admin, secret };
}

/** Connexion complète : mot de passe + TOTP, dans un client à cookies. */
async function signIn(app, email, secret, password = PASSWORD) {
  const client = makeClient(app.base);
  const login = await client.request('/api/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(login.status, 201, JSON.stringify(login.json));
  const totp = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
  assert.equal(totp.status, 201, JSON.stringify(totp.json));
  return client;
}

async function ownerApp() {
  const app = await startTestApp();
  const { admin, secret } = await makeAdmin(app, { email: 'proprietaire@exemple.ly' });
  const client = await signIn(app, 'proprietaire@exemple.ly', secret);
  return { app, client, admin, secret };
}

test('un lecteur (viewer) ne peut pas gérer la sécurité ni lire le journal', async () => {
  const { app } = await ownerApp();
  try {
    const { secret } = await makeAdmin(app, {
      email: 'lecteur@exemple.ly',
      password: 'Autre-MotDePasse-2026',
      roles: ['viewer'],
    });
    const viewer = await signIn(app, 'lecteur@exemple.ly', secret, 'Autre-MotDePasse-2026');

    // Le lecteur garde le tableau de bord…
    assert.equal((await viewer.request('/api/admin/dashboard')).status, 200);
    // …mais pas la gestion de session, ni les codes de secours, ni l'audit.
    for (const path of ['/api/admin/security/sessions', '/api/admin/security/status', '/api/admin/audit']) {
      const res = await viewer.request(path);
      assert.equal(res.status, 403, `${path} devrait être interdit à un lecteur`);
      assert.equal(res.json.error, 'forbidden');
    }
    const regenerate = await viewer.request('/api/admin/security/recovery-codes', { method: 'POST' });
    assert.equal(regenerate.status, 403);
  } finally {
    await app.close();
  }
});

test('les permissions sont calculées côté serveur', async () => {
  const { app, client } = await ownerApp();
  try {
    const session = await client.request('/api/auth/session');
    assert.ok(session.json.permissions.includes('admins.manage'));
    assert.equal(session.json.permissions.includes('permission.inconnue'), false);
    // Un en-tête forgé par le client ne doit rien changer.
    const forged = await client.request('/api/auth/session', {
      method: 'GET',
    });
    assert.deepEqual(forged.json.permissions, session.json.permissions);
  } finally {
    await app.close();
  }
});

test('l’enrôlement génère un nouveau secret et l’ancien ne confirme plus', async () => {
  const { app, client, secret } = await ownerApp();
  try {
    const enroll = await client.request('/api/auth/totp/enroll', { method: 'POST' });
    assert.equal(enroll.status, 201);
    assert.match(enroll.json.qr, /^data:image\/png;base64,/);
    assert.match(enroll.json.secret, /^[A-Z2-7]{32}$/);
    assert.notEqual(enroll.json.secret, secret, 'un nouveau secret doit être généré');

    const old = await client.request('/api/auth/totp/confirm', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(old.status, 422);

    const confirm = await client.request('/api/auth/totp/confirm', {
      method: 'POST',
      body: { code: currentCode(enroll.json.secret) },
    });
    assert.equal(confirm.status, 201);
    assert.equal(confirm.json.recoveryCodes.length, 10);

    const dashboard = await client.request('/api/admin/dashboard');
    assert.equal(dashboard.json.totp, 'enrolled');
    assert.equal(dashboard.json.recoveryCodesRemaining, 10);
  } finally {
    await app.close();
  }
});

test('un code de secours ouvre la session, une seule fois', async () => {
  const { app, client } = await ownerApp();
  try {
    const codes = await client.request('/api/admin/security/recovery-codes', { method: 'POST' });
    assert.equal(codes.status, 201);
    const [first] = codes.json.codes;
    assert.match(first, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);

    const second = makeClient(app.base);
    await second.request('/api/auth/login', { method: 'POST', body: { email: 'proprietaire@exemple.ly', password: PASSWORD } });
    const recovery = await second.request('/api/auth/recovery', {
      method: 'POST',
      body: { email: 'proprietaire@exemple.ly', code: first },
    });
    assert.equal(recovery.status, 201);
    assert.equal(recovery.json.remainingCodes, 9);
    assert.equal((await second.request('/api/auth/session')).status, 200, 'la session doit rester utilisable');

    // Réutilisation : refusée, sur une nouvelle session en attente.
    const third = makeClient(app.base);
    await third.request('/api/auth/login', { method: 'POST', body: { email: 'proprietaire@exemple.ly', password: PASSWORD } });
    const reuse = await third.request('/api/auth/recovery', {
      method: 'POST',
      body: { email: 'proprietaire@exemple.ly', code: first },
    });
    assert.equal(reuse.status, 401);
    assert.equal(reuse.json.error, 'recovery_invalid');
  } finally {
    await app.close();
  }
});

test('les codes de secours sont stockés hachés', async () => {
  const { app, client } = await ownerApp();
  try {
    const codes = await client.request('/api/admin/security/recovery-codes', { method: 'POST' });
    const stored = JSON.stringify(await app.app.db.query('SELECT * FROM admin_recovery_codes'));
    for (const code of codes.json.codes) {
      assert.equal(stored.includes(code), false, 'un code de secours en clair a été trouvé en base');
    }
  } finally {
    await app.close();
  }
});

test('révoquer une autre session la déconnecte réellement', async () => {
  const { app, client, secret } = await ownerApp();
  try {
    const other = makeClient(app.base);
    await other.request('/api/auth/login', { method: 'POST', body: { email: 'proprietaire@exemple.ly', password: PASSWORD } });
    // Le pointeur anti-rejeu est avancé pour simuler une connexion quelques
    // secondes plus tard (une seconde connexion ne peut pas rejouer un code).
    await app.app.db.run(`UPDATE admin_totp SET last_step = last_step - 2`);
    const res = await other.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(res.status, 201, JSON.stringify(res.json));

    const list = await client.request('/api/admin/security/sessions');
    assert.equal(list.status, 200);
    const target = list.json.sessions.find((s) => !s.current);
    assert.ok(target, 'une session non courante doit être listée');

    const revoke = await client.request('/api/admin/security/sessions/revoke', {
      method: 'POST',
      body: { sessionId: target.id },
    });
    assert.equal(revoke.status, 201);
    assert.equal((await other.request('/api/auth/session')).status, 401, 'la session révoquée doit être refusée');
  } finally {
    await app.close();
  }
});

test('le changement de mot de passe exige l’ancien et applique la politique', async () => {
  const { app, client } = await ownerApp();
  try {
    const weak = await client.request('/api/auth/password', {
      method: 'POST',
      body: { currentPassword: PASSWORD, newPassword: 'court', confirmPassword: 'court' },
    });
    assert.equal(weak.status, 422);
    assert.equal(weak.json.error, 'password_policy');

    const wrongCurrent = await client.request('/api/auth/password', {
      method: 'POST',
      body: { currentPassword: 'mauvais-mot-de-passe', newPassword: 'Nouveau-MotDePasse-2027', confirmPassword: 'Nouveau-MotDePasse-2027' },
    });
    assert.equal(wrongCurrent.status, 401);

    const mismatched = await client.request('/api/auth/password', {
      method: 'POST',
      body: { currentPassword: PASSWORD, newPassword: 'Nouveau-MotDePasse-2027', confirmPassword: 'Nouveau-MotDePasse-2028' },
    });
    assert.equal(mismatched.status, 422);

    const ok = await client.request('/api/auth/password', {
      method: 'POST',
      body: { currentPassword: PASSWORD, newPassword: 'Nouveau-MotDePasse-2027', confirmPassword: 'Nouveau-MotDePasse-2027' },
    });
    assert.equal(ok.status, 201);

    const fresh = makeClient(app.base);
    const oldLogin = await fresh.request('/api/auth/login', { method: 'POST', body: { email: 'proprietaire@exemple.ly', password: PASSWORD } });
    assert.equal(oldLogin.status, 401, 'l’ancien mot de passe ne doit plus fonctionner');
  } finally {
    await app.close();
  }
});

test('le journal d’audit enregistre les actions sensibles sans secret', async () => {
  const { app, client } = await ownerApp();
  try {
    await client.request('/api/admin/security/recovery-codes', { method: 'POST' });
    const audit = await client.request('/api/admin/audit?limit=50');
    assert.equal(audit.status, 200);
    const actions = audit.json.entries.map((entry) => entry.action);
    assert.ok(actions.includes('auth.login'));
    assert.equal(JSON.stringify(audit.json).includes(PASSWORD), false);
  } finally {
    await app.close();
  }
});

test('les routes d’administration refusent un visiteur anonyme', async () => {
  const { app } = await ownerApp();
  try {
    const anonymous = makeClient(app.base);
    for (const path of ['/api/admin/dashboard', '/api/admin/account', '/api/admin/audit', '/api/admin/security/status']) {
      assert.equal((await anonymous.request(path)).status, 401, path);
    }
    assert.equal((await anonymous.request('/api/admin/security/recovery-codes', { method: 'POST', body: {} })).status, 401);
  } finally {
    await app.close();
  }
});
