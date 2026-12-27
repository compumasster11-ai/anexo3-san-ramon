import type {
  AuthSession,
  BlockKey,
  BlockLocks,
  BlockStatusItem,
  ClassroomData,
  StudentRecord,
  UserRole,
} from '../types';

export const ROLE_LIST: UserRole[] = [
  'ROL_ADMIN',
  'ROL_TUTOR',
  'ROL_AUXILIAR',
  'ROL_AREA',
];

export const ROLE_META: Record<
  UserRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    blocksLabel: string;
    badgeTone: string;
  }
> = {
  ROL_ADMIN: {
    label: 'Admin / PIP',
    shortLabel: 'Admin / PIP',
    description: 'Carga de nómina SIAGIE (I), gestión de aulas, respaldos, catálogo y claves por rol.',
    blocksLabel: 'Todos los bloques (I–VIII)',
    badgeTone: 'bg-[#0C4A6E] text-white border-[#0C4A6E]',
  },
  ROL_TUTOR: {
    label: 'Tutor(a)',
    shortLabel: 'Tutor',
    description: 'Edita II (Estudiante y familia) y III (Estudiante), y valida el cierre final del aula.',
    blocksLabel: 'Bloques II y III + cierre',
    badgeTone: 'bg-emerald-700 text-white border-emerald-700',
  },
  ROL_AUXILIAR: {
    label: 'Auxiliar',
    shortLabel: 'Auxiliar',
    description: 'Lectura del aula y edición exclusiva de V (Asistencia y puntualidad) y VI (Conducta).',
    blocksLabel: 'Bloques V y VI',
    badgeTone: 'bg-amber-700 text-white border-amber-700',
  },
  ROL_AREA: {
    label: 'Docente de área',
    shortLabel: 'Doc. Área',
    description: 'Edición exclusiva de IV (Aprendizaje de su área), VII (Barreras y apoyos) y VIII (Recomendaciones).',
    blocksLabel: 'Bloques IV, VII y VIII',
    badgeTone: 'bg-[#0369A1] text-white border-[#0369A1]',
  },
};

export function getEffectiveRole(
  session: AuthSession | null,
  rolesConfigured: boolean
): UserRole | 'OPEN' {
  if (session) return session.role;
  return rolesConfigured ? 'ROL_AUXILIAR' : 'OPEN';
}

export function canEditBlock(
  role: UserRole | null,
  rolesConfigured: boolean,
  block: BlockKey,
  bloqueos?: BlockLocks,
  tutorValidado?: boolean
): boolean {
  // If classroom is finalized by Tutor, only Admin or Tutor (by reopening) can edit
  if (tutorValidado && role !== 'ROL_ADMIN') {
    return false;
  }
  // If block is explicitly locked by Admin/Tutor, only Admin can edit
  if (bloqueos?.[block] && role !== 'ROL_ADMIN') {
    return false;
  }
  if (!rolesConfigured) return true;
  if (!role) return false;
  if (role === 'ROL_ADMIN') return true;
  if (role === 'ROL_TUTOR') return block === 'II_III';
  if (role === 'ROL_AUXILIAR') return block === 'V_VI';
  if (role === 'ROL_AREA') return block === 'IV_VII_VIII';
  return false;
}

export function canEditArea(
  session: AuthSession | null,
  rolesConfigured: boolean,
  area: string,
  bloqueos?: BlockLocks,
  tutorValidado?: boolean
): boolean {
  if (!canEditBlock(session?.role ?? null, rolesConfigured, 'IV_VII_VIII', bloqueos, tutorValidado)) {
    return false;
  }
  if (!rolesConfigured || !session) return true;
  if (session.role === 'ROL_ADMIN') return true;
  if (session.role === 'ROL_AREA') {
    if (Array.isArray(session.allowedAreas) && session.allowedAreas.length > 0) {
      return session.allowedAreas.includes(area);
    }
    if (!session.areaKey || session.areaKey === 'ALL') return true;
    return session.areaKey === area;
  }
  return false;
}

