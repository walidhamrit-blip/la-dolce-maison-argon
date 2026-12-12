import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

async function expectedHeaders() {
  const config = JSON.parse(await read('vercel.json'));
  const rule = config.headers.find(entry => entry.source === '/(.*)');
  assert.ok(rule);
  return new Map(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]));
}

test('Cloudflare _headers : règle globale identique à Vercel', async () => {
  const lines = (await read('public/_headers')).trimEnd().split('\n');
  assert.equal(lines.shift(), '/*');
  const actual = new Map();
  for (const line of lines) {
    assert.match(line, /^  [A-Za-z-]+: /);
    assert.ok(line.length <= 2000);
    const index = line.indexOf(':');
    const name = line.slice(0, index).trim().toLowerCase();
    assert.ok(!actual.has(name), `en-tête dupliqué : ${name}`);
    actual.set(name, line.slice(index + 1).trim());
  }
  assert.equal(actual.size, 6, 'six en-têtes de sécurité attendus');
  assert.deepEqual(actual, await expectedHeaders());
});

// Le test d'intégration suppose que `npm run build` a déjà généré dist/.
test('Cloudflare local : en-têtes HTML/assets, _headers non servi et API fermée', { timeout: 60000 }, async t => {
  if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
    t.skip('exécuter npm run build avant le test du runtime local');
    return;
  }
  assert.equal(await read('dist/_headers'), await read('public/_headers'), 'dist/_headers absent ou périmé : relancer npm run build');
  const port = await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
  const state = await mkdtemp(join(tmpdir(), 'ldm-cf-headers-test-'));
  const bin = new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url);
  const child = spawn(process.execPath, [bin.pathname, 'dev', '--local', '--config', 'wrangler.preview.jsonc', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0', '--persist-to', state, '--log-level', 'warn'], {
    cwd: root,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', data => { logs += data.toString(); });
  child.stderr.on('data', data => { logs += data.toString(); });
  try {
    const base = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 150; attempt++) {
      if (child.exitCode !== null) throw new Error(`Wrangler local arrêté : ${logs}`);
      try { const response = await fetch(`${base}/`); if (response.ok) { ready = true; break; } } catch { /* démarrage local */ }
      await delay(200);
    }
    assert.ok(ready, `Wrangler local non prêt : ${logs}`);
    const expected = await expectedHeaders();
    const html = await fetch(`${base}/`);
    assert.equal(html.status, 200);
    const htmlText = await html.text();
    assert.match(htmlText, /<!doctype html>/i);
    const js = htmlText.match(/src="(\/assets\/[^"?]+\.js)"/);
    const css = htmlText.match(/href="(\/assets\/[^"?]+\.css)"/);
    assert.ok(js && css, 'fichiers compilés absents du HTML');
    for (const path of ['/', js[1], css[1], '/images/hero-door.jpg']) {
      const response = await fetch(`${base}${path}`);
      assert.equal(response.status, 200, path);
      for (const [key, value] of expected) assert.equal(response.headers.get(key), value, `${path} ${key}`);
    }
    for (const extra of [{}, { headers: { 'Sec-Fetch-Mode': 'navigate' } }]) {
      const response = await fetch(`${base}/_headers`, extra);
      const body = await response.text();
      assert.notEqual(body, await read('public/_headers'), 'le fichier de règles ne doit pas être servi');
      assert.ok(!body.includes('Content-Security-Policy:'), 'contenu des règles divulgué');
    }
    for (const [path, method, status] of [['/api', 'GET', 503], ['/api', 'POST', 405], ['/api/orders', 'POST', 503], ['/api/checkout', 'POST', 503], ['/api/admin', 'GET', 503], ['/api/admin/stock', 'GET', 404]]) {
      const response = await fetch(`${base}${path}`, { method });
      assert.equal(response.status, status, `${method} ${path}`);
      assert.match(response.headers.get('content-type'), /^application\/json/i);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      for (const [key, value] of expected) assert.equal(response.headers.get(key), value, `${method} ${path} ${key}`);
    }
  } finally {
    child.kill('SIGTERM');
    await Promise.race([new Promise(resolve => child.once('close', resolve)), delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await rm(state, { recursive: true, force: true });
  }
});
