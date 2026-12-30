'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Building2, ChevronDown, FileUp, Home, LogOut, MessageCircle, MessageSquareText, RefreshCw, UserPlus } from 'lucide-react';
import TemplateBar from './TemplateBar';
import Filters from './Filters';
import ContactList from './ContactList';
import ContactPanel, { type WriteTarget } from './ContactPanel';
import NewContactModal from './NewContactModal';
import ImportModal from './ImportModal';
import WhatsAppModal from './WhatsAppModal';
import { supabase } from '@/lib/supabase';
import {
  countContacts,
  fetchContactRow,
  fetchContacts,
  fetchFollowCounts,
  fetchFollowups,
  fetchLabels,
  markContacted,
  STALE_DAYS,
  whatsappApi,
  type WaState,
} from '@/lib/data';
import { applyTemplate, waLink } from '@/lib/format';
import type { ContactFilters, ContactRow, FollowCounts, FollowScope, Label, Stage } from '@/lib/types';

type View = 'todos' | FollowScope;
const VIEWS: { id: View; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'vencidos', label: 'Vencidos' },
  { id: 'hoy', label: 'Hoy' },
  { id: 'proximos', label: 'Próximos' },
  { id: 'sin_contacto', label: `Sin contacto +${STALE_DAYS} días` },
];

const TEMPLATE_KEY = 'crm.template';
const DEFAULT_TEMPLATE = 'Hola {nombre}, ¿cómo estás? Ingresó una propiedad que te puede interesar: ';

interface Props {
  userEmail: string;
  onSignOut: () => void;
}

/** Orden igual al de la base: última interacción (desc) y luego id (desc) */
function sortRows(rows: ContactRow[]): ContactRow[] {
  return [...rows].sort((a, b) =>
    a.last_interaction_at === b.last_interaction_at
      ? b.id.localeCompare(a.id)
      : b.last_interaction_at.localeCompare(a.last_interaction_at),
  );
}

