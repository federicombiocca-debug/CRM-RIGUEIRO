/** Coreografía común: curvas y resortes usados en todo el CRM */
export const EASE = [0.22, 1, 0.36, 1] as const;
export const SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;
export const FAST = { duration: 0.18, ease: EASE } as const;
export const BASE = { duration: 0.24, ease: EASE } as const;

/** Entrada escalonada solo para los primeros elementos visibles */
export const stagger = (i: number, step = 0.025, max = 12) => ({
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0 },
  transition: { ...BASE, delay: Math.min(i, max) * step },
});
