import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff, FolderArchive, Loader2, Save } from 'lucide-react';
import type {
  BulkProfilePayload,
  ClassroomConfig,
  ClassroomData,
  ClassroomSummary,
  ServerStatus,
  StudentRecord,
} from './types';
import {
  SEDE_DISPLAY_LABELS,
  applyProfileToStudent,
  createDefaultClassroom,
  getExpectedStudentCount,
  slugifyClassroomId,
} from './lib/templates';
import { Step1Classroom } from './components/Step1Classroom';
import { Step2Students } from './components/Step2Students';
import { Step3BulkAndEdit } from './components/Step3BulkAndEdit';
import { Step4Export } from './components/Step4Export';
import { FichaPreview } from './components/FichaPreview';
import { CloudSyncDrawer } from './components/CloudSyncDrawer';

const LOCAL_CACHE_KEY = 'sanramon_anexo3_current_v1';

type StepNumber = 1 | 2 | 3 | 4;

const STEP_NAV: Array<{ step: StepNumber; label: string }> = [
  { step: 1, label: '1. Aula' },
  { step: 2, label: '2. Estudiantes' },
  { step: 3, label: '3. Llenado' },
  { step: 4, label: '4. Descargar' },
];

function loadInitialClassroom(): ClassroomData {
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.config && Array.isArray(parsed.students)) {
        return parsed as ClassroomData;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return createDefaultClassroom();
}

