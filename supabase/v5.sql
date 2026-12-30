-- =====================================================================
-- CRM Inmobiliario · v5
--   1) Qué busca cada cliente (campos fijos) + relleno automático desde etiquetas
--   2) Propiedades y cruce "propiedad → candidatos" + registro de envíos
--   3) Próxima acción / seguimientos (vencidos, hoy, próximos, sin contacto)
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- Requiere v2.sql (y v3/v4 si ya los ejecutaste, no los pisa)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Búsqueda estructurada y próxima acción en contactos
-- ---------------------------------------------------------------------
alter table public.contacts add column if not exists search_operation text;
alter table public.contacts add column if not exists search_types     text[] not null default '{}';
alter table public.contacts add column if not exists rooms_min        smallint;
alter table public.contacts add column if not exists rooms_max        smallint;
alter table public.contacts add column if not exists zones            text[] not null default '{}';
alter table public.contacts add column if not exists budget_max       numeric(14,2);
alter table public.contacts add column if not exists budget_currency  text not null default 'USD';
alter table public.contacts add column if not exists search_manual    boolean not null default false;
alter table public.contacts add column if not exists next_action_at   timestamptz;
alter table public.contacts add column if not exists next_action_note text;

alter table public.contacts drop constraint if exists contacts_search_operation_chk;
alter table public.contacts add constraint contacts_search_operation_chk
  check (search_operation is null or search_operation in ('venta', 'alquiler', 'alquiler_temporal', 'inversion'));
alter table public.contacts drop constraint if exists contacts_budget_currency_chk;
alter table public.contacts add constraint contacts_budget_currency_chk check (budget_currency in ('USD', 'ARS'));
alter table public.contacts drop constraint if exists contacts_rooms_chk;
alter table public.contacts add constraint contacts_rooms_chk
  check ((rooms_min is null or rooms_min between 1 and 20) and (rooms_max is null or rooms_max between 1 and 20));

create index if not exists contacts_next_action_idx on public.contacts (next_action_at) where next_action_at is not null;
create index if not exists contacts_zones_gin       on public.contacts using gin (zones);
create index if not exists contacts_rooms_idx       on public.contacts (rooms_min, rooms_max);

-- La vista del listado suma las columnas nuevas (al final, para no romper nada)
create or replace view public.contact_rows with (security_invoker = true) as
select c.id,
       c.phone,
       coalesce(c.name, c.push_name, c.phone) as display_name,
       (c.name is not null) as has_name,
       c.push_name,
       c.stage,
       c.channel,
       c.last_interaction_at,
       c.last_contacted_at,
       c.last_message_preview,
       c.search_text,
       coalesce((
         select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
           from contact_labels cl join labels l on l.id = cl.label_id
          where cl.contact_id = c.id and not l.deleted
       ), '[]'::jsonb) as labels,
       c.next_action_at,
       c.next_action_note,
       c.search_operation,
       c.search_types,
       c.rooms_min,
       c.rooms_max,
       c.zones,
       c.budget_max,
       c.budget_currency,
       c.last_inbound_at
  from contacts c;

grant select on public.contact_rows to authenticated;

-- ---------------------------------------------------------------------
-- 1b) Completar "qué busca" a partir de las etiquetas de WhatsApp
--     (2 AMB, 3 AMBIENTES, MONOAMBIENTE, PH, CASA, ALQUILER, VENTA…)
--     Nunca pisa una búsqueda que cargaste a mano (search_manual = true)
-- ---------------------------------------------------------------------
create or replace function public.infer_search_from_labels(p_contact_id uuid, p_force boolean default false)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_manual boolean;
  v_rooms  int[];
  v_types  text[];
  v_op     text;
  n        text;
  m        text[];
