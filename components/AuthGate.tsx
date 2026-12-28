'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Building2, Loader2, LogIn } from 'lucide-react';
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
        <p className="mt-2 text-sm text-slate-600">
          Cargá las variables <code className="rounded bg-slate-100 px-1">NEXT_PUBLIC_SUPABASE_URL</code> y{' '}
          <code className="rounded bg-slate-100 px-1">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> en Vercel
          (Settings → Environment Variables) y volvé a publicar.
        </p>
      </Centered>
    );
  }

  if (session === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" />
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
    <Centered>
      <div className="mb-6 flex items-center gap-2">
        <Building2 className="h-6 w-6" />
        <h1 className="text-xl font-semibold">CRM Inmobiliario</h1>
      </div>
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block text-sm">
          <span className="text-slate-600">Email</span>
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
          />
        </label>
        <label className="block text-sm">
          <span className="text-slate-600">Contraseña</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-slate-500"
          />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          Ingresar
        </button>
      </form>
    </Centered>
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
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
    </div>
  );
}
