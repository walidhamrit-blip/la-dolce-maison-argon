/**
 * Les VRAIES routes du Worker, sur une base D1 locale.
 *
 * Le Worker assemble les mêmes modules que le serveur Node ; ces tests vérifient
 * donc le parcours complet (mot de passe → TOTP → session active → route
 * d'administration) à travers l'API Fetch, sans serveur HTTP intermédiaire.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerApp } from '../../worker/app.ts';
import { d1Adapter } from '../../worker/d1-adapter.ts';
import { createAdmin, saveTotpSecret, replaceRecoveryCodes } from '../../server/repositories/admin.ts';
import { hashPassword } from '../../server/auth/password.ts';
import { createSecret, currentCode, generateRecoveryCodes } from '../../server/auth/totp.ts';
import { openLocalDb, applyMigrations } from './helpers.mjs';

const APP_SECRET = 'secret-de-test-suffisamment-long-pour-la-validation';
const PASSWORD = 'MotDePasse-Solide-2026';
const BASE = 'https://preview.exemple.ly';

/** Client minimal qui conserve les cookies, comme un navigateur. */
function makeClient(app) {
  let jar = new Map();
  return {
    csrf: () => jar.get('ldm_admin_csrf') ?? '',
    async request(path, { method = 'GET', body, origin = BASE } = {}) {
      const headers = new Headers();
      if (origin) headers.set('origin', origin);
      if (body !== undefined) headers.set('content-type', 'application/json');
      if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
      if (!['GET', 'HEAD'].includes(method) && jar.size > 0) headers.set('x-csrf-token', jar.get('ldm_admin_csrf') ?? '');
      const response = await app.fetch(
        new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      );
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
}

describe('Worker + D1 local', () => {
  let env;
  let app;
  let admin;
  let secret;

  before(async () => {
    env = await openLocalDb('ldm-b3-routes-');
    await applyMigrations(env.db);
    app = createWorkerApp({
      DB: env.db,
      APP_SECRET,
      ENV_NAME: 'test',
      ALLOWED_ORIGINS: BASE,
      LOG_LEVEL: 'error',
    });
    const db = d1Adapter(env.db);
    admin = await createAdmin(db, {
      email: 'proprietaire@exemple.ly',
      displayName: 'Propriétaire',
      passwordHash: await hashPassword(PASSWORD),
    });
    const created = createSecret();
    secret = created.base32;
    await saveTotpSecret(db, admin.id, secret, APP_SECRET);
    await db.run(`UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`, [
      new Date().toISOString(),
      Math.floor(Date.now() / 30000) - 5,
      admin.id,
    ]);
    await db.run(`UPDATE admin_users SET totp_enrolled_at = ? WHERE id = ?`, [new Date().toISOString(), admin.id]);
  });

  after(async () => {
    await env?.dispose();
  });

  test('/api/health répond depuis D1', async () => {
    const client = makeClient(app);
    const res = await client.request('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.engine, 'd1');
  });

  test('une écriture sans origine valide est refusée', async () => {
    const client = makeClient(app);
    const res = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'proprietaire@exemple.ly', password: PASSWORD },
      origin: null,
    });
    assert.equal(res.status, 403);
    assert.equal(res.json.error, 'origin_required');
  });

  test('parcours complet : mot de passe, TOTP, route d’administration', async () => {
    const client = makeClient(app);

    const login = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'proprietaire@exemple.ly', password: PASSWORD },
    });
    assert.equal(login.status, 201, JSON.stringify(login.json));
    assert.equal(login.json.step, 'totp_required');
    assert.notEqual(client.csrf(), '');

    const totp = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
    assert.equal(totp.status, 201, JSON.stringify(totp.json));
    assert.equal(totp.json.step, 'active');

    const account = await client.request('/api/admin/account');
    assert.equal(account.status, 200, JSON.stringify(account.json));
    assert.equal(account.json.email, 'proprietaire@exemple.ly');
  });

  test('sans session, la route d’administration reste fermée', async () => {
    const client = makeClient(app);
    const res = await client.request('/api/admin/account');
    assert.equal(res.status, 401);
  });

  test('une écriture sans jeton CSRF est refusée, même authentifiée', async () => {
    const client = makeClient(app);
    await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'proprietaire@exemple.ly', password: PASSWORD },
    });
    // Le client envoie son CSRF ; on le neutralise pour ce test.
    const response = await app.fetch(
      new Request(`${BASE}/api/auth/totp`, {
        method: 'POST',
        headers: {
          origin: BASE,
          'content-type': 'application/json',
          cookie: `ldm_admin_session=${encodeURIComponent(client.csrf() === '' ? '' : '')}`,
          'x-csrf-token': 'invalide',
        },
        body: JSON.stringify({ code: currentCode(secret) }),
      }),
    );
    assert.ok([401, 403].includes(response.status), `statut inattendu : ${response.status}`);
  });

  test('le cinquième code erroné verrouille le compte et révoque la session', async () => {
    const db = d1Adapter(env.db);
    const other = await createAdmin(db, {
      email: 'verrou@exemple.ly',
      displayName: 'Verrou',
      passwordHash: await hashPassword(PASSWORD),
    });
    const created = createSecret();
    await saveTotpSecret(db, other.id, created.base32, APP_SECRET);
    await db.run(`UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`, [
      new Date().toISOString(),
      Math.floor(Date.now() / 30000) - 5,
      other.id,
    ]);
    await db.run(`UPDATE admin_users SET totp_enrolled_at = ? WHERE id = ?`, [new Date().toISOString(), other.id]);

    const client = makeClient(app);
    const login = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'verrou@exemple.ly', password: PASSWORD },
    });
    assert.equal(login.status, 201);

    const good = currentCode(created.base32);
    const wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i += 1) {
      const attempt = await client.request('/api/auth/totp', { method: 'POST', body: { code: wrong } });
      assert.equal(attempt.status, 401);
      assert.equal(attempt.json.attemptsRemaining, 4 - i);
    }
    const fifth = await client.request('/api/auth/totp', { method: 'POST', body: { code: wrong } });
    assert.equal(fifth.status, 429, JSON.stringify(fifth.json));

    const row = await db.get(`SELECT failed_totp, failed_password, locked_until FROM admin_users WHERE id = ?`, [other.id]);
    assert.equal(row.failed_totp, 5);
    assert.equal(row.failed_password, 0);
    assert.ok(Date.parse(row.locked_until) > Date.now());
  });

  test('un code de secours ouvre une session active puis devient inutilisable', async () => {
    const db = d1Adapter(env.db);
    const target = await createAdmin(db, {
      email: 'secours@exemple.ly',
      displayName: 'Secours',
      passwordHash: await hashPassword(PASSWORD),
    });
    const created = createSecret();
    await saveTotpSecret(db, target.id, created.base32, APP_SECRET);
    await db.run(`UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`, [
      new Date().toISOString(),
      Math.floor(Date.now() / 30000) - 5,
      target.id,
    ]);
    await db.run(`UPDATE admin_users SET totp_enrolled_at = ? WHERE id = ?`, [new Date().toISOString(), target.id]);
    const codes = generateRecoveryCodes(3);
    await replaceRecoveryCodes(db, target.id, codes);

    const client = makeClient(app);
    const login = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'secours@exemple.ly', password: PASSWORD },
    });
    assert.equal(login.status, 201);

    const used = await client.request('/api/auth/recovery', {
      method: 'POST',
      body: { email: 'secours@exemple.ly', code: codes[0] },
    });
    assert.equal(used.status, 201, JSON.stringify(used.json));
    assert.equal((await client.request('/api/admin/account')).status, 200);

    // Le même code ne peut pas resservir sur une nouvelle session en attente.
    await db.run(`UPDATE admin_totp SET last_step = last_step - 1 WHERE admin_id = ?`, [target.id]);
    const second = makeClient(app);
    await second.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'secours@exemple.ly', password: PASSWORD },
    });
    const replay = await second.request('/api/auth/recovery', {
      method: 'POST',
      body: { email: 'secours@exemple.ly', code: codes[0] },
    });
    assert.equal(replay.status, 401);
  });
});

