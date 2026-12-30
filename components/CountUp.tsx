'use client';

import { useEffect, useRef, useState } from 'react';

/** Anima el primer número de un texto ("96", "54 %", "1.234") desde 0 hasta su valor */
export default function CountUp({ text, ms = 450 }: { text: string; ms?: number }) {
  const match = text.match(/^(\D*)([\d.]+)(.*)$/);
  const target = match ? Number(match[2].replace(/\./g, '')) : NaN;
  const [shown, setShown] = useState(Number.isFinite(target) ? 0 : NaN);
  const from = useRef(0);

  useEffect(() => {
    if (!Number.isFinite(target)) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(target);
      return;
    }
    const start = performance.now();
    const base = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(base + (target - base) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);

  if (!match || !Number.isFinite(target)) return <>{text}</>;
  return (
    <>
      {match[1]}
      {shown.toLocaleString('es-AR')}
      {match[3]}
    </>
  );
}
