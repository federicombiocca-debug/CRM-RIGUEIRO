'use client';

import { useState } from 'react';
import Modal from './Modal';
import Select from './ui/Select';
import { AutoTextarea, fieldClass } from './ui/Input';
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

const input = `${fieldClass} h-8`;
const lbl = 'block text-[12px] font-medium text-ink-2';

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
          <button onClick={onClose} className="rounded-md px-3 py-1.5 text-[13px] text-ink-2 hover:text-ink">
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={busy}
            className="rounded-md bg-brand-900 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-brand-800 disabled:opacity-40"
          >
            {initial ? 'Guardar' : 'Guardar y ver candidatos'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <p className="rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div className={lbl}>
            Operación
            <div className="mt-1">
              <Select value={operation} onChange={(v) => setOperation(v)} options={OPERATIONS.map((o) => ({ value: o, label: o === 'venta' ? 'Venta' : OPERATION_LABEL[o] }))} />
            </div>
          </div>
          <div className={lbl}>
            Tipo
            <div className="mt-1">
              <Select value={type} onChange={(v) => setType(v)} options={PROP_TYPES.map((t) => ({ value: t, label: PROP_TYPE_LABEL[t] }))} />
            </div>
          </div>
          <div className={lbl}>
            Ambientes
            <div className="mt-1">
              <Select
                value={rooms}
                onChange={(v) => setRooms(v)}
                options={[{ value: '', label: '—' }, ...[1, 2, 3, 4, 5, 6].map((r) => ({ value: String(r), label: r === 1 ? '1 (monoambiente)' : r === 6 ? '6 o más' : String(r) }))]}
              />
            </div>
          </div>
          <div className={lbl}>
            Zona
            <div className="mt-1">
              <Select value={zone} onChange={(v) => setZone(v)} options={[{ value: '', label: '—' }, ...ZONES.map((z) => ({ value: z, label: z }))]} />
            </div>
          </div>
          <div className={`${lbl} col-span-2`}>
            Precio
            <div className="mt-1 flex gap-2">
              <div className="w-24">
                <Select value={currency} onChange={(v) => setCurrency(v)} options={[{ value: 'USD' as Currency, label: 'USD' }, { value: 'ARS' as Currency, label: 'ARS' }]} />
              </div>
              <input
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))}
                placeholder="Ej. 95000"
                className={`${input} num`}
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
          <div className="mt-1">
            <AutoTextarea value={message} onChange={(e) => setMessage(e.target.value)} minRows={3} maxRows={8} placeholder={autoMessage} />
          </div>
        </label>
        {!message && <p className="text-[12px] text-ink-3">Si lo dejás vacío se usa el texto de ejemplo de arriba.</p>}
      </div>
    </Modal>
  );
}
