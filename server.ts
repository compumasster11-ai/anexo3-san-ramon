import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  isSensitiveHeader,
  parseDelimitedText,
  parseWorkbookBuffer,
  validateDocentesRows,
  type RedisComparisonInput,
} from './scripts/lib/docentes-validator.ts';
import {
  DEFAULT_BEHAVIOR_SCALE,
  buildBehaviorPolicy,
  parseBehaviorScaleFlag,
  validateStudentsConductaLock,
  type BehaviorScaleId,
} from './src/lib/comportamiento.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Upstash Redis REST configuration (server-side secrets only)
const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const REDIS_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();
const PARSED_BEHAVIOR_SCALE = parseBehaviorScaleFlag(process.env.COMPORTAMIENTO_ESCALA_CONFIRMADA);
const CONFIGURED_BEHAVIOR_SCALE: BehaviorScaleId | null =
  PARSED_BEHAVIOR_SCALE.valid && PARSED_BEHAVIOR_SCALE.explicit
    ? PARSED_BEHAVIOR_SCALE.value
    : DEFAULT_BEHAVIOR_SCALE;
const BEHAVIOR_SCALE_EXPLICIT = Boolean(
  PARSED_BEHAVIOR_SCALE.valid &&
    PARSED_BEHAVIOR_SCALE.explicit &&
    PARSED_BEHAVIOR_SCALE.value,
);
const BEHAVIOR_POLICY = buildBehaviorPolicy(CONFIGURED_BEHAVIOR_SCALE, {
  explicitlyConfirmed: BEHAVIOR_SCALE_EXPLICIT,
});

const INDEX_KEY = 'sanramon:aulas:index';
const KEEPALIVE_KEY = 'sanramon:keepalive:last';
const GLOBAL_PIN_KEY = 'sanramon:settings:editpin';
const ROLE_PINS_KEY = 'sanramon:settings:rolepins';
const CATALOG_KEY = 'sanramon:settings:catalog';
const AULA_PREFIX = 'sanramon:aula:';
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

type UserRole = 'ROL_ADMIN' | 'ROL_TUTOR' | 'ROL_AUXILIAR' | 'ROL_AREA';
type BlockKey = 'I' | 'II_III' | 'IV_VII_VIII' | 'V_VI';

const VALID_ROLES = new Set<UserRole>(['ROL_ADMIN', 'ROL_TUTOR', 'ROL_AUXILIAR', 'ROL_AREA']);
const VALID_BLOCKS = new Set<BlockKey>(['I', 'II_III', 'IV_VII_VIII', 'V_VI']);

interface HashedPinEntry {
  hash: string;
  salt: string;
  updatedAt: string;
}

interface RolePinsStore {
  roles: Partial<Record<UserRole, HashedPinEntry>>;
  areas: Record<string, HashedPinEntry>;
  updatedAt: string;
}

interface SessionPayload {
  role: UserRole;
  areaKey?: string;
  displayName: string;
  iat: number;
  exp: number;
}

interface ClassroomMetaStored {
  revision: number;
  updatedAt: string;
  updatedByRole?: UserRole;
  updatedByName?: string;
  tutorValidado?: boolean;
  tutorValidadoPor?: string;
  tutorValidadoAt?: string;
  bloqueosPorRol?: Partial<Record<BlockKey, boolean>>;
}

