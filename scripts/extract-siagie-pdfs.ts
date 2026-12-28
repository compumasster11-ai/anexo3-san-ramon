/**
 * Extractor e importador consolidado de PDFs SIAGIE 2026 (I.E.E. "San Ramón").
 *
 * Lee los 5 PDFs Consolidado_<GRADO>_CUARTO-BIMESTRE-2026*.pdf y
 * GENERAL_ESTUDIANTES_2026_SIAGIE*.pdf usando pdfjs-dist, cruza matrícula por
 * DNI / Cód. Estudiante, excluye TRASLADADOS de la nómina activa y guarda los
 * resultados SOLO en un directorio fuera de public/ (por defecto .siagie-out/).
 *
 * Uso:
 *   Dry-run (solo lectura, genera .siagie-out/):
 *     npx tsx scripts/extract-siagie-pdfs.ts
 *
 *   Carga real a Upstash Redis (con respaldo 30 días):
 *     npx tsx scripts/extract-siagie-pdfs.ts --apply --create-missing
 */

import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

dotenv.config();

// ---------------------------------------------------------------------------
// Config & CLI args
// ---------------------------------------------------------------------------

interface CliOptions {
  inDir: string;
  outDir: string;
  apply: boolean;
  createMissing: boolean;
  anio: string;
  bimestre: string;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    inDir: '.siagie-in',
    outDir: '.siagie-out',
    apply: false,
    createMissing: false,
    anio: '2026',
    bimestre: '4',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--in-dir' && argv[i + 1]) opts.inDir = argv[++i];
    else if (a === '--out-dir' && argv[i + 1]) opts.outDir = argv[++i];
    else if (a === '--apply') opts.apply = true;
    else if (a === '--create-missing') opts.createMissing = true;
    else if (a === '--anio' && argv[i + 1]) opts.anio = argv[++i];
    else if (a === '--bimestre' && argv[i + 1]) opts.bimestre = argv[++i];
  }
  return opts;
}

function assertNotInPublic(targetPath: string, label: string): void {
  const cwd = process.cwd();
  const absTarget = path.resolve(cwd, targetPath);
  const publicDir = path.resolve(cwd, 'public');

  let realTarget = absTarget;
  try {
    realTarget = fs.realpathSync(absTarget);
  } catch {
    // Directory may not exist yet; check closest existing parent
    let cur = absTarget;
    while (cur !== path.dirname(cur)) {
      if (fs.existsSync(cur)) {
        try {
          realTarget = path.join(fs.realpathSync(cur), path.relative(cur, absTarget));
        } catch {
          realTarget = absTarget;
        }
        break;
      }
      cur = path.dirname(cur);
    }
  }
  let realPublic = publicDir;
  try {
    realPublic = fs.realpathSync(publicDir);
  } catch {
    realPublic = publicDir;
  }

  const check = (p: string, pub: string) =>
    p === pub || p.startsWith(pub + path.sep);

  if (check(absTarget, publicDir) || check(realTarget, realPublic)) {
    throw new Error(
      `SEGURIDAD: ${label} (${targetPath}) no puede estar dentro de public/. Usa un directorio privado como .siagie-out/.`
    );
  }
}

// ---------------------------------------------------------------------------
// Domain constants & helpers
// ---------------------------------------------------------------------------

const NL_RANK: Record<string, number> = { AD: 4, A: 3, B: 2, C: 1 };

const GRADO_ORDER = ['PRIMERO', 'SEGUNDO', 'TERCERO', 'CUARTO', 'QUINTO'] as const;

const GRADO_LABEL: Record<string, string> = {
  PRIMERO: '1.° de Secundaria',
  SEGUNDO: '2.° de Secundaria',
  TERCERO: '3.° de Secundaria',
  CUARTO: '4.° de Secundaria',
  QUINTO: '5.° de Secundaria',
};

const ANEXO3_AREAS = [
  'Matemática',
  'Comunicación',
  'Personal Social',
  'Ciencia y Tecnología',
  'Inglés como lengua extranjera',
  'Arte y Cultura',
  'Educación Física',
  'Otras',
] as const;

const SHEET_META: Record<
  string,
  {
    area?: string;
    short: string;
    transversal?: 'TIC' | 'Autonomía';
    skip?: boolean;
    expectedNlCols: number;
  }
> = {
  '0001-ART Y CULT': { area: 'Arte y Cultura', short: 'AYC', expectedNlCols: 2 },
  '0002-CAST SEGNL': { short: 'CAST', skip: true, expectedNlCols: 3 },
  '0004-CIENC TEC': { area: 'Ciencia y Tecnología', short: 'CYT', expectedNlCols: 3 },
  '0010-DESARR PCC': { area: 'Personal Social', short: 'DPCC', expectedNlCols: 2 },
  '014-CCSS': { area: 'Personal Social', short: 'CCSS', expectedNlCols: 3 },
  '017-COMU': { area: 'Comunicación', short: 'COMU', expectedNlCols: 3 },
  '031-EFIS': { area: 'Educación Física', short: 'EFIS', expectedNlCols: 3 },
  '032-ETRA': { area: 'Otras', short: 'EPT', expectedNlCols: 1 },
  '035-EREL': { area: 'Otras', short: 'EREL', expectedNlCols: 2 },
  '057-INGL': { area: 'Inglés como lengua extranjera', short: 'INGL', expectedNlCols: 3 },
  '063-MATE': { area: 'Matemática', short: 'MATE', expectedNlCols: 4 },
  '0006-DESEN TIC': { short: 'TIC', transversal: 'TIC', expectedNlCols: 1 },
  '0007-GEST AUTO': { short: 'AUTO', transversal: 'Autonomía', expectedNlCols: 1 },
};

function normalizeWhitespace(s: string): string {
  return String(s || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHeaderToken(s: string): string {
  return normalizeWhitespace(s)
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeGrado(raw: string): string {
  const t = normalizeHeaderToken(raw);
  if (/^(1|1RO|1°|1\.°|PRIMERO|PRIMER)/.test(t)) return 'PRIMERO';
  if (/^(2|2DO|2°|2\.°|SEGUNDO)/.test(t)) return 'SEGUNDO';
  if (/^(3|3RO|3°|3\.°|TERCERO|TERCER)/.test(t)) return 'TERCERO';
  if (/^(4|4TO|4°|4\.°|CUARTO)/.test(t)) return 'CUARTO';
  if (/^(5|5TO|5°|5\.°|QUINTO)/.test(t)) return 'QUINTO';
  return t;
}

function normalizeSeccion(raw: string): string {
  const t = normalizeHeaderToken(raw).replace(/[^A-Z]/g, '');
  return t.slice(0, 1);
}

function normalizeIdKeys(raw: string): string[] {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return [];
  const keys = new Set<string>();
  keys.add(digits);
  const stripped = digits.replace(/^0+/, '');
  if (stripped) keys.add(stripped);
  if (digits.length === 7) keys.add('0' + digits);
  if (digits.length === 8 && digits.startsWith('0')) keys.add(digits.slice(1));
  return Array.from(keys);
}

function primaryDniKey(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // Keep 7-digit IDs raw (don't discard them), strip excessive leading zeros only if > 8
  if (digits.length > 8) return digits.replace(/^0+/, '') || digits;
  return digits;
}

function normalizeCodigoKey(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+/, '') || digits;
}

function normalizeNameKey(raw: string): string {
  return normalizeHeaderToken(raw)
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferSedeFromGradoSeccion(
  gradoRaw: string,
  seccionRaw: string
): { sede: string; turno: string } {
  const g = normalizeGrado(gradoRaw);
  const s = normalizeSeccion(seccionRaw);
  if (g === 'PRIMERO' && s >= 'Q' && s <= 'U') {
    return { sede: 'Turno Tarde Chontapaccha', turno: 'Tarde' };
  }
  // Official POBLACION_SAN_RAMON_2026 mapping:
  // Chontapaccha Mañana: 1.° A–L, 2.° A–K, 3.° A–J, 4.° A–J, 5.° A–J (53 secciones)
  // La Recoleta Mañana:  1.° M–P, 2.° L–P, 3.° K–O, 4.° K–N, 5.° K–N (22 secciones)
  // Chontapaccha Tarde:  1.° Q–U (5 secciones)
  const chontapacchaMax: Record<string, string> = {
    PRIMERO: 'L',
    SEGUNDO: 'K',
    TERCERO: 'J',
    CUARTO: 'J',
    QUINTO: 'J',
  };
  if (chontapacchaMax[g] && s && s <= chontapacchaMax[g]) {
    return { sede: 'Sede Chontapaccha', turno: 'Mañana' };
  }
  return { sede: 'Sede La Recoleta', turno: 'Mañana' };
}

function slugifyIdPart(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function canonicalAulaId(
  sede: string,
  anio: string,
  grado: string,
  seccion: string,
  _turno: string
): string {
  const gradoLabel = GRADO_LABEL[grado] || grado;
  return `${slugifyIdPart(sede)}_${slugifyIdPart(anio)}_${slugifyIdPart(gradoLabel)}_${slugifyIdPart(seccion || 'a')}`
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 76);
}

function pickHighestNl(values: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  let bestRank = 0;
  for (const v of values) {
    if (!v) continue;
    const up = v.trim().toUpperCase();
    const r = NL_RANK[up] || 0;
    if (r > bestRank) {
      bestRank = r;
      best = up;
    }
  }
  return best;
}

function parseFechaNacimiento(raw: string): string {
  const s = normalizeWhitespace(raw);
  if (!s || s === '0') return '';
  // dd/mm/yyyy or d/m/yy
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    let yyyy = m[3];
    if (yyyy.length === 2) yyyy = Number(yyyy) > 30 ? '19' + yyyy : '20' + yyyy;
    return `${dd}/${mm}/${yyyy}`;
  }
  // yyyy-mm-dd
  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (iso) {
    return `${iso[3].padStart(2, '0')}/${iso[2].padStart(2, '0')}/${iso[1]}`;
  }
  return '';
}

function computeEdadFromFecha(fecha: string, refYear = 2026): number | null {
  const m = fecha.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (y < 1995 || y > refYear) return null;
  // Edad normativa SIAGIE Perú: al 31 de marzo del año lectivo
  let age = refYear - y;
  if (mo > 3 || (mo === 3 && d > 31)) age -= 1;
  if (age < 8 || age > 25) return null;
  return age;
}

function extractValidPhone(raw: string): string {
  const m = String(raw || '').match(/\b(9\d{8})\b/);
  return m ? m[1] : '';
}

function isSi(raw: string): boolean {
  const t = normalizeHeaderToken(raw);
  return t === 'SI' || t === 'S' || t === 'YES' || t === 'X' || t === '1';
}

function isNo(raw: string): boolean {
  const t = normalizeHeaderToken(raw);
  return t === 'NO' || t === 'N' || t === '0';
}

function isMeaningfulSibling(raw: string): boolean {
  const t = normalizeHeaderToken(raw);
  if (!t || t === '0' || t === '-' || t === 'NO' || t === 'NINGUNO' || t === 'NINGUNA' || t === 'NO TIENE' || t === 'N/A' || t === 'NA' || t === '#VALUE!') {
    return false;
  }
  return /[A-Z]{2,}/.test(t);
}

// ---------------------------------------------------------------------------
// PDF text extraction helpers
// ---------------------------------------------------------------------------

interface PdfItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

async function getPageItems(pdfDoc: any, pageNum: number): Promise<{ items: PdfItem[]; width: number; height: number }> {
  const page = await pdfDoc.getPage(pageNum);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: PdfItem[] = [];
  for (const it of tc.items as any[]) {
    if (!it || typeof it.str !== 'string') continue;
    const s = it.str.replace(/\u00a0/g, ' ');
    if (!s.trim()) continue;
    const tx = it.transform;
    items.push({
      str: s.trim(),
      x: tx[4],
      y: vp.height - tx[5], // top-down Y
      width: typeof it.width === 'number' ? it.width : 0,
      height: typeof it.height === 'number' ? it.height : 0,
    });
  }
  return { items, width: vp.width, height: vp.height };
}

function groupByRows(items: PdfItem[], tolerance = 3.5): PdfItem[][] {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: PdfItem[][] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - it.y) <= tolerance) {
      last.push(it);
    } else {
      rows.push([it]);
    }
  }
  for (const r of rows) r.sort((a, b) => a.x - b.x);
  return rows;
}

