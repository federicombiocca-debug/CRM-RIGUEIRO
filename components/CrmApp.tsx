'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { UserPlus } from 'lucide-react';
import TemplateBar from './TemplateBar';
import AppShell from './AppShell';
import Modal from './Modal';
import Button from './ui/Button';
import Drawer from './ui/Drawer';
import Select from './ui/Select';
import { Tabs } from './ui/Tabs';
import { BASE } from './ui/motion';
import { useToast } from './ui/Toast';
import type { CrmCommand } from '@/lib/commands';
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

type SortKey = 'recientes' | 'nombre' | 'seguimiento' | 'sin_contacto';
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'recientes', label: 'Más recientes' },
  { value: 'seguimiento', label: 'Próximo seguimiento' },
  { value: 'sin_contacto', label: 'Más tiempo sin contacto' },
  { value: 'nombre', label: 'Nombre (A–Z)' },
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
  const [showTemplate, setShowTemplate] = useState(false);
  const [counts, setCounts] = useState<FollowCounts | null>(null);
  const showToast = useToast();
  const [sort, setSort] = useState<SortKey>('recientes');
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

  // ---------------- Comandos (⌘K, menú de cuenta, enlaces desde otras pantallas) ----------------
  useEffect(() => {
    const apply = (cmd: CrmCommand) => {
      if (cmd.type === 'open-contact') setSelectedId(cmd.id);
      else if (cmd.type === 'new-contact') setShowNew(true);
      else if (cmd.type === 'import') setShowImport(true);
      else if (cmd.type === 'template') setShowTemplate(true);
      else if (cmd.type === 'whatsapp') setShowWa(true);
      else if (cmd.type === 'view' && VIEWS.some((v) => v.id === cmd.view)) setView(cmd.view as View);
    };
    // Parámetros de la URL (cuando se llega desde Propiedades o Métricas)
    const p = new URLSearchParams(window.location.search);
    const contacto = p.get('contacto');
    const vista = p.get('vista');
    const abrir = p.get('abrir');
    if (contacto) apply({ type: 'open-contact', id: contacto });
    if (vista) apply({ type: 'view', view: vista });
    if (abrir === 'new-contact' || abrir === 'import' || abrir === 'template' || abrir === 'whatsapp') apply({ type: abrir });
    if (contacto || vista || abrir) window.history.replaceState(null, '', '/');

    const onCmd = (e: Event) => apply((e as CustomEvent<CrmCommand>).detail);
    window.addEventListener('crm:command', onCmd);
    return () => window.removeEventListener('crm:command', onCmd);
  }, []);

  // Avisos breves (toast global)
  useEffect(() => {
    if (toast) {
      showToast(toast);
      setToast('');
    }
  }, [toast, showToast]);

  // El panel lateral mantiene el último contacto mientras se cierra (para la animación de salida)
  const lastOpen = useRef<string | null>(null);
  if (selectedId) lastOpen.current = selectedId;
  const panelId = selectedId ?? lastOpen.current;

  // Orden visual de lo cargado (la paginación sigue el orden del servidor)
  const displayRows = useMemo(() => {
    if (sort === 'recientes') return rows;
    const copy = [...rows];
    const nameOf = (r: ContactRow) => (r.has_name ? r.display_name : r.push_name || '~').toLowerCase();
    if (sort === 'nombre') copy.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'es'));
    if (sort === 'seguimiento')
      copy.sort((a, b) => (a.next_action_at ?? '9999').localeCompare(b.next_action_at ?? '9999'));
    if (sort === 'sin_contacto')
      copy.sort((a, b) => (a.last_contacted_at ?? '0000').localeCompare(b.last_contacted_at ?? '0000'));
    return copy;
  }, [rows, sort]);

  const anyFilter = stages.length > 0 || selectedLabelIds.length > 0 || unnamed || queryInput.trim() !== '';
  const clearFilters = () => {
    setStages([]);
    setSelectedLabelIds([]);
    setUnnamed(false);
    setQueryInput('');
  };
  const animKey = `${view}|${stages.join(',')}|${selectedLabelIds.join(',')}|${unnamed}|${query}`;

  return (
    <AppShell
      active="contactos"
      waState={waState}
      onSync={() => {
        loadPage(true);
        reloadLabels();
        loadTotal();
        refreshCount();
        refreshCounts();
        setToast('Lista actualizada');
      }}
      syncLabel="Actualizar lista"
      primary={
        <Button variant="primary" size="sm" onClick={() => setShowNew(true)} icon={<UserPlus className="h-3.5 w-3.5" />}>
          <span className="hidden sm:inline">Nuevo contacto</span>
        </Button>
      }
    >
      <div className="pb-10 pt-6">
        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={BASE} className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="tight text-[22px] font-semibold text-ink">Contactos</h1>
            <p className="num mt-0.5 text-[12.5px] text-ink-3">
              {total !== null ? `${total.toLocaleString('es-AR')} en la base` : '\u00a0'}
              {view === 'todos' && matchCount !== null && anyFilter && <> · {matchCount.toLocaleString('es-AR')} con estos filtros</>}
            </p>
          </div>
        </motion.div>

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

        <div className="mt-4 flex items-end justify-between gap-3 border-b border-line-strong">
          <Tabs
            group="views"
            className="min-w-0"
            value={view}
            onChange={setView}
            items={VIEWS.map((v) => ({
              id: v.id,
              label: v.label,
              count: v.id === 'todos' ? null : counts?.[v.id] ?? null,
              tone: v.id === 'vencidos' ? 'rose' : v.id === 'hoy' ? 'amber' : v.id === 'proximos' ? 'blue' : v.id === 'sin_contacto' ? 'orange' : 'plain',
            }))}
          />
          <div className="mb-1.5 hidden shrink-0 items-center gap-2 sm:flex">
            <span className="text-[12px] text-slate-500">Ordenar:</span>
            <div className="w-[168px]">
              <Select size="sm" align="end" value={sort} onChange={(v) => setSort(v)} options={SORTS} />
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-3 flex items-center justify-between rounded-md bg-bad-soft px-3 py-2 text-[13px] text-bad">
            <span>{error}</span>
            <button onClick={() => loadPage(true)} className="font-medium hover:underline">
              Reintentar
            </button>
          </div>
        )}

        <div className="mt-3">
          <ContactList
            rows={displayRows}
            loading={loading}
            hasMore={hasMore}
            onLoadMore={() => loadPage(false)}
            onOpen={setSelectedId}
            onWrite={handleWrite}
            selectedId={selectedId}
            animKey={animKey}
            onClearFilters={anyFilter ? clearFilters : undefined}
          />
        </div>

        {/* Pie de tabla */}
        {rows.length > 0 && (
          <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex items-center justify-between gap-3 bg-canvas/90 px-1 py-2 backdrop-blur">
            <span className="num text-[12px] text-ink-3">
              {rows.length.toLocaleString('es-AR')}
              {view === 'todos' && matchCount !== null ? ` de ${matchCount.toLocaleString('es-AR')}` : ''} contactos
            </span>
            <div className="flex items-center gap-2">
              {hasMore && !loading && (
                <Button size="sm" variant="secondary" className="rounded-lg px-3.5" onClick={() => loadPage(false)}>
                  Cargar más
                </Button>
              )}
              {view === 'todos' && (
                <div className="flex items-center gap-2 text-[12px] text-ink-3">
                  Cargar de a
                  <div className="w-[92px]">
                    <Select
                      size="sm"
                      align="end"
                      value={pageSize}
                      onChange={(v) => setPageSize(v)}
                      options={[50, 100, 250, 1000].map((n) => ({ value: n, label: n === 1000 ? '1.000' : String(n) }))}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <Drawer open={Boolean(selectedId)} onClose={() => setSelectedId(null)}>
        {panelId && (
          <ContactPanel
            key={panelId}
            contactId={panelId}
            labels={labels}
            onClose={() => setSelectedId(null)}
            onChanged={refreshRow}
            onDeleted={(id) => {
              setSelectedId(null);
              setRows((prev) => prev.filter((r) => r.id !== id));
              loadTotal();
              refreshCount();
              setToast('Contacto eliminado');
            }}
            onLabelCreated={addLabelLocal}
            onWrite={handleWrite}
          />
        )}
      </Drawer>

      {showTemplate && (
        <Modal title="Mensaje base" description="Es el texto que se arma al tocar Escribir en un contacto." onClose={() => setShowTemplate(false)}>
          <TemplateBar value={template} onChange={updateTemplate} />
        </Modal>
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
    </AppShell>
  );
}
