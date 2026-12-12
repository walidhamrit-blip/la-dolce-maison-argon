/**
 * Outils partagés des tests d'authentification par HTTP réel :
 * client à cookies, compte propriétaire enrôlé TOTP, connexion complète.
 *
 * Extrait de `auth.test.mjs` pour être réutilisé par les tests de verrouillage
 * du second facteur, sans dupliquer le parcours de connexion.
 */
import assert from 'node:assert/strict';
import { startTestApp } from './app.mjs';
import { hashPassword } from '../../server/auth/password.ts';
import { createAdmin, saveTotpSecret } from '../../server/repositories/admin.ts';
import { createSecret, currentCode } from '../../server/auth/totp.ts';

export const PASSWORD = 'MotDePasse-Solide-2026';
export const ORIGIN = 'http://localhost:5173';

/** Client HTTP gardant ses cookies, comme un navigateur. */
export function makeClient(base) {
  let jar = new Map();
  const client = {
    csrf() {
      return jar.get('ldm_admin_csrf') ?? '';
    },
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
      const setCookie = response.headers.getSetCookie?.() ?? [];
      for (const line of setCookie) {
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

/** Application isolée + un propriétaire enrôlé, prêt à se connecter. */
export async function freshOwner({ email = 'proprietaire@exemple.ly', totp = true } = {}) {
  const app = await startTestApp();
  const passwordHash = await hashPassword(PASSWORD);
  const admin = await createAdmin(app.app.db, { email, displayName: 'Propriétaire', passwordHash });
  const secret = createSecret();
  if (totp) {
    await saveTotpSecret(app.app.db, admin.id, secret.base32, app.app.config.appSecret);
    // Enrôlement confirmé directement en base ; le parcours d'enrôlement HTTP
    // est couvert par le test dédié plus bas.
    const step = Math.floor(Date.now() / 30000);
    await app.app.db.run(`UPDATE admin_totp SET confirmed_at = ?, last_step = ? WHERE admin_id = ?`, [
      new Date().toISOString(),
      step - 5,
      admin.id,
    ]);
    await app.app.db.run(`UPDATE admin_users SET totp_enrolled_at = ? WHERE id = ?`, [new Date().toISOString(), admin.id]);
  }
  return { app, admin, secret: secret.base32, email };
}

/** Connexion complète jusqu'à la session active. */
export async function signIn(client, email, secret) {
  const login = await client.request('/api/auth/login', { method: 'POST', body: { email, password: PASSWORD } });
  assert.equal(login.status, 201, `connexion mot de passe : ${JSON.stringify(login.json)}`);
  const totp = await client.request('/api/auth/totp', { method: 'POST', body: { code: currentCode(secret) } });
  assert.equal(totp.status, 201, `second facteur : ${JSON.stringify(totp.json)}`);
  return { login, totp };
}
