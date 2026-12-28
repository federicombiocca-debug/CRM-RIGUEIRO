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
