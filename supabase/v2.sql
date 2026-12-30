-- =====================================================================
-- CRM Inmobiliario · v2
--   · Historial de mensajes con contenido (tabla messages)
--   · Etapas del embudo y origen del lead
--   · Recuperación de números ocultos (@lid) con etiquetas en espera
--   · Búsqueda v2 (filtro "sin nombre", conteo), importación v2, métricas v2
-- Ejecutar en: Supabase > SQL Editor. Se puede ejecutar más de una vez.
-- Requiere haber ejecutado antes schema.sql (o schema + whatsapp + estadisticas).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Etapa del embudo y origen del lead
-- ---------------------------------------------------------------------
alter table public.contacts add column if not exists origin  text not null default 'manual';
alter table public.contacts add column if not exists stage   text;
alter table public.contacts add column if not exists channel text;

update public.contacts set stage = case
    when status = 'cerrado'  then 'cerrado'
    when status = 'en_pausa' then 'frio'
    when last_contacted_at is not null then 'contactado'
    else 'nuevo' end
 where stage is null;

update public.contacts set channel = case
    when origin in ('whatsapp', 'whatsapp_historial') then 'whatsapp'
    when origin = 'importado' then 'importado'
    else 'otro' end
 where channel is null;

alter table public.contacts alter column stage   set default 'nuevo';
alter table public.contacts alter column stage   set not null;
alter table public.contacts alter column channel set default 'otro';
alter table public.contacts alter column channel set not null;

do $$ begin
  alter table public.contacts add constraint contacts_stage_chk
    check (stage in ('nuevo', 'contactado', 'visito', 'negociacion', 'cerrado', 'frio'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.contacts add constraint contacts_channel_chk
    check (channel in ('whatsapp', 'zonaprop', 'web', 'referido', 'importado', 'otro'));
exception when duplicate_object then null; end $$;

create index if not exists contacts_stage_idx   on public.contacts (stage);
create index if not exists contacts_channel_idx on public.contacts (channel);
create index if not exists contacts_created_idx on public.contacts (created_at);
create index if not exists contacts_noname_idx  on public.contacts (last_interaction_at desc, id desc) where name is null;

-- ---------------------------------------------------------------------
-- 2) Mensajes (historial de cada conversación)
-- ---------------------------------------------------------------------
create table if not exists public.messages (
  id            bigint generated always as identity primary key,
  contact_id    uuid not null references public.contacts(id) on delete cascade,
  wa_message_id text,
  direction     text not null check (direction in ('inbound', 'outbound')),
  body          text,
  media_type    text,
  channel       text not null default 'whatsapp',
  stage_at      text,      -- etapa del contacto cuando llegó el mensaje
  labels_at     text[],    -- etiquetas del contacto cuando llegó el mensaje
  ts            timestamptz not null,
  created_at    timestamptz not null default now()
);
create unique index if not exists messages_wa_id_uq on public.messages (contact_id, wa_message_id) where wa_message_id is not null;
create index if not exists messages_contact_ts_idx on public.messages (contact_id, ts desc);
create index if not exists messages_ts_idx         on public.messages (ts);

alter table public.messages enable row level security;
grant select, insert on public.messages to authenticated;
grant select, insert, update, delete on public.messages to service_role;
grant usage on all sequences in schema public to authenticated, service_role;
drop policy if exists auth_read   on public.messages;
drop policy if exists auth_insert on public.messages;
create policy auth_read   on public.messages for select to authenticated using (true);
create policy auth_insert on public.messages for insert to authenticated with check (true);

-- Pasar el registro anterior (solo fechas) a la tabla nueva
do $$ begin
  if to_regclass('public.contact_events') is not null then
    insert into public.messages (contact_id, direction, ts)
    select e.contact_id, case when e.from_me then 'outbound' else 'inbound' end, e.ts
      from public.contact_events e
     where not exists (select 1 from public.messages m
                        where m.contact_id = e.contact_id and m.ts = e.ts and m.wa_message_id is null);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) Números ocultos (@lid): mapa lid → teléfono y chats en espera
