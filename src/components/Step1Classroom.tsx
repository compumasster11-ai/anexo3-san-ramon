import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { ClassroomConfig, NivelEducativo, SedeColegio } from '../types';
import {
  AREAS_OFICIALES_ANEXO_3,
  AREAS_POR_NIVEL,
  GRADOS_POR_NIVEL,
  NIVELES,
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
  const availableGrades = GRADOS_POR_NIVEL[config.nivel];
  const availableAreas = AREAS_POR_NIVEL[config.nivel];
  const realSections =
    config.nivel === 'Secundaria' ? getRealSectionsFor(config.sede, config.grado) : [];
  const allSedeSections =
    config.nivel === 'Secundaria' ? getAllSectionsForSede(config.sede) : [];
  const expectedCount =
    config.nivel === 'Secundaria'
      ? getExpectedStudentCount(config.sede, config.grado, config.seccion)
      : null;

  const handleNivelChange = (nivel: NivelEducativo) => {
    const newGrades = GRADOS_POR_NIVEL[nivel];
    const newGrade = newGrades[0];
    const newSections =
      nivel === 'Secundaria' ? getRealSectionsFor(config.sede, newGrade) : [];
    const newAreas =
      nivel === 'Secundaria'
        ? [...AREAS_OFICIALES_ANEXO_3]
        : AREAS_POR_NIVEL[nivel].slice(0, Math.min(8, AREAS_POR_NIVEL[nivel].length));
    onChange({
      ...config,
      nivel,
      grado: newGrade,
      seccion: newSections[0]?.seccion || 'A',
      areasSeleccionadas: newAreas,
    });
  };

  const handleSedeChange = (sede: SedeColegio) => {
    if (config.nivel === 'Secundaria') {
      let nextGrade = config.grado;
      let nextSections = getRealSectionsFor(sede, nextGrade);
      if (nextSections.length === 0) {
        nextGrade = '1.° de Secundaria';
        nextSections = getRealSectionsFor(sede, nextGrade);
      }
      const keepCurrent = nextSections.some((s) => s.seccion === config.seccion);
      onChange({
        ...config,
        sede,
        grado: nextGrade,
        seccion: keepCurrent ? config.seccion : nextSections[0]?.seccion || 'A',
      });
      return;
    }
    onChange({ ...config, sede });
  };

  const handleGradoChange = (grado: string) => {
    if (config.nivel === 'Secundaria') {
      const nextSections = getRealSectionsFor(config.sede, grado);
      const keepCurrent = nextSections.some((s) => s.seccion === config.seccion);
      onChange({
        ...config,
        grado,
        seccion: keepCurrent ? config.seccion : nextSections[0]?.seccion || config.seccion,
      });
      return;
    }
    onChange({ ...config, grado });
  };

  const handleSectionSelect = (sec: string) => {
    if (config.nivel === 'Secundaria') {
      const matchInCurrentGrade = realSections.some((s) => s.seccion === sec);
      if (matchInCurrentGrade) {
        onChange({ ...config, seccion: sec });
        return;
      }
      const sedeEntry = allSedeSections.find((item) => item.seccion === sec);
      if (sedeEntry) {
        onChange({ ...config, grado: sedeEntry.firstGrade, seccion: sec });
        return;
      }
    }
    onChange({ ...config, seccion: sec });
  };

  const toggleArea = (area: string) => {
    const exists = config.areasSeleccionadas.includes(area);
    if (exists && config.areasSeleccionadas.length === 1) return;
    const nextAreas = exists
      ? config.areasSeleccionadas.filter((a) => a !== area)
      : [...config.areasSeleccionadas, area];
    onChange({ ...config, areasSeleccionadas: nextAreas });
  };

  const selectOfficialAnexo3 = () => {
    onChange({ ...config, areasSeleccionadas: [...AREAS_OFICIALES_ANEXO_3] });
  };

  const selectAllAreas = () => {
    onChange({ ...config, areasSeleccionadas: [...availableAreas] });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-6 md:p-8">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-[#0C4A6E] tracking-tight">
            ¿De qué aula son las fichas?
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Selecciona el local, grado y sección real de la I.E.E. &ldquo;San Ramón&rdquo; (población escolar 2026: 80 secciones · 2,516 estudiantes).
          </p>
        </div>

        <div className="space-y-6">
          {/* Nivel segmented control */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-2">
              Nivel educativo
            </label>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
              {NIVELES.map((nivel) => {
                const active = config.nivel === nivel;
                return (
                  <button
                    key={nivel}
                    type="button"
                    onClick={() => handleNivelChange(nivel)}
                    className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0369A1] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {nivel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sede, Año, Sección */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
            <div className="md:col-span-2">
              <label htmlFor="sede-select" className="block text-sm font-medium text-slate-800 mb-1.5">
                Local / Sede
              </label>
              <select
                id="sede-select"
                value={config.sede}
                onChange={(e) => handleSedeChange(e.target.value as SedeColegio)}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-[#0284C7]"
              >
                {SEDES.map((s) => (
                  <option key={s} value={s}>
                    {SEDE_DISPLAY_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>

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

            <div>
              <label htmlFor="seccion-input" className="block text-sm font-medium text-slate-800 mb-1.5">
                Sección
              </label>
              {config.nivel === 'Secundaria' && allSedeSections.length > 0 ? (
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
              ) : (
                <input
                  id="seccion-input"
                  type="text"
                  maxLength={8}
                  placeholder="A, B, C..."
                  value={config.seccion}
                  onChange={(e) => onChange({ ...config, seccion: e.target.value.toUpperCase() })}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600/20 focus:border-[#0284C7]"
                />
              )}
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
                const shortLabel = grado.replace(/ de (Primaria|Secundaria)/, '');
                const hasSections =
                  config.nivel !== 'Secundaria' ||
                  getRealSectionsFor(config.sede, grado).length > 0;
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
            {config.sede === 'Turno Tarde Chontapaccha' && config.nivel === 'Secundaria' && (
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
                      className={`h-9 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#0369A1] border-[#0369A1] text-white'
                          : 'bg-white border-slate-300 text-slate-800 hover:bg-sky-50 hover:border-[#0284C7]'
                      }`}
                    >
                      {seccion} · {count}
                    </button>
                  );
                })}
              </div>

              {allSedeSections.some((s) => !realSections.some((r) => r.seccion === s.seccion)) && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-xs text-slate-500">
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
                        className="h-8 px-2.5 text-xs font-medium rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-600 hover:bg-sky-50 hover:border-[#0284C7] hover:text-[#0C4A6E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {seccion} ({formatGradesShort(grades)})
                      </button>
                    ))}
                </div>
              )}

              {/* Official reference table matching the exact school distribution */}
              <div className="rounded-lg border border-sky-200 bg-sky-50/50 overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-sky-100/70 text-[#0C4A6E] border-b border-sky-200">
                      <th className="py-1.5 px-3 font-semibold">Local</th>
                      <th className="py-1.5 px-3 font-semibold">Sección</th>
                      <th className="py-1.5 px-3 font-semibold">Grados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-100 text-slate-700">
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
      <section className="bg-white border border-[#BAE6FD] rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#0C4A6E] tracking-tight">
              Áreas curriculares a incluir (Sección IV)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
              {config.areasSeleccionadas.length} de {availableAreas.length} áreas seleccionadas
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {config.nivel !== 'Inicial' && (
              <>
                <button
                  type="button"
                  onClick={selectOfficialAnexo3}
                  className="text-[#0369A1] hover:text-[#0C4A6E] font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  Formato oficial PDF (8 áreas)
                </button>
                <span className="text-slate-300" aria-hidden="true">·</span>
              </>
            )}
            <button
              type="button"
              onClick={selectAllAreas}
              className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer whitespace-nowrap"
            >
              Marcar todas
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
                    ? 'bg-[#E0F2FE] border-[#0284C7] text-[#0C4A6E] font-medium'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                    checked
                      ? 'bg-[#0284C7] border-[#0284C7] text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {checked && <Check className="w-3 h-3 stroke-[3]" />}
                </span>
                <span className="truncate">{area}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-7 pt-5 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0369A1] hover:bg-[#075985] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Continuar a Estudiantes
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
