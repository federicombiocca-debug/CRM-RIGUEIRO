'use client';

import { useRef } from 'react';
import { MessageSquareText } from 'lucide-react';
import { applyTemplate } from '@/lib/format';

interface Props {
  value: string;
  onChange: (v: string) => void;
}

const VARIABLES = [
  { tag: '{nombre}', help: 'Primer nombre' },
  { tag: '{nombre_completo}', help: 'Nombre y apellido' },
];

export default function TemplateBar({ value, onChange }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function insert(tag: string) {
    const el = ref.current;
    if (!el) return onChange(value + tag);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + tag + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  }

  const preview = applyTemplate(value, { display_name: 'Laura Gómez', phone: '' });

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquareText className="h-4 w-4" /> Mensaje de la propiedad
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {VARIABLES.map((v) => (
            <button
              key={v.tag}
              type="button"
              onClick={() => insert(v.tag)}
              title={v.help}
              className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 hover:bg-slate-200"
            >
              + {v.tag}
            </button>
          ))}
        </div>
      </div>
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder="Hola {nombre}, ingresó un 2 ambientes que te puede interesar..."
        className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
      />
      {value.trim() && (
        <p className="mt-2 line-clamp-2 text-xs text-slate-500">
          <span className="font-medium text-slate-600">Vista previa:</span> {preview}
        </p>
      )}
    </section>
  );
}
