import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Lock,
  LockOpen,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClassroomData,
  ClassroomSummary,
  LocalBackupFilter,
  ServerStatus,
} from '../types';
import { getSedeAndTurno } from '../lib/templates';
import {
  downloadConsolidatedXlsx,
  downloadLocalBackupJson,
} from '../lib/exportSpreadsheet';

interface CloudSyncDrawerProps {
  open: boolean;
  onClose: () => void;
  status: ServerStatus | null;
  savedAulas: ClassroomSummary[];
  currentAula: ClassroomData;
  currentEditPin: string;
  onChangeEditPin: (pin: string) => void;
  loadingList: boolean;
  onRefreshStatus: () => Promise<void>;
  onRefreshAulas: () => Promise<void>;
  onSaveNow: (opts?: { newEditPin?: string; clearEditPin?: boolean; forceOverwrite?: boolean }) => Promise<boolean>;
  onUpdateGlobalPin: (opts: { newPin?: string; clear?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  syncError?: string | null;
  onLoadAula: (id: string) => Promise<void>;
  onDeleteAula: (id: string) => Promise<void>;
  onCreateNewAula: () => void;
  onFetchLocalClassrooms: (local: LocalBackupFilter) => Promise<ClassroomData[]>;
  isSaving: boolean;
}

export const CloudSyncDrawer: React.FC<CloudSyncDrawerProps> = ({
  open,
  onClose,
  status,
  savedAulas,
  currentAula,
  currentEditPin,
  onChangeEditPin,
  loadingList,
  onRefreshStatus,
  onRefreshAulas,
  onSaveNow,
  onUpdateGlobalPin,
  syncError,
  onLoadAula,
  onDeleteAula,
  onCreateNewAula,
  onFetchLocalClassrooms,
  isSaving,
}) => {
  const [tab, setTab] = useState<'aulas' | 'infra'>('aulas');
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [pinging, setPinging] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [newPinDraft, setNewPinDraft] = useState('');
  const [drawerNotice, setDrawerNotice] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      setDeletingId(null);
    }
  }, [open]);

  if (!open) return null;

  const cronUrl = `${window.location.origin}/api/cron/keepalive`;

  const handleTestPing = async () => {
    setPinging(true);
    setPingResult(null);
    try {
      const res = await fetch('/api/cron/keepalive');
      const data = await res.json();
      if (res.status === 401) {
        setPingResult(
          'Endpoint protegido con CRON_SECRET. Agrega ?token=TU_SECRETO o la cabecera Authorization en cron-job.org.'
        );
      } else if (!res.ok) {
        setPingResult(data.error || 'Error al probar el endpoint.');
      } else if (data.redisConnected) {
        setPingResult('Ping exitoso: servidor despierto y Upstash Redis respondió PONG.');
      } else {
        setPingResult('Servidor despierto. Aún faltan las credenciales de Upstash Redis en Secrets.');
      }
      await onRefreshStatus();
    } catch {
      setPingResult('No se pudo contactar /api/cron/keepalive.');
    } finally {
      setPinging(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(cronUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleApplyPin = async (scope: 'aula' | 'global') => {
    const clean = newPinDraft.trim();
    if (clean.length < 4 || clean.length > 20) {
      setDrawerNotice('La clave debe tener entre 4 y 20 caracteres.');
      return;
    }
    setDrawerNotice(null);
    if (scope === 'global') {
      const res = await onUpdateGlobalPin({ newPin: clean });
      if (res.ok) {
        setNewPinDraft('');
        setDrawerNotice('Clave general activada: ahora todas las aulas piden esta clave para guardar o eliminar.');
      } else {
        setDrawerNotice(res.error || 'No se pudo activar la clave general.');
      }
      return;
    }
    const ok = await onSaveNow({ newEditPin: clean });
    if (ok) {
      onChangeEditPin(clean);
      setNewPinDraft('');
      setDrawerNotice('Clave de edición guardada solo para esta aula.');
    }
  };

  const handleClearPin = async (scope: 'aula' | 'global') => {
    setDrawerNotice(null);
    if (scope === 'global') {
      const res = await onUpdateGlobalPin({ clear: true });
      if (res.ok) {
        setDrawerNotice('Se desactivó la clave general de edición.');
      } else {
        setDrawerNotice(res.error || 'No se pudo quitar la clave general.');
      }
      return;
    }
    const ok = await onSaveNow({ clearEditPin: true });
    if (ok) {
      onChangeEditPin('');
      setDrawerNotice('Se quitó la clave de edición de esta aula.');
    }
  };

  const handleQuickBackup = async (filter: LocalBackupFilter, format: 'json' | 'xlsx') => {
    setBackingUp(true);
    setDrawerNotice(null);
    try {
      const list = await onFetchLocalClassrooms(filter);
      if (!list.length) {
        setDrawerNotice(`No hay aulas guardadas en ${filter}.`);
        return;
      }
      if (format === 'json') {
        const count = downloadLocalBackupJson(list, filter);
        setDrawerNotice(`Respaldo JSON de ${filter} descargado (${count} aula${count === 1 ? '' : 's'}).`);
      } else {
        await downloadConsolidatedXlsx(list, filter);
        setDrawerNotice(`Excel (.xlsx) consolidado descargado (${list.length} aula${list.length === 1 ? '' : 's'}).`);
      }
    } finally {
      setBackingUp(false);
    }
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('es-PE', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Aulas guardadas y sincronización"
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-md bg-white h-full border-l border-slate-200 flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-[#0C4A6E]">Aulas y persistencia</h2>
            <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5">
              {status?.redisConnected ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-700" />
                  <span className="text-emerald-800 font-medium">Conectado a Upstash Redis</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5 text-amber-700" />
                  <span className="text-amber-800 font-medium">
                    Guardado local · Redis pendiente
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 flex gap-5">
          <button
            type="button"
            onClick={() => setTab('aulas')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'aulas'
                ? 'border-[#0369A1] text-[#0C4A6E]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Aulas guardadas
          </button>
          <button
            type="button"
            onClick={() => setTab('infra')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'infra'
                ? 'border-[#0369A1] text-[#0C4A6E]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Redis y cron-job.org
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'aulas' ? (
            <div className="space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void onSaveNow()}
                  disabled={isSaving}
                  className="flex-1 inline-flex items-center justify-center gap-2 h-9 px-3 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:bg-slate-400 text-white text-sm font-medium cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-4 h-4" />
                  {isSaving ? 'Guardando...' : 'Guardar aula actual'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateNewAula();
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-sm font-medium cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Nueva
                </button>
              </div>

              {/* Traceability / global or per-classroom edit PIN */}
              {status?.redisConnected && (() => {
                const isGlobalLocked = Boolean(status.globalPinConfigured);
                const isAulaLocked = Boolean(currentAula.hasEditPin);
                const isProtected = isGlobalLocked || isAulaLocked;
                const lockScope: 'global' | 'aula' = isAulaLocked ? 'aula' : 'global';
                return (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C4A6E]">
                        {isProtected ? (
                          <Lock className="w-3.5 h-3.5 text-amber-700" />
                        ) : (
                          <LockOpen className="w-3.5 h-3.5 text-[#0369A1]" />
                        )}
                        {isGlobalLocked
                          ? 'Clave general activa'
                          : isAulaLocked
                          ? 'Aula protegida con clave'
                          : 'Control de edición'}
                      </span>
                      <span className="text-[11px] text-slate-600 tabular-nums">
                        {currentAula.config.grado.replace(/ de Secundaria/, '')} &ldquo;{currentAula.config.seccion}&rdquo;
                        {currentAula.revision ? ` · Rev. #${currentAula.revision}` : ''}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-600 leading-snug">
                      {isGlobalLocked
                        ? 'Todas las aulas piden clave para guardar o eliminar cambios.'
                        : isAulaLocked
                        ? 'Esta aula pide clave para guardar o eliminar cambios. Las demás aulas siguen libres.'
                        : 'Esta aula no tiene clave. Puedes proteger solo esta aula o activar una clave general para todas.'}
                    </p>

                    {isProtected && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-slate-700">
                          Ingresa la clave vigente (para guardar, cambiar o eliminar)
                        </label>
                        <input
                          type="password"
                          name="sanramon-current-edit-key"
                          autoComplete="new-password"
                          data-1p-ignore="true"
                          value={currentEditPin}
                          onChange={(e) => onChangeEditPin(e.target.value)}
                          placeholder="Escribe la clave de edición"
                          className="w-full h-8 px-2.5 text-xs bg-white border border-amber-300 rounded-md"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      <input
                        type="password"
                        name="sanramon-new-edit-key"
                        autoComplete="new-password"
                        data-1p-ignore="true"
                        value={newPinDraft}
                        onChange={(e) => setNewPinDraft(e.target.value)}
                        placeholder={isProtected ? 'Nueva clave (4–20)' : 'Crear clave (4–20)'}
                        className="flex-1 min-w-[140px] h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md"
                      />
                      {isProtected ? (
                        <>
                          <button
                            type="button"
                            disabled={isSaving || !newPinDraft.trim()}
                            onClick={() => void handleApplyPin(lockScope)}
                            className="h-8 px-2.5 rounded-md bg-[#0369A1] hover:bg-[#075985] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Cambiar
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleClearPin(lockScope)}
                            className="h-8 px-2.5 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Quitar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isSaving || !newPinDraft.trim()}
                            onClick={() => void handleApplyPin('global')}
                            className="h-8 px-2.5 rounded-md bg-[#0C4A6E] hover:bg-[#082F49] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Proteger todas
                          </button>
                          <button
                            type="button"
                            disabled={isSaving || !newPinDraft.trim()}
                            onClick={() => void handleApplyPin('aula')}
                            className="h-8 px-2.5 rounded-md bg-white border border-[#0369A1] text-[#0369A1] hover:bg-sky-50 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Solo esta aula
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Quick coordinator backups per local */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700">
                  Respaldo rápido por local
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleQuickBackup('Chontapaccha', 'json')}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-white border border-slate-300 hover:bg-sky-50 text-[11px] font-medium text-[#0C4A6E] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    JSON Chontapaccha
                  </button>
                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleQuickBackup('La Recoleta', 'json')}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-white border border-slate-300 hover:bg-sky-50 text-[11px] font-medium text-[#0C4A6E] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    JSON La Recoleta
                  </button>
                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleQuickBackup('Todas', 'xlsx')}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3 h-3" />
                    Excel total
                  </button>
                </div>
              </div>

              {syncError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {syncError}
                </div>
              )}

              {drawerNotice && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-[#0C4A6E]">
                  {drawerNotice}
                </div>
              )}

              {!status?.redisConfigured && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">Aún no se detectan credenciales de Upstash</div>
                  <p>
                    Tus cambios se están guardando en este navegador. Para sincronizar en la nube con tu base Upstash Redis, abre la pestaña{' '}
                    <button
                      type="button"
                      onClick={() => setTab('infra')}
                      className="underline font-semibold cursor-pointer"
                    >
                      Redis y cron-job.org
                    </button>
                    .
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-semibold text-slate-500">
                  Aulas en Upstash Redis ({savedAulas.length})
                </span>
                <button
                  type="button"
                  onClick={() => void onRefreshAulas()}
                  disabled={loadingList || !status?.redisConfigured}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:text-[#0C4A6E] disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
              </div>

              {savedAulas.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-lg py-8 px-4 text-center text-sm text-slate-500">
                  {status?.redisConnected
                    ? 'Aún no has guardado ningún aula en Upstash Redis.'
                    : 'Conecta Upstash Redis para consultar tus aulas desde cualquier dispositivo.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {savedAulas.map((aula) => {
                    const isActive = aula.id === currentAula.id;
                    const isConfirmingDelete = confirmDeleteId === aula.id;
                    const isDeleting = deletingId === aula.id;
                    const sedeMeta = getSedeAndTurno(aula.sede);
                    return (
                      <div
                        key={aula.id}
                        className={`p-3.5 ${
                          isConfirmingDelete
                            ? 'bg-red-50'
                            : isActive
                            ? 'bg-[#E0F2FE]'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-slate-900 truncate flex items-center gap-1.5">
                              {(aula.hasEditPin || status?.globalPinConfigured) && (
                                <Lock
                                  className="w-3.5 h-3.5 text-amber-700 shrink-0"
                                  aria-label="Protegida con clave"
                                />
                              )}
                              <span className="truncate">
                                {aula.grado} &ldquo;{aula.seccion}&rdquo;
                              </span>
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5 tabular-nums">
                              {sedeMeta.displayLabel} · {aula.studentCount} alumnos
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                              {aula.lastEditedBy || aula.tutor
                                ? `Editó: ${aula.lastEditedBy || aula.tutor} · `
                                : ''}
                              Rev. #{aula.revision || 1} · {formatDate(aula.updatedAt)}
                            </div>
                          </div>
                          {!isConfirmingDelete && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onLoadAula(aula.id);
                                  onClose();
                                }}
                                title="Abrir aula"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] hover:bg-blue-100 rounded-md cursor-pointer"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                Abrir
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(aula.id)}
                                title="Eliminar aula"
                                aria-label={`Eliminar ${aula.grado} ${aula.seccion}`}
                                className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {isConfirmingDelete && (
                          <div className="mt-2.5 pt-2.5 border-t border-red-200 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-red-900">
                              ¿Eliminar esta aula?
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => {
                                  void (async () => {
                                    setDeletingId(aula.id);
                                    try {
                                      await onDeleteAula(aula.id);
                                    } finally {
                                      setDeletingId(null);
                                      setConfirmDeleteId(null);
                                    }
                                  })();
                                }}
                                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {isDeleting ? 'Eliminando...' : 'Sí'}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                No
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5 text-sm">
              {/* Upstash setup info */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-[#0C4A6E]">
                  <Database className="w-4 h-4" />
                  1. Conexión con Upstash Redis
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  En tu base de datos de Upstash Redis, copia el <strong>REST URL</strong> y el{' '}
                  <strong>REST Token</strong> (sección <em>REST API</em>) y agrégalos en{' '}
                  <strong>Settings &rarr; Secrets</strong> con estos nombres exactos:
                </p>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 font-mono text-xs text-slate-800 space-y-1">
                  <div>UPSTASH_REDIS_REST_URL</div>
                  <div>UPSTASH_REDIS_REST_TOKEN</div>
                  <div className="text-slate-500">CRON_SECRET (opcional)</div>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  Estado actual:{' '}
                  {status?.redisConnected ? (
                    <span className="font-semibold text-emerald-700">
                      Conectado y respondiendo PONG
                    </span>
                  ) : status?.redisError ? (
                    <span className="font-semibold text-red-700">{status.redisError}</span>
                  ) : (
                    <span className="font-semibold text-amber-700">
                      Pendiente de configurar variables
                    </span>
                  )}
                </div>
              </div>

              <hr className="border-slate-200" />

              {/* cron-job.org setup */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-[#0C4A6E]">
                  <Clock className="w-4 h-4" />
                  2. Mantener despierto con cron-job.org
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Crea un trabajo HTTP <span className="font-mono">GET</span> en{' '}
                  <strong>cron-job.org</strong> apuntando a esta ruta. Cada llamada mantiene activo el servidor y envía un <span className="font-mono">PING</span> a Upstash Redis para evitar que se archive por inactividad.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={cronUrl}
                    className="flex-1 h-9 px-2.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="h-9 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Frecuencia sugerida: cada 10 o 14 minutos si necesitas respuesta inmediata, o 1 vez al día solo para mantener activa la base gratuita de Upstash.
                </p>

                {status?.lastKeepalive && (
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 tabular-nums">
                    Último keep-alive: <strong>{formatDate(status.lastKeepalive.timestamp)}</strong> ({status.lastKeepalive.source})
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleTestPing()}
                  disabled={pinging}
                  className="inline-flex items-center justify-center gap-2 w-full h-9 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${pinging ? 'animate-spin' : ''}`} />
                  {pinging ? 'Enviando ping...' : 'Probar endpoint /api/cron/keepalive'}
                </button>
                {pingResult && (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                    {pingResult}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
