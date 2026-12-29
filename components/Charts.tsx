'use client';

import { useState, type ReactNode } from 'react';
import { Table2, BarChart3 } from 'lucide-react';

/** Color de serie (único): azul validado para fondo claro */
const SERIES = '#257de0';

function niceMax(v: number): number {
  if (v <= 4) return Math.max(1, v);
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : 10;
  return step * p;
}

const fmt = (n: number) => n.toLocaleString('es-AR');

// ------------------------------------------------------------------
// Tarjeta de cifra
// ------------------------------------------------------------------
export function KpiTile({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900">{typeof value === 'number' ? fmt(value) : value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

// ------------------------------------------------------------------
// Contenedor de gráfico con opción "Ver como tabla"
// ------------------------------------------------------------------
export function ChartCard({
  title,
  subtitle,
  children,
  table,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  table: { head: string[]; rows: (string | number)[][] };
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button
          onClick={() => setAsTable((v) => !v)}
          className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          {asTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
          {asTable ? 'Ver gráfico' : 'Ver tabla'}
        </button>
      </div>
      {asTable ? (
        <div className="thin-scroll max-h-72 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-white text-slate-500">
              <tr>
                {table.head.map((h, i) => (
                  <th key={h} className={`py-1.5 pr-3 font-medium ${i > 0 ? 'text-right' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} className={`py-1.5 pr-3 ${j > 0 ? 'text-right tabular-nums' : ''}`}>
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
    </section>
  );
}

// ------------------------------------------------------------------
// Columnas verticales (una serie)
// ------------------------------------------------------------------
export function ColumnChart({
  data,
  height = 180,
  unit,
  labelEvery = 1,
}: {
  data: { label: string; tooltip: string; value: number }[];
  height?: number;
  unit: string;
  labelEvery?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const ticks = [0, max / 2, max];
  const allZero = data.every((d) => d.value === 0);

  return (
    <div className="relative select-none">
      <div className="flex">
        {/* Eje Y */}
        <div className="relative mr-2 w-8 shrink-0 text-right text-[10px] tabular-nums text-slate-400" style={{ height }}>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: height - (t / max) * height }}>
              {Number.isInteger(t) ? fmt(t) : ''}
            </span>
          ))}
        </div>
        {/* Área de barras */}
        <div className="relative flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <div
              key={t}
              className={`absolute inset-x-0 border-t ${t === 0 ? 'border-slate-300' : 'border-dashed border-slate-100'}`}
              style={{ top: height - (t / max) * height }}
            />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {data.map((d, i) => {
              const h = max ? (d.value / max) * height : 0;
              return (
                <div
                  key={i}
                  className="relative flex h-full flex-1 cursor-default items-end"
                  onMouseEnter={() => setHover(i)}
                  onTouchStart={() => setHover(i)}
                >
                  <div
                    className="w-full rounded-t-[4px] transition-opacity"
                    style={{
                      height: d.value > 0 ? Math.max(2, h) : 0,
                      backgroundColor: SERIES,
                      opacity: hover === null || hover === i ? 1 : 0.45,
                    }}
                  />
                </div>
              );
            })}
          </div>
          {allZero && (
            <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">Todavía sin datos en este período</p>
          )}
          {hover !== null && data[hover] && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-lg"
              style={{
                left: `${((hover + 0.5) / data.length) * 100}%`,
                bottom: Math.min(height - 10, (data[hover].value / max) * height + 8),
              }}
            >
              <span className="font-medium">{data[hover].tooltip}</span>
              <span className="ml-1.5 tabular-nums">
                {fmt(data[hover].value)} {unit}
              </span>
            </div>
          )}
        </div>
      </div>
      {/* Eje X */}
      <div className="ml-10 mt-1 flex gap-[2px] text-[10px] text-slate-400">
        {data.map((d, i) => (
          <span key={i} className="min-w-0 flex-1 overflow-visible text-center whitespace-nowrap">
            {i % labelEvery === 0 ? d.label : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------
// Barras horizontales (una serie), con valor al final
// ------------------------------------------------------------------
export function BarList({
  data,
  unit,
}: {
  data: { label: string; value: number; detail?: string; dot?: string }[];
  unit: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-6 text-center text-xs text-slate-400">Sin datos</p>;
  return (
    <ul className="space-y-2" onMouseLeave={() => setHover(null)}>
      {data.map((d, i) => (
        <li
          key={d.label}
          className="grid grid-cols-[minmax(90px,38%)_1fr_auto] items-center gap-3 text-xs"
          onMouseEnter={() => setHover(i)}
          title={d.detail}
        >
          <span className="flex min-w-0 items-center gap-1.5 text-slate-700">
            {d.dot && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: d.dot }} />}
            <span className="truncate">{d.label}</span>
          </span>
          <span className="relative h-4">
            <span
              className="absolute inset-y-0 left-0 rounded-r-[4px] transition-opacity"
              style={{
                width: `${(d.value / max) * 100}%`,
                minWidth: d.value > 0 ? 3 : 0,
                backgroundColor: SERIES,
                opacity: hover === null || hover === i ? 1 : 0.45,
              }}
            />
          </span>
          <span className="w-24 text-right tabular-nums text-slate-900">
            {fmt(d.value)} <span className="text-slate-400">{unit}</span>
            {hover === i && d.detail && <span className="block text-[10px] text-slate-500">{d.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
