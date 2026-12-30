/**
 * Lectura de propiedades desde Tokko Broker (solo lectura, con la API key de la inmobiliaria).
 * Convierte cada propiedad de Tokko al formato de la tabla "properties" del CRM.
 */

export const TOKKO_KEY = process.env.TOKKO_API_KEY ?? '';
const BASE = (process.env.TOKKO_API_URL || 'https://www.tokkobroker.com/api/v1').replace(/\/+$/, '');
const PAGE = 50;
const MAX_PAGES = 60; // hasta 3.000 propiedades

export interface TokkoItem {
  tokko_id: number;
  title: string;
  operation: 'venta' | 'alquiler' | 'alquiler_temporal';
  type: string;
  rooms: number | null;
  zone: string | null;
  price: number | null;
  currency: 'USD' | 'ARS';
  link: string | null;
  photo: string | null;
  address: string | null;
}

function norm(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function mapType(name: unknown): string {
  const n = norm(name);
  if (/\bph\b/.test(n)) return 'ph';
  if (n.includes('duplex') || n.includes('triplex')) return 'duplex';
  if (n.includes('depart') || n.includes('apartment') || n.includes('monoamb') || n.includes('loft')) return 'depto';
  if (n.includes('casa') || n.includes('chalet') || n.includes('house') || n.includes('quinta')) return 'casa';
  if (n.includes('terreno') || n.includes('lote') || n.includes('land')) return 'lote';
  if (n.includes('local') || n.includes('shop') || n.includes('fondo de comercio')) return 'local';
  if (n.includes('oficina') || n.includes('office') || n.includes('consultorio')) return 'oficina';
  if (n.includes('cochera') || n.includes('garage') || n.includes('parking')) return 'cochera';
  return 'depto';
}

function mapOperation(name: unknown): TokkoItem['operation'] | null {
  const n = norm(name);
  if (n.includes('temporar') || n.includes('temporary')) return 'alquiler_temporal';
  if (n.includes('alquiler') || n.includes('rent')) return 'alquiler';
  if (n.includes('venta') || n.includes('sale')) return 'venta';
  return null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function mapProperty(p: any): TokkoItem | null {
  const id = Number(p?.id);
  if (!Number.isFinite(id)) return null;

  // Operación: se prefiere Venta si tiene varias
  const ops: any[] = Array.isArray(p.operations) ? p.operations : [];
  const parsed = ops
    .map((o) => ({ op: mapOperation(o?.operation_type ?? o?.operation_name), prices: Array.isArray(o?.prices) ? o.prices : [] }))
    .filter((o) => o.op);
  const chosen = parsed.find((o) => o.op === 'venta') ?? parsed[0];
  const pr = chosen?.prices?.find((x: any) => Number(x?.price) > 0) ?? chosen?.prices?.[0];
  const price = pr && Number(pr.price) > 0 ? Number(pr.price) : null;
  const currency: 'USD' | 'ARS' = norm(pr?.currency) === 'ars' || norm(pr?.currency) === '$' ? 'ARS' : 'USD';

  const rooms = Number(p.room_amount);
  const photos: any[] = Array.isArray(p.photos) ? p.photos : [];
  const cover = photos.find((f) => f?.is_front_cover) ?? photos[0];

  // Zona: el nombre del barrio en Tokko (ej. "Güemes")
  const zone = p.location?.name ? String(p.location.name).trim() : null;

  return {
    tokko_id: id,
    title: String(p.publication_title || p.address || `Propiedad ${id}`).trim().slice(0, 200),
    operation: chosen?.op ?? 'venta',
    type: mapType(p.type?.name ?? p.type),
    rooms: Number.isFinite(rooms) && rooms > 0 ? Math.min(Math.round(rooms), 20) : null,
    zone,
    price,
    currency,
    link: p.public_url ? String(p.public_url) : null,
    photo: cover?.thumb || cover?.image || null,
    address: p.fake_address || p.address || null,
  };
}

/** Trae todas las propiedades disponibles (publicadas) de la cuenta de Tokko */
export async function fetchAllTokko(): Promise<TokkoItem[]> {
  if (!TOKKO_KEY) throw new Error('Falta TOKKO_API_KEY en Vercel');
  const out: TokkoItem[] = [];
  const all: TokkoItem[] = [];
  let total = Infinity;
  for (let page = 0; page < MAX_PAGES && page * PAGE < total; page++) {
    const url = `${BASE}/property/?key=${encodeURIComponent(TOKKO_KEY)}&format=json&lang=es_ar&limit=${PAGE}&offset=${page * PAGE}`;
    const res = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
    if (res.status === 401 || res.status === 403) throw new Error('Tokko rechazó la API key (revisá TOKKO_API_KEY)');
    if (!res.ok) throw new Error(`Tokko respondió ${res.status}`);
    const body: any = await res.json();
    const objects: any[] = Array.isArray(body?.objects) ? body.objects : Array.isArray(body) ? body : [];
    total = Number(body?.meta?.total_count ?? objects.length);
    for (const p of objects) {
      if (p?.deleted_at) continue;
      const m = mapProperty(p);
      if (!m) continue;
      all.push(m);
      // Solo las disponibles: Tokko marca con status 2 las activas (si no viene, se toma como activa)
      if (p?.status === undefined || p?.status === null || Number(p.status) === 2) out.push(m);
    }
    if (!objects.length) break;
  }
  // Si el criterio de "disponible" no coincide con esta cuenta, se usan todas las que devuelve la API
  return out.length ? out : all;
}
