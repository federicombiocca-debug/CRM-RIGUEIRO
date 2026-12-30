'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, Download, Handshake, Inbox, Info, KeyRound, RefreshCw, Reply, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import AppShell from './AppShell';
import CountUp from './CountUp';
import { BarList, ChartCard, SERIES, TimeBars } from './Charts';
import { Segmented } from './ui/Tabs';
import Tooltip from './ui/Tooltip';
import { BASE, EASE } from './ui/motion';
import { cn } from './ui/cn';
import { fetchActivity, fetchFollowCounts, fetchRendimiento, fetchStats, STALE_DAYS, type ActivityRow, type Rendimiento, type Stats } from '@/lib/data';
import { dateTime, labelColor, pct } from '@/lib/format';
import { formatPhone } from '@/lib/phone';
import { CHANNEL_LABEL, STAGES, STAGE_COLOR, STAGE_LABEL, type Channel, type FollowCounts } from '@/lib/types';

const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DOW_FULL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_FULL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return ymd(d);
}
function dayLabel(iso: string, short = true): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return short ? `${d}/${m}` : date.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' });
}
function minutes(v: number | null): string {
  if (v === null || v === undefined) return '—';
  if (v < 60) return `${Math.round(v)} min`;
  if (v < 60 * 24) return `${(v / 60).toFixed(1).replace('.', ',')} h`;
  return `${(v / 60 / 24).toFixed(1).replace('.', ',')} días`;
}

type PresetKey = 'mes' | 'mes_pasado' | 'anio' | '30' | 'custom';
const PRESETS: { id: PresetKey; label: string }[] = [
  { id: 'mes', label: 'Este mes' },
  { id: 'mes_pasado', label: 'Mes pasado' },
  { id: 'anio', label: 'Este año' },
  { id: '30', label: 'Últimos 30 días' },
  { id: 'custom', label: 'Elegir fechas' },
];

function presetRange(key: PresetKey): [string, string] | null {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (key === 'mes') return [ymd(new Date(y, m, 1)), ymd(now)];
  if (key === 'mes_pasado') return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  if (key === 'anio') return [ymd(new Date(y, 0, 1)), ymd(now)];
  if (key === '30') return [daysAgo(29), ymd(now)];
  return null;
}

function previousRange(from: string, to: string): [string, string] {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const f = new Date(fy, fm - 1, fd);
  const t = new Date(ty, tm - 1, td);
  const days = Math.round((t.getTime() - f.getTime()) / 86400000) + 1;
  const pt = new Date(f);
  pt.setDate(pt.getDate() - 1);
  const pf = new Date(pt);
  pf.setDate(pf.getDate() - days + 1);
  return [ymd(pf), ymd(pt)];
}

function Delta({ now, prev, range }: { now: number; prev: number | undefined; range: [string, string] }) {
  if (prev === undefined) return null;
  const tip = `Período anterior (${dayLabel(range[0])} al ${dayLabel(range[1])}): ${prev.toLocaleString('es-AR')}`;
  if (!prev) {
    return (
      <Tooltip content={tip}>
        <span className="text-[11.5px] text-ink-4">sin datos previos</span>
      </Tooltip>
    );
  }
  const d = Math.round(((now - prev) / prev) * 100);
  return (
    <Tooltip content={tip}>
      <span
        className={cn(
          'num inline-flex h-5 cursor-default items-center rounded px-1.5 text-[11.5px] font-medium',
          d > 0 ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80' : d < 0 ? 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/80' : 'bg-slate-100 text-slate-500',
        )}
      >
        {d > 0 ? '+' : ''}
        {d}% vs anterior
      </span>
    </Tooltip>
  );
}

const KPI_TONE = {
  blue: { box: 'bg-blue-50 text-blue-600 ring-blue-100', bar: 'bg-blue-500' },
  indigo: { box: 'bg-indigo-50 text-indigo-600 ring-indigo-100', bar: 'bg-indigo-500' },
  teal: { box: 'bg-teal-50 text-teal-600 ring-teal-100', bar: 'bg-teal-500' },
  emerald: { box: 'bg-emerald-50 text-emerald-600 ring-emerald-100', bar: 'bg-emerald-500' },
};

