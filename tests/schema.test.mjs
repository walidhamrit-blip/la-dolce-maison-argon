import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/202612090001_initial_schema.sql', import.meta.url), 'utf8');
const adminId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const categoryId = '00000000-0000-4000-8000-000000000101';
const hiddenCategoryId = '00000000-0000-4000-8000-000000000102';
const productId = '00000000-0000-4000-8000-000000000201';
const hiddenProductId = '00000000-0000-4000-8000-000000000202';
const variantId = '00000000-0000-4000-8000-000000000301';
const zoneId = '00000000-0000-4000-8000-000000000401';
const orderId = '00000000-0000-4000-8000-000000000501';

async function setup(beforeMigration = '') {
  const db = new PGlite();
  // Émulation minimale locale d'Auth et des rôles Supabase, jamais de service distant.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    grant usage on schema auth to public;
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(auth.jwt()->>'sub', '')::uuid
    $$;
    -- Simuler les privilèges par défaut permissifs possibles de Supabase.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  if (beforeMigration) await db.exec(beforeMigration);
  try { await db.exec(migration); } catch (error) { await db.close(); throw error; }
  await db.exec(`
    insert into auth.users (id) values ('${adminId}'), ('${userId}');
    insert into private.admin_members (user_id, enabled) values ('${adminId}', true);
    insert into public.categories (id, name, is_active) values
      ('${categoryId}', 'Catégorie fictive', true),
      ('${hiddenCategoryId}', 'Brouillon fictif', false);
    insert into public.products (id, category_id, name, is_active) values
      ('${productId}', '${categoryId}', 'Article fictif', true),
      ('${hiddenProductId}', '${hiddenCategoryId}', 'Article caché', true);
    insert into public.product_variants (id, product_id, name, price_minor, currency_code, currency_exponent, is_active)
      values ('${variantId}', '${productId}', 'Variante fictive', 1250, 'LYD', 3, true);
    insert into public.delivery_zones (id, name, fee_minor, currency_code, currency_exponent, is_active)
      values ('${zoneId}', 'Zone fictive', 100, 'LYD', 3, true);
  `);
  return db;
}

async function asRole(db, role, claims, action) {
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  await db.exec(`set role ${role}`);
  try { return await action(); } finally { await db.exec('reset role'); }
}

async function insertFixtureOrder(db, id = orderId, number = 'TEST-00001', track = '11', idem = '22') {
  return db.query(`insert into public.orders (
    id, order_number, tracking_secret_hash, idempotency_key_hash, request_fingerprint,
    customer_name, customer_phone, delivery_address, delivery_zone_id, delivery_zone_snapshot,
    items_snapshot, currency_code, currency_exponent, subtotal_minor, delivery_fee_minor, total_minor
  ) values ($1, $2, decode(repeat($3, 32), 'hex'), decode(repeat($4, 32), 'hex'),
    decode(repeat('33', 32), 'hex'), 'Client fictif', '000000000', 'Adresse fictive', $5,
    'Zone fictive', '[{"product":"Article fictif","variant":"Variante fictive","qty":1,"unit_minor":1250}]',
    'LYD', 3, 1250, 100, 1350)`, [id, number, track, idem, zoneId]);
}

test('migration locale : catalogue publié seulement, aucune commande publique ou écriture directe', async () => {
  const db = await setup();
  try {
    await asRole(db, 'anon', {}, async () => {
      assert.equal((await db.query('select id from public.categories')).rows.length, 1);
      assert.deepEqual((await db.query('select id from public.products')).rows.map(r => r.id), [productId]);
      assert.deepEqual((await db.query('select id from public.product_variants')).rows.map(r => r.id), [variantId]);
      await assert.rejects(db.query('select * from public.orders'), /permission denied/i);
      await assert.rejects(db.query('select stock_quantity from public.product_variants'), /does not exist/i);
      assert.equal(Object.hasOwn((await db.query('select * from public.product_variants')).rows[0], 'stock_quantity'), false);
      assert.deepEqual((await db.query('select id from public.catalog_variants')).rows, [{ id: variantId }]);
      await assert.rejects(db.query('select stock_quantity from public.catalog_variants'), /does not exist/i);
      await assert.rejects(db.query("insert into public.categories (name) values ('interdit')"), /permission denied/i);
      await assert.rejects(db.query('select private.is_admin()'), /permission denied/i);
    });
    await asRole(db, 'authenticated', { sub: userId, aal: 'aal2' }, async () => {
      assert.equal((await db.query('select id from public.orders')).rows.length, 0);
      assert.equal((await db.query('select id from public.order_status_history')).rows.length, 0);
      await assert.rejects(db.query('insert into private.admin_members (user_id, enabled) values ($1, true)', [userId]), /permission denied/i);
    });
  } finally { await db.close(); }
});

