import JSZip from 'jszip';
import type { NivelLogro, StudentRecord } from '../types';
import { getAreaDefaultDescription } from './templates';
import { scoreToNivelLogro } from './phraseBank';

export interface ParsedSheet {
  name: string;
  headers: string[];
  rows: string[][];
  headerRowIndex: number;
}

export interface ColumnMapping {
  nombreCol: number;
  dniCol: number;
  codigoCol: number;
  gradoCol: number;
  seccionCol: number;
  areaCol: number;
  notaCol: number;
  nlCols: number[];
  wideAreaCols: Record<string, number>;
}

export interface SiagieMatchedRow {
  rowIndex: number;
  sheetName?: string;
  studentId: string;
  studentName: string;
  rawName: string;
  rawDni: string;
  rawCodigo?: string;
  grado?: string;
  seccion?: string;
  area: string;
  nota: NivelLogro;
  rawValue: string;
  matchedBy: 'dni' | 'codigo' | 'name' | 'grado_seccion_name';
  competenciasCount?: number;
  exoCount?: number;
  invalidTokens?: string[];
}

export interface SiagieUnmatchedRow {
  rowIndex: number;
  sheetName?: string;
  rawName: string;
  rawDni: string;
  rawCodigo?: string;
  grado?: string;
  seccion?: string;
  area: string;
  rawValue: string;
  reason: string;
}

export interface SiagieMatchSummary {
  matched: SiagieMatchedRow[];
  unmatched: SiagieUnmatchedRow[];
  skippedOutOfScope: number;
  uniqueStudentsCount: number;
  affectedAreas: string[];
}

export type AggregationMode = 'mode' | 'avg';

export interface SiagieConsolidadoSheetInfo {
  name: string;
  code: string;
  mappedArea: string | 'SKIP' | 'TRANSVERSAL';
  rowCount: number;
  nlCols: number[];
}

export interface SiagieConsolidadoDetection {
  isConsolidado: boolean;
  hasResumen: boolean;
  hasTrasladados: boolean;
  areaSheets: SiagieConsolidadoSheetInfo[];
  skippedSheets: { name: string; reason: string }[];
  transversalSheets: string[];
  gradesDetected: string[];
  sectionsDetected: string[];
}

export interface SiagieConsolidadoAudit {
  totalDataRows: number;
  trailingSummaryRowsSkipped: number;
  castSegnlSkipped: boolean;
  transversalSheetsSkipped: string[];
  exoCellsCount: number;
  exoStudentsCount: number;
  blankCellsCount: number;
  invalidTokens: {
    sheetName: string;
    rowIndex: number;
    rawName: string;
    token: string;
    column: string;
  }[];
  sectionFilteredOut: number;
  trasladadosSkipped: boolean;
  areaStats: Record<
    string,
    {
      rows: number;
      matched: number;
      exoStudents: number;
      blankOnlyStudents: number;
      invalidTokensCount: number;
    }
  >;
}

export interface SiagieConsolidadoResult extends SiagieMatchSummary {
  detection: SiagieConsolidadoDetection;
  audit: SiagieConsolidadoAudit;
}

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
export const MAX_ROWS = 10000;

/**
 * Mapa oficial de códigos de hojas del Consolidado SIAGIE 2026 (Secundaria)
 * hacia los nombres canónicos de área del sistema Anexo N.° 3.
 */
export const SIAGIE_CODE_AREA_MAP: Record<string, string | 'SKIP' | 'TRANSVERSAL'> = {
  '0001-ART Y CULT': 'Arte y Cultura',
  '0002-CAST SEGNL': 'SKIP',
  '0004-CIENC TEC': 'Ciencia y Tecnología',
  '0010-DESARR PCC': 'Desarrollo Personal, Ciudadanía y Cívica',
  '014-CCSS': 'Ciencias Sociales',
  '017-COMU': 'Comunicación',
  '031-EFIS': 'Educación Física',
  '032-ETRA': 'Educación para el Trabajo',
  '035-EREL': 'Educación Religiosa',
  '057-INGL': 'Inglés como lengua extranjera',
  '063-MATE': 'Matemática',
  '0006-DESEN TIC': 'TRANSVERSAL',
  '0007-GEST AUTO': 'TRANSVERSAL',
};

const VALID_NIVELES = new Set<NivelLogro>(['AD', 'A', 'B', 'C']);

const NIVEL_SCORE: Record<NivelLogro, number> = {
  AD: 4,
  A: 3,
  B: 2,
  C: 1,
};

function scoreToNivelFromFourScale(avg: number): NivelLogro {
  if (avg >= 3.5) return 'AD';
  if (avg >= 2.5) return 'A';
  if (avg >= 1.5) return 'B';
  return 'C';
}

function normalizeText(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSheetKey(name: string): string {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normaliza un identificador (DNI o Código de Estudiante) eliminando espacios,
 * caracteres no alfanuméricos y ceros a la izquierda espurios.
 * Conserva '0' si todo el valor está compuesto de ceros.
 */
export function normalizeIdentifier(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return cleaned.replace(/^0+/, '') || '0';
  }
  return cleaned;
}

/**
 * Extrae un DNI peruano válido de 8 dígitos cuando el campo raw contiene
 * 8 dígitos exactos o ceros a la izquierda sobre un número <= 8 dígitos.
 */
export function extractNormalizedDni(raw: string): string {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^0+/, '');
  if (!stripped) return '';
  if (digits.length === 8) return digits;
  if (stripped.length === 8) return stripped;
  return '';
}

export function isTrasladadosSheet(name: string): boolean {
  const norm = normalizeSheetKey(name);
  return (
    norm === 'TRASLADADOS' ||
    norm === 'TRASLADADO' ||
    norm.includes('TRASLADAD') ||
    norm.includes('TRASLADO') ||
    norm.includes('RETIRAD')
  );
}

export function isResumenSheet(name: string): boolean {
  const norm = normalizeSheetKey(name);
  return norm === 'RESUMEN' || norm.startsWith('RESUMEN ') || norm.includes('RESUMEN');
}