-- ---------------------------------------------------------------------
create table if not exists public.wa_lid_map (
  lid        text primary key,
  phone      text not null check (phone ~ '^[0-9]{8,15}$'),
  updated_at timestamptz not null default now()
);
create table if not exists public.wa_pending_chats (
  lid        text primary key,
  name       text,
  ts         timestamptz,
  labels     text[] not null default '{}',   -- ids de etiqueta de WhatsApp
  updated_at timestamptz not null default now()
);
alter table public.wa_lid_map       enable row level security;
alter table public.wa_pending_chats enable row level security;
grant select on public.wa_pending_chats to authenticated;
grant all on public.wa_lid_map, public.wa_pending_chats to service_role;
drop policy if exists auth_read on public.wa_pending_chats;
create policy auth_read on public.wa_pending_chats for select to authenticated using (true);

-- Guarda lid→teléfono y, si había un chat en espera, lo crea con su nombre y etiquetas
create or replace function public.wa_map_lid(p_lid text, p_phone text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  r         public.wa_pending_chats%rowtype;
  v_existed boolean;
  lab       text;
begin
  if p_lid is null or p_phone is null or p_phone !~ '^[0-9]{8,15}$' then
    return false;
  end if;
  insert into wa_lid_map (lid, phone) values (p_lid, p_phone)
  on conflict (lid) do update set phone = excluded.phone, updated_at = now();

  select * into r from wa_pending_chats where lid = p_lid;
  if not found then
    return false;
  end if;

  select exists(select 1 from contacts where phone = p_phone) into v_existed;
  perform wa_upsert_contact(p_phone, p_lid, r.name, false, r.ts, null);
  if not v_existed then
    update contacts set origin = 'whatsapp_historial', channel = 'whatsapp' where phone = p_phone;
  end if;
  foreach lab in array coalesce(r.labels, '{}') loop
    perform wa_link_label(p_phone, null, lab, true);
  end loop;
  delete from wa_pending_chats where lid = p_lid;
  return true;
end $$;

-- Guarda chats sin número; si el lid ya se conoce, lo resuelve en el momento
-- p_rows = [{"lid":"123","name":"Juan","ts":"...","labels":["1","5"]}]
create or replace function public.wa_save_pending(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r          jsonb;
  v_phone    text;
  v_saved    integer := 0;
  v_resolved integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'lid', '') = '';
    insert into wa_pending_chats as p (lid, name, ts, labels)
    values (r->>'lid', nullif(r->>'name', ''), nullif(r->>'ts', '')::timestamptz,
            coalesce(array(select jsonb_array_elements_text(coalesce(r->'labels', '[]'::jsonb))), '{}'))
    on conflict (lid) do update set
      name   = coalesce(excluded.name, p.name),
      ts     = greatest(p.ts, excluded.ts),
      labels = array(select distinct unnest(p.labels || excluded.labels)),
      updated_at = now();
    v_saved := v_saved + 1;

    select phone into v_phone from wa_lid_map where lid = r->>'lid';
    if v_phone is not null and wa_map_lid(r->>'lid', v_phone) then
      v_resolved := v_resolved + 1;
    end if;
  end loop;
  return jsonb_build_object('guardados', v_saved, 'resueltos', v_resolved);
end $$;

-- Etiqueta asignada a un chat: si el chat es un @lid desconocido, queda en espera
create or replace function public.wa_link_label(
  p_phone       text,
  p_lid         text,
  p_wa_label_id text,
  p_add         boolean
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_contact uuid;
  v_label   uuid;
  v_phone   text := p_phone;
begin
  if v_phone is null and p_lid is not null then
    select phone into v_phone from wa_lid_map where lid = p_lid;
  end if;

  select id into v_contact
    from contacts
   where (v_phone is not null and phone = v_phone)
      or (p_lid   is not null and wa_lid = p_lid)
   limit 1;

  if v_contact is null then
    if p_lid is not null and v_phone is null then
      -- chat oculto: la etiqueta queda en espera hasta conocer el número
      if p_add then
        insert into wa_pending_chats as p (lid, labels) values (p_lid, array[p_wa_label_id])
        on conflict (lid) do update set labels = array(select distinct unnest(p.labels || array[p_wa_label_id])), updated_at = now();
      else
        update wa_pending_chats set labels = array_remove(labels, p_wa_label_id), updated_at = now() where lid = p_lid;
      end if;
      return false;
    end if;
    if not p_add or v_phone is null then
      return false;
    end if;
    insert into contacts (phone, wa_lid, origin, channel) values (v_phone, p_lid, 'whatsapp', 'whatsapp')
    on conflict (phone) do nothing
    returning id into v_contact;
    if v_contact is null then
      select id into v_contact from contacts where phone = v_phone;
    end if;
  end if;

  select id into v_label from labels where wa_label_id = p_wa_label_id;
  if v_label is null then
    insert into labels (wa_label_id, name) values (p_wa_label_id, 'Etiqueta ' || p_wa_label_id)
    on conflict (wa_label_id) do nothing
    returning id into v_label;
    if v_label is null then
      select id into v_label from labels where wa_label_id = p_wa_label_id;
    end if;
  end if;

  if p_add then
    insert into contact_labels (contact_id, label_id, source) values (v_contact, v_label, 'whatsapp')
    on conflict do nothing;
  else
    delete from contact_labels where contact_id = v_contact and label_id = v_label;
  end if;
  return true;
end $$;

-- ---------------------------------------------------------------------
-- 4) Guardar un mensaje en vivo (webhook)
-- ---------------------------------------------------------------------
create or replace function public.wa_save_message(
  p_phone      text,
  p_lid        text,
  p_push_name  text,
  p_from_me    boolean,
  p_ts         timestamptz,
  p_preview    text,
  p_message_id text,
  p_body       text,
  p_media      text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_existed boolean;
  v_id      uuid;
  v_stage   text;
  v_labels  text[];
begin
  select exists(select 1 from contacts where phone = p_phone) into v_existed;
  v_id := wa_upsert_contact(p_phone, p_lid, p_push_name, p_from_me, p_ts, p_preview);
  if not v_existed then
    update contacts set origin = 'whatsapp', channel = 'whatsapp' where id = v_id;
  end if;
  if p_lid is not null then
    perform wa_map_lid(p_lid, p_phone);
  end if;
  if p_from_me then
    update contacts set stage = 'contactado' where id = v_id and stage = 'nuevo';
  end if;

  select stage into v_stage from contacts where id = v_id;
  select array_agg(l.name order by l.name) into v_labels
    from contact_labels cl join labels l on l.id = cl.label_id
   where cl.contact_id = v_id and not l.deleted;

  insert into messages (contact_id, wa_message_id, direction, body, media_type, ts, stage_at, labels_at)
  values (v_id, nullif(p_message_id, ''), case when p_from_me then 'outbound' else 'inbound' end,
          p_body, p_media, coalesce(p_ts, now()), v_stage, v_labels)
  on conflict (contact_id, wa_message_id) where wa_message_id is not null do nothing;

  return v_id;
end $$;

-- Compatibilidad: la versión anterior del webhook usa wa_register_message
create or replace function public.wa_register_message(
  p_phone text, p_lid text, p_push_name text, p_from_me boolean, p_ts timestamptz, p_preview text
) returns uuid
language sql security definer set search_path = public as $$
  select wa_save_message(p_phone, p_lid, p_push_name, p_from_me, p_ts, p_preview, null, p_preview, null);
$$;

-- "Escribir" desde el CRM: registra la fecha y pasa de Nuevo a Contactado
create or replace function public.mark_contacted(p_contact_id uuid)
returns timestamptz
language sql security invoker set search_path = public as $$
  update contacts
     set last_contacted_at = now(),
         stage = case when stage = 'nuevo' then 'contactado' else stage end
   where id = p_contact_id
  returning last_contacted_at;
$$;

-- Importación de chats viejos: también marca el canal
create or replace function public.wa_import_chats(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r         jsonb;
  lab       text;
  n         integer := 0;
  v_existed boolean;
  v_id      uuid;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'phone', '') !~ '^[0-9]{8,15}$';
    select exists(select 1 from contacts where phone = r->>'phone') into v_existed;
    v_id := wa_upsert_contact(r->>'phone', nullif(r->>'lid', ''), nullif(r->>'name', ''), false,
                              nullif(r->>'ts', '')::timestamptz, null);
    if not v_existed then
      update contacts set origin = 'whatsapp_historial', channel = 'whatsapp' where id = v_id;
    end if;
    if nullif(r->>'lid', '') is not null then
      perform wa_map_lid(r->>'lid', r->>'phone');
    end if;
    for lab in select jsonb_array_elements_text(coalesce(r->'labels', '[]'::jsonb)) loop
      perform wa_link_label(r->>'phone', null, lab, true);
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 5) Listado v2: filtros por etapa, origen, "sin nombre" y conteo total
-- ---------------------------------------------------------------------
-- (si ya existe la versión v5 con más columnas, se deja como está)
do $view$ begin
  execute $sql$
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
       ), '[]'::jsonb) as labels
  from contacts c
  $sql$;