test('admin explicite et MFA requis ; empreintes de suivi invisibles et mutations interdites', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal1' }, async () => {
      assert.equal((await db.query('select id from public.orders')).rows.length, 0);
      assert.equal((await db.query('select id from public.categories')).rows.length, 1);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      assert.equal((await db.query('select id from public.categories')).rows.length, 2);
      assert.equal((await db.query('select id, order_number from public.orders')).rows.length, 1);
      assert.equal((await db.query('select * from public.order_status_history')).rows.length, 1);
      await assert.rejects(db.query('select tracking_secret_hash from public.orders'), /permission denied/i);
      await assert.rejects(db.query('select idempotency_key_hash from public.orders'), /permission denied/i);
      await assert.rejects(db.query('select * from private.admin_members'), /permission denied/i);
      await assert.rejects(db.query("update public.orders set payment_status = 'paid'"), /permission denied/i);
      await assert.rejects(db.query('delete from public.order_status_history'), /permission denied/i);
    });
    await db.query('update private.admin_members set enabled = false where user_id = $1', [adminId]);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      assert.equal((await db.query('select id from public.orders')).rows.length, 0);
    });
  } finally { await db.close(); }
});

test('contraintes et historique : instantané figé, statuts séparés et empreinte unique', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await assert.rejects(db.query('update public.orders set total_minor = 1 where id = $1', [orderId]), /immuable/i);
    await assert.rejects(db.query("update public.orders set items_snapshot = '[]'::jsonb where id = $1", [orderId]), /immuable/i);
    await db.query('update public.product_variants set price_minor = 5000 where id = $1', [variantId]);
    const snapshot = (await db.query('select items_snapshot, subtotal_minor from public.orders where id = $1', [orderId])).rows[0];
    assert.equal(snapshot.items_snapshot[0].unit_minor, 1250);
    assert.equal(snapshot.subtotal_minor, 1250);
    await assert.rejects(db.query('delete from public.orders where id = $1', [orderId]), /interdite/i);
    await assert.rejects(insertFixtureOrder(db, '00000000-0000-4000-8000-000000000502', 'TEST-00002', '44', '22'), /unique/i);
    await asRole(db, 'service_role', {}, async () => {
      await assert.rejects(db.query("update public.orders set order_status = 'confirmed' where id = $1", [orderId]), /permission denied/i);
      await assert.rejects(insertFixtureOrder(db, '00000000-0000-4000-8000-000000000502', 'TEST-00002', '44', '55'), /permission denied/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      for (const status of ['confirmed', 'preparing', 'shipped', 'delivered']) {
        await db.query('select private.change_order_status($1, $2, $3)', [orderId, status, 'unpaid']);
      }
      const status = (await db.query('select order_status, payment_status from public.orders where id = $1', [orderId])).rows[0];
      assert.deepEqual(status, { order_status: 'delivered', payment_status: 'unpaid' });
      await db.query('select private.change_order_status($1, $2, $3, $4, $5)', [orderId, 'delivered', 'paid', null, true]);
    });
    assert.equal((await db.query('select id from public.order_status_history where order_id = $1', [orderId])).rows.length, 6);
    await assert.rejects(db.query('delete from public.order_status_history'), /non modifiable/i);
  } finally { await db.close(); }
});

const statuses = ['pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled'];
const paths = {
  pending: [], confirmed: ['confirmed'], preparing: ['confirmed', 'preparing'],
  shipped: ['confirmed', 'preparing', 'shipped'],
  delivered: ['confirmed', 'preparing', 'shipped', 'delivered'],
  cancelled: ['cancelled'],
};
const allowed = new Set([
  'pending:confirmed', 'pending:cancelled', 'confirmed:preparing', 'confirmed:cancelled',
  'preparing:shipped', 'preparing:cancelled', 'shipped:delivered',
]);
async function change(db, status, payment = 'unpaid', reason = null, verified = false) {
  return db.query('select private.change_order_status($1, $2, $3, $4, $5)', [orderId, status, payment, reason, verified]);
}


async function rejectInTransaction(db, action, pattern, message) {
  await db.exec('savepoint expected_error');
  try { await assert.rejects(action(), pattern, message); }
  finally { await db.exec('rollback to savepoint expected_error; release savepoint expected_error'); }
}
test('matrice complète des transitions de commande : sept chemins autorisés, autres refusés', async () => {
  const db = await setup();
  try {
    for (const from of statuses) {
      for (const to of statuses) {
        await db.exec('begin');
        try {
          await insertFixtureOrder(db);
          await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
            for (const step of paths[from]) await change(db, step);
            if (from === to || allowed.has(`${from}:${to}`)) {
              await change(db, to);
              const rows = (await db.query('select order_status from public.orders where id = $1', [orderId])).rows;
              assert.equal(rows[0].order_status, to, `${from} → ${to}`);
            } else {
              await rejectInTransaction(db, () => change(db, to), /transition de commande interdite/i, `${from} → ${to}`);
            }
          });
        } finally { await db.exec('rollback'); }
      }
    }
  } finally { await db.close(); }
});

