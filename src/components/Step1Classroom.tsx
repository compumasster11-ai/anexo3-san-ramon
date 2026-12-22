import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { ClassroomConfig, SedeColegio } from '../types';
import {
  AREAS_POR_NIVEL,
  GRADOS_POR_NIVEL,
  SEDES,
  SEDE_DISPLAY_LABELS,
  formatGradesShort,
  getAllSectionsForSede,
  getExpectedStudentCount,
  getRealSectionsFor,
} from '../lib/templates';

interface Step1ClassroomProps {
  config: ClassroomConfig;
  onChange: (next: ClassroomConfig) => void;
  onNext: () => void;
}

export const Step1Classroom: React.FC<Step1ClassroomProps> = ({
  config,
  onChange,
  onNext,
}) => {
  const availableGrades = GRADOS_POR_NIVEL.Secundaria;
  const availableAreas = AREAS_POR_NIVEL.Secundaria;
  const realSections = getRealSectionsFor(config.sede, config.grado);
  const allSedeSections = getAllSectionsForSede(config.sede);
  const expectedCount = getExpectedStudentCount(config.sede, config.grado, config.seccion);

  const sedeMeta: Record<SedeColegio, { title: string; subtitle: string }> = {
    'Sede Chontapaccha': {
      title: 'Chontapaccha · Mañana',
      subtitle: '53 secciones · 1,647 alumnos',
    },
    'Sede La Recoleta': {
      title: 'La Recoleta',
      subtitle: '22 secciones · 729 alumnos',
    },
    'Turno Tarde Chontapaccha': {
      title: 'Chontapaccha · Turno Tarde',
      subtitle: '5 secciones · 140 alumnos (solo 1.°)',
    },
  };

  const handleSedeChange = (sede: SedeColegio) => {
    let nextGrade = config.grado;
    let nextSections = getRealSectionsFor(sede, nextGrade);
    if (nextSections.length === 0) {
      nextGrade = '1.° de Secundaria';
      nextSections = getRealSectionsFor(sede, nextGrade);
    }
    const keepCurrent = nextSections.some((s) => s.seccion === config.seccion);
    onChange({
      ...config,
      nivel: 'Secundaria',
      sede,
      grado: nextGrade,
      seccion: keepCurrent ? config.seccion : nextSections[0]?.seccion || 'A',
    });
  };

  const handleGradoChange = (grado: string) => {
    const nextSections = getRealSectionsFor(config.sede, grado);
    const keepCurrent = nextSections.some((s) => s.seccion === config.seccion);
    onChange({
      ...config,
      nivel: 'Secundaria',
      grado,
      seccion: keepCurrent ? config.seccion : nextSections[0]?.seccion || config.seccion,
    });
  };

  const handleSectionSelect = (sec: string) => {
    const matchInCurrentGrade = realSections.some((s) => s.seccion === sec);
    if (matchInCurrentGrade) {
      onChange({ ...config, nivel: 'Secundaria', seccion: sec });
      return;
    }
    const sedeEntry = allSedeSections.find((item) => item.seccion === sec);
    if (sedeEntry) {
      onChange({ ...config, nivel: 'Secundaria', grado: sedeEntry.firstGrade, seccion: sec });
      return;
    }
    onChange({ ...config, nivel: 'Secundaria', seccion: sec });
  };

  const toggleArea = (area: string) => {
    const exists = config.areasSeleccionadas.includes(area);
    if (exists && config.areasSeleccionadas.length === 1) return;
    const nextAreas = exists
      ? config.areasSeleccionadas.filter((a) => a !== area)
      : [...config.areasSeleccionadas, area];
    onChange({ ...config, areasSeleccionadas: nextAreas });
  };

  const selectAllAreas = () => {
    onChange({ ...config, areasSeleccionadas: [...availableAreas] });
  };

  return (
    <div className="space-y-6">
      <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-6 md:p-8 shadow-sm">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-[#082F49] tracking-tight">
            ¿De qué aula son las fichas?
          </h2>
          <p className="text-sm text-slate-700 mt-1">
            Selecciona el local, grado y sección real de la I.E.E. &ldquo;San Ramón&rdquo; (población escolar 2026: 80 secciones · 2,516 estudiantes).
          </p>
        </div>

        <div className="space-y-6">
          {/* Local y turno (Secundaria) */}
          <div>
            <label className="block text-sm font-semibold text-[#0F172A] mb-2">
              Secundaria — Local y turno
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {SEDES.map((s) => {
                const active = config.sede === s;
                const info = sedeMeta[s];
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleSedeChange(s)}
                    className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0B3B60] border-[#0B3B60] text-white shadow-sm'
                        : 'bg-white border-slate-400 text-slate-900 hover:bg-[#EAF3FA] hover:border-[#0B3B60]'
                    }`}
                  >
                    <div className="text-sm font-bold leading-tight">{info.title}</div>
                    <div
                      className={`text-xs font-medium mt-0.5 tabular-nums ${
                        active ? 'text-sky-100' : 'text-slate-700'
                      }`}
                    >
                      {info.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Año y Sección */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="anio-input" className="block text-sm font-medium text-slate-800 mb-1.5">
                Año escolar
              </label>
              <input
                id="anio-input"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={config.anio}
                onChange={(e) => onChange({ ...config, anio: e.target.value.replace(/[^\d]/g, '') })}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-[#0284C7]"
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="seccion-input" className="block text-sm font-medium text-slate-800 mb-1.5">
                Sección
              </label>
              <select
                id="seccion-input"
                value={config.seccion}
                onChange={(e) => handleSectionSelect(e.target.value)}
                className="w-full h-10 px-3 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-[#0284C7]"
              >
                {allSedeSections.map((s) => {
                  const cur = realSections.find((r) => r.seccion === s.seccion);
                  return (
                    <option key={s.seccion} value={s.seccion}>
                      {cur
                        ? `Sección ${s.seccion} (${cur.count} alumnos)`
                        : `Sección ${s.seccion} (${formatGradesShort(s.grades)})`}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Grado selector */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-2">
              Grado que cursaron
            </label>
            <div className="flex flex-wrap gap-2">
              {availableGrades.map((grado) => {
                const active = config.grado === grado;
                const shortLabel = grado.replace(/ de Secundaria/, '');
                const hasSections = getRealSectionsFor(config.sede, grado).length > 0;
                return (
                  <button
                    key={grado}
                    type="button"
                    disabled={!hasSections}
                    onClick={() => handleGradoChange(grado)}
                    className={`h-10 px-4 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      !hasSections
                        ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                        : active
                        ? 'bg-[#E0F2FE] border-[#0284C7] text-[#0C4A6E] font-semibold cursor-pointer'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
            {config.sede === 'Turno Tarde Chontapaccha' && (
              <p className="text-xs text-slate-500 mt-1.5">
                El Turno Tarde en Chontapaccha cuenta con 1.° de Secundaria (secciones Q a U, 140 alumnos).
              </p>
            )}
          </div>

          {/* Real 2026 sections quick picker — clear separation + exact official grade table */}
          {allSedeSections.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label className="block text-sm font-medium text-slate-800">
                  Secciones en {config.grado} · {SEDE_DISPLAY_LABELS[config.sede]} ({realSections.length})
                </label>
                {expectedCount !== null && (
                  <span className="text-xs text-slate-600 tabular-nums">
                    Sección &ldquo;{config.seccion}&rdquo; ({config.grado}) ·{' '}
                    <strong className="text-[#0C4A6E]">{expectedCount} alumnos</strong> matriculados
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {realSections.map(({ seccion, count }) => {
                  const active = config.seccion.trim().toUpperCase() === seccion;
                  const meta = allSedeSections.find((s) => s.seccion === seccion);
                  return (
                    <button
                      key={seccion}
                      type="button"
                      onClick={() => handleSectionSelect(seccion)}
                      title={
                        meta
                          ? `Sección ${seccion}: ${formatGradesShort(meta.grades)}`
                          : `Sección ${seccion}`
                      }
                      className={`h-9 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#0B3B60] border-[#0B3B60] text-white shadow-sm'
                          : 'bg-white border-slate-400 text-slate-900 hover:bg-[#EAF3FA] hover:border-[#0B3B60]'
                      }`}
                    >
                      {seccion} · {count}
                    </button>
                  );
                })}
              </div>

              {allSedeSections.some((s) => !realSections.some((r) => r.seccion === s.seccion)) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-xs font-medium text-slate-700">
                    En otros grados de este local:
                  </span>
                  {allSedeSections
                    .filter((s) => !realSections.some((r) => r.seccion === s.seccion))
                    .map(({ seccion, grades }) => (
                      <button
                        key={seccion}
                        type="button"
                        onClick={() => handleSectionSelect(seccion)}
                        title={`Cambiar a ${seccion} (${formatGradesShort(grades)})`}
                        className="h-8 px-2.5 text-xs font-medium rounded-lg border border-dashed border-slate-400 bg-slate-50 text-slate-800 hover:bg-[#EAF3FA] hover:border-[#0B3B60] hover:text-[#0B3B60] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {seccion} ({formatGradesShort(grades)})
                      </button>
                    ))}
                </div>
              )}

              {/* Official reference table matching the exact school distribution */}
              <div className="rounded-lg border border-[#0B3B60]/30 bg-white overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-[#0B3B60] text-white border-b border-[#0B3B60]">
                      <th className="py-2 px-3 font-semibold">Local</th>
                      <th className="py-2 px-3 font-semibold">Sección</th>
                      <th className="py-2 px-3 font-semibold">Grados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-800">
                    {config.sede === 'Sede Chontapaccha' && (
                      <>
                        <tr>
                          <td className="py-1.5 px-3 font-medium text-slate-900" rowSpan={3}>
                            Chontapaccha
                          </td>
                          <td className="py-1.5 px-3">A a J</td>
                          <td className="py-1.5 px-3">1.° a 5.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">K</td>
                          <td className="py-1.5 px-3">1.° y 2.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">L</td>
                          <td className="py-1.5 px-3">solo 1.°</td>
                        </tr>
                      </>
                    )}
                    {config.sede === 'Sede La Recoleta' && (
                      <>
                        <tr>
                          <td className="py-1.5 px-3 font-medium text-slate-900" rowSpan={5}>
                            Recoleta
                          </td>
                          <td className="py-1.5 px-3">K</td>
                          <td className="py-1.5 px-3">3.°, 4.° y 5.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">L</td>
                          <td className="py-1.5 px-3">2.°, 3.°, 4.° y 5.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">M y N</td>
                          <td className="py-1.5 px-3">1.° a 5.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">O</td>
                          <td className="py-1.5 px-3">1.°, 2.° y 3.°</td>
                        </tr>
                        <tr>
                          <td className="py-1.5 px-3">P</td>
                          <td className="py-1.5 px-3">1.° y 2.°</td>
                        </tr>
                      </>
                    )}
                    {config.sede === 'Turno Tarde Chontapaccha' && (
                      <tr>
                        <td className="py-1.5 px-3 font-medium text-slate-900">Turno Tarde</td>
                        <td className="py-1.5 px-3">Q a U</td>
                        <td className="py-1.5 px-3">solo 1.°</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tutor */}
          <div className="max-w-lg">
            <label htmlFor="tutor-input" className="block text-sm font-medium text-slate-800 mb-1.5">
              Tutor(a) / Docente responsable
            </label>
            <input
              id="tutor-input"
              type="text"
              placeholder="Apellidos y nombres del tutor o docente"
              value={config.tutor}
              onChange={(e) => onChange({ ...config, tutor: e.target.value })}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0284C7]"
            />
          </div>
        </div>
      </section>

      {/* Areas selection */}
      <section className="plantilla-bg border border-[#94B8D3] border-t-4 border-t-[#0B3B60] rounded-xl p-6 md:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#082F49] tracking-tight">
              Áreas curriculares a incluir (Sección IV)
            </h2>
            <p className="text-sm text-slate-700 mt-0.5 tabular-nums">
              {config.areasSeleccionadas.length} de {availableAreas.length} áreas CNEB · al exportar se agrupan en las 8 filas oficiales del Anexo N.° 3
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button
              type="button"
              onClick={selectAllAreas}
              className="text-[#0B3B60] hover:text-[#082F49] font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap"
            >
              Marcar todas (11 áreas CNEB)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {availableAreas.map((area) => {
            const checked = config.areasSeleccionadas.includes(area);
            return (
              <button
                key={area}
                type="button"
                onClick={() => toggleArea(area)}
                aria-pressed={checked}
                className={`flex items-center gap-3 text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer ${
                  checked
                    ? 'bg-[#EAF3FA] border-[#0B3B60] text-[#082F49] font-semibold'
                    : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                    checked
                      ? 'bg-[#0B3B60] border-[#0B3B60] text-white'
                      : 'border-slate-400 bg-white'
                  }`}
                >
                  {checked && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span className="truncate">{area}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-7 pt-5 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B3B60] hover:bg-[#082F49] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
          >
            Continuar a Estudiantes
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
