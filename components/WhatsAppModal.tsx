'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Download, Loader2, LogOut, QrCode, ShieldCheck, Smartphone, TriangleAlert } from 'lucide-react';
import PendingChatsModal from './PendingChatsModal';
import Modal from './Modal';
import { formatPhone } from '@/lib/phone';
import { fetchPendingCount, whatsappApi, type WaResponse, type WaState } from '@/lib/data';

interface Props {
  onClose: () => void;
  onStateChange: (s: WaState) => void;
  onImported: () => void;
}

export default function WhatsAppModal({ onClose, onStateChange, onImported }: Props) {
  const [info, setInfo] = useState<WaResponse>({});
  const [qr, setQr] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'connect' | 'logout' | 'import'>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [importMsg, setImportMsg] = useState('');
  const lastQrAt = useRef(0);
  const [pending, setPending] = useState<{ total: number; con_etiquetas: number } | null>(null);
  const [showPending, setShowPending] = useState(false);

  const loadPending = useCallback(() => {
    fetchPendingCount().then(setPending);
  }, []);
  useEffect(() => {
    loadPending();
  }, [loadPending]);

  const state: WaState = info.state ?? 'none';

  const refresh = useCallback(async () => {
    const r = await whatsappApi();
    setInfo(r);
    if (r.state) onStateChange(r.state);
    if (r.state === 'open') {
      setQr(null);
      setPairing(null);
    }
    if (r.error && r.state === 'error') setError(r.error);
    setLoading(false);
    return r;
  }, [onStateChange]);

  const requestQr = useCallback(async () => {
    setBusy('connect');
    setError('');
    const r = await whatsappApi('connect');
    if (r.error) setError(r.error);
    if (r.warnings?.length) setWarnings(r.warnings);
    if (r.state) {
      setInfo((prev) => ({ ...prev, ...r }));
      onStateChange(r.state);
    }
    setQr(r.qr ?? null);
    setPairing(r.pairingCode ?? null);
    lastQrAt.current = Date.now();
    setBusy('');
  }, [onStateChange]);

  // Estado inicial. Si ya está conectado, se vuelve a aplicar la configuración
  // (modo pasivo + eventos del webhook) por si cambió en una versión nueva del CRM.
  useEffect(() => {
    refresh().then((r) => {
      if (r.state === 'open') whatsappApi('connect').then((c) => c.warnings?.length && setWarnings(c.warnings));
    });
  }, [refresh]);

  // Mientras se muestra el QR: revisa cada 3 s si ya se conectó y renueva el QR cada 30 s
  useEffect(() => {
    if (!qr) return;
    const t = setInterval(async () => {
      const r = await refresh();
      if (r.state !== 'open' && Date.now() - lastQrAt.current > 30000) requestQr();
    }, 3000);
    return () => clearInterval(t);
  }, [qr, refresh, requestQr]);

  async function logout() {
    if (!window.confirm('¿Desconectar WhatsApp del CRM? Tu WhatsApp en el celular sigue funcionando normal.')) return;
    setBusy('logout');
    setError('');
    const r = await whatsappApi('logout');
    if (r.error) setError(r.error);
    await refresh();
    setBusy('');
  }

  async function importChats() {
    setBusy('import');
    setError('');
    setImportMsg('');
    const r = await whatsappApi('import');
    if (r.error) setError(r.error);
    else {
      const parts = [`Listo: ${r.imported ?? 0} contactos registrados`];
      if (r.labels) parts.push(`${r.labels} etiquetas`);
      const det: string[] = [];
      if (r.totalChats) det.push(`${r.totalChats} chats encontrados`);
      if (r.resolvedFromMessages) det.push(`${r.resolvedFromMessages} recuperados buscando el número en los mensajes`);
      if (r.groups) det.push(`${r.groups} grupos omitidos`);
      if (r.historyMessages) det.push(`${r.historyMessages} mensajes de historial guardados`);
      if (r.unresolved)
        det.push(
          `${r.unresolved} sin número visible${r.pendingSaved ? ', quedaron en espera con su nombre y etiquetas' : ''} (se registran solos cuando te vuelvan a escribir)`,
        );
      setImportMsg(parts.join(' y ') + (det.length ? ` · ${det.join(' · ')}.` : '.'));
      onImported();
      loadPending();
    }
    setBusy('');
  }

  if (showPending) {
    return (
      <PendingChatsModal
        onClose={() => {
          setShowPending(false);
          loadPending();
        }}
        onResolved={onImported}
      />
    );
  }

  return (
    <Modal title="Conectar WhatsApp" onClose={onClose}>
      <div className="space-y-4 text-sm">
        {loading ? (
          <div className="flex justify-center py-8 text-slate-400">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : info.configured === false ? (
          <div className="rounded-lg bg-amber-50 p-3 text-amber-800">
            <p className="font-medium">Falta configurar la conexión</p>
            <p className="mt-1">
              Cargá en Vercel las variables <code>EVOLUTION_URL</code>, <code>EVOLUTION_API_KEY</code>, <code>WEBHOOK_SECRET</code> y{' '}
              <code>SUPABASE_SERVICE_ROLE_KEY</code>, y volvé a publicar (Redeploy).
            </p>
          </div>
        ) : state === 'open' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-green-50 p-4 text-green-800">
              <CheckCircle2 className="h-8 w-8 shrink-0" />
              <div>
                <p className="font-semibold">WhatsApp conectado</p>
                <p className="text-green-700">
                  {info.name ? `${info.name} · ` : ''}
                  {info.number ? formatPhone(info.number) : ''}
                </p>
                <p className="mt-1 text-xs text-green-700">Cada persona que te escriba se registra sola en el CRM.</p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3">
              <p className="font-medium">Traer chats que ya tenés</p>
              <p className="mt-1 text-xs text-slate-500">
                Registra en el CRM las conversaciones individuales que WhatsApp ya sincronizó, con su nombre y etiquetas. Después de vincular, WhatsApp tarda un rato en mandar el historial completo: si faltan chats, esperá unos minutos y repetilo. No duplica.
              </p>
              <button
                onClick={importChats}
                disabled={busy !== ''}
                className="mt-2 flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {busy === 'import' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {busy === 'import' ? 'Trayendo… (puede tardar unos minutos)' : 'Traer chats'}
              </button>
              {importMsg && <p className="mt-2 text-green-700">{importMsg}</p>}
            </div>

            {pending && pending.total > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                <div className="flex items-start gap-2 text-amber-800">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="text-xs">
                    <b>{pending.total.toLocaleString('es-AR')} chats en espera</b> (sin número visible)
                    {pending.con_etiquetas ? `, ${pending.con_etiquetas.toLocaleString('es-AR')} con etiquetas` : ''}. Se registran solos cuando te escriban.
                  </p>
                </div>
                <button onClick={() => setShowPending(true)} className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100">
                  Ver lista
                </button>
              </div>
            )}

            <button
              onClick={logout}
              disabled={busy !== ''}
              className="flex items-center gap-1.5 text-red-600 hover:text-red-700 disabled:opacity-50"
            >
              {busy === 'logout' ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
              Desconectar WhatsApp
            </button>
          </div>
        ) : qr ? (
          <div className="flex flex-col items-center gap-3 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Código QR de WhatsApp" className="h-64 w-64 rounded-lg border border-slate-200 bg-white p-2" />
            <ol className="space-y-1 text-left text-slate-600">
              <li>1. En el celular abrí <b>WhatsApp Business</b>.</li>
              <li>2. Tocá <b>⋮</b> → <b>Dispositivos vinculados</b> → <b>Vincular un dispositivo</b>.</li>
              <li>3. Apuntá la cámara a este código.</li>
            </ol>
            {pairing && (
              <p className="text-xs text-slate-500">
                O vinculá con número de teléfono usando el código: <b className="font-mono">{pairing}</b>
              </p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-slate-400">
              <Loader2 className="h-3 w-3 animate-spin" /> Esperando que escanees… el código se renueva solo.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-slate-600">
              <Smartphone className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                Vinculá tu WhatsApp Business como si fuera WhatsApp Web. Tu celular sigue funcionando igual. El CRM <b>solo lee</b>: no envía
                mensajes, no aparece en línea ni marca tildes azules.
              </p>
            </div>
            <button
              onClick={requestQr}
              disabled={busy !== ''}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 font-medium text-white hover:bg-green-700 disabled:opacity-60"
            >
              {busy === 'connect' ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
              Mostrar código QR
            </button>
          </div>
        )}

        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
            {warnings.map((w) => (
              <li key={w} className="flex gap-1.5">
                <TriangleAlert className="h-3.5 w-3.5 shrink-0" /> {w}
              </li>
            ))}
          </ul>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}

        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5" /> Modo pasivo: sin “en línea”, sin marcar leídos, sin grupos.
        </p>
      </div>
    </Modal>
  );
}