begin
  select search_manual into v_manual from contacts where id = p_contact_id;
  if not found or (v_manual and not p_force) then
    return;
  end if;

  v_rooms := '{}';
  v_types := '{}';
  for n in
    select upper(translate(l.name, 'áéíóúÁÉÍÓÚ', 'aeiouAEIOU'))
      from contact_labels cl join labels l on l.id = cl.label_id
     where cl.contact_id = p_contact_id and not l.deleted
  loop
    if n ~ 'MONO\s*AMB' then
      v_rooms := v_rooms || 1;
    end if;
    for m in select regexp_matches(n, '(\d{1,2})\s*(AMB|AMBIENTE|AMBIENTES|AMBS)\M', 'g') loop
      v_rooms := v_rooms || m[1]::int;
    end loop;
    if n ~ '\mPH\M'                              then v_types := v_types || 'ph'::text; end if;
    if n ~ '\mCASAS?\M'                          then v_types := v_types || 'casa'::text; end if;
    if n ~ '\m(DEPTOS?|DPTOS?|DEPARTAMENTOS?)\M' then v_types := v_types || 'depto'::text; end if;
    if n ~ '\mDUPLEX\M'                          then v_types := v_types || 'duplex'::text; end if;
    if n ~ '\m(LOTES?|TERRENOS?)\M'              then v_types := v_types || 'lote'::text; end if;
    if n ~ '\mLOCAL(ES)?\M'                      then v_types := v_types || 'local'::text; end if;
    if n ~ '\mOFICINAS?\M'                       then v_types := v_types || 'oficina'::text; end if;
    if n ~ '\mCOCHERAS?\M'                       then v_types := v_types || 'cochera'::text; end if;
    if n ~ 'TEMPORA'                             then v_op := 'alquiler_temporal';
    elsif n ~ 'ALQUIL'  and v_op is null         then v_op := 'alquiler';
    elsif n ~ '\m(VENTA|COMPRA|COMPRAR)\M' and v_op is null then v_op := 'venta';
    elsif n ~ 'INVERSI' and v_op is null         then v_op := 'inversion';
    end if;
  end loop;

  v_rooms := array(select distinct x from unnest(v_rooms) x where x between 1 and 20 order by x);
  v_types := array(select distinct x from unnest(v_types) x order by x);

  update contacts
     set rooms_min        = case when cardinality(v_rooms) > 0 then v_rooms[1] else null end,
         rooms_max        = case when cardinality(v_rooms) > 0 then v_rooms[cardinality(v_rooms)] else null end,
         search_types     = v_types,
         search_operation = v_op,
         search_manual    = case when p_force then false else search_manual end
   where id = p_contact_id
     and (rooms_min is distinct from (case when cardinality(v_rooms) > 0 then v_rooms[1] end)
       or rooms_max is distinct from (case when cardinality(v_rooms) > 0 then v_rooms[cardinality(v_rooms)] end)
       or search_types is distinct from v_types
       or search_operation is distinct from v_op
       or (p_force and search_manual));
end $$;

create or replace function public.trg_contact_labels_infer()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform infer_search_from_labels(coalesce(new.contact_id, old.contact_id));
  return null;
end $$;

drop trigger if exists contact_labels_infer on public.contact_labels;
create trigger contact_labels_infer
  after insert or delete on public.contact_labels
  for each row execute function public.trg_contact_labels_infer();

-- ---------------------------------------------------------------------
-- 2) Propiedades y envíos
-- ---------------------------------------------------------------------
create table if not exists public.properties (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  operation  text not null default 'venta',
  type       text not null default 'depto',
  rooms      smallint,
  zone       text,
  price      numeric(14,2),
  currency   text not null default 'USD',
  link       text,
  message    text,
  archived   boolean not null default false,
  created_at timestamptz not null default now(),
  constraint properties_operation_chk check (operation in ('venta', 'alquiler', 'alquiler_temporal', 'inversion')),
  constraint properties_currency_chk  check (currency in ('USD', 'ARS'))
);

create table if not exists public.property_sends (
  property_id uuid not null references public.properties (id) on delete cascade,
  contact_id  uuid not null references public.contacts (id) on delete cascade,
  sent_at     timestamptz not null default now(),
  primary key (property_id, contact_id)
);
create index if not exists property_sends_contact_idx on public.property_sends (contact_id, sent_at desc);

