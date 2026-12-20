import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Upstash Redis REST configuration (server-side secrets only)
const REDIS_URL = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const REDIS_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();

const INDEX_KEY = 'sanramon:aulas:index';
const KEEPALIVE_KEY = 'sanramon:keepalive:last';
const GLOBAL_PIN_KEY = 'sanramon:settings:editpin';
const AULA_PREFIX = 'sanramon:aula:';
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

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
}

interface StoredAulaRecord {
  id: string;
  config: Record<string, unknown>;
  students: unknown[];
  updatedAt: string;
  revision: number;
  lastEditedBy: string;
  editPinHash?: string;
  editPinSalt?: string;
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
  return {
    id: record.id,
    config: record.config,
    students: record.students,
    updatedAt: record.updatedAt,
    revision: record.revision || 1,
    lastEditedBy: record.lastEditedBy || '',
    hasEditPin: Boolean(record.editPinHash && record.editPinSalt),
  };
}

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
    });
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

      // Check per-classroom PIN first, then global institutional PIN
      const globalPin = await readGlobalPin();
      const effectivePin = getEffectivePin(existing, globalPin);
      if (effectivePin) {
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

      const updatedAt = new Date().toISOString();
      const nextRevision = currentRevision + 1;
      const record: StoredAulaRecord = {
        id,
        config: cfg,
        students: body.students,
        updatedAt,
        revision: nextRevision,
        lastEditedBy: editorName,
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
        lastEditedBy: editorName,
        hasEditPin: Boolean(editPinHash && editPinSalt),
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
        lastEditedBy: editorName,
        hasEditPin: Boolean(editPinHash && editPinSalt),
        summary,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error al guardar en Upstash Redis.',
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
      const globalPin = await readGlobalPin();
      const effectivePin = getEffectivePin(existing, globalPin);
      if (effectivePin) {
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
