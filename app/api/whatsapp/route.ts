/**
 * Conexión de WhatsApp desde el CRM (QR) vía Evolution API.
 *   GET  /api/whatsapp                       → estado de la conexión
 *   POST /api/whatsapp { action: 'connect' } → crea/configura la conexión y devuelve el QR
 *   POST /api/whatsapp { action: 'logout' }  → desconecta WhatsApp
 *   POST /api/whatsapp { action: 'import' }  → trae los chats recientes al CRM
 */
import { NextRequest, NextResponse } from 'next/server';
import {
  adminDb,
  evo,
  EvoError,
  EVO_INSTANCE,
  extractQr,
  isEvolutionConfigured,
  jidToPhone,
  PASSIVE_SETTINGS,
  requireUser,
  toIso,
  WEBHOOK_EVENTS,
} from '@/lib/evolution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type State = 'open' | 'connecting' | 'close' | 'none';

const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

function webhookConfig(req: NextRequest) {
  const secret = process.env.WEBHOOK_SECRET ?? '';
  return {
    enabled: true,
    url: `${req.nextUrl.origin}/api/webhook/whatsapp`,
    byEvents: false,
    base64: false,
    headers: secret ? { 'x-webhook-secret': secret } : {},
    events: WEBHOOK_EVENTS,
  };
}

async function getState(): Promise<{ state: State; number?: string | null; name?: string | null }> {
  try {
    const r = await evo<any>(`/instance/connectionState/${encodeURIComponent(EVO_INSTANCE)}`);
    const state = (r?.instance?.state ?? r?.state ?? 'close') as State;
    let number: string | null = null;
    let name: string | null = null;
    if (state === 'open') {
      try {
        const list = await evo<any[]>(`/instance/fetchInstances?instanceName=${encodeURIComponent(EVO_INSTANCE)}`);
        const inst = Array.isArray(list) ? list[0] : null;
        number = jidToPhone(inst?.ownerJid ?? inst?.owner ?? null);
        name = inst?.profileName ?? null;
      } catch {
        /* dato opcional */
      }
    }
    return { state, number, name };
  } catch (e) {
    if (e instanceof EvoError && e.status === 404) return { state: 'none' };
    throw e;
  }
}

/** Aplica modo pasivo y el aviso (webhook) al CRM. Devuelve advertencias, si las hay. */
async function applyConfig(req: NextRequest): Promise<string[]> {
  const warnings: string[] = [];
  try {
    await evo(`/settings/set/${encodeURIComponent(EVO_INSTANCE)}`, {
      method: 'POST',
      body: JSON.stringify(PASSIVE_SETTINGS),
    });
  } catch (e) {
    warnings.push(`No se pudo aplicar el modo pasivo: ${(e as Error).message}`);
  }
  try {
    await evo(`/webhook/set/${encodeURIComponent(EVO_INSTANCE)}`, {
      method: 'POST',
      body: JSON.stringify({ webhook: webhookConfig(req) }),
    });
  } catch (e) {
    warnings.push(`No se pudo configurar el aviso al CRM: ${(e as Error).message}`);
  }
  if (!process.env.WEBHOOK_SECRET) warnings.push('Falta WEBHOOK_SECRET en Vercel: los mensajes no se van a registrar.');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SECRET_KEY)
    warnings.push('Falta SUPABASE_SERVICE_ROLE_KEY en Vercel: los mensajes no se van a registrar.');
  return warnings;
}

async function connect(req: NextRequest) {
  const current = await getState();
  let qrBody: any = null;

  if (current.state === 'none') {
    qrBody = await evo('/instance/create', {
      method: 'POST',
      body: JSON.stringify({
        instanceName: EVO_INSTANCE,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true,
        ...PASSIVE_SETTINGS,
        webhook: webhookConfig(req),
      }),
    });
  }

  const warnings = await applyConfig(req);

  if (current.state === 'open') return { state: 'open' as State, qr: null, pairingCode: null, warnings };

  if (!qrBody || !extractQr(qrBody).qr) {
    qrBody = await evo(`/instance/connect/${encodeURIComponent(EVO_INSTANCE)}`);
  }
  const { qr, pairingCode } = extractQr(qrBody);
  return { state: 'connecting' as State, qr, pairingCode, warnings };
}

