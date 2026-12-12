/** Sessions, verrouillage et permissions : règles confirmées par le propriétaire. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openMemoryDatabase } from '../../server/db/sqlite.ts';
import {
  createSession,
  resolveSession,
  resolvePendingSession,
  promoteSession,
  revokeSession,
  revokeAllSessions,
  listSessions,
  SESSION_RULES,
} from '../../server/auth/sessions.ts';
import { checkLockout, registerPasswordFailure, clearFailures, recordAttempt, LOCKOUT } from '../../server/auth/lockout.ts';
import { createAdmin, permissionsFor, rolesFor, countActiveOwners, setAdminActive, findByEmail } from '../../server/repositories/admin.ts';
import { hashPassword } from '../../server/auth/password.ts';

async function seedAdmin(db, email = 'proprietaire@exemple.ly') {
  const passwordHash = await hashPassword('MotDePasse-Solide-2026');
  return await createAdmin(db, { email, displayName: 'Propriétaire', passwordHash });
}

test('les règles de session sont celles confirmées : 8 h et 30 min', async () => {
  assert.equal(SESSION_RULES.absoluteMs, 8 * 60 * 60 * 1000);
  assert.equal(SESSION_RULES.idleMs, 30 * 60 * 1000);
});

test('une session pending_totp n’ouvre aucun accès', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const { token, record } = await createSession(db, admin.id, 'pending_totp', {});
  assert.equal(record.state, 'pending_totp');
  const resolved = await resolveSession(db, token);
  assert.equal(resolved.ok, false, 'une session en attente ne doit jamais être valide');
  assert.ok(await resolvePendingSession(db, token), 'mais elle reste utilisable pour vérifier le code');
  await db.close();
});

test('une session promue donne accès puis expire par inactivité', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const now = Date.now();
  const { token, record } = await createSession(db, admin.id, 'pending_totp', {}, now);
  await promoteSession(db, record.id);

  const ok = await resolveSession(db, token, now + 1000);
  assert.equal(ok.ok, true);

  // 31 minutes plus tard : inactivité dépassée.
  const idle = await resolveSession(db, token, now + 31 * 60 * 1000);
  assert.equal(idle.ok, false);
  assert.equal(idle.reason, 'idle');
  await db.close();
});

test('la durée absolue de 8 h est appliquée même en usage continu', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const now = Date.now();
  const { token, record } = await createSession(db, admin.id, 'pending_totp', {}, now);
  await promoteSession(db, record.id);
  // Activité toutes les 10 minutes pendant 9 heures.
  let t = now;
  let lastOk = true;
  for (let i = 0; i < 54; i++) {
    t += 10 * 60 * 1000;
    const result = await resolveSession(db, token, t);
    if (!result.ok) {
      lastOk = false;
      assert.ok(['expired', 'idle'].includes(result.reason));
      break;
    }
  }
  assert.equal(lastOk, false, 'la session doit finir par expirer');
  await db.close();
});

test('la révocation est immédiate', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const { token, record } = await createSession(db, admin.id, 'active', {});
  assert.equal((await resolveSession(db, token)).ok, true);
  await revokeSession(db, record.id);
  const after = await resolveSession(db, token);
  assert.equal(after.ok, false);
  assert.equal(after.reason, 'revoked');
  await db.close();
});

test('un jeton inconnu est refusé', async () => {
  const db = await openMemoryDatabase();
  await seedAdmin(db);
  assert.equal((await resolveSession(db, 'jeton-inexistant-mais-suffisamment-long')).ok, false);
  await db.close();
});

test('la révocation globale conserve la session courante', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const a = await createSession(db, admin.id, 'active', {});
  const b = await createSession(db, admin.id, 'active', {});
  const revoked = await revokeAllSessions(db, admin.id, a.record.id);
  assert.equal(revoked, 1);
  assert.equal((await resolveSession(db, a.token)).ok, true);
  assert.equal((await resolveSession(db, b.token)).ok, false);
  await db.close();
});

test('le jeton de session n’est jamais stocké en clair', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const { token } = await createSession(db, admin.id, 'active', {});
  const row = await db.get('SELECT * FROM sessions');
  const serialized = JSON.stringify(row);
  assert.equal(serialized.includes(token), false, 'le jeton ne doit exister qu’en empreinte');
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
  await db.close();
});

test('un administrateur désactivé perd immédiatement l’accès', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const { token } = await createSession(db, admin.id, 'active', {});
  assert.equal((await resolveSession(db, token)).ok, true);
  await setAdminActive(db, admin.id, false);
  const after = await resolveSession(db, token);
  assert.equal(after.ok, false);
  assert.equal(after.reason, 'inactive');
  await db.close();
});

test('verrouillage après 5 échecs pendant 15 minutes', async () => {
  const db = await openMemoryDatabase();
  const email = 'proprietaire@exemple.ly';
  await seedAdmin(db, email);
  const now = Date.now();

  for (let i = 0; i < LOCKOUT.maxFailures; i++) {
    await recordAttempt(db, { email, kind: 'password', outcome: 'failure', ip: '10.0.0.1' });
    await registerPasswordFailure(db, email, now);
  }
  const state = await checkLockout(db, email, '10.0.0.1', now + 1000);
  assert.equal(state.locked, true);
  assert.equal(state.reason, 'account');
  assert.ok(state.retryAfterSeconds > 0 && state.retryAfterSeconds <= 900);

  // Après le délai, la fenêtre glisse et le verrou expire.
  const later = now + LOCKOUT.lockMs + 1000;
  assert.equal((await checkLockout(db, email, '10.0.0.1', later)).locked, false);
  await db.close();
});

test('4 échecs ne verrouillent pas', async () => {
  const db = await openMemoryDatabase();
  const email = 'proprietaire@exemple.ly';
  await seedAdmin(db, email);
  const now = Date.now();
  for (let i = 0; i < 4; i++) {
    await recordAttempt(db, { email, kind: 'password', outcome: 'failure', ip: '10.0.0.2' });
    await registerPasswordFailure(db, email, now);
  }
  assert.equal((await checkLockout(db, email, '10.0.0.2', now + 1000)).locked, false);
  await db.close();
});

test('un succès remet les compteurs à zéro', async () => {
  const db = await openMemoryDatabase();
  const email = 'proprietaire@exemple.ly';
  await seedAdmin(db, email);
  const now = Date.now();
  for (let i = 0; i < 5; i++) await recordAttempt(db, { email, kind: 'password', outcome: 'failure', ip: '10.0.0.3' });
  await registerPasswordFailure(db, email, now);
  assert.equal((await checkLockout(db, email, '10.0.0.3', now)).locked, true);

  await clearFailures(db, email);
  // Les tentatives sont toujours comptées dans la fenêtre, mais le verrou est levé.
  const row = await db.get('SELECT locked_until, failed_password FROM admin_users WHERE email = ?', [email]);
  assert.equal(row.locked_until, null);
  assert.equal(row.failed_password, 0);
  await db.close();
});

test('les permissions du propriétaire couvrent tout, les autres rôles sont restreints', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  const permissions = await permissionsFor(db, admin.id);
  for (const key of ['audit.read', 'session.manage', 'catalog.write', 'settings.write', 'admins.manage']) {
    assert.equal(permissions.has(key), true, key);
  }
  assert.deepEqual(await rolesFor(db, admin.id), ['owner']);

  const viewer = await seedAdmin(db, 'lecteur@exemple.ly');
  await db.run(`DELETE FROM admin_user_roles WHERE admin_id = ?`, [viewer.id]);
  await db.run(`INSERT INTO admin_user_roles (admin_id, role_key) VALUES (?, 'viewer')`, [viewer.id]);
  const viewerPermissions = await permissionsFor(db, viewer.id);
  assert.equal(viewerPermissions.has('catalog.read'), true);
  assert.equal(viewerPermissions.has('catalog.write'), false);
  assert.equal(viewerPermissions.has('audit.read'), false);
  await db.close();
});

test('le dernier propriétaire actif est identifiable', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  assert.equal(await countActiveOwners(db), 1);
  await setAdminActive(db, admin.id, false);
  assert.equal(await countActiveOwners(db), 0, 'la protection doit détecter l’absence de propriétaire actif');
  await db.close();
});

test('les sessions sont listées avec leur état', async () => {
  const db = await openMemoryDatabase();
  const admin = await seedAdmin(db);
  await createSession(db, admin.id, 'active', { ip: '10.0.0.4', userAgent: 'test' });
  const sessions = await listSessions(db, admin.id);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].state, 'active');
  assert.equal(sessions[0].ip, '10.0.0.4');
  await db.close();
});

test('l’e-mail est insensible à la casse', async () => {
  const db = await openMemoryDatabase();
  await seedAdmin(db, 'proprietaire@exemple.ly');
  assert.ok(await findByEmail(db, 'PROPRIETAIRE@EXEMPLE.LY'));
  await db.close();
});
