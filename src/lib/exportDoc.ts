import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import JSZip from 'jszip';
import type { ClassroomConfig, StudentRecord } from '../types';
import {
  NOTA_LABELS,
  formatTutorSignature,
  getSedeAndTurno,
  getViveConMulti,
} from './templates';
import { mapAreasToOfficialRows } from './phraseBank';

// A4 Portrait: 210mm x 297mm = 11906 x 16838 twips (DXA)
// Safe print margins for official acts: left/right 720 twips (~1.27cm), top 560 twips (~0.99cm), bottom 520 twips (~0.92cm)
const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const MARGIN_X = 720;
const MARGIN_TOP = 560;
const MARGIN_BOTTOM = 520;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 10466 twips

const FONT = 'Arial';
const CREST_URL = '/assets/aistudio/INSIGNIA_db8811a1.png';

const NAVY = '0B3B60';
const NAVY_DARK = '082F49';
const ICE_BLUE = 'E6F0F8';
const GOLD = 'C89211';

const SOLID_BORDER = { style: BorderStyle.SINGLE, size: 6, color: NAVY } as const;
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;

const ALL_SOLID_BORDERS = {
  top: SOLID_BORDER,
  bottom: SOLID_BORDER,
  left: SOLID_BORDER,
  right: SOLID_BORDER,
};

const ALL_NO_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
};

const TABLE_BORDERS = {
  top: SOLID_BORDER,
  bottom: SOLID_BORDER,
  left: SOLID_BORDER,
  right: SOLID_BORDER,
  insideHorizontal: SOLID_BORDER,
  insideVertical: SOLID_BORDER,
};

const TABLE_NO_BORDERS = {
  top: NO_BORDER,
  bottom: NO_BORDER,
  left: NO_BORDER,
  right: NO_BORDER,
  insideHorizontal: NO_BORDER,
  insideVertical: NO_BORDER,
};

const CELL_MARGIN_COMPACT = { top: 45, bottom: 45, left: 75, right: 75 };
const CELL_MARGIN_TINY = { top: 32, bottom: 32, left: 60, right: 60 };
const CELL_MARGIN_BOX = { top: 65, bottom: 65, left: 95, right: 95 };

let cachedCrestBytes: Uint8Array | null | undefined;

async function loadCrestBytes(): Promise<Uint8Array | null> {
  if (cachedCrestBytes !== undefined) return cachedCrestBytes;
  try {
    const res = await fetch(CREST_URL);
    if (!res.ok) {
      cachedCrestBytes = null;
      return null;
    }
    const buf = await res.arrayBuffer();
    cachedCrestBytes = new Uint8Array(buf);
    return cachedCrestBytes;
  } catch {
    cachedCrestBytes = null;
    return null;
  }
}

function run(
  text: string,
  opts?: { bold?: boolean; size?: number; color?: string; noProof?: boolean }
): TextRun {
  return new TextRun({
    text: String(text ?? ''),
    font: FONT,
    size: Math.round(opts?.size ?? 16), // integer half-points required by OOXML
    bold: opts?.bold ?? false,
    color: opts?.color ?? '000000',
    noProof: opts?.noProof ?? true,
  });
}

function para(
  children: (TextRun | ImageRun | PageBreak)[],
  opts?: {
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
    line?: number;
    keepNext?: boolean;
  }
): Paragraph {
  return new Paragraph({
    children,
    alignment: opts?.align ?? AlignmentType.LEFT,
    keepNext: opts?.keepNext,
    spacing: {
      before: opts?.spaceBefore ?? 0,
      after: opts?.spaceAfter ?? 0,
      line: opts?.line ?? 215,
    },
  });
}

function multiLineParagraphs(text: string, size = 16): Paragraph[] {
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) {
    return [para([run(' ', { size })])];
  }
  return lines.map((line, idx) =>
    para([run(line, { size })], {
      spaceAfter: idx < lines.length - 1 ? 22 : 0,
      line: 210,
    })
  );
}

function sectionHeader(text: string, spaceBefore = 120): Paragraph {
  return new Paragraph({
    children: [run(text, { bold: true, size: 18, color: NAVY_DARK })],
    keepNext: true,
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: GOLD, space: 2 },
    },
    spacing: {
      before: spaceBefore,
      after: 45,
      line: 215,
    },
  });
}

