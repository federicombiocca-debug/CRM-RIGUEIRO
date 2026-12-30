'use client';

import { Check, ChevronDown } from 'lucide-react';
import Popover from './Popover';
import { cn } from './cn';

/** Select propio (reemplaza al nativo) */
export default function Select<T extends string | number>({
  value,
  options,
  onChange,
  className,
  align = 'start',
  size = 'md',
  placeholder = 'Elegir',
}: {
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
  align?: 'start' | 'end';
  size?: 'sm' | 'md';
  placeholder?: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <Popover
      align={align}
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          className={cn(
            'inline-flex w-full items-center justify-between gap-2 rounded-md bg-white px-2.5 text-left text-ink ring-1 ring-inset ring-line-strong transition-shadow hover:ring-[rgb(15_23_42/0.22)]',
            size === 'sm' ? 'h-7 text-[12.5px]' : 'h-8 text-[13px]',
            open && 'ring-2 ring-blue-500/40',
            className,
          )}
        >
          <span className={cn('truncate', !current && 'text-ink-4')}>{current?.label ?? placeholder}</span>
          <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
        </button>
      )}
    >
      {(close) => (
        <div className="thin-scroll max-h-72 overflow-y-auto p-1">
          {options.map((o) => (
            <button
              key={String(o.value)}
              type="button"
              onClick={() => {
                onChange(o.value);
                close();
              }}
              className="flex h-8 w-full items-center justify-between gap-3 rounded-[5px] px-2 text-left text-[13px] text-ink-2 hover:bg-sunken hover:text-ink"
            >
              <span className="truncate">{o.label}</span>
              {o.value === value && <Check className="h-3.5 w-3.5 text-brand-900" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}
