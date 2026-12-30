'use client';

import { forwardRef, useEffect, useLayoutEffect, useRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from './cn';

export const fieldClass =
  'w-full rounded-md bg-white px-2.5 text-[13px] text-ink ring-1 ring-inset ring-line-strong outline-none transition-[box-shadow] duration-150 placeholder:text-ink-4 hover:ring-[rgb(15_23_42/0.22)] focus:ring-2 focus:ring-blue-500/40';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(fieldClass, 'h-8', className)} {...rest} />;
});

/** Textarea que crece sola con el contenido (sin tirador de resize) */
export function AutoTextarea({
  className,
  minRows = 2,
  maxRows = 12,
  value,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { minRows?: number; maxRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const pad = 12;
    const h = Math.min(Math.max(el.scrollHeight, minRows * line + pad), maxRows * line + pad);
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight > h ? 'auto' : 'hidden';
  };
  useLayoutEffect(fit, [value, minRows, maxRows]);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return <textarea ref={ref} value={value} rows={minRows} className={cn(fieldClass, 'thin-scroll py-1.5 leading-5', className)} {...rest} />;
}
