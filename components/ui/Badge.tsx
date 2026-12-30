import type { ReactNode } from 'react';
import { cn } from './cn';

type Tone = 'neutral' | 'brand' | 'ok' | 'warn' | 'bad' | 'info' | 'blue' | 'emerald';
const TONE: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-600',
  brand: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200/70',
  blue: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200/70',
  emerald: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  info: 'bg-info-soft text-info',
};

export default function Badge({
  tone = 'neutral',
  dot,
  children,
  className,
}: {
  tone?: Tone;
  dot?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-[11.5px] font-medium num', TONE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />}
      {children}
    </span>
  );
}
