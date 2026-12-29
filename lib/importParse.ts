import Papa from 'papaparse';
import { normalizePhone } from './phone';
import type { Channel } from './types';

export interface ParsedRow {
  name: string;
  rawPhone: string;
  phone: string | null; // null = no se pudo interpretar
  labels: string[];
  channel: Channel | null;
  note: string;
}

/** Convierte "FACEBOOK", "Instagran", "Por cartelería"… en un origen del CRM */
export function mapChannel(raw: string | undefined | null): Channel | null {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return null;
  if (s.startsWith('FAC') || s === 'FB') return 'facebook';
  if (s.includes('STAGR') || s.startsWith('INS') || s.startsWith('IMS') || s === 'IG') return 'instagram';
  if (s.includes('WHATS') || s === 'WA') return 'whatsapp';
  if (s.includes('ZONAPROP')) return 'zonaprop';
  if (s.includes('CARTEL') || s.includes('EDIFICIO')) return 'cartel';
  if (s.includes('REFERID') || s.includes('RECOMEND')) return 'referido';
  if (s.includes('WEB') || s.includes('PAGINA') || s.includes('PÁGINA') || s.includes('GOOGLE')) return 'web';
  if (s.includes('IMPORT')) return 'importado';
  return 'otro';
}

export interface CsvData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface ColumnChoice {
  name: string;      // columna de nombre (o nombre de pila)
  lastName: string;  // columna de apellido (opcional, '' = ninguna)
  phone: string;     // columna de teléfono
  labels: string;    // columna de etiquetas (opcional, '' = ninguna)
  channel: string;   // columna de origen (opcional)
  note: string;      // columna de notas (opcional)
}

/** Excel (.xlsx): primera hoja, primera fila = títulos */
export async function readSpreadsheet(file: File): Promise<CsvData> {
  const { readSheet } = await import('read-excel-file/browser');
  const data = (await readSheet(file)) as unknown as unknown[][];
  const rowsRaw = (data ?? []).filter((r) => Array.isArray(r) && r.some((c) => c !== null && String(c).trim() !== ''));
  if (!rowsRaw.length) return { headers: [], rows: [] };
  const headers = rowsRaw[0].map((h, i) => (h === null || String(h).trim() === '' ? `Columna ${i + 1}` : String(h).trim()));
  const rows = rowsRaw.slice(1).map((r) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => {
      const v = r[i];
      o[h] = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
    });
    return o;
  });
  return { headers, rows };
}

/** Separa etiquetas: "2 Ambientes ::: PH", "2 amb; PH", "* myContacts" (Google) se descarta */
export function splitLabels(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      String(raw)
        .split(/:::|;|\||,/)
        .map((x) => x.replace(/^\s*\*\s*/, '').trim())
        .filter((x) => x && !/^(mycontacts|starred|my contacts)$/i.test(x)),
    ),
  ];
}

/** Lee el archivo probando UTF-8 y, si aparecen caracteres rotos, Windows-1252 (Excel en castellano). */
export async function readFileText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  return new TextDecoder('windows-1252').decode(buffer);
}

export function parseCsv(text: string): CsvData {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });
  const headers = (result.meta.fields ?? []).filter((h) => h !== '');
  return { headers, rows: result.data };
}

const find = (headers: string[], patterns: RegExp[]): string =>
  patterns.map((p) => headers.find((h) => p.test(h))).find(Boolean) ?? '';

