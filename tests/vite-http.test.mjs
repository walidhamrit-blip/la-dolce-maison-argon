import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { createConnection } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, preview } from 'vite';
import worker from '../worker/index.ts';

// Requête HTTP réelle, sans normaliser les chemins encodés avant leur envoi.
function request(port, path, method = 'GET', body, hostHeader, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const headers = { ...(body ? { 'content-type': 'text/plain' } : {}), ...extraHeaders };
    if (hostHeader !== undefined) headers.host = hostHeader;
    const req = httpRequest({ host: '127.0.0.1', port, path, method, headers }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

// Handshake local sans dépendance supplémentaire, y compris le canal HMR.
function websocketHandshake(port, host) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    let response = '';
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(response); socket.destroy(); } };
    socket.setTimeout(3000, () => { socket.destroy(); if (!settled) { settled = true; reject(new Error('Délai WebSocket dépassé')); } });
    socket.on('connect', () => socket.write([
      'GET / HTTP/1.1', `Host: ${host}:${port}`, 'Upgrade: websocket', 'Connection: Upgrade',
      'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13',
      'Sec-WebSocket-Protocol: vite-ping', '', '',
    ].join('\r\n')));
    socket.on('data', chunk => { response += chunk.toString(); if (response.includes('\r\n\r\n')) finish(); });
    socket.on('end', finish);
    socket.on('close', finish);
    socket.on('error', error => { if (!settled) { settled = true; reject(error); } });
  });
}

test('Vite HTTP réel : API déléguée au Worker, jamais au fallback SPA', async () => {
  const server = await createServer({ logLevel: 'silent', server: { port: 0, strictPort: true } });
  try {
    await server.listen();
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== 'string');
    assert.equal(address.address, '127.0.0.1');
    assert.equal(server.config.server.host, '127.0.0.1');
    assert.notEqual(server.config.server.allowedHosts, true);
    const port = address.port;
    const cases = [
      ...['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(method => ({ method, path: '/api/orders', status: 503 })),
      ...['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(method => ({ method, path: '/api/route-inconnue', status: 404 })),
      { method: 'GET', path: '/api', status: 503 },
      { method: 'POST', path: '/api', status: 405 },
      { method: 'DELETE', path: '/api/', status: 405 },
      { method: 'GET', path: '/api/orders/fixture/route-inconnue', status: 404 },
      { method: 'GET', path: '/api%2Forders', status: 404 },
      { method: 'GET', path: '/%61pi/route-inconnue', status: 404 },
      { method: 'GET', path: '/api//route-inconnue', status: 404 },
      { method: 'GET', path: '/foo/../api/orders', status: 503 },
      { method: 'POST', path: '/foo/../api/orders', status: 503 },
      { method: 'GET', path: '/x/%2e%2e/api/orders', status: 503 },
      { method: 'GET', path: '/%61pi/orders', status: 404 },
      { method: 'GET', path: '/api//orders', status: 404 },
      { method: 'GET', path: '/API/orders', status: 404 },
      { method: 'GET', path: '/foo\\..\\api\\orders', status: 503 },
      { method: 'GET', path: '/foo/%5c..%5capi/orders', status: 404 },
      { method: 'GET', path: '/x/%252e%252e/api/orders', status: 404 },
      { method: 'GET', path: '/foo/../%61pi/orders', status: 404 },
      { method: 'GET', path: '/x%2f..%2fapi/orders%ZZ', status: 404 },
      { method: 'GET', path: `/%${'25'.repeat(20)}61pi/orders`, status: 404 },
    ];
    for (const { method, path, status } of cases) {
      const local = await request(port, path, method);
      const direct = await worker.fetch(new Request(`http://vite-worker.invalid${path}`, { method }));
      assert.equal(local.status, status, `${method} ${path}`);
      assert.equal(local.status, direct.status, `${method} ${path} : statut Worker`);
      assert.match(local.headers['content-type'], /^application\/json(?:;|$)/i, `${method} ${path}`);
      assert.equal(local.headers['cache-control'], 'no-store');
      assert.equal(local.headers['x-content-type-options'], 'nosniff');
      assert.deepEqual(JSON.parse(local.text), await direct.json(), `${method} ${path} : corps Worker`);
      assert.doesNotMatch(local.text, /<!doctype html|<html/i);
      if (status === 405) assert.equal(local.headers.allow, 'GET');
    }
    for (const [path, status] of [['/api', 405], ['/api/orders', 503], ['/api/route-inconnue', 404]]) {
      const head = await request(port, path, 'HEAD');
      assert.equal(head.status, status, `HEAD ${path}`);
      assert.match(head.headers['content-type'], /^application\/json(?:;|$)/i);
      assert.equal(head.text, ''); // HTTP HEAD ne transmet pas de corps.
    }
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      const response = await request(port, '/api/orders', 'GET', undefined, `${host}:${port}`);
      assert.equal(response.status, 503, `hôte autorisé ${host}`);
      assert.match(response.headers['content-type'], /^application\/json(?:;|$)/i);
    }
    for (const host of ['attacker.example', 'evil.localhost', '203.0.113.50', '[2001:db8::1]', 'localhost.attacker.example']) {
      for (const path of ['/', '/api/orders']) {
        const response = await request(port, path, 'GET', undefined, `${host}:${port}`);
        assert.equal(response.status, 403, `hôte refusé ${host} ${path}`);
      }
    }
    const preflightHeaders = { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' };
    const preflight = await request(port, '/api', 'OPTIONS', undefined, `localhost:${port}`, preflightHeaders);
    assert.equal(preflight.status, 405);
    assert.match(preflight.headers['content-type'], /^application\/json(?:;|$)/i);
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);
    const refusedPreflight = await request(port, '/api', 'OPTIONS', undefined, `evil.localhost:${port}`, preflightHeaders);
    assert.equal(refusedPreflight.status, 403);
    assert.match(await websocketHandshake(port, 'localhost'), /^HTTP\/1\.1 101 /);
    for (const host of ['evil.localhost', '203.0.113.50']) {
      assert.doesNotMatch(await websocketHandshake(port, host), /^HTTP\/1\.1 101 /);
    }
    const marker = 'fixture-not-a-secret';
    const rejectedOrder = await request(port, `/api/orders?fixture=${marker}`, 'POST', marker);
    assert.equal(rejectedOrder.status, 503);
    assert.equal(rejectedOrder.text.includes(marker), false);
    for (const path of ['/', '/route-frontend-existante']) {
      const page = await request(port, path);
      assert.equal(page.status, 200, path);
      assert.match(page.headers['content-type'], /^text\/html/i);
      assert.match(page.text, /<div id="root"><\/div>/);
      assert.match(page.text, /\/src\/main\.tsx/);
    }
    const entry = await request(port, '/src/main.tsx');
    assert.equal(entry.status, 200);
    assert.match(entry.headers['content-type'], /javascript/i);
    assert.match(entry.text, /createRoot/);
  } finally {
    await server.close();
  }
});

