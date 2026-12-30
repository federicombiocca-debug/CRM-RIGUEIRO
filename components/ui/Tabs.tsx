'use client';

import { motion } from 'framer-motion';
import { SPRING } from './motion';
import { cn } from './cn';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number | null;
  tone?: 'bad' | 'warn' | 'plain';
}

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
    <div role="tablist" className={cn('flex items-end gap-0.5 overflow-x-auto', className)}>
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
              on ? 'text-ink' : 'text-ink-3 hover:text-ink',
            )}
          >
            <span className={on ? 'font-medium' : ''}>{t.label}</span>
            {n !== null && n !== undefined && (
              <span
                className={cn(
                  'num rounded px-1 text-[11px] leading-[18px]',
                  t.tone === 'bad' && n > 0 ? 'bg-bad-soft text-bad' : t.tone === 'warn' && n > 0 ? 'bg-warn-soft text-warn' : 'bg-sunken text-ink-3',
                )}
              >
                {n.toLocaleString('es-AR')}
              </span>
            )}
            {on && <motion.span layoutId={`tab-${group}`} transition={SPRING} className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-brand-900" />}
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
    <div className="inline-flex h-8 items-center rounded-md bg-sunken p-0.5 ring-1 ring-inset ring-line">
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button
            key={it.id}
            onClick={() => onChange(it.id)}
            className={cn('relative h-7 whitespace-nowrap rounded-[5px] px-2.5 text-[12.5px] transition-colors', on ? 'text-ink' : 'text-ink-3 hover:text-ink')}
          >
            {on && (
              <motion.span
                layoutId={`seg-${group}`}
                transition={SPRING}
                className="absolute inset-0 rounded-[5px] bg-white shadow-[0_1px_2px_rgb(15_23_42/0.08),0_0_0_1px_rgb(15_23_42/0.06)]"
              />
            )}
            <span className={cn('relative', on && 'font-medium')}>{it.label}</span>
          </button>
        );
      })}
    </div>
  );
}