test('paiement indépendant, attestation, correction motivée et annulation', async () => {
  const db = await setup();
  try {
    for (const status of statuses) {
      await db.exec('begin');
      try {
        await insertFixtureOrder(db);
        await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
          for (const step of paths[status]) await change(db, step);
          if (status === 'cancelled') {
            await rejectInTransaction(db, () => change(db, status, 'paid', null, true), /paiement interdit/i);
            return;
          }
          await rejectInTransaction(db, () => change(db, status, 'paid'), /vérification du paiement obligatoire/i);
          await change(db, status, 'paid', null, true);
          if (['pending', 'confirmed', 'preparing'].includes(status)) {
            await rejectInTransaction(db, () => change(db, 'cancelled', 'paid'), /payée ne peut pas être annulée/i);
          }
          await rejectInTransaction(db, () => change(db, status, 'unpaid'), /justification obligatoire/i);
          await rejectInTransaction(db, () => change(db, status, 'unpaid', '   '), /justification obligatoire/i);
          await rejectInTransaction(db, () => change(db, status, 'unpaid', '\n\t'), /justification obligatoire/i);
          await change(db, status, 'unpaid', '  Correction administrative fictive  ');
          const history = (await db.query('select previous_payment_status, payment_status, correction_reason, changed_by from public.order_status_history where order_id = $1 and correction_reason is not null', [orderId])).rows;
          assert.deepEqual(history, [{ previous_payment_status: 'paid', payment_status: 'unpaid', correction_reason: 'Correction administrative fictive', changed_by: adminId }]);
          const recorded = (await db.query('select payment_verification_confirmed, changed_by from public.order_status_history where order_id = $1 and payment_verification_confirmed', [orderId])).rows;
          assert.deepEqual(recorded, [{ payment_verification_confirmed: true, changed_by: adminId }]);
        });
      } finally { await db.exec('rollback'); }
    }
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: userId, aal: 'aal2' }, async () => {
      await assert.rejects(change(db, 'pending', 'paid', null, true), /administrateur requis/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal1' }, async () => {
      await assert.rejects(change(db, 'pending', 'paid', null, true), /administrateur requis/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      await assert.rejects(change(db, 'confirmed', 'paid', null, true), /un seul statut/i);
      await assert.rejects(change(db, 'pending', 'unpaid', 'inutile'), /justification réservée/i);
      await assert.rejects(change(db, 'pending', 'unpaid', null, true), /confirmation réservée/i);
    });
  } finally { await db.close(); }
});


test('paiement anticipé ne bloque pas le parcours de livraison et seul un admin MFA peut corriger', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      await change(db, 'pending', 'paid', null, true);
      for (const status of ['confirmed', 'preparing', 'shipped', 'delivered']) await change(db, status, 'paid');
    });
    await asRole(db, 'authenticated', { sub: userId, aal: 'aal2' }, async () => {
      await assert.rejects(change(db, 'delivered', 'unpaid', 'Tentative fictive'), /administrateur requis/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal1' }, async () => {
      await assert.rejects(change(db, 'delivered', 'unpaid', 'Tentative fictive'), /administrateur requis/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      assert.deepEqual((await db.query('select order_status, payment_status from public.orders where id = $1', [orderId])).rows[0], { order_status: 'delivered', payment_status: 'paid' });
      await change(db, 'delivered', 'unpaid', 'Correction fictive');
    });
  } finally { await db.close(); }
});

test('publication sans stock : exclusion des variantes, produits et catégories inactifs', async () => {
  const db = await setup();
  try {
    const checkPublic = async (variants, products, categories) => {
      for (const [role, claims] of [['anon', {}], ['authenticated', { sub: userId, aal: 'aal2' }]]) {
        await asRole(db, role, claims, async () => {
          assert.equal((await db.query('select id from public.catalog_variants')).rows.length, variants);
          assert.equal((await db.query('select id from public.product_variants')).rows.length, variants);
          assert.equal((await db.query('select id from public.products')).rows.length, products);
          assert.equal((await db.query('select id from public.categories')).rows.length, categories);
          await assert.rejects(db.query('select stock_quantity from public.catalog_variants'), /does not exist/i);
        });
      }
    };
    await checkPublic(1, 1, 1);
    await db.query('update public.product_variants set is_active = false where id = $1', [variantId]);
    await checkPublic(0, 1, 1);
    await db.query('update public.product_variants set is_active = true where id = $1', [variantId]);
    await db.query('update public.products set is_active = false where id = $1', [productId]);
    await checkPublic(0, 0, 1);
    await db.query('update public.products set is_active = true where id = $1', [productId]);
    await db.query('update public.categories set is_active = false where id = $1', [categoryId]);
    await checkPublic(0, 0, 0);
  } finally { await db.close(); }
});

