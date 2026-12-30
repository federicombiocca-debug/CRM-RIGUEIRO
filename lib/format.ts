import { OPERATION_LABEL, PROP_TYPE_LABEL, type ContactRow, type ContactSearch, type Currency, type Property } from './types';

const DAY = 24 * 60 * 60 * 1000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "hoy", "ayer", "hace 3 días", "12/10/26" */
export function relativeDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = Math.round((startOfDay(new Date()) - startOfDay(d)) / DAY);
  if (diff <= 0) return 'hoy';
  if (diff === 1) return 'ayer';
  if (diff < 7) return `hace ${diff} días`;
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${hhmm(d)}`;
}

/** Nombre "real" (si display_name es el teléfono, no hay nombre) */
export function hasRealName(row: Pick<ContactRow, 'display_name' | 'phone'>): boolean {
  return Boolean(row.display_name) && row.display_name !== row.phone;
}

/** Reemplaza {nombre} (primer nombre) y {nombre_completo} en la plantilla */
export function applyTemplate(template: string, row: Pick<ContactRow, 'display_name' | 'phone'>): string {
  const full = hasRealName(row) ? row.display_name.trim() : '';
  const first = full.split(/\s+/)[0] ?? '';
  return template
    .replace(/\{nombre_completo\}/gi, full)
    .replace(/\{nombre\}/gi, first)
    .replace(/[ \t]+([,.!?;:])/g, '$1') // "Hola , ingresó" → "Hola, ingresó"
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function waLink(phone: string, text: string): string {
  const base = `https://wa.me/${phone}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

// Colores aproximados de las etiquetas de WhatsApp Business (índice 0–19)
const WA_COLORS = [
  '#ff9485', '#64c4ff', '#ffd429', '#dfaef0', '#99b6c1', '#55ccb3', '#ff9dff', '#d3a91d', '#6d7cce', '#d7e752',
  '#00d0e2', '#ffc5c7', '#93ceac', '#f74848', '#00a0f2', '#83e422', '#ffaf04', '#b5ebff', '#9ba6ff', '#9368cf',
];

export function labelColor(color: number | null | undefined, name = ''): string {
  if (typeof color === 'number' && color >= 0) return WA_COLORS[color % WA_COLORS.length];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return WA_COLORS[h % WA_COLORS.length];
}

// ---------------- v5: búsqueda, propiedades y seguimientos ----------------

/** "USD 95.000" / "ARS 450.000" */
export function money(n: number | null | undefined, currency: Currency = 'USD'): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '';
  return `${currency} ${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`;
}

export function roomsText(min: number | null | undefined, max: number | null | undefined): string {
  if (!min) return '';
  if (!max || max === min) return min === 1 ? 'monoamb.' : `${min} amb`;
  return `${min}–${max} amb`;
}

/** Resumen corto: "Compra · Depto · 2–3 amb · Güemes, Centro · hasta USD 95.000" */
export function searchSummary(s: Partial<ContactSearch>): string {
  const parts: string[] = [];
  if (s.search_operation) parts.push(OPERATION_LABEL[s.search_operation]);
  if (s.search_types?.length) parts.push(s.search_types.map((t) => PROP_TYPE_LABEL[t] ?? t).join('/'));
  const r = roomsText(s.rooms_min, s.rooms_max);
  if (r) parts.push(r);
  if (s.zones?.length) parts.push(s.zones.length > 2 ? `${s.zones.slice(0, 2).join(', ')} +${s.zones.length - 2}` : s.zones.join(', '));
  if (s.budget_max) parts.push(`hasta ${money(s.budget_max, s.budget_currency ?? 'USD')}`);
  return parts.join(' · ');
}

export function propertySummary(p: Pick<Property, 'operation' | 'type' | 'rooms' | 'zone' | 'price' | 'currency'>): string {
  return [
    PROP_TYPE_LABEL[p.type] ?? p.type,
    p.rooms ? roomsText(p.rooms, p.rooms) : '',
    p.zone ?? '',
    p.price ? money(p.price, p.currency) : '',
    p.operation !== 'venta' ? OPERATION_LABEL[p.operation] : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function defaultPropertyMessage(p: Pick<Property, 'type' | 'rooms' | 'zone' | 'price' | 'currency' | 'link'>): string {
  const what = [PROP_TYPE_LABEL[p.type]?.toLowerCase() ?? '', p.rooms ? `de ${roomsText(p.rooms, p.rooms)}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    `Hola {nombre}, ¿cómo estás? Ingresó un ${what}${p.zone ? ` en ${p.zone}` : ''}` +
    `${p.price ? ` a ${money(p.price, p.currency)}` : ''} que puede ser lo que buscás.` +
    `${p.link ? ` Te dejo el link: ${p.link}` : ''} ¿Querés que te pase más información o coordinamos una visita?`
  );
}

/** Texto y estado de la próxima acción */
export function nextActionInfo(iso: string | null | undefined): { text: string; overdue: boolean; today: boolean } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const diff = Math.round((startOfDay(d) - startOfDay(new Date())) / DAY);
  const hour = hhmm(d);
  const showHour = !(d.getHours() === 9 && d.getMinutes() === 0);
  let day: string;
  if (diff === 0) day = 'hoy';
  else if (diff === 1) day = 'mañana';
  else if (diff === -1) day = 'ayer';
  else if (diff < 0) day = `hace ${-diff} días`;
  else if (diff < 7) day = d.toLocaleDateString('es-AR', { weekday: 'long' });
  else day = d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' });
  return { text: showHour ? `${day} ${hour}` : day, overdue: diff < 0 || (diff === 0 && d.getTime() < Date.now()), today: diff === 0 };
}

/** Valor para <input type="datetime-local"> en hora local */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Fecha rápida: dentro de N días a las 9:00 (hoy = en 2 horas, redondeado) */
export function quickDate(days: number): string {
  const now = new Date();
  const d = new Date(now);
  if (days === 0) {
    d.setHours(d.getHours() + 2, 0, 0, 0);
    if (d.getDate() !== now.getDate()) {
      d.setTime(now.getTime());
      d.setHours(23, 59, 0, 0);
    }
  } else {
    d.setDate(d.getDate() + days);
    d.setHours(9, 0, 0, 0);
  }
  return d.toISOString();
}

/** Hora 24 h: "19:48" */
export function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Porcentaje pegado, es-AR: "87%", "4,2%" */
export function pct(part: number, total: number): string {
  if (!total) return '—';
  const v = (part / total) * 100;
  return `${v > 0 && v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)}%`;
}

/** "30/12 19:48" */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${hhmm(d)}`;
}
