/** Mots de passe, chiffrement des secrets et TOTP (vecteurs RFC 6238). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, checkPasswordPolicy, verifyAgainstDummy } from '../../server/auth/password.ts';
import { sealSecret, openSecret } from '../../server/auth/crypto.ts';
import { verifyTotp, provisioningUri, qrDataUrl, generateRecoveryCodes } from '../../server/auth/totp.ts';
import { TEST_SECRET } from '../helpers/app.mjs';

/** Secret de test RFC 6238 : "12345678901234567890" en Base32. */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('le hachage produit une empreinte scrypt vérifiable et unique', async () => {
  const a = await hashPassword('un-mot-de-passe-solide-2026');
  const b = await hashPassword('un-mot-de-passe-solide-2026');
  assert.notEqual(a, b, 'le sel doit différer à chaque hachage');
  assert.match(a, /^scrypt\$32768\$8\$1\$/);
  assert.equal(a.includes('un-mot-de-passe-solide-2026'), false, 'aucun mot de passe en clair');
  assert.equal(await verifyPassword('un-mot-de-passe-solide-2026', a), true);
  assert.equal(await verifyPassword('mauvais-mot-de-passe', a), false);
});

test('une empreinte altérée est refusée', async () => {
  const hash = await hashPassword('mot-de-passe-de-test-123');
  assert.equal(await verifyPassword('mot-de-passe-de-test-123', `${hash}x`), false);
  assert.equal(await verifyPassword('mot-de-passe-de-test-123', 'pas-une-empreinte'), false);
});

test('la vérification factice ne révèle rien et fonctionne', async () => {
  await assert.doesNotReject(() => verifyAgainstDummy('n-importe-quoi'));
});

test('la politique de mot de passe refuse les cas faibles', async () => {
  assert.equal(checkPasswordPolicy('court').ok, false);
  assert.equal(checkPasswordPolicy('123456789012').ok, false, 'mot de passe courant');
  assert.equal(checkPasswordPolicy('aaaaaaaaaaaaaa').ok, false, 'caractère répété');
  assert.equal(checkPasswordPolicy('0123456789ab').ok, false, 'suite de chiffres');
  assert.equal(checkPasswordPolicy('Azertyuiopqs').ok, false, 'suite clavier');
  assert.equal(checkPasswordPolicy('Oud-Damas-2016!x').ok, true);
});

test('le secret TOTP est chiffré et le déchiffrement est authentifié', async () => {
  const sealed = sealSecret(RFC_SECRET, TEST_SECRET);
  assert.notEqual(sealed.cipher, RFC_SECRET);
  assert.equal(openSecret(sealed, TEST_SECRET), RFC_SECRET);
  await assert.rejects(async () => openSecret(sealed, 'un-autre-secret-de-32-caracteres-minimum'), /unable to authenticate|bad decrypt/i);
  await assert.rejects(async () => openSecret({ ...sealed, tag: sealed.tag.slice(0, -2) + 'AA' }, TEST_SECRET));
});

test('TOTP conforme aux vecteurs RFC 6238', async () => {
  const now = 59_000;
  const result = verifyTotp(RFC_SECRET, 'test', '287082', 0, now);
  assert.equal(result.ok, true, 'T=59s doit donner 287082');
  assert.equal(verifyTotp(RFC_SECRET, 'test', '000000', 0, now).ok, false);
  assert.equal(verifyTotp(RFC_SECRET, 'test', 'abcdef', 0, now).reason, 'format');
  assert.equal(verifyTotp(RFC_SECRET, 'test', '28708', 0, now).reason, 'format');
});

test('le rejeu d’un code déjà consommé est refusé', async () => {
  const now = 59_000;
  const first = verifyTotp(RFC_SECRET, 'test', '287082', 0, now);
  assert.equal(first.ok, true);
  const replay = verifyTotp(RFC_SECRET, 'test', '287082', first.step, now);
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'replay');
});

test('la fenêtre tolère un décalage de ±1 pas', async () => {
  // Code de T=59s présenté à T=89s (un pas plus tard) : accepté.
  assert.equal(verifyTotp(RFC_SECRET, 'test', '287082', 0, 89_000).ok, true);
  // Code de T=59s présenté à T=149s (trois pas plus tard) : refusé.
  assert.equal(verifyTotp(RFC_SECRET, 'test', '287082', 0, 149_000).ok, false);
});

test('l’URI otpauth et le QR code sont générés localement', async () => {
  const uri = provisioningUri(RFC_SECRET, 'proprietaire@exemple.ly');
  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.match(uri, /issuer=La%20Dolce%20Maison/);
  assert.match(uri, /digits=6/);
  assert.match(uri, /period=30/);
  const qr = await qrDataUrl(RFC_SECRET, 'proprietaire@exemple.ly');
  assert.match(qr, /^data:image\/png;base64,/);
  assert.ok(qr.length > 1000, 'le QR doit contenir une image réelle');
});

test('les codes de secours sont uniques et lisibles', async () => {
  const codes = generateRecoveryCodes(10);
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/, 'sans caractères ambigus ni I/O/0/1');
  }
  assert.equal(new Set(generateRecoveryCodes(10)).size, 10, 'deux appels ne doivent pas se recouper');
});
