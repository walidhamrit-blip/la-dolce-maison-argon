/** Validation : aucune donnée invalide n'entre en base. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  requiredString,
  optionalString,
  integer,
  hexColor,
  slug,
  optionalEmail,
  assertAllowedKeys,
  escapeLike,
  LIMITS,
} from '../../server/http/validate.ts';

test('requiredString refuse les types non texte et respecte les bornes', async () => {
  await assert.rejects(async () => requiredString({ a: 12 }, 'a'), /doit être un texte/);
  await assert.rejects(async () => requiredString({ a: '' }, 'a'), /entre 1 et/);
  await assert.rejects(async () => requiredString({ a: 'x'.repeat(LIMITS.mediumText + 1) }, 'a'), /entre 1 et/);
  assert.equal(requiredString({ a: '  bonjour  ' }, 'a'), 'bonjour');
});

test('hexColor accepte uniquement les couleurs à 6 chiffres hexadécimaux', async () => {
  assert.equal(hexColor({ c: '#C6A15B' }, 'c'), '#C6A15B');
  await assert.rejects(async () => hexColor({ c: 'red' }, 'c'), /format/);
  await assert.rejects(async () => hexColor({ c: '#FFF' }, 'c'), /format/);
  await assert.rejects(async () => hexColor({ c: '#C6A15B; background:url(x)' }, 'c'), /format|entre/);
});

test('slug refuse majuscules et caractères spéciaux', async () => {
  assert.equal(slug({ s: 'oud-imperial' }, 's'), 'oud-imperial');
  await assert.rejects(async () => slug({ s: 'Oud Impérial' }, 's'), /format/);
});

test('integer borne les valeurs', async () => {
  assert.equal(integer({ n: 5 }, 'n', { min: 1, max: 10 }), 5);
  await assert.rejects(async () => integer({ n: 11 }, 'n', { min: 1, max: 10 }), /entier/);
  await assert.rejects(async () => integer({ n: 1.5 }, 'n', { min: 1, max: 10 }), /entier/);
});

test('assertAllowedKeys refuse les champs inconnus', async () => {
  await assert.rejects(async () => assertAllowedKeys({ a: 1, intrusion: true }, ['a']), /non reconnu/);
});

test('optionalEmail valide un format raisonnable', async () => {
  assert.equal(optionalEmail({ e: 'contact@exemple.ly' }, 'e'), 'contact@exemple.ly');
  await assert.rejects(async () => optionalEmail({ e: 'pas-un-email' }, 'e'), /format/);
  assert.equal(optionalEmail({}, 'e'), undefined);
});

test('escapeLike neutralise les jokers de recherche', async () => {
  assert.equal(escapeLike('100%_test'), '100\\%\\_test');
  assert.equal(escapeLike('a\\b'), 'a\\\\b');
});

test('optionalString tronque les vides sans inventer de valeur', async () => {
  assert.equal(optionalString({ x: '   ' }, 'x'), '');
  assert.equal(optionalString({ x: undefined }, 'x'), undefined);
});
