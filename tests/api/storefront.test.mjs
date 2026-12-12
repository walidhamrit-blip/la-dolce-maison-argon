/**
 * Non-régression de la boutique : le serveur de développement Vite sert le site
 * et les 10 images historiques, et relaie /api vers le serveur d'administration.
 * Ces tests démarrent leurs propres processus sur des ports éphémères.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

// Correctif Windows : `URL.pathname` produit `/C:/...`, inutilisable par
// `spawn` sous Windows. `fileURLToPath` rend un chemin natif sur chaque OS.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
let vite;
let api;
let vitePort;
let apiPort;
let dataDir;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function waitForHttp(url, timeoutMs = 30_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = async () => {
      try {
        const response = await fetch(url);
        if (response.ok) return resolve(true);
      } catch {
        // pas encore prêt
      }
      if (Date.now() - started > timeoutMs) return reject(new Error(`Délai dépassé : ${url}`));
      setTimeout(attempt, 250);
    };
    void attempt();
  });
}

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'ldm-storefront-'));
  apiPort = await freePort();
  vitePort = await freePort();

  api = spawn(process.execPath, ['server/server.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      APP_SECRET: 'secret-de-test-suffisamment-long-pour-la-validation',
      PORT: String(apiPort),
      DATA_DIR: dataDir,
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
    },
    stdio: 'ignore',
  });
  await waitForHttp(`http://127.0.0.1:${apiPort}/api/health`);

  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(vitePort), '--strictPort', '--bypass-lock'], {
    cwd: ROOT,
    env: { ...process.env, ADMIN_PORT: String(apiPort) },
    stdio: 'ignore',
  });
  await waitForHttp(`http://127.0.0.1:${vitePort}/`);
});

after(async () => {
  for (const child of [vite, api]) {
    if (child && child.exitCode === null) child.kill('SIGTERM');
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  rmSync(dataDir, { recursive: true, force: true });
});

test('la boutique répond et conserve son titre bilingue', async () => {
  const response = await fetch(`http://127.0.0.1:${vitePort}/`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /La Dolce Maison/);
  assert.match(html, /عطور طرابلس/);
  assert.match(html, /<div id="root"><\/div>/);
});

test('les 10 images historiques sont servies', async () => {
  const images = [
    'atelier.jpg',
    'collection-floral.jpg',
    'collection-oud.jpg',
    'hero-door.jpg',
    'hero-perfume.jpg',
    'notes-jasmine.jpg',
    'product-1.jpg',
    'product-2.jpg',
    'product-3.jpg',
    'story-woman.jpg',
  ];
  for (const image of images) {
    const response = await fetch(`http://127.0.0.1:${vitePort}/images/${image}`);
    assert.equal(response.status, 200, image);
    assert.match(response.headers.get('content-type') ?? '', /image\/jpeg/, image);
    assert.ok(Number(response.headers.get('content-length') ?? 0) > 1000, image);
  }
});

test('le proxy Vite expose l’API sur la même origine (aucun localhost côté navigateur)', async () => {
  const response = await fetch(`http://127.0.0.1:${vitePort}/api/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.orders_enabled, false);
});

test('le code source de la boutique n’appelle jamais localhost', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(join(ROOT, 'src/App.tsx'), 'utf8');
  assert.equal(app.includes('localhost'), false);
  assert.equal(app.includes('127.0.0.1'), false);
  assert.equal(app.includes('fetch('), false, 'la vitrine reste statique en Phase 1');
});

test('le proxy ne laisse pas fuiter un chemin API inconnu en HTML', async () => {
  const response = await fetch(`http://127.0.0.1:${vitePort}/api/admin`);
  assert.equal(response.status, 404);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
});