// ---------------------------------------------------------------------------
// Consolidado PDF parser
// ---------------------------------------------------------------------------

interface RawGradeRow {
  grado: string;
  seccion: string;
  id: string;
  codigoEstudiante: string;
  nombre: string;
  nls: Array<string | null>;
  collisionFixed?: boolean;
}

interface ConsolidadoStudent {
  grado: string;
  seccion: string;
  id: string;
  codigoEstudiante: string;
  nombre: string;
  sheets: Record<string, Array<string | null>>;
}

interface ConsolidadoGradeStats {
  file: string;
  grado: string;
  pages: number;
  expectedSecciones: number;
  expectedEstudiantes: number;
  parsedEstudiantes: number;
  parsedSecciones: number;
  seccionesList: string[];
  skippedSummaryPages: number[];
  collisionFixes: Array<{ seccion: string; id: string; sheet: string; original: string; extractedNl01: string; cleanName: string }>;
  exoCountBySheet: Record<string, number>;
  blankCountBySheet: Record<string, number>;
}

function parseSummaryPage(items: PdfItem[]): { grado: string; expectedSecciones: number; expectedEstudiantes: number } {
  const rows = groupByRows(items, 4);
  let grado = '';
  let expectedSecciones = 0;
  let expectedEstudiantes = 0;
  for (const r of rows) {
    const text = r.map((x) => x.str).join(' ');
    const gM = text.match(/^Grado\s+([A-ZÁÉÍÓÚÑ]+)/i);
    if (gM) grado = normalizeGrado(gM[1]);
    const sM = text.match(/N[°º]\s*de\s*Secciones\s*consolidadas\s+(\d+)/i);
    if (sM) expectedSecciones = Number(sM[1]);
    const eM = text.match(/N[°º]\s*de\s*estudiantes\s+(\d+)/i);
    if (eM) expectedEstudiantes = Number(eM[1]);
  }
  return { grado, expectedSecciones, expectedEstudiantes };
}

function detectSheetCode(items: PdfItem[], pageHeight: number): string {
  const footerItems = items.filter((it) => it.y > pageHeight - 60);
  const footerText = footerItems.map((x) => x.str).join(' ');
  const m = footerText.match(/([0-9]{3,4}-[A-Z ]+?)\s*-\s*P[aá]gina/i);
  if (m) {
    const raw = normalizeWhitespace(m[1]).toUpperCase();
    if (SHEET_META[raw]) return raw;
    // fuzzy match
    for (const key of Object.keys(SHEET_META)) {
      if (raw.startsWith(key.slice(0, 6))) return key;
    }
  }
  // fallback search whole page bottom
  const fullFooter = items.slice(-10).map((x) => x.str).join(' ');
  for (const key of Object.keys(SHEET_META)) {
    if (fullFooter.toUpperCase().includes(key)) return key;
  }
  return '';
}

function parseNlToken(s: string): string | null {
  const up = normalizeWhitespace(s).toUpperCase();
  if (!up || up === '|' || up === '-' || up === '.') return null;
  if (up === 'AD' || up === 'A' || up === 'B' || up === 'C' || up === 'EXO') return up;
  return null;
}

async function parseConsolidadoPdf(
  filePath: string,
  studentMap: Map<string, ConsolidadoStudent>
): Promise<ConsolidadoGradeStats> {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfDoc = await getDocument({ data, verbosity: 0 }).promise;
  const stats: ConsolidadoGradeStats = {
    file: path.basename(filePath),
    grado: '',
    pages: pdfDoc.numPages,
    expectedSecciones: 0,
    expectedEstudiantes: 0,
    parsedEstudiantes: 0,
    parsedSecciones: 0,
    seccionesList: [],
    skippedSummaryPages: [],
    collisionFixes: [],
    exoCountBySheet: {},
    blankCountBySheet: {},
  };

  // Page 1 is always Resumen
  const p1 = await getPageItems(pdfDoc, 1);
  const sum = parseSummaryPage(p1.items);
  stats.grado = sum.grado;
  stats.expectedSecciones = sum.expectedSecciones;
  stats.expectedEstudiantes = sum.expectedEstudiantes;

  const gradeKeys = new Set<string>();
  const gradeSecciones = new Set<string>();

  for (let p = 2; p <= pdfDoc.numPages; p++) {
    const { items, height } = await getPageItems(pdfDoc, p);
    const sheetCode = detectSheetCode(items, height);
    if (!sheetCode) {
      stats.skippedSummaryPages.push(p);
      continue;
    }
    const meta = SHEET_META[sheetCode];
    if (!meta || meta.skip) continue;

    // Exclude footer
    const bodyItems = items.filter((it) => it.y < height - 45);
    const rows = groupByRows(bodyItems, 3.2);

    // Find header row
    let headerIdx = -1;
    let colId = 0;
    let colCod = 0;
    let colNom = 0;
    let nlCols: Array<{ idx: number; x: number }> = [];

    for (let i = 0; i < Math.min(rows.length, 6); i++) {
      const joined = normalizeHeaderToken(rows[i].map((x) => x.str).join(' '));
      if (joined.includes('GRADO') && joined.includes('NOMBRES') && joined.includes('NL')) {
        headerIdx = i;
        for (const it of rows[i]) {
          const t = normalizeHeaderToken(it.str);
          if (t === 'ID') colId = it.x;
          else if (t.startsWith('COD')) colCod = it.x;
          else if (t.startsWith('NOMBRE')) colNom = it.x;
          else {
            const nlM = t.match(/^NL\s*0?(\d+)$/);
            if (nlM) nlCols.push({ idx: Number(nlM[1]) - 1, x: it.x });
          }
        }
        break;
      }
    }

    if (headerIdx === -1 || nlCols.length === 0) {
      stats.skippedSummaryPages.push(p);
      continue;
    }
    nlCols.sort((a, b) => a.idx - b.idx);

    const nlCount = meta.expectedNlCols || nlCols.length;
    const nl01X = nlCols[0].x;
    let pageStudentRows = 0;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (r.length === 0) continue;
      const firstToken = normalizeGrado(r[0].str);
      if (!GRADO_ORDER.includes(firstToken as (typeof GRADO_ORDER)[number])) continue;

      // Also skip summary rows if any
      const fullLine = r.map((x) => x.str).join(' ');
      if (/INICIO|PROCESO|LOGRADO|DESTACADO|TOTAL/i.test(fullLine) && !/^\d/.test(r[2]?.str || '')) {
        continue;
      }

      const grado = firstToken;
      if (!stats.grado) stats.grado = grado;
      const seccion = normalizeSeccion(r[1]?.str || '');
      if (!seccion) continue;

      // Find ID & Cód. Estudiante by X position or digit pattern
      let idVal = '';
      let codVal = '';
      const nameParts: PdfItem[] = [];
      const nls: Array<string | null> = new Array(nlCount).fill(null);

      for (const it of r.slice(2)) {
        const x = it.x;
        if (x < colCod - 10 && /^\d{6,9}$/.test(it.str)) {
          idVal = it.str;
          continue;
        }
        if (x >= colCod - 10 && x < colNom - 10 && /^\d{5,18}$/.test(it.str)) {
          codVal = it.str;
          continue;
        }
        if (!idVal && /^\d{6,9}$/.test(it.str) && x < colNom - 20) {
          idVal = it.str;
          continue;
        }
        if (!codVal && /^\d{5,18}$/.test(it.str) && x < colNom - 10) {
          codVal = it.str;
          continue;
        }

        // Check if item falls in any NL column
        if (x >= nl01X - 8) {
          // Exact NL token
          const parsedNl = parseNlToken(it.str);
          if (parsedNl !== null || it.str === '|') {
            // Find closest NL column
            let bestCol = nlCols[0];
            let bestDist = Infinity;
            for (const c of nlCols) {
              const d = Math.abs(x - c.x);
              if (d < bestDist) {
                bestDist = d;
                bestCol = c;
              }
            }
            if (bestCol.idx >= 0 && bestCol.idx < nlCount) {
              nls[bestCol.idx] = parsedNl;
            }
            continue;
          }
          // Handle rare case where multiple tokens collapsed into one string in NL region
          const multi = it.str.split(/\s+/);
          if (multi.every((tok) => parseNlToken(tok) !== null || tok === '|')) {
            let startIdx = 0;
            let bestDist = Infinity;
            for (const c of nlCols) {
              const d = Math.abs(x - c.x);
              if (d < bestDist) {
                bestDist = d;
                startIdx = c.idx;
              }
            }
            for (let k = 0; k < multi.length && startIdx + k < nlCount; k++) {
              nls[startIdx + k] = parseNlToken(multi[k]);
            }
            continue;
          }
        }

        // Otherwise it's part of Nombres (possibly colliding into NL01)
        nameParts.push(it);
      }

      if (!idVal) continue;
      pageStudentRows++;

      // Reconstruct name and detect NL01 collision
      let nombre = normalizeWhitespace(nameParts.map((it) => it.str).join(' '));
      const lastNameItem = nameParts[nameParts.length - 1];
      if (lastNameItem && nls[0] === null) {
        const rightEdge = lastNameItem.x + lastNameItem.width;
        // Detect either overlap into NL01 column OR glued trailing grade like "...ALEXANDERA" / "...NICOLASAD" / "...RAFAA"
        const overlapsNl01 = rightEdge >= nl01X - 8;
        if (overlapsNl01) {
          // Special case: if pdfjs emitted trailing token without space matching AD|EXO|[ABC]
          const m = nombre.match(/^(.*?)(AD|EXO|[ABC])$/);
          if (m) {
            const candidateName = normalizeWhitespace(m[1]);
            const candidateNl = m[2];
            if (candidateName.length >= 8) {
              if (stats.collisionFixes.length < 40) {
                stats.collisionFixes.push({
                  seccion,
                  id: idVal,
                  sheet: sheetCode,
                  original: nombre,
                  extractedNl01: candidateNl,
                  cleanName: candidateName,
                });
              }
              nombre = candidateName;
              nls[0] = candidateNl;
            }
          }
        }
      }

      // Track EXO and blanks
      for (const v of nls) {
        if (v === 'EXO') stats.exoCountBySheet[sheetCode] = (stats.exoCountBySheet[sheetCode] || 0) + 1;
        else if (v === null) stats.blankCountBySheet[sheetCode] = (stats.blankCountBySheet[sheetCode] || 0) + 1;
      }

      const skey = `${grado}|${seccion}|${primaryDniKey(idVal)}`;
      gradeKeys.add(skey);
      gradeSecciones.add(seccion);

      let rec = studentMap.get(skey);
      if (!rec) {
        rec = {
          grado,
          seccion,
          id: primaryDniKey(idVal),
          codigoEstudiante: codVal,
          nombre,
          sheets: {},
        };
        studentMap.set(skey, rec);
      } else {
        if (!rec.codigoEstudiante && codVal) rec.codigoEstudiante = codVal;
        if (!rec.nombre && nombre) rec.nombre = nombre;
      }
      rec.sheets[sheetCode] = nls;
    }

    if (pageStudentRows === 0) {
      stats.skippedSummaryPages.push(p);
    }
  }

  stats.parsedEstudiantes = gradeKeys.size;
  stats.parsedSecciones = gradeSecciones.size;
  stats.seccionesList = Array.from(gradeSecciones).sort();
  return stats;
}

