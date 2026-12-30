'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { BarChart3, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from 'recharts';
import { BASE, EASE } from './ui/motion';
import { cn } from './ui/cn';

export const SERIES = '#284a64';
export const SERIES_SOFT = '#c2d1dd';

const fmt = (n: number) => n.toLocaleString('es-AR');

/** Tarjeta de gráfico con alternancia gráfico ⇄ tabla (crossfade) */
export function ChartCard({
  title,
  subtitle,
  table,
  children,
  className,
  aside,
}: {
  title: string;
  subtitle?: string;
  table?: { head: string[]; rows: (string | number)[][] };
  children: ReactNode;
  className?: string;
  aside?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn('rounded-lg bg-white p-5 ring-1 ring-line', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="tight text-[14px] font-semibold text-ink">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[12px] text-ink-3">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {aside}
          {table && (
            <button
              onClick={() => setAsTable((v) => !v)}
              className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] text-ink-3 transition-colors hover:bg-sunken hover:text-ink"
            >
              {asTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
              {asTable ? 'Ver gráfico' : 'Ver tabla'}
            </button>
          )}
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={asTable ? 't' : 'c'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={BASE}>
          {asTable && table ? (
            <div className="thin-scroll max-h-80 overflow-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-line">
                    {table.head.map((h, i) => (
                      <th key={h} className={cn('micro py-2 pr-3', i > 0 && 'text-right')}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-ink-2">
                  {table.rows.map((r, i) => (
                    <tr key={i} className="hover:bg-[#fafbfc]">
                      {r.map((c, j) => (
                        <td key={j} className={cn('py-1.5 pr-3', j > 0 && 'num text-right')}>
                          {typeof c === 'number' ? fmt(c) : c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            children
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

/** Máximo "lindo" para el eje: apenas por encima del pico real */
function niceMax(v: number): number {
  if (v <= 0) return 5;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const s of steps) if (s * pow >= v * 1.08) return s * pow;
  return 10 * pow;
}

export interface BarDatum {
  label: string;
  value: number;
  tooltip?: string;
  extra?: { label: string; value: number }[];
}

function DarkTooltip({ active, payload }: { active?: boolean; payload?: { payload: BarDatum }[] }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md bg-ink px-3 py-2 text-[12px] text-white shadow-[var(--shadow-overlay)]">
      <p className="mb-1 font-medium">{d.tooltip ?? d.label}</p>
      <p className="num flex justify-between gap-6 text-white/80">
        <span>Consultas</span>
        <span className="text-white">{fmt(d.value)}</span>
      </p>
      {d.extra?.map((e) => (
        <p key={e.label} className="num flex justify-between gap-6 text-white/80">
          <span>{e.label}</span>
          <span className="text-white">{fmt(e.value)}</span>
        </p>
      ))}
    </div>
  );
}

/** Barras verticales finas (recharts) con hover que atenúa las demás */
export function TimeBars({ data, height = 220, unit = 'consultas', every }: { data: BarDatum[]; height?: number; unit?: string; every?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const empty = data.every((d) => !d.value);
  return (
    <div style={{ height }} className="relative -ml-2" onMouseLeave={() => setHover(null)}>
      {empty && <p className="absolute inset-0 z-10 flex items-center justify-center text-[12.5px] text-ink-4">Sin datos en este período</p>}
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap={data.length > 20 ? '22%' : '38%'} onMouseMove={(s) => setHover(typeof s?.activeTooltipIndex === 'number' ? s.activeTooltipIndex : null)}>
          <CartesianGrid vertical={false} stroke="rgb(15 23 42 / 0.07)" strokeDasharray="3 3" />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={{ stroke: 'rgb(15 23 42 / 0.12)' }}
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            interval={every ? every - 1 : 'preserveStartEnd'}
            tickMargin={6}
          />
          <YAxis
            domain={[0, max]}
            tickCount={4}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            width={36}
            tick={{ fontSize: 11, fill: '#94a3b8' }}
            tickFormatter={(v: number) => fmt(v)}
          />
          <RTooltip cursor={{ fill: 'rgb(15 23 42 / 0.03)' }} content={<DarkTooltip />} isAnimationActive={false} wrapperStyle={{ outline: 'none' }} />
          <Bar dataKey="value" name={unit} radius={[4, 4, 0, 0]} maxBarSize={36} animationDuration={600} animationEasing="ease-out">
            {data.map((_, i) => (
              <Cell key={i} fill={SERIES} fillOpacity={hover === null || hover === i ? 1 : 0.35} style={{ transition: 'fill-opacity 150ms' }} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Lista con micro-barras horizontales (puntas redondeadas, crecen al montar) */
export function BarList({
  data,
  unit,
  color = SERIES,
}: {
  data: { label: string; value: number; dot?: string; detail?: string; color?: string }[];
  unit?: string;
  color?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-6 text-center text-[12.5px] text-ink-4">Sin datos</p>;
  return (
    <ul className="space-y-2.5">
      {data.map((d, i) => (
        <li key={d.label} className="grid grid-cols-[minmax(96px,34%)_1fr_auto] items-center gap-3 text-[12.5px]">
          <span className="flex min-w-0 items-center gap-1.5 text-ink-2">
            {d.dot && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: d.dot }} />}
            <span className="truncate">{d.label}</span>
          </span>
          <span className="relative h-1.5 overflow-hidden rounded-full bg-sunken">
            <motion.span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ backgroundColor: d.color ?? color }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(d.value > 0 ? 2 : 0, (d.value / max) * 100)}%` }}
              transition={{ duration: 0.6, ease: EASE, delay: i * 0.04 }}
            />
          </span>
          <span className="num min-w-[88px] text-right text-ink">
            {fmt(d.value)}
            {unit && <span className="ml-1 text-ink-4">{unit}</span>}
            {d.detail && <span className="ml-1.5 text-ink-3">{d.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
