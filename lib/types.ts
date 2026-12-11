export type ContactStatus = 'activo' | 'en_pausa' | 'cerrado';

export const STATUSES: ContactStatus[] = ['activo', 'en_pausa', 'cerrado'];

export const STATUS_LABEL: Record<ContactStatus, string> = {
  activo: 'Activo',
  en_pausa: 'En pausa',
  cerrado: 'Cerrado',
};

export const STATUS_STYLE: Record<ContactStatus, string> = {
  activo: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  en_pausa: 'bg-amber-50 text-amber-700 ring-amber-200',
  cerrado: 'bg-slate-100 text-slate-600 ring-slate-200',
};

export interface Label {
  id: string;
  name: string;
  color: number | null;
  wa_label_id?: string | null;
}

/** Fila del listado (formato de la función search_contacts) */
export interface ContactRow {
  id: string;
  phone: string;
  display_name: string;
  status: ContactStatus;
  last_interaction_at: string;
  last_contacted_at: string | null;
  last_message_preview: string | null;
  labels: Label[];
}

/** Contacto completo (tabla contacts) */
export interface Contact {
  id: string;
  phone: string;
  wa_lid: string | null;
  name: string | null;
  push_name: string | null;
  status: ContactStatus;
  last_interaction_at: string;
  last_inbound_at: string | null;
  last_contacted_at: string | null;
  last_message_preview: string | null;
  created_at: string;
}

export interface Note {
  id: string;
  contact_id: string;
  body: string;
  created_at: string;
}

export interface ContactFilters {
  labelIds: string[];
  query: string;
  status: ContactStatus | null;
}

export interface Cursor {
  ts: string;
  id: string;
}
