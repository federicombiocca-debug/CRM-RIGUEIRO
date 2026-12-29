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
