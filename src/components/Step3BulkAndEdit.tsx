import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Lock,
  PenLine,
  Plus,
  Save,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AuthSession,
  BlockKey,
  BulkProfilePayload,
  ClassroomConfig,
  ClassroomData,
  ComprensionLectoraOption,
  FrecuenciaItem,
  NivelLogro,
  PresetCatalog,
  SituacionAfectaOption,
  StudentRecord,
  ViveConSingle,
} from '../types';
import {
  BULK_PROFILE_PRESETS,
  COMPRENSION_OPTIONS,
  FRECUENCIAS,
  NOTA_LABELS,
  getAreaDefaultDescription,
  getAverageNota,
  getViveConMulti,
  viveConFromMulti,
} from '../lib/templates';
import {
  AREA_EJEMPLOS_CNEB,
  COMPETENCIAS_POR_AREA,
  COMPRENSION_LECTORA_DESC,
  PERFIL_META,
  computeFichaCompleteness,
  hasPhrase,
  scoreToNivelLogro,
  togglePhraseInText,
  type PerfilSugerencia,
  type PhraseGroup,
} from '../lib/phraseBank';
import { resolveCatalog } from '../lib/presetCatalog';
import {
  DEFAULT_BEHAVIOR_POLICY,
  evaluateConductaBand,
  type BehaviorPolicyConfig,
} from '../lib/comportamiento';
import {
  canApplyBulkPreset,
  canEditArea,
  canEditBlock,
  canValidateClassroom,
  getBlockOwnerLabel,
} from '../lib/roles';
import { BlockTrafficLight } from './BlockTrafficLight';
import { downloadWordDocument } from '../lib/exportDoc';

interface Step3BulkAndEditProps {
  config: ClassroomConfig;
  students: StudentRecord[];
  selectedStudentIndex: number;
  classroom?: ClassroomData;
  session?: AuthSession | null;
  rolesConfigured?: boolean;
  catalog?: PresetCatalog | null;
  behaviorPolicy?: BehaviorPolicyConfig;
  savingBlock?: BlockKey | null;
  onSelectStudentIndex: (idx: number) => void;
  onApplyBulk: (profile: BulkProfilePayload) => void;
  onUpdateStudent: (id: string, patch: Partial<StudentRecord>) => void;
  onSaveBlock?: (block: BlockKey, areaKey?: string) => Promise<boolean>;
  onToggleBlockLock?: (block: BlockKey, nextLocked: boolean) => void;
  onToggleValidate?: (nextValidated: boolean) => void;
  onOpenCatalog?: () => void;
  onOpenSiagieImport?: () => void;
  onBack: () => void;
  onNext: () => void;
}

const PRESET_CARDS: Array<{
  nota: NivelLogro;
  title: string;
  subtitle: string;
  tone: string;
  badge: string;
}> = [
  {
    nota: 'AD',
    title: 'Logro destacado',
    subtitle: 'Conducta AD (18) · Asistencia siempre',
    tone: 'text-[#082F49] border-[#0B3B60]/50 hover:border-[#0B3B60] bg-[#EAF3FA]',
    badge: 'bg-[#0B3B60] text-white',
  },
  {
    nota: 'A',
    title: 'Logro esperado',
    subtitle: 'Conducta A (16) · Asistencia siempre',
    tone: 'text-emerald-950 border-emerald-500/60 hover:border-emerald-700 bg-emerald-50',
    badge: 'bg-emerald-800 text-white',
  },
  {
    nota: 'B',
    title: 'En proceso',
    subtitle: 'Conducta A (14) · Apoyo focalizado',
    tone: 'text-amber-950 border-amber-500/70 hover:border-amber-700 bg-amber-50',
    badge: 'bg-amber-700 text-white',
  },
  {
    nota: 'C',
    title: 'Requiere acompañamiento',
    subtitle: 'Conducta B (12) · Refuerzo escolar',
    tone: 'text-rose-950 border-rose-500/60 hover:border-rose-700 bg-rose-50',
    badge: 'bg-rose-800 text-white',
  },
];