alter table public.properties     enable row level security;
alter table public.property_sends enable row level security;
grant select, insert, update, delete on public.properties     to authenticated, service_role;
grant select, insert, update, delete on public.property_sends to authenticated, service_role;
drop policy if exists auth_all on public.properties;
drop policy if exists auth_all on public.property_sends;
create policy auth_all on public.properties     for all to authenticated using (true) with check (true);
create policy auth_all on public.property_sends for all to authenticated using (true) with check (true);

-- Candidatos para una propiedad.
-- Reglas: no Cerrado/Frío; nada que contradiga la búsqueda; al menos 1 coincidencia real
-- (ambientes, zona, presupuesto o tipo). Presupuesto: acepta hasta 10 % por debajo del precio.
create or replace function public.match_property(p_property_id uuid)
returns table (
  id                  uuid,
  phone               text,
  display_name        text,
  has_name            boolean,
  stage               text,
  labels              jsonb,
  last_interaction_at timestamptz,
  last_contacted_at   timestamptz,
  search_operation    text,
  search_types        text[],
  rooms_min           smallint,
  rooms_max           smallint,
  zones               text[],
  budget_max          numeric,
  budget_currency     text,
  score               integer,
  budget_tight        boolean,
  sent_at             timestamptz
)
language sql stable security invoker set search_path = public as $$
  with p as (select * from properties where properties.id = p_property_id),
  base as (
    select r.*,
           (p.rooms is not null and r.rooms_min is not null
              and p.rooms between r.rooms_min and coalesce(r.rooms_max, r.rooms_min)) as m_rooms,
           (p.zone is not null and p.zone = any(r.zones)) as m_zone,
           (p.price is not null and r.budget_max is not null and r.budget_currency = p.currency
              and r.budget_max >= p.price * 0.9) as m_budget,
           (p.price is not null and r.budget_max is not null and r.budget_currency = p.currency
              and r.budget_max < p.price) as tight,
           (p.type = any(r.search_types)) as m_type,
           (r.search_operation = p.operation) as m_op,
           s.sent_at as s_sent
      from contact_rows r
      cross join p
      left join property_sends s on s.property_id = p.id and s.contact_id = r.id
     where r.stage not in ('cerrado', 'frio')
       and (r.search_operation is null or r.search_operation = p.operation
            or (p.operation = 'venta' and r.search_operation = 'inversion'))
       and (cardinality(r.search_types) = 0 or p.type = any(r.search_types))
       and (p.rooms is null or r.rooms_min is null
            or p.rooms between r.rooms_min and coalesce(r.rooms_max, r.rooms_min))
       and (p.zone is null or cardinality(r.zones) = 0 or p.zone = any(r.zones))
       and (p.price is null or r.budget_max is null or r.budget_currency <> p.currency
            or r.budget_max >= p.price * 0.9)
  )
  select b.id, b.phone, b.display_name, b.has_name, b.stage, b.labels,
         b.last_interaction_at, b.last_contacted_at,
         b.search_operation, b.search_types, b.rooms_min, b.rooms_max, b.zones,
         b.budget_max, b.budget_currency,
         (b.m_rooms::int * 3 + b.m_zone::int * 3 + b.m_budget::int * 2
          + coalesce(b.m_type, false)::int + coalesce(b.m_op, false)::int) as score,
         coalesce(b.tight, false) as budget_tight,
         b.s_sent as sent_at
    from base b
   where b.m_rooms or b.m_zone or b.m_budget or coalesce(b.m_type, false)
   order by (b.s_sent is not null), score desc, b.last_interaction_at desc
   limit 2000;
$$;

-- Registrar que se le mandó la propiedad (y que se lo contactó)
create or replace function public.mark_property_sent(p_property_id uuid, p_contact_id uuid)
returns timestamptz
language plpgsql security invoker set search_path = public as $$
begin
  insert into property_sends (property_id, contact_id, sent_at)
  values (p_property_id, p_contact_id, now())
  on conflict (property_id, contact_id) do update set sent_at = excluded.sent_at;
  return mark_contacted(p_contact_id);
end $$;

