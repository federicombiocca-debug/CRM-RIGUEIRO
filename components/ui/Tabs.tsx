'use client';

import { motion } from 'framer-motion';
import { SPRING } from './motion';
import { cn } from './cn';

export type TabTone = 'rose' | 'amber' | 'blue' | 'orange' | 'plain';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number | null;
  tone?: TabTone;
}

const TONE: Record<TabTone, string> = {
  rose: 'bg-rose-100 text-rose-700',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-blue-100 text-blue-700',
  orange: 'bg-orange-100 text-orange-700',
  plain: 'bg-slate-200/70 text-slate-600',
};

/** Pestañas con subrayado que se desliza (layoutId) */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  group,
  className,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  group: string;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn('no-scrollbar flex items-end gap-0.5 overflow-x-auto overflow-y-hidden', className)}>
      {items.map((t) => {
        const on = t.id === value;
        const n = t.count;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-[13px] transition-colors duration-150',
              on ? 'font-medium text-accent-ink' : 'text-slate-500 hover:text-slate-900',
            )}
          >
            {t.label}
            {n !== null && n !== undefined && (
              <span className={cn('num rounded-full px-1.5 text-[11px] font-medium leading-[18px]', n > 0 ? TONE[t.tone ?? 'plain'] : 'bg-slate-100 text-slate-400')}>
                {n.toLocaleString('es-AR')}
              </span>
            )}
            {on && <motion.span layoutId={`tab-${group}`} transition={SPRING} className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

/** Control segmentado con fondo que se desliza */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  group,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  group: string;
}) {
  return (
    <div className="no-scrollbar inline-flex h-8 items-center overflow-x-auto rounded-lg border border-line-strong bg-white p-0.5 shadow-[var(--shadow-xs)]">
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button
            key={it.id}
            onClick={() => onChange(it.id)}
            className={cn('relative h-[26px] whitespace-nowrap rounded-md px-2.5 text-[12.5px] transition-colors', on ? 'text-white' : 'text-slate-600 hover:text-slate-900')}
          >
            {on && <motion.span layoutId={`seg-${group}`} transition={SPRING} className="absolute inset-0 rounded-md bg-accent shadow-[var(--shadow-cta)]" />}
            <span className={cn('relative', on && 'font-medium')}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