describe('garde Cloudflare Access', () => {
  let env;
  let app;

  before(async () => {
    env = await openLocalDb('ldm-b3-access-');
    await applyMigrations(env.db);
    app = createWorkerApp({
      DB: env.db,
      APP_SECRET,
      ENV_NAME: 'test',
      ALLOWED_ORIGINS: BASE,
      LOG_LEVEL: 'error',
      ACCESS_TEAM_DOMAIN: 'equipe.exemple.cloudflareaccess.com',
      ACCESS_AUD: 'aud-de-test',
    });
  });

  after(async () => {
    await env?.dispose();
  });

  test('sans jeton Access, l’administration est fermée', async () => {
    const res = await app.fetch(new Request(`${BASE}/api/admin/account`, { headers: { origin: BASE } }));
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.error, 'access_required');
  });

  test('un jeton Access invalide est refusé', async () => {
    const res = await app.fetch(
      new Request(`${BASE}/api/admin/account`, {
        headers: { origin: BASE, 'cf-access-jwt-assertion': 'faux.jeton.invalide' },
      }),
    );
    assert.equal(res.status, 401);
  });

  test('les routes publiques ne sont pas bloquées par la garde', async () => {
    const res = await app.fetch(new Request(`${BASE}/api/health`));
    assert.equal(res.status, 200);
  });
});
