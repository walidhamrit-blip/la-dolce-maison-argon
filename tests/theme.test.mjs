import test from 'node:test';
import assert from 'node:assert/strict';
import { getInitialTheme, resolveTheme, saveTheme, THEME_STORAGE_KEY } from '../src/lib/theme.ts';

test('thème : choix enregistré prioritaire, préférence système sinon', () => {
  assert.equal(resolveTheme(null, true), 'dark');
  assert.equal(resolveTheme(null, false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('invalid', true), 'dark');
  assert.equal(resolveTheme('invalid', false), 'light');
});

test('thème : accès au stockage indisponible sans bloquer le rendu', () => {
  const original = globalThis.window;
  try {
    globalThis.window = {
      get localStorage() { throw new Error('storage blocked'); },
      matchMedia: () => ({ matches: true }),
    };
    assert.equal(getInitialTheme(), 'dark');
    assert.doesNotThrow(() => saveTheme('light'));
    const values = new Map();
    globalThis.window = {
      localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
      matchMedia: () => ({ matches: false }),
    };
    saveTheme('dark');
    assert.equal(values.get(THEME_STORAGE_KEY), 'dark');
    assert.equal(getInitialTheme(), 'dark');
  } finally {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  }
});

test('interface : sélecteur accessible et initialisation avant montage', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const main = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(app, /aria-pressed=\{theme==='dark'\}/);
  assert.match(app, /saveTheme\(next\)/);
  assert.match(app, /<Sun size=\{19\}\/>:<Moon size=\{19\}\/>/);
  assert.match(main, /document\.documentElement\.dataset\.theme = getInitialTheme\(\)/);
  assert.match(app, /className="theme-page[^\"]*" data-theme=\{theme\}/);
  assert.match(css, /\.theme-page\[data-theme="dark"\] \.theme-panel/);
  assert.match(css, /\.theme-page\[data-theme="dark"\] \.theme-quiz/);
  assert.match(app, /className="theme-hero-image w-full/);
  assert.match(css, /\.theme-page\[data-theme="dark"\] \.theme-hero-image \{ filter: brightness\(0\.72\); \}/);
});
