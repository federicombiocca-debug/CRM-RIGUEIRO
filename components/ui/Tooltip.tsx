'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { FAST } from './motion';
import { cn } from './cn';

export default function Tooltip({
  content,
  children,
  side = 'top',
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      <AnimatePresence>
        {open && content && (
          <motion.span
            role="tooltip"
            initial={{ opacity: 0, y: side === 'top' ? 3 : -3, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={FAST}
            className={cn(
              'pointer-events-none absolute left-1/2 z-[70] w-max max-w-[260px] -translate-x-1/2 rounded-md bg-ink px-2 py-1.5 text-[11.5px] font-normal leading-snug text-white shadow-[var(--shadow-overlay)]',
              side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            )}
          >
            {content}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
