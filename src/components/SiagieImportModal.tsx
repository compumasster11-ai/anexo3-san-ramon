import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import type { StudentRecord } from '../types';
import {
  applySiagieMatchesToStudents,
  guessColumnMapping,
  matchSiagieRows,
  parseCsvFile,
  parseDelimitedText,
  parseXlsxFile,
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

export const SiagieImportModal: React.FC<SiagieImportModalProps> = ({
  open,
  onClose,
  students,
  availableAreas,
  restrictedArea,
  redisConnected,
  onApplyAndSave,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [sourceTab, setSourceTab] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState('');
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>({
    studentCol: 0,
    dniCol: -1,
    areaCol: -1,
    levelCol: 1,
    descCol: 2,
    fixedArea:
      restrictedArea && restrictedArea !== 'ALL'
        ? restrictedArea
        : availableAreas[0] || 'Matemática',
  });
  const [previewTab, setPreviewTab] = useState<'matched' | 'unmatched'>('matched');
  const [fillDefaultDesc, setFillDefaultDesc] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const isAreaLocked = Boolean(restrictedArea && restrictedArea !== 'ALL');

  const activeSheet = sheets[activeSheetIdx] || null;
  const rows = activeSheet?.rows || [];
  const columnCount = useMemo(
    () => rows.slice(0, 10).reduce((max, r) => Math.max(max, r.length), 0),
    [rows]
  );

  const headerLabels = useMemo(() => {
    const first = rows[0] || [];
    return Array.from({ length: columnCount }, (_, i) => {
      const letter =
        i < 26
          ? String.fromCharCode(65 + i)
          : `${String.fromCharCode(64 + Math.floor(i / 26))}${String.fromCharCode(65 + (i % 26))}`;
      const label = hasHeader && first[i] ? ` (${first[i].slice(0, 26)})` : '';
      return { index: i, label: `Col. ${letter}${label}` };
    });
  }, [rows, columnCount, hasHeader]);

  const matchSummary = useMemo(() => {
    if (!rows.length) return null;
    return matchSiagieRows(
      rows,
      hasHeader,
      mapping,
      students,
      availableAreas,
      restrictedArea
    );
  }, [rows, hasHeader, mapping, students, availableAreas, restrictedArea]);

  if (!open) return null;

  const applyParsedSheets = (parsed: ParsedSheet[], idx = 0) => {
    setSheets(parsed);
    setActiveSheetIdx(idx);
    const firstRows = parsed[idx]?.rows || [];
    const headerRow = firstRows[0] || [];
    const guessed = guessColumnMapping(headerRow, availableAreas, restrictedArea);
    setMapping(guessed);
    setParseError(null);
    setPreviewTab('matched');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setParseError(null);
    try {
      const lower = file.name.toLowerCase();
      const parsed = lower.endsWith('.xlsx')
        ? await parseXlsxFile(file)
        : await parseCsvFile(file);
      applyParsedSheets(parsed, 0);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.'
      );
      setSheets([]);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleParsePaste = () => {
    setParseError(null);
    const parsedRows = parseDelimitedText(pasteText);
    if (!parsedRows.length) {
      setParseError('Pega al menos una fila desde Excel o SIAGIE.');
      return;
    }
    applyParsedSheets([{ name: 'Datos pegados', rows: parsedRows }], 0);
  };

  const handleConfirm = async () => {
    if (!matchSummary || !matchSummary.matched.length) return;
    setSaving(true);
    try {
      const nextStudents = applySiagieMatchesToStudents(students, matchSummary.matched, {
        fillDefaultDescIfEmpty: fillDefaultDesc,
        saveDniIfEmpty: true,
      });
      const areaScope =
        isAreaLocked && restrictedArea
          ? restrictedArea
          : matchSummary.affectedAreas.length === 1
          ? matchSummary.affectedAreas[0]
          : 'ALL';
      const ok = await onApplyAndSave(nextStudents, {
        areaScope,
        matchedCount: matchSummary.matched.length,
        uniqueStudents: matchSummary.uniqueStudentsCount,
      });
      if (ok) {
        setSheets([]);
        setPasteText('');
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importar notas y logros desde SIAGIE"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-sky-50/75">
          <div>
            <h2 className="text-base font-bold text-[#0C4A6E] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0369A1]" />
              Importar Excel / CSV de SIAGIE (solo Punto IV)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Prellena niveles de logro (AD/A/B/C o 0–20) y conclusiones descriptivas cruzando con la nómina activa del Punto I, sin sobrescribir II–III ni V–VI.
              {isAreaLocked && (
                <>
                  {' '}
                  Área asignada: <strong className="text-[#0C4A6E]">{restrictedArea}</strong>.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Source selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setSourceTab('file')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  sourceTab === 'file' ? 'bg-[#0369A1] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Subir .xlsx / .csv
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('paste')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  sourceTab === 'paste' ? 'bg-[#0369A1] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pegar desde Excel
              </button>
            </div>

            {sheets.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-medium text-slate-600">Hoja:</span>
                <select
                  value={activeSheetIdx}
                  onChange={(e) => {
                    const nextIdx = Number(e.target.value);
                    applyParsedSheets(sheets, nextIdx);
                  }}
                  className="h-8 px-2 bg-white border border-slate-300 rounded-md"
                >
                  {sheets.map((s, idx) => (
                    <option key={s.name} value={idx}>
                      {s.name} ({s.rows.length} filas)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {sourceTab === 'file' ? (
            <div className="border-2 border-dashed border-sky-200 bg-sky-50/40 rounded-xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-[#0C4A6E]">
                  Selecciona el registro exportado de SIAGIE (.xlsx o .csv)
                </div>
                <p>
                  Se lee directamente en tu navegador (máx. 6 MB). Luego podrás mapear las columnas antes de guardar.
                </p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {loading ? 'Leyendo...' : 'Elegir archivo'}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-600">
                Copia columnas desde Excel o SIAGIE y pégalas aquí (por ejemplo: <strong>Apellidos y Nombres · Área · Nota · Conclusión descriptiva</strong>).
              </p>
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={`Estudiante\tÁrea\tLogro\tConclusión descriptiva\nAGUILAR QUISPE, María Fernanda\tMatemática\tA\tResuelve problemas de cantidad con pertinencia.`}
                className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={handleParsePaste}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-xs font-semibold cursor-pointer"
              >
                Analizar filas pegadas
              </button>
            </div>
          )}

          {parseError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
              {parseError}
            </div>
          )}

          {/* Column mapping */}
          {rows.length > 0 && (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#0C4A6E]">
                    1. Mapeo de columnas ({rows.length} filas detectadas)
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasHeader}
                      onChange={(e) => setHasHeader(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    La primera fila contiene encabezados
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Estudiante / Nombres
                    </label>
                    <select
                      value={mapping.studentCol}
                      onChange={(e) =>
                        setMapping({ ...mapping, studentCol: Number(e.target.value) })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md"
                    >
                      <option value={-1}>— No usar —</option>
                      {headerLabels.map((c) => (
                        <option key={c.index} value={c.index}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      DNI / Código (opcional)
                    </label>
                    <select
                      value={mapping.dniCol}
                      onChange={(e) =>
                        setMapping({ ...mapping, dniCol: Number(e.target.value) })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md"
                    >
                      <option value={-1}>— Ninguna —</option>
                      {headerLabels.map((c) => (
                        <option key={c.index} value={c.index}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mapping.areaCol === -1 ? 'Área fija' : 'Columna de Área'}
                    </label>
                    <select
                      value={isAreaLocked ? -1 : mapping.areaCol}
                      disabled={isAreaLocked}
                      onChange={(e) =>
                        setMapping({ ...mapping, areaCol: Number(e.target.value) })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md disabled:bg-slate-100"
                    >
                      <option value={-1}>Usar área fija →</option>
                      {headerLabels.map((c) => (
                        <option key={c.index} value={c.index}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    {mapping.areaCol === -1 && (
                      <select
                        value={isAreaLocked ? restrictedArea : mapping.fixedArea}
                        disabled={isAreaLocked}
                        onChange={(e) =>
                          setMapping({ ...mapping, fixedArea: e.target.value })
                        }
                        className="w-full h-8 px-2 mt-1.5 bg-white border border-sky-300 rounded-md text-[#0C4A6E] font-medium disabled:bg-slate-100"
                      >
                        {availableAreas.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nivel (AD/A/B/C o 0–20)
                    </label>
                    <select
                      value={mapping.levelCol}
                      onChange={(e) =>
                        setMapping({ ...mapping, levelCol: Number(e.target.value) })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md"
                    >
                      <option value={-1}>— Elegir —</option>
                      {headerLabels.map((c) => (
                        <option key={c.index} value={c.index}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Conclusión / Obs.
                    </label>
                    <select
                      value={mapping.descCol}
                      onChange={(e) =>
                        setMapping({ ...mapping, descCol: Number(e.target.value) })
                      }
                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md"
                    >
                      <option value={-1}>— Ninguna —</option>
                      {headerLabels.map((c) => (
                        <option key={c.index} value={c.index}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Preview summary */}
              {matchSummary && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('matched')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                          previewTab === 'matched'
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Coinciden: {matchSummary.matched.length} ({matchSummary.uniqueStudentsCount} alumnos)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('unmatched')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold cursor-pointer ${
                          previewTab === 'unmatched'
                            ? 'bg-amber-700 border-amber-700 text-white'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        No encontradas: {matchSummary.unmatched.length}
                      </button>
                      {matchSummary.skippedOutOfScope > 0 && (
                        <span className="text-slate-500">
                          ({matchSummary.skippedOutOfScope} omitidas de otra área)
                        </span>
                      )}
                    </div>

                    <label className="inline-flex items-center gap-1.5 text-[11.5px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fillDefaultDesc}
                        onChange={(e) => setFillDefaultDesc(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Completar con texto base CNEB si la conclusión está vacía
                    </label>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-60 overflow-y-auto">
                    {previewTab === 'matched' ? (
                      matchSummary.matched.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          Ninguna fila coincide todavía. Ajusta el mapeo de columnas o verifica la nómina en el Paso 2.
                        </div>
                      ) : (
                        <table className="w-full text-xs border-collapse">
                          <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-700">
                            <tr>
                              <th className="py-2 px-2.5 text-left w-12">Fila</th>
                              <th className="py-2 px-2.5 text-left">Estudiante (nómina)</th>
                              <th className="py-2 px-2.5 text-left w-28">Cruce</th>
                              <th className="py-2 px-2.5 text-left w-36">Área</th>
                              <th className="py-2 px-2.5 text-center w-16">Nota</th>
                              <th className="py-2 px-2.5 text-left">Conclusión / Obs.</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {matchSummary.matched.slice(0, 120).map((m, idx) => (
                              <tr key={`${m.rowIndex}-${idx}`} className="hover:bg-slate-50/70">
                                <td className="py-1.5 px-2.5 text-slate-500 tabular-nums">
                                  {m.rowIndex}
                                </td>
                                <td className="py-1.5 px-2.5 font-medium text-slate-900">
                                  {m.studentName}
                                </td>
                                <td className="py-1.5 px-2.5 text-[11px] text-slate-600">
                                  {m.matchType}
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-700">{m.area}</td>
                                <td className="py-1.5 px-2.5 text-center">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded border text-[11px] font-bold ${
                                      NOTA_BADGE[m.nota] || ''
                                    }`}
                                  >
                                    {m.nota}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2.5 text-slate-600 truncate max-w-[240px]">
                                  {m.descripcion || (
                                    <span className="italic text-slate-400">
                                      {fillDefaultDesc ? 'Texto base CNEB' : 'Conserva actual'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )
                    ) : matchSummary.unmatched.length === 0 ? (
                      <div className="p-6 text-center text-xs text-emerald-700 font-medium">
                        ¡Excelente! Todas las filas válidas coincidieron con la nómina activa.
                      </div>
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead className="bg-amber-50/70 sticky top-0 border-b border-amber-200 text-amber-950">
                          <tr>
                            <th className="py-2 px-2.5 text-left w-12">Fila</th>
                            <th className="py-2 px-2.5 text-left">Valor en archivo</th>
                            <th className="py-2 px-2.5 text-left w-28">DNI/Código</th>
                            <th className="py-2 px-2.5 text-left w-20">Nota</th>
                            <th className="py-2 px-2.5 text-left">Motivo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {matchSummary.unmatched.slice(0, 120).map((u, idx) => (
                            <tr key={`${u.rowIndex}-${idx}`}>
                              <td className="py-1.5 px-2.5 text-slate-500 tabular-nums">
                                {u.rowIndex}
                              </td>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">
                                {u.rawStudent || '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600 tabular-nums">
                                {u.rawDni || '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600">{u.rawLevel || '—'}</td>
                              <td className="py-1.5 px-2.5 text-amber-800">{u.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11.5px] text-slate-600">
            Solo se actualizan las áreas del <strong>Punto IV</strong>; los bloques II–III, V–VI, VII y VIII permanecen intactos.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-medium text-slate-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || !matchSummary || matchSummary.matched.length === 0}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {redisConnected
                ? 'Aplicar y guardar Punto IV en Redis'
                : 'Aplicar al Punto IV'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
