-- Jour 1 : schéma préparatoire uniquement. Ne pas appliquer à un projet distant
-- ni importer le catalogue avant autorisation. Aucun utilisateur ni donnée ajoutés.
-- Les transactions de commande, le suivi et les écritures admin ne sont PAS implémentés.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
-- Seulement les défauts par schéma et pour le rôle qui exécute cette migration.
-- Les défauts globaux et ceux d'autres propriétaires nécessitent une revue séparée.
alter default privileges in schema private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema private revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema private revoke all on functions from public, anon, authenticated, service_role;

-- Les administrateurs ne peuvent pas se déclarer eux-mêmes. Attribution manuelle
-- réservée à un opérateur de confiance après création du projet autorisée.
create table private.admin_members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  enabled boolean not null default false,
  created_at timestamptz not null default now()
);
alter table private.admin_members enable row level security;
revoke all on private.admin_members from public, anon, authenticated, service_role;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'aal') = 'aal2', false)
     and exists (
       select 1 from private.admin_members
       where user_id = auth.uid() and enabled
     );
$$;
revoke all on function private.is_admin() from public, anon, authenticated, service_role;
grant execute on function private.is_admin() to authenticated;

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  sort_order integer not null default 0,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 160),
  description text not null default '',
  image_path text,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 160),
  price_minor bigint not null check (price_minor between 0 and 1000000000000),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  currency_exponent smallint not null check (currency_exponent between 0 and 6),
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  fee_minor bigint not null check (fee_minor between 0 and 1000000000000),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  currency_exponent smallint not null check (currency_exponent between 0 and 6),
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

