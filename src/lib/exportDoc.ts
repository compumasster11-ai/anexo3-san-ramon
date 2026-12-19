import type { ClassroomConfig, StudentRecord } from '../types';
import { NOTA_LABELS, SEDE_DISPLAY_LABELS, getViveConMulti } from './templates';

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

function mineduHeaderHtml(): string {
  return `
    <table class="minedu-hdr" cellspacing="0" cellpadding="0">
      <tr>
        <td style="width:28%;padding:4px;">
          <table cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td style="background:#dc2626;color:#ffffff;font-weight:bold;font-size:9pt;padding:6px 6px;border:none;text-align:center;width:38%;">PERÚ</td>
              <td style="background:#64748b;color:#ffffff;font-size:7.5pt;padding:4px 6px;border:none;line-height:1.15;">Ministerio<br/>de Educación</td>
            </tr>
          </table>
        </td>
        <td style="width:53%;text-align:center;padding:4px 6px;">
          <div style="font-weight:bold;font-size:8.5pt;">NORMA TÉCNICA</div>
          <div style="font-size:6.8pt;line-height:1.18;margin-top:2px;">
            NORMA TÉCNICA QUE REGULA EL AÑO ESCOLAR 2027 EN LAS<br/>
            INSTITUCIONES Y PROGRAMAS EDUCATIVOS PÚBLICOS Y PRIVADOS DE LA<br/>
            EDUCACIÓN BÁSICA
          </div>
        </td>
        <td style="width:19%;text-align:center;vertical-align:top;padding:4px;">
          <div style="font-weight:bold;font-size:8pt;">Código</div>
          <div style="margin-top:6px;font-size:9pt;">-</div>
        </td>
      </tr>
    </table>
  `;
}

function altCellHtml(label: string, selected: boolean): string {
  return `
    <td style="width:15.5%;vertical-align:top;padding:4px 5px;font-size:8.2pt;">
      ${escapeHtml(label)}${selected ? '&nbsp;&nbsp;<b style="font-size:9.5pt;">X</b>' : ''}
    </td>
  `;
}

function freqCellHtml(selected: boolean): string {
  return `<td style="width:14.5%;text-align:center;vertical-align:middle;font-weight:bold;font-size:9.5pt;">${selected ? 'X' : '&nbsp;'}</td>`;
}

