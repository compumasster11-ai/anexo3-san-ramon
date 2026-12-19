import React from 'react';
import type { ClassroomConfig, FrecuenciaItem, StudentRecord } from '../types';
import { NOTA_LABELS } from '../lib/templates';

interface FichaPreviewProps {
  config: ClassroomConfig;
  student: StudentRecord;
  isPrint?: boolean;
}

function MultilineText({ text }: { text: string }) {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return <span className="text-slate-400">&nbsp;</span>;
  return (
    <div className="space-y-0.5">
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

function Mark({ checked }: { checked: boolean }) {
  return (
    <span className="inline-block font-mono text-[10px] leading-none mr-1 select-none">
      {checked ? '☑' : '☐'}
    </span>
  );
}

function FreqCells({ value }: { value: FrecuenciaItem }) {
  return (
    <>
      <td className="text-center px-1.5 py-1 text-[11px] whitespace-nowrap">
        <Mark checked={value === 'Siempre'} />
        Siempre
      </td>
      <td className="text-center px-1.5 py-1 text-[11px] whitespace-nowrap">
        <Mark checked={value === 'Ocasionalmente'} />
        Ocasionalmente
      </td>
      <td className="text-center px-1.5 py-1 text-[11px] whitespace-nowrap">
        <Mark checked={value === 'Casi Nunca'} />
        Casi Nunca
      </td>
    </>
  );
}

export const FichaPreview: React.FC<FichaPreviewProps> = ({
  config,
  student,
  isPrint = false,
}) => {
  const tutor = config.tutor.trim() || '_______________________________';
  const tblClass = isPrint ? 'print-ficha-tbl' : 'w-full border-collapse text-[11.5px] leading-snug';
  const secClass = isPrint
    ? 'print-ficha-sec font-bold text-[8.5pt] px-2 py-0.5 border border-black mt-2 mb-0.5'
    : 'bg-slate-100 border border-slate-800 border-b-0 font-semibold text-[11px] tracking-wide px-2.5 py-1 mt-3 text-[#0F2957]';

  return (
    <article
      className={
        isPrint
          ? 'print-ficha-page'
          : 'anexo-sheet rounded-lg p-6 md:p-8 max-w-[820px] mx-auto text-[11.5px] leading-snug'
      }
    >
      {/* Official Header */}
      <header className="text-center border-b-2 border-[#0F2957] pb-2 mb-2.5">
        <div className="text-[10.5px] font-semibold text-slate-600 tracking-wide">
          ANEXO N.° 3 — RM N.° 751-2026-MINEDU
        </div>
        <h3 className="text-[15px] font-bold text-[#0F2957] mt-0.5 leading-tight">
          FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE
        </h3>
        <div className="text-[11px] text-slate-700 mt-0.5 tabular-nums">
          I.E. Emblemática &ldquo;San Ramón&rdquo; — {config.sede} (Cajamarca) · Año {config.anio} · Sección &ldquo;{config.seccion}&rdquo;
        </div>
      </header>

      <p className="text-[10.5px] text-slate-600 mb-2">
        La presente ficha consigna información relevante sobre la trayectoria escolar del estudiante para acompañar su continuidad educativa y bienestar socioemocional en el nuevo periodo lectivo.
      </p>

      {/* I. Datos Generales */}
      <div className={secClass}>I. DATOS GENERALES</div>
      <table className={tblClass}>
        <tbody>
          <tr>
            <td className="px-2 py-1 w-[68%]">
              <span className="font-semibold">NOMBRES Y APELLIDOS:</span> {student.name}
            </td>
            <td className="px-2 py-1 w-[32%] tabular-nums">
              <span className="font-semibold">EDAD:</span> {student.edad || '______'} años
            </td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              <span className="font-semibold">GRADO CURSADO:</span> {config.grado}, sección &ldquo;{config.seccion}&rdquo;
            </td>
            <td className="px-2 py-1">
              <span className="font-semibold">NIVEL:</span> {config.nivel}
            </td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              <span className="font-semibold">N.° DE HERMANOS Y LUGAR QUE OCUPA:</span>{' '}
              {student.hermanos || '_________________'}
            </td>
            <td className="px-2 py-1 tabular-nums">
              <span className="font-semibold">CONTACTO PPFF:</span>{' '}
              {student.contacto || '_________________'}
            </td>
          </tr>
        </tbody>
      </table>

      {/* II. Estudiante y Familia */}
      <div className={secClass}>II. ESTUDIANTE Y FAMILIA</div>
      <table className={tblClass}>
        <thead>
          <tr className="bg-slate-50">
            <th className="text-left px-2 py-1 w-[36%]">Ítem</th>
            <th className="text-center px-2 py-1" colSpan={3}>
              Alternativas
            </th>
            <th className="text-left px-2 py-1 w-[25%]">Observaciones</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="px-2 py-1">El estudiante vive con</td>
            <td className="px-2 py-1" colSpan={3}>
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10.5px]">
                <span>
                  <Mark checked={student.viveCon === 'Madre y Padre'} />
                  Madre y Padre
                </span>
                <span>
                  <Mark checked={student.viveCon === 'Madre'} />
                  Madre
                </span>
                <span>
                  <Mark checked={student.viveCon === 'Padre'} />
                  Padre
                </span>
                <span>
                  <Mark checked={student.viveCon === 'Otro familiar o cuidador'} />
                  Otro familiar
                </span>
              </div>
            </td>
            <td className="px-2 py-1 text-[10.5px]">{student.viveConObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              La familia participa de las actividades del aula / escuela
            </td>
            <FreqCells value={student.participacionFamilia} />
            <td className="px-2 py-1 text-[10.5px]">{student.participacionObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              Existe comunicación fluida entre el docente y la familia
            </td>
            <FreqCells value={student.comunicacionFamilia} />
            <td className="px-2 py-1 text-[10.5px]">{student.comunicacionObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              La situación familiar ha afectado el desenvolvimiento escolar
            </td>
            <td className="px-2 py-1 text-[10.5px]" colSpan={3}>
              <div className="space-y-0.5">
                <div>
                  <Mark checked={student.situacionAfecta === 'No ha sido afectado'} />
                  No ha sido afectado
                </div>
                <div>
                  <Mark
                    checked={
                      student.situacionAfecta === 'Sí, en relación con su comportamiento'
                    }
                  />
                  Sí, en su comportamiento
                </div>
                <div>
                  <Mark
                    checked={student.situacionAfecta === 'Sí, en relación con sus aprendizajes'}
                  />
                  Sí, en sus aprendizajes
                </div>
                <div>
                  <Mark
                    checked={
                      student.situacionAfecta ===
                      'Sí, en relación con sus aprendizajes y comportamiento'
                    }
                  />
                  Sí, en aprendizajes y comportamiento
                </div>
              </div>
            </td>
            <td className="px-2 py-1 text-[10.5px]">{student.situacionAfectaObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">
              La familia brinda apoyo específico en aprendizaje y comportamiento
            </td>
            <FreqCells value={student.apoyoFamilia} />
            <td className="px-2 py-1 text-[10.5px]">{student.apoyoFamiliaObs}</td>
          </tr>
        </tbody>
      </table>

      {/* III. Estudiante */}
      <div className={secClass}>III. ESTUDIANTE</div>
      <table className={tblClass}>
        <tbody>
          <tr>
            <td className="px-2 py-1.5 w-[31%] font-semibold">
              Fortalezas, cualidades o intereses destacados durante el año escolar
            </td>
            <td className="px-2 py-1.5">
              <MultilineText text={student.fortalezas} />
            </td>
          </tr>
          <tr>
            <td className="px-2 py-1.5 font-semibold">
              Debilidades, limitaciones o necesidades identificadas
            </td>
            <td className="px-2 py-1.5">
              <MultilineText text={student.debilidades} />
            </td>
          </tr>
          <tr>
            <td className="px-2 py-1.5 font-semibold">
              Relación con sus compañeros en aula, recreos y actividades
            </td>
            <td className="px-2 py-1.5">
              <MultilineText text={student.relacionCompaneros} />
            </td>
          </tr>
        </tbody>
      </table>

      {/* IV. Estudiante y Aprendizaje */}
      <div className={secClass}>
        IV. ESTUDIANTE Y APRENDIZAJE — Comprensión lectora: {student.comprensionLectora}
      </div>
      <table className={tblClass}>
        <thead>
          <tr className="bg-slate-50">
            <th className="text-left px-2 py-1 w-[28%]">Área curricular</th>
            <th className="text-left px-2 py-1 w-[19%]">Calificación</th>
            <th className="text-left px-2 py-1 w-[53%]">Descripción de logros obtenidos</th>
          </tr>
        </thead>
        <tbody>
          {config.areasSeleccionadas.map((area) => {
            const entry = student.areasLogros[area] || {
              nota: 'A',
              descripcion: 'Alcanza los aprendizajes esperados del grado.',
            };
            return (
              <tr key={area}>
                <td className="px-2 py-1 font-semibold">{area}</td>
                <td className="px-2 py-1 tabular-nums">
                  <span className="font-bold">{entry.nota}</span> —{' '}
                  {NOTA_LABELS[entry.nota].split(' - ')[1]}
                </td>
                <td className="px-2 py-1">
                  <MultilineText text={entry.descripcion} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* V. Reporte de Asistencia y Puntualidad */}
      <div className={secClass}>V. REPORTE DE ASISTENCIA Y PUNTUALIDAD</div>
      <table className={tblClass}>
        <thead>
          <tr className="bg-slate-50">
            <th className="text-left px-2 py-1 w-[36%]">Ítem</th>
            <th className="text-center px-2 py-1" colSpan={3}>
              Alternativas
            </th>
            <th className="text-left px-2 py-1 w-[25%]">Descríbalo brevemente</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="px-2 py-1">El estudiante asiste regularmente</td>
            <FreqCells value={student.asisteRegularmente} />
            <td className="px-2 py-1 text-[10.5px]">{student.asisteObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">El estudiante llega puntualmente</td>
            <FreqCells value={student.llegaPuntualmente} />
            <td className="px-2 py-1 text-[10.5px]">{student.puntualObs}</td>
          </tr>
          <tr>
            <td className="px-2 py-1">Justifica faltas o tardanzas</td>
            <FreqCells value={student.justificaFaltas} />
            <td className="px-2 py-1 text-[10.5px]">{student.justificaObs}</td>
          </tr>
        </tbody>
      </table>

      {/* VI. Nota de Conducta */}
      <div className={secClass}>VI. NOTA DE CONDUCTA</div>
      <table className={tblClass}>
        <tbody>
          <tr>
            <td className="px-2 py-1.5 w-[27%] tabular-nums">
              <span className="font-semibold">Nota obtenida:</span> {student.conductaNota}
              {student.conductaPuntaje ? ` (${student.conductaPuntaje}/20)` : ''}
            </td>
            <td className="px-2 py-1.5">
              <span className="font-semibold">Descripción:</span> {student.conductaDescripcion}
            </td>
          </tr>
        </tbody>
      </table>

      {/* VII. Barreras y Apoyos Educativos */}
      <div className={secClass}>VII. BARRERAS Y APOYOS EDUCATIVOS</div>
      <table className={tblClass}>
        <tbody>
          <tr>
            <td className="px-2 py-1.5 w-[31%] font-semibold">
              Barrera educativa que enfrenta
            </td>
            <td className="px-2 py-1.5">
              <MultilineText text={student.barreraEducativa} />
            </td>
          </tr>
          <tr>
            <td className="px-2 py-1.5 font-semibold">Apoyo educativo que requiere</td>
            <td className="px-2 py-1.5">
              <MultilineText text={student.apoyoRequerido} />
            </td>
          </tr>
        </tbody>
      </table>

      {/* VIII. Recomendaciones */}
      <div className={secClass}>VIII. RECOMENDACIONES PARA EL NUEVO GRADO</div>
      <table className={tblClass}>
        <tbody>
          <tr>
            <td className="px-2 py-1.5">
              <MultilineText text={student.recomendaciones} />
            </td>
          </tr>
        </tbody>
      </table>

      {/* Signature */}
      <div className="mt-7 text-center text-[11px] text-slate-900">
        <div className="inline-block w-64 border-b border-slate-800 mb-1" />
        <div className="font-semibold">Prof. {tutor}</div>
        <div className="text-slate-600 text-[10.5px]">
          Tutor(a) / Docente Responsable — {config.grado} &ldquo;{config.seccion}&rdquo; · {config.sede}
        </div>
      </div>
    </article>
  );
};
