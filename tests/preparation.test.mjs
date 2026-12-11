import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.ts';
import { PRODUCTS } from '../src/lib/data.ts';

test('catalogue local historique inchangé, sans quantité exacte de stock', () => {
  assert.equal(PRODUCTS.length, 8);
  for (const product of PRODUCTS) {
    assert.equal(Object.hasOwn(product, 'stock_quantity'), false);
    assert.equal(Object.hasOwn(product, 'stock'), false);
  }
});

test('Worker : routes API fermées, JSON sans cache et méthodes contrôlées', async () => {
  for (const path of ['/api', '/api/', '/api/orders', '/api/orders/fixture', '/api/checkout', '/api/admin', '/api/admin/stock', '/api/unknown']) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const response = worker.fetch(new Request(`https://example.invalid${path}`, { method }));
      const expected = ['/api/unknown', '/api/admin/stock'].includes(path) ? 404 : ['/api', '/api/'].includes(path) && method !== 'GET' ? 405 : 503;
      assert.equal(response.status, expected, `${method} ${path}`);
      assert.match(response.headers.get('content-type'), /^application\/json/i);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      const message = expected === 405 ? 'Méthode non autorisée' : expected === 404 ? 'Chemin indisponible' : 'API indisponible';
      assert.deepEqual(await response.json(), { error: message });
      if (expected === 405) assert.equal(response.headers.get('allow'), 'GET');
    }
  }
  const notApi = worker.fetch(new Request('https://example.invalid/apiary'));
  assert.equal(notApi.status, 404);
  assert.equal(notApi.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await notApi.json(), { error: 'Chemin indisponible' });
  const marker = 'fixture-sensitive-marker';
  const response = worker.fetch(new Request(`https://example.invalid/api/orders?fixture=${marker}`, {
    method: 'POST', headers: { authorization: `Bearer ${marker}` }, body: marker,
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes(marker), false);
});

test('garde-fous frontend : démo identifiable, checkout désactivé et panier en mémoire', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /Demonstration only — content and prices unverified; ordering unavailable/);
  assert.match(app, /<button disabled[^>]*>\{t\('checkout'\)\}<\/button>/);
  assert.match(app, /useState<CartItem\[\]>\(\[\]\)/);
  assert.doesNotMatch(app, /\b(?:localStorage|sessionStorage|fetch)\b/);
});
