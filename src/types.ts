export type NivelEducativo = 'Secundaria';

export type SedeColegio =
  | 'Sede Chontapaccha'
  | 'Sede La Recoleta'
  | 'Turno Tarde Chontapaccha';

export type NivelLogro = 'AD' | 'A' | 'B' | 'C';

export type FrecuenciaItem = 'Siempre' | 'Ocasionalmente' | 'Casi Nunca';

export type ViveConSingle = 'Madre' | 'Padre' | 'Otro familiar o cuidador';

export type ViveConOption =
  | 'Madre y Padre'
  | 'Madre'
  | 'Padre'
  | 'Otro familiar o cuidador';

export type SituacionAfectaOption =
  | 'No ha sido afectado'
  | 'Sí, en relación con su comportamiento'
  | 'Sí, en relación con sus aprendizajes'
  | 'Sí, en relación con sus aprendizajes y comportamiento';

export type ComprensionLectoraOption = 'Logrado' | 'En proceso' | 'En inicio';

export interface AreaLogro {
  area: string;
  nota: NivelLogro;
  descripcion: string;
}

export interface StudentRecord {
  id: string;
  name: string;
  dni?: string;
  codigoEstudiante?: string;
  edad: string;
  hermanos: string;
  contacto: string;
  // II. Estudiante y Familia
  viveCon: ViveConOption;
  viveConMulti?: ViveConSingle[];
  viveConObs: string;
  participacionFamilia: FrecuenciaItem;
  participacionObs: string;
  comunicacionFamilia: FrecuenciaItem;
  comunicacionObs: string;
  situacionAfecta: SituacionAfectaOption;
  situacionAfectaObs: string;
  apoyoFamilia: FrecuenciaItem;
  apoyoFamiliaObs: string;
  // III. Estudiante
  fortalezas: string;
  debilidades: string;
  relacionCompaneros: string;
  // IV. Estudiante y Aprendizaje
  comprensionLectora: ComprensionLectoraOption;
  areasLogros: Record<string, { nota: NivelLogro; descripcion: string }>;
  // V. Asistencia y Puntualidad
  asisteRegularmente: FrecuenciaItem;
  asisteObs: string;
  llegaPuntualmente: FrecuenciaItem;
  puntualObs: string;
  justificaFaltas: FrecuenciaItem;
  justificaObs: string;
  // VI. Conducta
  conductaNota: NivelLogro;
  conductaPuntaje: string;
  conductaDescripcion: string;
  // VII. Barreras y Apoyos Educativos
  barreraEducativa: string;
  apoyoRequerido: string;
  // VIII. Recomendaciones
  recomendaciones: string;
  // Optional fields normalized by GET /api/aulas/nomina for Step 2 display
  fechaNacimiento?: string;
  conQuienVive?: string;
  criterios?: {
    resumen: string;
    comprensionLectora?: string;
    asistencia?: string;
    conductaPuntaje?: string;
    requiereSustentoConducta?: boolean;
  };
  calificativos?: {
    resumen: string;
    areasCount: number;
    conducta?: string;
    porArea: Array<{ area: string; nota: string }>;
  };
  // Flag for quick scanning of edited exceptions
  personalizado?: boolean;
}

export interface NominaMeta {
  loading: boolean;
  found: boolean;
  source: 'redis' | 'empty' | 'demo' | 'error';
  message?: string;
  matchedId?: string | null;
  updatedAt?: string | null;
}

export interface ClassroomConfig {
  sede: SedeColegio;
  nivel: NivelEducativo;
  anio: string;
  grado: string;
  seccion: string;
  tutor: string;
  areasSeleccionadas: string[];
}

export type UserRole = 'ROL_ADMIN' | 'ROL_TUTOR' | 'ROL_AUXILIAR' | 'ROL_AREA';

export type BlockKey = 'I' | 'II_III' | 'IV_VII_VIII' | 'V_VI';

export type BlockLocks = Partial<Record<BlockKey, boolean>>;

