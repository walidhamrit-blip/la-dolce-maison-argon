import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('responsive : viewport et commandes de navigation conservés dans les deux directions', () => {
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1\.0"/);
  assert.match(app, /document\.documentElement\.dir = ar \? 'rtl' : 'ltr'/);
  assert.match(app, /xl:hidden p-2 shrink-0/);
  assert.equal((app.match(/hidden xl:flex items-center/g) ?? []).length, 2);
  assert.match(app, /xl:hidden overflow-hidden border-t/);
  for (const label of ['menu', 'Language', 'wishlist', 'cart']) {
    assert.ok(app.includes(`aria-label="${label}"`), `commande ${label} conservée`);
  }
  assert.match(app, /text-center min-w-0 flex-1 sm:flex-none sm:shrink-0/);
  assert.match(app, /block sm:inline italic text-\[#B9975B\]/);
});

test('responsive : sous-titre du logo lisible et capable de revenir à la ligne sur mobile', () => {
  const subtitle = app.match(/<div className="([^"]+)"\>\{t\('tagline'\)\}<\/div>/);
  assert.ok(subtitle, 'sous-titre du logo absent');
  assert.ok(subtitle[1].includes('max-sm:text-[10px]'));
  assert.ok(subtitle[1].includes('sm:text-[9px]'));
  assert.ok(!subtitle[1].includes('max-sm:whitespace-nowrap'));
});

test('responsive : panneau panier défilable et centrage physique identique en RTL et LTR', () => {
  assert.match(app, /fixed top-0 bottom-0 z-\[86\] w-full max-w-\[420px\] overflow-y-auto/);
  assert.match(app, /flex-1 min-h-0 overflow-y-auto p-5/);
  assert.match(app, /style=\{\{insetInlineEnd:0\}\}/);
  assert.match(app, /fixed bottom-6 left-1\/2 -translate-x-1\/2 z-\[95\] max-w-\[92vw\]/);
  assert.match(app, /<span className="min-w-0">\{message\}<\/span>/);
  assert.ok(app.includes("toast&&<CartToast message={toast} cartLabel={t('cart')} onOpenCart={()=>setCartOpen(true)} inDrawer/>"));
  assert.match(app, /toast&&!cartOpen&&<CartToast message=\{toast\}/);
  assert.equal((app.match(/left-1\/2 -translate-x-1\/2/g) ?? []).length, 2);
  assert.doesNotMatch(app, /left-1\/2 -translate-x-1\/2 rtl:translate-x-1\/2/);
});