export function resolveSiagieSheetArea(
  sheetName: string
): { code: string; mapped: string | 'SKIP' | 'TRANSVERSAL' } | null {
  const norm = normalizeSheetKey(sheetName);
  // Direct key match
  for (const [code, mapped] of Object.entries(SIAGIE_CODE_AREA_MAP)) {
    const normCode = normalizeSheetKey(code);
    if (norm === normCode || norm.startsWith(normCode) || norm.includes(normCode)) {
      return { code, mapped };
    }
  }
  // Prefix code match (e.g. "014 - CCSS", "0001 ART Y CULT", "063-MATEMATICA")
  const compact = norm.replace(/[\s_-]+/g, '');
  for (const [code, mapped] of Object.entries(SIAGIE_CODE_AREA_MAP)) {
    const codePrefix = code.split('-')[0];
    const codeCompact = normalizeSheetKey(code).replace(/[\s_-]+/g, '');
    if (compact === codeCompact) {
      return { code, mapped };
    }
    if (compact.startsWith(codePrefix)) {
      const rest = compact.slice(codePrefix.length);
      const expectedRest = codeCompact.slice(codePrefix.length);
      if (rest && (rest.startsWith(expectedRest.slice(0, 3)) || expectedRest.startsWith(rest.slice(0, 3)))) {
        return { code, mapped };
      }
    }
  }
  return null;
}

/**
 * Detecta filas finales de cuadro resumen en hojas de Consolidado (ej. tablas de
 * INICIO / PROCESO / LOGRADO / DESTACADO / TOTAL que aparecen en 4.° de Secundaria).
 */
export function isTrailingSummaryRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  const joined = normalizeText(nonEmpty.join(' '));
  if (
    /^(0\d\s*=?\s*)?(APRECIA|CREA|INDAGA|EXPLICA|DISENA|CONSTRUYE|CONVIVE|GESTIONA|SE COMUNICA|LEE|ESCRIBE|RESUELVE|SE DESENVUELVE|ASUME|INTERACTUA)/.test(
      joined
    )
  ) {
    return true;
  }
  if (
    joined.includes('INICIO') &&
    joined.includes('PROCESO') &&
    joined.includes('LOGRADO')
  ) {
    return true;
  }
  if (
    joined === 'TOTAL' ||
    /^TOTAL(\s+\d+)+$/.test(joined) ||
    (joined.includes('DESTACADO') && joined.includes('LOGRADO')) ||
    /^TOTAL(\s+TOTAL)*$/.test(joined) ||
    /^\d+\s+\d+(\.\d+)?%/.test(nonEmpty.join(' '))
  ) {
    return true;
  }
  // Row containing mostly percentages and summary words
  const pctCount = nonEmpty.filter((c) => /^\d+([.,]\d+)?%$/.test(c)).length;
  if (pctCount >= 2) return true;
  return false;
}

function parseExcelColRef(cellRef: string): number {
  const match = /^([A-Z]+)/i.exec(cellRef.trim());
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function normalizeZipPath(base: string, target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  if (target.startsWith('/') || cleaned.startsWith('xl/')) {
    return cleaned;
  }
  const baseParts = base.split('/').slice(0, -1);
  const targetParts = cleaned.split('/');
  for (const part of targetParts) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

function parseXml(xmlText: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const err = doc.querySelector('parsererror');
  if (err) {
    throw new Error('El archivo Excel tiene XML dañado o inválido.');
  }
  return doc;
}

function getElementsByLocalName(parent: Document | Element, localName: string): Element[] {
  const all = parent.getElementsByTagName('*');
  const result: Element[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el.localName === localName) result.push(el);
  }
  return result;
}

function readCellText(cell: Element, sharedStrings: string[]): string {
  const t = cell.getAttribute('t') || '';
  if (t === 'inlineStr') {
    const tNodes = getElementsByLocalName(cell, 't');
    return tNodes.map((n) => n.textContent ?? '').join('').trim();
  }
  const vNodes = getElementsByLocalName(cell, 'v');
  const raw = vNodes.length > 0 ? (vNodes[0].textContent ?? '').trim() : '';
  if (!raw) return '';
  if (t === 's') {
    const idx = Number.parseInt(raw, 10);
    return Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
      ? sharedStrings[idx].trim()
      : '';
  }
  if (t === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  return raw;
}

function detectHeaderRowIndex(grid: string[][]): number {
  const limit = Math.min(grid.length, 30);
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < limit; i += 1) {
    const row = grid[i];
    if (!row) continue;
    let score = 0;
    let nonEmpty = 0;
    for (const cell of row) {
      const norm = normalizeText(cell);
      if (!norm) continue;
      nonEmpty += 1;
      if (
        norm.includes('ESTUDIANTE') ||
        norm.includes('APELLIDO') ||
        norm.includes('NOMBRE') ||
        norm === 'DNI' ||
        norm.includes('DOCUMENTO') ||
        norm.includes('COD ESTUDIANTE') ||
        norm.includes('CODIGO') ||
        norm === 'GRADO' ||
        norm === 'SECCION' ||
        norm === 'AREA' ||
        norm === 'ID' ||
        /^NL\s*0?\d+$/.test(norm) ||
        norm.includes('NIVEL DE LOGRO') ||
        norm.includes('PROMEDIO') ||
        norm.includes('CALIFICACION') ||
        norm.includes('NOTA')
      ) {
        score += 3;
      }
    }
    const combined = score + (nonEmpty >= 3 ? 1 : 0);
    if (combined > bestScore) {
      bestScore = combined;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function sanitizeGridRows(rawRows: string[][]): {
  headers: string[];
  rows: string[][];
  headerRowIndex: number;
} {
  const nonEmptyRows = rawRows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmptyRows.length === 0) {
    return { headers: [], rows: [], headerRowIndex: 0 };
  }
  const headerRowIndex = detectHeaderRowIndex(nonEmptyRows);
  const rawHeader = nonEmptyRows[headerRowIndex] || [];
  let maxCols = rawHeader.length;
  for (let i = headerRowIndex + 1; i < nonEmptyRows.length; i += 1) {
    if (nonEmptyRows[i].length > maxCols) maxCols = nonEmptyRows[i].length;
  }
  const headers: string[] = [];
  for (let c = 0; c < maxCols; c += 1) {
    headers.push((rawHeader[c] ?? '').trim() || `Columna ${c + 1}`);
  }
  const dataRows = nonEmptyRows
    .slice(headerRowIndex + 1, headerRowIndex + 1 + MAX_ROWS)
    .map((r) => {
      const padded = new Array<string>(maxCols).fill('');
      for (let c = 0; c < Math.min(r.length, maxCols); c += 1) {
        padded[c] = (r[c] ?? '').trim();
      }
      return padded;
    })
    .filter((r) => r.some((c) => c.length > 0));

  return { headers, rows: dataRows, headerRowIndex };
}

export async function parseXlsxFile(file: File): Promise<ParsedSheet[]> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('El archivo supera el tamaño máximo permitido (12 MB).');
  }
  const buffer = await file.arrayBuffer();
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error(
      'No se pudo abrir el archivo Excel (.xlsx). Si es un .xls antiguo, ábrelo en Excel y guárdalo como .xlsx o .csv.'
    );
  }

  // Shared strings
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const ssDoc = parseXml(ssXml);
    const siNodes = getElementsByLocalName(ssDoc, 'si');
    for (const si of siNodes) {
      const tNodes = getElementsByLocalName(si, 't');
      sharedStrings.push(tNodes.map((n) => n.textContent ?? '').join(''));
    }
  }

  // Workbook sheets
  const wbFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!wbFile || !relsFile) {
    throw new Error('El archivo .xlsx no contiene la estructura estándar de hojas de cálculo.');
  }

  const wbDoc = parseXml(await wbFile.async('string'));
  const relsDoc = parseXml(await relsFile.async('string'));

  const relMap = new Map<string, string>();
  for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
    const id = rel.getAttribute('Id') || '';
    const target = rel.getAttribute('Target') || '';
    if (id && target) {
      relMap.set(id, normalizeZipPath('xl/workbook.xml', target));
    }
  }

  const sheetNodes = getElementsByLocalName(wbDoc, 'sheet');
  const sheets: ParsedSheet[] = [];

  for (const node of sheetNodes) {
    const name = node.getAttribute('name') || `Hoja ${sheets.length + 1}`;
    const rid =
      node.getAttribute('r:id') ||
      node.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
      '';
    const path = relMap.get(rid);
    if (!path) continue;
    const sheetZipEntry = zip.file(path);
    if (!sheetZipEntry) continue;

    const sheetDoc = parseXml(await sheetZipEntry.async('string'));
    const rowNodes = getElementsByLocalName(sheetDoc, 'row');
    const grid: string[][] = [];

    for (const rowNode of rowNodes) {
      const cells = getElementsByLocalName(rowNode, 'c');
      if (cells.length === 0) continue;
      const rowValues: string[] = [];
      let fallbackCol = 0;
      for (const cell of cells) {
        const ref = cell.getAttribute('r') || '';
        const colIdx = ref ? parseExcelColRef(ref) : fallbackCol;
        const safeCol = colIdx >= 0 ? colIdx : fallbackCol;
        if (safeCol > 200) continue;
        while (rowValues.length <= safeCol) rowValues.push('');
        rowValues[safeCol] = readCellText(cell, sharedStrings);
        fallbackCol = safeCol + 1;
      }
      grid.push(rowValues);
      if (grid.length > MAX_ROWS + 60) break;
    }

    const sanitized = sanitizeGridRows(grid);
    if (sanitized.headers.length > 0 && sanitized.rows.length > 0) {
      sheets.push({ name, ...sanitized });
    }
  }

  if (sheets.length === 0) {
    throw new Error('No se encontraron hojas con datos legibles en el archivo .xlsx.');
  }

  return sheets;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseDelimitedText(text: string, name = 'Datos pegados'): ParsedSheet {
  const cleaned = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    throw new Error('No hay filas con datos para procesar.');
  }
  const sample = lines.slice(0, Math.min(lines.length, 5)).join('\n');
  const tabCount = (sample.match(/\t/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const commaCount = (sample.match(/,/g) || []).length;

  let delimiter = '\t';
  if (tabCount === 0) {
    delimiter = semiCount >= commaCount && semiCount > 0 ? ';' : ',';
  }

  const grid = lines.slice(0, MAX_ROWS + 40).map((line) => splitDelimitedLine(line, delimiter));
  const sanitized = sanitizeGridRows(grid);
  if (sanitized.headers.length === 0 || sanitized.rows.length === 0) {
    throw new Error('Se necesita al menos una fila de encabezados y una fila de estudiantes.');
  }
  return { name, ...sanitized };
}

export async function parseCsvFile(file: File): Promise<ParsedSheet> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('El archivo supera el tamaño máximo permitido (12 MB).');
  }
  const text = await file.text();
  return parseDelimitedText(text, file.name);
}

