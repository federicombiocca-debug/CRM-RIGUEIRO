/**
 * Conexión con Evolution API (solo servidor: la clave nunca llega al navegador).
 *
 * Variables de entorno en Vercel:
 *   EVOLUTION_URL       = https://xxxx.up.railway.app   (dirección pública de Evolution en Railway)
 *   EVOLUTION_API_KEY   = AUTHENTICATION_API_KEY de Evolution (la "API Key Global")
 *   EVOLUTION_INSTANCE  = crm                             (opcional, nombre de la conexión)
 *   WEBHOOK_SECRET      = una clave larga inventada
 *   SUPABASE_SERVICE_ROLE_KEY = Secret key de Supabase (sb_secret_...)
 */
import { createClient } from '@supabase/supabase-js';

export const EVO_URL = (process.env.EVOLUTION_URL ?? '').replace(/\/+$/, '');
export const EVO_KEY = process.env.EVOLUTION_API_KEY ?? '';
export const EVO_INSTANCE = process.env.EVOLUTION_INSTANCE || 'crm';

export const isEvolutionConfigured = Boolean(EVO_URL && EVO_KEY);

/**
 * Comportamiento pasivo: no aparece "en línea", no marca leídos, no mira estados, ignora grupos.
 * syncFullHistory = true: al vincular, WhatsApp envía el historial completo de chats
 * (igual que al vincular WhatsApp Desktop). Sin esto solo llegan los chats más recientes.
 */
export const PASSIVE_SETTINGS = {
  rejectCall: false,
  msgCall: '',
  groupsIgnore: true,
  alwaysOnline: false,
  readMessages: false,
  readStatus: false,
  syncFullHistory: true,
};

// Los eventos *_SET (sincronización masiva) no se suscriben: pueden superar el tamaño máximo que acepta Vercel.
// Esos datos se traen con el botón "Traer chats".
export const WEBHOOK_EVENTS = [
  'MESSAGES_UPSERT',
  'LABELS_EDIT',
  'LABELS_ASSOCIATION',
  'CONTACTS_UPSERT',
  'CONTACTS_UPDATE',
  'CHATS_UPSERT',
];

export class EvoError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

/** Llamada a Evolution con la clave global */
export async function evo<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  if (!isEvolutionConfigured) throw new EvoError(500, 'Falta configurar EVOLUTION_URL y EVOLUTION_API_KEY en Vercel');
  let res: Response;
  try {
    res = await fetch(`${EVO_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', apikey: EVO_KEY, ...(init.headers ?? {}) },
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    throw new EvoError(502, `No se pudo conectar con Evolution (${(e as Error).message}). Revisá EVOLUTION_URL.`);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const detail =
      (typeof body === 'object' && body && (body.response?.message ?? body.message ?? body.error)) || text || res.statusText;
    const msg = Array.isArray(detail) ? detail.join(' · ') : String(detail);
    if (res.status === 401 || res.status === 403) throw new EvoError(res.status, `Evolution rechazó la clave (EVOLUTION_API_KEY). ${msg}`, body);
    if (res.status === 503) throw new EvoError(503, `Evolution no está activado todavía: abrí su panel (/manager) y completá la activación gratuita. ${msg}`, body);
    throw new EvoError(res.status, msg, body);
  }
  return body as T;
}

/** Verifica que quien llama sea un usuario logueado del CRM */
export async function requireUser(req: Request): Promise<boolean> {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url || !key) return false;
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.getUser(token);
  return !error && Boolean(data.user);
}

/** Cliente de Supabase con permisos de servidor (para importar chats) */
export function adminDb() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '';
  if (!url || !key) throw new EvoError(500, 'Falta SUPABASE_SERVICE_ROLE_KEY en Vercel (Secret key de Supabase)');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ------------------------------------------------------------------
// Utilidades de JID / teléfono
// ------------------------------------------------------------------
const IGNORED = ['@g.us', '@broadcast', '@newsletter'];

export function jidToPhone(jid?: string | null): string | null {
  if (!jid || IGNORED.some((s) => jid.endsWith(s)) || jid.endsWith('@lid')) return null;
  const d = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
  return d.length >= 8 && d.length <= 15 ? d : null;
}

export function toIso(ts: unknown): string | null {
  if (ts == null || ts === '') return null;
  if (typeof ts === 'string' && /\D/.test(ts)) {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const n = typeof ts === 'object' ? Number((ts as any).low ?? NaN) : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

/** Extrae la imagen del QR de las distintas formas en que la devuelve Evolution */
export function extractQr(body: any): { qr: string | null; pairingCode: string | null } {
  const q = body?.qrcode ?? body ?? {};
  let qr: string | null = q.base64 ?? null;
  if (qr && !qr.startsWith('data:')) qr = `data:image/png;base64,${qr}`;
  return { qr, pairingCode: q.pairingCode ?? null };
}
