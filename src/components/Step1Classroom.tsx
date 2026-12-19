import React from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { ClassroomConfig, NivelEducativo, SedeColegio } from '../types';
import { AREAS_POR_NIVEL, GRADOS_POR_NIVEL, NIVELES, SEDES } from '../lib/templates';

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

  const handleNivelChange = (nivel: NivelEducativo) => {
    const newGrades = GRADOS_POR_NIVEL[nivel];
    const newAreas = AREAS_POR_NIVEL[nivel];
    onChange({
      ...config,
      nivel,
      grado: newGrades[0],
      areasSeleccionadas: newAreas.slice(0, Math.min(8, newAreas.length)),
    });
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

  const selectOnlyFirst = () => {
    onChange({ ...config, areasSeleccionadas: [availableAreas[0]] });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 md:p-8">
        <div className="mb-6">
          <h2 className="text-xl font-bold text-[#0F2957] tracking-tight">
            ¿De qué aula son las fichas?
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Estos datos se repiten en todas las fichas del lote. Los configuras una sola vez.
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
                        ? 'bg-[#0F2957] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {nivel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grid for Sede, Año, Sección, Tutor */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
            <div className="md:col-span-2">
              <label htmlFor="sede-select" className="block text-sm font-medium text-slate-800 mb-1.5">
                Local / Sede
              </label>
              <select
                id="sede-select"
                value={config.sede}
                onChange={(e) => onChange({ ...config, sede: e.target.value as SedeColegio })}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {SEDES.map((s) => (
                  <option key={s} value={s}>
                    {s}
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
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="seccion-input" className="block text-sm font-medium text-slate-800 mb-1.5">
                Sección
              </label>
              <input
                id="seccion-input"
                type="text"
                maxLength={8}
                placeholder="A, B, C..."
                value={config.seccion}
                onChange={(e) => onChange({ ...config, seccion: e.target.value.toUpperCase() })}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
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
                return (
                  <button
                    key={grado}
                    type="button"
                    onClick={() => onChange({ ...config, grado })}
                    className={`h-10 px-4 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#EFF6FF] border-blue-700 text-[#0F2957] font-semibold'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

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
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
        </div>
      </section>

      {/* Areas selection */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#0F2957] tracking-tight">
              Áreas curriculares a incluir (Sección IV)
            </h2>
            <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
              {config.areasSeleccionadas.length} de {availableAreas.length} áreas seleccionadas
            </p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={selectAllAreas}
              className="text-blue-700 hover:text-blue-900 font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap"
            >
              Soy tutor(a): marcar todas
            </button>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={selectOnlyFirst}
              className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer whitespace-nowrap"
            >
              Solo una área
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
                    ? 'bg-[#EFF6FF] border-blue-600 text-[#0F2957] font-medium'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                    checked
                      ? 'bg-blue-700 border-blue-700 text-white'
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
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2957] hover:bg-[#163A77] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Continuar a Estudiantes
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