test('validation préliminaire : quantités, identité, doublons et montants client rejetés', async () => {
  const db = await setup();
  const valid = { delivery_zone_id: zoneId, items: [{ variant_id: variantId, quantity: 2 }] };
  const validate = request => db.query('select private.validate_order_request($1::jsonb)', [JSON.stringify(request)]);
  try {
    await validate(valid);
    for (const invalid of [
      null, {}, { ...valid, total_minor: 1 }, { ...valid, currency_code: 'LYD' },
      { ...valid, delivery_zone_id: 'invalide' }, { ...valid, items: [] }, { ...valid, items: 'x' },
      { ...valid, items: Array(51).fill(valid.items[0]) },
      { ...valid, items: [valid.items[0], valid.items[0]] },
      { ...valid, items: [{ ...valid.items[0], price_minor: 1 }] },
      { ...valid, items: [{ variant_id: 'invalide', quantity: 1 }] },
      ...[0, -1, 1.5, 101, '2', null].map(quantity => ({ ...valid, items: [{ variant_id: variantId, quantity }] })),
    ]) await assert.rejects(validate(invalid), /invalide|invalides|dupliquée/i, JSON.stringify(invalid));
    await asRole(db, 'anon', {}, async () => {
      await assert.rejects(validate(valid), /permission denied/i);
    });
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      await assert.rejects(validate(valid), /permission denied/i);
    });
  } finally { await db.close(); }
});

test('une justification enregistrée ne peut pas être réécrite', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      await change(db, 'pending', 'paid', null, true);
      await change(db, 'pending', 'unpaid', 'Justification initiale fictive');
      const records = (await db.query('select id, correction_reason, changed_by from public.order_status_history where order_id = $1 and correction_reason is not null', [orderId])).rows;
      assert.equal(records.length, 1);
      assert.equal(records[0].correction_reason, 'Justification initiale fictive');
      assert.equal(records[0].changed_by, adminId);
      await assert.rejects(db.query('update public.order_status_history set correction_reason = $1 where id = $2', ['Modification fictive', records[0].id]), /permission denied/i);
    });
    const id = (await db.query('select id from public.order_status_history where order_id = $1 and correction_reason is not null', [orderId])).rows[0].id;
    // Propriétaire local : le trigger doit refuser même si le rôle a UPDATE.
    await assert.rejects(db.query('update public.order_status_history set correction_reason = $1 where id = $2', ['Modification fictive', id]), /historique de commande non modifiable/i);
    assert.equal((await db.query('select correction_reason from public.order_status_history where id = $1', [id])).rows[0].correction_reason, 'Justification initiale fictive');
  } finally { await db.close(); }
});

test('chaque changement de commande ou de paiement conserve explicitement l’autre statut', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      async function assertState(order, payment) {
        const row = (await db.query('select order_status, payment_status from public.orders where id = $1', [orderId])).rows[0];
        assert.deepEqual(row, { order_status: order, payment_status: payment });
      }
      await assertState('pending', 'unpaid');
      await change(db, 'confirmed', 'unpaid');
      await assertState('confirmed', 'unpaid');
      await change(db, 'confirmed', 'paid', null, true);
      await assertState('confirmed', 'paid');
      await change(db, 'preparing', 'paid');
      await assertState('preparing', 'paid');
      await change(db, 'preparing', 'unpaid', 'Correction fictive');
      await assertState('preparing', 'unpaid');
      await change(db, 'shipped', 'unpaid');
      await assertState('shipped', 'unpaid');
      await change(db, 'delivered', 'unpaid');
      await assertState('delivered', 'unpaid');
      const entries = (await db.query(`select previous_order_status, order_status, previous_payment_status, payment_status
        from public.order_status_history where order_id = $1 and previous_order_status is not null`, [orderId])).rows;
      assert.equal(entries.length, 6);
      for (const entry of entries) {
        assert.notEqual(entry.previous_order_status !== entry.order_status, entry.previous_payment_status !== entry.payment_status);
      }
    });
  } finally { await db.close(); }
});

test('fonctions sensibles : refus visiteurs, non-admins, MFA absent et admin désactivé', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'anon', {}, async () => {
      await assert.rejects(change(db, 'confirmed'), /permission denied/i);
      await assert.rejects(db.query('select private.is_admin()'), /permission denied/i);
    });
    for (const claims of [{ sub: userId, aal: 'aal2' }, { sub: adminId, aal: 'aal1' }]) {
      await asRole(db, 'authenticated', claims, async () => {
        assert.equal((await db.query('select private.is_admin() as result')).rows[0].result, false);
        await assert.rejects(change(db, 'confirmed'), /administrateur requis/i);
        await assert.rejects(db.query("select private.validate_order_request('{}'::jsonb)"), /permission denied/i);
      });
    }
    await db.query('update private.admin_members set enabled = false where user_id = $1', [adminId]);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      assert.equal((await db.query('select private.is_admin() as result')).rows[0].result, false);
      await assert.rejects(change(db, 'confirmed'), /administrateur requis/i);
    });
  } finally { await db.close(); }
});

