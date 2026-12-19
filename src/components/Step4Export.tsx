import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  FolderArchive,
  Printer,
  Upload,
} from 'lucide-react';
import type { ClassroomData, StudentRecord } from '../types';
import { FichaPreview } from './FichaPreview';
import { downloadClassroomZip, downloadWordDocument } from '../lib/exportDoc';

interface Step4ExportProps {
  classroom: ClassroomData;
  selectedStudentIndex: number;
  onSelectStudentIndex: (idx: number) => void;
  onPrintSingle: (student: StudentRecord) => void;
  onPrintAll: () => void;
  onImportJson: (data: ClassroomData) => void;
  onBack: () => void;
}

export const Step4Export: React.FC<Step4ExportProps> = ({
  classroom,
  selectedStudentIndex,
  onSelectStudentIndex,
  onPrintSingle,
  onPrintAll,
  onImportJson,
  onBack,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState<'single' | 'all' | 'zip' | null>(null);
  const { config, students } = classroom;

  const safeIndex = Math.min(Math.max(0, selectedStudentIndex), Math.max(0, students.length - 1));
  const currentStudent = students[safeIndex];

  const handleDownloadWord = async (mode: 'single' | 'all' | 'zip') => {
    if (exporting) return;
    setExporting(mode);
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

  const handleExportBackupJson = () => {
    const blob = new Blob([JSON.stringify(classroom, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_anexo3_${classroom.id}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (parsed && parsed.config && Array.isArray(parsed.students)) {
          onImportJson(parsed as ClassroomData);
        }
      } catch {
        // Ignore malformed JSON silently without alert
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  if (!students.length) {
    return (
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-8 text-center">
        <h2 className="text-lg font-bold text-[#0C4A6E]">No hay fichas para exportar</h2>
        <p className="text-sm text-slate-600 mt-1">
          Agrega estudiantes en el Paso 2 para generar sus fichas en Word o PDF.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0369A1] text-white text-sm font-semibold cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al Paso 3
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Download actions card */}
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-6 md:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <h2 className="text-xl font-bold text-[#0C4A6E] tracking-tight">
              Revisar y descargar fichas
            </h2>
            <p className="text-sm text-slate-600 mt-1 tabular-nums">
              {config.sede} · {config.grado} &ldquo;{config.seccion}&rdquo; · {students.length} estudiantes · {config.areasSeleccionadas.length} áreas incluidas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportBackupJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Respaldo JSON
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6 pt-5 border-t border-slate-100">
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
          <div className="flex flex-col justify-between p-4 rounded-lg bg-[#E0F2FE] border border-[#BAE6FD] gap-3">
            <div>
              <div className="text-xs font-semibold text-[#0369A1] tabular-nums">
                Todo el aula ({students.length} fichas)
              </div>
              <div className="text-sm font-semibold text-[#0C4A6E] mt-0.5">
                Formato oficial MINEDU: 2 páginas A4 por estudiante
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleDownloadWord('zip')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-[#0C4A6E] hover:bg-[#082F49] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FolderArchive className="w-4 h-4" />
                {exporting === 'zip' ? 'Empaquetando...' : 'Carpeta (.zip)'}
              </button>
              <button
                type="button"
                disabled={exporting !== null}
                onClick={() => void handleDownloadWord('all')}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" />
                {exporting === 'all' ? 'Generando...' : 'Word (.docx)'}
              </button>
              <button
                type="button"
                onClick={onPrintAll}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                PDF / Imprimir
              </button>
            </div>
          </div>
        </div>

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
