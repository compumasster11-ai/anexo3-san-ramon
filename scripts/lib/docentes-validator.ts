import JSZip from 'jszip';
import {
  DEFAULT_BEHAVIOR_SCALE,
  buildBehaviorPolicy,
  type BehaviorPolicyConfig,
  type BehaviorScaleId,
} from '../../src/lib/comportamiento.ts';

export type UserRole = 'ROL_ADMIN' | 'ROL_TUTOR' | 'ROL_AUXILIAR' | 'ROL_AREA';
export type ValidatedRole = UserRole | 'INVALID';

export type Severity = 'error' | 'warning';

export interface GradeSpec {
  grado: string; // '1' | '2' | '3' | '4' | '5'
  label: string; // '1.° (PRIMERO)'
  sections: string[];
  students: number;
}

export const EXPECTED_SECTIONS: Record<string, GradeSpec> = {
  '1': {
    grado: '1',
    label: '1.° (PRIMERO)',
    sections: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K',
      'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U',
    ],
    students: 593,
  },
  '2': {
    grado: '2',
    label: '2.° (SEGUNDO)',
    sections: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K',
      'L', 'M', 'N', 'O', 'P',
    ],
    students: 567,
  },
  '3': {
    grado: '3',
    label: '3.° (TERCERO)',
    sections: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K',
      'L', 'M', 'N', 'O',
    ],
    students: 436,
  },
  '4': {
    grado: '4',
    label: '4.° (CUARTO)',
    sections: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K',
      'L', 'M', 'N',
    ],
    students: 472,
  },
  '5': {
    grado: '5',
    label: '5.° (QUINTO)',
    sections: [
      'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K',
      'L', 'M', 'N',
    ],
    students: 368,
  },
};

export const TOTAL_EXPECTED_SECTIONS = Object.values(EXPECTED_SECTIONS).reduce(
  (sum, spec) => sum + spec.sections.length,
  0,
); // 80

export const TOTAL_EXPECTED_STUDENTS = Object.values(EXPECTED_SECTIONS).reduce(
  (sum, spec) => sum + spec.students,
  0,
); // 2,436

export const CANONICAL_SECONDARY_AREAS = [
  'Arte y Cultura',
  'Ciencia y Tecnología',
  'Ciencias Sociales',
  'Desarrollo Personal, Ciudadanía y Cívica',
  'Comunicación',
  'Educación Física',
  'Educación para el Trabajo',
  'Educación Religiosa',
  'Inglés como lengua extranjera',
  'Matemática',
] as const;

export type CanonicalSecondaryArea = (typeof CANONICAL_SECONDARY_AREAS)[number];

export const GROUPED_ONLY_AREAS = ['Personal Social', 'Otras'] as const;

export const AREA_OFFICIAL_GROUP: Record<string, string> = {
  'Arte y Cultura': 'Arte y Cultura',
  'Ciencia y Tecnología': 'Ciencia y Tecnología',
  'Ciencias Sociales': 'Personal Social',
  'Desarrollo Personal, Ciudadanía y Cívica': 'Personal Social',
  'Comunicación': 'Comunicación',
  'Educación Física': 'Educación Física',
  'Educación para el Trabajo': 'Otras',
  'Educación Religiosa': 'Otras',
  'Inglés como lengua extranjera': 'Inglés como lengua extranjera',
  'Matemática': 'Matemática',
  'Personal Social': 'Personal Social',
  'Otras': 'Otras',
};

