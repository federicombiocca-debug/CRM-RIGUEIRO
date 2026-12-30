'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Search, Tag, UserX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Popover from './ui/Popover';
import { FAST } from './ui/motion';
import { cn } from './ui/cn';
import { labelColor } from '@/lib/format';
import { STAGES, STAGE_COLOR, STAGE_LABEL, type Label, type Stage } from '@/lib/types';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  stages: Stage[];
  onToggleStage: (s: Stage) => void;
  onClearStages: () => void;
  unnamed: boolean;
  onUnnamed: (v: boolean) => void;
  labels: Label[];
  selectedLabelIds: string[];
  onToggleLabel: (id: string) => void;
  onClearLabels: () => void;
}

function FilterButton({ open, active, count, children, onClick }: { open: boolean; active: boolean; count?: number; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] ring-1 ring-inset transition-[background-color,box-shadow,color] duration-150 active:scale-[0.985]',
        active ? 'bg-brand-50 text-brand-900 ring-brand-200' : 'bg-white text-ink-2 ring-line-strong hover:bg-sunken hover:text-ink',
        open && 'ring-2 ring-brand-400',
      )}
    >
      {children}
      {count ? <span className="num rounded bg-brand-900 px-1 text-[10.5px] font-medium leading-4 text-white">{count}</span> : null}
      <ChevronDown className={cn('h-3.5 w-3.5 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
    </button>
  );
}

function CheckRow({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2.5 rounded-[5px] px-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-sunken hover:text-ink"
    >
      <span
        className={cn(
          'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] ring-1 ring-inset transition-colors',
          on ? 'bg-brand-900 ring-brand-900' : 'bg-white ring-line-strong',
        )}
      >
        {on && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
      </span>
      {children}
    </button>
  );
}

export default function Filters(p: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [labelQuery, setLabelQuery] = useState('');
  const anyFilter = p.stages.length > 0 || p.selectedLabelIds.length > 0 || p.unnamed || p.query.trim() !== '';

  // "/" enfoca el buscador (si no se está escribiendo en otro campo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filteredLabels = useMemo(() => {
    const q = labelQuery.trim().toLowerCase();
    return q ? p.labels.filter((l) => l.name.toLowerCase().includes(q)) : p.labels;
  }, [p.labels, labelQuery]);

  const clearAll = () => {
    p.onClearStages();
    p.onClearLabels();
    p.onUnnamed(false);
    p.onQuery('');
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1 sm:max-w-[340px]">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4" />
        <input
          ref={input}
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (p.onQuery(''), (e.target as HTMLInputElement).blur())}
          placeholder="Buscar nombre, teléfono o nota"
          className="h-8 w-full rounded-md bg-white pl-8 pr-8 text-[13px] text-ink outline-none ring-1 ring-inset ring-line-strong transition-shadow placeholder:text-ink-4 hover:ring-[rgb(15_23_42/0.22)] focus:ring-2 focus:ring-brand-400"
        />
        {p.query ? (
          <button
            onClick={() => p.onQuery('')}
            className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-ink-4 hover:bg-sunken hover:text-ink"
            aria-label="Borrar búsqueda"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded bg-sunken px-1.5 font-mono text-[10.5px] text-ink-3 ring-1 ring-inset ring-line">/</kbd>
        )}
      </div>

      <Popover
        className="w-56"
        trigger={({ open, toggle }) => (
          <FilterButton open={open} active={p.stages.length > 0} count={p.stages.length} onClick={toggle}>
            Etapa
          </FilterButton>
        )}
      >
        <div className="p-1">
          {STAGES.map((s) => (
            <CheckRow key={s} on={p.stages.includes(s)} onClick={() => p.onToggleStage(s)}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[s] }} />
              <span className="flex-1">{STAGE_LABEL[s]}</span>
            </CheckRow>
          ))}
          {p.stages.length > 0 && (
            <>
              <div className="my-1 h-px bg-line" />
              <button onClick={p.onClearStages} className="h-7 w-full rounded-[5px] px-2 text-left text-[12.5px] text-ink-3 hover:bg-sunken hover:text-ink">
                Quitar selección
              </button>
            </>
          )}
        </div>
      </Popover>

      <Popover
        className="w-64"
        trigger={({ open, toggle }) => (
          <FilterButton open={open} active={p.selectedLabelIds.length > 0} count={p.selectedLabelIds.length} onClick={toggle}>
            <Tag className="h-3.5 w-3.5 text-ink-3" /> Etiquetas
          </FilterButton>
        )}
      >
        <div className="border-b border-line p-1.5">
          <input
            autoFocus
            value={labelQuery}
            onChange={(e) => setLabelQuery(e.target.value)}
            placeholder="Buscar etiqueta…"
            className="h-7 w-full rounded-[5px] bg-sunken px-2 text-[12.5px] outline-none placeholder:text-ink-4"
          />
        </div>
        <div className="thin-scroll max-h-72 overflow-y-auto p-1">
          {filteredLabels.length === 0 && <p className="px-2 py-3 text-[12.5px] text-ink-3">Sin etiquetas.</p>}
          {filteredLabels.map((l) => (
            <CheckRow key={l.id} on={p.selectedLabelIds.includes(l.id)} onClick={() => p.onToggleLabel(l.id)}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: labelColor(l.color, l.name) }} />
              <span className="flex-1 truncate">{l.name}</span>
            </CheckRow>
          ))}
        </div>
        {p.selectedLabelIds.length > 1 && (
          <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-3">Muestra contactos que tengan todas las elegidas.</p>
        )}
      </Popover>

      <button
        type="button"
        onClick={() => p.onUnnamed(!p.unnamed)}
        aria-pressed={p.unnamed}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] ring-1 ring-inset transition-[background-color,color] duration-150 active:scale-[0.985]',
          p.unnamed ? 'bg-brand-50 text-brand-900 ring-brand-200' : 'bg-white text-ink-2 ring-line-strong hover:bg-sunken hover:text-ink',
        )}
        title="Contactos a los que todavía no les pusiste nombre"
      >
        <UserX className="h-3.5 w-3.5" /> Sin nombre
      </button>

      <AnimatePresence>
        {anyFilter && (
          <motion.button
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            transition={FAST}
            onClick={clearAll}
            className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12.5px] text-ink-3 transition-colors hover:bg-sunken hover:text-ink"
          >
            <X className="h-3.5 w-3.5" /> Limpiar filtros
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
