/**
 * Webhook de Evolution API → Supabase
 * Ruta: app/api/webhook/whatsapp/route.ts  (Next.js App Router)
 *
 * Variables de entorno (.env.local / Vercel):
 *   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=...        (clave secreta / service_role; solo servidor)
 *   WEBHOOK_SECRET=una-clave-larga-al-azar
 *   EVOLUTION_INSTANCE=nombre-instancia  (opcional: ignora otras instancias)
 *
 * Configuración en Evolution API  →  POST /webhook/set/{instancia}
 * {
 *   "webhook": {
 *     "enabled": true,
 *     "url": "https://tu-dominio.com/api/webhook/whatsapp",
 *     "byEvents": false,
 *     "base64": false,
 *     "headers": { "x-webhook-secret": "una-clave-larga-al-azar" },
 *     "events": ["MESSAGES_UPSERT", "LABELS_EDIT", "LABELS_ASSOCIATION"]
 *   }
 * }
 * No activar MESSAGES_SET / CHATS_SET / CONTACTS_SET (sincronización masiva).
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'crypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ---------------------------------------------------------------------
// Supabase (service role, una sola instancia por proceso)
// ---------------------------------------------------------------------
let client: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (!client) {
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
    if (!url || !key) throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return client;
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

// ---------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------
type Ids = { phone: string | null; lid: string | null };
type AnyObj = Record<string, any>;

const IGNORED_SUFFIXES = ['@g.us', '@broadcast', '@newsletter']; // grupos, estados, canales

/** Deja solo dígitos del JID (ej. "5492235551234:12@s.whatsapp.net" → "5492235551234"). */
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = String(raw).split('@')[0].split(':')[0].replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

const userPart = (jid: string) => jid.split('@')[0].split(':')[0];

/**
 * Resuelve número y LID. WhatsApp puede enviar el chat como "xxx@lid"
 * (identificador oculto); en ese caso el número real viene en un campo alternativo.
 */
function resolveIds(jid?: string | null, alt?: string | null): Ids | null {
  if (!jid || IGNORED_SUFFIXES.some((s) => jid.endsWith(s))) return null;
  if (jid.endsWith('@lid')) {
    const phone = alt && !alt.endsWith('@lid') ? normalizePhone(alt) : null;
    return { phone, lid: userPart(jid) };
  }
  const phone = normalizePhone(jid);
  if (!phone) return null;
  return { phone, lid: alt?.endsWith('@lid') ? userPart(alt) : null };
}

/** messageTimestamp puede llegar como número, string o Long {low, high}. */
function toIso(ts: unknown): string | null {
  if (ts == null) return null;
  const n = typeof ts === 'object' ? Number((ts as AnyObj).low ?? NaN) : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

function unwrap(message: AnyObj | null | undefined): AnyObj | null {
  if (!message) return null;
  return (
    message.ephemeralMessage?.message ??
    message.viewOnceMessage?.message ??
    message.viewOnceMessageV2?.message ??
    message.documentWithCaptionMessage?.message ??
    message.editedMessage?.message ??
    message
  );
}

/** Mensajes técnicos que no cuentan como interacción. */
function isTechnical(m: AnyObj | null): boolean {
  if (!m) return true;
  const keys = Object.keys(m).filter((k) => k !== 'messageContextInfo');
  return keys.length === 0 || keys.every((k) => ['protocolMessage', 'senderKeyDistributionMessage'].includes(k));
}

function previewOf(m: AnyObj | null): string | null {
  if (!m) return null;
  const text =
    m.conversation ??
    m.extendedTextMessage?.text ??
    m.imageMessage?.caption ??
    m.videoMessage?.caption ??
    m.documentMessage?.caption ??
    m.buttonsResponseMessage?.selectedDisplayText ??
    m.listResponseMessage?.title ??
    m.templateButtonReplyMessage?.selectedDisplayText;
  if (text) return String(text).trim().slice(0, 160);
  if (m.imageMessage) return '📷 Imagen';
  if (m.videoMessage) return '🎬 Video';
  if (m.audioMessage) return '🎤 Audio';
  if (m.documentMessage) return '📄 Documento';
  if (m.stickerMessage) return 'Sticker';
  if (m.locationMessage || m.liveLocationMessage) return '📍 Ubicación';
  if (m.contactMessage || m.contactsArrayMessage) return '👤 Contacto';
  if (m.reactionMessage) return `Reacción ${m.reactionMessage.text ?? ''}`.trim();
  return null;
}

const asArray = <T,>(x: T | T[] | null | undefined): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret) return false;
  const received = req.headers.get('x-webhook-secret') ?? req.nextUrl.searchParams.get('secret') ?? '';
  return safeEqual(received, secret);
}