async function logout() {
  try {
    await evo(`/instance/logout/${encodeURIComponent(EVO_INSTANCE)}`, { method: 'DELETE' });
  } catch (e) {
    if (!(e instanceof EvoError && (e.status === 404 || e.status === 400))) throw e;
  }
  return { state: 'close' as State };
}

/** Trae los chats individuales que Evolution ya conoce (con su nombre y etiquetas) */
async function importChats() {
  const inst = encodeURIComponent(EVO_INSTANCE);
  const db = adminDb();

  const asList = (x: any): any[] => (Array.isArray(x) ? x : Array.isArray(x?.records) ? x.records : Array.isArray(x?.data) ? x.data : []);

  // Chats por páginas (algunas versiones de Evolution limitan la cantidad por consulta)
  const chatKey = (c: any) => String(c?.remoteJid ?? c?.id ?? '');
  const chatMap = new Map<string, any>();
  const PAGE = 1000;
  for (let page = 0; page < 30; page++) {
    const raw = await evo<any>(`/chat/findChats/${inst}`, {
      method: 'POST',
      body: JSON.stringify({ limit: PAGE, offset: page * PAGE }),
    });
    const list = asList(raw);
    const before = chatMap.size;
    for (const c of list) if (chatKey(c)) chatMap.set(chatKey(c), c);
    if (list.length < PAGE || chatMap.size === before) break; // última página, o Evolution ignora la paginación
  }
  const chatsRaw = [...chatMap.values()];

  const [contactsRaw, labelsRaw] = await Promise.all([
    evo<any>(`/chat/findContacts/${inst}`, { method: 'POST', body: JSON.stringify({ where: {} }) }).catch(() => []),
    evo<any>(`/label/findLabels/${inst}`).catch(() => []),
  ]);

  // 1) Etiquetas
  let labelCount = 0;
  for (const l of asList(labelsRaw)) {
    const id = l?.labelId ?? l?.id;
    if (id == null || !l?.name) continue;
    const { error } = await db.rpc('wa_upsert_label', {
      p_wa_label_id: String(id),
      p_name: String(l.name),
      p_color: Number.isFinite(Number(l.color)) ? Number(l.color) : null,
      p_deleted: false,
    });
    if (!error) labelCount++;
  }

  // 2) Nombres de WhatsApp y números ocultos que Evolution ya conoce
  const names = new Map<string, string>();
  const lidToPhone = new Map<string, string>();
  for (const c of asList(contactsRaw)) {
    const jid = c?.remoteJid ?? c?.id;
    const n = c?.pushName ?? c?.name;
    if (jid && n) names.set(jid, String(n));
    const vals = [c?.remoteJid, c?.id, c?.lid, c?.phoneNumber, c?.remoteJidAlt, c?.jid]
      .filter((v: unknown): v is string => typeof v === 'string' && v.length > 0);
    const lidVal = vals.find((v) => v.endsWith('@lid'));
    const phoneVal = vals.map((v) => jidToPhone(v)).find(Boolean);
    if (lidVal && phoneVal) lidToPhone.set(lidVal, phoneVal);
  }

  // 3) Chats individuales → filas para importar
  type Row = { phone: string; lid: string | null; name: string | null; ts: string | null; labels: string[] };
  const rows: Row[] = [];
  const seen = new Set<string>();
  let groups = 0;
  let resolvedFromMessages = 0;
  const pendingLid: { c: any; jid: string }[] = [];

  const addRow = (c: any, jid: string | undefined, phone: string, lid: string | null) => {
    if (seen.has(phone)) return;
    seen.add(phone);
    const labels = Array.isArray(c?.labels) ? c.labels.map((x: any) => String(x?.id ?? x?.labelId ?? x)) : [];
    rows.push({
      phone,
      lid,
      name: names.get(jid ?? '') ?? c?.pushName ?? c?.name ?? null,
      ts: toIso(c?.updatedAt ?? c?.lastMessage?.messageTimestamp ?? null),
      labels,
    });
  };

  for (const c of chatsRaw) {
    const jid: string | undefined = c?.remoteJid ?? c?.id;
    if (!jid) continue;
    if (/@(g\.us|broadcast|newsletter)$/.test(jid)) {
      groups++;
      continue;
    }
    const alt: string | undefined = c?.remoteJidAlt ?? c?.lastMessage?.key?.remoteJidAlt ?? c?.lastMessage?.key?.senderPn;
    const phone = jidToPhone(jid) ?? jidToPhone(alt);
    const lid = jid.endsWith('@lid') ? jid.split('@')[0] : alt?.endsWith('@lid') ? alt.split('@')[0] : null;
    const known = jid.endsWith('@lid') ? lidToPhone.get(jid) : undefined;
    if (phone) addRow(c, jid, phone, lid);
    else if (known) addRow(c, jid, known, lid);
    else if (jid.endsWith('@lid')) pendingLid.push({ c, jid });
  }

  // 4) Chats con código interno (@lid): se busca el número dentro de sus mensajes
  const started = Date.now();
  const findPhoneInMessages = async (lidJid: string): Promise<string | null> => {
    try {
      const res = await evo<any>(`/chat/findMessages/${inst}`, {
        method: 'POST',
        body: JSON.stringify({ where: { key: { remoteJid: lidJid } }, page: 1, offset: 25 }),
      });
      for (const m of asList(res?.messages ?? res)) {
        const k = m?.key ?? {};
        for (const cand of [k.remoteJidAlt, k.senderPn, k.participantAlt, k.participantPn, m?.remoteJidAlt, m?.senderPn, k.remoteJid]) {
          const p = jidToPhone(typeof cand === 'string' ? cand : null);
          if (p) return p;
        }
      }
    } catch {
      /* se cuenta como sin número */
    }
    return null;
  };

  let unresolved = 0;
  const stillPending: { lid: string; name: string | null; ts: string | null; labels: string[] }[] = [];
  let next = 0;
  const worker = async () => {
    while (next < pendingLid.length) {
      const item = pendingLid[next++];
      if (Date.now() - started > 200_000) {
        unresolved++;
        continue;
      }
      const phone = await findPhoneInMessages(item.jid);
      if (phone) {
        resolvedFromMessages++;
        addRow(item.c, item.jid, phone, item.jid.split('@')[0]);
      } else {
        unresolved++;
        stillPending.push({
          lid: item.jid.split('@')[0],
          name: names.get(item.jid) ?? item.c?.pushName ?? item.c?.name ?? null,
          ts: toIso(item.c?.updatedAt ?? item.c?.lastMessage?.messageTimestamp ?? null),
          labels: Array.isArray(item.c?.labels) ? item.c.labels.map((x: any) => String(x?.id ?? x?.labelId ?? x)) : [],
        });
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  let imported = 0;
  for (let i = 0; i < rows.length; i += 300) {
    const { data, error } = await db.rpc('wa_import_chats', { p_rows: rows.slice(i, i + 300) });
    if (error) throw new EvoError(500, `Error al guardar en Supabase: ${error.message}. ¿Ejecutaste el SQL nuevo (whatsapp.sql)?`);
    imported += Number(data ?? 0);
  }
  // 5) Chats sin número: quedan en espera con su nombre y etiquetas.
  //    Cuando esa persona escriba (o WhatsApp revele el número) se crean solos, ya etiquetados.
  let pendingSaved = 0;
  for (let i = 0; i < stillPending.length; i += 300) {
    const { error } = await db.rpc('wa_save_pending', { p_rows: stillPending.slice(i, i + 300) });
    if (!error) pendingSaved += stillPending.slice(i, i + 300).length;
  }

  // 6) Historial: últimos mensajes de cada chat con número (para la línea de tiempo)
  let historyMessages = 0;
  const byPhone = new Map<string, string>(); // phone -> jid a consultar
  for (const c of chatsRaw) {
    const jid: string | undefined = c?.remoteJid ?? c?.id;
    if (!jid || /@(g\.us|broadcast|newsletter)$/.test(jid)) continue;
    const alt: string | undefined = c?.remoteJidAlt ?? c?.lastMessage?.key?.remoteJidAlt ?? c?.lastMessage?.key?.senderPn;
    const phone = jidToPhone(jid) ?? jidToPhone(alt) ?? (jid.endsWith('@lid') ? lidToPhone.get(jid) : undefined);
    if (phone && seen.has(phone) && !byPhone.has(phone)) byPhone.set(phone, jid);
  }
  const jobs = [...byPhone.entries()];
  let j = 0;
  const histWorker = async () => {
    while (j < jobs.length) {
      const [phone, jid] = jobs[j++];
      if (Date.now() - started > 260_000) continue;
      try {
        const res = await evo<any>(`/chat/findMessages/${inst}`, {
          method: 'POST',
          body: JSON.stringify({ where: { key: { remoteJid: jid } }, page: 1, offset: 30 }),
        });
        const msgs = asList(res?.messages ?? res)
          .map((m: any) => {
            const msg = m?.message ?? {};
            const inner = msg.ephemeralMessage?.message ?? msg.viewOnceMessage?.message ?? msg;
            const body =
              inner.conversation ?? inner.extendedTextMessage?.text ?? inner.imageMessage?.caption ??
              inner.videoMessage?.caption ?? inner.documentMessage?.caption ?? null;
            const media = inner.imageMessage ? 'imagen' : inner.audioMessage ? 'audio' : inner.videoMessage ? 'video'
              : inner.documentMessage ? 'documento' : inner.stickerMessage ? 'sticker' : null;
            if (!m?.key?.id || (!body && !media)) return null;
            return { phone, id: String(m.key.id), from_me: Boolean(m.key.fromMe), ts: toIso(m.messageTimestamp), body, media };
          })
          .filter(Boolean);
        if (msgs.length) {
          const { data, error } = await db.rpc('wa_import_messages', { p_rows: msgs });
          if (!error) historyMessages += Number(data ?? 0);
        }
      } catch {
        /* chat sin mensajes guardados */
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, histWorker));

  return {
    imported,
    labels: labelCount,
    found: rows.length,
    totalChats: chatsRaw.length,
    groups,
    resolvedFromMessages,
    unresolved,
    pendingSaved,
    historyMessages,
  };
}

// ------------------------------------------------------------------
export async function GET(req: NextRequest) {
  if (!(await requireUser(req))) return json({ error: 'No autorizado' }, 401);
  if (!isEvolutionConfigured) return json({ configured: false, state: 'none' });
  try {
    return json({ configured: true, ...(await getState()) });
  } catch (e) {
    return json({ configured: true, state: 'error', error: (e as Error).message }, 200);
  }
}

export async function POST(req: NextRequest) {
  if (!(await requireUser(req))) return json({ error: 'No autorizado' }, 401);
  if (!isEvolutionConfigured) return json({ configured: false, error: 'Falta configurar EVOLUTION_URL y EVOLUTION_API_KEY en Vercel' }, 400);

  let action = '';
  try {
    action = String((await req.json())?.action ?? '');
  } catch {
    /* sin cuerpo */
  }

  try {
    if (action === 'connect') return json({ configured: true, ...(await connect(req)) });
    if (action === 'logout') return json({ configured: true, ...(await logout()) });
    if (action === 'import') return json({ configured: true, ...(await importChats()) });
    return json({ error: 'Acción desconocida' }, 400);
  } catch (e) {
    const status = e instanceof EvoError ? e.status : 500;
    console.error('[api/whatsapp]', action, e);
    return json({ configured: true, error: (e as Error).message }, status >= 400 && status < 600 ? status : 500);
  }
}
