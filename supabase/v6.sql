-- =====================================================================
-- CRM Inmobiliario · v6 · Propiedades desde Tokko Broker
--   Las propiedades publicadas en Tokko entran solas a "Propiedades".
--   Las que se dan de baja en Tokko se archivan (no se borran: queda
--   el registro de a quién se las mandaste).
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- Requiere v5.sql
-- =====================================================================

alter table public.properties add column if not exists source     text not null default 'manual';
alter table public.properties add column if not exists tokko_id   bigint;
alter table public.properties add column if not exists photo      text;
alter table public.properties add column if not exists address    text;
alter table public.properties add column if not exists synced_at  timestamptz;

create unique index if not exists properties_tokko_id_key on public.properties (tokko_id) where tokko_id is not null;

create table if not exists public.tokko_sync_log (
  id          bigint generated always as identity primary key,
  ran_at      timestamptz not null default now(),
  nuevas      integer not null default 0,
  actualizadas integer not null default 0,
  archivadas  integer not null default 0,
  total       integer not null default 0,
  error       text
);
alter table public.tokko_sync_log enable row level security;
grant select on public.tokko_sync_log to authenticated;
grant select, insert on public.tokko_sync_log to service_role;
drop policy if exists auth_read on public.tokko_sync_log;
create policy auth_read on public.tokko_sync_log for select to authenticated using (true);

-- Recibe la lista COMPLETA de propiedades activas de Tokko y deja la tabla igual.
-- p_items: [{tokko_id, title, operation, type, rooms, zone, price, currency, link, photo, address}]
create or replace function public.tokko_sync(p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  it        jsonb;
  n_new     int := 0;
  n_upd     int := 0;
  n_arch    int := 0;
  v_id      bigint;
  v_found   boolean;
  v_changed boolean;
begin
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items debe ser una lista';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_id := (it->>'tokko_id')::bigint;
    continue when v_id is null;

    select true,
           (title, operation, type, rooms, zone, price, currency, link, photo, address, archived)
             is distinct from
           (coalesce(nullif(it->>'title', ''), 'Propiedad'), coalesce(it->>'operation', 'venta'), coalesce(it->>'type', 'depto'),
            (it->>'rooms')::smallint, nullif(it->>'zone', ''), (it->>'price')::numeric,
            coalesce(it->>'currency', 'USD'), nullif(it->>'link', ''), nullif(it->>'photo', ''), nullif(it->>'address', ''), false)
      into v_found, v_changed
      from properties where tokko_id = v_id;

    if not coalesce(v_found, false) then
      insert into properties (source, tokko_id, title, operation, type, rooms, zone, price, currency, link, photo, address, synced_at)
      values ('tokko', v_id,
              coalesce(nullif(it->>'title', ''), 'Propiedad'), coalesce(it->>'operation', 'venta'), coalesce(it->>'type', 'depto'),
              (it->>'rooms')::smallint, nullif(it->>'zone', ''), (it->>'price')::numeric,
              coalesce(it->>'currency', 'USD'), nullif(it->>'link', ''), nullif(it->>'photo', ''), nullif(it->>'address', ''), now());
      n_new := n_new + 1;
    elsif v_changed then
      -- El mensaje que escribiste en el CRM no se toca
      update properties
         set title = coalesce(nullif(it->>'title', ''), 'Propiedad'),
             operation = coalesce(it->>'operation', 'venta'),
             type = coalesce(it->>'type', 'depto'),
             rooms = (it->>'rooms')::smallint,
             zone = nullif(it->>'zone', ''),
             price = (it->>'price')::numeric,
             currency = coalesce(it->>'currency', 'USD'),
             link = nullif(it->>'link', ''),
             photo = nullif(it->>'photo', ''),
             address = nullif(it->>'address', ''),
             archived = false,
             synced_at = now()
       where tokko_id = v_id;
      n_upd := n_upd + 1;
    else
      update properties set synced_at = now() where tokko_id = v_id;
    end if;
  end loop;

  -- Las que ya no están publicadas en Tokko se archivan.
  -- Protección: si llegó una lista vacía no se archiva nada (puede ser un error de Tokko).
  if jsonb_array_length(p_items) > 0 then
    update properties p
       set archived = true, synced_at = now()
     where p.source = 'tokko' and not p.archived
       and not exists (select 1 from jsonb_array_elements(p_items) x where (x->>'tokko_id')::bigint = p.tokko_id);
    get diagnostics n_arch = row_count;
  end if;

  insert into tokko_sync_log (nuevas, actualizadas, archivadas, total)
  values (n_new, n_upd, n_arch, jsonb_array_length(p_items));

  return jsonb_build_object('nuevas', n_new, 'actualizadas', n_upd, 'archivadas', n_arch, 'total', jsonb_array_length(p_items));
end $$;

create or replace function public.tokko_log_error(p_error text)
returns void
language sql security definer set search_path = public as $$
  insert into tokko_sync_log (error) values (left(p_error, 500));
$$;

revoke all on function public.tokko_sync(jsonb) from public, anon, authenticated;
revoke all on function public.tokko_log_error(text) from public, anon, authenticated;
grant execute on function public.tokko_sync(jsonb) to service_role;
grant execute on function public.tokko_log_error(text) to service_role;

-- La lista de propiedades suma: origen, foto, dirección y si es nueva (últimos 7 días)
drop function if exists public.properties_list(boolean);
create or replace function public.properties_list(p_archived boolean default false)
returns table (
  id uuid, title text, operation text, type text, rooms smallint, zone text,
  price numeric, currency text, link text, message text, archived boolean,
  created_at timestamptz, sends bigint, source text, photo text, address text
)
language sql stable security invoker set search_path = public as $$
  select p.id, p.title, p.operation, p.type, p.rooms, p.zone, p.price, p.currency, p.link, p.message,
         p.archived, p.created_at,
         (select count(*) from property_sends s where s.property_id = p.id) as sends,
         p.source, p.photo, p.address
    from properties p
   where p.archived = coalesce(p_archived, false)
   order by p.created_at desc;
$$;
revoke all on function public.properties_list(boolean) from public, anon;
grant execute on function public.properties_list(boolean) to authenticated;

create or replace function public.tokko_last_sync()
returns jsonb
language sql stable security invoker set search_path = public as $$
  select to_jsonb(l) from tokko_sync_log l order by ran_at desc limit 1;
$$;
revoke all on function public.tokko_last_sync() from public, anon;
grant execute on function public.tokko_last_sync() to authenticated;
