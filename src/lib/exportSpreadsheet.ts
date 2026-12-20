import JSZip from 'jszip';
import type {
  ClassroomData,
  LocalBackupBundle,
  LocalBackupFilter,
  StudentRecord,
} from '../types';
import { AREAS_CNEB_SECUNDARIA, computeFichaCompleteness } from './phraseBank';
import { getSedeAndTurno, matchesLocalBackupFilter } from './templates';

const SUMMARY_HEADERS = [
  'Sede',
  'Turno',
  'Grado',
  'Sección',
  'Estudiante',
  'Edad',
  'Convivencia',
  'Conducta',
  'Asistencia',
  'Barreras',
  'Apoyos',
  'Estado %',
];

const AREAS_HEADERS = [
  'Sede',
  'Turno',
  'Grado',
  'Sección',
  'Estudiante',
  'Comprensión Lectora',
  ...AREAS_CNEB_SECUNDARIA,
  'Recomendaciones',
  'Tutor(a)',
  'Año',
];

function cleanFilenamePart(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Prevent spreadsheet formula injection (CSV/Excel CWE-1236) on text cells.
 */
function sanitizeFormula(value: string): string {
  const s = String(value ?? '');
  if (!s) return '';
  const first = s[0];
  if (first === '=' || first === '+' || first === '@' || first === '\t' || first === '\r') {
    return `'${s}`;
  }
  if (first === '-' && s.length > 1 && !/^\-\d+(\.\d+)?$/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function xmlEscape(value: string): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let res = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    res = String.fromCharCode(65 + rem) + res;
    n = Math.floor((n - 1) / 26);
  }
  return res;
}

function collapseWhitespace(text: string): string {
  return String(text ?? '')
    .replace(/\r?\n/g, ' | ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAsistenciaSummary(s: StudentRecord): string {
  return `Asiste: ${s.asisteRegularmente}; Puntualidad: ${s.llegaPuntualmente}; Justifica: ${s.justificaFaltas}`;
}

function buildConductaSummary(s: StudentRecord): string {
  const score = s.conductaPuntaje ? ` (${s.conductaPuntaje}/20)` : '';
  return `${s.conductaNota}${score}`;
}

function buildSummaryRows(classrooms: ClassroomData[]): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [];
  for (const aula of classrooms) {
    const { sedeName, turno } = getSedeAndTurno(aula.config.sede);
    for (const s of aula.students) {
      const comp = computeFichaCompleteness(s);
      const edadNum = Number(s.edad);
      rows.push([
        sedeName,
        turno,
        aula.config.grado,
        aula.config.seccion,
        s.name,
        s.edad && Number.isFinite(edadNum) ? edadNum : s.edad || '',
        collapseWhitespace(s.relacionCompaneros),
        buildConductaSummary(s),
        buildAsistenciaSummary(s),
        collapseWhitespace(s.barreraEducativa),
        collapseWhitespace(s.apoyoRequerido),
        comp.percent,
      ]);
    }
  }
  return rows;
}

function buildAreasRows(classrooms: ClassroomData[]): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [];
  for (const aula of classrooms) {
    const { sedeName, turno } = getSedeAndTurno(aula.config.sede);
    for (const s of aula.students) {
      rows.push([
        sedeName,
        turno,
        aula.config.grado,
        aula.config.seccion,
        s.name,
        s.comprensionLectora,
        ...AREAS_CNEB_SECUNDARIA.map((area) => s.areasLogros[area]?.nota || ''),
        collapseWhitespace(s.recomendaciones),
        aula.config.tutor.trim(),
        aula.config.anio || '2026',
      ]);
    }
  }
  return rows;
}