-- Propiedades con cantidad de envíos
create or replace function public.properties_list(p_archived boolean default false)
returns table (
  id uuid, title text, operation text, type text, rooms smallint, zone text,
  price numeric, currency text, link text, message text, archived boolean,
  created_at timestamptz, sends bigint
)
language sql stable security invoker set search_path = public as $$
  select p.id, p.title, p.operation, p.type, p.rooms, p.zone, p.price, p.currency, p.link, p.message,
         p.archived, p.created_at,
         (select count(*) from property_sends s where s.property_id = p.id) as sends
    from properties p
   where p.archived = coalesce(p_archived, false)
   order by p.created_at desc;
$$;

-- ---------------------------------------------------------------------
-- 3) Seguimientos
--   vencidos: próxima acción antes de hoy · hoy · proximos: después de hoy
--   sin_contacto: activos sin próxima acción y sin movimiento hace X días
-- ---------------------------------------------------------------------
create or replace function public.followups_list(
  p_scope      text,
  p_stale_days integer default 14,
  p_limit      integer default 500
)
returns setof public.contact_rows
language sql stable security invoker set search_path = public as $$
  with t as (
    select (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires')
              at time zone 'America/Argentina/Buenos_Aires') as d0
  )
  select r.*
    from contact_rows r, t
   where case p_scope
           when 'vencidos' then r.next_action_at < t.d0
           when 'hoy'      then r.next_action_at >= t.d0 and r.next_action_at < t.d0 + interval '1 day'
           when 'proximos' then r.next_action_at >= t.d0 + interval '1 day'
           when 'sin_contacto' then
                r.next_action_at is null
            and r.stage not in ('cerrado', 'frio')
            and greatest(coalesce(r.last_contacted_at, '-infinity'::timestamptz),
                         coalesce(r.last_inbound_at,  '-infinity'::timestamptz),
                         case when r.last_contacted_at is null and r.last_inbound_at is null
                              then r.last_interaction_at else '-infinity'::timestamptz end)
                < now() - make_interval(days => greatest(coalesce(p_stale_days, 14), 1))
           else false
         end
   order by case when p_scope = 'sin_contacto' then null else r.next_action_at end asc nulls last,
            r.last_interaction_at desc
   limit least(greatest(coalesce(p_limit, 500), 1), 2000);
$$;

create or replace function public.followups_counts(p_stale_days integer default 14)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with t as (
    select (date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires')
              at time zone 'America/Argentina/Buenos_Aires') as d0
  )
  select jsonb_build_object(
    'vencidos', count(*) filter (where c.next_action_at < t.d0),
    'hoy',      count(*) filter (where c.next_action_at >= t.d0 and c.next_action_at < t.d0 + interval '1 day'),
    'proximos', count(*) filter (where c.next_action_at >= t.d0 + interval '1 day'),
    'sin_contacto', count(*) filter (where
            c.next_action_at is null
        and c.stage not in ('cerrado', 'frio')
        and greatest(coalesce(c.last_contacted_at, '-infinity'::timestamptz),
                     coalesce(c.last_inbound_at,  '-infinity'::timestamptz),
                     case when c.last_contacted_at is null and c.last_inbound_at is null
                          then c.last_interaction_at else '-infinity'::timestamptz end)
            < now() - make_interval(days => greatest(coalesce(p_stale_days, 14), 1)))
  )
  from contacts c, t;
$$;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
revoke all on function public.infer_search_from_labels(uuid, boolean) from public, anon;
revoke all on function public.match_property(uuid) from public, anon;
revoke all on function public.mark_property_sent(uuid, uuid) from public, anon;
revoke all on function public.properties_list(boolean) from public, anon;
revoke all on function public.followups_list(text, integer, integer) from public, anon;
revoke all on function public.followups_counts(integer) from public, anon;
grant execute on function public.infer_search_from_labels(uuid, boolean) to authenticated, service_role;
grant execute on function public.match_property(uuid) to authenticated;
grant execute on function public.mark_property_sent(uuid, uuid) to authenticated;
grant execute on function public.properties_list(boolean) to authenticated;
grant execute on function public.followups_list(text, integer, integer) to authenticated;
grant execute on function public.followups_counts(integer) to authenticated;

-- ---------------------------------------------------------------------
-- Relleno inicial: completar "qué busca" de todos los contactos con etiquetas
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select distinct contact_id from public.contact_labels loop
    perform public.infer_search_from_labels(r.contact_id);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4) Rendimiento: historial de cambios de etapa (visitas, cierres…)