test('Vite preview local : mêmes garde-fous de chemins et hôtes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ldm-vite-preview-'));
  let server;
  try {
    await writeFile(join(directory, 'index.html'), '<!doctype html><div id="root">Fixture locale</div>');
    server = await preview({ logLevel: 'silent', build: { outDir: directory }, preview: { port: 0, strictPort: true } });
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== 'string');
    assert.equal(address.address, '127.0.0.1');
    assert.equal(server.config.preview.host, '127.0.0.1');
    assert.notEqual(server.config.preview.allowedHosts, true);
    const port = address.port;
    for (const [path, status] of [
      ['/foo/../api/orders', 503], ['/x/%2e%2e/api/orders', 503],
      ['/%61pi/orders', 404], ['/api%2Forders', 404], ['/api//orders', 404], ['/API/orders', 404],
    ]) {
      const local = await request(port, path);
      const direct = await worker.fetch(new Request(`http://vite-worker.invalid${path}`));
      assert.equal(local.status, status, path);
      assert.equal(local.status, direct.status, path);
      assert.match(local.headers['content-type'], /^application\/json(?:;|$)/i);
      assert.deepEqual(JSON.parse(local.text), await direct.json());
    }
    for (const host of ['evil.localhost', '203.0.113.50']) {
      assert.equal((await request(port, '/api/orders', 'GET', undefined, `${host}:${port}`)).status, 403);
    }
    const response = await request(port, '/');
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /^text\/html/i);
  } finally {
    if (server) await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