-- Un seul instantané JSON par commande : il sera construit et validé par la
-- future transaction serveur ; il n'existe aucun endpoint de création aujourd'hui.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique check (length(order_number) between 8 and 80),
  tracking_secret_hash bytea not null unique check (octet_length(tracking_secret_hash) = 32),
  idempotency_key_hash bytea not null unique check (octet_length(idempotency_key_hash) = 32),
  request_fingerprint bytea not null check (octet_length(request_fingerprint) = 32),
  customer_name text not null check (length(trim(customer_name)) between 1 and 200),
  customer_phone text not null check (length(trim(customer_phone)) between 1 and 60),
  delivery_address text not null check (length(trim(delivery_address)) between 1 and 1000),
  delivery_zone_id uuid not null references public.delivery_zones(id) on delete restrict,
  delivery_zone_snapshot text not null check (length(trim(delivery_zone_snapshot)) between 1 and 160),
  items_snapshot jsonb not null check (jsonb_typeof(items_snapshot) = 'array' and jsonb_array_length(items_snapshot) > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  currency_exponent smallint not null check (currency_exponent between 0 and 6),
  subtotal_minor bigint not null check (subtotal_minor between 0 and 1000000000000),
  delivery_fee_minor bigint not null check (delivery_fee_minor between 0 and 1000000000000),
  total_minor bigint not null check (total_minor = subtotal_minor + delivery_fee_minor),
  order_status text not null default 'pending' check (order_status in ('pending', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  payment_correction_reason text,
  payment_verification_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  previous_order_status text,
  order_status text not null,
  previous_payment_status text,
  payment_status text not null,
  correction_reason text,
  payment_verification_confirmed boolean not null default false,
  changed_by uuid references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history (order_id, created_at);
create index product_variants_product_idx on public.product_variants (product_id);
create index products_category_idx on public.products (category_id);

-- Les montants, coordonnées, empreintes et instantanés ne peuvent pas être
-- modifiés après l'insertion, même par un rôle qui contourne RLS.
create function private.guard_order() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'La suppression de commandes est interdite';
  end if;
  if tg_op = 'INSERT' then
    if new.order_status <> 'pending' or new.payment_status <> 'unpaid' or new.payment_correction_reason is not null or new.payment_verification_confirmed then
      raise exception 'Une commande commence non payée et avec le statut pending';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - array['order_status', 'payment_status', 'payment_correction_reason', 'payment_verification_confirmed', 'updated_at'])
       is distinct from (to_jsonb(old) - array['order_status', 'payment_status', 'payment_correction_reason', 'payment_verification_confirmed', 'updated_at']) then
    raise exception 'Instantané de commande immuable';
  end if;
  -- Un seul changement par opération évite les contournements (paiement puis annulation).
  if old.order_status is distinct from new.order_status and old.payment_status is distinct from new.payment_status then
    raise exception 'Modifier un seul statut à la fois';
  end if;
  if old.order_status is distinct from new.order_status then
    if not (
      (old.order_status = 'pending' and new.order_status in ('confirmed', 'cancelled')) or
      (old.order_status = 'confirmed' and new.order_status in ('preparing', 'cancelled')) or
      (old.order_status = 'preparing' and new.order_status in ('shipped', 'cancelled')) or
      (old.order_status = 'shipped' and new.order_status = 'delivered')
    ) then
      raise exception 'Transition de commande interdite';
    end if;
    if new.order_status = 'cancelled' and old.payment_status = 'paid' then
      raise exception 'Une commande payée ne peut pas être annulée';
    end if;
  end if;
  if old.payment_status is distinct from new.payment_status then
    if old.order_status = 'cancelled' then
      raise exception 'Paiement interdit pour une commande annulée';
    end if;
    if old.payment_status = 'unpaid' and new.payment_status = 'paid' and not new.payment_verification_confirmed then
      raise exception 'Vérification du paiement obligatoire';
    end if;
    if old.payment_status = 'paid' and new.payment_status = 'unpaid' then
      if not private.is_admin() or new.payment_correction_reason is null
         or length(new.payment_correction_reason) > 1000
         or new.payment_correction_reason !~ '[^[:space:][:cntrl:]]' then
        raise exception 'Correction administrative avec justification obligatoire';
      end if;
      new.payment_correction_reason := trim(new.payment_correction_reason);
    elsif new.payment_correction_reason is not null then
      raise exception 'Justification réservée aux corrections de paiement';
    end if;
  elsif new.payment_correction_reason is not null then
    raise exception 'Justification réservée aux corrections de paiement';
  end if;
  if new.payment_verification_confirmed and not (old.payment_status = 'unpaid' and new.payment_status = 'paid') then
    raise exception 'Confirmation réservée au passage payé';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_order() from public, anon, authenticated, service_role;
create trigger orders_guard before insert or update or delete on public.orders
for each row execute function private.guard_order();

create function private.log_order_status() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_history (order_id, order_status, payment_status, changed_by)
    values (new.id, new.order_status, new.payment_status, auth.uid());
  elsif old.order_status is distinct from new.order_status
     or old.payment_status is distinct from new.payment_status then
    insert into public.order_status_history (
      order_id, previous_order_status, order_status,
      previous_payment_status, payment_status, correction_reason, payment_verification_confirmed, changed_by
    ) values (
      new.id, old.order_status, new.order_status,
      old.payment_status, new.payment_status, new.payment_correction_reason, new.payment_verification_confirmed, auth.uid()
    );
  end if;
  return new;
end;
$$;
revoke all on function private.log_order_status() from public, anon, authenticated, service_role;
create trigger orders_log_status after insert or update on public.orders
for each row execute function private.log_order_status();

create function private.guard_history() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'Historique de commande non modifiable';
end;
$$;
revoke all on function private.guard_history() from public, anon, authenticated, service_role;
create trigger order_history_guard before update or delete on public.order_status_history
for each row execute function private.guard_history();

alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.delivery_zones enable row level security;
alter table public.orders enable row level security;
alter table public.order_status_history enable row level security;

-- Supabase peut octroyer des privilèges par défaut : on les retire explicitement.
revoke all on public.categories, public.products, public.product_variants,
  public.delivery_zones, public.orders, public.order_status_history
  from public, anon, authenticated, service_role;

grant select on public.categories, public.products, public.delivery_zones to anon, authenticated;
grant select (id, product_id, name, price_minor, currency_code, currency_exponent, is_active, created_at)
  on public.product_variants to anon, authenticated;
-- Les empreintes de suivi et d'idempotence ne sont pas lisibles par le client admin.
grant select (id, order_number, customer_name, customer_phone, delivery_address,
  delivery_zone_id, delivery_zone_snapshot, items_snapshot, currency_code,
  currency_exponent, subtotal_minor, delivery_fee_minor, total_minor,
  order_status, payment_status, created_at, updated_at) on public.orders to authenticated;
grant select on public.order_status_history to authenticated;
-- Accès serveur futur uniquement ; service_role contourne RLS et ne doit jamais
-- être utilisé dans le navigateur. Aucune route ne l'utilise au Jour 1.
grant select, insert, update on public.categories, public.products, public.product_variants,
  public.delivery_zones to service_role;
-- Les modifications de statut passent uniquement par la fonction contrôlée.
grant select on public.orders to service_role;
grant select on public.order_status_history to service_role;

create policy categories_public on public.categories for select to anon, authenticated using (is_active);
create policy categories_admin on public.categories for select to authenticated using ((select private.is_admin()));
create policy products_public on public.products for select to anon, authenticated using (
  is_active and exists (select 1 from public.categories c where c.id = category_id and c.is_active)
);
create policy products_admin on public.products for select to authenticated using ((select private.is_admin()));
create policy variants_public on public.product_variants for select to anon, authenticated using (
  is_active and exists (select 1 from public.products p join public.categories c on c.id = p.category_id
                        where p.id = product_id and p.is_active and c.is_active)
);
create policy variants_admin on public.product_variants for select to authenticated using ((select private.is_admin()));
create policy delivery_public on public.delivery_zones for select to anon, authenticated using (is_active);
create policy delivery_admin on public.delivery_zones for select to authenticated using ((select private.is_admin()));
create policy orders_admin on public.orders for select to authenticated using ((select private.is_admin()));
create policy order_history_admin on public.order_status_history for select to authenticated using ((select private.is_admin()));

-- Aucun droit de création ou de modification pour anon/authenticated au Jour 1.
-- Une future RPC transactionnelle devra calculer les prix et les frais, vérifier les montants
-- de chaque ligne, assurer l'idempotence et valider le code de suivi côté serveur.

-- Cette vue publique tourne avec les droits de son propriétaire : ses filtres
-- explicites constituent donc une barrière critique, à tester sur Supabase réel.
create view public.catalog_variants with (security_barrier = true) as
select v.id, v.product_id, v.name, v.price_minor, v.currency_code,
       v.currency_exponent
from public.product_variants v
join public.products p on p.id = v.product_id
join public.categories c on c.id = p.category_id
where v.is_active and p.is_active and c.is_active;
revoke all on public.catalog_variants from public, anon, authenticated, service_role;
grant select on public.catalog_variants to anon, authenticated;

-- Toutes les mutations de statut utilisent l'identité JWT admin avec MFA.
-- Cette fonction privée n'est pas un endpoint et doit rester non exposée.
create function private.change_order_status(
  p_order_id uuid, p_order_status text, p_payment_status text,
  p_correction_reason text default null, p_payment_verified boolean default false
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Accès administrateur requis';
  end if;
  if p_order_id is null or p_order_status is null or p_payment_status is null or p_payment_verified is null then
    raise exception 'Statut manquant';
  end if;
  update public.orders
    set order_status = p_order_status, payment_status = p_payment_status,
        payment_correction_reason = p_correction_reason,
        payment_verification_confirmed = p_payment_verified
    where id = p_order_id;
  if not found then
    raise exception 'Commande introuvable';
  end if;
end;
$$;
revoke all on function private.change_order_status(uuid, text, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function private.change_order_status(uuid, text, text, text, boolean) to authenticated;

-- Validation préliminaire de la forme d'une demande : pas de prix, frais, total
-- ni devise fournis par le client. Aucune commande n'est créée par cette fonction.
create function private.validate_order_request(p_request jsonb) returns void
language plpgsql immutable set search_path = ''
as $$
declare
  item jsonb;
  ids text[] := array[]::text[];
  v_id text;
begin
  if jsonb_typeof(p_request) is distinct from 'object'
     or not (p_request ?& array['delivery_zone_id', 'items'])
     or (p_request - array['delivery_zone_id', 'items']) <> '{}'::jsonb then
    raise exception 'Demande de commande invalide';
  end if;
  if jsonb_typeof(p_request->'delivery_zone_id') is distinct from 'string'
     or (p_request->>'delivery_zone_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Zone invalide';
  end if;
  if jsonb_typeof(p_request->'items') is distinct from 'array' then
    raise exception 'Lignes invalides';
  end if;
  if jsonb_array_length(p_request->'items') not between 1 and 50 then
    raise exception 'Nombre de lignes invalide';
  end if;
  for item in select value from jsonb_array_elements(p_request->'items') loop
    if jsonb_typeof(item) is distinct from 'object'
       or not (item ?& array['variant_id', 'quantity'])
       or (item - array['variant_id', 'quantity']) <> '{}'::jsonb then
      raise exception 'Ligne invalide';
    end if;
    v_id := lower(item->>'variant_id');
    if jsonb_typeof(item->'variant_id') is distinct from 'string'
       or v_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Variante invalide';
    end if;
    if v_id = any(ids) then
      raise exception 'Variante dupliquée';
    end if;
    ids := array_append(ids, v_id);
    if jsonb_typeof(item->'quantity') is distinct from 'number'
       or (item->>'quantity') !~ '^[1-9][0-9]{0,2}$' then
      raise exception 'Quantité invalide';
    end if;
    if (item->>'quantity')::integer > 100 then
      raise exception 'Quantité invalide';
    end if;
  end loop;
end;
$$;
revoke all on function private.validate_order_request(jsonb) from public, anon, authenticated, service_role;

-- Vérification fail-closed des droits effectifs, y compris par héritage.
-- Exécuter la migration entière dans une transaction. Ne révoque aucun rôle tiers.
do $$
declare
  role_client oid;
  role_privilegie oid;
begin
  for role_client in select oid from pg_catalog.pg_roles where rolname in ('anon', 'authenticated') loop
    -- Une adhésion à un rôle superutilisateur, BYPASSRLS ou propriétaire permet
    -- de contourner les protections, notamment via SET ROLE.
    for role_privilegie in
      select oid from pg_catalog.pg_roles
      where rolsuper or rolbypassrls
         or oid in (
           select relowner from pg_catalog.pg_class where oid in (
             'private.admin_members'::regclass, 'public.categories'::regclass,
             'public.products'::regclass, 'public.product_variants'::regclass,
             'public.delivery_zones'::regclass, 'public.orders'::regclass,
             'public.order_status_history'::regclass, 'public.catalog_variants'::regclass
           )
         )
         or oid in (
           select proowner from pg_catalog.pg_proc where oid in (
             'private.is_admin()'::regprocedure,
             'private.change_order_status(uuid,text,text,text,boolean)'::regprocedure,
             'private.validate_order_request(jsonb)'::regprocedure,
             'private.guard_order()'::regprocedure, 'private.log_order_status()'::regprocedure,
             'private.guard_history()'::regprocedure
           )
         )
    loop
      if pg_catalog.pg_has_role(role_client, role_privilegie, 'MEMBER') then
        raise exception 'Rôle client membre d’un rôle privilégié : configuration non sûre';
      end if;
    end loop;
  end loop;
  -- Un rôle peut parfois être utilisable via SET ROLE sans héritage immédiat.
  -- Refuser aussi les droits détenus par tout rôle membre accessible.
  if exists (
    select 1
    from pg_catalog.pg_roles client
    join pg_catalog.pg_roles parent on parent.oid <> client.oid
      and pg_catalog.pg_has_role(client.oid, parent.oid, 'MEMBER')
    where client.rolname in ('anon', 'authenticated', 'service_role')
      and (
        pg_catalog.has_schema_privilege(parent.oid, 'private', 'USAGE')
        or pg_catalog.has_schema_privilege(parent.oid, 'private', 'CREATE')
        or exists (
          select 1 from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(priv)
          where pg_catalog.has_table_privilege(parent.oid, 'private.admin_members', p.priv)
        )
        or exists (
          select 1 from unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) p(priv)
          where pg_catalog.has_any_column_privilege(parent.oid, 'private.admin_members', p.priv)
        )
        or exists (
          select 1 from unnest(array[
            'private.is_admin()',
            'private.change_order_status(uuid,text,text,text,boolean)',
            'private.validate_order_request(jsonb)', 'private.guard_order()',
            'private.log_order_status()', 'private.guard_history()'
          ]) f(signature)
          where pg_catalog.has_function_privilege(parent.oid, f.signature, 'EXECUTE')
        )
      )
  ) then
    raise exception 'Privilèges inattendus sur un rôle membre : configuration non sûre';
  end if;
  if pg_catalog.has_schema_privilege('anon', 'private', 'USAGE')
     or pg_catalog.has_schema_privilege('anon', 'private', 'CREATE')
     or pg_catalog.has_schema_privilege('authenticated', 'private', 'CREATE')
     or pg_catalog.has_schema_privilege('service_role', 'private', 'USAGE')
     or pg_catalog.has_schema_privilege('service_role', 'private', 'CREATE') then
    raise exception 'Privilèges hérités inattendus sur le schéma private';
  end if;
  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r(role_name)
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(priv)
    where pg_catalog.has_table_privilege(r.role_name, 'private.admin_members', p.priv)
  ) then
    raise exception 'Privilèges hérités inattendus sur les tables privées';
  end if;
  if exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) as r(role_name)
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) as p(priv)
    where pg_catalog.has_any_column_privilege(r.role_name, 'private.admin_members', p.priv)
  ) then
    raise exception 'Privilèges hérités inattendus sur les colonnes privées';
  end if;
  if exists (
    select 1 from unnest(array['anon', 'service_role']) as r(role_name)
    cross join unnest(array[
      'private.is_admin()',
      'private.change_order_status(uuid,text,text,text,boolean)',
      'private.validate_order_request(jsonb)', 'private.guard_order()',
      'private.log_order_status()', 'private.guard_history()'
    ]) as f(signature)
    where pg_catalog.has_function_privilege(r.role_name, f.signature, 'EXECUTE')
  ) or exists (
    select 1 from unnest(array[
      'private.validate_order_request(jsonb)', 'private.guard_order()',
      'private.log_order_status()', 'private.guard_history()'
    ]) as f(signature)
    where pg_catalog.has_function_privilege('authenticated', f.signature, 'EXECUTE')
  ) then
    raise exception 'Privilèges hérités inattendus sur les fonctions privées';
  end if;

  -- Les REVOKE directs ne retirent pas les droits détenus par des rôles
  -- parents. Inclure tous les membres transitifs, même sans héritage immédiat,
  -- afin de couvrir aussi les rôles utilisables par SET ROLE.
  if exists (
    with candidats as (
      select client.rolname as client, candidat.oid as role_oid
      from pg_catalog.pg_roles client
      join pg_catalog.pg_roles candidat
        on candidat.oid = client.oid
        or pg_catalog.pg_has_role(client.oid, candidat.oid, 'MEMBER')
      where client.rolname in ('anon', 'authenticated', 'service_role')
    ), tables_sensibles as (
      select unnest(array[
        'public.orders'::regclass::oid,
        'public.order_status_history'::regclass::oid
      ]) as table_oid
    )
    select 1
    from candidats r
    cross join tables_sensibles t
    where exists (
      select 1
      from unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p(privilege)
      where pg_catalog.has_table_privilege(r.role_oid, t.table_oid, p.privilege)
    ) or exists (
      select 1
      from unnest(array['INSERT', 'UPDATE', 'REFERENCES']) p(privilege)
      where pg_catalog.has_any_column_privilege(r.role_oid, t.table_oid, p.privilege)
    ) or pg_catalog.has_any_column_privilege(r.role_oid, t.table_oid, 'SELECT WITH GRANT OPTION')
      or (r.client = 'anon' and pg_catalog.has_any_column_privilege(r.role_oid, t.table_oid, 'SELECT'))
      or (r.client = 'authenticated' and t.table_oid = 'public.orders'::regclass::oid and exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = t.table_oid and a.attnum > 0 and not a.attisdropped
          and a.attname::text <> all (array[
            'id', 'order_number', 'customer_name', 'customer_phone', 'delivery_address',
            'delivery_zone_id', 'delivery_zone_snapshot', 'items_snapshot', 'currency_code',
            'currency_exponent', 'subtotal_minor', 'delivery_fee_minor', 'total_minor',
            'order_status', 'payment_status', 'created_at', 'updated_at'
          ])
          and pg_catalog.has_column_privilege(r.role_oid, t.table_oid, a.attnum, 'SELECT')
      ))
  ) then
    raise exception 'Privilèges directs ou hérités inattendus sur les tables de commandes';
  end if;

  -- MAINTAIN n'existe qu'à partir de PostgreSQL 17 ; ne pas l'interroger sur
  -- les versions antérieures. Aucun rôle client ne doit l'obtenir par héritage.
  if pg_catalog.current_setting('server_version_num')::integer >= 170000 then
    if exists (
      select 1
      from pg_catalog.pg_roles client
      join pg_catalog.pg_roles candidat
        on candidat.oid = client.oid
        or pg_catalog.pg_has_role(client.oid, candidat.oid, 'MEMBER')
      cross join unnest(array[
        'public.orders'::regclass::oid,
        'public.order_status_history'::regclass::oid
      ]) t(table_oid)
      where client.rolname in ('anon', 'authenticated', 'service_role')
        and pg_catalog.has_table_privilege(candidat.oid, t.table_oid, 'MAINTAIN')
    ) then
      raise exception 'Privilège MAINTAIN inattendu sur les tables de commandes';
    end if;
  end if;
end;
$$;