const AREA_ALIASES: { needle: string[]; canonical: string; officialFallback?: string }[] = [
  { needle: ['MATEMATICA', 'MATE', 'MAT', '063'], canonical: 'Matemática' },
  { needle: ['COMUNICACION', 'COMU', 'COM', '017'], canonical: 'Comunicación' },
  { needle: ['CASTELLANO', 'CAST SEGNL', 'CASTELLANO COMO SEGUNDA LENGUA', '0002'], canonical: 'Castellano como segunda lengua' },
  { needle: ['INGLES', 'INGL', 'ING', '057'], canonical: 'Inglés como lengua extranjera', officialFallback: 'Inglés' },
  { needle: ['ARTE Y CULTURA', 'ART Y CULT', 'ARTE', 'ART', '0001'], canonical: 'Arte y Cultura', officialFallback: 'Arte' },
  { needle: ['CIENCIAS SOCIALES', 'CC SS', 'CCSS', 'CSOC', 'SOCIALES', '014'], canonical: 'Ciencias Sociales', officialFallback: 'Personal Social' },
  { needle: ['DPCC', 'DESARR PCC', 'DESARROLLO PERSONAL', 'CIUDADANIA Y CIVICA', '0010'], canonical: 'Desarrollo Personal, Ciudadanía y Cívica', officialFallback: 'Personal Social' },
  { needle: ['PERSONAL SOCIAL'], canonical: 'Personal Social' },
  { needle: ['EDUCACION FISICA', 'ED FISICA', 'EFIS', 'FISICA', '031'], canonical: 'Educación Física' },
  { needle: ['EDUCACION RELIGIOSA', 'ED RELIGIOSA', 'RELIGION', 'EREL', 'REL', '035'], canonical: 'Educación Religiosa', officialFallback: 'Otras' },
  { needle: ['CIENCIA Y TECNOLOGIA', 'CIENC TEC', 'CYT', 'C Y T', 'CIENCIA', '0004'], canonical: 'Ciencia y Tecnología' },
  { needle: ['EDUCACION PARA EL TRABAJO', 'EPT', 'ETRA', 'TRABAJO', '032'], canonical: 'Educación para el Trabajo', officialFallback: 'Otras' },
  { needle: ['OTRAS'], canonical: 'Otras' },
];

