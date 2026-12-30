'use client';

import { Check } from 'lucide-react';
import { labelColor } from '@/lib/format';
import type { Label } from '@/lib/types';

interface Props {
  label: Pick<Label, 'name' | 'color'>;
  active?: boolean;
  onClick?: () => void;
  small?: boolean;
}

export default function LabelChip({ label, active, onClick, small }: Props) {
  const color = labelColor(label.color, label.name);
  const base = `inline-flex max-w-full items-center gap-1.5 rounded whitespace-nowrap transition-colors duration-150 ${
    small ? 'px-1.5 py-px text-[11px]' : 'px-2 py-1 text-[12px]'
  }`;
  const style = active ? 'bg-brand-900 text-white' : small ? 'bg-sunken text-ink-2' : 'bg-white text-ink-2 ring-1 ring-inset ring-line';
  const content = (
    <>
      {active ? (
        <Check className="h-3 w-3 shrink-0" />
      ) : (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      )}
      <span className="truncate">{label.name}</span>
    </>
  );

  if (!onClick) return <span className={`${base} ${style}`}>{content}</span>;
  return (
    <button type="button" onClick={onClick} className={`${base} ${style} hover:bg-sunken hover:ring-line-strong`} aria-pressed={active}>
      {content}
    </button>
  );
}
