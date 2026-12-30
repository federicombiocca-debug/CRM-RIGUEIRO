'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, Loader2, MessageCircle, Plus, RefreshCw } from 'lucide-react';
import Modal from './Modal';
import PropertyForm from './PropertyForm';
import LabelChip from './LabelChip';
import {
  archiveProperty,
  deleteProperty,
  fetchProperties,
  fetchTokkoLastSync,
  markPropertySent,
  matchProperty,
  saveProperty,
  syncTokko,
  type TokkoLog,
} from '@/lib/data';
import { applyTemplate, dateTime, defaultPropertyMessage, propertySummary, relativeDay, searchSummary, waLink } from '@/lib/format';
import { formatPhone } from '@/lib/phone';
import { STAGE_LABEL, type MatchRow, type Property } from '@/lib/types';

const RECENT_DAYS = 3;
const BATCH_WARN = 20;

function isRecent(iso: string | null): boolean {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() < RECENT_DAYS * 24 * 3600 * 1000;
}

function isNew(p: Property): boolean {
  return Date.now() - new Date(p.created_at).getTime() < 7 * 24 * 3600 * 1000;
}

function displayName(r: MatchRow): string {
  return r.has_name ? r.display_name : r.display_name !== r.phone ? `${r.display_name} (sin agendar)` : 'Sin nombre';
}

