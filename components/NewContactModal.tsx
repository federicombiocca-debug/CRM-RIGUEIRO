'use client';

import Select from './ui/Select';
import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import Modal from './Modal';
import LabelChip from './LabelChip';
import { DEFAULT_AREA_CODE, formatPhone, normalizePhone } from '@/lib/phone';
import { createContact, DuplicatePhoneError } from '@/lib/data';
import { CHANNELS, CHANNEL_LABEL, STAGES, STAGE_LABEL, type Channel, type Label, type Stage } from '@/lib/types';

interface Props {
  labels: Label[];
  onClose: () => void;
  onCreated: (id: string) => void;
  onOpenExisting: (id: string) => void;
}

export default function NewContactModal({ labels, onClose, onCreated, onOpenExisting }: Props) {
  const [name, setName] = useState('');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [stage, setStage] = useState<Stage>('nuevo');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existingId, setExistingId] = useState<string | null>(null);

  const phone = normalizePhone(phoneRaw);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!phone) {
      setError('El teléfono no es válido.');
      return;
    }
    setBusy(true);
    setError('');
    setExistingId(null);
    try {
      const id = await createContact({ phone, name, stage, channel, labelIds, note });
      onCreated(id);
    } catch (err) {
      if (err instanceof DuplicatePhoneError) {
        setError('Ya tenés un contacto con ese teléfono.');
        setExistingId(err.existingId);
      } else {
        setError((err as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) => setLabelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <Modal
      title="Nuevo contacto"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-[13px] text-ink-2 hover:bg-sunken">
            Cancelar
          </button>
          <button
            form="new-contact"
            type="submit"
            disabled={busy || !phone}
            className="flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-[13px] font-medium text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 spin" />} Guardar
          </button>
        </>
      }
    >
      <form id="new-contact" onSubmit={onSubmit} className="space-y-4">
        <label className="block text-[13px]">
          <span className="text-ink-2">Nombre</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Laura Gómez"
            className="mt-1 w-full rounded-lg ring-1 ring-line-strong px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </label>

        <label className="block text-[13px]">
          <span className="text-ink-2">Teléfono (celular)</span>
          <input
            value={phoneRaw}
            onChange={(e) => setPhoneRaw(e.target.value)}
            inputMode="tel"
            placeholder={`Ej: ${DEFAULT_AREA_CODE} 555-1234 o +54 9 11 4444-5555`}
            className="mt-1 w-full rounded-lg ring-1 ring-line-strong px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          {phoneRaw && (
            <span className={`mt-1 block text-[12px] ${phone ? 'text-ok' : 'text-bad'}`}>
              {phone ? `Se guardará como ${formatPhone(phone)}` : 'Número incompleto o no reconocido'}
            </span>
          )}
        </label>

        <div className="grid grid-cols-2 gap-3 text-[13px]">
          <div className="block">
            <span className="text-ink-2">Etapa</span>
            <div className="mt-1">
              <Select value={stage} onChange={(v) => setStage(v as Stage)} options={STAGES.map((x) => ({ value: x, label: STAGE_LABEL[x] }))} />
            </div>
          </div>
          <div className="block">
            <span className="text-ink-2">Origen</span>
            <div className="mt-1">
              <Select value={channel} onChange={(v) => setChannel(v as Channel)} options={CHANNELS.map((x) => ({ value: x, label: CHANNEL_LABEL[x] }))} />
            </div>
          </div>
        </div>

        {labels.length > 0 && (
          <div className="text-[13px]">
            <span className="text-ink-2">Etiquetas</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {labels.map((l) => (
                <LabelChip key={l.id} label={l} active={labelIds.includes(l.id)} onClick={() => toggle(l.id)} />
              ))}
            </div>
          </div>
        )}

        <label className="block text-[13px]">
          <span className="text-ink-2">Qué busca (opcional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Ej: PH con patio, hasta USD 120.000"
            className="mt-1 w-full rounded-lg ring-1 ring-line-strong px-3 py-2 outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </label>

        {error && (
          <div className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">
            {error}{' '}
            {existingId && (
              <button type="button" onClick={() => onOpenExisting(existingId)} className="font-medium text-brand-800 hover:text-brand-900">
                Abrir su ficha
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