function boxLabel(text: string, spaceBefore = 70): Paragraph {
  return para([run(text, { bold: true, size: 15, color: NAVY_DARK })], {
    spaceBefore,
    spaceAfter: 25,
    line: 205,
    keepNext: true,
  });
}

function borderedBox(text: string, minHeightDxa = 620): Table {
  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [CONTENT_WIDTH],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: minHeightDxa, rule: 'atLeast' },
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_BOX,
            verticalAlign: VerticalAlign.TOP,
            children: multiLineParagraphs(text, 15),
          }),
        ],
      }),
    ],
  });
}

function buildMineduHeader(): Table {
  const c1 = 2930; // ~28%
  const c2 = 5556; // ~53%
  const c3 = CONTENT_WIDTH - c1 - c2; // 1980 (~19%)

  // Nested PERÚ | Ministerio de Educación badge
  const badgeLeft = 1000;
  const badgeRight = 1690;
  const peruBadge = new Table({
    width: { size: badgeLeft + badgeRight, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [badgeLeft, badgeRight],
    borders: TABLE_NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        height: { value: 500, rule: 'atLeast' },
        children: [
          new TableCell({
            width: { size: badgeLeft, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'DC2626' },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 40, bottom: 40, left: 50, right: 50 },
            children: [
              para([run('PERÚ', { bold: true, size: 17, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
                line: 200,
              }),
            ],
          }),
          new TableCell({
            width: { size: badgeRight, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: '64748B' },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 35, bottom: 35, left: 80, right: 50 },
            children: [
              para([run('Ministerio', { size: 15, color: 'FFFFFF' })], {
                line: 175,
              }),
              para([run('de Educación', { size: 15, color: 'FFFFFF' })], {
                line: 175,
              }),
            ],
          }),
        ],
      }),
    ],
  });

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [c1, c2, c3],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: c1, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 50, bottom: 50, left: 80, right: 80 },
            children: [peruBadge],
          }),
          new TableCell({
            width: { size: c2, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 45, bottom: 45, left: 95, right: 95 },
            children: [
              para([run('NORMA TÉCNICA', { bold: true, size: 16 })], {
                align: AlignmentType.CENTER,
                spaceAfter: 25,
                line: 190,
              }),
              para(
                [
                  run(
                    'NORMA TÉCNICA QUE REGULA EL AÑO ESCOLAR 2027 EN LAS INSTITUCIONES Y PROGRAMAS EDUCATIVOS PÚBLICOS Y PRIVADOS DE LA EDUCACIÓN BÁSICA',
                    { size: 13 }
                  ),
                ],
                { align: AlignmentType.CENTER, line: 175 }
              ),
            ],
          }),
          new TableCell({
            width: { size: c3, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 45, bottom: 45, left: 70, right: 70 },
            children: [
              para([run('Código', { bold: true, size: 15 })], {
                align: AlignmentType.CENTER,
                spaceAfter: 40,
                line: 185,
              }),
              para([run('-', { size: 17 })], {
                align: AlignmentType.CENTER,
                line: 185,
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function buildTitleBanner(config: ClassroomConfig, crestBytes: Uint8Array | null): Table {
  const sideW = 1400;
  const midW = CONTENT_WIDTH - sideW * 2;

  const crestChildren: Paragraph[] = crestBytes
    ? [
        para(
          [
            new ImageRun({
              type: 'png',
              data: crestBytes,
              transformation: { width: 41, height: 50 },
              altText: {
                title: 'Insignia San Ramón',
                description: 'Insignia oficial de la I.E. Emblemática San Ramón de Cajamarca',
                name: 'insignia_san_ramon',
              },
            }),
          ],
          { align: AlignmentType.RIGHT, line: 200 }
        ),
      ]
    : [para([run(' ')])];

  return new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [sideW, midW, sideW],
    borders: TABLE_NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: sideW, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 75, bottom: 35, left: 0, right: 110 },
            children: crestChildren,
          }),
          new TableCell({
            width: { size: midW, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 75, bottom: 35, left: 40, right: 40 },
            children: [
              para([run('ANEXO N.° 3', { bold: true, size: 21, color: NAVY_DARK })], {
                align: AlignmentType.CENTER,
                spaceAfter: 20,
                line: 225,
              }),
              para(
                [run('FICHA DE TRAYECTORIA EDUCATIVA DEL ESTUDIANTE', { bold: true, size: 20, color: NAVY_DARK })],
                {
                  align: AlignmentType.CENTER,
                  spaceAfter: 22,
                  line: 220,
                }
              ),
              para(
                [
                  run(
                    `I.E. Emblemática “San Ramón” — Cajamarca · AÑO ${config.anio || '2026'}`,
                    { bold: true, size: 17, color: NAVY }
                  ),
                ],
                {
                  align: AlignmentType.CENTER,
                  line: 210,
                }
              ),
            ],
          }),
          new TableCell({
            width: { size: sideW, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            children: [para([run(' ')])],
          }),
        ],
      }),
    ],
  });
}