export default function PropertiesView() {
  const [props, setProps] = useState<Property[]>([]);
  const [archived, setArchived] = useState(false);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<{ open: boolean; edit: Property | null }>({ open: false, edit: null });
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [tab, setTab] = useState<'pendientes' | 'enviados'>('pendientes');
  const [hideRecent, setHideRecent] = useState(true);
  const [message, setMessage] = useState('');
  const [queue, setQueue] = useState<MatchRow[] | null>(null);
  const [error, setError] = useState('');
  const [tokko, setTokko] = useState<TokkoLog | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState('');

  const selected = props.find((p) => p.id === selectedId) ?? null;

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await fetchProperties(archived);
      setProps(list);
      setSelectedId((cur) => (cur && list.some((p) => p.id === cur) ? cur : list[0]?.id ?? null));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingList(false);
    }
  }, [archived]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    fetchTokkoLastSync().then(setTokko);
  }, []);

  async function runTokko() {
    setSyncing(true);
    setError('');
    setNotice('');
    const r = await syncTokko();
    setSyncing(false);
    if (r.error) {
      setError(`Tokko: ${r.error}`);
      return;
    }
    const d = r.debug;
    const diag =
      d && !r.total
        ? ` Diagnóstico: Tokko informa ${d.total_count ?? '?'} · recibidas ${d.recibidas} · dadas de baja ${d.descartadas_baja} · ` +
          `estados ${Object.entries(d.estados).map(([k, v]) => `${k}: ${v}`).join(', ') || '—'} · respuestas ${d.http.join('/')}.`
        : '';
    setNotice(
      `Tokko: ${r.total ?? 0} publicadas · ${r.nuevas ?? 0} nuevas · ${r.actualizadas ?? 0} con cambios · ${r.archivadas ?? 0} archivadas (ya no están en Tokko).${diag}`,
    );
    setTokko({ ...r, ran_at: new Date().toISOString() });
    loadList();
  }

  useEffect(() => {
    if (!selected) {
      setMatches([]);
      return;
    }
    setMessage(selected.message || defaultPropertyMessage(selected));
    let cancel = false;
    setLoadingMatches(true);
    setError('');
    matchProperty(selected.id)
      .then((m) => !cancel && setMatches(m))
      .catch((e: Error) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoadingMatches(false));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const pending = useMemo(
    () => matches.filter((m) => !m.sent_at && (!hideRecent || !isRecent(m.last_contacted_at))),
    [matches, hideRecent],
  );
  const hiddenRecent = useMemo(() => matches.filter((m) => !m.sent_at && isRecent(m.last_contacted_at)).length, [matches]);
  const sent = useMemo(() => matches.filter((m) => m.sent_at), [matches]);
  const shown = tab === 'pendientes' ? pending : sent;

  async function saveMessage() {
    if (!selected || message === (selected.message || '')) return;
    try {
      const { id: _id, created_at: _c, archived: _a, sends: _s, ...rest } = selected;
      const p = await saveProperty({ ...rest, message }, selected.id);
      setProps((prev) => prev.map((x) => (x.id === p.id ? { ...x, message: p.message } : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const send = useCallback(
    (r: MatchRow) => {
      if (!selected) return;
      window.open(waLink(r.phone, applyTemplate(message, r)), '_blank', 'noopener,noreferrer');
      const now = new Date().toISOString();
      setMatches((prev) => prev.map((m) => (m.id === r.id ? { ...m, sent_at: now, last_contacted_at: now } : m)));
      setProps((prev) => prev.map((p) => (p.id === selected.id ? { ...p, sends: (p.sends ?? 0) + (r.sent_at ? 0 : 1) } : p)));
      markPropertySent(selected.id, r.id).catch((e: Error) => setError(e.message));
    },
    [selected, message],
  );

  async function toggleArchive() {
    if (!selected) return;
    await archiveProperty(selected.id, !selected.archived);
    loadList();
  }

  async function remove() {
    if (!selected) return;
    if (!window.confirm('¿Eliminar la propiedad y su registro de envíos?')) return;
    await deleteProperty(selected.id);
    loadList();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <a href="/" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label="Volver a contactos">
            <ArrowLeft className="h-4 w-4" />
          </a>
          <div>
            <h1 className="text-lg font-semibold">Propiedades</h1>
            <p className="text-xs text-slate-500">Cargás la propiedad y el CRM te muestra a quién le sirve.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500" title="Se actualiza sola todos los días a las 7 de la mañana">
            {tokko?.ran_at ? `Tokko: ${dateTime(tokko.ran_at)}${tokko.error ? ' (con error)' : ''}` : 'Tokko: sin sincronizar'}
          </span>
          <button
            onClick={runTokko}
            disabled={syncing}
            className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50"
          >
            {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Traer de Tokko
          </button>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Ver archivadas
          </label>
          <button
            onClick={() => setForm({ open: true, edit: null })}
            className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Nueva propiedad
          </button>
        </div>
      </header>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {notice && <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">{notice}</p>}

      <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
        {/* Lista de propiedades */}
        <aside className="overflow-hidden rounded-md border border-slate-200 bg-white">
          {loadingList ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : props.length === 0 ? (
            <div className="p-4 text-sm text-slate-500">
              {archived ? 'No hay propiedades archivadas.' : 'Todavía no cargaste propiedades.'}
              {!archived && (
                <button onClick={() => setForm({ open: true, edit: null })} className="mt-2 block text-slate-900 underline">
                  Cargar la primera
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {props.map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => {
                      setSelectedId(p.id);
                      setTab('pendientes');
                    }}
                    className={`block w-full px-3 py-2 text-left hover:bg-slate-50 ${p.id === selectedId ? 'bg-slate-100' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      {p.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.photo} alt="" className="h-9 w-12 shrink-0 rounded object-cover" loading="lazy" />
                      ) : null}
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-900">
                          {isNew(p) && !archived && <span className="shrink-0 rounded bg-emerald-50 px-1 text-[10px] font-medium text-emerald-700">nueva</span>}
                          <span className="truncate">{p.title}</span>
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {propertySummary(p)} · <span className="tabular-nums">{p.sends ?? 0}</span> enviados
                        </p>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Detalle + candidatos */}
        {selected ? (
          <section className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{selected.title}</h2>
                  <p className="text-sm text-slate-600">{propertySummary(selected)}</p>
                  {selected.address && <p className="text-xs text-slate-500">{selected.address}</p>}
                  {selected.source === 'tokko' && <p className="text-xs text-slate-400">Viene de Tokko: los datos se actualizan solos.</p>}
                  {selected.link && (
                    <a href={selected.link} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500 underline">
                      Ver aviso <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="flex gap-3 text-xs">
                  <button onClick={() => setForm({ open: true, edit: selected })} className="text-slate-600 underline hover:text-slate-900">
                    Editar
                  </button>
                  <button onClick={toggleArchive} className="text-slate-600 underline hover:text-slate-900">
                    {selected.archived ? 'Reactivar' : 'Archivar'}
                  </button>
                  <button onClick={remove} className="text-red-600 underline hover:text-red-700">
                    Eliminar
                  </button>
                </div>
              </div>
              <label className="mt-3 block text-xs text-slate-500">
                Mensaje ({'{nombre}'} se reemplaza por el nombre de cada cliente)
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onBlur={saveMessage}
                  rows={3}
                  className="mt-1 w-full resize-y rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-slate-500"
                />
              </label>
            </div>

            <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3">
                <nav className="flex text-sm">
                  {(['pendientes', 'enviados'] as const).map((t) => (
                    <button
                      key={t}
                      onClick={() => setTab(t)}
                      className={`-mb-px border-b-2 px-3 py-2 ${tab === t ? 'border-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
                    >
                      {t === 'pendientes' ? 'Para enviar' : 'Ya enviados'}{' '}
                      <span className="rounded bg-slate-100 px-1.5 text-xs tabular-nums text-slate-600">
                        {(t === 'pendientes' ? pending.length : sent.length).toLocaleString('es-AR')}
                      </span>
                    </button>
                  ))}
                </nav>
                {tab === 'pendientes' && (
                  <div className="flex items-center gap-3 py-1.5">
                    <label className="flex items-center gap-1.5 text-xs text-slate-600" title="Para no escribirle dos veces seguidas a la misma persona">
                      <input type="checkbox" checked={hideRecent} onChange={(e) => setHideRecent(e.target.checked)} />
                      Ocultar contactados en los últimos {RECENT_DAYS} días{hiddenRecent ? ` (${hiddenRecent})` : ''}
                    </label>
                    <button
                      onClick={() => setQueue(pending)}
                      disabled={!pending.length}
                      className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      Enviar uno por uno
                    </button>
                  </div>
                )}
              </div>

              {loadingMatches ? (
                <div className="space-y-px">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-11 animate-pulse bg-slate-50" />
                  ))}
                </div>
              ) : shown.length === 0 ? (
                <p className="px-3 py-6 text-sm text-slate-500">
                  {tab === 'enviados'
                    ? 'Todavía no se la mandaste a nadie.'
                    : matches.length === 0
                      ? 'Nadie coincide todavía. Completá "Qué busca" en la ficha de los clientes (o usá etiquetas como 2 AMB / 3 AMB).'
                      : 'No quedan candidatos pendientes con este filtro.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                          <span className={`font-medium ${r.has_name ? 'text-slate-900' : 'text-slate-500'}`}>{displayName(r)}</span>
                          <span className="text-xs tabular-nums text-slate-500">{formatPhone(r.phone)}</span>
                          <span className="text-xs text-slate-500">{STAGE_LABEL[r.stage]}</span>
                          {r.budget_tight && <span className="rounded bg-amber-50 px-1.5 text-[11px] text-amber-800">presupuesto justo</span>}
                        </p>
                        <p className="truncate text-xs text-slate-600">{searchSummary(r) || 'Sin búsqueda cargada'}</p>
                        {r.labels.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap gap-1">
                            {r.labels.slice(0, 4).map((l) => (
                              <LabelChip key={l.id} label={l} small />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <button
                          onClick={() => send(r)}
                          className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-green-600 hover:text-green-800"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> {r.sent_at ? 'Reenviar' : 'Enviar'}
                        </button>
                        <span className="text-[11px] tabular-nums text-slate-500">
                          {r.sent_at
                            ? `Enviado ${relativeDay(r.sent_at)}`
                            : r.last_contacted_at
                              ? `Contactado ${relativeDay(r.last_contacted_at)}`
                              : 'Sin contactar'}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ) : (
          !loadingList && (
            <section className="rounded-md border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Elegí o cargá una propiedad para ver a quién le sirve.
            </section>
          )
        )}
      </div>

      {form.open && (
        <PropertyForm
          initial={form.edit}
          onClose={() => setForm({ open: false, edit: null })}
          onSaved={(p) => {
            setForm({ open: false, edit: null });
            setArchived(false);
            setSelectedId(p.id);
            setProps((prev) => [{ ...p, sends: prev.find((x) => x.id === p.id)?.sends ?? 0 }, ...prev.filter((x) => x.id !== p.id)]);
            if (form.edit) {
              // Si cambió la propiedad, se recalculan los candidatos
              setMatches([]);
              setLoadingMatches(true);
              matchProperty(p.id)
                .then(setMatches)
                .catch((e: Error) => setError(e.message))
                .finally(() => setLoadingMatches(false));
              setMessage(p.message || defaultPropertyMessage(p));
            }
          }}
        />
      )}

      {queue && selected && (
        <SendQueue
          property={selected}
          rows={queue}
          message={message}
          onSend={send}
          onClose={() => setQueue(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------
// Envío uno por uno: cada mensaje lo mandás vos desde WhatsApp
// ---------------------------------------------------------------------
function SendQueue({
  property,
  rows,
  message,
  onSend,
  onClose,
}: {
  property: Property;
  rows: MatchRow[];
  message: string;
  onSend: (r: MatchRow) => void;
  onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const r = rows[i];
  const done = i >= rows.length;

  const next = () => setI((x) => x + 1);

  return (
    <Modal title={`Enviar: ${property.title}`} onClose={onClose}>
      {done ? (
        <div className="space-y-3 py-4 text-center">
          <p className="text-sm text-slate-700">
            Listo. Enviaste <b className="tabular-nums">{sentCount}</b> de {rows.length}.
          </p>
          <button onClick={onClose} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
            Cerrar
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs tabular-nums text-slate-500">
            <span>
              {i + 1} de {rows.length}
            </span>
            <span>Enviados en esta tanda: {sentCount}</span>
          </div>
          <div className="h-1 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-slate-900 transition-all" style={{ width: `${(i / rows.length) * 100}%` }} />
          </div>

          <div className="rounded-md border border-slate-200 p-3">
            <p className="font-medium">{displayName(r)}</p>
            <p className="text-xs tabular-nums text-slate-500">
              {formatPhone(r.phone)} · {r.last_contacted_at ? `contactado ${relativeDay(r.last_contacted_at)}` : 'sin contactar'}
            </p>
            <p className="mt-1 text-xs text-slate-600">{searchSummary(r) || 'Sin búsqueda cargada'}</p>
          </div>

          <div className="whitespace-pre-wrap rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-800">{applyTemplate(message, r)}</div>

          {sentCount >= BATCH_WARN && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Ya van {sentCount} en esta tanda. Conviene hacer una pausa, contestar a los que respondieron y seguir más tarde.
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onSend(r);
                setSentCount((n) => n + 1);
                next();
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <MessageCircle className="h-4 w-4" /> Abrir WhatsApp y pasar al siguiente
            </button>
            <button onClick={next} className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
              Saltar
            </button>
          </div>
          <p className="text-xs text-slate-500">
            Se abre WhatsApp con el mensaje armado; lo enviás vos. Andá a tu ritmo y personalizá cuando puedas: así no parece envío masivo.
          </p>
        </div>
      )}
      {!done && rows.length === 0 && <Loader2 className="h-4 w-4 animate-spin" />}
    </Modal>
  );
}
