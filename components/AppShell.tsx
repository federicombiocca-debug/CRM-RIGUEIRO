'use client';

import { motion } from 'framer-motion';
import {
  ChevronDown,
  FileUp,
  LogOut,
  MessageCircle,
  MessageSquareText,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import CommandPalette from './CommandPalette';
import { sendCommand } from '@/lib/commands';
export { sendCommand, type CrmCommand } from '@/lib/commands';
import Popover, { MenuItem, MenuSeparator } from './ui/Popover';
import { SPRING } from './ui/motion';
import { cn } from './ui/cn';

export type Section = 'contactos' | 'propiedades' | 'metricas';

const NAV: { id: Section; label: string; href: string }[] = [
  { id: 'contactos', label: 'Contactos', href: '/' },
  { id: 'propiedades', label: 'Propiedades', href: '/propiedades' },
  { id: 'metricas', label: 'Métricas', href: '/estadisticas' },
];

export type WaState = 'open' | 'connecting' | 'close' | 'none' | 'error' | null;

interface Props {
  active: Section;
  children: ReactNode;
  /** Acción principal a la derecha (ej. "Nuevo contacto") */
  primary?: ReactNode;
  /** Qué hace "Sincronizar" en esta pantalla */
  onSync?: () => void;
  syncLabel?: string;
  waState?: WaState;
  /** Altura completa sin scroll de página (vista dividida) */
  fullHeight?: boolean;
}

export default function AppShell({ active, children, primary, onSync, syncLabel = 'Sincronizar', waState, fullHeight }: Props) {
  const [email, setEmail] = useState('');
  const [palette, setPalette] = useState(false);
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    supabase()
      .auth.getSession()
      .then(({ data }) => setEmail(data.session?.user.email ?? ''));
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={cn('flex flex-col', fullHeight ? 'h-screen overflow-hidden' : 'min-h-screen')}>
      <header className="sticky top-0 z-30 shrink-0 bg-navbar text-white shadow-[0_1px_0_rgb(255_255_255/0.04),0_2px_8px_rgb(11_34_53/0.18)]">
        <div className="mx-auto flex h-[52px] w-full max-w-[1440px] items-center gap-2 px-3 sm:gap-3 sm:px-4 lg:gap-6 lg:px-8">
          <a href="/" className="flex shrink-0 items-center" aria-label="Rigueiro — inicio">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/iso-crema.png" alt="" className="h-6 w-auto md:hidden" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-crema.png" alt="Rigueiro Negocios Inmobiliarios" className="hidden h-[22px] w-auto md:block" />
          </a>
          <span className="hidden h-5 w-px bg-white/15 md:block" />

          <nav className="flex h-full items-stretch" aria-label="Secciones">
            {NAV.map((n) => {
              const on = n.id === active;
              return (
                <a
                  key={n.id}
                  href={n.href}
                  aria-current={on ? 'page' : undefined}
                  className={cn(
                    'relative flex items-center px-1.5 text-[12.5px] transition-colors duration-150 sm:px-3 sm:text-[13px]',
                    on ? 'font-medium text-white' : 'text-slate-300/75 hover:text-white',
                  )}
                >
                  {n.label}
                  {on && <motion.span layoutId="nav-active" transition={SPRING} className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-[#60a5fa] sm:inset-x-3" />}
                </a>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-1 sm:gap-1.5">
            <button
              onClick={() => setPalette(true)}
              className="hidden h-8 items-center gap-2 rounded-lg border border-white/15 bg-white/10 pl-2.5 pr-1.5 text-[12.5px] text-slate-200 transition-colors hover:bg-white/15 hover:text-white md:flex"
            >
              <Search className="h-3.5 w-3.5" />
              Buscar o ir a…
              <kbd className="ml-3 rounded border border-white/15 bg-white/15 px-1.5 font-mono text-[10.5px] text-slate-100">{isMac ? '⌘' : 'Ctrl'} K</kbd>
            </button>
            <button
              onClick={() => setPalette(true)}
              className="flex h-8 w-7 items-center justify-center rounded-md text-white/70 hover:bg-white/10 md:hidden"
              aria-label="Buscar"
            >
              <Search className="h-4 w-4" />
            </button>

            {waState && waState !== 'open' && (
              <button
                onClick={() => sendCommand({ type: 'whatsapp' })}
                className="flex h-7 items-center gap-1.5 rounded-md bg-[#c2493d]/20 px-2 text-[12px] text-[#ffd9d4] ring-1 ring-inset ring-[#c2493d]/40 transition-colors hover:bg-[#c2493d]/30"
                title="Los mensajes nuevos no están entrando al CRM"
              >
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ff8a7d] opacity-70" />
                  <span className="relative h-1.5 w-1.5 rounded-full bg-[#ff8a7d]" />
                </span>
                <span className="hidden lg:inline">WhatsApp desconectado</span>
              </button>
            )}

            {primary}

            <Popover
              align="end"
              className="w-64"
              trigger={({ open, toggle }) => (
                <button
                  onClick={toggle}
                  className={cn(
                    'flex h-8 items-center gap-1.5 rounded-md pl-1 pr-1.5 text-white/75 transition-colors hover:bg-white/10 hover:text-white',
                    open && 'bg-white/10 text-white',
                  )}
                  aria-label="Cuenta y herramientas"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2563eb] text-[11px] font-semibold uppercase text-white ring-2 ring-white/15">
                    {email ? email[0] : 'R'}
                  </span>
                  <ChevronDown className={cn('hidden h-3.5 w-3.5 transition-transform duration-200 sm:block', open && 'rotate-180')} />
                </button>
              )}
            >
              {(close) => (
                <div className="p-1">
                  <div className="px-2 pb-2 pt-1.5">
                    <p className="micro">Sesión</p>
                    <p className="mt-0.5 truncate text-[12.5px] text-ink-2">{email || '—'}</p>
                  </div>
                  <MenuSeparator />
                  <MenuItem icon={<FileUp className="h-4 w-4" />} onClick={() => (close(), sendCommand({ type: 'import' }))}>
                    Importar contactos
                  </MenuItem>
                  <MenuItem icon={<MessageSquareText className="h-4 w-4" />} onClick={() => (close(), sendCommand({ type: 'template' }))}>
                    Editar mensaje base
                  </MenuItem>
                  <MenuItem
                    icon={<MessageCircle className="h-4 w-4" />}
                    onClick={() => (close(), sendCommand({ type: 'whatsapp' }))}
                    hint={
                      waState === 'open' ? (
                        <span className="flex items-center gap-1 text-ok">
                          <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                          conectado
                        </span>
                      ) : undefined
                    }
                  >
                    Conectar WhatsApp
                  </MenuItem>
                  {onSync && (
                    <MenuItem icon={<RefreshCw className="h-4 w-4" />} onClick={() => (close(), onSync())}>
                      {syncLabel}
                    </MenuItem>
                  )}
                  <MenuSeparator />
                  <MenuItem icon={<LogOut className="h-4 w-4" />} onClick={() => void supabase().auth.signOut()}>
                    Salir
                  </MenuItem>
                </div>
              )}
            </Popover>
          </div>
        </div>
      </header>

      <main className={cn('mx-auto w-full max-w-[1440px] px-4 lg:px-8', fullHeight ? 'flex min-h-0 flex-1 flex-col' : 'flex-1')}>{children}</main>

      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
