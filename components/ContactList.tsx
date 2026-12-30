'use client';

import { useEffect, useRef } from 'react';
import { Loader2, MessageCircle, UserRound } from 'lucide-react';
import LabelChip from './LabelChip';
import { formatPhone } from '@/lib/phone';
import { nextActionInfo, relativeDay } from '@/lib/format';
import { STAGE_LABEL, STAGE_STYLE, type ContactRow } from '@/lib/types';

interface Props {
  rows: ContactRow[];
  loading: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  onOpen: (id: string) => void;
  onWrite: (row: ContactRow) => void;
  selectedId: string | null;
}

export default function ContactList({ rows, loading, hasMore, onLoadMore, onOpen, onWrite, selectedId }: Props) {
  const sentinel = useRef<HTMLDivElement>(null);

  // Carga la página siguiente al llegar al final de la lista
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !loading) onLoadMore();
    }, { rootMargin: '400px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, onLoadMore]);

  if (!loading && rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
        No hay contactos con estos filtros.
      </div>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <ul className="divide-y divide-slate-100">
        {rows.map((r) => {
          const contactedToday = relativeDay(r.last_contacted_at) === 'hoy';
          const next = nextActionInfo(r.next_action_at);
          return (
            <li
              key={r.id}
              onClick={() => onOpen(r.id)}
              className={`flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-slate-50 ${selectedId === r.id ? 'bg-slate-50' : ''}`}
            >
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 sm:flex">
                <UserRound className="h-4 w-4" />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`truncate font-medium ${r.has_name ? '' : 'text-slate-500'}`}>
                    {r.has_name ? r.display_name : r.push_name || 'Sin nombre'}
                  </span>
                  {!r.has_name && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200">
                      sin agendar
                    </span>
                  )}
                  <span className="text-xs text-slate-500">{formatPhone(r.phone)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ring-1 ring-inset ${STAGE_STYLE[r.stage] ?? STAGE_STYLE.nuevo}`}>
                    {STAGE_LABEL[r.stage] ?? r.stage}
                  </span>
                </div>

                {next && (
                  <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                    {(
                      <span className={`tabular-nums ${next.overdue ? 'font-medium text-red-700' : next.today ? 'font-medium text-amber-700' : 'text-slate-600'}`}>
                        {next.overdue ? 'Vencida: ' : 'Próx.: '}
                        {next.text}
                        {r.next_action_note ? ` · ${r.next_action_note}` : ''}
                      </span>
                    )}
                  </p>
                )}

                {r.labels.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {r.labels.slice(0, 4).map((l) => (
                      <LabelChip key={l.id} label={l} small />
                    ))}
                    {r.labels.length > 4 && <span className="text-[11px] text-slate-400">+{r.labels.length - 4}</span>}
                  </div>
                )}

                {r.last_message_preview && (
                  <p className="mt-1 truncate text-xs text-slate-500">{r.last_message_preview}</p>
                )}
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onWrite(r);
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-green-100 px-3 py-1.5 text-sm font-medium text-green-800 ring-1 ring-inset ring-green-200 hover:bg-green-200"
                >
                  <MessageCircle className="h-4 w-4" />
                  Escribir
                </button>
                <span className={`text-[11px] ${contactedToday ? 'font-medium text-green-700' : 'text-slate-400'}`}>
                  {r.last_contacted_at ? `Contactado ${relativeDay(r.last_contacted_at)}` : 'Sin contactar'}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <div ref={sentinel} />
      {loading && (
        <div className="flex items-center justify-center gap-2 py-4 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando...
        </div>
      )}
      {!loading && hasMore && (
        <button onClick={onLoadMore} className="w-full py-3 text-sm text-slate-600 hover:bg-slate-50">
          Cargar más
        </button>
      )}
    </section>
  );
}
