-- =====================================================================
-- CRM Inmobiliario · Esquema Supabase (PostgreSQL 15+)
-- Ejecutar completo en: Supabase > SQL Editor
-- Se puede volver a ejecutar sin perder datos (no borra tablas).
-- =====================================================================

create extension if not exists pg_trgm;

do $$ begin
  create type contact_status as enum ('activo', 'en_pausa', 'cerrado');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- CONTACTS
-- phone = solo dígitos, formato internacional de WhatsApp (ej. 5492235551234)
-- name  = nombre manual (tiene prioridad) · push_name = nombre de perfil WA
-- ---------------------------------------------------------------------
create table if not exists public.contacts (
  id                   uuid primary key default gen_random_uuid(),
  phone                text not null unique check (phone ~ '^[0-9]{8,15}$'),
  wa_lid               text unique,               -- identificador @lid de WhatsApp (si existe)
  name                 text,
  push_name            text,
  status               contact_status not null default 'activo',
  last_interaction_at  timestamptz not null default now(),  -- último mensaje (entrante o saliente)
  last_inbound_at      timestamptz,                         -- último mensaje del cliente
  last_contacted_at    timestamptz,                         -- última vez que vos le escribiste
  last_message_preview text,
  notes_search         text not null default '',            -- copia de las notas (lo mantiene un trigger)
  search_text          text generated always as (
    lower(coalesce(name, '') || ' ' || coalesce(push_name, '') || ' ' || phone || ' ' || notes_search)
  ) stored,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists contacts_search_trgm    on public.contacts using gin (search_text gin_trgm_ops);
create index if not exists contacts_last_inter_idx on public.contacts (last_interaction_at desc, id desc);
create index if not exists contacts_status_idx     on public.contacts (status);

-- ---------------------------------------------------------------------
-- LABELS (espejo de las etiquetas de WhatsApp Business)
-- ---------------------------------------------------------------------
create table if not exists public.labels (
  id          uuid primary key default gen_random_uuid(),
  wa_label_id text unique,            -- id de WhatsApp; null = etiqueta creada solo en el CRM
  name        text not null,
  color       integer,                -- índice de color de WhatsApp
  deleted     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists labels_name_idx on public.labels (lower(name));

-- ---------------------------------------------------------------------
-- CONTACT_LABELS (N a N)
-- ---------------------------------------------------------------------
create table if not exists public.contact_labels (
  contact_id uuid not null references public.contacts(id) on delete cascade,
  label_id   uuid not null references public.labels(id)   on delete cascade,
  source     text not null default 'whatsapp' check (source in ('whatsapp', 'crm')),
  created_at timestamptz not null default now(),
  primary key (contact_id, label_id)
);

create index if not exists contact_labels_label_idx on public.contact_labels (label_id, contact_id);
alter table public.contact_labels replica identity full;  -- Realtime envía contact_id también en DELETE

-- ---------------------------------------------------------------------
-- NOTES
-- ---------------------------------------------------------------------
create table if not exists public.notes (
  id         uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  body       text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notes_contact_idx on public.notes (contact_id, created_at desc);

-- =====================================================================
-- TRIGGERS
-- =====================================================================
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_contacts_updated on public.contacts;
create trigger trg_contacts_updated before update on public.contacts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_labels_updated on public.labels;
create trigger trg_labels_updated before update on public.labels
  for each row execute function public.set_updated_at();

drop trigger if exists trg_notes_updated on public.notes;
create trigger trg_notes_updated before update on public.notes
  for each row execute function public.set_updated_at();

-- Copia el texto de las notas al contacto para que la búsqueda incluya notas
create or replace function public.refresh_notes_search() returns trigger
language plpgsql as $$
declare
  v_ids uuid[];
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.contact_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.contact_id];
  else
    v_ids := array[new.contact_id, old.contact_id];
  end if;

  update public.contacts c
     set notes_search = coalesce(
       (select string_agg(n.body, ' ' order by n.created_at) from public.notes n where n.contact_id = c.id), '')
   where c.id = any(v_ids);
  return null;
end $$;

drop trigger if exists trg_notes_search on public.notes;
create trigger trg_notes_search after insert or update or delete on public.notes
  for each row execute function public.refresh_notes_search();

-- =====================================================================
-- FUNCIONES PARA EL FRONTEND
-- =====================================================================

-- Listado paginado (keyset) con filtros: etiquetas (todas deben coincidir),
-- texto (nombre, teléfono, notas) y estado. Ordena por última interacción.
-- Página siguiente: pasar last_interaction_at e id de la última fila recibida.
create or replace function public.search_contacts(
  p_label_ids uuid[]         default null,
  p_query     text           default null,
  p_status    contact_status default null,
  p_limit     integer        default 50,
  p_cursor_ts timestamptz    default null,
  p_cursor_id uuid           default null
)
returns table (
  id                   uuid,
  phone                text,
  display_name         text,
  status               contact_status,
  last_interaction_at  timestamptz,
  last_contacted_at    timestamptz,
  last_message_preview text,
  labels               jsonb
)
language sql stable security invoker set search_path = public as $$
  with q as (
    select '%' || replace(replace(replace(lower(trim(coalesce(p_query, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern,
           coalesce(cardinality(p_label_ids), 0) as n_labels
  )
  select c.id,
         c.phone,
         coalesce(c.name, c.push_name, c.phone),
         c.status,
         c.last_interaction_at,
         c.last_contacted_at,
         c.last_message_preview,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
             from contact_labels cl
             join labels l on l.id = cl.label_id
            where cl.contact_id = c.id and not l.deleted
         ), '[]'::jsonb)
    from contacts c, q
   where (p_status is null or c.status = p_status)
     and (q.pattern = '%%' or c.search_text like q.pattern)
     and (q.n_labels = 0 or (
           select count(*) from contact_labels cl
            where cl.contact_id = c.id and cl.label_id = any(p_label_ids)
         ) = q.n_labels)
     and (p_cursor_id is null or (c.last_interaction_at, c.id) < (p_cursor_ts, p_cursor_id))
   order by c.last_interaction_at desc, c.id desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Una sola fila con el mismo formato que search_contacts (para refrescar en tiempo real)
create or replace function public.get_contact_row(p_id uuid)
returns table (
  id                   uuid,
  phone                text,
  display_name         text,
  status               contact_status,
  last_interaction_at  timestamptz,
  last_contacted_at    timestamptz,
  last_message_preview text,
  labels               jsonb
)
language sql stable security invoker set search_path = public as $$
  select c.id,
         c.phone,
         coalesce(c.name, c.push_name, c.phone),
         c.status,
         c.last_interaction_at,
         c.last_contacted_at,
         c.last_message_preview,
         coalesce((
           select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
             from contact_labels cl
             join labels l on l.id = cl.label_id
            where cl.contact_id = c.id and not l.deleted
         ), '[]'::jsonb)
    from contacts c
   where c.id = p_id;
$$;

-- Importación masiva desde CSV o lista pegada.
-- p_rows = [{"phone":"5492235551234","name":"Juan"}, ...]  (teléfonos ya normalizados)
-- No duplica: si el teléfono existe, solo completa el nombre si estaba vacío.
create or replace function public.import_contacts(p_rows jsonb, p_label_id uuid default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_total    integer;
  v_inserted integer;
  v_labeled  integer;
begin
  with src as (
    select distinct on (r.phone) r.phone, nullif(trim(r.name), '') as name
      from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(phone text, name text)
     where r.phone ~ '^[0-9]{8,15}$'
     order by r.phone, (nullif(trim(r.name), '') is null)
  ),
  ins as (
    insert into contacts as c (phone, name)
    select phone, name from src
    on conflict (phone) do update set name = coalesce(c.name, excluded.name)
    returning c.id, (xmax = 0) as inserted
  ),
  lab as (
    insert into contact_labels (contact_id, label_id, source)
    select ins.id, p_label_id, 'crm' from ins where p_label_id is not null
    on conflict do nothing
    returning 1
  )
  select count(*), count(*) filter (where inserted), (select count(*) from lab)
    into v_total, v_inserted, v_labeled
    from ins;

  return jsonb_build_object(
    'total', v_total,
    'nuevos', v_inserted,
    'existentes', v_total - v_inserted,
    'etiquetados', v_labeled
  );
end $$;

-- Marca "contactado" al hacer clic en el botón de WhatsApp
create or replace function public.mark_contacted(p_contact_id uuid)
returns timestamptz
language sql security invoker set search_path = public as $$
  update contacts set last_contacted_at = now() where id = p_contact_id
  returning last_contacted_at;
$$;

-- =====================================================================
-- FUNCIONES PARA EL WEBHOOK (solo service_role)
-- Hacen el upsert en una sola transacción por evento.
-- =====================================================================

-- Mensaje entrante/saliente → crea o actualiza SOLO ese contacto
create or replace function public.wa_upsert_contact(
  p_phone     text,
  p_lid       text,
  p_push_name text,
  p_from_me   boolean,
  p_ts        timestamptz,
  p_preview   text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_ts timestamptz := coalesce(p_ts, now());
begin
  -- Si el LID quedó asociado a otro número, se libera (evita choque de unique)
  if p_lid is not null then
    update contacts set wa_lid = null where wa_lid = p_lid and phone <> p_phone;
  end if;

  insert into contacts as c (phone, wa_lid, push_name, last_interaction_at,
                             last_inbound_at, last_contacted_at, last_message_preview)
  values (p_phone,
          p_lid,
          case when p_from_me then null else nullif(trim(p_push_name), '') end,  -- en salientes pushName es el tuyo
          v_ts,
          case when p_from_me then null else v_ts end,
          case when p_from_me then v_ts end,
          p_preview)
  on conflict (phone) do update set
    wa_lid               = coalesce(excluded.wa_lid, c.wa_lid),
    push_name            = coalesce(excluded.push_name, c.push_name),
    last_interaction_at  = greatest(c.last_interaction_at, excluded.last_interaction_at),
    last_inbound_at      = greatest(c.last_inbound_at, excluded.last_inbound_at),
    last_contacted_at    = greatest(c.last_contacted_at, excluded.last_contacted_at),
    last_message_preview = case
                             when excluded.last_interaction_at >= c.last_interaction_at
                             then coalesce(excluded.last_message_preview, c.last_message_preview)
                             else c.last_message_preview
                           end
  returning id into v_id;

  return v_id;
end $$;

-- Etiqueta creada / renombrada / borrada en WhatsApp Business
create or replace function public.wa_upsert_label(
  p_wa_label_id text,
  p_name        text,
  p_color       integer,
  p_deleted     boolean
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  insert into labels as l (wa_label_id, name, color, deleted)
  values (p_wa_label_id,
          coalesce(nullif(trim(p_name), ''), 'Etiqueta ' || p_wa_label_id),
          p_color,
          coalesce(p_deleted, false))
  on conflict (wa_label_id) do update set
    name    = coalesce(nullif(trim(p_name), ''), l.name),
    color   = coalesce(excluded.color, l.color),
    deleted = excluded.deleted
  returning id into v_id;

  if coalesce(p_deleted, false) then
    delete from contact_labels where label_id = v_id;
  end if;

  return v_id;
end $$;

-- Etiqueta asignada / quitada a un chat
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
begin
  select id into v_contact
    from contacts
   where (p_phone is not null and phone = p_phone)
      or (p_lid   is not null and wa_lid = p_lid)
   limit 1;

  if v_contact is null then
    if not p_add or p_phone is null then
      return false;  -- chat desconocido sin número resoluble: se ignora
    end if;
    insert into contacts (phone, wa_lid) values (p_phone, p_lid)
    on conflict (phone) do nothing
    returning id into v_contact;
    if v_contact is null then
      select id into v_contact from contacts where phone = p_phone;
    end if;
  end if;

  -- La etiqueta puede llegar antes que su evento labels.edit: se crea provisoria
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
    insert into contact_labels (contact_id, label_id, source)
    values (v_contact, v_label, 'whatsapp')
    on conflict do nothing;
  else
    delete from contact_labels where contact_id = v_contact and label_id = v_label;
  end if;

  return true;
end $$;

-- Importa en tandalos chats que ya existen en WhatsApp
-- p_rows = [{"phone":"549...","lid":null,"name":"Juan","ts":"2026-12-01T10:00:00Z","labels":["1","5"]}, ...]
create or replace function public.wa_import_chats(p_rows jsonb)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r   jsonb;
  lab text;
  n   integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    if coalesce(r->>'phone', '') !~ '^[0-9]{8,15}$' then
      continue;
    end if;

    perform wa_upsert_contact(
      r->>'phone',
      nullif(r->>'lid', ''),
      nullif(r->>'name', ''),
      false,
      nullif(r->>'ts', '')::timestamptz,
      null
    );

    for lab in select jsonb_array_elements_text(coalesce(r->'labels', '[]'::jsonb)) loop
      perform wa_link_label(r->>'phone', null, lab, true);
    end loop;

    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.wa_import_chats(jsonb) from public, anon, authenticated;
grant execute on function public.wa_import_chats(jsonb) to service_role;

revoke all on function public.wa_upsert_contact(text, text, text, boolean, timestamptz, text) from public, anon, authenticated;
revoke all on function public.wa_upsert_label(text, text, integer, boolean)                  from public, anon, authenticated;
revoke all on function public.wa_link_label(text, text, text, boolean)                       from public, anon, authenticated;
grant execute on function public.wa_upsert_contact(text, text, text, boolean, timestamptz, text) to service_role;
grant execute on function public.wa_upsert_label(text, text, integer, boolean)                  to service_role;
grant execute on function public.wa_link_label(text, text, text, boolean)                       to service_role;

revoke all on function public.search_contacts(uuid[], text, contact_status, integer, timestamptz, uuid) from public, anon;
revoke all on function public.mark_contacted(uuid) from public, anon;
revoke all on function public.get_contact_row(uuid) from public, anon;
revoke all on function public.import_contacts(jsonb, uuid) from public, anon;
grant execute on function public.search_contacts(uuid[], text, contact_status, integer, timestamptz, uuid) to authenticated;
grant execute on function public.mark_contacted(uuid) to authenticated;
grant execute on function public.get_contact_row(uuid) to authenticated;
grant execute on function public.import_contacts(jsonb, uuid) to authenticated;

-- =====================================================================
-- SEGURIDAD (RLS): solo usuarios logueados. El webhook usa service_role.
-- Desactivá el registro público en Supabase > Authentication.
-- =====================================================================
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.contacts, public.labels, public.contact_labels, public.notes to authenticated;
grant select, insert, update, delete on public.contacts, public.labels, public.contact_labels, public.notes to service_role;
revoke all on public.contacts, public.labels, public.contact_labels, public.notes from anon;

alter table public.contacts       enable row level security;
alter table public.labels         enable row level security;
alter table public.contact_labels enable row level security;
alter table public.notes          enable row level security;

drop policy if exists auth_all on public.contacts;
drop policy if exists auth_all on public.labels;
drop policy if exists auth_all on public.contact_labels;
drop policy if exists auth_all on public.notes;
create policy auth_all on public.contacts       for all to authenticated using (true) with check (true);
create policy auth_all on public.labels         for all to authenticated using (true) with check (true);
create policy auth_all on public.contact_labels for all to authenticated using (true) with check (true);
create policy auth_all on public.notes          for all to authenticated using (true) with check (true);

-- =====================================================================
-- REALTIME: el frontend recibe solo la fila que cambió
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['contacts', 'labels', 'contact_labels'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;


-- =====================================================================
-- CRM Inmobiliario · Estadísticas
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- =====================================================================

-- 1) Origen de cada contacto (para no mezclar importaciones con consultas reales)
alter table public.contacts add column if not exists origin text not null default 'manual';
-- valores: 'manual' · 'whatsapp' (te escribió) · 'whatsapp_historial' (chat viejo) · 'importado' (CSV)

-- Contactos que ya existían y vinieron de WhatsApp
update public.contacts set origin = 'whatsapp'
 where origin = 'manual' and (push_name is not null or wa_lid is not null or last_message_preview is not null);

create index if not exists contacts_created_idx on public.contacts (created_at);

-- 2) Registro de cada mensaje (solo fecha y sentido, NUNCA el contenido)
create table if not exists public.contact_events (
  id         bigint generated always as identity primary key,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  from_me    boolean not null,
  ts         timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists contact_events_ts_idx      on public.contact_events (ts);
create index if not exists contact_events_contact_idx on public.contact_events (contact_id, ts);

alter table public.contact_events enable row level security;
grant select on public.contact_events to authenticated;
grant select, insert, delete on public.contact_events to service_role;
drop policy if exists auth_read on public.contact_events;
create policy auth_read on public.contact_events for select to authenticated using (true);

-- 3) Mensaje en vivo desde el webhook: actualiza el contacto + registra el mensaje
create or replace function public.wa_register_message(
  p_phone     text,
  p_lid       text,
  p_push_name text,
  p_from_me   boolean,
  p_ts        timestamptz,
  p_preview   text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_existed boolean;
  v_id      uuid;
begin
  select exists(select 1 from contacts where phone = p_phone) into v_existed;
  v_id := wa_upsert_contact(p_phone, p_lid, p_push_name, p_from_me, p_ts, p_preview);
  if not v_existed then
    update contacts set origin = 'whatsapp' where id = v_id;
  end if;
  insert into contact_events (contact_id, from_me, ts) values (v_id, p_from_me, coalesce(p_ts, now()));
  return v_id;
end $$;

revoke all on function public.wa_register_message(text, text, text, boolean, timestamptz, text) from public, anon, authenticated;
grant execute on function public.wa_register_message(text, text, text, boolean, timestamptz, text) to service_role;

-- 4) Importaciones marcan su origen (no cuentan como "consultas nuevas")
create or replace function public.import_contacts(p_rows jsonb, p_label_id uuid default null)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_total    integer;
  v_inserted integer;
  v_labeled  integer;
begin
  with src as (
    select distinct on (r.phone) r.phone, nullif(trim(r.name), '') as name
      from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(phone text, name text)
     where r.phone ~ '^[0-9]{8,15}$'
     order by r.phone, (nullif(trim(r.name), '') is null)
  ),
  ins as (
    insert into contacts as c (phone, name, origin)
    select phone, name, 'importado' from src
    on conflict (phone) do update set name = coalesce(c.name, excluded.name)
    returning c.id, (xmax = 0) as inserted
  ),
  lab as (
    insert into contact_labels (contact_id, label_id, source)
    select ins.id, p_label_id, 'crm' from ins where p_label_id is not null
    on conflict do nothing
    returning 1
  )
  select count(*), count(*) filter (where inserted), (select count(*) from lab)
    into v_total, v_inserted, v_labeled
    from ins;

  return jsonb_build_object('total', v_total, 'nuevos', v_inserted,
                            'existentes', v_total - v_inserted, 'etiquetados', v_labeled);
end $$;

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
    if coalesce(r->>'phone', '') !~ '^[0-9]{8,15}$' then
      continue;
    end if;
    select exists(select 1 from contacts where phone = r->>'phone') into v_existed;
    v_id := wa_upsert_contact(r->>'phone', nullif(r->>'lid', ''), nullif(r->>'name', ''), false,
                              nullif(r->>'ts', '')::timestamptz, null);
    if not v_existed then
      update contacts set origin = 'whatsapp_historial' where id = v_id;
    end if;
    for lab in select jsonb_array_elements_text(coalesce(r->'labels', '[]'::jsonb)) loop
      perform wa_link_label(r->>'phone', null, lab, true);
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 5) Todas las cifras del panel en una sola consulta
create or replace function public.crm_stats(p_days integer default 30)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with
  tz as (select 'America/Argentina/Buenos_Aires'::text as z),
  rng as (
    select greatest(1, least(coalesce(p_days, 30), 730)) as days,
           (date_trunc('day', now() at time zone (select z from tz))
              - make_interval(days => greatest(1, least(coalesce(p_days, 30), 730)) - 1))
              at time zone (select z from tz) as since
  ),
  ev as (
    select e.contact_id, e.from_me, e.ts at time zone (select z from tz) as lts
      from contact_events e, rng
     where e.ts >= rng.since
  ),
  days as (
    select d::date as day
      from rng, generate_series((rng.since at time zone (select z from tz))::date,
                                (now() at time zone (select z from tz))::date, interval '1 day') d
  ),
  daily as (
    select dd.day,
           (select count(distinct ev.contact_id) from ev where not ev.from_me and ev.lts::date = dd.day) as escribieron,
           (select count(*) from contacts c
             where c.origin in ('whatsapp', 'manual')
               and (c.created_at at time zone (select z from tz))::date = dd.day) as nuevos
      from days dd
  )
  select jsonb_build_object(
    'dias', (select days from rng),
    'desde', (select since from rng),
    'total_contactos', (select count(*) from contacts),
    'eventos_registrados', (select count(*) from contact_events),
    'primer_evento', (select min(ts) from contact_events),
    'escribieron', (select count(distinct contact_id) from ev where not from_me),
    'mensajes_recibidos', (select count(*) from ev where not from_me),
    'nuevos', (select count(*) from contacts, rng where created_at >= rng.since and origin in ('whatsapp', 'manual')),
    'nuevos_whatsapp', (select count(*) from contacts, rng where created_at >= rng.since and origin = 'whatsapp'),
    'contactados', (select count(*) from contacts, rng where last_contacted_at >= rng.since),
    'esperando_respuesta', (select count(*) from contacts
                             where last_inbound_at is not null
                               and last_inbound_at > coalesce(last_contacted_at, '-infinity'::timestamptz)
                               and status <> 'cerrado'),
    'por_dia', coalesce((select jsonb_agg(jsonb_build_object('dia', day, 'escribieron', escribieron, 'nuevos', nuevos) order by day) from daily), '[]'::jsonb),
    'por_etiqueta', coalesce((
        select jsonb_agg(x order by (x->>'total')::int desc, x->>'nombre')
          from (select jsonb_build_object(
                         'nombre', l.name,
                         'color', l.color,
                         'total', count(cl.contact_id),
                         'activos', count(cl.contact_id) filter (where c.status = 'activo')) as x
                  from labels l
                  left join contact_labels cl on cl.label_id = l.id
                  left join contacts c on c.id = cl.contact_id
                 where not l.deleted
                 group by l.id, l.name, l.color) s), '[]'::jsonb),
    'por_estado', (select jsonb_build_object(
                     'activo',   count(*) filter (where status = 'activo'),
                     'en_pausa', count(*) filter (where status = 'en_pausa'),
                     'cerrado',  count(*) filter (where status = 'cerrado')) from contacts),
    'por_dia_semana', (select jsonb_agg(coalesce(cnt, 0) order by dow)
                         from generate_series(0, 6) dow
                         left join (select extract(isodow from lts)::int - 1 as d, count(*) as cnt
                                      from ev where not from_me group by 1) s on s.d = dow),
    'por_hora', (select jsonb_agg(coalesce(cnt, 0) order by h)
                   from generate_series(0, 23) h
                   left join (select extract(hour from lts)::int as hh, count(*) as cnt
                                from ev where not from_me group by 1) s on s.hh = h)
  );
$$;

revoke all on function public.crm_stats(integer) from public, anon;
grant execute on function public.crm_stats(integer) to authenticated;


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
  from contacts c;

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


-- =====================================================================
-- CRM Inmobiliario · v3 · Chats en espera (sin número visible)
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- Requiere v2.sql
-- =====================================================================

-- Lista de chats en espera, con los nombres de sus etiquetas
create or replace function public.pending_chats_list(p_query text default null, p_limit integer default 500)
returns table (lid text, name text, ts timestamptz, labels jsonb)
language sql stable security definer set search_path = public as $$
  select p.lid,
         p.name,
         p.ts,
         coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by l.name)
                     from labels l where l.wa_label_id = any(p.labels) and not l.deleted), '[]'::jsonb)
    from wa_pending_chats p
   where p_query is null or p_query = '' or lower(coalesce(p.name, '')) like '%' || lower(p_query) || '%'
   order by (cardinality(p.labels) > 0) desc, p.ts desc nulls last
   limit least(greatest(coalesce(p_limit, 500), 1), 5000);
$$;

create or replace function public.pending_chats_count()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'con_etiquetas', count(*) filter (where cardinality(labels) > 0)
  ) from wa_pending_chats;
$$;

-- Completar a mano el número de un chat en espera: crea el contacto con su nombre y etiquetas
create or replace function public.resolve_pending_chat(p_lid text, p_phone text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_phone !~ '^[0-9]{8,15}$' then
    raise exception 'Teléfono inválido';
  end if;
  if not exists (select 1 from wa_pending_chats where lid = p_lid) then
    raise exception 'Ese chat ya no está en espera';
  end if;
  perform wa_map_lid(p_lid, p_phone);
  select id into v_id from contacts where phone = p_phone;
  return v_id;
end $$;

-- Descartar un chat en espera (por ejemplo, un contacto personal)
create or replace function public.discard_pending_chat(p_lid text)
returns void
language sql security definer set search_path = public as $$
  delete from wa_pending_chats where lid = p_lid;
$$;

revoke all on function public.pending_chats_list(text, integer) from public, anon;
revoke all on function public.pending_chats_count() from public, anon;
revoke all on function public.resolve_pending_chat(text, text) from public, anon;
revoke all on function public.discard_pending_chat(text) from public, anon;
grant execute on function public.pending_chats_list(text, integer) to authenticated;
grant execute on function public.pending_chats_count() to authenticated;
grant execute on function public.resolve_pending_chat(text, text) to authenticated;
grant execute on function public.discard_pending_chat(text) to authenticated;


-- =====================================================================
-- CRM Inmobiliario · v4 · Orígenes Facebook / Instagram / Cartel
--   + importación con columna de origen y notas por fila
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- Requiere v2.sql
-- =====================================================================

alter table public.contacts drop constraint if exists contacts_channel_chk;
alter table public.contacts add constraint contacts_channel_chk
  check (channel in ('whatsapp', 'facebook', 'instagram', 'zonaprop', 'web', 'referido', 'cartel', 'importado', 'otro'));

-- Importación: p_rows = [{"phone":"549...","name":"Juan","labels":["2 AMBIENTES"],"channel":"facebook","note":"..."}]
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
  v_channel  text := case when p_channel in ('whatsapp','facebook','instagram','zonaprop','web','referido','cartel','importado','otro')
                          then p_channel else 'importado' end;
  v_row_ch   text;
  v_note     text;
  n_new      integer := 0;
  n_upd      integer := 0;
  n_same     integer := 0;
  n_lab      integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(r->>'phone', '') !~ '^[0-9]{8,15}$';
    v_new_name := nullif(trim(r->>'name'), '');
    v_row_ch   := case when r->>'channel' in ('whatsapp','facebook','instagram','zonaprop','web','referido','cartel','importado','otro')
                       then r->>'channel' else v_channel end;
    v_note     := nullif(trim(r->>'note'), '');
    v_changed  := false;
    v_id := null; v_name := null;

    select id, name into v_id, v_name from contacts where phone = r->>'phone';
    v_existed := v_id is not null;

    if not v_existed then
      insert into contacts (phone, name, origin, channel, stage)
      values (r->>'phone', v_new_name, 'importado', v_row_ch, 'nuevo')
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

    -- nota del archivo (no se repite si ya estaba igual)
    if v_note is not null and not exists (select 1 from notes where contact_id = v_id and body = v_note) then
      insert into notes (contact_id, body) values (v_id, v_note);
      v_changed := true;
    end if;

    if v_existed then
      if v_changed then n_upd := n_upd + 1; else n_same := n_same + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('nuevos', n_new, 'actualizados', n_upd, 'sin_cambios', n_same, 'etiquetados', n_lab);
end $$;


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
    'por_canal', coalesce((select jsonb_object_agg(channel, n) from (select channel, count(*) as n from contacts group by channel) s), '{}'::jsonb),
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


revoke all on function public.import_contacts_v2(jsonb, uuid, text) from public, anon;
revoke all on function public.crm_stats_v2(date, date) from public, anon;
grant execute on function public.import_contacts_v2(jsonb, uuid, text) to authenticated;
grant execute on function public.crm_stats_v2(date, date) to authenticated;
