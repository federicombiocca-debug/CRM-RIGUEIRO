'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Download, Info, Loader2, RefreshCw, Search } from 'lucide-react';
import { BarList, ChartCard, ColumnChart } from './Charts';
import { fetchActivity, fetchFollowCounts, fetchRendimiento, fetchStats, STALE_DAYS, type ActivityRow, type Rendimiento, type Stats } from '@/lib/data';
import { dateTime, labelColor } from '@/lib/format';
import { formatPhone } from '@/lib/phone';
import { CHANNEL_LABEL, STAGES, STAGE_LABEL, type Channel, type FollowCounts } from '@/lib/types';

const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DOW_FULL = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/** Fecha local AAAA-MM-DD */
function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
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

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

type PresetKey = 'mes' | 'mes_pasado' | 'anio' | '30' | 'custom';
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'mes', label: 'Este mes' },
  { key: 'mes_pasado', label: 'Mes pasado' },
  { key: 'anio', label: 'Este año' },
  { key: '30', label: 'Últimos 30 días' },
  { key: 'custom', label: 'Elegir fechas' },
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

/** El período anterior, del mismo largo, para comparar */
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

function pct(part: number, total: number): string {
  if (!total) return '—';
  const v = (part / total) * 100;
  return `${v < 10 && v > 0 ? v.toFixed(1).replace('.', ',') : Math.round(v)} %`;
}