--    Empieza a contar desde que ejecutás este archivo.
-- ---------------------------------------------------------------------
create table if not exists public.stage_changes (
  id          bigint generated always as identity primary key,
  contact_id  uuid not null references public.contacts (id) on delete cascade,
  from_stage  text,
  to_stage    text not null,
  changed_at  timestamptz not null default now()
);
create index if not exists stage_changes_at_idx      on public.stage_changes (changed_at);
create index if not exists stage_changes_contact_idx on public.stage_changes (contact_id, changed_at);
alter table public.stage_changes enable row level security;
grant select on public.stage_changes to authenticated;
grant select, insert on public.stage_changes to service_role;
drop policy if exists auth_read on public.stage_changes;
create policy auth_read on public.stage_changes for select to authenticated using (true);

create or replace function public.trg_log_stage_change()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage is distinct from old.stage then
    insert into stage_changes (contact_id, from_stage, to_stage) values (new.id, old.stage, new.stage);
  end if;
  return null;
end $$;

drop trigger if exists contacts_log_stage on public.contacts;
create trigger contacts_log_stage
  after update of stage on public.contacts
  for each row execute function public.trg_log_stage_change();

-- Resumen del período, mes a mes
create or replace function public.crm_rendimiento(p_from date, p_to date)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with tz as (select 'America/Argentina/Buenos_Aires'::text as z),
  rng as (
    select least(p_from, p_to) as d1, greatest(p_from, p_to) as d2,
           (least(p_from, p_to)::timestamp at time zone (select z from tz)) as t1,
           ((greatest(p_from, p_to) + 1)::timestamp at time zone (select z from tz)) as t2
  ),
  new_c as (
    select c.id, c.channel, date_trunc('month', c.created_at at time zone (select z from tz))::date as mes
      from contacts c, rng
     where c.created_at >= rng.t1 and c.created_at < rng.t2 and c.origin in ('whatsapp', 'manual')
  ),
  ch as (
    select distinct on (s.contact_id, s.to_stage)
           s.contact_id, s.to_stage,
           date_trunc('month', s.changed_at at time zone (select z from tz))::date as mes
      from stage_changes s, rng
     where s.changed_at >= rng.t1 and s.changed_at < rng.t2
     order by s.contact_id, s.to_stage, s.changed_at
  ),
  months as (
    select generate_series(date_trunc('month', d1), date_trunc('month', d2), interval '1 month')::date as mes from rng
  )
  select jsonb_build_object(
    'nuevos',        (select count(*) from new_c),
    'contactados',   (select count(*) from ch where to_stage = 'contactado'),
    'visitas',       (select count(*) from ch where to_stage = 'visito'),
    'negociaciones', (select count(*) from ch where to_stage = 'negociacion'),
    'cierres',       (select count(*) from ch where to_stage = 'cerrado'),
    'frios',         (select count(*) from ch where to_stage = 'frio'),
    'desde_historial', (select min(changed_at) from stage_changes),
    'por_mes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'mes', m.mes,
               'nuevos',  (select count(*) from new_c n where n.mes = m.mes),
               'visitas', (select count(*) from ch where ch.mes = m.mes and to_stage = 'visito'),
               'cierres', (select count(*) from ch where ch.mes = m.mes and to_stage = 'cerrado')) order by m.mes)
        from months m), '[]'::jsonb),
    'origen_nuevos', coalesce((select jsonb_object_agg(channel, n) from
                       (select coalesce(channel, 'otro') as channel, count(*) as n from new_c group by 1) x), '{}'::jsonb),
    'origen_cierres', coalesce((select jsonb_object_agg(channel, n) from
                       (select coalesce(c.channel, 'otro') as channel, count(*) as n
                          from ch join contacts c on c.id = ch.contact_id
                         where ch.to_stage = 'cerrado' group by 1) x), '{}'::jsonb)
  );
$$;

revoke all on function public.crm_rendimiento(date, date) from public, anon;
grant execute on function public.crm_rendimiento(date, date) to authenticated;