// ---------------------------------------------------------------------------
// GENERAL_ESTUDIANTES_2026_SIAGIE PDF parser (dynamic header-group detection)
// ---------------------------------------------------------------------------

interface GeneralStudentInfo {
  grado: string;
  seccion: string;
  itemNum: string;
  dni: string;
  codigoEstudiante: string;
  nombre: string;
  fechaNacimiento: string;
  edadRaw: string;
  lugarNacimiento: string;
  distrito: string;
  provincia: string;
  domicilio: string;
  celularEstudiante: string;
  tipoSeguro: string;
  discapacidad: string;
  padreNombre: string;
  padreDni: string;
  padreCelular: string;
  padreViveCon: string;
  padreCorreo: string;
  padreOcupacion: string;
  madreNombre: string;
  madreDni: string;
  madreDomicilio: string;
  madreCelular: string;
  madreViveCon: string;
  madreCorreo: string;
  madreOcupacion: string;
  apoderadoNombre: string;
  apoderadoDni: string;
  apoderadoDomicilio: string;
  apoderadoCelular: string;
  apoderadoRelacion: string;
  hermanoNombre: string;
  hermanoDni: string;
  hermanoGrado2025: string;
  pagesSeen: number[];
}

interface TrasladadoEntry {
  num: string;
  grado: string;
  seccion: string;
  dni: string;
  motivo: string;
  nombre: string;
}

type GeneralFieldKey =
  | 'item'
  | 'grado'
  | 'seccion'
  | 'dni'
  | 'codEst'
  | 'nombre'
  | 'fechaNac'
  | 'edad'
  | 'lugarNac'
  | 'distrito'
  | 'provincia'
  | 'domicilio'
  | 'celularEst'
  | 'seguro'
  | 'discapacidad'
  | 'padreNombre'
  | 'padreDni'
  | 'padreDomicilio'
  | 'padreCelular'
  | 'padreLugarNac'
  | 'padreViveCon'
  | 'padreCorreo'
  | 'padreOcupacion'
  | 'madreNombre'
  | 'madreDni'
  | 'madreDomicilio'
  | 'madreCelular'
  | 'madreLugarNac'
  | 'madreViveCon'
  | 'madreCorreo'
  | 'madreOcupacion'
  | 'apoderadoNombre'
  | 'apoderadoDni'
  | 'apoderadoDomicilio'
  | 'apoderadoCelular'
  | 'apoderadoRelacion'
  | 'hermanoNombre'
  | 'hermanoDni'
  | 'hermanoGrado2025';

interface HeaderCol {
  field: GeneralFieldKey;
  xStart: number;
  xEnd: number;
  rawLabel: string;
}

function classifyGeneralHeaderItem(
  label: string,
  x: number,
  allLabelsNorm: string,
  anchorMaxX: number
): GeneralFieldKey | null {
  const t = normalizeHeaderToken(label);
  if (!t) return null;

  // Student anchor columns (always on the left of the active header row)
  if (x <= anchorMaxX + 20) {
    if (t === 'ITEM' || t === 'N°' || t === 'NUM') return 'item';
    if (t === 'GRADO') return 'grado';
    if (t.startsWith('SECCION')) return 'seccion';
    if (t === 'DNI') return 'dni';
    if (t.includes('COD.EST') || t.includes('COD EST') || t === 'COD. EST.' || t === 'COD.ESTUDIANTE') return 'codEst';
  }
  if ((t === 'APELLIDOS Y NOMBRES' || t === 'APELLIDOS Y NOMBRES 1') && x <= anchorMaxX + 180) {
    return 'nombre';
  }

  // Exact numbered suffix detection for tiled Excel print-to-PDF
  if (t.includes('APELLIDOS Y NOMBRES 5')) return 'hermanoNombre';
  if (t.includes('APELLIDOS Y NOMBRES 4')) return 'apoderadoNombre';
  if (t.includes('APELLIDOS Y NOMBRES 3')) return 'madreNombre';
  if (t.includes('APELLIDOS Y NOMBRES 2')) return 'padreNombre';

  if (t.includes('RELACION CON EL ESTUDIANTE')) return 'apoderadoRelacion';
  if (t.includes('GRADO QUE ESTUDIO')) return 'hermanoGrado2025';

  if (t.includes('DNI) 4') || t === 'DNI 4') return 'apoderadoDni';
  if (t.includes('DNI) 3') || t === 'DNI 3') return 'madreDni';
  if (t.includes('DNI) 2') || t === 'DNI 2') return 'padreDni';
  if (t.includes('DOCUMENTO NACIONAL DE IDENTIDAD') || t === 'DNI') {
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 5') && x > anchorMaxX + 120) return 'hermanoDni';
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 4') && x > anchorMaxX + 120) return 'apoderadoDni';
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 3') && x > anchorMaxX + 120) return 'madreDni';
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 2') && x > anchorMaxX + 120) return 'padreDni';
    if (allLabelsNorm.includes('DOMICILIO 4') && x > anchorMaxX + 120) return 'apoderadoDni';
    if (allLabelsNorm.includes('DOMICILIO 3') && x > anchorMaxX + 120) return 'madreDni';
    if (allLabelsNorm.includes('DOMICILIO 2') && x > anchorMaxX + 120) return 'padreDni';
    if (allLabelsNorm.includes('GRADO QUE ESTUDIO') && x > anchorMaxX + 120) return 'hermanoDni';
    if (x > anchorMaxX + 120) return 'padreDni';
    return 'dni';
  }

  if (t.includes('DOMICILIO 4')) return 'apoderadoDomicilio';
  if (t.includes('DOMICILIO 3')) return 'madreDomicilio';
  if (t.includes('DOMICILIO 2')) return 'padreDomicilio';
  if (t === 'DOMICILIO') {
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 3') && x > anchorMaxX + 120) return 'madreDomicilio';
    if (allLabelsNorm.includes('APELLIDOS Y NOMBRES 2') && x > anchorMaxX + 120) return 'padreDomicilio';
    return 'domicilio';
  }

  if (t.includes('CELULAR 4')) return 'apoderadoCelular';
  if (t.includes('CELULAR 3')) return 'madreCelular';
  if (t.includes('CELULAR 2')) return 'padreCelular';
  if (t.includes('NUMERO DE CELULAR') || t === 'CELULAR') {
    if (allLabelsNorm.includes('DOMICILIO 4') || allLabelsNorm.includes('APELLIDOS Y NOMBRES 4')) return 'apoderadoCelular';
    if (allLabelsNorm.includes('DOMICILIO 3') || allLabelsNorm.includes('APELLIDOS Y NOMBRES 3')) return 'madreCelular';
    if (allLabelsNorm.includes('VIVE CON EL ESTUDIANTE 2') && allLabelsNorm.includes('LUGAR DE NACIMIENTO 3')) return 'madreCelular';
    if (allLabelsNorm.includes('CORREO ELECTRONICO') && allLabelsNorm.includes('LUGAR DE NACIMIENTO') && !allLabelsNorm.includes('TIPO DE SEGURO')) return 'padreCelular';
    return 'celularEst';
  }

  if (t.includes('LUGAR DE NACIMIENTO 3')) return 'madreLugarNac';
  if (t.includes('LUGAR DE NACIMIENTO 2')) return 'padreLugarNac';
  if (t.includes('LUGAR DE NACIMIENTO')) return 'lugarNac';

  if (t.includes('VIVE CON EL ESTUDIANTE 3')) return 'apoderadoRelacion';
  if (t.includes('VIVE CON EL ESTUDIANTE 2')) return 'madreViveCon';
  if (t.includes('VIVE CON EL ESTUDIANTE')) return 'padreViveCon';

  if (t.includes('CORREO ELECTRONICO 4') || t.includes('CORREO 4')) return 'padreCorreo';
  if (t.includes('CORREO ELECTRONICO 3') || t.includes('CORREO 3')) return 'madreCorreo';
  if (t.includes('CORREO ELECTRONICO 2') || t.includes('CORREO 2') || t.includes('CORREO ELECTRONICO') || t === 'CORREO') {
    if (allLabelsNorm.includes('LUGAR DE NACIMIENTO 3') || allLabelsNorm.includes('VIVE CON EL ESTUDIANTE 2')) return 'madreCorreo';
    return 'padreCorreo';
  }

  if (t.includes('PROFESION O ACTIVIDAD') && t.endsWith('2')) return 'madreOcupacion';
  if (t.includes('PROFESION O ACTIVIDAD')) return 'padreOcupacion';

  if (t.includes('FECHA DE NACIMIENTO')) return 'fechaNac';
  if (t.startsWith('EDAD')) return 'edad';
  if (t.startsWith('DISTRITO')) return 'distrito';
  if (t.startsWith('PROVINCIA')) return 'provincia';
  if (t.includes('TIPO DE SEGURO')) return 'seguro';
  if (t.includes('TIENE DISCAPACIDAD')) return 'discapacidad';

  return null;
}

