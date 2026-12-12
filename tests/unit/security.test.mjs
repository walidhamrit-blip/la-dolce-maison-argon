/** Protections HTTP : origine, en-têtes, limiteur. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../../server/http/rate-limit.ts';

test('le limiteur bloque au-delà de la limite dans la fenêtre', async () => {
  const limiter = createRateLimiter(3, 60_000);
  assert.equal(limiter.hit('a'), true);
  assert.equal(limiter.hit('a'), true);
  assert.equal(limiter.hit('a'), true);
  assert.equal(limiter.hit('a'), false);
  assert.equal(limiter.hit('b'), true, 'les clés sont indépendantes');
  limiter.reset();
  assert.equal(limiter.hit('a'), true, 'reset vide les compteurs');
});

test('la fenêtre expire', async () => {
  const limiter = createRateLimiter(1, 30);
  assert.equal(limiter.hit('x'), true);
  assert.equal(limiter.hit('x'), false);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(limiter.hit('x'), true);
});