const SENSITIVE_HEADER_REGEX =
  /(?:^|\b)(clave|claves|password|passwords|passwd|contrasena|contrasenas|passcode|pin|pins|codigo\s*(?:de\s*)?acceso|access\s*code|token|tokens|secret|secrets|secreto|hash|hashes|salt|salts)(?:\b|$)/i;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeHeader(value: string): string {
  return stripAccents(String(value ?? ''))
    .toLowerCase()
    .replace(/[_./\\-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeNameKey(value: string): string {
  return stripAccents(String(value ?? ''))
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSensitiveHeader(header: string): boolean {
  const norm = normalizeHeader(header);
  if (!norm) return false;
  return SENSITIVE_HEADER_REGEX.test(norm);
}

export function normalizeDni(raw: unknown): {
  value: string;
  valid: boolean;
  reason?: string;
} {
  const str = String(raw ?? '').trim();
  if (!str) return { value: '', valid: false, reason: 'empty' };
  const cleaned = str.replace(/[\s.\-]/g, '');
  if (!/^\d+$/.test(cleaned)) {
    return {
      value: cleaned.toUpperCase(),
      valid: false,
      reason: 'non_numeric',
    };
  }
  if (cleaned.length > 8 && /^0+/.test(cleaned)) {
    const trimmed = cleaned.replace(/^0+/, '').padStart(8, '0');
    if (trimmed.length === 8) return { value: trimmed, valid: true };
  }
  if (cleaned.length !== 8) {
    return {
      value: cleaned,
      valid: false,
      reason: `length_${cleaned.length}`,
    };
  }
  return { value: cleaned, valid: true };
}

export function normalizeEmail(raw: unknown): {
  value: string;
  valid: boolean;
  reason?: string;
} {
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str) return { value: '', valid: false, reason: 'empty' };
  if (!EMAIL_REGEX.test(str)) {
    return { value: str, valid: false, reason: 'malformed' };
  }
  return { value: str, valid: true };
}

export function normalizeRole(raw: unknown): ValidatedRole {
  const norm = normalizeHeader(String(raw ?? ''));
  if (!norm) return 'INVALID';

  if (
    norm === 'rol admin' ||
    norm === 'admin' ||
    norm === 'administrador' ||
    norm === 'administradora' ||
    norm === 'admin pip' ||
    norm === 'pip' ||
    norm === 'director' ||
    norm === 'directora' ||
    norm === 'subdirector' ||
    norm === 'subdirectora' ||
    norm === 'direccion' ||
    norm === 'subdireccion' ||
    norm === 'coordinador pip' ||
    norm === 'jefe pip' ||
    /\b(rol admin|admin\s*pip|pip|administrador|administradora|subdirector|subdirectora|director|directora)\b/.test(
      norm,
    )
  ) {
    return 'ROL_ADMIN';
  }

  if (
    norm === 'rol tutor' ||
    norm === 'tutor' ||
    norm === 'tutora' ||
    norm === 'docente tutor' ||
    norm === 'tutor de aula' ||
    norm === 'tutoria' ||
    /\b(rol tutor|tutor|tutora|tutoria)\b/.test(norm)
  ) {
    return 'ROL_TUTOR';
  }

  if (
    norm === 'rol auxiliar' ||
    norm === 'auxiliar' ||
    norm === 'auxiliar de educacion' ||
    /\b(rol auxiliar|auxiliar)\b/.test(norm)
  ) {
    return 'ROL_AUXILIAR';
  }

  if (
    norm === 'rol area' ||
    norm === 'docente' ||
    norm === 'docente de area' ||
    norm === 'profesor' ||
    norm === 'profesora' ||
    norm === 'profesor de area' ||
    norm === 'profesora de area' ||
    norm === 'area' ||
    /\b(rol area|docente|profesor|profesora)\b/.test(norm)
  ) {
    return 'ROL_AREA';
  }

  return 'INVALID';
}

export interface NormalizedAreaResult {
  status: 'canonical' | 'grouped_only' | 'wildcard' | 'empty' | 'unknown';
  canonical: string | null;
  officialGroup: string | null;
  raw: string;
}

export function normalizeDocenteArea(raw: unknown): NormalizedAreaResult {
  const original = String(raw ?? '').trim();
  if (!original) {
    return { status: 'empty', canonical: null, officialGroup: null, raw: '' };
  }

  const trimmedUpper = stripAccents(original).toUpperCase().trim();
  if (
    trimmedUpper === '*' ||
    trimmedUpper === 'ALL' ||
    trimmedUpper === 'TODAS' ||
    trimmedUpper === 'TODOS' ||
    trimmedUpper === 'TODO' ||
    trimmedUpper === 'GENERAL' ||
    trimmedUpper === 'SIN CANDADO' ||
    trimmedUpper === 'TODAS LAS AREAS' ||
    trimmedUpper === 'TODAS AREAS' ||
    trimmedUpper === 'MULTIAREA' ||
    trimmedUpper === 'MULTI AREA'
  ) {
    return {
      status: 'wildcard',
      canonical: null,
      officialGroup: null,
      raw: original,
    };
  }

  const norm = normalizeHeader(original);
  const codeMatch = norm.match(/\b(0001|0002|0004|0006|0007|0010|014|0014|017|0017|031|0031|032|0032|035|0035|057|0057|063|0063)\b/);
  if (codeMatch) {
    const code = codeMatch[1].replace(/^0+/, '');
    const byCode: Record<string, CanonicalSecondaryArea> = {
      '1': 'Arte y Cultura',
      '2': 'Comunicación',
      '4': 'Ciencia y Tecnología',
      '10': 'Desarrollo Personal, Ciudadanía y Cívica',
      '14': 'Ciencias Sociales',
      '17': 'Comunicación',
      '31': 'Educación Física',
      '32': 'Educación para el Trabajo',
      '35': 'Educación Religiosa',
      '57': 'Inglés como lengua extranjera',
      '63': 'Matemática',
    };
    const mapped = byCode[code];
    if (mapped) {
      return {
        status: 'canonical',
        canonical: mapped,
        officialGroup: AREA_OFFICIAL_GROUP[mapped],
        raw: original,
      };
    }
  }

  const mapExact: Array<{ test: RegExp; canonical: string; groupedOnly?: boolean }> = [
    {
      test: /\b(arte y cultura|art y cult|arte|cultura|artistica)\b/,
      canonical: 'Arte y Cultura',
    },
    {
      test: /\b(ciencia y tecnologia|cienc tec|ciencia tecnologia|cyt|cta|ciencias naturales|ciencia)\b/,
      canonical: 'Ciencia y Tecnología',
    },
    {
      test: /\b(desarrollo personal ciudadania y civica|desarr pcc|dpcc|ciudadania y civica|persona familia)\b/,
      canonical: 'Desarrollo Personal, Ciudadanía y Cívica',
    },
    {
      test: /\b(ciencias sociales|ccss|historia geografia|historia y geografia|sociales)\b/,
      canonical: 'Ciencias Sociales',
    },
    {
      test: /\b(castellano como segunda lengua|cast segnl|comunicacion|comu|lengua|lenguaje)\b/,
      canonical: 'Comunicación',
    },
    {
      test: /\b(educacion fisica|efis|ed fisica|fisica)\b/,
      canonical: 'Educación Física',
    },
    {
      test: /\b(educacion para el trabajo|etra|ept|ed para el trabajo|trabajo)\b/,
      canonical: 'Educación para el Trabajo',
    },
    {
      test: /\b(educacion religiosa|erel|religion|religiosa|ed religiosa)\b/,
      canonical: 'Educación Religiosa',
    },
    {
      test: /\b(ingles como lengua extranjera|ingles|ingl|english)\b/,
      canonical: 'Inglés como lengua extranjera',
    },
    {
      test: /\b(matematica|matematicas|mate)\b/,
      canonical: 'Matemática',
    },
    {
      test: /\b(personal social)\b/,
      canonical: 'Personal Social',
      groupedOnly: true,
    },
    {
      test: /\b(otras|otras areas|otros)\b/,
      canonical: 'Otras',
      groupedOnly: true,
    },
  ];

  for (const entry of mapExact) {
    if (entry.test.test(norm)) {
      return {
        status: entry.groupedOnly ? 'grouped_only' : 'canonical',
        canonical: entry.canonical,
        officialGroup: AREA_OFFICIAL_GROUP[entry.canonical] || entry.canonical,
        raw: original,
      };
    }
  }

  return {
    status: 'unknown',
    canonical: null,
    officialGroup: null,
    raw: original,
  };
}

export function normalizeGrado(raw: unknown): string | null {
  const norm = normalizeHeader(String(raw ?? ''));
  if (!norm) return null;
  if (/^(1|1o|1ro|primero|primer|primer grado|primero de secundaria)$/.test(norm)) return '1';
  if (/^(2|2o|2do|segundo|segundo grado|segundo de secundaria)$/.test(norm)) return '2';
  if (/^(3|3o|3ro|tercero|tercer|tercer grado|tercero de secundaria)$/.test(norm)) return '3';
  if (/^(4|4o|4to|cuarto|cuarto grado|cuarto de secundaria)$/.test(norm)) return '4';
  if (/^(5|5o|5to|quinto|quinto grado|quinto de secundaria)$/.test(norm)) return '5';

  const digit = norm.match(/\b([1-5])(?:o|ro|do|to)?\b/);
  if (digit) return digit[1];
  if (norm.includes('primero') || norm.includes('primer')) return '1';
  if (norm.includes('segundo')) return '2';
  if (norm.includes('tercero') || norm.includes('tercer')) return '3';
  if (norm.includes('cuarto')) return '4';
  if (norm.includes('quinto')) return '5';
  return null;
}

export interface ParsedSectionAssignment {
  grado: string | null;
  seccion: string;
  raw: string;
  valid: boolean;
  reason?: string;
}

function expandLetterRange(start: string, end: string): string[] {
  const a = start.toUpperCase().charCodeAt(0);
  const b = end.toUpperCase().charCodeAt(0);
  if (a < 65 || a > 90 || b < 65 || b > 90) return [];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi - lo > 25) return [];
  const out: string[] = [];
  for (let c = lo; c <= hi; c++) out.push(String.fromCharCode(c));
  return out;
}

export function parseSectionAssignments(
  rawGrado: unknown,
  rawSeccion: unknown,
): {
  assignments: ParsedSectionAssignment[];
  invalidTokens: string[];
  gradeMissing: boolean;
  sectionMissing: boolean;
} {
  const gradeStr = String(rawGrado ?? '').trim();
  const secStr = String(rawSeccion ?? '').trim();
  const defaultGrado = normalizeGrado(gradeStr);

  const gradeMissing = !gradeStr;
  const sectionMissing = !secStr;
  const assignments: ParsedSectionAssignment[] = [];
  const invalidTokens: string[] = [];

  if (!secStr) {
    return { assignments, invalidTokens, gradeMissing, sectionMissing };
  }

  const cleaned = stripAccents(secStr)
    .toUpperCase()
    .replace(/\b(?:SECCION(?:ES)?|SEC\.?|GRADO|DE|SECUNDARIA)\b/g, ' ')
    .replace(/[°ºª"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Handle "1 A, B, C" or "1.° A-C" where leading grade appears in section field
  let activeGrado = defaultGrado;
  const tokens = cleaned.split(/[,;/|]+/).map((t) => t.trim()).filter(Boolean);

  for (const token of tokens) {
    // Pattern: optional grade + range (e.g. "1 A-C" or "A - C" or "A AL C")
    const rangeMatch = token.match(/^(?:([1-5])\s*)?([A-Z])\s*(?:-|–|—|AL|HASTA|A)\s*([A-Z])$/);
    if (rangeMatch) {
      const g = rangeMatch[1] || activeGrado;
      if (rangeMatch[1]) activeGrado = rangeMatch[1];
      const expanded = expandLetterRange(rangeMatch[2], rangeMatch[3]);
      if (expanded.length === 0) {
        invalidTokens.push(token);
        continue;
      }
      for (const s of expanded) {
        assignments.push(evaluatePair(g, s, token));
      }
      continue;
    }

    // Pattern: grade + single section (e.g. "1A", "2 B", "5-O")
    const gradeSecMatch = token.match(/^([1-5])\s*-?\s*([A-Z])$/);
    if (gradeSecMatch) {
      activeGrado = gradeSecMatch[1];
      assignments.push(evaluatePair(activeGrado, gradeSecMatch[2], token));
      continue;
    }

    // Pattern: grade + space-separated section letters (e.g. "1 A B C")
    const gradeMultiMatch = token.match(/^([1-5])\s+((?:[A-Z]\s+)+[A-Z])$/);
    if (gradeMultiMatch) {
      activeGrado = gradeMultiMatch[1];
      for (const s of gradeMultiMatch[2].split(/\s+/)) {
        assignments.push(evaluatePair(activeGrado, s, token));
      }
      continue;
    }

    // Pattern: standalone section letter(s)
    if (/^[A-Z]$/.test(token)) {
      assignments.push(evaluatePair(activeGrado, token, token));
      continue;
    }

    if (/^(?:[A-Z]\s+)+[A-Z]$/.test(token)) {
      for (const s of token.split(/\s+/)) {
        assignments.push(evaluatePair(activeGrado, s, token));
      }
      continue;
    }

    // Invalid grade digit embedded (e.g. "6A", "0B")
    const badGradeMatch = token.match(/^(\d+)\s*-?\s*([A-Z])$/);
    if (badGradeMatch) {
      assignments.push({
        grado: badGradeMatch[1],
        seccion: badGradeMatch[2],
        raw: token,
        valid: false,
        reason: `Grado inválido (${badGradeMatch[1]}.°): solo existen 1.° a 5.°`,
      });
      continue;
    }

    invalidTokens.push(token);
  }

  return { assignments, invalidTokens, gradeMissing, sectionMissing };
}

function evaluatePair(
  grado: string | null,
  seccion: string,
  raw: string,
): ParsedSectionAssignment {
  if (!grado) {
    return {
      grado: null,
      seccion,
      raw,
      valid: false,
      reason: `Sección "${seccion}" sin grado especificado`,
    };
  }
  const spec = EXPECTED_SECTIONS[grado];
  if (!spec) {
    return {
      grado,
      seccion,
      raw,
      valid: false,
      reason: `Grado inválido "${grado}.°" (solo existen 1.° a 5.°)`,
    };
  }
  if (!spec.sections.includes(seccion)) {
    const first = spec.sections[0];
    const last = spec.sections[spec.sections.length - 1];
    return {
      grado,
      seccion,
      raw,
      valid: false,
      reason: `Sección "${grado}.° ${seccion}" no existe (rango real: ${first}–${last})`,
    };
  }
  return { grado, seccion, raw, valid: true };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(parseInt(num, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function extractTextFromXmlBlock(block: string): string {
  const matches = block.matchAll(/<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g);
  const parts: string[] = [];
  for (const m of matches) {
    parts.push(decodeXmlEntities(m[1]));
  }
  return parts.join('');
}

function parseSharedStringsXml(xml: string): string[] {
  const out: string[] = [];
  const siMatches = xml.matchAll(/<si(?:\s+[^>]*)?>([\s\S]*?)<\/si>/g);
  for (const m of siMatches) {
    out.push(extractTextFromXmlBlock(m[1]));
  }
  return out;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  const rowMatches = xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g);

  for (const rowMatch of rowMatches) {
    const rowContent = rowMatch[1];
    const row: string[] = [];
    const cellMatches = rowContent.matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    );

    let nextCol = 0;
    for (const cm of cellMatches) {
      const attrs = cm[1] || '';
      const body = cm[2] || '';
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : nextCol;
      nextCol = colIdx + 1;

      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        value = extractTextFromXmlBlock(body);
      } else if (cellType === 's') {
        const vMatch = body.match(/<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/);
        const sIdx = vMatch ? parseInt(vMatch[1].trim(), 10) : NaN;
        value = Number.isFinite(sIdx) ? (sharedStrings[sIdx] ?? '') : '';
      } else if (cellType === 'str') {
        const vMatch = body.match(/<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : '';
      } else if (cellType === 'b') {
        const vMatch = body.match(/<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/);
        value = vMatch && vMatch[1].trim() === '1' ? 'TRUE' : 'FALSE';
      } else {
        const vMatch = body.match(/<v(?:\s+[^>]*)?>([\s\S]*?)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1].trim()) : '';
      }

      while (row.length < colIdx) row.push('');
      row[colIdx] = value.trim();
    }

    if (row.some((c) => c !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

export interface ParsedTableResult {
  sheetName: string;
  availableSheets: string[];
  headerRowIndex: number;
  headers: string[];
  redactedColumns: string[];
  rows: Array<{ rowNumber: number; data: Record<string, string> }>;
}

const KNOWN_HEADER_KEYWORDS = new Set([
  'dni',
  'documento',
  'doc',
  'correo',
  'email',
  'mail',
  'nombres',
  'nombre',
  'apellidos',
  'docente',
  'rol',
  'cargo',
  'perfil',
  'area',
  'especialidad',
  'grado',
  'seccion',
  'secciones',
  'sede',
  'local',
  'turno',
  'estado',
]);

function detectHeaderRow(matrix: string[][]): number {
  const limit = Math.min(matrix.length, 10);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < limit; i++) {
    const row = matrix[i];
    let score = 0;
    for (const cell of row) {
      const norm = normalizeHeader(cell);
      if (!norm) continue;
      for (const word of norm.split(' ')) {
        if (KNOWN_HEADER_KEYWORDS.has(word)) {
          score += 2;
          break;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function matrixToTable(
  matrix: string[][],
  sheetName: string,
  availableSheets: string[],
): ParsedTableResult {
  if (matrix.length === 0) {
    return {
      sheetName,
      availableSheets,
      headerRowIndex: 0,
      headers: [],
      redactedColumns: [],
      rows: [],
    };
  }

  const headerIdx = detectHeaderRow(matrix);
  const rawHeaders = matrix[headerIdx].map((h, i) => String(h ?? '').trim() || `col_${i + 1}`);
  const redactedColumns: string[] = [];
  const sensitiveIndices = new Set<number>();

  rawHeaders.forEach((h, i) => {
    if (isSensitiveHeader(h)) {
      sensitiveIndices.add(i);
      redactedColumns.push(h);
    }
  });

  const rows: Array<{ rowNumber: number; data: Record<string, string> }> = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const cells = matrix[r];
    const data: Record<string, string> = {};
    let hasNonEmpty = false;

    for (let c = 0; c < rawHeaders.length; c++) {
      if (sensitiveIndices.has(c)) {
        // Immediately discard sensitive raw values (never store or log).
        continue;
      }
      const val = String(cells[c] ?? '').trim();
      data[rawHeaders[c]] = val;
      if (val !== '') hasNonEmpty = true;
    }

    if (hasNonEmpty) {
      rows.push({ rowNumber: r + 1, data });
    }
  }

  return {
    sheetName,
    availableSheets,
    headerRowIndex: headerIdx,
    headers: rawHeaders.filter((_, i) => !sensitiveIndices.has(i)),
    redactedColumns,
    rows,
  };
}

export async function parseWorkbookBuffer(
  buffer: Buffer,
  requestedSheet?: string,
): Promise<ParsedTableResult> {
  const zip = await JSZip.loadAsync(buffer);

  const sharedStringsFile = zip.file('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsFile
    ? parseSharedStringsXml(await sharedStringsFile.async('string'))
    : [];

  const workbookFile = zip.file('xl/workbook.xml');
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');

  const sheets: Array<{ name: string; path: string }> = [];

  if (workbookFile && relsFile) {
    const wbXml = await workbookFile.async('string');
    const relsXml = await relsFile.async('string');

    const relMap = new Map<string, string>();
    for (const m of relsXml.matchAll(/<Relationship\b([^>]+?)\/>/g)) {
      const attrs = m[1];
      const id = attrs.match(/\bId="([^"]+)"/)?.[1];
      const target = attrs.match(/\bTarget="([^"]+)"/)?.[1];
      if (id && target) {
        const clean = target.replace(/^\/+/, '');
        relMap.set(id, clean.startsWith('xl/') ? clean : `xl/${clean}`);
      }
    }

    for (const m of wbXml.matchAll(/<sheet\b([^>]+?)\/>/g)) {
      const attrs = m[1];
      const name = attrs.match(/\bname="([^"]+)"/)?.[1];
      const rid = attrs.match(/\br:id="([^"]+)"/)?.[1];
      if (name && rid && relMap.has(rid)) {
        sheets.push({
          name: decodeXmlEntities(name),
          path: relMap.get(rid)!,
        });
      }
    }
  }

  if (sheets.length === 0) {
    const fallback = Object.keys(zip.files)
      .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
      .sort();
    for (const p of fallback) {
      sheets.push({ name: p.replace(/^xl\/worksheets\/|\.xml$/g, ''), path: p });
    }
  }

  if (sheets.length === 0) {
    throw new Error('El archivo .xlsx no contiene hojas de cálculo legibles.');
  }

  let targetSheet = sheets[0];
  if (requestedSheet) {
    const reqNorm = normalizeHeader(requestedSheet);
    const matched = sheets.find((s) => normalizeHeader(s.name) === reqNorm);
    if (!matched) {
      throw new Error(
        `No se encontró la hoja "${requestedSheet}". Hojas disponibles: ${sheets.map((s) => s.name).join(', ')}`,
      );
    }
    targetSheet = matched;
  } else {
    const preferred = sheets.find((s) =>
      /\b(docente|docentes|padron|personal|profesores|usuarios|accesos)\b/.test(
        normalizeHeader(s.name),
      ),
    );
    if (preferred) targetSheet = preferred;
  }

  const sheetFile = zip.file(targetSheet.path);
  if (!sheetFile) {
    throw new Error(`No se pudo leer la hoja XML "${targetSheet.path}".`);
  }

  const xml = await sheetFile.async('string');
  const matrix = parseWorksheetXml(xml, sharedStrings);

  return matrixToTable(
    matrix,
    targetSheet.name,
    sheets.map((s) => s.name),
  );
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

export function parseDelimitedText(
  text: string,
  sheetName = 'CSV',
): ParsedTableResult {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) {
    return matrixToTable([], sheetName, [sheetName]);
  }

  const sample = lines[0];
  const counts = {
    '\t': (sample.match(/\t/g) || []).length,
    ';': (sample.match(/;/g) || []).length,
    ',': (sample.match(/,/g) || []).length,
  };
  const delimiter =
    counts['\t'] >= counts[';'] && counts['\t'] >= counts[',']
      ? '\t'
      : counts[';'] >= counts[',']
        ? ';'
        : ',';

  const matrix = lines.map((line) => splitDelimitedLine(line, delimiter));
  return matrixToTable(matrix, sheetName, [sheetName]);
}

type CanonicalField =
  | 'dni'
  | 'correo'
  | 'nombreCompleto'
  | 'apellidos'
  | 'nombres'
  | 'rol'
  | 'area'
  | 'grado'
  | 'seccion'
  | 'sede'
  | 'turno'
  | 'estado';

function mapHeaderToField(header: string): CanonicalField | null {
  const norm = normalizeHeader(header);
  if (!norm) return null;

  if (/\b(dni|doc identidad|documento identidad|numero doc|nro doc|nro documento|documento|doc)\b/.test(norm)) {
    return 'dni';
  }
  if (/\b(correo|email|e mail|mail|correo electronico|correo institucional)\b/.test(norm)) {
    return 'correo';
  }
  if (/\b(apellidos y nombres|nombres y apellidos|nombre completo|docente|personal|profesor|profesora|usuario|trabajador)\b/.test(norm)) {
    return 'nombreCompleto';
  }
  if (/\b(apellido|apellidos|paterno)\b/.test(norm)) {
    return 'apellidos';
  }
  if (/\b(nombre|nombres)\b/.test(norm)) {
    return 'nombres';
  }
  if (/\b(rol|cargo|perfil|funcion|tipo usuario|permiso|acceso)\b/.test(norm)) {
    return 'rol';
  }
  if (/\b(area|area curricular|especialidad|curso|materia|asignatura|departamento)\b/.test(norm)) {
    return 'area';
  }
  if (/\b(grado|grados|anio|nivel)\b/.test(norm)) {
    return 'grado';
  }
  if (/\b(seccion|secciones|aula|aulas|salon|salones|grupo)\b/.test(norm)) {
    return 'seccion';
  }
  if (/\b(sede|local|campus|institucion|turno sede)\b/.test(norm)) {
    return 'sede';
  }
  if (/\b(turno|jornada|horario)\b/.test(norm)) {
    return 'turno';
  }
  if (/\b(estado|condicion|situacion|activo|habilitado)\b/.test(norm)) {
    return 'estado';
  }

  return null;
}

export interface ValidationException {
  row: number;
  severity: Severity;
  code: string;
  field: string;
  message: string;
}

export interface DuplicateGroup {
  type: 'dni' | 'correo' | 'nombre';
  value: string;
  rows: number[];
  severity: Severity;
}

export interface EmptyCellIssue {
  row: number;
  field: string;
  role: ValidatedRole;
  severity: Severity;
  message: string;
}

export interface SectionMismatchIssue {
  row: number;
  role: ValidatedRole;
  rawGrado: string;
  rawSeccion: string;
  invalidPair: string;
  reason: string;
}

export interface AreaLockIssue {
  row: number;
  rawArea: string;
  status: 'empty' | 'wildcard' | 'unknown' | 'grouped_only';
  severity: Severity;
  message: string;
}

export interface SanitizedDocenteRecord {
  row: number;
  dni: string;
  correo: string;
  nombreCompleto: string;
  rol: ValidatedRole;
  areaCanonical: string | null;
  areaOfficialGroup: string | null;
  secciones: Array<{ grado: string; seccion: string }>;
  sede: string;
  turno: string;
  estado: string;
  valid: boolean;
  requiresAreaLock: boolean;
}

export interface RedisComparisonInput {
  configuredRoleKeys: string[];
  configuredAreaKeys: string[];
  existingAulas: Array<{ id?: string; grado: string; seccion: string }>;
}

export interface CoverageGap {
  grado: string;
  seccion: string;
  missingTutor: boolean;
  missingAuxiliar: boolean;
  missingAreas: string[];
}

export interface DocentesValidationReport {
  generatedAt: string;
  sourceName: string;
  sheetName: string;
  availableSheets: string[];
  dryRun: true;
  canApply: boolean;
  summary: {
    totalRows: number;
    validRows: number;
    rowsWithErrors: number;
    criticalErrors: number;
    warnings: number;
    expectedSections: number;
    expectedStudents: number;
    roleCounts: {
      ROL_ADMIN: number;
      ROL_AREA: number;
      ROL_TUTOR: number;
      ROL_AUXILIAR: number;
      INVALID: number;
    };
    sectionSummaryByGrade: Array<{
      grado: string;
      label: string;
      expectedSections: number;
      expectedStudents: number;
      coveredByTutor: number;
      coveredByAuxiliar: number;
      coveredByAnyDocente: number;
    }>;
  };
  redactedColumns: string[];
  duplicates: DuplicateGroup[];
  emptyCells: EmptyCellIssue[];
  sectionMismatches: SectionMismatchIssue[];
  areaLockIssues: AreaLockIssue[];
  coverageGaps: {
    sectionsMissingTutor: string[];
    sectionsMissingAuxiliar: string[];
    sectionsMissingAreas: Array<{ section: string; missingAreas: string[] }>;
    totalSectionsWithoutTutor: number;
    totalSectionsWithoutAuxiliar: number;
    totalSectionsWithMissingAreas: number;
  };
  exceptions: ValidationException[];
  redisComparison: null | {
    configuredRoleKeys: string[];
    configuredAreaKeys: string[];
    rolesInPadronMissingPin: string[];
    areasInPadronMissingPin: string[];
    existingRedisAulasCount: number;
    redisAulasNotInExpected: string[];
    expectedSectionsNotYetInRedisCount: number;
  };
  comportamientoPolicy: BehaviorPolicyConfig;
  sanitizedRecords: SanitizedDocenteRecord[];
}

export interface ValidateDocentesOptions {
  sourceName?: string;
  sheetName?: string;
  availableSheets?: string[];
  redactedColumns?: string[];
  redisState?: RedisComparisonInput | null;
  escalaConfirmada?: BehaviorScaleId | null;
  escalaExplicitlyConfirmed?: boolean;
}

export function validateDocentesRows(
  inputRows: Array<{ rowNumber: number; data: Record<string, unknown> }>,
  options: ValidateDocentesOptions = {},
): DocentesValidationReport {
  const redactedSet = new Set<string>(options.redactedColumns || []);
  const exceptions: ValidationException[] = [];
  const emptyCells: EmptyCellIssue[] = [];
  const sectionMismatches: SectionMismatchIssue[] = [];
  const areaLockIssues: AreaLockIssue[] = [];
  const sanitizedRecords: SanitizedDocenteRecord[] = [];

  const dniBuckets = new Map<string, number[]>();
  const emailBuckets = new Map<string, number[]>();
  const nameBuckets = new Map<string, number[]>();

  const roleCounts = {
    ROL_ADMIN: 0,
    ROL_AREA: 0,
    ROL_TUTOR: 0,
    ROL_AUXILIAR: 0,
    INVALID: 0,
  };

  const tutorCovered = new Set<string>();
  const auxCovered = new Set<string>();
  const areaCovered = new Map<string, Set<string>>();

  const allExpectedKeys: string[] = [];
  for (const [g, spec] of Object.entries(EXPECTED_SECTIONS)) {
    for (const s of spec.sections) {
      allExpectedKeys.push(`${g}-${s}`);
    }
  }

  for (const entry of inputRows) {
    const rowNum = entry.rowNumber;
    const rawData = entry.data || {};
    const fields: Partial<Record<CanonicalField, string>> = {};

    for (const [rawKey, rawVal] of Object.entries(rawData)) {
      if (isSensitiveHeader(rawKey)) {
        redactedSet.add(rawKey);
        // Never read or store sensitive values.
        continue;
      }
      const mapped = mapHeaderToField(rawKey);
      if (!mapped) continue;
      const strVal = String(rawVal ?? '').trim();
      if (!fields[mapped] && strVal) {
        fields[mapped] = strVal;
      }
    }

    const nombreCompleto =
      fields.nombreCompleto ||
      [fields.apellidos, fields.nombres].filter(Boolean).join(' ').trim();
    const rol = normalizeRole(fields.rol);
    const dniRes = normalizeDni(fields.dni);
    const emailRes = normalizeEmail(fields.correo);
    const areaRes = normalizeDocenteArea(fields.area);
    const sede = fields.sede || '';
    const turno = fields.turno || '';
    const estado = fields.estado || 'ACTIVO';

    roleCounts[rol]++;

    const rowErrors: ValidationException[] = [];
    const pushEx = (
      severity: Severity,
      code: string,
      field: string,
      message: string,
    ) => {
      const ex: ValidationException = { row: rowNum, severity, code, field, message };
      exceptions.push(ex);
      if (severity === 'error') rowErrors.push(ex);
    };

    // Role validation
    if (rol === 'INVALID') {
      if (!fields.rol) {
        emptyCells.push({
          row: rowNum,
          field: 'rol',
          role: rol,
          severity: 'error',
          message: 'Celda de rol vacía.',
        });
        pushEx('error', 'EMPTY_ROLE', 'rol', 'Falta especificar el rol (Admin/PIP, Docente, Tutor o Auxiliar).');
      } else {
        pushEx('error', 'INVALID_ROLE', 'rol', `Rol no reconocido: "${fields.rol}".`);
      }
    }

    // Name validation
    if (!nombreCompleto) {
      emptyCells.push({
        row: rowNum,
        field: 'nombreCompleto',
        role: rol,
        severity: 'warning',
        message: 'Celda de apellidos y nombres vacía.',
      });
      pushEx('warning', 'EMPTY_NAME', 'nombreCompleto', 'Falta apellidos y nombres del docente/personal.');
    } else {
      const nKey = normalizeNameKey(nombreCompleto);
      if (nKey) {
        const list = nameBuckets.get(nKey) || [];
        list.push(rowNum);
        nameBuckets.set(nKey, list);
      }
    }

    // DNI / Email validation
    if (!dniRes.value && !emailRes.value) {
      emptyCells.push({
        row: rowNum,
        field: 'dni/correo',
        role: rol,
        severity: 'error',
        message: 'Falta tanto DNI como correo electrónico.',
      });
      pushEx('error', 'MISSING_IDENTITY', 'dni/correo', 'El registro no tiene DNI ni correo electrónico.');
    } else {
      if (!dniRes.value) {
        emptyCells.push({
          row: rowNum,
          field: 'dni',
          role: rol,
          severity: 'warning',
          message: 'Celda de DNI vacía.',
        });
        pushEx('warning', 'EMPTY_DNI', 'dni', 'Falta DNI (se recomienda 8 dígitos).');
      } else if (!dniRes.valid) {
        pushEx('error', 'INVALID_DNI', 'dni', `DNI inválido ("${dniRes.value}"): debe tener exactamente 8 dígitos numéricos.`);
      } else {
        const list = dniBuckets.get(dniRes.value) || [];
        list.push(rowNum);
        dniBuckets.set(dniRes.value, list);
      }

      if (!emailRes.value) {
        emptyCells.push({
          row: rowNum,
          field: 'correo',
          role: rol,
          severity: 'warning',
          message: 'Celda de correo electrónico vacía.',
        });
        pushEx('warning', 'EMPTY_EMAIL', 'correo', 'Falta correo electrónico.');
      } else if (!emailRes.valid) {
        pushEx('error', 'INVALID_EMAIL', 'correo', `Correo electrónico con formato inválido: "${emailRes.value}".`);
      } else {
        const list = emailBuckets.get(emailRes.value) || [];
        list.push(rowNum);
        emailBuckets.set(emailRes.value, list);
      }
    }

    // Area lock enforcement for ROL_AREA (candado de área)
    if (rol === 'ROL_AREA') {
      if (areaRes.status === 'empty') {
        emptyCells.push({
          row: rowNum,
          field: 'area',
          role: rol,
          severity: 'error',
          message: 'Docente de área sin área curricular (rompe el candado de área).',
        });
        areaLockIssues.push({
          row: rowNum,
          rawArea: '',
          status: 'empty',
          severity: 'error',
          message: 'Área vacía en ROL_AREA: podría desbloquear todas las áreas si se omite el candado.',
        });
        pushEx('error', 'AREA_LOCK_EMPTY', 'area', 'Docente de área sin área asignada (candado de área obligatorio).');
      } else if (areaRes.status === 'wildcard') {
        areaLockIssues.push({
          row: rowNum,
          rawArea: areaRes.raw,
          status: 'wildcard',
          severity: 'error',
          message: `Valor comodín "${areaRes.raw}" no permitido en ROL_AREA (evita bypass del candado de área).`,
        });
        pushEx('error', 'AREA_LOCK_WILDCARD', 'area', `Área comodín "${areaRes.raw}" bloqueada en ROL_AREA para proteger el candado de área.`);
      } else if (areaRes.status === 'unknown') {
        areaLockIssues.push({
          row: rowNum,
          rawArea: areaRes.raw,
          status: 'unknown',
          severity: 'error',
          message: `Área no reconocida "${areaRes.raw}" en ROL_AREA.`,
        });
        pushEx('error', 'AREA_LOCK_UNKNOWN', 'area', `Área curricular no reconocida: "${areaRes.raw}".`);
      } else if (areaRes.status === 'grouped_only') {
        areaLockIssues.push({
          row: rowNum,
          rawArea: areaRes.raw,
          status: 'grouped_only',
          severity: 'warning',
          message: `Etiqueta agrupada "${areaRes.canonical}" usada en lugar del área específica (ej. CCSS/DPCC o EPT/EREL).`,
        });
        pushEx(
          'warning',
          'AREA_GROUPED_LABEL',
          'area',
          `Se usó la agrupación de exportación "${areaRes.canonical}" en lugar del área específica del docente.`,
        );
      }
    }

    // Section / Grade validation against 80 real sections (2,436 students)
    const parsedSec = parseSectionAssignments(fields.grado, fields.seccion);
    const validPairs: Array<{ grado: string; seccion: string }> = [];

    if (rol !== 'ROL_ADMIN') {
      if (parsedSec.sectionMissing || parsedSec.gradeMissing) {
        const sev: Severity = rol === 'ROL_AUXILIAR' ? 'warning' : 'error';
        if (parsedSec.gradeMissing) {
          emptyCells.push({
            row: rowNum,
            field: 'grado',
            role: rol,
            severity: sev,
            message: `Celda de grado vacía para rol ${rol}.`,
          });
          pushEx(sev, 'EMPTY_GRADE', 'grado', `Falta grado asignado para ${rol}.`);
        }
        if (parsedSec.sectionMissing) {
          emptyCells.push({
            row: rowNum,
            field: 'seccion',
            role: rol,
            severity: sev,
            message: `Celda de sección vacía para rol ${rol}.`,
          });
          pushEx(sev, 'EMPTY_SECTION', 'seccion', `Falta sección asignada para ${rol}.`);
        }
      }
    }

    for (const token of parsedSec.invalidTokens) {
      sectionMismatches.push({
        row: rowNum,
        role: rol,
        rawGrado: fields.grado || '',
        rawSeccion: fields.seccion || '',
        invalidPair: token,
        reason: `No se pudo interpretar la expresión de sección "${token}".`,
      });
      pushEx('error', 'SECTION_UNPARSEABLE', 'seccion', `Expresión de sección inválida: "${token}".`);
    }

    const seenRowPairs = new Set<string>();
    for (const asg of parsedSec.assignments) {
      if (!asg.valid || !asg.grado) {
        sectionMismatches.push({
          row: rowNum,
          role: rol,
          rawGrado: fields.grado || '',
          rawSeccion: fields.seccion || '',
          invalidPair: asg.grado ? `${asg.grado}.° ${asg.seccion}` : asg.seccion,
          reason: asg.reason || 'Sección no válida.',
        });
        pushEx('error', 'SECTION_MISMATCH', 'seccion', asg.reason || 'Sección no válida.');
        continue;
      }

      const pairKey = `${asg.grado}-${asg.seccion}`;
      if (!seenRowPairs.has(pairKey)) {
        seenRowPairs.add(pairKey);
        validPairs.push({ grado: asg.grado, seccion: asg.seccion });
      }

      if (rol === 'ROL_TUTOR') tutorCovered.add(pairKey);
      if (rol === 'ROL_AUXILIAR') auxCovered.add(pairKey);
      if (rol === 'ROL_AREA' && areaRes.canonical) {
        const set = areaCovered.get(pairKey) || new Set<string>();
        set.add(areaRes.canonical);
        areaCovered.set(pairKey, set);
      }
    }

    sanitizedRecords.push({
      row: rowNum,
      dni: dniRes.value,
      correo: emailRes.value,
      nombreCompleto,
      rol,
      areaCanonical: areaRes.canonical,
      areaOfficialGroup: areaRes.officialGroup,
      secciones: validPairs,
      sede,
      turno,
      estado,
      valid: rowErrors.length === 0,
      requiresAreaLock: rol === 'ROL_AREA',
    });
  }

  // Duplicate detection
  const duplicates: DuplicateGroup[] = [];
  for (const [val, rows] of dniBuckets.entries()) {
    if (rows.length > 1) {
      duplicates.push({ type: 'dni', value: val, rows, severity: 'error' });
      exceptions.push({
        row: rows[0],
        severity: 'error',
        code: 'DUPLICATE_DNI',
        field: 'dni',
        message: `DNI duplicado (${val}) en las filas: ${rows.join(', ')}.`,
      });
    }
  }
  for (const [val, rows] of emailBuckets.entries()) {
    if (rows.length > 1) {
      duplicates.push({ type: 'correo', value: val, rows, severity: 'error' });
      exceptions.push({
        row: rows[0],
        severity: 'error',
        code: 'DUPLICATE_EMAIL',
        field: 'correo',
        message: `Correo duplicado (${val}) en las filas: ${rows.join(', ')}.`,
      });
    }
  }
  for (const [val, rows] of nameBuckets.entries()) {
    if (rows.length > 1) {
      duplicates.push({ type: 'nombre', value: val, rows, severity: 'warning' });
      exceptions.push({
        row: rows[0],
        severity: 'warning',
        code: 'DUPLICATE_NAME',
        field: 'nombreCompleto',
        message: `Nombre repetido ("${val}") en las filas: ${rows.join(', ')}. Verifique si corresponde a la misma persona con doble asignación.`,
      });
    }
  }

  // Coverage gaps across the 80 real sections
  const sectionsMissingTutor: string[] = [];
  const sectionsMissingAuxiliar: string[] = [];
  const sectionsMissingAreas: Array<{ section: string; missingAreas: string[] }> = [];

  for (const key of allExpectedKeys) {
    const [g, s] = key.split('-');
    const label = `${g}.° ${s}`;
    if (!tutorCovered.has(key)) sectionsMissingTutor.push(label);
    if (!auxCovered.has(key)) sectionsMissingAuxiliar.push(label);
    const covered = areaCovered.get(key) || new Set<string>();
    const missing = CANONICAL_SECONDARY_AREAS.filter((a) => !covered.has(a));
    if (missing.length > 0) {
      sectionsMissingAreas.push({ section: label, missingAreas: [...missing] });
    }
  }

  const sectionSummaryByGrade = Object.values(EXPECTED_SECTIONS).map((spec) => {
    let coveredByTutor = 0;
    let coveredByAuxiliar = 0;
    let coveredByAnyDocente = 0;
    for (const s of spec.sections) {
      const k = `${spec.grado}-${s}`;
      if (tutorCovered.has(k)) coveredByTutor++;
      if (auxCovered.has(k)) coveredByAuxiliar++;
      if ((areaCovered.get(k)?.size || 0) > 0) coveredByAnyDocente++;
    }
    return {
      grado: spec.grado,
      label: spec.label,
      expectedSections: spec.sections.length,
      expectedStudents: spec.students,
      coveredByTutor,
      coveredByAuxiliar,
      coveredByAnyDocente,
    };
  });

  // Redis comparison (keys only — never secrets, hashes, salts, or tokens)
  let redisComparison: DocentesValidationReport['redisComparison'] = null;
  if (options.redisState) {
    const configuredRoleKeys = [...options.redisState.configuredRoleKeys].sort();
    const configuredAreaKeys = [...options.redisState.configuredAreaKeys].sort();
    const roleSet = new Set(configuredRoleKeys);
    const areaSet = new Set(configuredAreaKeys);

    const rolesPresent = (['ROL_ADMIN', 'ROL_AREA', 'ROL_TUTOR', 'ROL_AUXILIAR'] as UserRole[]).filter(
      (r) => roleCounts[r] > 0,
    );
    const rolesInPadronMissingPin = rolesPresent.filter((r) => !roleSet.has(r));

    const areasInPadron = new Set<string>();
    for (const rec of sanitizedRecords) {
      if (rec.rol === 'ROL_AREA' && rec.areaCanonical) {
        areasInPadron.add(rec.areaCanonical);
      }
    }
    const areasInPadronMissingPin = [...areasInPadron]
      .filter((a) => !areaSet.has(a))
      .sort();

    const expectedSet = new Set(allExpectedKeys);
    const redisPairSet = new Set<string>();
    const redisAulasNotInExpected: string[] = [];

    for (const aula of options.redisState.existingAulas) {
      const g = normalizeGrado(aula.grado);
      const s = stripAccents(String(aula.seccion || '')).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
      if (!g || !s) {
        redisAulasNotInExpected.push(`${aula.grado || '?'} ${aula.seccion || '?'}`.trim());
        continue;
      }
      const key = `${g}-${s}`;
      redisPairSet.add(key);
      if (!expectedSet.has(key)) {
        redisAulasNotInExpected.push(`${g}.° ${s}`);
      }
    }

    const expectedSectionsNotYetInRedisCount = allExpectedKeys.filter(
      (k) => !redisPairSet.has(k),
    ).length;

    redisComparison = {
      configuredRoleKeys,
      configuredAreaKeys,
      rolesInPadronMissingPin,
      areasInPadronMissingPin,
      existingRedisAulasCount: options.redisState.existingAulas.length,
      redisAulasNotInExpected: redisAulasNotInExpected.sort(),
      expectedSectionsNotYetInRedisCount,
    };
  }

  const criticalErrors = exceptions.filter((e) => e.severity === 'error').length;
  const warnings = exceptions.filter((e) => e.severity === 'warning').length;
  const rowsWithErrors = new Set(
    exceptions.filter((e) => e.severity === 'error').map((e) => e.row),
  ).size;

  return {
    generatedAt: new Date().toISOString(),
    sourceName: options.sourceName || 'Padron_Docentes_IEE_San_Ramon_2026',
    sheetName: options.sheetName || 'Datos',
    availableSheets: options.availableSheets || [],
    dryRun: true,
    canApply: criticalErrors === 0,
    summary: {
      totalRows: inputRows.length,
      validRows: Math.max(0, inputRows.length - rowsWithErrors),
      rowsWithErrors,
      criticalErrors,
      warnings,
      expectedSections: TOTAL_EXPECTED_SECTIONS,
      expectedStudents: TOTAL_EXPECTED_STUDENTS,
      roleCounts,
      sectionSummaryByGrade,
    },
    redactedColumns: [...redactedSet].sort(),
    duplicates,
    emptyCells,
    sectionMismatches,
    areaLockIssues,
    coverageGaps: {
      sectionsMissingTutor,
      sectionsMissingAuxiliar,
      sectionsMissingAreas,
      totalSectionsWithoutTutor: sectionsMissingTutor.length,
      totalSectionsWithoutAuxiliar: sectionsMissingAuxiliar.length,
      totalSectionsWithMissingAreas: sectionsMissingAreas.length,
    },
    exceptions,
    redisComparison,
    comportamientoPolicy: buildBehaviorPolicy(
      options.escalaConfirmada === undefined ? DEFAULT_BEHAVIOR_SCALE : options.escalaConfirmada,
      { explicitlyConfirmed: options.escalaExplicitlyConfirmed },
    ),
    sanitizedRecords,
  };
}

export function renderValidationReportMarkdown(
  report: DocentesValidationReport,
): string {
  const lines: string[] = [];
  lines.push('# Reporte de Validación — Padrón Docente I.E.E. "San Ramón" 2026');
  lines.push('');
  lines.push(`- **Fecha:** ${report.generatedAt}`);
  lines.push(`- **Archivo fuente:** ${report.sourceName} (hoja: ${report.sheetName})`);
  lines.push(`- **Modo:** Dry-run (sin modificar Redis)`);
  lines.push(
    `- **Estado para carga:** ${report.canApply ? 'APTO (sin errores críticos)' : 'BLOQUEADO (corregir errores críticos)'}`,
  );
  lines.push(
    `- **Referencia oficial SIAGIE 2026:** ${report.summary.expectedSections} secciones reales / ${report.summary.expectedStudents.toLocaleString('es-PE')} estudiantes`,
  );
  lines.push('');

  lines.push('## 1. Resumen y conteo por rol');
  lines.push('');
  lines.push('| Rol | Cantidad |');
  lines.push('| --- | ---: |');
  lines.push(`| Admin / PIP (\`ROL_ADMIN\`) | ${report.summary.roleCounts.ROL_ADMIN} |`);
  lines.push(`| Docente de área (\`ROL_AREA\`) | ${report.summary.roleCounts.ROL_AREA} |`);
  lines.push(`| Tutor(a) (\`ROL_TUTOR\`) | ${report.summary.roleCounts.ROL_TUTOR} |`);
  lines.push(`| Auxiliar (\`ROL_AUXILIAR\`) | ${report.summary.roleCounts.ROL_AUXILIAR} |`);
  lines.push(`| Inválido / vacío (\`INVALID\`) | ${report.summary.roleCounts.INVALID} |`);
  lines.push(`| **Total filas evaluadas** | **${report.summary.totalRows}** |`);
  lines.push('');
  lines.push(`- Filas sin errores críticos: **${report.summary.validRows}**`);
  lines.push(`- Errores críticos: **${report.summary.criticalErrors}**`);
  lines.push(`- Advertencias: **${report.summary.warnings}**`);
  lines.push('');

  if (report.redactedColumns.length > 0) {
    lines.push('## 2. Seguridad y ocultamiento de credenciales');
    lines.push('');
    lines.push(
      `Se detectaron y descartaron de inmediato los valores de las columnas sensibles: ${report.redactedColumns.map((c) => `\`${c}\``).join(', ')}.`,
    );
    lines.push('');
  }

  lines.push('## 3. Cobertura frente a las 80 secciones reales (2,436 estudiantes)');
  lines.push('');
  lines.push('| Grado | Secciones reales | Estudiantes | Con Tutor | Con Auxiliar | Con al menos 1 Docente |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: |');
  for (const row of report.summary.sectionSummaryByGrade) {
    lines.push(
      `| ${row.label} | ${row.expectedSections} | ${row.expectedStudents} | ${row.coveredByTutor}/${row.expectedSections} | ${row.coveredByAuxiliar}/${row.expectedSections} | ${row.coveredByAnyDocente}/${row.expectedSections} |`,
    );
  }
  lines.push('');

  if (report.redisComparison) {
    lines.push('## 4. Comparación con Upstash Redis (solo llaves, sin secretos)');
    lines.push('');
    lines.push(
      `- Roles con clave configurada en Redis: ${report.redisComparison.configuredRoleKeys.join(', ') || 'ninguno'}`,
    );
    lines.push(
      `- Áreas con clave configurada en Redis: ${report.redisComparison.configuredAreaKeys.join(', ') || 'ninguna'}`,
    );
    lines.push(
      `- Roles presentes en el padrón sin clave en Redis: ${report.redisComparison.rolesInPadronMissingPin.join(', ') || 'ninguno'}`,
    );
    lines.push(
      `- Áreas presentes en el padrón sin clave en Redis: ${report.redisComparison.areasInPadronMissingPin.join(', ') || 'ninguna'}`,
    );
    lines.push(
      `- Aulas existentes en Redis: ${report.redisComparison.existingRedisAulasCount} (faltan ${report.redisComparison.expectedSectionsNotYetInRedisCount} de las 80 secciones)`,
    );
    if (report.redisComparison.redisAulasNotInExpected.length > 0) {
      lines.push(
        `- Aulas en Redis fuera del rango oficial: ${report.redisComparison.redisAulasNotInExpected.join(', ')}`,
      );
    }
    lines.push('');
  }

  lines.push('## 5. Excepciones detectadas');
  lines.push('');
  if (report.exceptions.length === 0) {
    lines.push('Sin excepciones. El padrón está listo para proceder.');
  } else {
    lines.push('| Fila | Severidad | Código | Campo | Detalle |');
    lines.push('| ---: | --- | --- | --- | --- |');
    for (const ex of report.exceptions) {
      const msg = ex.message.replace(/\|/g, '\\|');
      lines.push(`| ${ex.row} | ${ex.severity === 'error' ? 'ERROR' : 'AVISO'} | \`${ex.code}\` | ${ex.field} | ${msg} |`);
    }
  }
  lines.push('');

  lines.push('## 6. Resumen de candado de área y secciones');
  lines.push('');
  lines.push(`- Duplicados detectados: **${report.duplicates.length}**`);
  lines.push(`- Celdas vacías relevantes: **${report.emptyCells.length}**`);
  lines.push(`- Desajustes de grado/sección: **${report.sectionMismatches.length}**`);
  lines.push(`- Incidencias de candado de área (\`ROL_AREA\`): **${report.areaLockIssues.length}**`);
  lines.push('');

  lines.push('## 7. Política de comportamiento parametrizada (`IV bimestre 2026`)');
  lines.push('');
  const cp = report.comportamientoPolicy;
  lines.push(
    `- **Candado obligatorio:** toda calificación \`< ${cp.sustentoObligatorioSiMenorQue}\` exige descripción cualitativa obligatoria al guardar.`,
  );
  lines.push(
    `- **\`escala_confirmada\`:** ${cp.escalaConfirmada ? `\`${cp.escalaConfirmada}\` (${cp.estadoDesempate === 'CONFIRMADA' ? 'confirmada' : 'provisional sin desempate explícito'})` : '`null` (pendiente de desempate por Dirección)'}.`,
  );
  lines.push(`- **Estado del desempate:** \`${cp.estadoDesempate}\`.`);
  lines.push(`- **Nota de auditoría:** ${cp.notaAuditoriaDesempate}`);
  lines.push(
    `- **Respuesta registrada de Dirección:** "${cp.respuestaDireccion}" (discrepancia únicamente en nota \`${cp.discrepanciaNota}\`: **Escala A** \`12-13 Regular / 00-11 Deficiente\` vs. **Escala B** \`11-13 Regular / 00-10 Deficiente\`).`,
  );
  lines.push(
    `- **Compatibilidad del candado \`< ${cp.sustentoObligatorioSiMenorQue}\`:** consistente bajo ambas escalas (0–13 = Regular/Deficiente).`,
  );
  lines.push('');

  return lines.join('\n');
}
