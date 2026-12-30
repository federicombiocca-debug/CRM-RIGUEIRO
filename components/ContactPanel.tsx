'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Check, Copy, History, Home, Loader2, MessageCircle, Plus, StickyNote, Trash2, X } from 'lucide-react';
import NextActionBox from './NextActionBox';
import Select from './ui/Select';
import { AutoTextarea } from './ui/Input';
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
  STAGE_DOT,
  STAGE_LABEL,
  STAGE_PILL,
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
    <div className="thin-scroll flex h-full flex-col overflow-y-auto" aria-label="Ficha del contacto">
        <div className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between border-b border-line bg-white/90 px-5 backdrop-blur">
          <h2 className="micro">Ficha del contacto</h2>
          <div className="flex items-center gap-1">
            {busy && <Loader2 className="h-3.5 w-3.5 spin text-ink-4" />}
            <kbd className="hidden rounded bg-sunken px-1.5 font-mono text-[10.5px] text-ink-3 sm:block">esc</kbd>
            <button onClick={onClose} className="rounded-md p-1 text-ink-3 transition-colors hover:bg-sunken hover:text-ink" aria-label="Cerrar">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {loading || !contact ? (
          error ? (
            <p className="m-5 rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>
          ) : (
            <div className="space-y-4 px-5 py-6">
              <div className="skeleton h-6 w-48" />
              <div className="skeleton h-4 w-32" />
              <div className="skeleton h-16 w-full" />
              <div className="skeleton h-20 w-full" />
              <div className="skeleton h-8 w-2/3" />
            </div>
          )
        ) : (
          <div className="space-y-6 px-5 py-5">
            {error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-[13px] text-bad">{error}</p>}

            {/* Nombre y teléfono */}
            <div className="space-y-2">
              <label className="sr-only">Nombre</label>
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                placeholder={contact.push_name ? `${contact.push_name} (nombre de WhatsApp)` : 'Nombre del cliente'}
                className="tight -mx-2 w-[calc(100%+1rem)] rounded-md bg-transparent px-2 py-1 text-[20px] font-semibold text-ink outline-none ring-inset transition-shadow placeholder:font-normal placeholder:italic placeholder:text-ink-4 hover:ring-1 hover:ring-line-strong focus:ring-2 focus:ring-blue-500/40"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={copyPhone}
                  className="group -ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 font-mono text-[12.5px] text-ink-2 transition-colors hover:bg-sunken hover:text-ink num"
                  title="Copiar teléfono"
                >
                  {formatPhone(contact.phone)}
                  <AnimatePresence mode="wait" initial={false}>
                    {copied ? (
                      <motion.span key="ok" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }}>
                        <Check className="h-3.5 w-3.5 text-ok" />
                      </motion.span>
                    ) : (
                      <motion.span key="cp" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <Copy className="h-3.5 w-3.5 text-ink-4 group-hover:text-ink-3" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
                <button
                  onClick={() => onWrite({ id: contact.id, phone: contact.phone, display_name: displayName || contact.phone })}
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-wa px-3 text-[13px] font-semibold text-white shadow-[var(--shadow-wa)] transition-[background-color,transform] duration-150 hover:bg-wa-hover active:scale-[0.98]"
                >
                  <MessageCircle className="h-4 w-4" /> Escribir
                </button>
              </div>
            </div>

            {/* Próxima acción */}
            <div>
              <h3 className="micro mb-2 flex items-center gap-1.5">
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
                <h3 className="micro mb-2">Etapa</h3>
                <div className="grid grid-cols-3 gap-0.5 rounded-md bg-sunken p-0.5 text-[12.5px] ring-1 ring-inset ring-line">
                  {STAGES.map((st) => (
                    <button
                      key={st}
                      onClick={() => changeStage(st)}
                      className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 transition-all duration-200 ${contact.stage === st ? `border font-semibold shadow-[var(--shadow-xs)] ${STAGE_PILL[st]}` : 'border border-transparent text-slate-500 hover:bg-white hover:text-slate-900'}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[st]}`} />
                      {STAGE_LABEL[st]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="micro mb-2">Origen del lead</h3>
                <Select
                  value={contact.channel}
                  onChange={(v) => changeChannel(v as Channel)}
                  options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))}
                />
              </div>
            </div>

            {/* Propiedades enviadas */}
            {sends.length > 0 && (
              <div>
                <h3 className="micro mb-2 flex items-center gap-1.5">
                  <Home className="h-3.5 w-3.5" /> Propiedades enviadas ({sends.length})
                </h3>
                <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
                  {sends.map((sd) => (
                    <li key={sd.property_id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="truncate">{sd.title}</span>
                      <span className="shrink-0 text-[12px] tabular-nums text-ink-3">{dateTime(sd.sent_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Etiquetas */}
            <div>
              <h3 className="micro mb-2">Etiquetas (tocá para asignar o quitar)</h3>
              <div className="flex flex-wrap gap-1.5">
                {labels.map((l) => (
                  <LabelChip key={l.id} label={l} active={labelIds.includes(l.id)} onClick={() => toggleLabel(l.id)} />
                ))}
                {labels.length === 0 && <p className="text-[13px] text-ink-4">Todavía no hay etiquetas.</p>}
              </div>
              <div className="mt-2 flex gap-2">
                <input
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addNewLabel()}
                  placeholder="Nueva etiqueta (ej. PH)"
                  className="flex-1 rounded-lg ring-1 ring-line-strong px-3 py-1.5 text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  onClick={addNewLabel}
                  disabled={!newLabel.trim()}
                  className="flex items-center gap-1 rounded-lg ring-1 ring-line-strong px-3 py-1.5 text-[13px] hover:bg-sunken disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Agregar
                </button>
              </div>
            </div>

            {/* Notas */}
            <div>
              <h3 className="micro mb-2 flex items-center gap-1.5">
                <StickyNote className="h-3.5 w-3.5" /> Notas
              </h3>
              <AutoTextarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={onNoteKey}
                minRows={2}
                maxRows={8}
                placeholder="Ej: busca 2 ambientes con balcón, zona Güemes, hasta USD 90.000"
              />
              <div className="mt-1 flex justify-end">
                <button
                  onClick={saveNote}
                  disabled={!noteDraft.trim()}
                  className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  Guardar nota
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {notes.map((n) => (
                  <li key={n.id} className="group rounded-lg bg-sunken px-3 py-2 text-[13px]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="whitespace-pre-wrap">{n.body}</p>
                      <button
                        onClick={() => removeNote(n.id)}
                        className="shrink-0 rounded p-1 text-ink-4 hover:bg-white hover:text-bad"
                        aria-label="Borrar nota"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-4">{dateTime(n.created_at)}</p>
                  </li>
                ))}
              </ul>
            </div>

            {/* Conversación */}
            <details className="group">
              <summary className="micro mb-2 flex cursor-pointer list-none items-center gap-1.5 transition-colors hover:text-ink">
                <History className="h-3.5 w-3.5" /> Conversación registrada
                {messages.length > 0 && <span className="tabular-nums">({messages.length}{msgMore ? '+' : ''})</span>}
                <span className="ml-auto text-ink-4 group-open:hidden">ver</span>
                <span className="ml-auto hidden text-ink-4 group-open:inline">ocultar</span>
              </summary>
              {messages.length === 0 && !msgLoading && (
                <p className="rounded-lg bg-sunken px-3 py-2 text-[12px] text-ink-3">
                  Todavía no hay mensajes registrados con este contacto. Los nuevos aparecen acá solos.
                </p>
              )}
              <ol className="thin-scroll max-h-80 space-y-2 overflow-y-auto pr-1">
                {messages.map((m) => {
                  const out = m.direction === 'outbound';
                  return (
                    <li key={m.id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-lg px-3 py-1.5 text-[13px] ${out ? 'bg-brand-50 text-ink' : 'bg-sunken text-ink'}`}>
                        <p className="whitespace-pre-wrap break-words">
                          {m.body || (m.media_type ? `[${m.media_type}]` : <span className="italic text-ink-4">(sin texto)</span>)}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[10px] text-ink-4">
                          {out ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownLeft className="h-3 w-3" />}
                          {out ? 'Vos' : 'Cliente'} · {dateTime(m.ts)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {msgLoading && (
                <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-4">
                  <Loader2 className="h-3 w-3 spin" /> Cargando…
                </p>
              )}
              {msgMore && !msgLoading && (
                <button onClick={loadOlder} className="mt-2 h-7 rounded-md px-2 text-[12px] text-ink-2 transition-colors hover:bg-sunken hover:text-ink">
                  Ver mensajes anteriores
                </button>
              )}
            </details>

            {/* Datos */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg ring-1 ring-line p-3 text-[12px]">
              <dt className="text-ink-3">Último contacto tuyo</dt>
              <dd>{contact.last_contacted_at ? `${relativeDay(contact.last_contacted_at)} · ${dateTime(contact.last_contacted_at)}` : '—'}</dd>
              <dt className="text-ink-3">Último mensaje del cliente</dt>
              <dd>{dateTime(contact.last_inbound_at)}</dd>
              <dt className="text-ink-3">Última interacción</dt>
              <dd>{dateTime(contact.last_interaction_at)}</dd>
              <dt className="text-ink-3">Cargado</dt>
              <dd>{dateTime(contact.created_at)}</dd>
              {contact.push_name && (
                <>
                  <dt className="text-ink-3">Nombre en WhatsApp</dt>
                  <dd>{contact.push_name}</dd>
                </>
              )}
            </dl>

            <button onClick={removeContact} className="flex h-7 items-center gap-1.5 rounded-md px-2 -ml-2 text-[12.5px] text-ink-3 transition-colors hover:bg-bad-soft hover:text-bad">
              <Trash2 className="h-4 w-4" /> Eliminar contacto
            </button>
          </div>
        )}
    </div>
  );
}
