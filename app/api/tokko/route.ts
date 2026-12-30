/**
 * Sincronización de propiedades desde Tokko Broker.
 *   GET  /api/tokko  → lo llama Vercel una vez por día (cron), con CRON_SECRET
 *   POST /api/tokko  → botón "Traer de Tokko" en la pantalla Propiedades (usuario logueado)
 * Solo LEE de Tokko. Nunca modifica nada en Tokko.
 */
import { NextRequest, NextResponse } from 'next/server';
import { adminDb, requireUser } from '@/lib/evolution';
import { fetchAllTokko, TOKKO_KEY } from '@/lib/tokko';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function sync() {
  if (!TOKKO_KEY) {
    return NextResponse.json({ error: 'Falta cargar TOKKO_API_KEY en Vercel (Settings → Environment Variables).' }, { status: 400 });
  }
  const db = adminDb();
  try {
    const { items, debug } = await fetchAllTokko();
    if (!items.length) {
      return NextResponse.json({ total: 0, nuevas: 0, actualizadas: 0, archivadas: 0, debug });
    }
    const { data, error } = await db.rpc('tokko_sync', { p_items: items });
    if (error) {
      const msg = /tokko_sync|PGRST202/i.test(error.message) ? 'Falta ejecutar v6.sql en Supabase.' : error.message;
      return NextResponse.json({ error: msg }, { status: 500 });
    }
    return NextResponse.json({ ...(data as object), debug });
  } catch (e) {
    const msg = (e as Error).message || 'Error desconocido';
    await db.rpc('tokko_log_error', { p_error: msg });
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }
  return sync();
}

export async function POST(req: NextRequest) {
  if (!(await requireUser(req))) return NextResponse.json({ error: 'Iniciá sesión de nuevo' }, { status: 401 });
  return sync();
}
