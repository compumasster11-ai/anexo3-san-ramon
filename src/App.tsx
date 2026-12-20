import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Cloud, CloudOff, FolderArchive, Loader2, Save } from 'lucide-react';
import type {
  BulkProfilePayload,
  ClassroomConfig,
  ClassroomData,
  ClassroomSummary,
  LocalBackupFilter,
  SaveConflictInfo,
  ServerStatus,
  StudentRecord,
} from './types';
import {
  applyProfileToStudent,
  createDefaultClassroom,
  getExpectedStudentCount,
  getSedeAndTurno,
  matchesLocalBackupFilter,
  slugifyClassroomId,
} from './lib/templates';
import { parseBackupJson } from './lib/exportSpreadsheet';
import { Step1Classroom } from './components/Step1Classroom';
import { Step2Students } from './components/Step2Students';
import { Step3BulkAndEdit } from './components/Step3BulkAndEdit';
import { Step4Export } from './components/Step4Export';
import { FichaPreview } from './components/FichaPreview';
import { CloudSyncDrawer } from './components/CloudSyncDrawer';
import { ThreeBackground } from './components/ThreeBackground';

const LOCAL_CACHE_KEY = 'sanramon_anexo3_current_v1';

type StepNumber = 1 | 2 | 3 | 4;

const STEP_NAV: Array<{ step: StepNumber; label: string }> = [
  { step: 1, label: '1. Aula' },
  { step: 2, label: '2. Estudiantes' },
  { step: 3, label: '3. Llenado' },
  { step: 4, label: '4. Descargar' },
];

const VALID_SECUNDARIA_GRADES = new Set([
  '1.° de Secundaria',
  '2.° de Secundaria',
  '3.° de Secundaria',
  '4.° de Secundaria',
  '5.° de Secundaria',
]);

function normalizeClassroom(data: ClassroomData): ClassroomData {
  const grado = VALID_SECUNDARIA_GRADES.has(data.config.grado)
    ? data.config.grado
    : '1.° de Secundaria';
  return {
    ...data,
    config: {
      ...data.config,
      nivel: 'Secundaria',
      grado,
    },
  };
}

