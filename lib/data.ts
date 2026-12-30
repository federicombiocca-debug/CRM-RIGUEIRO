import { supabase } from './supabase';
import type {
  Channel,
  Contact,
  ContactFilters,
  ContactRow,
  ContactSearch,
  Cursor,
  FollowCounts,
  FollowScope,
  Label,
  MatchRow,
  Message,
  Note,
  Property,
  Stage,
} from './types';

export const PAGE_SIZE = 50;

/** Mensaje claro si falta ejecutar el SQL v2 */
function v2Error(error: { code?: string; message: string }, context: string): never {
  if (/PGRST202|PGRST205|Could not find|does not exist/i.test(`${error.code ?? ''} ${error.message}`)) {
    throw new Error('Falta ejecutar v2.sql en Supabase (SQL Editor). ' + context);
  }
  throw new Error(`${context}: ${error.message}`);
}

function filterArgs(filters: ContactFilters) {
  return {
    p_label_ids: filters.labelIds.length ? filters.labelIds : null,
    p_query: filters.query.trim() || null,
    p_stages: filters.stages.length ? filters.stages : null,
    p_unnamed: filters.unnamed,
    p_channel: null,
  };
}

function fail(error: { message: string } | null, context: string): void {
  if (error) throw new Error(`${context}: ${error.message}`);
}

// ------------------------------------------------------------------
// Listado
// ------------------------------------------------------------------
export async function fetchContacts(filters: ContactFilters, cursor: Cursor | null, pageSize = PAGE_SIZE): Promise<ContactRow[]> {
  const { data, error } = await supabase().rpc('search_contacts_v2', {
    ...filterArgs(filters),
    p_limit: pageSize,
    p_cursor_ts: cursor?.ts ?? null,
    p_cursor_id: cursor?.id ?? null,
  });
  if (error) v2Error(error, 'No se pudieron cargar los contactos');
  return (data ?? []) as ContactRow[];
}

export async function countContacts(filters: ContactFilters): Promise<number> {
  const { data, error } = await supabase().rpc('count_contacts_v2', filterArgs(filters));
  if (error) v2Error(error, 'No se pudo contar');
  return Number(data ?? 0);
}

export async function fetchContactRow(id: string): Promise<ContactRow | null> {
  const { data, error } = await supabase().rpc('get_contact_row_v2', { p_id: id });
  if (error) v2Error(error, 'No se pudo cargar el contacto');
  const rows = (data ?? []) as ContactRow[];
  return rows[0] ?? null;
}

export async function fetchMessages(contactId: string, before: string | null, limit = 50): Promise<Message[]> {
  const { data, error } = await supabase().rpc('contact_messages', { p_contact_id: contactId, p_before: before, p_limit: limit });
  if (error) v2Error(error, 'No se pudo cargar el historial');
  return (data ?? []) as Message[];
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
      'id, phone, wa_lid, name, push_name, status, stage, channel, origin, last_interaction_at, last_inbound_at, last_contacted_at, last_message_preview, created_at, ' +
        'search_operation, search_types, rooms_min, rooms_max, zones, budget_max, budget_currency, search_manual, next_action_at, next_action_note',
    )
    .eq('id', id)
    .single();
  if (error && /search_operation|next_action/i.test(error.message)) {
    throw new Error('Falta ejecutar v5.sql en Supabase (SQL Editor).');
  }
  fail(error, 'No se pudo abrir el contacto');
  const c = data as unknown as Contact;
  return { ...c, search_types: c.search_types ?? [], zones: c.zones ?? [] };
}

export async function fetchContactLabelIds(id: string): Promise<string[]> {
  const { data, error } = await supabase().from('contact_labels').select('label_id').eq('contact_id', id);
  fail(error, 'No se pudieron cargar las etiquetas del contacto');
  return (data ?? []).map((r: { label_id: string }) => r.label_id);
}

export async function updateContact(
  id: string,
  patch: Partial<Pick<Contact, 'name' | 'stage' | 'channel' | 'next_action_at' | 'next_action_note'>>,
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
  stage: Stage;
  channel: Channel;
  labelIds: string[];
  note: string;
}): Promise<string> {
  const db = supabase();
  const { data, error } = await db
    .from('contacts')
    .insert({ phone: input.phone, name: input.name.trim() || null, stage: input.stage, channel: input.channel, origin: 'manual' })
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
  nuevos: number;
  actualizados: number;
  sin_cambios: number;
  etiquetados: number;
}

