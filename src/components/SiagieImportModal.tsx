import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Loader2,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { StudentRecord } from '../types';
import {
  applySiagieMatchesToStudents,
  buildConsolidadoMatches,
  detectSiagieConsolidado,
  guessColumnMapping,
  matchSiagieRows,
  parseCsvFile,
  parseDelimitedText,
  parseXlsxFile,
  type AggregationMode,
  type ColumnMapping,
  type ParsedSheet,
} from '../lib/siagieImporter';

interface SiagieImportModalProps {
  open: boolean;
  onClose: () => void;
  students: StudentRecord[];
  availableAreas: string[];
  restrictedArea?: string; // undefined or 'ALL' means all areas allowed
  redisConnected: boolean;
  activeGrado?: string;
  activeSeccion?: string;
  onApplyAndSave: (
    nextStudents: StudentRecord[],
    meta: { areaScope: string; matchedCount: number; uniqueStudents: number }
  ) => Promise<boolean>;
}

const NOTA_BADGE: Record<string, string> = {
  AD: 'bg-sky-100 text-[#0C4A6E] border-sky-300',
  A: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  B: 'bg-amber-100 text-amber-900 border-amber-300',
  C: 'bg-rose-100 text-rose-900 border-rose-300',
};

const MATCH_BADGE: Record<string, string> = {
  dni: 'DNI',
  codigo: 'Cód. Est.',
  grado_seccion_name: 'Grado+Sec+Nombre',
  name: 'Nombre',
};

const EMPTY_MAPPING: ColumnMapping = {
  nombreCol: -1,
  dniCol: -1,
  codigoCol: -1,
  gradoCol: -1,
  seccionCol: -1,
  areaCol: -1,
  notaCol: -1,
  nlCols: [],
  wideAreaCols: {},
};

