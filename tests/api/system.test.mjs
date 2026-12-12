/** API système : santé, réglages publics, statut honnête de la Phase 1. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.mjs';

let app;
before(async () => {
  app = await startTestApp();
});
after(async () => {
  await app.close();
});

test('GET /api/health répond et déclare la Phase 1 locale', async () => {
  const res = await app.request('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'ok');
  assert.equal(res.json.phase, 'phase-1-local');
  assert.equal(res.json.engine, 'sqlite');
  assert.equal(res.json.orders_enabled, false);
  assert.deepEqual(res.json.migrations, ['001_socle', '002_media', '003_acces', '004_audit_index', '005_totp_lockout']);
});

test('GET /api/phase déclare les fonctionnalités encore inactives', async () => {
  const res = await app.request('/api/phase');
  assert.equal(res.status, 200);
  assert.equal(res.json.demo, true);
  // L'authentification est active depuis la Phase 2 ; les modules métier restent inactifs.
  assert.equal(res.json.features.auth, true);
  for (const key of ['catalog_admin', 'orders', 'payments', 'storefront_dynamic']) {
    assert.equal(res.json.features[key], false, key);
  }
});

test('GET /api/settings/public expose le catalogue de thème actuel', async () => {
  const res = await app.request('/api/settings/public');
  assert.equal(res.status, 200);
  assert.equal(res.json.shop_name, 'La Dolce Maison');
  assert.equal(res.json.currency_code, 'USD');
  assert.equal(res.json.theme.tokens.gold, '#C6A15B');
  assert.equal(res.json.theme.tokens.ink, '#1C1611');
  assert.equal(Object.keys(res.json.theme.tokens).length, 10);
  // Aucune donnée interne ne doit fuiter.
  assert.equal('version' in res.json, false);
  assert.equal('updated_by' in res.json, false);
});

test('les routes non prévues répondent 404 JSON', async () => {
  for (const path of ['/api/admin/products', '/api/orders', '/api/checkout', '/api/inconnu']) {
    const res = await app.request(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.json.error, 'not_found');
  }
});

test('hors /api, le serveur ne sert jamais le site (pas de repli HTML)', async () => {
  const res = await app.request('/admin', { origin: null });
  assert.equal(res.status, 404);
  assert.equal(res.json.error, 'not_found');
});

test('les fonctionnalités désactivées le disent explicitement', async () => {
  const backups = await app.request('/api/backups');
  assert.equal(backups.status, 200);
  assert.equal(backups.json.enabled, false);
  const audit = await app.request('/api/audit');
  assert.equal(audit.json.enabled, false);
});

test('aucune réponse ne contient de secret', async () => {
  const res = await app.request('/api/health');
  const text = res.text;
  assert.equal(text.includes('APP_SECRET'), false);
  assert.equal(text.includes(app.app.config.appSecret), false);
});
