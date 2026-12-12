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

test('requiredString refuse les types non texte et respecte les bornes', () => {
  assert.throws(() => requiredString({ a: 12 }, 'a'), /doit être un texte/);
  assert.throws(() => requiredString({ a: '' }, 'a'), /entre 1 et/);
  assert.throws(() => requiredString({ a: 'x'.repeat(LIMITS.mediumText + 1) }, 'a'), /entre 1 et/);
  assert.equal(requiredString({ a: '  bonjour  ' }, 'a'), 'bonjour');
});

test('hexColor accepte uniquement les couleurs à 6 chiffres hexadécimaux', () => {
  assert.equal(hexColor({ c: '#C6A15B' }, 'c'), '#C6A15B');
  assert.throws(() => hexColor({ c: 'red' }, 'c'), /format/);
  assert.throws(() => hexColor({ c: '#FFF' }, 'c'), /format/);
  assert.throws(() => hexColor({ c: '#C6A15B; background:url(x)' }, 'c'), /format|entre/);
});

test('slug refuse majuscules et caractères spéciaux', () => {
  assert.equal(slug({ s: 'oud-imperial' }, 's'), 'oud-imperial');
  assert.throws(() => slug({ s: 'Oud Impérial' }, 's'), /format/);
});

test('integer borne les valeurs', () => {
  assert.equal(integer({ n: 5 }, 'n', { min: 1, max: 10 }), 5);
  assert.throws(() => integer({ n: 11 }, 'n', { min: 1, max: 10 }), /entier/);
  assert.throws(() => integer({ n: 1.5 }, 'n', { min: 1, max: 10 }), /entier/);
});

test('assertAllowedKeys refuse les champs inconnus', () => {
  assert.throws(() => assertAllowedKeys({ a: 1, intrusion: true }, ['a']), /non reconnu/);
});

test('optionalEmail valide un format raisonnable', () => {
  assert.equal(optionalEmail({ e: 'contact@exemple.ly' }, 'e'), 'contact@exemple.ly');
  assert.throws(() => optionalEmail({ e: 'pas-un-email' }, 'e'), /format/);
  assert.equal(optionalEmail({}, 'e'), undefined);
});

test('escapeLike neutralise les jokers de recherche', () => {
  assert.equal(escapeLike('100%_test'), '100\\%\\_test');
  assert.equal(escapeLike('a\\b'), 'a\\\\b');
});

test('optionalString tronque les vides sans inventer de valeur', () => {
  assert.equal(optionalString({ x: '   ' }, 'x'), '');
  assert.equal(optionalString({ x: undefined }, 'x'), undefined);
});
