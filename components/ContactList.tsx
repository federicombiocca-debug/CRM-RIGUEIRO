'use client';

import { motion } from 'framer-motion';
import { CalendarClock, Check, Copy, MessageCircle, UserRound, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import EmptyState from './ui/EmptyState';
import Tooltip from './ui/Tooltip';
import { BASE } from './ui/motion';
import { cn } from './ui/cn';
import { useToast } from './ui/Toast';
import { formatPhone } from '@/lib/phone';
import { labelColor, nextActionInfo, relativeDay } from '@/lib/format';
import { avatarColors, initials, niceName, tint } from '@/lib/visual';
import { STAGE_COLOR, STAGE_LABEL, STAGE_PILL, type ContactRow } from '@/lib/types';

interface Props {
  rows: ContactRow[];
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onOpen: (id: string) => void;
  onWrite: (row: ContactRow) => void;
  selectedId: string | null;
  /** cambia cuando cambia el filtro o la pestaña: reinicia la animación de entrada */
  animKey: string;
  onClearFilters?: () => void;
}

const GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(220px,1.5fr)_136px_minmax(150px,1.1fr)_minmax(160px,1.2fr)_116px_112px] items-center gap-x-4';

/** Nombre a mostrar: el guardado en el CRM, si no el de WhatsApp; vacío si no hay ninguno */
function shownName(r: ContactRow): string {
  if (r.has_name) return niceName(r.display_name);
  if (r.push_name) return niceName(r.push_name);
  return '';
}

