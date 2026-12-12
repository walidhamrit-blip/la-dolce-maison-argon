import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('structure SQL : publication indépendante du stock et protections générales conservées', async () => {
  const sql = await read('supabase/migrations/202612090001_initial_schema.sql');
  assert.doesNotMatch(sql, /variant_stock|admin_stock|stock_quantity|\bas available\b/i);
  assert.match(sql, /create view public\.catalog_variants with \(security_barrier = true\)/i);
  assert.match(sql, /where v\.is_active and p\.is_active and c\.is_active/i);
  assert.match(sql, /create policy variants_public[\s\S]*?is_active and exists[\s\S]*?p\.is_active and c\.is_active/i);
  assert.match(sql, /create table private\.admin_members/i);
  assert.match(sql, /auth\.jwt\(\)\s*->>\s*'aal'\)\s*=\s*'aal2'/i);
  assert.match(sql, /alter table public\.orders enable row level security/i);
  assert.match(sql, /alter table public\.order_status_history enable row level security/i);
  assert.match(sql, /create trigger orders_guard/i);
  assert.match(sql, /create trigger order_history_guard/i);
  assert.match(sql, /pg_catalog\.pg_has_role/i);
  assert.match(sql, /has_table_privilege\(parent\.oid, 'private\.admin_members'/i);
  assert.match(sql, /'private\.admin_members'::regclass/i);
  assert.match(sql, /'private\.guard_order\(\)'::regprocedure/i);
  assert.match(sql, /private\.change_order_status\(uuid,text,text,text,boolean\)/i);
});

test('contrats applicatifs : aucun champ physique et checkout fermé', async () => {
  for (const path of ['src/lib/catalog/model.ts', 'src/lib/catalog/demo-source.ts', 'src/lib/catalog/demo-view.ts', 'src/lib/catalog/repository.ts']) {
    const source = await read(path);
    assert.doesNotMatch(source, /\b(?:Availability|availability|variantAvailability|available)\s*[?:;]/);
  }
  const app = await read('src/App.tsx');
  assert.doesNotMatch(app, /Stock availability is unverified|canAddDemo|\.availability/);
  assert.match(app, /Demonstration only — content and prices unverified; ordering unavailable/);
  assert.match(app, /<button disabled[^>]*>\{t\('checkout'\)\}<\/button>/);
});
