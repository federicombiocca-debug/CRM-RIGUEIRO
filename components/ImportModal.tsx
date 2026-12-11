'use client';

import { useMemo, useState, type ChangeEvent } from 'react';
import { CheckCircle2, FileSpreadsheet, ClipboardPaste, Loader2, Upload } from 'lucide-react';
import Modal from './Modal';
import { formatPhone } from '@/lib/phone';
import {
  guessColumns,
  parseCsv,
  readFileText,
  rowsFromCsv,
  rowsFromPaste,
  summarize,
  type ColumnChoice,
  type CsvData,
  type ParsedRow,
} from '@/lib/importParse';
import { createLabel, importContacts, type ImportResult } from '@/lib/data';
import type { Label } from '@/lib/types';

interface Props {
  labels: Label[];
  onClose: () => void;
  onDone: () => void;
  onLabelCreated: (label: Label) => void;
}

type Tab = 'csv' | 'paste';

export default function ImportModal({ labels, onClose, onDone, onLabelCreated }: Props) {
  const [tab, setTab] = useState<Tab>('csv');
  const [csv, setCsv] = useState<CsvData | null>(null);
  const [fileName, setFileName] = useState('');
  const [cols, setCols] = useState<ColumnChoice>({ name: '', lastName: '', phone: '' });
  const [pasteText, setPasteText] = useState('');
  const [labelChoice, setLabelChoice] = useState<string>(''); // '' = ninguna · '__new' = crear
  const [newLabelName, setNewLabelName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');

  const parsed: ParsedRow[] = useMemo(() => {
    if (tab === 'csv') return csv && cols.phone ? rowsFromCsv(csv, cols) : [];
    return rowsFromPaste(pasteText);
  }, [tab, csv, cols, pasteText]);

  const summary = useMemo(() => summarize(parsed), [parsed]);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await readFileText(file);
      const data = parseCsv(text);
      if (!data.headers.length) throw new Error('No se encontraron columnas en el archivo.');
      setCsv(data);
      setFileName(file.name);
      setCols(guessColumns(data.headers));
    } catch (err) {
      setError((err as Error).message);
      setCsv(null);
    }
  }

  async function runImport() {
    if (!summary.valid.length) return;
    setBusy(true);
    setError('');
    try {
      let labelId: string | null = null;
      if (labelChoice === '__new') {
        const name = newLabelName.trim();
        if (!name) throw new Error('Escribí el nombre de la etiqueta nueva.');
        const existing = labels.find((l) => l.name.toLowerCase() === name.replace(/^#/, '').toLowerCase());
        if (existing) {
          labelId = existing.id;
        } else {
          const created = await createLabel(name);
          onLabelCreated(created);
          labelId = created.id;
        }
      } else if (labelChoice) {
        labelId = labelChoice;
      }
      setProgress({ done: 0, total: summary.valid.length });
      const r = await importContacts(summary.valid, labelId, (done, total) => setProgress({ done, total }));
      setResult(r);
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Modal
        title="Importación terminada"
        onClose={onClose}
        footer={
          <button onClick={onClose} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white">
            Listo
          </button>
        }
      >
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <CheckCircle2 className="h-10 w-10 text-green-600" />
          <p className="text-lg font-semibold">{result.total} contactos procesados</p>
          <ul className="text-sm text-slate-600">
            <li>{result.nuevos} nuevos</li>
            <li>{result.existentes} ya existían (no se duplicaron)</li>
            {result.etiquetados > 0 && <li>{result.etiquetados} etiquetados</li>}
            {summary.invalid.length > 0 && <li>{summary.invalid.length} filas sin teléfono válido (omitidas)</li>}
          </ul>
        </div>
      </Modal>
    );
  }

  const sel = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-slate-500';

  return (
    <Modal
      title="Importar contactos"
      onClose={busy ? () => undefined : onClose}
      wide
      footer={
        <>
          <button onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50">
            Cancelar
          </button>
          <button
            onClick={runImport}
            disabled={busy || summary.valid.length === 0}
            className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {busy && progress ? `Importando ${progress.done}/${progress.total}` : `Importar ${summary.valid.length} contactos`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
          <TabBtn active={tab === 'csv'} onClick={() => setTab('csv')}>
            <FileSpreadsheet className="h-4 w-4" /> Archivo CSV
          </TabBtn>
          <TabBtn active={tab === 'paste'} onClick={() => setTab('paste')}>
            <ClipboardPaste className="h-4 w-4" /> Pegar lista
          </TabBtn>
        </div>

        {tab === 'csv' ? (
          <div className="space-y-3">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600 hover:border-slate-400">
              <Upload className="h-6 w-6 text-slate-400" />
              {fileName ? <span className="font-medium">{fileName}</span> : <span>Tocá para elegir un archivo .csv</span>}
              <span className="text-xs text-slate-400">Google Contactos: Exportar → «CSV de Google». Excel: Guardar como → CSV.</span>
              <input type="file" accept=".csv,text/csv,text/plain" onChange={onFile} className="hidden" />
            </label>

            {csv && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs text-slate-600">
                  Columna de nombre
                  <select value={cols.name} onChange={(e) => setCols({ ...cols, name: e.target.value })} className={sel}>
                    <option value="">(ninguna)</option>
                    {csv.headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-600">
                  Apellido (opcional)
                  <select value={cols.lastName} onChange={(e) => setCols({ ...cols, lastName: e.target.value })} className={sel}>
                    <option value="">(ninguna)</option>
                    {csv.headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-600">
                  Columna de teléfono
                  <select value={cols.phone} onChange={(e) => setCols({ ...cols, phone: e.target.value })} className={sel}>
                    <option value="">(elegir)</option>
                    {csv.headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        ) : (
          <label className="block text-sm">
            <span className="text-slate-600">Una persona por línea (nombre y teléfono, en cualquier orden)</span>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={7}
              placeholder={'Juan Pérez, 223 555-1234\nMaría López 2235556789\n+54 9 11 4444-5555 Carlos'}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-500"
            />
          </label>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-600">
            Asignar etiqueta a todos (opcional)
            <select value={labelChoice} onChange={(e) => setLabelChoice(e.target.value)} className={sel}>
              <option value="">Sin etiqueta</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
              <option value="__new">+ Crear etiqueta nueva…</option>
            </select>
          </label>
          {labelChoice === '__new' && (
            <label className="text-xs text-slate-600">
              Nombre de la etiqueta
              <input
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="Ej: 2 Ambientes"
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-slate-500"
              />
            </label>
          )}
        </div>

        {parsed.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-green-50 px-2 py-1 text-green-700">{summary.valid.length} válidos</span>
              {summary.duplicatesInFile > 0 && (
                <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700">{summary.duplicatesInFile} repetidos en la lista</span>
              )}
              {summary.invalid.length > 0 && (
                <span className="rounded-full bg-red-50 px-2 py-1 text-red-700">{summary.invalid.length} sin teléfono válido</span>
              )}
            </div>
            <div className="thin-scroll max-h-56 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Nombre</th>
                    <th className="px-3 py-2 font-medium">Teléfono original</th>
                    <th className="px-3 py-2 font-medium">Se guarda como</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsed.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5">{r.name || <span className="text-slate-400">—</span>}</td>
                      <td className="px-3 py-1.5 text-slate-500">{r.rawPhone || '—'}</td>
                      <td className={`px-3 py-1.5 ${r.phone ? '' : 'text-red-600'}`}>{r.phone ? formatPhone(r.phone) : 'No válido'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.length > 100 && <p className="text-xs text-slate-400">Mostrando las primeras 100 filas de {parsed.length}.</p>}
            <p className="text-xs text-slate-500">
              Los teléfonos que ya estén en el CRM no se duplican: solo se completa el nombre si estaba vacío.
            </p>
          </div>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 ${active ? 'bg-white font-medium shadow-sm' : 'text-slate-600'}`}
    >
      {children}
    </button>
  );
}
