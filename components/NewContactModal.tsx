'use client';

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
          <button onClick={onClose} className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
            Cancelar
          </button>
          <button
            form="new-contact"
            type="submit"
            disabled={busy || !phone}
            className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
          </button>
        </>
      }
    >
      <form id="new-contact" onSubmit={onSubmit} className="space-y-4">
        <label className="block text-sm">
          <span className="text-slate-600">Nombre</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Laura Gómez"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
          />
        </label>

        <label className="block text-sm">
          <span className="text-slate-600">Teléfono (celular)</span>
          <input
            value={phoneRaw}
            onChange={(e) => setPhoneRaw(e.target.value)}
            inputMode="tel"
            placeholder={`Ej: ${DEFAULT_AREA_CODE} 555-1234 o +54 9 11 4444-5555`}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
          />
          {phoneRaw && (
            <span className={`mt-1 block text-xs ${phone ? 'text-green-700' : 'text-red-600'}`}>
              {phone ? `Se guardará como ${formatPhone(phone)}` : 'Número incompleto o no reconocido'}
            </span>
          )}
        </label>

        <div className="grid grid-cols-2 gap-3 text-sm">
          <label className="block">
            <span className="text-slate-600">Etapa</span>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as Stage)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 outline-none focus:border-slate-500"
            >
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {STAGE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-slate-600">Origen</span>
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 outline-none focus:border-slate-500"
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {labels.length > 0 && (
          <div className="text-sm">
            <span className="text-slate-600">Etiquetas</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {labels.map((l) => (
                <LabelChip key={l.id} label={l} active={labelIds.includes(l.id)} onClick={() => toggle(l.id)} />
              ))}
            </div>
          </div>
        )}

        <label className="block text-sm">
          <span className="text-slate-600">Qué busca (opcional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Ej: PH con patio, hasta USD 120.000"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
          />
        </label>

        {error && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}{' '}
            {existingId && (
              <button type="button" onClick={() => onOpenExisting(existingId)} className="font-medium underline">
                Abrir su ficha
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}
