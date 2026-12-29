'use client';

import { Search, UserX, X } from 'lucide-react';
import LabelChip from './LabelChip';
import { STAGES, STAGE_LABEL, type Label, type Stage } from '@/lib/types';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  stages: Stage[];
  onToggleStage: (s: Stage) => void;
  onClearStages: () => void;
  unnamed: boolean;
  onUnnamed: (v: boolean) => void;
  labels: Label[];
  selectedLabelIds: string[];
  onToggleLabel: (id: string) => void;
  onClearLabels: () => void;
}

export default function Filters(p: Props) {
  const chip = (active: boolean) =>
    `rounded-full px-2.5 py-1 text-xs ring-1 ring-inset whitespace-nowrap ${
      active ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200 hover:ring-slate-400'
    }`;

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          placeholder="Buscar por nombre, teléfono o nota..."
          className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-9 text-sm outline-none focus:border-slate-500"
        />
        {p.query && (
          <button
            onClick={() => p.onQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
            aria-label="Borrar búsqueda"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-slate-500">Etapa:</span>
        <button type="button" onClick={p.onClearStages} className={chip(p.stages.length === 0)}>
          Todas
        </button>
        {STAGES.map((s) => (
          <button key={s} type="button" onClick={() => p.onToggleStage(s)} className={chip(p.stages.includes(s))} aria-pressed={p.stages.includes(s)}>
            {STAGE_LABEL[s]}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-slate-200" />
        <button
          type="button"
          onClick={() => p.onUnnamed(!p.unnamed)}
          className={`${chip(p.unnamed)} inline-flex items-center gap-1`}
          aria-pressed={p.unnamed}
          title="Contactos a los que todavía no les pusiste nombre"
        >
          <UserX className="h-3 w-3" /> Sin nombre / no agendado
        </button>
      </div>

      {p.labels.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-500">Etiquetas:</span>
          {p.labels.map((l) => (
            <LabelChip key={l.id} label={l} active={p.selectedLabelIds.includes(l.id)} onClick={() => p.onToggleLabel(l.id)} />
          ))}
          {p.selectedLabelIds.length > 0 && (
            <button onClick={p.onClearLabels} className="ml-1 text-xs text-slate-500 underline hover:text-slate-800">
              Quitar filtro
            </button>
          )}
          {p.selectedLabelIds.length > 1 && <span className="text-xs text-slate-400">(deben tener todas las seleccionadas)</span>}
        </div>
      )}
    </section>
  );
}
