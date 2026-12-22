import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, LogOut, ShieldCheck, X } from 'lucide-react';
import type { AuthConfigStatus, AuthSession, UserRole } from '../types';
import { ROLE_LIST, ROLE_META } from '../lib/roles';
import { AREAS_CNEB_SECUNDARIA } from '../lib/phraseBank';

interface RoleAccessModalProps {
  open: boolean;
  onClose: () => void;
  redisConnected: boolean;
  roleAuth: AuthConfigStatus | null;
  session: AuthSession | null;
  onLogin: (payload: {
    role: UserRole;
    pin: string;
    areaKey?: string;
    displayName: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onLogout: () => void;
  onSetupRolePin: (payload: {
    role: UserRole;
    areaKey?: string;
    newPin?: string;
    currentAdminPin?: string;
    clear?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export const RoleAccessModal: React.FC<RoleAccessModalProps> = ({
  open,
  onClose,
  redisConnected,
  roleAuth,
  session,
  onLogin,
  onLogout,
  onSetupRolePin,
}) => {
  const [tab, setTab] = useState<'login' | 'setup'>('login');
  const [selectedRole, setSelectedRole] = useState<UserRole>('ROL_TUTOR');
  const [areaKey, setAreaKey] = useState<string>('ALL');
  const [displayName, setDisplayName] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setTab('login');
      setFeedback(null);
    }
  }, [open]);

  // Admin setup state
  const [setupRole, setSetupRole] = useState<UserRole>(
    roleAuth?.roles.ROL_ADMIN ? 'ROL_TUTOR' : 'ROL_ADMIN'
  );
  const [setupAreaKey, setSetupAreaKey] = useState<string>('ALL');
  const [setupPin, setSetupPin] = useState('');
  const [currentAdminPin, setCurrentAdminPin] = useState('');

  if (!open) return null;

  const isAdminSession = session?.role === 'ROL_ADMIN';
  const adminConfigured = Boolean(roleAuth?.roles.ROL_ADMIN);
  const legacyPinActive = Boolean(roleAuth?.legacyGlobalPinConfigured);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onLogin({
        role: selectedRole,
        pin: pin.trim(),
        areaKey: selectedRole === 'ROL_AREA' ? areaKey : undefined,
        displayName: displayName.trim(),
      });
      if (res.ok) {
        setPin('');
        setFeedback({
          kind: 'ok',
          text: `Sesión iniciada como ${ROLE_META[selectedRole].label}.`,
        });
        window.setTimeout(() => onClose(), 550);
      } else {
        setFeedback({ kind: 'error', text: res.error || 'No se pudo iniciar sesión.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSetupSave = async (clear = false) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSetupRolePin({
        role: setupRole,
        areaKey: setupRole === 'ROL_AREA' ? setupAreaKey : undefined,
        newPin: clear ? undefined : setupPin.trim(),
        currentAdminPin: currentAdminPin.trim() || undefined,
        clear,
      });
      if (res.ok) {
        setSetupPin('');
        setFeedback({
          kind: 'ok',
          text: clear
            ? `Se quitó la clave para ${ROLE_META[setupRole].label}.`
            : `Clave guardada (cifrada) para ${ROLE_META[setupRole].label}${
                setupRole === 'ROL_AREA' && setupAreaKey !== 'ALL' ? ` · ${setupAreaKey}` : ''
              }.`,
        });
        if (setupRole === 'ROL_ADMIN' && !clear) {
          setSetupRole('ROL_TUTOR');
        }
      } else {
        setFeedback({ kind: 'error', text: res.error || 'No se pudo guardar la clave.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Acceso colaborativo por roles"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-sky-50/70">
          <div>
            <h2 className="text-base font-bold text-[#0C4A6E] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0369A1]" />
              Acceso por roles y claves
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Trabajo colaborativo seguro para docentes, tutores, auxiliares y Admin / PIP (claves cifradas en servidor).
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

        {/* Active session bar */}
        {session && (
          <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span className="truncate text-emerald-950">
                Activo: <strong>{ROLE_META[session.role].label}</strong>
                {session.areaKey && session.areaKey !== 'ALL' ? ` · ${session.areaKey}` : ''} ({session.displayName})
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onLogout();
                setFeedback({ kind: 'ok', text: 'Sesión de rol cerrada.' });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-emerald-300 text-emerald-900 font-semibold hover:bg-emerald-100 cursor-pointer shrink-0"
            >
              <LogOut className="w-3 h-3" />
              Salir
            </button>
          </div>
        )}

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 flex gap-5">
          <button
            type="button"
            onClick={() => {
              setTab('login');
              setFeedback(null);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer whitespace-nowrap ${
              tab === 'login'
                ? 'border-[#0369A1] text-[#0C4A6E]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Ingresar con rol
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('setup');
              setFeedback(null);
            }}
            className={`pb-2.5 text-sm font-medium border-b-2 cursor-pointer whitespace-nowrap ${
              tab === 'setup'
                ? 'border-[#0369A1] text-[#0C4A6E]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Configurar claves (Admin / PIP)
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {!redisConnected && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Upstash Redis no está conectado en este entorno. El control de roles en la nube se activa automáticamente cuando Redis está conectado.
            </div>
          )}

          {tab === 'login' ? (
            <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ROLE_LIST.map((r) => {
                  const active = selectedRole === r;
                  const meta = ROLE_META[r];
                  const isSet = Boolean(roleAuth?.roles[r]);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSelectedRole(r)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E0F2FE] border-[#0284C7]'
                          : 'bg-white border-slate-200 hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0C4A6E]">{meta.label}</span>
                        <span
                          className={`text-[10px] font-semibold ${
                            isSet ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {isSet ? 'Clave activa' : 'Sin clave'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1 leading-snug">
                        {meta.blocksLabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedRole === 'ROL_AREA' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Área curricular asignada
                  </label>
                  <select
                    value={areaKey}
                    onChange={(e) => setAreaKey(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    <option value="ALL">Clave general de Docentes de área</option>
                    {AREAS_CNEB_SECUNDARIA.map((a) => (
                      <option key={a} value={a}>
                        {a}
                        {roleAuth?.areasConfigured.includes(a) ? ' (clave propia)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Tu nombre (para trazabilidad)
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ej.: Prof. Carlos Ruiz"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Clave o código del rol
                  </label>
                  <input
                    type="password"
                    name="sanramon-role-login-code"
                    autoComplete="new-password"
                    data-1p-ignore="true"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder="Ingresa tu clave"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !redisConnected || !pin.trim()}
                className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:bg-slate-300 text-white text-sm font-semibold cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {busy ? 'Verificando...' : `Entrar como ${ROLE_META[selectedRole].label}`}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-[#0C4A6E]">Estado de claves en Upstash Redis</div>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {ROLE_LIST.map((r) => (
                    <div key={r} className="flex items-center justify-between bg-white border border-slate-200 rounded px-2.5 py-1.5">
                      <span className="font-medium text-slate-800">{ROLE_META[r].shortLabel}</span>
                      <span
                        className={`text-[10.5px] font-semibold ${
                          roleAuth?.roles[r] ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {roleAuth?.roles[r] ? 'Configurada' : 'Pendiente'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {!adminConfigured && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-xs text-[#0C4A6E]">
                  {legacyPinActive
                    ? 'Ya existe una clave general anterior. Escríbela abajo en "Clave vigente" para migrar y crear la clave de Admin / PIP.'
                    : 'Configuración inicial: crea primero la clave de Admin / PIP. Luego podrás asignar claves separadas para Tutor, Auxiliar y Docente de área.'}
                </div>
              )}

              {((adminConfigured && !isAdminSession) || (!adminConfigured && legacyPinActive)) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {adminConfigured
                      ? 'Clave actual de Admin / PIP'
                      : 'Clave general vigente'}
                  </label>
                  <input
                    type="password"
                    name="sanramon-admin-current-pin"
                    autoComplete="new-password"
                    data-1p-ignore="true"
                    value={currentAdminPin}
                    onChange={(e) => setCurrentAdminPin(e.target.value)}
                    placeholder="Requerida para guardar cambios"
                    className="w-full h-9 px-3 text-xs bg-white border border-amber-300 rounded-lg"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Rol a configurar
                  </label>
                  <select
                    value={setupRole}
                    onChange={(e) => setSetupRole(e.target.value as UserRole)}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                  >
                    {ROLE_LIST.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_META[r].label}
                      </option>
                    ))}
                  </select>
                </div>

                {setupRole === 'ROL_AREA' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Alcance de área
                    </label>
                    <select
                      value={setupAreaKey}
                      onChange={(e) => setSetupAreaKey(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                    >
                      <option value="ALL">Todas las áreas (clave compartida)</option>
                      {AREAS_CNEB_SECUNDARIA.map((a) => (
                        <option key={a} value={a}>
                          Solo {a}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="flex items-end">
                    <div className="text-[11px] text-slate-500 leading-snug pb-1">
                      {ROLE_META[setupRole].description}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  name="sanramon-role-new-pin"
                  autoComplete="new-password"
                  data-1p-ignore="true"
                  value={setupPin}
                  onChange={(e) => setSetupPin(e.target.value)}
                  placeholder="Nueva clave (4–24 caracteres)"
                  className="flex-1 min-w-[180px] h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  disabled={busy || !redisConnected || setupPin.trim().length < 4}
                  onClick={() => void handleSetupSave(false)}
                  className="h-9 px-4 rounded-lg bg-[#0C4A6E] hover:bg-[#082F49] disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Guardar clave
                </button>
                <button
                  type="button"
                  disabled={busy || !redisConnected}
                  onClick={() => void handleSetupSave(true)}
                  className="h-9 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Quitar
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
