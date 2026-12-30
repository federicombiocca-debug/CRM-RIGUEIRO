'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Archive, ArchiveRestore, ArrowUpRight, Building2, Home, MessageCircle, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from './AppShell';
import Modal from './Modal';
import PropertyForm from './PropertyForm';
import Button from './ui/Button';
import Badge from './ui/Badge';
import EmptyState from './ui/EmptyState';
import Popover, { MenuItem, MenuSeparator } from './ui/Popover';
import Tooltip from './ui/Tooltip';
import { AutoTextarea } from './ui/Input';
import { Tabs } from './ui/Tabs';
import { BASE, SPRING } from './ui/motion';
import { cn } from './ui/cn';
import { useToast } from './ui/Toast';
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
import { applyTemplate, dateTime, defaultPropertyMessage, labelColor, money, relativeDay, roomsText, searchSummary, waLink } from '@/lib/format';
import { formatPhone } from '@/lib/phone';
import { niceName, tint } from '@/lib/visual';
import { PROP_TYPE_LABEL, STAGE_COLOR, STAGE_LABEL, STAGE_PILL, type MatchRow, type Property } from '@/lib/types';

const RECENT_DAYS = 3;
const BATCH_WARN = 20;

function isRecent(iso: string | null): boolean {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() < RECENT_DAYS * 24 * 3600 * 1000;
}

function isNew(p: Property): boolean {
  return Date.now() - new Date(p.created_at).getTime() < 7 * 24 * 3600 * 1000;
}

function chips(p: Pick<Property, 'type' | 'rooms' | 'zone'>): string {
  return [PROP_TYPE_LABEL[p.type] ?? p.type, p.rooms ? roomsText(p.rooms, p.rooms) : '', p.zone ?? ''].filter(Boolean).join(' · ');
}

function Thumb({ p, size = 'md' }: { p: Property; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'h-14 w-20' : 'h-11 w-14';
  if (p.photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.photo} alt="" loading="lazy" className={cn(cls, 'shrink-0 rounded-md object-cover ring-1 ring-line')} />;
  }
  return (
    <div className={cn(cls, 'flex shrink-0 items-center justify-center rounded-md bg-sunken ring-1 ring-inset ring-line')}>
      <Building2 className="h-4 w-4 text-ink-4" />
    </div>
  );
}

function Name({ r }: { r: MatchRow }) {
  if (r.has_name) return <span className="truncate font-semibold text-slate-900">{niceName(r.display_name)}</span>;
  if (r.display_name && r.display_name !== r.phone)
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-semibold text-slate-900">{niceName(r.display_name)}</span>
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px text-[10.5px] font-medium text-slate-500">No agendado</span>
      </span>
    );
  return <span className="truncate italic text-slate-400">Sin nombre</span>;
}

