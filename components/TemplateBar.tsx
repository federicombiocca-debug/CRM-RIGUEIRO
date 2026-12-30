'use client';

import { useRef } from 'react';
import { applyTemplate } from '@/lib/format';
import { AutoTextarea } from './ui/Input';

interface Props {
  value: string;
  onChange: (v: string) => void;
}

const VARIABLES = [
  { tag: '{nombre}', label: 'nombre', help: 'Primer nombre del cliente' },
  { tag: '{nombre_completo}', label: 'nombre completo', help: 'Nombre y apellido' },
];

export default function TemplateBar({ value, onChange }: Props) {
  const wrap = useRef<HTMLDivElement>(null);

  function insert(tag: string) {
    const el = wrap.current?.querySelector('textarea');
    if (!el) return onChange(value + tag);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + tag + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  }

  const preview = applyTemplate(value, { display_name: 'Laura Gómez', phone: '' });

  return (
    <div ref={wrap} className="space-y-3">
      <AutoTextarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        minRows={3}
        maxRows={10}
        placeholder="Hola {nombre}, ingresó un 2 ambientes que te puede interesar…"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[12px] text-ink-3">Insertar:</span>
        {VARIABLES.map((v) => (
          <button
            key={v.tag}
            type="button"
            onClick={() => insert(v.tag)}
            title={v.help}
            className="inline-flex h-6 items-center rounded-full bg-brand-50 px-2 text-[11.5px] font-medium text-brand-800 ring-1 ring-inset ring-brand-100 transition-colors hover:bg-brand-100"
          >
            + {v.label}
          </button>
        ))}
      </div>
      {value.trim() && (
        <div className="rounded-lg bg-sunken p-3">
          <p className="micro mb-1">Así lo recibe Laura</p>
          <p className="text-[13px] leading-relaxed text-ink-2">{preview}</p>
        </div>
      )}
    </div>
  );
}
