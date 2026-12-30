'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FAST } from './motion';
import { cn } from './cn';

/** Contenedor flotante anclado a un botón; se cierra con clic afuera o Escape */
export default function Popover({
  trigger,
  children,
  align = 'start',
  className,
  open: controlled,
  onOpenChange,
}: {
  trigger: (p: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  className?: string;
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
}) {
  const [inner, setInner] = useState(false);
  const open = controlled ?? inner;
  const set = (v: boolean) => (onOpenChange ? onOpenChange(v) : setInner(v));
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) set(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => set(false);
  return (
    <div ref={box} className="relative inline-flex">
      {trigger({ open, toggle: () => set(!open) })}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -2, scale: 0.98, transition: { duration: 0.12 } }}
            transition={FAST}
            style={{ transformOrigin: align === 'end' ? 'top right' : 'top left' }}
            className={cn(
              'absolute top-full z-50 mt-1.5 min-w-[200px] overflow-hidden rounded-lg bg-white shadow-[var(--shadow-overlay)]',
              align === 'end' ? 'right-0' : 'left-0',
              className,
            )}
          >
            {typeof children === 'function' ? children(close) : children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  onClick,
  hint,
  danger,
  href,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  hint?: ReactNode;
  danger?: boolean;
  href?: string;
}) {
  const cls = cn(
    'flex h-8 w-full items-center gap-2.5 rounded-[5px] px-2 text-left text-[13px] transition-colors duration-100',
    danger ? 'text-bad hover:bg-bad-soft' : 'text-ink-2 hover:bg-sunken hover:text-ink',
  );
  const inner = (
    <>
      {icon && <span className={cn('flex h-4 w-4 items-center justify-center', danger ? 'text-bad' : 'text-ink-3')}>{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {hint && <span className="text-[11px] text-ink-4">{hint}</span>}
    </>
  );
  return href ? (
    <a href={href} className={cls}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-line" />;
}