export function normalizeAreaName(raw: string, availableAreas: string[]): string | null {
  const norm = normalizeText(raw);
  if (!norm) return null;

  // Exact match against available areas
  for (const area of availableAreas) {
    if (normalizeText(area) === norm) return area;
  }

  const normTokens = new Set(norm.split(' ').filter(Boolean));
  const matchesAliasNeedle = (needle: string): boolean => {
    if (norm === needle) return true;
    if (needle.includes(' ')) {
      return ` ${norm} `.includes(` ${needle} `);
    }
    if (normTokens.has(needle)) return true;
    // Allow prefix match only for longer descriptive tokens (e.g. "MATEMAT" -> "MATEMATICA")
    if (norm.length >= 5 && needle.startsWith(norm)) return true;
    if (needle.length >= 5 && norm.includes(needle)) return true;
    return false;
  };

  // Known aliases with explicit official Anexo N.° 3 grouping fallback
  for (const entry of AREA_ALIASES) {
    if (entry.needle.some(matchesAliasNeedle)) {
      const match = availableAreas.find((a) => normalizeText(a) === normalizeText(entry.canonical));
      if (match) return match;
      if (entry.officialFallback) {
        const fallback = availableAreas.find(
          (a) => normalizeText(a) === normalizeText(entry.officialFallback!)
        );
        if (fallback) return fallback;
      }
    }
  }

  // Fuzzy substring match against available areas
  for (const area of availableAreas) {
    const areaNorm = normalizeText(area);
    if (areaNorm.includes(norm) || norm.includes(areaNorm)) return area;
  }

  return null;
}

export function guessColumnMapping(headers: string[], availableAreas: string[]): ColumnMapping {
  let nombreCol = -1;
  let dniCol = -1;
  let codigoCol = -1;
  let gradoCol = -1;
  let seccionCol = -1;
  let areaCol = -1;
  let notaCol = -1;
  const nlCols: number[] = [];
  const wideAreaCols: Record<string, number> = {};

  headers.forEach((h, idx) => {
    const norm = normalizeText(h);
    if (!norm) return;

    if (
      dniCol === -1 &&
      (norm === 'DNI' ||
        norm.includes('NRO DOC') ||
        norm.includes('NUM DOC') ||
        norm.includes('DOCUMENTO') ||
        norm.includes('N DOCUMENTO'))
    ) {
      dniCol = idx;
      return;
    }
    if (
      codigoCol === -1 &&
      (norm.includes('COD ESTUDIANTE') ||
        norm.includes('CODIGO ESTUDIANTE') ||
        norm.includes('CODIGO MODULAR') ||
        norm === 'CODIGO')
    ) {
      codigoCol = idx;
      return;
    }
    if (gradoCol === -1 && (norm === 'GRADO' || norm.includes('GRADO ESTUD'))) {
      gradoCol = idx;
      return;
    }
    if (seccionCol === -1 && (norm === 'SECCION' || norm.startsWith('SECC'))) {
      seccionCol = idx;
      return;
    }
    if (
      nombreCol === -1 &&
      (norm.includes('APELLIDOS Y NOMBRES') ||
        norm.includes('NOMBRES Y APELLIDOS') ||
        norm.includes('ESTUDIANTE') ||
        norm === 'NOMBRES' ||
        norm === 'NOMBRE' ||
        norm === 'ALUMNO')
    ) {
      nombreCol = idx;
      return;
    }
    if (/^NL\s*0?\d+$/.test(norm)) {
      nlCols.push(idx);
      return;
    }
    if (
      areaCol === -1 &&
      (norm === 'AREA' || norm.includes('AREA CURRICULAR') || norm === 'CURSO' || norm === 'ASIGNATURA')
    ) {
      areaCol = idx;
      return;
    }
    if (
      notaCol === -1 &&
      (norm.includes('NIVEL DE LOGRO') ||
        norm.includes('CALIFICACION') ||
        norm === 'CALIFICATIVO' ||
        norm === 'NL' ||
        norm === 'NOTA' ||
        norm === 'PROMEDIO' ||
        norm === 'CONCLUSIVO' ||
        norm === 'FINAL')
    ) {
      notaCol = idx;
      return;
    }

    // Check if header itself is an area column (wide matrix)
    const matchedArea = normalizeAreaName(h, availableAreas);
    if (matchedArea && !Object.prototype.hasOwnProperty.call(wideAreaCols, matchedArea)) {
      wideAreaCols[matchedArea] = idx;
    }
  });

  if (nombreCol === -1) {
    nombreCol = headers.findIndex((h) => normalizeText(h).includes('APELLIDO'));
  }
  if (notaCol === -1 && nlCols.length > 0) {
    notaCol = nlCols[0];
  }

  return {
    nombreCol,
    dniCol,
    codigoCol,
    gradoCol,
    seccionCol,
    areaCol,
    notaCol,
    nlCols,
    wideAreaCols,
  };
}

export function parseNivelLogroInput(raw: string): NivelLogro | null {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[,]/g, '.');
  if (!cleaned) return null;
  if (cleaned === 'EXO' || cleaned === 'EXONERADO' || cleaned === 'EX' || cleaned === '-') {
    return null;
  }
  if (VALID_NIVELES.has(cleaned as NivelLogro)) return cleaned as NivelLogro;
  const wordMatch = normalizeText(cleaned);
  if (wordMatch === 'DESTACADO' || wordMatch === 'LOGRO DESTACADO') return 'AD';
  if (wordMatch === 'ESPERADO' || wordMatch === 'LOGRO ESPERADO') return 'A';
  if (wordMatch === 'EN PROCESO' || wordMatch === 'PROCESO') return 'B';
  if (wordMatch === 'EN INICIO' || wordMatch === 'INICIO') return 'C';

  // Strict numeric check (0..20); reject literal '|' or random junk
  if (/^\d{1,2}(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (Number.isFinite(num) && num >= 0 && num <= 20) {
      return scoreToNivelLogro(cleaned);
    }
  }
  return null;
}

function isExoToken(raw: string): boolean {
  const cleaned = String(raw ?? '').trim().toUpperCase();
  return cleaned === 'EXO' || cleaned === 'EXONERADO' || cleaned === 'EXONERADA';
}

/**
 * Consolida los niveles de logro de múltiples competencias (NL 01..NL 0N) en un
 * único nivel de logro referencial para el resumen del bloque IV.
 * - Ignora vacíos y tokens EXO (sin tratarlos como error ni sobrescribir).
 * - Registra tokens inválidos (p. ej. literal '|') para auditoría.
 * - En modo 'mode' aplica moda con desempate por promedio redondeado (AD=4..C=1).
 * - En modo 'avg' aplica promedio redondeado directamente.
 */