test('droits effectifs de base : rôles simulés sans héritage et privilèges par défaut permissifs sur tables', async () => {
  const db = await setup();
  try {
    const rows = (await db.query(`
      select r as role,
        has_schema_privilege(r, 'private', 'USAGE') as private_usage,
        has_table_privilege(r, 'public.orders', 'INSERT') as order_insert,
        has_table_privilege(r, 'public.orders', 'UPDATE') as order_update,
        has_table_privilege(r, 'private.admin_members', 'SELECT') as admin_members_select,
        has_table_privilege(r, 'public.catalog_variants', 'SELECT') as catalog_view,
        has_function_privilege(r, 'private.change_order_status(uuid,text,text,text,boolean)', 'EXECUTE') as status_fn,
        has_function_privilege(r, 'private.validate_order_request(jsonb)', 'EXECUTE') as validate_fn
      from unnest(array['anon','authenticated','service_role']) r order by r`)).rows;
    assert.deepEqual(rows, [
      { role: 'anon', private_usage: false, order_insert: false, order_update: false, admin_members_select: false, catalog_view: true, status_fn: false, validate_fn: false },
      { role: 'authenticated', private_usage: true, order_insert: false, order_update: false, admin_members_select: false, catalog_view: true, status_fn: true, validate_fn: false },
      { role: 'service_role', private_usage: false, order_insert: false, order_update: false, admin_members_select: false, catalog_view: false, status_fn: false, validate_fn: false },
    ]);
  } finally { await db.close(); }
});

test('héritage SELECT public : aucune colonne de stock exact pour anon et authenticated', async () => {
  const db = await setup(`
    create role inherited_access nologin;
    grant inherited_access to anon, authenticated;
  `);
  try {
    // Un SELECT hérité limité au catalogue ne doit pas exposer de stock.
    await db.exec('grant select on public.product_variants to inherited_access');
    for (const role of ['anon', 'authenticated']) {
      await asRole(db, role, role === 'authenticated' ? { sub: userId, aal: 'aal2' } : {}, async () => {
        await assert.rejects(db.query('select stock_quantity from public.product_variants'), /does not exist/i);
        assert.equal(Object.hasOwn((await db.query('select * from public.product_variants')).rows[0], 'stock_quantity'), false);
        assert.deepEqual((await db.query('select id from public.catalog_variants')).rows, [{ id: variantId }]);
        await assert.rejects(db.query('select * from private.admin_members'), /permission denied/i);
      });
    }
  } finally { await db.close(); }
});

test('droits ajoutés après migration sur la table privée : RLS masque toujours les lignes clients', async () => {
  const db = await setup(`create role inherited_access nologin; grant inherited_access to anon, authenticated;`);
  try {
    // Simule une erreur ultérieure : les ACL seules ne sont plus sûres ; RLS reste active.
    await db.exec('grant usage on schema private to inherited_access; grant select on private.admin_members to inherited_access');
    for (const role of ['anon', 'authenticated']) {
      await asRole(db, role, role === 'authenticated' ? { sub: userId, aal: 'aal2' } : {}, async () => {
        assert.equal((await db.query('select user_id from private.admin_members')).rows.length, 0);
      });
    }
  } finally { await db.close(); }
});

test('grants explicites service_role préexistants et défauts privés sont révoqués', async () => {
  const db = await setup(`
    create schema private;
    grant usage, create on schema private to service_role;
    alter default privileges in schema private grant execute on functions to service_role;
  `);
  try {
    const row = (await db.query(`select
      has_schema_privilege('service_role', 'private', 'USAGE') as schema_usage,
      has_function_privilege('service_role', 'private.guard_history()', 'EXECUTE') as trigger_execute,
      has_function_privilege('service_role', 'private.change_order_status(uuid,text,text,text,boolean)', 'EXECUTE') as status_execute`)).rows[0];
    assert.deepEqual(row, { schema_usage: false, trigger_execute: false, status_execute: false });
    await asRole(db, 'service_role', {}, async () => {
      await assert.rejects(db.query('select * from private.admin_members'), /permission denied/i);
    });
  } finally { await db.close(); }
});

test('privilèges privés hérités : la migration refuse la configuration au lieu de la laisser passer', async () => {
  await assert.rejects(setup(`
    create schema private;
    create role inherited_access nologin;
    grant inherited_access to service_role;
    grant usage on schema private to inherited_access;
    alter default privileges in schema private grant execute on functions to inherited_access;
  `), /privilèges (hérités|inattendus)/i);
});

test('adhésion à un rôle BYPASSRLS : la migration échoue avant utilisation', async () => {
  await assert.rejects(setup(`
    create role privileged_access nologin bypassrls;
    grant privileged_access to anon;
  `), /rôle client membre d’un rôle privilégié/i);
});

