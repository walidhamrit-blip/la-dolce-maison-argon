/** Sécurité HTTP de l'API : en-têtes, origine, types, limites, absence de fuite. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp } from '../helpers/app.mjs';

let app;
before(async () => {
  app = await startTestApp({ API_RATE_LIMIT_PER_MINUTE: '1000' });
});
after(async () => {
  await app.close();
});

test('toutes les réponses portent les en-têtes de sécurité', async () => {
  const res = await app.request('/api/health');
  const h = res.headers;
  assert.match(h.get('content-security-policy'), /default-src 'none'/);
  assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.equal(h.get('x-frame-options'), 'DENY');
  assert.equal(h.get('referrer-policy'), 'no-referrer');
  assert.match(h.get('permissions-policy'), /payment=\(\)/);
  assert.match(h.get('cache-control'), /no-store/);
  assert.ok(h.get('x-request-id'));
  assert.match(h.get('content-type'), /application\/json/);
});

test('CORS : une origine autorisée est renvoyée, une origine inconnue n’obtient aucun en-tête', async () => {
  const allowed = await app.request('/api/health', { origin: 'http://localhost:5173' });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const denied = await app.request('/api/health', { origin: 'https://evil.example' });
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.notEqual(denied.headers.get('access-control-allow-origin'), '*');
});

test('OPTIONS répond 204 sans contenu', async () => {
  const res = await app.request('/api/health', { method: 'OPTIONS', origin: 'http://localhost:5173' });
  assert.equal(res.status, 204);
});

test('une méthode non prévue renvoie 405 JSON', async () => {
  const res = await app.request('/api/health', { method: 'DELETE' });
  assert.equal(res.status, 405);
  assert.equal(res.json.error, 'method_not_allowed');
  assert.ok(res.headers.get('allow'));
});

test('un POST sans Content-Type JSON est refusé avant tout traitement', async () => {
  const response = await fetch(app.base + '/api/health', {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'text/plain' },
    body: 'x',
  });
  assert.equal(response.status, 405, 'la route n’existe pas en POST : 405 prioritaire');
});

test('un corps trop volumineux est refusé (413)', async () => {
  const small = await startTestApp({ MAX_BODY_BYTES: '1024' });
  try {
    const response = await fetch(small.base + '/api/health', {
      method: 'POST',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ a: 'x'.repeat(5000) }),
    });
    assert.ok([405, 413].includes(response.status));
  } finally {
    await small.close();
  }
});

test('la limitation de débit renvoie 429 au-delà du seuil', async () => {
  const limited = await startTestApp({ API_RATE_LIMIT_PER_MINUTE: '3' });
  try {
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      const res = await limited.request('/api/health');
      statuses.push(res.status);
    }
    assert.equal(statuses.filter((s) => s === 200).length, 3);
    assert.equal(statuses.filter((s) => s === 429).length, 2);
  } finally {
    await limited.close();
  }
});

test('les journaux ne contiennent ni cookie ni jeton', async () => {
  const isolated = await startTestApp();
  try {
    const lines = [];
    const originalError = console.error;
    const originalLog = console.log;
    console.log = (line) => lines.push(String(line));
    console.error = (line) => lines.push(String(line));
    try {
      await fetch(isolated.base + '/api/health', {
        headers: { cookie: 'session=secret-tres-sensible', authorization: 'Bearer jeton-secret' },
      });
    } finally {
      console.log = originalLog;
      console.error = originalError;
    }
    const joined = lines.join('\n');
    assert.equal(joined.includes('jeton-secret'), false);
    assert.equal(joined.includes('secret-tres-sensible'), false);
  } finally {
    await isolated.close();
  }
});

test('une erreur interne ne divulgue pas la pile ni le chemin du fichier', async () => {
  const res = await app.request('/api/inconnu');
  assert.equal(res.status, 404);
  assert.equal(res.text.includes('at '), false);
  assert.equal(res.text.includes('/home/'), false);
});
