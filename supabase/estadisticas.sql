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
