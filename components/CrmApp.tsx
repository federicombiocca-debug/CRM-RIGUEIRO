'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Building2, FileUp, LogOut, MessageCircle, RefreshCw, UserPlus } from 'lucide-react';
import TemplateBar from './TemplateBar';
import Filters from './Filters';
import ContactList from './ContactList';
import ContactPanel, { type WriteTarget } from './ContactPanel';
import NewContactModal from './NewContactModal';
import ImportModal from './ImportModal';
import WhatsAppModal from './WhatsAppModal';
import { supabase } from '@/lib/supabase';
import { countContacts, fetchContactRow, fetchContacts, fetchLabels, markContacted, whatsappApi, type WaState } from '@/lib/data';
import { applyTemplate, waLink } from '@/lib/format';
import type { ContactFilters, ContactRow, Label, Stage } from '@/lib/types';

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
  }, [filters, pageSize, loadPage]);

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
  }, []);

  // ---------------- Tiempo real: solo se actualiza lo que cambió ----------------
  useEffect(() => {
    const db = supabase();
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = async () => {
      timer = null;
      const ids = [...pending];
      pending.clear();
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
  }, [loadPage, loadTotal, refreshRow, reloadLabels, refreshCount]);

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
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Building2 className="h-5 w-5" /> CRM Inmobiliario
          </h1>
          <p className="text-xs text-slate-500">
            {total !== null ? `${total} contactos en total` : '…'} · {userEmail}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowNew(true)}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" /> Nuevo contacto
          </button>
          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50"
          >
            <FileUp className="h-4 w-4" /> Importar CSV / Pegar lista
          </button>
          <a
            href="/estadisticas"
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50"
          >
            <BarChart3 className="h-4 w-4" /> Métricas
          </a>
          <button
            onClick={() => setShowWa(true)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50"
            title={waState === 'open' ? 'WhatsApp conectado' : 'Conectar WhatsApp'}
          >
            <span className="relative">
              <MessageCircle className="h-4 w-4" />
              <span
                className={`absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                  waState === 'open' ? 'bg-green-500' : waState === 'connecting' ? 'bg-amber-400' : 'bg-slate-300'
                }`}
              />
            </span>
            WhatsApp
          </button>
          <button
            onClick={() => {
              loadPage(true);
              reloadLabels();
              loadTotal();
            refreshCount();
            }}
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
            aria-label="Actualizar"
            title="Actualizar"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={onSignOut}
            className="rounded-lg border border-slate-300 bg-white p-2 text-slate-600 hover:bg-slate-50"
            aria-label="Salir"
            title="Salir"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      <TemplateBar value={template} onChange={updateTemplate} />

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

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <span>
          {matchCount !== null ? (
            <>
              <b className="text-slate-700">{matchCount.toLocaleString('es-AR')}</b> {matchCount === 1 ? 'resultado' : 'resultados'} ·{' '}
            </>
          ) : null}
          {rows.length.toLocaleString('es-AR')} en pantalla
          {hasMore && rows.length > 0 ? ' (bajá para ver más)' : ''}
        </span>
        <label className="flex items-center gap-1.5">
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