export interface ClassroomMeta {
  revision: number;
  updatedAt: string;
  updatedByRole?: UserRole;
  updatedByName?: string;
  tutorValidado?: boolean;
  tutorValidadoPor?: string;
  tutorValidadoAt?: string;
  bloqueosPorRol?: BlockLocks;
}

export interface AuthConfigStatus {
  configured: boolean;
  roles: Record<UserRole, boolean>;
  areasConfigured: string[];
  legacyGlobalPinConfigured: boolean;
}

export interface AuthSession {
  token: string;
  role: UserRole;
  areaKey?: string;
  displayName: string;
  expiresAt: number;
  teacherKey?: string;
  allowedAreas?: string[];
  allowedSections?: string[];
}

export interface BlockStatusItem {
  key: BlockKey;
  label: string;
  ownerLabel: string;
  state: 'complete' | 'partial' | 'pending';
  filledCount: number;
  totalCount: number;
  locked: boolean;
}

export interface PresetPhraseGroup {
  label: string;
  phrases: string[];
}

export interface PresetCatalog {
  version: 1;
  updatedAt: string;
  updatedBy?: string;
  fortalezas?: Record<NivelLogro, PresetPhraseGroup[]>;
  debilidades?: PresetPhraseGroup[];
  relacion?: PresetPhraseGroup[];
  asistencia?: PresetPhraseGroup[];
  puntualidad?: PresetPhraseGroup[];
  conducta?: PresetPhraseGroup[];
  barreras?: PresetPhraseGroup[];
  apoyos?: PresetPhraseGroup[];
  recomendaciones?: PresetPhraseGroup[];
  familiaObs?: {
    viveCon?: string[];
    participacion?: string[];
    comunicacion?: string[];
    situacionAfecta?: string[];
    apoyo?: string[];
  };
  justifica?: string[];
}

export interface ClassroomData {
  id: string;
  config: ClassroomConfig;
  students: StudentRecord[];
  updatedAt: string;
  revision?: number;
  lastEditedBy?: string;
  hasEditPin?: boolean;
  meta?: ClassroomMeta;
}

export interface ClassroomSummary {
  id: string;
  sede: SedeColegio;
  nivel: NivelEducativo;
  grado: string;
  seccion: string;
  anio: string;
  tutor: string;
  studentCount: number;
  updatedAt: string;
  revision?: number;
  lastEditedBy?: string;
  hasEditPin?: boolean;
  tutorValidado?: boolean;
  updatedByRole?: UserRole;
  bloqueosPorRol?: BlockLocks;
}

export type LocalBackupFilter = 'Chontapaccha' | 'La Recoleta' | 'Todas';

export interface LocalBackupBundle {
  backupType: 'sanramon-local-backup';
  version: 1;
  local: LocalBackupFilter;
  exportedAt: string;
  classrooms: ClassroomData[];
}

export interface SaveConflictInfo {
  currentRevision: number;
  lastEditedBy: string;
  updatedAt: string;
}

export interface ServerStatus {
  ok: boolean;
  service: string;
  timestamp: string;
  uptimeSeconds: number;
  redisConfigured: boolean;
  redisConnected: boolean;
  redisError: string | null;
  lastKeepalive: {
    timestamp: string;
    source: string;
  } | null;
  cronSecretConfigured: boolean;
  aiConfigured: boolean;
  globalPinConfigured?: boolean;
  rolesConfigured?: boolean;
  roleAuth?: AuthConfigStatus;
}

export interface BulkProfilePayload {
  nota: NivelLogro;
  comprensionLectora: ComprensionLectoraOption;
  conductaNota: NivelLogro;
  conductaPuntaje: string;
  conductaDescripcion: string;
  asistencia: FrecuenciaItem;
  viveCon: ViveConOption;
  participacionFamilia: FrecuenciaItem;
  comunicacionFamilia: FrecuenciaItem;
  apoyoFamilia: FrecuenciaItem;
  situacionAfecta: SituacionAfectaOption;
  fortalezas: string;
  debilidades: string;
  relacionCompaneros: string;
  barreraEducativa: string;
  apoyoRequerido: string;
  recomendaciones: string;
  usarDescripcionPorArea: boolean;
}
