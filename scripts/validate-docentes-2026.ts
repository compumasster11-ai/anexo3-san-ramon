import fs from 'node:fs';
import path from 'node:path';
import {
  parseDelimitedText,
  parseWorkbookBuffer,
  renderValidationReportMarkdown,
  validateDocentesRows,
  type RedisComparisonInput,
} from './lib/docentes-validator.ts';
import {
  DEFAULT_BEHAVIOR_SCALE,
  parseBehaviorScaleFlag,
  type BehaviorScaleId,
} from '../src/lib/comportamiento.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const ROLE_PINS_KEY = 'sanramon:settings:rolepins';
const INDEX_KEY = 'sanramon:aulas:index';
const DOCENTES_PADRON_KEY = 'sanramon:docentes:padron';
const BACKUP_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface CliArgs {
  padronPath: string;
  outDir: string;
  anio: string;
  sheet?: string;
  escalaConfirmada: BehaviorScaleId | null;
  escalaExplicitlyConfirmed: boolean;
  apply: boolean;
  allowWarnings: boolean;
}

function assertNotInPublic(targetPath: string, label: string): string {
  const resolved = path.resolve(process.cwd(), targetPath);
  const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
  if (resolved === PUBLIC_DIR || resolved.startsWith(publicPrefix)) {
    throw new Error(
      `Seguridad: ${label} no puede estar dentro de public/ (${resolved}). Usa una ruta privada fuera de public/.`,
    );
  }
  if (fs.existsSync(resolved)) {
    const realTarget = fs.realpathSync(resolved);
    const realPublic = fs.existsSync(PUBLIC_DIR) ? fs.realpathSync(PUBLIC_DIR) : PUBLIC_DIR;
    const realPrefix = realPublic.endsWith(path.sep) ? realPublic : realPublic + path.sep;
    if (realTarget === realPublic || realTarget.startsWith(realPrefix)) {
      throw new Error(
        `Seguridad: ${label} resuelve a una ruta dentro de public/. Usa una ruta privada fuera de public/.`,
      );
    }
  }
  return resolved;
}

function parseCliArgs(argv: string[]): CliArgs {
  let padronPath = '';
  let outDir = '.docentes-out';
  let anio = '2026';
  let sheet: string | undefined;
  let apply = false;
  let allowWarnings = false;

  const envScaleParsed = parseBehaviorScaleFlag(process.env.COMPORTAMIENTO_ESCALA_CONFIRMADA);
  if (!envScaleParsed.valid) {
    throw new Error(
      'COMPORTAMIENTO_ESCALA_CONFIRMADA inválido. Usa ESCALA_A, ESCALA_B o déjalo vacío.',
    );
  }
  let escalaConfirmada: BehaviorScaleId | null = envScaleParsed.explicit
    ? envScaleParsed.value
    : DEFAULT_BEHAVIOR_SCALE;
  let escalaExplicitlyConfirmed = Boolean(envScaleParsed.explicit && envScaleParsed.value);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--padron' && argv[i + 1]) {
      padronPath = argv[++i];
    } else if (arg === '--out-dir' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === '--anio' && argv[i + 1]) {
      anio = argv[++i];
    } else if (arg === '--sheet' && argv[i + 1]) {
      sheet = argv[++i];
    } else if (arg === '--escala-comportamiento' && argv[i + 1]) {
      const parsedScale = parseBehaviorScaleFlag(argv[++i]);
      if (!parsedScale.valid) {
        throw new Error(
          'Valor inválido en --escala-comportamiento. Usa ESCALA_A, ESCALA_B o pendiente.',
        );
      }
      escalaConfirmada = parsedScale.explicit ? parsedScale.value : DEFAULT_BEHAVIOR_SCALE;
      escalaExplicitlyConfirmed = Boolean(parsedScale.explicit && parsedScale.value);
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--allow-warnings') {
      allowWarnings = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Uso:',
          '  npx tsx scripts/validate-docentes-2026.ts --padron <ruta-privada.xlsx|.csv|.tsv> [opciones]',
          '',
          'Opciones:',
          '  --out-dir <dir>                  Carpeta privada de salida (por defecto: .docentes-out)',
          '  --anio <YYYY>                    Año escolar (por defecto: 2026)',
          '  --sheet <nombre>                 Hoja específica del archivo Excel',
          '  --escala-comportamiento <valor>  ESCALA_A (12-13/00-11), ESCALA_B (11-13/00-10, por defecto provisional) o pendiente',
          '  --dry-run                        Solo validar y generar reporte (por defecto)',
          '  --apply                          Guardar padrón sanitizado (sin claves) en Upstash Redis con respaldo previo de 30 días',
          '  --allow-warnings                 Permite --apply cuando existen advertencias (nunca con errores críticos)',
        ].join('\n'),
      );
      process.exit(0);
    }
  }

  if (!padronPath) {
    throw new Error('Debes indicar --padron <ruta-privada.xlsx|.csv|.tsv>.');
  }

  return {
    padronPath,
    outDir,
    anio,
    sheet,
    escalaConfirmada,
    escalaExplicitlyConfirmed,
    apply,
    allowWarnings,
  };
}

