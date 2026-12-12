import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { T } from '../src/lib/data.ts';

test('titres arabes dans leurs sections, libellés anglais inchangés', async () => {
  assert.equal(`${T.heroTitle1.ar} ${T.heroTitle2.ar}`, 'لا دولتشي ميزون');
  assert.equal(T.collectionsTitle.ar, 'أربعة عوالم وتوقيع واحد');
  assert.equal(T.heroTitle1.en, 'La Dolce');
  assert.equal(T.heroTitle2.en, 'Maison');
  assert.equal(T.collectionsTitle.en, 'Four worlds, one signature');

  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /<h1 className=\{`font-display mt-6 \$\{ar \? 'self-center text-center [^']+' : 'leading-\[0\.9\][^']+'\}`\}>[\s\S]*?t\('heroTitle1'\)[\s\S]*?t\('heroTitle2'\)[\s\S]*?<\/h1>/);
  assert.match(app, /<section id="collections"[\s\S]*?<div dir=\{ar\?'rtl':'ltr'\} className="max-w-7xl mx-auto w-full[^\"]*flex flex-wrap[^\"]*">[\s\S]*?<h2[^>]*>\{t\('collectionsTitle'\)\}<\/h2>/);
});