function splitMergedHeaderItems(items: PdfItem[]): PdfItem[] {
  const out: PdfItem[] = [];
  for (const it of items) {
    // Merged "TIENE CERTIFICADO DE DISCAPACIDAD ... APELLIDOS Y NOMBRES 2"
    const mPadre = it.str.search(/APELLIDOS Y NOMBRES\s*2/i);
    if (mPadre > 10) {
      const ratio = mPadre / it.str.length;
      const splitX = it.x + it.width * Math.max(0.55, Math.min(0.8, ratio));
      out.push({ ...it, str: it.str.slice(0, mPadre).trim(), width: splitX - it.x });
      out.push({ ...it, str: it.str.slice(mPadre).trim(), x: splitX, width: it.x + it.width - splitX });
      continue;
    }
    // Merged "RELACIÓN CON EL ESTUDIANTE ... APELLIDOS Y NOMBRES 5"
    const mHerm = it.str.search(/APELLIDOS Y NOMBRES\s*5/i);
    if (mHerm > 10) {
      const ratio = mHerm / it.str.length;
      const splitX = it.x + it.width * Math.max(0.55, Math.min(0.82, ratio));
      out.push({ ...it, str: it.str.slice(0, mHerm).trim(), width: splitX - it.x });
      out.push({ ...it, str: it.str.slice(mHerm).trim(), x: splitX, width: it.x + it.width - splitX });
      continue;
    }
    out.push(it);
  }
  return out;
}

function buildHeaderColumnsFromRow(headerItems: PdfItem[], pageWidth: number): HeaderCol[] {
  const splitItems = splitMergedHeaderItems(headerItems).sort((a, b) => a.x - b.x);
  const allLabelsNorm = normalizeHeaderToken(splitItems.map((l) => l.str).join(' | '));

  // Locate COD.EST header X so we know exact boundary between anchor columns and data columns
  const codItem = splitItems.find((it) => {
    const t = normalizeHeaderToken(it.str);
    return t.includes('COD.EST') || t.includes('COD EST') || t === 'COD. EST.';
  });
  const anchorMaxX = codItem ? codItem.x + 25 : 320;

  const rawCols: Array<{ field: GeneralFieldKey; x: number; width: number; rawLabel: string }> = [];
  for (const it of splitItems) {
    const field = classifyGeneralHeaderItem(it.str, it.x, allLabelsNorm, anchorMaxX);
    if (field && !rawCols.some((r) => r.field === field)) {
      rawCols.push({ field, x: it.x, width: it.width, rawLabel: it.str });
    }
  }
  rawCols.sort((a, b) => a.x - b.x);

  const cols: HeaderCol[] = [];
  for (let i = 0; i < rawCols.length; i++) {
    const cur = rawCols[i];
    const prev = rawCols[i - 1];
    const next = rawCols[i + 1];

    // Left-aligned data cells often start to the left of centered header labels
    let xStart = i === 0 ? 0 : cur.x - 14;
    if (cur.field === 'nombre' && prev?.field === 'codEst') {
      // COD.EST values are 14 digits (~55pt wide)
      xStart = prev.x + 54;
    } else if (cur.field === 'padreNombre' && prev) {
      xStart = Math.max(prev.x + 30, cur.x - 16);
    } else if (cur.field === 'madreNombre' && prev?.field === 'codEst') {
      xStart = prev.x + 54;
    } else if (cur.field === 'apoderadoNombre' && prev) {
      xStart = Math.max(prev.x + 30, cur.x - 16);
    } else if (cur.field === 'hermanoNombre' && prev) {
      xStart = Math.max(prev.x + 30, cur.x - 20);
    }

    let xEnd = next ? next.x - 14 : pageWidth + 50;
    if (next?.field === 'nombre' && cur.field === 'codEst') {
      xEnd = cur.x + 54;
    }
    if (cur.field === 'dni' && next?.field === 'codEst') {
      xStart = cur.x - 14;
      xEnd = next.x - 4;
    }
    if (cur.field === 'grado' && next?.field === 'seccion') {
      xStart = cur.x - 12;
      xEnd = next.x - 8;
    }
    if (cur.field === 'seccion' && next?.field === 'dni') {
      xStart = cur.x - 8;
      xEnd = next.x - 8;
    }
    if (xEnd <= xStart) xEnd = xStart + 20;

    cols.push({
      field: cur.field,
      xStart,
      xEnd,
      rawLabel: cur.rawLabel,
    });
  }
  return cols;
}

function findGeneralStudentRecord(
  records: Map<string, GeneralStudentInfo>,
  byCod: Map<string, string>,
  byGradoSeccionItem: Map<string, string>,
  grado: string,
  seccion: string,
  itemNum: string,
  dniRaw: string,
  codRaw: string
): GeneralStudentInfo {
  const dniKey = primaryDniKey(dniRaw);
  const codKey = normalizeCodigoKey(codRaw);
  const gsiKey = grado && seccion && itemNum ? `${grado}|${seccion}|${itemNum}` : '';

  let key = '';
  if (dniKey && records.has(dniKey)) key = dniKey;
  else if (codKey && byCod.has(codKey)) key = byCod.get(codKey)!;
  else if (gsiKey && byGradoSeccionItem.has(gsiKey)) key = byGradoSeccionItem.get(gsiKey)!;
  else if (dniKey) key = dniKey;
  else if (codKey) key = `COD:${codKey}`;
  else key = `GSI:${gsiKey}`;

  let rec = records.get(key);
  if (!rec) {
    rec = {
      grado,
      seccion,
      itemNum,
      dni: dniKey,
      codigoEstudiante: codKey,
      nombre: '',
      fechaNacimiento: '',
      edadRaw: '',
      lugarNacimiento: '',
      distrito: '',
      provincia: '',
      domicilio: '',
      celularEstudiante: '',
      tipoSeguro: '',
      discapacidad: '',
      padreNombre: '',
      padreDni: '',
      padreCelular: '',
      padreViveCon: '',
      padreCorreo: '',
      padreOcupacion: '',
      madreNombre: '',
      madreDni: '',
      madreDomicilio: '',
      madreCelular: '',
      madreViveCon: '',
      madreCorreo: '',
      madreOcupacion: '',
      apoderadoNombre: '',
      apoderadoDni: '',
      apoderadoDomicilio: '',
      apoderadoCelular: '',
      apoderadoRelacion: '',
      hermanoNombre: '',
      hermanoDni: '',
      hermanoGrado2025: '',
      pagesSeen: [],
    };
    records.set(key, rec);
  }
  if (codKey && !byCod.has(codKey)) byCod.set(codKey, key);
  if (gsiKey && !byGradoSeccionItem.has(gsiKey)) byGradoSeccionItem.set(gsiKey, key);
  return rec;
}