function Delta({ now, prev }: { now: number; prev: number | undefined }) {
  if (prev === undefined) return null;
  if (!prev) return <span className="text-xs text-slate-400">sin datos del período anterior</span>;
  const d = Math.round(((now - prev) / prev) * 100);
  if (d === 0) return <span className="text-xs text-slate-500">igual que el período anterior</span>;
  return (
    <span className={`text-xs tabular-nums ${d > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
      {d > 0 ? '▲' : '▼'} {Math.abs(d)} % vs período anterior ({prev.toLocaleString('es-AR')})
    </span>
  );
}

function Figure({ label, value, sub, delta }: { label: string; value: string; sub?: string; delta?: React.ReactNode }) {
  return (
    <div className="bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
      <div className="mt-0.5">{delta}</div>
    </div>
  );
}

export default function StatsView({ onSignOut }: { onSignOut: () => void }) {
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

  function choosePreset(key: PresetKey) {
    setPreset(key);
    const r = presetRange(key);
    if (r) {
      setFrom(r[0]);
      setTo(r[1]);
    }
  }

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

  const firstMsg = s?.primer_mensaje ? new Date(s.primer_mensaje) : null;
  const partial = s && (!firstMsg || ymd(firstMsg) > s.desde);
  const histFrom = rend?.desde_historial ? new Date(rend.desde_historial) : null;
  const histPartial = rend && (!histFrom || ymd(histFrom) > from);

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
      [
        new Date(a.ts).toLocaleString('es-AR'),
        a.display_name,
        `+${a.phone}`,
        a.direction === 'inbound' ? 'Cliente' : 'Vos',
        a.body,
        STAGE_LABEL[a.stage] ?? a.stage,
        a.labels ?? '',
      ]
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

  const nuevos = rend?.nuevos ?? s?.nuevos ?? 0;
  const origen = Object.entries(rend?.origen_nuevos ?? {})
    .map(([k, v]) => ({ label: CHANNEL_LABEL[k as Channel] ?? k, value: Number(v) }))
    .sort((a, b) => b.value - a.value);
  const cierresOrigen = rend?.origen_cierres ?? {};

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <a href="/" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a contactos
          </a>
          <h1 className="text-lg font-semibold">Métricas</h1>
          <p className="text-xs tabular-nums text-slate-500">
            {dayLabel(from, false)} al {dayLabel(to, false)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex overflow-x-auto rounded-md border border-slate-300 bg-white text-sm">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                onClick={() => choosePreset(p.key)}
                className={`whitespace-nowrap border-r border-slate-200 px-3 py-1.5 last:border-r-0 ${
                  preset === p.key ? 'bg-slate-900 font-medium text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-1 text-sm">
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1" />
              <span className="text-slate-400">a</span>
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1" />
            </div>
          )}
          <button onClick={load} className="rounded-md border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Actualizar" title="Actualizar">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
          <button onClick={onSignOut} className="hidden text-xs text-slate-500 underline sm:block">
            Salir
          </button>
        </div>
      </header>

      {error && <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
      {!s && loading && (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-md bg-slate-100" />
          <div className="h-56 animate-pulse rounded-md bg-slate-100" />
        </div>
      )}

      {s && (
        <>
          {/* 1. Resumen */}
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-slate-200 bg-slate-200 lg:grid-cols-4">
            <Figure label="Consultas nuevas" value={nuevos.toLocaleString('es-AR')} delta={<Delta now={nuevos} prev={prevRend?.nuevos ?? prevStats?.nuevos} />} />
            <Figure
              label="Respondiste"
              value={s.tasa_respuesta === null ? '—' : `${Math.round(s.tasa_respuesta)} %`}
              sub={`1.ª respuesta en ${minutes(s.primera_respuesta_min_mediana)} (mediana)`}
            />
            <Figure
              label="Visitas"
              value={(rend?.visitas ?? 0).toLocaleString('es-AR')}
              sub={`${pct(rend?.visitas ?? 0, nuevos)} de las consultas`}
              delta={<Delta now={rend?.visitas ?? 0} prev={prevRend?.visitas} />}
            />
            <Figure
              label="Cierres"
              value={(rend?.cierres ?? 0).toLocaleString('es-AR')}
              sub={`${pct(rend?.cierres ?? 0, nuevos)} de las consultas`}
              delta={<Delta now={rend?.cierres ?? 0} prev={prevRend?.cierres} />}
            />
          </section>

          {(histPartial || partial) && (
            <p className="flex items-start gap-2 text-xs text-slate-500">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {histPartial &&
                  `Visitas y cierres se cuentan desde ${histFrom ? `el ${histFrom.toLocaleDateString('es-AR')}` : 'que ejecutes v5.sql'}: cada vez que cambiás la etapa de un contacto (Visitó, Cerrado) queda registrado. `}
                {partial && firstMsg && `Los mensajes se registran desde el ${firstMsg.toLocaleDateString('es-AR')}.`}
              </span>
            </p>
          )}

          {/* 2. Pendientes de hoy */}
          <section className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="font-medium text-slate-900">Para ponerte al día</span>
            <a href="/" className="tabular-nums text-slate-700 hover:underline">
              <b className={s.esperando_respuesta ? 'text-red-700' : ''}>{s.esperando_respuesta.toLocaleString('es-AR')}</b> esperan tu respuesta
            </a>
            {follow && (
              <>
                <a href="/" className="tabular-nums text-slate-700 hover:underline">
                  <b className={follow.vencidos ? 'text-red-700' : ''}>{follow.vencidos.toLocaleString('es-AR')}</b> seguimientos vencidos
                </a>
                <a href="/" className="tabular-nums text-slate-700 hover:underline">
                  <b>{follow.hoy.toLocaleString('es-AR')}</b> para hoy
                </a>
                <a href="/" className="tabular-nums text-slate-700 hover:underline">
                  <b>{follow.sin_contacto.toLocaleString('es-AR')}</b> activos sin contacto hace +{STALE_DAYS} días
                </a>
              </>
            )}
          </section>

          {/* 3. Conversión */}
          <ChartCard
            title="De consulta a cierre"
            subtitle="Cuántos avanzaron en el período (cada contacto cuenta una vez por etapa)"
            table={{
              head: ['Paso', 'Contactos', '% de las consultas'],
              rows: [
                ['Consultas nuevas', nuevos, '100 %'],
                ['Contactados', rend?.contactados ?? 0, pct(rend?.contactados ?? 0, nuevos)],
                ['Visitaron', rend?.visitas ?? 0, pct(rend?.visitas ?? 0, nuevos)],
                ['En negociación', rend?.negociaciones ?? 0, pct(rend?.negociaciones ?? 0, nuevos)],
                ['Cerraron', rend?.cierres ?? 0, pct(rend?.cierres ?? 0, nuevos)],
                ['Pasaron a Frío', rend?.frios ?? 0, pct(rend?.frios ?? 0, nuevos)],
              ],
            }}
          >
            <BarList
              unit="contactos"
              data={[
                { label: 'Consultas nuevas', value: nuevos },
                { label: 'Visitaron', value: rend?.visitas ?? 0, detail: pct(rend?.visitas ?? 0, nuevos) },
                { label: 'En negociación', value: rend?.negociaciones ?? 0, detail: pct(rend?.negociaciones ?? 0, nuevos) },
                { label: 'Cerraron', value: rend?.cierres ?? 0, detail: pct(rend?.cierres ?? 0, nuevos) },
              ]}
            />
          </ChartCard>

          {/* 4. Evolución */}
          {monthly ? (
            <ChartCard
              title="Consultas nuevas, mes a mes"
              subtitle="Ver como tabla para visitas y cierres de cada mes"
              table={{
                head: ['Mes', 'Consultas', 'Visitas', 'Cierres'],
                rows: months.map((m) => {
                  const [y, mm] = m.mes.split('-').map(Number);
                  return [`${MESES[mm - 1]} ${y}`, m.nuevos, m.visitas, m.cierres];
                }),
              }}
            >
              <ColumnChart
                data={months.map((m) => {
                  const [y, mm] = m.mes.split('-').map(Number);
                  return { label: MESES[mm - 1], tooltip: `${MESES[mm - 1]} ${y} · ${m.visitas} visitas · ${m.cierres} cierres`, value: m.nuevos };
                })}
                unit="consultas"
              />
            </ChartCard>
          ) : (
            <ChartCard
              title="Consultas recibidas, por día"
              subtitle="Personas distintas que te escribieron cada día"
              table={{
                head: ['Día', 'Personas', 'Mensajes', 'Consultas nuevas'],
                rows: perDay.map((d) => [dayLabel(d.dia, false), d.escribieron, d.mensajes, d.nuevos]),
              }}
            >
              <ColumnChart
                data={perDay.map((d) => ({ label: dayLabel(d.dia), tooltip: dayLabel(d.dia, false), value: d.escribieron }))}
                unit="personas"
                labelEvery={perDay.length > 14 ? 7 : 1}
              />
            </ChartCard>
          )}

          {/* 5. Origen y búsqueda */}
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="De dónde vienen las consultas"
              subtitle="Consultas nuevas del período · al lado, cuántas cerraron"
              table={{
                head: ['Origen', 'Consultas', 'Cierres'],
                rows: origen.map((o) => {
                  const key = Object.keys(rend?.origen_nuevos ?? {}).find((k) => (CHANNEL_LABEL[k as Channel] ?? k) === o.label) ?? '';
                  return [o.label, o.value, Number(cierresOrigen[key] ?? 0)];
                }),
              }}
            >
              {origen.length ? (
                <BarList
                  unit="consultas"
                  data={origen.map((o) => {
                    const key = Object.keys(rend?.origen_nuevos ?? {}).find((k) => (CHANNEL_LABEL[k as Channel] ?? k) === o.label) ?? '';
                    const c = Number(cierresOrigen[key] ?? 0);
                    return { ...o, detail: c ? `${c} cierres` : undefined };
                  })}
                />
              ) : (
                <p className="py-6 text-center text-sm text-slate-500">Sin consultas nuevas en el período.</p>
              )}
            </ChartCard>

            <ChartCard
              title="Qué buscan (etiquetas)"
              subtitle="Clientes activos con cada etiqueta (toda la base)"
              table={{ head: ['Etiqueta', 'Activos', 'Total'], rows: s.por_etiqueta.map((l) => [l.nombre, l.activos, l.total]) }}
            >
              <BarList
                unit="activos"
                data={[...s.por_etiqueta]
                  .sort((a, b) => b.activos - a.activos)
                  .slice(0, 8)
                  .map((l) => ({ label: l.nombre, value: l.activos, dot: labelColor(l.color, l.nombre), detail: `${l.total.toLocaleString('es-AR')} en total` }))}
              />
            </ChartCard>
          </div>

          {/* 6. Más detalle */}
          <details className="group rounded-md border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Más detalle: etapas de toda la base, días y horarios, registro de mensajes
              <span className="text-xs font-normal text-slate-400 group-open:hidden">ver</span>
              <span className="hidden text-xs font-normal text-slate-400 group-open:inline">ocultar</span>
            </summary>
            <div className="space-y-4 border-t border-slate-200 p-4">
              <ChartCard
                title="Contactos por etapa hoy"
                subtitle={`Toda la base: ${s.total_contactos.toLocaleString('es-AR')} contactos (${s.sin_nombre.toLocaleString('es-AR')} sin nombre)`}
                table={{ head: ['Etapa', 'Contactos'], rows: STAGES.map((st) => [STAGE_LABEL[st], s.por_etapa[st] ?? 0]) }}
              >
                <BarList unit="contactos" data={STAGES.map((st) => ({ label: STAGE_LABEL[st], value: s.por_etapa[st] ?? 0 }))} />
              </ChartCard>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard
                  title="¿Qué días te escriben?"
                  subtitle="Mensajes recibidos en el período"
                  table={{ head: ['Día', 'Mensajes'], rows: (s.por_dia_semana ?? []).map((v, i) => [DOW_FULL[i], v]) }}
                >
                  <ColumnChart data={(s.por_dia_semana ?? []).map((v, i) => ({ label: DOW[i], tooltip: DOW_FULL[i], value: v }))} unit="mensajes" height={140} />
                </ChartCard>
                <ChartCard
                  title="¿A qué hora te escriben?"
                  subtitle="Mensajes recibidos, hora de Argentina"
                  table={{ head: ['Hora', 'Mensajes'], rows: (s.por_hora ?? []).map((v, h) => [`${h}:00 a ${h}:59`, v]) }}
                >
                  <ColumnChart
                    data={(s.por_hora ?? []).map((v, h) => ({ label: `${h}`, tooltip: `De ${h}:00 a ${h}:59`, value: v }))}
                    unit="mensajes"
                    height={140}
                    labelEvery={3}
                  />
                </ChartCard>
              </div>
          {/* Registro de actividad */}
          <section className="rounded-md border border-slate-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Registro de actividad</h3>
                <p className="text-xs text-slate-500">
                  {filteredActivity.length.toLocaleString('es-AR')} mensajes del período{activity.length >= 2000 ? ' (los 2.000 más recientes)' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={actQuery}
                    onChange={(e) => setActQuery(e.target.value)}
                    placeholder="Filtrar…"
                    className="w-40 rounded-lg border border-slate-300 py-1 pl-7 pr-2 text-xs outline-none focus:border-slate-500"
                  />
                </div>
                <button
                  onClick={exportCsv}
                  disabled={!filteredActivity.length}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" /> Exportar CSV
                </button>
              </div>
            </div>
            <div className="thin-scroll max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">Fecha</th>
                    <th className="py-1.5 pr-3 font-medium">Contacto</th>
                    <th className="py-1.5 pr-3 font-medium">Quién</th>
                    <th className="py-1.5 pr-3 font-medium">Mensaje</th>
                    <th className="py-1.5 pr-3 font-medium">Etapa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredActivity.slice(0, 300).map((a, i) => (
                    <tr key={`${a.ts}-${i}`}>
                      <td className="py-1.5 pr-3 whitespace-nowrap text-slate-500">{dateTime(a.ts)}</td>
                      <td className="py-1.5 pr-3">
                        <span className="block max-w-[10rem] truncate">{a.display_name}</span>
                        <span className="text-[10px] text-slate-400">{formatPhone(a.phone)}</span>
                      </td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        {a.direction === 'inbound' ? (
                          <span className="inline-flex items-center gap-1"><ArrowDownLeft className="h-3 w-3" /> Cliente</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500"><ArrowUpRight className="h-3 w-3" /> Vos</span>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        <span className="line-clamp-2 max-w-md">{a.body || <span className="text-slate-400">—</span>}</span>
                      </td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{STAGE_LABEL[a.stage] ?? a.stage}</td>
                    </tr>
                  ))}
                  {!filteredActivity.length && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        Sin actividad registrada en este período
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {filteredActivity.length > 300 && (
                <p className="mt-2 text-center text-[11px] text-slate-400">Se muestran 300 en pantalla; el CSV incluye todos.</p>
              )}
            </div>
          </section>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