function buildWorksheetXml(
  headers: string[],
  dataRows: Array<Array<string | number>>,
  colWidths: number[],
  percentColIndex?: number
): string {
  const lastCol = colIndexToLetter(headers.length - 1);
  const lastRow = dataRows.length + 1;

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const headerCells = headers
    .map((h, c) => {
      const ref = `${colIndexToLetter(c)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${xmlEscape(h)}</t></is></c>`;
    })
    .join('');

  const bodyRowsXml = dataRows
    .map((row, rIdx) => {
      const rowNum = rIdx + 2;
      const isAlt = rIdx % 2 === 1;
      const cells = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          if (typeof val === 'number' && Number.isFinite(val)) {
            if (percentColIndex !== undefined && cIdx === percentColIndex) {
              const styleId = isAlt ? 5 : 4; // percent style (0%)
              return `<c r="${ref}" s="${styleId}"><v>${(val / 100).toFixed(4)}</v></c>`;
            }
            const styleId = isAlt ? 7 : 6; // centered number
            return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
          }
          const safeText = sanitizeFormula(String(val ?? ''));
          const styleId = isAlt ? 3 : 2;
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${xmlEscape(safeText)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}" ht="20">${cells}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>
    <row r="1" ht="26" customHeight="1">${headerCells}</row>
    ${bodyRowsXml}
  </sheetData>
  <autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}

export async function buildXlsxBuffer(
  classrooms: ClassroomData[]
): Promise<JSZip> {
  const zip = new JSZip();

  const summaryRows = buildSummaryRows(classrooms);
  const areasRows = buildAreasRows(classrooms);

  const summaryWidths = [20, 11, 20, 10, 34, 8, 36, 14, 34, 34, 34, 12];
  const areasWidths = [
    20,
    11,
    20,
    10,
    34,
    20,
    ...AREAS_CNEB_SECUNDARIA.map((a) => Math.max(12, Math.min(22, a.length + 2))),
    38,
    26,
    8,
  ];

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Consolidado" sheetId="1" r:id="rId1"/>
    <sheet name="Áreas CNEB" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  // Styles:
  // 0: default
  // 1: header (#0369A1 fill, white bold)
  // 2: body text wrap
  // 3: body text alt (#F0F9FF)
  // 4: percent (0%)
  // 5: percent alt (#F0F9FF)
  // 6: number centered
  // 7: number centered alt (#F0F9FF)
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="0%"/>
  </numFmts>
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0369A1"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF0F9FF"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('xl/workbook.xml', workbookXml);
  zip.file('xl/_rels/workbook.xml.rels', workbookRelsXml);
  zip.file('xl/styles.xml', stylesXml);
  zip.file(
    'xl/worksheets/sheet1.xml',
    buildWorksheetXml(SUMMARY_HEADERS, summaryRows, summaryWidths, 11)
  );
  zip.file(
    'xl/worksheets/sheet2.xml',
    buildWorksheetXml(AREAS_HEADERS, areasRows, areasWidths)
  );

  return zip;
}

export async function downloadConsolidatedXlsx(
  classrooms: ClassroomData[],
  label: string
): Promise<void> {
  if (!classrooms.length) return;
  const zip = await buildXlsxBuffer(classrooms);
  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `Consolidado_Anexo3_${cleanFilenamePart(label)}_${dateTag}.xlsx`);
}

function escapeCsvCell(value: string | number): string {
  const safe = typeof value === 'number' ? String(value) : sanitizeFormula(String(value ?? ''));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildConsolidatedCsv(classrooms: ClassroomData[]): string {
  const rows = buildSummaryRows(classrooms);
  const lines = [
    SUMMARY_HEADERS.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      r
        .map((cell, idx) => (idx === 11 && typeof cell === 'number' ? `${cell}%` : escapeCsvCell(cell)))
        .join(',')
    ),
  ];
  // UTF-8 BOM ensures Excel opens Spanish tildes cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadConsolidatedCsv(
  classrooms: ClassroomData[],
  label: string
): void {
  if (!classrooms.length) return;
  const csv = buildConsolidatedCsv(classrooms);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `Consolidado_Anexo3_${cleanFilenamePart(label)}_${dateTag}.csv`);
}

export function downloadLocalBackupJson(
  classrooms: ClassroomData[],
  localFilter: LocalBackupFilter
): number {
  const filtered = classrooms.filter((c) => matchesLocalBackupFilter(c.config.sede, localFilter));
  if (!filtered.length) return 0;

  const bundle: LocalBackupBundle = {
    backupType: 'sanramon-local-backup',
    version: 1,
    local: localFilter,
    exportedAt: new Date().toISOString(),
    classrooms: filtered,
  };
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(
    blob,
    `Respaldo_Anexo3_${cleanFilenamePart(localFilter)}_${dateTag}.json`
  );
  return filtered.length;
}

export function downloadSingleAulaJson(classroom: ClassroomData): void {
  const blob = new Blob([JSON.stringify(classroom, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `Respaldo_Anexo3_${cleanFilenamePart(classroom.id)}_${dateTag}.json`);
}

export type ParsedBackupResult =
  | { kind: 'single'; classroom: ClassroomData }
  | { kind: 'bundle'; local: LocalBackupFilter; classrooms: ClassroomData[] }
  | { kind: 'invalid'; error: string };

function isValidClassroomShape(v: unknown): v is ClassroomData {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  if (!obj.config || typeof obj.config !== 'object' || !Array.isArray(obj.students)) return false;
  const cfg = obj.config as Record<string, unknown>;
  return typeof cfg.sede === 'string' && typeof cfg.grado === 'string';
}

export function parseBackupJson(rawText: string): ParsedBackupResult {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return { kind: 'invalid', error: 'El archivo JSON no tiene un formato válido.' };
    }
    if (
      parsed.backupType === 'sanramon-local-backup' &&
      Array.isArray(parsed.classrooms)
    ) {
      const valid = parsed.classrooms.filter(isValidClassroomShape);
      if (!valid.length) {
        return { kind: 'invalid', error: 'El respaldo por local no contiene aulas válidas.' };
      }
      const localRaw = String(parsed.local || 'Todas');
      const local: LocalBackupFilter =
        localRaw === 'La Recoleta' || localRaw === 'Chontapaccha' ? localRaw : 'Todas';
      return { kind: 'bundle', local, classrooms: valid };
    }
    if (isValidClassroomShape(parsed)) {
      return { kind: 'single', classroom: parsed };
    }
    return {
      kind: 'invalid',
      error: 'El archivo JSON no corresponde a un respaldo de Anexo N.° 3.',
    };
  } catch {
    return { kind: 'invalid', error: 'No se pudo leer el archivo JSON (formato inválido).' };
  }
}
