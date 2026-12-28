/**
 * Pipeline CLI de normalización, auditoría y precarga SIAGIE 2026 -> Anexo N.° 3 (I.E.E. "San Ramón")
 *
 * - Cero dependencias vulnerables (usa JSZip + parser XML liviano en Node/Bun; NO usa xlsx@0.18.5).
 * - Solo lee credenciales desde variables de entorno (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`).
 * - Modo seguro por defecto (`--dry-run`). En `--apply` crea respaldo previo local y en Redis
 *   (`sanramon:backup:<timestamp>:<id>`, TTL 30 días) antes de fusionar.
 * - Aislamiento estricto de roles: SOLO escribe borrador parcial en Bloque IV (`areasLogros`) y
 *   completa `dni` / `codigoEstudiante` vacíos del Bloque I; jamás sobrescribe II-III, V-VI, VII ni VIII.
 *
 * Uso:
 *   npx tsx scripts/import-siagie-2026.ts \
 *     --padron "./GENERAL ESTUDIANTES 2026 SIAGIE.xlsx" \
 *     --consolidados "./Consolidado_PRIMERO_CUARTO-BIMESTRE-2026.xlsx,./Consolidado_PRIMERO_CUARTO-BIMESTRE-2026 (1).xlsx,./Consolidado_SEGUNDO_CUARTO-BIMESTRE-2026.xlsx,..." \
 *     --out-dir ".siagie-out" \
 *     --agg mode \
 *     --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';

type NivelLogro = 'AD' | 'A' | 'B' | 'C';
type AggregationMode = 'mode' | 'avg';

interface ParsedSheet {
  name: string;
  rows: string[][];
}

interface PadronStudent {
  grado: string;
  seccion: string;
  dni: string;
  codigoEstudiante: string;
  nombres: string;
  nombreKey: string;
  idInterno: string;
  fechaNacimiento: string;
  edad: string;
  conQuienVive: string;
  estadoMatricula: string;
  isTrasladado: boolean;
  sourceSheet: string;
  rowIndex: number;
}

interface ConsolidadoGradeRecord {
  grado: string;
  seccion: string;
  idInterno: string;
  codigoRaw: string;
  codigoNorm: string;
  dniNorm: string;
  nombres: string;
  nombreKey: string;
  sheetName: string;
  areaCode: string;
  mappedArea: string;
  rowIndex: number;
  nlTokens: string[];
  aggregatedNota: NivelLogro | null;
  exoCount: number;
  blankCount: number;
  invalidTokens: { column: string; token: string }[];
}

interface SheetCoverageInfo {
  sheetName: string;
  areaCode: string;
  mappedArea: string;
  status: 'mapped' | 'transversal' | 'skipped_cast' | 'unrecognized';
  nlColumns: string[];
  studentRows: number;
  gradedCells: number;
}

interface AreaIndexEntry {
  grado: string;
  gradoLabel: string;
  seccion: string;
  area: string;
  sourceSheets: string[];
  totalStudents: number;
  gradedCount: number;
  students: {
    dni?: string;
    codigoEstudiante?: string;
    nombres: string;
    nota: NivelLogro | null;
    sourceSheets: string[];
  }[];
}

interface DuplicateComparison {
  grado: string;
  keptFile: string;
  discardedFile: string;
  keptSha256: string;
  discardedSha256: string;
  keptGradedCells: number;
  discardedGradedCells: number;
  cellDiffCount: number;
  sampleDiffs: { sheet: string; seccion: string; key: string; col: string; discarded: string; kept: string }[];
}

interface ClassroomPayload {
  id: string;
  grado: string;
  gradoLabel: string;
  seccion: string;
  anio: string;
  students: {
    dni?: string;
    codigoEstudiante?: string;
    nombres: string;
    fechaNacimiento?: string;
    edad?: string;
    conQuienVive?: string;
    areasLogros: Record<string, { nota: NivelLogro }>;
    matchedBy: 'dni' | 'codigo' | 'grado_seccion_name' | 'consolidado_only' | 'padron_only';
    warnings?: string[];
  }[];
  areaIndex?: Record<
    string,
    {
      dni?: string;
      codigoEstudiante?: string;
      nombres: string;
      nota: NivelLogro | null;
      sourceSheets: string[];
    }[]
  >;
}

const VALID_NOTAS = new Set<string>(['AD', 'A', 'B', 'C']);

const SIAGIE_AREA_MAP: Record<string, string | 'SKIP' | 'TRANSVERSAL'> = {
  '0001': 'Arte y Cultura',
  '001': 'Arte y Cultura',
  '0002': 'SKIP', // CAST SEGNL (no aplica / 100% vacío)
  '002': 'SKIP',
  '0004': 'Ciencia y Tecnología',
  '004': 'Ciencia y Tecnología',
  '0010': 'Personal Social', // DPCC agrupado para Anexo 3 (2 hojas)
  '010': 'Personal Social',
  '014': 'Personal Social', // CCSS agrupado para Anexo 3 (2 hojas)
  '0014': 'Personal Social',
  '017': 'Comunicación',
  '0017': 'Comunicación',
  '031': 'Educación Física',
  '0031': 'Educación Física',
  '032': 'Otras', // EPT -> Otras
  '0032': 'Otras',
  '035': 'Otras', // EREL -> Otras
  '0035': 'Otras',
  '057': 'Inglés como lengua extranjera',
  '0057': 'Inglés como lengua extranjera',
  '063': 'Matemática',
  '0063': 'Matemática',
  '0006': 'TRANSVERSAL', // DESEN TIC
  '006': 'TRANSVERSAL',
  '0007': 'TRANSVERSAL', // GEST AUTO
  '007': 'TRANSVERSAL',
};

const GRADO_LABELS: Record<string, string> = {
  PRIMERO: '1.° de Secundaria',
  SEGUNDO: '2.° de Secundaria',
  TERCERO: '3.° de Secundaria',
  CUARTO: '4.° de Secundaria',
  QUINTO: '5.° de Secundaria',
};

const GRADE_SCORE: Record<NivelLogro, number> = { AD: 4, A: 3, B: 2, C: 1 };
const SCORE_TO_GRADE: Record<number, NivelLogro> = { 4: 'AD', 3: 'A', 2: 'B', 1: 'C' };

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

function getAttr(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(tag);
  return m ? decodeXmlEntities(m[1]) : '';
}

function colRefToIndex(ref: string): number {
  const letters = /^([A-Z]+)/i.exec(ref)?.[1]?.toUpperCase() || '';
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function extractInlineOrPlainText(xml: string): string {
  const parts: string[] = [];
  const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
  let m: RegExpExecArray | null;
  while ((m = tRe.exec(xml)) !== null) {
    parts.push(decodeXmlEntities(m[1]));
  }
  return parts.join('');
}

async function parseXlsxFileNode(filePath: string): Promise<ParsedSheet[]> {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);

  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
    let si: RegExpExecArray | null;
    while ((si = siRe.exec(ssXml)) !== null) {
      sharedStrings.push(extractInlineOrPlainText(si[1]));
    }
  }

  const wbFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!wbFile || !relsFile) {
    throw new Error(`El archivo ${filePath} no parece ser un libro .xlsx válido.`);
  }
  const wbXml = await wbFile.async('string');
  const relsXml = await relsFile.async('string');

  const ridToTarget = new Map<string, string>();
  const relRe = /<Relationship\b[^>]*>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = relRe.exec(relsXml)) !== null) {
    const id = getAttr(rm[0], 'Id');
    const target = getAttr(rm[0], 'Target');
    if (id && target) {
      const normalized = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`;
      ridToTarget.set(id, normalized);
    }
  }

  const sheetsMeta: { name: string; target: string }[] = [];
  const sheetRe = /<sheet\b[^>]*>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    const name = getAttr(sm[0], 'name');
    const rid = getAttr(sm[0], 'r:id') || getAttr(sm[0], 'id');
    const target = ridToTarget.get(rid);
    if (name && target) {
      sheetsMeta.push({ name, target });
    }
  }

  const parsedSheets: ParsedSheet[] = [];
  for (const meta of sheetsMeta) {
    const sheetFile = zip.file(meta.target);
    if (!sheetFile) continue;
    const xml = await sheetFile.async('string');
    const rows: string[][] = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(xml)) !== null) {
      const rowXml = rowMatch[1];
      const rowArr: string[] = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowXml)) !== null) {
        const attrs = cellMatch[1] ?? cellMatch[3] ?? '';
        const body = cellMatch[2] ?? '';
        const ref = getAttr(attrs, 'r');
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
        const type = getAttr(attrs, 't');
        let value = '';
        if (type === 'inlineStr') {
          value = extractInlineOrPlainText(body);
        } else {
          const vMatch = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i.exec(body);
          if (vMatch) {
            const rawV = decodeXmlEntities(vMatch[1]).trim();
            if (type === 's') {
              const sIdx = Number(rawV);
              value = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
            } else {
              value = rawV;
            }
          }
        }
        while (rowArr.length < colIdx) rowArr.push('');
        rowArr[colIdx] = value.trim();
      }
      if (rowArr.some((c) => c !== '')) {
        rows.push(rowArr);
      }
    }
    parsedSheets.push({ name: meta.name, rows });
  }
  return parsedSheets;
}

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeHeader(s: string): string {
  return stripAccents(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function normalizeNameKey(s: string): string {
  return stripAccents(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function normalizeIdentifier(raw: string): string {
  const cleaned = String(raw || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!cleaned) return '';
  const stripped = cleaned.replace(/^0+/, '');
  return stripped || '0';
}

function extractDni(raw: string): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 8) return digits;
  const trimmed = digits.replace(/^0+/, '');
  if (trimmed.length === 8) return trimmed;
  if (digits.length === 14 && /^0{6}\d{8}$/.test(digits)) return digits.slice(6);
  return '';
}

function parseFechaNacimiento(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';

  // Serial numérico de fecha Excel (epoch 1899-12-30 UTC)
  if (/^\d{4,6}(?:\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (Number.isFinite(serial) && serial >= 32000 && serial <= 60000) {
      const utcMs = Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000;
      const d = new Date(utcMs);
      const y = d.getUTCFullYear();
      if (y >= 1995 && y <= 2026) {
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    }
    return '';
  }

  // DD/MM/YYYY o DD-MM-YYYY
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    if (year >= 1995 && year <= 2026 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return '';
  }

  // YYYY-MM-DD o YYYY/MM/DD (con o sin hora)
  m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year >= 1995 && year <= 2026 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return '';
  }

  return '';
}

function computeEdadFromFecha(fechaIso: string, referenceYear: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fechaIso || '').trim());
  if (!m) return '';
  const birthYear = Number(m[1]);
  const birthMonth = Number(m[2]);
  const birthDay = Number(m[3]);
  const now = new Date();
  const refYear = Number.isFinite(referenceYear) ? referenceYear : now.getUTCFullYear();
  const refMonth = refYear === now.getUTCFullYear() ? now.getUTCMonth() + 1 : 12;
  const refDay = refYear === now.getUTCFullYear() ? now.getUTCDate() : 31;
  let age = refYear - birthYear;
  if (refMonth < birthMonth || (refMonth === birthMonth && refDay < birthDay)) {
    age -= 1;
  }
  return age >= 5 && age <= 25 ? String(age) : '';
}

function extractEdad(rawEdad: string, fechaIso: string, referenceYear: number): string {
  const cleaned = String(rawEdad || '').replace(/[^\d]/g, '');
  if (cleaned) {
    const n = Number(cleaned);
    if (Number.isInteger(n) && n >= 5 && n <= 25) return String(n);
  }
  return computeEdadFromFecha(fechaIso, referenceYear);
}

function normalizeGrado(raw: string): string {
  const up = stripAccents(raw).toUpperCase().trim();
  if (up.includes('PRIMERO') || /\b1\b/.test(up) || up.startsWith('1°') || up.startsWith('1ER')) return 'PRIMERO';
  if (up.includes('SEGUNDO') || /\b2\b/.test(up) || up.startsWith('2°') || up.startsWith('2DO')) return 'SEGUNDO';
  if (up.includes('TERCERO') || /\b3\b/.test(up) || up.startsWith('3°') || up.startsWith('3ER')) return 'TERCERO';
  if (up.includes('CUARTO') || /\b4\b/.test(up) || up.startsWith('4°') || up.startsWith('4TO')) return 'CUARTO';
  if (up.includes('QUINTO') || /\b5\b/.test(up) || up.startsWith('5°') || up.startsWith('5TO')) return 'QUINTO';
  return up;
}

function normalizeSeccion(raw: string): string {
  const up = stripAccents(raw).toUpperCase().trim();
  const m = /^[A-Z]+$/.exec(up) || /SECCI[OÓ]N\s*["']?([A-Z]+)["']?/i.exec(up);
  return m ? (m[1] || m[0]).toUpperCase() : up;
}

function resolveSheetCodeAndArea(sheetName: string): { code: string; mapped: string | 'SKIP' | 'TRANSVERSAL' | null } {
  const m = /^(\d{3,4})\s*[-_]/.exec(sheetName.trim());
  if (!m) return { code: '', mapped: null };
  const code = m[1];
  return { code, mapped: SIAGIE_AREA_MAP[code] ?? null };
}

function isTrailingSummaryRow(row: string[]): boolean {
  const joined = normalizeHeader(row.join(' '));
  if (!joined) return true;
  if (/^0\d\s+/.test(joined)) return true;
  if (joined.includes('INICIO') && joined.includes('PROCESO') && joined.includes('LOGRADO')) return true;
  if (joined.startsWith('TOTAL') && joined.includes('DESTACADO')) return true;
  return false;
}

function aggregateLevels(rawTokens: string[], mode: AggregationMode): {
  nota: NivelLogro | null;
  exoCount: number;
  blankCount: number;
  invalidTokens: string[];
} {
  let exoCount = 0;
  let blankCount = 0;
  const invalidTokens: string[] = [];
  const valid: NivelLogro[] = [];

  for (const raw of rawTokens) {
    const t = String(raw ?? '').trim().toUpperCase();
    if (!t) {
      blankCount++;
      continue;
    }
    if (t === 'EXO' || t === 'EXONERADO' || t === 'EXONERADA') {
      exoCount++;
      continue;
    }
    if (VALID_NOTAS.has(t)) {
      valid.push(t as NivelLogro);
    } else {
      invalidTokens.push(t);
    }
  }

  if (valid.length === 0) {
    return { nota: null, exoCount, blankCount, invalidTokens };
  }

  if (mode === 'avg') {
    const avg = valid.reduce((acc, g) => acc + GRADE_SCORE[g], 0) / valid.length;
    const rounded = Math.min(4, Math.max(1, Math.round(avg)));
    return { nota: SCORE_TO_GRADE[rounded], exoCount, blankCount, invalidTokens };
  }

  // Moda (desempate a favor del nivel más alto: AD > A > B > C)
  const counts = new Map<NivelLogro, number>();
  for (const g of valid) counts.set(g, (counts.get(g) || 0) + 1);
  let best: NivelLogro = valid[0];
  let bestCount = -1;
  for (const g of ['AD', 'A', 'B', 'C'] as NivelLogro[]) {
    const c = counts.get(g) || 0;
    if (c > bestCount) {
      bestCount = c;
      best = g;
    }
  }
  return { nota: best, exoCount, blankCount, invalidTokens };
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function parsePadronSheets(
  sheets: ParsedSheet[],
  referenceYear: number,
): {
  active: PadronStudent[];
  trasladados: PadronStudent[];
} {
  const active: PadronStudent[] = [];
  const trasladados: PadronStudent[] = [];

  for (const sheet of sheets) {
    const isTrasSheet = /traslad|retirad/i.test(sheet.name);
    const defaultGrado = normalizeGrado(sheet.name);
    let headerIdx = -1;
    let dniCol = -1;
    let codCol = -1;
    let nomCol = -1;
    let apPatCol = -1;
    let apMatCol = -1;
    let firstNameCol = -1;
    let gradoCol = -1;
    let secCol = -1;
    let idCol = -1;
    let fechaNacCol = -1;
    let edadCol = -1;
    let conQuienViveCol = -1;
    let estadoCol = -1;

    for (let r = 0; r < Math.min(12, sheet.rows.length); r++) {
      const norm = sheet.rows[r].map(normalizeHeader);
      const hasName = norm.findIndex(
        (h) =>
          h.includes('NOMBRES') ||
          h.includes('APELLIDOS') ||
          h.includes('ESTUDIANTE'),
      );
      const hasDoc = norm.findIndex(
        (h) => h.includes('DNI') || h.includes('COD') || h.includes('DOCUMENTO'),
      );
      if (hasName >= 0 || hasDoc >= 0) {
        headerIdx = r;
        dniCol = norm.findIndex(
          (h) =>
            h === 'DNI' ||
            h.includes('NRO DOC') ||
            h.includes('NUM DOC') ||
            h.includes('N DOC') ||
            h.includes('DOCUMENTO'),
        );
        codCol = norm.findIndex(
          (h) =>
            h.includes('COD EST') ||
            h.includes('CODIGO EST') ||
            h.includes('CODIGO DEL EST') ||
            h.includes('COD MOD') ||
            h === 'CODIGO',
        );
        nomCol = norm.findIndex(
          (h) =>
            h.includes('APELLIDOS Y NOMBRES') ||
            h.includes('NOMBRES Y APELLIDOS') ||
            h === 'ESTUDIANTE',
        );
        apPatCol = norm.findIndex((h) => h.includes('APELLIDO PATERNO') || h === 'AP PATERNO' || h === 'PATERNO');
        apMatCol = norm.findIndex((h) => h.includes('APELLIDO MATERNO') || h === 'AP MATERNO' || h === 'MATERNO');
        firstNameCol = norm.findIndex((h) => h === 'NOMBRES' || h === 'PRIMER NOMBRE');
        if (nomCol < 0 && firstNameCol >= 0 && apPatCol < 0) {
          nomCol = firstNameCol;
          firstNameCol = -1;
        }
        gradoCol = norm.findIndex((h) => h === 'GRADO' || h.includes('GRADO ACTUAL'));
        secCol = norm.findIndex((h) => h.startsWith('SECC'));
        idCol = norm.findIndex((h) => h === 'ID');
        fechaNacCol = norm.findIndex(
          (h) =>
            h.includes('FECHA NAC') ||
            h.includes('FECHA DE NAC') ||
            h.includes('FEC NAC') ||
            h.includes('F NAC') ||
            h.includes('NACIMIENTO'),
        );
        edadCol = norm.findIndex((h) => h === 'EDAD' || h.startsWith('EDAD '));
        conQuienViveCol = norm.findIndex(
          (h) =>
            h.includes('CON QUIEN VIVE') ||
            h.includes('VIVE CON') ||
            h.includes('QUIEN VIVE') ||
            h.includes('CONVIVE'),
        );
        estadoCol = norm.findIndex(
          (h) =>
            h === 'ESTADO' ||
            h.includes('ESTADO MATRICULA') ||
            h.includes('SITUACION') ||
            h.includes('CONDICION MATRICULA'),
        );
        break;
      }
    }
    if (headerIdx < 0) continue;

    for (let r = headerIdx + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      let nombres = (nomCol >= 0 ? row[nomCol] : '') || '';
      if (!nombres && (apPatCol >= 0 || apMatCol >= 0 || firstNameCol >= 0)) {
        const ap = [apPatCol >= 0 ? row[apPatCol] : '', apMatCol >= 0 ? row[apMatCol] : '']
          .map((s) => (s || '').trim())
          .filter(Boolean)
          .join(' ');
        const fn = (firstNameCol >= 0 ? row[firstNameCol] : '').trim();
        nombres = ap && fn ? `${ap}, ${fn}` : `${ap} ${fn}`.trim();
      }
      const rawDni = (dniCol >= 0 ? row[dniCol] : '') || '';
      const rawCod = (codCol >= 0 ? row[codCol] : '') || '';
      const grado = normalizeGrado((gradoCol >= 0 ? row[gradoCol] : '') || defaultGrado);
      const seccion = normalizeSeccion(secCol >= 0 ? row[secCol] : '');
      const idInterno = idCol >= 0 ? row[idCol] : '';
      const rawFechaNac = fechaNacCol >= 0 ? row[fechaNacCol] || '' : '';
      const rawEdad = edadCol >= 0 ? row[edadCol] || '' : '';
      const conQuienVive = conQuienViveCol >= 0 ? String(row[conQuienViveCol] || '').trim() : '';
      const estadoMatricula = estadoCol >= 0 ? String(row[estadoCol] || '').trim() : '';

      if (!nombres && !rawDni && !rawCod) continue;
      if (isTrailingSummaryRow(row)) continue;

      const isTrasStatus = /traslad|retirad/i.test(estadoMatricula);
      const isTras = isTrasSheet || isTrasStatus;
      const fechaNacimiento = parseFechaNacimiento(rawFechaNac);
      const edad = extractEdad(rawEdad, fechaNacimiento, referenceYear);
      const dni = extractDni(rawDni) || extractDni(rawCod);
      const codigoEstudiante = rawCod || rawDni;
      const entry: PadronStudent = {
        grado,
        seccion,
        dni,
        codigoEstudiante,
        nombres: nombres.trim(),
        nombreKey: normalizeNameKey(nombres),
        idInterno,
        fechaNacimiento,
        edad,
        conQuienVive,
        estadoMatricula,
        isTrasladado: isTras,
        sourceSheet: sheet.name,
        rowIndex: r + 1,
      };
      if (isTras) trasladados.push(entry);
      else active.push(entry);
    }
  }
  return { active, trasladados };
}

function parseConsolidadoWorkbook(
  sheets: ParsedSheet[],
  aggMode: AggregationMode,
): {
  grade: string;
  sections: string[];
  records: ConsolidadoGradeRecord[];
  sheetCoverage: SheetCoverageInfo[];
  gradedCells: number;
  skippedCastCells: number;
  transversalSheets: string[];
  trailingSkipped: number;
  exoCells: number;
  blankNonCastCells: number;
  invalidTokens: { sheet: string; rowIndex: number; nombres: string; column: string; token: string }[];
  cellMap: Map<string, string>;
} {
  let detectedGrade = '';
  const sectionsSet = new Set<string>();
  const records: ConsolidadoGradeRecord[] = [];
  const sheetCoverage: SheetCoverageInfo[] = [];
  const transversalSheets: string[] = [];
  const invalidTokens: { sheet: string; rowIndex: number; nombres: string; column: string; token: string }[] = [];
  const cellMap = new Map<string, string>();
  let gradedCells = 0;
  let skippedCastCells = 0;
  let trailingSkipped = 0;
  let exoCells = 0;
  let blankNonCastCells = 0;

  for (const sheet of sheets) {
    if (/resumen/i.test(sheet.name)) {
      for (const row of sheet.rows.slice(0, 12)) {
        const k = normalizeHeader(row[0] || '');
        if (k === 'GRADO' && row[1]) detectedGrade = normalizeGrado(row[1]);
      }
      continue;
    }

    const { code, mapped } = resolveSheetCodeAndArea(sheet.name);
    if (!mapped) {
      sheetCoverage.push({
        sheetName: sheet.name,
        areaCode: code,
        mappedArea: 'NO_MAPEADA',
        status: 'unrecognized',
        nlColumns: [],
        studentRows: 0,
        gradedCells: 0,
      });
      continue;
    }

    let headerIdx = -1;
    let gradoCol = -1;
    let secCol = -1;
    let idCol = -1;
    let codCol = -1;
    let nomCol = -1;
    const nlCols: { idx: number; label: string }[] = [];

    for (let r = 0; r < Math.min(10, sheet.rows.length); r++) {
      const norm = sheet.rows[r].map(normalizeHeader);
      const foundNl: { idx: number; label: string }[] = [];
      norm.forEach((h, idx) => {
        if (/^NL\s*\d+$/i.test(h)) foundNl.push({ idx, label: sheet.rows[r][idx] || h });
      });
      if (foundNl.length > 0 && norm.some((h) => h.includes('NOMBRES') || h.includes('COD'))) {
        headerIdx = r;
        gradoCol = norm.findIndex((h) => h === 'GRADO');
        secCol = norm.findIndex((h) => h.startsWith('SECC'));
        idCol = norm.findIndex((h) => h === 'ID');
        codCol = norm.findIndex((h) => h.includes('COD'));
        nomCol = norm.findIndex((h) => h.includes('NOMBRES'));
        nlCols.push(...foundNl);
        break;
      }
    }
    if (headerIdx < 0) continue;

    if (mapped === 'TRANSVERSAL') {
      transversalSheets.push(sheet.name);
    }

    let sheetStudentRows = 0;
    let sheetGradedCells = 0;

    for (let r = headerIdx + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      if (isTrailingSummaryRow(row)) {
        trailingSkipped++;
        continue;
      }
      const grado = normalizeGrado(gradoCol >= 0 ? row[gradoCol] : detectedGrade);
      const seccion = normalizeSeccion(secCol >= 0 ? row[secCol] : '');
      const idInterno = idCol >= 0 ? row[idCol] : '';
      const codigoRaw = codCol >= 0 ? row[codCol] : '';
      const nombres = nomCol >= 0 ? row[nomCol] : '';
      if (!nombres && !codigoRaw) continue;
      sheetStudentRows++;

      if (!detectedGrade && grado) detectedGrade = grado;
      if (seccion) sectionsSet.add(seccion);

      const nlTokens = nlCols.map((c) => row[c.idx] || '');
      const rowKey = normalizeIdentifier(codigoRaw) || normalizeNameKey(nombres);
      nlCols.forEach((c, i) => {
        const val = (nlTokens[i] || '').trim().toUpperCase();
        cellMap.set(`${sheet.name}|${seccion}|${rowKey}|${c.label}`, val);
        if (VALID_NOTAS.has(val)) {
          gradedCells++;
          sheetGradedCells++;
        }
      });

      if (mapped === 'SKIP') {
        skippedCastCells += nlCols.length;
        continue;
      }
      if (mapped === 'TRANSVERSAL') {
        continue;
      }

      const agg = aggregateLevels(nlTokens, aggMode);
      exoCells += agg.exoCount;
      blankNonCastCells += agg.blankCount;
      if (agg.invalidTokens.length > 0) {
        nlCols.forEach((c, i) => {
          const val = (nlTokens[i] || '').trim().toUpperCase();
          if (val && val !== 'EXO' && val !== 'EXONERADO' && val !== 'EXONERADA' && !VALID_NOTAS.has(val)) {
            invalidTokens.push({ sheet: sheet.name, rowIndex: r + 1, nombres, column: c.label, token: val });
          }
        });
      }

      records.push({
        grado,
        seccion,
        idInterno,
        codigoRaw,
        codigoNorm: normalizeIdentifier(codigoRaw),
        dniNorm: extractDni(codigoRaw),
        nombres: nombres.trim(),
        nombreKey: normalizeNameKey(nombres),
        sheetName: sheet.name,
        areaCode: code,
        mappedArea: mapped,
        rowIndex: r + 1,
        nlTokens,
        aggregatedNota: agg.nota,
        exoCount: agg.exoCount,
        blankCount: agg.blankCount,
        invalidTokens: agg.invalidTokens.map((token) => ({ column: 'NL', token })),
      });
    }

    sheetCoverage.push({
      sheetName: sheet.name,
      areaCode: code,
      mappedArea: mapped,
      status: mapped === 'SKIP' ? 'skipped_cast' : mapped === 'TRANSVERSAL' ? 'transversal' : 'mapped',
      nlColumns: nlCols.map((c) => c.label),
      studentRows: sheetStudentRows,
      gradedCells: sheetGradedCells,
    });
  }

  return {
    grade: detectedGrade || 'DESCONOCIDO',
    sections: Array.from(sectionsSet).sort(),
    records,
    sheetCoverage,
    gradedCells,
    skippedCastCells,
    transversalSheets,
    trailingSkipped,
    exoCells,
    blankNonCastCells,
    invalidTokens,
    cellMap,
  };
}

function parseCliArgs(argv: string[]) {
  let padron = '';
  const consolidados: string[] = [];
  let outDir = '.siagie-out';
  let agg: AggregationMode = 'mode';
  let anio = '2026';
  let apply = false;
  let createMissing = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--padron' && argv[i + 1]) {
      padron = argv[++i];
    } else if (a === '--consolidados' && argv[i + 1]) {
      argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((p) => consolidados.push(p));
    } else if (a === '--out-dir' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (a === '--agg' && (argv[i + 1] === 'mode' || argv[i + 1] === 'avg')) {
      agg = argv[++i] as AggregationMode;
    } else if (a === '--anio' && argv[i + 1]) {
      anio = argv[++i];
    } else if (a === '--create-missing') {
      createMissing = true;
    } else if (a === '--apply') {
      apply = true;
    } else if (a === '--dry-run') {
      apply = false;
    }
  }

  const publicDir = path.resolve(process.cwd(), 'public');
  const assertNotInPublic = (targetPath: string, label: string): string => {
    const resolved = path.resolve(process.cwd(), targetPath);
    const prefix = publicDir.endsWith(path.sep) ? publicDir : publicDir + path.sep;
    if (resolved === publicDir || resolved.startsWith(prefix)) {
      throw new Error(
        `Por seguridad y privacidad de datos estudiantiles, ${label} no puede estar dentro de public/.`,
      );
    }
    if (fs.existsSync(resolved)) {
      const realTarget = fs.realpathSync(resolved);
      const realPublic = fs.existsSync(publicDir) ? fs.realpathSync(publicDir) : publicDir;
      const realPrefix = realPublic.endsWith(path.sep) ? realPublic : realPublic + path.sep;
      if (realTarget === realPublic || realTarget.startsWith(realPrefix)) {
        throw new Error(
          `Por seguridad y privacidad de datos estudiantiles, ${label} resuelve dentro de public/.`,
        );
      }
    }
    return resolved;
  };

  const resolvedOut = assertNotInPublic(outDir, '--out-dir');
  const resolvedPadron = padron ? assertNotInPublic(padron, '--padron') : '';
  const resolvedConsolidados = consolidados.map((file, idx) =>
    assertNotInPublic(file, `--consolidados[${idx}]`),
  );

  return {
    padron: resolvedPadron,
    consolidados: resolvedConsolidados,
    outDir: resolvedOut,
    agg,
    anio,
    apply,
    createMissing,
  };
}

async function upstashCommand(url: string, token: string, cmd: unknown[]): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cmd),
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al comunicarse con Upstash Redis.`);
  }
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(data.error);
  return data.result;
}

async function run() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!opts.padron || opts.consolidados.length === 0) {
    console.error('Uso: npx tsx scripts/import-siagie-2026.ts --padron <padron.xlsx> --consolidados <c1.xlsx,c2.xlsx,...> [--out-dir .siagie-out] [--agg mode|avg] [--dry-run|--apply]');
    process.exit(1);
  }

  fs.mkdirSync(opts.outDir, { recursive: true });

  console.log('Leyendo padrón SIAGIE...');
  const padronSheets = await parseXlsxFileNode(opts.padron);
  const { active: padronActive, trasladados: padronTrasladados } = parsePadronSheets(
    padronSheets,
    Number(opts.anio) || 2026,
  );

  const byDni = new Map<string, PadronStudent>();
  const byCodigo = new Map<string, PadronStudent>();
  const byGradoSecName = new Map<string, PadronStudent>();
  const trasByDni = new Map<string, PadronStudent>();
  const trasByCodigo = new Map<string, PadronStudent>();
  const trasByName = new Map<string, PadronStudent>();

  for (const st of padronActive) {
    if (st.dni) byDni.set(st.dni, st);
    const codNorm = normalizeIdentifier(st.codigoEstudiante);
    if (codNorm) byCodigo.set(codNorm, st);
    if (st.grado && st.seccion && st.nombreKey) {
      byGradoSecName.set(`${st.grado}|${st.seccion}|${st.nombreKey}`, st);
    }
  }
  for (const tr of padronTrasladados) {
    if (tr.dni) trasByDni.set(tr.dni, tr);
    const codNorm = normalizeIdentifier(tr.codigoEstudiante);
    if (codNorm) trasByCodigo.set(codNorm, tr);
    if (tr.nombreKey) trasByName.set(`${tr.grado}|${tr.nombreKey}`, tr);
  }

  // Parsear todos los consolidados y resolver duplicados por grado (ej. 1.° y 1.° (1))
  const parsedByGrade = new Map<string, { file: string; sha256: string; data: ReturnType<typeof parseConsolidadoWorkbook> }[]>();
  for (const file of opts.consolidados) {
    console.log(`Leyendo consolidado: ${path.basename(file)}`);
    const sheets = await parseXlsxFileNode(file);
    const data = parseConsolidadoWorkbook(sheets, opts.agg);
    const list = parsedByGrade.get(data.grade) || [];
    list.push({ file, sha256: sha256File(file), data });
    parsedByGrade.set(data.grade, list);
  }

  const duplicateComparisons: DuplicateComparison[] = [];
  const chosenByGrade = new Map<string, { file: string; sha256: string; data: ReturnType<typeof parseConsolidadoWorkbook> }>();

  for (const [grado, versions] of parsedByGrade.entries()) {
    if (versions.length === 1) {
      chosenByGrade.set(grado, versions[0]);
      continue;
    }
    versions.sort((a, b) => {
      if (b.data.gradedCells !== a.data.gradedCells) return b.data.gradedCells - a.data.gradedCells;
      return fs.statSync(b.file).mtimeMs - fs.statSync(a.file).mtimeMs;
    });
    const kept = versions[0];
    chosenByGrade.set(grado, kept);
    for (let i = 1; i < versions.length; i++) {
      const disc = versions[i];
      const allKeys = new Set([...kept.data.cellMap.keys(), ...disc.data.cellMap.keys()]);
      const sampleDiffs: DuplicateComparison['sampleDiffs'] = [];
      let cellDiffCount = 0;
      for (const k of allKeys) {
        const kv = kept.data.cellMap.get(k) ?? '';
        const dv = disc.data.cellMap.get(k) ?? '';
        if (kv !== dv) {
          cellDiffCount++;
          if (sampleDiffs.length < 15) {
            const [sheet, seccion, key, col] = k.split('|');
            sampleDiffs.push({ sheet, seccion, key, col, discarded: dv || '(VACÍO)', kept: kv || '(VACÍO)' });
          }
        }
      }
      duplicateComparisons.push({
        grado,
        keptFile: path.basename(kept.file),
        discardedFile: path.basename(disc.file),
        keptSha256: kept.sha256,
        discardedSha256: disc.sha256,
        keptGradedCells: kept.data.gradedCells,
        discardedGradedCells: disc.data.gradedCells,
        cellDiffCount,
        sampleDiffs,
      });
    }
  }

  // Cruzar con Padrón y construir aulas + índice por (grado, seccion, area)
  const classroomMap = new Map<string, ClassroomPayload>();
  const studentIndexByRoom = new Map<string, Map<string, ClassroomPayload['students'][number]>>();
  const areaIndexMap = new Map<string, Map<string, { dni?: string; codigoEstudiante?: string; nombres: string; nota: NivelLogro | null; sourceSheets: Set<string> }>>();
  const areaSheetsMap = new Map<string, Set<string>>();
  const trasladadosDiscrepancies: { grado: string; seccion: string; nombres: string; codigo: string; dni: string }[] = [];
  const unmatchedRows: { grado: string; seccion: string; sheet: string; nombres: string; codigo: string }[] = [];
  const gradeSummaries: Record<string, unknown> = {};
  const matchCounts = { dni: 0, codigo: 0, grado_seccion_name: 0, consolidado_only: 0, padron_only: 0 };

  const ensureClassroom = (grado: string, seccion: string): string => {
    const roomId = `${opts.anio}-${grado.toLowerCase()}-${(seccion || 'sin-sec').toLowerCase()}`;
    if (!classroomMap.has(roomId)) {
      classroomMap.set(roomId, {
        id: roomId,
        grado,
        gradoLabel: GRADO_LABELS[grado] || grado,
        seccion,
        anio: opts.anio,
        students: [],
        areaIndex: {},
      });
    }
    if (!studentIndexByRoom.has(roomId)) {
      studentIndexByRoom.set(roomId, new Map());
    }
    return roomId;
  };

  for (const [grado, entry] of chosenByGrade.entries()) {
    const d = entry.data;
    const seenTras = new Set<string>();

    for (const rec of d.records) {
      const trasMatch =
        (rec.dniNorm && trasByDni.get(rec.dniNorm)) ||
        (rec.codigoNorm && trasByCodigo.get(rec.codigoNorm)) ||
        trasByName.get(`${rec.grado}|${rec.nombreKey}`);
      if (trasMatch) {
        const tKey = rec.codigoNorm || rec.nombreKey;
        if (!seenTras.has(tKey)) {
          seenTras.add(tKey);
          trasladadosDiscrepancies.push({
            grado: rec.grado,
            seccion: rec.seccion,
            nombres: rec.nombres,
            codigo: rec.codigoRaw,
            dni: trasMatch.dni || rec.dniNorm,
          });
        }
        continue;
      }

      let matched: PadronStudent | undefined;
      let matchedBy: 'dni' | 'codigo' | 'grado_seccion_name' | 'consolidado_only' = 'consolidado_only';

      if (rec.dniNorm && byDni.has(rec.dniNorm)) {
        matched = byDni.get(rec.dniNorm);
        matchedBy = 'dni';
      } else if (rec.codigoNorm && byCodigo.has(rec.codigoNorm)) {
        matched = byCodigo.get(rec.codigoNorm);
        matchedBy = 'codigo';
      } else if (byGradoSecName.has(`${rec.grado}|${rec.seccion}|${rec.nombreKey}`)) {
        matched = byGradoSecName.get(`${rec.grado}|${rec.seccion}|${rec.nombreKey}`);
        matchedBy = 'grado_seccion_name';
      } else {
        unmatchedRows.push({
          grado: rec.grado,
          seccion: rec.seccion,
          sheet: rec.sheetName,
          nombres: rec.nombres,
          codigo: rec.codigoRaw,
        });
      }

      const roomId = ensureClassroom(rec.grado, rec.seccion);
      const sKey = matched ? matched.codigoEstudiante || matched.dni || matched.nombreKey : rec.codigoNorm || rec.nombreKey;
      const roomStudents = studentIndexByRoom.get(roomId)!;
      if (!roomStudents.has(sKey)) {
        matchCounts[matchedBy]++;
        const stObj: ClassroomPayload['students'][number] = {
          dni: matched?.dni || rec.dniNorm || undefined,
          codigoEstudiante: matched?.codigoEstudiante || rec.codigoRaw || undefined,
          nombres: matched?.nombres || rec.nombres,
          fechaNacimiento: matched?.fechaNacimiento || '',
          edad: matched?.edad || '',
          conQuienVive: matched?.conQuienVive || '',
          areasLogros: {},
          matchedBy,
        };
        roomStudents.set(sKey, stObj);
        classroomMap.get(roomId)!.students.push(stObj);
      }

      const stObj = roomStudents.get(sKey)!;
      // Agrupar CCSS+DPCC -> Personal Social y EREL+EPT -> Otras: conservar mayor nivel si ambas existen
      if (rec.aggregatedNota) {
        const existing = stObj.areasLogros[rec.mappedArea]?.nota;
        if (!existing || GRADE_SCORE[rec.aggregatedNota] > GRADE_SCORE[existing]) {
          stObj.areasLogros[rec.mappedArea] = { nota: rec.aggregatedNota };
        }
      }

      // Índice explícito por (grado, seccion, area) preservando también alumnos sin NL (null)
      const areaKey = `${rec.grado}|${rec.seccion}|${rec.mappedArea}`;
      if (!areaIndexMap.has(areaKey)) {
        areaIndexMap.set(areaKey, new Map());
        areaSheetsMap.set(areaKey, new Set());
      }
      areaSheetsMap.get(areaKey)!.add(rec.sheetName);
      const areaStudents = areaIndexMap.get(areaKey)!;
      const prevAreaEntry = areaStudents.get(sKey);
      if (!prevAreaEntry) {
        areaStudents.set(sKey, {
          dni: stObj.dni,
          codigoEstudiante: stObj.codigoEstudiante,
          nombres: stObj.nombres,
          nota: rec.aggregatedNota ?? null,
          sourceSheets: new Set([rec.sheetName]),
        });
      } else {
        prevAreaEntry.sourceSheets.add(rec.sheetName);
        if (
          rec.aggregatedNota &&
          (!prevAreaEntry.nota || GRADE_SCORE[rec.aggregatedNota] > GRADE_SCORE[prevAreaEntry.nota])
        ) {
          prevAreaEntry.nota = rec.aggregatedNota;
        }
      }
    }

    gradeSummaries[grado] = {
      sourceFile: path.basename(entry.file),
      sha256: entry.sha256,
      sections: d.sections,
      sectionCount: d.sections.length,
      sheetCount: d.sheetCoverage.length,
      sheetCoverage: d.sheetCoverage,
      gradedCells: d.gradedCells,
      skippedCastCells: d.skippedCastCells,
      transversalSheetsSkipped: d.transversalSheets,
      trailingSummaryRowsSkipped: d.trailingSkipped,
      exoCellsPreserved: d.exoCells,
      blankNonCastCells: d.blankNonCastCells,
      invalidTokensCount: d.invalidTokens.length,
      invalidTokens: d.invalidTokens,
    };
  }

  // Asegurar matrícula activa completa del padrón (sin trasladados), incluso si aún no figura en consolidado
  for (const st of padronActive) {
    if (!st.grado || !st.seccion) continue;
    const roomId = ensureClassroom(st.grado, st.seccion);
    const roomStudents = studentIndexByRoom.get(roomId)!;
    const sKey = st.codigoEstudiante || st.dni || st.nombreKey;
    if (!roomStudents.has(sKey)) {
      const existingByDniOrCod = Array.from(roomStudents.values()).find(
        (cur) =>
          (st.dni && cur.dni === st.dni) ||
          (st.codigoEstudiante &&
            normalizeIdentifier(cur.codigoEstudiante || '') === normalizeIdentifier(st.codigoEstudiante)),
      );
      if (existingByDniOrCod) {
        if (!existingByDniOrCod.fechaNacimiento && st.fechaNacimiento) {
          existingByDniOrCod.fechaNacimiento = st.fechaNacimiento;
        }
        if (!existingByDniOrCod.edad && st.edad) {
          existingByDniOrCod.edad = st.edad;
        }
        if (!existingByDniOrCod.conQuienVive && st.conQuienVive) {
          existingByDniOrCod.conQuienVive = st.conQuienVive;
        }
        continue;
      }
      matchCounts.padron_only++;
      const stObj: ClassroomPayload['students'][number] = {
        dni: st.dni || undefined,
        codigoEstudiante: st.codigoEstudiante || undefined,
        nombres: st.nombres,
        fechaNacimiento: st.fechaNacimiento || '',
        edad: st.edad || '',
        conQuienVive: st.conQuienVive || '',
        areasLogros: {},
        matchedBy: 'padron_only',
      };
      roomStudents.set(sKey, stObj);
      classroomMap.get(roomId)!.students.push(stObj);
    }
  }

  // Materializar índice global y por aula indexado por (grado, seccion, area)
  const areaIndexByGradoSeccionArea: Record<string, AreaIndexEntry> = {};
  for (const [areaKey, studentMap] of areaIndexMap.entries()) {
    const [grado, seccion, area] = areaKey.split('|');
    const studentsList = Array.from(studentMap.values())
      .map((item) => ({
        ...(item.dni ? { dni: item.dni } : {}),
        ...(item.codigoEstudiante ? { codigoEstudiante: item.codigoEstudiante } : {}),
        nombres: item.nombres,
        nota: item.nota,
        sourceSheets: Array.from(item.sourceSheets).sort(),
      }))
      .sort((a, b) => a.nombres.localeCompare(b.nombres, 'es'));
    const entry: AreaIndexEntry = {
      grado,
      gradoLabel: GRADO_LABELS[grado] || grado,
      seccion,
      area,
      sourceSheets: Array.from(areaSheetsMap.get(areaKey) || []).sort(),
      totalStudents: studentsList.length,
      gradedCount: studentsList.filter((s) => s.nota !== null).length,
      students: studentsList,
    };
    areaIndexByGradoSeccionArea[areaKey] = entry;
    const roomId = `${opts.anio}-${grado.toLowerCase()}-${(seccion || 'sin-sec').toLowerCase()}`;
    const room = classroomMap.get(roomId);
    if (room) {
      room.areaIndex = room.areaIndex || {};
      room.areaIndex[area] = studentsList;
    }
  }

  const classrooms = Array.from(classroomMap.values()).sort((a, b) => a.id.localeCompare(b.id));
  for (const room of classrooms) {
    room.students.sort((a, b) => a.nombres.localeCompare(b.nombres, 'es'));
  }

  const padronWithFecha = padronActive.filter((s) => Boolean(s.fechaNacimiento)).length;
  const padronWithEdad = padronActive.filter((s) => Boolean(s.edad)).length;
  const padronWithConQuienVive = padronActive.filter((s) => Boolean(s.conQuienVive)).length;

  const auditReport = {
    generatedAt: new Date().toISOString(),
    anio: opts.anio,
    aggregationMode: opts.agg,
    mode: opts.apply ? 'APPLY' : 'DRY_RUN',
    padron: {
      activeCount: padronActive.length,
      trasladadosExcludedCount: padronTrasladados.length,
      withFechaNacimiento: padronWithFecha,
      withEdad: padronWithEdad,
      withConQuienVive: padronWithConQuienVive,
      trasladadosSample: padronTrasladados.slice(0, 50).map((t) => ({
        grado: t.grado,
        seccion: t.seccion,
        dni: t.dni,
        codigoEstudiante: t.codigoEstudiante,
        motivo: t.estadoMatricula || t.sourceSheet,
      })),
    },
    duplicateComparisons,
    trasladadosDiscrepancies,
    matchCounts,
    unmatchedCount: unmatchedRows.length,
    unmatchedSample: unmatchedRows.slice(0, 100),
    classroomsPrepared: classrooms.length,
    areaIndexKeysCount: Object.keys(areaIndexByGradoSeccionArea).length,
    gradeSummaries,
  };

  const payload = {
    dryRun: !opts.apply,
    generatedAt: auditReport.generatedAt,
    anio: opts.anio,
    onlyBlockIVAndEmptyBlockI: true,
    behaviorLeftPendingAuxiliar: true,
    classrooms,
    areaIndexByGradoSeccionArea,
  };

  const auditPath = path.join(opts.outDir, 'audit-report.json');
  const payloadPath = path.join(opts.outDir, 'siagie-2026-payload.json');
  fs.writeFileSync(auditPath, JSON.stringify(auditReport, null, 2), 'utf8');
  fs.writeFileSync(payloadPath, JSON.stringify(payload, null, 2), 'utf8');

  console.log(`Auditoría guardada en: ${auditPath}`);
  console.log(`Payload listo en:      ${payloadPath}`);
  console.log(`Aulas preparadas:      ${classrooms.length}`);
  console.log(`Índice (grado,sección,área): ${Object.keys(areaIndexByGradoSeccionArea).length} claves`);
  console.log(`Padrón activo:         ${padronActive.length} (trasladados excluidos: ${padronTrasladados.length}; fechaNac: ${padronWithFecha}; edad: ${padronWithEdad}; conQuienVive: ${padronWithConQuienVive})`);
  console.log(`Cruces: dni=${matchCounts.dni}, codigo=${matchCounts.codigo}, grado+sec+nombre=${matchCounts.grado_seccion_name}, sin_padron=${matchCounts.consolidado_only}, solo_padron=${matchCounts.padron_only}`);
  if (duplicateComparisons.length > 0) {
    for (const dup of duplicateComparisons) {
      console.log(`Duplicado resuelto [${dup.grado}]: conservado "${dup.keptFile}" sobre "${dup.discardedFile}" (${dup.cellDiffCount} celdas distintas).`);
    }
  }
  if (trasladadosDiscrepancies.length > 0) {
    console.log(`ALERTA trasladados vs consolidado: ${trasladadosDiscrepancies.length} registro(s) excluidos del payload.`);
  }

  if (!opts.apply) {
    console.log('Modo --dry-run completado. No se modificó Upstash Redis.');
    return;
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!redisUrl || !redisToken) {
    throw new Error('Faltan UPSTASH_REDIS_REST_URL o UPSTASH_REDIS_REST_TOKEN en el entorno para ejecutar --apply.');
  }

  const backupMap: Record<string, unknown> = {};
  const timestamp = Date.now();
  let updatedCount = 0;
  let createdCount = 0;

  const inferSedeFromGradoSeccion = (grado: string, seccion: string): string => {
    const sec = (seccion || '').trim().toUpperCase();
    const g = (grado || '').toUpperCase();
    if (g === 'PRIMERO' && ['Q', 'R', 'S', 'T', 'U'].includes(sec)) {
      return 'Turno Tarde Chontapaccha';
    }
    if (
      (g === 'PRIMERO' && sec >= 'A' && sec <= 'I') ||
      (g === 'SEGUNDO' && sec >= 'A' && sec <= 'I') ||
      (g === 'TERCERO' && sec >= 'A' && sec <= 'G') ||
      (g === 'CUARTO' && sec >= 'A' && sec <= 'I') ||
      (g === 'QUINTO' && sec >= 'A' && sec <= 'J')
    ) {
      return 'Sede La Recoleta';
    }
    return 'Sede Chontapaccha';
  };

  const canonicalAulaId = (sede: string, anio: string, gradoLabel: string, seccion: string): string => {
    const clean = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `${clean(sede)}_${clean(anio)}_${clean(gradoLabel)}_${clean(seccion || 'a')}`
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 76);
  };

  const rawIndex = await upstashCommand(redisUrl, redisToken, ['GET', 'sanramon:aulas:index']);
  let aulaIndex: Array<Record<string, unknown>> = [];
  if (typeof rawIndex === 'string' && rawIndex) {
    try {
      const parsedIdx = JSON.parse(rawIndex);
      if (Array.isArray(parsedIdx)) aulaIndex = parsedIdx;
    } catch {
      aulaIndex = [];
    }
  }
  const indexBackedUp = { done: false };
  const backupIndexOnce = async () => {
    if (indexBackedUp.done) return;
    if (typeof rawIndex === 'string' && rawIndex) {
      await upstashCommand(redisUrl, redisToken, [
        'SET',
        `sanramon:backup:${timestamp}:aulas-index`,
        rawIndex,
        'EX',
        60 * 60 * 24 * 30,
      ]);
    }
    indexBackedUp.done = true;
  };

  for (const room of classrooms) {
    const inferredSede = inferSedeFromGradoSeccion(room.grado, room.seccion);
    const preferredId = canonicalAulaId(inferredSede, opts.anio, room.gradoLabel, room.seccion);
    const indexMatch = aulaIndex.find(
      (item) =>
        String(item.anio || '') === opts.anio &&
        String(item.grado || '').toLowerCase() === room.gradoLabel.toLowerCase() &&
        String(item.seccion || '').toUpperCase() === room.seccion.toUpperCase() &&
        String(item.sede || '').toLowerCase() === inferredSede.toLowerCase(),
    );
    const resolvedId = String(indexMatch?.id || preferredId);
    const preferredKey = `sanramon:aula:${resolvedId}`;
    let targetKey = preferredKey;
    let existingRaw = await upstashCommand(redisUrl, redisToken, ['GET', preferredKey]);
    if (typeof existingRaw !== 'string' || !existingRaw) {
      const legacyKey = `sanramon:aula:${room.id}`;
      const legacyRaw = await upstashCommand(redisUrl, redisToken, ['GET', legacyKey]);
      if (typeof legacyRaw === 'string' && legacyRaw) {
        existingRaw = legacyRaw;
        targetKey = legacyKey;
      }
    }

    if (typeof existingRaw !== 'string' || !existingRaw) {
      if (!opts.createMissing) {
        continue;
      }
      await backupIndexOnce();
      const nowIso = new Date().toISOString();
      const newStudents = room.students.map((st, idx) => ({
        id: `siagie_${resolvedId}_${st.dni || st.codigoEstudiante || idx + 1}`,
        name: st.nombres,
        dni: st.dni || '',
        codigoEstudiante: st.codigoEstudiante || '',
        fechaNacimiento: st.fechaNacimiento || '',
        edad: st.edad || '',
        hermanos: '',
        contacto: '',
        viveCon: st.conQuienVive || '',
        conQuienVive: st.conQuienVive || '',
        viveConObs: '',
        participacionFamilia: 'Ocasionalmente',
        participacionObs: '',
        comunicacionFamilia: 'Ocasionalmente',
        comunicacionObs: '',
        situacionAfecta: 'No ha sido afectado',
        situacionAfectaObs: '',
        apoyoFamilia: 'Ocasionalmente',
        apoyoFamiliaObs: '',
        fortalezas: '',
        debilidades: '',
        relacionCompaneros: '',
        comprensionLectora: 'En proceso',
        areasLogros: st.areasLogros || {},
        asisteRegularmente: 'Siempre',
        asisteObs: '',
        llegaPuntualmente: 'Siempre',
        puntualObs: '',
        justificaFaltas: 'Siempre',
        justificaObs: '',
        conductaNota: '',
        conductaPuntaje: '',
        conductaDescripcion: '',
        barreraEducativa: '',
        apoyoRequerido: '',
        recomendaciones: '',
      }));
      const newRecord = {
        id: resolvedId,
        config: {
          sede: inferredSede,
          nivel: 'Secundaria',
          anio: opts.anio,
          grado: room.gradoLabel,
          seccion: room.seccion,
          tutor: '',
          areasSeleccionadas: [
            'Comunicación',
            'Matemática',
            'Personal Social',
            'Ciencia y Tecnología',
            'Inglés como lengua extranjera',
            'Arte y Cultura',
            'Educación Física',
            'Otras',
          ],
        },
        students: newStudents,
        areaIndex: room.areaIndex || {},
        updatedAt: nowIso,
        revision: 1,
        lastEditedBy: 'SIAGIE-2026-CLI',
        meta: {
          revision: 1,
          updatedAt: nowIso,
          updatedByRole: 'ROL_ADMIN',
          updatedByName: 'SIAGIE-2026-CLI',
          tutorValidado: false,
          tutorValidadoPor: '',
          tutorValidadoAt: '',
          bloqueosPorRol: {},
        },
      };
      await upstashCommand(redisUrl, redisToken, ['SET', targetKey, JSON.stringify(newRecord)]);
      aulaIndex = [
        {
          id: resolvedId,
          sede: inferredSede,
          nivel: 'Secundaria',
          grado: room.gradoLabel,
          seccion: room.seccion,
          anio: opts.anio,
          tutor: '',
          studentCount: newStudents.length,
          updatedAt: nowIso,
          revision: 1,
          lastEditedBy: 'SIAGIE-2026-CLI',
          hasEditPin: false,
          tutorValidado: false,
          updatedByRole: 'ROL_ADMIN',
          bloqueosPorRol: {},
        },
        ...aulaIndex.filter((item) => item.id !== resolvedId),
      ];
      createdCount++;
      continue;
    }
    const existing = JSON.parse(existingRaw) as {
      revision?: number;
      updatedAt?: string;
      lastEditedBy?: string;
      meta?: {
        revision?: number;
        updatedAt?: string;
        updatedByRole?: string;
        updatedByName?: string;
        tutorValidado?: boolean;
        tutorValidadoPor?: string;
        tutorValidadoAt?: string;
        bloqueosPorRol?: Record<string, boolean>;
      };
      students?: {
        dni?: string;
        codigoEstudiante?: string;
        fechaNacimiento?: string;
        edad?: string;
        viveCon?: string;
        conQuienVive?: string;
        name?: string;
        nombres?: string;
        areasLogros?: Record<string, { nota?: string; descripcion?: string }>;
      }[];
      areaIndex?: ClassroomPayload['areaIndex'];
    };
    backupMap[room.id] = existing;
    await upstashCommand(redisUrl, redisToken, [
      'SET',
      `sanramon:backup:${timestamp}:${room.id}`,
      existingRaw,
      'EX',
      60 * 60 * 24 * 30,
    ]);

    const currentStudents = Array.isArray(existing.students) ? existing.students : [];
    const incomingByDni = new Map(room.students.filter((s) => s.dni).map((s) => [s.dni!, s]));
    const incomingByCod = new Map(room.students.filter((s) => s.codigoEstudiante).map((s) => [normalizeIdentifier(s.codigoEstudiante!), s]));
    const incomingByName = new Map(room.students.map((s) => [normalizeNameKey(s.nombres), s]));

    let changed = false;
    for (const st of currentStudents) {
      const dni = extractDni(st.dni || '');
      const cod = normalizeIdentifier(st.codigoEstudiante || '');
      const nKey = normalizeNameKey(st.name || st.nombres || '');
      const inc = (dni && incomingByDni.get(dni)) || (cod && incomingByCod.get(cod)) || incomingByName.get(nKey);
      if (!inc) continue;

      if (!st.dni && inc.dni) {
        st.dni = inc.dni;
        changed = true;
      }
      if (!st.codigoEstudiante && inc.codigoEstudiante) {
        st.codigoEstudiante = inc.codigoEstudiante;
        changed = true;
      }
      if (!st.fechaNacimiento && inc.fechaNacimiento) {
        st.fechaNacimiento = inc.fechaNacimiento;
        changed = true;
      }
      if (!st.edad && inc.edad) {
        st.edad = inc.edad;
        changed = true;
      }
      if (!st.conQuienVive && !st.viveCon && inc.conQuienVive) {
        st.conQuienVive = inc.conQuienVive;
        st.viveCon = inc.conQuienVive;
        changed = true;
      }
      st.areasLogros = st.areasLogros || {};
      for (const [area, data] of Object.entries(inc.areasLogros)) {
        if (!VALID_NOTAS.has(data.nota)) continue;
        const prev = st.areasLogros[area] || {};
        if (prev.nota !== data.nota) {
          st.areasLogros[area] = { ...prev, nota: data.nota };
          changed = true;
        }
      }
    }
    if (
      room.areaIndex &&
      Object.keys(room.areaIndex).length > 0 &&
      JSON.stringify(existing.areaIndex || {}) !== JSON.stringify(room.areaIndex)
    ) {
      existing.areaIndex = room.areaIndex;
      changed = true;
    }

    if (changed) {
      const nowIso = new Date().toISOString();
      const nextRevision = Math.max(Number(existing.revision) || 0, Number(existing.meta?.revision) || 0) + 1;
      existing.revision = nextRevision;
      existing.updatedAt = nowIso;
      existing.lastEditedBy = 'SIAGIE-2026-CLI';
      existing.meta = {
        ...(existing.meta || {}),
        revision: nextRevision,
        updatedAt: nowIso,
        updatedByRole: 'ROL_ADMIN',
        updatedByName: 'SIAGIE-2026-CLI',
      };
      await upstashCommand(redisUrl, redisToken, ['SET', targetKey, JSON.stringify(existing)]);
      updatedCount++;
    }
  }

  if (createdCount > 0) {
    await upstashCommand(redisUrl, redisToken, [
      'SET',
      'sanramon:aulas:index',
      JSON.stringify(aulaIndex.slice(0, 120)),
    ]);
  }

  const backupPath = path.join(opts.outDir, 'redis-backup.json');
  fs.writeFileSync(backupPath, JSON.stringify({ timestamp, classrooms: backupMap }, null, 2), 'utf8');
  console.log(`Respaldo previo guardado en: ${backupPath}`);
  console.log(`Aulas existentes actualizadas en Redis (solo Bloque IV + DNI/Cód. vacíos I): ${updatedCount}`);
  if (opts.createMissing) {
    console.log(`Aulas nuevas creadas en Redis (--create-missing): ${createdCount}`);
  }
}

run().catch((err) => {
  console.error('Error en pipeline SIAGIE 2026:', err instanceof Error ? err.message : err);
  process.exit(1);
});
