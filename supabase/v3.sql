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