exception when invalid_table_definition then null;
end $view$;

grant select on public.contact_rows to authenticated;

create or replace function public.search_contacts_v2(
  p_label_ids uuid[]      default null,
  p_query     text        default null,
  p_stages    text[]      default null,
  p_unnamed   boolean     default false,
  p_channel   text        default null,
  p_limit     integer     default 50,
  p_cursor_ts timestamptz default null,
  p_cursor_id uuid        default null
)
returns setof public.contact_rows
language sql stable security invoker set search_path = public as $$
  with q as (
    select '%' || replace(replace(replace(lower(trim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
           coalesce(cardinality(p_label_ids), 0) as n_labels
  )
  select r.*
    from contact_rows r, q
   where (p_stages is null or cardinality(p_stages) = 0 or r.stage = any(p_stages))
     and (not coalesce(p_unnamed, false) or not r.has_name)
     and (p_channel is null or r.channel = p_channel)
     and (q.pattern = '%%' or r.search_text like q.pattern)
     and (q.n_labels = 0 or (select count(*) from contact_labels cl
                              where cl.contact_id = r.id and cl.label_id = any(p_label_ids)) = q.n_labels)
     and (p_cursor_id is null or (r.last_interaction_at, r.id) < (p_cursor_ts, p_cursor_id))
   order by r.last_interaction_at desc, r.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 5000);
$$;

create or replace function public.count_contacts_v2(
  p_label_ids uuid[]  default null,
  p_query     text    default null,
  p_stages    text[]  default null,
  p_unnamed   boolean default false,
  p_channel   text    default null
)
returns bigint
language sql stable security invoker set search_path = public as $$
  with q as (
    select '%' || replace(replace(replace(lower(trim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
           coalesce(cardinality(p_label_ids), 0) as n_labels
  )
  select count(*)
    from contacts c, q
   where (p_stages is null or cardinality(p_stages) = 0 or c.stage = any(p_stages))
     and (not coalesce(p_unnamed, false) or c.name is null)
     and (p_channel is null or c.channel = p_channel)
     and (q.pattern = '%%' or c.search_text like q.pattern)
     and (q.n_labels = 0 or (select count(*) from contact_labels cl
                              where cl.contact_id = c.id and cl.label_id = any(p_label_ids)) = q.n_labels);
$$;

create or replace function public.get_contact_row_v2(p_id uuid)
returns setof public.contact_rows
language sql stable security invoker set search_path = public as $$
  select * from contact_rows where id = p_id;
$$;

-- ---------------------------------------------------------------------
-- 6) Importación v2: etiquetas por nombre, origen y reporte detallado
-- p_rows = [{"phone":"549...","name":"Juan","labels":["2 Ambientes","PH"]}]
-- ---------------------------------------------------------------------
create or replace function public.import_contacts_v2(
  p_rows     jsonb,
  p_label_id uuid default null,
  p_channel  text default 'importado'
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  r          jsonb;
  v_id       uuid;
  v_name     text;
  v_new_name text;
  v_label    uuid;
  lab        text;
  v_rows     integer;
  v_existed  boolean;
  v_changed  boolean;
  v_channel  text := case when p_channel in ('whatsapp','zonaprop','web','referido','importado','otro')
                          then p_channel else 'importado' end;
  n_new      integer := 0;
  n_upd      integer := 0;
  n_same     integer := 0;
  n_lab      integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'phone', '') !~ '^[0-9]{8,15}$';
    v_new_name := nullif(trim(r->>'name'), '');
    v_changed  := false;
    v_id := null; v_name := null;

    select id, name into v_id, v_name from contacts where phone = r->>'phone';
    v_existed := v_id is not null;

    if not v_existed then
      insert into contacts (phone, name, origin, channel, stage)
      values (r->>'phone', v_new_name, 'importado', v_channel, 'nuevo')
      returning id into v_id;
      n_new := n_new + 1;
    elsif v_name is null and v_new_name is not null then
      update contacts set name = v_new_name where id = v_id;   -- nunca pisa un nombre ya puesto
      v_changed := true;
    end if;

    -- etiquetas por nombre (se crean si no existen; no se quitan las que ya tenía)
    for lab in select trim(x) from jsonb_array_elements_text(coalesce(r->'labels', '[]'::jsonb)) x where trim(x) <> '' loop
      v_label := null;
      select id into v_label from labels
       where regexp_replace(lower(name), '\s+', '', 'g') = regexp_replace(lower(lab), '\s+', '', 'g') and not deleted
       order by wa_label_id nulls last limit 1;
      if v_label is null then
        insert into labels (name) values (lab) returning id into v_label;
      end if;
      insert into contact_labels (contact_id, label_id, source) values (v_id, v_label, 'crm') on conflict do nothing;
      get diagnostics v_rows = row_count;
      if v_rows > 0 then n_lab := n_lab + 1; v_changed := true; end if;
    end loop;

    if p_label_id is not null then
      insert into contact_labels (contact_id, label_id, source) values (v_id, p_label_id, 'crm') on conflict do nothing;
      get diagnostics v_rows = row_count;
      if v_rows > 0 then n_lab := n_lab + 1; v_changed := true; end if;
    end if;

    if v_existed then
      if v_changed then n_upd := n_upd + 1; else n_same := n_same + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('nuevos', n_new, 'actualizados', n_upd, 'sin_cambios', n_same, 'etiquetados', n_lab);
end $$;

-- ---------------------------------------------------------------------
-- 7) Métricas v2 (todo se calcula en la base, no en el navegador)
-- ---------------------------------------------------------------------
create or replace function public.crm_stats_v2(p_from date, p_to date)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  tz as (select 'America/Argentina/Buenos_Aires'::text as z),
  rng as (
    select least(p_from, p_to) as d1,
           greatest(p_from, p_to) as d2,
           (least(p_from, p_to)::timestamp at time zone (select z from tz)) as t1,
           ((greatest(p_from, p_to) + 1)::timestamp at time zone (select z from tz)) as t2
  ),
  msg as (
    select m.contact_id, m.direction, m.ts, (m.ts at time zone (select z from tz)) as lts
      from messages m, rng where m.ts >= rng.t1 and m.ts < rng.t2
  ),
  first_in as (
    select contact_id, min(ts) as t0 from msg where direction = 'inbound' group by contact_id
  ),
  resp as (
    select f.contact_id, f.t0,
           (select min(m.ts) from messages m
             where m.contact_id = f.contact_id and m.direction = 'outbound'
               and m.ts > f.t0 and m.ts < f.t0 + interval '7 days') as t1
      from first_in f
  ),
  days as (
    select d::date as day from rng, generate_series(rng.d1, rng.d2, interval '1 day') d
  ),
  new_c as (
    select c.id, c.channel, (c.created_at at time zone (select z from tz))::date as day
      from contacts c, rng
     where c.created_at >= rng.t1 and c.created_at < rng.t2 and c.origin in ('whatsapp', 'manual')
  )
  select jsonb_build_object(
    'desde', (select d1 from rng),
    'hasta', (select d2 from rng),
    'primer_mensaje', (select min(ts) from messages),
    'total_contactos', (select count(*) from contacts),
    'nuevos', (select count(*) from new_c),
    'escribieron', (select count(*) from first_in),
    'mensajes_recibidos', (select count(*) from msg where direction = 'inbound'),
    'mensajes_enviados',  (select count(*) from msg where direction = 'outbound'),
    'respondidos', (select count(*) from resp where t1 is not null),
    'tasa_respuesta', (select case when count(*) = 0 then null
                                   else round(100.0 * count(*) filter (where t1 is not null) / count(*), 1) end from resp),
    'primera_respuesta_min_promedio', (select round(avg(extract(epoch from (t1 - t0)) / 60)::numeric, 1) from resp where t1 is not null),
    'primera_respuesta_min_mediana',  (select round((percentile_cont(0.5) within group (order by extract(epoch from (t1 - t0)) / 60))::numeric, 1)
                                         from resp where t1 is not null),
    'activos_con_busqueda', (select count(*) from contacts c
                              where c.stage not in ('cerrado', 'frio')
                                and (exists (select 1 from contact_labels cl where cl.contact_id = c.id)
                                     or exists (select 1 from notes n where n.contact_id = c.id))),
    'esperando_respuesta', (select count(*) from contacts
                             where last_inbound_at is not null
                               and last_inbound_at > coalesce(last_contacted_at, '-infinity'::timestamptz)
                               and stage not in ('cerrado', 'frio')),
    'sin_nombre', (select count(*) from contacts where name is null),
    'por_dia', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'dia', dd.day,
                 'escribieron', (select count(distinct contact_id) from msg where direction = 'inbound' and lts::date = dd.day),
                 'mensajes',    (select count(*) from msg where direction = 'inbound' and lts::date = dd.day),
                 'nuevos',      (select count(*) from new_c where new_c.day = dd.day)) order by dd.day)
          from days dd), '[]'::jsonb),
    'por_etapa', (select jsonb_build_object(
                    'nuevo',       count(*) filter (where stage = 'nuevo'),
                    'contactado',  count(*) filter (where stage = 'contactado'),
                    'visito',      count(*) filter (where stage = 'visito'),
                    'negociacion', count(*) filter (where stage = 'negociacion'),
                    'cerrado',     count(*) filter (where stage = 'cerrado'),
                    'frio',        count(*) filter (where stage = 'frio')) from contacts),
    'por_canal', (select jsonb_build_object(
                    'whatsapp',  count(*) filter (where channel = 'whatsapp'),
                    'zonaprop',  count(*) filter (where channel = 'zonaprop'),
                    'web',       count(*) filter (where channel = 'web'),
                    'referido',  count(*) filter (where channel = 'referido'),
                    'importado', count(*) filter (where channel = 'importado'),
                    'otro',      count(*) filter (where channel = 'otro')) from contacts),
    'por_etiqueta', coalesce((
        select jsonb_agg(x order by (x->>'total')::int desc, x->>'nombre')
          from (select jsonb_build_object(
                         'nombre', l.name, 'color', l.color,
                         'total', count(cl.contact_id),
                         'activos', count(cl.contact_id) filter (where c.stage not in ('cerrado', 'frio'))) as x
                  from labels l
                  left join contact_labels cl on cl.label_id = l.id
                  left join contacts c on c.id = cl.contact_id
                 where not l.deleted
                 group by l.id, l.name, l.color) s), '[]'::jsonb),
    'por_dia_semana', (select jsonb_agg(coalesce(cnt, 0) order by dow)
                         from generate_series(0, 6) dow
                         left join (select extract(isodow from lts)::int - 1 as d, count(*) as cnt
                                      from msg where direction = 'inbound' group by 1) s on s.d = dow),
    'por_hora', (select jsonb_agg(coalesce(cnt, 0) order by h)
                   from generate_series(0, 23) h
                   left join (select extract(hour from lts)::int as hh, count(*) as cnt
                                from msg where direction = 'inbound' group by 1) s on s.hh = h)
  );
$$;

-- Registro de actividad (para la tabla exportable a CSV)
create or replace function public.activity_log(p_from date, p_to date, p_limit integer default 1000)
returns table (
  ts           timestamptz,
  contact_id   uuid,
  display_name text,
  phone        text,
  direction    text,
  body         text,
  stage        text,
  labels       text
)
language sql stable security invoker set search_path = public as $$
  select m.ts, c.id, coalesce(c.name, c.push_name, c.phone), c.phone, m.direction,
         left(coalesce(m.body, ''), 200), coalesce(m.stage_at, c.stage),
         array_to_string(m.labels_at, ', ')
    from messages m
    join contacts c on c.id = m.contact_id
   where m.ts >= (least(p_from, p_to)::timestamp at time zone 'America/Argentina/Buenos_Aires')
     and m.ts <  ((greatest(p_from, p_to) + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
   order by m.ts desc
   limit least(greatest(coalesce(p_limit, 1000), 1), 10000);
$$;

-- Historial de un contacto (línea de tiempo)
create or replace function public.contact_messages(p_contact_id uuid, p_before timestamptz default null, p_limit integer default 50)
returns setof public.messages
language sql stable security invoker set search_path = public as $$
  select * from messages
   where contact_id = p_contact_id and (p_before is null or ts < p_before)
   order by ts desc
   limit least(greatest(coalesce(p_limit, 50), 1), 500);
$$;


-- Historial de mensajes traído desde Evolution ("Traer chats")
-- p_rows = [{"phone":"549...","id":"ABC","from_me":false,"ts":"...","body":"hola","media":null}]
create or replace function public.wa_import_messages(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r         jsonb;
  v_contact uuid;
  v_rows    integer;
  n         integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'id', '') = '';
    select id into v_contact from contacts where phone = r->>'phone';
    continue when v_contact is null;
    insert into messages (contact_id, wa_message_id, direction, body, media_type, ts)
    values (v_contact, r->>'id',
            case when coalesce((r->>'from_me')::boolean, false) then 'outbound' else 'inbound' end,
            nullif(r->>'body', ''), nullif(r->>'media', ''),
            coalesce(nullif(r->>'ts', '')::timestamptz, now()))
    on conflict (contact_id, wa_message_id) where wa_message_id is not null do nothing;
    get diagnostics v_rows = row_count;
    n := n + v_rows;
  end loop;
  return n;
end $$;
revoke all on function public.wa_import_messages(jsonb) from public, anon, authenticated;
grant execute on function public.wa_import_messages(jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 8) Permisos y tiempo real
-- ---------------------------------------------------------------------
revoke all on function public.wa_map_lid(text, text) from public, anon, authenticated;
revoke all on function public.wa_save_pending(jsonb) from public, anon, authenticated;
revoke all on function public.wa_link_label(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.wa_save_message(text, text, text, boolean, timestamptz, text, text, text, text) from public, anon, authenticated;
revoke all on function public.wa_register_message(text, text, text, boolean, timestamptz, text) from public, anon, authenticated;
revoke all on function public.wa_import_chats(jsonb) from public, anon, authenticated;
grant execute on function public.wa_map_lid(text, text) to service_role;
grant execute on function public.wa_save_pending(jsonb) to service_role;
grant execute on function public.wa_link_label(text, text, text, boolean) to service_role;
grant execute on function public.wa_save_message(text, text, text, boolean, timestamptz, text, text, text, text) to service_role;
grant execute on function public.wa_register_message(text, text, text, boolean, timestamptz, text) to service_role;
grant execute on function public.wa_import_chats(jsonb) to service_role;

revoke all on function public.search_contacts_v2(uuid[], text, text[], boolean, text, integer, timestamptz, uuid) from public, anon;
revoke all on function public.count_contacts_v2(uuid[], text, text[], boolean, text) from public, anon;
revoke all on function public.get_contact_row_v2(uuid) from public, anon;
revoke all on function public.import_contacts_v2(jsonb, uuid, text) from public, anon;
revoke all on function public.crm_stats_v2(date, date) from public, anon;
revoke all on function public.activity_log(date, date, integer) from public, anon;
revoke all on function public.contact_messages(uuid, timestamptz, integer) from public, anon;
revoke all on function public.mark_contacted(uuid) from public, anon;
grant execute on function public.search_contacts_v2(uuid[], text, text[], boolean, text, integer, timestamptz, uuid) to authenticated;
grant execute on function public.count_contacts_v2(uuid[], text, text[], boolean, text) to authenticated;
grant execute on function public.get_contact_row_v2(uuid) to authenticated;
grant execute on function public.import_contacts_v2(jsonb, uuid, text) to authenticated;
grant execute on function public.crm_stats_v2(date, date) to authenticated;
grant execute on function public.activity_log(date, date, integer) to authenticated;
grant execute on function public.contact_messages(uuid, timestamptz, integer) to authenticated;
grant execute on function public.mark_contacted(uuid) to authenticated;

do $$ begin
  begin
    alter publication supabase_realtime add table public.messages;
  exception when duplicate_object then null;
  end;
end $$;
