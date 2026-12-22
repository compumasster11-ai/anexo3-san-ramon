import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  FileSpreadsheet,
  FolderArchive,
  Printer,
  Upload,
} from 'lucide-react';
import type {
  AuthSession,
  BlockKey,
  ClassroomData,
  LocalBackupFilter,
  StudentRecord,
} from '../types';
import { FichaPreview } from './FichaPreview';
import { BlockTrafficLight } from './BlockTrafficLight';
import { canValidateClassroom, computeBlockTrafficLight } from '../lib/roles';
import { downloadClassroomZip, downloadWordDocument } from '../lib/exportDoc';
import {
  downloadConsolidatedCsv,
  downloadConsolidatedXlsx,
  downloadLocalBackupJson,
  downloadSingleAulaJson,
} from '../lib/exportSpreadsheet';
import { formatTutorSignature, getSedeAndTurno } from '../lib/templates';

type ExportScope = 'current' | LocalBackupFilter;

interface Step4ExportProps {
  classroom: ClassroomData;
  selectedStudentIndex: number;
  redisConnected: boolean;
  session?: AuthSession | null;
  rolesConfigured?: boolean;
  savingMeta?: boolean;
  onToggleBlockLock?: (block: BlockKey, nextLocked: boolean) => void;
  onToggleValidate?: (nextValidated: boolean) => void;
  onSelectStudentIndex: (idx: number) => void;
  onPrintSingle: (student: StudentRecord) => void;
  onPrintAll: () => void;
  onFetchLocalClassrooms: (local: LocalBackupFilter) => Promise<ClassroomData[]>;
  onImportBackupText: (rawText: string) => Promise<{ ok: boolean; message: string }>;
  onBack: () => void;
}

