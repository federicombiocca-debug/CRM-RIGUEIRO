import { supabase } from './supabase';
import type { Contact, ContactFilters, ContactRow, ContactStatus, Cursor, Label, Note } from './types';

export const PAGE_SIZE = 50;

function fail(error: { message: string } | null, context: string): void {
  if (error) throw new Error(`${context}: ${error.message}`);
}

// ------------------------------------------------------------------
// Listado
// ------------------------------------------------------------------
export async function fetchContacts(filters: ContactFilters, cursor: Cursor | null): Promise<ContactRow[]> {
  const { data, error } = await supabase().rpc('search_contacts', {
    p_label_ids: filters.labelIds.length ? filters.labelIds : null,
    p_query: filters.query.trim() || null,
    p_status: filters.status,
    p_limit: PAGE_SIZE,
    p_cursor_ts: cursor?.ts ?? null,
    p_cursor_id: cursor?.id ?? null,
  });
  fail(error, 'No se pudieron cargar los contactos');
  return (data ?? []) as ContactRow[];
}

export async function fetchContactRow(id: string): Promise<ContactRow | null> {
  const { data, error } = await supabase().rpc('get_contact_row', { p_id: id });
  fail(error, 'No se pudo cargar el contacto');
  const rows = (data ?? []) as ContactRow[];
  return rows[0] ?? null;
}

export async function markContacted(id: string): Promise<string | null> {
  const { data, error } = await supabase().rpc('mark_contacted', { p_contact_id: id });
  fail(error, 'No se pudo registrar el contacto');
  return (data as string | null) ?? null;
}

// ------------------------------------------------------------------
// Etiquetas
// ------------------------------------------------------------------
export async function fetchLabels(): Promise<Label[]> {
  const { data, error } = await supabase()
    .from('labels')
    .select('id, name, color, wa_label_id')
    .eq('deleted', false)
    .order('name');
  fail(error, 'No se pudieron cargar las etiquetas');
  return (data ?? []) as Label[];
}

export async function createLabel(name: string): Promise<Label> {
  const clean = name.trim().replace(/^#/, '');
  const { data, error } = await supabase()
    .from('labels')
    .insert({ name: clean })
    .select('id, name, color, wa_label_id')
    .single();
  fail(error, 'No se pudo crear la etiqueta');
  return data as Label;
}

export async function setContactLabel(contactId: string, labelId: string, on: boolean): Promise<void> {
  if (on) {
    const { error } = await supabase()
      .from('contact_labels')
      .upsert({ contact_id: contactId, label_id: labelId, source: 'crm' }, { onConflict: 'contact_id,label_id', ignoreDuplicates: true });
    fail(error, 'No se pudo asignar la etiqueta');
  } else {
    const { error } = await supabase()
      .from('contact_labels')
      .delete()
      .eq('contact_id', contactId)
      .eq('label_id', labelId);
    fail(error, 'No se pudo quitar la etiqueta');
  }
}

// ------------------------------------------------------------------
// Contacto
// ------------------------------------------------------------------
export async function fetchContact(id: string): Promise<Contact> {
  const { data, error } = await supabase()
    .from('contacts')
    .select(
      'id, phone, wa_lid, name, push_name, status, last_interaction_at, last_inbound_at, last_contacted_at, last_message_preview, created_at',
    )
    .eq('id', id)
    .single();
  fail(error, 'No se pudo abrir el contacto');
  return data as Contact;
}

export async function fetchContactLabelIds(id: string): Promise<string[]> {
  const { data, error } = await supabase().from('contact_labels').select('label_id').eq('contact_id', id);
  fail(error, 'No se pudieron cargar las etiquetas del contacto');
  return (data ?? []).map((r: { label_id: string }) => r.label_id);
}

export async function updateContact(
  id: string,
  patch: Partial<Pick<Contact, 'name' | 'status'>>,
): Promise<void> {
  const { error } = await supabase().from('contacts').update(patch).eq('id', id);
  fail(error, 'No se pudo guardar');
}

export async function deleteContact(id: string): Promise<void> {
  const { error } = await supabase().from('contacts').delete().eq('id', id);
  fail(error, 'No se pudo eliminar');
}

export class DuplicatePhoneError extends Error {
  constructor(public existingId: string | null) {
    super('Ya existe un contacto con ese teléfono');
  }
}

export async function createContact(input: {
  phone: string;
  name: string;
  status: ContactStatus;
  labelIds: string[];
  note: string;
}): Promise<string> {
  const db = supabase();
  const { data, error } = await db
    .from('contacts')
    .insert({ phone: input.phone, name: input.name.trim() || null, status: input.status })
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') {
      const { data: existing } = await db.from('contacts').select('id').eq('phone', input.phone).maybeSingle();
      throw new DuplicatePhoneError((existing as { id: string } | null)?.id ?? null);
    }
    fail(error, 'No se pudo crear el contacto');
  }

  const id = (data as { id: string }).id;

  if (input.labelIds.length) {
    const { error: e2 } = await db
      .from('contact_labels')
      .insert(input.labelIds.map((label_id) => ({ contact_id: id, label_id, source: 'crm' })));
    fail(e2, 'Contacto creado, pero no se pudieron asignar las etiquetas');
  }
  if (input.note.trim()) await addNote(id, input.note);

  return id;
}

