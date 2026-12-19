import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PenLine,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BulkProfilePayload,
  ClassroomConfig,
  ComprensionLectoraOption,
  FrecuenciaItem,
  NivelLogro,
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

interface Step3BulkAndEditProps {
  config: ClassroomConfig;
  students: StudentRecord[];
  selectedStudentIndex: number;
  onSelectStudentIndex: (idx: number) => void;
  onApplyBulk: (profile: BulkProfilePayload) => void;
  onUpdateStudent: (id: string, patch: Partial<StudentRecord>) => void;
  onBack: () => void;
  onNext: () => void;
}

const PRESET_CARDS: Array<{
  nota: NivelLogro;
  title: string;
  subtitle: string;
  tone: string;
}> = [
  {
    nota: 'AD',
    title: 'Todos con logro destacado',
    subtitle: 'Conducta AD (18) · Asistencia siempre',
    tone: 'text-[#0369A1] border-[#BAE6FD] hover:border-[#0284C7] bg-white',
  },
  {
    nota: 'A',
    title: 'Todos con logro esperado',
    subtitle: 'Conducta A (16) · Asistencia siempre',
    tone: 'text-emerald-800 border-emerald-200 hover:border-emerald-600 bg-white',
  },
  {
    nota: 'B',
    title: 'Todos en proceso',
    subtitle: 'Conducta A (14) · Acompañamiento focalizado',
    tone: 'text-amber-800 border-amber-200 hover:border-amber-600 bg-white',
  },
  {
    nota: 'C',
    title: 'Todos en inicio',
    subtitle: 'Conducta B (12) · Refuerzo escolar',
    tone: 'text-rose-800 border-rose-200 hover:border-rose-600 bg-white',
  },
];

