import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');

function imageTag(source, alt) {
  const tags = app.match(/<(?:motion\.)?img\b[^>]*\/>/g) ?? [];
  const matching = tags.filter(tag => tag.includes(`src="${source}"`) && tag.includes(`alt="${alt}"`));
  assert.equal(matching.length, 1, `Une image attendue pour ${source} (${alt})`);
  return matching[0];
}

test('image d’accueil : JPEG d’origine, dimensions et priorité explicites', async () => {
  const image = imageTag('/images/hero-door.jpg', 'La Dolce Maison perfume');
  assert.match(image, /width=\{1024\}/);
  assert.match(image, /height=\{1536\}/);
  assert.match(image, /loading="eager"/);
  assert.match(image, /fetchPriority="high"/);
  assert.match(image, /object-cover object-\[72%_center\]/);
  assert.equal((await stat(new URL('../public/images/hero-door.jpg', import.meta.url))).isFile(), true);
});

test('images de sections hors écran : dimensions connues et chargement différé', async () => {
  for (const [src, alt, width, height] of [
    ['/images/story-woman.jpg', 'Maison', 434, 650],
    ['/images/story-woman.jpg', '', 434, 650],
    ['/images/atelier.jpg', 'Atelier', 940, 627],
    ['/images/collection-floral.jpg', '', 433, 650],
  ]) {
    const image = imageTag(src, alt);
    assert.ok(image.includes(`width={${width}}`), `${src} largeur`);
    assert.ok(image.includes(`height={${height}}`), `${src} hauteur`);
    assert.match(image, /loading="lazy"/);
    assert.match(image, /object-cover/);
    assert.equal((await stat(new URL(`../public${src}`, import.meta.url))).isFile(), true);
  }
});

test('cartes du catalogue : chargement différé préservé', () => {
  assert.match(app, /<img src=\{p\.img\}[^>]*loading="lazy"\s*\/>/);
  assert.match(app, /aspect-\[4\/5\]/);
});