test('défaut PostgreSQL global : EXECUTE public futur nécessite une révocation explicite', async () => {
  const db = await setup();
  try {
    await db.exec("create function private.future_probe() returns boolean language sql as $$ select true $$");
    assert.equal((await db.query("select has_function_privilege('authenticated','private.future_probe()','EXECUTE') as ok")).rows[0].ok, true);
    await db.exec('revoke all on function private.future_probe() from public, anon, authenticated, service_role');
    assert.equal((await db.query("select has_function_privilege('authenticated','private.future_probe()','EXECUTE') as ok")).rows[0].ok, false);
  } finally { await db.close(); }
});

test('aucune table ni fonction de stock : variante publiée visible sans ligne de stock', async () => {
  const db = await setup();
  try {
    const objects = (await db.query(`select to_regclass('private.variant_stock') as stock_table,
      to_regprocedure('private.admin_stock()') as stock_function`)).rows[0];
    assert.deepEqual(objects, { stock_table: null, stock_function: null });
    await asRole(db, 'anon', {}, async () => {
      assert.deepEqual((await db.query('select id from public.catalog_variants')).rows, [{ id: variantId }]);
      await assert.rejects(db.query('select available from public.catalog_variants'), /does not exist/i);
    });
  } finally { await db.close(); }
});

test('un SELECT hérité sur les nouvelles tables privées fait refuser la migration', async () => {
  await assert.rejects(setup(`
    create schema private;
    create role inherited_access nologin;
    grant inherited_access to authenticated;
    alter default privileges in schema private grant select on tables to inherited_access;
  `), /privilèges (hérités|inattendus)/i);
});


test('rôle membre sans héritage immédiat mais SET ROLE possible : migration refusée', async () => {
  await assert.rejects(setup(`
    create schema private;
    create role inherited_access nologin;
    grant inherited_access to anon with inherit false, set true;
    grant usage on schema private to inherited_access;
  `), /privilèges inattendus sur un rôle membre/i);
});

