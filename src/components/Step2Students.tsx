import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Database,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { NominaMeta, StudentRecord } from '../types';
import {
  SAMPLE_STUDENTS_RAW,
  createStudentFromParsedLine,
  parseStudentLines,
  parseViveConFields,
} from '../lib/templates';

interface Step2StudentsProps {
  students: StudentRecord[];
  areas: string[];
  expectedCount?: number | null;
  classroomLabel?: string;
  isReadOnly?: boolean;
  demoMode?: boolean;
  nominaMeta?: NominaMeta;
  onRefreshNomina?: () => void;
  onImportPayload?: (
    file: File,
    onProgress: (msg: string) => void
  ) => Promise<{ ok: boolean; message: string }>;
  onSetStudents: (next: StudentRecord[]) => void;
  onUpdateStudent: (id: string, patch: Partial<StudentRecord>) => void;
  onDeleteStudent: (id: string) => void;
  onBack: () => void;
  onNext: () => void;
}

export const Step2Students: React.FC<Step2StudentsProps> = ({
  students,
  areas,
  expectedCount = null,
  classroomLabel = '',
  isReadOnly = false,
  demoMode = false,
  nominaMeta,
  onRefreshNomina,
  onImportPayload,
  onSetStudents,
  onUpdateStudent,
  onDeleteStudent,
  onBack,
  onNext,
}) => {
  const [pasteText, setPasteText] = useState('');
  const [search, setSearch] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualAge, setManualAge] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [importingPayload, setImportingPayload] = useState(false);
  const [importStatus, setImportStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const payloadInputRef = useRef<HTMLInputElement | null>(null);

  const handlePayloadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportPayload || isReadOnly) return;
    setImportingPayload(true);
    setImportStatus({ ok: true, message: 'Leyendo archivo...' });
    try {
      const result = await onImportPayload(file, (msg) => {
        setImportStatus({ ok: true, message: msg });
      });
      setImportStatus(result);
    } finally {
      setImportingPayload(false);
    }
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const normalizeStudentKey = (value: string): string =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

  const mergeParsedIntoExisting = (
    existing: StudentRecord,
    parsed: ReturnType<typeof parseStudentLines>[number]
  ): StudentRecord => {
    const viveInfo = parsed.conQuienVive ? parseViveConFields(parsed.conQuienVive) : null;
    const condScore = parsed.conductaPuntaje || existing.conductaPuntaje || '';
    const condNum = Number(String(condScore).replace(',', '.'));
    const nextAreas = { ...(existing.areasLogros || {}), ...(parsed.areasLogros || {}) };
    const hasParsedCrit = Boolean(
      parsed.criteriosResumen ||
        parsed.comprensionLectora ||
        parsed.asisteRegularmente ||
        parsed.conductaPuntaje
    );
    const hasParsedCalif = Boolean(
      parsed.calificativosResumen || Object.keys(parsed.areasLogros || {}).length > 0
    );
    return {
      ...existing,
      name: parsed.name || existing.name,
      edad: parsed.edad || existing.edad,
      hermanos: parsed.hermanos || existing.hermanos,
      contacto: parsed.contacto || existing.contacto,
      ...(viveInfo
        ? {
            conQuienVive: viveInfo.conQuienVive,
            viveCon: viveInfo.viveCon,
            viveConMulti: viveInfo.viveConMulti,
            viveConObs: viveInfo.viveConObs,
          }
        : {}),
      ...(parsed.comprensionLectora ? { comprensionLectora: parsed.comprensionLectora } : {}),
      ...(parsed.asisteRegularmente ? { asisteRegularmente: parsed.asisteRegularmente } : {}),
      ...(parsed.conductaPuntaje ? { conductaPuntaje: parsed.conductaPuntaje } : {}),
      ...(hasParsedCrit
        ? {
            criterios: {
              resumen: parsed.criteriosResumen,
              comprensionLectora: parsed.comprensionLectora || existing.comprensionLectora,
              asistencia: parsed.asisteRegularmente || existing.asisteRegularmente,
              conductaPuntaje: condScore,
              requiereSustentoConducta:
                Boolean(String(condScore).trim()) && Number.isFinite(condNum) && condNum < 14,
            },
          }
        : {}),
      areasLogros: nextAreas,
      ...(hasParsedCalif
        ? {
            calificativos: {
              resumen: parsed.calificativosResumen,
              areasCount: Object.keys(nextAreas).length,
              porArea: Object.entries(nextAreas).map(([area, e]) => ({
                area,
                nota: e.nota,
              })),
            },
          }
        : {}),
    };
  };

  const handleAppendFromPaste = () => {
    if (isReadOnly) return;
    const parsed = parseStudentLines(pasteText, areas);
    if (!parsed.length) {
      showNotice('Pega al menos un nombre de estudiante en el cuadro.');
      return;
    }
    const nextList = [...students];
    const indexByName = new Map<string, number>();
    nextList.forEach((s, idx) => indexByName.set(normalizeStudentKey(s.name), idx));

    let added = 0;
    let updated = 0;
    for (const p of parsed) {
      const key = normalizeStudentKey(p.name);
      const existingIdx = indexByName.get(key);
      if (existingIdx !== undefined) {
        nextList[existingIdx] = mergeParsedIntoExisting(nextList[existingIdx], p);
        updated += 1;
      } else {
        const created = createStudentFromParsedLine(p, nextList.length);
        indexByName.set(key, nextList.length);
        nextList.push(created);
        added += 1;
      }
    }
    onSetStudents(nextList);
    setPasteText('');
    showNotice(
      updated > 0 && added > 0
        ? `Se agregaron ${added} y se actualizaron ${updated} estudiantes en sus campos correspondientes.`
        : updated > 0
        ? `Se actualizaron ${updated} estudiantes con los campos pegados.`
        : `Se agregaron ${added} estudiantes a la lista.`
    );
  };

  const handleReplaceFromPaste = () => {
    if (isReadOnly) return;
    const parsed = parseStudentLines(pasteText, areas);
    if (!parsed.length) {
      showNotice('Pega primero la lista que reemplazará a la actual.');
      return;
    }
    const fresh = parsed.map((p, idx) => createStudentFromParsedLine(p, idx));
    onSetStudents(fresh);
    setPasteText('');
    setConfirmClearAll(false);
    showNotice(`Lista reemplazada con ${fresh.length} estudiantes (campos ordenados automáticamente).`);
  };

  const handleClearAll = () => {
    if (isReadOnly) return;
    const count = students.length;
    if (count === 0) return;
    onSetStudents([]);
    setSearch('');
    setConfirmClearAll(false);
    showNotice(`Se borraron ${count} estudiantes. Ya puedes cargar una nueva lista.`);
  };

  const handleLoadSample = () => {
    if (isReadOnly || !demoMode) return;
    setPasteText(SAMPLE_STUDENTS_RAW);
  };

  const handleAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    const trimmed = manualName.trim();
    if (!trimmed) return;
    const item = createStudentFromParsedLine(
      {
        name: trimmed,
        edad: manualAge.trim(),
        hermanos: '',
        contacto: '',
        conQuienVive: '',
        comprensionLectora: '',
        asisteRegularmente: '',
        conductaPuntaje: '',
        criteriosResumen: '',
        calificativosResumen: '',
        areasLogros: {},
      },
      students.length
    );
    onSetStudents([...students, item]);
    setManualName('');
    setManualAge('');
    showNotice(`Se agregó a ${trimmed}.`);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.dni || '').toLowerCase().includes(q)
    );
  }, [students, search]);

  const formatConQuienVive = (s: StudentRecord): string => {
    if (s.conQuienVive && s.conQuienVive.trim()) return s.conQuienVive.trim();
    if (Array.isArray(s.viveConMulti) && s.viveConMulti.length > 0) {
      return s.viveConMulti.join(', ');
    }
    return s.viveCon || '—';
  };

  const formatCriterios = (s: StudentRecord): { text: string; alertBelow14: boolean } => {
    if (s.criterios?.resumen) {
      return {
        text: s.criterios.resumen,
        alertBelow14: Boolean(s.criterios.requiereSustentoConducta),
      };
    }
    const parts: string[] = [];
    if (s.comprensionLectora) parts.push(`CL: ${s.comprensionLectora}`);
    if (s.asisteRegularmente) parts.push(`Asist.: ${s.asisteRegularmente}`);
    if (s.conductaPuntaje) parts.push(`Cond.: ${s.conductaPuntaje}/20`);
    const scoreNum = Number(String(s.conductaPuntaje || '').replace(',', '.'));
    const alertBelow14 =
      Boolean(s.conductaPuntaje?.trim()) && Number.isFinite(scoreNum) && scoreNum < 14;
    return { text: parts.join(' · ') || '—', alertBelow14 };
  };

  const formatCalificativos = (s: StudentRecord): string => {
    if (s.calificativos?.resumen) return s.calificativos.resumen;
    const entries = Object.values(s.areasLogros || {});
    if (entries.length === 0) return s.conductaNota ? `Cond.: ${s.conductaNota}` : '—';
    const counts = new Map<string, number>();
    for (const e of entries) {
      if (e?.nota) counts.set(e.nota, (counts.get(e.nota) || 0) + 1);
    }
    const parts = ['AD', 'A', 'B', 'C']
      .filter((lvl) => (counts.get(lvl) || 0) > 0)
      .map((lvl) => `${lvl}:${counts.get(lvl)}`);
    return parts.join(' ') || '—';
  };

  return (
    <div className="space-y-6">
      {/* Paste box (Admin / PIP only) */}
      {!isReadOnly ? (
        <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-6 md:p-8 shadow-sm">
          <div className="mb-4">
            <h2 className="text-xl font-bold text-[#082F49] tracking-tight">
              Pega la relación de estudiantes
            </h2>
            <p className="text-sm text-slate-700 mt-1">
              Copia y pega directamente desde Excel o SIAGIE (un estudiante por línea). Se ordena automáticamente en cada columna:{' '}
              <span className="font-mono text-xs font-semibold text-[#0B3B60] bg-[#EAF3FA] px-1.5 py-0.5 rounded">
                APELLIDOS, NOMBRES, Edad, Hermanos, Contacto, Con quién vive, Criterios, Calificativos
              </span>{' '}
              (los últimos campos son opcionales; puedes dejar espacios vacíos entre comas).
            </p>
          </div>

          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={6}
            placeholder={`Ejemplo:\nQUISPE MAMANI, Luis Alberto, 12, , 999888777, Madre y Padre\nHERRERA LÓPEZ, Sofía Camila, 12, Hermano: Mateo (2.° A), 988777666, Madre, CL: Logrado · Asist.: Siempre · Cond.: 16/20, AD:3 A:5`}
            className="w-full p-3.5 text-sm bg-slate-50 border border-slate-400 rounded-lg text-slate-900 placeholder:text-slate-500 font-sans focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0B3B60]/20 focus:border-[#0B3B60]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleAppendFromPaste}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B3B60] hover:bg-[#082F49] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <Plus className="w-4 h-4" />
                Agregar a la lista
              </button>
              {students.length > 0 && (
                <button
                  type="button"
                  onClick={handleReplaceFromPaste}
                  className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  Reemplazar lista
                </button>
              )}
              {onImportPayload && (
                <>
                  <input
                    ref={payloadInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => void handlePayloadFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={importingPayload}
                    onClick={() => payloadInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-400 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
                  >
                    <Upload className="w-4 h-4" />
                    {importingPayload ? 'Cargando...' : 'Cargar payload SIAGIE (.json)'}
                  </button>
                </>
              )}
              {demoMode && (
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="px-3 py-2 text-sm text-[#0369A1] hover:text-[#0C4A6E] font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  Cargar ejemplo demo (8 alumnos)
                </button>
              )}
            </div>
            {(importStatus || notice) && (
              <span
                className={`text-sm font-medium ${
                  importStatus && !importStatus.ok ? 'text-red-700' : 'text-emerald-700'
                }`}
              >
                {importStatus ? importStatus.message : notice}
              </span>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-300 bg-slate-50 px-5 py-4 flex items-center gap-3 text-sm text-slate-700">
          <Lock className="w-4 h-4 text-[#0B3B60] shrink-0" />
          <span>
            Vista de <strong>solo lectura</strong> para tu rol. Solo <strong>Admin / PIP</strong> puede agregar, editar o eliminar estudiantes de la nómina en el Paso 2.
          </span>
        </section>
      )}

      {/* Current student list */}
      <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-6 md:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#082F49] tracking-tight tabular-nums flex flex-wrap items-center gap-2">
              <span>
                Estudiantes cargados ({students.length}
                {expectedCount !== null ? ` / ${expectedCount} matriculados` : ''})
              </span>
              {nominaMeta && nominaMeta.source === 'redis' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <Database className="w-3 h-3" />
                  Nómina real (Redis)
                </span>
              )}
              {nominaMeta && nominaMeta.loading && (
                <span className="text-xs font-medium text-slate-500">
                  Consultando Redis...
                </span>
              )}
            </h2>
            <p className="text-sm text-slate-700 mt-0.5">
              {isReadOnly
                ? 'Consulta edad, con quién vive, criterios y calificativos registrados en el aula.'
                : 'Edita edad, número de hermanos o contacto si deseas que salga impreso en la ficha. Los campos con quién vive, criterios y calificativos provienen del backend.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
            {onRefreshNomina && (
              <button
                type="button"
                onClick={onRefreshNomina}
                disabled={Boolean(nominaMeta?.loading)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${nominaMeta?.loading ? 'animate-spin' : ''}`} />
                Actualizar nómina
              </button>
            )}

            {students.length > 0 && (
              <div className="relative flex-1 sm:flex-none sm:w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar nombre o DNI..."
                  className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0284C7]"
                />
              </div>
            )}

            {!isReadOnly && students.length > 0 && (
              confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 h-9 shrink-0">
                  <span className="text-xs font-medium text-red-800 whitespace-nowrap">
                    ¿Vaciar lista?
                  </span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Sí, borrar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2 py-1 rounded bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-red-200 hover:bg-red-50 text-red-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  Borrar todo
                </button>
              )
            )}
          </div>
        </div>

        {/* Add one student inline (Admin / PIP only) */}
        {!isReadOnly && (
          <form onSubmit={handleAddSingle} className="flex flex-col sm:flex-row gap-2.5 mb-5">
            <input
              type="text"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Añadir un estudiante (APELLIDOS Y NOMBRES)"
              className="flex-1 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0284C7]"
            />
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              value={manualAge}
              onChange={(e) => setManualAge(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="Edad"
              className="w-full sm:w-20 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0284C7]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              Añadir
            </button>
          </form>
        )}

        {students.length === 0 ? (
          <div className="border border-dashed border-slate-300 rounded-lg py-10 px-4 text-center bg-white/70">
            <p className="text-sm font-medium text-slate-700">
              {nominaMeta?.source === 'empty'
                ? `No hay nómina registrada en Upstash Redis para ${classroomLabel || 'esta sección'}.`
                : 'Aún no hay estudiantes en esta aula.'}
            </p>
            <p className="text-sm text-slate-500 mt-1">
              {nominaMeta?.message
                ? nominaMeta.message
                : isReadOnly
                ? 'Solicita a Admin / PIP cargar o sincronizar la nómina SIAGIE del aula.'
                : 'Pega la lista desde SIAGIE arriba o abre un aula guardada desde la nube.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#0B3B60]/30 rounded-lg bg-white/95">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#0B3B60] text-white border-b border-[#0B3B60]">
                  <th className="py-2.5 px-3 text-left font-semibold w-10">N.°</th>
                  <th className="py-2.5 px-3 text-left font-semibold min-w-[220px]">
                    Apellidos y Nombres
                  </th>
                  <th className="py-2.5 px-3 text-left font-semibold w-20">Edad</th>
                  <th className="py-2.5 px-3 text-left font-semibold min-w-[140px]">
                    Con quién vive
                  </th>
                  <th className="py-2.5 px-3 text-left font-semibold min-w-[180px]">
                    Criterios
                  </th>
                  <th className="py-2.5 px-3 text-left font-semibold min-w-[140px]">
                    Calificativos
                  </th>
                  {!isReadOnly && (
                    <>
                      <th className="py-2.5 px-3 text-left font-semibold w-36">
                        Hermanos / lugar
                      </th>
                      <th className="py-2.5 px-3 text-left font-semibold w-32">
                        Contacto PPFF
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold w-12">Quitar</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((s) => {
                  const realIndex = students.findIndex((item) => item.id === s.id);
                  const criteriosInfo = formatCriterios(s);
                  return (
                    <tr key={s.id} className="even:bg-slate-50/70 hover:bg-[#EAF3FA]/60">
                      <td className="py-2 px-3 text-slate-700 font-mono text-xs font-semibold tabular-nums">
                        {realIndex + 1}
                      </td>
                      <td className="py-1.5 px-3">
                        {isReadOnly ? (
                          <div className="font-medium text-slate-900">{s.name}</div>
                        ) : (
                          <input
                            type="text"
                            value={s.name}
                            onChange={(e) => onUpdateStudent(s.id, { name: e.target.value })}
                            className="w-full h-8 px-2 text-sm font-medium text-slate-900 bg-transparent border border-transparent hover:border-slate-300 focus:border-[#0284C7] focus:bg-white rounded focus:outline-none"
                          />
                        )}
                        {s.dni && (
                          <div className="text-[11px] font-mono text-slate-500 px-2">
                            DNI: {s.dni}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-3">
                        {isReadOnly ? (
                          <span className="tabular-nums text-slate-800">{s.edad || '—'}</span>
                        ) : (
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="—"
                            value={s.edad}
                            onChange={(e) =>
                              onUpdateStudent(s.id, { edad: e.target.value.replace(/[^\d]/g, '') })
                            }
                            className="w-16 h-8 px-2 text-sm tabular-nums bg-transparent border border-slate-200 focus:border-[#0284C7] focus:bg-white rounded focus:outline-none"
                          />
                        )}
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-700">
                        {formatConQuienVive(s)}
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-700">
                        <span>{criteriosInfo.text}</span>
                        {criteriosInfo.alertBelow14 && (
                          <span className="ml-1.5 inline-block text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                            &lt; 14
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-xs font-mono text-slate-800">
                        {formatCalificativos(s)}
                      </td>
                      {!isReadOnly && (
                        <>
                          <td className="py-1.5 px-3">
                            <input
                              type="text"
                              placeholder="Opcional"
                              value={s.hermanos}
                              onChange={(e) => onUpdateStudent(s.id, { hermanos: e.target.value })}
                              className="w-full h-8 px-2 text-sm bg-transparent border border-slate-200 focus:border-[#0284C7] focus:bg-white rounded focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-3">
                            <input
                              type="text"
                              placeholder="Opcional"
                              value={s.contacto}
                              onChange={(e) => onUpdateStudent(s.id, { contacto: e.target.value })}
                              className="w-full h-8 px-2 text-sm tabular-nums bg-transparent border border-slate-200 focus:border-[#0284C7] focus:bg-white rounded focus:outline-none"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onDeleteStudent(s.id)}
                              aria-label={`Eliminar a ${s.name}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-7 pt-5 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Atrás
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={students.length === 0}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B3B60] hover:bg-[#082F49] disabled:bg-slate-400 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
          >
            Continuar a Llenado
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
