import type { NivelLogro } from '../types';

export type BehaviorScaleId = 'ESCALA_A' | 'ESCALA_B';

export interface BehaviorScaleBand {
  min: number;
  max: number;
  condicion: 'Muy Bueno' | 'Bueno' | 'Regular' | 'Deficiente';
  equivalencia: NivelLogro;
}

export interface BehaviorPolicyConfig {
  periodo: string;
  fuente: string;
  notaMin: number;
  notaMax: number;
  sustentoObligatorioSiMenorQue: number;
  baseEvaluacion: string;
  escalaConfirmada: BehaviorScaleId | null;
  estadoDesempate: 'PENDIENTE_DIRECCION' | 'CONFIRMADA';
  respuestaDireccion: string;
  discrepanciaNota: number;
  escalas: Record<BehaviorScaleId, BehaviorScaleBand[]>;
}

export const BEHAVIOR_LOCK_THRESHOLD = 14;
export const BEHAVIOR_MIN_SCORE = 0;
export const BEHAVIOR_MAX_SCORE = 20;

export const DIRECCION_RESPUESTA_TEXTO =
  'como en el documento que te envié';

export const BEHAVIOR_SCALES: Record<BehaviorScaleId, BehaviorScaleBand[]> = {
  // Tabla de criterios para auxiliares: 12-13 Regular, 00-11 Deficiente
  ESCALA_A: [
    { min: 18, max: 20, condicion: 'Muy Bueno', equivalencia: 'AD' },
    { min: 14, max: 17, condicion: 'Bueno', equivalencia: 'A' },
    { min: 12, max: 13, condicion: 'Regular', equivalencia: 'B' },
    { min: 0, max: 11, condicion: 'Deficiente', equivalencia: 'C' },
  ],
  // Cuadro superior y referencia rápida: 11-13 Regular, 00-10 Deficiente
  ESCALA_B: [
    { min: 18, max: 20, condicion: 'Muy Bueno', equivalencia: 'AD' },
    { min: 14, max: 17, condicion: 'Bueno', equivalencia: 'A' },
    { min: 11, max: 13, condicion: 'Regular', equivalencia: 'B' },
    { min: 0, max: 10, condicion: 'Deficiente', equivalencia: 'C' },
  ],
};

export function parseBehaviorScaleFlag(raw: unknown): {
  value: BehaviorScaleId | null;
  valid: boolean;
} {
  if (raw === null || raw === undefined) {
    return { value: null, valid: true };
  }
  const norm = String(raw)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');
  if (!norm || norm === 'NULL' || norm === 'PENDIENTE' || norm === 'NONE') {
    return { value: null, valid: true };
  }
  if (norm === 'ESCALA_A' || norm === 'A') {
    return { value: 'ESCALA_A', valid: true };
  }
  if (norm === 'ESCALA_B' || norm === 'B') {
    return { value: 'ESCALA_B', valid: true };
  }
  return { value: null, valid: false };
}

export function buildBehaviorPolicy(
  escalaConfirmada: BehaviorScaleId | null = null,
): BehaviorPolicyConfig {
  return {
    periodo: 'IV bimestre 2026',
    fuente: 'Criterios_Comportamiento.pdf',
    notaMin: BEHAVIOR_MIN_SCORE,
    notaMax: BEHAVIOR_MAX_SCORE,
    sustentoObligatorioSiMenorQue: BEHAVIOR_LOCK_THRESHOLD,
    baseEvaluacion: 'solo hechos observables y registrados en el bimestre',
    escalaConfirmada,
    estadoDesempate: escalaConfirmada ? 'CONFIRMADA' : 'PENDIENTE_DIRECCION',
    respuestaDireccion: DIRECCION_RESPUESTA_TEXTO,
    discrepanciaNota: 11,
    escalas: BEHAVIOR_SCALES,
  };
}

export const DEFAULT_BEHAVIOR_POLICY: BehaviorPolicyConfig = buildBehaviorPolicy(null);

export function parseConductaScore(raw: unknown): {
  empty: boolean;
  valid: boolean;
  score: number | null;
} {
  const cleaned = String(raw ?? '').trim().replace(',', '.');
  if (!cleaned) return { empty: true, valid: true, score: null };
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < BEHAVIOR_MIN_SCORE || n > BEHAVIOR_MAX_SCORE) {
    return { empty: false, valid: false, score: null };
  }
  return { empty: false, valid: true, score: n };
}

