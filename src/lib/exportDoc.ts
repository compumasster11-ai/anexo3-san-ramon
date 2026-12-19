import type { ClassroomConfig, FrecuenciaItem, StudentRecord } from '../types';
import { NOTA_LABELS } from './templates';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatLinesHtml(text: string): string {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return '&nbsp;';
  return lines.map((line) => `<div>${escapeHtml(line)}</div>`).join('');
}

function checkMark(selected: boolean): string {
  return selected ? '&#9745;' : '&#9744;';
}

function renderFreqCells(current: FrecuenciaItem): string {
  return `
    <td style="text-align:center;width:11%;">${checkMark(current === 'Siempre')} Siempre</td>
    <td style="text-align:center;width:14%;">${checkMark(current === 'Ocasionalmente')} Ocasionalmente</td>
    <td style="text-align:center;width:12%;">${checkMark(current === 'Casi Nunca')} Casi Nunca</td>
  `;
}

export function buildSingleFichaHtml(config: ClassroomConfig, student: StudentRecord): string {
  const tutor = config.tutor.trim() || '_______________________________';
  const areas = config.areasSeleccionadas;

  const areasRows = areas
    .map((area) => {
      const entry = student.areasLogros[area] || { nota: 'A' as const, descripcion: 'Alcanza los aprendizajes esperados del grado.' };
      return `
        <tr>
          <td style="width:28%;font-weight:bold;">${escapeHtml(area)}</td>
          <td style="width:18%;"><b>${escapeHtml(entry.nota)}</b> — ${escapeHtml(NOTA_LABELS[entry.nota].split(' - ')[1] || '')}</td>
          <td style="width:54%;">${formatLinesHtml(entry.descripcion)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="ficha-page">
      <div style="text-align:center;border-bottom:2px solid #0f2957;padding-bottom:5px;margin-bottom:7px;">
        <div style="font-size:8pt;color:#334155;font-weight:bold;">ANEXO N.° 3 &mdash; RM N.° 751-2026-MINEDU</div>
        <div style="font-size:11.5pt;font-weight:bold;color:#0f2957;margin-top:2px;">FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE</div>
        <div style="font-size:8.6pt;color:#1e293b;margin-top:2px;">
          I.E. Emblemática &ldquo;San Ramón&rdquo; &mdash; ${escapeHtml(config.sede)} (Cajamarca) | Año ${escapeHtml(config.anio)} | Sección &ldquo;${escapeHtml(config.seccion)}&rdquo;
        </div>
      </div>

      <p style="margin:0 0 6px;font-size:7.9pt;color:#334155;">
        La presente ficha consigna información relevante sobre la trayectoria escolar del estudiante para favorecer la continuidad de sus aprendizajes y acompañamiento socioemocional en el nuevo año lectivo.
      </p>

      <div class="ficha-sec">I. DATOS GENERALES</div>
      <table class="ficha-tbl">
        <tr>
          <td style="width:68%;"><b>NOMBRES Y APELLIDOS:</b> ${escapeHtml(student.name)}</td>
          <td style="width:32%;"><b>EDAD:</b> ${escapeHtml(student.edad || '______')} años</td>
        </tr>
        <tr>
          <td><b>GRADO CURSADO:</b> ${escapeHtml(config.grado)}, sección &ldquo;${escapeHtml(config.seccion)}&rdquo;</td>
          <td><b>NIVEL:</b> ${escapeHtml(config.nivel)}</td>
        </tr>
        <tr>
          <td><b>N.° DE HERMANOS Y LUGAR QUE OCUPA:</b> ${escapeHtml(student.hermanos || '________________')}</td>
          <td><b>CONTACTO DEL PPFF:</b> ${escapeHtml(student.contacto || '________________')}</td>
        </tr>
      </table>

      <div class="ficha-sec">II. ESTUDIANTE Y FAMILIA</div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:39%;text-align:left;">Ítem</th>
          <th colspan="3" style="text-align:center;">Alternativas</th>
          <th style="width:24%;text-align:left;">Observaciones</th>
        </tr>
        <tr>
          <td>El estudiante vive con</td>
          <td colspan="3">
            ${checkMark(student.viveCon === 'Madre y Padre')} Madre y Padre &nbsp;
            ${checkMark(student.viveCon === 'Madre')} Madre &nbsp;
            ${checkMark(student.viveCon === 'Padre')} Padre &nbsp;
            ${checkMark(student.viveCon === 'Otro familiar o cuidador')} Otro familiar/cuidador
          </td>
          <td>${escapeHtml(student.viveConObs)}</td>
        </tr>
        <tr>
          <td>La familia participa de las actividades del aula / escuela</td>
          ${renderFreqCells(student.participacionFamilia)}
          <td>${escapeHtml(student.participacionObs)}</td>
        </tr>
        <tr>
          <td>Existe comunicación fluida entre el docente y la familia</td>
          ${renderFreqCells(student.comunicacionFamilia)}
          <td>${escapeHtml(student.comunicacionObs)}</td>
        </tr>
        <tr>
          <td>La situación familiar ha afectado el desenvolvimiento escolar</td>
          <td colspan="3">
            ${checkMark(student.situacionAfecta === 'No ha sido afectado')} No ha sido afectado<br/>
            ${checkMark(student.situacionAfecta === 'Sí, en relación con su comportamiento')} Sí, en su comportamiento<br/>
            ${checkMark(student.situacionAfecta === 'Sí, en relación con sus aprendizajes')} Sí, en sus aprendizajes<br/>
            ${checkMark(student.situacionAfecta === 'Sí, en relación con sus aprendizajes y comportamiento')} Sí, en aprendizajes y comportamiento
          </td>
          <td>${escapeHtml(student.situacionAfectaObs)}</td>
        </tr>
        <tr>
          <td>La familia brinda apoyo específico en aprendizaje y comportamiento</td>
          ${renderFreqCells(student.apoyoFamilia)}
          <td>${escapeHtml(student.apoyoFamiliaObs)}</td>
        </tr>
      </table>

      <div class="ficha-sec">III. ESTUDIANTE</div>
      <table class="ficha-tbl">
        <tr>
          <td style="width:32%;font-weight:bold;">Fortalezas, cualidades o intereses destacados durante el año escolar</td>
          <td>${formatLinesHtml(student.fortalezas)}</td>
        </tr>
        <tr>
          <td style="font-weight:bold;">Debilidades, limitaciones o necesidades identificadas</td>
          <td>${formatLinesHtml(student.debilidades)}</td>
        </tr>
        <tr>
          <td style="font-weight:bold;">Relación con sus compañeros en aula, recreos y actividades</td>
          <td>${formatLinesHtml(student.relacionCompaneros)}</td>
        </tr>
      </table>

      <div class="ficha-sec">IV. ESTUDIANTE Y APRENDIZAJE (Comprensión lectora: ${escapeHtml(student.comprensionLectora)})</div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:28%;text-align:left;">Área Curricular</th>
          <th style="width:18%;text-align:left;">Calificación</th>
          <th style="width:54%;text-align:left;">Descripción de los logros obtenidos</th>
        </tr>
        ${areasRows}
      </table>

      <div class="ficha-sec">V. REPORTE DE ASISTENCIA Y PUNTUALIDAD</div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:39%;text-align:left;">Ítem</th>
          <th colspan="3" style="text-align:center;">Alternativas</th>
          <th style="width:24%;text-align:left;">Descríbalo brevemente</th>
        </tr>
        <tr>
          <td>El estudiante asiste a la escuela regularmente</td>
          ${renderFreqCells(student.asisteRegularmente)}
          <td>${escapeHtml(student.asisteObs)}</td>
        </tr>
        <tr>
          <td>El estudiante llega a la escuela puntualmente</td>
          ${renderFreqCells(student.llegaPuntualmente)}
          <td>${escapeHtml(student.puntualObs)}</td>
        </tr>
        <tr>
          <td>Cuando falta o llega tarde justifica su inasistencia</td>
          ${renderFreqCells(student.justificaFaltas)}
          <td>${escapeHtml(student.justificaObs)}</td>
        </tr>
      </table>

      <div class="ficha-sec">VI. NOTA DE CONDUCTA</div>
      <table class="ficha-tbl">
        <tr>
          <td style="width:26%;"><b>Nota obtenida:</b> ${escapeHtml(student.conductaNota)}${student.conductaPuntaje ? ` (${escapeHtml(student.conductaPuntaje)}/20)` : ''}</td>
          <td><b>Descripción:</b> ${escapeHtml(student.conductaDescripcion)}</td>
        </tr>
      </table>

      <div class="ficha-sec">VII. BARRERAS Y APOYOS EDUCATIVOS</div>
      <table class="ficha-tbl">
        <tr>
          <td style="width:32%;font-weight:bold;">Barrera educativa que enfrenta</td>
          <td>${formatLinesHtml(student.barreraEducativa)}</td>
        </tr>
        <tr>
          <td style="font-weight:bold;">Apoyo educativo que requiere</td>
          <td>${formatLinesHtml(student.apoyoRequerido)}</td>
        </tr>
      </table>

      <div class="ficha-sec">VIII. RECOMENDACIONES PARA EL NUEVO GRADO</div>
      <table class="ficha-tbl">
        <tr>
          <td>${formatLinesHtml(student.recomendaciones)}</td>
        </tr>
      </table>

      <div style="margin-top:26px;text-align:center;font-size:8.4pt;">
        _____________________________________________<br/>
        <b>Prof. ${escapeHtml(tutor)}</b><br/>
        Tutor(a) / Docente Responsable &mdash; ${escapeHtml(config.grado)} &ldquo;${escapeHtml(config.seccion)}&rdquo; | ${escapeHtml(config.sede)}
      </div>
    </div>
  `;
}

export function downloadWordDocument(
  config: ClassroomConfig,
  students: StudentRecord[],
  filenameSuffix?: string
): void {
  if (!students.length) return;
  const pages = students.map((s) => buildSingleFichaHtml(config, s)).join('\n');
  const html = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8" />
        <title>Anexo N.° 3 - I.E.E. San Ramón</title>
        <!--[if gte mso 9]><xml>
          <w:WordDocument>
            <w:View>Print</w:View>
            <w:Zoom>100</w:Zoom>
            <w:DoNotOptimizeForBrowser/>
          </w:WordDocument>
        </xml><![endif]-->
        <style>
          @page { size: A4 portrait; margin: 1cm 1.2cm; }
          body { font-family: Calibri, Arial, sans-serif; font-size: 8.6pt; color: #000000; line-height: 1.25; }
          .ficha-page { page-break-after: always; }
          .ficha-page:last-child { page-break-after: auto; }
          .ficha-sec { background: #e2e8f0; font-weight: bold; font-size: 8.5pt; padding: 3px 6px; border: 1px solid #000000; margin-top: 6px; }
          .ficha-tbl { width: 100%; border-collapse: collapse; margin-bottom: 3px; }
          .ficha-tbl th, .ficha-tbl td { border: 1px solid #000000; padding: 3px 5px; font-size: 8.2pt; vertical-align: top; }
          .ficha-tbl th { background: #f1f5f9; font-weight: bold; }
        </style>
      </head>
      <body>${pages}</body>
    </html>
  `;

  const cleanPart = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const filename = `Anexo_3_${cleanPart(config.sede)}_${cleanPart(config.grado)}_Sec_${cleanPart(config.seccion)}${filenameSuffix ? '_' + cleanPart(filenameSuffix) : ''}.doc`;
  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
