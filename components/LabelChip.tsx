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
  const base = `inline-flex max-w-full items-center gap-1.5 rounded-full ring-1 ring-inset whitespace-nowrap ${
    small ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
  }`;
  const style = active ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200';
  const content = (
    <>
      {active ? (
        <Check className="h-3 w-3 shrink-0" />
      ) : (
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      )}
      <span className="truncate">{label.name}</span>
    </>
  );

  if (!onClick) return <span className={`${base} ${style}`}>{content}</span>;
  return (
    <button type="button" onClick={onClick} className={`${base} ${style} hover:ring-slate-400`} aria-pressed={active}>
      {content}
    </button>
  );
}
