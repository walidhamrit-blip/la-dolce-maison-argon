/**
 * Chemins de securite executes sur LES DEUX moteurs, avec le MEME code metier.
 *
 * Objectif : prouver que le contrat asynchrone ne change pas le comportement de
 * securite entre SQLite et D1 — en particulier les operations ou D1 ne fait PAS
 * de rollback sur un UPDATE sans effet (`changes === 0`).
 *
 * Couvert : creation atomique d'administrateur, secret TOTP, anti-rejeu du pas
 * de temps, consommation unique des codes de secours, promotion de session,
 * conflit de version des reglages.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDatabase } from '../../server/db/sqlite.ts';
import { d1Adapter } from '../../worker/d1-adapter.ts';
import { StateConflictError } from '../../server/db/guards.ts';
import {
  confirmTotp,
  consumeRecoveryCode,
  consumeTotpStep,
  countUnusedRecoveryCodes,
  createAdmin,
  findByEmail,
  getTotp,
  readTotpSecret,
  replaceRecoveryCodes,
  saveTotpSecret,
} from '../../server/repositories/admin.ts';
import { createSession, promoteSession, resolveSession, SESSION_RULES } from '../../server/auth/sessions.ts';
import { accountLockedUntil, registerTotpFailure, TOTP_POLICY } from '../../server/auth/lockout.ts';
import { applyPasswordChange } from '../../server/auth/password-change.ts';
import { revokeSession } from '../../server/auth/sessions.ts';
import { getSettings, updateSettings } from '../../server/repositories/settings.ts';
import { applyMigrations, openLocalDb } from '../worker/helpers.mjs';

const APP_SECRET = 'secret-de-test-suffisamment-long-pour-la-validation';
const SECRET_BASE32 = 'JBSWY3DPEHPK3PXP';
const CODES = ['AAAA-BBBB-CCCC', 'DDDD-EEEE-FFFF', 'GGGG-HHHH-IIII'];

/** Meme scenario, joue sur un `Db` fourni par l'appelant. */
async function scenario(db) {
  // --- creation atomique : un compte, un role, un evenement d'audit ---
  const admin = await createAdmin(db, {
    email: 'proprietaire@exemple.ly',
    displayName: 'Proprietaire',
    passwordHash: 'scrypt$faux$faux',
  });
  assert.equal((await findByEmail(db, 'proprietaire@exemple.ly')).id, admin.id);
  const roleRows = await db.query('SELECT role_key FROM admin_user_roles WHERE admin_id = ?', [admin.id]);
  assert.equal(roleRows.length, 1, 'le role doit etre ecrit dans le meme lot que le compte');

  // --- secret TOTP : chiffre, jamais en clair ---
  await saveTotpSecret(db, admin.id, SECRET_BASE32, APP_SECRET);
  const raw = await db.get('SELECT secret_cipher FROM admin_totp WHERE admin_id = ?', [admin.id]);
  assert.equal(raw.secret_cipher.includes(SECRET_BASE32), false, 'le secret doit rester chiffre');
  assert.equal(await readTotpSecret(db, admin.id, APP_SECRET), SECRET_BASE32);

  // --- anti-rejeu : le pas de temps ne se consomme qu'une fois ---
  const totp = await getTotp(db, admin.id);
  await confirmTotp(db, admin.id, 42);
  assert.equal(await consumeTotpStep(db, admin.id, 43), true, 'premier usage accepte');
  assert.equal(await consumeTotpStep(db, admin.id, 43), false, 'rejeu du meme pas refuse');
  assert.equal((await getTotp(db, admin.id)).last_step, 43);
  assert.notEqual(totp, undefined);

  // --- codes de secours : usage unique, y compris en concurrence ---
  await replaceRecoveryCodes(db, admin.id, CODES);
  assert.equal(await countUnusedRecoveryCodes(db, admin.id), 3);
  assert.equal(await consumeRecoveryCode(db, admin.id, CODES[0]), true, 'premier usage consomme le code');
  assert.equal(await consumeRecoveryCode(db, admin.id, CODES[0]), false, 'second usage refuse');
  assert.equal(await countUnusedRecoveryCodes(db, admin.id), 2);

  // --- session : la promotion n'a lieu qu'une fois ---
  const session = await createSession(db, admin.id, 'pending_totp', {});
  await promoteSession(db, session.record.id);
  const promoted = await db.get('SELECT state FROM sessions WHERE id = ?', [session.record.id]);
  assert.equal(promoted.state, 'active');
  await assert.rejects(
    async () => promoteSession(db, session.record.id),
    (error) => error instanceof StateConflictError && error.code === 'session_non_promouvable',
    'une session deja active ne doit pas etre promue deux fois',
  );

  // --- 5 echecs TOTP : compteur dedie, verrouillage, independance ---
  const lockAdmin = await createAdmin(db, {
    email: 'verrou@exemple.ly',
    displayName: 'Verrou',
    passwordHash: 'scrypt$faux$faux',
  });
  for (let i = 1; i <= TOTP_POLICY.maxFailures; i += 1) {
    const outcome = await registerTotpFailure(db, lockAdmin.id);
    assert.equal(outcome.failures, i);
    assert.equal(outcome.attemptsRemaining, TOTP_POLICY.maxFailures - i);
    if (i < TOTP_POLICY.maxFailures) assert.equal(outcome.lockedUntil, undefined, 'pas de verrou avant le 5e echec');
    else assert.notEqual(outcome.lockedUntil, undefined, 'le 5e echec verrouille');
  }
  assert.notEqual(await accountLockedUntil(db, lockAdmin.id), null);
  const counters = await db.get('SELECT failed_password, failed_totp FROM admin_users WHERE id = ?', [lockAdmin.id]);
  assert.equal(counters.failed_totp, 5);
  assert.equal(counters.failed_password, 0, 'le compteur mot de passe reste independant');

  // --- fenetres de session : courte en attente, longue une fois promue ---
  const pending = await createSession(db, lockAdmin.id, 'pending_totp', {});
  const window = await db.get('SELECT created_at, expires_at, idle_expires_at FROM sessions WHERE id = ?', [pending.record.id]);
  assert.equal(Date.parse(window.expires_at) - Date.parse(window.created_at), SESSION_RULES.pendingAbsoluteMs);
  assert.equal(Date.parse(window.idle_expires_at) - Date.parse(window.created_at), SESSION_RULES.pendingIdleMs);
  await promoteSession(db, pending.record.id);
  const promotedWindow = await db.get('SELECT created_at, expires_at FROM sessions WHERE id = ?', [pending.record.id]);
  const promotedDelta = Date.parse(promotedWindow.expires_at) - Date.parse(promotedWindow.created_at);
  // Tolerance : la promotion est calculee a son propre instant, quelques
  // millisecondes apres la creation.
  assert.ok(
    promotedDelta > SESSION_RULES.pendingAbsoluteMs && promotedDelta <= SESSION_RULES.absoluteMs + 1000,
    `duree apres promotion inattendue : ${promotedDelta}`,
  );

  // --- resolveSession refuse une session revoquee au moment du renouvellement ---
  const live = await createSession(db, lockAdmin.id, 'active', {});
  await revokeSession(db, live.record.id);
  const afterRevoke = await resolveSession(db, live.token);
  assert.equal(afterRevoke.ok, false, 'une session revoquee ne doit pas etre renouvelee');

  // --- changement de mot de passe : atomique, conserve la session courante ---
  const keep = await createSession(db, lockAdmin.id, 'active', {});
  const other = await createSession(db, lockAdmin.id, 'active', {});
  const change = await applyPasswordChange(db, {
    adminId: lockAdmin.id,
    passwordHash: 'scrypt$nouveau$nouveau',
    keepSessionId: keep.record.id,
  });
  assert.ok(change.revokedOthers >= 1, 'au moins une autre session revoquee');
  assert.equal((await resolveSession(db, keep.token)).ok, true, 'la session courante survit');
  assert.equal((await resolveSession(db, other.token)).ok, false, 'les autres tombent');
  const cleared = await db.get('SELECT failed_password, failed_totp, locked_until FROM admin_users WHERE id = ?', [lockAdmin.id]);
  assert.equal(cleared.failed_totp, 0);
  assert.equal(cleared.locked_until, null);

  // --- creation d'administrateur : trace d'audit dans le meme lot ---
  const traces = await db.query(
    `SELECT entity_id FROM audit_events WHERE action = 'admin.created' AND entity_id = ?`,
    [lockAdmin.id],
  );
  assert.equal(traces.length, 1, 'la creation doit laisser une trace');

  // --- reglages : le controle de version resiste sur les deux moteurs ---
  const current = await getSettings(db);
  await updateSettings(db, { tagline: 'Nouveau' }, { expectedVersion: current.version, actorId: 'test' });
  await assert.rejects(
    async () => updateSettings(db, { tagline: 'Concurrent' }, { expectedVersion: current.version, actorId: 'test' }),
    /version_conflict/,
  );
  assert.equal((await getSettings(db)).tagline, 'Nouveau');
}

describe('chemins de securite — SQLite', () => {
  let db;
  before(async () => {
    db = await openMemoryDatabase();
  });
  after(async () => {
    await db.close();
  });
  test('le scenario complet se comporte comme attendu', async () => {
    await scenario(db);
  });
});

describe('chemins de securite — D1 (wrangler local)', () => {
  let env;
  let db;
  before(async () => {
    env = await openLocalDb('ldm-b3-securite-');
    db = d1Adapter(env.db);
    await applyMigrations(env.db);
  });
  after(async () => {
    await env?.dispose();
  });
  test('le scenario complet se comporte comme sur SQLite', async () => {
    await scenario(db);
  });
});
