'use client';

import { useState } from 'react';
import { CalendarClock, Check } from 'lucide-react';
import { nextActionInfo, quickDate, toLocalInput } from '@/lib/format';

interface Props {
  at: string | null;
  note: string | null;
  highlight?: boolean;
  onSave: (at: string | null, note: string | null) => Promise<void>;
  onDone: (result: string) => Promise<void>;
}

const QUICK: { label: string; days: number }[] = [
  { label: 'Hoy', days: 0 },
  { label: 'Mañana', days: 1 },
  { label: 'En 3 días', days: 3 },
  { label: 'En 1 semana', days: 7 },
  { label: 'En 1 mes', days: 30 },
];

export default function NextActionBox({ at, note, highlight, onSave, onDone }: Props) {
  const [editing, setEditing] = useState(!at);
  const [when, setWhen] = useState(toLocalInput(at));
  const [text, setText] = useState(note ?? '');
  const [result, setResult] = useState('');
  const [closing, setClosing] = useState(false);
  const info = nextActionInfo(at);

  async function save() {
    if (!when) return;
    await onSave(new Date(when).toISOString(), text);
    setEditing(false);
  }

  async function done() {
    await onDone(result);
    setResult('');
    setClosing(false);
    setText('');
    setWhen('');
    setEditing(true);
  }

  if (at && !editing) {
    return (
      <div
        className={`rounded-md border px-3 py-2.5 ${
          info?.overdue ? 'border-transparent bg-bad-soft' : info?.today ? 'border-transparent bg-warn-soft' : 'border-line bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[13px] font-medium tabular-nums ${info?.overdue ? 'text-bad' : 'text-ink'}`}>
              {info?.overdue ? 'Vencida · ' : ''}
              {info?.text}
            </p>
            <p className="mt-0.5 text-[13px] text-ink-2">{note || 'Sin detalle'}</p>
          </div>
          <button onClick={() => setEditing(true)} className="h-6 shrink-0 rounded px-1.5 text-[12px] text-ink-3 transition-colors hover:bg-white hover:text-ink">
            Cambiar
          </button>
        </div>

        {closing ? (
          <div className="mt-2 space-y-2">
            <input
              autoFocus
              value={result}
              onChange={(e) => setResult(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && done()}
              placeholder="¿Cómo te fue? (opcional, queda en notas)"
              className="w-full rounded-md ring-1 ring-inset ring-line-strong px-2.5 py-1.5 text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            <div className="flex gap-2">
              <button onClick={done} className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:bg-accent-hover">
                Guardar y elegir la siguiente
              </button>
              <button onClick={() => setClosing(false)} className="rounded-md px-2 py-1.5 text-[13px] text-ink-3 hover:text-ink">
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              onClick={() => setClosing(true)}
              className="flex items-center gap-1 rounded-md ring-1 ring-inset ring-line-strong bg-white px-2.5 py-1 text-[12px] font-medium text-ink hover:bg-sunken"
            >
              <Check className="h-3.5 w-3.5" /> Hecho
            </button>
            {[1, 3, 7].map((d) => (
              <button
                key={d}
                onClick={() => onSave(quickDate(d), note)}
                className="rounded-md ring-1 ring-inset ring-line-strong bg-white px-2.5 py-1 text-[12px] text-ink-2 hover:bg-sunken"
              >
                Posponer {d === 1 ? '1 día' : `${d} días`}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-2 rounded-md border px-3 py-2.5 ${highlight ? 'border-warn/25 bg-warn-soft' : 'border-line bg-white'}`}>
      {highlight && <p className="text-[12px] font-medium text-warn">Agendá el próximo paso con este cliente.</p>}
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button
            key={q.label}
            onClick={() => setWhen(toLocalInput(quickDate(q.days)))}
            className="rounded-md ring-1 ring-inset ring-line-strong bg-white px-2 py-1 text-[12px] text-ink-2 hover:bg-sunken"
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="rounded-md ring-1 ring-inset ring-line-strong px-2 py-1.5 text-[13px] tabular-nums outline-none focus:ring-2 focus:ring-blue-500/40"
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="Qué hacer (ej. llamar, visita 18 hs)"
          className="min-w-0 flex-1 rounded-md ring-1 ring-inset ring-line-strong px-2.5 py-1.5 text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40"
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={save}
          disabled={!when}
          className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:bg-accent-hover disabled:opacity-40"
        >
          <CalendarClock className="h-4 w-4" /> Agendar
        </button>
        {at && (
          <>
            <button onClick={() => setEditing(false)} className="px-2 py-1.5 text-[13px] text-ink-3 hover:text-ink">
              Cancelar
            </button>
            <button onClick={() => onSave(null, null).then(() => setEditing(true))} className="ml-auto text-[12px] text-bad hover:text-bad">
              Quitar
            </button>
          </>
        )}
      </div>
    </div>
  );
}
