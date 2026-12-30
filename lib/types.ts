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
  nuevo: 'bg-white text-stone-700 ring-stone-200',
  contactado: 'bg-white text-stone-700 ring-stone-200',
  visito: 'bg-white text-stone-700 ring-stone-200',
  negociacion: 'bg-white text-stone-700 ring-stone-200',
  cerrado: 'bg-white text-stone-700 ring-stone-200',
  frio: 'bg-white text-stone-500 ring-stone-200',
};

/** Color saturado del punto de cada etapa */
export const STAGE_COLOR: Record<Stage, string> = {
  nuevo: '#0ea5e9',
  contactado: '#6366f1',
  visito: '#14b8a6',
  negociacion: '#f59e0b',
  cerrado: '#10b981',
  frio: '#94a3b8',
};
/** Pill teñida de cada etapa */
export const STAGE_PILL: Record<Stage, string> = {
  nuevo: 'bg-sky-50 text-sky-700 border-sky-200',
  contactado: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  visito: 'bg-teal-50 text-teal-700 border-teal-200',
  negociacion: 'bg-amber-50 text-amber-800 border-amber-300/80',
  cerrado: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  frio: 'bg-slate-100 text-slate-600 border-slate-200',
};
/** Compatibilidad: clase de fondo para el punto */
export const STAGE_DOT: Record<Stage, string> = {
  nuevo: 'bg-[#0ea5e9]',
  contactado: 'bg-[#6366f1]',
  visito: 'bg-[#14b8a6]',
  negociacion: 'bg-[#f59e0b]',
  cerrado: 'bg-[#10b981]',
  frio: 'bg-[#94a3b8]',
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
  next_action_at?: string | null;
  next_action_note?: string | null;
  search_operation?: Operation | null;
  search_types?: PropType[];
  rooms_min?: number | null;
  rooms_max?: number | null;
  zones?: string[];
  budget_max?: number | null;
  budget_currency?: Currency;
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
  search_operation: Operation | null;
  search_types: PropType[];
  rooms_min: number | null;
  rooms_max: number | null;
  zones: string[];
  budget_max: number | null;
  budget_currency: Currency;
  search_manual: boolean;
  next_action_at: string | null;
  next_action_note: string | null;
}

export type ContactSearch = Pick<
  Contact,
  'search_operation' | 'search_types' | 'rooms_min' | 'rooms_max' | 'zones' | 'budget_max' | 'budget_currency'
>;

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

// ---------- Búsqueda y propiedades ----------
export type Operation = 'venta' | 'alquiler' | 'alquiler_temporal' | 'inversion';
export const OPERATIONS: Operation[] = ['venta', 'alquiler', 'alquiler_temporal', 'inversion'];
export const OPERATION_LABEL: Record<Operation, string> = {
  venta: 'Compra',
  alquiler: 'Alquiler',
  alquiler_temporal: 'Alquiler temporario',
  inversion: 'Inversión',
};

export type PropType = 'depto' | 'ph' | 'casa' | 'duplex' | 'lote' | 'local' | 'oficina' | 'cochera';
export const PROP_TYPES: PropType[] = ['depto', 'ph', 'casa', 'duplex', 'lote', 'local', 'oficina', 'cochera'];
export const PROP_TYPE_LABEL: Record<PropType, string> = {
  depto: 'Depto',
  ph: 'PH',
  casa: 'Casa',
  duplex: 'Dúplex',
  lote: 'Lote',
  local: 'Local',
  oficina: 'Oficina',
  cochera: 'Cochera',
};

export type Currency = 'USD' | 'ARS';

/** Zonas de Mar del Plata (lista fija para que el cruce funcione) */
export const ZONES = [
  'Centro',
  'Macrocentro',
  'La Perla',
  'Playa Grande',
  'Güemes',
  'Los Troncos',
  'Stella Maris',
  'Plaza Mitre',
  'Plaza Colón',
  'Chauvín',
  'San José',
  'Constitución',
  'Parque Luro',
  'Puerto',
  'Punta Mogotes',
  'Bosque Peralta Ramos',
  'Alfar',
  'Sierra de los Padres',
  'Zona Norte',
  'Otra',
];

export interface Property {
  id: string;
  title: string;
  operation: Operation;
  type: PropType;
  rooms: number | null;
  zone: string | null;
  price: number | null;
  currency: Currency;
  link: string | null;
  message: string | null;
  archived: boolean;
  created_at: string;
  sends?: number;
  source?: 'manual' | 'tokko';
  photo?: string | null;
  address?: string | null;
}

export interface MatchRow {
  id: string;
  phone: string;
  display_name: string;
  has_name: boolean;
  stage: Stage;
  labels: Label[];
  last_interaction_at: string;
  last_contacted_at: string | null;
  search_operation: Operation | null;
  search_types: PropType[];
  rooms_min: number | null;
  rooms_max: number | null;
  zones: string[];
  budget_max: number | null;
  budget_currency: Currency;
  score: number;
  budget_tight: boolean;
  sent_at: string | null;
}

export type FollowScope = 'vencidos' | 'hoy' | 'proximos' | 'sin_contacto';
export interface FollowCounts {
  vencidos: number;
  hoy: number;
  proximos: number;
  sin_contacto: number;
}
