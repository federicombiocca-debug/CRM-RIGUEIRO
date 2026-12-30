'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Copy, History, Home, Loader2, MessageCircle, Plus, StickyNote, Trash2, X } from 'lucide-react';
import NextActionBox from './NextActionBox';
import LabelChip from './LabelChip';
import { formatPhone } from '@/lib/phone';
import { dateTime, relativeDay } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import {
  addNote,
  fetchMessages,
  createLabel,
  deleteContact,
  deleteNote,
  fetchContact,
  fetchContactLabelIds,
  fetchNotes,
  fetchContactSends,
  setContactLabel,
  setNextAction,
  updateContact,
  type ContactSend,
} from '@/lib/data';
import {
  CHANNELS,
  CHANNEL_LABEL,
  STAGES,
  STAGE_LABEL,
  type Channel,
  type Contact,
  type Label,
  type Message,
  type Note,
  type Stage,
} from '@/lib/types';

export interface WriteTarget {
  id: string;
  phone: string;
  display_name: string;
}

interface Props {
  contactId: string;
  labels: Label[];
  onClose: () => void;
  onChanged: (id: string) => void;
  onDeleted: (id: string) => void;
  onLabelCreated: (label: Label) => void;
  onWrite: (target: WriteTarget) => void;
}

export default function ContactPanel({ contactId, labels, onClose, onChanged, onDeleted, onLabelCreated, onWrite }: Props) {
  const [contact, setContact] = useState<Contact | null>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [nameDraft, setNameDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgMore, setMsgMore] = useState(false);
  const [sends, setSends] = useState<ContactSend[]>([]);
  const [actionHint, setActionHint] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    Promise.all([fetchContact(contactId), fetchContactLabelIds(contactId), fetchNotes(contactId), fetchContactSends(contactId)])
      .then(([c, ids, n, sd]) => {
        if (cancelled) return;
        setContact(c);
        setLabelIds(ids);
        setNotes(n);
        setSends(sd);
        setNameDraft(c.name ?? '');
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  // Historial de la conversación (últimos 50, con "ver anteriores") + mensajes nuevos en vivo
  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setMsgLoading(true);
    fetchMessages(contactId, null, 50)
      .then((m) => {
        if (cancelled) return;
        setMessages(m);
        setMsgMore(m.length === 50);
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setMsgLoading(false));

    const ch = supabase()
      .channel(`msgs-${contactId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `contact_id=eq.${contactId}` }, (p) => {
        const m = p.new as Message;
        setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [m, ...prev].sort((a, b) => b.ts.localeCompare(a.ts))));
      })
      .subscribe();
    return () => {
      cancelled = true;
      supabase().removeChannel(ch);
    };
  }, [contactId]);

  async function loadOlder() {
    const last = messages[messages.length - 1];
    if (!last) return;
    setMsgLoading(true);
    try {
      const older = await fetchMessages(contactId, last.ts, 50);
      setMessages((prev) => [...prev, ...older.filter((o) => !prev.some((p) => p.id === o.id))]);
      setMsgMore(older.length === 50);
    } finally {
      setMsgLoading(false);
    }
  }

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function saveName() {
    if (!contact) return;
    const next = nameDraft.trim();
    if (next === (contact.name ?? '')) return;
    await run(async () => {
      await updateContact(contact.id, { name: next || null });
      setContact({ ...contact, name: next || null });
      onChanged(contact.id);
    });
  }

  async function changeStage(stage: Stage) {
    if (!contact || stage === contact.stage) return;
    await run(async () => {
      await updateContact(contact.id, { stage });
      setContact({ ...contact, stage });
      onChanged(contact.id);
      if ((stage === 'contactado' || stage === 'visito' || stage === 'negociacion') && !contact.next_action_at) setActionHint(true);
    });
  }

  async function saveAction(at: string | null, note: string | null) {
    if (!contact) return;
    await run(async () => {
      await setNextAction(contact.id, at, note);
      setContact({ ...contact, next_action_at: at, next_action_note: at ? note?.trim() || null : null });
      setActionHint(false);
      onChanged(contact.id);
    });
  }

  async function completeAction(result: string) {
    if (!contact) return;
    await run(async () => {
      const body = `Hecho: ${contact.next_action_note || 'seguimiento'}${result.trim() ? ` — ${result.trim()}` : ''}`;
      const n = await addNote(contact.id, body);
      setNotes((prev) => [n, ...prev]);
      await setNextAction(contact.id, null, null);
      setContact({ ...contact, next_action_at: null, next_action_note: null });
      setActionHint(true);
      onChanged(contact.id);
    });
  }

  async function changeChannel(channel: Channel) {
    if (!contact || channel === contact.channel) return;
    await run(async () => {
      await updateContact(contact.id, { channel });
      setContact({ ...contact, channel });
      onChanged(contact.id);
    });
  }

  async function toggleLabel(id: string) {
    if (!contact) return;
    const on = !labelIds.includes(id);
    setLabelIds((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)));
    await run(async () => {
      try {
        await setContactLabel(contact.id, id, on);
        onChanged(contact.id);
      } catch (e) {
        setLabelIds((prev) => (on ? prev.filter((x) => x !== id) : [...prev, id]));
        throw e;
      }
    });
  }

  async function addNewLabel() {
    if (!contact || !newLabel.trim()) return;
    await run(async () => {
      const existing = labels.find((l) => l.name.toLowerCase() === newLabel.trim().replace(/^#/, '').toLowerCase());
      const label = existing ?? (await createLabel(newLabel));
      if (!existing) onLabelCreated(label);
      if (!labelIds.includes(label.id)) {
        await setContactLabel(contact.id, label.id, true);
        setLabelIds((prev) => [...prev, label.id]);
        onChanged(contact.id);
      }
      setNewLabel('');
    });
  }

  async function saveNote() {
    if (!contact || !noteDraft.trim()) return;
    await run(async () => {
      const n = await addNote(contact.id, noteDraft);
      setNotes((prev) => [n, ...prev]);
      setNoteDraft('');
    });
  }

  async function removeNote(id: string) {
    await run(async () => {
      await deleteNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    });
  }

  async function removeContact() {
    if (!contact) return;
    if (!window.confirm('¿Eliminar este contacto y sus notas? No se puede deshacer.')) return;
    await run(async () => {
      await deleteContact(contact.id);
      onDeleted(contact.id);
    });
  }

  function copyPhone() {
    if (!contact) return;
    navigator.clipboard?.writeText(`+${contact.phone}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  const onNoteKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveNote();
  };

  const displayName = contact ? contact.name || contact.push_name || '' : '';

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onMouseDown={onClose}>
      <aside
        className="thin-scroll flex h-full w-full max-w-md flex-col overflow-y-auto bg-white shadow-xl"
        onMouseDown={(e) => e.stopPropagation()}
        aria-label="Ficha del contacto"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
          <h2 className="font-semibold">Ficha del contacto</h2>
          <div className="flex items-center gap-2">
            {busy && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            <button onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Cerrar">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {loading || !contact ? (
          <div className="flex flex-1 items-center justify-center text-slate-400">
            {error ? <p className="px-6 text-sm text-red-600">{error}</p> : <Loader2 className="h-6 w-6 animate-spin" />}
          </div>
        ) : (
          <div className="space-y-6 px-5 py-4">
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

            {/* Nombre y teléfono */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-500">Nombre</label>
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                placeholder={contact.push_name ? `${contact.push_name} (nombre de WhatsApp)` : 'Nombre del cliente'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
              />
              <div className="flex items-center justify-between gap-2">
                <button onClick={copyPhone} className="flex items-center gap-1.5 text-sm text-slate-700 hover:text-slate-900" title="Copiar">
                  {formatPhone(contact.phone)}
                  <Copy className="h-3.5 w-3.5 text-slate-400" />
                  {copied && <span className="text-xs text-green-700">Copiado</span>}
                </button>
                <button
                  onClick={() => onWrite({ id: contact.id, phone: contact.phone, display_name: displayName || contact.phone })}
                  className="flex items-center gap-1.5 rounded-lg bg-green-100 px-3 py-1.5 text-sm font-medium text-green-800 ring-1 ring-inset ring-green-200 hover:bg-green-200"
                >
                  <MessageCircle className="h-4 w-4" /> Escribir
                </button>
              </div>
            </div>

            {/* Próxima acción */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <CalendarClock className="h-3.5 w-3.5" /> Próxima acción
              </h3>
              <NextActionBox
                key={contact.next_action_at ?? 'none'}
                at={contact.next_action_at}
                note={contact.next_action_note}
                highlight={actionHint}
                onSave={saveAction}
                onDone={completeAction}
              />
            </div>

            {/* Etapa y origen */}
            <div className="space-y-3">
              <div>
                <h3 className="mb-2 text-xs font-medium text-slate-500">Etapa</h3>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm">
                  {STAGES.map((st) => (
                    <button
                      key={st}
                      onClick={() => changeStage(st)}
                      className={`rounded-md px-2 py-1 ${contact.stage === st ? 'bg-white font-medium shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      {STAGE_LABEL[st]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block text-xs font-medium text-slate-500">
                Origen del lead
                <select
                  value={contact.channel}
                  onChange={(e) => changeChannel(e.target.value as Channel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-normal text-slate-800"
                >
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Propiedades enviadas */}
            {sends.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Home className="h-3.5 w-3.5" /> Propiedades enviadas ({sends.length})
                </h3>
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-sm">
                  {sends.map((sd) => (
                    <li key={sd.property_id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="truncate">{sd.title}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">{dateTime(sd.sent_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Etiquetas */}
            <div>
              <h3 className="mb-2 text-xs font-medium text-slate-500">Etiquetas (tocá para asignar o quitar)</h3>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((l) => (
                  <LabelChip key={l.id} label={l} active={labelIds.includes(l.id)} onClick={() => toggleLabel(l.id)} />
                ))}
                {labels.length === 0 && <p className="text-sm text-slate-400">Todavía no hay etiquetas.</p>}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addNewLabel()}
                  placeholder="Nueva etiqueta (ej. PH)"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500"
                />
                <button
                  onClick={addNewLabel}
                  disabled={!newLabel.trim()}
                  className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Agregar
                </button>
              </div>
            </div>

            {/* Notas */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <StickyNote className="h-3.5 w-3.5" /> Notas
              </h3>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={onNoteKey}
                rows={3}
                placeholder="Ej: busca 2 ambientes con balcón, zona Güemes, hasta USD 90.000"
                className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
              />
              <div className="mt-1 flex justify-end">
                <button
                  onClick={saveNote}
                  disabled={!noteDraft.trim()}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Guardar nota
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {notes.map((n) => (
                  <li key={n.id} className="group rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="whitespace-pre-wrap">{n.body}</p>
                      <button
                        onClick={() => removeNote(n.id)}
                        className="shrink-0 rounded p-1 text-slate-400 hover:bg-white hover:text-red-600"
                        aria-label="Borrar nota"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{dateTime(n.created_at)}</p>
                  </li>
                ))}
              </ul>
            </div>

            {/* Conversación */}
            <details className="group">
              <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900">
                <History className="h-3.5 w-3.5" /> Conversación registrada
                {messages.length > 0 && <span className="tabular-nums">({messages.length}{msgMore ? '+' : ''})</span>}
                <span className="ml-auto text-slate-400 group-open:hidden">ver</span>
                <span className="ml-auto hidden text-slate-400 group-open:inline">ocultar</span>
              </summary>
              {messages.length === 0 && !msgLoading && (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  Todavía no hay mensajes registrados con este contacto. Los nuevos aparecen acá solos.
                </p>
              )}
              <ol className="thin-scroll max-h-80 space-y-2 overflow-y-auto pr-1">
                {messages.map((m) => {
                  const out = m.direction === 'outbound';
                  return (
                    <li key={m.id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-xl px-3 py-1.5 text-sm ${out ? 'bg-green-50 text-slate-800' : 'bg-slate-100 text-slate-800'}`}>
                        <p className="whitespace-pre-wrap break-words">
                          {m.body || (m.media_type ? `[${m.media_type}]` : <span className="italic text-slate-400">(sin texto)</span>)}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400">
                          {out ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownLeft className="h-3 w-3" />}
                          {out ? 'Vos' : 'Cliente'} · {dateTime(m.ts)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {msgLoading && (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-400">
                  <Loader2 className="h-3 w-3 animate-spin" /> Cargando…
                </p>
              )}
              {msgMore && !msgLoading && (
                <button onClick={loadOlder} className="mt-2 text-xs text-slate-600 underline hover:text-slate-900">
                  Ver mensajes anteriores
                </button>
              )}
            </details>

            {/* Datos */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-slate-200 p-3 text-xs">
              <dt className="text-slate-500">Último contacto tuyo</dt>
              <dd>{contact.last_contacted_at ? `${relativeDay(contact.last_contacted_at)} · ${dateTime(contact.last_contacted_at)}` : '—'}</dd>
              <dt className="text-slate-500">Último mensaje del cliente</dt>
              <dd>{dateTime(contact.last_inbound_at)}</dd>
              <dt className="text-slate-500">Última interacción</dt>
              <dd>{dateTime(contact.last_interaction_at)}</dd>
              <dt className="text-slate-500">Cargado</dt>
              <dd>{dateTime(contact.created_at)}</dd>
              {contact.push_name && (
                <>
                  <dt className="text-slate-500">Nombre en WhatsApp</dt>
                  <dd>{contact.push_name}</dd>
                </>
              )}
            </dl>

            <button onClick={removeContact} className="flex items-center gap-1.5 text-sm text-red-600 hover:text-red-700">
              <Trash2 className="h-4 w-4" /> Eliminar contacto
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
