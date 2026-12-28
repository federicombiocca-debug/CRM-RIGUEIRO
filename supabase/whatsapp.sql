-- =====================================================================
-- CRM Inmobiliario · Agregado para "Conectar WhatsApp"
-- Ejecutar en: Supabase > SQL Editor (se puede ejecutar más de una vez)
-- =====================================================================

-- Importa en tanda los chats que ya existen en WhatsApp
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