function getRedisEnv(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

async function upstashCommand<T = unknown>(
  redis: { url: string; token: string },
  command: string[],
): Promise<T> {
  const res = await fetch(redis.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redis.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al comunicarse con Upstash Redis.`);
  }
  const json = (await res.json()) as { result?: T; error?: string };
  if (json.error) {
    throw new Error(`Error de Upstash Redis: ${json.error}`);
  }
  return json.result as T;
}

async function fetchRedisComparisonState(
  redis: { url: string; token: string },
): Promise<RedisComparisonInput> {
  let configuredRoleKeys: string[] = [];
  let configuredAreaKeys: string[] = [];
  let existingAulas: Array<{ id?: string; grado: string; seccion: string }> = [];

  try {
    const rawPins = await upstashCommand<string | null>(redis, ['GET', ROLE_PINS_KEY]);
    if (rawPins) {
      const parsed = JSON.parse(rawPins) as {
        roles?: Record<string, unknown>;
        areas?: Record<string, unknown>;
      };
      // Extract ONLY configured key names — NEVER read, return, or log hashes/salts.
      if (parsed.roles && typeof parsed.roles === 'object') {
        configuredRoleKeys = Object.keys(parsed.roles).filter((k) => Boolean(parsed.roles?.[k]));
      }
      if (parsed.areas && typeof parsed.areas === 'object') {
        configuredAreaKeys = Object.keys(parsed.areas).filter((k) => Boolean(parsed.areas?.[k]));
      }
    }
  } catch {
    // Non-fatal in dry-run comparison
  }

  try {
    const rawIndex = await upstashCommand<string | null>(redis, ['GET', INDEX_KEY]);
    if (rawIndex) {
      const parsed = JSON.parse(rawIndex) as Array<{ id?: string; grado?: string; seccion?: string }>;
      if (Array.isArray(parsed)) {
        existingAulas = parsed.map((item) => ({
          id: item.id,
          grado: String(item.grado || ''),
          seccion: String(item.seccion || ''),
        }));
      }
    }
  } catch {
    // Non-fatal in dry-run comparison
  }

  return {
    configuredRoleKeys,
    configuredAreaKeys,
    existingAulas,
  };
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const resolvedPadron = assertNotInPublic(args.padronPath, '--padron');
  const resolvedOutDir = assertNotInPublic(args.outDir, '--out-dir');

  if (!fs.existsSync(resolvedPadron)) {
    throw new Error(`No existe el archivo especificado: ${resolvedPadron}`);
  }

  const ext = path.extname(resolvedPadron).toLowerCase();
  if (!['.xlsx', '.csv', '.tsv'].includes(ext)) {
    throw new Error(
      `Formato no soportado (${ext || 'sin extensión'}). Usa .xlsx, .csv o .tsv.`,
    );
  }

  const buffer = fs.readFileSync(resolvedPadron);
  const parsed =
    ext === '.xlsx'
      ? await parseWorkbookBuffer(buffer, args.sheet)
      : parseDelimitedText(buffer.toString('utf8'), path.basename(resolvedPadron));

  const redis = getRedisEnv();
  const redisState = redis ? await fetchRedisComparisonState(redis) : null;

  const report = validateDocentesRows(parsed.rows, {
    sourceName: path.basename(resolvedPadron),
    sheetName: parsed.sheetName,
    availableSheets: parsed.availableSheets,
    redactedColumns: parsed.redactedColumns,
    redisState,
    escalaConfirmada: args.escalaConfirmada,
    escalaExplicitlyConfirmed: args.escalaExplicitlyConfirmed,
  });

  fs.mkdirSync(resolvedOutDir, { recursive: true });
  const jsonPath = path.join(resolvedOutDir, 'docentes-validation-report.json');
  const mdPath = path.join(resolvedOutDir, 'docentes-validation-report.md');

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  fs.writeFileSync(mdPath, renderValidationReportMarkdown(report), 'utf8');

  console.log('Validación de padrón docente completada (sin exponer credenciales):');
  console.log(`- Filas evaluadas: ${report.summary.totalRows}`);
  console.log(
    `- Conteo por rol: Admin/PIP=${report.summary.roleCounts.ROL_ADMIN}, Docente=${report.summary.roleCounts.ROL_AREA}, Tutor=${report.summary.roleCounts.ROL_TUTOR}, Auxiliar=${report.summary.roleCounts.ROL_AUXILIAR}, Inválido=${report.summary.roleCounts.INVALID}`,
  );
  console.log(
    `- Errores críticos: ${report.summary.criticalErrors} | Advertencias: ${report.summary.warnings}`,
  );
  console.log(
    `- Duplicados: ${report.duplicates.length} | Celdas vacías: ${report.emptyCells.length} | Desajustes de sección: ${report.sectionMismatches.length} | Candado de área: ${report.areaLockIssues.length}`,
  );
  console.log(
    `- Comportamiento (< ${report.comportamientoPolicy.sustentoObligatorioSiMenorQue} obligatorio): escala_confirmada=${report.comportamientoPolicy.escalaConfirmada ?? 'null'} [${report.comportamientoPolicy.estadoDesempate}]`,
  );
  if (report.redactedColumns.length > 0) {
    console.log(
      `- Columnas sensibles descartadas en memoria: ${report.redactedColumns.join(', ')}`,
    );
  }
  console.log(`- Reporte JSON: ${jsonPath}`);
  console.log(`- Reporte Markdown: ${mdPath}`);

  if (!args.apply) {
    console.log('- Modo: DRY-RUN (Upstash Redis no fue modificado).');
    return;
  }

  // Explicit --apply safeguards
  if (!redis) {
    throw new Error(
      'Para usar --apply debes configurar UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN en el entorno.',
    );
  }
  if (report.summary.criticalErrors > 0) {
    throw new Error(
      `--apply bloqueado: existen ${report.summary.criticalErrors} errores críticos. Revisa ${mdPath} antes de aplicar.`,
    );
  }
  if (report.summary.warnings > 0 && !args.allowWarnings) {
    throw new Error(
      `--apply bloqueado: existen ${report.summary.warnings} advertencias. Corrígelas o vuelve a ejecutar con --allow-warnings.`,
    );
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  // Save 30-day backup copies BEFORE writing directory metadata
  const existingRolePinsRaw = await upstashCommand<string | null>(redis, ['GET', ROLE_PINS_KEY]);
  if (existingRolePinsRaw) {
    await upstashCommand(redis, [
      'SET',
      `sanramon:backup:${timestamp}:rolepins`,
      existingRolePinsRaw,
      'EX',
      String(BACKUP_TTL_SECONDS),
    ]);
  }

  const existingPadronRaw = await upstashCommand<string | null>(redis, ['GET', DOCENTES_PADRON_KEY]);
  if (existingPadronRaw) {
    await upstashCommand(redis, [
      'SET',
      `sanramon:backup:${timestamp}:docentes-padron`,
      existingPadronRaw,
      'EX',
      String(BACKUP_TTL_SECONDS),
    ]);
  }

  const directoryPayload = {
    anio: args.anio,
    updatedAt: new Date().toISOString(),
    expectedSections: report.summary.expectedSections,
    expectedStudents: report.summary.expectedStudents,
    roleCounts: report.summary.roleCounts,
    comportamientoPolicy: report.comportamientoPolicy,
    records: report.sanitizedRecords,
  };

  // Write ONLY non-secret directory metadata (NEVER touch rolepins, Block IV grades, backups, or progress traffic light).
  await upstashCommand(redis, [
    'SET',
    DOCENTES_PADRON_KEY,
    JSON.stringify(directoryPayload),
  ]);

  console.log(
    `- APLICADO: directorio docente sanitizado guardado en ${DOCENTES_PADRON_KEY} (respaldo previo por 30 días creado).`,
  );
  console.log(
    '- Nota: las claves de acceso NO se cargan desde Excel; configúralas de forma cifrada desde Admin /api/auth/setup.',
  );
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