export function evaluateConductaBand(
  rawScore: unknown,
  escalaConfirmada: BehaviorScaleId | null,
): {
  score: number | null;
  condicion: 'Muy Bueno' | 'Bueno' | 'Regular' | 'Deficiente' | 'Pendiente de desempate' | null;
  equivalencia: NivelLogro | null;
  needsScaleTieBreak: boolean;
  requiresQualitativeDescription: boolean;
} {
  const parsed = parseConductaScore(rawScore);
  if (parsed.empty || !parsed.valid || parsed.score === null) {
    return {
      score: null,
      condicion: null,
      equivalencia: null,
      needsScaleTieBreak: false,
      requiresQualitativeDescription: false,
    };
  }

  const n = parsed.score;
  const requiresQualitativeDescription = n < BEHAVIOR_LOCK_THRESHOLD;

  if (n >= 18) {
    return {
      score: n,
      condicion: 'Muy Bueno',
      equivalencia: 'AD',
      needsScaleTieBreak: false,
      requiresQualitativeDescription,
    };
  }
  if (n >= 14) {
    return {
      score: n,
      condicion: 'Bueno',
      equivalencia: 'A',
      needsScaleTieBreak: false,
      requiresQualitativeDescription,
    };
  }

  if (escalaConfirmada === 'ESCALA_A') {
    return n >= 12
      ? { score: n, condicion: 'Regular', equivalencia: 'B', needsScaleTieBreak: false, requiresQualitativeDescription }
      : { score: n, condicion: 'Deficiente', equivalencia: 'C', needsScaleTieBreak: false, requiresQualitativeDescription };
  }
  if (escalaConfirmada === 'ESCALA_B') {
    return n >= 11
      ? { score: n, condicion: 'Regular', equivalencia: 'B', needsScaleTieBreak: false, requiresQualitativeDescription }
      : { score: n, condicion: 'Deficiente', equivalencia: 'C', needsScaleTieBreak: false, requiresQualitativeDescription };
  }

  // escalaConfirmada === null: only band [11, 12) differs between Escala A and Escala B
  if (n >= 12) {
    return {
      score: n,
      condicion: 'Regular',
      equivalencia: 'B',
      needsScaleTieBreak: false,
      requiresQualitativeDescription,
    };
  }
  if (n < 11) {
    return {
      score: n,
      condicion: 'Deficiente',
      equivalencia: 'C',
      needsScaleTieBreak: false,
      requiresQualitativeDescription,
    };
  }
  return {
    score: n,
    condicion: 'Pendiente de desempate',
    equivalencia: null,
    needsScaleTieBreak: true,
    requiresQualitativeDescription,
  };
}

export interface ConductaValidationViolation {
  id: string;
  studentName: string;
  conductaPuntaje: string;
  reason: 'INVALID_SCORE' | 'MISSING_DESCRIPTION';
  message: string;
}

export interface ConductaValidationResult {
  ok: boolean;
  threshold: number;
  escalaConfirmada: BehaviorScaleId | null;
  violations: ConductaValidationViolation[];
  errorMessage: string | null;
}

export function validateStudentsConductaLock(
  students: Array<Record<string, unknown>>,
  escalaConfirmada: BehaviorScaleId | null = null,
  threshold = BEHAVIOR_LOCK_THRESHOLD,
): ConductaValidationResult {
  const violations: ConductaValidationViolation[] = [];

  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    if (!s || typeof s !== 'object') continue;

    const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `row-${i + 1}`;
    const rawName =
      typeof s.nombresApellidos === 'string' && s.nombresApellidos.trim()
        ? s.nombresApellidos.trim()
        : `Estudiante #${i + 1}`;
    const rawPuntaje = String(s.conductaPuntaje ?? '').trim();
    const rawDescripcion = String(s.conductaDescripcion ?? '').trim();

    const parsed = parseConductaScore(rawPuntaje);
    if (!parsed.valid) {
      violations.push({
        id,
        studentName: rawName,
        conductaPuntaje: rawPuntaje,
        reason: 'INVALID_SCORE',
        message: `${rawName}: la nota de conducta "${rawPuntaje}" debe estar entre ${BEHAVIOR_MIN_SCORE} y ${BEHAVIOR_MAX_SCORE}.`,
      });
      continue;
    }

    if (parsed.score !== null && parsed.score < threshold && !rawDescripcion) {
      violations.push({
        id,
        studentName: rawName,
        conductaPuntaje: rawPuntaje,
        reason: 'MISSING_DESCRIPTION',
        message: `${rawName} (${rawPuntaje}/20): descripción cualitativa obligatoria para toda nota menor que ${threshold}.`,
      });
    }
  }

  if (violations.length === 0) {
    return {
      ok: true,
      threshold,
      escalaConfirmada,
      violations: [],
      errorMessage: null,
    };
  }

  const previewNames = violations
    .slice(0, 4)
    .map((v) =>
      v.reason === 'MISSING_DESCRIPTION'
        ? `${v.studentName} (${v.conductaPuntaje}/20)`
        : `${v.studentName} (nota inválida: ${v.conductaPuntaje})`,
    )
    .join(', ');
  const extra = violations.length > 4 ? ` y ${violations.length - 4} más` : '';
  const hasMissingDesc = violations.some((v) => v.reason === 'MISSING_DESCRIPTION');
  const errorMessage = hasMissingDesc
    ? `Guardado bloqueado: toda nota de conducta menor que ${threshold} requiere descripción cualitativa obligatoria (${violations.length} caso${violations.length === 1 ? '' : 's'}: ${previewNames}${extra}).`
    : `Guardado bloqueado: revisa las notas de conducta fuera de rango 0–20 (${previewNames}${extra}).`;

  return {
    ok: false,
    threshold,
    escalaConfirmada,
    violations,
    errorMessage,
  };
}