// ---------------------------------------------------------------------
// Handlers por evento
// ---------------------------------------------------------------------

/** messages.upsert → upsert solo de los contactos afectados (1 RPC por contacto). */
async function handleMessages(data: unknown) {
  const items: AnyObj[] = Array.isArray(data)
    ? data
    : Array.isArray((data as AnyObj)?.messages)
      ? (data as AnyObj).messages
      : asArray(data as AnyObj);

  // Si llegan varios mensajes del mismo chat en un lote, se queda el más reciente
  const latest = new Map<string, AnyObj>();

  for (const msg of items) {
    const key = msg?.key ?? {};
    const alt = key.remoteJidAlt ?? key.senderPn ?? msg.senderPn ?? key.senderLid ?? null;
    const ids = resolveIds(key.remoteJid, alt);
    if (!ids?.phone) continue; // grupo, estado o @lid sin número: se ignora

    const m = unwrap(msg.message);
    if (isTechnical(m)) continue;

    const row = {
      p_phone: ids.phone,
      p_lid: ids.lid,
      p_push_name: key.fromMe ? null : (msg.pushName ?? null),
      p_from_me: Boolean(key.fromMe),
      p_ts: toIso(msg.messageTimestamp) ?? new Date().toISOString(),
      p_preview: previewOf(m),
    };

    const prev = latest.get(ids.phone);
    if (!prev) {
      latest.set(ids.phone, row);
    } else {
      const newer = row.p_ts >= prev.p_ts ? row : prev;
      latest.set(ids.phone, {
        ...newer,
        p_push_name: row.p_push_name ?? prev.p_push_name,
        p_lid: row.p_lid ?? prev.p_lid,
      });
    }
  }

  for (const row of latest.values()) await rpc('wa_upsert_contact', row);
  return { contacts: latest.size };
}

/** labels.edit → crea/renombra/borra la etiqueta. Payload: { id, name, color, deleted, predefinedId } */
async function handleLabelEdit(data: unknown) {
  let count = 0;
  for (const l of asArray(data as AnyObj)) {
    const id = l?.id ?? l?.labelId;
    if (id == null) continue;
    await rpc('wa_upsert_label', {
      p_wa_label_id: String(id),
      p_name: l.name ?? null,
      p_color: Number.isFinite(Number(l.color)) ? Number(l.color) : null,
      p_deleted: Boolean(l.deleted),
    });
    count++;
  }
  return { labels: count };
}

/** labels.association → asigna/quita etiqueta a un chat. Payload: { type: 'add'|'remove', chatId, labelId } */
async function handleLabelAssociation(data: unknown) {
  let count = 0;
  for (const d of asArray(data as AnyObj)) {
    const a = d?.association ?? d;
    const chatId: string | undefined = a?.chatId ?? a?.chat_id ?? a?.jid;
    const labelId = a?.labelId ?? a?.label_id;
    if (!chatId || labelId == null) continue;

    const ids = resolveIds(chatId, a?.chatIdAlt ?? null);
    if (!ids) continue;

    const type = String(d?.type ?? a?.type ?? 'add').toLowerCase();
    await rpc('wa_link_label', {
      p_phone: ids.phone,
      p_lid: ids.lid,
      p_wa_label_id: String(labelId),
      p_add: type !== 'remove',
    });
    count++;
  }
  return { associations: count };
}

// ---------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------
export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  let body: AnyObj;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid json' }, { status: 400 });
  }

  const instance = process.env.EVOLUTION_INSTANCE;
  if (instance && body.instance && body.instance !== instance) {
    return NextResponse.json({ ok: true, ignored: 'other instance' });
  }

  // "MESSAGES_UPSERT" o "messages.upsert" → "messages.upsert"
  const event = String(body.event ?? '').toLowerCase().replace(/_/g, '.');

  try {
    let result: AnyObj;
    switch (event) {
      case 'messages.upsert':
        result = await handleMessages(body.data);
        break;
      case 'labels.edit':
        result = await handleLabelEdit(body.data);
        break;
      case 'labels.association':
        result = await handleLabelAssociation(body.data);
        break;
      default:
        return NextResponse.json({ ok: true, ignored: event || 'sin evento' });
    }
    return NextResponse.json({ ok: true, event, ...result });
  } catch (err) {
    // 500 → Evolution reintenta; los upserts son idempotentes, no duplican
    console.error('[webhook/whatsapp]', event, err);
    return NextResponse.json({ ok: false, error: 'processing failed' }, { status: 500 });
  }
}

/** Chequeo rápido de que la ruta está viva */
export async function GET() {
  return NextResponse.json({ ok: true, service: 'whatsapp-webhook' });
}