function dedupe(rows: ContactRow[]): ContactRow[] {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

/** ¿La fila cumple los filtros de estado y etiquetas? (la búsqueda de texto la resuelve el servidor) */
function matchesStructured(row: ContactRow, f: ContactFilters): boolean {
  if (f.stages.length && !f.stages.includes(row.stage)) return false;
  if (f.unnamed && row.has_name) return false;
  const ids = new Set(row.labels.map((l) => l.id));
  return f.labelIds.every((id) => ids.has(id));
}

function matchesText(row: ContactRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.display_name.toLowerCase().includes(q) || row.phone.includes(q.replace(/\D/g, '') || q);
}

export default function CrmApp({ userEmail, onSignOut }: Props) {
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [unnamed, setUnnamed] = useState(false);
  const [pageSize, setPageSize] = useState(50);
  const [matchCount, setMatchCount] = useState<number | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ContactRow[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [total, setTotal] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showWa, setShowWa] = useState(false);
  const [waState, setWaState] = useState<WaState | null>(null);
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [toast, setToast] = useState('');
  const [view, setView] = useState<View>('todos');
  const [menu, setMenu] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [counts, setCounts] = useState<FollowCounts | null>(null);
  const viewRef = useRef<View>('todos');
  viewRef.current = view;

  const filters = useMemo<ContactFilters>(
    () => ({ labelIds: selectedLabelIds, query, stages, unnamed }),
    [selectedLabelIds, query, stages, unnamed],
  );

  const filtersRef = useRef(filters);
  const rowsRef = useRef(rows);
  const hasMoreRef = useRef(hasMore);
  const pageSizeRef = useRef(pageSize);
  pageSizeRef.current = pageSize;
  const loadingRef = useRef(false);
  const reqId = useRef(0);
  rowsRef.current = rows;
  hasMoreRef.current = hasMore;

  // ---------------- Plantilla (se recuerda en este navegador) ----------------
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TEMPLATE_KEY);
      if (saved !== null) setTemplate(saved);
    } catch {
      /* navegador sin almacenamiento: se usa la plantilla por defecto */
    }
  }, []);

  const updateTemplate = (v: string) => {
    setTemplate(v);
    try {
      window.localStorage.setItem(TEMPLATE_KEY, v);
    } catch {
      /* ignorar */
    }
  };

  // ---------------- Avisos ----------------
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------------- Búsqueda con pausa de 300 ms ----------------
  useEffect(() => {
    const t = setTimeout(() => setQuery(queryInput), 300);
    return () => clearTimeout(t);
  }, [queryInput]);

  // ---------------- Carga paginada ----------------
  const loadPage = useCallback(async (reset: boolean) => {
    if (!reset && (loadingRef.current || !hasMoreRef.current)) return;
    const id = ++reqId.current;
    loadingRef.current = true;
    setLoading(true);
    setError('');
    try {
      if (viewRef.current !== 'todos') {
        // Seguimientos: lista completa (hasta 1.000), filtrada acá con los mismos filtros
        const f = filtersRef.current;
        const all = await fetchFollowups(viewRef.current);
        if (id !== reqId.current) return;
        setRows(all.filter((r) => matchesStructured(r, f) && matchesText(r, f.query)));
        setHasMore(false);
        hasMoreRef.current = false;
        return;
      }
      const last = rowsRef.current[rowsRef.current.length - 1];
      const cursor = !reset && last ? { ts: last.last_interaction_at, id: last.id } : null;
      const data = await fetchContacts(filtersRef.current, cursor, pageSizeRef.current);
      if (id !== reqId.current) return;
      setRows((prev) => (reset ? data : dedupe([...prev, ...data])));
      setHasMore(data.length === pageSizeRef.current);
    } catch (e) {
      if (id === reqId.current) setError((e as Error).message);
    } finally {
      if (id === reqId.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    filtersRef.current = filters;
    setHasMore(true);
    hasMoreRef.current = true;
    loadPage(true);
  }, [filters, pageSize, view, loadPage]);

  // Contadores de seguimientos (al abrir, cada minuto y cuando algo cambia)
  const refreshCounts = useCallback(() => {
    fetchFollowCounts().then((c) => c && setCounts(c)).catch(() => undefined);
  }, []);
  useEffect(() => {
    refreshCounts();
    const t = setInterval(refreshCounts, 60000);
    return () => clearInterval(t);
  }, [refreshCounts]);

  // Total de resultados con los filtros actuales (lo cuenta la base, no el navegador)
  const refreshCount = useCallback(() => {
    countContacts(filtersRef.current)
      .then(setMatchCount)
      .catch(() => setMatchCount(null));
  }, []);
  useEffect(() => {
    refreshCount();
  }, [filters, refreshCount]);

  const loadTotal = useCallback(async () => {
    const { count } = await supabase().from('contacts').select('id', { count: 'exact', head: true });
    setTotal(count ?? null);
  }, []);

  const reloadLabels = useCallback(async () => {
    try {
      const ls = await fetchLabels();
      setLabels(ls);
      const valid = new Set(ls.map((l) => l.id));
      setSelectedLabelIds((prev) => (prev.every((id) => valid.has(id)) ? prev : prev.filter((id) => valid.has(id))));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    reloadLabels();
    loadTotal();
  }, [reloadLabels, loadTotal]);

  // Estado de la conexión de WhatsApp (al abrir y cada 2 minutos)
  useEffect(() => {
    let alive = true;
    const check = () =>
      whatsappApi()
        .then((r) => alive && setWaState(r.configured === false ? null : (r.state ?? null)))
        .catch(() => undefined);
    check();
    const t = setInterval(check, 120000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // ---------------- Actualizar UNA fila ----------------
  const refreshRow = useCallback(async (id: string) => {
    refreshCounts();
    if (viewRef.current !== 'todos') {
      loadPage(true);
      return;
    }
    let row: ContactRow | null = null;
    try {
      row = await fetchContactRow(id);
    } catch {
      return;
    }
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === id);
      const f = filtersRef.current;
      if (!row) return idx >= 0 ? prev.filter((r) => r.id !== id) : prev;
      if (idx >= 0) {
        if (!matchesStructured(row, f)) return prev.filter((r) => r.id !== id);
        const next = [...prev];
        next[idx] = row;
        return sortRows(next);
      }
      const last = prev[prev.length - 1];
      const fits = !last || !hasMoreRef.current || row.last_interaction_at >= last.last_interaction_at;
      if (matchesStructured(row, f) && matchesText(row, f.query) && fits) return sortRows([row, ...prev]);
      return prev;
    });
  }, [loadPage, refreshCounts]);

  // ---------------- Tiempo real: solo se actualiza lo que cambió ----------------
  useEffect(() => {
    const db = supabase();
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = async () => {
      timer = null;
      const ids = [...pending];
      pending.clear();
      refreshCounts();
      if (viewRef.current !== 'todos') {
        loadPage(true);
        return;
      }
      if (ids.length > 40) {
        // Muchos cambios juntos (ej. una importación): se recarga la primera página
        loadPage(true);
        loadTotal();
        refreshCount();
        return;
      }
      for (const id of ids) await refreshRow(id);
    };

    const queue = (id: string | undefined) => {
      if (!id) return;
      pending.add(id);
      if (!timer) timer = setTimeout(flush, 400);
    };

    const channel = db
      .channel('crm-cambios')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = (p.old as { id?: string }).id;
          if (id) setRows((prev) => prev.filter((r) => r.id !== id));
          return;
        }
        queue((p.new as { id?: string }).id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contact_labels' }, (p) => {
        queue((p.new as { contact_id?: string })?.contact_id ?? (p.old as { contact_id?: string })?.contact_id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'labels' }, () => {
        reloadLabels();
      })
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      db.removeChannel(channel);
    };
  }, [loadPage, loadTotal, refreshRow, reloadLabels, refreshCount, refreshCounts]);

  // ---------------- Botón "Escribir" ----------------
  const handleWrite = useCallback(
    (target: WriteTarget) => {
      const text = template.trim() ? applyTemplate(template, target) : '';
      // Se abre primero (si no, el navegador puede bloquear la ventana nueva)
      window.open(waLink(target.phone, text), '_blank', 'noopener,noreferrer');
      const now = new Date().toISOString();
      setRows((prev) => prev.map((r) => (r.id === target.id ? { ...r, last_contacted_at: now } : r)));
      markContacted(target.id).catch((e: Error) => setToast(`No se pudo registrar el contacto: ${e.message}`));
    },
    [template],
  );

  const toggleLabel = (id: string) =>
    setSelectedLabelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const addLabelLocal = (l: Label) =>
    setLabels((prev) => (prev.some((x) => x.id === l.id) ? prev : [...prev, l].sort((a, b) => a.name.localeCompare(b.name))));

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      {/* Encabezado */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <Building2 className="h-5 w-5" /> CRM Inmobiliario
          </h1>
          <p className="text-xs tabular-nums text-slate-500">{total !== null ? `${total.toLocaleString('es-AR')} contactos` : '…'}</p>
        </div>
        <div className="flex items-center gap-2">
          {waState !== 'open' && waState !== null && (
            <button
              onClick={() => setShowWa(true)}
              className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-sm text-red-700 hover:bg-red-100"
              title="Los mensajes nuevos no están entrando al CRM"
            >
              <span className="h-2 w-2 rounded-full bg-red-500" /> WhatsApp desconectado
            </button>
          )}
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" /> Nuevo
          </button>
          <a
            href="/estadisticas"
            className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
          >
            <BarChart3 className="h-4 w-4" /> Métricas
          </a>
          <div className="relative">
            <button
              onClick={() => setMenu((m) => !m)}
              className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
              aria-expanded={menu}
            >
              Más <ChevronDown className="h-4 w-4" />
            </button>
            {menu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                <div className="absolute right-0 z-40 mt-1 w-56 overflow-hidden rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
                  {[
                    { icon: Home, label: 'Propiedades', href: '/propiedades' },
                    { icon: FileUp, label: 'Importar contactos', action: () => setShowImport(true) },
                    { icon: MessageSquareText, label: showTemplate ? 'Ocultar mensaje base' : 'Editar mensaje base', action: () => setShowTemplate((v) => !v) },
                    {
                      icon: MessageCircle,
                      label: waState === 'open' ? 'WhatsApp (conectado)' : 'Conectar WhatsApp',
                      action: () => setShowWa(true),
                    },
                    {
                      icon: RefreshCw,
                      label: 'Actualizar',
                      action: () => {
                        loadPage(true);
                        reloadLabels();
                        loadTotal();
                        refreshCount();
                        refreshCounts();
                      },
                    },
                    { icon: LogOut, label: 'Salir', action: onSignOut },
                  ].map((it) =>
                    it.href ? (
                      <a key={it.label} href={it.href} className="flex items-center gap-2 px-3 py-2 text-slate-700 hover:bg-slate-50">
                        <it.icon className="h-4 w-4 text-slate-500" /> {it.label}
                      </a>
                    ) : (
                      <button
                        key={it.label}
                        onClick={() => {
                          setMenu(false);
                          it.action?.();
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50"
                      >
                        <it.icon className="h-4 w-4 text-slate-500" /> {it.label}
                      </button>
                    ),
                  )}
                  <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-400">{userEmail}</p>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {showTemplate && <TemplateBar value={template} onChange={updateTemplate} />}

      <Filters
        query={queryInput}
        onQuery={setQueryInput}
        stages={stages}
        onToggleStage={(st) => setStages((prev) => (prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]))}
        onClearStages={() => setStages([])}
        unnamed={unnamed}
        onUnnamed={setUnnamed}
        labels={labels}
        selectedLabelIds={selectedLabelIds}
        onToggleLabel={toggleLabel}
        onClearLabels={() => setSelectedLabelIds([])}
      />

      {error && (
        <div className="flex items-center justify-between rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
          <span>{error}</span>
          <button onClick={() => loadPage(true)} className="font-medium underline">
            Reintentar
          </button>
        </div>
      )}

      {/* Vistas: todos / seguimientos */}
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 text-sm" aria-label="Vistas">
        {VIEWS.map((v) => {
          const n = v.id === 'todos' ? null : counts?.[v.id];
          const active = view === v.id;
          const alert = v.id === 'vencidos' && (n ?? 0) > 0;
          return (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 ${
                active ? 'border-slate-900 font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {v.label}
              {n !== null && n !== undefined && (
                <span
                  className={`rounded px-1.5 text-xs tabular-nums ${
                    alert ? 'bg-red-100 text-red-700' : v.id === 'hoy' && n > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {n.toLocaleString('es-AR')}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <span>
          {view === 'todos' && matchCount !== null ? (
            <>
              <b className="text-slate-700">{matchCount.toLocaleString('es-AR')}</b> {matchCount === 1 ? 'resultado' : 'resultados'} ·{' '}
            </>
          ) : null}
          {rows.length.toLocaleString('es-AR')} en pantalla
          {hasMore && rows.length > 0 ? ' (bajá para ver más)' : ''}
        </span>
        <label className={`flex items-center gap-1.5 ${view === 'todos' ? '' : 'invisible'}`}>
          Cargar de a
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 text-xs"
          >
            {[50, 100, 250, 1000].map((n) => (
              <option key={n} value={n}>
                {n === 1000 ? 'Todos (hasta 1.000)' : n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ContactList
        rows={rows}
        loading={loading}
        hasMore={hasMore}
        onLoadMore={() => loadPage(false)}
        onOpen={setSelectedId}
        onWrite={handleWrite}
        selectedId={selectedId}
      />

      {selectedId && (
        <ContactPanel
          key={selectedId}
          contactId={selectedId}
          labels={labels}
          onClose={() => setSelectedId(null)}
          onChanged={refreshRow}
          onDeleted={(id) => {
            setRows((prev) => prev.filter((r) => r.id !== id));
            setSelectedId(null);
            loadTotal();
            refreshCount();
            setToast('Contacto eliminado');
          }}
          onLabelCreated={addLabelLocal}
          onWrite={handleWrite}
        />
      )}

      {showNew && (
        <NewContactModal
          labels={labels}
          onClose={() => setShowNew(false)}
          onCreated={(id) => {
            setShowNew(false);
            refreshRow(id);
            loadTotal();
            refreshCount();
            setToast('Contacto guardado');
          }}
          onOpenExisting={(id) => {
            setShowNew(false);
            setSelectedId(id);
          }}
        />
      )}

      {showImport && (
        <ImportModal
          labels={labels}
          onClose={() => setShowImport(false)}
          onLabelCreated={addLabelLocal}
          onDone={() => {
            loadPage(true);
            loadTotal();
            refreshCount();
          }}
        />
      )}

      {showWa && (
        <WhatsAppModal
          onClose={() => setShowWa(false)}
          onStateChange={setWaState}
          onImported={() => {
            loadPage(true);
            reloadLabels();
            loadTotal();
            refreshCount();
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
