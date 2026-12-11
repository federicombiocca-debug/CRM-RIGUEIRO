import Papa from 'papaparse';
import { normalizePhone } from './phone';

export interface ParsedRow {
  name: string;
  rawPhone: string;
  phone: string | null; // null = no se pudo interpretar
}

export interface CsvData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface ColumnChoice {
  name: string;      // columna de nombre (o nombre de pila)
  lastName: string;  // columna de apellido (opcional, '' = ninguna)
  phone: string;     // columna de teléfono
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

  const full = find(headers, [/^name$/i, /^nombre$/i, /^nombre completo$/i, /display name/i, /^contacto$/i]);
  if (full) return { name: full, lastName: '', phone };

  const first = find(headers, [/^first name$/i, /^given name$/i, /^nombre/i, /name/i]);
  const last = find(headers, [/^last name$/i, /^family name$/i, /^apellido/i]);
  return { name: first, lastName: last, phone };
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
    out.push({ name, rawPhone, phone: normalizePhone(rawPhone) });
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
    const match = l.match(/\+?\d[\d\s\-().]{5,}\d/);
    const rawPhone = match ? match[0].trim() : '';
    const name = (match ? l.replace(match[0], ' ') : l)
      .replace(/[,;\t|]+/g, ' ')
      .replace(/\s+-\s+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    out.push({ name, rawPhone, phone: normalizePhone(rawPhone) });
  }
  return out;
}

export interface ImportSummary {
  valid: { phone: string; name: string }[];
  invalid: ParsedRow[];
  duplicatesInFile: number;
}

/** Quita duplicados dentro del mismo archivo (se queda con el que tenga nombre). */
export function summarize(rows: ParsedRow[]): ImportSummary {
  const map = new Map<string, string>();
  const invalid: ParsedRow[] = [];
  let duplicates = 0;
  for (const r of rows) {
    if (!r.phone) {
      invalid.push(r);
      continue;
    }
    if (map.has(r.phone)) {
      duplicates++;
      if (!map.get(r.phone) && r.name) map.set(r.phone, r.name);
    } else {
      map.set(r.phone, r.name);
    }
  }
  return {
    valid: [...map.entries()].map(([phone, name]) => ({ phone, name })),
    invalid,
    duplicatesInFile: duplicates,
  };
}
