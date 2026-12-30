'use client';

import { motion } from 'framer-motion';
import { CalendarClock, Check, Copy, MessageCircle, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import EmptyState from './ui/EmptyState';
import Tooltip from './ui/Tooltip';
import { BASE } from './ui/motion';
import { cn } from './ui/cn';
import { useToast } from './ui/Toast';
import { formatPhone } from '@/lib/phone';
import { labelColor, nextActionInfo, relativeDay } from '@/lib/format';
import { STAGE_COLOR, STAGE_LABEL, type ContactRow } from '@/lib/types';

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
  'grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(200px,1.5fr)_128px_minmax(140px,1.1fr)_minmax(150px,1.2fr)_112px_104px] items-center gap-x-4';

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
    <div className="overflow-clip rounded-lg bg-white ring-1 ring-line">
      {/* Encabezado de columnas */}
      <div className={cn(GRID, 'sticky top-[52px] z-10 hidden h-9 border-b border-line bg-white/95 px-4 backdrop-blur md:grid')}>
        <span className="micro">Cliente</span>
        <span className="micro">Etapa</span>
        <span className="micro">Búsqueda / etiquetas</span>
        <span className="micro">Seguimiento</span>
        <span className="micro">Último contacto</span>
        <span className="micro text-right">Acción</span>
      </div>

      {loading && rows.length === 0 ? (
        <div className="divide-y divide-line">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className={cn(GRID, 'h-[52px] px-4')}>
              <div className="space-y-1.5">
                <div className="skeleton h-3 w-36" />
                <div className="skeleton h-2.5 w-24" />
              </div>
              <div className="skeleton hidden h-3 w-20 md:block" />
              <div className="skeleton hidden h-3 w-28 md:block" />
              <div className="skeleton hidden h-3 w-32 md:block" />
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
              <button onClick={onClearFilters} className="h-8 rounded-md px-3 text-[13px] font-medium text-brand-900 ring-1 ring-inset ring-line-strong hover:bg-sunken">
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
            return (
              <motion.li
                key={r.id}
                initial={i < 14 ? { opacity: 0, y: 3 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...BASE, delay: i < 14 ? i * 0.022 : 0 }}
                onClick={() => onOpen(r.id)}
                className={cn(
                  GRID,
                  'group relative min-h-[52px] cursor-pointer px-4 py-2 transition-colors duration-100',
                  selected ? 'bg-brand-50/70' : 'hover:bg-[#fafbfc]',
                )}
              >
                {selected && <span className="absolute inset-y-0 left-0 w-[2px] bg-brand-900" aria-hidden />}

                {/* Cliente */}
                <div className="min-w-0">
                  <p className={cn('truncate text-[13.5px]', r.has_name ? 'font-medium text-ink' : 'italic text-ink-3')}>
                    {r.has_name ? r.display_name : r.push_name ? `${r.push_name}` : 'Sin nombre'}
                    {!r.has_name && r.push_name && <span className="ml-1.5 not-italic text-[11.5px] text-ink-4">· sin nombre</span>}
                  </p>
                  <button
                    onClick={(e) => copy(e, r)}
                    className="group/ph -ml-1 mt-px inline-flex h-5 items-center gap-1 rounded px-1 font-mono text-[11.5px] text-ink-3 transition-colors hover:bg-sunken hover:text-ink num"
                    title="Copiar teléfono"
                  >
                    {formatPhone(r.phone)}
                    {copied === r.id ? (
                      <Check className="h-3 w-3 text-ok" />
                    ) : (
                      <Copy className="h-3 w-3 opacity-0 transition-opacity group-hover/ph:opacity-100" />
                    )}
                  </button>
                  {/* En móvil: etapa y seguimiento debajo del nombre */}
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] md:hidden">
                    <span className="inline-flex items-center gap-1.5 text-ink-2">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[r.stage] }} />
                      {STAGE_LABEL[r.stage]}
                    </span>
                    {next && <span className={cn('num', next.overdue ? 'text-bad' : next.today ? 'text-warn' : 'text-ink-3')}>{next.text}</span>}
                  </div>
                </div>

                {/* Etapa */}
                <div className="hidden md:block">
                  <span className="inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-[12px] text-ink-2 ring-1 ring-inset ring-line">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[r.stage] }} />
                    {STAGE_LABEL[r.stage]}
                  </span>
                </div>

                {/* Etiquetas */}
                <div className="hidden min-w-0 items-center gap-1 md:flex">
                  {shown.length === 0 && <span className="text-[12px] text-ink-4">—</span>}
                  {shown.map((l) => (
                    <span key={l.id} className="inline-flex h-5 min-w-0 items-center gap-1 rounded bg-sunken px-1.5 text-[11.5px] text-ink-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: labelColor(l.color, l.name) }} />
                      <span className="truncate">{l.name}</span>
                    </span>
                  ))}
                  {rest.length > 0 && (
                    <Tooltip content={rest.map((l) => l.name).join(' · ')}>
                      <span className="num inline-flex h-5 items-center rounded px-1 text-[11.5px] text-ink-3 ring-1 ring-inset ring-line">+{rest.length}</span>
                    </Tooltip>
                  )}
                </div>

                {/* Seguimiento */}
                <div className="hidden min-w-0 md:block">
                  {next ? (
                    <div className="min-w-0">
                      <p className={cn('num flex items-center gap-1.5 text-[12.5px]', next.overdue ? 'font-medium text-bad' : next.today ? 'font-medium text-warn' : 'text-ink-2')}>
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        {next.overdue ? 'Vencido · ' : ''}
                        {next.text}
                      </p>
                      {r.next_action_note && <p className="truncate pl-5 text-[11.5px] text-ink-3">{r.next_action_note}</p>}
                    </div>
                  ) : (
                    <span className="text-[12px] text-ink-4">Sin agendar</span>
                  )}
                </div>

                {/* Último contacto */}
                <div className="hidden md:block">
                  <span className={cn('num text-[12.5px]', contactedToday ? 'font-medium text-ink' : r.last_contacted_at ? 'text-ink-2' : 'text-ink-4')}>
                    {r.last_contacted_at ? relativeDay(r.last_contacted_at).replace(/^./, (c) => c.toUpperCase()) : 'Nunca'}
                  </span>
                </div>

                {/* Acción */}
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(r.id);
                    }}
                    className="hidden h-7 w-7 items-center justify-center rounded-md text-ink-3 opacity-0 transition-[opacity,background-color] duration-150 hover:bg-sunken hover:text-ink group-hover:opacity-100 lg:flex"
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
                    className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white px-2.5 text-[12.5px] font-medium text-ink-2 ring-1 ring-inset ring-line-strong transition-[background-color,color,box-shadow,transform] duration-150 hover:bg-brand-900 hover:text-white hover:ring-brand-900 active:scale-[0.985] group-hover:text-brand-900 group-hover:ring-brand-300"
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
        <div className="flex h-11 items-center justify-center gap-2 border-t border-line text-[12.5px] text-ink-3">
          <span className="h-3 w-3 rounded-full border-2 border-ink-4 border-t-transparent spin" /> Cargando más…
        </div>
      )}
    </div>
  );
}