export const SiagieImportModal: React.FC<SiagieImportModalProps> = ({
  open,
  onClose,
  students,
  availableAreas,
  restrictedArea,
  redisConnected,
  activeGrado,
  activeSeccion,
  onApplyAndSave,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [sourceTab, setSourceTab] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [importMode, setImportMode] = useState<'consolidado' | 'single'>('single');
  const [aggregationMode, setAggregationMode] = useState<AggregationMode>('mode');
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [defaultArea, setDefaultArea] = useState<string>(
    restrictedArea && restrictedArea !== 'ALL'
      ? restrictedArea
      : availableAreas[0] || 'Matemática'
  );
  const [previewTab, setPreviewTab] = useState<'matched' | 'unmatched'>('matched');
  const [fillDefaultDesc, setFillDefaultDesc] = useState(false);
  const [saveDniIfEmpty, setSaveDniIfEmpty] = useState(true);
  const [parseError, setParseError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const isAreaLocked = Boolean(restrictedArea && restrictedArea !== 'ALL');

  useEffect(() => {
    if (isAreaLocked && restrictedArea) {
      setDefaultArea(restrictedArea);
    } else if (!availableAreas.includes(defaultArea) && availableAreas.length > 0) {
      setDefaultArea(availableAreas[0]);
    }
  }, [isAreaLocked, restrictedArea, availableAreas, defaultArea]);

  const detection = useMemo(() => {
    if (!sheets.length) return null;
    return detectSiagieConsolidado(sheets);
  }, [sheets]);

  const activeSheet = sheets[activeSheetIdx] || null;

  const columnOptions = useMemo(() => {
    if (!activeSheet) return [];
    const headers = activeSheet.headers || [];
    const width = Math.max(
      headers.length,
      ...activeSheet.rows.slice(0, 10).map((r) => r.length)
    );
    return Array.from({ length: width }, (_, i) => {
      const letter =
        i < 26
          ? String.fromCharCode(65 + i)
          : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(
              65 + (i % 26)
            )}`;
      const label = headers[i] ? ` (${headers[i].slice(0, 28)})` : '';
      return { index: i, label: `Col. ${letter}${label}` };
    });
  }, [activeSheet]);

  const consolidadoResult = useMemo(() => {
    if (!sheets.length || !detection?.isConsolidado || importMode !== 'consolidado') {
      return null;
    }
    return buildConsolidadoMatches(sheets, students, {
      availableAreas,
      restrictedArea,
      aggregationMode,
      activeGrado,
      activeSeccion,
    });
  }, [
    sheets,
    detection,
    importMode,
    students,
    availableAreas,
    restrictedArea,
    aggregationMode,
    activeGrado,
    activeSeccion,
  ]);

  const singleResult = useMemo(() => {
    if (!activeSheet || importMode !== 'single') return null;
    return matchSiagieRows(activeSheet, mapping, students, {
      mode: 'auto',
      availableAreas,
      defaultArea: isAreaLocked && restrictedArea ? restrictedArea : defaultArea,
      restrictedArea,
      aggregationMode,
      activeGrado,
      activeSeccion,
    });
  }, [
    activeSheet,
    importMode,
    mapping,
    students,
    availableAreas,
    isAreaLocked,
    restrictedArea,
    defaultArea,
    aggregationMode,
    activeGrado,
    activeSeccion,
  ]);

  const activeSummary = importMode === 'consolidado' ? consolidadoResult : singleResult;

  if (!open) return null;

  const applyParsedSheets = (parsed: ParsedSheet[], idx = 0) => {
    setSheets(parsed);
    const detected = detectSiagieConsolidado(parsed);
    const safeIdx = Math.min(idx, Math.max(0, parsed.length - 1));
    setActiveSheetIdx(safeIdx);
    const sheet = parsed[safeIdx];
    setMapping(sheet ? guessColumnMapping(sheet.headers, availableAreas) : EMPTY_MAPPING);
    setImportMode(detected.isConsolidado ? 'consolidado' : 'single');
    setParseError(null);
    setPreviewTab('matched');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLoading(true);
    setParseError(null);
    try {
      const lower = file.name.toLowerCase();
      let parsed: ParsedSheet[] = [];
      if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
        parsed = await parseXlsxFile(file);
      } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const sheet = await parseCsvFile(file);
        parsed = [sheet];
      } else {
        throw new Error(
          'Formato no compatible. Sube un archivo .xlsx (Consolidado SIAGIE), .csv o .tsv.'
        );
      }

      if (!parsed.length) {
        throw new Error('El archivo no contiene hojas con datos legibles.');
      }

      // Pick first non-resumen, non-trasladados sheet when viewing single-sheet preview
      const firstDataIdx = parsed.findIndex(
        (s) =>
          !/^resumen$/i.test(s.name.trim()) &&
          !/trasladad/i.test(s.name.trim()) &&
          s.rows.length > 0
      );
      applyParsedSheets(parsed, firstDataIdx >= 0 ? firstDataIdx : 0);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.'
      );
      setSheets([]);
    } finally {
      setLoading(false);
    }
  };

  const handleParsePaste = () => {
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setParseError('Pega primero las filas copiadas desde Excel o SIAGIE.');
      return;
    }
    try {
      const sheet = parseDelimitedText(trimmed, 'Datos pegados');
      if (!sheet.rows.length) {
        setParseError('No se encontraron filas de datos en el texto pegado.');
        return;
      }
      applyParsedSheets([sheet], 0);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'No se pudo interpretar el texto pegado.'
      );
    }
  };

  const handleSelectSheet = (idx: number) => {
    setActiveSheetIdx(idx);
    const sheet = sheets[idx];
    if (sheet) {
      setMapping(guessColumnMapping(sheet.headers, availableAreas));
    }
    setPreviewTab('matched');
  };

  const handleReset = () => {
    setSheets([]);
    setPasteText('');
    setParseError(null);
    setMapping(EMPTY_MAPPING);
    setImportMode('single');
    setPreviewTab('matched');
  };

  const handleApply = async () => {
    if (!activeSummary || activeSummary.matched.length === 0) return;
    setSaving(true);
    try {
      const nextStudents = applySiagieMatchesToStudents(
        students,
        activeSummary.matched,
        {
          fillDefaultDescIfEmpty: fillDefaultDesc,
          saveDniIfEmpty,
        }
      );
      const areaScope =
        restrictedArea && restrictedArea !== 'ALL' ? restrictedArea : 'ALL';
      const ok = await onApplyAndSave(nextStudents, {
        areaScope,
        matchedCount: activeSummary.matched.length,
        uniqueStudents: activeSummary.uniqueStudentsCount,
      });
      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleNlCol = (colIdx: number) => {
    setMapping((prev) => {
      const exists = prev.nlCols.includes(colIdx);
      const nextNl = exists
        ? prev.nlCols.filter((c) => c !== colIdx)
        : [...prev.nlCols, colIdx].sort((a, b) => a - b);
      return { ...prev, nlCols: nextNl };
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Importar notas SIAGIE"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#082F49] px-5 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-200">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold sm:text-lg">
                Importar SIAGIE 2026 (Bloque IV)
              </h2>
              <p className="text-xs text-sky-100/90">
                Lee nativamente Consolidados multi-hoja (.xlsx con &quot;Resumen&quot; y
                columnas NL 01..NL 0N), CSV/TSV o texto pegado.
                {activeGrado && activeSeccion
                  ? ` Aula activa: ${activeGrado} “${activeSeccion}”.`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-sky-100 transition hover:bg-white/15 hover:text-white"
            aria-label="Cerrar importador SIAGIE"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Role lock notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-[#0C4A6E]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0284C7]" />
              <span>
                {isAreaLocked ? (
                  <>
                    <strong>Candado de área activo:</strong> solo se importarán notas de{' '}
                    <strong>{restrictedArea}</strong>.
                  </>
                ) : (
                  <>
                    <strong>Aislamiento por bloques:</strong> actualiza únicamente el{' '}
                    <strong>Bloque IV</strong> (borrador parcial) y completa DNI/Código
                    vacíos del <strong>Bloque I</strong>, sin tocar II–III, V–VI, VII ni
                    VIII.
                  </>
                )}
              </span>
            </div>
            <span className="font-semibold text-slate-600">
              {redisConnected ? 'Sincroniza con Upstash Redis' : 'Guardado local'}
            </span>
          </div>

          {/* Source tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSourceTab('file')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sourceTab === 'file'
                    ? 'bg-[#0C4A6E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Subir archivo (.xlsx / .csv)
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('paste')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sourceTab === 'paste'
                    ? 'bg-[#0C4A6E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Pegar desde Excel
              </button>
            </div>
            {sheets.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-semibold text-slate-600 underline hover:text-[#0C4A6E]"
              >
                Cargar otro archivo
              </button>
            )}
          </div>

          {/* Upload / Paste panel */}
          {sheets.length === 0 && sourceTab === 'file' && (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-sky-300 bg-sky-50/50 px-6 py-8 text-center">
              <Upload className="mb-2 h-8 w-8 text-[#0284C7]" />
              <p className="text-sm font-semibold text-slate-800">
                Selecciona tu archivo SIAGIE (máx. 12 MB)
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-600">
                Admite Consolidados oficiales multi-hoja (.xlsx con &quot;Resumen&quot; y
                hojas 0001-ART Y CULT … 063-MATE), padrones o archivos CSV/TSV.
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xlsm,.csv,.tsv,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => fileRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#0369A1] disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Leyendo archivo...
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="h-4 w-4" />
                    Elegir archivo
                  </>
                )}
              </button>
            </div>
          )}

          {sheets.length === 0 && sourceTab === 'paste' && (
            <div className="space-y-2.5">
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={7}
                placeholder="Pega aquí las filas con encabezados (Grado, Sección, Cód. Estudiante, Nombres, NL 01, NL 02... o columnas por área)."
                className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-800 focus:border-[#0284C7] focus:outline-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParsePaste}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0284C7] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0369A1]"
                >
                  Analizar texto pegado
                </button>
              </div>
            </div>
          )}

          {parseError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Parsed controls */}
          {sheets.length > 0 && (
            <div className="space-y-4">
              {/* Consolidado auto-detection toggle & aggregation */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  {detection?.isConsolidado && (
                    <>
                      <span className="text-xs font-semibold text-slate-700">Modo:</span>
                      <button
                        type="button"
                        onClick={() => setImportMode('consolidado')}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                          importMode === 'consolidado'
                            ? 'bg-[#0C4A6E] text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Consolidado multi-hoja (recomendado)
                      </button>
                      <button
                        type="button"
                        onClick={() => setImportMode('single')}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                          importMode === 'single'
                            ? 'bg-[#0C4A6E] text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        Hoja individual
                      </button>
                    </>
                  )}
                  {!detection?.isConsolidado && (
                    <span className="text-xs font-semibold text-slate-700">
                      Hoja cargada: {activeSheet?.name} ({activeSheet?.rows.length || 0}{' '}
                      filas)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <label className="font-semibold text-slate-700" htmlFor="siagie-agg">
                    Agrupación NL:
                  </label>
                  <select
                    id="siagie-agg"
                    value={aggregationMode}
                    onChange={(e) => setAggregationMode(e.target.value as AggregationMode)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                  >
                    <option value="mode">Moda (más frecuente)</option>
                    <option value="avg">Promedio redondeado</option>
                  </select>
                </div>
              </div>

              {/* Consolidado Audit Banner */}
              {importMode === 'consolidado' && consolidadoResult && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700">
                  <div className="mb-2 flex flex-wrap items-center gap-2 font-bold text-[#0C4A6E]">
                    <Info className="h-4 w-4 text-[#0284C7]" />
                    <span>Auditoría del Consolidado SIAGIE</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-md border border-sky-200 bg-white px-2 py-1 font-medium">
                      Hojas de área:{' '}
                      <strong>{consolidadoResult.detection.areaSheets.length}</strong>
                    </span>
                    {consolidadoResult.audit.castSegnlSkipped && (
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 font-medium text-amber-900">
                        0002-CAST SEGNL omitida (vacía)
                      </span>
                    )}
                    {consolidadoResult.audit.transversalSheetsSkipped.length > 0 && (
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium">
                        Transversales omitidas:{' '}
                        {consolidadoResult.audit.transversalSheetsSkipped.join(', ')}
                      </span>
                    )}
                    {consolidadoResult.detection.hasResumen && (
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium">
                        Hoja &quot;Resumen&quot; excluida
                      </span>
                    )}
                    {consolidadoResult.audit.trasladadosSkipped && (
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 font-medium text-amber-900">
                        Hoja &quot;trasladados&quot; excluida
                      </span>
                    )}
                    {consolidadoResult.audit.trailingSummaryRowsSkipped > 0 && (
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium">
                        Cuadros resumen ignorados:{' '}
                        {consolidadoResult.audit.trailingSummaryRowsSkipped}
                      </span>
                    )}
                    <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 font-medium text-emerald-900">
                      EXO preservados: {consolidadoResult.audit.exoCellsCount} celdas (
                      {consolidadoResult.audit.exoStudentsCount} est.)
                    </span>
                    {consolidadoResult.audit.sectionFilteredOut > 0 && (
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium">
                        Filtradas de otras secciones:{' '}
                        {consolidadoResult.audit.sectionFilteredOut}
                      </span>
                    )}
                    {consolidadoResult.audit.invalidTokens.length > 0 && (
                      <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-800">
                        Tokens inválidos alertados:{' '}
                        {consolidadoResult.audit.invalidTokens.length} (ej.{' '}
                        {consolidadoResult.audit.invalidTokens
                          .slice(0, 3)
                          .map((t) => `"${t.token}"`)
                          .join(', ')}
                        )
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Single-sheet mapping */}
              {importMode === 'single' && activeSheet && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                  {sheets.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label className="font-semibold text-slate-700" htmlFor="siagie-sheet">
                        Hoja:
                      </label>
                      <select
                        id="siagie-sheet"
                        value={activeSheetIdx}
                        onChange={(e) => handleSelectSheet(Number(e.target.value))}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                      >
                        {sheets.map((s, idx) => (
                          <option key={s.name} value={idx}>
                            {s.name} ({s.rows.length} filas)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Nombres
                      </span>
                      <select
                        value={mapping.nombreCol}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, nombreCol: Number(e.target.value) }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>— No usar —</option>
                        {columnOptions.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">DNI</span>
                      <select
                        value={mapping.dniCol}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, dniCol: Number(e.target.value) }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>— No usar —</option>
                        {columnOptions.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Cód. Estudiante
                      </span>
                      <select
                        value={mapping.codigoCol}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, codigoCol: Number(e.target.value) }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>— No usar —</option>
                        {columnOptions.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Área (si aplica)
                      </span>
                      <select
                        value={mapping.areaCol}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, areaCol: Number(e.target.value) }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>— Usar área fija —</option>
                        {columnOptions.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Nota única
                      </span>
                      <select
                        value={mapping.notaCol}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, notaCol: Number(e.target.value) }))
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value={-1}>— Usar NL 01..0N —</option>
                        {columnOptions.map((c) => (
                          <option key={c.index} value={c.index}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="text-xs">
                      <span className="mb-1 block font-semibold text-slate-700">
                        Área fija
                      </span>
                      <select
                        value={isAreaLocked && restrictedArea ? restrictedArea : defaultArea}
                        disabled={isAreaLocked}
                        onChange={(e) => setDefaultArea(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                      >
                        {(isAreaLocked && restrictedArea
                          ? [restrictedArea]
                          : availableAreas
                        ).map((area) => (
                          <option key={area} value={area}>
                            {area}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* NL column toggles */}
                  {columnOptions.some((c) => /^Col\. [A-Z]+ \(NL/i.test(c.label)) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-slate-600">
                        Columnas NL detectadas:
                      </span>
                      {columnOptions
                        .filter((c) => /NL\s*\d+/i.test(c.label))
                        .map((c) => {
                          const active = mapping.nlCols.includes(c.index);
                          return (
                            <button
                              key={c.index}
                              type="button"
                              onClick={() => toggleNlCol(c.index)}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-[#0284C7] bg-sky-100 text-[#0C4A6E]'
                                  : 'border-slate-300 bg-white text-slate-600'
                              }`}
                            >
                              {c.label}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {/* Summary KPIs */}
              {activeSummary && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-[11px] font-semibold text-emerald-800">
                      Coincidencias válidas
                    </p>
                    <p className="text-xl font-bold text-emerald-950">
                      {activeSummary.matched.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                    <p className="text-[11px] font-semibold text-[#0C4A6E]">
                      Estudiantes únicos
                    </p>
                    <p className="text-xl font-bold text-[#082F49]">
                      {activeSummary.uniqueStudentsCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-[11px] font-semibold text-amber-900">
                      Sin cruce / omitidas
                    </p>
                    <p className="text-xl font-bold text-amber-950">
                      {activeSummary.unmatched.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold text-slate-600">
                      Áreas afectadas
                    </p>
                    <p className="text-xl font-bold text-slate-900">
                      {activeSummary.affectedAreas.length}
                    </p>
                  </div>
                </div>
              )}

              {/* Options */}
              <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={fillDefaultDesc}
                    onChange={(e) => setFillDefaultDesc(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
                  />
                  <span>
                    Rellenar descripción pedagógica base si está vacía (no pisa textos
                    ya redactados)
                  </span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={saveDniIfEmpty}
                    onChange={(e) => setSaveDniIfEmpty(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0284C7]"
                  />
                  <span>Completar DNI / Código de Estudiante vacíos en el Bloque I</span>
                </label>
              </div>

              {/* Preview tabs */}
              {activeSummary && (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('matched')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        previewTab === 'matched'
                          ? 'bg-[#0C4A6E] text-white'
                          : 'text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Coincidencias ({activeSummary.matched.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('unmatched')}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                        previewTab === 'unmatched'
                          ? 'bg-amber-600 text-white'
                          : 'text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Sin cruce ({activeSummary.unmatched.length})
                    </button>
                  </div>

                  <div className="max-h-64 overflow-auto">
                    {previewTab === 'matched' ? (
                      activeSummary.matched.length === 0 ? (
                        <p className="p-4 text-center text-xs text-slate-500">
                          No hay coincidencias válidas para aplicar en esta aula.
                        </p>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-slate-100 text-[11px] font-bold text-slate-700">
                            <tr>
                              <th className="px-3 py-2">Fila</th>
                              <th className="px-3 py-2">Hoja / Área</th>
                              <th className="px-3 py-2">Estudiante (nómina)</th>
                              <th className="px-3 py-2">Cruce</th>
                              <th className="px-3 py-2">Nota</th>
                              <th className="px-3 py-2">Competencias / Raw</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeSummary.matched.slice(0, 150).map((m, i) => (
                              <tr key={`${m.studentId}-${m.area}-${i}`} className="hover:bg-sky-50/40">
                                <td className="px-3 py-1.5 text-slate-500">{m.rowIndex}</td>
                                <td className="px-3 py-1.5">
                                  <div className="font-semibold text-slate-800">{m.area}</div>
                                  {m.sheetName && (
                                    <div className="text-[10px] text-slate-500">
                                      {m.sheetName}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-1.5 font-medium text-slate-800">
                                  {m.studentName}
                                </td>
                                <td className="px-3 py-1.5 text-slate-600">
                                  {MATCH_BADGE[m.matchedBy] || m.matchedBy}
                                </td>
                                <td className="px-3 py-1.5">
                                  <span
                                    className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                                      NOTA_BADGE[m.nota] || 'bg-slate-100 text-slate-800'
                                    }`}
                                  >
                                    {m.nota}
                                  </span>
                                </td>
                                <td className="px-3 py-1.5 text-slate-600">
                                  <span>{m.rawValue}</span>
                                  {m.invalidTokens && m.invalidTokens.length > 0 && (
                                    <span className="ml-1.5 font-semibold text-rose-700">
                                      (inválido: {m.invalidTokens.join(', ')})
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                    ) : activeSummary.unmatched.length === 0 ? (
                      <p className="p-4 text-center text-xs text-emerald-700">
                        ¡Sin filas pendientes! Todas las filas válidas cruzaron con el aula.
                      </p>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-amber-50 text-[11px] font-bold text-amber-900">
                          <tr>
                            <th className="px-3 py-2">Fila</th>
                            <th className="px-3 py-2">Nombre origen</th>
                            <th className="px-3 py-2">DNI / Código</th>
                            <th className="px-3 py-2">Área</th>
                            <th className="px-3 py-2">Valor</th>
                            <th className="px-3 py-2">Motivo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeSummary.unmatched.slice(0, 150).map((u, i) => (
                            <tr key={`${u.rowIndex}-${i}`}>
                              <td className="px-3 py-1.5 text-slate-500">{u.rowIndex}</td>
                              <td className="px-3 py-1.5 font-medium text-slate-800">
                                {u.rawName || '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-slate-600">
                                {u.rawDni || u.rawCodigo || '—'}
                              </td>
                              <td className="px-3 py-1.5 text-slate-700">{u.area}</td>
                              <td className="px-3 py-1.5 text-slate-600">
                                {u.rawValue || '—'}
                              </td>
                              <td className="px-3 py-1.5 text-amber-800">{u.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {((previewTab === 'matched' && (activeSummary.matched.length > 150)) ||
                    (previewTab === 'unmatched' && activeSummary.unmatched.length > 150)) && (
                    <p className="border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
                      Mostrando los primeros 150 registros en vista previa. Al aplicar se
                      procesarán todos.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || !activeSummary || activeSummary.matched.length === 0}
            onClick={handleApply}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0C4A6E] px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#082F49] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Aplicando y guardando...
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Aplicar {activeSummary?.matched.length || 0} notas al Bloque IV
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