function assignNonEmpty(rec: GeneralStudentInfo, field: GeneralFieldKey, value: string): void {
  const v = normalizeWhitespace(value);
  if (!v) return;
  const setIfEmpty = (k: keyof GeneralStudentInfo, val: string) => {
    const cur = rec[k];
    if (typeof cur === 'string' && !cur) (rec as any)[k] = val;
  };

  switch (field) {
    case 'grado':
      setIfEmpty('grado', normalizeGrado(v));
      break;
    case 'seccion':
      setIfEmpty('seccion', normalizeSeccion(v));
      break;
    case 'item':
      setIfEmpty('itemNum', v.replace(/\D/g, ''));
      break;
    case 'dni':
      setIfEmpty('dni', primaryDniKey(v));
      break;
    case 'codEst':
      setIfEmpty('codigoEstudiante', normalizeCodigoKey(v));
      break;
    case 'nombre':
      setIfEmpty('nombre', v);
      break;
    case 'fechaNac': {
      const parsed = parseFechaNacimiento(v);
      if (parsed) setIfEmpty('fechaNacimiento', parsed);
      break;
    }
    case 'edad':
      setIfEmpty('edadRaw', v.replace(/\D/g, ''));
      break;
    case 'lugarNac':
      setIfEmpty('lugarNacimiento', v);
      break;
    case 'distrito':
      setIfEmpty('distrito', v);
      break;
    case 'provincia':
      setIfEmpty('provincia', v);
      break;
    case 'domicilio':
      setIfEmpty('domicilio', v);
      break;
    case 'celularEst': {
      const ph = extractValidPhone(v.replace(/\s+/g, ''));
      if (ph) setIfEmpty('celularEstudiante', ph);
      break;
    }
    case 'seguro':
      setIfEmpty('tipoSeguro', v);
      break;
    case 'discapacidad':
      setIfEmpty('discapacidad', v);
      break;
    case 'padreNombre':
      setIfEmpty('padreNombre', v);
      break;
    case 'padreDni': {
      const m = v.match(/^(\d{7,8})\b/);
      if (m) setIfEmpty('padreDni', m[1]);
      break;
    }
    case 'padreDomicilio':
      break;
    case 'padreCelular': {
      const ph = extractValidPhone(v.replace(/\s+/g, ''));
      if (ph) setIfEmpty('padreCelular', ph);
      break;
    }
    case 'padreViveCon':
      if (isSi(v) || isNo(v)) setIfEmpty('padreViveCon', isSi(v) ? 'SI' : 'NO');
      break;
    case 'padreCorreo':
      if (v.includes('@')) setIfEmpty('padreCorreo', v);
      break;
    case 'padreOcupacion':
      setIfEmpty('padreOcupacion', v);
      break;
    case 'madreNombre':
      setIfEmpty('madreNombre', v);
      break;
    case 'madreDni': {
      const m = v.match(/^(\d{7,8})\s*(.*)$/);
      if (m) {
        setIfEmpty('madreDni', m[1]);
        if (m[2]) setIfEmpty('madreDomicilio', m[2]);
      }
      break;
    }
    case 'madreDomicilio': {
      const m = v.match(/^(\d{7,8})\s+(.*)$/);
      if (m) {
        setIfEmpty('madreDni', m[1]);
        setIfEmpty('madreDomicilio', m[2]);
      } else {
        setIfEmpty('madreDomicilio', v);
      }
      break;
    }
    case 'madreCelular': {
      const ph = extractValidPhone(v.replace(/\s+/g, ''));
      if (ph) setIfEmpty('madreCelular', ph);
      break;
    }
    case 'madreViveCon':
      if (isSi(v) || isNo(v)) setIfEmpty('madreViveCon', isSi(v) ? 'SI' : 'NO');
      break;
    case 'madreCorreo':
      if (v.includes('@')) setIfEmpty('madreCorreo', v);
      break;
    case 'madreOcupacion':
      setIfEmpty('madreOcupacion', v);
      break;
    case 'apoderadoNombre':
      setIfEmpty('apoderadoNombre', v);
      break;
    case 'apoderadoDni': {
      const m = v.match(/^(\d{7,8})\s*(.*)$/);
      if (m) {
        setIfEmpty('apoderadoDni', m[1]);
        if (m[2]) setIfEmpty('apoderadoDomicilio', m[2]);
      }
      break;
    }
    case 'apoderadoDomicilio': {
      const m = v.match(/^(\d{7,8})\s+(.*)$/);
      if (m) {
        setIfEmpty('apoderadoDni', m[1]);
        setIfEmpty('apoderadoDomicilio', m[2]);
      } else {
        setIfEmpty('apoderadoDomicilio', v);
      }
      break;
    }
    case 'apoderadoCelular': {
      const ph = extractValidPhone(v.replace(/\s+/g, ''));
      if (ph) setIfEmpty('apoderadoCelular', ph);
      break;
    }
    case 'apoderadoRelacion':
      if (v !== '0' && !/^#VALUE!/i.test(v) && !isSi(v) && !isNo(v)) {
        setIfEmpty('apoderadoRelacion', v);
      }
      break;
    case 'hermanoNombre':
      if (isMeaningfulSibling(v)) setIfEmpty('hermanoNombre', v);
      break;
    case 'hermanoDni': {
      const d = v.replace(/\D/g, '');
      if (d.length >= 7 && d.length <= 8) setIfEmpty('hermanoDni', d);
      break;
    }
    case 'hermanoGrado2025':
      if (v !== '0' && !/^NO/i.test(v)) setIfEmpty('hermanoGrado2025', v);
      break;
    default:
      break;
  }
}

interface GeneralParseResult {
  file: string;
  pages: number;
  studentsCount: number;
  trasladados: TrasladadoEntry[];
  unrecognizedPages: number[];
  fieldCounts: Record<string, number>;
  students: Map<string, GeneralStudentInfo>;
  byCod: Map<string, string>;
  byName: Map<string, string>;
}

async function parseGeneralEstudiantesPdf(filePath: string): Promise<GeneralParseResult> {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdfDoc = await getDocument({ data, verbosity: 0 }).promise;

  const records = new Map<string, GeneralStudentInfo>();
  const byCod = new Map<string, string>();
  const byGradoSeccionItem = new Map<string, string>();
  const trasladados: TrasladadoEntry[] = [];
  const unrecognizedPages: number[] = [];
  const fieldCounts: Record<string, number> = {};

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const { items, width } = await getPageItems(pdfDoc, p);
    if (items.length === 0) continue;

    // Detect TRASLADADOS summary page by viewport width < 900 or title
    const topText = normalizeHeaderToken(
      items
        .filter((it) => it.y < 140)
        .map((it) => it.str)
        .join(' ')
    );
    const isTrasladadosPage = width < 900 || topText.includes('RELACION DE ESTUDIANTES TRASLADADOS');

    if (isTrasladadosPage) {
      const rows = groupByRows(items, 4);
      for (const r of rows) {
        const line = r.map((x) => x.str).join(' ');
        if (/#VALUE!/i.test(line)) continue;
        if (r.length < 5) continue;
        if (!/^\d{1,3}$/.test(r[0].str)) continue;
        const grado = normalizeGrado(r[1].str);
        if (!GRADO_ORDER.includes(grado as (typeof GRADO_ORDER)[number])) continue;
        const seccion = normalizeSeccion(r[2].str);
        const dni = primaryDniKey(r[3].str);
        if (!/^\d{7,8}$/.test(dni)) continue;
        const rest = r.slice(4).map((x) => x.str);
        const motivoIdx = rest.findIndex((s) => /trasladado/i.test(s));
        const motivo = motivoIdx >= 0 ? rest[motivoIdx] : 'TRASLADADO';
        const nombre = normalizeWhitespace(rest.filter((_, idx) => idx !== motivoIdx).join(' '));
        trasladados.push({ num: r[0].str, grado, seccion, dni, motivo, nombre });
      }
      continue;
    }

    // Group items tightly (2.8pt) so +6pt right-column rows stay distinct from anchors
    const rows = groupByRows(items, 2.8);
    let activeCols: HeaderCol[] = [];
    let currentRec: GeneralStudentInfo | null = null;
    let currentRowY = -999;
    let pageMatched = 0;

    const colForX = (x: number): HeaderCol | null => {
      for (const c of activeCols) {
        if (x >= c.xStart && x < c.xEnd) return c;
      }
      return activeCols[activeCols.length - 1] || null;
    };

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const joinedNorm = normalizeHeaderToken(r.map((it) => it.str).join(' '));

      // Detect repeating or mid-page header rows ("ITEM" + "GRADO" + "DNI")
      if (joinedNorm.includes('ITEM') && joinedNorm.includes('GRADO') && joinedNorm.includes('DNI')) {
        const headerBand: PdfItem[] = [...r];
        // Also merge a split sibling header row within 2.5pt (e.g. y=88 right headers + y=89 left headers)
        if (i > 0 && Math.abs(r[0].y - rows[i - 1][0].y) <= 2.5) {
          const prevNorm = normalizeHeaderToken(rows[i - 1].map((it) => it.str).join(' '));
          if (!prevNorm.includes('RELACION DE ESTUDIANTES') && !prevNorm.includes('DATOS DEL')) {
            headerBand.push(...rows[i - 1]);
          }
        }
        const built = buildHeaderColumnsFromRow(headerBand, width);
        if (built.length >= 4) {
          activeCols = built;
          currentRec = null;
          currentRowY = -999;
          continue;
        }
      }

      if (activeCols.length < 3) continue;
      if (
        joinedNorm.includes('INSTITUCION EDUCATIVA') ||
        joinedNorm.includes('RELACION DE ESTUDIANTES MATRICULADOS') ||
        joinedNorm.includes('SAN RAMON')
      ) {
        continue;
      }

      const cellMap = new Map<GeneralFieldKey, string[]>();
      for (const it of r) {
        const col = colForX(it.x);
        if (!col) continue;
        const arr = cellMap.get(col.field) || [];
        arr.push(it.str);
        cellMap.set(col.field, arr);
      }

      const rawItem = (cellMap.get('item') || []).join(' ').trim();
      const rawGrado = (cellMap.get('grado') || []).join(' ').trim();
      const rawSeccion = (cellMap.get('seccion') || []).join(' ').trim();
      const rawDni = (cellMap.get('dni') || []).join(' ').trim();
      const rawCod = (cellMap.get('codEst') || []).join(' ').trim();

      const normGrado = normalizeGrado(rawGrado);
      const dniDigits = rawDni.replace(/\D/g, '');
      const codDigits = rawCod.replace(/\D/g, '');
      const hasValidId = (dniDigits.length >= 6 && dniDigits.length <= 9) || codDigits.length >= 10;
      const isNewAnchor =
        GRADO_ORDER.includes(normGrado as (typeof GRADO_ORDER)[number]) && hasValidId;

      if (isNewAnchor) {
        const rec = findGeneralStudentRecord(
          records,
          byCod,
          byGradoSeccionItem,
          normGrado,
          normalizeSeccion(rawSeccion),
          rawItem.replace(/\D/g, ''),
          dniDigits,
          codDigits
        );
        currentRec = rec;
        currentRowY = r[0].y;
        if (!rec.pagesSeen.includes(p)) rec.pagesSeen.push(p);
        pageMatched++;

        for (const [field, vals] of cellMap.entries()) {
          assignNonEmpty(rec, field, vals.join(' '));
        }
      } else if (currentRec && Math.abs(r[0].y - currentRowY) <= 9.5) {
        // Right-column row offset (~6pt below anchor) or wrapped continuation line
        for (const [field, vals] of cellMap.entries()) {
          if (
            field === 'item' ||
            field === 'grado' ||
            field === 'seccion' ||
            field === 'dni' ||
            field === 'codEst'
          ) {
            continue;
          }
          assignNonEmpty(currentRec, field, vals.join(' '));
        }
      } else if (hasValidId && !GRADO_ORDER.includes(normGrado as (typeof GRADO_ORDER)[number])) {
        // Rare case where GRADO wrapped ±1-2pt below the DNI line
        const existingKey =
          (dniDigits && records.has(primaryDniKey(dniDigits)) && primaryDniKey(dniDigits)) ||
          (codDigits && byCod.get(normalizeCodigoKey(codDigits))) ||
          '';
        if (existingKey) {
          const rec = records.get(existingKey)!;
          currentRec = rec;
          currentRowY = r[0].y;
          pageMatched++;
          for (const [field, vals] of cellMap.entries()) {
            assignNonEmpty(rec, field, vals.join(' '));
          }
        }
      }
    }

    if (pageMatched === 0) {
      unrecognizedPages.push(p);
    }
  }

  // Secondary name lookup map (for fallback cross-matching if needed)
  const byName = new Map<string, string>();
  for (const [k, rec] of records.entries()) {
    if (rec.nombre) byName.set(`${rec.grado}|${rec.seccion}|${normalizeNameKey(rec.nombre)}`, k);
    if (rec.fechaNacimiento) fieldCounts.fechaNacimiento = (fieldCounts.fechaNacimiento || 0) + 1;
    if (rec.padreViveCon || rec.madreViveCon || rec.apoderadoRelacion) {
      fieldCounts.viveConRaw = (fieldCounts.viveConRaw || 0) + 1;
    }
    if (rec.celularEstudiante || rec.padreCelular || rec.madreCelular || rec.apoderadoCelular) {
      fieldCounts.contacto = (fieldCounts.contacto || 0) + 1;
    }
    if (rec.hermanoNombre) fieldCounts.hermanos = (fieldCounts.hermanos || 0) + 1;
  }

  return {
    file: path.basename(filePath),
    pages: pdfDoc.numPages,
    studentsCount: records.size,
    trasladados,
    unrecognizedPages,
    fieldCounts,
    students: records,
    byCod,
    byName,
  };
}

