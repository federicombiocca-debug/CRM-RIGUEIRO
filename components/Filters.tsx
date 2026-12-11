'use client';

import { Search, X } from 'lucide-react';
import LabelChip from './LabelChip';
import { STATUSES, STATUS_LABEL, type ContactStatus, type Label } from '@/lib/types';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  status: ContactStatus | null;
  onStatus: (s: ContactStatus | null) => void;
  labels: Label[];
  selectedLabelIds: string[];
  onToggleLabel: (id: string) => void;
  onClearLabels: () => void;
}

export default function Filters(p: Props) {
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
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

        <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
          <StatusBtn active={p.status === null} onClick={() => p.onStatus(null)}>
            Todos
          </StatusBtn>
          {STATUSES.map((s) => (
            <StatusBtn key={s} active={p.status === s} onClick={() => p.onStatus(s)}>
              {STATUS_LABEL[s]}
            </StatusBtn>
          ))}
        </div>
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
          {p.selectedLabelIds.length > 1 && (
            <span className="text-xs text-slate-400">(deben tener todas las seleccionadas)</span>
          )}
        </div>
      )}
    </section>
  );
}

function StatusBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 rounded-md px-3 py-1 whitespace-nowrap ${active ? 'bg-white font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
    >
      {children}
    </button>
  );
}
