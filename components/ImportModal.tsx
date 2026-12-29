'use client';

import { useMemo, useState, type ChangeEvent, type DragEvent } from 'react';
import { CheckCircle2, ClipboardPaste, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import Modal from './Modal';
import { formatPhone } from '@/lib/phone';
import {
  guessColumns,
  parseCsv,
  readFileText,
  readSpreadsheet,
  rowsFromCsv,
  rowsFromPaste,
  summarize,
  type ColumnChoice,
  type CsvData,
  type ParsedRow,
} from '@/lib/importParse';
import { createLabel, importContacts, type ImportResult } from '@/lib/data';
import { CHANNELS, CHANNEL_LABEL, type Channel, type Label } from '@/lib/types';

interface Props {
  labels: Label[];
  onClose: () => void;
  onDone: () => void;
  onLabelCreated: (label: Label) => void;
}

type Tab = 'file' | 'paste';

export default function ImportModal({ labels, onClose, onDone, onLabelCreated }: Props) {
  const [tab, setTab] = useState<Tab>('file');
  const [sheet, setSheet] = useState<CsvData | null>(null);
  const [fileName, setFileName] = useState('');
  const [cols, setCols] = useState<ColumnChoice>({ name: '', lastName: '', phone: '', labels: '', channel: '', note: '' });
  const [pasteText, setPasteText] = useState('');
  const [labelChoice, setLabelChoice] = useState<string>(''); // '' = ninguna · '__new' = crear
  const [newLabelName, setNewLabelName] = useState('');
  const [channel, setChannel] = useState<Channel>('importado');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState('');

  const parsed: ParsedRow[] = useMemo(() => {
    if (tab === 'file') return sheet && cols.phone ? rowsFromCsv(sheet, cols) : [];
    return rowsFromPaste(pasteText);
  }, [tab, sheet, cols, pasteText]);

  const summary = useMemo(() => summarize(parsed), [parsed]);
  const withLabels = summary.valid.filter((v) => v.labels.length).length;

  async function loadFile(file: File) {
    setError('');
    setReading(true);
    try {
      const isExcel = /\.xlsx$/i.test(file.name) || file.type.includes('spreadsheetml');
      if (/\.xls$/i.test(file.name)) throw new Error('El formato .xls antiguo no se puede leer: en Excel usá "Guardar como" → .xlsx o .csv.');
      const data = isExcel ? await readSpreadsheet(file) : parseCsv(await readFileText(file));
      if (!data.headers.length) throw new Error('No se encontraron columnas en el archivo.');
      setSheet(data);
      setFileName(file.name);
      setCols(guessColumns(data.headers));
    } catch (err) {
      setError((err as Error).message);
      setSheet(null);
    } finally {
      setReading(false);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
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
        if (existing) labelId = existing.id;
        else {
          const created = await createLabel(name);
          onLabelCreated(created);
          labelId = created.id;
        }
      } else if (labelChoice) {
        labelId = labelChoice;
      }
      setProgress({ done: 0, total: summary.valid.length });
      const r = await importContacts(summary.valid, labelId, channel, (done, total) => setProgress({ done, total }));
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
          <div className="grid w-full max-w-sm grid-cols-2 gap-2 text-sm">
            <Stat n={result.nuevos} label="Nuevos creados" strong />
            <Stat n={result.actualizados} label="Actualizados (nombre o etiquetas)" />
            <Stat n={result.sin_cambios} label="Ya existían sin cambios" />
            <Stat n={summary.duplicatesInFile} label="Repetidos en el archivo (ignorados)" />
            <Stat n={summary.invalid.length} label="Sin teléfono válido (ignorados)" />
            <Stat n={result.etiquetados} label="Etiquetas asignadas" />
            <Stat n={summary.valid.filter((v) => v.note).length} label="Con notas del archivo" />
          </div>
          <p className="text-xs text-slate-500">Ningún nombre, nota, etapa ni etiqueta existente se borró ni se pisó.</p>
        </div>
      </Modal>
    );
  }

  const sel = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-slate-500';
  const colSelect = (key: keyof ColumnChoice, label: string, optional = true) => (
    <label className="text-xs text-slate-600">
      {label}
      <select value={cols[key]} onChange={(e) => setCols({ ...cols, [key]: e.target.value })} className={sel}>
        <option value="">{optional ? '(ninguna)' : '(elegir)'}</option>
        {sheet?.headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
    </label>
  );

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
            {busy && progress
              ? `Importando ${progress.done.toLocaleString('es-AR')}/${progress.total.toLocaleString('es-AR')}`
              : `Importar ${summary.valid.length.toLocaleString('es-AR')} contactos`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
          <TabBtn active={tab === 'file'} onClick={() => setTab('file')}>
            <FileSpreadsheet className="h-4 w-4" /> Archivo Excel o CSV
          </TabBtn>
          <TabBtn active={tab === 'paste'} onClick={() => setTab('paste')}>
            <ClipboardPaste className="h-4 w-4" /> Pegar lista
          </TabBtn>
        </div>

        {tab === 'file' ? (
          <div className="space-y-3">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center text-sm text-slate-600 ${
                dragging ? 'border-slate-600 bg-slate-50' : 'border-slate-300 hover:border-slate-400'
              }`}
            >
              {reading ? <Loader2 className="h-6 w-6 animate-spin text-slate-400" /> : <Upload className="h-6 w-6 text-slate-400" />}
              {fileName ? <span className="font-medium">{fileName}</span> : <span>Arrastrá el archivo acá o tocá para elegirlo (.xlsx o .csv)</span>}
              <span className="text-xs text-slate-400">
                Google Contactos: Exportar → «CSV de Google» · Excel o Tokko: exportá a .xlsx o .csv
              </span>
              <input type="file" accept=".csv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} className="hidden" />
            </label>

            {sheet && (
              <div className="grid gap-3 sm:grid-cols-3">
                {colSelect('name', 'Columna de nombre')}
                {colSelect('lastName', 'Apellido (opcional)')}
                {colSelect('phone', 'Columna de teléfono', false)}
                {colSelect('labels', 'Etiquetas (opcional)')}
                {colSelect('channel', 'Origen por fila (opcional)')}
                {colSelect('note', 'Notas (opcional)')}
              </div>
            )}
          </div>
        ) : (
          <label className="block text-sm">
            <span className="text-slate-600">
              Una persona por línea: nombre y teléfono en cualquier orden. Podés agregar etiquetas con #, por ejemplo <code>#2Ambientes</code>.
            </span>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={7}
              placeholder={'Juan Pérez, 223 555-1234 #2Ambientes\nMaría López 2235556789 #PH #Venta\n+54 9 11 4444-5555 Carlos'}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-500"
            />
          </label>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-slate-600">
            {cols.channel && tab === 'file' ? 'Origen si la fila no lo indica' : 'Origen de estos contactos'}
            <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className={sel}>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-600">
            Etiqueta para todos (opcional)
            <select value={labelChoice} onChange={(e) => setLabelChoice(e.target.value)} className={sel}>
              <option value="">Sin etiqueta extra</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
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
              <span className="rounded-full bg-green-50 px-2 py-1 text-green-700">{summary.valid.length.toLocaleString('es-AR')} válidos</span>
              {withLabels > 0 && <span className="rounded-full bg-sky-50 px-2 py-1 text-sky-700">{withLabels.toLocaleString('es-AR')} con etiquetas</span>}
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
                    <th className="px-3 py-2 font-medium">Etiquetas</th>
                    <th className="px-3 py-2 font-medium">Origen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsed.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5">{r.name || <span className="text-slate-400">—</span>}</td>
                      <td className="px-3 py-1.5 text-slate-500">{r.rawPhone || '—'}</td>
                      <td className={`px-3 py-1.5 ${r.phone ? '' : 'text-red-600'}`}>{r.phone ? formatPhone(r.phone) : 'No válido'}</td>
                      <td className="px-3 py-1.5 text-slate-500">{r.labels.join(', ') || '—'}</td>
                      <td className="px-3 py-1.5 text-slate-500">{r.channel ? CHANNEL_LABEL[r.channel] : CHANNEL_LABEL[channel]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {parsed.length > 100 && (
              <p className="text-xs text-slate-400">Mostrando las primeras 100 filas de {parsed.length.toLocaleString('es-AR')}.</p>
            )}
            <p className="text-xs text-slate-500">
              No se duplica nada: si el teléfono ya está, solo se completa el nombre (si estaba vacío) y se suman etiquetas. Nunca se pisan notas,
              etapa ni etiquetas existentes.
            </p>
          </div>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}

function Stat({ n, label, strong }: { n: number; label: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 text-left">
      <p className={`text-lg tabular-nums ${strong ? 'font-semibold text-slate-900' : 'text-slate-800'}`}>{n.toLocaleString('es-AR')}</p>
      <p className="text-[11px] leading-tight text-slate-500">{label}</p>
    </div>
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