// ---------------------------------------------------------------------------
// Derive conQuienVive & contacto strictly from real PDF data
// ---------------------------------------------------------------------------

function deriveConQuienVive(g: GeneralStudentInfo | undefined): string {
  if (!g) return '';
  const p = g.padreViveCon;
  const m = g.madreViveCon;
  if (p === 'SI' && m === 'SI') return 'Madre y Padre';
  if (p === 'SI' && m === 'NO') return 'Padre';
  if (m === 'SI' && p === 'NO') return 'Madre';
  if (p === 'SI' && !m) return 'Padre';
  if (m === 'SI' && !p) return 'Madre';

  // If apoderado relation explicitly names someone
  if (g.apoderadoRelacion) {
    const rel = normalizeHeaderToken(g.apoderadoRelacion);
    if (rel === 'MADRE' || rel === 'MAMA') return 'Madre';
    if (rel === 'PADRE' || rel === 'PAPA') return 'Padre';
    if (rel.includes('ABUEL')) return 'Abuelos / Familiar';
    if (rel.includes('TIO') || rel.includes('TIA')) return 'Tíos / Familiar';
    if (rel.includes('HERMAN')) return 'Hermanos / Familiar';
    return g.apoderadoRelacion;
  }
  return '';
}

function deriveContacto(g: GeneralStudentInfo | undefined): string {
  if (!g) return '';
  return g.celularEstudiante || g.padreCelular || g.madreCelular || g.apoderadoCelular || '';
}

function deriveHermanos(g: GeneralStudentInfo | undefined): string {
  if (!g || !g.hermanoNombre) return '';
  if (g.hermanoGrado2025) return `${g.hermanoNombre} (${g.hermanoGrado2025})`;
  return g.hermanoNombre;
}

// ---------------------------------------------------------------------------
// Assemble payload matching server.ts / StudentRecord schema
// ---------------------------------------------------------------------------

interface PayloadAreaLogro {
  area: string;
  nivel: string | null;
  estado?: 'EXO' | 'SIN_NL';
  descripcion: string;
  competencias: Array<{ hoja: string; nl: string | null }>;
}

interface PayloadAreaEntry {
  nota: 'AD' | 'A' | 'B' | 'C';
  descripcion: string;
}

interface PayloadStudent {
  id: string;
  dni: string;
  codigoEstudiante: string;
  name: string;
  nombre: string;
  grado: string;
  seccion: string;
  fechaNacimiento: string;
  edad: string;
  conQuienVive: string;
  viveCon: string;
  viveConObs: string;
  contacto: string;
  hermanos: string;
  lugarNacimiento: string;
  domicilio: string;
  tipoSeguro: string;
  discapacidad: string;
  // Strictly empty — never invented from PDFs!
  comprensionLectora: '';
  asisteRegularmente: '';
  llegaPuntualmente: '';
  justificaFaltas: '';
  conductaPuntaje: '';
  conductaNota: '';
  conductaDescripcion: '';
  participacionFamilia: '';
  comunicacionFamilia: '';
  situacionAfecta: '';
  apoyoFamilia: '';
  // Real grades from Consolidado PDFs (schema expected by server.ts & Step3BulkAndEdit.tsx)
  areasLogros: Record<string, PayloadAreaEntry>;
  areasEstado: Record<string, string>;
  transversales: Record<string, string>;
  calificativos: {
    bimestre: string;
    porArea: PayloadAreaLogro[];
  };
  source: 'siagie_pdf_2026';
}

interface PayloadClassroom {
  id: string;
  sede: string;
  anio: string;
  grado: string;
  gradoLabel: string;
  seccion: string;
  turno: string;
  bimestre: string;
  expectedCount: number;
  students: PayloadStudent[];
  areaIndex: Record<
    string,
    {
      dni?: string;
      codigoEstudiante?: string;
      nombres: string;
      nota: string | null;
      estado?: string;
    }[]
  >;
  sheetCoverage: Record<string, { total: number; conNl: number; exo: number; sinNl: number }>;
}

function buildAreaLogro(
  area: string,
  sheetCodes: string[],
  sheets: Record<string, Array<string | null>>
): PayloadAreaLogro {
  const comps: Array<{ hoja: string; nl: string | null }> = [];
  const allVals: Array<string | null> = [];
  const parts: string[] = [];
  let hasExo = false;

  for (const sc of sheetCodes) {
    const meta = SHEET_META[sc];
    const arr = sheets[sc] || [];
    const tokens: string[] = [];
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      comps.push({ hoja: `${meta.short}-0${i + 1}`, nl: v });
      if (v === 'EXO') hasExo = true;
      allVals.push(v);
      tokens.push(`0${i + 1}=${v ?? '|'}`);
    }
    if (arr.length > 0) {
      parts.push(`${meta.short}: ${tokens.join(', ')}`);
    }
  }

  const highest = pickHighestNl(allVals);
  let estado: 'EXO' | 'SIN_NL' | undefined;
  if (!highest) {
    estado = hasExo ? 'EXO' : 'SIN_NL';
  }

  return {
    area,
    nivel: highest,
    ...(estado ? { estado } : {}),
    descripcion: parts.join(' · '),
    competencias: comps,
  };
}

// ---------------------------------------------------------------------------
// Upstash Redis helper (only used when --apply)
// ---------------------------------------------------------------------------

