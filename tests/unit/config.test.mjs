/** Configuration : échec fermé, pas de valeurs secrètes par défaut. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, ConfigError } from '../../server/config.ts';
import { TEST_SECRET } from '../helpers/app.mjs';

test('refuse de démarrer sans APP_SECRET', async () => {
  await assert.rejects(async () => loadConfig({ NODE_ENV: 'production' }), ConfigError);
});

test('refuse un APP_SECRET trop court', async () => {
  await assert.rejects(async () => loadConfig({ APP_SECRET: 'court' }), /32 caractères/);
});

test('accepte une configuration valide et applique les replis sûrs', async () => {
  const config = loadConfig({ APP_SECRET: TEST_SECRET, NODE_ENV: 'test' });
  assert.equal(config.ordersEnabled, false, 'les commandes sont désactivées par défaut');
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 8787);
  assert.equal(config.dataDir, './data');
  assert.ok(config.allowedOrigins.includes('http://localhost:5173'));
});

test('refuse un PORT invalide', async () => {
  await assert.rejects(async () => loadConfig({ APP_SECRET: TEST_SECRET, PORT: 'abc' }), ConfigError);
  await assert.rejects(async () => loadConfig({ APP_SECRET: TEST_SECRET, PORT: '70000' }), ConfigError);
});

test('refuse une origine invalide dans ALLOWED_ORIGINS', async () => {
  await assert.rejects(async () => loadConfig({ APP_SECRET: TEST_SECRET, ALLOWED_ORIGINS: 'pas-une-url' }), ConfigError);
});

test('ORDERS_ENABLED ne peut être activé que par la valeur true', async () => {
  assert.equal(loadConfig({ APP_SECRET: TEST_SECRET, ORDERS_ENABLED: '1' }).ordersEnabled, false);
  assert.equal(loadConfig({ APP_SECRET: TEST_SECRET, ORDERS_ENABLED: 'true' }).ordersEnabled, true);
});