export function canEditSection(
  session: AuthSession | null,
  rolesConfigured: boolean,
  grado: string,
  seccion: string
): boolean {
  if (!rolesConfigured || !session) return true;
  if (session.role === 'ROL_ADMIN') return true;
  if (!Array.isArray(session.allowedSections) || session.allowedSections.length === 0) {
    return true;
  }
  const gMatch = String(grado || '').match(/\d+/);
  const sClean = String(seccion || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!gMatch || !sClean) return false;
  const key = `${gMatch[0]}° ${sClean}`;
  return session.allowedSections.some((item) => {
    const ig = String(item || '').match(/\d+/);
    const is = String(item || '').replace(/^\s*\d+\s*[°º]?\s*/, '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return ig && is && `${ig[0]}° ${is}` === key;
  });
}

export function canManageClassroom(
  session: AuthSession | null,
  rolesConfigured: boolean
): boolean {
  if (!rolesConfigured) return true;
  return session?.role === 'ROL_ADMIN';
}

export function canValidateClassroom(
  session: AuthSession | null,
  rolesConfigured: boolean
): boolean {
  if (!rolesConfigured) return true;
  return session?.role === 'ROL_ADMIN' || session?.role === 'ROL_TUTOR';
}

export function canApplyBulkPreset(
  session: AuthSession | null,
  rolesConfigured: boolean,
  tutorValidado?: boolean
): boolean {
  if (tutorValidado && session?.role !== 'ROL_ADMIN') return false;
  if (!rolesConfigured) return true;
  return session?.role === 'ROL_ADMIN';
}

export function getBlockDisplayName(block: BlockKey): string {
  switch (block) {
    case 'I':
      return 'I. Datos generales';
    case 'II_III':
      return 'II–III. Familia y estudiante';
    case 'IV_VII_VIII':
      return 'IV–VII–VIII. Aprendizaje, barreras y recomendaciones';
    case 'V_VI':
      return 'V–VI. Asistencia y conducta';
  }
}

export function getBlockOwnerLabel(block: BlockKey): string {
  switch (block) {
    case 'I':
      return 'Admin / PIP';
    case 'II_III':
      return 'Tutor(a)';
    case 'IV_VII_VIII':
      return 'Docente de área';
    case 'V_VI':
      return 'Auxiliar';
  }
}

function isStudentBlockIFilled(s: StudentRecord): boolean {
  return Boolean(s.name?.trim()) && Boolean(s.edad?.trim());
}

function isStudentBlockII_IIIFilled(s: StudentRecord): boolean {
  return Boolean(
    s.viveConObs?.trim() &&
      s.participacionObs?.trim() &&
      s.fortalezas?.trim() &&
      s.debilidades?.trim() &&
      s.relacionCompaneros?.trim()
  );
}

function isStudentBlockIV_VII_VIIIFilled(s: StudentRecord, areas: string[]): boolean {
  const filledAreas = areas.filter(
    (a) => (s.areasLogros?.[a]?.descripcion || '').trim().length > 4
  ).length;
  const minAreas = Math.max(1, Math.min(4, areas.length));
  return Boolean(
    filledAreas >= minAreas &&
      s.barreraEducativa?.trim() &&
      s.apoyoRequerido?.trim() &&
      s.recomendaciones?.trim()
  );
}

function isStudentBlockIVPartial(s: StudentRecord, areas: string[]): boolean {
  const scope = areas.length > 0 ? areas : Object.keys(s.areasLogros || {});
  return scope.some((a) => {
    const entry = s.areasLogros?.[a];
    return Boolean(entry?.nota?.trim()) || (entry?.descripcion || '').trim().length > 0;
  });
}

function isStudentBlockV_VIFilled(s: StudentRecord): boolean {
  return Boolean(
    s.asisteObs?.trim() &&
      s.puntualObs?.trim() &&
      s.justificaObs?.trim() &&
      (s.conductaPuntaje?.trim() || s.conductaNota) &&
      s.conductaDescripcion?.trim()
  );
}

export function computeBlockTrafficLight(classroom: ClassroomData): BlockStatusItem[] {
  const total = classroom.students.length;
  const locks = classroom.meta?.bloqueosPorRol || {};
  const areas = classroom.config.areasSeleccionadas || [];

  const toItem = (
    key: BlockKey,
    filledCount: number,
    hasPartialDraft = false
  ): BlockStatusItem => {
    let state: 'complete' | 'partial' | 'pending' = 'pending';
    if (total > 0 && filledCount >= total) state = 'complete';
    else if (filledCount > 0 || hasPartialDraft) state = 'partial';
    return {
      key,
      label: getBlockDisplayName(key),
      ownerLabel: getBlockOwnerLabel(key),
      state,
      filledCount,
      totalCount: total,
      locked: Boolean(locks[key]),
    };
  };

  const countI = classroom.students.filter(isStudentBlockIFilled).length;
  const countII_III = classroom.students.filter(isStudentBlockII_IIIFilled).length;
  const countIV = classroom.students.filter((s) =>
    isStudentBlockIV_VII_VIIIFilled(s, areas)
  ).length;
  const partialIV = classroom.students.filter((s) =>
    isStudentBlockIVPartial(s, areas)
  ).length;
  const countV_VI = classroom.students.filter(isStudentBlockV_VIFilled).length;

  return [
    toItem('I', countI),
    toItem('II_III', countII_III),
    toItem('IV_VII_VIII', countIV, partialIV > 0),
    toItem('V_VI', countV_VI),
  ];
}

export function formatRoleBadge(role?: UserRole): string {
  if (!role) return '';
  return ROLE_META[role]?.shortLabel || role;
}