export function Avatar({ name, seed, size = 30 }: { name: string; seed: string; size?: number }) {
  if (!name) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 bg-slate-50 text-slate-400"
        style={{ width: size, height: size }}
        aria-hidden
      >
        <UserRound className="h-3.5 w-3.5" />
      </span>
    );
  }
  const c = avatarColors(seed);
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tracking-wide"
      style={{ width: size, height: size, backgroundColor: c.bg, color: c.fg }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export default function ContactList({ rows, loading, hasMore, onLoadMore, onOpen, onWrite, selectedId, animKey, onClearFilters }: Props) {
  const sentinel = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loading) onLoadMore();
      },
      { rootMargin: '400px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, onLoadMore]);

  function copy(e: React.MouseEvent, r: ContactRow) {
    e.stopPropagation();
    void navigator.clipboard?.writeText(`+${r.phone}`);
    setCopied(r.id);
    toast('Teléfono copiado');
    setTimeout(() => setCopied((c) => (c === r.id ? null : c)), 1400);
  }

  return (
    <div className="card overflow-clip rounded-xl">
      {/* Encabezado de columnas */}
      <div className={cn(GRID, 'sticky top-[52px] z-10 hidden h-10 border-b border-line-strong bg-[#f4f7fa] px-4 md:grid')}>
        <span className="micro !text-slate-500">Cliente</span>
        <span className="micro !text-slate-500">Etapa</span>
        <span className="micro !text-slate-500">Búsqueda / etiquetas</span>
        <span className="micro !text-slate-500">Seguimiento</span>
        <span className="micro !text-slate-500">Último contacto</span>
        <span className="micro !text-slate-500 text-right">Acción</span>
      </div>

      {loading && rows.length === 0 ? (
        <div className="divide-y divide-line">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className={cn(GRID, 'h-[56px] px-4')}>
              <div className="flex items-center gap-3">
                <div className="skeleton h-[30px] w-[30px] rounded-full" />
                <div className="space-y-1.5">
                  <div className="skeleton h-3 w-36" />
                  <div className="skeleton h-2.5 w-24" />
                </div>
              </div>
              <div className="skeleton hidden h-5 w-20 rounded-full md:block" />
              <div className="skeleton hidden h-5 w-28 md:block" />
              <div className="skeleton hidden h-5 w-32 md:block" />
              <div className="skeleton hidden h-3 w-16 md:block" />
              <div className="skeleton ml-auto h-7 w-20" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Users className="h-4 w-4" />}
          title="No hay contactos con estos filtros"
          hint="Probá con otra pestaña o quitá algún filtro."
          action={
            onClearFilters && (
              <button
                onClick={onClearFilters}
                className="h-8 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-[var(--shadow-xs)] hover:border-slate-400 hover:bg-slate-50"
              >
                Limpiar filtros
              </button>
            )
          }
        />
      ) : (
        <ul key={animKey} className="divide-y divide-line">
          {rows.map((r, i) => {
            const next = nextActionInfo(r.next_action_at);
            const selected = selectedId === r.id;
            const shown = r.labels.slice(0, 2);
            const rest = r.labels.slice(2);
            const contactedToday = relativeDay(r.last_contacted_at) === 'hoy';
            const name = shownName(r);
            return (
              <motion.li
                key={r.id}
                initial={i < 14 ? { opacity: 0, y: 3 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...BASE, delay: i < 14 ? i * 0.022 : 0 }}
                onClick={() => onOpen(r.id)}
                className={cn(
                  GRID,
                  'group relative min-h-[56px] cursor-pointer border-l-2 py-2 pl-[14px] pr-4 transition-[background-color,border-color] duration-150',
                  selected ? 'border-l-accent bg-blue-50/70' : 'border-l-transparent hover:border-l-blue-600 hover:bg-blue-50/55',
                )}
              >
                {/* Cliente */}
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={name} seed={r.id} />
                  <div className="min-w-0">
                    <p className="flex min-w-0 items-center gap-1.5">
                      {name ? (
                        <span className="truncate text-[13.5px] font-semibold text-slate-900">{name}</span>
                      ) : (
                        <span className="truncate text-[13.5px] italic text-slate-400">Sin nombre</span>
                      )}
                      {!r.has_name && name && (
                        <Tooltip content="El nombre viene de WhatsApp: todavía no lo guardaste en el CRM">
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-px text-[10.5px] font-medium text-slate-500">No agendado</span>
                        </Tooltip>
                      )}
                    </p>
                    <span className="group/ph -ml-1 mt-px inline-flex h-5 items-center gap-1 rounded px-1 font-mono text-[11.5px] text-slate-500 num">
                      {formatPhone(r.phone)}
                      <button
                        onClick={(e) => copy(e, r)}
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded transition-[opacity,background-color] hover:bg-white',
                          copied === r.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                        )}
                        title="Copiar teléfono"
                        aria-label="Copiar teléfono"
                      >
                        {copied === r.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400 hover:text-slate-700" />}
                      </button>
                    </span>
                    {/* En móvil: etapa y seguimiento debajo */}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 md:hidden">
                      <span className={cn('inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-[11px] font-medium', STAGE_PILL[r.stage])}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[r.stage] }} />
                        {STAGE_LABEL[r.stage]}
                      </span>
                      {next && (
                        <span
                          className={cn(
                            'num inline-flex h-5 items-center rounded-full px-1.5 text-[11px] font-medium',
                            next.overdue ? 'bg-rose-50 text-rose-700' : next.today ? 'bg-amber-50 text-amber-800' : 'bg-sky-50 text-sky-700',
                          )}
                        >
                          {next.text}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Etapa */}
                <div className="hidden md:block">
                  <span className={cn('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-[12px] font-medium', STAGE_PILL[r.stage])}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[r.stage] }} />
                    {STAGE_LABEL[r.stage]}
                  </span>
                </div>

                {/* Etiquetas */}
                <div className="hidden min-w-0 items-center gap-1 md:flex">
                  {shown.length === 0 && <span className="text-[12px] text-slate-300">—</span>}
                  {shown.map((l) => {
                    const c = labelColor(l.color, l.name);
                    return (
                      <span key={l.id} className="inline-flex h-[22px] min-w-0 items-center rounded-md border px-1.5 text-[11.5px] font-medium" style={tint(c)}>
                        <span className="truncate">{l.name}</span>
                      </span>
                    );
                  })}
                  {rest.length > 0 && (
                    <Tooltip content={rest.map((l) => l.name).join(' · ')}>
                      <span className="num inline-flex h-[22px] items-center rounded-md border border-slate-200 bg-white px-1.5 text-[11.5px] font-medium text-slate-500">
                        +{rest.length}
                      </span>
                    </Tooltip>
                  )}
                </div>

                {/* Seguimiento */}
                <div className="hidden min-w-0 md:block">
                  {next ? (
                    <div className="min-w-0">
                      <span
                        className={cn(
                          'num inline-flex h-[22px] max-w-full items-center gap-1 rounded-md px-1.5 text-[12px] font-medium',
                          next.overdue ? 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/80' : next.today ? 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200' : 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/80',
                        )}
                      >
                        <CalendarClock className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {next.overdue ? 'Vencido · ' : ''}
                          {next.text}
                        </span>
                      </span>
                      {r.next_action_note && <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{r.next_action_note}</p>}
                    </div>
                  ) : (
                    <span className="text-[12px] text-slate-400">Sin agendar</span>
                  )}
                </div>

                {/* Último contacto */}
                <div className="hidden md:block">
                  {contactedToday ? (
                    <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Hoy
                    </span>
                  ) : r.last_contacted_at ? (
                    <span className="num text-[12.5px] text-slate-600">{relativeDay(r.last_contacted_at).replace(/^./, (c) => c.toUpperCase())}</span>
                  ) : (
                    <span className="text-[12.5px] text-slate-400">Nunca</span>
                  )}
                </div>

                {/* Acción */}
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(r.id);
                    }}
                    className="hidden h-7 w-7 items-center justify-center rounded-md text-slate-400 opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-white hover:text-slate-700 group-hover:opacity-100 lg:flex"
                    title="Agendar seguimiento"
                    aria-label="Agendar seguimiento"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onWrite(r);
                    }}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-200/90 bg-emerald-50 px-2.5 text-[12.5px] font-semibold text-emerald-700 transition-[background-color,color,border-color,box-shadow,transform] duration-150 hover:border-emerald-600 hover:bg-emerald-600 hover:text-white hover:shadow-[var(--shadow-wa)] active:scale-[0.98] group-hover:border-emerald-600 group-hover:bg-emerald-600 group-hover:text-white group-hover:shadow-[var(--shadow-wa)]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    Escribir
                  </button>
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}

      <div ref={sentinel} />
      {loading && rows.length > 0 && (
        <div className="flex h-11 items-center justify-center gap-2 border-t border-line text-[12.5px] text-slate-500">
          <span className="h-3 w-3 rounded-full border-2 border-slate-300 border-t-transparent spin" /> Cargando más…
        </div>
      )}
    </div>
  );
}
