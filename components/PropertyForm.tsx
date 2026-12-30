'use client';

import { useState } from 'react';
import Modal from './Modal';
import { saveProperty, type PropertyInput } from '@/lib/data';
import { defaultPropertyMessage, propertySummary } from '@/lib/format';
import {
  OPERATIONS,
  OPERATION_LABEL,
  PROP_TYPES,
  PROP_TYPE_LABEL,
  ZONES,
  type Currency,
  type Operation,
  type PropType,
  type Property,
} from '@/lib/types';

interface Props {
  initial?: Property | null;
  onClose: () => void;
  onSaved: (p: Property) => void;
}

const input = 'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-slate-500';
const lbl = 'block text-xs text-slate-500';

export default function PropertyForm({ initial, onClose, onSaved }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [operation, setOperation] = useState<Operation>(initial?.operation ?? 'venta');
  const [type, setType] = useState<PropType>(initial?.type ?? 'depto');
  const [rooms, setRooms] = useState<string>(initial?.rooms ? String(initial.rooms) : '');
  const [zone, setZone] = useState(initial?.zone ?? '');
  const [price, setPrice] = useState(initial?.price ? String(Number(initial.price)) : '');
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? 'USD');
  const [link, setLink] = useState(initial?.link ?? '');
  const [message, setMessage] = useState(initial?.message ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const draft = {
    operation,
    type,
    rooms: rooms ? Number(rooms) : null,
    zone: zone || null,
    price: price ? Number(price) : null,
    currency,
    link: link.trim() || null,
  };
  const autoTitle = propertySummary(draft);
  const autoMessage = defaultPropertyMessage(draft);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const payload: PropertyInput = {
        ...draft,
        title: title.trim() || autoTitle || 'Propiedad',
        message: message.trim() || autoMessage,
      };
      onSaved(await saveProperty(payload, initial?.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={initial ? 'Editar propiedad' : 'Nueva propiedad'}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900">
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={busy}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
          >
            {initial ? 'Guardar' : 'Guardar y ver candidatos'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className={lbl}>
            Operación
            <select value={operation} onChange={(e) => setOperation(e.target.value as Operation)} className={`mt-1 ${input}`}>
              {OPERATIONS.map((o) => (
                <option key={o} value={o}>
                  {o === 'venta' ? 'Venta' : OPERATION_LABEL[o]}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Tipo
            <select value={type} onChange={(e) => setType(e.target.value as PropType)} className={`mt-1 ${input}`}>
              {PROP_TYPES.map((t) => (
                <option key={t} value={t}>
                  {PROP_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Ambientes
            <select value={rooms} onChange={(e) => setRooms(e.target.value)} className={`mt-1 ${input} tabular-nums`}>
              <option value="">—</option>
              {[1, 2, 3, 4, 5, 6].map((r) => (
                <option key={r} value={r}>
                  {r === 1 ? '1 (monoambiente)' : r === 6 ? '6 o más' : r}
                </option>
              ))}
            </select>
          </label>
          <label className={lbl}>
            Zona
            <select value={zone} onChange={(e) => setZone(e.target.value)} className={`mt-1 ${input}`}>
              <option value="">—</option>
              {ZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </label>
          <div className={`${lbl} col-span-2`}>
            Precio
            <div className="mt-1 flex gap-2">
              <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
                <option value="USD">USD</option>
                <option value="ARS">ARS</option>
              </select>
              <input
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))}
                placeholder="Ej. 95000"
                className={`${input} tabular-nums`}
              />
            </div>
          </div>
        </div>

        <label className={lbl}>
          Link del aviso (Zonaprop, Tokko, web) — opcional
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" className={`mt-1 ${input}`} />
        </label>
        <label className={lbl}>
          Nombre interno — opcional
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={autoTitle || 'Ej. 2 amb Güemes balcón'} className={`mt-1 ${input}`} />
        </label>
        <label className={lbl}>
          Mensaje para los clientes ({'{nombre}'} se reemplaza solo)
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            placeholder={autoMessage}
            className={`mt-1 ${input} resize-y`}
          />
        </label>
        {!message && <p className="text-xs text-slate-500">Si lo dejás vacío se usa el texto de ejemplo de arriba.</p>}
      </div>
    </Modal>
  );
}
