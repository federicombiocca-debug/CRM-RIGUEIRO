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

// ---------- Etapas del embudo ----------
export type Stage = 'nuevo' | 'contactado' | 'visito' | 'negociacion' | 'cerrado' | 'frio';
export const STAGES: Stage[] = ['nuevo', 'contactado', 'visito', 'negociacion', 'cerrado', 'frio'];
export const STAGE_LABEL: Record<Stage, string> = {
  nuevo: 'Nuevo',
  contactado: 'Contactado',
  visito: 'Visitó',
  negociacion: 'En negociación',
  cerrado: 'Cerrado',
  frio: 'Frío',
};
export const STAGE_STYLE: Record<Stage, string> = {
  nuevo: 'bg-sky-50 text-sky-700 ring-sky-200',
  contactado: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  visito: 'bg-violet-50 text-violet-700 ring-violet-200',
  negociacion: 'bg-amber-50 text-amber-700 ring-amber-200',
  cerrado: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  frio: 'bg-slate-100 text-slate-600 ring-slate-200',
};

// ---------- Origen del lead ----------
export type Channel = 'whatsapp' | 'facebook' | 'instagram' | 'zonaprop' | 'web' | 'referido' | 'cartel' | 'importado' | 'otro';
export const CHANNELS: Channel[] = ['whatsapp', 'facebook', 'instagram', 'zonaprop', 'web', 'referido', 'cartel', 'importado', 'otro'];
export const CHANNEL_LABEL: Record<Channel, string> = {
  whatsapp: 'WhatsApp directo',
  facebook: 'Facebook',
  instagram: 'Instagram',
  zonaprop: 'Zonaprop',
  web: 'Web',
  referido: 'Referido',
  cartel: 'Cartel / cartelería',
  importado: 'Importado',
  otro: 'Otro',
};

export interface Message {
  id: number;
  contact_id: string;
  wa_message_id: string | null;
  direction: 'inbound' | 'outbound';
  body: string | null;
  media_type: string | null;
  ts: string;
}

export interface Label {
  id: string;
  name: string;
  color: number | null;
  wa_label_id?: string | null;
}

/** Fila del listado (vista contact_rows) */
export interface ContactRow {
  id: string;
  phone: string;
  display_name: string;
  has_name: boolean;
  push_name: string | null;
  stage: Stage;
  channel: Channel;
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
  stage: Stage;
  channel: Channel;
  origin: string;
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
  stages: Stage[];
  unnamed: boolean;
}

export interface Cursor {
  ts: string;
  id: string;
}