function loadInitialClassroom(): ClassroomData {
  try {
    const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.config && Array.isArray(parsed.students)) {
        return normalizeClassroom(parsed as ClassroomData);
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
  const [editPin, setEditPin] = useState('');
  const [conflictInfo, setConflictInfo] = useState<SaveConflictInfo | null>(null);

  const autosaveTimerRef = useRef<number | null>(null);
  const classroomRef = useRef<ClassroomData>(classroom);
  const editPinRef = useRef<string>(editPin);
  classroomRef.current = classroom;
  editPinRef.current = editPin;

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

  // Fetch saved classrooms list from Upstash Redis (always fresh, no cache)
  const refreshAulas = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/aulas', { cache: 'no-store' });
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

  useEffect(() => {
    if (drawerOpen && status?.redisConnected) {
      void refreshAulas();
    }
  }, [drawerOpen, status?.redisConnected, refreshAulas]);

  // Persist current classroom to localStorage immediately as offline safeguard
  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(classroom));
    } catch {
      // Ignore quota errors
    }
  }, [classroom]);

  // Save classroom to Upstash Redis (with revision conflict & optional edit PIN)
  const saveToCloud = useCallback(
    async (
      dataToSave?: ClassroomData,
      opts?: { newEditPin?: string; clearEditPin?: boolean; forceOverwrite?: boolean }
    ): Promise<boolean> => {
      const payload = dataToSave ?? classroomRef.current;
      if (!status?.redisConnected) {
        setSyncState('saved-local');
        setSyncError(null);
        setIsDirty(false);
        return false;
      }
      setSyncState('saving');
      setSyncError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (editPinRef.current) {
          headers['X-Aula-Pin'] = editPinRef.current;
        }
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            config: payload.config,
            students: payload.students,
            baseRevision: payload.revision,
            editorName: payload.config.tutor,
            newEditPin: opts?.newEditPin,
            clearEditPin: opts?.clearEditPin,
            forceOverwrite: opts?.forceOverwrite,
          }),
        });
        const result = await res.json();
        if (res.status === 409 && result.code === 'VERSION_CONFLICT' && result.conflict) {
          setConflictInfo(result.conflict as SaveConflictInfo);
          setSyncState('error');
          setSyncError(result.error || 'Conflicto de edición detectado.');
          return false;
        }
        if (res.status === 403 && result.code === 'EDIT_PIN_REQUIRED') {
          setSyncState('error');
          setSyncError(result.error || 'Se requiere clave de edición.');
          setDrawerOpen(true);
          return false;
        }
        if (!res.ok || !result.ok) {
          throw new Error(result.error || 'No se pudo guardar en Upstash Redis.');
        }
        setConflictInfo(null);
        setClassroom((prev) =>
          prev.id === payload.id
            ? {
                ...prev,
                revision: result.revision,
                lastEditedBy: result.lastEditedBy,
                hasEditPin: result.hasEditPin,
                updatedAt: result.updatedAt || prev.updatedAt,
              }
            : prev
        );
        if (result.summary) {
          const savedSummary = result.summary as ClassroomSummary;
          setSavedAulas((prev) => [
            savedSummary,
            ...prev.filter((item) => item.id !== savedSummary.id),
          ]);
        }
        setSyncState('saved-cloud');
        setIsDirty(false);
        void refreshAulas();
        return true;
      } catch (err) {
        setSyncState('error');
        setSyncError(err instanceof Error ? err.message : 'Error de sincronización');
        return false;
      }
    },
    [status?.redisConnected, refreshAulas]
  );

  // Debounced auto-save when classroom has students (avoids creating empty ghost aulas when browsing Step 1)
  useEffect(() => {
    if (!isDirty || conflictInfo) return;
    if (classroom.students.length === 0) return;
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
  }, [classroom, isDirty, conflictInfo, status?.redisConnected, saveToCloud]);

  // Load classroom by ID from Upstash Redis
  const handleLoadAula = async (id: string) => {
    try {
      const res = await fetch(`/api/aulas/${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.aula) return;
      const normalized = normalizeClassroom(data.aula as ClassroomData);
      setClassroom(normalized);
      setConflictInfo(null);
      setEditPin('');
      setSelectedStudentIndex(0);
      setSyncState('saved-cloud');
      setSyncError(null);
      setIsDirty(false);
      setStep(data.aula.students?.length ? 3 : 1);
    } catch {
      setSyncError('No se pudo cargar el aula seleccionada.');
    }
  };

  // Delete classroom from Upstash Redis
  const handleDeleteAula = async (id: string) => {
    try {
      const headers: Record<string, string> = {};
      if (editPinRef.current) {
        headers['X-Aula-Pin'] = editPinRef.current;
      }
      const res = await fetch(`/api/aulas/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.code === 'EDIT_PIN_REQUIRED') {
        setSyncState('error');
        setSyncError(data.error || 'Ingresa la clave de edición para eliminar esta aula.');
        return;
      }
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
    setConflictInfo(null);
    setEditPin('');
    setSelectedStudentIndex(0);
    setStep(1);
    setIsDirty(false);
    setSyncState('idle');
    setSyncError(null);
  };

  // Fetch classrooms for a specific local (Redis when connected + current local classroom fallback)
  const fetchClassroomsForLocal = useCallback(
    async (local: LocalBackupFilter): Promise<ClassroomData[]> => {
      const cur = classroomRef.current;
      const byId = new Map<string, ClassroomData>();
      if (matchesLocalBackupFilter(cur.config.sede, local) && cur.students.length > 0) {
        byId.set(cur.id, cur);
      }
      if (status?.redisConnected) {
        try {
          const res = await fetch(
            `/api/aulas/export/local?local=${encodeURIComponent(local)}`,
            { cache: 'no-store' }
          );
          if (res.ok) {
            const data = (await res.json()) as { ok: boolean; classrooms?: ClassroomData[] };
            if (data.ok && Array.isArray(data.classrooms)) {
              for (const raw of data.classrooms) {
                const normalized = normalizeClassroom(raw);
                if (!byId.has(normalized.id)) {
                  byId.set(normalized.id, normalized);
                }
              }
            }
          }
        } catch {
          // Fall back to current in-memory classroom
        }
      }
      return Array.from(byId.values());
    },
    [status?.redisConnected]
  );

  const handleUpdateGlobalPin = useCallback(
    async (opts: { newPin?: string; clear?: boolean }): Promise<{ ok: boolean; error?: string }> => {
      if (!status?.redisConnected) {
        return { ok: false, error: 'Upstash Redis no está conectado.' };
      }
      try {
        const res = await fetch('/api/security/pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPin: editPinRef.current,
            newPin: opts.newPin,
            clear: opts.clear,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'No se pudo actualizar la clave general.' };
        }
        setStatus((prev) =>
          prev ? { ...prev, globalPinConfigured: Boolean(data.globalPinConfigured) } : prev
        );
        if (opts.clear) {
          setEditPin('');
        } else if (opts.newPin) {
          setEditPin(opts.newPin);
        }
        setSyncError(null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Error de red al actualizar la clave general.' };
      }
    },
    [status?.redisConnected]
  );

  // Mutation helpers
  const updateConfig = (nextConfig: ClassroomConfig) => {
    setClassroom((prev) => {
      const nextId =
        prev.students.length === 0 ? slugifyClassroomId(nextConfig) : prev.id;
      const switched = nextId !== prev.id;
      const existingSummary = switched ? savedAulas.find((a) => a.id === nextId) : undefined;
      if (switched) {
        setConflictInfo(null);
      }
      return {
        ...prev,
        id: nextId,
        config: nextConfig,
        revision: switched ? existingSummary?.revision : prev.revision,
        hasEditPin: switched ? Boolean(existingSummary?.hasEditPin) : prev.hasEditPin,
        lastEditedBy: switched ? existingSummary?.lastEditedBy : prev.lastEditedBy,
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

  const handleImportBackupText = async (
    rawText: string
  ): Promise<{ ok: boolean; message: string }> => {
    const parsed = parseBackupJson(rawText);
    if (parsed.kind === 'invalid') {
      return { ok: false, message: parsed.error };
    }
    if (parsed.kind === 'single') {
      const data = parsed.classroom;
      const cleanId =
        data.id && /^[a-zA-Z0-9_-]{1,80}$/.test(data.id)
          ? data.id
          : slugifyClassroomId(data.config);
      const normalized = normalizeClassroom({
        ...data,
        id: cleanId,
        revision: undefined,
        updatedAt: new Date().toISOString(),
      });
      setClassroom(normalized);
      setConflictInfo(null);
      setSelectedStudentIndex(0);
      setIsDirty(true);
      return {
        ok: true,
        message: `Aula importada: ${normalized.config.grado} “${normalized.config.seccion}” (${normalized.students.length} estudiantes).`,
      };
    }

    // Multi-classroom local backup bundle
    const normalizedList = parsed.classrooms.map((item) => {
      const cleanId =
        item.id && /^[a-zA-Z0-9_-]{1,80}$/.test(item.id)
          ? item.id
          : slugifyClassroomId(item.config);
      return normalizeClassroom({
        ...item,
        id: cleanId,
        updatedAt: new Date().toISOString(),
      });
    });

    let cloudSaved = 0;
    let cloudSkipped = 0;
    if (status?.redisConnected) {
      for (const item of normalizedList) {
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (editPinRef.current) headers['X-Aula-Pin'] = editPinRef.current;
          const res = await fetch(`/api/aulas/${encodeURIComponent(item.id)}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify({
              config: item.config,
              students: item.students,
              editorName: item.config.tutor || 'Restauración JSON',
            }),
          });
          if (res.ok) {
            cloudSaved += 1;
          } else {
            cloudSkipped += 1;
          }
        } catch {
          cloudSkipped += 1;
        }
      }
      void refreshAulas();
    }

    if (normalizedList[0]) {
      setClassroom(normalizedList[0]);
      setConflictInfo(null);
      setSelectedStudentIndex(0);
    }

    if (status?.redisConnected) {
      return {
        ok: cloudSaved > 0,
        message: `Respaldo de ${parsed.local} procesado: ${cloudSaved} aula(s) restaurada(s) en la nube${
          cloudSkipped ? ` (${cloudSkipped} omitida(s) por protección de clave)` : ''
        }.`,
      };
    }
    return {
      ok: true,
      message: `Respaldo de ${parsed.local} cargado (${normalizedList.length} aulas). Se abrió la primera aula en este navegador.`,
    };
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
      <ThreeBackground />
      <div id="app-shell" className="relative z-10 min-h-screen flex flex-col">
        {/* Top Bar Contract: Larger emblematic San Ramón header with historic photo background */}
        <header className="relative z-30 text-white border-b-4 border-[#0284C7] shadow-md overflow-hidden bg-[#082F49]">
          <img
            src="/assets/aistudio/Colegio_San_Ramon_Restauracion_sin_marca_de_agua_7c629a4a.png"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-[center_42%] pointer-events-none select-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(105deg, rgba(8,47,73,0.82) 0%, rgba(3,105,161,0.52) 52%, rgba(8,47,73,0.74) 100%)',
            }}
          />

          <div className="relative z-10 max-w-[1200px] mx-auto px-4 md:px-6 h-28 md:h-36 flex items-center justify-between gap-4 lg:gap-8">
            {/* Zone 1: Institutional crest + school name */}
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-3 md:gap-4 text-left shrink-0 cursor-pointer group"
            >
              <img
                src="/assets/aistudio/INSIGNIA_db8811a1.png"
                alt="Insignia I.E.E. San Ramón Cajamarca"
                referrerPolicy="no-referrer"
                className="h-16 md:h-20 w-auto object-contain shrink-0 drop-shadow-[0_3px_10px_rgba(0,0,0,0.45)] transition-transform group-hover:scale-[1.03]"
              />
              <div>
                <div className="font-display text-xl md:text-2xl font-bold tracking-tight text-white leading-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] whitespace-nowrap">
                  I.E.E. &ldquo;San Ramón&rdquo;
                </div>
                <div className="text-xs md:text-sm font-medium text-sky-100 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)] whitespace-nowrap mt-0.5">
                  Cajamarca · Anexo N.° 3
                </div>
              </div>
            </button>

            {/* Zone 2: 4 concise single-line step links */}
            <nav
              aria-label="Pasos del generador"
              className="hidden lg:flex items-end gap-6 h-full pb-0"
            >
              {STEP_NAV.map((item) => {
                const active = step === item.step;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => setStep(item.step)}
                    className={`pb-4 inline-flex items-center text-sm font-medium border-b-[3px] transition-colors whitespace-nowrap shrink-0 cursor-pointer drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)] ${
                      active
                        ? 'border-white text-white font-semibold'
                        : 'border-transparent text-sky-100 hover:text-white'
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
              className="inline-flex items-center gap-2 px-3.5 lg:px-4 py-2.5 text-xs font-semibold text-[#0C4A6E] bg-white hover:bg-sky-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-md"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Aulas guardadas
            </button>
          </div>

          {/* Tablet / split-pane / mobile step selector */}
          <nav
            aria-label="Pasos en móvil"
            className="relative z-10 flex lg:hidden items-center gap-1.5 overflow-x-auto px-4 pb-2.5 border-t border-white/20 pt-2 bg-[#082F49]/75"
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
                      ? 'bg-white text-[#0C4A6E] font-semibold'
                      : 'text-sky-100 bg-white/10 hover:bg-white/20'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main workspace */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-6 py-7">
          {/* Institutional hero banner with crest and school name */}
          <div className="bg-white/95 border border-[#BAE6FD] rounded-xl px-5 py-4 md:px-6 md:py-5 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src="/assets/aistudio/INSIGNIA_db8811a1.png"
                alt="Escudo oficial I.E.E. San Ramón"
                referrerPolicy="no-referrer"
                className="h-14 md:h-16 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#0369A1] tracking-wide">
                  I.E. Emblemática &ldquo;San Ramón&rdquo; — Cajamarca
                </div>
                <h1 className="font-display text-xl md:text-[26px] font-bold tracking-tight text-[#0C4A6E] leading-tight">
                  Ficha de Trayectoria Educativa del Estudiante
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 mt-1 tabular-nums">
                  <span>Anexo N.° 3 · Norma Técnica 2027</span>
                  <span aria-hidden="true">·</span>
                  <span>{getSedeAndTurno(classroom.config.sede).displayLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {classroom.config.grado} &ldquo;{classroom.config.seccion}&rdquo; ({classroom.config.anio})
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 md:self-center">
              {renderSyncLabel()}
              <button
                type="button"
                onClick={() => void saveToCloud()}
                disabled={syncState === 'saving'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E0F2FE] border border-[#7DD3FC] hover:bg-[#BAE6FD] text-[#0C4A6E] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar
              </button>
            </div>
          </div>

          {conflictInfo && (
            <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950 shadow-sm">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Se evitó una sobrescritura accidental
                  </div>
                  <p className="mt-0.5">
                    <strong>{conflictInfo.lastEditedBy}</strong> guardó una versión más reciente (Rev. #{conflictInfo.currentRevision}). Elige si deseas recargar su versión o guardar tus cambios encima.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleLoadAula(classroom.id)}
                  className="h-8 px-3 rounded-lg bg-white border border-amber-400 text-amber-950 font-semibold hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                >
                  Recargar última
                </button>
                <button
                  type="button"
                  onClick={() => void saveToCloud(undefined, { forceOverwrite: true })}
                  className="h-8 px-3 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer whitespace-nowrap"
                >
                  Sobrescribir
                </button>
              </div>
            </div>
          )}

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
              redisConnected={Boolean(status?.redisConnected)}
              onSelectStudentIndex={setSelectedStudentIndex}
              onPrintSingle={(student) => triggerPrint([student])}
              onPrintAll={() => triggerPrint(classroom.students)}
              onFetchLocalClassrooms={fetchClassroomsForLocal}
              onImportBackupText={handleImportBackupText}
              onBack={() => setStep(3)}
            />
          )}
        </main>

        {/* Quiet institutional footer */}
        <footer className="border-t border-[#BAE6FD] bg-white/80 py-5 mt-8">
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-2">
              <img
                src="/assets/aistudio/INSIGNIA_db8811a1.png"
                alt=""
                referrerPolicy="no-referrer"
                className="h-5 w-auto object-contain"
              />
              I.E. Emblemática &ldquo;San Ramón&rdquo; · Chontapaccha y La Recoleta · Cajamarca
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="text-[#0369A1] hover:text-[#0C4A6E] font-medium underline underline-offset-2 cursor-pointer"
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
        currentAula={classroom}
        currentEditPin={editPin}
        onChangeEditPin={setEditPin}
        loadingList={loadingList}
        onRefreshStatus={refreshStatus}
        onRefreshAulas={refreshAulas}
        onSaveNow={(opts) => saveToCloud(undefined, opts)}
        onUpdateGlobalPin={handleUpdateGlobalPin}
        syncError={syncError}
        onLoadAula={handleLoadAula}
        onDeleteAula={handleDeleteAula}
        onCreateNewAula={handleCreateNewAula}
        onFetchLocalClassrooms={fetchClassroomsForLocal}
        isSaving={syncState === 'saving'}
      />
    </>
  );
}