export function aggregateAchievementLevels(
  tokens: string[],
  mode: AggregationMode = 'mode'
): {
  nota: NivelLogro | null;
  exoCount: number;
  invalidTokens: string[];
  validCount: number;
} {
  const valid: NivelLogro[] = [];
  const invalidTokens: string[] = [];
  let exoCount = 0;

  for (const rawToken of tokens) {
    const cleaned = String(rawToken ?? '').trim();
    if (!cleaned || cleaned === '-') continue;
    if (isExoToken(cleaned)) {
      exoCount += 1;
      continue;
    }
    const parsed = parseNivelLogroInput(cleaned);
    if (parsed) {
      valid.push(parsed);
    } else {
      invalidTokens.push(cleaned);
    }
  }

  if (valid.length === 0) {
    return { nota: null, exoCount, invalidTokens, validCount: 0 };
  }

  const avg = valid.reduce((sum, n) => sum + NIVEL_SCORE[n], 0) / valid.length;
  if (mode === 'avg') {
    return {
      nota: scoreToNivelFromFourScale(avg),
      exoCount,
      invalidTokens,
      validCount: valid.length,
    };
  }

  const counts = new Map<NivelLogro, number>();
  for (const n of valid) {
    counts.set(n, (counts.get(n) || 0) + 1);
  }
  let maxCount = 0;
  counts.forEach((c) => {
    if (c > maxCount) maxCount = c;
  });
  const top = Array.from(counts.entries())
    .filter(([, c]) => c === maxCount)
    .map(([n]) => n);

  if (top.length === 1) {
    return {
      nota: top[0],
      exoCount,
      invalidTokens,
      validCount: valid.length,
    };
  }

  // Tie-break by rounded mean (AD=4, A=3, B=2, C=1)
  return {
    nota: scoreToNivelFromFourScale(avg),
    exoCount,
    invalidTokens,
    validCount: valid.length,
  };
}

function getStudentNameTokens(name: string): string[] {
  return normalizeText(name)
    .split(' ')
    .filter((t) => t.length >= 2);
}

