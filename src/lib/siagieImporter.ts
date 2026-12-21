import JSZip from 'jszip';
import type { NivelLogro, StudentRecord } from '../types';
import { getAreaDefaultDescription } from './templates';
import { scoreToNivelLogro } from './phraseBank';

export interface ParsedSheet {
  name: string;
  rows: string[][];
}

export interface ColumnMapping {
  studentCol: number; // -1 if none
  dniCol: number; // -1 if none
  areaCol: number; // -1 if using fixed area
  levelCol: number; // -1 if none
  descCol: number; // -1 if none
  fixedArea: string; // used when areaCol === -1
}

export interface SiagieMatchedRow {
  rowIndex: number; // 1-based row number in input
  rawStudent: string;
  rawDni: string;
  rawArea: string;
  rawLevel: string;
  rawDesc: string;
  studentId: string;
  studentName: string;
  matchType: 'DNI' | 'Código' | 'Nombre exacto' | 'Coincidencia parcial';
  area: string;
  nota: NivelLogro;
  descripcion: string;
}

export interface SiagieUnmatchedRow {
  rowIndex: number;
  rawStudent: string;
  rawDni: string;
  rawArea: string;
  rawLevel: string;
  reason: string;
}

export interface SiagieMatchSummary {
  matched: SiagieMatchedRow[];
  unmatched: SiagieUnmatchedRow[];
  skippedOutOfScope: number;
  uniqueStudentsCount: number;
  affectedAreas: string[];
}

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_ROWS = 4000;

function colLettersToIndex(ref: string): number {
  const letters = ref.replace(/\d+/g, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function getElementsByLocalName(parent: Document | Element, tag: string): Element[] {
  const all = parent.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === tag) out.push(all[i]);
  }
  return out;
}

function parseXml(text: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  return doc;
}

export async function parseXlsxFile(file: File): Promise<ParsedSheet[]> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('El archivo excede el tamaño máximo permitido (6 MB).');
  }
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  // Read sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = parseXml(await ssFile.async('text'));
    const siNodes = getElementsByLocalName(ssXml, 'si');
    for (const si of siNodes) {
      const tNodes = getElementsByLocalName(si, 't');
      sharedStrings.push(tNodes.map((t) => t.textContent || '').join(''));
    }
  }

  // Read workbook.xml and rels to get sheet names & paths
  const wbFile = zip.file('xl/workbook.xml');
  if (!wbFile) {
    throw new Error('El archivo .xlsx no contiene una estructura de libro válida.');
  }
  const wbXml = parseXml(await wbFile.async('text'));
  const relsMap = new Map<string, string>();
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (relsFile) {
    const relsXml = parseXml(await relsFile.async('text'));
    for (const rel of getElementsByLocalName(relsXml, 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (id && target) {
        const normalized = target.replace(/^\/+/, '');
        relsMap.set(id, normalized.startsWith('xl/') ? normalized : `xl/${normalized}`);
      }
    }
  }

  const sheetNodes = getElementsByLocalName(wbXml, 'sheet');
  const sheets: ParsedSheet[] = [];

  for (let sIdx = 0; sIdx < sheetNodes.length; sIdx++) {
    const node = sheetNodes[sIdx];
    const name = node.getAttribute('name') || `Hoja ${sIdx + 1}`;
    const rId =
      node.getAttribute('r:id') ||
      node.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
      '';
    const targetPath = relsMap.get(rId) || `xl/worksheets/sheet${sIdx + 1}.xml`;
    const sheetFile = zip.file(targetPath);
    if (!sheetFile) continue;

    const sheetXml = parseXml(await sheetFile.async('text'));
    const rowNodes = getElementsByLocalName(sheetXml, 'row');
    const rows: string[][] = [];

    for (let r = 0; r < Math.min(rowNodes.length, MAX_ROWS); r++) {
      const rowNode = rowNodes[r];
      const cellNodes = getElementsByLocalName(rowNode, 'c');
      const rowData: string[] = [];
      for (const c of cellNodes) {
        const ref = c.getAttribute('r') || '';
        const colIdx = ref ? colLettersToIndex(ref) : rowData.length;
        const type = c.getAttribute('t') || '';
        let val = '';
        if (type === 's') {
          const vNode = getElementsByLocalName(c, 'v')[0];
          const sIndex = Number(vNode?.textContent || -1);
          val = Number.isInteger(sIndex) && sIndex >= 0 && sIndex < sharedStrings.length
            ? sharedStrings[sIndex]
            : '';
        } else if (type === 'inlineStr') {
          val = getElementsByLocalName(c, 't')
            .map((t) => t.textContent || '')
            .join('');
        } else {
          const vNode = getElementsByLocalName(c, 'v')[0];
          val = vNode?.textContent ?? '';
        }
        while (rowData.length < colIdx) rowData.push('');
        rowData[colIdx] = String(val).trim();
      }
      if (rowData.some((cell) => cell.length > 0)) {
        rows.push(rowData);
      }
    }

    if (rows.length > 0) {
      sheets.push({ name, rows });
    }
  }

  if (!sheets.length) {
    throw new Error('No se encontraron filas con datos dentro del archivo .xlsx.');
  }
  return sheets;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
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

export function parseDelimitedText(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, MAX_ROWS);
  if (!lines.length) return [];

  // Detect best delimiter from first non-empty lines
  const sample = lines.slice(0, 5).join('\n');
  const countTab = (sample.match(/\t/g) || []).length;
  const countSemi = (sample.match(/;/g) || []).length;
  const countComma = (sample.match(/,/g) || []).length;

  let delimiter = '\t';
  if (countTab > 0 && countTab >= countSemi) delimiter = '\t';
  else if (countSemi > 0 && countSemi >= countComma) delimiter = ';';
  else if (countComma > 0) delimiter = ',';

  return lines.map((line) => splitCsvLine(line, delimiter));
}

