'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, BarChart3, Download, Info, Loader2, RefreshCw, Search } from 'lucide-react';
import { BarList, ChartCard, ColumnChart, KpiTile } from './Charts';
import { fetchActivity, fetchStats, type ActivityRow, type Stats } from '@/lib/data';
import { dateTime, labelColor } from '@/lib/format';
import { formatPhone } from '@/lib/phone';
import { CHANNELS, CHANNEL_LABEL, STAGES, STAGE_LABEL } from '@/lib/types';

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

const PRESETS = [
  { key: '7', label: '7 días', days: 7 },
  { key: '30', label: '30 días', days: 30 },
  { key: '90', label: '90 días', days: 90 },
  { key: 'custom', label: 'Personalizado', days: 0 },
];

export default function StatsView({ onSignOut }: { onSignOut: () => void }) {
  const [preset, setPreset] = useState('30');
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(ymd(new Date()));
  const [stats, setStats] = useState<Stats | null>(null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [actQuery, setActQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function choosePreset(key: string) {
    setPreset(key);
    const p = PRESETS.find((x) => x.key === key);
    if (p && p.days) {
      setFrom(daysAgo(p.days - 1));
      setTo(ymd(new Date()));
    }
  }

  const load = () => {
    setLoading(true);
    setError('');
    Promise.all([fetchStats(from, to), fetchActivity(from, to, 2000)])
      .then(([s, a]) => {
        setStats(s);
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
  const weekly = perDay.length > 120;
  const series = weekly
    ? Array.from({ length: Math.ceil(perDay.length / 7) }, (_, w) => {
        const chunk = perDay.slice(w * 7, w * 7 + 7);
        return {
          dia: chunk[0].dia,
          escribieron: chunk.reduce((a, c) => a + c.escribieron, 0),
          mensajes: chunk.reduce((a, c) => a + c.mensajes, 0),
          nuevos: chunk.reduce((a, c) => a + c.nuevos, 0),
        };
      })
    : perDay;
  const labelEvery = weekly ? 4 : perDay.length > 60 ? 14 : perDay.length > 14 ? 7 : 1;

  const firstMsg = s?.primer_mensaje ? new Date(s.primer_mensaje) : null;
  const partial = s && (!firstMsg || ymd(firstMsg) > s.desde);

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

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <a href="/" className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a contactos
          </a>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <BarChart3 className="h-5 w-5" /> Métricas
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                onClick={() => choosePreset(p.key)}
                className={`rounded-md px-3 py-1 whitespace-nowrap ${preset === p.key ? 'bg-white font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-1 text-sm">
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1" />
              <span className="text-slate-400">a</span>
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1" />
            </div>
          )}
          <button onClick={load} className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50" aria-label="Actualizar" title="Actualizar">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
          <button onClick={onSignOut} className="hidden text-xs text-slate-500 underline sm:block">
            Salir
          </button>
        </div>
      </header>

      {error && <p className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
      {!s && loading && (
        <div className="flex justify-center py-20 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      )}

      {s && (
        <>
          {partial && (
            <p className="flex items-start gap-2 rounded-lg bg-sky-50 px-4 py-2 text-xs text-sky-800">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {firstMsg
                ? `Los mensajes se registran desde el ${firstMsg.toLocaleDateString('es-AR')}. Antes de esa fecha, las cifras de mensajes aparecen en cero.`
                : 'Todavía no se registró ningún mensaje. Las cifras de mensajes empiezan a sumarse con el próximo que te escriban.'}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile label="Contactos en la base" value={s.total_contactos} hint={`${s.sin_nombre.toLocaleString('es-AR')} sin nombre todavía`} />
            <KpiTile label="Leads nuevos" value={s.nuevos} hint={`${s.escribieron.toLocaleString('es-AR')} personas te escribieron`} />
            <KpiTile
              label="Tasa de respuesta"
              value={s.tasa_respuesta === null ? '—' : `${String(s.tasa_respuesta).replace('.', ',')} %`}
              hint={`${s.respondidos.toLocaleString('es-AR')} de ${s.escribieron.toLocaleString('es-AR')} respondidos en 7 días`}
            />
            <KpiTile
              label="Primera respuesta"
              value={minutes(s.primera_respuesta_min_mediana)}
              hint={`mediana · promedio ${minutes(s.primera_respuesta_min_promedio)}`}
            />
            <KpiTile label="Activos con búsqueda" value={s.activos_con_busqueda} hint="No cerrados ni fríos, con etiqueta o nota" />
            <KpiTile label="Esperan tu respuesta" value={s.esperando_respuesta} hint="Te escribieron después de tu último mensaje" />
            <KpiTile label="Mensajes recibidos" value={s.mensajes_recibidos} hint="en el período" />
            <KpiTile label="Mensajes enviados" value={s.mensajes_enviados} hint="en el período" />
          </div>

          <ChartCard
            title={weekly ? 'Consultas recibidas, por semana' : 'Consultas recibidas, por día'}
            subtitle="Personas distintas que te escribieron (cada una cuenta una vez por día)"
            table={{
              head: [weekly ? 'Semana desde' : 'Día', 'Personas', 'Mensajes', 'Leads nuevos'],
              rows: series.map((d) => [dayLabel(d.dia, false), d.escribieron, d.mensajes, d.nuevos]),
            }}
          >
            <ColumnChart
              data={series.map((d) => ({
                label: dayLabel(d.dia),
                tooltip: weekly ? `Semana del ${dayLabel(d.dia, false)}` : dayLabel(d.dia, false),
                value: d.escribieron,
              }))}
              unit="personas"
              labelEvery={labelEvery}
            />
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Embudo de ventas"
              subtitle="Contactos en cada etapa (toda la base)"
              table={{ head: ['Etapa', 'Contactos'], rows: STAGES.map((st) => [STAGE_LABEL[st], s.por_etapa[st] ?? 0]) }}
            >
              <BarList unit="contactos" data={STAGES.map((st) => ({ label: STAGE_LABEL[st], value: s.por_etapa[st] ?? 0 }))} />
            </ChartCard>

            <ChartCard
              title="Origen de los leads"
              subtitle="De dónde vino cada contacto (toda la base)"
              table={{ head: ['Origen', 'Contactos'], rows: CHANNELS.map((c) => [CHANNEL_LABEL[c], s.por_canal[c] ?? 0]) }}
            >
              <BarList
                unit="contactos"
                data={CHANNELS.map((c) => ({ label: CHANNEL_LABEL[c], value: s.por_canal[c] ?? 0 })).sort((a, b) => b.value - a.value)}
              />
            </ChartCard>
          </div>

          <ChartCard
            title="Tipo de búsqueda (etiquetas)"
            subtitle="Contactos con cada etiqueta · al pasar el mouse: cuántos siguen activos"
            table={{ head: ['Etiqueta', 'Contactos', 'Activos'], rows: s.por_etiqueta.map((l) => [l.nombre, l.total, l.activos]) }}
          >
            <BarList
              unit="contactos"
              data={s.por_etiqueta.map((l) => ({
                label: l.nombre,
                value: l.total,
                dot: labelColor(l.color, l.nombre),
                detail: `${l.activos.toLocaleString('es-AR')} activos`,
              }))}
            />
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
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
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
        </>
      )}
    </div>
  );
}