function nameSimilarityScore(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const tokensA = getStudentNameTokens(normA);
  const tokensB = getStudentNameTokens(normB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  const setB = new Set(tokensB);
  let shared = 0;
  for (const tok of tokensA) {
    if (setB.has(tok)) shared += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 ? shared / union : 0;
}

function normalizeGradeToken(raw: string): string {
  const norm = normalizeText(raw);
  if (!norm) return '';
  if (norm.startsWith('1') || norm.includes('PRIM')) return '1';
  if (norm.startsWith('2') || norm.includes('SEG')) return '2';
  if (norm.startsWith('3') || norm.includes('TERC')) return '3';
  if (norm.startsWith('4') || norm.includes('CUART')) return '4';
  if (norm.startsWith('5') || norm.includes('QUINT')) return '5';
  return norm;
}

function normalizeSectionToken(raw: string): string {
  const norm = normalizeText(raw);
  if (!norm) return '';
  // Take single letter or last word if "SECCION A"
  const parts = norm.split(' ');
  return parts[parts.length - 1];
}

function findMatchingStudent(
  students: StudentRecord[],
  rawDni: string,
  rawCodigo: string,
  rawName: string,
  rawGrado = '',
  rawSeccion = ''
): { student: StudentRecord; matchedBy: 'dni' | 'codigo' | 'name' | 'grado_seccion_name' } | null {
  const normDni = extractNormalizedDni(rawDni);
  const normCod = normalizeIdentifier(rawCodigo);
  const codAsDni = extractNormalizedDni(rawCodigo);

  // 1. Primary key: normalized DNI (exact 8 digits or leading-zero stripped from Cód. Estudiante)
  if (normDni || codAsDni) {
    const byDni = students.find((s) => {
      const sDni = extractNormalizedDni(s.dni || '');
      if (!sDni) return false;
      return (normDni && sDni === normDni) || (codAsDni && sDni === codAsDni);
    });
    if (byDni) return { student: byDni, matchedBy: 'dni' };
  }

  // 2. Primary key: normalized Cód. Estudiante (strips spurious leading zeros)
  if (normCod) {
    const byCod = students.find((s) => {
      const sCod = normalizeIdentifier(s.codigoEstudiante || '');
      if (!sCod) return false;
      return sCod === normCod;
    });
    if (byCod) return { student: byCod, matchedBy: 'codigo' };

    // Cross-match Cód. Estudiante stripped against stored DNI stripped
    const byCodDni = students.find((s) => {
      const sDni = normalizeIdentifier(s.dni || '');
      return Boolean(sDni) && sDni === normCod;
    });
    if (byCodDni) return { student: byCodDni, matchedBy: 'dni' };
  }

  // 3. Fallback: Grado + Sección + Nombres (strict check when grade/section present)
  const normGrado = normalizeGradeToken(rawGrado);
  const normSeccion = normalizeSectionToken(rawSeccion);
  if (rawName && (normGrado || normSeccion)) {
    let bestPoolStudent: StudentRecord | null = null;
    let bestPoolScore = 0;
    const pool = students.filter((s) => {
      const ext = s as StudentRecord & { grado?: string; seccion?: string };
      const sGrado = normalizeGradeToken(ext.grado || '');
      const sSeccion = normalizeSectionToken(ext.seccion || '');
      if (normGrado && sGrado && normGrado !== sGrado) return false;
      if (normSeccion && sSeccion && normSeccion !== sSeccion) return false;
      return true;
    });
    for (const s of pool) {
      const score = nameSimilarityScore(rawName, s.name);
      if (score > bestPoolScore) {
        bestPoolScore = score;
        bestPoolStudent = s;
      }
    }
    if (bestPoolStudent && bestPoolScore >= 0.72) {
      return { student: bestPoolStudent, matchedBy: 'grado_seccion_name' };
    }
  }

  // 4. General name fallback within active classroom students
  if (!rawName) return null;
  let bestStudent: StudentRecord | null = null;
  let bestScore = 0;
  for (const s of students) {
    const score = nameSimilarityScore(rawName, s.name);
    if (score > bestScore) {
      bestScore = score;
      bestStudent = s;
    }
  }
  if (bestStudent && bestScore >= 0.72) {
    return { student: bestStudent, matchedBy: 'name' };
  }
  return null;
}

/**
 * Detecta si un archivo Excel cargado corresponde al formato multi-hoja
 * "Consolidado de Registro de Notas - NL por Área" de SIAGIE 2026.
 */
export function detectSiagieConsolidado(sheets: ParsedSheet[]): SiagieConsolidadoDetection {
  let hasResumen = false;
  let hasTrasladados = false;
  const areaSheets: SiagieConsolidadoSheetInfo[] = [];
  const skippedSheets: { name: string; reason: string }[] = [];
  const transversalSheets: string[] = [];
  const gradesSet = new Set<string>();
  const sectionsSet = new Set<string>();

  for (const sheet of sheets) {
    if (isTrasladadosSheet(sheet.name)) {
      hasTrasladados = true;
      skippedSheets.push({ name: sheet.name, reason: 'Hoja de trasladados (excluida)' });
      continue;
    }
    if (isResumenSheet(sheet.name)) {
      hasResumen = true;
      skippedSheets.push({ name: sheet.name, reason: 'Hoja Resumen (solo informativa)' });
      continue;
    }
    const resolved = resolveSiagieSheetArea(sheet.name);
    if (!resolved) {
      continue;
    }
    const nlCols: number[] = [];
    let gradoCol = -1;
    let seccionCol = -1;
    sheet.headers.forEach((h, idx) => {
      const norm = normalizeText(h);
      if (/^NL\s*0?\d+$/.test(norm)) nlCols.push(idx);
      if (gradoCol === -1 && norm === 'GRADO') gradoCol = idx;
      if (seccionCol === -1 && norm === 'SECCION') seccionCol = idx;
    });

    if (resolved.mapped === 'SKIP') {
      skippedSheets.push({
        name: sheet.name,
        reason: 'Área opcional sin registros (CAST SEGNL)',
      });
    } else if (resolved.mapped === 'TRANSVERSAL') {
      transversalSheets.push(sheet.name);
      skippedSheets.push({
        name: sheet.name,
        reason: 'Competencia transversal (no se fusiona en áreas curriculares)',
      });
    }

    // Collect detected grades and sections from non-summary rows
    for (const row of sheet.rows.slice(0, 800)) {
      if (isTrailingSummaryRow(row)) continue;
      if (gradoCol >= 0 && row[gradoCol]?.trim()) {
        gradesSet.add(row[gradoCol].trim().toUpperCase());
      }
      if (seccionCol >= 0 && row[seccionCol]?.trim()) {
        sectionsSet.add(row[seccionCol].trim().toUpperCase());
      }
    }

    areaSheets.push({
      name: sheet.name,
      code: resolved.code,
      mappedArea: resolved.mapped,
      rowCount: sheet.rows.length,
      nlCols,
    });
  }

  const curriculumSheets = areaSheets.filter(
    (s) => s.mappedArea !== 'SKIP' && s.mappedArea !== 'TRANSVERSAL' && s.nlCols.length > 0
  );

  return {
    isConsolidado: curriculumSheets.length >= 2 || (hasResumen && areaSheets.length >= 1),
    hasResumen,
    hasTrasladados,
    areaSheets,
    skippedSheets,
    transversalSheets,
    gradesDetected: Array.from(gradesSet).sort(),
    sectionsDetected: Array.from(sectionsSet).sort(),
  };
}

/**
 * Procesa nativamente un Consolidado multi-hoja SIAGIE 2026 con hoja "Resumen"
 * y columnas NL 01..NL 0N, respetando el candado de área de Docente de área,
 * omitiendo trasladados, 0002-CAST SEGNL, transversales y cuadros resumen finales.
 */
export function buildConsolidadoMatches(
  sheets: ParsedSheet[],
  students: StudentRecord[],
  opts: {
    availableAreas: string[];
    restrictedArea?: string | 'ALL';
    aggregationMode?: AggregationMode;
    activeGrado?: string;
    activeSeccion?: string;
  }
): SiagieConsolidadoResult {
  const detection = detectSiagieConsolidado(sheets);
  const mode: AggregationMode = opts.aggregationMode || 'mode';
  const normActiveGrado = normalizeGradeToken(opts.activeGrado || '');
  const normActiveSeccion = normalizeSectionToken(opts.activeSeccion || '');

  const matched: SiagieMatchedRow[] = [];
  const unmatched: SiagieUnmatchedRow[] = [];
  let skippedOutOfScope = 0;

  const uniqueStudents = new Set<string>();
  const affectedAreasSet = new Set<string>();
  const exoStudentsSet = new Set<string>();
  let totalDataRows = 0;
  let trailingSummaryRowsSkipped = 0;
  let exoCellsCount = 0;
  let blankCellsCount = 0;
  let sectionFilteredOut = 0;
  let castSegnlSkipped = false;
  const invalidTokens: SiagieConsolidadoAudit['invalidTokens'] = [];
  const areaStats: SiagieConsolidadoAudit['areaStats'] = {};

  for (const sheet of sheets) {
    if (isTrasladadosSheet(sheet.name) || isResumenSheet(sheet.name)) continue;
    const resolved = resolveSiagieSheetArea(sheet.name);
    if (!resolved) continue;

    if (resolved.mapped === 'SKIP') {
      castSegnlSkipped = true;
      continue;
    }
    if (resolved.mapped === 'TRANSVERSAL') {
      continue;
    }

    const canonicalArea =
      normalizeAreaName(resolved.mapped, opts.availableAreas) || resolved.mapped;

    // Area scope lock for Docente de área
    if (opts.restrictedArea && opts.restrictedArea !== 'ALL') {
      if (canonicalArea !== opts.restrictedArea) {
        skippedOutOfScope += 1;
        continue;
      }
    }

    if (!areaStats[canonicalArea]) {
      areaStats[canonicalArea] = {
        rows: 0,
        matched: 0,
        exoStudents: 0,
        blankOnlyStudents: 0,
        invalidTokensCount: 0,
      };
    }

    const mapping = guessColumnMapping(sheet.headers, opts.availableAreas);
    const nlCols =
      mapping.nlCols.length > 0
        ? mapping.nlCols
        : mapping.notaCol >= 0
        ? [mapping.notaCol]
        : [];

    if (nlCols.length === 0) continue;

    const sheetExoStudents = new Set<string>();

    sheet.rows.forEach((row, idx) => {
      if (isTrailingSummaryRow(row)) {
        trailingSummaryRowsSkipped += 1;
        return;
      }

      const rawGrado = mapping.gradoCol >= 0 ? (row[mapping.gradoCol] || '').trim() : '';
      const rawSeccion = mapping.seccionCol >= 0 ? (row[mapping.seccionCol] || '').trim() : '';
      const rawCodigo = mapping.codigoCol >= 0 ? (row[mapping.codigoCol] || '').trim() : '';
      const rawDni = mapping.dniCol >= 0 ? (row[mapping.dniCol] || '').trim() : '';
      const rawName = mapping.nombreCol >= 0 ? (row[mapping.nombreCol] || '').trim() : '';

      // Skip blank structural rows without student name and ID
      if (!rawName && !rawCodigo && !rawDni) return;

      // Apply optional active grade/section filter
      if (normActiveGrado && rawGrado) {
        const rowGrado = normalizeGradeToken(rawGrado);
        if (rowGrado && rowGrado !== normActiveGrado) {
          sectionFilteredOut += 1;
          return;
        }
      }
      if (normActiveSeccion && rawSeccion) {
        const rowSeccion = normalizeSectionToken(rawSeccion);
        if (rowSeccion && rowSeccion !== normActiveSeccion) {
          sectionFilteredOut += 1;
          return;
        }
      }

      totalDataRows += 1;
      areaStats[canonicalArea].rows += 1;

      const tokens = nlCols.map((c) => (row[c] ?? '').trim());
      for (const t of tokens) {
        if (!t) blankCellsCount += 1;
      }

      const agg = aggregateAchievementLevels(tokens, mode);
      if (agg.exoCount > 0) {
        exoCellsCount += agg.exoCount;
        const exoKey = normalizeIdentifier(rawCodigo) || normalizeIdentifier(rawDni) || normalizeText(rawName);
        if (exoKey) {
          exoStudentsSet.add(exoKey);
          sheetExoStudents.add(exoKey);
        }
      }
      if (agg.invalidTokens.length > 0) {
        areaStats[canonicalArea].invalidTokensCount += agg.invalidTokens.length;
        nlCols.forEach((c) => {
          const val = (row[c] ?? '').trim();
          if (val && val !== '-' && !isExoToken(val) && !parseNivelLogroInput(val)) {
            invalidTokens.push({
              sheetName: sheet.name,
              rowIndex: idx + 1,
              rawName,
              token: val,
              column: sheet.headers[c] || `Col ${c + 1}`,
            });
          }
        });
      }

      if (!agg.nota) {
        if (agg.exoCount === 0) {
          areaStats[canonicalArea].blankOnlyStudents += 1;
        }
        return;
      }

      const found = findMatchingStudent(
        students,
        rawDni,
        rawCodigo,
        rawName,
        rawGrado,
        rawSeccion
      );

      if (!found) {
        unmatched.push({
          rowIndex: idx + 1,
          sheetName: sheet.name,
          rawName,
          rawDni,
          rawCodigo,
          grado: rawGrado,
          seccion: rawSeccion,
          area: canonicalArea,
          rawValue: tokens.filter(Boolean).join(', '),
          reason: 'No coincide con ningún estudiante de esta aula',
        });
        return;
      }

      uniqueStudents.add(found.student.id);
      affectedAreasSet.add(canonicalArea);
      areaStats[canonicalArea].matched += 1;

      matched.push({
        rowIndex: idx + 1,
        sheetName: sheet.name,
        studentId: found.student.id,
        studentName: found.student.name,
        rawName,
        rawDni,
        rawCodigo,
        grado: rawGrado,
        seccion: rawSeccion,
        area: canonicalArea,
        nota: agg.nota,
        rawValue: tokens.filter(Boolean).join(', '),
        matchedBy: found.matchedBy,
        competenciasCount: agg.validCount,
        exoCount: agg.exoCount,
        invalidTokens: agg.invalidTokens.length > 0 ? agg.invalidTokens : undefined,
      });
    });

    areaStats[canonicalArea].exoStudents = sheetExoStudents.size;
  }

  return {
    matched,
    unmatched,
    skippedOutOfScope,
    uniqueStudentsCount: uniqueStudents.size,
    affectedAreas: Array.from(affectedAreasSet),
    detection,
    audit: {
      totalDataRows,
      trailingSummaryRowsSkipped,
      castSegnlSkipped,
      transversalSheetsSkipped: detection.transversalSheets,
      exoCellsCount,
      exoStudentsCount: exoStudentsSet.size,
      blankCellsCount,
      invalidTokens,
      sectionFilteredOut,
      trasladadosSkipped: detection.hasTrasladados,
      areaStats,
    },
  };
}

export function matchSiagieRows(
  sheet: ParsedSheet,
  mapping: ColumnMapping,
  students: StudentRecord[],
  opts: {
    mode: 'auto' | 'wide' | 'long';
    availableAreas: string[];
    defaultArea?: string;
    restrictedArea?: string | 'ALL';
    aggregationMode?: AggregationMode;
    activeGrado?: string;
    activeSeccion?: string;
  }
): SiagieMatchSummary {
  const matched: SiagieMatchedRow[] = [];
  const unmatched: SiagieUnmatchedRow[] = [];
  let skippedOutOfScope = 0;

  const wideEntries = Object.entries(mapping.wideAreaCols).filter(([, colIdx]) => colIdx >= 0);
  const useWide = opts.mode === 'wide' || (opts.mode === 'auto' && wideEntries.length > 0);
  const normActiveGrado = normalizeGradeToken(opts.activeGrado || '');
  const normActiveSeccion = normalizeSectionToken(opts.activeSeccion || '');

  const uniqueStudents = new Set<string>();
  const affectedAreasSet = new Set<string>();

  sheet.rows.forEach((row, idx) => {
    if (isTrailingSummaryRow(row)) return;

    const rawDni = mapping.dniCol >= 0 ? (row[mapping.dniCol] || '').trim() : '';
    const rawCodigo = mapping.codigoCol >= 0 ? (row[mapping.codigoCol] || '').trim() : '';
    const rawName = mapping.nombreCol >= 0 ? (row[mapping.nombreCol] || '').trim() : '';
    const rawGrado = mapping.gradoCol >= 0 ? (row[mapping.gradoCol] || '').trim() : '';
    const rawSeccion = mapping.seccionCol >= 0 ? (row[mapping.seccionCol] || '').trim() : '';

    if (!rawDni && !rawCodigo && !rawName) return;

    if (normActiveGrado && rawGrado && normalizeGradeToken(rawGrado) !== normActiveGrado) {
      return;
    }
    if (normActiveSeccion && rawSeccion && normalizeSectionToken(rawSeccion) !== normActiveSeccion) {
      return;
    }

    const found = findMatchingStudent(
      students,
      rawDni,
      rawCodigo,
      rawName,
      rawGrado,
      rawSeccion
    );

    if (useWide) {
      let hadAnyValue = false;
      for (const [areaName, colIdx] of wideEntries) {
        const rawVal = (row[colIdx] || '').trim();
        if (!rawVal || isExoToken(rawVal)) continue;
        hadAnyValue = true;

        if (opts.restrictedArea && opts.restrictedArea !== 'ALL' && areaName !== opts.restrictedArea) {
          skippedOutOfScope += 1;
          continue;
        }
        const nota = parseNivelLogroInput(rawVal);
        if (!nota) continue;

        if (!found) {
          unmatched.push({
            rowIndex: idx + 1,
            sheetName: sheet.name,
            rawName,
            rawDni,
            rawCodigo,
            grado: rawGrado,
            seccion: rawSeccion,
            area: areaName,
            rawValue: rawVal,
            reason: 'No coincide con ningún estudiante de esta aula',
          });
          continue;
        }
        uniqueStudents.add(found.student.id);
        affectedAreasSet.add(areaName);
        matched.push({
          rowIndex: idx + 1,
          sheetName: sheet.name,
          studentId: found.student.id,
          studentName: found.student.name,
          rawName,
          rawDni,
          rawCodigo,
          grado: rawGrado,
          seccion: rawSeccion,
          area: areaName,
          nota,
          rawValue: rawVal,
          matchedBy: found.matchedBy,
        });
      }
      if (!found && hadAnyValue && wideEntries.length === 0) {
        unmatched.push({
          rowIndex: idx + 1,
          sheetName: sheet.name,
          rawName,
          rawDni,
          rawCodigo,
          grado: rawGrado,
          seccion: rawSeccion,
          area: '-',
          rawValue: '-',
          reason: 'No coincide con ningún estudiante de esta aula',
        });
      }
      return;
    }

    // Long mode (or single-sheet with NL 01..NL 0N columns)
    const rawArea = mapping.areaCol >= 0 ? (row[mapping.areaCol] || '').trim() : '';
    const sheetResolved = resolveSiagieSheetArea(sheet.name);
    const areaCandidate =
      rawArea ||
      opts.defaultArea ||
      (sheetResolved && sheetResolved.mapped !== 'SKIP' && sheetResolved.mapped !== 'TRANSVERSAL'
        ? sheetResolved.mapped
        : '');
    const areaName =
      (opts.restrictedArea && opts.restrictedArea !== 'ALL'
        ? rawArea
          ? normalizeAreaName(rawArea, opts.availableAreas)
          : opts.restrictedArea
        : normalizeAreaName(areaCandidate, opts.availableAreas)) || '';

    const nlIndices =
      mapping.nlCols.length > 0
        ? mapping.nlCols
        : mapping.notaCol >= 0
        ? [mapping.notaCol]
        : [];
    const tokens = nlIndices.map((c) => (row[c] ?? '').trim());
    const agg = aggregateAchievementLevels(tokens, opts.aggregationMode || 'mode');
    const rawVal = tokens.filter(Boolean).join(', ');
    if (!agg.nota) return;

    if (!areaName) {
      unmatched.push({
        rowIndex: idx + 1,
        sheetName: sheet.name,
        rawName,
        rawDni,
        rawCodigo,
        grado: rawGrado,
        seccion: rawSeccion,
        area: rawArea || '(sin área)',
        rawValue: rawVal,
        reason: 'Área no reconocida en esta aula',
      });
      return;
    }

    if (opts.restrictedArea && opts.restrictedArea !== 'ALL' && areaName !== opts.restrictedArea) {
      skippedOutOfScope += 1;
      return;
    }

    if (!found) {
      unmatched.push({
        rowIndex: idx + 1,
        sheetName: sheet.name,
        rawName,
        rawDni,
        rawCodigo,
        grado: rawGrado,
        seccion: rawSeccion,
        area: areaName,
        rawValue: rawVal,
        reason: 'No coincide con ningún estudiante de esta aula',
      });
      return;
    }

    uniqueStudents.add(found.student.id);
    affectedAreasSet.add(areaName);
    matched.push({
      rowIndex: idx + 1,
      sheetName: sheet.name,
      studentId: found.student.id,
      studentName: found.student.name,
      rawName,
      rawDni,
      rawCodigo,
      grado: rawGrado,
      seccion: rawSeccion,
      area: areaName,
      nota: agg.nota,
      rawValue: rawVal,
      matchedBy: found.matchedBy,
      competenciasCount: agg.validCount,
      exoCount: agg.exoCount,
      invalidTokens: agg.invalidTokens.length > 0 ? agg.invalidTokens : undefined,
    });
  });

  return {
    matched,
    unmatched,
    skippedOutOfScope,
    uniqueStudentsCount: uniqueStudents.size,
    affectedAreas: Array.from(affectedAreasSet),
  };
}

/**
 * Aplica coincidencias SIAGIE exclusivamente como borrador del bloque IV
 * (áreas/niveles de logro) y completa DNI / Código de Estudiante en el bloque I
 * únicamente cuando están vacíos. Nunca sobrescribe II-III, V-VI, VII ni VIII.
 */
export function applySiagieMatchesToStudents(
  students: StudentRecord[],
  matches: SiagieMatchedRow[],
  opts: { fillDefaultDescIfEmpty: boolean; saveDniIfEmpty: boolean }
): StudentRecord[] {
  const byStudent = new Map<string, SiagieMatchedRow[]>();
  for (const m of matches) {
    const arr = byStudent.get(m.studentId) || [];
    arr.push(m);
    byStudent.set(m.studentId, arr);
  }

  return students.map((student) => {
    const rows = byStudent.get(student.id);
    if (!rows || rows.length === 0) return student;

    const nextAreasLogros = { ...(student.areasLogros || {}) };
    let nextDni = student.dni;
    let nextCodigo = student.codigoEstudiante;

    for (const r of rows) {
      if (opts.saveDniIfEmpty) {
        if (!nextDni || !nextDni.trim()) {
          const cleanDni =
            extractNormalizedDni(r.rawDni || '') ||
            extractNormalizedDni(r.rawCodigo || '');
          if (cleanDni) nextDni = cleanDni;
        }
        if (!nextCodigo || !nextCodigo.trim()) {
          const cleanCodigo = String(r.rawCodigo || '').trim().slice(0, 24);
          if (cleanCodigo) nextCodigo = cleanCodigo;
        }
      }

      const existing = nextAreasLogros[r.area] || { nota: '' as const, descripcion: '' };
      let nextDesc = existing.descripcion || '';
      if (opts.fillDefaultDescIfEmpty && !nextDesc.trim()) {
        nextDesc = getAreaDefaultDescription(r.area, r.nota);
      }
      nextAreasLogros[r.area] = {
        ...existing,
        nota: r.nota,
        descripcion: nextDesc,
      };
    }

    return {
      ...student,
      dni: nextDni,
      codigoEstudiante: nextCodigo,
      areasLogros: nextAreasLogros,
    };
  });
}
