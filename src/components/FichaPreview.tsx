import React from 'react';
import type { ClassroomConfig, StudentRecord } from '../types';
import {
  NOTA_LABELS,
  formatTutorSignature,
  getSedeAndTurno,
  getViveConMulti,
} from '../lib/templates';
import { mapAreasToOfficialRows } from '../lib/phraseBank';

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
  if (!lines.length) return <span className="text-transparent select-none">&nbsp;</span>;
  return (
    <div className="space-y-0.5">
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </div>
  );
}

/**
 * Official 3-column MINEDU header box matching the uploaded PDF pages 29 & 30.
 */
function MineduHeader() {
  return (
    <table className="w-full border-collapse border border-[#0B3B60] mb-3 text-[9.5px] leading-tight">
      <tbody>
        <tr>
          <td className="border border-[#0B3B60] w-[28%] p-1.5 align-middle">
            <div className="flex items-stretch h-9">
              <div className="bg-[#dc2626] text-white flex items-center justify-center px-2 font-bold text-[11px] tracking-tight shrink-0">
                PERÚ
              </div>
              <div className="bg-[#475569] text-white flex items-center px-2 text-[9px] leading-tight flex-1">
                Ministerio
                <br />
                de Educación
              </div>
            </div>
          </td>
          <td className="border border-[#0B3B60] w-[53%] px-2 py-1.5 text-center align-middle">
            <div className="font-bold text-[9.5px] tracking-wide text-[#082F49]">NORMA TÉCNICA</div>
            <div className="text-[7.7px] leading-[1.2] mt-0.5 text-black">
              NORMA TÉCNICA QUE REGULA EL AÑO ESCOLAR 2027 EN LAS
              <br />
              INSTITUCIONES Y PROGRAMAS EDUCATIVOS PÚBLICOS Y PRIVADOS DE LA
              <br />
              EDUCACIÓN BÁSICA
            </div>
          </td>
          <td className="border border-[#0B3B60] w-[19%] px-2 py-1 text-center align-top">
            <div className="font-bold text-[9px] text-[#082F49]">Código</div>
            <div className="mt-2 text-[10px] text-black">-</div>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function AltCell({ label, selected }: { label: string; selected: boolean }) {
  return (
    <td className="border border-[#0B3B60] px-1.5 py-1.5 align-top w-[15.5%] text-[10px] leading-snug text-black">
      <div className="flex items-start justify-between gap-1">
        <span>{label}</span>
        {selected && (
          <span className="font-bold text-[11px] text-[#082F49] shrink-0" aria-label="Marcado">
            X
          </span>
        )}
      </div>
    </td>
  );
}

function FreqMarkCell({ selected }: { selected: boolean }) {
  return (
    <td className="border border-[#0B3B60] px-1.5 py-1.5 text-center align-middle w-[14.5%] font-bold text-[11px] text-[#082F49]">
      {selected ? 'X' : ''}
    </td>
  );
}

export const FichaPreview: React.FC<FichaPreviewProps> = ({
  config,
  student,
  isPrint = false,
}) => {
  const tutorSig = formatTutorSignature(config.tutor);
  const viveMulti = getViveConMulti(student);
  const sedeLabel = getSedeAndTurno(config.sede).displayLabel;
  const pageClass = isPrint
    ? 'print-ficha-page'
    : 'anexo-sheet rounded-lg p-7 md:p-10 max-w-[820px] mx-auto text-[10.8px] leading-[1.35]';

  const pageSeparator = isPrint ? '' : 'mt-6';
  const boxClass =
    'w-full border border-[#0B3B60] px-2.5 py-2 min-h-[54px] text-[10.5px] leading-snug text-black bg-white print-keep-together';

  if (isPrint) {
    return (
      <>
        {/* ================= PAGE 1 OF 2 ================= */}
        <article className={pageClass} lang="es-PE" spellCheck={false}>
        <MineduHeader />

        {/* Title matching official PDF + San Ramón crest */}
        <div className="flex items-center justify-center gap-3 mb-3 pb-2 border-b-2 border-[#C89211]">
          <img
            src="/assets/aistudio/INSIGNIA_db8811a1.png"
            alt="Insignia I.E.E. San Ramón"
            referrerPolicy="no-referrer"
            className="h-12 w-auto object-contain shrink-0"
          />
          <div className="text-center">
            <div className="font-bold text-[13px] tracking-wide text-[#082F49]">
              ANEXO N.° 3
            </div>
            <div className="font-bold text-[13px] tracking-wide text-[#082F49]">
              FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE
            </div>
            <div className="font-bold text-[11px] text-[#0B3B60]">
              I.E. Emblemática &ldquo;San Ramón&rdquo; — Cajamarca · AÑO {config.anio || '2026'}
            </div>
          </div>
        </div>

        <p className="text-[10.8px] text-black mb-3">
          La presente ficha consigna información sobre tu estudiante respecto de su trayectoria en el año anterior.
        </p>

        {/* I. DATOS GENERALES */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          I.&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;DATOS GENERALES
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10.5px]">
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec w-[43%] px-2 py-1">
                •&nbsp;&nbsp;NOMBRES Y APELLIDOS:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 font-bold text-black">
                {student.name}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;EDAD:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 tabular-nums text-black">
                {student.edad ? `${student.edad} años` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;GRADO CURSADO:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 text-black">
                {config.grado}, sección &ldquo;{config.seccion}&rdquo; — {sedeLabel}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;NÚMERO DE HERMANOS Y LUGAR QUE OCUPA:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 text-black">
                {student.hermanos || ''}
                {student.contacto ? ` · Contacto PPFF: ${student.contacto}` : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {/* II. ESTUDIANTE Y FAMILIA */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          II.&nbsp;&nbsp;&nbsp;&nbsp;ESTUDIANTE Y FAMILIA
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29.5%]">
                ÍTEMS
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold" colSpan={3}>
                Alternativas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[24%]">
                Observaciones
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                El estudiante vive con (marque una o más alternativas)
              </td>
              <AltCell label="Madre" selected={viveMulti.includes('Madre')} />
              <AltCell label="Padre" selected={viveMulti.includes('Padre')} />
              <AltCell
                label="Otro familiar o cuidador"
                selected={viveMulti.includes('Otro familiar o cuidador')}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.viveConObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La familia participa de las actividades del aula/ la escuela (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.participacionFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.participacionFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.participacionFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.participacionObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                Existe una comunicación fluida entre el docente y la familia (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.comunicacionFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.comunicacionFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.comunicacionFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.comunicacionObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La situación familiar ha afectado el desenvolvimiento del estudiante en la escuela (marque sólo una)
              </td>
              <AltCell
                label="Sí, en relación con sus aprendizajes y comportamiento"
                selected={
                  student.situacionAfecta ===
                    'Sí, en relación con sus aprendizajes y comportamiento' ||
                  student.situacionAfecta === 'Sí, en relación con sus aprendizajes'
                }
              />
              <AltCell
                label="Sí, en relación con su comportamiento"
                selected={
                  student.situacionAfecta === 'Sí, en relación con su comportamiento'
                }
              />
              <AltCell
                label="No ha sido afectado"
                selected={student.situacionAfecta === 'No ha sido afectado'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.situacionAfectaObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La familia brinda apoyo específico al estudiante en relación a su aprendizaje y su comportamiento (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.apoyoFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.apoyoFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.apoyoFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.apoyoFamiliaObs}
              </td>
            </tr>
          </tbody>
        </table>

        {/* III. ESTUDIANTE */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-2">
          III.&nbsp;&nbsp;&nbsp;ESTUDIANTE
        </h4>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Fortalezas, cualidades o intereses destacados durante el año escolar
          </div>
          <div className={boxClass}>
            <MultilineText text={student.fortalezas} />
          </div>
        </div>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Debilidades, limitaciones, o necesidades (emocionales, físicas u otras) identificadas en el estudiante
          </div>
          <div className={boxClass}>
            <MultilineText text={student.debilidades} />
          </div>
        </div>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Descripción de la relación del estudiante con sus compañeros en el aula, los recreos, y otras actividades.
          </div>
          <div className={boxClass}>
            <MultilineText text={student.relacionCompaneros} />
          </div>
        </div>

        <div className="text-right text-[9.5px] text-slate-800 mt-4">
          Página 1 de 2 · Anexo N.° 3 — I.E.E. &ldquo;San Ramón&rdquo;
        </div>
      </article>

      {/* ================= PAGE 2 OF 2 ================= */}
      <article className={`${pageClass} ${pageSeparator}`} lang="es-PE" spellCheck={false}>
        <MineduHeader />

        {/* IV. ESTUDIANTE Y APRENDIZAJE */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-0.5">
          IV.&nbsp;&nbsp;&nbsp;ESTUDIANTE Y APRENDIZAJE
        </h4>
        <div className="text-[10.3px] text-black mb-1">
          Avance del estudiante en sus aprendizajes (Comprensión lectora: <strong>{student.comprensionLectora}</strong>)
        </div>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29%]">
                Áreas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[71%]">
                Calificación y descripción de los logros obtenidos
              </th>
            </tr>
          </thead>
          <tbody>
            {mapAreasToOfficialRows(student, config.areasSeleccionadas).map((row) => (
              <tr key={row.label}>
                <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] print-ficha-sec px-2 py-1.5 font-bold align-top">
                  {row.label}
                </td>
                <td className="border border-[#0B3B60] px-2 py-1.5 align-top space-y-1 text-black">
                  {row.contentLines.length > 0 ? (
                    row.contentLines.map((line, idx) => (
                      <div key={idx}>
                        {line.prefix && <strong>{line.prefix}: </strong>}
                        {line.nota && (
                          <>
                            <span className="font-bold">{line.nota}</span>
                            {NOTA_LABELS[line.nota]
                              ? ` (${NOTA_LABELS[line.nota].split(' - ')[1]})`
                              : ''}
                            {' — '}
                          </>
                        )}
                        <span>{line.text}</span>
                      </div>
                    ))
                  ) : (
                    <span className="text-transparent select-none">&nbsp;</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* V. REPORTE DE ASISTENCIA Y PUNTUALIDAD */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          V.&nbsp;&nbsp;&nbsp;&nbsp;REPORTE DE ASISTENCIA Y PUNTUALIDAD
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29%]" rowSpan={2}>
                ÍTEMS
              </th>
              <th className="border border-[#0B3B60] px-2 py-0.5 text-center font-bold" colSpan={3}>
                Alternativas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[27.5%]" rowSpan={2}>
                Describa brevemente
              </th>
            </tr>
            <tr className="bg-[#E6F0F8] text-[#082F49] print-ficha-sec">
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Siempre
              </th>
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Ocasionalmente
              </th>
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Casi Nunca
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                El estudiante asiste a la escuela regularmente.
              </td>
              <FreqMarkCell selected={student.asisteRegularmente === 'Siempre'} />
              <FreqMarkCell selected={student.asisteRegularmente === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.asisteRegularmente === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.asisteObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                El estudiante llega a la escuela puntualmente.
              </td>
              <FreqMarkCell selected={student.llegaPuntualmente === 'Siempre'} />
              <FreqMarkCell selected={student.llegaPuntualmente === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.llegaPuntualmente === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.puntualObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                Cuando el estudiante falta o llega tarde justifica su tardanza o inasistencias.
              </td>
              <FreqMarkCell selected={student.justificaFaltas === 'Siempre'} />
              <FreqMarkCell selected={student.justificaFaltas === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.justificaFaltas === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.justificaObs}
              </td>
            </tr>
          </tbody>
        </table>

        {/* VI. NOTA DE CONDUCTA */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VI.&nbsp;&nbsp;&nbsp;NOTA DE CONDUCTA
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10.2px]">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[22%]">
                Nota obtenida
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[78%]">
                Descripción
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] print-ficha-sec px-2 py-2 text-center font-bold tabular-nums">
                {student.conductaNota}
                {student.conductaPuntaje ? ` (${student.conductaPuntaje}/20)` : ''}
              </td>
              <td className="border border-[#0B3B60] px-2 py-2 text-black">
                {student.conductaDescripcion}
              </td>
            </tr>
          </tbody>
        </table>

        {/* VII. BARRERAS Y APOYOS EDUCATIVOS */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VII.&nbsp;&nbsp;BARRERAS Y APOYOS EDUCATIVOS
        </h4>
        <div className="mb-2.5">
          <div className="text-[10.3px] font-semibold text-[#082F49] mb-0.5">
            Barrera educativa que enfrenta el estudiante (describir)
          </div>
          <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[46px] text-[10px] leading-snug text-black bg-white">
            <MultilineText text={student.barreraEducativa} />
          </div>
        </div>
        <div className="mb-4">
          <div className="text-[10.3px] font-semibold text-[#082F49] mb-0.5">
            Apoyo educativo que requiere el estudiante (describir)
          </div>
          <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[46px] text-[10px] leading-snug text-black bg-white">
            <MultilineText text={student.apoyoRequerido} />
          </div>
        </div>

        {/* VIII. RECOMENDACIONES PARA EL NUEVO GRADO */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VIII. RECOMENDACIONES PARA EL NUEVO GRADO
        </h4>
        <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[52px] text-[10px] leading-snug text-black bg-white mb-6">
          <MultilineText text={student.recomendaciones} />
        </div>

        {/* Quiet signature line */}
        <div className="mt-7 flex items-end justify-between text-[9.5px] text-slate-800 print-keep-together">
          <div className="text-center w-72">
            <div className="border-b border-[#0B3B60] mb-1" />
            <div className="font-semibold text-black">{tutorSig.displayLine}</div>
            <div>
              {config.grado} &ldquo;{config.seccion}&rdquo; · {sedeLabel}
            </div>
          </div>
          <div className="text-right text-slate-800">
            Página 2 de 2 · I.E.E. &ldquo;San Ramón&rdquo;
          </div>
        </div>
      </article>
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* ================= PAGE 1 OF 2 ================= */}
      <article className={pageClass} lang="es-PE" spellCheck={false}>
        <MineduHeader />

        {/* Title matching official PDF + San Ramón crest */}
        <div className="flex items-center justify-center gap-3 mb-3 pb-2 border-b-2 border-[#C89211]">
          <img
            src="/assets/aistudio/INSIGNIA_db8811a1.png"
            alt="Insignia I.E.E. San Ramón"
            referrerPolicy="no-referrer"
            className="h-12 w-auto object-contain shrink-0"
          />
          <div className="text-center">
            <div className="font-bold text-[13px] tracking-wide text-[#082F49]">
              ANEXO N.° 3
            </div>
            <div className="font-bold text-[13px] tracking-wide text-[#082F49]">
              FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE
            </div>
            <div className="font-bold text-[11px] text-[#0B3B60]">
              I.E. Emblemática &ldquo;San Ramón&rdquo; — Cajamarca · AÑO {config.anio || '2026'}
            </div>
          </div>
        </div>

        <p className="text-[10.8px] text-black mb-3">
          La presente ficha consigna información sobre tu estudiante respecto de su trayectoria en el año anterior.
        </p>

        {/* I. DATOS GENERALES */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          I.&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;DATOS GENERALES
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10.5px]">
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec w-[43%] px-2 py-1">
                •&nbsp;&nbsp;NOMBRES Y APELLIDOS:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 font-bold text-black">
                {student.name}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;EDAD:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 tabular-nums text-black">
                {student.edad ? `${student.edad} años` : ''}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;GRADO CURSADO:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 text-black">
                {config.grado}, sección &ldquo;{config.seccion}&rdquo; — {sedeLabel}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] font-semibold print-ficha-sec px-2 py-1">
                •&nbsp;&nbsp;NÚMERO DE HERMANOS Y LUGAR QUE OCUPA:
              </td>
              <td className="border border-[#0B3B60] px-2 py-1 text-black">
                {student.hermanos || ''}
                {student.contacto ? ` · Contacto PPFF: ${student.contacto}` : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {/* II. ESTUDIANTE Y FAMILIA */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          II.&nbsp;&nbsp;&nbsp;&nbsp;ESTUDIANTE Y FAMILIA
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29.5%]">
                ÍTEMS
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold" colSpan={3}>
                Alternativas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[24%]">
                Observaciones
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                El estudiante vive con (marque una o más alternativas)
              </td>
              <AltCell label="Madre" selected={viveMulti.includes('Madre')} />
              <AltCell label="Padre" selected={viveMulti.includes('Padre')} />
              <AltCell
                label="Otro familiar o cuidador"
                selected={viveMulti.includes('Otro familiar o cuidador')}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.viveConObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La familia participa de las actividades del aula/ la escuela (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.participacionFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.participacionFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.participacionFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.participacionObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                Existe una comunicación fluida entre el docente y la familia (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.comunicacionFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.comunicacionFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.comunicacionFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.comunicacionObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La situación familiar ha afectado el desenvolvimiento del estudiante en la escuela (marque sólo una)
              </td>
              <AltCell
                label="Sí, en relación con sus aprendizajes y comportamiento"
                selected={
                  student.situacionAfecta ===
                    'Sí, en relación con sus aprendizajes y comportamiento' ||
                  student.situacionAfecta === 'Sí, en relación con sus aprendizajes'
                }
              />
              <AltCell
                label="Sí, en relación con su comportamiento"
                selected={
                  student.situacionAfecta === 'Sí, en relación con su comportamiento'
                }
              />
              <AltCell
                label="No ha sido afectado"
                selected={student.situacionAfecta === 'No ha sido afectado'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.situacionAfectaObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-black">
                La familia brinda apoyo específico al estudiante en relación a su aprendizaje y su comportamiento (marque sólo una)
              </td>
              <AltCell label="Siempre" selected={student.apoyoFamilia === 'Siempre'} />
              <AltCell
                label="Ocasionalmente"
                selected={student.apoyoFamilia === 'Ocasionalmente'}
              />
              <AltCell
                label="Casi Nunca"
                selected={student.apoyoFamilia === 'Casi Nunca'}
              />
              <td className="border border-[#0B3B60] px-2 py-1.5 align-top text-[9.5px] text-black">
                {student.apoyoFamiliaObs}
              </td>
            </tr>
          </tbody>
        </table>

        {/* III. ESTUDIANTE */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-2">
          III.&nbsp;&nbsp;&nbsp;ESTUDIANTE
        </h4>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Fortalezas, cualidades o intereses destacados durante el año escolar
          </div>
          <div className={boxClass}>
            <MultilineText text={student.fortalezas} />
          </div>
        </div>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Debilidades, limitaciones, o necesidades (emocionales, físicas u otras) identificadas en el estudiante
          </div>
          <div className={boxClass}>
            <MultilineText text={student.debilidades} />
          </div>
        </div>

        <div className="mb-3">
          <div className="text-[10.5px] font-semibold text-[#082F49] mb-0.5">
            Descripción de la relación del estudiante con sus compañeros en el aula, los recreos, y otras actividades.
          </div>
          <div className={boxClass}>
            <MultilineText text={student.relacionCompaneros} />
          </div>
        </div>

        <div className="text-right text-[9.5px] text-slate-800 mt-4">
          Página 1 de 2 · Anexo N.° 3 — I.E.E. &ldquo;San Ramón&rdquo;
        </div>
      </article>

      {/* ================= PAGE 2 OF 2 ================= */}
      <article className={`${pageClass} ${pageSeparator}`} lang="es-PE" spellCheck={false}>
        <MineduHeader />

        {/* IV. ESTUDIANTE Y APRENDIZAJE */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-0.5">
          IV.&nbsp;&nbsp;&nbsp;ESTUDIANTE Y APRENDIZAJE
        </h4>
        <div className="text-[10.3px] text-black mb-1">
          Avance del estudiante en sus aprendizajes (Comprensión lectora: <strong>{student.comprensionLectora}</strong>)
        </div>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29%]">
                Áreas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[71%]">
                Calificación y descripción de los logros obtenidos
              </th>
            </tr>
          </thead>
          <tbody>
            {mapAreasToOfficialRows(student, config.areasSeleccionadas).map((row) => (
              <tr key={row.label}>
                <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] print-ficha-sec px-2 py-1.5 font-bold align-top">
                  {row.label}
                </td>
                <td className="border border-[#0B3B60] px-2 py-1.5 align-top space-y-1 text-black">
                  {row.contentLines.length > 0 ? (
                    row.contentLines.map((line, idx) => (
                      <div key={idx}>
                        {line.prefix && <strong>{line.prefix}: </strong>}
                        {line.nota && (
                          <>
                            <span className="font-bold">{line.nota}</span>
                            {NOTA_LABELS[line.nota]
                              ? ` (${NOTA_LABELS[line.nota].split(' - ')[1]})`
                              : ''}
                            {' — '}
                          </>
                        )}
                        <span>{line.text}</span>
                      </div>
                    ))
                  ) : (
                    <span className="text-transparent select-none">&nbsp;</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* V. REPORTE DE ASISTENCIA Y PUNTUALIDAD */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          V.&nbsp;&nbsp;&nbsp;&nbsp;REPORTE DE ASISTENCIA Y PUNTUALIDAD
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10px] leading-snug">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[29%]" rowSpan={2}>
                ÍTEMS
              </th>
              <th className="border border-[#0B3B60] px-2 py-0.5 text-center font-bold" colSpan={3}>
                Alternativas
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[27.5%]" rowSpan={2}>
                Describa brevemente
              </th>
            </tr>
            <tr className="bg-[#E6F0F8] text-[#082F49] print-ficha-sec">
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Siempre
              </th>
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Ocasionalmente
              </th>
              <th className="border border-[#0B3B60] px-1 py-0.5 text-center font-bold w-[14.5%]">
                Casi Nunca
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                El estudiante asiste a la escuela regularmente.
              </td>
              <FreqMarkCell selected={student.asisteRegularmente === 'Siempre'} />
              <FreqMarkCell selected={student.asisteRegularmente === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.asisteRegularmente === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.asisteObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                El estudiante llega a la escuela puntualmente.
              </td>
              <FreqMarkCell selected={student.llegaPuntualmente === 'Siempre'} />
              <FreqMarkCell selected={student.llegaPuntualmente === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.llegaPuntualmente === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.puntualObs}
              </td>
            </tr>
            <tr>
              <td className="border border-[#0B3B60] px-2 py-1.5 text-black">
                Cuando el estudiante falta o llega tarde justifica su tardanza o inasistencias.
              </td>
              <FreqMarkCell selected={student.justificaFaltas === 'Siempre'} />
              <FreqMarkCell selected={student.justificaFaltas === 'Ocasionalmente'} />
              <FreqMarkCell selected={student.justificaFaltas === 'Casi Nunca'} />
              <td className="border border-[#0B3B60] px-2 py-1.5 text-[9.5px] text-black">
                {student.justificaObs}
              </td>
            </tr>
          </tbody>
        </table>

        {/* VI. NOTA DE CONDUCTA */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VI.&nbsp;&nbsp;&nbsp;NOTA DE CONDUCTA
        </h4>
        <table className="w-full border-collapse border border-[#0B3B60] mb-4 text-[10.2px]">
          <thead>
            <tr className="bg-[#0B3B60] text-white print-ficha-hdr">
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[22%]">
                Nota obtenida
              </th>
              <th className="border border-[#0B3B60] px-2 py-1 text-center font-bold w-[78%]">
                Descripción
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#0B3B60] bg-[#E6F0F8] text-[#082F49] print-ficha-sec px-2 py-2 text-center font-bold tabular-nums">
                {student.conductaNota}
                {student.conductaPuntaje ? ` (${student.conductaPuntaje}/20)` : ''}
              </td>
              <td className="border border-[#0B3B60] px-2 py-2 text-black">
                {student.conductaDescripcion}
              </td>
            </tr>
          </tbody>
        </table>

        {/* VII. BARRERAS Y APOYOS EDUCATIVOS */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VII.&nbsp;&nbsp;BARRERAS Y APOYOS EDUCATIVOS
        </h4>
        <div className="mb-2.5">
          <div className="text-[10.3px] font-semibold text-[#082F49] mb-0.5">
            Barrera educativa que enfrenta el estudiante (describir)
          </div>
          <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[46px] text-[10px] leading-snug text-black bg-white">
            <MultilineText text={student.barreraEducativa} />
          </div>
        </div>
        <div className="mb-4">
          <div className="text-[10.3px] font-semibold text-[#082F49] mb-0.5">
            Apoyo educativo que requiere el estudiante (describir)
          </div>
          <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[46px] text-[10px] leading-snug text-black bg-white">
            <MultilineText text={student.apoyoRequerido} />
          </div>
        </div>

        {/* VIII. RECOMENDACIONES PARA EL NUEVO GRADO */}
        <h4 className="font-bold text-[11.5px] text-[#082F49] border-b border-[#C89211] pb-0.5 mb-1.5">
          VIII. RECOMENDACIONES PARA EL NUEVO GRADO
        </h4>
        <div className="w-full border border-[#0B3B60] px-2.5 py-2 min-h-[52px] text-[10px] leading-snug text-black bg-white mb-6">
          <MultilineText text={student.recomendaciones} />
        </div>

        {/* Quiet signature line */}
        <div className="mt-8 flex items-end justify-between text-[9.5px] text-slate-800 print-keep-together">
          <div className="text-center w-72">
            <div className="border-b border-[#0B3B60] mb-1" />
            <div className="font-semibold text-black">{tutorSig.displayLine}</div>
            <div>
              {config.grado} &ldquo;{config.seccion}&rdquo; · {sedeLabel}
            </div>
          </div>
          <div className="text-right text-slate-800">
            Página 2 de 2 · I.E.E. &ldquo;San Ramón&rdquo;
          </div>
        </div>
      </article>
    </div>
  );
};