export const Step3BulkAndEdit: React.FC<Step3BulkAndEditProps> = ({
  config,
  students,
  selectedStudentIndex,
  onSelectStudentIndex,
  onApplyBulk,
  onUpdateStudent,
  onBack,
  onNext,
}) => {
  const [viewMode, setViewMode] = useState<'tabla' | 'individual'>('tabla');
  const [modalProfile, setModalProfile] = useState<BulkProfilePayload | null>(null);
  const [bulkToast, setBulkToast] = useState<string | null>(null);

  // AI drafting state (for individual student)
  const [aiContext, setAiContext] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuccess, setAiSuccess] = useState<string | null>(null);

  const safeIndex = Math.min(Math.max(0, selectedStudentIndex), Math.max(0, students.length - 1));
  const currentStudent = students[safeIndex];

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
    const current = student.areasLogros[area] || {
      nota: 'A' as NivelLogro,
      descripcion: getAreaDefaultDescription(area, 'A'),
    };
    const nextNota = patch.nota ?? current.nota;
    const nextDesc =
      patch.descripcion !== undefined
        ? patch.descripcion
        : patch.nota && patch.nota !== current.nota
        ? getAreaDefaultDescription(area, patch.nota)
        : current.descripcion;
    onUpdateStudent(student.id, {
      areasLogros: {
        ...student.areasLogros,
        [area]: { nota: nextNota, descripcion: nextDesc },
      },
      personalizado: true,
    });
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
          notaGeneral: avgNota,
          conducta: currentStudent.conductaNota,
          areas: config.areasSeleccionadas,
          contexto: aiContext,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.draft) {
        throw new Error(data.error || 'No se pudo generar la redacción con IA.');
      }

      const d = data.draft;
      const nextAreasLogros = { ...currentStudent.areasLogros };
      if (Array.isArray(d.areasDescripciones)) {
        for (const item of d.areasDescripciones) {
          if (item && typeof item.area === 'string' && typeof item.descripcion === 'string') {
            const matchedArea = config.areasSeleccionadas.find(
              (a) => a.toLowerCase() === item.area.toLowerCase()
            );
            if (matchedArea) {
              nextAreasLogros[matchedArea] = {
                nota: nextAreasLogros[matchedArea]?.nota || avgNota,
                descripcion: item.descripcion,
              };
            }
          }
        }
      }

      onUpdateStudent(currentStudent.id, {
        fortalezas: d.fortalezas || currentStudent.fortalezas,
        debilidades: d.debilidades || currentStudent.debilidades,
        relacionCompaneros: d.relacionCompaneros || currentStudent.relacionCompaneros,
        conductaDescripcion: d.conductaDescripcion || currentStudent.conductaDescripcion,
        barreraEducativa: d.barreraEducativa || currentStudent.barreraEducativa,
        apoyoRequerido: d.apoyoRequerido || currentStudent.apoyoRequerido,
        recomendaciones: d.recomendaciones || currentStudent.recomendaciones,
        areasLogros: nextAreasLogros,
        personalizado: true,
      });
      setAiSuccess('Redacción personalizada aplicada a la ficha de este estudiante.');
      setAiContext('');
      window.setTimeout(() => setAiSuccess(null), 4000);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error al conectar con el servicio de IA.');
    } finally {
      setAiLoading(false);
    }
  };

  if (students.length === 0) {
    return (
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-8 text-center">
        <h2 className="text-lg font-bold text-[#0C4A6E]">Primero carga tu lista de estudiantes</h2>
        <p className="text-sm text-slate-600 mt-1">
          Regresa al Paso 2 para pegar la relación del salón desde Excel o SIAGIE.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0369A1] text-white text-sm font-semibold cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Ir al Paso 2
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* One-click Bulk Fill Profiles */}
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-5">
          <div>
            <h2 className="text-xl font-bold text-[#0C4A6E] tracking-tight">
              Llena todas las fichas de un solo clic
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Elige el nivel de logro que tiene la mayoría de tu aula. Podrás revisar el texto antes de aplicarlo y luego ajustar solo las excepciones.
            </p>
          </div>
          {bulkToast && (
            <span className="text-sm font-medium text-emerald-700 shrink-0">{bulkToast}</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {PRESET_CARDS.map((preset) => (
            <button
              key={preset.nota}
              type="button"
              onClick={() => openBulkModal(preset.nota)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${preset.tone}`}
            >
              <div className="font-display text-2xl font-bold tabular-nums">{preset.nota}</div>
              <div className="text-sm font-semibold text-slate-900 mt-1">{preset.title}</div>
              <div className="text-xs text-slate-600 mt-1">{preset.subtitle}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Switcher between Exceptions Table and Individual Ficha Editor */}
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-lg font-bold text-[#0C4A6E] tracking-tight tabular-nums">
              Editar excepciones ({students.length} estudiantes)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Cambia rápidamente en la tabla o abre la ficha individual para redactar detalles por área.
            </p>
          </div>
          <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setViewMode('tabla')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'tabla'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tabla rápida
            </button>
            <button
              type="button"
              onClick={() => setViewMode('individual')}
              className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'individual'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ficha individual
            </button>
          </div>
        </div>

        {viewMode === 'tabla' ? (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                  <th className="py-2.5 px-3 text-left font-semibold w-10">N.°</th>
                  <th className="py-2.5 px-3 text-left font-semibold min-w-[210px]">
                    Estudiante
                  </th>
                  <th className="py-2.5 px-2 text-left font-semibold w-28">Áreas</th>
                  <th className="py-2.5 px-2 text-left font-semibold w-28">Conducta</th>
                  <th className="py-2.5 px-2 text-left font-semibold w-36">Asistencia</th>
                  <th className="py-2.5 px-2 text-left font-semibold w-44">Barrera / Apoyo</th>
                  <th className="py-2.5 px-3 text-right font-semibold w-24">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s, idx) => {
                  const avg = getAverageNota(s, config.areasSeleccionadas);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono text-xs text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-slate-900 leading-tight">{s.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {s.edad ? `${s.edad} años` : 'Sin edad'}
                          {s.personalizado && (
                            <>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="text-[#0369A1] font-medium">Editado</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <select
                          aria-label={`Nivel general de ${s.name}`}
                          value={avg}
                          onChange={(e) =>
                            handleSetAllAreasForStudent(s, e.target.value as NivelLogro)
                          }
                          className="w-full h-8 px-2 text-xs font-medium bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0284C7]"
                        >
                          <option value="AD">AD (Destacado)</option>
                          <option value="A">A (Esperado)</option>
                          <option value="B">B (Proceso)</option>
                          <option value="C">C (Inicio)</option>
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1">
                          <select
                            aria-label={`Conducta de ${s.name}`}
                            value={s.conductaNota}
                            onChange={(e) =>
                              onUpdateStudent(s.id, {
                                conductaNota: e.target.value as NivelLogro,
                                personalizado: true,
                              })
                            }
                            className="w-14 h-8 px-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md"
                          >
                            <option value="AD">AD</option>
                            <option value="A">A</option>
                            <option value="B">B</option>
                            <option value="C">C</option>
                          </select>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            aria-label={`Puntaje numérico de conducta de ${s.name}`}
                            value={s.conductaPuntaje}
                            onChange={(e) =>
                              onUpdateStudent(s.id, {
                                conductaPuntaje: e.target.value.replace(/[^\d]/g, ''),
                                personalizado: true,
                              })
                            }
                            placeholder="16"
                            className="w-11 h-8 px-1.5 text-xs text-center tabular-nums bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <select
                          aria-label={`Asistencia de ${s.name}`}
                          value={s.asisteRegularmente}
                          onChange={(e) => {
                            const val = e.target.value as FrecuenciaItem;
                            onUpdateStudent(s.id, {
                              asisteRegularmente: val,
                              llegaPuntualmente: val,
                              justificaFaltas: val,
                              personalizado: true,
                            });
                          }}
                          className="w-full h-8 px-2 text-xs bg-white border border-slate-300 rounded-md"
                        >
                          {FRECUENCIAS.map((f) => (
                            <option key={f} value={f}>
                              {f}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={s.barreraEducativa}
                          onChange={(e) =>
                            onUpdateStudent(s.id, {
                              barreraEducativa: e.target.value,
                              personalizado: true,
                            })
                          }
                          className="w-full h-8 px-2 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStudentIndex(idx);
                            setViewMode('individual');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0369A1] hover:bg-blue-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <PenLine className="w-3.5 h-3.5" />
                          Editar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          currentStudent && (
            <div className="space-y-6">
              {/* Student selector bar */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pb-4 border-b border-slate-200">
                <button
                  type="button"
                  onClick={() => onSelectStudentIndex(Math.max(0, safeIndex - 1))}
                  disabled={safeIndex === 0}
                  aria-label="Estudiante anterior"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={safeIndex}
                  onChange={(e) => onSelectStudentIndex(Number(e.target.value))}
                  className="flex-1 h-9 px-3 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {students.map((s, idx) => (
                    <option key={s.id} value={idx}>
                      {idx + 1}. {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onSelectStudentIndex(Math.min(students.length - 1, safeIndex + 1))
                  }
                  disabled={safeIndex === students.length - 1}
                  aria-label="Siguiente estudiante"
                  className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer shrink-0"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* AI Assistant panel for individualized drafting */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
                <div className="flex flex-col md:flex-row md:items-end gap-3">
                  <div className="flex-1">
                    <label
                      htmlFor="ai-context-input"
                      className="block text-sm font-semibold text-[#0C4A6E] mb-1"
                    >
                      Redacción asistida por IA (opcional)
                    </label>
                    <input
                      id="ai-context-input"
                      type="text"
                      value={aiContext}
                      onChange={(e) => setAiContext(e.target.value)}
                      placeholder="Ej.: Muy participativo en arte, necesita reforzar lectura inferencial y puntualidad los lunes."
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0284C7]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAiDraft}
                    disabled={aiLoading}
                    className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#0369A1] hover:bg-[#075985] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {aiLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4" />
                    )}
                    {aiLoading ? 'Redactando...' : 'Redactar ficha'}
                  </button>
                </div>
                {aiError && <p className="text-xs text-red-700 mt-2 font-medium">{aiError}</p>}
                {aiSuccess && (
                  <p className="text-xs text-emerald-700 mt-2 font-medium">{aiSuccess}</p>
                )}
              </div>

              {/* Section I & VI & V compact grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Vive con (una o más)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(['Madre', 'Padre', 'Otro familiar o cuidador'] as ViveConSingle[]).map(
                      (option) => {
                        const selectedList = getViveConMulti(currentStudent);
                        const checked = selectedList.includes(option);
                        const shortLbl =
                          option === 'Otro familiar o cuidador' ? 'Otro familiar' : option;
                        return (
                          <button
                            key={option}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => {
                              const nextList = checked
                                ? selectedList.filter((item) => item !== option)
                                : [...selectedList, option];
                              const safeList: ViveConSingle[] =
                                nextList.length > 0 ? nextList : [option];
                              onUpdateStudent(currentStudent.id, {
                                viveConMulti: safeList,
                                viveCon: viveConFromMulti(safeList),
                                viveConObs: `Vive con: ${safeList.join(', ')}.`,
                                personalizado: true,
                              });
                            }}
                            className={`h-8 px-2.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                              checked
                                ? 'bg-[#0369A1] border-[#0369A1] text-white'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {shortLbl}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Situación familiar afecta
                  </label>
                  <select
                    value={currentStudent.situacionAfecta}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        situacionAfecta: e.target.value as SituacionAfectaOption,
                        personalizado: true,
                      })
                    }
                    className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="No ha sido afectado">No ha sido afectado</option>
                    <option value="Sí, en relación con su comportamiento">
                      Sí, en su comportamiento
                    </option>
                    <option value="Sí, en relación con sus aprendizajes">
                      Sí, en sus aprendizajes
                    </option>
                    <option value="Sí, en relación con sus aprendizajes y comportamiento">
                      Sí, en aprendizajes y comportamiento
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Comprensión lectora
                  </label>
                  <select
                    value={currentStudent.comprensionLectora}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        comprensionLectora: e.target.value as ComprensionLectoraOption,
                        personalizado: true,
                      })
                    }
                    className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {COMPRENSION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Textareas for Sections III, VII, VIII */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    III. Fortalezas, cualidades o intereses
                  </label>
                  <textarea
                    rows={4}
                    value={currentStudent.fortalezas}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        fortalezas: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    III. Debilidades, limitaciones o necesidades
                  </label>
                  <textarea
                    rows={4}
                    value={currentStudent.debilidades}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        debilidades: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    VII. Barrera educativa que enfrenta
                  </label>
                  <input
                    type="text"
                    value={currentStudent.barreraEducativa}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        barreraEducativa: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    VII. Apoyo educativo que requiere
                  </label>
                  <input
                    type="text"
                    value={currentStudent.apoyoRequerido}
                    onChange={(e) =>
                      onUpdateStudent(currentStudent.id, {
                        apoyoRequerido: e.target.value,
                        personalizado: true,
                      })
                    }
                    className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  VIII. Recomendaciones para el nuevo grado
                </label>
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
              </div>

              {/* Section IV per area */}
              <div>
                <h3 className="text-sm font-bold text-[#0C4A6E] mb-2.5">
                  IV. Logros por área curricular
                </h3>
                <div className="space-y-2.5">
                  {config.areasSeleccionadas.map((area) => {
                    const entry = currentStudent.areasLogros[area] || {
                      nota: 'A' as NivelLogro,
                      descripcion: getAreaDefaultDescription(area, 'A'),
                    };
                    return (
                      <div
                        key={area}
                        className="flex flex-col md:flex-row md:items-start gap-2.5 p-3 border border-slate-200 rounded-lg"
                      >
                        <div className="md:w-52 shrink-0">
                          <div className="text-sm font-semibold text-slate-900">{area}</div>
                          <select
                            value={entry.nota}
                            onChange={(e) =>
                              handleUpdateSingleArea(currentStudent, area, {
                                nota: e.target.value as NivelLogro,
                              })
                            }
                            className="mt-1.5 w-full h-8 px-2 text-xs font-medium bg-white border border-slate-300 rounded-md"
                          >
                            <option value="AD">AD - Logro destacado</option>
                            <option value="A">A - Logro esperado</option>
                            <option value="B">B - En proceso</option>
                            <option value="C">C - En inicio</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          value={entry.descripcion}
                          onChange={(e) =>
                            handleUpdateSingleArea(currentStudent, area, {
                              descripcion: e.target.value,
                            })
                          }
                          className="flex-1 p-2 text-sm bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )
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
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Revisar y descargar
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Bulk confirmation modal (mirrors video's clean preview before applying) */}
      {modalProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-start justify-between gap-4 p-5 border-b border-slate-200">
              <div>
                <h3 id="bulk-modal-title" className="text-lg font-bold text-[#0C4A6E]">
                  Llenar todas las fichas con {modalProfile.nota}
                </h3>
                <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
                  Se aplicará a los {students.length} estudiantes. Después podrás ajustar solo a quienes necesiten cambios.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalProfile(null)}
                aria-label="Cerrar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nota de conducta (0–20)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    value={modalProfile.conductaPuntaje}
                    onChange={(e) =>
                      setModalProfile({
                        ...modalProfile,
                        conductaPuntaje: e.target.value.replace(/[^\d]/g, ''),
                      })
                    }
                    className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asistencia y puntualidad
                  </label>
                  <select
                    value={modalProfile.asistencia}
                    onChange={(e) =>
                      setModalProfile({
                        ...modalProfile,
                        asistencia: e.target.value as FrecuenciaItem,
                      })
                    }
                    className="w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg"
                  >
                    {FRECUENCIAS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-slate-700 space-y-1.5">
                <div>
                  <span className="font-semibold text-slate-900">Calificación:</span>{' '}
                  {NOTA_LABELS[modalProfile.nota]} en las {config.areasSeleccionadas.length} áreas con descripción pedagógica diferenciada.
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Comprensión lectora:</span>{' '}
                  {modalProfile.comprensionLectora}.
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Familia:</span>{' '}
                  {modalProfile.viveCon} · Participación: {modalProfile.participacionFamilia}.
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Barrera:</span>{' '}
                  {modalProfile.barreraEducativa}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Fortalezas base (editable)
                </label>
                <textarea
                  rows={3}
                  value={modalProfile.fortalezas}
                  onChange={(e) =>
                    setModalProfile({ ...modalProfile, fortalezas: e.target.value })
                  }
                  className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recomendaciones base (editable)
                </label>
                <textarea
                  rows={2}
                  value={modalProfile.recomendaciones}
                  onChange={(e) =>
                    setModalProfile({ ...modalProfile, recomendaciones: e.target.value })
                  }
                  className="w-full p-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 p-4 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setModalProfile(null)}
                className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmBulkApply}
                className="px-5 py-2 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-sm font-semibold cursor-pointer"
              >
                Llenar con {modalProfile.nota}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
