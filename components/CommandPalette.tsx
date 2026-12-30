'use client';

import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  CalendarClock,
  CornerDownLeft,
  FileUp,
  Home,
  MessageCircle,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { fetchContacts, fetchProperties } from '@/lib/data';
import { formatPhone } from '@/lib/phone';
import { propertySummary } from '@/lib/format';
import type { ContactRow, Property } from '@/lib/types';
import { sendCommand } from '@/lib/commands';
import { BASE, EASE } from './ui/motion';

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [props, setProps] = useState<Property[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQ('');
    fetchProperties(false)
      .then(setProps)
      .catch(() => setProps([]));
  }, [open]);

  // Búsqueda de contactos en el servidor (con pausa para no consultar en cada tecla)
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (term.length < 2) {
      setContacts([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      fetchContacts({ labelIds: [], query: term, stages: [], unnamed: false }, null, 8)
        .then(setContacts)
        .catch(() => setContacts([]))
        .finally(() => setSearching(false));
    }, 180);
    return () => clearTimeout(t);
  }, [q, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const run = (fn: () => void) => {
    onClose();
    setTimeout(fn, 60);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div
            className="absolute inset-0 bg-[rgb(15_23_42/0.25)] backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BASE}
            onMouseDown={onClose}
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: EASE }}
            className="relative w-full max-w-[600px] overflow-hidden rounded-xl bg-white shadow-[var(--shadow-overlay)]"
          >
            <Command label="Buscar o ir a" shouldFilter loop className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.04em] [&_[cmdk-group-heading]]:text-ink-4">
              <div className="flex items-center gap-2.5 border-b border-line px-4">
                <Search className="h-4 w-4 shrink-0 text-ink-3" />
                <Command.Input
                  autoFocus
                  value={q}
                  onValueChange={setQ}
                  placeholder="Buscar contactos, propiedades o acciones…"
                  className="h-12 w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-4 focus-visible:outline-none"
                />
                {searching && <RefreshCw className="h-3.5 w-3.5 spin text-ink-4" />}
              </div>
              <Command.List className="thin-scroll max-h-[min(60vh,420px)] overflow-y-auto p-1.5">
                <Command.Empty className="px-3 py-8 text-center text-[13px] text-ink-3">Sin resultados para “{q}”.</Command.Empty>

                {contacts.length > 0 && (
                  <Command.Group heading="Contactos">
                    {contacts.map((c) => (
                      <Item
                        key={c.id}
                        value={`contacto ${c.display_name} ${c.phone} ${c.id}`}
                        icon={<Users className="h-4 w-4" />}
                        onSelect={() => run(() => sendCommand({ type: 'open-contact', id: c.id }))}
                        hint={<span className="font-mono text-[11.5px] num">{formatPhone(c.phone)}</span>}
                      >
                        {c.has_name ? c.display_name : <span className="italic text-ink-3">{c.push_name || 'Sin nombre'}</span>}
                      </Item>
                    ))}
                  </Command.Group>
                )}

                <Command.Group heading="Acciones">
                  <Item icon={<UserPlus className="h-4 w-4" />} value="nuevo contacto agregar" onSelect={() => run(() => sendCommand({ type: 'new-contact' }))}>
                    Nuevo contacto
                  </Item>
                  <Item
                    icon={<RefreshCw className="h-4 w-4" />}
                    value="traer de tokko sincronizar propiedades"
                    onSelect={() => run(() => (window.location.href = '/propiedades?tokko=1'))}
                  >
                    Traer de Tokko
                  </Item>
                  <Item icon={<CalendarClock className="h-4 w-4" />} value="ir a vencidos seguimientos" onSelect={() => run(() => sendCommand({ type: 'view', view: 'vencidos' }))}>
                    Ir a Vencidos
                  </Item>
                  <Item icon={<CalendarClock className="h-4 w-4" />} value="ir a hoy seguimientos del dia" onSelect={() => run(() => sendCommand({ type: 'view', view: 'hoy' }))}>
                    Ir a Seguimientos de hoy
                  </Item>
                  <Item icon={<FileUp className="h-4 w-4" />} value="importar contactos excel csv" onSelect={() => run(() => sendCommand({ type: 'import' }))}>
                    Importar contactos
                  </Item>
                  <Item icon={<MessageCircle className="h-4 w-4" />} value="conectar whatsapp qr" onSelect={() => run(() => sendCommand({ type: 'whatsapp' }))}>
                    Conectar WhatsApp
                  </Item>
                </Command.Group>

                <Command.Group heading="Ir a">
                  <Item icon={<Users className="h-4 w-4" />} value="ir contactos" onSelect={() => run(() => (window.location.href = '/'))}>
                    Contactos
                  </Item>
                  <Item icon={<Home className="h-4 w-4" />} value="ir propiedades" onSelect={() => run(() => (window.location.href = '/propiedades'))}>
                    Propiedades
                  </Item>
                  <Item icon={<BarChart3 className="h-4 w-4" />} value="ir metricas estadisticas" onSelect={() => run(() => (window.location.href = '/estadisticas'))}>
                    Métricas
                  </Item>
                </Command.Group>

                {props.length > 0 && (
                  <Command.Group heading="Propiedades">
                    {props.slice(0, 40).map((p) => (
                      <Item
                        key={p.id}
                        value={`propiedad ${p.title} ${propertySummary(p)} ${p.id}`}
                        icon={<Home className="h-4 w-4" />}
                        onSelect={() => run(() => (window.location.href = `/propiedades?id=${p.id}`))}
                        hint={<span className="num text-[11.5px]">{propertySummary(p)}</span>}
                      >
                        {p.title}
                      </Item>
                    ))}
                  </Command.Group>
                )}
              </Command.List>
              <div className="flex items-center justify-between border-t border-line bg-canvas px-3 py-2 text-[11.5px] text-ink-3">
                <span className="flex items-center gap-1.5">
                  <kbd className="rounded bg-white px-1 font-mono ring-1 ring-line">↑↓</kbd> moverse
                  <kbd className="ml-2 flex items-center rounded bg-white px-1 ring-1 ring-line">
                    <CornerDownLeft className="h-3 w-3" />
                  </kbd>{' '}
                  abrir
                </span>
                <span>
                  <kbd className="rounded bg-white px-1 font-mono ring-1 ring-line">esc</kbd> cerrar
                </span>
              </div>
            </Command>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

function Item({ children, icon, onSelect, value, hint }: { children: ReactNode; icon: ReactNode; onSelect: () => void; value: string; hint?: ReactNode }) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] text-ink-2 transition-colors duration-75 data-[selected=true]:bg-sunken data-[selected=true]:text-ink"
    >
      <span className="text-ink-3">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="ml-3 shrink-0 truncate text-ink-3">{hint}</span>}
    </Command.Item>
  );
}