export async function parseCsvFile(file: File): Promise<ParsedSheet[]> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('El archivo excede el tamaño máximo permitido (6 MB).');
  }
  const text = await file.text();
  const rows = parseDelimitedText(text);
  if (!rows.length) {
    throw new Error('El archivo CSV está vacío.');
  }
  return [{ name: file.name, rows }];
}

function stripAccents(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function guessColumnMapping(
  headers: string[],
  availableAreas: string[],
  restrictedArea?: string
): ColumnMapping {
  let studentCol = -1;
  let dniCol = -1;
  let areaCol = -1;
  let levelCol = -1;
  let descCol = -1;

  headers.forEach((h, i) => {
    const k = stripAccents(h);
    if (!k) return;
    if (dniCol === -1 && (k.includes('dni') || k.includes('codigo') || k.includes('cod_est') || k.includes('id'))) {
      dniCol = i;
      return;
    }
    if (
      studentCol === -1 &&
      (k.includes('estudiante') ||
        k.includes('alumno') ||
        k.includes('apellido') ||
        k.includes('nombre'))
    ) {
      studentCol = i;
      return;
    }
    if (
      areaCol === -1 &&
      (k.includes('area') || k.includes('curso') || k.includes('asignatura') || k.includes('materia'))
    ) {
      areaCol = i;
      return;
    }
    if (
      levelCol === -1 &&
      (k.includes('logro') ||
        k.includes('calificacion') ||
        k.includes('nota') ||
        k.includes('nivel') ||
        k === 'nl')
    ) {
      levelCol = i;
      return;
    }
    if (
      descCol === -1 &&
      (k.includes('conclusion') ||
        k.includes('descriptiv') ||
        k.includes('observacion') ||
        k.includes('comentario') ||
        k.includes('descripcion'))
    ) {
      descCol = i;
    }
  });

  // Fallback positional guess if headers were generic
  if (studentCol === -1 && headers.length >= 1) studentCol = 0;
  if (levelCol === -1 && headers.length >= 2) {
    levelCol = areaCol === 1 ? (headers.length >= 3 ? 2 : -1) : 1;
  }

  const defaultFixed =
    restrictedArea && restrictedArea !== 'ALL'
      ? restrictedArea
      : availableAreas[0] || 'Matemática';

  return {
    studentCol,
    dniCol,
    areaCol: restrictedArea && restrictedArea !== 'ALL' ? -1 : areaCol,
    levelCol,
    descCol,
    fixedArea: defaultFixed,
  };
}

export function parseNivelLogroInput(raw: string): NivelLogro | null {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (!cleaned) return null;
  if (cleaned === 'AD' || cleaned === 'A' || cleaned === 'B' || cleaned === 'C') {
    return cleaned;
  }
  const letterMatch = cleaned.match(/^(AD|A|B|C)\b/);
  if (letterMatch) return letterMatch[1] as NivelLogro;
  return scoreToNivelLogro(cleaned);
}

export function normalizeAreaName(raw: string, availableAreas: string[]): string {
  const k = stripAccents(raw);
  if (!k) return '';
  for (const a of availableAreas) {
    if (stripAccents(a) === k) return a;
  }
  // Common SIAGIE abbreviations & aliases
  const aliasMap: Array<[string[], string]> = [
    [['mat', 'matematica', 'matematicas'], 'Matemática'],
    [['com', 'comunicacion'], 'Comunicación'],
    [['ccss', 'cc.ss', 'cc.ss.', 'ciencias sociales', 'personal social'], 'Ciencias Sociales'],
    [['dpcc', 'desarrollo personal', 'civica'], 'Desarrollo Personal, Ciudadanía y Cívica'],
    [['cyt', 'c y t', 'ciencia y tecnologia', 'ciencia'], 'Ciencia y Tecnología'],
    [['ing', 'ingles', 'english'], 'Inglés como lengua extranjera'],
    [['art', 'arte', 'arte y cultura'], 'Arte y Cultura'],
    [['ef', 'educacion fisica', 'ed. fisica'], 'Educación Física'],
    [['rel', 'religion', 'educacion religiosa', 'ed. religiosa'], 'Educación Religiosa'],
    [['ept', 'educacion para el trabajo', 'trabajo'], 'Educación para el Trabajo'],
    [['otras', 'otros', 'quechua', 'castellano'], 'Otras'],
  ];
  for (const [aliases, canonical] of aliasMap) {
    if (aliases.some((alias) => k === alias || k.includes(alias))) {
      const found = availableAreas.find((a) => stripAccents(a) === stripAccents(canonical));
      return found || canonical;
    }
  }
  // Partial substring match against availableAreas
  const partial = availableAreas.find(
    (a) => stripAccents(a).includes(k) || k.includes(stripAccents(a))
  );
  return partial || raw.trim();
}

function normalizeNameTokens(raw: string): string[] {
  return stripAccents(raw)
    .replace(/^\d{1,3}[\.\)\-\s]+/, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function normalizeFullNameKey(raw: string): string {
  return normalizeNameTokens(raw).sort().join(' ');
}

function findMatchingStudent(
  rawStudent: string,
  rawDni: string,
  students: StudentRecord[]
): { student: StudentRecord; matchType: SiagieMatchedRow['matchType'] } | null {
  const cleanDni = rawDni.replace(/\s+/g, '').toLowerCase();
  if (cleanDni) {
    const byDni = students.find(
      (s) => s.dni && s.dni.replace(/\s+/g, '').toLowerCase() === cleanDni
    );
    if (byDni) return { student: byDni, matchType: 'DNI' };

    const byCode = students.find(
      (s) =>
        s.codigoEstudiante &&
        s.codigoEstudiante.replace(/\s+/g, '').toLowerCase() === cleanDni
    );
    if (byCode) return { student: byCode, matchType: 'Código' };

    // Also allow checking if rawDni was embedded inside student name
    if (!rawStudent.trim()) {
      return null;
    }
  }

  const trimmedName = rawStudent.trim();
  if (!trimmedName) return null;

  // Check if student name column actually holds a DNI/code
  const exactDniInName = students.find(
    (s) =>
      (s.dni && s.dni.replace(/\s+/g, '') === trimmedName.replace(/\s+/g, '')) ||
      (s.codigoEstudiante &&
        s.codigoEstudiante.replace(/\s+/g, '').toLowerCase() === trimmedName.replace(/\s+/g, '').toLowerCase())
  );
  if (exactDniInName) return { student: exactDniInName, matchType: 'DNI' };

  const targetSorted = normalizeFullNameKey(trimmedName);
  if (!targetSorted) return null;

  // 1) Exact normalized match (handles "APELLIDOS, NOMBRES" vs "NOMBRES APELLIDOS")
  const exact = students.find((s) => normalizeFullNameKey(s.name) === targetSorted);
  if (exact) return { student: exact, matchType: 'Nombre exacto' };

  // 2) High-confidence token overlap (>= 75% and at least 2 matching tokens, unique winner)
  const targetTokens = new Set(normalizeNameTokens(trimmedName));
  if (targetTokens.size < 2) return null;

  let bestStudent: StudentRecord | null = null;
  let bestScore = 0;
  let tied = false;

  for (const s of students) {
    const sTokens = normalizeNameTokens(s.name);
    if (sTokens.length < 2) continue;
    let overlap = 0;
    for (const t of sTokens) {
      if (targetTokens.has(t)) overlap += 1;
    }
    const ratio = overlap / Math.max(targetTokens.size, sTokens.length);
    const minRatio = overlap / Math.min(targetTokens.size, sTokens.length);
    const score = Math.max(ratio, minRatio >= 0.99 && overlap >= 2 ? 0.85 : 0);
    if (overlap >= 2 && score >= 0.72) {
      if (score > bestScore + 0.01) {
        bestScore = score;
        bestStudent = s;
        tied = false;
      } else if (Math.abs(score - bestScore) <= 0.01) {
        tied = true;
      }
    }
  }

  if (bestStudent && !tied) {
    return { student: bestStudent, matchType: 'Coincidencia parcial' };
  }
  return null;
}

export function matchSiagieRows(
  rows: string[][],
  hasHeader: boolean,
  mapping: ColumnMapping,
  students: StudentRecord[],
  availableAreas: string[],
  restrictedArea?: string
): SiagieMatchSummary {
  const startIdx = hasHeader ? 1 : 0;
  const matched: SiagieMatchedRow[] = [];
  const unmatched: SiagieUnmatchedRow[] = [];
  let skippedOutOfScope = 0;
  const uniqueIds = new Set<string>();
  const affectedAreasSet = new Set<string>();

  for (let i = startIdx; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.some((c) => c.trim().length > 0)) continue;

    const rawStudent = mapping.studentCol >= 0 ? String(row[mapping.studentCol] || '').trim() : '';
    const rawDni = mapping.dniCol >= 0 ? String(row[mapping.dniCol] || '').trim() : '';
    const rawArea = mapping.areaCol >= 0 ? String(row[mapping.areaCol] || '').trim() : '';
    const rawLevel = mapping.levelCol >= 0 ? String(row[mapping.levelCol] || '').trim() : '';
    const rawDesc = mapping.descCol >= 0 ? String(row[mapping.descCol] || '').trim() : '';

    if (!rawStudent && !rawDni) {
      unmatched.push({
        rowIndex: i + 1,
        rawStudent,
        rawDni,
        rawArea,
        rawLevel,
        reason: 'Fila sin nombre ni DNI/código',
      });
      continue;
    }

    const resolvedArea =
      mapping.areaCol >= 0
        ? normalizeAreaName(rawArea, availableAreas)
        : mapping.fixedArea;

    if (
      restrictedArea &&
      restrictedArea !== 'ALL' &&
      stripAccents(resolvedArea) !== stripAccents(restrictedArea)
    ) {
      skippedOutOfScope += 1;
      continue;
    }

    const nota = parseNivelLogroInput(rawLevel);
    if (!nota) {
      unmatched.push({
        rowIndex: i + 1,
        rawStudent,
        rawDni,
        rawArea: resolvedArea,
        rawLevel,
        reason: rawLevel
          ? `Nivel inválido ("${rawLevel}"). Usa AD, A, B, C o 0–20.`
          : 'Sin nivel de logro',
      });
      continue;
    }

    if (!resolvedArea) {
      unmatched.push({
        rowIndex: i + 1,
        rawStudent,
        rawDni,
        rawArea,
        rawLevel,
        reason: 'Sin área curricular asignada',
      });
      continue;
    }

    const hit = findMatchingStudent(rawStudent, rawDni, students);
    if (!hit) {
      unmatched.push({
        rowIndex: i + 1,
        rawStudent,
        rawDni,
        rawArea: resolvedArea,
        rawLevel: nota,
        reason: 'No coincide con la nómina del Punto I',
      });
      continue;
    }

    uniqueIds.add(hit.student.id);
    affectedAreasSet.add(resolvedArea);
    matched.push({
      rowIndex: i + 1,
      rawStudent,
      rawDni,
      rawArea,
      rawLevel,
      rawDesc,
      studentId: hit.student.id,
      studentName: hit.student.name,
      matchType: hit.matchType,
      area: resolvedArea,
      nota,
      descripcion: rawDesc,
    });
  }

  return {
    matched,
    unmatched,
    skippedOutOfScope,
    uniqueStudentsCount: uniqueIds.size,
    affectedAreas: Array.from(affectedAreasSet),
  };
}

/**
 * Strictly updates ONLY Punto IV (areasLogros) without touching II–III, V–VI, VII, or VIII.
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
    if (!rows || !rows.length) return student;

    const nextAreasLogros = { ...(student.areasLogros || {}) };
    let nextDni = student.dni;

    for (const r of rows) {
      const existingEntry = nextAreasLogros[r.area];
      const nextDesc = r.descripcion
        ? r.descripcion
        : opts.fillDefaultDescIfEmpty
        ? getAreaDefaultDescription(r.area, r.nota)
        : existingEntry?.descripcion || getAreaDefaultDescription(r.area, r.nota);

      nextAreasLogros[r.area] = {
        nota: r.nota,
        descripcion: nextDesc,
      };

      if (opts.saveDniIfEmpty && !nextDni && r.rawDni && /^\d{8}$/.test(r.rawDni.replace(/\s+/g, ''))) {
        nextDni = r.rawDni.replace(/\s+/g, '');
      }
    }

    return {
      ...student,
      ...(nextDni ? { dni: nextDni } : {}),
      areasLogros: nextAreasLogros,
      personalizado: true,
    };
  });
}