async function redisCmd<T = any>(cmd: any[]): Promise<T> {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || '';
  if (!url || !token) {
    throw new Error('Faltan UPSTASH_REDIS_REST_URL o UPSTASH_REDIS_REST_TOKEN en el entorno.');
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cmd),
  });
  if (!resp.ok) {
    throw new Error(`Error Upstash Redis HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as { result: T; error?: string };
  if (json.error) throw new Error(`Error Upstash Redis: ${json.error}`);
  return json.result;
}

async function applyPayloadToRedis(
  payload: {
    classrooms: PayloadClassroom[];
    areaIndexByGradoSeccionArea: Record<string, any>;
    areaIndex: Record<string, any>;
  },
  outDir: string,
  createMissing: boolean
): Promise<void> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupTtlSeconds = 60 * 60 * 24 * 30; // 30 días

  const rawIndex = await redisCmd<string | null>(['GET', 'sanramon:aulas:index']);
  const indexArr: any[] = rawIndex ? JSON.parse(rawIndex) : [];

  // Backup index (30 days)
  if (rawIndex) {
    await redisCmd(['SET', `sanramon:backup:${timestamp}:aulas-index`, rawIndex, 'EX', backupTtlSeconds]);
  }

  const localBackup: Record<string, any> = {
    timestamp,
    indexBefore: indexArr,
    roomsBefore: {},
  };

  let created = 0;
  let updated = 0;
  let skippedMissing = 0;

  for (const room of payload.classrooms) {
    const existingEntry = indexArr.find(
      (e) =>
        normalizeGrado(e.grado || '') === room.grado &&
        normalizeSeccion(e.seccion || '') === room.seccion &&
        String(e.anio || '2026') === room.anio &&
        (!e.sede || normalizeHeaderToken(e.sede) === normalizeHeaderToken(room.sede))
    );

    const resolvedId = existingEntry?.id || room.id;
    const targetKey = `sanramon:aula:${resolvedId}`;
    const existingRaw = await redisCmd<string | null>(['GET', targetKey]);
    if (existingRaw) {
      await redisCmd(['SET', `sanramon:backup:${timestamp}:${resolvedId}`, existingRaw, 'EX', backupTtlSeconds]);
      localBackup.roomsBefore[targetKey] = JSON.parse(existingRaw);
    }

    if (!existingRaw && !createMissing) {
      skippedMissing++;
      continue;
    }

    const existingObj = existingRaw ? JSON.parse(existingRaw) : null;
    // Preserve any existing conducta*, observaciones, familia, or manual edits
    const prevByDni = new Map<string, any>();
    for (const s of existingObj?.students || []) {
      for (const k of normalizeIdKeys(s.dni || s.id || '')) prevByDni.set(k, s);
    }

    const mergedStudents = room.students.map((st) => {
      const prev =
        normalizeIdKeys(st.dni)
          .map((k) => prevByDni.get(k))
          .find(Boolean) || null;
      if (!prev) return st;

      const mergedAreasLogros: Record<string, PayloadAreaEntry> = { ...st.areasLogros };
      if (prev.areasLogros && typeof prev.areasLogros === 'object' && !Array.isArray(prev.areasLogros)) {
        for (const [area, prevVal] of Object.entries(prev.areasLogros as Record<string, any>)) {
          if (mergedAreasLogros[area] && prevVal && typeof prevVal === 'object' && prevVal.descripcion) {
            mergedAreasLogros[area] = {
              ...mergedAreasLogros[area],
              descripcion: String(prevVal.descripcion),
            };
          } else if (!mergedAreasLogros[area] && prevVal && typeof prevVal === 'object' && prevVal.nota) {
            mergedAreasLogros[area] = {
              nota: prevVal.nota,
              descripcion: String(prevVal.descripcion || ''),
            };
          }
        }
      }

      return {
        ...prev,
        ...st,
        id: prev.id || st.id,
        name: prev.name || st.name,
        nombre: prev.nombre || st.nombre,
        areasLogros: mergedAreasLogros,
        // Preserve existing behavior & auxiliary observations (never wipe V-VI / II-III!)
        conductaPuntaje: prev.conductaPuntaje ?? st.conductaPuntaje,
        conductaNota: prev.conductaNota ?? prev.conductaNivel ?? st.conductaNota,
        conductaDescripcion: prev.conductaDescripcion ?? st.conductaDescripcion,
        comprensionLectora: prev.comprensionLectora ?? st.comprensionLectora,
        asisteRegularmente: prev.asisteRegularmente ?? st.asisteRegularmente,
        llegaPuntualmente: prev.llegaPuntualmente ?? st.llegaPuntualmente,
        justificaFaltas: prev.justificaFaltas ?? st.justificaFaltas,
        participacionFamilia: prev.participacionFamilia ?? st.participacionFamilia,
        comunicacionFamilia: prev.comunicacionFamilia ?? st.comunicacionFamilia,
        situacionAfecta: prev.situacionAfecta ?? st.situacionAfecta,
        apoyoFamilia: prev.apoyoFamilia ?? st.apoyoFamilia,
        // Fill blank demographic fields from PDF only if missing previously
        fechaNacimiento: prev.fechaNacimiento || st.fechaNacimiento,
        edad: String(prev.edad || '').trim() || st.edad,
        conQuienVive: prev.conQuienVive || prev.viveCon || st.conQuienVive,
        viveCon: prev.viveCon || prev.conQuienVive || st.viveCon,
        contacto: prev.contacto || st.contacto,
        hermanos: prev.hermanos || st.hermanos,
        codigoEstudiante: prev.codigoEstudiante || st.codigoEstudiante,
      };
    });

    const nowIso = new Date().toISOString();
    const nextRevision = Math.max(Number(existingObj?.revision) || 0, Number(existingObj?.meta?.revision) || 0) + 1;
    const nextConfig = {
      ...(existingObj?.config || {}),
      sede: existingObj?.config?.sede || existingObj?.sede || room.sede,
      nivel: existingObj?.config?.nivel || 'Secundaria',
      anio: room.anio,
      grado: room.gradoLabel,
      seccion: room.seccion,
      tutor: existingObj?.config?.tutor || '',
      areasSeleccionadas:
        Array.isArray(existingObj?.config?.areasSeleccionadas) && existingObj.config.areasSeleccionadas.length > 0
          ? existingObj.config.areasSeleccionadas
          : [...ANEXO3_AREAS],
    };

    const nextRoom = {
      ...(existingObj || {}),
      id: resolvedId,
      config: nextConfig,
      sede: nextConfig.sede,
      anio: room.anio,
      grado: room.gradoLabel,
      gradoNorm: room.grado,
      seccion: room.seccion,
      turno: existingObj?.turno || room.turno,
      bimestre: room.bimestre,
      expectedCount: room.expectedCount,
      students: mergedStudents,
      areaIndex: room.areaIndex,
      sheetCoverage: room.sheetCoverage,
      updatedAt: nowIso,
      revision: nextRevision,
      lastEditedBy: 'SIAGIE-2026-PDF-CLI',
      meta: {
        ...(existingObj?.meta || {}),
        revision: nextRevision,
        updatedAt: nowIso,
        updatedByRole: existingObj?.meta?.updatedByRole || 'ROL_ADMIN',
        updatedByName: 'SIAGIE-2026-PDF-CLI',
        tutorValidado: Boolean(existingObj?.meta?.tutorValidado),
        tutorValidadoPor: existingObj?.meta?.tutorValidadoPor || '',
        tutorValidadoAt: existingObj?.meta?.tutorValidadoAt || '',
        bloqueosPorRol: existingObj?.meta?.bloqueosPorRol || {},
      },
      source: 'siagie_pdf_2026',
    };

    await redisCmd(['SET', targetKey, JSON.stringify(nextRoom)]);

    if (!existingEntry) {
      indexArr.push({
        id: resolvedId,
        sede: nextConfig.sede,
        nivel: nextConfig.nivel,
        anio: room.anio,
        grado: room.gradoLabel,
        seccion: room.seccion,
        turno: nextRoom.turno,
        tutor: nextConfig.tutor,
        studentCount: mergedStudents.length,
        updatedAt: nowIso,
        revision: nextRevision,
        lastEditedBy: 'SIAGIE-2026-PDF-CLI',
        hasEditPin: false,
        tutorValidado: false,
        updatedByRole: 'ROL_ADMIN',
        bloqueosPorRol: {},
      });
      created++;
    } else {
      existingEntry.sede = nextConfig.sede;
      existingEntry.grado = room.gradoLabel;
      existingEntry.studentCount = mergedStudents.length;
      existingEntry.updatedAt = nowIso;
      existingEntry.revision = nextRevision;
      existingEntry.lastEditedBy = 'SIAGIE-2026-PDF-CLI';
      updated++;
    }
  }

  await redisCmd(['SET', 'sanramon:aulas:index', JSON.stringify(indexArr.slice(0, 120))]);
  await redisCmd([
    'SET',
    `sanramon:siagie:area-index:2026`,
    JSON.stringify(payload.areaIndexByGradoSeccionArea),
  ]);

  fs.writeFileSync(path.join(outDir, 'redis-backup.json'), JSON.stringify(localBackup, null, 2));
  console.log(
    `\n✅ Aplicado en Upstash Redis (respaldo 30 días: sanramon:backup:${timestamp}:*).\n` +
      `   Creadas: ${created} | Actualizadas: ${updated} | Omitidas: ${skippedMissing}`
  );
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  assertNotInPublic(opts.inDir, '--in-dir');
  assertNotInPublic(opts.outDir, '--out-dir');

  const inDir = path.resolve(process.cwd(), opts.inDir);
  if (!fs.existsSync(inDir)) {
    throw new Error(`No existe el directorio de entrada: ${inDir}`);
  }
  const files = fs.readdirSync(inDir).filter((f) => /\.pdf$/i.test(f));

  const consolidadoFiles = files
    .filter((f) => /^Consolidado_/i.test(f))
    .sort((a, b) => a.localeCompare(b));
  const generalFile = files.find((f) => /^GENERAL_ESTUDIANTES/i.test(f));

  if (consolidadoFiles.length === 0) {
    throw new Error(`No se encontraron PDFs Consolidado_*.pdf en ${inDir}`);
  }
  if (!generalFile) {
    throw new Error(`No se encontró GENERAL_ESTUDIANTES*.pdf en ${inDir}`);
  }

  console.log(`📂 Entrada: ${opts.inDir}`);
  console.log(`📁 Salida privada: ${opts.outDir}`);
  console.log(`📄 Consolidados (${consolidadoFiles.length}): ${consolidadoFiles.join(', ')}`);
  console.log(`📄 Padrón general: ${generalFile}\n`);

  const consolidadoMap = new Map<string, ConsolidadoStudent>();
  const gradeReports: ConsolidadoGradeStats[] = [];

  for (const cf of consolidadoFiles) {
    const rep = await parseConsolidadoPdf(path.join(inDir, cf), consolidadoMap);
    gradeReports.push(rep);
    console.log(
      `  [${rep.grado}] secciones ${rep.parsedSecciones}/${rep.expectedSecciones} · estudiantes ${rep.parsedEstudiantes}/${rep.expectedEstudiantes} · páginas resumen omitidas: ${rep.skippedSummaryPages.length} · colisiones corregidas: ${rep.collisionFixes.length}`
    );
  }

  console.log(`\n⏳ Parseando ${generalFile}...`);
  const generalRes = await parseGeneralEstudiantesPdf(path.join(inDir, generalFile));
  console.log(
    `  [GENERAL] páginas: ${generalRes.pages} · registros: ${generalRes.studentsCount} · trasladados: ${generalRes.trasladados.length} · páginas no reconocidas: ${generalRes.unrecognizedPages.length}`
  );

  // Build lookup sets of TRASLADADO DNIs (raw + zero-padded) and normalized names
  const trasladadoDnis = new Set<string>();
  const trasladadoNames = new Set<string>();
  for (const t of generalRes.trasladados) {
    for (const k of normalizeIdKeys(t.dni)) trasladadoDnis.add(k);
    if (t.nombre) trasladadoNames.add(`${t.grado}|${normalizeNameKey(t.nombre)}`);
  }

  // Group consolidado students into classrooms, excluding TRASLADADOS
  const classroomBuckets = new Map<string, ConsolidadoStudent[]>();
  const excludedTrasladados: Array<{ grado: string; seccion: string; id: string; nombre: string }> = [];
  const unmatchedInGeneral: Array<{ grado: string; seccion: string; id: string; nombre: string }> = [];
  let matchedByDni = 0;
  let matchedByCod = 0;
  let matchedByName = 0;

  let withFechaNac = 0;
  let withEdad = 0;
  let withViveCon = 0;
  let withContacto = 0;
  let withHermanos = 0;

  for (const cs of consolidadoMap.values()) {
    const isTrasladado =
      normalizeIdKeys(cs.id).some((k) => trasladadoDnis.has(k)) ||
      (cs.codigoEstudiante && normalizeIdKeys(cs.codigoEstudiante).some((k) => trasladadoDnis.has(k))) ||
      trasladadoNames.has(`${cs.grado}|${normalizeNameKey(cs.nombre)}`);
    if (isTrasladado) {
      excludedTrasladados.push({ grado: cs.grado, seccion: cs.seccion, id: cs.id, nombre: cs.nombre });
      continue;
    }
    const ck = `${cs.grado}|${cs.seccion}`;
    const arr = classroomBuckets.get(ck) || [];
    arr.push(cs);
    classroomBuckets.set(ck, arr);
  }

  const classrooms: PayloadClassroom[] = [];
  const areaIndexByGradoSeccionArea: Record<string, any> = {};
  const areaIndex: Record<string, any> = {};

  const sortedBucketKeys = Array.from(classroomBuckets.keys()).sort((a, b) => {
    const [ga, sa] = a.split('|');
    const [gb, sb] = b.split('|');
    return (
      GRADO_ORDER.indexOf(ga as (typeof GRADO_ORDER)[number]) -
        GRADO_ORDER.indexOf(gb as (typeof GRADO_ORDER)[number]) || sa.localeCompare(sb)
    );
  });

  for (const ck of sortedBucketKeys) {
    const [grado, seccion] = ck.split('|');
    const rawList = (classroomBuckets.get(ck) || []).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const { sede, turno } = inferSedeFromGradoSeccion(grado, seccion);
    const roomId = canonicalAulaId(sede, opts.anio, grado, seccion, turno);

    const sheetCoverage: Record<string, { total: number; conNl: number; exo: number; sinNl: number }> = {};
    for (const a of ANEXO3_AREAS) {
      sheetCoverage[a] = { total: rawList.length, conNl: 0, exo: 0, sinNl: 0 };
    }

    const students: PayloadStudent[] = rawList.map((cs, idx) => {
      // Cross-reference GENERAL_ESTUDIANTES
      let gRec: GeneralStudentInfo | undefined;
      for (const k of normalizeIdKeys(cs.id)) {
        if (generalRes.students.has(k)) {
          gRec = generalRes.students.get(k);
          matchedByDni++;
          break;
        }
      }
      if (!gRec && cs.codigoEstudiante) {
        const ckKey = generalRes.byCod.get(normalizeCodigoKey(cs.codigoEstudiante));
        if (ckKey && generalRes.students.has(ckKey)) {
          gRec = generalRes.students.get(ckKey);
          matchedByCod++;
        }
      }
      if (!gRec) {
        const nk = `${cs.grado}|${cs.seccion}|${normalizeNameKey(cs.nombre)}`;
        const nameKey = generalRes.byName.get(nk);
        if (nameKey && generalRes.students.has(nameKey)) {
          gRec = generalRes.students.get(nameKey);
          matchedByName++;
        }
      }
      if (!gRec) {
        unmatchedInGeneral.push({ grado: cs.grado, seccion: cs.seccion, id: cs.id, nombre: cs.nombre });
      }

      const fechaNacimiento = gRec?.fechaNacimiento || '';
      const edadFromFecha = fechaNacimiento ? computeEdadFromFecha(fechaNacimiento, Number(opts.anio)) : null;
      const edadNum =
        edadFromFecha ?? (gRec?.edadRaw && Number(gRec.edadRaw) >= 8 && Number(gRec.edadRaw) <= 25 ? Number(gRec.edadRaw) : null);
      const conQuienVive = deriveConQuienVive(gRec);
      const contacto = deriveContacto(gRec);
      const hermanos = deriveHermanos(gRec);

      if (fechaNacimiento) withFechaNac++;
      if (edadNum !== null) withEdad++;
      if (conQuienVive) withViveCon++;
      if (contacto) withContacto++;
      if (hermanos) withHermanos++;

      const porArea: PayloadAreaLogro[] = [
        buildAreaLogro('Matemática', ['063-MATE'], cs.sheets),
        buildAreaLogro('Comunicación', ['017-COMU'], cs.sheets),
        buildAreaLogro('Personal Social', ['0010-DESARR PCC', '014-CCSS'], cs.sheets),
        buildAreaLogro('Ciencia y Tecnología', ['0004-CIENC TEC'], cs.sheets),
        buildAreaLogro('Inglés como lengua extranjera', ['057-INGL'], cs.sheets),
        buildAreaLogro('Arte y Cultura', ['0001-ART Y CULT'], cs.sheets),
        buildAreaLogro('Educación Física', ['031-EFIS'], cs.sheets),
        buildAreaLogro('Otras', ['032-ETRA', '035-EREL'], cs.sheets),
      ];

      const areasLogros: Record<string, PayloadAreaEntry> = {};
      const areasEstado: Record<string, string> = {};

      for (const pa of porArea) {
        if (pa.nivel === 'AD' || pa.nivel === 'A' || pa.nivel === 'B' || pa.nivel === 'C') {
          areasLogros[pa.area] = { nota: pa.nivel, descripcion: pa.descripcion };
          sheetCoverage[pa.area].conNl++;
        } else if (pa.estado === 'EXO') {
          areasEstado[pa.area] = 'EXO';
          sheetCoverage[pa.area].exo++;
        } else {
          areasEstado[pa.area] = 'SIN_NL';
          sheetCoverage[pa.area].sinNl++;
        }
      }

      // Preserve EREL exoneration explicitly even when EPT has a grade in "Otras"
      const erelArr = cs.sheets['035-EREL'] || [];
      if (erelArr.some((v) => v === 'EXO')) {
        areasEstado['Educación Religiosa'] = 'EXO';
      }

      const transversales: Record<string, string> = {};
      const tic = pickHighestNl(cs.sheets['0006-DESEN TIC'] || []);
      const auto = pickHighestNl(cs.sheets['0007-GEST AUTO'] || []);
      if (tic) transversales.TIC = tic;
      if (auto) transversales['Autonomía'] = auto;

      const realDni = gRec?.dni || (cs.codigoEstudiante ? normalizeCodigoKey(cs.codigoEstudiante) : cs.id);
      return {
        id: realDni || cs.id || `${roomId}-s${idx + 1}`,
        dni: realDni,
        codigoEstudiante: cs.codigoEstudiante || gRec?.codigoEstudiante || '',
        name: cs.nombre,
        nombre: cs.nombre,
        grado: GRADO_LABEL[cs.grado] || cs.grado,
        seccion: cs.seccion,
        fechaNacimiento,
        edad: edadNum !== null ? String(edadNum) : '',
        conQuienVive,
        viveCon: conQuienVive,
        viveConObs: '',
        contacto,
        hermanos,
        lugarNacimiento: gRec?.lugarNacimiento || '',
        domicilio: gRec?.domicilio || '',
        tipoSeguro: gRec?.tipoSeguro || '',
        discapacidad: gRec?.discapacidad || '',
        comprensionLectora: '',
        asisteRegularmente: '',
        llegaPuntualmente: '',
        justificaFaltas: '',
        conductaPuntaje: '',
        conductaNota: '',
        conductaDescripcion: '',
        participacionFamilia: '',
        comunicacionFamilia: '',
        situacionAfecta: '',
        apoyoFamilia: '',
        areasLogros,
        areasEstado,
        transversales,
        calificativos: {
          bimestre: opts.bimestre,
          porArea,
        },
        source: 'siagie_pdf_2026',
      };
    });

    const roomAreaIndex: PayloadClassroom['areaIndex'] = {};
    for (const a of ANEXO3_AREAS) {
      const idxKey = `${grado}|${seccion}|${a}`;
      areaIndexByGradoSeccionArea[idxKey] = {
        roomId,
        grado,
        seccion,
        area: a,
        coverage: sheetCoverage[a],
      };
      const entries = students.map((s) => ({
        dni: s.dni,
        codigoEstudiante: s.codigoEstudiante,
        nombres: s.name,
        nota: s.areasLogros[a]?.nota || null,
        estado: s.areasEstado[a] || (s.areasLogros[a]?.nota ? undefined : 'SIN_NL'),
      }));
      areaIndex[idxKey] = entries;
      roomAreaIndex[a] = entries;
    }

    classrooms.push({
      id: roomId,
      sede,
      anio: opts.anio,
      grado,
      gradoLabel: GRADO_LABEL[grado] || grado,
      seccion,
      turno,
      bimestre: opts.bimestre,
      expectedCount: students.length,
      students,
      areaIndex: roomAreaIndex,
      sheetCoverage,
    });
  }

  // Anonymized aggregate spot-checks (no hardcoded student names in source or stdout)
  const spotChecks = {
    quintoC_ArtBlankCount: classrooms
      .find((c) => c.grado === 'QUINTO' && c.seccion === 'C')
      ?.students.filter((s) =>
        s.calificativos.porArea
          .find((x) => x.area === 'Arte y Cultura')
          ?.competencias.some((c) => c.nl === null)
      ).length ?? 0,
    cuarto_ErelExoCount: classrooms
      .filter((c) => c.grado === 'CUARTO')
      .reduce(
        (acc, c) =>
          acc + c.students.filter((s) => s.areasEstado['Educación Religiosa'] === 'EXO').length,
        0
      ),
    totalAreaIndexKeys: Object.keys(areaIndexByGradoSeccionArea).length,
    totalStudentsWithAnyNl: classrooms.reduce(
      (acc, c) => acc + c.students.filter((s) => Object.keys(s.areasLogros).length > 0).length,
      0
    ),
  };

  const totalActive = classrooms.reduce((a, c) => a + c.students.length, 0);
  const auditReport = {
    generatedAt: new Date().toISOString(),
    anio: opts.anio,
    bimestre: opts.bimestre,
    totals: {
      classrooms: classrooms.length,
      consolidadoRawStudents: consolidadoMap.size,
      trasladadosExcluded: excludedTrasladados.length,
      trasladadosInPdf: generalRes.trasladados.length,
      activeStudents: totalActive,
      matchedByDni,
      matchedByCod,
      matchedByName,
      unmatchedInGeneral: unmatchedInGeneral.length,
      withFechaNacimiento: withFechaNac,
      withEdad,
      withConQuienVive: withViveCon,
      withContacto,
      withHermanos,
    },
    consolidados: gradeReports,
    general: {
      file: generalRes.file,
      pages: generalRes.pages,
      studentsParsed: generalRes.studentsCount,
      unrecognizedPages: generalRes.unrecognizedPages,
      fieldCounts: generalRes.fieldCounts,
      trasladados: generalRes.trasladados,
    },
    excludedTrasladados,
    unmatchedInGeneralSample: unmatchedInGeneral.slice(0, 30),
    spotChecks,
  };

  fs.mkdirSync(opts.outDir, { recursive: true });
  const payload = {
    generatedAt: auditReport.generatedAt,
    anio: opts.anio,
    bimestre: opts.bimestre,
    classrooms,
    areaIndexByGradoSeccionArea,
    areaIndex,
  };

  fs.writeFileSync(path.join(opts.outDir, 'audit-report.json'), JSON.stringify(auditReport, null, 2));
  fs.writeFileSync(path.join(opts.outDir, 'siagie-2026-payload.json'), JSON.stringify(payload));

  console.log(`\n✅ Extracción completada (dry-run guardado en ${opts.outDir}/)`);
  console.log(`   Aulas activas: ${classrooms.length} | Brutos Consolidado: ${consolidadoMap.size} | Trasladados excluidos: ${excludedTrasladados.length} | Activos: ${totalActive}`);
  console.log(`   Cruce GENERAL: DNI=${matchedByDni}, Cód=${matchedByCod}, Nombre=${matchedByName}, Sin cruce=${unmatchedInGeneral.length}`);
  console.log(`   Campos poblados: F.Nac=${withFechaNac} | Edad=${withEdad} | ViveCon=${withViveCon} | Contacto=${withContacto} | Hermanos=${withHermanos}`);
  console.log(`   Spot-check CUARTO EREL EXO: ${spotChecks.cuarto_ErelExoCount} | QUINTO C Arte blank comps: ${spotChecks.quintoC_ArtBlankCount}`);
  console.log(`   Índice (grado,sección,área): ${spotChecks.totalAreaIndexKeys} claves | Estudiantes con al menos 1 NL: ${spotChecks.totalStudentsWithAnyNl}`);
  if (generalRes.unrecognizedPages.length > 0) {
    console.log(`   ⚠ Páginas no reconocidas en GENERAL (${generalRes.unrecognizedPages.length}): ${generalRes.unrecognizedPages.join(', ')}`);
  }

  if (opts.apply) {
    await applyPayloadToRedis(payload, opts.outDir, opts.createMissing);
  }
}

main().catch((err) => {
  console.error('❌ Error:', err?.message || err);
  process.exit(1);
});
