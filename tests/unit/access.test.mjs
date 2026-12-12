/**
 * Vérification des jetons Cloudflare Access.
 *
 * Les jetons sont fabriqués ici avec une vraie paire RSA : le test prouve donc
 * que la signature est réellement vérifiée, et pas seulement que l'en-tête est
 * présent. Aucun appel réseau : les JWKS sont injectées.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyAccessJwt } from '../../server/auth/access.ts';

const TEAM = 'equipe.exemple.cloudflareaccess.com';
const AUD = 'aud-de-test';

const base64url = (bytes) =>
  Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function encodeSegment(value) {
  return base64url(Buffer.from(JSON.stringify(value), 'utf8'));
}

async function makeKeyPair(kid) {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: 'RS256', use: 'sig' } };
}

async function signJwt(privateKey, kid, claims, { alg = 'RS256' } = {}) {
  const header = encodeSegment({ alg, kid, typ: 'JWT' });
  const payload = encodeSegment(claims);
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
}

function validClaims(overrides = {}) {
  return {
    iss: `https://${TEAM}`,
    aud: AUD,
    exp: Math.floor(Date.now() / 1000) + 300,
    sub: 'user-1',
    email: 'proprietaire@exemple.ly',
    ...overrides,
  };
}

test('un jeton correctement signé est accepté', async () => {
  const { privateKey, jwk } = await makeKeyPair('kid-1');
  const token = await signJwt(privateKey, 'kid-1', validClaims());
  const result = await verifyAccessJwt(token, { teamDomain: TEAM, aud: AUD, jwks: { keys: [jwk] } });
  assert.equal(result.ok, true);
  assert.equal(result.identity.email, 'proprietaire@exemple.ly');
});

test('une signature fabriquée avec une autre clé est refusée', async () => {
  const real = await makeKeyPair('kid-1');
  const attacker = await makeKeyPair('kid-1');
  const token = await signJwt(attacker.privateKey, 'kid-1', validClaims());
  const result = await verifyAccessJwt(token, { teamDomain: TEAM, aud: AUD, jwks: { keys: [real.jwk] } });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'signature');
});

test('un jeton falsifié après signature est refusé', async () => {
  const { privateKey, jwk } = await makeKeyPair('kid-1');
  const token = await signJwt(privateKey, 'kid-1', validClaims());
  const [header, , signature] = token.split('.');
  const forged = encodeSegment(validClaims({ email: 'attaquant@exemple.ly' }));
  const result = await verifyAccessJwt(`${header}.${forged}.${signature}`, {
    teamDomain: TEAM,
    aud: AUD,
    jwks: { keys: [jwk] },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'signature');
});

test('les champs exp, aud et iss sont contrôlés', async () => {
  const { privateKey, jwk } = await makeKeyPair('kid-1');
  const opts = { teamDomain: TEAM, aud: AUD, jwks: { keys: [jwk] }, clockToleranceSeconds: 0 };

  const expired = await signJwt(privateKey, 'kid-1', validClaims({ exp: Math.floor(Date.now() / 1000) - 600 }));
  assert.equal((await verifyAccessJwt(expired, opts)).reason, 'expired');

  const wrongAud = await signJwt(privateKey, 'kid-1', validClaims({ aud: 'autre-application' }));
  assert.equal((await verifyAccessJwt(wrongAud, opts)).reason, 'audience');

  const wrongIss = await signJwt(privateKey, 'kid-1', validClaims({ iss: 'https://autre.exemple.com' }));
  assert.equal((await verifyAccessJwt(wrongIss, opts)).reason, 'issuer');
});

test('les algorithmes faibles et les jetons absents sont refusés', async () => {
  const { privateKey, jwk } = await makeKeyPair('kid-1');
  const opts = { teamDomain: TEAM, aud: AUD, jwks: { keys: [jwk] } };

  const noneAlg = await signJwt(privateKey, 'kid-1', validClaims(), { alg: 'none' });
  assert.equal((await verifyAccessJwt(noneAlg, opts)).reason, 'algorithm');

  assert.equal((await verifyAccessJwt(undefined, opts)).reason, 'absent');
  assert.equal((await verifyAccessJwt('a.b', opts)).reason, 'malformed');
});

test('une clé inconnue parmi plusieurs est refusée', async () => {
  const first = await makeKeyPair('kid-1');
  const second = await makeKeyPair('kid-2');
  const token = await signJwt(second.privateKey, 'kid-inconnu', validClaims());
  const result = await verifyAccessJwt(token, {
    teamDomain: TEAM,
    aud: AUD,
    jwks: { keys: [first.jwk, second.jwk] },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'key');
});