test('échec fail-closed dans une transaction explicite : aucune table créée et droits antérieurs préservés', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create role inherited_access nologin;
      grant inherited_access to service_role;
      create schema private;
      grant usage on schema private to inherited_access;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    `);
    await db.exec('begin');
    await assert.rejects(db.exec(migration), /privilèges inattendus sur un rôle membre/i);
    await db.exec('rollback');
    const state = (await db.query(`select to_regclass('public.categories') is null as no_categories,
      to_regclass('private.admin_members') is null as no_admin_members,
      has_schema_privilege('service_role', 'private', 'USAGE') as original_usage`)).rows[0];
    assert.deepEqual(state, { no_categories: true, no_admin_members: true, original_usage: true });
  } finally { await db.close(); }
});

test('historique existant : UPDATE et DELETE refusés aux trois rôles applicatifs et par le trigger', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    const before = (await db.query('select * from public.order_status_history where order_id = $1', [orderId])).rows;
    assert.equal(before.length, 1);
    const id = before[0].id;
    for (const [role, claims] of [
      ['anon', {}],
      ['authenticated', { sub: userId, aal: 'aal2' }],
      ['authenticated', { sub: adminId, aal: 'aal2' }],
      ['service_role', {}],
    ]) {
      await asRole(db, role, claims, async () => {
        await assert.rejects(db.query('update public.order_status_history set correction_reason = $1 where id = $2', ['Altération fictive', id]), /permission denied/i, `${role} UPDATE`);
        await assert.rejects(db.query('delete from public.order_status_history where id = $1', [id]), /permission denied/i, `${role} DELETE`);
      });
    }
    // Test de défense en profondeur : même avec des grants ajoutés localement,
    // service_role contourne RLS mais le trigger refuse les deux opérations.
    await db.exec('grant update, delete on public.order_status_history to service_role');
    await asRole(db, 'service_role', {}, async () => {
      await assert.rejects(db.query('update public.order_status_history set correction_reason = $1 where id = $2', ['Altération fictive', id]), /historique de commande non modifiable/i);
      await assert.rejects(db.query('delete from public.order_status_history where id = $1', [id]), /historique de commande non modifiable/i);
    });
    await assert.rejects(db.query('update public.order_status_history set correction_reason = $1 where id = $2', ['Altération fictive', id]), /historique de commande non modifiable/i);
    await assert.rejects(db.query('delete from public.order_status_history where id = $1', [id]), /historique de commande non modifiable/i);
    assert.deepEqual((await db.query('select * from public.order_status_history where order_id = $1', [orderId])).rows, before);
  } finally { await db.close(); }
});

test('attestation et correction restent dans l’historique après changements sans rapport', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      await change(db, 'pending', 'paid', null, true);
      await change(db, 'pending', 'unpaid', 'Correction administrative fictive');
      const readEvidence = async () => (await db.query(`select id, previous_order_status, order_status,
        previous_payment_status, payment_status, correction_reason, payment_verification_confirmed, changed_by
        from public.order_status_history where order_id = $1
          and (payment_verification_confirmed or correction_reason is not null) order by payment_status`, [orderId])).rows;
      const evidence = await readEvidence();
      assert.equal(evidence.length, 2);
      assert.deepEqual(evidence.map(({ previous_payment_status, payment_status, correction_reason, payment_verification_confirmed, changed_by }) =>
        ({ previous_payment_status, payment_status, correction_reason, payment_verification_confirmed, changed_by })), [
        { previous_payment_status: 'unpaid', payment_status: 'paid', correction_reason: null, payment_verification_confirmed: true, changed_by: adminId },
        { previous_payment_status: 'paid', payment_status: 'unpaid', correction_reason: 'Correction administrative fictive', payment_verification_confirmed: false, changed_by: adminId },
      ]);
      await change(db, 'confirmed', 'unpaid');
      await change(db, 'confirmed', 'unpaid'); // appel sans changement de statut
      assert.deepEqual(await readEvidence(), evidence);
      assert.equal((await db.query('select count(*)::int as n from public.order_status_history where order_id = $1', [orderId])).rows[0].n, 4);
    });
    // Les champs techniques sur orders sont transitoires ; seule la preuve
    // inscrite dans l'historique est conservée après l'opération suivante.
    assert.deepEqual((await db.query('select payment_correction_reason, payment_verification_confirmed from public.orders where id = $1', [orderId])).rows[0],
      { payment_correction_reason: null, payment_verification_confirmed: false });
  } finally { await db.close(); }
});

test('changement simultané des deux statuts : refus atomique sans modification ni historique', async () => {
  const db = await setup();
  try {
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      const state = async () => (await db.query('select order_status, payment_status from public.orders where id = $1', [orderId])).rows[0];
      const history = async () => (await db.query('select * from public.order_status_history where order_id = $1 order by id', [orderId])).rows;
      let beforeState = await state();
      let beforeHistory = await history();
      await assert.rejects(change(db, 'confirmed', 'paid', null, true), /un seul statut/i);
      assert.deepEqual(await state(), beforeState);
      assert.deepEqual(await history(), beforeHistory);
      await change(db, 'pending', 'paid', null, true);
      beforeState = await state();
      beforeHistory = await history();
      await assert.rejects(change(db, 'cancelled', 'unpaid', 'Correction fictive'), /un seul statut/i);
      assert.deepEqual(await state(), beforeState);
      assert.deepEqual(await history(), beforeHistory);
    });
  } finally { await db.close(); }
});

test('vue catalogue : propriétaire créateur, droits sous-jacents et propriétés de sécurité en simulation', async () => {
  const db = await setup();
  try {
    const result = (await db.query(`select current_user as creator,
      pg_get_userbyid(v.relowner) as view_owner,
      pg_get_userbyid(p.relowner) as variants_owner,
      pg_get_userbyid(pr.relowner) as products_owner,
      pg_get_userbyid(c.relowner) as categories_owner,
      v.reloptions,
      has_table_privilege(v.relowner, p.oid, 'SELECT') as variants_select,
      has_table_privilege(v.relowner, pr.oid, 'SELECT') as products_select,
      has_table_privilege(v.relowner, c.oid, 'SELECT') as categories_select
      from pg_class v, pg_class p, pg_class pr, pg_class c
      where v.oid = 'public.catalog_variants'::regclass
        and p.oid = 'public.product_variants'::regclass and pr.oid = 'public.products'::regclass
        and c.oid = 'public.categories'::regclass`)).rows[0];
    assert.equal(result.view_owner, result.creator);
    for (const key of ['variants_owner', 'products_owner', 'categories_owner']) assert.equal(result[key], result.creator);
    assert.deepEqual(result.reloptions, ['security_barrier=true']);
    for (const key of ['variants_select', 'products_select', 'categories_select']) assert.equal(result[key], true, key);
    const columns = (await db.query(`select column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'catalog_variants' order by ordinal_position`)).rows;
    assert.deepEqual(columns.map(c => c.column_name), ['id', 'product_id', 'name', 'price_minor', 'currency_code', 'currency_exponent']);
    assert.equal(columns.at(-1).data_type, 'smallint');
  } finally { await db.close(); }
});

// Les scénarios ci-dessous ne touchent qu'une instance PGlite en mémoire.
// Pour tester un GRANT ajouté après création, relancer uniquement le bloc de
// vérification final ; aucune migration supplémentaire n'est créée.
const privilegesCheckStart = migration.indexOf('-- Vérification fail-closed des droits effectifs');
assert.notEqual(privilegesCheckStart, -1);
const privilegesCheck = migration.slice(privilegesCheckStart);
const unexpectedOrderPrivileges = /privilèges directs ou hérités inattendus sur les tables de commandes/i;

test('droits TRUNCATE hérités sur les commandes : migration refusée aux trois rôles', async () => {
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await assert.rejects(setup(`
      create role inherited_order_access nologin;
      grant inherited_order_access to ${role};
      alter default privileges in schema public grant truncate on tables to inherited_order_access;
    `), unexpectedOrderPrivileges, role);
  }
});

test('SELECT hérité sur les tables de commandes : migration refusée', async () => {
  await assert.rejects(setup(`
    create role inherited_order_access nologin;
    grant inherited_order_access to authenticated;
    alter default privileges in schema public grant select on tables to inherited_order_access;
  `), unexpectedOrderPrivileges);
});

test('droits de commande transitifs et SET ROLE sans héritage immédiat : migration refusée', async () => {
  await assert.rejects(setup(`
    create role order_parent nologin;
    create role order_intermediate nologin;
    grant order_parent to order_intermediate;
    grant order_intermediate to authenticated;
    alter default privileges in schema public grant truncate on tables to order_parent;
  `), unexpectedOrderPrivileges);
  await assert.rejects(setup(`
    create role order_parent nologin;
    grant order_parent to authenticated with inherit false, set true;
    alter default privileges in schema public grant truncate on tables to order_parent;
  `), unexpectedOrderPrivileges);
});

test('contrôle des commandes : droits sur table et colonne, PUBLIC et option de délégation refusés', async () => {
  const db = await setup(`create role inherited_order_access nologin; grant inherited_order_access to authenticated;`);
  try {
    const scenarios = [
      ['grant truncate on public.order_status_history to public', 'revoke truncate on public.order_status_history from public'],
      ['grant select on public.order_status_history to public', 'revoke select on public.order_status_history from public'],
      ['grant select (tracking_secret_hash) on public.orders to inherited_order_access', 'revoke select (tracking_secret_hash) on public.orders from inherited_order_access'],
      ['grant select (id) on public.orders to authenticated with grant option', 'revoke grant option for select (id) on public.orders from authenticated'],
      ...['insert', 'update', 'delete', 'truncate', 'references', 'trigger'].map(privilege => [
        `grant ${privilege} on public.orders to authenticated`, `revoke ${privilege} on public.orders from authenticated`,
      ]),
      ...['insert', 'update', 'references'].map(privilege => [
        `grant ${privilege} (id) on public.orders to authenticated`, `revoke ${privilege} (id) on public.orders from authenticated`,
      ]),
    ];
    for (const [grant, revoke] of scenarios) {
      await db.exec(grant);
      await assert.rejects(db.exec(privilegesCheck), unexpectedOrderPrivileges, grant);
      await db.exec(revoke);
    }
    await db.exec(privilegesCheck);
  } finally { await db.close(); }
});

test('contrôle des commandes : lecture administrateur autorisée et lecture sensible interdite', async () => {
  const db = await setup(`create role inherited_order_access nologin; grant inherited_order_access to authenticated;`);
  try {
    await db.exec('grant select (id) on public.orders to inherited_order_access; grant select on public.order_status_history to inherited_order_access');
    await db.exec(privilegesCheck);
    await insertFixtureOrder(db);
    await asRole(db, 'authenticated', { sub: adminId, aal: 'aal2' }, async () => {
      assert.deepEqual((await db.query('select id from public.orders')).rows, [{ id: orderId }]);
      assert.equal((await db.query('select id from public.order_status_history')).rows.length, 1);
      await assert.rejects(db.query('select tracking_secret_hash from public.orders'), /permission denied/i);
    });
    await asRole(db, 'service_role', {}, async () => {
      assert.deepEqual((await db.query('select id from public.orders')).rows, [{ id: orderId }]);
    });
  } finally { await db.close(); }
});

test('contrôle des commandes : MAINTAIN refusé quand la version le prend en charge', async t => {
  const db = await setup();
  try {
    const version = Number((await db.query("select current_setting('server_version_num') as version")).rows[0].version);
    if (version < 170000) { t.skip('MAINTAIN indisponible avant PostgreSQL 17'); return; }
    await db.exec('grant maintain on public.orders to authenticated');
    await assert.rejects(db.exec(privilegesCheck), /privilège maintain inattendu/i);
  } finally { await db.close(); }
});

test('échec sur droits de commande hérités : rollback transactionnel conserve les droits antérieurs', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create role inherited_order_access nologin;
      grant inherited_order_access to authenticated;
      alter default privileges in schema public grant truncate on tables to inherited_order_access;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    `);
    await db.exec('begin');
    await assert.rejects(db.exec(migration), unexpectedOrderPrivileges);
    await db.exec('rollback');
    const state = (await db.query(`select to_regclass('public.orders') is null as no_orders,
      to_regclass('public.order_status_history') is null as no_history,
      pg_has_role('authenticated', 'inherited_order_access', 'MEMBER') as original_membership`)).rows[0];
    assert.deepEqual(state, { no_orders: true, no_history: true, original_membership: true });
  } finally { await db.close(); }
});