export const Step4Export: React.FC<Step4ExportProps> = ({
  classroom,
  selectedStudentIndex,
  redisConnected,
  session = null,
  rolesConfigured = false,
  savingMeta = false,
  onToggleBlockLock,
  onToggleValidate,
  onSelectStudentIndex,
  onPrintSingle,
  onPrintAll,
  onFetchLocalClassrooms,
  onImportBackupText,
  onBack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState<'single' | 'all' | 'zip' | 'xlsx' | 'csv' | 'json' | null>(null);
  const [scope, setScope] = useState<ExportScope>('current');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const { config, students } = classroom;
  const safeIndex = Math.min(Math.max(0, selectedStudentIndex), Math.max(0, students.length - 1));
  const currentStudent = students[safeIndex];
  const tutorSig = formatTutorSignature(config.tutor);
  const sedeInfo = getSedeAndTurno(config.sede);

  const resolveClassroomsForScope = async (
    targetScope: ExportScope
  ): Promise<{ list: ClassroomData[]; label: string }> => {
    if (targetScope === 'current') {
      return {
        list: [classroom],
        label: `${config.sede}_${config.grado}_Sec_${config.seccion}`,
      };
    }
    const list = await onFetchLocalClassrooms(targetScope);
    return {
      list,
      label: targetScope === 'Todas' ? 'Todas_las_Sedes' : targetScope,
    };
  };

  const handleDownloadWord = async (mode: 'single' | 'all' | 'zip') => {
    if (exporting) return;
    setExporting(mode);
    setFeedback(null);
    try {
      if (mode === 'single' && currentStudent) {
        await downloadWordDocument(config, [currentStudent], currentStudent.name.slice(0, 24));
      } else if (mode === 'all') {
        await downloadWordDocument(config, students);
      } else if (mode === 'zip') {
        await downloadClassroomZip(config, students);
      }
    } finally {
      setExporting(null);
    }
  };

  const handleExportSpreadsheet = async (format: 'xlsx' | 'csv') => {
    if (exporting) return;
    setExporting(format);
    setFeedback(null);
    try {
      const { list, label } = await resolveClassroomsForScope(scope);
      const totalStudents = list.reduce((sum, c) => sum + c.students.length, 0);
      if (!list.length || !totalStudents) {
        setFeedback({
          kind: 'error',
          text: 'No se encontraron aulas con estudiantes para el filtro seleccionado.',
        });
        return;
      }
      if (format === 'xlsx') {
        await downloadConsolidatedXlsx(list, label);
        setFeedback({
          kind: 'ok',
          text: `Excel (.xlsx) descargado con ${list.length} aula(s) y ${totalStudents} estudiante(s) en 2 hojas (Consolidado y Áreas CNEB).`,
        });
      } else {
        downloadConsolidatedCsv(list, label);
        setFeedback({
          kind: 'ok',
          text: `CSV (.csv) descargado con ${list.length} aula(s) y ${totalStudents} estudiante(s).`,
        });
      }
    } catch {
      setFeedback({
        kind: 'error',
        text: 'No se pudo generar el archivo de hoja de cálculo.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleExportLocalJson = async (target: 'current' | LocalBackupFilter) => {
    if (exporting) return;
    setExporting('json');
    setFeedback(null);
    try {
      if (target === 'current') {
        downloadSingleAulaJson(classroom);
        setFeedback({
          kind: 'ok',
          text: `Respaldo JSON del aula actual (${config.grado} “${config.seccion}”) descargado.`,
        });
        return;
      }
      const list = await onFetchLocalClassrooms(target);
      const count = downloadLocalBackupJson(list, target);
      if (!count) {
        setFeedback({
          kind: 'error',
          text: `No hay aulas guardadas en ${target} para respaldar.`,
        });
        return;
      }
      setFeedback({
        kind: 'ok',
        text: `Respaldo JSON de ${target} descargado (${count} aula${count === 1 ? '' : 's'}).`,
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: 'No se pudo descargar el respaldo JSON.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        const res = await onImportBackupText(String(reader.result || ''));
        setFeedback({ kind: res.ok ? 'ok' : 'error', text: res.message });
      })();
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  if (!students.length) {
    return (
      <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-8 text-center shadow-sm">
        <h2 className="text-lg font-bold text-[#082F49]">No hay fichas para exportar</h2>
        <p className="text-sm text-slate-700 mt-1">
          Agrega estudiantes en el Paso 2 para generar sus fichas en Word, PDF o Excel.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B3B60] hover:bg-[#082F49] text-white text-sm font-semibold cursor-pointer shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al Paso 3
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm font-medium cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Importar respaldo JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
        {feedback && (
          <p
            className={`mt-4 text-xs font-medium ${
              feedback.kind === 'ok' ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Download actions card */}
      <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-6 md:p-8 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[#082F49] tracking-tight">
              Revisar y descargar fichas
            </h2>
            <p className="text-sm text-slate-700 mt-1 tabular-nums">
              {sedeInfo.displayLabel} · {config.grado} &ldquo;{config.seccion}&rdquo; · {students.length} estudiantes · 8 filas oficiales Anexo N.° 3
            </p>
          </div>
          <div className="text-xs font-medium text-slate-800 bg-[#EAF3FA] border border-[#94B8D3] rounded-lg px-3 py-2">
            Firma al pie: <strong className="text-[#082F49]">{tutorSig.displayLine}</strong>
          </div>
        </div>

        {!tutorSig.hasName && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Aún no ingresaste el nombre del <strong>tutor(a)</strong> en el Paso 1. El cierre de cada ficha se imprimirá con una línea en blanco para firma manual.
            </span>
          </div>
        )}

        <div className="mt-4">
          <BlockTrafficLight
            classroom={classroom}
            canManageLocks={canValidateClassroom(session, rolesConfigured)}
            canValidate={canValidateClassroom(session, rolesConfigured)}
            savingMeta={savingMeta}
            onToggleBlockLock={onToggleBlockLock}
            onToggleValidate={onToggleValidate}
          />
          {(() => {
            const pending = computeBlockTrafficLight(classroom).filter(
              (b) => b.state !== 'complete'
            );
            if (!pending.length) return null;
            return (
              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs text-[#0C4A6E]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#0369A1]" />
                <span>
                  Aún faltan completar{' '}
                  <strong>{pending.map((p) => p.label.split('.')[0]).join(', ')}</strong>. Puedes descargar un borrador ahora o esperar la validación final de Tutoría.
                </span>
              </div>
            );
          })()}
        </div>

        {/* Word / ZIP / PDF row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5 pt-5 border-t border-slate-100">
          {/* Single student download */}
          <div className="flex flex-col justify-between p-4 rounded-lg bg-slate-50 border border-slate-200 gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-500">Esta ficha</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                {safeIndex + 1}. {currentStudent.name}
              </div>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleDownloadWord('single')}
                className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white border border-[#0284C7] text-[#0369A1] hover:bg-blue-50 disabled:opacity-60 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" />
                {exporting === 'single' ? 'Generando...' : 'Word (.docx)'}
              </button>
              <button
                type="button"
                onClick={() => onPrintSingle(currentStudent)}
                className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                PDF / Imprimir
              </button>
            </div>
          </div>

          {/* Whole classroom download */}
          <div className="flex flex-col justify-between p-4 rounded-lg bg-[#EAF3FA] border border-[#0B3B60]/40 gap-3">
            <div>
              <div className="text-xs font-bold text-[#0B3B60] tabular-nums">
                Todo el aula ({students.length} fichas)
              </div>
              <div className="text-sm font-bold text-[#082F49] mt-0.5">
                Formato oficial MINEDU: 2 páginas A4 exactas por estudiante
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleDownloadWord('zip')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-[#082F49] hover:bg-[#051F31] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <FolderArchive className="w-4 h-4" />
                {exporting === 'zip' ? 'Empaquetando...' : 'Carpeta (.zip)'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleDownloadWord('all')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-[#0B3B60] hover:bg-[#082F49] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-sm"
              >
                <FileDown className="w-4 h-4" />
                {exporting === 'all' ? 'Generando...' : 'Word (.docx)'}
              </button>
              <button
                type="button"
                onClick={onPrintAll}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-white border-2 border-[#0B3B60] text-[#082F49] hover:bg-sky-100 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                PDF / Imprimir
              </button>
            </div>
          </div>
        </div>

        {/* Consolidated Excel/CSV & Local JSON Backups */}
        <div className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50/50 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-emerald-950">
                  Consolidado Excel / CSV
                </h3>
                <p className="text-xs text-emerald-900/80 mt-0.5">
                  Columnas: Sede, Turno, Grado, Sección, Estudiante, Edad, Convivencia, Conducta, Asistencia, Barreras, Apoyos y Estado %.
                </p>
              </div>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as ExportScope)}
                aria-label="Alcance del consolidado"
                className="h-8 px-2 text-xs font-medium bg-white border border-emerald-300 rounded-md text-slate-800"
              >
                <option value="current">Solo esta aula</option>
                {redisConnected && (
                  <>
                    <option value="Chontapaccha">Local Chontapaccha (M y T)</option>
                    <option value="La Recoleta">Sede La Recoleta</option>
                    <option value="Todas">Todas las aulas guardadas</option>
                  </>
                )}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportSpreadsheet('xlsx')}
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {exporting === 'xlsx' ? 'Generando...' : 'Exportar Excel (.xlsx)'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportSpreadsheet('csv')}
                className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-emerald-600 text-emerald-800 hover:bg-emerald-50 disabled:opacity-60 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                {exporting === 'csv' ? 'Generando...' : 'Exportar CSV (.csv)'}
              </button>
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#0C4A6E]">
                Respaldo JSON por local
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Copia rápida para restaurar un aula o todo un local (Chontapaccha / La Recoleta) sin perder avances.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportLocalJson('current')}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Aula actual
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportLocalJson('Chontapaccha')}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#0C4A6E] bg-white border border-sky-300 hover:bg-sky-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Chontapaccha
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleExportLocalJson('La Recoleta')}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#0C4A6E] bg-white border border-sky-300 hover:bg-sky-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                La Recoleta
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#075985] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-lg px-3.5 py-2.5 text-xs font-medium border ${
              feedback.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Navigation toolbar */}
        <div className="flex items-center justify-between gap-3 mt-6 pt-5 border-t border-slate-100">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a editar
          </button>

          <div className="flex items-center gap-2 flex-1 max-w-md justify-end">
            <button
              type="button"
              onClick={() => onSelectStudentIndex(Math.max(0, safeIndex - 1))}
              disabled={safeIndex === 0}
              aria-label="Ficha anterior"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              value={safeIndex}
              onChange={(e) => onSelectStudentIndex(Number(e.target.value))}
              className="flex-1 max-w-[260px] h-9 px-2.5 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900 truncate"
            >
              {students.map((s, idx) => (
                <option key={s.id} value={idx}>
                  {idx + 1}. {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onSelectStudentIndex(Math.min(students.length - 1, safeIndex + 1))}
              disabled={safeIndex === students.length - 1}
              aria-label="Ficha siguiente"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Live A4 preview */}
      <section className="overflow-x-auto pb-4">
        <FichaPreview config={config} student={currentStudent} />
      </section>
    </div>
  );
};