function PhraseChipsGrouped({
  groups,
  value,
  onToggle,
  collapsible = false,
  defaultOpen = true,
  toggleLabel = 'Mostrar frases sugeridas',
}: {
  groups: PhraseGroup[];
  value: string;
  onToggle: (phrase: string) => void;
  collapsible?: boolean;
  defaultOpen?: boolean;
  toggleLabel?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);

  if (collapsible && !open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 text-xs font-medium text-[#0369A1] hover:text-[#0C4A6E] cursor-pointer mt-1"
      >
        <ChevronDown className="w-3.5 h-3.5" />
        {toggleLabel}
      </button>
    );
  }

  return (
    <div className="mt-2 space-y-2.5 bg-[#F2F7FB] border border-[#94B8D3]/70 rounded-lg p-3">
      {collapsible && (
        <div className="flex justify-end -mb-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
          >
            <ChevronUp className="w-3 h-3" />
            Ocultar frases
          </button>
        </div>
      )}
      {groups.map((grp) => (
        <div key={grp.label}>
          <div className="text-[11.5px] font-bold text-[#082F49] mb-1.5">{grp.label}</div>
          <div className="flex flex-wrap gap-1.5">
            {grp.phrases.map((phrase) => {
              const selected = hasPhrase(value, phrase);
              return (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => onToggle(phrase)}
                  className={`text-left text-xs leading-snug px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#0B3B60] border-[#0B3B60] text-white font-semibold'
                      : 'bg-white border-slate-400/80 text-slate-900 hover:border-[#0B3B60] hover:bg-[#EAF3FA]'
                  }`}
                >
                  {phrase}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function SimplePhraseChips({
  phrases,
  value,
  onSelect,
}: {
  phrases: string[];
  value: string;
  onSelect: (phrase: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {phrases.map((p) => {
        const active = value.trim() === p.trim();
        return (
          <button
            key={p}
            type="button"
            onClick={() => onSelect(active ? '' : p)}
            className={`text-left text-[11.5px] leading-snug px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
              active
                ? 'bg-[#0B3B60] border-[#0B3B60] text-white font-semibold'
                : 'bg-white border-slate-400/80 text-slate-900 hover:border-[#0B3B60] hover:bg-[#EAF3FA]'
            }`}
          >
            {p}
          </button>
        );
      })}
    </div>
  );
}

function CompetencyAdder({
  label,
  areas,
  onAdd,
}: {
  label: string;
  areas: string[];
  onAdd: (line: string) => void;
}) {
  const [area, setArea] = useState(areas[0] || 'Matemática');
  const [comp, setComp] = useState('');
  const suggestions = COMPETENCIAS_POR_AREA[area] || [];

  const handleAdd = () => {
    const cleanArea = area.trim();
    if (!cleanArea) return;
    const text = comp.trim()
      ? `${cleanArea} — ${comp.trim()}`
      : `Refuerzo en el área de ${cleanArea}.`;
    onAdd(text);
    setComp('');
  };

  return (
    <div className="mb-2.5 p-2.5 rounded-lg border border-sky-200 bg-sky-50/70 space-y-2">
      <div className="text-[11px] font-semibold text-[#0C4A6E]">{label}</div>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <select
          value={area}
          onChange={(e) => {
            setArea(e.target.value);
            setComp('');
          }}
          className="sm:col-span-4 h-8 px-2 text-xs bg-white border border-slate-300 rounded-md text-slate-800"
        >
          {areas.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <input
          type="text"
          list={`comp-list-${label.replace(/\s+/g, '')}`}
          value={comp}
          onChange={(e) => setComp(e.target.value)}
          placeholder="Competencia (opcional)..."
          className="sm:col-span-6 h-8 px-2.5 text-xs bg-white border border-slate-300 rounded-md text-slate-800"
        />
        <datalist id={`comp-list-${label.replace(/\s+/g, '')}`}>
          {suggestions.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <button
          type="button"
          onClick={handleAdd}
          className="sm:col-span-2 inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-md bg-[#0369A1] hover:bg-[#075985] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Agregar
        </button>
      </div>
    </div>
  );
}

export const Step3BulkAndEdit: React.FC<Step3BulkAndEditProps> = ({
  config,
  students,
  selectedStudentIndex,
  classroom,
  session = null,
  rolesConfigured = false,
  catalog = null,
  behaviorPolicy = DEFAULT_BEHAVIOR_POLICY,
  savingBlock = null,
  onSelectStudentIndex,
  onApplyBulk,
  onUpdateStudent,
  onSaveBlock,
  onToggleBlockLock,
  onToggleValidate,
  onOpenCatalog,
  onOpenSiagieImport,
  onBack,
  onNext,
}) => {
  const [viewMode, setViewMode] = useState<'individual' | 'tabla'>('individual');
  const [modalProfile, setModalProfile] = useState<BulkProfilePayload | null>(null);
  const [bulkToast, setBulkToast] = useState<string | null>(null);

  // Phrase-bank profile selector (not printed)
  const [perfilSugerencia, setPerfilSugerencia] = useState<PerfilSugerencia>('A');
  const [showOtherProfiles, setShowOtherProfiles] = useState(false);

  // Section IV area filter (defaults to assigned area when Docente de área signs in)
  const [selectedAreaFilter, setSelectedAreaFilter] = useState<string>(
    session?.role === 'ROL_AREA' && session.areaKey && session.areaKey !== 'ALL'
      ? session.areaKey
      : 'ALL'
  );
  useEffect(() => {
    if (session?.role === 'ROL_AREA' && session.areaKey && session.areaKey !== 'ALL') {
      setSelectedAreaFilter(session.areaKey);
    } else if (!session || session.role === 'ROL_ADMIN' || session.role === 'ROL_TUTOR') {
      setSelectedAreaFilter('ALL');
    }
  }, [session?.role, session?.areaKey]);
  const resolvedCatalog = useMemo(() => resolveCatalog(catalog), [catalog]);
  const locks = classroom?.meta?.bloqueosPorRol;
  const tutorValidado = Boolean(classroom?.meta?.tutorValidado);
  const allowBulk = canApplyBulkPreset(session, rolesConfigured, tutorValidado);
  const canEditI = canEditBlock(session?.role ?? null, rolesConfigured, 'I', locks, tutorValidado);
  const canEditII_III = canEditBlock(session?.role ?? null, rolesConfigured, 'II_III', locks, tutorValidado);
  const canEditIV_VII_VIII = canEditBlock(
    session?.role ?? null,
    rolesConfigured,
    'IV_VII_VIII',
    locks,
    tutorValidado
  );
  const canEditV_VI = canEditBlock(session?.role ?? null, rolesConfigured, 'V_VI', locks, tutorValidado);
  const allowValidate = canValidateClassroom(session, rolesConfigured);
  const allowLocks = allowValidate;
  // Track which level examples tab is active per area card
  const [areaExampleTab, setAreaExampleTab] = useState<Record<string, NivelLogro>>({});

  // Single docx export state inside editor
  const [downloadingSingle, setDownloadingSingle] = useState(false);

  // AI drafting state (for individual student)
  const [aiContext, setAiContext] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuccess, setAiSuccess] = useState<string | null>(null);

  const safeIndex = Math.min(Math.max(0, selectedStudentIndex), Math.max(0, students.length - 1));
  const currentStudent = students[safeIndex];

  const completionStats = useMemo(() => {
    const map = students.map((s) => computeFichaCompleteness(s));
    const completeCount = map.filter((c) => c.isComplete).length;
    return { map, completeCount };
  }, [students]);

  const currentComp = currentStudent
    ? completionStats.map[safeIndex] || computeFichaCompleteness(currentStudent)
    : { percent: 0, isComplete: false };

  const openBulkModal = (nota: NivelLogro) => {
    setModalProfile({ ...BULK_PROFILE_PRESETS[nota] });
  };

  const confirmBulkApply = () => {
    if (!modalProfile) return;
    onApplyBulk(modalProfile);
    setBulkToast(
      `Se aplicó el perfil ${NOTA_LABELS[modalProfile.nota]} a los ${students.length} estudiantes.`
    );
    setModalProfile(null);
    window.setTimeout(() => setBulkToast(null), 4000);
  };

  const handleSetAllAreasForStudent = (student: StudentRecord, nota: NivelLogro) => {
    const nextAreasLogros: Record<string, { nota: NivelLogro; descripcion: string }> = {};
    for (const area of config.areasSeleccionadas) {
      nextAreasLogros[area] = {
        nota,
        descripcion: getAreaDefaultDescription(area, nota),
      };
    }
    onUpdateStudent(student.id, { areasLogros: nextAreasLogros, personalizado: true });
  };

  const handleUpdateSingleArea = (
    student: StudentRecord,
    area: string,
    patch: Partial<{ nota: NivelLogro; descripcion: string }>
  ) => {
    const current = student.areasLogros?.[area];
    const nextNota = patch.nota ?? current?.nota;
    if (!nextNota) {
      return;
    }
    const nextDesc =
      patch.descripcion !== undefined
        ? patch.descripcion
        : patch.nota && patch.nota !== current?.nota
        ? getAreaDefaultDescription(area, patch.nota)
        : current?.descripcion ?? '';
    onUpdateStudent(student.id, {
      areasLogros: {
        ...student.areasLogros,
        [area]: { nota: nextNota, descripcion: nextDesc },
      },
      personalizado: true,
    });
  };

  const handleDownloadCurrentWord = async () => {
    if (!currentStudent || downloadingSingle) return;
    setDownloadingSingle(true);
    try {
      await downloadWordDocument(config, [currentStudent], currentStudent.name.slice(0, 24));
    } finally {
      setDownloadingSingle(false);
    }
  };

  const handleAiDraft = async () => {
    if (!currentStudent) return;
    setAiLoading(true);
    setAiError(null);
    setAiSuccess(null);
    try {
      const avgNota = getAverageNota(currentStudent, config.areasSeleccionadas);
      const res = await fetch('/api/ai/redactar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: currentStudent.name,
          grado: config.grado,
          nivel: config.nivel,
          notaPromedio: avgNota,
          asistencia: currentStudent.asisteRegularmente,
          contextoDocente: aiContext.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAiError(data.error || 'No se pudo generar la redacción.');
        return;
      }
      const d = data.draft;
      onUpdateStudent(currentStudent.id, {
        fortalezas: d.fortalezas || currentStudent.fortalezas,
        debilidades: d.debilidades || currentStudent.debilidades,
        relacionCompaneros: d.relacionCompaneros || currentStudent.relacionCompaneros,
        conductaDescripcion: d.conductaDescripcion || currentStudent.conductaDescripcion,
        barreraEducativa: d.barreraEducativa || currentStudent.barreraEducativa,
        apoyoRequerido: d.apoyoRequerido || currentStudent.apoyoRequerido,
        recomendaciones: d.recomendaciones || currentStudent.recomendaciones,
        personalizado: true,
      });
      setAiSuccess('Redacción pedagógica actualizada. Puedes editar cualquier campo.');
      window.setTimeout(() => setAiSuccess(null), 4000);
    } catch {
      setAiError('Error de conexión con el servidor.');
    } finally {
      setAiLoading(false);
    }
  };

  const visibleAreas =
    selectedAreaFilter === 'ALL'
      ? config.areasSeleccionadas
      : config.areasSeleccionadas.filter((a) => a === selectedAreaFilter);

  const areaGradedCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const area of config.areasSeleccionadas) {
      counts[area] = students.reduce((acc, s) => {
        const nota = s.areasLogros?.[area]?.nota;
        return nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C' ? acc + 1 : acc;
      }, 0);
    }
    return counts;
  }, [students, config.areasSeleccionadas]);

  const studentsWithAnyLoadedNota = useMemo(
    () =>
      students.reduce((acc, s) => {
        const hasAny = config.areasSeleccionadas.some((a) => {
          const nota = s.areasLogros?.[a]?.nota;
          return nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C';
        });
        return hasAny ? acc + 1 : acc;
      }, 0),
    [students, config.areasSeleccionadas]
  );

  const getLoadedAverageNota = (student: StudentRecord): NivelLogro | '' => {
    const weights: Record<NivelLogro, number> = { AD: 4, A: 3, B: 2, C: 1 };
    let sum = 0;
    let count = 0;
    for (const area of config.areasSeleccionadas) {
      const nota = student.areasLogros?.[area]?.nota;
      if (nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C') {
        sum += weights[nota];
        count += 1;
      }
    }
    if (!count) return '';
    const avg = sum / count;
    if (avg >= 3.5) return 'AD';
    if (avg >= 2.5) return 'A';
    if (avg >= 1.5) return 'B';
    return 'C';
  };

  const fortalezasGroups: PhraseGroup[] = showOtherProfiles
    ? (['AD', 'A', 'B', 'C'] as PerfilSugerencia[]).flatMap((p) =>
        resolvedCatalog.fortalezas[p].map((g) => ({
          label: `${p} · ${g.label}`,
          phrases: g.phrases,
        }))
      )
    : resolvedCatalog.fortalezas[perfilSugerencia];

  const renderBlockHeader = (block: BlockKey, title: string, allowed: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B3B60] text-white px-3.5 py-2 rounded-lg shadow-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-bold tracking-tight text-white">{title}</h4>
        {!allowed && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 border border-white/30 text-[11px] font-semibold text-white">
            <Lock className="w-3 h-3" />
            Solo lectura ({tutorValidado ? 'Aula cerrada' : getBlockOwnerLabel(block)})
          </span>
        )}
      </div>
      {allowed && onSaveBlock && (
        <button
          type="button"
          disabled={savingBlock === block}
          onClick={() =>
            void onSaveBlock(
              block,
              block === 'IV_VII_VIII'
                ? session?.role === 'ROL_AREA' && session.areaKey && session.areaKey !== 'ALL'
                  ? session.areaKey
                  : selectedAreaFilter
                : undefined
            )
          }
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-white hover:bg-[#EAF3FA] border border-white/70 text-[#082F49] text-[11px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
        >
          {savingBlock === block ? (
            <Loader2 className="w-3 h-3 animate-spin" />
          ) : (
            <Save className="w-3 h-3" />
          )}
          Guardar bloque {block.replace(/_/g, '–')}
        </button>
      )}
    </div>
  );

  if (!students.length) {
    return (
      <section className="bg-[#0B2C4A] border border-[#1E4D7B] border-t-4 border-t-[#C89211] rounded-xl p-8 text-center shadow-md">
        <h2 className="text-lg font-bold text-white">Aún no hay estudiantes en la lista</h2>
        <p className="text-sm text-sky-100 mt-1">
          Primero pega tu lista desde Excel o SIAGIE en el Paso 2.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C89211] hover:bg-[#B07E0E] text-[#082F49] text-sm font-bold cursor-pointer shadow-sm"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a Estudiantes
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Bulk fill strip + view toggle */}
      <section className="bg-[#0B2C4A] border border-[#1E4D7B] border-t-4 border-t-[#C89211] rounded-xl p-5 md:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight">
              Llenar fichas ({students.length} {students.length === 1 ? 'estudiante' : 'estudiantes'} · {completionStats.completeCount} completas)
            </h2>
            <p className="text-xs font-medium text-sky-100 mt-0.5">
              Aplica una base masiva a todo el aula en 1 clic, o edita cada ficha tocando frases sugeridas.
            </p>
          </div>
          <div className="inline-flex p-1 bg-[#082F49] rounded-lg border border-[#2B5D8C] self-start">
            <button
              type="button"
              onClick={() => setViewMode('individual')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer whitespace-nowrap ${
                viewMode === 'individual' ? 'bg-white text-[#082F49] shadow-xs' : 'text-sky-100 hover:text-white'
              }`}
            >
              Ficha individual
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tabla')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer whitespace-nowrap ${
                viewMode === 'tabla' ? 'bg-white text-[#082F49] shadow-xs' : 'text-sky-100 hover:text-white'
              }`}
            >
              Tabla rápida
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {PRESET_CARDS.map((card) => (
            <button
              key={card.nota}
              type="button"
              disabled={!allowBulk}
              onClick={() => openBulkModal(card.nota)}
              title={
                allowBulk
                  ? `Aplicar perfil ${card.nota} a toda el aula`
                  : 'Disponible solo para Admin / PIP cuando el aula está abierta'
              }
              className={`text-left p-3.5 rounded-lg border-2 transition-colors ${
                allowBulk ? 'cursor-pointer shadow-xs' : 'opacity-90 cursor-not-allowed'
              } ${card.tone}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`font-display text-sm font-bold px-2 py-0.5 rounded ${card.badge}`}>
                  {card.nota}
                </span>
                <span className="text-[11px] font-bold text-slate-800">
                  {allowBulk ? 'Aplicar a todos' : 'Solo Admin'}
                </span>
              </div>
              <div className="text-sm font-bold text-slate-950 mt-2">{card.title}</div>
              <div className="text-[11.5px] font-medium text-slate-800 mt-0.5">{card.subtitle}</div>
            </button>
          ))}
        </div>

        {bulkToast && (
          <div className="mt-3 px-4 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900">
            {bulkToast}
          </div>
        )}
      </section>

      {classroom && (
        <BlockTrafficLight
          classroom={classroom}
          compact
          canManageLocks={allowLocks}
          canValidate={allowValidate}
          savingMeta={savingBlock !== null}
          onToggleBlockLock={onToggleBlockLock}
          onToggleValidate={onToggleValidate}
        />
      )}

      {/* Mode 1: Individual full guided editor matching the exact model */}
      {viewMode === 'individual' && currentStudent && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Student list sidebar */}
          <aside className="lg:col-span-3 bg-white border border-[#94B8D3] rounded-xl overflow-hidden lg:sticky lg:top-4 shadow-sm">
            <div className="px-4 py-3 border-b border-[#0B3B60] bg-[#0B3B60]">
              <div className="text-xs font-bold text-white tabular-nums">
                {students.length} {students.length === 1 ? 'estudiante' : 'estudiantes'} · {completionStats.completeCount} completas
              </div>
            </div>
            <ul className="max-h-[340px] lg:max-h-[68vh] overflow-y-auto divide-y divide-slate-200">
              {students.map((s, idx) => {
                const active = idx === safeIndex;
                const comp = completionStats.map[idx];
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => onSelectStudentIndex(idx)}
                      className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EAF3FA] border-l-4 border-[#0B3B60]'
                          : 'hover:bg-slate-50 border-l-4 border-transparent'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs truncate ${
                            active ? 'font-bold text-[#082F49]' : 'font-semibold text-slate-900'
                          }`}
                        >
                          {idx + 1}. {s.name}
                        </span>
                        <span
                          className={`text-[11px] font-bold tabular-nums shrink-0 ${
                            comp.isComplete ? 'text-emerald-800' : 'text-slate-700'
                          }`}
                        >
                          {comp.percent}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            comp.isComplete ? 'bg-emerald-600' : 'bg-[#0B3B60]'
                          }`}
                          style={{ width: `${comp.percent}%` }}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Active student form */}
          <section className="lg:col-span-9 bg-[#0B2C4A] border border-[#1E4D7B] border-t-4 border-t-[#C89211] rounded-xl overflow-hidden shadow-md">
            {/* Student header + completeness bar */}
            <div className="px-5 py-4 border-b border-[#1E4D7B] bg-[#082F49]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectStudentIndex(Math.max(0, safeIndex - 1))}
                      disabled={safeIndex === 0}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/30 bg-white/15 text-white hover:bg-white/25 disabled:opacity-40 cursor-pointer shrink-0"
                      aria-label="Estudiante anterior"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <h3 className="text-base md:text-lg font-bold text-white truncate">
                      {currentStudent.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        onSelectStudentIndex(Math.min(students.length - 1, safeIndex + 1))
                      }
                      disabled={safeIndex === students.length - 1}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-white/30 bg-white/15 text-white hover:bg-white/25 disabled:opacity-40 cursor-pointer shrink-0"
                      aria-label="Siguiente estudiante"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-3 mt-2">
                    <span className="text-xs font-semibold text-sky-100 tabular-nums whitespace-nowrap">
                      Ficha completa al {currentComp.percent}%
                    </span>
                    <div className="flex-1 max-w-[260px] h-2 bg-white/20 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          currentComp.isComplete ? 'bg-emerald-400' : 'bg-[#38BDF8]'
                        }`}
                        style={{ width: `${currentComp.percent}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={downloadingSingle}
                  onClick={() => void handleDownloadCurrentWord()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-sky-50 disabled:opacity-60 text-[#082F49] text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {downloadingSingle ? 'Generando...' : 'Descargar esta ficha (Word)'}
                </button>
              </div>

              {/* Perfil para frases sugeridas */}
              <div className="mt-4 pt-3 border-t border-white/15">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-bold text-white">
                    Perfil para las frases sugeridas{' '}
                    <span className="font-normal text-sky-200">(no se imprime en la ficha)</span>
                  </div>
                  {onOpenCatalog && (
                    <button
                      type="button"
                      onClick={onOpenCatalog}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-white/15 border border-white/35 hover:bg-white/25 rounded-md px-2.5 py-1 cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Catálogo de frases (JSON)
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PERFIL_META.map((p) => {
                    const active = perfilSugerencia === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => setPerfilSugerencia(p.key)}
                        className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#C89211] border-[#E0AC28] text-[#082F49]'
                            : 'bg-white border-white text-[#082F49] hover:bg-sky-50'
                        }`}
                      >
                        <div className="font-bold">{p.title}</div>
                        <div className={`text-[10.5px] ${active ? 'text-[#082F49]/90 font-medium' : 'text-slate-700'}`}>
                          {p.shortDesc}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11.5px] text-sky-100 mt-2">
                  Toca una frase para agregarla; tócala otra vez para quitarla. Súmale siempre un hecho real del estudiante para que cada ficha sea única.
                </p>
              </div>
            </div>

            <div className="p-5 md:p-6 space-y-5">
              {/* Optional Gemini AI drafting helper */}
              <div className="p-4 rounded-xl bg-white border border-[#94B8D3] shadow-sm">
                <div className="text-sm font-semibold text-[#0C4A6E] mb-1">
                  Asistente opcional de redacción pedagógica
                </div>
                <p className="text-xs text-slate-700 mb-2.5">
                  Escribe una nota breve sobre el estudiante y redactaremos sus fortalezas, necesidades, conducta, barreras, apoyos y recomendaciones.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={aiContext}
                    onChange={(e) => setAiContext(e.target.value)}
                    placeholder="Ej.: participa en exposiciones, pero requiere apoyo en comprensión inferencial..."
                    className="flex-1 h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void handleAiDraft()}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                    {aiLoading ? 'Redactando...' : 'Redactar ficha'}
                  </button>
                </div>
                {aiError && <p className="text-xs text-red-700 mt-2">{aiError}</p>}
                {aiSuccess && <p className="text-xs text-emerald-800 mt-2">{aiSuccess}</p>}
              </div>

              {/* I. DATOS GENERALES */}
              <fieldset disabled={!canEditI} className="space-y-3 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('I', 'I. Datos generales', canEditI)}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nombres y apellidos
                    </label>
                    <input
                      type="text"
                      value={currentStudent.name}
                      onChange={(e) =>
                        onUpdateStudent(currentStudent.id, { name: e.target.value, personalizado: true })
                      }
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Edad</label>
                    <input
                      type="text"
                      placeholder="Ej.: 14"
                      value={currentStudent.edad}
                      onChange={(e) =>
                        onUpdateStudent(currentStudent.id, { edad: e.target.value, personalizado: true })
                      }
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Grado cursado
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={`${config.grado} “${config.seccion}” (se toma de Aula)`}
                      className="w-full h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Número de hermanos y lugar que ocupa
                    </label>
                    <input
                      type="text"
                      placeholder="Ej.: 2 hermanos; es la mayor"
                      value={currentStudent.hermanos}
                      onChange={(e) =>
                        onUpdateStudent(currentStudent.id, { hermanos: e.target.value, personalizado: true })
                      }
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Teléfono de contacto (PPFF)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej.: 976 000 000"
                      value={currentStudent.contacto}
                      onChange={(e) =>
                        onUpdateStudent(currentStudent.id, { contacto: e.target.value, personalizado: true })
                      }
                      className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </fieldset>

              {/* II. ESTUDIANTE Y FAMILIA */}
              <fieldset disabled={!canEditII_III} className="space-y-4 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('II_III', 'II. Estudiante y familia', canEditII_III)}

                {/* Vive con (una o más) */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    El estudiante vive con (una o más)
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {(['Madre', 'Padre', 'Otro familiar o cuidador'] as ViveConSingle[]).map((opt) => {
                      const currentMulti = getViveConMulti(currentStudent);
                      const checked = currentMulti.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={checked}
                          onClick={() => {
                            const next = checked
                              ? currentMulti.length > 1
                                ? currentMulti.filter((item) => item !== opt)
                                : currentMulti
                              : [...currentMulti, opt];
                            onUpdateStudent(currentStudent.id, {
                              viveConMulti: next,
                              viveCon: viveConFromMulti(next),
                              personalizado: true,
                            });
                          }}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                            checked
                              ? 'bg-[#0369A1] border-[#0369A1] text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                          }`}
                        >
                          {checked ? `X  ${opt}` : opt}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.viveConObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { viveConObs: e.target.value, personalizado: true })
                    }
                    placeholder="Observaciones: elige un ejemplo o escribe la tuya"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.familiaObs.viveCon}
                    value={currentStudent.viveConObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { viveConObs: p, personalizado: true })
                    }
                  />
                </div>

                {/* Participación familia */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    La familia participa de las actividades del aula / la escuela
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { participacionFamilia: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.participacionFamilia === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.participacionObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { participacionObs: e.target.value, personalizado: true })
                    }
                    placeholder="Observaciones: elige un ejemplo o escribe la tuya"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.familiaObs.participacion}
                    value={currentStudent.participacionObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { participacionObs: p, personalizado: true })
                    }
                  />
                </div>

                {/* Comunicación fluida */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Existe una comunicación fluida entre el docente y la familia
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { comunicacionFamilia: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.comunicacionFamilia === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.comunicacionObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { comunicacionObs: e.target.value, personalizado: true })
                    }
                    placeholder="Observaciones: elige un ejemplo o escribe la tuya"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.familiaObs.comunicacion}
                    value={currentStudent.comunicacionObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { comunicacionObs: p, personalizado: true })
                    }
                  />
                </div>

                {/* Situación familiar */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    La situación familiar ha afectado el desenvolvimiento del estudiante en la escuela
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {(
                      [
                        'Sí, en relación con sus aprendizajes y comportamiento',
                        'Sí, en relación con su comportamiento',
                        'No ha sido afectado',
                      ] as SituacionAfectaOption[]
                    ).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { situacionAfecta: opt, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer text-left ${
                          currentStudent.situacionAfecta === opt ||
                          (opt === 'Sí, en relación con sus aprendizajes y comportamiento' &&
                            currentStudent.situacionAfecta === 'Sí, en relación con sus aprendizajes')
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.situacionAfectaObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { situacionAfectaObs: e.target.value, personalizado: true })
                    }
                    placeholder="Observaciones: elige un ejemplo o escribe la tuya"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.familiaObs.situacionAfecta}
                    value={currentStudent.situacionAfectaObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { situacionAfectaObs: p, personalizado: true })
                    }
                  />
                </div>

                {/* Apoyo específico */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    La familia brinda apoyo específico en su aprendizaje y comportamiento
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { apoyoFamilia: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.apoyoFamilia === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.apoyoFamiliaObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { apoyoFamiliaObs: e.target.value, personalizado: true })
                    }
                    placeholder="Observaciones: elige un ejemplo o escribe la tuya"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.familiaObs.apoyo}
                    value={currentStudent.apoyoFamiliaObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { apoyoFamiliaObs: p, personalizado: true })
                    }
                  />
                </div>
              </fieldset>

              {/* III. ESTUDIANTE */}
              <fieldset disabled={!canEditII_III} className="space-y-5 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B3B60] text-white px-3.5 py-2 rounded-lg shadow-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-white">III. Estudiante</h4>
                    {!canEditII_III && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/20 border border-white/30 text-[11px] font-semibold text-white">
                        <Lock className="w-3 h-3" />
                        Solo lectura ({tutorValidado ? 'Aula cerrada' : 'Tutor(a)'})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowOtherProfiles((v) => !v)}
                    className="text-xs font-semibold text-sky-100 hover:text-white underline underline-offset-2 cursor-pointer"
                  >
                    {showOtherProfiles
                      ? 'Ver solo frases del perfil elegido'
                      : 'Ver frases de los otros perfiles'}
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Fortalezas, cualidades o intereses destacados
                  </label>
                  <textarea
                    rows={3}
                    value={currentStudent.fortalezas}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { fortalezas: e.target.value, personalizado: true })
                    }
                    placeholder="Escribe o toca las frases sugeridas abajo..."
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <PhraseChipsGrouped
                    groups={fortalezasGroups}
                    value={currentStudent.fortalezas}
                    onToggle={(phrase) =>
                      onUpdateStudent(currentStudent.id, {
                        fortalezas: togglePhraseInText(currentStudent.fortalezas, phrase),
                        personalizado: true,
                      })
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Debilidades, limitaciones o necesidades (emocionales, físicas u otras)
                  </label>
                  <textarea
                    rows={3}
                    value={currentStudent.debilidades}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { debilidades: e.target.value, personalizado: true })
                    }
                    placeholder="Escribe o toca las frases sugeridas abajo..."
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.debilidades}
                    value={currentStudent.debilidades}
                    onToggle={(phrase) =>
                      onUpdateStudent(currentStudent.id, {
                        debilidades: togglePhraseInText(currentStudent.debilidades, phrase),
                        personalizado: true,
                      })
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Relación con sus compañeros en el aula, los recreos y otras actividades
                  </label>
                  <textarea
                    rows={3}
                    value={currentStudent.relacionCompaneros}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        relacionCompaneros: e.target.value,
                        personalizado: true,
                      })
                    }
                    placeholder="Escribe o toca las frases sugeridas abajo..."
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.relacion}
                    value={currentStudent.relacionCompaneros}
                    onToggle={(phrase) =>
                      onUpdateStudent(currentStudent.id, {
                        relacionCompaneros: togglePhraseInText(
                          currentStudent.relacionCompaneros,
                          phrase
                        ),
                        personalizado: true,
                      })
                    }
                  />
                </div>
              </fieldset>

              {/* IV. ESTUDIANTE Y APRENDIZAJE */}
              <fieldset disabled={!canEditIV_VII_VIII} className="space-y-4 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('IV_VII_VIII', 'IV. Estudiante y aprendizaje', canEditIV_VII_VIII)}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <p className="text-[11.5px] text-slate-600">
                      Equivalencia referencial: <strong>18–20 AD</strong>, <strong>14–17 A</strong>,{' '}
                      <strong>11–13 B</strong>, <strong>0–10 C</strong>. En el Word y ZIP oficial: Ciencias Sociales y DPCC van en <strong>Personal Social</strong>; Educación Religiosa y EPT van en <strong>Otras</strong>.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2 shrink-0">
                    {canEditIV_VII_VIII && onOpenSiagieImport && (
                      <button
                        type="button"
                        onClick={onOpenSiagieImport}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Importar SIAGIE (.xlsx/.csv)
                      </button>
                    )}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        ¿Qué área quieres ver y llenar?
                      </label>
                      <select
                        value={selectedAreaFilter}
                        onChange={(e) => setSelectedAreaFilter(e.target.value)}
                        className="h-9 px-2.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-800"
                      >
                        <option value="ALL">
                          Todas las áreas ({config.areasSeleccionadas.length})
                        </option>
                        {config.areasSeleccionadas.map((a) => (
                          <option key={a} value={a}>
                            {a} ({areaGradedCounts[a] ?? 0}/{students.length} con NL)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  {selectedAreaFilter === 'ALL' ? (
                    <span>
                      Cobertura de notas cargadas en la sección:{' '}
                      <strong>
                        {studentsWithAnyLoadedNota} / {students.length}
                      </strong>{' '}
                      estudiantes con al menos un NL registrado.
                    </span>
                  ) : (
                    <span>
                      Área seleccionada: <strong>{selectedAreaFilter}</strong> ·{' '}
                      <strong>
                        {areaGradedCounts[selectedAreaFilter] ?? 0} / {students.length}
                      </strong>{' '}
                      estudiantes con NL cargado.
                      {(areaGradedCounts[selectedAreaFilter] ?? 0) === 0 && (
                        <span className="ml-1 text-amber-800 font-medium">
                          (Sin calificaciones cargadas todavía; no se asignan notas por defecto).
                        </span>
                      )}
                    </span>
                  )}
                  <span className="text-slate-500">
                    Comportamiento: pendiente de Auxiliar cuando esté vacío.
                  </span>
                </div>

                {/* Areas list */}
                <div className="space-y-3">
                  {visibleAreas.map((area) => {
                    const rawEntry = currentStudent.areasLogros?.[area];
                    const hasLoadedNota =
                      rawEntry?.nota === 'AD' ||
                      rawEntry?.nota === 'A' ||
                      rawEntry?.nota === 'B' ||
                      rawEntry?.nota === 'C';
                    const entryNota = hasLoadedNota ? rawEntry.nota : null;
                    const entryDesc = rawEntry?.descripcion ?? '';
                    const activeExampleLevel = areaExampleTab[area] || entryNota || 'A';
                    const examples = AREA_EJEMPLOS_CNEB[area]?.[activeExampleLevel] || [];
                    const areaEditable = canEditArea(session, rolesConfigured, area, locks, tutorValidado);

                    return (
                      <fieldset
                        key={area}
                        disabled={!areaEditable}
                        className={`p-3.5 rounded-lg border border-slate-200 bg-white ${
                          !areaEditable ? 'opacity-70 bg-slate-50/50' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0C4A6E]">
                            {!areaEditable && <Lock className="w-3 h-3 text-slate-400" />}
                            {area}
                            {!hasLoadedNota && (
                              <span className="px-1.5 py-0.5 rounded border border-slate-300 bg-slate-100 text-[10px] font-semibold text-slate-600">
                                Sin NL
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={20}
                              placeholder="0–20"
                              title="Escribe una nota de 0 a 20 para convertirla a AD/A/B/C"
                              onChange={(e) => {
                                const converted = scoreToNivelLogro(e.target.value);
                                if (converted) {
                                  handleUpdateSingleArea(currentStudent, area, { nota: converted });
                                  setAreaExampleTab((prev) => ({ ...prev, [area]: converted }));
                                }
                              }}
                              className="w-16 h-8 px-2 text-xs text-center border border-slate-300 rounded-md tabular-nums"
                            />
                            <div className="inline-flex rounded-md border border-slate-300 overflow-hidden">
                              {(['AD', 'A', 'B', 'C'] as NivelLogro[]).map((lvl) => (
                                <button
                                  key={lvl}
                                  type="button"
                                  onClick={() => {
                                    handleUpdateSingleArea(currentStudent, area, { nota: lvl });
                                    setAreaExampleTab((prev) => ({ ...prev, [area]: lvl }));
                                  }}
                                  className={`px-2.5 h-8 text-xs font-bold cursor-pointer ${
                                    entryNota === lvl
                                      ? 'bg-[#0369A1] text-white'
                                      : 'bg-white text-slate-600 hover:bg-sky-50'
                                  }`}
                                >
                                  {lvl}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          disabled={!hasLoadedNota}
                          value={entryDesc}
                          onChange={(e) =>
                            handleUpdateSingleArea(currentStudent, area, {
                              descripcion: e.target.value,
                            })
                          }
                          placeholder={
                            !hasLoadedNota
                              ? 'Primero selecciona un nivel (AD, A, B o C) o importa el consolidado SIAGIE para registrar la descripción...'
                              : area === 'Otras'
                              ? 'Área adicional (opcional): p. ej. Castellano como segunda lengua, y su logro'
                              : 'Descripción breve del logro...'
                          }
                          className="w-full p-2 text-xs bg-white border border-slate-300 rounded-md disabled:bg-slate-50 disabled:text-slate-500"
                        />

                        {examples.length > 0 && (
                          <div className="mt-2">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-[11px] font-medium text-slate-500">
                                Ejemplos para el nivel:
                              </span>
                              {(['AD', 'A', 'B', 'C'] as NivelLogro[]).map((lvl) => (
                                <button
                                  key={lvl}
                                  type="button"
                                  onClick={() =>
                                    setAreaExampleTab((prev) => ({ ...prev, [area]: lvl }))
                                  }
                                  className={`text-[11px] px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                                    activeExampleLevel === lvl
                                      ? 'bg-sky-100 text-[#0C4A6E]'
                                      : 'text-slate-400 hover:text-slate-700'
                                  }`}
                                >
                                  {lvl}
                                </button>
                              ))}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {examples.map((ex) => {
                                const selected = hasPhrase(entryDesc, ex);
                                return (
                                  <button
                                    key={ex}
                                    type="button"
                                    onClick={() =>
                                      handleUpdateSingleArea(currentStudent, area, {
                                        ...(hasLoadedNota ? {} : { nota: activeExampleLevel }),
                                        descripcion: togglePhraseInText(entryDesc, ex),
                                      })
                                    }
                                    className={`text-left text-[11px] leading-snug px-2 py-1 rounded-md border cursor-pointer ${
                                      selected
                                        ? 'bg-[#0369A1] border-[#0369A1] text-white'
                                        : 'bg-sky-50/50 border-sky-100 text-slate-700 hover:border-[#0284C7]'
                                    }`}
                                  >
                                    {ex}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </fieldset>
                    );
                  })}
                </div>

                {/* Nivel de comprensión lectora */}
                <div className="p-3.5 rounded-lg border border-sky-200 bg-sky-50/60">
                  <div className="text-xs font-bold text-[#0C4A6E] mb-1">
                    Nivel de comprensión lectora{' '}
                    <span className="font-normal text-slate-600">
                      (se agrega al área de Comunicación en la ficha descargada)
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 my-2">
                    {COMPRENSION_OPTIONS.map((opt: ComprensionLectoraOption) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, {
                            comprensionLectora: opt,
                            personalizado: true,
                          })
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          currentStudent.comprensionLectora === opt
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-sky-50'
                        }`}
                      >
                        {opt === 'Logrado'
                          ? 'Logrado (Nivel crítico)'
                          : opt === 'En proceso'
                          ? 'En proceso (Nivel inferencial)'
                          : 'En inicio (Nivel literal)'}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11.5px] text-slate-700 leading-relaxed">
                    {COMPRENSION_LECTORA_DESC[currentStudent.comprensionLectora]}
                  </p>
                  <p className="text-[10.5px] text-slate-500 mt-1">
                    Literal = obtiene información del texto · Inferencial = infiere e interpreta · Crítico = reflexiona y evalúa.
                  </p>
                </div>
              </fieldset>

              {/* V. ASISTENCIA Y PUNTUALIDAD */}
              <fieldset disabled={!canEditV_VI} className="space-y-4 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('V_VI', 'V. Asistencia y puntualidad', canEditV_VI)}

                {/* Regularidad */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Asiste a la escuela regularmente
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { asisteRegularmente: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.asisteRegularmente === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={currentStudent.asisteObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { asisteObs: e.target.value, personalizado: true })
                    }
                    placeholder="Describa brevemente"
                    className="w-full p-2 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.asistencia}
                    value={currentStudent.asisteObs}
                    onToggle={(p) =>
                      onUpdateStudent(currentStudent.id, {
                        asisteObs: togglePhraseInText(currentStudent.asisteObs, p),
                        personalizado: true,
                      })
                    }
                    collapsible
                    defaultOpen={false}
                    toggleLabel="Ver frases de asistencia (regular, rural, urbana)"
                  />
                </div>

                {/* Puntualidad */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Llega a la escuela puntualmente
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { llegaPuntualmente: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.llegaPuntualmente === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    value={currentStudent.puntualObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { puntualObs: e.target.value, personalizado: true })
                    }
                    placeholder="Describa brevemente"
                    className="w-full p-2 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.puntualidad}
                    value={currentStudent.puntualObs}
                    onToggle={(p) =>
                      onUpdateStudent(currentStudent.id, {
                        puntualObs: togglePhraseInText(currentStudent.puntualObs, p),
                        personalizado: true,
                      })
                    }
                    collapsible
                    defaultOpen={false}
                    toggleLabel="Ver frases de puntualidad (tardanzas, rural, urbana)"
                  />
                </div>

                {/* Justificación */}
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/40">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Cuando falta o llega tarde, justifica su tardanza o inasistencias
                  </div>
                  <div className="flex flex-wrap gap-2 mb-2">
                    {FRECUENCIAS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          onUpdateStudent(currentStudent.id, { justificaFaltas: f, personalizado: true })
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                          currentStudent.justificaFaltas === f
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={currentStudent.justificaObs}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, { justificaObs: e.target.value, personalizado: true })
                    }
                    placeholder="Describa brevemente"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-300 rounded-md"
                  />
                  <SimplePhraseChips
                    phrases={resolvedCatalog.justifica}
                    value={currentStudent.justificaObs}
                    onSelect={(p) =>
                      onUpdateStudent(currentStudent.id, { justificaObs: p, personalizado: true })
                    }
                  />
                </div>
              </fieldset>

              {/* VI. NOTA DE CONDUCTA */}
              <fieldset disabled={!canEditV_VI} className="space-y-3 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('V_VI', 'VI. Nota de conducta', canEditV_VI)}
                {(() => {
                  const band = evaluateConductaBand(
                    currentStudent.conductaPuntaje,
                    behaviorPolicy.escalaConfirmada
                  );
                  const missingRequiredDesc =
                    band.requiresQualitativeDescription &&
                    !currentStudent.conductaDescripcion?.trim();
                  return (
                    <>
                      <div className="flex flex-wrap items-center gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Nota obtenida (0 a 20)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={20}
                            value={currentStudent.conductaPuntaje}
                            onChange={(e) => {
                              const val = e.target.value;
                              const nextBand = evaluateConductaBand(
                                val,
                                behaviorPolicy.escalaConfirmada
                              );
                              onUpdateStudent(currentStudent.id, {
                                conductaPuntaje: val,
                                ...(nextBand.equivalencia
                                  ? { conductaNota: nextBand.equivalencia }
                                  : {}),
                                personalizado: true,
                              });
                            }}
                            className="w-24 h-9 px-3 text-sm font-semibold bg-white border border-slate-300 rounded-lg tabular-nums"
                          />
                        </div>
                        {band.condicion ? (
                          <div className="pt-5 text-xs font-medium text-slate-700">
                            Condición:{' '}
                            <span
                              className={
                                band.needsScaleTieBreak
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-[#0B2D4F] font-semibold'
                              }
                            >
                              {band.condicion}
                            </span>
                          </div>
                        ) : (
                          !String(currentStudent.conductaPuntaje ?? '').trim() && (
                            <div className="pt-5 text-xs font-medium text-slate-500">
                              Estado: <span className="font-semibold text-slate-700">Pendiente de Auxiliar</span>
                            </div>
                          )
                        )}
                      </div>
                      {(band.needsScaleTieBreak ||
                        (behaviorPolicy.estadoDesempate === 'PROVISIONAL_SIN_DESEMPATE_DIRECCION' &&
                          band.score !== null &&
                          band.score >= 11 &&
                          band.score < 12)) && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          <strong>Nota de auditoría (nota 11):</strong>{' '}
                          {behaviorPolicy.notaAuditoriaDesempate}
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Descripción{' '}
                          {band.requiresQualitativeDescription && (
                            <span className="text-red-700 font-semibold">
                              * (obligatoria para nota &lt; {behaviorPolicy.sustentoObligatorioSiMenorQue})
                            </span>
                          )}
                        </label>
                        <textarea
                          rows={3}
                          aria-required={band.requiresQualitativeDescription}
                          value={currentStudent.conductaDescripcion}
                          onChange={(e) =>
                            onUpdateStudent(currentStudent.id, {
                              conductaDescripcion: e.target.value,
                              personalizado: true,
                            })
                          }
                          className={`w-full p-2.5 text-sm bg-white border rounded-lg ${
                            missingRequiredDesc
                              ? 'border-red-500 ring-1 ring-red-200'
                              : 'border-slate-300'
                          }`}
                        />
                        {missingRequiredDesc && (
                          <p className="mt-1 text-xs font-medium text-red-700">
                            No se podrá guardar hasta registrar una descripción cualitativa basada en
                            hechos observables del bimestre.
                          </p>
                        )}
                        <PhraseChipsGrouped
                          groups={resolvedCatalog.conducta}
                          value={currentStudent.conductaDescripcion}
                          onToggle={(p) =>
                            onUpdateStudent(currentStudent.id, {
                              conductaDescripcion: togglePhraseInText(
                                currentStudent.conductaDescripcion,
                                p
                              ),
                              personalizado: true,
                            })
                          }
                        />
                      </div>
                    </>
                  );
                })()}
              </fieldset>

              {/* VII. BARRERAS Y APOYOS EDUCATIVOS */}
              <fieldset disabled={!canEditIV_VII_VIII} className="space-y-5 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('IV_VII_VIII', 'VII. Barreras y apoyos educativos', canEditIV_VII_VIII)}

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Barrera educativa que enfrenta el estudiante
                  </label>
                  <textarea
                    rows={3}
                    value={currentStudent.barreraEducativa}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        barreraEducativa: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.barreras}
                    value={currentStudent.barreraEducativa}
                    onToggle={(p) =>
                      onUpdateStudent(currentStudent.id, {
                        barreraEducativa: togglePhraseInText(currentStudent.barreraEducativa, p),
                        personalizado: true,
                      })
                    }
                    collapsible
                    defaultOpen={false}
                    toggleLabel="Ver catálogo completo de barreras (conectividad, rural, amazónica, urbana, accesibilidad...)"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                    Apoyo educativo que requiere el estudiante
                  </label>
                  <CompetencyAdder
                    label="Refuerzo por área y competencia (Currículo Nacional)"
                    areas={config.areasSeleccionadas}
                    onAdd={(line) =>
                      onUpdateStudent(currentStudent.id, {
                        apoyoRequerido: togglePhraseInText(currentStudent.apoyoRequerido, line),
                        personalizado: true,
                      })
                    }
                  />
                  <textarea
                    rows={3}
                    value={currentStudent.apoyoRequerido}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        apoyoRequerido: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                  <PhraseChipsGrouped
                    groups={resolvedCatalog.apoyos}
                    value={currentStudent.apoyoRequerido}
                    onToggle={(p) =>
                      onUpdateStudent(currentStudent.id, {
                        apoyoRequerido: togglePhraseInText(currentStudent.apoyoRequerido, p),
                        personalizado: true,
                      })
                    }
                    collapsible
                    defaultOpen={false}
                    toggleLabel="Ver catálogo completo de apoyos (pedagógicos, socioemocionales, familia, inclusión...)"
                  />
                </div>
              </fieldset>

              {/* VIII. RECOMENDACIONES PARA EL NUEVO GRADO */}
              <fieldset disabled={!canEditIV_VII_VIII} className="space-y-3 rounded-xl bg-white p-4 border border-[#94B8D3] shadow-sm">
                {renderBlockHeader('IV_VII_VIII', 'VIII. Recomendaciones para el nuevo grado', canEditIV_VII_VIII)}
                <CompetencyAdder
                  label="Recomendación por área y competencia (Currículo Nacional)"
                  areas={config.areasSeleccionadas}
                  onAdd={(line) =>
                    onUpdateStudent(currentStudent.id, {
                      recomendaciones: togglePhraseInText(currentStudent.recomendaciones, line),
                      personalizado: true,
                    })
                  }
                />
                <textarea
                  rows={3}
                  value={currentStudent.recomendaciones}
                  onChange={(e) =>
                    onUpdateStudent(currentStudent.id, {
                      recomendaciones: e.target.value,
                      personalizado: true,
                    })
                  }
                  className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                />
                <PhraseChipsGrouped
                  groups={resolvedCatalog.recomendaciones}
                  value={currentStudent.recomendaciones}
                  onToggle={(p) =>
                    onUpdateStudent(currentStudent.id, {
                      recomendaciones: togglePhraseInText(currentStudent.recomendaciones, p),
                      personalizado: true,
                    })
                  }
                  collapsible
                  defaultOpen={false}
                  toggleLabel="Ver frases de recomendaciones (general, aprendizaje, socioemocional, familia, inclusión...)"
                />
              </fieldset>
            </div>

            {/* Bottom individual action bar matching the model */}
            <div className="px-5 py-4 border-t border-[#1E4D7B] bg-[#082F49] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-sky-100">
                El Word y el ZIP siempre incluyen la ficha completa con todas las áreas.
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={downloadingSingle}
                  onClick={() => void handleDownloadCurrentWord()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/15 border border-white/40 text-white hover:bg-white/25 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Descargar esta ficha (Word)
                </button>
                {safeIndex < students.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => onSelectStudentIndex(safeIndex + 1)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C89211] hover:bg-[#B07E0E] text-[#082F49] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Siguiente estudiante
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onNext}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C89211] hover:bg-[#B07E0E] text-[#082F49] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Descargar todo / ZIP
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Mode 2: Quick classroom table view */}
      {viewMode === 'tabla' && (
        <section className="bg-[#0B2C4A] border border-[#1E4D7B] border-t-4 border-t-[#C89211] rounded-xl overflow-hidden shadow-md">
          <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700">
              {selectedAreaFilter === 'ALL' ? (
                <>
                  <strong>Nivel general (promedio real):</strong>{' '}
                  {studentsWithAnyLoadedNota} / {students.length} estudiantes con NL cargado.
                </>
              ) : (
                <>
                  <strong>Área activa: {selectedAreaFilter}</strong> ·{' '}
                  {areaGradedCounts[selectedAreaFilter] ?? 0} / {students.length} estudiantes con NL cargado.
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-medium text-slate-600">Área:</label>
              <select
                value={selectedAreaFilter}
                onChange={(e) => setSelectedAreaFilter(e.target.value)}
                className="h-8 px-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-800"
              >
                <option value="ALL">Todas las áreas ({config.areasSeleccionadas.length})</option>
                {config.areasSeleccionadas.map((a) => (
                  <option key={a} value={a}>
                    {a} ({areaGradedCounts[a] ?? 0}/{students.length} con NL)
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="overflow-x-auto bg-white">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#0B3B60] border-b border-[#0B3B60] text-xs font-bold text-white">
                  <th className="py-3 px-4 w-12">N.°</th>
                  <th className="py-3 px-4">Estudiante</th>
                  <th className="py-3 px-3 w-20 text-center">Avance</th>
                  <th className="py-3 px-3 w-40">
                    {selectedAreaFilter === 'ALL' ? 'Nivel general' : `NL · ${selectedAreaFilter}`}
                  </th>
                  <th className="py-3 px-3 w-32">Conducta</th>
                  <th className="py-3 px-3 w-40">Asistencia</th>
                  <th className="py-3 px-4 w-28 text-right">Editar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {students.map((s, idx) => {
                  const isSingleArea = selectedAreaFilter !== 'ALL';
                  const areaRawNota = isSingleArea ? s.areasLogros?.[selectedAreaFilter]?.nota : undefined;
                  const cellNota: NivelLogro | '' = isSingleArea
                    ? areaRawNota === 'AD' || areaRawNota === 'A' || areaRawNota === 'B' || areaRawNota === 'C'
                      ? areaRawNota
                      : ''
                    : getLoadedAverageNota(s);
                  const singleAreaEditable =
                    isSingleArea &&
                    canEditArea(session, rolesConfigured, selectedAreaFilter, locks, tutorValidado);
                  const comp = completionStats.map[idx];
                  const hasConducta = String(s.conductaPuntaje ?? '').trim() !== '';
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-xs text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{s.name}</td>
                      <td className="py-2.5 px-3 text-center text-xs font-semibold tabular-nums">
                        <span className={comp.isComplete ? 'text-emerald-700' : 'text-[#0369A1]'}>
                          {comp.percent}%
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={cellNota}
                          disabled={
                            isSingleArea
                              ? !singleAreaEditable
                              : !canEditIV_VII_VIII || session?.role === 'ROL_AREA'
                          }
                          onChange={(e) => {
                            const nextVal = e.target.value as NivelLogro | '';
                            if (!nextVal) return;
                            if (isSingleArea) {
                              handleUpdateSingleArea(s, selectedAreaFilter, { nota: nextVal });
                            } else {
                              handleSetAllAreasForStudent(s, nextVal);
                            }
                          }}
                          className={`h-8 px-2 text-xs font-semibold bg-white border border-slate-300 rounded-md disabled:opacity-50 ${
                            cellNota === '' ? 'text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          <option value="">Sin NL</option>
                          <option value="AD">AD</option>
                          <option value="A">A</option>
                          <option value="B">B</option>
                          <option value="C">C</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={20}
                            placeholder="Pend."
                            disabled={!canEditV_VI}
                            value={s.conductaPuntaje}
                            onChange={(e) => {
                              const nextBand = evaluateConductaBand(
                                e.target.value,
                                behaviorPolicy.escalaConfirmada
                              );
                              onUpdateStudent(s.id, {
                                conductaPuntaje: e.target.value,
                                ...(nextBand.equivalencia
                                  ? { conductaNota: nextBand.equivalencia }
                                  : {}),
                                personalizado: true,
                              });
                            }}
                            className="w-16 h-8 px-2 text-xs border border-slate-300 rounded-md tabular-nums disabled:opacity-50"
                          />
                          {!hasConducta && (
                            <span className="text-[10px] text-slate-500 whitespace-nowrap">
                              Aux.
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={s.asisteRegularmente}
                          disabled={!canEditV_VI}
                          onChange={(e) =>
                            onUpdateStudent(s.id, {
                              asisteRegularmente: e.target.value as FrecuenciaItem,
                              personalizado: true,
                            })
                          }
                          className="h-8 px-2 text-xs bg-white border border-slate-300 rounded-md disabled:opacity-50"
                        >
                          {FRECUENCIAS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStudentIndex(idx);
                            setViewMode('individual');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0369A1] hover:bg-sky-50 rounded-md cursor-pointer"
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          Abrir
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-4 border-t border-[#1E4D7B] bg-[#082F49] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/15 border border-white/40 text-white text-sm font-bold cursor-pointer hover:bg-white/25"
            >
              <ArrowLeft className="w-4 h-4" />
              Estudiantes
            </button>
            <button
              type="button"
              onClick={onNext}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C89211] hover:bg-[#B07E0E] text-[#082F49] text-sm font-bold cursor-pointer"
            >
              Continuar a Descargar
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Bulk apply confirmation modal */}
      {modalProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55"
        >
          <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-start justify-between gap-4 p-5 border-b border-slate-200">
              <div>
                <h3 id="bulk-modal-title" className="text-base font-bold text-[#0C4A6E]">
                  Aplicar perfil {NOTA_LABELS[modalProfile.nota]} a {students.length} estudiantes
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Reemplazará los valores base del aula. Luego podrás personalizar a cada estudiante con las frases sugeridas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalProfile(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Conducta (0–20)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={modalProfile.conductaPuntaje}
                    onChange={(e) => {
                      const nextBand = evaluateConductaBand(
                        e.target.value,
                        behaviorPolicy.escalaConfirmada
                      );
                      setModalProfile({
                        ...modalProfile,
                        conductaPuntaje: e.target.value,
                        ...(nextBand.equivalencia
                          ? { conductaNota: nextBand.equivalencia }
                          : {}),
                      });
                    }}
                    className="w-full h-9 px-3 border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Asistencia</label>
                  <select
                    value={modalProfile.asistencia}
                    onChange={(e) =>
                      setModalProfile({
                        ...modalProfile,
                        asistencia: e.target.value as FrecuenciaItem,
                      })
                    }
                    className="w-full h-9 px-2 border border-slate-300 rounded-md bg-white"
                  >
                    {FRECUENCIAS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Fortalezas</label>
                <textarea
                  rows={2}
                  value={modalProfile.fortalezas}
                  onChange={(e) => setModalProfile({ ...modalProfile, fortalezas: e.target.value })}
                  className="w-full p-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Recomendaciones</label>
                <textarea
                  rows={2}
                  value={modalProfile.recomendaciones}
                  onChange={(e) =>
                    setModalProfile({ ...modalProfile, recomendaciones: e.target.value })
                  }
                  className="w-full p-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setModalProfile(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmBulkApply}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0369A1] hover:bg-[#075985] rounded-lg cursor-pointer"
              >
                Aplicar a los {students.length} estudiantes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