export default function PropertiesView() {
  const toast = useToast();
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pendingCounts, setPendingCounts] = useState<Record<string, number>>({});

  const selected = props.find((p) => p.id === selectedId) ?? null;

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await fetchProperties(archived);
      setProps(list);
      const wanted = new URLSearchParams(window.location.search).get('id');
      setSelectedId((cur) => {
        if (wanted && list.some((p) => p.id === wanted)) return wanted;
        return cur && list.some((p) => p.id === cur) ? cur : list[0]?.id ?? null;
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingList(false);
    }
  }, [archived]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  // Candidatos pendientes de cada propiedad (en segundo plano, de a 4)
  useEffect(() => {
    if (!props.length) return;
    let cancel = false;
    const ids = props.slice(0, 60).map((p) => p.id);
    (async () => {
      for (let i = 0; i < ids.length && !cancel; i += 4) {
        const chunk = ids.slice(i, i + 4);
        const res = await Promise.all(chunk.map((id) => matchProperty(id).catch(() => [] as MatchRow[])));
        if (cancel) return;
        setPendingCounts((prev) => {
          const next = { ...prev };
          chunk.forEach((id, k) => (next[id] = res[k].filter((m) => !m.sent_at).length));
          return next;
        });
      }
    })();
    return () => {
      cancel = true;
    };
  }, [props]);

  const runTokko = useCallback(async () => {
    setSyncing(true);
    setError('');
    const r = await syncTokko();
    setSyncing(false);
    if (r.error) {
      setError(`Tokko: ${r.error}`);
      return;
    }
    toast(`Tokko: ${r.total ?? 0} publicadas · ${r.nuevas ?? 0} nuevas · ${r.archivadas ?? 0} archivadas`);
    setTokko({ ...r, ran_at: new Date().toISOString() });
    loadList();
  }, [loadList, toast]);

  useEffect(() => {
    fetchTokkoLastSync().then(setTokko);
    const p = new URLSearchParams(window.location.search);
    if (p.get('tokko') === '1') {
      window.history.replaceState(null, '', '/propiedades');
      void runTokko();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      .then((m) => {
        if (cancel) return;
        setMatches(m);
        setPendingCounts((prev) => ({ ...prev, [selected.id]: m.filter((x) => !x.sent_at).length }));
      })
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
      void _id;
      void _c;
      void _a;
      void _s;
      const p = await saveProperty({ ...rest, message }, selected.id);
      setProps((prev) => prev.map((x) => (x.id === p.id ? { ...x, message: p.message } : x)));
      toast('Mensaje guardado');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function insertName() {
    setMessage((m) => (m.includes('{nombre}') ? m : `Hola {nombre}, ${m.replace(/^Hola\s*,?\s*/i, '')}`));
  }

  const send = useCallback(
    (r: MatchRow) => {
      if (!selected) return;
      window.open(waLink(r.phone, applyTemplate(message, r)), '_blank', 'noopener,noreferrer');
      const now = new Date().toISOString();
      setMatches((prev) => prev.map((m) => (m.id === r.id ? { ...m, sent_at: now, last_contacted_at: now } : m)));
      setProps((prev) => prev.map((p) => (p.id === selected.id ? { ...p, sends: (p.sends ?? 0) + (r.sent_at ? 0 : 1) } : p)));
      setPendingCounts((prev) => ({ ...prev, [selected.id]: Math.max(0, (prev[selected.id] ?? 1) - (r.sent_at ? 0 : 1)) }));
      markPropertySent(selected.id, r.id).catch((e: Error) => setError(e.message));
    },
    [selected, message],
  );

  async function toggleArchive() {
    if (!selected) return;
    await archiveProperty(selected.id, !selected.archived);
    toast(selected.archived ? 'Propiedad reactivada' : 'Propiedad archivada');
    loadList();
  }

  async function remove() {
    if (!selected) return;
    await deleteProperty(selected.id);
    setConfirmDelete(false);
    toast('Propiedad eliminada');
    loadList();
  }

  const preview = pending.find((m) => m.has_name) ?? pending[0] ?? matches.find((m) => m.has_name) ?? matches[0];

  return (
    <AppShell
      active="propiedades"
      fullHeight
      onSync={runTokko}
      syncLabel="Traer de Tokko"
      primary={
        <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setForm({ open: true, edit: null })}>
          <span className="hidden sm:inline">Nueva propiedad</span>
        </Button>
      }
    >
      {/* Encabezado de la vista */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 py-4">
        <div>
          <h1 className="tight text-[22px] font-semibold text-ink">Propiedades</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <span className={cn('h-2 w-2 rounded-full ring-2', tokko?.error ? 'bg-rose-500 ring-rose-100' : tokko?.ran_at ? 'bg-emerald-500 ring-emerald-100' : 'bg-slate-400 ring-slate-200')} />
            {tokko?.ran_at ? (
              <>
                Tokko sincronizado <span className="num">{dateTime(tokko.ran_at)}</span>
                {tokko.error ? ' · con error' : ''}
              </>
            ) : (
              'Tokko sin sincronizar'
            )}
            <span className="text-ink-4">· se actualiza sola todos los días</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[12.5px] text-ink-2 hover:bg-sunken">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
            Ver archivadas
          </label>
          <Button size="md" variant="sky" onClick={runTokko} disabled={syncing} icon={<RefreshCw className={cn('h-3.5 w-3.5', syncing && 'spin')} />}>
            {syncing ? 'Sincronizando…' : 'Traer de Tokko'}
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {error && (
          <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-3 shrink-0 overflow-hidden rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">
            {error}
          </motion.p>
        )}
      </AnimatePresence>

      {/* Vista dividida */}
      <div className="card mb-4 grid min-h-0 flex-1 overflow-hidden rounded-xl md:grid-cols-[340px_1fr]">
        {/* Lista */}
        <aside className="thin-scroll min-h-0 overflow-y-auto border-b border-line md:border-b-0 md:border-r">
          {loadingList ? (
            <div className="space-y-px">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="flex gap-3 px-3 py-3">
                  <div className="skeleton h-11 w-14" />
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="skeleton h-3 w-40" />
                    <div className="skeleton h-2.5 w-28" />
                  </div>
                </div>
              ))}
            </div>
          ) : props.length === 0 ? (
            <EmptyState
              icon={<Home className="h-4 w-4" />}
              title={archived ? 'No hay propiedades archivadas' : 'Todavía no hay propiedades'}
              hint={archived ? undefined : 'Traelas de Tokko o cargá una a mano.'}
              action={
                !archived && (
                  <Button size="sm" onClick={runTokko} icon={<RefreshCw className="h-3.5 w-3.5" />}>
                    Traer de Tokko
                  </Button>
                )
              }
            />
          ) : (
            <ul className="p-1.5">
              {props.map((p, i) => {
                const on = p.id === selectedId;
                const pend = pendingCounts[p.id];
                return (
                  <motion.li key={p.id} initial={i < 12 ? { opacity: 0, y: 3 } : false} animate={{ opacity: 1, y: 0 }} transition={{ ...BASE, delay: i < 12 ? i * 0.025 : 0 }}>
                    <button
                      onClick={() => {
                        setSelectedId(p.id);
                        setTab('pendientes');
                      }}
                      className="relative flex w-full gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-sunken/70"
                    >
                      {on && <motion.span layoutId="prop-selected" transition={SPRING} className="absolute inset-0 rounded-md border-l-2 border-accent bg-blue-50/70 ring-1 ring-inset ring-blue-100" />}
                      <span className="relative">
                        <Thumb p={p} />
                      </span>
                      <span className="relative min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className={cn('truncate text-[13px]', on ? 'font-semibold text-ink' : 'font-medium text-ink')}>{p.title}</span>
                          {isNew(p) && !archived && <Badge tone="brand">Nueva</Badge>}
                        </span>
                        <span className="mt-0.5 flex items-center justify-between gap-2 text-[12px] text-ink-3">
                          <span className="truncate">{chips(p)}</span>
                          {p.price ? <span className="num shrink-0 text-ink-2">{money(p.price, p.currency)}</span> : null}
                        </span>
                        <span className="num mt-0.5 block text-[11.5px] text-ink-4">
                          {pend === undefined ? '…' : `${pend} ${pend === 1 ? 'pendiente' : 'pendientes'}`} · {p.sends ?? 0} {p.sends === 1 ? 'enviado' : 'enviados'}
                        </span>
                      </span>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Detalle */}
        <section className="thin-scroll min-h-0 overflow-y-auto">
          {!selected ? (
            !loadingList && <EmptyState icon={<Home className="h-4 w-4" />} title="Elegí una propiedad" hint="El CRM te muestra a quién le sirve." />
          ) : (
            <motion.div key={selected.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={BASE}>
              {/* Encabezado de la propiedad */}
              <div className="flex items-start gap-4 border-b border-line px-5 py-4">
                <Thumb p={selected} size="lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="tight truncate text-[17px] font-semibold text-ink">{selected.title}</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-3">
                    {chips(selected)}
                    {selected.price ? <span className="num text-ink-2"> · {money(selected.price, selected.currency)}</span> : null}
                    {selected.operation !== 'venta' && ' · alquiler'}
                  </p>
                  <div className="mt-1.5 flex items-center gap-3 text-[12px]">
                    {selected.link && (
                      <a href={selected.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-brand-700 hover:text-brand-900">
                        Ver aviso <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {selected.address && <span className="truncate text-ink-3">{selected.address}</span>}
                    {selected.source === 'tokko' && <Badge>Tokko</Badge>}
                  </div>
                </div>
                <Popover
                  align="end"
                  className="w-48"
                  trigger={({ open, toggle }) => (
                    <button
                      onClick={toggle}
                      className={cn('flex h-8 w-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-sunken hover:text-ink', open && 'bg-sunken text-ink')}
                      aria-label="Más acciones"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="p-1">
                      <MenuItem icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => (close(), setForm({ open: true, edit: selected }))}>
                        Editar
                      </MenuItem>
                      <MenuItem
                        icon={selected.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                        onClick={() => (close(), void toggleArchive())}
                      >
                        {selected.archived ? 'Reactivar' : 'Archivar'}
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem danger icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => (close(), setConfirmDelete(true))}>
                        Eliminar…
                      </MenuItem>
                    </div>
                  )}
                </Popover>
              </div>

              {/* Composer */}
              <div className="border-b border-line px-5 py-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="micro">Mensaje para los clientes</p>
                  <button
                    onClick={insertName}
                    className="inline-flex h-6 items-center rounded-full bg-blue-50 px-2 text-[11.5px] font-medium text-blue-700 ring-1 ring-inset ring-blue-200 transition-colors hover:bg-blue-100"
                    title="Se reemplaza por el nombre de cada cliente"
                  >
                    + nombre
                  </button>
                </div>
                <AutoTextarea value={message} onChange={(e) => setMessage(e.target.value)} onBlur={saveMessage} minRows={2} maxRows={8} />
                {preview && message.trim() && (
                  <div className="mt-2.5 rounded-md bg-sunken px-3 py-2">
                    <p className="micro mb-0.5">Vista previa · así lo recibe {preview.has_name ? preview.display_name.split(' ')[0] : 'el primer cliente'}</p>
                    <p className="text-[12.5px] leading-relaxed text-ink-2">{applyTemplate(message, preview)}</p>
                  </div>
                )}
              </div>

              {/* Cola */}
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-white/95 px-3 backdrop-blur">
                <Tabs
                  group="queue"
                  value={tab}
                  onChange={setTab}
                  items={[
                    { id: 'pendientes', label: 'Para enviar', count: pending.length },
                    { id: 'enviados', label: 'Ya enviados', count: sent.length },
                  ]}
                />
                {tab === 'pendientes' && (
                  <div className="flex items-center gap-2 py-1.5">
                    <Tooltip content="Para no escribirle dos veces seguidas a la misma persona">
                      <label className="flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[12px] text-ink-2 hover:bg-sunken">
                        <input type="checkbox" checked={hideRecent} onChange={(e) => setHideRecent(e.target.checked)} />
                        Ocultar contactados hace menos de {RECENT_DAYS} días
                        {hiddenRecent > 0 && <span className="num text-ink-4">({hiddenRecent})</span>}
                      </label>
                    </Tooltip>
                    <Button size="sm" variant="wa" disabled={!pending.length} onClick={() => setQueue(pending)} icon={<MessageCircle className="h-3.5 w-3.5" />}>
                      Enviar uno por uno
                    </Button>
                  </div>
                )}
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={tab + (loadingMatches ? 'l' : '')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={BASE}>
                  {loadingMatches ? (
                    <div className="divide-y divide-line">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="flex items-center gap-4 px-5 py-3">
                          <div className="flex-1 space-y-1.5">
                            <div className="skeleton h-3 w-40" />
                            <div className="skeleton h-2.5 w-56" />
                          </div>
                          <div className="skeleton h-7 w-20" />
                        </div>
                      ))}
                    </div>
                  ) : shown.length === 0 ? (
                    <EmptyState
                      icon={<MessageCircle className="h-4 w-4" />}
                      title={tab === 'enviados' ? 'Todavía no se la mandaste a nadie' : matches.length === 0 ? 'Nadie coincide todavía' : 'No quedan pendientes'}
                      hint={
                        tab === 'enviados'
                          ? undefined
                          : matches.length === 0
                            ? 'Los clientes aparecen cuando sus etiquetas coinciden (2 AMB, 3 AMB, PH…).'
                            : hiddenRecent
                              ? `Hay ${hiddenRecent} contactados hace poco: destildá el filtro para verlos.`
                              : undefined
                      }
                    />
                  ) : (
                    <ul className="divide-y divide-line">
                      {shown.map((r, i) => (
                        <motion.li
                          key={r.id}
                          initial={i < 12 ? { opacity: 0, y: 3 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ ...BASE, delay: i < 12 ? i * 0.022 : 0 }}
                          className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-5 py-2.5 transition-colors hover:bg-[#fafbfc] md:grid-cols-[minmax(180px,1.2fr)_140px_minmax(0,1.4fr)_auto]"
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-2 text-[13.5px]">
                              <Name r={r} />
                              {r.budget_tight && <Badge tone="warn">presupuesto justo</Badge>}
                            </p>
                            <p className="num font-mono text-[11.5px] text-ink-3">{formatPhone(r.phone)}</p>
                          </div>
                          <span className={cn('hidden h-6 w-fit items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-[12px] font-medium md:inline-flex', STAGE_PILL[r.stage])}>
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[r.stage] }} />
                            {STAGE_LABEL[r.stage]}
                          </span>
                          <div className="hidden min-w-0 items-center gap-1 md:flex">
                            {r.labels.slice(0, 3).map((l) => (
                              <span key={l.id} className="inline-flex h-[22px] min-w-0 items-center rounded-md border px-1.5 text-[11.5px] font-medium" style={tint(labelColor(l.color, l.name))}>
                                <span className="truncate">{l.name}</span>
                              </span>
                            ))}
                            {r.labels.length === 0 && <span className="truncate text-[12px] text-ink-3">{searchSummary(r) || '—'}</span>}
                          </div>
                          <div className="flex items-center justify-end gap-3">
                            <span className="num hidden w-[120px] text-right text-[11.5px] text-ink-3 sm:block">
                              {r.sent_at ? `Enviado ${relativeDay(r.sent_at)}` : r.last_contacted_at ? `Contactado ${relativeDay(r.last_contacted_at)}` : 'Sin contactar'}
                            </span>
                            <button
                              onClick={() => send(r)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-200/90 bg-emerald-50 px-2.5 text-[12.5px] font-semibold text-emerald-700 transition-[background-color,color,border-color,box-shadow,transform] duration-150 hover:border-emerald-600 hover:bg-emerald-600 hover:text-white hover:shadow-[var(--shadow-wa)] active:scale-[0.98] group-hover:border-emerald-600 group-hover:bg-emerald-600 group-hover:text-white"
                            >
                              <MessageCircle className="h-3.5 w-3.5" /> {r.sent_at ? 'Reenviar' : 'Enviar'}
                            </button>
                          </div>
                        </motion.li>
                      ))}
                    </ul>
                  )}
                </motion.div>
              </AnimatePresence>
            </motion.div>
          )}
        </section>
      </div>

      {form.open && (
        <PropertyForm
          initial={form.edit}
          onClose={() => setForm({ open: false, edit: null })}
          onSaved={(p) => {
            const wasEdit = Boolean(form.edit);
            setForm({ open: false, edit: null });
            setArchived(false);
            setSelectedId(p.id);
            setProps((prev) => [{ ...p, sends: prev.find((x) => x.id === p.id)?.sends ?? 0 }, ...prev.filter((x) => x.id !== p.id)]);
            toast(wasEdit ? 'Propiedad actualizada' : 'Propiedad cargada');
            if (wasEdit) {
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

      {confirmDelete && selected && (
        <Modal
          title="¿Eliminar esta propiedad?"
          description={`${selected.title}. También se borra el registro de a quién se la mandaste. Si solo ya no está disponible, mejor archivala.`}
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </Button>
              <Button variant="secondary" onClick={() => (setConfirmDelete(false), void toggleArchive())}>
                Archivar
              </Button>
              <Button variant="danger" onClick={remove}>
                Eliminar
              </Button>
            </>
          }
        >
          <span />
        </Modal>
      )}

      {queue && selected && <SendQueue property={selected} rows={queue} message={message} onSend={send} onClose={() => setQueue(null)} />}
    </AppShell>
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
    <Modal title={`Enviar · ${property.title}`} description="Se abre WhatsApp con el mensaje armado; lo enviás vos." onClose={onClose}>
      <div className="mb-4">
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-ink-3">
          <span className="num">
            {Math.min(i + 1, rows.length)} de {rows.length}
          </span>
          <span className="num">Enviados en esta tanda: {sentCount}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-sunken">
          <motion.div className="h-full rounded-full bg-wa" animate={{ width: `${(Math.min(i, rows.length) / rows.length) * 100}%` }} transition={BASE} />
        </div>
      </div>

      <AnimatePresence mode="wait">
        {done ? (
          <motion.div key="done" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="py-6 text-center">
            <p className="text-[14px] font-medium text-ink">Listo</p>
            <p className="num mt-1 text-[13px] text-ink-3">
              Enviaste {sentCount} de {rows.length}.
            </p>
            <Button variant="primary" className="mt-4" onClick={onClose}>
              Cerrar
            </Button>
          </motion.div>
        ) : (
          <motion.div key={r.id} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }} className="space-y-3">
            <div className="rounded-lg px-3 py-2.5 ring-1 ring-inset ring-line">
              <p className="text-[14px]">
                <Name r={r} />
              </p>
              <p className="num mt-0.5 font-mono text-[12px] text-ink-3">
                {formatPhone(r.phone)} · {r.last_contacted_at ? `contactado ${relativeDay(r.last_contacted_at)}` : 'sin contactar'}
              </p>
            </div>
            <div className="whitespace-pre-wrap rounded-lg bg-sunken px-3 py-2.5 text-[13px] leading-relaxed text-ink-2">{applyTemplate(message, r)}</div>
            {sentCount >= BATCH_WARN && (
              <p className="rounded-md bg-warn-soft px-3 py-2 text-[12.5px] text-warn">
                Ya van {sentCount} en esta tanda. Conviene pausar, contestar a los que respondieron y seguir más tarde.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                variant="wa"
                className="flex-1"
                icon={<MessageCircle className="h-4 w-4" />}
                onClick={() => {
                  onSend(r);
                  setSentCount((n) => n + 1);
                  next();
                }}
              >
                Abrir WhatsApp y seguir
              </Button>
              <Button variant="secondary" onClick={next}>
                Saltar
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}