// ------------------------------------------------------------------
// Notas
// ------------------------------------------------------------------
export async function fetchNotes(contactId: string): Promise<Note[]> {
  const { data, error } = await supabase()
    .from('notes')
    .select('id, contact_id, body, created_at')
    .eq('contact_id', contactId)
    .order('created_at', { ascending: false });
  fail(error, 'No se pudieron cargar las notas');
  return (data ?? []) as Note[];
}

export async function addNote(contactId: string, body: string): Promise<Note> {
  const { data, error } = await supabase()
    .from('notes')
    .insert({ contact_id: contactId, body: body.trim() })
    .select('id, contact_id, body, created_at')
    .single();
  fail(error, 'No se pudo guardar la nota');
  return data as Note;
}

export async function deleteNote(id: string): Promise<void> {
  const { error } = await supabase().from('notes').delete().eq('id', id);
  fail(error, 'No se pudo borrar la nota');
}

// ------------------------------------------------------------------
// Importación masiva (en tandas de 500)
// ------------------------------------------------------------------
export interface ImportResult {
  total: number;
  nuevos: number;
  existentes: number;
  etiquetados: number;
}

export async function importContacts(
  rows: { phone: string; name: string }[],
  labelId: string | null,
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const result: ImportResult = { total: 0, nuevos: 0, existentes: 0, etiquetados: 0 };
  const CHUNK = 500;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { data, error } = await supabase().rpc('import_contacts', { p_rows: chunk, p_label_id: labelId });
    fail(error, 'Error al importar');
    const r = data as ImportResult;
    result.total += r.total;
    result.nuevos += r.nuevos;
    result.existentes += r.existentes;
    result.etiquetados += r.etiquetados;
    onProgress?.(Math.min(i + CHUNK, rows.length), rows.length);
  }
  return result;
}

// ------------------------------------------------------------------
// Conexión de WhatsApp (pasa por el servidor del CRM, nunca directo a Evolution)
// ------------------------------------------------------------------
export type WaState = 'open' | 'connecting' | 'close' | 'none' | 'error';

export interface WaResponse {
  configured?: boolean;
  state?: WaState;
  number?: string | null;
  name?: string | null;
  qr?: string | null;
  pairingCode?: string | null;
  warnings?: string[];
  imported?: number;
  labels?: number;
  found?: number;
  totalChats?: number;
  groups?: number;
  resolvedFromMessages?: number;
  unresolved?: number;
  error?: string;
}

export async function whatsappApi(action?: 'connect' | 'logout' | 'import'): Promise<WaResponse> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token ?? '';
  const res = await fetch('/api/whatsapp', {
    method: action ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: action ? JSON.stringify({ action }) : undefined,
    cache: 'no-store',
  });
  let body: WaResponse;
  try {
    body = (await res.json()) as WaResponse;
  } catch {
    body = { error: `Error ${res.status}` };
  }
  if (!res.ok && !body.error) body.error = `Error ${res.status}`;
  return body;
}
