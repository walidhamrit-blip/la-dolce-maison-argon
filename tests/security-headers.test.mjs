import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../worker/index.ts';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('en-têtes Vercel et Worker cohérents, API toujours fermée', async () => {
  const config = JSON.parse(await read('vercel.json'));
  const rule = config.headers.find(entry => entry.source === '/(.*)');
  assert.ok(rule, 'règle globale Vercel absente');
  const headers = new Map(rule.headers.map(({ key, value }) => [key.toLowerCase(), value]));
  assert.equal(headers.size, rule.headers.length, 'en-tête dupliqué');
  assert.equal(headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-frame-options'), 'DENY');
  assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  const csp = headers.get('content-security-policy');
  assert.ok(csp);
  const directives = new Map(csp.split(';').map(s => s.trim().split(/\s+/)).map(([key, ...values]) => [key, values]));
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.deepEqual(directives.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(directives.get('object-src'), ["'none'"]);
  assert.ok(directives.get('style-src').includes("'unsafe-inline'"));
  assert.ok(directives.get('style-src').includes('https://fonts.googleapis.com'));
  assert.ok(directives.get('font-src').includes('https://fonts.gstatic.com'));
  assert.ok(directives.get('img-src').includes('https:'));
  assert.ok(directives.get('img-src').includes('data:'));
  for (const [path, method, status] of [
    ['/api', 'GET', 503], ['/api', 'POST', 405], ['/api/orders', 'POST', 503],
    ['/api/checkout', 'POST', 503], ['/api/admin', 'GET', 503], ['/api/admin/stock', 'GET', 404],
  ]) {
    const response = worker.fetch(new Request(`https://example.invalid${path}`, { method }));
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    for (const [key, value] of headers) assert.equal(response.headers.get(key), value, `${method} ${path} ${key}`);
  }
});

test('audit statique SQL : révocations publiques, exception authenticated documentée', async () => {
  const sql = await read('supabase/migrations/202612090001_initial_schema.sql');
  assert.match(sql, /revoke all on schema private from public, anon, authenticated, service_role/i);
  assert.match(sql, /revoke all on function private\.change_order_status\(uuid, text, text, text, boolean\) from public, anon, authenticated, service_role/i);
  assert.match(sql, /grant execute on function private\.change_order_status\(uuid, text, text, text, boolean\) to authenticated/i);
  assert.match(sql, /if not private\.is_admin\(\) then/i);
  assert.match(sql, /auth\.jwt\(\) ->> 'aal'\) = 'aal2'/i);
  assert.match(sql, /language plpgsql security definer set search_path = ''/i);
});
