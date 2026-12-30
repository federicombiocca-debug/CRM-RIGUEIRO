'use client';

import { MotionConfig } from 'framer-motion';
import type { ReactNode } from 'react';
import { ToastProvider } from './ui/Toast';

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
      <ToastProvider>{children}</ToastProvider>
    </MotionConfig>
  );
}