export async function importContacts(
  rows: { phone: string; name: string; labels: string[]; channel?: Channel | null; note?: string }[],
  labelId: string | null,
  channel: Channel,
  onProgress?: (done: number, total: number) => void,
): Promise<ImportResult> {
  const result: ImportResult = { nuevos: 0, actualizados: 0, sin_cambios: 0, etiquetados: 0 };
  const CHUNK = 400;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const { data, error } = await supabase().rpc('import_contacts_v2', { p_rows: chunk, p_label_id: labelId, p_channel: channel });
    if (error) v2Error(error, 'Error al importar');
    const r = data as ImportResult;
    result.nuevos += r.nuevos;
    result.actualizados += r.actualizados;
    result.sin_cambios += r.sin_cambios;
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
  pendingSaved?: number;
  historyMessages?: number;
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

// ------------------------------------------------------------------
// Métricas
// ------------------------------------------------------------------
export interface Stats {
  desde: string;
  hasta: string;
  primer_mensaje: string | null;
  total_contactos: number;
  nuevos: number;
  escribieron: number;
  mensajes_recibidos: number;
  mensajes_enviados: number;
  respondidos: number;
  tasa_respuesta: number | null;
  primera_respuesta_min_promedio: number | null;
  primera_respuesta_min_mediana: number | null;
  activos_con_busqueda: number;
  esperando_respuesta: number;
  sin_nombre: number;
  por_dia: { dia: string; escribieron: number; mensajes: number; nuevos: number }[];
  por_etapa: Record<Stage, number>;
  por_canal: Record<Channel, number>;
  por_etiqueta: { nombre: string; color: number | null; total: number; activos: number }[];
  por_dia_semana: number[];
  por_hora: number[];
}

export async function fetchStats(from: string, to: string): Promise<Stats> {
  const { data, error } = await supabase().rpc('crm_stats_v2', { p_from: from, p_to: to });
  if (error) v2Error(error, 'No se pudieron cargar las métricas');
  return data as Stats;
}

export interface ActivityRow {
  ts: string;
  contact_id: string;
  display_name: string;
  phone: string;
  direction: 'inbound' | 'outbound';
  body: string;
  stage: Stage;
  labels: string | null;
}

export async function fetchActivity(from: string, to: string, limit = 1000): Promise<ActivityRow[]> {
  const { data, error } = await supabase().rpc('activity_log', { p_from: from, p_to: to, p_limit: limit });
  if (error) v2Error(error, 'No se pudo cargar la actividad');
  return (data ?? []) as ActivityRow[];
}

// ------------------------------------------------------------------
// Chats en espera (WhatsApp no informó el número)
// ------------------------------------------------------------------
export interface PendingChat {
  lid: string;
  name: string | null;
  ts: string | null;
  labels: Label[];
}

export async function fetchPendingChats(query: string): Promise<PendingChat[]> {
  const { data, error } = await supabase().rpc('pending_chats_list', { p_query: query.trim() || null, p_limit: 1000 });
  if (error) {
    if (/PGRST202|Could not find/i.test(`${error.code} ${error.message}`)) throw new Error('Falta ejecutar v3.sql en Supabase (SQL Editor).');
    throw new Error(`No se pudo cargar la lista: ${error.message}`);
  }
  return (data ?? []) as PendingChat[];
}

export async function fetchPendingCount(): Promise<{ total: number; con_etiquetas: number } | null> {
  const { data, error } = await supabase().rpc('pending_chats_count');
  if (error) return null;
  return data as { total: number; con_etiquetas: number };
}

export async function resolvePendingChat(lid: string, phone: string): Promise<string | null> {
  const { data, error } = await supabase().rpc('resolve_pending_chat', { p_lid: lid, p_phone: phone });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

export async function discardPendingChat(lid: string): Promise<void> {
  const { error } = await supabase().rpc('discard_pending_chat', { p_lid: lid });
  if (error) throw new Error(error.message);
}

// ------------------------------------------------------------------
// v5 · Qué busca el cliente
// ------------------------------------------------------------------
function v5Error(error: { code?: string; message: string }, context: string): never {
  if (/PGRST202|PGRST205|Could not find|does not exist|search_operation|next_action/i.test(`${error.code ?? ''} ${error.message}`)) {
    throw new Error('Falta ejecutar v5.sql en Supabase (SQL Editor). ' + context);
  }
  throw new Error(`${context}: ${error.message}`);
}

export async function updateContactSearch(id: string, search: ContactSearch): Promise<void> {
  const { error } = await supabase()
    .from('contacts')
    .update({ ...search, search_manual: true })
    .eq('id', id);
  if (error) v5Error(error, 'No se pudo guardar la búsqueda');
}

/** Vuelve a calcular la búsqueda a partir de las etiquetas (descarta lo cargado a mano) */
export async function resetSearchFromLabels(id: string): Promise<void> {
  const { error } = await supabase().rpc('infer_search_from_labels', { p_contact_id: id, p_force: true });
  if (error) v5Error(error, 'No se pudo recalcular');
}

// ------------------------------------------------------------------
// v5 · Seguimientos
// ------------------------------------------------------------------
export const STALE_DAYS = 14;

export async function setNextAction(id: string, at: string | null, note: string | null): Promise<void> {
  const { error } = await supabase()
    .from('contacts')
    .update({ next_action_at: at, next_action_note: at ? note?.trim() || null : null })
    .eq('id', id);
  if (error) v5Error(error, 'No se pudo guardar la próxima acción');
}

export async function fetchFollowups(scope: FollowScope, staleDays = STALE_DAYS): Promise<ContactRow[]> {
  const { data, error } = await supabase().rpc('followups_list', { p_scope: scope, p_stale_days: staleDays, p_limit: 1000 });
  if (error) v5Error(error, 'No se pudieron cargar los seguimientos');
  return (data ?? []) as ContactRow[];
}

export async function fetchFollowCounts(staleDays = STALE_DAYS): Promise<FollowCounts | null> {
  const { data, error } = await supabase().rpc('followups_counts', { p_stale_days: staleDays });
  if (error) return null;
  return data as FollowCounts;
}

// ------------------------------------------------------------------
// v5 · Propiedades
// ------------------------------------------------------------------
export type PropertyInput = Omit<Property, 'id' | 'created_at' | 'archived' | 'sends'>;

export async function fetchProperties(archived = false): Promise<Property[]> {
  const { data, error } = await supabase().rpc('properties_list', { p_archived: archived });
  if (error) v5Error(error, 'No se pudieron cargar las propiedades');
  return ((data ?? []) as Property[]).map((p) => ({ ...p, sends: Number(p.sends ?? 0) }));
}

export async function saveProperty(input: PropertyInput, id?: string): Promise<Property> {
  const db = supabase();
  const q = id ? db.from('properties').update(input).eq('id', id) : db.from('properties').insert(input);
  const { data, error } = await q.select('*').single();
  if (error) v5Error(error, 'No se pudo guardar la propiedad');
  return data as Property;
}

export async function archiveProperty(id: string, archived: boolean): Promise<void> {
  const { error } = await supabase().from('properties').update({ archived }).eq('id', id);
  if (error) v5Error(error, 'No se pudo archivar');
}

export async function deleteProperty(id: string): Promise<void> {
  const { error } = await supabase().from('properties').delete().eq('id', id);
  if (error) v5Error(error, 'No se pudo eliminar');
}

export async function matchProperty(id: string): Promise<MatchRow[]> {
  const { data, error } = await supabase().rpc('match_property', { p_property_id: id });
  if (error) v5Error(error, 'No se pudieron buscar candidatos');
  return ((data ?? []) as MatchRow[]).map((r) => ({
    ...r,
    labels: r.labels ?? [],
    zones: r.zones ?? [],
    search_types: r.search_types ?? [],
    budget_max: r.budget_max === null ? null : Number(r.budget_max),
  }));
}

export async function markPropertySent(propertyId: string, contactId: string): Promise<void> {
  const { error } = await supabase().rpc('mark_property_sent', { p_property_id: propertyId, p_contact_id: contactId });
  if (error) v5Error(error, 'No se pudo registrar el envío');
}

export interface ContactSend {
  sent_at: string;
  property_id: string;
  title: string;
}

export async function fetchContactSends(contactId: string): Promise<ContactSend[]> {
  const { data, error } = await supabase()
    .from('property_sends')
    .select('sent_at, property_id, properties(title)')
    .eq('contact_id', contactId)
    .order('sent_at', { ascending: false })
    .limit(50);
  if (error) return [];
  return ((data ?? []) as unknown as { sent_at: string; property_id: string; properties: { title: string } | null }[]).map((r) => ({
    sent_at: r.sent_at,
    property_id: r.property_id,
    title: r.properties?.title ?? '(propiedad borrada)',
  }));
}

// ------------------------------------------------------------------
// v5 · Rendimiento (visitas, cierres, mes a mes)
// ------------------------------------------------------------------
export interface Rendimiento {
  nuevos: number;
  contactados: number;
  visitas: number;
  negociaciones: number;
  cierres: number;
  frios: number;
  desde_historial: string | null;
  por_mes: { mes: string; nuevos: number; visitas: number; cierres: number }[];
  origen_nuevos: Record<string, number>;
  origen_cierres: Record<string, number>;
}

export async function fetchRendimiento(from: string, to: string): Promise<Rendimiento | null> {
  const { data, error } = await supabase().rpc('crm_rendimiento', { p_from: from, p_to: to });
  if (error) return null;
  return data as Rendimiento;
}

// ------------------------------------------------------------------
// v6 · Tokko Broker
// ------------------------------------------------------------------
export interface TokkoResult {
  nuevas?: number;
  actualizadas?: number;
  archivadas?: number;
  total?: number;
  error?: string;
  debug?: {
    http: number[];
    total_count: number | null;
    recibidas: number;
    descartadas_baja: number;
    no_disponibles: number;
    estados: Record<string, number>;
    sin_lang: boolean;
  };
}

export async function syncTokko(): Promise<TokkoResult> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token ?? '';
  const res = await fetch('/api/tokko', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  try {
    const body = (await res.json()) as TokkoResult;
    if (!res.ok && !body.error) body.error = `Error ${res.status}`;
    return body;
  } catch {
    return { error: `Error ${res.status}` };
  }
}

export interface TokkoLog extends TokkoResult {
  ran_at: string;
}

export async function fetchTokkoLastSync(): Promise<TokkoLog | null> {
  const { data, error } = await supabase().rpc('tokko_last_sync');
  if (error) return null;
  return (data as TokkoLog) ?? null;
}
