'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

interface Props {
  children: (session: Session, signOut: () => void) => ReactNode;
}

export default function AuthGate({ children }: Props) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const db = supabase();
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <Centered>
        <h1 className="text-lg font-semibold">Falta configurar Supabase</h1>
        <p className="mt-2 text-[13px] text-ink-2">
          Cargá las variables <code className="rounded bg-sunken px-1">NEXT_PUBLIC_SUPABASE_URL</code> y{' '}
          <code className="rounded bg-sunken px-1">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> en Vercel
          (Settings → Environment Variables) y volvé a publicar.
        </p>
      </Centered>
    );
  }

  if (session === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/iso-azul.png" alt="" className="h-10 w-auto animate-pulse opacity-40" />
      </div>
    );
  }

  if (session) return <>{children(session, () => void supabase().auth.signOut())}</>;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
      if (err) setError(explainError(err.message));
    } catch (e) {
      setError(explainError((e as Error).message));
    }
    setBusy(false);
  }

  return (
    <LoginScreen
      email={email}
      password={password}
      setEmail={setEmail}
      setPassword={setPassword}
      error={error}
      busy={busy}
      onSubmit={onSubmit}
    />
  );
}

function LoginScreen({
  email,
  password,
  setEmail,
  setPassword,
  error,
  busy,
  onSubmit,
}: {
  email: string;
  password: string;
  setEmail: (v: string) => void;
  setPassword: (v: string) => void;
  error: string;
  busy: boolean;
  onSubmit: (e: FormEvent) => void;
}) {
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  useEffect(() => {
    if (error) setShakeKey((k) => k + 1);
  }, [error]);

  return (
    <div className="dot-grid relative flex min-h-screen items-center justify-center px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(60% 50% at 50% 35%, rgb(13 37 55 / 0.06), transparent 70%)' }}
      />
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-[380px]"
      >
        <div className="mb-7 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-azul.png" alt="Rigueiro Negocios Inmobiliarios" className="h-9 w-auto" />
        </div>
        <motion.form
          key={shakeKey}
          onSubmit={onSubmit}
          animate={shakeKey ? { x: [0, -7, 6, -4, 3, 0] } : undefined}
          transition={{ duration: 0.36, ease: 'easeOut' }}
          className="rounded-xl bg-white p-6 shadow-[0_0_0_1px_rgb(15_23_42/0.06),0_1px_2px_rgb(15_23_42/0.04),0_12px_32px_-12px_rgb(15_23_42/0.12)]"
          noValidate
        >
          <h1 className="tight text-[17px] font-semibold text-ink">Ingresar al CRM</h1>
          <p className="mt-1 text-[12.5px] text-ink-3">Acceso interno del equipo Rigueiro.</p>

          <label className="mt-6 block text-[12.5px] font-medium text-ink-2" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setTouched(true)}
            aria-invalid={touched && !emailOk}
            className={`mt-1.5 h-9 w-full rounded-md bg-white px-3 text-[13.5px] outline-none ring-1 ring-inset transition-shadow placeholder:text-ink-4 focus:ring-2 ${
              touched && email && !emailOk ? 'ring-bad/60 focus:ring-bad/60' : 'ring-line-strong focus:ring-brand-400'
            }`}
            placeholder="nombre@rigueiro.com"
          />
          {touched && email && !emailOk && <p className="mt-1 text-[12px] text-bad">Revisá el formato del email.</p>}

          <label className="mt-4 block text-[12.5px] font-medium text-ink-2" htmlFor="password">
            Contraseña
          </label>
          <div className="relative mt-1.5">
            <input
              id="password"
              type={show ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-9 w-full rounded-md bg-white pl-3 pr-10 text-[13.5px] outline-none ring-1 ring-inset ring-line-strong transition-shadow focus:ring-2 focus:ring-brand-400"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-ink-3 transition-colors hover:bg-sunken hover:text-ink"
              aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <AnimatePresence>
            {error && (
              <motion.p
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-3 overflow-hidden rounded-md bg-bad-soft px-3 py-2 text-[12.5px] text-bad"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>

          <button
            type="submit"
            disabled={busy || !emailOk || !password}
            className="mt-5 flex h-9 w-full items-center justify-center gap-2 rounded-md bg-brand-900 text-[13.5px] font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] transition-[background-color,transform,opacity] duration-150 hover:bg-brand-800 active:scale-[0.985] disabled:opacity-50"
          >
            <AnimatePresence mode="wait" initial={false}>
              {busy ? (
                <motion.span key="b" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 spin" /> Verificando…
                </motion.span>
              ) : (
                <motion.span key="i" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  Ingresar
                </motion.span>
              )}
            </AnimatePresence>
          </button>
        </motion.form>
        <p className="mt-6 text-center text-[11.5px] text-ink-4">Rigueiro Negocios Inmobiliarios · Mar del Plata</p>
      </motion.div>
    </div>
  );
}

/** Traduce el error de Supabase y deja el texto original para diagnosticar */
function explainError(raw: string): string {
  const m = raw.toLowerCase();
  let msg = 'No se pudo ingresar.';
  if (m.includes('invalid login credentials')) msg = 'Email o contraseña incorrectos.';
  else if (m.includes('email not confirmed')) msg = 'El usuario no está confirmado: en Supabase marcá "Auto Confirm User".';
  else if (m.includes('email logins are disabled') || m.includes('provider is not enabled') || m.includes('disabled'))
    msg = 'El ingreso por email está desactivado en Supabase (Authentication → Sign In / Providers → Email).';
  else if (m.includes('invalid api key') || m.includes('no api key') || m.includes('unregistered api key'))
    msg = 'La KEY cargada en Vercel no es válida (NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).';
  else if (m.includes('failed to fetch') || m.includes('network') || m.includes('load failed') || m.includes('invalid url'))
    msg = 'No se pudo conectar con Supabase: revisá la URL cargada en Vercel (NEXT_PUBLIC_SUPABASE_URL).';
  return `${msg} [Detalle: ${raw}]`;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-lg ring-1 ring-line bg-white p-6">{children}</div>
    </div>
  );
}