/** Detecta columnas de Google Contacts, Outlook, Excel en castellano, etc. */
export function guessColumns(headers: string[]): ColumnChoice {
  const phone = find(headers, [
    /^phone 1 - value$/i,
    /mobile phone/i,
    /celular|m[oó]vil|whatsapp/i,
    /phone.*value/i,
    /tel[eé]fono|phone|tel\b|n[uú]mero/i,
  ]);

  const labels = find(headers, [/^labels$/i, /^etiquetas?$/i, /group membership/i, /^listas?$/i, /b[uú]squeda/i, /^tags?$/i, /inter[eé]s/i]);
  const channel = find(headers, [/^origen$/i, /medio/i, /^canal$/i, /^fuente$/i, /source/i]);
  const note = find(headers, [/^notas?$/i, /observaci/i, /comentario/i, /^notes$/i]);
  const last = find(headers, [/^last name$/i, /^family name$/i, /^apellidos?$/i, /^apellido/i]);
  const full = find(headers, [/^name$/i, /^nombre completo$/i, /display name/i, /^contacto$/i, /^nombre$/i]);
  // "Nombre" + "Apellido" en columnas separadas → se juntan
  if (full && !(last && /^nombre$/i.test(full))) return { name: full, lastName: '', phone, labels, channel, note };

  const first = find(headers, [/^first name$/i, /^given name$/i, /^nombres?$/i, /^nombre/i, /name/i]);
  return { name: first, lastName: last, phone, labels, channel, note };
}

export function rowsFromCsv(data: CsvData, cols: ColumnChoice): ParsedRow[] {
  const out: ParsedRow[] = [];
  for (const r of data.rows) {
    const rawPhone = (r[cols.phone] ?? '').toString().trim();
    const name = [cols.name ? r[cols.name] : '', cols.lastName ? r[cols.lastName] : '']
      .map((x) => (x ?? '').toString().trim())
      .filter(Boolean)
      .join(' ');
    if (!rawPhone && !name) continue;
    out.push({
      name,
      rawPhone,
      phone: normalizePhone(rawPhone),
      labels: cols.labels ? splitLabels(r[cols.labels]) : [],
      channel: cols.channel ? mapChannel(r[cols.channel]) : null,
      note: cols.note ? String(r[cols.note] ?? '').trim() : '',
    });
  }
  return out;
}

/**
 * Lista pegada: una persona por línea, en cualquier orden.
 *   Juan Pérez, 223 555-1234
 *   +54 9 11 4444-5555 María
 *   2235551234
 */
export function rowsFromPaste(text: string): ParsedRow[] {
  const out: ParsedRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    const tags = [...l.matchAll(/#([\p{L}\p{N}_-]+)/gu)].map((m) => m[1].replace(/_/g, ' '));
    const clean = l.replace(/#[\p{L}\p{N}_-]+/gu, ' ');
    const match = clean.match(/\+?\d[\d\s\-().]{5,}\d/);
    const rawPhone = match ? match[0].trim() : '';
    const name = (match ? clean.replace(match[0], ' ') : clean)
      .replace(/[,;\t|]+/g, ' ')
      .replace(/\s+-\s+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    out.push({ name, rawPhone, phone: normalizePhone(rawPhone), labels: tags, channel: null, note: '' });
  }
  return out;
}

export interface ImportSummary {
  valid: { phone: string; name: string; labels: string[]; channel: Channel | null; note: string }[];
  invalid: ParsedRow[];
  duplicatesInFile: number;
}

/** Quita duplicados dentro del mismo archivo (junta nombre, etiquetas y notas). */
export function summarize(rows: ParsedRow[]): ImportSummary {
  const map = new Map<string, { name: string; labels: Set<string>; channel: Channel | null; notes: string[] }>();
  const invalid: ParsedRow[] = [];
  let duplicates = 0;
  for (const r of rows) {
    if (!r.phone) {
      invalid.push(r);
      continue;
    }
    const cur = map.get(r.phone);
    if (cur) {
      duplicates++;
      if (!cur.name && r.name) cur.name = r.name;
      if (!cur.channel && r.channel) cur.channel = r.channel;
      r.labels.forEach((l) => cur.labels.add(l));
      if (r.note && !cur.notes.includes(r.note)) cur.notes.push(r.note);
    } else {
      map.set(r.phone, { name: r.name, labels: new Set(r.labels), channel: r.channel, notes: r.note ? [r.note] : [] });
    }
  }
  return {
    valid: [...map.entries()].map(([phone, v]) => ({
      phone,
      name: v.name,
      labels: [...v.labels],
      channel: v.channel,
      note: v.notes.join('\n'),
    })),
    invalid,
    duplicatesInFile: duplicates,
  };
}