function isRedisConfigured(): boolean {
  if (!REDIS_URL || !REDIS_TOKEN) return false;
  try {
    const parsed = new URL(REDIS_URL);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function redisCommand<T = unknown>(command: Array<string | number>): Promise<T> {
  if (!isRedisConfigured()) {
    throw new Error('UPSTASH_REDIS_NOT_CONFIGURED');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    const data = (await res.json()) as { result?: T; error?: string };
    if (!res.ok || data.error) {
      throw new Error(data.error || `Upstash Redis HTTP ${res.status}`);
    }
    return data.result as T;
  } finally {
    clearTimeout(timeout);
  }
}

interface StoredSummary {
  id: string;
  sede: string;
  nivel: string;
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
  bloqueosPorRol?: Partial<Record<BlockKey, boolean>>;
}

interface StoredAulaRecord {
  id: string;
  config: Record<string, unknown>;
  students: Array<Record<string, unknown>>;
  updatedAt: string;
  revision: number;
  lastEditedBy: string;
  editPinHash?: string;
  editPinSalt?: string;
  meta?: ClassroomMetaStored;
}

function getSafeString(v: unknown, maxLen = 2000): string {
  if (typeof v !== 'string') return '';
  return v.slice(0, maxLen);
}

function hashAulaPin(pin: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, usedSalt, 32).toString('hex');
  return { hash, salt: usedSalt };
}

function verifyAulaPin(pin: string, storedHash?: string, storedSalt?: string): boolean {
  if (!storedHash || !storedSalt) return true;
  if (!pin) return false;
  try {
    const derived = crypto.scryptSync(pin, storedSalt, 32);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

interface GlobalPinRecord {
  hash: string;
  salt: string;
  updatedAt: string;
}

async function readGlobalPin(): Promise<GlobalPinRecord | null> {
  if (!isRedisConfigured()) return null;
  try {
    const raw = await redisCommand<string | null>(['GET', GLOBAL_PIN_KEY]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GlobalPinRecord;
    if (parsed && parsed.hash && parsed.salt) return parsed;
    return null;
  } catch {
    return null;
  }
}

function getEffectivePin(
  existing: StoredAulaRecord | null,
  globalPin: GlobalPinRecord | null
): { hash: string; salt: string; scope: 'aula' | 'global' } | null {
  if (existing?.editPinHash && existing?.editPinSalt) {
    return { hash: existing.editPinHash, salt: existing.editPinSalt, scope: 'aula' };
  }
  if (globalPin?.hash && globalPin?.salt) {
    return { hash: globalPin.hash, salt: globalPin.salt, scope: 'global' };
  }
  return null;
}

function sanitizeAulaForClient(record: StoredAulaRecord) {
  const meta: ClassroomMetaStored = {
    revision: record.meta?.revision || record.revision || 1,
    updatedAt: record.meta?.updatedAt || record.updatedAt,
    updatedByRole: record.meta?.updatedByRole,
    updatedByName: record.meta?.updatedByName || record.lastEditedBy || '',
    tutorValidado: Boolean(record.meta?.tutorValidado),
    tutorValidadoPor: record.meta?.tutorValidadoPor || '',
    tutorValidadoAt: record.meta?.tutorValidadoAt || '',
    bloqueosPorRol: record.meta?.bloqueosPorRol || {},
  };
  return {
    id: record.id,
    config: record.config,
    students: record.students,
    updatedAt: record.updatedAt,
    revision: record.revision || 1,
    lastEditedBy: record.lastEditedBy || '',
    hasEditPin: Boolean(record.editPinHash && record.editPinSalt),
    meta,
  };
}

function signSessionToken(payload: Omit<SessionPayload, 'iat' | 'exp'>): {
  token: string;
  session: SessionPayload;
} {
  const now = Date.now();
  const full: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return { token: `${encoded}.${sig}`, session: full };
}

function verifySessionToken(req: Request): SessionPayload | null {
  const auth = String(req.headers.authorization || '');
  if (!auth.startsWith('Bearer ')) return null;
  const raw = auth.slice(7).trim();
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expected = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || !VALID_ROLES.has(parsed.role) || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function readRolePins(): Promise<RolePinsStore | null> {
  if (!isRedisConfigured()) return null;
  try {
    const raw = await redisCommand<string | null>(['GET', ROLE_PINS_KEY]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as RolePinsStore;
    if (parsed && typeof parsed === 'object') {
      return {
        roles: parsed.roles || {},
        areas: parsed.areas || {},
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function isRoleAuthConfigured(store: RolePinsStore | null): boolean {
  if (!store) return false;
  return Boolean(
    store.roles.ROL_ADMIN ||
      store.roles.ROL_TUTOR ||
      store.roles.ROL_AUXILIAR ||
      store.roles.ROL_AREA ||
      Object.keys(store.areas || {}).length > 0
  );
}

function buildAuthConfigStatus(
  store: RolePinsStore | null,
  globalPin: GlobalPinRecord | null
) {
  return {
    configured: isRoleAuthConfigured(store),
    roles: {
      ROL_ADMIN: Boolean(store?.roles.ROL_ADMIN),
      ROL_TUTOR: Boolean(store?.roles.ROL_TUTOR),
      ROL_AUXILIAR: Boolean(store?.roles.ROL_AUXILIAR),
      ROL_AREA: Boolean(store?.roles.ROL_AREA || Object.keys(store?.areas || {}).length > 0),
    },
    areasConfigured: Object.keys(store?.areas || {}).sort(),
    legacyGlobalPinConfigured: Boolean(globalPin),
  };
}

function buildCanonicalBlockKey(cfg: Record<string, unknown>, id: string, suffix: string): string {
  const clean = (v: unknown, fallback: string) =>
    getSafeString(v, 40)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback;
  const local = clean(cfg.sede, 'local');
  const anio = clean(cfg.anio, '2026');
  const grado = clean(cfg.grado, 'grado');
  const seccion = clean(cfg.seccion, id.slice(0, 10));
  return `anexo3:${local}:${anio}:${grado}:${seccion}:${suffix}`;
}

function sanitizeStringArray(arr: unknown, maxItems = 40, maxLen = 280): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizePhraseGroups(arr: unknown): Array<{ label: string; phrases: string[] }> | undefined {
  if (!Array.isArray(arr)) return undefined;
  const out: Array<{ label: string; phrases: string[] }> = [];
  for (const g of arr.slice(0, 24)) {
    if (!g || typeof g !== 'object') continue;
    const obj = g as Record<string, unknown>;
    const label = getSafeString(obj.label, 120).trim();
    const phrases = sanitizeStringArray(obj.phrases, 40, 280);
    if (label && phrases.length) {
      out.push({ label, phrases });
    }
  }
  return out;
}

function sanitizeCatalogPayload(raw: unknown, updatedBy: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const fortRaw = obj.fortalezas && typeof obj.fortalezas === 'object'
    ? (obj.fortalezas as Record<string, unknown>)
    : null;
  const famRaw = obj.familiaObs && typeof obj.familiaObs === 'object'
    ? (obj.familiaObs as Record<string, unknown>)
    : null;

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy.slice(0, 120),
    ...(fortRaw
      ? {
          fortalezas: {
            AD: sanitizePhraseGroups(fortRaw.AD) || [],
            A: sanitizePhraseGroups(fortRaw.A) || [],
            B: sanitizePhraseGroups(fortRaw.B) || [],
            C: sanitizePhraseGroups(fortRaw.C) || [],
          },
        }
      : {}),
    ...(obj.debilidades ? { debilidades: sanitizePhraseGroups(obj.debilidades) } : {}),
    ...(obj.relacion ? { relacion: sanitizePhraseGroups(obj.relacion) } : {}),
    ...(obj.asistencia ? { asistencia: sanitizePhraseGroups(obj.asistencia) } : {}),
    ...(obj.puntualidad ? { puntualidad: sanitizePhraseGroups(obj.puntualidad) } : {}),
    ...(obj.conducta ? { conducta: sanitizePhraseGroups(obj.conducta) } : {}),
    ...(obj.barreras ? { barreras: sanitizePhraseGroups(obj.barreras) } : {}),
    ...(obj.apoyos ? { apoyos: sanitizePhraseGroups(obj.apoyos) } : {}),
    ...(obj.recomendaciones ? { recomendaciones: sanitizePhraseGroups(obj.recomendaciones) } : {}),
    ...(famRaw
      ? {
          familiaObs: {
            viveCon: sanitizeStringArray(famRaw.viveCon, 25, 220),
            participacion: sanitizeStringArray(famRaw.participacion, 25, 220),
            comunicacion: sanitizeStringArray(famRaw.comunicacion, 25, 220),
            situacionAfecta: sanitizeStringArray(famRaw.situacionAfecta, 25, 220),
            apoyo: sanitizeStringArray(famRaw.apoyo, 25, 220),
          },
        }
      : {}),
    ...(obj.justifica ? { justifica: sanitizeStringArray(obj.justifica, 25, 220) } : {}),
  };
}

const SECTION_II_III_FIELDS = [
  'viveCon',
  'viveConMulti',
  'viveConObs',
  'participacionFamilia',
  'participacionObs',
  'comunicacionFamilia',
  'comunicacionObs',
  'situacionAfecta',
  'situacionAfectaObs',
  'apoyoFamilia',
  'apoyoFamiliaObs',
  'fortalezas',
  'debilidades',
  'relacionCompaneros',
] as const;

const SECTION_V_VI_FIELDS = [
  'asisteRegularmente',
  'asisteObs',
  'llegaPuntualmente',
  'puntualObs',
  'justificaFaltas',
  'justificaObs',
  'conductaNota',
  'conductaPuntaje',
  'conductaDescripcion',
] as const;

const SECTION_I_STUDENT_FIELDS = ['name', 'edad', 'hermanos', 'contacto'] as const;

function matchesLocalFilter(sede: string, filter: string): boolean {
  if (!filter || filter === 'Todas') return true;
  if (filter === 'La Recoleta') return sede === 'Sede La Recoleta';
  if (filter === 'Chontapaccha') {
    return sede === 'Sede Chontapaccha' || sede === 'Turno Tarde Chontapaccha';
  }
  return true;
}

function validateCronAuth(req: Request): boolean {
  if (!CRON_SECRET) return true;
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const provided = bearerToken || queryToken;
  if (!provided) return false;
  const expectedBuf = Buffer.from(CRON_SECRET, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

// Gemini client initialized lazily from server env
function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_NOT_CONFIGURED');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildSummaryFromRecord(record: StoredAulaRecord): StoredSummary {
  const cfg = (record.config || {}) as Record<string, unknown>;
  return {
    id: record.id,
    sede: getSafeString(cfg.sede, 80) || 'Sede La Recoleta',
    nivel: 'Secundaria',
    grado: getSafeString(cfg.grado, 60) || '1.° de Secundaria',
    seccion: getSafeString(cfg.seccion, 20) || 'A',
    anio: getSafeString(cfg.anio, 12) || '2026',
    tutor: getSafeString(cfg.tutor, 120),
    studentCount: Array.isArray(record.students) ? record.students.length : 0,
    updatedAt: record.updatedAt || new Date().toISOString(),
    revision: record.revision || 1,
    lastEditedBy: record.lastEditedBy || getSafeString(cfg.tutor, 120),
    hasEditPin: Boolean(record.editPinHash && record.editPinSalt),
    tutorValidado: Boolean(record.meta?.tutorValidado),
    updatedByRole: record.meta?.updatedByRole,
    bloqueosPorRol: record.meta?.bloqueosPorRol,
  };
}

async function readIndex(): Promise<StoredSummary[]> {
  const raw = await redisCommand<string | null>(['GET', INDEX_KEY]);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function rebuildIndexFromRedis(): Promise<StoredSummary[]> {
  const keys = new Set<string>();
  let cursor = '0';
  let iterations = 0;
  do {
    const res = await redisCommand<[string, string[]]>([
      'SCAN',
      cursor,
      'MATCH',
      `${AULA_PREFIX}*`,
      'COUNT',
      100,
    ]);
    if (!Array.isArray(res) || res.length < 2) break;
    cursor = String(res[0] || '0');
    const batch = Array.isArray(res[1]) ? res[1] : [];
    for (const k of batch) keys.add(k);
    iterations += 1;
  } while (cursor !== '0' && iterations < 10);

  if (!keys.size) return [];
  const rebuilt: StoredSummary[] = [];
  for (const key of keys) {
    try {
      const raw = await redisCommand<string | null>(['GET', key]);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredAulaRecord;
      if (parsed && parsed.id) {
        rebuilt.push(buildSummaryFromRecord(parsed));
      }
    } catch {
      // Skip malformed entry
    }
  }
  rebuilt.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  if (rebuilt.length) {
    await writeIndex(rebuilt.slice(0, 120));
  }
  return rebuilt;
}

async function writeIndex(list: StoredSummary[]): Promise<void> {
  await redisCommand(['SET', INDEX_KEY, JSON.stringify(list)]);
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/aulas', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Lightweight health endpoint (useful for monitoring)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const configured = isRedisConfigured();
    let redisConnected = false;
    let redisError: string | null = null;
    if (configured) {
      try {
        const pong = await redisCommand<string>(['PING']);
        redisConnected = pong === 'PONG';
      } catch (err) {
        redisError = err instanceof Error ? err.message : 'Error al conectar con Upstash Redis';
      }
    }
    res.json({
      ok: true,
      service: 'generador-anexo-3-san-ramon',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      redisConfigured: configured,
      redisConnected,
      redisError,
    });
  });

  // Full status endpoint for UI sync panel
  app.get('/api/status', async (_req: Request, res: Response) => {
    const configured = isRedisConfigured();
    let redisConnected = false;
    let redisError: string | null = null;
    let lastKeepalive: { timestamp: string; source: string } | null = null;
    let globalPinConfigured = false;
    let roleAuth = buildAuthConfigStatus(null, null);

    if (configured) {
      try {
        const pong = await redisCommand<string>(['PING']);
        redisConnected = pong === 'PONG';
        const rawKeepalive = await redisCommand<string | null>(['GET', KEEPALIVE_KEY]);
        if (rawKeepalive) {
          lastKeepalive = JSON.parse(rawKeepalive);
        }
        const gp = await readGlobalPin();
        globalPinConfigured = Boolean(gp);
        const rolePins = await readRolePins();
        roleAuth = buildAuthConfigStatus(rolePins, gp);
      } catch (err) {
        redisError = err instanceof Error ? err.message : 'Error de conexión con Upstash Redis';
      }
    }

    res.json({
      ok: true,
      service: 'generador-anexo-3-san-ramon',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      redisConfigured: configured,
      redisConnected,
      redisError,
      lastKeepalive,
      cronSecretConfigured: Boolean(CRON_SECRET),
      aiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      globalPinConfigured,
      rolesConfigured: roleAuth.configured,
      roleAuth,
    });
  });

  // --- Role-based lightweight auth (hashed keys in Upstash Redis + Bearer HMAC token) ---
  app.get('/api/auth/config', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.json({ ok: true, roleAuth: buildAuthConfigStatus(null, null) });
      return;
    }
    const [store, gp] = await Promise.all([readRolePins(), readGlobalPin()]);
    res.json({ ok: true, roleAuth: buildAuthConfigStatus(store, gp) });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = verifySessionToken(req);
    if (!session) {
      res.status(401).json({ ok: false, error: 'Sesión no válida o expirada.' });
      return;
    }
    res.json({ ok: true, session });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const role = getSafeString(body.role, 24).trim() as UserRole;
    const pin = getSafeString(body.pin, 32).trim();
    const areaKey = getSafeString(body.areaKey, 80).trim();
    const displayName = getSafeString(body.displayName, 100).trim();

    if (!VALID_ROLES.has(role)) {
      res.status(400).json({ ok: false, error: 'Rol seleccionado no válido.' });
      return;
    }
    if (!pin) {
      res.status(400).json({ ok: false, error: 'Ingresa tu clave o código de acceso.' });
      return;
    }

    try {
      const [store, gp] = await Promise.all([readRolePins(), readGlobalPin()]);
      let entry: HashedPinEntry | undefined;

      if (role === 'ROL_AREA') {
        if (areaKey && areaKey !== 'ALL' && store?.areas?.[areaKey]) {
          entry = store.areas[areaKey];
        } else if (store?.roles?.ROL_AREA) {
          entry = store.roles.ROL_AREA;
        }
      } else {
        entry = store?.roles?.[role];
      }

      // Allow legacy global PIN fallback for Admin if role keys haven't been claimed yet
      const matchesLegacyAdmin =
        role === 'ROL_ADMIN' &&
        !entry &&
        gp &&
        verifyAulaPin(pin, gp.hash, gp.salt);

      if (!entry && !matchesLegacyAdmin) {
        res.status(403).json({
          ok: false,
          code: 'ROLE_KEY_NOT_CONFIGURED',
          error: 'Este rol aún no tiene una clave configurada por el Admin / PIP.',
        });
        return;
      }

      if (entry && !verifyAulaPin(pin, entry.hash, entry.salt)) {
        res.status(403).json({
          ok: false,
          code: 'INVALID_ROLE_PIN',
          error: 'La clave ingresada no corresponde al rol o área seleccionada.',
        });
        return;
      }

      const defaultLabel =
        role === 'ROL_ADMIN'
          ? 'Admin / PIP'
          : role === 'ROL_TUTOR'
          ? 'Tutor(a)'
          : role === 'ROL_AUXILIAR'
          ? 'Auxiliar'
          : areaKey && areaKey !== 'ALL'
          ? `Docente · ${areaKey}`
          : 'Docente de área';

      const { token, session } = signSessionToken({
        role,
        ...(role === 'ROL_AREA' ? { areaKey: areaKey || 'ALL' } : {}),
        displayName: displayName || defaultLabel,
      });

      res.json({
        ok: true,
        token,
        session: {
          role: session.role,
          areaKey: session.areaKey,
          displayName: session.displayName,
          expiresAt: session.exp,
        },
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo validar el acceso.',
      });
    }
  });

  app.post('/api/auth/setup', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const targetRole = getSafeString(body.role, 24).trim() as UserRole;
    const areaKey = getSafeString(body.areaKey, 80).trim();
    const newPin = getSafeString(body.newPin, 32).trim();
    const currentAdminPin = getSafeString(body.currentAdminPin, 32).trim();
    const clear = body.clear === true;

    if (!VALID_ROLES.has(targetRole)) {
      res.status(400).json({ ok: false, error: 'Rol no válido.' });
      return;
    }

    try {
      const [existingStore, gp] = await Promise.all([readRolePins(), readGlobalPin()]);
      const store: RolePinsStore = existingStore || {
        roles: {},
        areas: {},
        updatedAt: new Date().toISOString(),
      };
      const session = verifySessionToken(req);
      const adminAlreadySet = Boolean(store.roles.ROL_ADMIN);

      if (adminAlreadySet) {
        const isAdminSession = session?.role === 'ROL_ADMIN';
        const isValidAdminPin =
          currentAdminPin &&
          verifyAulaPin(currentAdminPin, store.roles.ROL_ADMIN!.hash, store.roles.ROL_ADMIN!.salt);
        if (!isAdminSession && !isValidAdminPin) {
          res.status(403).json({
            ok: false,
            code: 'ADMIN_REQUIRED',
            error: 'Se requiere sesión o clave de Admin / PIP para modificar claves de rol.',
          });
          return;
        }
      } else if (gp) {
        // Legacy global PIN exists — require it to claim initial Admin key safely
        if (!verifyAulaPin(currentAdminPin, gp.hash, gp.salt)) {
          res.status(403).json({
            ok: false,
            code: 'LEGACY_PIN_REQUIRED',
            error: 'Ingresa la clave general vigente para configurar las claves por rol.',
          });
          return;
        }
      } else if (targetRole !== 'ROL_ADMIN') {
        res.status(400).json({
          ok: false,
          error: 'Primero configura la clave de Admin / PIP antes de asignar otros roles.',
        });
        return;
      }

      if (clear) {
        if (targetRole === 'ROL_AREA' && areaKey && areaKey !== 'ALL') {
          delete store.areas[areaKey];
        } else {
          delete store.roles[targetRole];
        }
      } else {
        if (newPin.length < 4 || newPin.length > 24) {
          res.status(400).json({
            ok: false,
            error: 'La clave debe tener entre 4 y 24 caracteres.',
          });
          return;
        }
        const hashed = hashAulaPin(newPin);
        const entry: HashedPinEntry = {
          hash: hashed.hash,
          salt: hashed.salt,
          updatedAt: new Date().toISOString(),
        };
        if (targetRole === 'ROL_AREA' && areaKey && areaKey !== 'ALL') {
          store.areas[areaKey] = entry;
        } else {
          store.roles[targetRole] = entry;
        }
      }

      store.updatedAt = new Date().toISOString();
      await redisCommand(['SET', ROLE_PINS_KEY, JSON.stringify(store)]);

      // Auto-issue Admin session token when claiming or updating Admin key
      let token: string | undefined;
      let issuedSession: Record<string, unknown> | undefined;
      if (targetRole === 'ROL_ADMIN' && !clear) {
        const issued = signSessionToken({
          role: 'ROL_ADMIN',
          displayName: 'Admin / PIP',
        });
        token = issued.token;
        issuedSession = {
          role: issued.session.role,
          displayName: issued.session.displayName,
          expiresAt: issued.session.exp,
        };
      }

      res.json({
        ok: true,
        roleAuth: buildAuthConfigStatus(store, gp),
        ...(token ? { token, session: issuedSession } : {}),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudieron actualizar las claves de rol.',
      });
    }
  });

  // --- Editable preset catalog (JSON / spreadsheet import) ---
  app.get('/api/catalog', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.json({ ok: true, catalog: null });
      return;
    }
    try {
      const raw = await redisCommand<string | null>(['GET', CATALOG_KEY]);
      if (!raw) {
        res.json({ ok: true, catalog: null });
        return;
      }
      res.json({ ok: true, catalog: JSON.parse(raw) });
    } catch {
      res.json({ ok: true, catalog: null });
    }
  });

  app.put('/api/catalog', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }
    try {
      const roleStore = await readRolePins();
      const session = verifySessionToken(req);
      if (isRoleAuthConfigured(roleStore)) {
        if (!session || session.role !== 'ROL_ADMIN') {
          res.status(403).json({
            ok: false,
            code: 'ADMIN_REQUIRED',
            error: 'Solo Admin / PIP puede modificar el catálogo institucional de frases.',
          });
          return;
        }
      }
      const body = (req.body || {}) as Record<string, unknown>;
      if (body.reset === true) {
        await redisCommand(['DEL', CATALOG_KEY]);
        res.json({ ok: true, catalog: null });
        return;
      }
      const sanitized = sanitizeCatalogPayload(
        body.catalog,
        session?.displayName || 'Admin / PIP'
      );
      if (!sanitized) {
        res.status(400).json({ ok: false, error: 'El catálogo JSON no es válido.' });
        return;
      }
      const serialized = JSON.stringify(sanitized);
      if (serialized.length > 400_000) {
        res.status(413).json({ ok: false, error: 'El catálogo excede el tamaño máximo permitido.' });
        return;
      }
      await redisCommand(['SET', CATALOG_KEY, serialized]);
      res.json({ ok: true, catalog: sanitized });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo guardar el catálogo.',
      });
    }
  });

  // Set, change, or remove global institutional edit PIN across all classrooms
  app.post('/api/security/pin', async (req: Request, res: Response) => {
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const currentPin = getSafeString(body?.currentPin, 32).trim();
    const newPin = getSafeString(body?.newPin, 32).trim();
    const clear = body?.clear === true;

    try {
      const existingGlobal = await readGlobalPin();
      if (existingGlobal) {
        if (!verifyAulaPin(currentPin, existingGlobal.hash, existingGlobal.salt)) {
          res.status(403).json({
            ok: false,
            code: 'EDIT_PIN_REQUIRED',
            error: 'La clave actual es incorrecta. Ingresa la clave vigente para cambiarla o quitarla.',
          });
          return;
        }
      }

      if (clear) {
        await redisCommand(['DEL', GLOBAL_PIN_KEY]);
        res.json({ ok: true, globalPinConfigured: false });
        return;
      }

      if (newPin.length < 4 || newPin.length > 20) {
        res.status(400).json({
          ok: false,
          error: 'La clave general debe tener entre 4 y 20 caracteres.',
        });
        return;
      }

      const hashed = hashAulaPin(newPin);
      const record: GlobalPinRecord = {
        hash: hashed.hash,
        salt: hashed.salt,
        updatedAt: new Date().toISOString(),
      };
      await redisCommand(['SET', GLOBAL_PIN_KEY, JSON.stringify(record)]);
      res.json({ ok: true, globalPinConfigured: true });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo actualizar la clave general.',
      });
    }
  });

  // cron-job.org keep-alive endpoint: wakes app server & keeps Upstash free-tier active
  app.get('/api/cron/keepalive', async (req: Request, res: Response) => {
    if (!validateCronAuth(req)) {
      res.status(401).json({ ok: false, error: 'Token de cron inválido o ausente.' });
      return;
    }

    const now = new Date().toISOString();
    const userAgent = String(req.headers['user-agent'] || 'cron');
    const source = userAgent.toLowerCase().includes('cron-job') ? 'cron-job.org' : 'http-ping';

    if (!isRedisConfigured()) {
      res.json({
        ok: true,
        awake: true,
        redisConnected: false,
        message: 'Servidor activo. Configura UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN para activar el ping a Redis.',
        timestamp: now,
      });
      return;
    }

    try {
      const pong = await redisCommand<string>(['PING']);
      const payload = { timestamp: now, source };
      // 7-day TTL keeps the key alive without accumulating stale data
      await redisCommand(['SET', KEEPALIVE_KEY, JSON.stringify(payload), 'EX', 604800]);
      res.json({
        ok: true,
        awake: true,
        redisConnected: pong === 'PONG',
        lastKeepalive: payload,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        awake: true,
        redisConnected: false,
        error: err instanceof Error ? err.message : 'No se pudo hacer ping a Upstash Redis.',
        timestamp: now,
      });
    }
  });

  // List all saved classrooms from Upstash Redis
  app.get('/api/aulas', async (_req: Request, res: Response) => {
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado en las variables de entorno del servidor.',
      });
      return;
    }
    try {
      let aulas = await readIndex();
      if (aulas.length === 0) {
        aulas = await rebuildIndexFromRedis();
      }
      aulas.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      res.json({ ok: true, aulas });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al listar aulas en Upstash Redis.',
      });
    }
  });

  // Export full sanitized classrooms by local (for Excel/CSV/JSON coordinator backup)
  app.get('/api/aulas/export/local', async (req: Request, res: Response) => {
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }
    const localFilter = getSafeString(req.query.local, 40) || 'Todas';
    try {
      let index = await readIndex();
      if (index.length === 0) {
        index = await rebuildIndexFromRedis();
      }
      const targets = index.filter((item) => matchesLocalFilter(item.sede, localFilter));
      const classrooms = [];
      for (const item of targets) {
        if (!ID_PATTERN.test(item.id)) continue;
        const raw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${item.id}`]);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as StoredAulaRecord;
          classrooms.push(sanitizeAulaForClient(parsed));
        } catch {
          // Skip malformed stored entry
        }
      }
      res.json({ ok: true, local: localFilter, classrooms });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al exportar aulas desde Upstash Redis.',
      });
    }
  });

  // Helper: compute age safely from ISO or DD/MM/YYYY birth date
  const computeAgeFromBirthDate = (rawBirth: unknown): string => {
    const str = getSafeString(rawBirth, 32).trim();
    if (!str) return '';
    let y = 0;
    let m = 0;
    let d = 0;
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dmy = str.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
    if (iso) {
      y = Number(iso[1]);
      m = Number(iso[2]);
      d = Number(iso[3]);
    } else if (dmy) {
      d = Number(dmy[1]);
      m = Number(dmy[2]);
      y = Number(dmy[3]);
    } else {
      return '';
    }
    if (!Number.isFinite(y) || y < 1995 || y > 2026 || m < 1 || m > 12 || d < 1 || d > 31) {
      return '';
    }
    const now = new Date();
    let age = now.getFullYear() - y;
    const mm = now.getMonth() + 1 - m;
    if (mm < 0 || (mm === 0 && now.getDate() < d)) age--;
    return age >= 5 && age <= 25 ? String(age) : '';
  };

  const normalizeTextKey = (value: unknown): string =>
    getSafeString(value, 120)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();

  const normalizeStudentForNomina = (raw: Record<string, unknown>): Record<string, unknown> => {
    const edadRaw = getSafeString(raw.edad, 8).replace(/[^\d]/g, '');
    const fechaNacimiento = getSafeString(raw.fechaNacimiento ?? raw.fecha_nacimiento, 32).trim();
    const edad = edadRaw || computeAgeFromBirthDate(fechaNacimiento);

    const viveConRaw = getSafeString(raw.conQuienVive ?? raw.con_quien_vive ?? raw.viveCon, 80).trim();
    const viveConMulti = Array.isArray(raw.viveConMulti)
      ? raw.viveConMulti.map((v) => getSafeString(v, 40).trim()).filter(Boolean)
      : [];
    const conQuienVive =
      viveConRaw || (viveConMulti.length > 0 ? viveConMulti.join(', ') : '');

    const comprensionLectora = getSafeString(raw.comprensionLectora, 40).trim();
    const asistencia = getSafeString(raw.asisteRegularmente, 40).trim();
    const conductaPuntaje = getSafeString(raw.conductaPuntaje, 12).trim();
    const conductaNota = getSafeString(raw.conductaNota, 8).trim().toUpperCase();
    const parsedCondScore = Number(conductaPuntaje.replace(',', '.'));
    const requiereSustentoConducta =
      conductaPuntaje !== '' && Number.isFinite(parsedCondScore) && parsedCondScore < 14;

    const criteriosParts: string[] = [];
    if (typeof raw.criterios === 'string' && raw.criterios.trim()) {
      criteriosParts.push(getSafeString(raw.criterios, 200).trim());
    } else if (Array.isArray(raw.criterios) && raw.criterios.length > 0) {
      criteriosParts.push(
        raw.criterios
          .slice(0, 4)
          .map((x) => getSafeString(x, 60).trim())
          .filter(Boolean)
          .join(' · '),
      );
    } else {
      if (comprensionLectora) criteriosParts.push(`CL: ${comprensionLectora}`);
      if (asistencia) criteriosParts.push(`Asist.: ${asistencia}`);
      if (conductaPuntaje) {
        criteriosParts.push(`Cond.: ${conductaPuntaje}/20`);
      }
    }

    const porArea: Array<{ area: string; nota: string }> = [];
    const normalizedAreasLogros: Record<string, { nota: string; descripcion: string }> = {};
    if (raw.areasLogros && typeof raw.areasLogros === 'object' && !Array.isArray(raw.areasLogros)) {
      for (const [area, entry] of Object.entries(raw.areasLogros as Record<string, unknown>)) {
        if (typeof entry === 'string') {
          const nota = entry.trim().toUpperCase();
          if (nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C') {
            porArea.push({ area, nota });
            normalizedAreasLogros[area] = { nota, descripcion: '' };
          }
          continue;
        }
        if (!entry || typeof entry !== 'object') continue;
        const entryObj = entry as Record<string, unknown>;
        const nota = getSafeString(entryObj.nota, 8).trim().toUpperCase();
        if (nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C') {
          porArea.push({ area, nota });
          normalizedAreasLogros[area] = {
            nota,
            descripcion: getSafeString(entryObj.descripcion, 800),
          };
        }
      }
    } else if (
      raw.calificativos &&
      typeof raw.calificativos === 'object' &&
      !Array.isArray(raw.calificativos)
    ) {
      for (const [area, notaRaw] of Object.entries(raw.calificativos as Record<string, unknown>)) {
        const nota = getSafeString(notaRaw, 8).trim().toUpperCase();
        if (nota === 'AD' || nota === 'A' || nota === 'B' || nota === 'C') {
          porArea.push({ area, nota });
          normalizedAreasLogros[area] = { nota, descripcion: '' };
        }
      }
    }

    const notaCounts = new Map<string, number>();
    for (const item of porArea) {
      notaCounts.set(item.nota, (notaCounts.get(item.nota) || 0) + 1);
    }
    const resumenCalifParts = ['AD', 'A', 'B', 'C']
      .filter((lvl) => (notaCounts.get(lvl) || 0) > 0)
      .map((lvl) => `${lvl}:${notaCounts.get(lvl)}`);
    const resolvedConductaNota =
      conductaNota || getSafeString(raw.conductaNivel, 8).trim().toUpperCase();
    const conductaResumen =
      resolvedConductaNota || conductaPuntaje
        ? `${resolvedConductaNota || ''}${conductaPuntaje ? ` (${conductaPuntaje}/20)` : ''}`.trim()
        : '';

    return {
      ...raw,
      name: getSafeString(raw.name ?? raw.nombresApellidos ?? raw.nombre, 200).trim(),
      dni: getSafeString(raw.dni, 24).trim(),
      edad,
      ...(fechaNacimiento ? { fechaNacimiento } : {}),
      conQuienVive,
      conductaNota: resolvedConductaNota,
      areasLogros: normalizedAreasLogros,
      criterios: {
        resumen: criteriosParts.join(' · '),
        comprensionLectora,
        asistencia,
        conductaPuntaje,
        requiereSustentoConducta,
      },
      calificativos: {
        resumen:
          resumenCalifParts.length > 0
            ? resumenCalifParts.join(' ')
            : conductaResumen || '',
        areasCount: porArea.length,
        conducta: conductaResumen,
        porArea,
      },
    };
  };

  const normalizeGradoKey = (value: unknown): string => {
    const t = normalizeTextKey(value);
    if (!t) return '';
    if (/\b1\b|^1/.test(t) || t.includes('primero') || t.includes('primer')) return '1';
    if (/\b2\b|^2/.test(t) || t.includes('segundo')) return '2';
    if (/\b3\b|^3/.test(t) || t.includes('tercero') || t.includes('tercer')) return '3';
    if (/\b4\b|^4/.test(t) || t.includes('cuarto')) return '4';
    if (/\b5\b|^5/.test(t) || t.includes('quinto')) return '5';
    return t;
  };

  const normalizeSedeKey = (value: unknown): string => {
    const t = normalizeTextKey(value);
    if (!t) return '';
    if (t.includes('recoleta')) return 'recoleta';
    if (t.includes('chontapaccha') && t.includes('tarde')) return 'chontapaccha-tarde';
    if (t.includes('chontapaccha')) return 'chontapaccha-manana';
    return t;
  };

  const normalizeTurnoKey = (sedeVal: unknown, turnoVal?: unknown): string => {
    const t = normalizeTextKey(turnoVal);
    if (t.includes('tarde')) return 'tarde';
    if (t.includes('manana')) return 'manana';
    const s = normalizeTextKey(sedeVal);
    if (s.includes('tarde')) return 'tarde';
    return 'manana';
  };

  // Real roster read endpoint for Step 2 (Estudiantes) — never returns static fake students
  app.get('/api/aulas/nomina', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado en el servidor.',
      });
      return;
    }

    const reqId = getSafeString(req.query.id, 80).trim();
    const reqSede = getSafeString(req.query.sede, 80).trim();
    const reqAnio = getSafeString(req.query.anio, 12).trim();
    const reqGrado = getSafeString(req.query.grado, 60).trim();
    const reqSeccion = getSafeString(req.query.seccion, 20).trim();
    const reqTurno = getSafeString(req.query.turno, 20).trim();

    try {
      let matchedRaw: string | null = null;
      let matchedId: string | null = null;
      const hasMetaFilter = Boolean(reqSede || reqGrado || reqSeccion);

      if (hasMetaFilter) {
        let index = await readIndex();
        if (index.length === 0) {
          index = await rebuildIndexFromRedis();
        }
        const nSede = normalizeSedeKey(reqSede);
        const nAnio = normalizeTextKey(reqAnio);
        const nGrado = normalizeGradoKey(reqGrado);
        const nSeccion = normalizeTextKey(reqSeccion).replace(/[^a-z0-9]/g, '');
        const nTurno = reqTurno ? normalizeTurnoKey(reqSede, reqTurno) : '';

        const foundEntry = index.find((item) => {
          if (!ID_PATTERN.test(item.id)) return false;
          if (nSede && normalizeSedeKey(item.sede) !== nSede) return false;
          if (nAnio && normalizeTextKey(item.anio) !== nAnio) return false;
          if (nGrado && normalizeGradoKey(item.grado) !== nGrado) return false;
          if (
            nSeccion &&
            normalizeTextKey(item.seccion).replace(/[^a-z0-9]/g, '') !== nSeccion
          ) {
            return false;
          }
          if (
            nTurno &&
            normalizeTurnoKey(item.sede, (item as unknown as Record<string, unknown>).turno) !==
              nTurno
          ) {
            return false;
          }
          return true;
        });

        if (foundEntry) {
          matchedRaw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${foundEntry.id}`]);
          if (matchedRaw) matchedId = foundEntry.id;
        }
      }

      if (!matchedRaw && !hasMetaFilter && reqId && ID_PATTERN.test(reqId)) {
        matchedRaw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${reqId}`]);
        if (matchedRaw) matchedId = reqId;
      }

      if (!matchedRaw) {
        res.json({
          ok: true,
          found: false,
          source: 'redis',
          emptyReason: 'NO_CLASSROOM_IN_REDIS',
          query: {
            id: reqId || null,
            sede: reqSede || null,
            anio: reqAnio || null,
            grado: reqGrado || null,
            seccion: reqSeccion || null,
            turno: reqTurno || null,
          },
          aula: null,
          students: [],
          studentCount: 0,
        });
        return;
      }

      const parsed = JSON.parse(matchedRaw) as StoredAulaRecord & Record<string, unknown>;
      const sanitized = sanitizeAulaForClient(parsed) as Record<string, unknown>;
      const rawStudents = Array.isArray(sanitized.students)
        ? (sanitized.students as Array<Record<string, unknown>>)
        : [];
      const students = rawStudents.map(normalizeStudentForNomina);
      const rawConfig =
        sanitized.config && typeof sanitized.config === 'object'
          ? (sanitized.config as Record<string, unknown>)
          : {};
      const resolvedGradoNum = normalizeGradoKey(
        rawConfig.grado ?? parsed.grado ?? reqGrado,
      );
      const gradoLabelMap: Record<string, string> = {
        '1': '1.° de Secundaria',
        '2': '2.° de Secundaria',
        '3': '3.° de Secundaria',
        '4': '4.° de Secundaria',
        '5': '5.° de Secundaria',
      };
      const ensuredConfig = {
        sede: getSafeString(rawConfig.sede ?? parsed.sede ?? reqSede, 80) || 'Sede La Recoleta',
        nivel: 'Secundaria',
        anio: getSafeString(rawConfig.anio ?? parsed.anio ?? reqAnio, 12) || '2026',
        grado:
          gradoLabelMap[resolvedGradoNum] ||
          getSafeString(rawConfig.grado ?? parsed.grado ?? reqGrado, 60) ||
          '1.° de Secundaria',
        seccion: getSafeString(rawConfig.seccion ?? parsed.seccion ?? reqSeccion, 20) || 'A',
        tutor: getSafeString(rawConfig.tutor, 120),
        areasSeleccionadas:
          Array.isArray(rawConfig.areasSeleccionadas) && rawConfig.areasSeleccionadas.length > 0
            ? rawConfig.areasSeleccionadas
            : [
                'Comunicación',
                'Matemática',
                'Personal Social',
                'Ciencia y Tecnología',
                'Inglés como lengua extranjera',
                'Arte y Cultura',
                'Educación Física',
                'Otras',
              ],
      };

      res.json({
        ok: true,
        found: true,
        source: 'redis',
        matchedId,
        aula: {
          ...sanitized,
          config: ensuredConfig,
          students,
        },
        students,
        studentCount: students.length,
        updatedAt: parsed.updatedAt || null,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al consultar la nómina en Upstash Redis.',
      });
    }
  });

  // Load a specific classroom from Upstash Redis
  app.get('/api/aulas/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ ok: false, error: 'Identificador de aula inválido.' });
      return;
    }
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado.',
      });
      return;
    }
    try {
      const raw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${id}`]);
      if (!raw) {
        res.status(404).json({ ok: false, error: 'Aula no encontrada en Upstash Redis.' });
        return;
      }
      const aula = JSON.parse(raw) as StoredAulaRecord;
      res.json({ ok: true, aula: sanitizeAulaForClient(aula) });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al leer el aula desde Upstash Redis.',
      });
    }
  });

  // Save/update a classroom in Upstash Redis (with optimistic concurrency + optional edit PIN)
  // Read-only non-sensitive behavior policy (escala_confirmada parameterized via env)
  app.get('/api/comportamiento/config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      policy: BEHAVIOR_POLICY,
    });
  });

  app.put('/api/aulas/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ ok: false, error: 'Identificador de aula inválido.' });
      return;
    }
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object' || !body.config || !Array.isArray(body.students)) {
      res.status(400).json({ ok: false, error: 'Estructura de aula inválida.' });
      return;
    }

    if (body.students.length > 250) {
      res.status(400).json({ ok: false, error: 'El máximo permitido por aula es 250 estudiantes.' });
      return;
    }

    const cfg = body.config as Record<string, unknown>;
    const headerPin = getSafeString(req.headers['x-aula-pin'], 32).trim();
    const editPin = headerPin || getSafeString(body.editPin, 32).trim();
    const newEditPin = getSafeString(body.newEditPin, 32).trim();
    const clearEditPin = body.clearEditPin === true;
    const forceOverwrite = body.forceOverwrite === true;
    const baseRevision =
      typeof body.baseRevision === 'number' && Number.isFinite(body.baseRevision)
        ? body.baseRevision
        : undefined;
    const editorName =
      getSafeString(body.editorName, 120).trim() ||
      getSafeString(cfg.tutor, 120).trim() ||
      'Docente sin especificar';

    try {
      const existingRaw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${id}`]);
      let existing: StoredAulaRecord | null = null;
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw) as StoredAulaRecord;
        } catch {
          existing = null;
        }
      }

      // Enforce role auth when configured, otherwise fallback to legacy per-aula / global PIN
      const [globalPin, roleStore] = await Promise.all([readGlobalPin(), readRolePins()]);
      const session = verifySessionToken(req);
      const rolesActive = isRoleAuthConfigured(roleStore);
      const effectivePin = getEffectivePin(existing, globalPin);

      if (rolesActive) {
        const isAllowedAdmin = session?.role === 'ROL_ADMIN';
        const hasValidLegacyPin =
          effectivePin && verifyAulaPin(editPin, effectivePin.hash, effectivePin.salt);
        if (!isAllowedAdmin && !hasValidLegacyPin) {
          res.status(403).json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error:
              session
                ? 'Tu rol no puede reemplazar el aula completa. Usa el botón de guardar de tu bloque correspondiente.'
                : 'Inicia sesión con tu rol (Admin / PIP, Tutor, Auxiliar o Docente de área) para guardar cambios.',
          });
          return;
        }
      } else if (effectivePin) {
        if (!verifyAulaPin(editPin, effectivePin.hash, effectivePin.salt)) {
          res.status(403).json({
            ok: false,
            code: 'EDIT_PIN_REQUIRED',
            error:
              effectivePin.scope === 'global'
                ? 'El sistema está protegido con clave general. Ingresa la clave para guardar cambios.'
                : 'Esta aula está protegida con clave de edición. Ingresa la clave del tutor para guardar cambios.',
          });
          return;
        }
      }

      // Optimistic concurrency check to prevent silent overwrites by another tutor
      const currentRevision = existing?.revision || 0;
      if (
        existing &&
        !forceOverwrite &&
        baseRevision !== undefined &&
        currentRevision > baseRevision
      ) {
        res.status(409).json({
          ok: false,
          code: 'VERSION_CONFLICT',
          error: `Esta aula fue actualizada por ${existing.lastEditedBy || 'otro tutor'} (revisión #${currentRevision}).`,
          conflict: {
            currentRevision,
            lastEditedBy: existing.lastEditedBy || 'Otro tutor',
            updatedAt: existing.updatedAt,
          },
        });
        return;
      }

      // Preserve, update, or clear edit PIN hash
      let editPinHash = existing?.editPinHash;
      let editPinSalt = existing?.editPinSalt;
      if (clearEditPin) {
        editPinHash = undefined;
        editPinSalt = undefined;
      } else if (newEditPin) {
        if (newEditPin.length < 4 || newEditPin.length > 20) {
          res.status(400).json({
            ok: false,
            error: 'La clave de edición debe tener entre 4 y 20 caracteres.',
          });
          return;
        }
        const hashed = hashAulaPin(newEditPin);
        editPinHash = hashed.hash;
        editPinSalt = hashed.salt;
      }

      const conductaCheck = validateStudentsConductaLock(
        body.students as Array<Record<string, unknown>>,
        CONFIGURED_BEHAVIOR_SCALE,
      );
      if (!conductaCheck.ok) {
        res.status(400).json({
          ok: false,
          code: 'BEHAVIOR_DESCRIPTION_REQUIRED',
          error: conductaCheck.errorMessage,
          threshold: conductaCheck.threshold,
          escalaConfirmada: conductaCheck.escalaConfirmada,
          violations: conductaCheck.violations,
        });
        return;
      }

      const updatedAt = new Date().toISOString();
      const nextRevision = currentRevision + 1;
      const meta: ClassroomMetaStored = {
        revision: nextRevision,
        updatedAt,
        updatedByRole: session?.role || existing?.meta?.updatedByRole || 'ROL_ADMIN',
        updatedByName: session?.displayName || editorName,
        tutorValidado: Boolean(existing?.meta?.tutorValidado),
        tutorValidadoPor: existing?.meta?.tutorValidadoPor || '',
        tutorValidadoAt: existing?.meta?.tutorValidadoAt || '',
        bloqueosPorRol: existing?.meta?.bloqueosPorRol || {},
      };
      const record: StoredAulaRecord = {
        id,
        config: cfg,
        students: body.students as Array<Record<string, unknown>>,
        updatedAt,
        revision: nextRevision,
        lastEditedBy: session?.displayName || editorName,
        meta,
        ...(editPinHash && editPinSalt ? { editPinHash, editPinSalt } : {}),
      };

      const summary: StoredSummary = {
        id,
        sede: getSafeString(cfg.sede, 80) || 'Sede La Recoleta',
        nivel: 'Secundaria',
        grado: getSafeString(cfg.grado, 60) || '1.° de Secundaria',
        seccion: getSafeString(cfg.seccion, 20) || 'A',
        anio: getSafeString(cfg.anio, 12) || '2026',
        tutor: getSafeString(cfg.tutor, 120),
        studentCount: body.students.length,
        updatedAt,
        revision: nextRevision,
        lastEditedBy: session?.displayName || editorName,
        hasEditPin: Boolean(editPinHash && editPinSalt),
        tutorValidado: Boolean(meta.tutorValidado),
        updatedByRole: meta.updatedByRole,
        bloqueosPorRol: meta.bloqueosPorRol,
      };

      await redisCommand(['SET', `${AULA_PREFIX}${id}`, JSON.stringify(record)]);
      const index = await readIndex();
      const filtered = index.filter((item) => item.id !== id);
      filtered.unshift(summary);
      await writeIndex(filtered.slice(0, 120));
      res.json({
        ok: true,
        id,
        updatedAt,
        revision: nextRevision,
        lastEditedBy: record.lastEditedBy,
        hasEditPin: Boolean(editPinHash && editPinSalt),
        meta,
        summary,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al guardar en Upstash Redis.',
      });
    }
  });

  // Partial block merge save (allows Tutor, Auxiliar, Docente de área and Admin to collaborate safely)
  app.patch('/api/aulas/:id/bloque', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ ok: false, error: 'Identificador de aula inválido.' });
      return;
    }
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const action = getSafeString(body.action, 24).trim(); // 'SAVE' | 'VALIDAR' | 'LOCKS'
    const block = getSafeString(body.block, 24).trim() as BlockKey;
    const requestedArea = getSafeString(body.areaKey, 80).trim();
    const baseRevision =
      typeof body.baseRevision === 'number' && Number.isFinite(body.baseRevision)
        ? body.baseRevision
        : undefined;
    const forceOverwrite = body.forceOverwrite === true;

    try {
      const [existingRaw, roleStore, globalPin] = await Promise.all([
        redisCommand<string | null>(['GET', `${AULA_PREFIX}${id}`]),
        readRolePins(),
        readGlobalPin(),
      ]);

      const session = verifySessionToken(req);
      const rolesActive = isRoleAuthConfigured(roleStore);
      const headerPin = getSafeString(req.headers['x-aula-pin'], 32).trim();

      let existing: StoredAulaRecord | null = null;
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw) as StoredAulaRecord;
        } catch {
          existing = null;
        }
      }

      if (!existing) {
        // Allow creating the aula if Admin (or open mode) submits block I with config + students
        if (
          action === 'SAVE' &&
          block === 'I' &&
          body.config &&
          Array.isArray(body.students)
        ) {
          if (rolesActive && session?.role !== 'ROL_ADMIN') {
            res.status(403).json({
              ok: false,
              code: 'ROLE_FORBIDDEN',
              error: 'Solo Admin / PIP puede crear el aula e importar la nómina inicial.',
            });
            return;
          }
          existing = {
            id,
            config: body.config as Record<string, unknown>,
            students: body.students as Array<Record<string, unknown>>,
            updatedAt: new Date().toISOString(),
            revision: 0,
            lastEditedBy: session?.displayName || 'Admin / PIP',
            meta: {
              revision: 0,
              updatedAt: new Date().toISOString(),
              bloqueosPorRol: {},
              tutorValidado: false,
            },
          };
        } else {
          res.status(404).json({
            ok: false,
            error: 'Primero guarda el aula base en la nube antes de guardar un bloque parcial.',
          });
          return;
        }
      }

      // Enforce legacy PIN when role auth is not configured
      if (!rolesActive) {
        const effectivePin = getEffectivePin(existing, globalPin);
        if (effectivePin && !verifyAulaPin(headerPin, effectivePin.hash, effectivePin.salt)) {
          res.status(403).json({
            ok: false,
            code: 'EDIT_PIN_REQUIRED',
            error: 'Ingresa la clave de edición vigente para guardar este bloque.',
          });
          return;
        }
      }

      const currentMeta: ClassroomMetaStored = existing.meta || {
        revision: existing.revision || 1,
        updatedAt: existing.updatedAt,
        bloqueosPorRol: {},
        tutorValidado: false,
      };
      const actorName =
        session?.displayName ||
        getSafeString(body.editorName, 120).trim() ||
        getSafeString(existing.config?.tutor, 120).trim() ||
        'Docente';
      const actorRole: UserRole = session?.role || 'ROL_ADMIN';

      // --- Action: Tutor final validation / reopen ---
      if (action === 'VALIDAR') {
        if (rolesActive && (!session || (session.role !== 'ROL_TUTOR' && session.role !== 'ROL_ADMIN'))) {
          res.status(403).json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Solo Tutor(a) o Admin / PIP puede validar o reabrir el aula.',
          });
          return;
        }
        const validated = body.tutorValidado === true;
        const now = new Date().toISOString();
        const nextRevision = (existing.revision || 0) + 1;
        const nextMeta: ClassroomMetaStored = {
          ...currentMeta,
          revision: nextRevision,
          updatedAt: now,
          updatedByRole: actorRole,
          updatedByName: actorName,
          tutorValidado: validated,
          tutorValidadoPor: validated ? actorName : '',
          tutorValidadoAt: validated ? now : '',
        };
        const updatedRecord: StoredAulaRecord = {
          ...existing,
          revision: nextRevision,
          updatedAt: now,
          lastEditedBy: actorName,
          meta: nextMeta,
        };
        await redisCommand(['SET', `${AULA_PREFIX}${id}`, JSON.stringify(updatedRecord)]);
        const summary = buildSummaryFromRecord(updatedRecord);
        const index = await readIndex();
        await writeIndex([summary, ...index.filter((x) => x.id !== id)].slice(0, 120));
        res.json({ ok: true, aula: sanitizeAulaForClient(updatedRecord), summary });
        return;
      }

      // --- Action: Toggle block locks ---
      if (action === 'LOCKS') {
        if (rolesActive && (!session || (session.role !== 'ROL_TUTOR' && session.role !== 'ROL_ADMIN'))) {
          res.status(403).json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Solo Admin / PIP o Tutor(a) puede bloquear o desbloquear bloques.',
          });
          return;
        }
        const nextLocks: Partial<Record<BlockKey, boolean>> = {
          ...(currentMeta.bloqueosPorRol || {}),
        };
        if (body.bloqueosPorRol && typeof body.bloqueosPorRol === 'object') {
          const incoming = body.bloqueosPorRol as Record<string, unknown>;
          for (const key of VALID_BLOCKS) {
            if (typeof incoming[key] === 'boolean') {
              nextLocks[key] = incoming[key] as boolean;
            }
          }
        }
        const now = new Date().toISOString();
        const nextRevision = (existing.revision || 0) + 1;
        const nextMeta: ClassroomMetaStored = {
          ...currentMeta,
          revision: nextRevision,
          updatedAt: now,
          updatedByRole: actorRole,
          updatedByName: actorName,
          bloqueosPorRol: nextLocks,
        };
        const updatedRecord: StoredAulaRecord = {
          ...existing,
          revision: nextRevision,
          updatedAt: now,
          lastEditedBy: actorName,
          meta: nextMeta,
        };
        await redisCommand(['SET', `${AULA_PREFIX}${id}`, JSON.stringify(updatedRecord)]);
        const summary = buildSummaryFromRecord(updatedRecord);
        const index = await readIndex();
        await writeIndex([summary, ...index.filter((x) => x.id !== id)].slice(0, 120));
        res.json({ ok: true, aula: sanitizeAulaForClient(updatedRecord), summary });
        return;
      }

      // --- Action: Partial block data merge ---
      if (!VALID_BLOCKS.has(block)) {
        res.status(400).json({ ok: false, error: 'Bloque inválido.' });
        return;
      }

      // Enforce role permission for this block
      if (rolesActive) {
        if (!session) {
          res.status(403).json({
            ok: false,
            code: 'AUTH_REQUIRED',
            error: 'Inicia sesión con tu rol y clave antes de guardar este bloque.',
          });
          return;
        }
        const allowed =
          session.role === 'ROL_ADMIN' ||
          (session.role === 'ROL_TUTOR' && block === 'II_III') ||
          (session.role === 'ROL_AUXILIAR' && block === 'V_VI') ||
          (session.role === 'ROL_AREA' && block === 'IV_VII_VIII');
        if (!allowed) {
          res.status(403).json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: `Tu rol (${session.role}) no tiene permiso para editar el bloque ${block}.`,
          });
          return;
        }
      }

      if (currentMeta.tutorValidado && actorRole !== 'ROL_ADMIN') {
        res.status(423).json({
          ok: false,
          code: 'CLASSROOM_FINALIZED',
          error: 'Esta aula ya fue validada y cerrada por Tutoría. Solicita reabrirla para editar.',
        });
        return;
      }

      if (currentMeta.bloqueosPorRol?.[block] && actorRole !== 'ROL_ADMIN') {
        res.status(423).json({
          ok: false,
          code: 'BLOCK_LOCKED',
          error: `El bloque ${block} está bloqueado temporalmente.`,
        });
        return;
      }

      // Area scoping check for ROL_AREA
      const effectiveAreaScope =
        rolesActive && session?.role === 'ROL_AREA' && session.areaKey && session.areaKey !== 'ALL'
          ? session.areaKey
          : requestedArea || 'ALL';

      // Optimistic conflict warning only when another user modified the same block revision unexpectedly
      // (Note: partial block merges preserve other roles' blocks automatically!)
      const currentRevision = existing.revision || 0;
      if (
        !forceOverwrite &&
        block === 'I' &&
        baseRevision !== undefined &&
        currentRevision > baseRevision
      ) {
        res.status(409).json({
          ok: false,
          code: 'VERSION_CONFLICT',
          error: `El aula fue actualizada por ${existing.lastEditedBy || 'otro usuario'} (Rev. #${currentRevision}).`,
          conflict: {
            currentRevision,
            lastEditedBy: existing.lastEditedBy || 'Otro usuario',
            updatedAt: existing.updatedAt,
          },
        });
        return;
      }

      const incomingStudents = Array.isArray(body.students)
        ? (body.students as Array<Record<string, unknown>>)
        : [];
      const incomingById = new Map<string, Record<string, unknown>>();
      for (const s of incomingStudents) {
        if (s && typeof s.id === 'string') {
          incomingById.set(s.id, s);
        }
      }

      let mergedConfig = existing.config;
      let mergedStudents = existing.students;

      if (block === 'I') {
        if (body.config && typeof body.config === 'object') {
          mergedConfig = body.config as Record<string, unknown>;
        }
        if (incomingStudents.length > 0 && body.replaceRoster === true) {
          if (incomingStudents.length > 250) {
            res.status(400).json({ ok: false, error: 'Máximo 250 estudiantes por aula.' });
            return;
          }
          mergedStudents = incomingStudents;
        } else {
          mergedStudents = existing.students.map((st) => {
            const idKey = String(st.id || '');
            const patch = incomingById.get(idKey);
            if (!patch) return st;
            const next = { ...st };
            for (const f of SECTION_I_STUDENT_FIELDS) {
              if (patch[f] !== undefined) next[f] = patch[f];
            }
            return next;
          });
        }
      } else if (block === 'II_III') {
        mergedStudents = existing.students.map((st) => {
          const patch = incomingById.get(String(st.id || ''));
          if (!patch) return st;
          const next = { ...st };
          for (const f of SECTION_II_III_FIELDS) {
            if (patch[f] !== undefined) next[f] = patch[f];
          }
          next.personalizado = true;
          return next;
        });
      } else if (block === 'V_VI') {
        mergedStudents = existing.students.map((st) => {
          const patch = incomingById.get(String(st.id || ''));
          if (!patch) return st;
          const next = { ...st };
          for (const f of SECTION_V_VI_FIELDS) {
            if (patch[f] !== undefined) next[f] = patch[f];
          }
          next.personalizado = true;
          return next;
        });

        const conductaCheck = validateStudentsConductaLock(
          mergedStudents,
          CONFIGURED_BEHAVIOR_SCALE,
        );
        if (!conductaCheck.ok) {
          res.status(400).json({
            ok: false,
            code: 'BEHAVIOR_DESCRIPTION_REQUIRED',
            error: conductaCheck.errorMessage,
            threshold: conductaCheck.threshold,
            escalaConfirmada: conductaCheck.escalaConfirmada,
            violations: conductaCheck.violations,
          });
          return;
        }
      } else if (block === 'IV_VII_VIII') {
        const onlyAreas = body.onlyAreas === true;
        mergedStudents = existing.students.map((st) => {
          const patch = incomingById.get(String(st.id || ''));
          if (!patch) return st;
          const next = { ...st };
          const existingAreas =
            st.areasLogros && typeof st.areasLogros === 'object'
              ? { ...(st.areasLogros as Record<string, unknown>) }
              : {};
          const patchAreas =
            patch.areasLogros && typeof patch.areasLogros === 'object'
              ? (patch.areasLogros as Record<string, unknown>)
              : {};

          const VALID_NOTAS = new Set(['AD', 'A', 'B', 'C']);
          const sanitizeAreaEntry = (raw: unknown): { nota: string; descripcion: string } | null => {
            if (!raw || typeof raw !== 'object') return null;
            const obj = raw as Record<string, unknown>;
            const nota = getSafeString(obj.nota, 4).trim().toUpperCase();
            if (nota && !VALID_NOTAS.has(nota)) return null;
            const descripcion = getSafeString(obj.descripcion, 2000);
            return { nota, descripcion };
          };

          if (effectiveAreaScope === 'ALL') {
            for (const [k, v] of Object.entries(patchAreas)) {
              const clean = sanitizeAreaEntry(v);
              if (clean) existingAreas[k] = clean;
            }
          } else if (patchAreas[effectiveAreaScope] !== undefined) {
            const clean = sanitizeAreaEntry(patchAreas[effectiveAreaScope]);
            if (clean) existingAreas[effectiveAreaScope] = clean;
          }
          next.areasLogros = existingAreas;

          if (onlyAreas) {
            const rawDniDigits = getSafeString(patch.dni, 24).replace(/\D/g, '');
            const incomingDni = rawDniDigits.length === 8 ? rawDniDigits : '';
            if (!getSafeString(next.dni, 24).trim() && incomingDni) {
              next.dni = incomingDni;
            }
            const incomingCodigo = getSafeString(patch.codigoEstudiante, 24).trim();
            if (!getSafeString(next.codigoEstudiante, 24).trim() && incomingCodigo) {
              next.codigoEstudiante = incomingCodigo;
            }
          } else {
            if (
              patch.comprensionLectora !== undefined &&
              (effectiveAreaScope === 'ALL' || effectiveAreaScope === 'Comunicación')
            ) {
              next.comprensionLectora = patch.comprensionLectora;
            }
            if (patch.barreraEducativa !== undefined) next.barreraEducativa = patch.barreraEducativa;
            if (patch.apoyoRequerido !== undefined) next.apoyoRequerido = patch.apoyoRequerido;
            if (patch.recomendaciones !== undefined) next.recomendaciones = patch.recomendaciones;
          }
          next.personalizado = true;
          return next;
        });
      }

      const now = new Date().toISOString();
      const nextRevision = currentRevision + 1;
      const nextMeta: ClassroomMetaStored = {
        ...currentMeta,
        revision: nextRevision,
        updatedAt: now,
        updatedByRole: actorRole,
        updatedByName: actorName,
      };
      const updatedRecord: StoredAulaRecord = {
        ...existing,
        config: mergedConfig,
        students: mergedStudents,
        updatedAt: now,
        revision: nextRevision,
        lastEditedBy: actorName,
        meta: nextMeta,
      };

      const summary = buildSummaryFromRecord(updatedRecord);
      await redisCommand(['SET', `${AULA_PREFIX}${id}`, JSON.stringify(updatedRecord)]);

      // Store partial block snapshot under canonical key structure (best-effort audit trail)
      try {
        const suffix =
          block === 'IV_VII_VIII' && effectiveAreaScope !== 'ALL'
            ? `bloque:area:${effectiveAreaScope.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
            : `bloque:${block}`;
        const snapshotKey = buildCanonicalBlockKey(mergedConfig, id, suffix);
        await redisCommand([
          'SET',
          snapshotKey,
          JSON.stringify({
            updatedAt: now,
            revision: nextRevision,
            updatedByRole: actorRole,
            updatedByName: actorName,
            areaScope: block === 'IV_VII_VIII' ? effectiveAreaScope : undefined,
            studentCount: incomingStudents.length,
          }),
          'EX',
          60 * 60 * 24 * 60,
        ]);
      } catch {
        // Non-blocking audit snapshot
      }

      const index = await readIndex();
      await writeIndex([summary, ...index.filter((item) => item.id !== id)].slice(0, 120));

      res.json({
        ok: true,
        block,
        areaScope: effectiveAreaScope,
        aula: sanitizeAulaForClient(updatedRecord),
        summary,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al fusionar el bloque en Upstash Redis.',
      });
    }
  });

  // Admin-only batch SIAGIE merge: saves backup snapshot first, updates ONLY Block IV areasLogros
  // and backfills empty Block I dni / codigoEstudiante without touching II-III, V-VI, VII, or VIII.
  app.post('/api/siagie/merge', async (req: Request, res: Response) => {
    try {
      if (!isRedisConfigured()) {
        res.status(503).json({
          ok: false,
          error: 'Upstash Redis no está configurado en el servidor.',
        });
        return;
      }

      const roleStore = await readRolePins();
      let actorName = 'Admin / PIP';
      if (isRoleAuthConfigured(roleStore)) {
        const session = verifySessionToken(req);
        if (!session) {
          res.status(401).json({
            ok: false,
            error: 'Sesión requerida. Inicia sesión como Admin / PIP.',
          });
          return;
        }
        if (session.role !== 'ROL_ADMIN') {
          res.status(403).json({
            ok: false,
            error: 'Solo Admin / PIP puede ejecutar una fusión masiva SIAGIE.',
          });
          return;
        }
        actorName = getSafeString(session.displayName, 80) || 'Admin / PIP';
      }

      const body = (req.body && typeof req.body === 'object'
        ? req.body
        : {}) as Record<string, unknown>;
      const dryRun = body.dryRun !== false;
      const classrooms = body.classrooms;

      if (!Array.isArray(classrooms) || classrooms.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Se requiere una lista no vacía de aulas en "classrooms".',
        });
        return;
      }
      if (classrooms.length > 100) {
        res.status(400).json({
          ok: false,
          error: 'El lote excede el límite máximo de 100 aulas por solicitud.',
        });
        return;
      }

      const VALID_NOTAS = new Set(['AD', 'A', 'B', 'C']);
      const normKey = (v: unknown): string =>
        getSafeString(v, 48).replace(/\s+/g, '').replace(/^0+/, '').toUpperCase();
      const normName = (v: unknown): string =>
        getSafeString(v, 180)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^A-Z0-9\s]/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toUpperCase();

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const indexUpdates: ReturnType<typeof buildSummaryFromRecord>[] = [];
      const results: Array<{
        id: string;
        status: 'updated' | 'dry_run' | 'missing' | 'invalid';
        matchedStudents: number;
        updatedStudents: number;
        updatedAreas: number;
        backfilledIds: number;
        rejectedNotas: number;
        backupKey?: string;
        error?: string;
      }> = [];

      for (const rawClassroom of classrooms) {
        if (!rawClassroom || typeof rawClassroom !== 'object') {
          results.push({
            id: '',
            status: 'invalid',
            matchedStudents: 0,
            updatedStudents: 0,
            updatedAreas: 0,
            backfilledIds: 0,
            rejectedNotas: 0,
            error: 'Entrada de aula inválida.',
          });
          continue;
        }
        const entry = rawClassroom as Record<string, unknown>;
        const id = getSafeString(entry.id, 120).trim();
        if (!ID_PATTERN.test(id)) {
          results.push({
            id,
            status: 'invalid',
            matchedStudents: 0,
            updatedStudents: 0,
            updatedAreas: 0,
            backfilledIds: 0,
            rejectedNotas: 0,
            error: 'ID de aula con formato inválido.',
          });
          continue;
        }
        const incomingStudents = entry.students;
        if (!Array.isArray(incomingStudents) || incomingStudents.length > 200) {
          results.push({
            id,
            status: 'invalid',
            matchedStudents: 0,
            updatedStudents: 0,
            updatedAreas: 0,
            backfilledIds: 0,
            rejectedNotas: 0,
            error: 'Lista de estudiantes inválida (máx. 200 por aula).',
          });
          continue;
        }

        const key = `${AULA_PREFIX}${id}`;
        const rawStored = await redisCommand(['GET', key]);
        if (typeof rawStored !== 'string') {
          results.push({
            id,
            status: 'missing',
            matchedStudents: 0,
            updatedStudents: 0,
            updatedAreas: 0,
            backfilledIds: 0,
            rejectedNotas: 0,
          });
          continue;
        }

        const record = JSON.parse(rawStored) as StoredAulaRecord;
        const storedStudents = Array.isArray(record.students)
          ? (record.students as Array<Record<string, unknown>>)
          : [];

        const byId = new Map<string, number>();
        const byDni = new Map<string, number>();
        const byCodigo = new Map<string, number>();
        const byName = new Map<string, number>();

        storedStudents.forEach((s, idx) => {
          const sid = getSafeString(s.id, 80).trim();
          if (sid) byId.set(sid, idx);
          const sdni = normKey(s.dni);
          if (sdni) byDni.set(sdni, idx);
          const scod = normKey(s.codigoEstudiante);
          if (scod) byCodigo.set(scod, idx);
          const sname = normName(s.name || s.nombreCompleto || s.nombres);
          if (sname) byName.set(sname, idx);
        });

        let matchedStudents = 0;
        let updatedStudents = 0;
        let updatedAreas = 0;
        let backfilledIds = 0;
        let rejectedNotas = 0;

        const nextStudents: Array<Record<string, unknown>> = storedStudents.map((s) => ({
          ...s,
          areasLogros:
            s.areasLogros && typeof s.areasLogros === 'object'
              ? { ...(s.areasLogros as Record<string, unknown>) }
              : {},
        }));

        for (const rawStu of incomingStudents) {
          if (!rawStu || typeof rawStu !== 'object') continue;
          const patch = rawStu as Record<string, unknown>;
          const pId = getSafeString(patch.id, 80).trim();
          const pDniDigits = getSafeString(patch.dni, 24).replace(/\D/g, '');
          const pDniNorm = normKey(pDniDigits);
          const pCodRaw = getSafeString(patch.codigoEstudiante, 24).trim();
          const pCodNorm = normKey(pCodRaw);
          const pNameNorm = normName(patch.name || patch.nombreCompleto || patch.nombres);

          let idx = pId && byId.has(pId) ? byId.get(pId)! : -1;
          if (idx < 0 && pDniNorm && byDni.has(pDniNorm)) idx = byDni.get(pDniNorm)!;
          if (idx < 0 && pCodNorm && byCodigo.has(pCodNorm)) idx = byCodigo.get(pCodNorm)!;
          if (idx < 0 && pNameNorm && byName.has(pNameNorm)) idx = byName.get(pNameNorm)!;
          if (idx < 0) continue;

          matchedStudents++;
          const target = nextStudents[idx];
          let studentChanged = false;

          // Backfill Block I DNI and codigoEstudiante ONLY when currently empty
          if (
            !getSafeString(target.dni, 24).trim() &&
            pDniDigits.length === 8
          ) {
            target.dni = pDniDigits;
            backfilledIds++;
            studentChanged = true;
          }
          if (!getSafeString(target.codigoEstudiante, 24).trim() && pCodRaw) {
            target.codigoEstudiante = pCodRaw;
            backfilledIds++;
            studentChanged = true;
          }

          // Merge ONLY Block IV areasLogros (never touching II-III, V-VI, VII, or VIII)
          const patchAreas =
            patch.areasLogros && typeof patch.areasLogros === 'object'
              ? (patch.areasLogros as Record<string, unknown>)
              : {};
          const targetAreas = target.areasLogros as Record<
            string,
            { nota?: string; descripcion?: string }
          >;

          for (const [areaName, rawAreaVal] of Object.entries(patchAreas)) {
            const safeArea = getSafeString(areaName, 120).trim();
            if (!safeArea || !rawAreaVal || typeof rawAreaVal !== 'object') continue;
            const areaObj = rawAreaVal as Record<string, unknown>;
            const nota = getSafeString(areaObj.nota, 4).trim().toUpperCase();
            if (nota && !VALID_NOTAS.has(nota)) {
              rejectedNotas++;
              continue;
            }
            const existing =
              targetAreas[safeArea] && typeof targetAreas[safeArea] === 'object'
                ? targetAreas[safeArea]
                : { nota: '', descripcion: '' };
            const incomingDesc = getSafeString(areaObj.descripcion, 2000).trim();
            const nextNota = nota || getSafeString(existing.nota, 4).trim().toUpperCase();
            const nextDesc =
              getSafeString(existing.descripcion, 2000).trim() || incomingDesc;

            if (nextNota !== (existing.nota || '') || nextDesc !== (existing.descripcion || '')) {
              targetAreas[safeArea] = { nota: nextNota, descripcion: nextDesc };
              updatedAreas++;
              studentChanged = true;
            }
          }

          if (studentChanged) {
            updatedStudents++;
          }
        }

        if (dryRun) {
          results.push({
            id,
            status: 'dry_run',
            matchedStudents,
            updatedStudents,
            updatedAreas,
            backfilledIds,
            rejectedNotas,
          });
          continue;
        }

        // Save backup snapshot before writing updated classroom (30-day TTL)
        const backupKey = `sanramon:backup:${timestamp}:${id}`;
        await redisCommand(['SET', backupKey, rawStored, 'EX', String(60 * 60 * 24 * 30)]);

        const nowIso = new Date().toISOString();
        const nextRevision = Math.max(Number(record.revision) || 0, Number(record.meta?.revision) || 0) + 1;
        const editorLabel = `${actorName} (SIAGIE 2026)`;

        const nextMeta: ClassroomMetaStored = {
          ...(record.meta || {}),
          revision: nextRevision,
          updatedAt: nowIso,
          updatedByRole: 'ROL_ADMIN',
          updatedByName: editorLabel,
        };

        const updatedRecord: StoredAulaRecord = {
          ...record,
          students: nextStudents,
          updatedAt: nowIso,
          revision: nextRevision,
          lastEditedBy: editorLabel,
          meta: nextMeta,
        };

        await redisCommand(['SET', key, JSON.stringify(updatedRecord)]);
        indexUpdates.push(buildSummaryFromRecord(updatedRecord));

        results.push({
          id,
          status: 'updated',
          matchedStudents,
          updatedStudents,
          updatedAreas,
          backfilledIds,
          rejectedNotas,
          backupKey,
        });
      }

      if (!dryRun && indexUpdates.length > 0) {
        const currentIndex = await readIndex();
        const byId = new Map(currentIndex.map((item) => [item.id, item]));
        for (const summary of indexUpdates) {
          byId.set(summary.id, summary);
        }
        await writeIndex(Array.from(byId.values()));
      }

      res.json({
        ok: true,
        dryRun,
        results,
      });
    } catch (err) {
      console.error('POST /api/siagie/merge error:', err);
      res.status(500).json({
        ok: false,
        error: 'Error al fusionar datos SIAGIE en Redis.',
      });
    }
  });

  // Admin-only chunked SIAGIE full roster & grades import (creates missing classrooms,
  // saves 30-day Redis backup before updating existing ones, preserves manual edits,
  // behavior scores, attendance, family notes, and existing Block IV descriptions).
  app.post('/api/siagie/import-classrooms', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!isRedisConfigured()) {
        res.status(503).json({
          ok: false,
          error: 'Upstash Redis no está configurado en el servidor.',
        });
        return;
      }

      const roleStore = await readRolePins();
      let actorName = 'Admin / PIP';
      if (isRoleAuthConfigured(roleStore)) {
        const session = verifySessionToken(req);
        if (!session) {
          res.status(401).json({
            ok: false,
            error: 'Sesión requerida. Inicia sesión como Admin / PIP.',
          });
          return;
        }
        if (session.role !== 'ROL_ADMIN') {
          res.status(403).json({
            ok: false,
            error: 'Solo Admin / PIP puede cargar la nómina SIAGIE en Redis.',
          });
          return;
        }
        actorName = getSafeString(session.displayName, 80) || 'Admin / PIP';
      }

      const body = (req.body && typeof req.body === 'object'
        ? req.body
        : {}) as Record<string, unknown>;
      const classrooms = body.classrooms;

      if (!Array.isArray(classrooms) || classrooms.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Se requiere una lista no vacía de aulas en "classrooms".',
        });
        return;
      }
      if (classrooms.length > 15) {
        res.status(400).json({
          ok: false,
          error: 'Máximo 15 aulas por lote. Divide la carga en bloques más pequeños.',
        });
        return;
      }

      const VALID_NOTAS = new Set(['AD', 'A', 'B', 'C']);
      const DEFAULT_AREAS = [
        'Comunicación',
        'Matemática',
        'Personal Social',
        'Ciencia y Tecnología',
        'Inglés como lengua extranjera',
        'Arte y Cultura',
        'Educación Física',
        'Otras',
      ];
      const GRADO_LABEL_MAP: Record<string, string> = {
        '1': '1.° de Secundaria',
        '2': '2.° de Secundaria',
        '3': '3.° de Secundaria',
        '4': '4.° de Secundaria',
        '5': '5.° de Secundaria',
      };
      const normKey = (v: unknown): string =>
        getSafeString(v, 48).replace(/\s+/g, '').replace(/^0+/, '').toUpperCase();
      const normName = (v: unknown): string =>
        getSafeString(v, 180)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^A-Z0-9\s]/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .toUpperCase();
      const normSeccion = (v: unknown): string =>
        normalizeTextKey(v).replace(/[^a-z0-9]/g, '');
      const buildCanonicalId = (sede: string, anio: string, gradoLabel: string, seccion: string): string => {
        const slug = (val: string) =>
          val
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return `${slug(sede)}_${slug(anio)}_${slug(gradoLabel)}_${slug(seccion)}`.slice(0, 76);
      };

      const sanitizeAreasLogros = (
        rawAreas: unknown
      ): Record<string, { nota: string; descripcion: string }> => {
        const clean: Record<string, { nota: string; descripcion: string }> = {};
        if (!rawAreas || typeof rawAreas !== 'object' || Array.isArray(rawAreas)) return clean;
        for (const [areaName, rawVal] of Object.entries(rawAreas as Record<string, unknown>)) {
          const safeArea = getSafeString(areaName, 120).trim();
          if (!safeArea || safeArea === '__proto__' || safeArea === 'constructor' || safeArea === 'prototype') {
            continue;
          }
          if (typeof rawVal === 'string') {
            const nota = rawVal.trim().toUpperCase();
            if (VALID_NOTAS.has(nota)) {
              clean[safeArea] = { nota, descripcion: '' };
            }
            continue;
          }
          if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) continue;
          const obj = rawVal as Record<string, unknown>;
          const notaRaw = getSafeString(obj.nota, 4).trim().toUpperCase();
          if (notaRaw && !VALID_NOTAS.has(notaRaw)) continue;
          const descripcion = getSafeString(obj.descripcion, 2000).trim();
          if (notaRaw || descripcion) {
            clean[safeArea] = { nota: notaRaw, descripcion };
          }
        }
        return clean;
      };

      const sanitizeIncomingStudent = (
        raw: Record<string, unknown>,
        fallbackIndex: number
      ): Record<string, unknown> | null => {
        const name = getSafeString(raw.name ?? raw.nombre ?? raw.nombreCompleto, 180).trim();
        if (!name) return null;
        const dniDigits = getSafeString(raw.dni, 20).replace(/\D/g, '').slice(0, 12);
        const edadDigits = getSafeString(raw.edad, 8).replace(/\D/g, '').slice(0, 3);
        const conQuienVive = getSafeString(raw.conQuienVive ?? raw.viveCon, 100).trim();
        const viveCon = getSafeString(raw.viveCon ?? raw.conQuienVive, 100).trim();
        const rawId = getSafeString(raw.id, 80).trim();
        const safeId =
          rawId && /^[a-zA-Z0-9_-]{1,80}$/.test(rawId)
            ? rawId
            : `stu_${dniDigits || fallbackIndex + 1}`;
        return {
          id: safeId,
          dni: dniDigits,
          codigoEstudiante: getSafeString(raw.codigoEstudiante, 32).trim(),
          name,
          fechaNacimiento: getSafeString(raw.fechaNacimiento, 24).trim(),
          edad: edadDigits,
          conQuienVive,
          viveCon,
          viveConObs: getSafeString(raw.viveConObs, 200).trim(),
          hermanos: getSafeString(raw.hermanos, 120).trim(),
          contacto: getSafeString(raw.contacto, 60).trim(),
          lugarNacimiento: getSafeString(raw.lugarNacimiento, 120).trim(),
          domicilio: getSafeString(raw.domicilio, 200).trim(),
          tipoSeguro: getSafeString(raw.tipoSeguro, 80).trim(),
          discapacidad: getSafeString(raw.discapacidad, 120).trim(),
          // Leave behavior / attendance / family reflection empty unless already saved in Redis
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
          areasLogros: sanitizeAreasLogros(raw.areasLogros),
        };
      };

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const nowIso = new Date().toISOString();
      const editorLabel = `${actorName} (SIAGIE 2026)`;

      let currentIndex = await readIndex();
      if (currentIndex.length === 0) {
        currentIndex = await rebuildIndexFromRedis();
      }
      const indexById = new Map(currentIndex.map((item) => [item.id, item]));

      let created = 0;
      let updated = 0;
      let studentsProcessed = 0;
      let backupsCreated = 0;
      const results: Array<{
        id: string;
        status: 'created' | 'updated' | 'invalid';
        studentCount: number;
        error?: string;
      }> = [];

      for (const rawClassroom of classrooms) {
        if (!rawClassroom || typeof rawClassroom !== 'object' || Array.isArray(rawClassroom)) {
          results.push({ id: '', status: 'invalid', studentCount: 0, error: 'Aula inválida.' });
          continue;
        }
        const entry = rawClassroom as Record<string, unknown>;
        const rawCfg =
          entry.config && typeof entry.config === 'object' && !Array.isArray(entry.config)
            ? (entry.config as Record<string, unknown>)
            : {};

        const sede = getSafeString(rawCfg.sede ?? entry.sede, 80).trim() || 'Sede La Recoleta';
        const anio = getSafeString(rawCfg.anio ?? entry.anio, 12).trim() || '2026';
        const rawGrado = getSafeString(rawCfg.grado ?? entry.gradoLabel ?? entry.grado, 60).trim();
        const gradoNum = normalizeGradoKey(rawGrado);
        const gradoLabel = GRADO_LABEL_MAP[gradoNum] || rawGrado || '1.° de Secundaria';
        const seccion = getSafeString(rawCfg.seccion ?? entry.seccion, 20).trim().toUpperCase();
        const turno = getSafeString(rawCfg.turno ?? entry.turno, 24).trim();
        const incomingStudents = entry.students;

        if (!seccion || !Array.isArray(incomingStudents) || incomingStudents.length > 200) {
          results.push({
            id: getSafeString(entry.id, 80),
            status: 'invalid',
            studentCount: 0,
            error: 'Sección o lista de estudiantes inválida (máx. 200).',
          });
          continue;
        }

        const nSede = normalizeSedeKey(sede);
        const nAnio = normalizeTextKey(anio);
        const nGrado = normalizeGradoKey(gradoLabel);
        const nSeccion = normSeccion(seccion);

        const existingIndexEntry = currentIndex.find(
          (item) =>
            ID_PATTERN.test(item.id) &&
            normalizeSedeKey(item.sede) === nSede &&
            normalizeTextKey(item.anio) === nAnio &&
            normalizeGradoKey(item.grado) === nGrado &&
            normSeccion(item.seccion) === nSeccion
        );

        const incomingId = getSafeString(entry.id, 80).trim();
        const targetId = existingIndexEntry
          ? existingIndexEntry.id
          : ID_PATTERN.test(incomingId)
          ? incomingId
          : buildCanonicalId(sede, anio, gradoLabel, seccion);

        if (!ID_PATTERN.test(targetId)) {
          results.push({ id: targetId, status: 'invalid', studentCount: 0, error: 'ID inválido.' });
          continue;
        }

        const cleanIncoming: Array<Record<string, unknown>> = [];
        for (let i = 0; i < incomingStudents.length; i++) {
          const s = incomingStudents[i];
          if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
          const sanitized = sanitizeIncomingStudent(s as Record<string, unknown>, i);
          if (sanitized) cleanIncoming.push(sanitized);
        }

        const key = `${AULA_PREFIX}${targetId}`;
        const rawStored = await redisCommand<string | null>(['GET', key]);

        if (typeof rawStored === 'string' && rawStored.trim()) {
          // Backup existing classroom for 30 days before overwriting
          const backupKey = `sanramon:backup:${timestamp}:${targetId}`;
          await redisCommand(['SET', backupKey, rawStored, 'EX', String(60 * 60 * 24 * 30)]);
          backupsCreated++;

          const record = JSON.parse(rawStored) as StoredAulaRecord;
          const storedStudents = Array.isArray(record.students)
            ? (record.students as Array<Record<string, unknown>>)
            : [];

          const nextStudents: Array<Record<string, unknown>> = storedStudents.map((s) => ({
            ...s,
            areasLogros:
              s.areasLogros && typeof s.areasLogros === 'object' && !Array.isArray(s.areasLogros)
                ? { ...(s.areasLogros as Record<string, unknown>) }
                : {},
          }));

          const byId = new Map<string, number>();
          const byDni = new Map<string, number>();
          const byCodigo = new Map<string, number>();
          const byName = new Map<string, number>();

          nextStudents.forEach((s, idx) => {
            const sid = getSafeString(s.id, 80).trim();
            if (sid) byId.set(sid, idx);
            const sdni = normKey(s.dni);
            if (sdni) byDni.set(sdni, idx);
            const scod = normKey(s.codigoEstudiante);
            if (scod) byCodigo.set(scod, idx);
            const sname = normName(s.name ?? s.nombre ?? s.nombreCompleto);
            if (sname) byName.set(sname, idx);
          });

          const backfillFields = [
            'dni',
            'codigoEstudiante',
            'fechaNacimiento',
            'edad',
            'conQuienVive',
            'viveCon',
            'contacto',
            'hermanos',
            'lugarNacimiento',
            'domicilio',
            'tipoSeguro',
            'discapacidad',
          ] as const;

          for (const patch of cleanIncoming) {
            const pId = getSafeString(patch.id, 80).trim();
            const pDni = normKey(patch.dni);
            const pCod = normKey(patch.codigoEstudiante);
            const pName = normName(patch.name);

            let idx = pId && byId.has(pId) ? byId.get(pId)! : -1;
            if (idx < 0 && pDni && byDni.has(pDni)) idx = byDni.get(pDni)!;
            if (idx < 0 && pCod && byCodigo.has(pCod)) idx = byCodigo.get(pCod)!;
            if (idx < 0 && pName && byName.has(pName)) idx = byName.get(pName)!;

            if (idx < 0) {
              const newIdx = nextStudents.length;
              nextStudents.push(patch);
              if (pId) byId.set(pId, newIdx);
              if (pDni) byDni.set(pDni, newIdx);
              if (pCod) byCodigo.set(pCod, newIdx);
              if (pName) byName.set(pName, newIdx);
              continue;
            }

            const target = nextStudents[idx];
            for (const field of backfillFields) {
              const existingVal = getSafeString(target[field], 200).trim();
              const incomingVal = getSafeString(patch[field], 200).trim();
              if (!existingVal && incomingVal) {
                target[field] = incomingVal;
              }
            }

            const targetAreas = target.areasLogros as Record<
              string,
              { nota?: string; descripcion?: string }
            >;
            const patchAreas = patch.areasLogros as Record<
              string,
              { nota?: string; descripcion?: string }
            >;
            for (const [areaName, incomingArea] of Object.entries(patchAreas)) {
              const rawExisting = targetAreas[areaName];
              const existingObj =
                rawExisting && typeof rawExisting === 'object'
                  ? rawExisting
                  : typeof rawExisting === 'string'
                  ? { nota: rawExisting, descripcion: '' }
                  : { nota: '', descripcion: '' };
              const nextNota =
                getSafeString(incomingArea.nota, 4).trim().toUpperCase() ||
                getSafeString(existingObj.nota, 4).trim().toUpperCase();
              const nextDesc =
                getSafeString(existingObj.descripcion, 2000).trim() ||
                getSafeString(incomingArea.descripcion, 2000).trim();
              if (nextNota || nextDesc) {
                targetAreas[areaName] = { nota: nextNota, descripcion: nextDesc };
              }
            }
          }

          const existingCfg =
            record.config && typeof record.config === 'object'
              ? (record.config as Record<string, unknown>)
              : {};
          const nextRevision =
            Math.max(Number(record.revision) || 0, Number(record.meta?.revision) || 0) + 1;
          const nextMeta: ClassroomMetaStored = {
            ...(record.meta || {}),
            revision: nextRevision,
            updatedAt: nowIso,
            updatedByRole: 'ROL_ADMIN',
            updatedByName: editorLabel,
          };

          const updatedRecord: StoredAulaRecord = {
            ...record,
            id: targetId,
            config: {
              ...existingCfg,
              sede: getSafeString(existingCfg.sede, 80) || sede,
              nivel: 'Secundaria',
              anio: getSafeString(existingCfg.anio, 12) || anio,
              grado: GRADO_LABEL_MAP[normalizeGradoKey(existingCfg.grado)] || gradoLabel,
              seccion: getSafeString(existingCfg.seccion, 20) || seccion,
              ...(turno ? { turno } : {}),
              tutor: getSafeString(existingCfg.tutor, 120),
              areasSeleccionadas:
                Array.isArray(existingCfg.areasSeleccionadas) &&
                existingCfg.areasSeleccionadas.length > 0
                  ? existingCfg.areasSeleccionadas
                  : DEFAULT_AREAS,
            },
            students: nextStudents,
            updatedAt: nowIso,
            revision: nextRevision,
            lastEditedBy: editorLabel,
            meta: nextMeta,
          };

          await redisCommand(['SET', key, JSON.stringify(updatedRecord)]);
          const summary = buildSummaryFromRecord(updatedRecord);
          indexById.set(targetId, summary);
          currentIndex = Array.from(indexById.values());
          updated++;
          studentsProcessed += cleanIncoming.length;
          results.push({ id: targetId, status: 'updated', studentCount: nextStudents.length });
        } else {
          const newRecord: StoredAulaRecord = {
            id: targetId,
            config: {
              sede,
              nivel: 'Secundaria',
              anio,
              grado: gradoLabel,
              seccion,
              ...(turno ? { turno } : {}),
              tutor: '',
              areasSeleccionadas: DEFAULT_AREAS,
            },
            students: cleanIncoming,
            updatedAt: nowIso,
            revision: 1,
            lastEditedBy: editorLabel,
            meta: {
              revision: 1,
              updatedAt: nowIso,
              updatedByRole: 'ROL_ADMIN',
              updatedByName: editorLabel,
            },
          };

          await redisCommand(['SET', key, JSON.stringify(newRecord)]);
          const summary = buildSummaryFromRecord(newRecord);
          indexById.set(targetId, summary);
          currentIndex = Array.from(indexById.values());
          created++;
          studentsProcessed += cleanIncoming.length;
          results.push({ id: targetId, status: 'created', studentCount: cleanIncoming.length });
        }
      }

      if (created > 0 || updated > 0) {
        await writeIndex(Array.from(indexById.values()));
      }

      res.json({
        ok: true,
        created,
        updated,
        studentsProcessed,
        backupsCreated,
        results,
      });
    } catch (err) {
      console.error(
        'POST /api/siagie/import-classrooms error:',
        err instanceof Error ? err.message : 'unknown'
      );
      res.status(500).json({
        ok: false,
        error: 'Error al cargar la nómina SIAGIE en Upstash Redis.',
      });
    }
  });

  // Dry-run validation for Padron_Docentes_IEE_San_Ramon_2026.xlsx (memory-only, never reads public/)
  app.post('/api/docentes/validate', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      let roleStore: RolePinsStore | null = null;
      if (isRedisConfigured()) {
        try {
          roleStore = await readRolePins();
        } catch {
          roleStore = null;
        }
      }

      if (roleStore && isRoleAuthConfigured(roleStore)) {
        const session = verifySessionToken(req);
        if (!session) {
          res.status(401).json({
            ok: false,
            error: 'Sesión de administrador requerida para validar el padrón docente.',
          });
          return;
        }
        if (session.role !== 'ROL_ADMIN') {
          res.status(403).json({
            ok: false,
            error: 'Solo Admin / PIP puede ejecutar la validación del padrón docente.',
          });
          return;
        }
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

      if (body.dryRun === false) {
        res.status(400).json({
          ok: false,
          error:
            'Este endpoint solo ejecuta validación previa (dry-run). Para aplicar metadatos con respaldo de 30 días usa scripts/validate-docentes-2026.ts --apply, y para claves usa Admin /api/auth/setup.',
        });
        return;
      }

      if (
        body.filePath !== undefined ||
        body.path !== undefined ||
        body.padronPath !== undefined
      ) {
        res.status(400).json({
          ok: false,
          error:
            'No se aceptan rutas de archivo en el servidor. Envía el padrón en memoria usando "fileBase64" o "rows".',
        });
        return;
      }

      const requestedSheet =
        typeof body.sheetName === 'string' && body.sheetName.trim().length > 0
          ? body.sheetName.trim().slice(0, 120)
          : undefined;

      let rowsToValidate: Array<{ rowNumber: number; data: Record<string, unknown> }> = [];
      let redactedColumns: string[] = [];
      let availableSheets: string[] | undefined;
      let resolvedSheetName: string | undefined = requestedSheet;
      let sourceName = 'payload-en-memoria';

      if (Array.isArray(body.rows)) {
        const MAX_ROWS = 2000;
        if (body.rows.length > MAX_ROWS) {
          res.status(400).json({
            ok: false,
            error: `El padrón supera el máximo permitido en memoria (${MAX_ROWS} filas).`,
          });
          return;
        }

        const redactedSet = new Set<string>();
        rowsToValidate = body.rows.map((rawRow, index) => {
          if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
            return { rowNumber: index + 2, data: {} };
          }
          const cleanRow: Record<string, unknown> = {};
          for (const [key, value] of Object.entries(rawRow as Record<string, unknown>)) {
            if (isSensitiveHeader(key)) {
              redactedSet.add(key);
              continue;
            }
            cleanRow[key] = value;
          }
          return { rowNumber: index + 2, data: cleanRow };
        });
        redactedColumns = Array.from(redactedSet);
        if (typeof body.fileName === 'string' && body.fileName.trim()) {
          sourceName = path.basename(body.fileName.trim()).slice(0, 120);
        }
      } else if (typeof body.fileBase64 === 'string' && body.fileBase64.trim().length > 0) {
        const MAX_BASE64_CHARS = 4_000_000;
        const rawBase64 = body.fileBase64.replace(/^data:[^;]+;base64,/i, '').trim();
        if (rawBase64.length > MAX_BASE64_CHARS) {
          res.status(413).json({
            ok: false,
            error: 'El archivo en memoria supera el límite permitido (~3 MB).',
          });
          return;
        }

        const fileName =
          typeof body.fileName === 'string' && body.fileName.trim()
            ? path.basename(body.fileName.trim()).slice(0, 120)
            : 'padron_docentes.xlsx';
        const ext = path.extname(fileName).toLowerCase();
        if (!['.xlsx', '.csv', '.tsv'].includes(ext)) {
          res.status(400).json({
            ok: false,
            error: 'Formato no soportado. Usa .xlsx, .csv o .tsv en memoria.',
          });
          return;
        }

        sourceName = fileName;
        const buffer = Buffer.from(rawBase64, 'base64');
        if (buffer.length === 0) {
          res.status(400).json({
            ok: false,
            error: 'El contenido base64 del archivo está vacío o es inválido.',
          });
          return;
        }

        const parsed =
          ext === '.xlsx'
            ? await parseWorkbookBuffer(buffer, requestedSheet)
            : parseDelimitedText(buffer.toString('utf8'), requestedSheet || 'CSV');

        rowsToValidate = parsed.rows;
        redactedColumns = parsed.redactedColumns;
        availableSheets = parsed.availableSheets;
        resolvedSheetName = parsed.sheetName;
      } else {
        res.status(400).json({
          ok: false,
          error: 'Debes enviar el padrón docente en memoria mediante "fileBase64" o "rows".',
        });
        return;
      }

      let redisState: RedisComparisonInput | undefined;
      if (isRedisConfigured()) {
        try {
          const index = await readIndex();
          redisState = {
            configuredRoleKeys: Object.keys(roleStore?.roles || {}),
            configuredAreaKeys: Object.keys(roleStore?.areas || {}),
            existingAulas: index.map((a) => ({
              id: a.id,
              grado: a.grado,
              seccion: a.seccion,
            })),
          };
        } catch {
          redisState = undefined;
        }
      }

      let requestedScale: BehaviorScaleId | null = CONFIGURED_BEHAVIOR_SCALE;
      let requestedScaleExplicit = BEHAVIOR_SCALE_EXPLICIT;
      if (body.escalaConfirmada !== undefined) {
        const parsedScale = parseBehaviorScaleFlag(body.escalaConfirmada);
        if (!parsedScale.valid) {
          res.status(400).json({
            ok: false,
            error: 'Parámetro escalaConfirmada inválido. Usa ESCALA_A, ESCALA_B o null.',
          });
          return;
        }
        requestedScale = parsedScale.explicit ? parsedScale.value : DEFAULT_BEHAVIOR_SCALE;
        requestedScaleExplicit = Boolean(parsedScale.explicit && parsedScale.value);
      }

      const report = validateDocentesRows(rowsToValidate, {
        sourceName,
        sheetName: resolvedSheetName,
        availableSheets,
        redactedColumns,
        redisState,
        escalaConfirmada: requestedScale,
        escalaExplicitlyConfirmed: requestedScaleExplicit,
      });

      res.status(200).json({
        ok: true,
        dryRun: true,
        report,
      });
    } catch (err) {
      const safeMessage =
        err instanceof Error && err.message.length < 240
          ? err.message
          : 'Error al validar el padrón docente en memoria.';
      res.status(400).json({
        ok: false,
        error: safeMessage,
      });
    }
  });

  // Delete a saved classroom from Upstash Redis (respects classroom edit PIN)
  app.delete('/api/aulas/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ ok: false, error: 'Identificador de aula inválido.' });
      return;
    }
    if (!isRedisConfigured()) {
      res.status(503).json({
        ok: false,
        code: 'REDIS_NOT_CONFIGURED',
        error: 'Upstash Redis no está configurado.',
      });
      return;
    }
    const headerPin = getSafeString(req.headers['x-aula-pin'], 32).trim();
    try {
      const existingRaw = await redisCommand<string | null>(['GET', `${AULA_PREFIX}${id}`]);
      let existing: StoredAulaRecord | null = null;
      if (existingRaw) {
        try {
          existing = JSON.parse(existingRaw) as StoredAulaRecord;
        } catch {
          existing = null;
        }
      }
      const [globalPin, roleStore] = await Promise.all([readGlobalPin(), readRolePins()]);
      const session = verifySessionToken(req);
      const rolesActive = isRoleAuthConfigured(roleStore);
      const effectivePin = getEffectivePin(existing, globalPin);

      if (rolesActive) {
        const isAllowedAdmin = session?.role === 'ROL_ADMIN';
        const hasValidLegacyPin =
          effectivePin && verifyAulaPin(headerPin, effectivePin.hash, effectivePin.salt);
        if (!isAllowedAdmin && !hasValidLegacyPin) {
          res.status(403).json({
            ok: false,
            code: 'ROLE_FORBIDDEN',
            error: 'Solo Admin / PIP puede eliminar aulas guardadas en Upstash Redis.',
          });
          return;
        }
      } else if (effectivePin) {
        if (!verifyAulaPin(headerPin, effectivePin.hash, effectivePin.salt)) {
          res.status(403).json({
            ok: false,
            code: 'EDIT_PIN_REQUIRED',
            error:
              effectivePin.scope === 'global'
                ? 'El sistema está protegido con clave general. Ingresa la clave para eliminar esta aula.'
                : 'Esta aula está protegida. Ingresa la clave de edición para eliminarla.',
          });
          return;
        }
      }
      await redisCommand(['DEL', `${AULA_PREFIX}${id}`]);
      const index = await readIndex();
      const next = index.filter((item) => item.id !== id);
      await writeIndex(next);
      res.json({ ok: true, deletedId: id });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al eliminar el aula en Upstash Redis.',
      });
    }
  });

  // Server-side Gemini AI drafting for an individual student's Anexo N.° 3 narrative
  app.post('/api/ai/redactar', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const studentName = getSafeString(body?.studentName, 140).trim();
    const grado = getSafeString(body?.grado, 60).trim() || 'Secundaria';
    const nivel = getSafeString(body?.nivel, 40).trim() || 'Secundaria';
    const contexto = getSafeString(body?.contexto, 1000).trim();
    const notaGeneral = getSafeString(body?.notaGeneral, 4).trim() || 'A';
    const conducta = getSafeString(body?.conducta, 4).trim() || 'A';
    const areas = Array.isArray(body?.areas)
      ? body.areas.filter((a): a is string => typeof a === 'string').slice(0, 14)
      : [];

    if (!studentName) {
      res.status(400).json({ ok: false, error: 'Falta el nombre del estudiante.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const prompt = `Redacta en español formal pedagógico peruano (MINEDU, Anexo N.° 3 - Ficha de Trayectoria Educativa) los textos personalizados para un estudiante de ${grado} (${nivel}).
Estudiante: ${studentName}
Nivel de logro predominante: ${notaGeneral}
Conducta: ${conducta}
Áreas evaluadas: ${areas.join(', ') || 'Áreas generales'}
Notas del docente: ${contexto || 'Sin observaciones adicionales; redacta un perfil equilibrado, respetuoso y constructivo.'}

Reglas:
- Usa viñetas breves iniciadas con "• " separadas por salto de línea en fortalezas, debilidades y recomendaciones.
- Redacción respetuosa, objetiva, sin diagnósticos médicos ni juicios negativos.
- En "areasDescripciones" devuelve una descripción breve (1 oración clara) por cada área indicada.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'Eres un especialista pedagógico del MINEDU en Perú que redacta Fichas de Trayectoria Educativa (Anexo N.° 3, RM N.° 751-2026-MINEDU) con rigor, empatía y lenguaje profesional.',
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              fortalezas: { type: 'string' },
              debilidades: { type: 'string' },
              relacionCompaneros: { type: 'string' },
              conductaDescripcion: { type: 'string' },
              barreraEducativa: { type: 'string' },
              apoyoRequerido: { type: 'string' },
              recomendaciones: { type: 'string' },
              areasDescripciones: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    area: { type: 'string' },
                    descripcion: { type: 'string' },
                  },
                  required: ['area', 'descripcion'],
                },
              },
            },
            required: [
              'fortalezas',
              'debilidades',
              'relacionCompaneros',
              'conductaDescripcion',
              'barreraEducativa',
              'apoyoRequerido',
              'recomendaciones',
              'areasDescripciones',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ ok: false, error: 'El servicio de IA no devolvió contenido.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({ ok: true, draft: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al redactar con IA.';
      if (message === 'GEMINI_API_KEY_NOT_CONFIGURED') {
        res.status(503).json({
          ok: false,
          error: 'GEMINI_API_KEY no está configurada en Settings > Secrets.',
        });
        return;
      }
      res.status(502).json({ ok: false, error: message });
    }
  });

  // Frontend mounting (Vite middleware in dev, static dist in prod)
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Anexo 3 San Ramón] Servidor escuchando en http://0.0.0.0:${PORT} | Redis: ${
        isRedisConfigured() ? 'configurado' : 'pendiente de variables'
      }`
    );
  });
}

startServer().catch((err) => {
  console.error('Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
