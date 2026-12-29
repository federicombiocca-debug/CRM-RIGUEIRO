'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Search, Trash2 } from 'lucide-react';
import Modal from './Modal';
import LabelChip from './LabelChip';
import { discardPendingChat, fetchPendingChats, resolvePendingChat, type PendingChat } from '@/lib/data';
import { formatPhone, normalizePhone } from '@/lib/phone';
import { relativeDay } from '@/lib/format';

interface Props {
  onClose: () => void;
  onResolved: () => void;
}

export default function PendingChatsModal({ onClose, onResolved }: Props) {
  const [items, setItems] = useState<PendingChat[]>([]);
  const [query, setQuery] = useState('');
  const [onlyLabeled, setOnlyLabeled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [phones, setPhones] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      fetchPendingChats(query)
        .then(setItems)
        .catch((e: Error) => setError(e.message))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  async function save(p: PendingChat) {
    const phone = normalizePhone(phones[p.lid] ?? '');
    if (!phone) {
      setError('Ese teléfono no es válido.');
      return;
    }
    setBusy(p.lid);
    setError('');
    try {
      await resolvePendingChat(p.lid, phone);
      setItems((prev) => prev.filter((x) => x.lid !== p.lid));
      setDone((n) => n + 1);
      onResolved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function discard(p: PendingChat) {
    if (!window.confirm(`¿Quitar "${p.name ?? 'este chat'}" de la lista de espera?`)) return;
    setBusy(p.lid);
    try {
      await discardPendingChat(p.lid);
      setItems((prev) => prev.filter((x) => x.lid !== p.lid));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const shown = onlyLabeled ? items.filter((i) => i.labels.length > 0) : items;

  return (
    <Modal title="Chats en espera (sin número visible)" onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          WhatsApp no informó el número de estos chats. <b>Cuando te vuelvan a escribir se crean solos</b>, con su nombre y etiquetas. Si querés
          adelantarlo: abrí el chat en WhatsApp, tocá el nombre arriba para ver la info, copiá el número y pegalo acá.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nombre…"
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-2 outline-none focus:border-slate-500"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={onlyLabeled} onChange={(e) => setOnlyLabeled(e.target.checked)} />
            Solo con etiquetas
          </label>
        </div>

        <p className="text-xs text-slate-500">
          {shown.length.toLocaleString('es-AR')} en la lista
          {done > 0 && <span className="ml-2 text-green-700">· {done} registrados en esta sesión</span>}
        </p>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</p>}

        {loading ? (
          <div className="flex justify-center py-8 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <ul className="thin-scroll max-h-[55vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {shown.map((p) => {
              const typed = phones[p.lid] ?? '';
              const norm = typed ? normalizePhone(typed) : null;
              return (
                <li key={p.lid} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name || <span className="text-slate-400">Sin nombre en WhatsApp</span>}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      {p.labels.map((l) => (
                        <LabelChip key={l.id} label={l} small />
                      ))}
                      {p.ts && <span className="text-[11px] text-slate-400">último mensaje {relativeDay(p.ts)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div>
                      <input
                        value={typed}
                        onChange={(e) => setPhones((prev) => ({ ...prev, [p.lid]: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && save(p)}
                        placeholder="Pegá el número"
                        inputMode="tel"
                        className="w-44 rounded-lg border border-slate-300 px-2 py-1 outline-none focus:border-slate-500"
                      />
                      {typed && (
                        <p className={`mt-0.5 text-[10px] ${norm ? 'text-green-700' : 'text-red-600'}`}>
                          {norm ? formatPhone(norm) : 'Número no reconocido'}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => save(p)}
                      disabled={!norm || busy === p.lid}
                      className="flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      {busy === p.lid ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Guardar
                    </button>
                    <button
                      onClick={() => discard(p)}
                      disabled={busy === p.lid}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      title="Quitar de la lista"
                      aria-label="Quitar de la lista"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
            {!shown.length && (
              <li className="py-8 text-center text-xs text-slate-400">
                {onlyLabeled && items.length ? 'No hay chats en espera con etiquetas. Destildá "Solo con etiquetas" para ver todos.' : 'No hay chats en espera.'}
              </li>
            )}
          </ul>
        )}
      </div>
    </Modal>
  );
}