function altCell(label: string, selected: boolean, width: number): TableCell {
  const runs: TextRun[] = [run(label, { size: 15 })];
  if (selected) {
    runs.push(run('   X', { bold: true, size: 17 }));
  }
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: ALL_SOLID_BORDERS,
    verticalAlign: VerticalAlign.TOP,
    margins: CELL_MARGIN_COMPACT,
    children: [para(runs, { line: 200 })],
  });
}

function freqCell(selected: boolean, width: number): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders: ALL_SOLID_BORDERS,
    verticalAlign: VerticalAlign.CENTER,
    margins: CELL_MARGIN_TINY,
    children: [
      para([run(selected ? 'X' : ' ', { bold: true, size: 17 })], {
        align: AlignmentType.CENTER,
        line: 195,
      }),
    ],
  });
}

function buildStudentChildren(
  config: ClassroomConfig,
  student: StudentRecord,
  crestBytes: Uint8Array | null,
  includeTrailingPageBreak: boolean
): (Paragraph | Table)[] {
  const tutorSig = formatTutorSignature(config.tutor);
  const sedeInfo = getSedeAndTurno(config.sede);
  const sedeLabel = sedeInfo.displayLabel;
  const viveMulti = getViveConMulti(student);

  // Section I column widths
  const s1L = 4480;
  const s1R = CONTENT_WIDTH - s1L;

  const sectionIRow = (label: string, value: string, boldValue = false) =>
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: s1L, type: WidthType.DXA },
          borders: ALL_SOLID_BORDERS,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
          margins: CELL_MARGIN_COMPACT,
          verticalAlign: VerticalAlign.CENTER,
          children: [para([run(`•  ${label}`, { bold: true, size: 15, color: NAVY_DARK })], { line: 200 })],
        }),
        new TableCell({
          width: { size: s1R, type: WidthType.DXA },
          borders: ALL_SOLID_BORDERS,
          margins: CELL_MARGIN_COMPACT,
          verticalAlign: VerticalAlign.CENTER,
          children: [para([run(value, { bold: boldValue, size: 16 })], { line: 205 })],
        }),
      ],
    });

  const sectionITable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [s1L, s1R],
    borders: TABLE_BORDERS,
    rows: [
      sectionIRow('NOMBRES Y APELLIDOS:', student.name, true),
      sectionIRow('EDAD:', student.edad ? `${student.edad} años` : ''),
      sectionIRow(
        'GRADO CURSADO:',
        `${config.grado}, sección “${config.seccion}” — ${sedeLabel}`
      ),
      sectionIRow(
        'NÚMERO DE HERMANOS Y LUGAR QUE OCUPA:',
        `${student.hermanos || ''}${student.contacto ? `${student.hermanos ? ' · ' : ''}Contacto PPFF: ${student.contacto}` : ''}`
      ),
    ],
  });

  // Section II column widths
  const s2Item = 3106;
  const s2Alt = 1635;
  const s2Obs = CONTENT_WIDTH - s2Item - s2Alt * 3; // 2535

  const sectionIITable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [s2Item, s2Alt, s2Alt, s2Alt, s2Obs],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_COMPACT,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('ÍTEMS', { bold: true, size: 16, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: s2Alt * 3, type: WidthType.DXA },
            columnSpan: 3,
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_COMPACT,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Alternativas', { bold: true, size: 16, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_COMPACT,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Observaciones', { bold: true, size: 16, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [
              para([run('El estudiante vive con (marque una o más alternativas)', { size: 15 })], {
                line: 200,
              }),
            ],
          }),
          altCell('Madre', viveMulti.includes('Madre'), s2Alt),
          altCell('Padre', viveMulti.includes('Padre'), s2Alt),
          altCell('Otro familiar o cuidador', viveMulti.includes('Otro familiar o cuidador'), s2Alt),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [para([run(student.viveConObs || ' ', { size: 14 })], { line: 195 })],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [
              para(
                [
                  run('La familia participa de las actividades del aula/ la escuela (marque sólo una)', {
                    size: 15,
                  }),
                ],
                { line: 200 }
              ),
            ],
          }),
          altCell('Siempre', student.participacionFamilia === 'Siempre', s2Alt),
          altCell('Ocasionalmente', student.participacionFamilia === 'Ocasionalmente', s2Alt),
          altCell('Casi Nunca', student.participacionFamilia === 'Casi Nunca', s2Alt),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [para([run(student.participacionObs || ' ', { size: 14 })], { line: 195 })],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [
              para(
                [
                  run('Existe una comunicación fluida entre el docente y la familia (marque sólo una)', {
                    size: 15,
                  }),
                ],
                { line: 200 }
              ),
            ],
          }),
          altCell('Siempre', student.comunicacionFamilia === 'Siempre', s2Alt),
          altCell('Ocasionalmente', student.comunicacionFamilia === 'Ocasionalmente', s2Alt),
          altCell('Casi Nunca', student.comunicacionFamilia === 'Casi Nunca', s2Alt),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [para([run(student.comunicacionObs || ' ', { size: 14 })], { line: 195 })],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [
              para(
                [
                  run(
                    'La situación familiar ha afectado el desenvolvimiento del estudiante en la escuela (marque sólo una)',
                    { size: 15 }
                  ),
                ],
                { line: 200 }
              ),
            ],
          }),
          altCell(
            'Sí, en relación con sus aprendizajes y comportamiento',
            student.situacionAfecta === 'Sí, en relación con sus aprendizajes y comportamiento' ||
              student.situacionAfecta === 'Sí, en relación con sus aprendizajes',
            s2Alt
          ),
          altCell(
            'Sí, en relación con su comportamiento',
            student.situacionAfecta === 'Sí, en relación con su comportamiento',
            s2Alt
          ),
          altCell('No ha sido afectado', student.situacionAfecta === 'No ha sido afectado', s2Alt),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [para([run(student.situacionAfectaObs || ' ', { size: 14 })], { line: 195 })],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s2Item, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [
              para(
                [
                  run(
                    'La familia brinda apoyo específico al estudiante en relación a su aprendizaje y su comportamiento (marque sólo una)',
                    { size: 15 }
                  ),
                ],
                { line: 200 }
              ),
            ],
          }),
          altCell('Siempre', student.apoyoFamilia === 'Siempre', s2Alt),
          altCell('Ocasionalmente', student.apoyoFamilia === 'Ocasionalmente', s2Alt),
          altCell('Casi Nunca', student.apoyoFamilia === 'Casi Nunca', s2Alt),
          new TableCell({
            width: { size: s2Obs, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: CELL_MARGIN_COMPACT,
            children: [para([run(student.apoyoFamiliaObs || ' ', { size: 14 })], { line: 195 })],
          }),
        ],
      }),
    ],
  });

  // Section IV — Áreas (always renders the 8 official MINEDU rows mapped from CNEB areas)
  const s4L = 2980;
  const s4R = CONTENT_WIDTH - s4L;
  const areaFont = 14;
  const areaMargin = { top: 26, bottom: 26, left: 65, right: 65 };

  const sectionIVTable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [s4L, s4R],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s4L, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: areaMargin,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Áreas', { bold: true, size: 15, color: 'FFFFFF' })], { align: AlignmentType.CENTER }),
            ],
          }),
          new TableCell({
            width: { size: s4R, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: areaMargin,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Calificación y descripción de los logros obtenidos', { bold: true, size: 15, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      ...mapAreasToOfficialRows(student, config.areasSeleccionadas).map((row) => {
        const lineParagraphs =
          row.contentLines.length > 0
            ? row.contentLines.map((line, i) => {
                const parts: TextRun[] = [];
                if (line.prefix) {
                  parts.push(run(`${line.prefix}: `, { bold: true, size: areaFont }));
                }
                if (line.nota) {
                  const notaDesc = NOTA_LABELS[line.nota]?.split(' - ')[1] || '';
                  parts.push(run(line.nota, { bold: true, size: areaFont }));
                  parts.push(run(`${notaDesc ? ` (${notaDesc})` : ''} — `, { size: areaFont }));
                }
                parts.push(run(line.text, { size: areaFont }));
                return para(parts, {
                  spaceAfter: i < row.contentLines.length - 1 ? 22 : 0,
                  line: 185,
                });
              })
            : [para([run(' ', { size: areaFont })])];

        return new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: s4L, type: WidthType.DXA },
              borders: ALL_SOLID_BORDERS,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
              margins: areaMargin,
              verticalAlign: VerticalAlign.CENTER,
              children: [para([run(row.label, { bold: true, size: areaFont, color: NAVY_DARK })], { line: 190 })],
            }),
            new TableCell({
              width: { size: s4R, type: WidthType.DXA },
              borders: ALL_SOLID_BORDERS,
              margins: areaMargin,
              verticalAlign: VerticalAlign.CENTER,
              children: lineParagraphs,
            }),
          ],
        });
      }),
    ],
  });

  // Section V — Asistencia y puntualidad
  const s5Item = 3058;
  const s5Freq = 1529;
  const s5Desc = CONTENT_WIDTH - s5Item - s5Freq * 3; // 2901

  const attendanceRow = (
    itemText: string,
    selected: 'Siempre' | 'Ocasionalmente' | 'Casi Nunca',
    obs: string
  ) =>
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: s5Item, type: WidthType.DXA },
          borders: ALL_SOLID_BORDERS,
          margins: CELL_MARGIN_TINY,
          verticalAlign: VerticalAlign.CENTER,
          children: [para([run(itemText, { size: 14 })], { line: 190 })],
        }),
        freqCell(selected === 'Siempre', s5Freq),
        freqCell(selected === 'Ocasionalmente', s5Freq),
        freqCell(selected === 'Casi Nunca', s5Freq),
        new TableCell({
          width: { size: s5Desc, type: WidthType.DXA },
          borders: ALL_SOLID_BORDERS,
          margins: CELL_MARGIN_TINY,
          verticalAlign: VerticalAlign.CENTER,
          children: [para([run(obs || ' ', { size: 14 })], { line: 190 })],
        }),
      ],
    });

  const sectionVTable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [s5Item, s5Freq, s5Freq, s5Freq, s5Desc],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s5Item, type: WidthType.DXA },
            rowSpan: 2,
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('ÍTEMS', { bold: true, size: 15, color: 'FFFFFF' })], { align: AlignmentType.CENTER }),
            ],
          }),
          new TableCell({
            width: { size: s5Freq * 3, type: WidthType.DXA },
            columnSpan: 3,
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Alternativas', { bold: true, size: 15, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: s5Desc, type: WidthType.DXA },
            rowSpan: 2,
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Describa brevemente', { bold: true, size: 15, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s5Freq, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Siempre', { bold: true, size: 14, color: NAVY_DARK })], { align: AlignmentType.CENTER }),
            ],
          }),
          new TableCell({
            width: { size: s5Freq, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Ocasionalmente', { bold: true, size: 14, color: NAVY_DARK })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: s5Freq, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Casi Nunca', { bold: true, size: 14, color: NAVY_DARK })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      attendanceRow(
        'El estudiante asiste a la escuela regularmente.',
        student.asisteRegularmente,
        student.asisteObs
      ),
      attendanceRow(
        'El estudiante llega a la escuela puntualmente.',
        student.llegaPuntualmente,
        student.puntualObs
      ),
      attendanceRow(
        'Cuando el estudiante falta o llega tarde justifica su tardanza o inasistencias.',
        student.justificaFaltas,
        student.justificaObs
      ),
    ],
  });

  // Section VI — Conducta
  const s6L = 2320;
  const s6R = CONTENT_WIDTH - s6L;
  const sectionVITable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [s6L, s6R],
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s6L, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Nota obtenida', { bold: true, size: 15, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
          new TableCell({
            width: { size: s6R, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: NAVY },
            margins: CELL_MARGIN_TINY,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para([run('Descripción', { bold: true, size: 15, color: 'FFFFFF' })], {
                align: AlignmentType.CENTER,
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: s6L, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: ICE_BLUE },
            margins: { top: 60, bottom: 60, left: 70, right: 70 },
            verticalAlign: VerticalAlign.CENTER,
            children: [
              para(
                [
                  run(
                    `${student.conductaNota}${student.conductaPuntaje ? ` (${student.conductaPuntaje}/20)` : ''}`,
                    { bold: true, size: 16, color: NAVY_DARK }
                  ),
                ],
                { align: AlignmentType.CENTER }
              ),
            ],
          }),
          new TableCell({
            width: { size: s6R, type: WidthType.DXA },
            borders: ALL_SOLID_BORDERS,
            margins: { top: 60, bottom: 60, left: 85, right: 85 },
            verticalAlign: VerticalAlign.CENTER,
            children: [para([run(student.conductaDescripcion || ' ', { size: 15 })], { line: 195 })],
          }),
        ],
      }),
    ],
  });

  // Signature + footer table on Page 2
  const sigW = 5500;
  const footW = CONTENT_WIDTH - sigW;
  const signatureTable = new Table({
    width: { size: CONTENT_WIDTH, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: [sigW, footW],
    borders: TABLE_NO_BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: sigW, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            margins: { top: 240, bottom: 0, left: 0, right: 0 },
            children: [
              para([run('__________________________________________', { size: 15 })], {
                align: AlignmentType.CENTER,
                line: 190,
              }),
              para([run(tutorSig.displayLine, { bold: true, size: 15 })], {
                align: AlignmentType.CENTER,
                spaceBefore: 18,
                line: 190,
              }),
              para([run(`${config.grado} “${config.seccion}” · ${sedeLabel}`, { size: 14, color: '334155' })], {
                align: AlignmentType.CENTER,
                line: 185,
              }),
            ],
          }),
          new TableCell({
            width: { size: footW, type: WidthType.DXA },
            borders: ALL_NO_BORDERS,
            verticalAlign: VerticalAlign.BOTTOM,
            margins: { top: 240, bottom: 0, left: 0, right: 0 },
            children: [
              para([run('Página 2 de 2 · I.E.E. “San Ramón”', { size: 14, color: '475569' })], {
                align: AlignmentType.RIGHT,
                line: 185,
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const children: (Paragraph | Table)[] = [
    // ===== PÁGINA 1 DE 2 =====
    buildMineduHeader(),
    buildTitleBanner(config, crestBytes),
    para(
      [
        run(
          'La presente ficha consigna información sobre tu estudiante respecto de su trayectoria en el año anterior.',
          { size: 15 }
        ),
      ],
      { spaceBefore: 30, spaceAfter: 55, line: 205 }
    ),

    sectionHeader('I.    DATOS GENERALES', 60),
    sectionITable,

    sectionHeader('II.   ESTUDIANTE Y FAMILIA', 120),
    sectionIITable,

    sectionHeader('III.  ESTUDIANTE', 120),
    boxLabel('Fortalezas, cualidades o intereses destacados durante el año escolar', 30),
    borderedBox(student.fortalezas, 720),

    boxLabel(
      'Debilidades, limitaciones, o necesidades (emocionales, físicas u otras) identificadas en el estudiante',
      80
    ),
    borderedBox(student.debilidades, 720),

    boxLabel(
      'Descripción de la relación del estudiante con sus compañeros en el aula, los recreos, y otras actividades.',
      80
    ),
    borderedBox(student.relacionCompaneros, 660),

    para([run('Página 1 de 2 · Anexo N.° 3 — I.E.E. “San Ramón”', { size: 14, color: '475569' })], {
      align: AlignmentType.RIGHT,
      spaceBefore: 140,
      line: 185,
    }),

    // Salto de página exacto a la Página 2
    para([new PageBreak()], { spaceBefore: 0, spaceAfter: 0, line: 20 }),

    // ===== PÁGINA 2 DE 2 =====
    buildMineduHeader(),

    sectionHeader('IV.   ESTUDIANTE Y APRENDIZAJE', 95),
    para(
      [
        run('Avance del estudiante en sus aprendizajes (Comprensión lectora: ', { size: 15 }),
        run(student.comprensionLectora, { bold: true, size: 15 }),
        run(')', { size: 15 }),
      ],
      { spaceAfter: 35, line: 195, keepNext: true }
    ),
    sectionIVTable,

    sectionHeader('V.    REPORTE DE ASISTENCIA Y PUNTUALIDAD', 100),
    sectionVTable,

    sectionHeader('VI.   NOTA DE CONDUCTA', 100),
    sectionVITable,

    sectionHeader('VII.  BARRERAS Y APOYOS EDUCATIVOS', 100),
    boxLabel('Barrera educativa que enfrenta el estudiante (describir)', 25),
    borderedBox(student.barreraEducativa, 480),
    boxLabel('Apoyo educativo que requiere el estudiante (describir)', 60),
    borderedBox(student.apoyoRequerido, 480),

    sectionHeader('VIII. RECOMENDACIONES PARA EL NUEVO GRADO', 100),
    borderedBox(student.recomendaciones, 540),

    signatureTable,
  ];

  if (includeTrailingPageBreak) {
    children.push(para([new PageBreak()], { spaceBefore: 0, spaceAfter: 0, line: 20 }));
  }

  return children;
}

function cleanFilenamePart(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function buildDocxBlob(
  config: ClassroomConfig,
  students: StudentRecord[],
  crestBytes: Uint8Array | null
): Promise<Blob> {
  const allChildren: (Paragraph | Table)[] = [];
  students.forEach((student, idx) => {
    const isLast = idx === students.length - 1;
    allChildren.push(...buildStudentChildren(config, student, crestBytes, !isLast));
  });

  const doc = new Document({
    creator: 'I.E. Emblemática San Ramón - Cajamarca',
    title: 'Anexo N.° 3 - Ficha de Trayectoria Educativa del Estudiante',
    description: 'Generado según formato oficial MINEDU (Norma Técnica Año Escolar 2027).',
    sections: [
      {
        properties: {
          page: {
            size: {
              width: PAGE_WIDTH,
              height: PAGE_HEIGHT,
            },
            margin: {
              top: MARGIN_TOP,
              bottom: MARGIN_BOTTOM,
              left: MARGIN_X,
              right: MARGIN_X,
              header: 200,
              footer: 200,
            },
          },
        },
        children: allChildren,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function downloadWordDocument(
  config: ClassroomConfig,
  students: StudentRecord[],
  filenameSuffix?: string
): Promise<void> {
  if (!students.length) return;
  const crestBytes = await loadCrestBytes();
  const blob = await buildDocxBlob(config, students, crestBytes);
  const filename = `Anexo_3_${cleanFilenamePart(config.sede)}_${cleanFilenamePart(config.grado)}_Sec_${cleanFilenamePart(config.seccion)}${filenameSuffix ? '_' + cleanFilenamePart(filenameSuffix) : ''}.docx`;
  triggerBlobDownload(blob, filename);
}

export async function downloadClassroomZip(
  config: ClassroomConfig,
  students: StudentRecord[]
): Promise<void> {
  if (!students.length) return;
  const crestBytes = await loadCrestBytes();
  const zip = new JSZip();
  const folderName = `Anexo_3_${cleanFilenamePart(config.sede)}_${cleanFilenamePart(config.grado)}_Sec_${cleanFilenamePart(config.seccion)}`;
  const folder = zip.folder(folderName) || zip;

  for (let i = 0; i < students.length; i++) {
    const student = students[i];
    const num = String(i + 1).padStart(2, '0');
    const safeName = cleanFilenamePart(student.name).slice(0, 48) || `estudiante_${num}`;
    const docBlob = await buildDocxBlob(config, [student], crestBytes);
    folder.file(`${num}_${safeName}.docx`, docBlob);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `${folderName}.zip`);
}
