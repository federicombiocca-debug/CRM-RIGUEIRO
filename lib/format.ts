import type { ContactRow } from './types';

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
  return d.toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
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