export default function App() {
  const [step, setStep] = useState<StepNumber>(1);
  const [classroom, setClassroom] = useState<ClassroomData>(loadInitialClassroom);
  const [selectedStudentIndex, setSelectedStudentIndex] = useState(0);

  // Print queue rendered in hidden #print-root
  const [printStudents, setPrintStudents] = useState<StudentRecord[]>([]);

  // Upstash Redis & server sync state
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [savedAulas, setSavedAulas] = useState<ClassroomSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'saving' | 'saved-cloud' | 'saved-local' | 'error'>('idle');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  const autosaveTimerRef = useRef<number | null>(null);
  const classroomRef = useRef<ClassroomData>(classroom);
  classroomRef.current = classroom;

  // Fetch backend & Redis status
  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = (await res.json()) as ServerStatus;
      setStatus(data);
    } catch {
      setStatus(null);
    }
  }, []);

  // Fetch saved classrooms list from Upstash Redis
  const refreshAulas = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/aulas');
      if (!res.ok) {
        if (res.status === 503) setSavedAulas([]);
        return;
      }
      const data = (await res.json()) as { ok: boolean; aulas?: ClassroomSummary[] };
      if (data.ok && Array.isArray(data.aulas)) {
        setSavedAulas(data.aulas);
      }
    } catch {
      // Keep current list on transient network failure
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (status?.redisConnected) {
      void refreshAulas();
    }
  }, [status?.redisConnected, refreshAulas]);

  // Persist current classroom to localStorage immediately as offline safeguard
  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(classroom));
    } catch {
      // Ignore quota errors
    }
  }, [classroom]);

  // Save classroom to Upstash Redis
  const saveToCloud = useCallback(
    async (dataToSave?: ClassroomData) => {
      const payload = dataToSave ?? classroomRef.current;
      if (!status?.redisConnected) {
        setSyncState('saved-local');
        setSyncError(null);
        setIsDirty(false);
        return;
      }
      setSyncState('saving');
      setSyncError(null);
      try {
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config: payload.config,
            students: payload.students,
          }),
        });
        const result = await res.json();
        if (!res.ok || !result.ok) {
          throw new Error(result.error || 'No se pudo guardar en Upstash Redis.');
        }
        setSyncState('saved-cloud');
        setIsDirty(false);
        void refreshAulas();
      } catch (err) {
        setSyncState('error');
        setSyncError(err instanceof Error ? err.message : 'Error de sincronización');
      }
    },
    [status?.redisConnected, refreshAulas]
  );

  // Debounced auto-save when classroom changes
  useEffect(() => {
    if (!isDirty) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    if (!status?.redisConnected) {
      setSyncState('saved-local');
      setIsDirty(false);
      return;
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void saveToCloud();
    }, 1500);
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, [classroom, isDirty, status?.redisConnected, saveToCloud]);

  // Load classroom by ID from Upstash Redis
  const handleLoadAula = async (id: string) => {
    try {
      const res = await fetch(`/api/aulas/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok || !data.ok || !data.aula) return;
      setClassroom(data.aula as ClassroomData);
      setSelectedStudentIndex(0);
      setSyncState('saved-cloud');
      setIsDirty(false);
      setStep(data.aula.students?.length ? 3 : 1);
    } catch {
      setSyncError('No se pudo cargar el aula seleccionada.');
    }
  };

  // Delete classroom from Upstash Redis
  const handleDeleteAula = async (id: string) => {
    try {
      const res = await fetch(`/api/aulas/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedAulas((prev) => prev.filter((a) => a.id !== id));
      }
    } catch {
      setSyncError('No se pudo eliminar el aula.');
    }
  };

  const handleCreateNewAula = () => {
    const fresh = createDefaultClassroom();
    fresh.id = `${fresh.id}_${Date.now().toString(36).slice(-4)}`;
    setClassroom(fresh);
    setSelectedStudentIndex(0);
    setStep(1);
    setIsDirty(false);
    setSyncState('idle');
  };

  // Mutation helpers
  const updateConfig = (nextConfig: ClassroomConfig) => {
    setClassroom((prev) => {
      const nextId =
        prev.students.length === 0 ? slugifyClassroomId(nextConfig) : prev.id;
      return {
        ...prev,
        id: nextId,
        config: nextConfig,
        updatedAt: new Date().toISOString(),
      };
    });
    setIsDirty(true);
  };

  const setStudents = (nextStudents: StudentRecord[]) => {
    setClassroom((prev) => ({
      ...prev,
      students: nextStudents,
      updatedAt: new Date().toISOString(),
    }));
    setSelectedStudentIndex((idx) =>
      Math.min(idx, Math.max(0, nextStudents.length - 1))
    );
    setIsDirty(true);
  };

  const updateStudent = (id: string, patch: Partial<StudentRecord>) => {
    setClassroom((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      updatedAt: new Date().toISOString(),
    }));
    setIsDirty(true);
  };

  const deleteStudent = (id: string) => {
    setClassroom((prev) => {
      const next = prev.students.filter((s) => s.id !== id);
      return { ...prev, students: next, updatedAt: new Date().toISOString() };
    });
    setIsDirty(true);
  };

  const applyBulk = (profile: BulkProfilePayload) => {
    setClassroom((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        applyProfileToStudent(s, prev.config.areasSeleccionadas, profile)
      ),
      updatedAt: new Date().toISOString(),
    }));
    setIsDirty(true);
  };

  const handleImportJson = (data: ClassroomData) => {
    const cleanId = data.id && /^[a-zA-Z0-9_-]{1,80}$/.test(data.id)
      ? data.id
      : slugifyClassroomId(data.config);
    setClassroom({
      ...data,
      id: cleanId,
      updatedAt: new Date().toISOString(),
    });
    setSelectedStudentIndex(0);
    setIsDirty(true);
  };

  // Print handlers (populates #print-root then invokes window.print)
  const triggerPrint = (list: StudentRecord[]) => {
    setPrintStudents(list);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const renderSyncLabel = () => {
    if (syncState === 'saving') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Guardando...
        </span>
      );
    }
    if (syncState === 'error') {
      return (
        <span
          className="inline-flex items-center gap-1.5 text-xs text-red-700 font-medium whitespace-nowrap"
          title={syncError || undefined}
        >
          <CloudOff className="w-3.5 h-3.5" />
          Error de sincronización
        </span>
      );
    }
    if (status?.redisConnected) {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 font-medium whitespace-nowrap">
          <Cloud className="w-3.5 h-3.5" />
          {syncState === 'saved-cloud' ? 'Guardado en Upstash Redis' : 'Upstash Redis conectado'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
        <CloudOff className="w-3.5 h-3.5" />
        Guardado local
      </span>
    );
  };

  return (
    <>
      <div id="app-shell" className="min-h-screen flex flex-col bg-[#F6F8FB]">
        {/* Top Bar Contract: 3 zones separated by gap-8, single-line controls */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
            {/* Zone 1: Brand mark (single text element) */}
            <button
              type="button"
              onClick={() => setStep(1)}
              className="font-display text-lg font-bold tracking-tight text-[#0F2957] whitespace-nowrap shrink-0 cursor-pointer"
            >
              San Ramón · Anexo 3
            </button>

            {/* Zone 2: 4 concise single-line step links */}
            <nav
              aria-label="Pasos del generador"
              className="hidden lg:flex items-center gap-6 h-full"
            >
              {STEP_NAV.map((item) => {
                const active = step === item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => setStep(item.step)}
                    className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'border-[#0F2957] text-[#0F2957] font-semibold'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: 1 primary action */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 lg:px-4 py-2 text-xs font-semibold text-white bg-[#0F2957] hover:bg-[#163A77] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Aulas guardadas
            </button>
          </div>

          {/* Tablet / split-pane / mobile step selector */}
          <nav
            aria-label="Pasos en móvil"
            className="flex lg:hidden items-center gap-1.5 overflow-x-auto px-4 pb-2.5 border-t border-slate-100 pt-2"
          >
            {STEP_NAV.map((item) => {
              const active = step === item.step;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => setStep(item.step)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0F2957] text-white'
                      : 'text-slate-600 bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main workspace */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-6 py-8">
          {/* Clean contextual page heading (unboxed metadata) */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-7">
            <div>
              <h1 className="font-display text-2xl md:text-[28px] font-bold tracking-tight text-[#0F2957] leading-tight">
                Ficha de Trayectoria Educativa del Estudiante
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs md:text-sm text-slate-600 mt-1.5 tabular-nums">
                <span>I.E. Emblemática &ldquo;San Ramón&rdquo;</span>
                <span aria-hidden="true">·</span>
                <span>RM N.° 751-2026-MINEDU</span>
                <span aria-hidden="true">·</span>
                <span>{SEDE_DISPLAY_LABELS[classroom.config.sede] || classroom.config.sede}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {classroom.config.grado} &ldquo;{classroom.config.seccion}&rdquo; ({classroom.config.anio})
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {renderSyncLabel()}
              <button
                type="button"
                onClick={() => void saveToCloud()}
                disabled={syncState === 'saving'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar
              </button>
            </div>
          </div>

          {/* Active step view */}
          {step === 1 && (
            <Step1Classroom
              config={classroom.config}
              onChange={updateConfig}
              onNext={() => setStep(2)}
            />
          )}

          {step === 2 && (
            <Step2Students
              students={classroom.students}
              areas={classroom.config.areasSeleccionadas}
              expectedCount={
                classroom.config.nivel === 'Secundaria'
                  ? getExpectedStudentCount(
                      classroom.config.sede,
                      classroom.config.grado,
                      classroom.config.seccion
                    )
                  : null
              }
              onSetStudents={setStudents}
              onUpdateStudent={updateStudent}
              onDeleteStudent={deleteStudent}
              onBack={() => setStep(1)}
              onNext={() => setStep(3)}
            />
          )}

          {step === 3 && (
            <Step3BulkAndEdit
              config={classroom.config}
              students={classroom.students}
              selectedStudentIndex={selectedStudentIndex}
              onSelectStudentIndex={setSelectedStudentIndex}
              onApplyBulk={applyBulk}
              onUpdateStudent={updateStudent}
              onBack={() => setStep(2)}
              onNext={() => setStep(4)}
            />
          )}

          {step === 4 && (
            <Step4Export
              classroom={classroom}
              selectedStudentIndex={selectedStudentIndex}
              onSelectStudentIndex={setSelectedStudentIndex}
              onPrintSingle={(student) => triggerPrint([student])}
              onPrintAll={() => triggerPrint(classroom.students)}
              onImportJson={handleImportJson}
              onBack={() => setStep(3)}
            />
          )}
        </main>

        {/* Quiet institutional footer */}
        <footer className="border-t border-slate-200 bg-white py-5 mt-8">
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              I.E. Emblemática &ldquo;San Ramón&rdquo; · Sedes La Recoleta y Chontapaccha · Cajamarca
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="text-slate-600 hover:text-[#0F2957] underline underline-offset-2 cursor-pointer"
            >
              Configurar Upstash Redis y cron-job.org
            </button>
          </div>
        </footer>
      </div>

      {/* Hidden A4 Print Root (only visible via @media print) */}
      <div id="print-root" aria-hidden="true">
        {printStudents.map((s) => (
          <FichaPreview
            key={s.id}
            config={classroom.config}
            student={s}
            isPrint
          />
        ))}
      </div>

      {/* Upstash Redis & cron-job.org drawer */}
      <CloudSyncDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        status={status}
        savedAulas={savedAulas}
        currentAulaId={classroom.id}
        loadingList={loadingList}
        onRefreshStatus={refreshStatus}
        onRefreshAulas={refreshAulas}
        onSaveNow={() => saveToCloud()}
        onLoadAula={handleLoadAula}
        onDeleteAula={handleDeleteAula}
        onCreateNewAula={handleCreateNewAula}
        isSaving={syncState === 'saving'}
      />
    </>
  );
}
