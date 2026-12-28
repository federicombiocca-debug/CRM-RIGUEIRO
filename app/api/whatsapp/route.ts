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
export const maxDuration = 60;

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

  // 2) Nombres de WhatsApp
  const names = new Map<string, string>();
  for (const c of asList(contactsRaw)) {
    const jid = c?.remoteJid ?? c?.id;
    const n = c?.pushName ?? c?.name;
    if (jid && n) names.set(jid, String(n));
  }

  // 3) Chats individuales → filas para importar
  const rows: { phone: string; lid: string | null; name: string | null; ts: string | null; labels: string[] }[] = [];
  const seen = new Set<string>();
  for (const c of asList(chatsRaw)) {
    const jid: string | undefined = c?.remoteJid ?? c?.id;
    const alt: string | undefined = c?.remoteJidAlt ?? c?.lastMessage?.key?.remoteJidAlt ?? c?.lastMessage?.key?.senderPn;
    const phone = jidToPhone(jid) ?? jidToPhone(alt);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    const lid = jid?.endsWith('@lid') ? jid.split('@')[0] : alt?.endsWith('@lid') ? alt.split('@')[0] : null;
    const labels = Array.isArray(c?.labels) ? c.labels.map((x: any) => String(x?.id ?? x?.labelId ?? x)) : [];
    rows.push({
      phone,
      lid,
      name: names.get(jid ?? '') ?? c?.pushName ?? c?.name ?? null,
      ts: toIso(c?.updatedAt ?? c?.lastMessage?.messageTimestamp ?? null),
      labels,
    });
  }

  let imported = 0;
  for (let i = 0; i < rows.length; i += 300) {
    const { data, error } = await db.rpc('wa_import_chats', { p_rows: rows.slice(i, i + 300) });
    if (error) throw new EvoError(500, `Error al guardar en Supabase: ${error.message}. ¿Ejecutaste el SQL nuevo (whatsapp.sql)?`);
    imported += Number(data ?? 0);
  }
  return { imported, labels: labelCount, found: rows.length, totalChats: chatsRaw.length };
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
