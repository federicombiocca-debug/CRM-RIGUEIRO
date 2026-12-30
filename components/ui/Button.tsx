'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'inverse' | 'wa' | 'wa-soft' | 'sky';
type Size = 'xs' | 'sm' | 'md';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover shadow-[var(--shadow-cta)]',
  secondary: 'bg-white text-ink-2 border border-[#cbd5e1] shadow-[var(--shadow-xs)] hover:bg-slate-50 hover:border-slate-400 hover:text-ink',
  wa: 'bg-wa text-white hover:bg-wa-hover shadow-[var(--shadow-wa)]',
  'wa-soft': 'bg-emerald-50 text-emerald-700 border border-emerald-200/90 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 hover:shadow-[var(--shadow-wa)]',
  sky: 'bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 shadow-[var(--shadow-xs)]',
  ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
  danger: 'bg-bad text-white hover:brightness-95',
  inverse: 'text-white/75 hover:bg-white/10 hover:text-white',
};
const SIZE: Record<Size, string> = {
  xs: 'h-6 gap-1 px-2 text-[12px] rounded-[5px]',
  sm: 'h-7 gap-1.5 px-2.5 text-[12.5px] rounded-md',
  md: 'h-8 gap-1.5 px-3 text-[13px] rounded-md',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 spin" /> : icon}
      {children}
    </button>
  );
});

export default Button;
