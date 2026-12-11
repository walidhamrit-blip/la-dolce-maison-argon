import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';

test('rendu initial du catalogue : chargement explicite et démonstration identifiable', async () => {
  const server = await createServer({ server: { middlewareMode: true }, logLevel: 'silent' });
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.tsx');
    const html = renderToString(React.createElement(App));
    assert.match(html, /Loading the demonstration catalogue/);
    assert.match(html, /Demonstration only — content and prices unverified; ordering unavailable/);
    assert.doesNotMatch(html, /Stock availability is unverified/);
    assert.doesNotMatch(html, /The demonstration catalogue is unavailable/);
  } finally { await server.close(); }
});

test('fiche rapide : étoiles remplies selon la note réelle', async () => {
  const server = await createServer({ server: { middlewareMode: true }, logLevel: 'silent' });
  try {
    const { RatingStars } = await server.ssrLoadModule('/src/App.tsx');
    for (const [rating, filled] of [[0, 0], [4, 4], [5, 5]]) {
      const html = renderToStaticMarkup(React.createElement(RatingStars, { rating }));
      assert.equal((html.match(/<svg/g) ?? []).length, 5);
      assert.equal((html.match(/fill-\[#C6A15B\]/g) ?? []).length, filled);
      assert.equal((html.match(/fill-none/g) ?? []).length, 5 - filled);
    }
    const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
    assert.match(app, /<RatingStars rating=\{quick\.rating\}\/>/);
  } finally { await server.close(); }
});

test('quiz sans résultat : message bilingue et action de reprise commune', async () => {
  const server = await createServer({ server: { middlewareMode: true }, logLevel: 'silent' });
  try {
    const { QuizUnavailable } = await server.ssrLoadModule('/src/App.tsx');
    for (const [message, retryLabel] of [
      ['Result currently unavailable', 'Retake'],
      ['النتيجة غير متاحة حالياً', 'أعدوا المحاولة'],
    ]) {
      let called = 0;
      const props = { message, retryLabel, onRetry: () => { called++; } };
      const element = QuizUnavailable(props);
      const html = renderToStaticMarkup(element);
      assert.ok(html.includes(message));
      assert.ok(html.includes(retryLabel));
      assert.match(html, /role="status"/);
      const button = React.Children.toArray(element.props.children).find(child => child.type === 'button');
      assert.ok(button);
      button.props.onClick();
      assert.equal(called, 1);
    }
    const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
    assert.match(app, /const restartQuiz=\(\)=>\{setQuizStep\(0\);setQuizAns\(\[\]\);\};/);
    assert.match(app, /<button onClick=\{restartQuiz\}[^>]*>\{t\('quizAgain'\)\}<\/button>/);
    assert.match(app, /<QuizUnavailable[^>]+retryLabel=\{t\('quizAgain'\)\} onRetry=\{restartQuiz\}\/>/);
  } finally { await server.close(); }
});
