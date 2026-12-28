import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Cloud,
  CloudOff,
  FolderArchive,
  Loader2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type {
  AuthSession,
  BlockKey,
  BulkProfilePayload,
  ClassroomConfig,
  ClassroomData,
  ClassroomSummary,
  LocalBackupFilter,
  NominaMeta,
  PresetCatalog,
  SaveConflictInfo,
  ServerStatus,
  StudentRecord,
  UserRole,
} from './types';
import {
  applyProfileToStudent,
  createDefaultClassroom,
  getExpectedStudentCount,
  getSedeAndTurno,
  matchesLocalBackupFilter,
  slugifyClassroomId,
} from './lib/templates';
import { ROLE_META } from './lib/roles';
import {
  DEFAULT_BEHAVIOR_POLICY,
  validateStudentsConductaLock,
  type BehaviorPolicyConfig,
} from './lib/comportamiento';
import { parseBackupJson } from './lib/exportSpreadsheet';
import { Step1Classroom } from './components/Step1Classroom';
import { Step2Students } from './components/Step2Students';
import { Step3BulkAndEdit } from './components/Step3BulkAndEdit';
import { Step4Export } from './components/Step4Export';
import { FichaPreview } from './components/FichaPreview';
import { CloudSyncDrawer } from './components/CloudSyncDrawer';
import { RoleAccessModal } from './components/RoleAccessModal';
import { CatalogManagerModal } from './components/CatalogManagerModal';
import { SiagieImportModal } from './components/SiagieImportModal';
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
  const safeConfig = data.config || createDefaultClassroom().config;
  const grado = VALID_SECUNDARIA_GRADES.has(safeConfig.grado)
    ? safeConfig.grado
    : '1.° de Secundaria';
  return {
    ...data,
    config: {
      ...safeConfig,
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

  // Role-based auth session (kept strictly in React memory, never in localStorage)
  const [session, setSession] = useState<AuthSession | null>(null);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [siagieModalOpen, setSiagieModalOpen] = useState(false);
  const [catalog, setCatalog] = useState<PresetCatalog | null>(null);
  const [behaviorPolicy, setBehaviorPolicy] = useState<BehaviorPolicyConfig>(
    DEFAULT_BEHAVIOR_POLICY
  );
  const [nominaMeta, setNominaMeta] = useState<NominaMeta>({
    loading: false,
    found: false,
    source: 'empty',
  });
  const [savingBlock, setSavingBlock] = useState<BlockKey | null>(null);
  const [blockToast, setBlockToast] = useState<string | null>(null);
  const isDemoMode =
    import.meta.env.VITE_DEMO_MODE === 'true' ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('demo') === '1');

  const autosaveTimerRef = useRef<number | null>(null);
  const classroomRef = useRef<ClassroomData>(classroom);
  const editPinRef = useRef<string>(editPin);
  const sessionRef = useRef<AuthSession | null>(session);
  classroomRef.current = classroom;
  editPinRef.current = editPin;
  sessionRef.current = session;

  const rolesConfigured = Boolean(status?.roleAuth?.configured || status?.rolesConfigured);

  const showBlockToast = useCallback((msg: string) => {
    setBlockToast(msg);
    window.setTimeout(() => setBlockToast(null), 4000);
  }, []);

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

  const refreshCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/catalog', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { ok: boolean; catalog?: PresetCatalog | null };
      if (data.ok) setCatalog(data.catalog ?? null);
    } catch {
      // Keep default phrases if catalog endpoint unreachable
    }
  }, []);

  const refreshBehaviorPolicy = useCallback(async () => {
    try {
      const res = await fetch('/api/comportamiento/config', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { ok: boolean; policy?: BehaviorPolicyConfig };
      if (data.ok && data.policy) setBehaviorPolicy(data.policy);
    } catch {
      // Keep default parameterized policy (escala_confirmada: null, lock < 14 active)
    }
  }, []);

  const refreshStep2Nomina = useCallback(async (force = false) => {
    const active = classroomRef.current;
    if (!status?.redisConnected) {
      setNominaMeta({
        loading: false,
        found: false,
        source: isDemoMode ? 'demo' : 'empty',
        message: 'Upstash Redis no está conectado en este momento.',
      });
      return;
    }
    if (isDirty && !force) return;
    setNominaMeta((prev) => ({ ...prev, loading: true }));
    try {
      const qs = new URLSearchParams({
        id: active.id || '',
        sede: active.config.sede || '',
        anio: active.config.anio || '',
        grado: active.config.grado || '',
        seccion: active.config.seccion || '',
      });
      const res = await fetch(`/api/aulas/nomina?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setNominaMeta({
          loading: false,
          found: false,
          source: 'error',
          message: data.error || 'No se pudo consultar la nómina en Upstash Redis.',
        });
        return;
      }
      if (data.found && data.aula) {
        const normalized = normalizeClassroom(data.aula as ClassroomData);
        setClassroom(normalized);
        setIsDirty(false);
        setNominaMeta({
          loading: false,
          found: true,
          source: 'redis',
          matchedId: data.matchedId || normalized.id,
          updatedAt: data.updatedAt || normalized.updatedAt,
        });
      } else {
        setClassroom((prev) => ({
          ...prev,
          id: slugifyClassroomId(active.config),
          students: [],
          revision: undefined,
          meta: undefined,
          lastEditedBy: undefined,
          hasEditPin: false,
        }));
        setIsDirty(false);
        setNominaMeta({
          loading: false,
          found: false,
          source: 'empty',
          message:
            'No existe nómina registrada en Upstash Redis para esta sección. Pide a Admin / PIP cargar el padrón SIAGIE.',
        });
      }
    } catch {
      setNominaMeta({
        loading: false,
        found: false,
        source: 'error',
        message: 'Error de red al consultar /api/aulas/nomina.',
      });
    }
  }, [status?.redisConnected, isDirty, isDemoMode]);

  useEffect(() => {
    void refreshStatus();
    void refreshCatalog();
    void refreshBehaviorPolicy();
  }, [refreshStatus, refreshCatalog, refreshBehaviorPolicy]);

  useEffect(() => {
    if (step === 2 && status?.redisConnected) {
      void refreshStep2Nomina(false);
    }
  }, [
    step,
    status?.redisConnected,
    classroom.config.sede,
    classroom.config.anio,
    classroom.config.grado,
    classroom.config.seccion,
    refreshStep2Nomina,
  ]);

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

  const authHeaders = useCallback((includeJson = true): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (editPinRef.current) headers['X-Aula-Pin'] = editPinRef.current;
    if (sessionRef.current?.token) headers.Authorization = `Bearer ${sessionRef.current.token}`;
    return headers;
  }, []);

  const handleImportSiagiePayload = useCallback(
    async (
      file: File,
      onProgress: (msg: string) => void
    ): Promise<{ ok: boolean; message: string }> => {
      if (!status?.redisConnected) {
        return { ok: false, message: 'Upstash Redis no está conectado en este servidor.' };
      }
      let parsed: unknown;
      try {
        const text = await file.text();
        parsed = JSON.parse(text);
      } catch {
        return { ok: false, message: 'El archivo seleccionado no es un JSON válido.' };
      }
      const classrooms =
        parsed && typeof parsed === 'object' && Array.isArray((parsed as { classrooms?: unknown }).classrooms)
          ? (parsed as { classrooms: unknown[] }).classrooms
          : null;
      if (!classrooms || classrooms.length === 0) {
        return {
          ok: false,
          message: 'El JSON no contiene la lista "classrooms" de siagie-2026-payload.json.',
        };
      }
      if (classrooms.length > 150) {
        return { ok: false, message: 'El archivo excede el máximo de 150 aulas.' };
      }

      const CHUNK_SIZE = 5;
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalStudents = 0;
      for (let i = 0; i < classrooms.length; i += CHUNK_SIZE) {
        const slice = classrooms.slice(i, i + CHUNK_SIZE);
        const done = Math.min(i + slice.length, classrooms.length);
        onProgress(`Cargando ${i + 1}–${done} de ${classrooms.length} aulas...`);
        try {
          const res = await fetch('/api/siagie/import-classrooms', {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ classrooms: slice }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            error?: string;
            created?: number;
            updated?: number;
            studentsProcessed?: number;
          };
          if (!res.ok || !data.ok) {
            return {
              ok: false,
              message: data.error || `Error en lote ${i + 1}–${done} (HTTP ${res.status}).`,
            };
          }
          totalCreated += Number(data.created) || 0;
          totalUpdated += Number(data.updated) || 0;
          totalStudents += Number(data.studentsProcessed) || 0;
        } catch {
          return {
            ok: false,
            message: `Error de red al enviar aulas ${i + 1}–${done}.`,
          };
        }
      }

      await refreshAulas();
      await refreshStep2Nomina(true);
      return {
        ok: true,
        message: `${totalCreated + totalUpdated} aulas listas (${totalCreated} creadas, ${totalUpdated} actualizadas, ${totalStudents} registros procesados).`,
      };
    },
    [status?.redisConnected, authHeaders, refreshAulas, refreshStep2Nomina]
  );

  // Partial block save & server-side field-level merge (prevents silent overwrites across 127 users)
  const handleSaveBlock = useCallback(
    async (
      block: BlockKey,
      areaKey?: string,
      opts?: { studentsOverride?: StudentRecord[]; onlyAreas?: boolean; silent?: boolean }
    ): Promise<boolean> => {
      const payload = classroomRef.current;
      const studentsToSend = opts?.studentsOverride ?? payload.students;
      if (block === 'V_VI') {
        const conductaCheck = validateStudentsConductaLock(
          studentsToSend as unknown as Array<Record<string, unknown>>,
          behaviorPolicy.escalaConfirmada,
          behaviorPolicy.sustentoObligatorioSiMenorQue
        );
        if (!conductaCheck.ok) {
          setSyncState('error');
          setSyncError(conductaCheck.errorMessage);
          if (!opts?.silent && conductaCheck.errorMessage) {
            showBlockToast(conductaCheck.errorMessage);
          }
          return false;
        }
      }
      if (!status?.redisConnected) {
        if (opts?.studentsOverride) {
          setClassroom((prev) => ({
            ...prev,
            students: opts.studentsOverride!,
            updatedAt: new Date().toISOString(),
          }));
        }
        setSyncState('saved-local');
        if (!opts?.silent) {
          showBlockToast(`Bloque ${block.replace(/_/g, '–')} guardado localmente.`);
        }
        return false;
      }
      setSavingBlock(block);
      setSyncError(null);
      try {
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}/bloque`, {
          method: 'PATCH',
          headers: authHeaders(true),
          body: JSON.stringify({
            action: 'SAVE',
            block,
            areaKey,
            baseRevision: payload.revision,
            config: block === 'I' ? payload.config : undefined,
            students: studentsToSend,
            onlyAreas: opts?.onlyAreas === true ? true : undefined,
            editorName: sessionRef.current?.displayName || payload.config.tutor,
          }),
        });
        const result = await res.json();
        if (res.status === 403 && result.code === 'EDIT_PIN_REQUIRED') {
          setSyncState('error');
          setSyncError(result.error);
          setDrawerOpen(true);
          return false;
        }
        if (res.status === 403 && (result.code === 'AUTH_REQUIRED' || result.code === 'ROLE_FORBIDDEN')) {
          setSyncState('error');
          setSyncError(result.error);
          setRoleModalOpen(true);
          return false;
        }
        if (res.status === 409 && result.conflict) {
          setConflictInfo(result.conflict as SaveConflictInfo);
          setSyncState('error');
          setSyncError(result.error || 'Conflicto de edición detectado.');
          return false;
        }
        if (!res.ok || !result.ok) {
          throw new Error(result.error || 'No se pudo guardar el bloque.');
        }
        if (result.aula) {
          const merged = normalizeClassroom(result.aula as ClassroomData);
          setClassroom(merged);
        }
        if (result.summary) {
          const savedSummary = result.summary as ClassroomSummary;
          setSavedAulas((prev) => [
            savedSummary,
            ...prev.filter((item) => item.id !== savedSummary.id),
          ]);
        }
        setSyncState('saved-cloud');
        setIsDirty(false);
        if (!opts?.silent) {
          showBlockToast(
            `Bloque ${block.replace(/_/g, '–')} fusionado y guardado (Rev. #${result.aula?.revision || 1}).`
          );
        }
        void refreshAulas();
        return true;
      } catch (err) {
        setSyncState('error');
        setSyncError(err instanceof Error ? err.message : 'Error al guardar bloque.');
        return false;
      } finally {
        setSavingBlock(null);
      }
    },
    [
      status?.redisConnected,
      authHeaders,
      refreshAulas,
      showBlockToast,
      behaviorPolicy.escalaConfirmada,
      behaviorPolicy.sustentoObligatorioSiMenorQue,
    ]
  );

  const handleToggleValidate = useCallback(
    async (nextValidated: boolean) => {
      const payload = classroomRef.current;
      if (!status?.redisConnected) {
        setClassroom((prev) => ({
          ...prev,
          meta: {
            revision: prev.revision || 1,
            updatedAt: new Date().toISOString(),
            ...prev.meta,
            tutorValidado: nextValidated,
            tutorValidadoPor: nextValidated ? prev.config.tutor || 'Tutor(a)' : '',
            tutorValidadoAt: nextValidated ? new Date().toISOString() : '',
          },
        }));
        return;
      }
      setSavingBlock('II_III');
      setSyncError(null);
      try {
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}/bloque`, {
          method: 'PATCH',
          headers: authHeaders(true),
          body: JSON.stringify({
            action: 'VALIDAR',
            tutorValidado: nextValidated,
          }),
        });
        const result = await res.json();
        if (!res.ok || !result.ok) {
          setSyncError(result.error || 'No se pudo cambiar la validación del aula.');
          if (res.status === 403) setRoleModalOpen(true);
          return;
        }
        if (result.aula) setClassroom(normalizeClassroom(result.aula as ClassroomData));
        showBlockToast(
          nextValidated ? 'Aula validada y cerrada por Tutoría.' : 'Aula reabierta para edición.'
        );
        void refreshAulas();
      } catch {
        setSyncError('Error de red al validar el aula.');
      } finally {
        setSavingBlock(null);
      }
    },
    [status?.redisConnected, authHeaders, refreshAulas, showBlockToast]
  );

  const handleToggleBlockLock = useCallback(
    async (block: BlockKey, nextLocked: boolean) => {
      const payload = classroomRef.current;
      if (!status?.redisConnected) {
        setClassroom((prev) => ({
          ...prev,
          meta: {
            revision: prev.revision || 1,
            updatedAt: new Date().toISOString(),
            ...prev.meta,
            bloqueosPorRol: { ...(prev.meta?.bloqueosPorRol || {}), [block]: nextLocked },
          },
        }));
        return;
      }
      setSavingBlock(block);
      setSyncError(null);
      try {
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}/bloque`, {
          method: 'PATCH',
          headers: authHeaders(true),
          body: JSON.stringify({
            action: 'LOCKS',
            bloqueosPorRol: { [block]: nextLocked },
          }),
        });
        const result = await res.json();
        if (!res.ok || !result.ok) {
          setSyncError(result.error || 'No se pudo actualizar el bloqueo.');
          if (res.status === 403) setRoleModalOpen(true);
          return;
        }
        if (result.aula) setClassroom(normalizeClassroom(result.aula as ClassroomData));
        showBlockToast(
          nextLocked
            ? `Bloque ${block.replace(/_/g, '–')} bloqueado.`
            : `Bloque ${block.replace(/_/g, '–')} desbloqueado.`
        );
        void refreshAulas();
      } catch {
        setSyncError('Error de red al actualizar el bloqueo.');
      } finally {
        setSavingBlock(null);
      }
    },
    [status?.redisConnected, authHeaders, refreshAulas, showBlockToast]
  );

  // Save classroom to Upstash Redis (routes restricted roles automatically to partial block merge)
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
      // If a restricted role is signed in and no legacy PIN change is requested, merge only their block
      const activeRole = sessionRef.current?.role;
      if (
        !opts?.newEditPin &&
        !opts?.clearEditPin &&
        activeRole &&
        activeRole !== 'ROL_ADMIN'
      ) {
        const blockForRole: BlockKey =
          activeRole === 'ROL_TUTOR'
            ? 'II_III'
            : activeRole === 'ROL_AUXILIAR'
            ? 'V_VI'
            : 'IV_VII_VIII';
        return handleSaveBlock(blockForRole, sessionRef.current?.areaKey);
      }

      const conductaCheck = validateStudentsConductaLock(
        payload.students as unknown as Array<Record<string, unknown>>,
        behaviorPolicy.escalaConfirmada,
        behaviorPolicy.sustentoObligatorioSiMenorQue
      );
      if (!conductaCheck.ok) {
        setSyncState('error');
        setSyncError(conductaCheck.errorMessage);
        if (conductaCheck.errorMessage) {
          showBlockToast(conductaCheck.errorMessage);
        }
        return false;
      }

      setSyncState('saving');
      setSyncError(null);
      try {
        const res = await fetch(`/api/aulas/${encodeURIComponent(payload.id)}`, {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify({
            config: payload.config,
            students: payload.students,
            baseRevision: payload.revision,
            editorName: sessionRef.current?.displayName || payload.config.tutor,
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
        if (res.status === 403 && result.code === 'ROLE_FORBIDDEN') {
          setSyncState('error');
          setSyncError(result.error || 'Inicia sesión con un rol autorizado.');
          setRoleModalOpen(true);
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
                meta: result.meta || prev.meta,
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
    [
      status?.redisConnected,
      authHeaders,
      handleSaveBlock,
      refreshAulas,
      showBlockToast,
      behaviorPolicy.escalaConfirmada,
      behaviorPolicy.sustentoObligatorioSiMenorQue,
    ]
  );

  // SIAGIE Excel/CSV import -> strictly updates Punto IV (areasLogros + optional empty DNI)
  const handleApplySiagieImport = useCallback(
    async (
      nextStudents: StudentRecord[],
      meta: { areaScope: string; matchedCount: number; uniqueStudents: number }
    ): Promise<boolean> => {
      if (!status?.redisConnected) {
        setClassroom((prev) => ({
          ...prev,
          students: nextStudents,
          updatedAt: new Date().toISOString(),
        }));
        setSyncState('saved-local');
        setIsDirty(false);
        showBlockToast(
          `Importación SIAGIE aplicada localmente: ${meta.matchedCount} registros en ${meta.uniqueStudents} estudiante(s) (Punto IV).`
        );
        return true;
      }

      const cur = classroomRef.current;
      const existsInCloud =
        Boolean(cur.revision) || savedAulas.some((item) => item.id === cur.id);
      const canCreateAula = !rolesConfigured || sessionRef.current?.role === 'ROL_ADMIN';

      if (!existsInCloud && canCreateAula) {
        const updatedPayload: ClassroomData = {
          ...cur,
          students: nextStudents,
          updatedAt: new Date().toISOString(),
        };
        setClassroom(updatedPayload);
        const ok = await saveToCloud(updatedPayload);
        if (ok) {
          showBlockToast(
            `Importación SIAGIE guardada en Redis: ${meta.matchedCount} registros en ${meta.uniqueStudents} estudiante(s) (Punto IV).`
          );
        }
        return ok;
      }

      const ok = await handleSaveBlock('IV_VII_VIII', meta.areaScope, {
        studentsOverride: nextStudents,
        onlyAreas: true,
        silent: true,
      });
      if (ok) {
        showBlockToast(
          `Importación SIAGIE fusionada en Redis: ${meta.matchedCount} registros en ${meta.uniqueStudents} estudiante(s) (solo Punto IV, sin sobrescribir II–III ni V–VI).`
        );
      }
      return ok;
    },
    [status?.redisConnected, savedAulas, rolesConfigured, saveToCloud, handleSaveBlock, showBlockToast]
  );

  // Role auth handlers
  const handleRoleLogin = useCallback(
    async (payload: {
      role: UserRole;
      pin: string;
      areaKey?: string;
      displayName: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.token) {
          return { ok: false, error: data.error || 'Clave incorrecta.' };
        }
        setSession({
          token: data.token,
          role: data.session.role,
          areaKey: data.session.areaKey,
          displayName: data.session.displayName,
          expiresAt: data.session.expiresAt,
        });
        setSyncError(null);
        setSyncState((prev) => (prev === 'error' ? 'idle' : prev));
        return { ok: true };
      } catch {
        return { ok: false, error: 'Error de red al verificar tu clave.' };
      }
    },
    []
  );

  const handleRoleLogout = useCallback(() => {
    setSession(null);
  }, []);

  const handleSetupRolePin = useCallback(
    async (payload: {
      role: UserRole;
      areaKey?: string;
      newPin?: string;
      currentAdminPin?: string;
      clear?: boolean;
    }): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/setup', {
          method: 'POST',
          headers: authHeaders(true),
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'No se pudo guardar la clave del rol.' };
        }
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                rolesConfigured: Boolean(data.roleAuth?.configured),
                roleAuth: data.roleAuth,
              }
            : prev
        );
        if (data.token && data.session) {
          setSession({
            token: data.token,
            role: data.session.role,
            areaKey: data.session.areaKey,
            displayName: data.session.displayName,
            expiresAt: data.session.expiresAt,
          });
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Error de red al guardar la clave.' };
      }
    },
    [authHeaders]
  );

  const handleSaveCatalog = useCallback(
    async (
      nextCatalog: PresetCatalog | null,
      reset = false
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!status?.redisConnected) {
        setCatalog(reset ? null : nextCatalog);
        return { ok: true };
      }
      try {
        const res = await fetch('/api/catalog', {
          method: 'PUT',
          headers: authHeaders(true),
          body: JSON.stringify(reset ? { reset: true } : { catalog: nextCatalog }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          return { ok: false, error: data.error || 'No se pudo guardar el catálogo.' };
        }
        setCatalog(data.catalog ?? null);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Error de red al guardar el catálogo.' };
      }
    },
    [status?.redisConnected, authHeaders]
  );

  // Debounced auto-save when classroom has students (avoids creating empty ghost aulas when browsing Step 1)
  useEffect(() => {
    if (!isDirty || conflictInfo) return;
    if (classroom.students.length === 0) return;
    if (rolesConfigured && !session) return;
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
  }, [classroom, isDirty, conflictInfo, rolesConfigured, session, status?.redisConnected, saveToCloud]);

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
      const res = await fetch(`/api/aulas/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(false),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.code === 'EDIT_PIN_REQUIRED') {
        setSyncState('error');
        setSyncError(data.error || 'Ingresa la clave de edición para eliminar esta aula.');
        return;
      }
      if (res.status === 403 && data.code === 'ROLE_FORBIDDEN') {
        setSyncState('error');
        setSyncError(data.error || 'Solo Admin / PIP puede eliminar aulas.');
        setRoleModalOpen(true);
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
          const res = await fetch(`/api/aulas/${encodeURIComponent(item.id)}`, {
            method: 'PUT',
            headers: authHeaders(true),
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
        <span
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-700 shrink-0"
          title="Guardando..."
          aria-label="Guardando..."
        >
          <Loader2 className="w-4 h-4 animate-spin" />
        </span>
      );
    }
    if (syncState === 'error') {
      const msg = syncError ? `Error de sincronización: ${syncError}` : 'Error de sincronización';
      return (
        <button
          type="button"
          onClick={() => {
            if (rolesConfigured && !session) {
              setRoleModalOpen(true);
            } else {
              setDrawerOpen(true);
            }
          }}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 shrink-0 cursor-pointer"
          title={msg}
          aria-label={msg}
        >
          <CloudOff className="w-4 h-4" />
        </button>
      );
    }
    if (status?.redisConnected) {
      const msg =
        syncState === 'saved-cloud' ? 'Guardado en Upstash Redis' : 'Upstash Redis conectado';
      return (
        <span
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 shrink-0"
          title={msg}
          aria-label={msg}
        >
          <Cloud className="w-4 h-4" />
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-600 shrink-0"
        title="Guardado local"
        aria-label="Guardado local"
      >
        <CloudOff className="w-4 h-4" />
      </span>
    );
  };

  return (
    <>
      <ThreeBackground />
      <div id="app-shell" className="relative z-10 min-h-screen flex flex-col">
        {/* Top Bar Contract: Larger emblematic San Ramón header with historic photo background */}
        <header className="relative z-30 text-white border-b-4 border-[#C89211] shadow-md overflow-hidden bg-[#082F49]">
          <img
            src="/assets/branding/colegio-san-ramon.png"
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
                src="/assets/branding/insignia.png"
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
          <div className="plantilla-bg-subtle border border-[#94B8D3] border-l-[6px] border-l-[#0B3B60] rounded-xl px-5 py-4 md:px-6 md:py-5 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src="/assets/branding/insignia.png"
                alt="Escudo oficial I.E.E. San Ramón"
                referrerPolicy="no-referrer"
                className="h-14 md:h-16 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0B3B60] tracking-wide uppercase">
                  I.E. Emblemática &ldquo;San Ramón&rdquo; — Cajamarca
                </div>
                <h1 className="font-display text-xl md:text-[26px] font-bold tracking-tight text-[#082F49] leading-tight">
                  Ficha de Trayectoria Educativa del Estudiante
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-700 mt-1 tabular-nums">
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

            <div className="flex flex-wrap items-center gap-2 shrink-0 md:self-center">
              <button
                type="button"
                onClick={() => setRoleModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  session
                    ? ROLE_META[session.role].badgeTone
                    : rolesConfigured
                    ? 'bg-amber-50 border-amber-400 text-amber-950 hover:bg-amber-100'
                    : 'bg-white border-[#94B8D3] text-[#0B3B60] hover:bg-sky-50'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {session
                  ? `${ROLE_META[session.role].shortLabel}${
                      session.areaKey && session.areaKey !== 'ALL' ? ` · ${session.areaKey.split(' ')[0]}` : ''
                    }`
                  : rolesConfigured
                  ? 'Ingresar por rol'
                  : 'Roles y claves'}
              </button>
              <button
                type="button"
                onClick={() => setCatalogModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Catálogo
              </button>
              {renderSyncLabel()}
              <button
                type="button"
                onClick={() => void saveToCloud()}
                disabled={syncState === 'saving' || savingBlock !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B3B60] border border-[#0B3B60] hover:bg-[#082F49] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Guardar
              </button>
            </div>
          </div>

          {blockToast && (
            <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-sm">
              {blockToast}
            </div>
          )}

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

          {/* Read-only notice for non-Admin roles in Steps 1 and 2 */}
          {(step === 1 || step === 2) &&
            rolesConfigured &&
            session?.role !== 'ROL_ADMIN' && (
              <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-[#0C4A6E] flex flex-wrap items-center justify-between gap-2">
                <span>
                  En el Paso {step} solo <strong>Admin / PIP</strong> puede modificar la configuración del aula o la nómina SIAGIE. Puedes revisar los datos y pasar al <strong>Paso 3</strong> para editar tu bloque.
                </span>
                <button
                  type="button"
                  onClick={() => setRoleModalOpen(true)}
                  className="px-2.5 py-1 rounded-md bg-white border border-sky-300 text-[#0369A1] font-semibold hover:bg-sky-100 cursor-pointer whitespace-nowrap"
                >
                  Cambiar rol
                </button>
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
              classroomLabel={`${classroom.config.grado} ${classroom.config.seccion} (${classroom.config.sede}, ${classroom.config.anio})`}
              isReadOnly={rolesConfigured && session?.role !== 'ROL_ADMIN'}
              demoMode={isDemoMode}
              nominaMeta={nominaMeta}
              onRefreshNomina={() => void refreshStep2Nomina(true)}
              onImportPayload={
                !rolesConfigured || session?.role === 'ROL_ADMIN'
                  ? handleImportSiagiePayload
                  : undefined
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
              classroom={classroom}
              session={session}
              rolesConfigured={rolesConfigured}
              catalog={catalog}
              behaviorPolicy={behaviorPolicy}
              savingBlock={savingBlock}
              onSelectStudentIndex={setSelectedStudentIndex}
              onApplyBulk={applyBulk}
              onUpdateStudent={updateStudent}
              onSaveBlock={handleSaveBlock}
              onToggleBlockLock={(block, nextLocked) => void handleToggleBlockLock(block, nextLocked)}
              onToggleValidate={(nextVal) => void handleToggleValidate(nextVal)}
              onOpenCatalog={() => setCatalogModalOpen(true)}
              onOpenSiagieImport={() => setSiagieModalOpen(true)}
              onBack={() => setStep(2)}
              onNext={() => setStep(4)}
            />
          )}

          {step === 4 && (
            <Step4Export
              classroom={classroom}
              selectedStudentIndex={selectedStudentIndex}
              redisConnected={Boolean(status?.redisConnected)}
              session={session}
              rolesConfigured={rolesConfigured}
              savingMeta={savingBlock !== null}
              onToggleBlockLock={(block, nextLocked) => void handleToggleBlockLock(block, nextLocked)}
              onToggleValidate={(nextVal) => void handleToggleValidate(nextVal)}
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
        <footer className="border-t-2 border-[#0B3B60]/20 bg-white/95 py-5 mt-8">
          <div className="max-w-[1200px] mx-auto px-4 md:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-2">
              <img
                src="/assets/branding/insignia.png"
                alt=""
                referrerPolicy="no-referrer"
                className="h-5 w-auto object-contain"
              />
              I.E. Emblemática &ldquo;San Ramón&rdquo; · Chontapaccha y La Recoleta · Cajamarca
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="text-[#0B3B60] hover:text-[#082F49] font-semibold underline underline-offset-2 cursor-pointer"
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

      {/* Role-based access & hashed key setup modal */}
      <RoleAccessModal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        redisConnected={Boolean(status?.redisConnected)}
        roleAuth={status?.roleAuth ?? null}
        session={session}
        onLogin={handleRoleLogin}
        onLogout={handleRoleLogout}
        onSetupRolePin={handleSetupRolePin}
      />

      {/* Editable / importable presets catalog modal */}
      <CatalogManagerModal
        open={catalogModalOpen}
        onClose={() => setCatalogModalOpen(false)}
        catalog={catalog}
        canEdit={!rolesConfigured || session?.role === 'ROL_ADMIN'}
        onSaveCatalog={handleSaveCatalog}
      />

      {/* SIAGIE Excel/CSV importer for Punto IV (Admin/PIP & Docente de área) */}
      <SiagieImportModal
        open={siagieModalOpen}
        onClose={() => setSiagieModalOpen(false)}
        students={classroom.students}
        availableAreas={classroom.config.areasSeleccionadas}
        activeGrado={classroom.config.grado}
        activeSeccion={classroom.config.seccion}
        restrictedArea={
          session?.role === 'ROL_AREA' && session.areaKey ? session.areaKey : 'ALL'
        }
        redisConnected={Boolean(status?.redisConnected)}
        onApplyAndSave={handleApplySiagieImport}
      />
    </>
  );
}