export function buildSingleFichaHtml(config: ClassroomConfig, student: StudentRecord): string {
  const tutor = config.tutor.trim() || '_______________________________';
  const sedeLabel = SEDE_DISPLAY_LABELS[config.sede] || config.sede;
  const viveMulti = getViveConMulti(student);

  const areasRows = config.areasSeleccionadas
    .map((area) => {
      const entry = student.areasLogros[area] || {
        nota: 'A' as const,
        descripcion: 'Alcanza los aprendizajes esperados del grado.',
      };
      const notaDesc = NOTA_LABELS[entry.nota]?.split(' - ')[1] || '';
      return `
        <tr>
          <td style="width:29%;font-weight:bold;">${escapeHtml(area)}</td>
          <td style="width:71%;">
            <b>${escapeHtml(entry.nota)}</b>${notaDesc ? ` (${escapeHtml(notaDesc)})` : ''} &mdash; ${escapeHtml(entry.descripcion)}
          </td>
        </tr>
      `;
    })
    .join('');

  return `
    <!-- PÁGINA 1 DE 2 -->
    <div class="ficha-page">
      ${mineduHeaderHtml()}

      <table cellspacing="0" cellpadding="0" style="width:100%;border:none;margin:6px 0 8px;">
        <tr>
          <td style="border:none;width:16%;text-align:right;vertical-align:middle;padding-right:8px;">
            <img src="${escapeHtml((typeof window !== 'undefined' ? window.location.origin : '') + '/assets/aistudio/INSIGNIA_db8811a1.png')}" width="44" height="54" alt="Insignia San Ramón" />
          </td>
          <td style="border:none;width:68%;text-align:center;vertical-align:middle;">
            <div style="font-size:11pt;font-weight:bold;">ANEXO N° 3</div>
            <div style="font-size:11pt;font-weight:bold;">FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE</div>
            <div style="font-size:9.2pt;font-weight:bold;color:#0c4a6e;">I.E. Emblemática &ldquo;San Ramón&rdquo; &mdash; Cajamarca &middot; AÑO ${escapeHtml(config.anio || '2026')}</div>
          </td>
          <td style="border:none;width:16%;">&nbsp;</td>
        </tr>
      </table>

      <p style="margin:0 0 10px;font-size:8.8pt;">
        La presente ficha consigna información sobre tu estudiante respecto de su trayectoria en el año anterior.
      </p>

      <div class="sec-hdr">I.&nbsp;&nbsp;&nbsp;&nbsp;DATOS GENERALES</div>
      <table class="ficha-tbl">
        <tr>
          <td style="width:43%;background:#f1f5f9;">&bull;&nbsp;&nbsp;NOMBRES Y APELLIDOS:</td>
          <td style="width:57%;"><b>${escapeHtml(student.name)}</b></td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;">&bull;&nbsp;&nbsp;EDAD:</td>
          <td>${escapeHtml(student.edad ? `${student.edad} años` : '')}</td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;">&bull;&nbsp;&nbsp;GRADO CURSADO:</td>
          <td>${escapeHtml(config.grado)}, sección &ldquo;${escapeHtml(config.seccion)}&rdquo; &mdash; ${escapeHtml(sedeLabel)}</td>
        </tr>
        <tr>
          <td style="background:#f1f5f9;">&bull;&nbsp;&nbsp;NÚMERO DE HERMANOS Y LUGAR QUE OCUPA:</td>
          <td>${escapeHtml(student.hermanos || '')}${student.contacto ? ` &middot; Contacto PPFF: ${escapeHtml(student.contacto)}` : ''}</td>
        </tr>
      </table>

      <div class="sec-hdr">II.&nbsp;&nbsp;&nbsp;ESTUDIANTE Y FAMILIA</div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:29.5%;text-align:center;">ÍTEMS</th>
          <th colspan="3" style="text-align:center;">Alternativas</th>
          <th style="width:24%;text-align:center;">Observaciones</th>
        </tr>
        <tr>
          <td>El estudiante vive con (marque una o más alternativas)</td>
          ${altCellHtml('Madre', viveMulti.includes('Madre'))}
          ${altCellHtml('Padre', viveMulti.includes('Padre'))}
          ${altCellHtml('Otro familiar o cuidador', viveMulti.includes('Otro familiar o cuidador'))}
          <td style="font-size:8pt;">${escapeHtml(student.viveConObs)}</td>
        </tr>
        <tr>
          <td>La familia participa de las actividades del aula/ la escuela (marque sólo una)</td>
          ${altCellHtml('Siempre', student.participacionFamilia === 'Siempre')}
          ${altCellHtml('Ocasionalmente', student.participacionFamilia === 'Ocasionalmente')}
          ${altCellHtml('Casi Nunca', student.participacionFamilia === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.participacionObs)}</td>
        </tr>
        <tr>
          <td>Existe una comunicación fluida entre el docente y la familia (marque sólo una)</td>
          ${altCellHtml('Siempre', student.comunicacionFamilia === 'Siempre')}
          ${altCellHtml('Ocasionalmente', student.comunicacionFamilia === 'Ocasionalmente')}
          ${altCellHtml('Casi Nunca', student.comunicacionFamilia === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.comunicacionObs)}</td>
        </tr>
        <tr>
          <td>La situación familiar ha afectado el desenvolvimiento del estudiante en la escuela (marque sólo una)</td>
          ${altCellHtml(
            'Sí, en relación con sus aprendizajes y comportamiento',
            student.situacionAfecta === 'Sí, en relación con sus aprendizajes y comportamiento' ||
              student.situacionAfecta === 'Sí, en relación con sus aprendizajes'
          )}
          ${altCellHtml(
            'Sí, en relación con su comportamiento',
            student.situacionAfecta === 'Sí, en relación con su comportamiento'
          )}
          ${altCellHtml('No ha sido afectado', student.situacionAfecta === 'No ha sido afectado')}
          <td style="font-size:8pt;">${escapeHtml(student.situacionAfectaObs)}</td>
        </tr>
        <tr>
          <td>La familia brinda apoyo específico al estudiante en relación a su aprendizaje y su comportamiento (marque sólo una)</td>
          ${altCellHtml('Siempre', student.apoyoFamilia === 'Siempre')}
          ${altCellHtml('Ocasionalmente', student.apoyoFamilia === 'Ocasionalmente')}
          ${altCellHtml('Casi Nunca', student.apoyoFamilia === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.apoyoFamiliaObs)}</td>
        </tr>
      </table>

      <div class="sec-hdr">III.&nbsp;&nbsp;ESTUDIANTE</div>
      <div class="lbl-box">Fortalezas, cualidades o intereses destacados durante el año escolar</div>
      <div class="txt-box">${formatLinesHtml(student.fortalezas)}</div>

      <div class="lbl-box">Debilidades, limitaciones, o necesidades (emocionales, físicas u otras) identificadas en el estudiante</div>
      <div class="txt-box">${formatLinesHtml(student.debilidades)}</div>

      <div class="lbl-box">Descripción de la relación del estudiante con sus compañeros en el aula, los recreos, y otras actividades.</div>
      <div class="txt-box">${formatLinesHtml(student.relacionCompaneros)}</div>

      <div style="text-align:right;font-size:7.8pt;color:#475569;margin-top:10px;">
        Página 1 de 2 &middot; Anexo N.° 3 &mdash; I.E.E. &ldquo;San Ramón&rdquo;
      </div>
    </div>

    <!-- PÁGINA 2 DE 2 -->
    <div class="ficha-page">
      ${mineduHeaderHtml()}

      <div class="sec-hdr">IV.&nbsp;&nbsp;ESTUDIANTE Y APRENDIZAJE</div>
      <div style="font-size:8.4pt;margin:0 0 3px;">
        Avance del estudiante en sus aprendizajes (Comprensión lectora: <b>${escapeHtml(student.comprensionLectora)}</b>)
      </div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:29%;text-align:center;">Áreas</th>
          <th style="width:71%;text-align:center;">Calificación y descripción de los logros obtenidos</th>
        </tr>
        ${areasRows}
      </table>

      <div class="sec-hdr">V.&nbsp;&nbsp;&nbsp;REPORTE DE ASISTENCIA Y PUNTUALIDAD</div>
      <table class="ficha-tbl">
        <tr>
          <th rowspan="2" style="width:29%;text-align:center;">ÍTEMS</th>
          <th colspan="3" style="text-align:center;">Alternativas</th>
          <th rowspan="2" style="width:27.5%;text-align:center;">Describa brevemente</th>
        </tr>
        <tr>
          <th style="width:14.5%;text-align:center;">Siempre</th>
          <th style="width:14.5%;text-align:center;">Ocasionalmente</th>
          <th style="width:14.5%;text-align:center;">Casi Nunca</th>
        </tr>
        <tr>
          <td>El estudiante asiste a la escuela regularmente.</td>
          ${freqCellHtml(student.asisteRegularmente === 'Siempre')}
          ${freqCellHtml(student.asisteRegularmente === 'Ocasionalmente')}
          ${freqCellHtml(student.asisteRegularmente === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.asisteObs)}</td>
        </tr>
        <tr>
          <td>El estudiante llega a la escuela puntualmente.</td>
          ${freqCellHtml(student.llegaPuntualmente === 'Siempre')}
          ${freqCellHtml(student.llegaPuntualmente === 'Ocasionalmente')}
          ${freqCellHtml(student.llegaPuntualmente === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.puntualObs)}</td>
        </tr>
        <tr>
          <td>Cuando el estudiante falta o llega tarde justifica su tardanza o inasistencias.</td>
          ${freqCellHtml(student.justificaFaltas === 'Siempre')}
          ${freqCellHtml(student.justificaFaltas === 'Ocasionalmente')}
          ${freqCellHtml(student.justificaFaltas === 'Casi Nunca')}
          <td style="font-size:8pt;">${escapeHtml(student.justificaObs)}</td>
        </tr>
      </table>

      <div class="sec-hdr">VI.&nbsp;&nbsp;NOTA DE CONDUCTA</div>
      <table class="ficha-tbl">
        <tr>
          <th style="width:22%;text-align:center;">Nota obtenida</th>
          <th style="width:78%;text-align:center;">Descripción</th>
        </tr>
        <tr>
          <td style="text-align:center;font-weight:bold;padding:6px;">
            ${escapeHtml(student.conductaNota)}${student.conductaPuntaje ? ` (${escapeHtml(student.conductaPuntaje)}/20)` : ''}
          </td>
          <td style="padding:6px;">${escapeHtml(student.conductaDescripcion)}</td>
        </tr>
      </table>

      <div class="sec-hdr">VII.&nbsp;BARRERAS Y APOYOS EDUCATIVOS</div>
      <div class="lbl-box">Barrera educativa que enfrenta el estudiante (describir)</div>
      <div class="txt-box">${formatLinesHtml(student.barreraEducativa)}</div>

      <div class="lbl-box">Apoyo educativo que requiere el estudiante (describir)</div>
      <div class="txt-box">${formatLinesHtml(student.apoyoRequerido)}</div>

      <div class="sec-hdr">VIII. RECOMENDACIONES PARA EL NUEVO GRADO</div>
      <div class="txt-box">${formatLinesHtml(student.recomendaciones)}</div>

      <table style="width:100%;border:none;margin-top:24px;">
        <tr>
          <td style="border:none;width:45%;text-align:center;font-size:8.2pt;">
            __________________________________________<br/>
            <b>Prof. ${escapeHtml(tutor)}</b><br/>
            ${escapeHtml(config.grado)} &ldquo;${escapeHtml(config.seccion)}&rdquo; &middot; ${escapeHtml(sedeLabel)}
          </td>
          <td style="border:none;width:55%;text-align:right;vertical-align:bottom;font-size:7.8pt;color:#475569;">
            Página 2 de 2 &middot; I.E.E. &ldquo;San Ramón&rdquo;
          </td>
        </tr>
      </table>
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
          body { font-family: Arial, Calibri, sans-serif; font-size: 8.5pt; color: #000000; line-height: 1.25; }
          .ficha-page { page-break-after: always; }
          .ficha-page:last-child { page-break-after: auto; }
          .minedu-hdr { width: 100%; border-collapse: collapse; border: 1px solid #000000; margin-bottom: 8px; }
          .minedu-hdr td { border: 1px solid #000000; vertical-align: middle; }
          .sec-hdr { font-weight: bold; font-size: 9.2pt; margin: 10px 0 4px; color: #000000; }
          .lbl-box { font-size: 8.4pt; margin: 6px 0 2px; color: #000000; }
          .txt-box { border: 1px solid #000000; padding: 5px 7px; min-height: 36px; font-size: 8.4pt; margin-bottom: 4px; }
          .ficha-tbl { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
          .ficha-tbl th, .ficha-tbl td { border: 1px solid #000000; padding: 4px 5px; font-size: 8.2pt; vertical-align: top; }
          .ficha-tbl th { font-weight: bold; }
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