function Kpi({
  label,
  value,
  sub,
  delta,
  i,
  tone,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: React.ReactNode;
  i: number;
  tone: keyof typeof KPI_TONE;
  icon: React.ReactNode;
}) {
  const t = KPI_TONE[tone];
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ ...BASE, delay: i * 0.03 }} className="relative px-5 py-4">
      <span className={cn('absolute inset-x-5 top-0 h-[2px] rounded-b-full', t.bar)} aria-hidden />
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-slate-600">
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-md ring-1 ring-inset', t.box)}>{icon}</span>
        {label}
      </p>
      <p className="tight num mt-2.5 text-[30px] font-semibold leading-none text-slate-900">
        <CountUp text={value} />
      </p>
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-2">
        {delta}
        {sub && <span className="text-[11.5px] text-ink-3">{sub}</span>}
      </div>
    </motion.div>
  );
}

export default function StatsView() {
  const [preset, setPreset] = useState<PresetKey>('anio');
  const [from, setFrom] = useState(() => presetRange('anio')![0]);
  const [to, setTo] = useState(() => presetRange('anio')![1]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [prevStats, setPrevStats] = useState<Stats | null>(null);
  const [rend, setRend] = useState<Rendimiento | null>(null);
  const [prevRend, setPrevRend] = useState<Rendimiento | null>(null);
  const [follow, setFollow] = useState<FollowCounts | null>(null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [actQuery, setActQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(false);

  function choosePreset(key: PresetKey) {
    setPreset(key);
    const r = presetRange(key);
    if (r) {
      setFrom(r[0]);
      setTo(r[1]);
    }
  }

  const prevR = useMemo(() => previousRange(from, to), [from, to]);

  const load = () => {
    setLoading(true);
    setError('');
    const [pf, pt] = previousRange(from, to);
    Promise.all([
      fetchStats(from, to),
      fetchStats(pf, pt).catch(() => null),
      fetchRendimiento(from, to),
      fetchRendimiento(pf, pt),
      fetchFollowCounts(),
      fetchActivity(from, to, 2000),
    ])
      .then(([s, ps, r, pr, fc, a]) => {
        setStats(s);
        setPrevStats(ps);
        setRend(r);
        setPrevRend(pr);
        setFollow(fc);
        setActivity(a);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (from && to) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to]);

  const s = stats;
  const perDay = s?.por_dia ?? [];
  const months = rend?.por_mes ?? [];
  const monthly = months.length >= 2;
  const nuevos = rend?.nuevos ?? s?.nuevos ?? 0;

  const histFrom = rend?.desde_historial ? new Date(rend.desde_historial) : null;
  const histPartial = rend && (!histFrom || ymd(histFrom) > from);
  const firstMsg = s?.primer_mensaje ? new Date(s.primer_mensaje) : null;
  const msgPartial = s && (!firstMsg || ymd(firstMsg) > s.desde);

  const filteredActivity = useMemo(() => {
    const q = actQuery.trim().toLowerCase();
    if (!q) return activity;
    return activity.filter(
      (a) => a.display_name.toLowerCase().includes(q) || a.phone.includes(q) || (a.body ?? '').toLowerCase().includes(q) || (a.labels ?? '').toLowerCase().includes(q),
    );
  }, [activity, actQuery]);

  function exportCsv() {
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const head = ['Fecha', 'Contacto', 'Teléfono', 'Quién escribió', 'Mensaje', 'Etapa', 'Etiquetas'];
    const lines = filteredActivity.map((a) =>
      [dateTime(a.ts), a.display_name, `+${a.phone}`, a.direction === 'inbound' ? 'Cliente' : 'Vos', a.body, STAGE_LABEL[a.stage] ?? a.stage, a.labels ?? '']
        .map(esc)
        .join(';'),
    );
    const blob = new Blob(['\uFEFF' + [head.map(esc).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `actividad ${from} a ${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Embudo con conversión entre pasos
  const funnel = [
    { label: 'Consultas nuevas', step: '', value: nuevos, color: '#2563eb' },
    { label: 'Contactados', step: 'fue contactado', value: rend?.contactados ?? 0, color: STAGE_COLOR.contactado },
    { label: 'Visitaron', step: 'visitó', value: rend?.visitas ?? 0, color: STAGE_COLOR.visito },
    { label: 'En negociación', step: 'pasó a negociación', value: rend?.negociaciones ?? 0, color: STAGE_COLOR.negociacion },
    { label: 'Cerraron', step: 'cerró', value: rend?.cierres ?? 0, color: STAGE_COLOR.cerrado },
  ];
  const funnelMax = Math.max(1, ...funnel.map((f) => f.value));

  // Origen: consultas y cierres por canal
  const origin = Object.entries(rend?.origen_nuevos ?? {})
    .map(([k, v]) => ({ key: k, label: CHANNEL_LABEL[k as Channel] ?? k, consultas: Number(v), cierres: Number(rend?.origen_cierres?.[k] ?? 0) }))
    .sort((a, b) => b.consultas - a.consultas);
  const originMax = Math.max(1, ...origin.map((o) => o.consultas));

  const activeBase = s ? STAGES.filter((st) => st !== 'cerrado' && st !== 'frio').reduce((acc, st) => acc + (s.por_etapa[st] ?? 0), 0) : 0;

  const chipsData = [
    { n: s?.esperando_respuesta ?? 0, label: 'esperan respuesta', href: '/', tone: 'bad' as const },
    { n: follow?.vencidos ?? 0, label: 'vencidos', href: '/?vista=vencidos', tone: 'bad' as const },
    { n: follow?.hoy ?? 0, label: 'para hoy', href: '/?vista=hoy', tone: 'warn' as const },
    { n: follow?.sin_contacto ?? 0, label: `sin contacto +${STALE_DAYS} días`, href: '/?vista=sin_contacto', tone: 'plain' as const },
  ];

  return (
    <AppShell active="metricas" onSync={load} syncLabel="Actualizar métricas">
      <div className="pb-12 pt-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="tight text-[22px] font-semibold text-ink">Métricas</h1>
            <p className="num mt-0.5 text-[12.5px] text-ink-3">
              {dayLabel(from, false)} al {dayLabel(to, false)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented group="period" items={PRESETS} value={preset} onChange={choosePreset} />
            <AnimatePresence>
              {preset === 'custom' && (
                <motion.div initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-1 text-[12.5px]">
                  <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="num h-8 rounded-md bg-white px-2 ring-1 ring-inset ring-line-strong" />
                  <span className="text-ink-4">a</span>
                  <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="num h-8 rounded-md bg-white px-2 ring-1 ring-inset ring-line-strong" />
                </motion.div>
              )}
            </AnimatePresence>
            <button
              onClick={load}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#cbd5e1] bg-white text-slate-600 shadow-[var(--shadow-xs)] transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Actualizar"
              title="Actualizar"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'spin')} />
            </button>
          </div>
        </div>

        {error && <p className="mb-4 rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}

        {!s ? (
          <div className="space-y-4">
            <div className="card grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-3 bg-white px-5 py-5">
                  <div className="skeleton h-3 w-24" />
                  <div className="skeleton h-7 w-16" />
                  <div className="skeleton h-3 w-28" />
                </div>
              ))}
            </div>
            <div className="skeleton h-64 w-full" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* KPIs */}
            <section className="card overflow-hidden rounded-xl">
              <div className="grid grid-cols-2 divide-line lg:grid-cols-4 lg:divide-x [&>*:nth-child(-n+2)]:max-lg:border-b [&>*:nth-child(odd)]:max-lg:border-r [&>*]:border-line">
                <Kpi i={0} tone="blue" icon={<Inbox className="h-3.5 w-3.5" />} label="Consultas nuevas" value={nuevos.toLocaleString('es-AR')} delta={<Delta now={nuevos} prev={prevRend?.nuevos ?? prevStats?.nuevos} range={prevR} />} />
                <Kpi
                  i={1}
                  tone="indigo"
                  icon={<Reply className="h-3.5 w-3.5" />}
                  label="Tasa de respuesta"
                  value={s.tasa_respuesta === null ? '—' : `${Math.round(s.tasa_respuesta)}%`}
                  sub={`1.ª respuesta: ${minutes(s.primera_respuesta_min_mediana)}`}
                />
                <Kpi
                  i={2}
                  tone="teal"
                  icon={<KeyRound className="h-3.5 w-3.5" />}
                  label="Visitas"
                  value={(rend?.visitas ?? 0).toLocaleString('es-AR')}
                  sub={`${pct(rend?.visitas ?? 0, nuevos)} de las consultas`}
                  delta={<Delta now={rend?.visitas ?? 0} prev={prevRend?.visitas} range={prevR} />}
                />
                <Kpi
                  i={3}
                  tone="emerald"
                  icon={<Handshake className="h-3.5 w-3.5" />}
                  label="Cierres"
                  value={(rend?.cierres ?? 0).toLocaleString('es-AR')}
                  sub={`${pct(rend?.cierres ?? 0, nuevos)} de las consultas`}
                  delta={<Delta now={rend?.cierres ?? 0} prev={prevRend?.cierres} range={prevR} />}
                />
              </div>
              {(histPartial || msgPartial) && (
                <div className="flex items-center gap-1.5 border-t border-line bg-canvas px-5 py-2 text-[11.5px] text-ink-3">
                  <Info className="h-3.5 w-3.5 shrink-0" />
                  {histPartial && <span>Visitas y cierres se cuentan desde el {histFrom ? histFrom.toLocaleDateString('es-AR') : 'próximo cambio de etapa'}.</span>}
                  {msgPartial && firstMsg && <span>Mensajes registrados desde el {firstMsg.toLocaleDateString('es-AR')}.</span>}
                </div>
              )}
            </section>

            {/* Para ponerte al día */}
            <section className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[12.5px] font-medium text-ink-2">Para ponerte al día</span>
              {chipsData.map((c, i) => (
                <motion.a
                  key={c.label}
                  href={c.href}
                  initial={{ opacity: 0, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...BASE, delay: 0.1 + i * 0.03 }}
                  className="group inline-flex h-7 items-center gap-1.5 rounded-full border border-[#cbd5e1] bg-white pl-1 pr-2.5 text-[12.5px] font-medium text-slate-700 shadow-[var(--shadow-xs)] transition-[background-color,border-color,transform] duration-150 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 active:scale-[0.98]"
                >
                  <span
                    className={cn(
                      'num flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11.5px] font-semibold',
                      c.n > 0 && c.tone === 'bad' ? 'bg-rose-100 text-rose-700' : c.n > 0 && c.tone === 'warn' ? 'bg-amber-100 text-amber-800' : c.n > 0 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-400',
                    )}
                  >
                    {c.n.toLocaleString('es-AR')}
                  </span>
                  {c.label}
                  <ArrowUpRight className="h-3 w-3 text-ink-4 transition-transform group-hover:-translate-y-px group-hover:translate-x-px" />
                </motion.a>
              ))}
            </section>

            <div className="grid gap-4 lg:grid-cols-[1fr_1.35fr]">
              {/* Embudo */}
              <ChartCard
                title="De consulta a cierre"
                subtitle="Cuántos avanzaron en el período y qué parte pasó al paso siguiente"
                table={{
                  head: ['Paso', 'Contactos', '% de consultas', '% del paso anterior'],
                  rows: funnel.map((f, i) => [f.label, f.value, i === 0 ? '100%' : pct(f.value, nuevos), i === 0 ? '—' : pct(f.value, funnel[i - 1].value)]),
                }}
              >
                <ol className="space-y-1">
                  {funnel.map((f, i) => (
                    <li key={f.label}>
                      {i > 0 && (
                        <p className="num py-0.5 pl-[120px] text-[11px] text-ink-4">
                          ↓ {pct(f.value, funnel[i - 1].value)} {f.step}
                        </p>
                      )}
                      <div className="grid grid-cols-[112px_1fr_48px] items-center gap-2 text-[12.5px]">
                        <span className="truncate text-ink-2">{f.label}</span>
                        <span className="relative h-2 overflow-hidden rounded-full bg-sunken">
                          <motion.span
                            className="absolute inset-y-0 left-0 rounded-full"
                            style={{ backgroundColor: f.color }}
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.max(f.value > 0 ? 1.5 : 0, (f.value / funnelMax) * 100)}%` }}
                            transition={{ duration: 0.6, ease: EASE, delay: i * 0.05 }}
                          />
                        </span>
                        <span className="num text-right font-medium text-ink">{f.value.toLocaleString('es-AR')}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              </ChartCard>

              {/* Evolución */}
              {monthly ? (
                <ChartCard
                  title="Consultas nuevas, mes a mes"
                  subtitle="Pasá el mouse para ver visitas y cierres de cada mes"
                  table={{
                    head: ['Mes', 'Consultas', 'Visitas', 'Cierres'],
                    rows: months.map((m) => {
                      const [y, mm] = m.mes.split('-').map(Number);
                      return [`${MESES[mm - 1]} ${y}`, m.nuevos, m.visitas, m.cierres];
                    }),
                  }}
                >
                  <TimeBars
                    data={months.map((m) => {
                      const [y, mm] = m.mes.split('-').map(Number);
                      return {
                        label: MESES[mm - 1],
                        tooltip: `${MESES_FULL[mm - 1]} ${y}`,
                        value: m.nuevos,
                        extra: [
                          { label: 'Visitas', value: m.visitas },
                          { label: 'Cierres', value: m.cierres },
                        ],
                      };
                    })}
                  />
                </ChartCard>
              ) : (
                <ChartCard
                  title="Personas que te escribieron, por día"
                  table={{ head: ['Día', 'Personas', 'Mensajes', 'Nuevas'], rows: perDay.map((d) => [dayLabel(d.dia, false), d.escribieron, d.mensajes, d.nuevos]) }}
                >
                  <TimeBars
                    unit="personas"
                    every={perDay.length > 14 ? 7 : 1}
                    data={perDay.map((d) => ({
                      label: dayLabel(d.dia),
                      tooltip: dayLabel(d.dia, false),
                      value: d.escribieron,
                      extra: [{ label: 'Nuevas', value: d.nuevos }],
                    }))}
                  />
                </ChartCard>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Origen: consultas vs cierres */}
              <ChartCard
                title="De dónde vienen las consultas"
                subtitle="Consultas nuevas y cierres por canal, con su tasa de conversión"
                table={{ head: ['Origen', 'Consultas', 'Cierres', 'Conversión'], rows: origin.map((o) => [o.label, o.consultas, o.cierres, pct(o.cierres, o.consultas)]) }}
                aside={
                  <span className="mr-2 hidden items-center gap-3 text-[11.5px] text-ink-3 sm:flex">
                    <span className="flex items-center gap-1">
                      <span className="h-1.5 w-3 rounded-full" style={{ backgroundColor: SERIES }} /> Consultas
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="h-1.5 w-3 rounded-full bg-[#10b981]" /> Cierres
                    </span>
                  </span>
                }
              >
                {origin.length === 0 ? (
                  <p className="py-6 text-center text-[12.5px] text-ink-4">Sin consultas nuevas en el período.</p>
                ) : (
                  <ul className="space-y-3">
                    {origin.map((o, i) => (
                      <li key={o.key} className="grid grid-cols-[112px_1fr_auto] items-center gap-3 text-[12.5px]">
                        <span className="truncate text-ink-2">{o.label}</span>
                        <span className="space-y-1">
                          {[
                            { v: o.consultas, c: SERIES },
                            { v: o.cierres, c: '#10b981' },
                          ].map((b, k) => (
                            <span key={k} className="relative block h-1.5 overflow-hidden rounded-full bg-sunken">
                              <motion.span
                                className="absolute inset-y-0 left-0 rounded-full"
                                style={{ backgroundColor: b.c }}
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.max(b.v > 0 ? 2 : 0, (b.v / originMax) * 100)}%` }}
                                transition={{ duration: 0.6, ease: EASE, delay: i * 0.05 + k * 0.05 }}
                              />
                            </span>
                          ))}
                        </span>
                        <span className="num w-[118px] text-right text-ink">
                          {o.consultas.toLocaleString('es-AR')} <span className="text-ink-4">/</span> {o.cierres.toLocaleString('es-AR')}
                          <span className="ml-1.5 inline-block w-10 text-ink-3">{pct(o.cierres, o.consultas)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </ChartCard>

              {/* Qué buscan */}
              <ChartCard
                title="Qué buscan"
                subtitle={`Etiquetas sobre ${activeBase.toLocaleString('es-AR')} clientes activos`}
                table={{ head: ['Etiqueta', 'Activos', '% activos', 'Total'], rows: s.por_etiqueta.map((l) => [l.nombre, l.activos, pct(l.activos, activeBase), l.total]) }}
              >
                <ol className="space-y-2.5">
                  {[...s.por_etiqueta]
                    .sort((a, b) => b.activos - a.activos)
                    .slice(0, 8)
                    .map((l, i, arr) => {
                      const max = Math.max(1, arr[0]?.activos ?? 1);
                      const c = labelColor(l.color, l.nombre);
                      return (
                        <li key={l.nombre} className="grid grid-cols-[20px_minmax(0,1fr)_96px_auto] items-center gap-2.5 text-[12.5px]">
                          <span className="num text-right text-[11px] text-ink-4">{i + 1}</span>
                          <span className="truncate text-ink-2">{l.nombre}</span>
                          <span className="relative h-1.5 overflow-hidden rounded-full bg-sunken">
                            <motion.span
                              className="absolute inset-y-0 left-0 rounded-full"
                              style={{ backgroundColor: c }}
                              initial={{ width: 0 }}
                              animate={{ width: `${(l.activos / max) * 100}%` }}
                              transition={{ duration: 0.6, ease: EASE, delay: i * 0.04 }}
                            />
                          </span>
                          <span className="num w-[92px] text-right text-ink">
                            {l.activos.toLocaleString('es-AR')}
                            <span className="ml-1.5 inline-block w-10 text-ink-3">{pct(l.activos, activeBase)}</span>
                          </span>
                        </li>
                      );
                    })}
                  {s.por_etiqueta.length === 0 && <p className="py-6 text-center text-[12.5px] text-ink-4">Sin etiquetas todavía.</p>}
                </ol>
              </ChartCard>
            </div>

            {/* Más detalle */}
            <section className="card overflow-hidden rounded-xl">
              <button onClick={() => setDetail((v) => !v)} className="flex h-12 w-full items-center justify-between px-5 text-left transition-colors hover:bg-[#fafbfc]" aria-expanded={detail}>
                <span>
                  <span className="text-[13.5px] font-medium text-ink">Más detalle</span>
                  <span className="ml-2 text-[12px] text-ink-3">Etapas de toda la base · días y horarios · registro de mensajes</span>
                </span>
                <ChevronDown className={cn('h-4 w-4 text-ink-3 transition-transform duration-300', detail && 'rotate-180')} />
              </button>
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(.22,1,.36,1)]', detail ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden">
                  {detail && (
                    <div className="space-y-4 border-t border-line bg-canvas p-4">
                      <ChartCard
                        title="Contactos por etapa hoy"
                        subtitle={`${s.total_contactos.toLocaleString('es-AR')} contactos en total · ${s.sin_nombre.toLocaleString('es-AR')} sin nombre`}
                        table={{ head: ['Etapa', 'Contactos'], rows: STAGES.map((st) => [STAGE_LABEL[st], s.por_etapa[st] ?? 0]) }}
                      >
                        <BarList data={STAGES.map((st) => ({ label: STAGE_LABEL[st], value: s.por_etapa[st] ?? 0, dot: STAGE_COLOR[st], color: STAGE_COLOR[st] }))} />
                      </ChartCard>
                      <div className="grid gap-4 lg:grid-cols-2">
                        <ChartCard title="¿Qué días te escriben?" table={{ head: ['Día', 'Mensajes'], rows: (s.por_dia_semana ?? []).map((v, i) => [DOW_FULL[i], v]) }}>
                          <TimeBars height={160} unit="mensajes" data={(s.por_dia_semana ?? []).map((v, i) => ({ label: DOW[i], tooltip: DOW_FULL[i], value: v }))} />
                        </ChartCard>
                        <ChartCard title="¿A qué hora te escriben?" table={{ head: ['Hora', 'Mensajes'], rows: (s.por_hora ?? []).map((v, h) => [`${String(h).padStart(2, '0')}:00`, v]) }}>
                          <TimeBars
                            height={160}
                            unit="mensajes"
                            every={3}
                            data={(s.por_hora ?? []).map((v, h) => ({ label: `${String(h).padStart(2, '0')}`, tooltip: `${String(h).padStart(2, '0')}:00 a ${String(h).padStart(2, '0')}:59`, value: v }))}
                          />
                        </ChartCard>
                      </div>

                      {/* Registro */}
                      <section className="card rounded-xl">
                        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                          <div>
                            <h3 className="tight text-[14px] font-semibold text-ink">Registro de mensajes</h3>
                            <p className="num mt-0.5 text-[12px] text-ink-3">
                              {filteredActivity.length.toLocaleString('es-AR')} mensajes{activity.length >= 2000 ? ' (los 2.000 más recientes)' : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="relative">
                              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4" />
                              <input
                                value={actQuery}
                                onChange={(e) => setActQuery(e.target.value)}
                                placeholder="Filtrar…"
                                className="h-7 w-44 rounded-md bg-white pl-7 pr-2 text-[12.5px] outline-none ring-1 ring-inset ring-line-strong focus:ring-2 focus:ring-blue-500/40"
                              />
                            </div>
                            <button
                              onClick={exportCsv}
                              disabled={!filteredActivity.length}
                              className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] text-ink-2 ring-1 ring-inset ring-line-strong transition-colors hover:bg-sunken disabled:opacity-45"
                            >
                              <Download className="h-3.5 w-3.5" /> Exportar CSV
                            </button>
                          </div>
                        </div>
                        <div className="thin-scroll max-h-96 overflow-auto border-t border-line">
                          <table className="w-full text-left text-[12.5px]">
                            <thead className="sticky top-0 bg-white">
                              <tr className="border-b border-line">
                                {['Fecha', 'Contacto', 'Quién', 'Mensaje', 'Etapa'].map((h) => (
                                  <th key={h} className="micro px-3 py-2 first:pl-5">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line text-ink-2">
                              {filteredActivity.slice(0, 300).map((a, i) => (
                                <tr key={`${a.ts}-${i}`} className="hover:bg-[#fafbfc]">
                                  <td className="num whitespace-nowrap px-3 py-2 pl-5 text-ink-3">{dateTime(a.ts)}</td>
                                  <td className="px-3 py-2">
                                    <span className="block max-w-[11rem] truncate text-ink">{a.display_name}</span>
                                    <span className="num font-mono text-[11px] text-ink-4">{formatPhone(a.phone)}</span>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    {a.direction === 'inbound' ? (
                                      <span className="inline-flex items-center gap-1">
                                        <ArrowDownLeft className="h-3 w-3" /> Cliente
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-ink-3">
                                        <ArrowUpRight className="h-3 w-3" /> Vos
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2">
                                    <span className="line-clamp-2 max-w-md">{a.body || <span className="text-ink-4">—</span>}</span>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: STAGE_COLOR[a.stage] }} />
                                      {STAGE_LABEL[a.stage] ?? a.stage}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                              {!filteredActivity.length && (
                                <tr>
                                  <td colSpan={5} className="py-8 text-center text-ink-4">
                                    Sin mensajes en este período
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </AppShell>
  );
}
