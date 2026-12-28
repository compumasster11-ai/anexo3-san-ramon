import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_BEHAVIOR_SCALE,
  buildBehaviorPolicy,
  parseBehaviorScaleFlag,
  type BehaviorPolicyConfig,
  type BehaviorScaleId,
} from '../src/lib/comportamiento.ts';
import {
  EXPECTED_SECTIONS,
  TOTAL_EXPECTED_SECTIONS,
  TOTAL_EXPECTED_STUDENTS,
  normalizeNameKey,
} from './lib/docentes-validator.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const ANEXO3_META_KEY = 'sanramon:anexo3:consolidado';
const COMPORTAMIENTO_POLICY_KEY = 'sanramon:settings:comportamiento';
const BACKUP_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface CliArgs {
  docentesPath?: string;
  auxiliaresPath?: string;
  criteriosPath?: string;
  outDir: string;
  anio: string;
  escalaConfirmada: BehaviorScaleId | null;
  escalaExplicitlyConfirmed: boolean;
  apply: boolean;
}

interface DocenteJsonRecord {
  docente?: string;
  nombre?: string;
  es_tutor?: boolean;
  tutores_en?: string[];
}

interface AuxiliarJsonRecord {
  auxiliar?: string;
  nombre?: string;
  dni?: string | null;
  turno?: string | null;
}

interface SectionAssign {
  grado?: number | string;
  seccion?: string;
  area?: string;
  docente?: string;
  auxiliar?: string;
}

function assertNotInPublic(targetPath: string, label: string): string {
  const resolved = path.resolve(process.cwd(), targetPath);
  const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
  if (resolved === PUBLIC_DIR || resolved.startsWith(publicPrefix)) {
    throw new Error(
      `Seguridad: ${label} no puede estar dentro de public/. Usa una ruta privada fuera de public/.`,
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
  let docentesPath: string | undefined;
  let auxiliaresPath: string | undefined;
  let criteriosPath: string | undefined;
  let outDir = '.anexo3-out';
  let anio = '2026';
  let apply = false;

  const envScale = parseBehaviorScaleFlag(process.env.COMPORTAMIENTO_ESCALA_CONFIRMADA);
  if (!envScale.valid) {
    throw new Error(
      'COMPORTAMIENTO_ESCALA_CONFIRMADA inválido. Usa ESCALA_A, ESCALA_B o déjalo vacío.',
    );
  }
  let escalaConfirmada: BehaviorScaleId | null = envScale.explicit
    ? envScale.value
    : DEFAULT_BEHAVIOR_SCALE;
  let escalaExplicitlyConfirmed = Boolean(envScale.explicit && envScale.value);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--docentes' && argv[i + 1]) {
      docentesPath = argv[++i];
    } else if (arg === '--auxiliares' && argv[i + 1]) {
      auxiliaresPath = argv[++i];
    } else if (arg === '--criterios' && argv[i + 1]) {
      criteriosPath = argv[++i];
    } else if (arg === '--out-dir' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg === '--anio' && argv[i + 1]) {
      anio = argv[++i];
    } else if (arg === '--escala-comportamiento' && argv[i + 1]) {
      const parsed = parseBehaviorScaleFlag(argv[++i]);
      if (!parsed.valid) {
        throw new Error(
          'Valor inválido en --escala-comportamiento. Usa ESCALA_A, ESCALA_B o pendiente.',
        );
      }
      escalaConfirmada = parsed.explicit ? parsed.value : DEFAULT_BEHAVIOR_SCALE;
      escalaExplicitlyConfirmed = Boolean(parsed.explicit && parsed.value);
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Uso consolidado Anexo N.° 3 (modo --dry-run por defecto):',
          '  npx tsx scripts/sync-anexo3-2026.ts --docentes <privado.json> --auxiliares <privado.json> [--criterios <privado.json>] [--escala-comportamiento ESCALA_B|ESCALA_A|pendiente] [--out-dir .anexo3-out] [--dry-run|--apply]',
          '',
          'Seguridad:',
          '  - Rechaza cualquier ruta de entrada o salida ubicada dentro de public/.',
          '  - No lee ni registra contraseñas, PINs, tokens ni variables de entorno en logs.',
          '  - En modo --apply exige UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN, crea respaldo previo de 30 días y no altera notas del Bloque IV, respaldos previos ni semáforo.',
        ].join('\n'),
      );
      process.exit(0);
    }
  }

  return {
    docentesPath,
    auxiliaresPath,
    criteriosPath,
    outDir,
    anio,
    escalaConfirmada,
    escalaExplicitlyConfirmed,
    apply,
  };
}

function buildExpectedSectionSet(): Set<string> {
  const out = new Set<string>();
  for (const [g, spec] of Object.entries(EXPECTED_SECTIONS)) {
    for (const s of spec.sections) {
      out.add(`${g}${s}`);
    }
  }
  return out;
}

function unifyDocenteKey(rawName: string): string {
  return normalizeNameKey(rawName).replace(/\bASCENSIO\b/g, 'ASCENCIO');
}

function normalizeAreaName(raw: string): string {
  const key = normalizeNameKey(raw);
  if (key === 'INGLES') return 'INGLES COMO LENGUA EXTRANJERA';
  return key;
}

function detectNonBlockingObservations(names: string[]): string[] {
  const obs: string[] = [];
  const normList = names.map((n) => ({ raw: n, key: normalizeNameKey(n) }));
  const patterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'Doble grafía ASTOPILCO ALIAGA/ALIGA', regex: /ASTOPILCO\s+ALI(?:A)?GA/ },
    { label: 'Variante FLORES ARANA DORIAN/DORIAN LEANDRO', regex: /FLORES\s+ARANA\s+DORIAN/ },
    { label: 'Doble grafía TERAN MURRUGARRA HENRRY/HENRY', regex: /TERAN\s+MURRUGARRA\s+HENR?RY/ },
    { label: 'Nombre truncado GUEVARA BECERRA DE CORONADO, SANDRA MARIBE', regex: /GUEVARA\s+BECERRA\s+DE\s+CORONADO.*MARIBE$/ },
  ];
  for (const p of patterns) {
    if (normList.some((x) => p.regex.test(x.key))) {
      obs.push(p.label);
    }
  }
  return obs;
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
    throw new Error('Error reportado por Upstash Redis al ejecutar la operación.');
  }
  return json.result as T;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const resolvedOutDir = assertNotInPublic(args.outDir, '--out-dir');
  const resolvedDocentes = args.docentesPath
    ? assertNotInPublic(args.docentesPath, '--docentes')
    : null;
  const resolvedAuxiliares = args.auxiliaresPath
    ? assertNotInPublic(args.auxiliaresPath, '--auxiliares')
    : null;
  const resolvedCriterios = args.criteriosPath
    ? assertNotInPublic(args.criteriosPath, '--criterios')
    : null;

  const expectedSections = buildExpectedSectionSet();
  const behaviorPolicy: BehaviorPolicyConfig = buildBehaviorPolicy(args.escalaConfirmada, {
    explicitlyConfirmed: args.escalaExplicitlyConfirmed,
  });

  // Optional read-only validation of attached criterios JSON (no writes)
  let criteriosSummary: {
    periodo: string;
    notaMin: number;
    notaMax: number;
    sustentoMenorQue: number;
  } | null = null;
  if (resolvedCriterios) {
    if (!fs.existsSync(resolvedCriterios)) {
      throw new Error('El archivo indicado en --criterios no existe.');
    }
    const raw = JSON.parse(fs.readFileSync(resolvedCriterios, 'utf8')) as {
      metadata?: { periodo?: string };
      validacion?: { nota_min?: number; nota_max?: number; sustento_obligatorio_si_nota_menor_que?: number };
    };
    criteriosSummary = {
      periodo: raw.metadata?.periodo || behaviorPolicy.periodo,
      notaMin: raw.validacion?.nota_min ?? behaviorPolicy.notaMin,
      notaMax: raw.validacion?.nota_max ?? behaviorPolicy.notaMax,
      sustentoMenorQue:
        raw.validacion?.sustento_obligatorio_si_nota_menor_que ??
        behaviorPolicy.sustentoObligatorioSiMenorQue,
    };
  }

  let docentesSummary = {
    rawCount: 0,
    uniqueCount: 0,
    tutorCount: 0,
    soloDocenteCount: 0,
    asignacionesCount: 0,
    tutoriasCount: 0,
    inglesNormalizados: 0,
    seccionesCubiertas: 0,
    seccionesFaltantes: [] as string[],
    observacionesNoBloqueantes: [] as string[],
    docentesUnificados: [] as Array<{
      clave: string;
      nombre: string;
      es_tutor: boolean;
      tutores_en: string[];
    }>,
    asignacionesNormalizadas: [] as Array<{
      docente: string;
      area: string;
      grado: string;
      seccion: string;
    }>,
  };

  if (resolvedDocentes) {
    if (!fs.existsSync(resolvedDocentes)) {
      throw new Error('El archivo indicado en --docentes no existe.');
    }
    const raw = JSON.parse(fs.readFileSync(resolvedDocentes, 'utf8')) as {
      docentes?: DocenteJsonRecord[];
      asignaciones?: SectionAssign[];
      tutorias?: SectionAssign[];
    };
    const docs = Array.isArray(raw.docentes) ? raw.docentes : [];
    const asigs = Array.isArray(raw.asignaciones) ? raw.asignaciones : [];
    const tuts = Array.isArray(raw.tutorias) ? raw.tutorias : [];

    const docMap = new Map<
      string,
      { clave: string; nombre: string; es_tutor: boolean; tutores_en: Set<string> }
    >();
    const rawNames: string[] = [];

    for (const d of docs) {
      const name = String(d.docente || d.nombre || '').trim();
      if (!name) continue;
      rawNames.push(name);
      const key = unifyDocenteKey(name);
      const current = docMap.get(key) || {
        clave: key,
        nombre: name.replace(/\bASCENSIO\b/i, 'ASCENCIO'),
        es_tutor: false,
        tutores_en: new Set<string>(),
      };
      if (d.es_tutor) current.es_tutor = true;
      for (const sec of d.tutores_en || []) {
        current.tutores_en.add(String(sec).trim().toUpperCase());
      }
      docMap.set(key, current);
    }

    const docSecSet = new Set<string>();
    let inglesNormalizados = 0;
    const normalizedAsigs = asigs.map((a) => {
      const grado = String(a.grado ?? '').trim();
      const seccion = String(a.seccion ?? '').trim().toUpperCase();
      docSecSet.add(`${grado}${seccion}`);
      const rawArea = String(a.area ?? '').trim();
      if (normalizeNameKey(rawArea) === 'INGLES') inglesNormalizados++;
      return {
        docente: String(a.docente ?? '').trim(),
        area: normalizeAreaName(rawArea),
        grado,
        seccion,
      };
    });

    const missingSecs = [...expectedSections].filter((s) => !docSecSet.has(s)).sort();
    const unifiedList = [...docMap.values()].map((entry) => ({
      clave: entry.clave,
      nombre: entry.nombre,
      es_tutor: entry.es_tutor || entry.tutores_en.size > 0,
      tutores_en: [...entry.tutores_en].sort(),
    }));
    const tutorCount = unifiedList.filter((x) => x.es_tutor).length;

    docentesSummary = {
      rawCount: docs.length,
      uniqueCount: unifiedList.length,
      tutorCount,
      soloDocenteCount: unifiedList.length - tutorCount,
      asignacionesCount: normalizedAsigs.length,
      tutoriasCount: tuts.length,
      inglesNormalizados,
      seccionesCubiertas: docSecSet.size,
      seccionesFaltantes: missingSecs,
      observacionesNoBloqueantes: detectNonBlockingObservations(rawNames),
      docentesUnificados: unifiedList,
      asignacionesNormalizadas: normalizedAsigs,
    };
  }

  let auxiliaresSummary = {
    totalAuxiliares: 0,
    seccionesCubiertas: 0,
    seccionesFaltantes: [] as string[],
    turnosNormalizados: { manana: 0, tarde: 0 },
    duplicadosDni: [] as string[],
    auxiliares: [] as Array<{
      nombre: string;
      dni: string;
      turno: 'manana' | 'tarde';
      aulas: string[];
    }>,
  };

  if (resolvedAuxiliares) {
    if (!fs.existsSync(resolvedAuxiliares)) {
      throw new Error('El archivo indicado en --auxiliares no existe.');
    }
    const raw = JSON.parse(fs.readFileSync(resolvedAuxiliares, 'utf8')) as {
      auxiliares?: AuxiliarJsonRecord[];
      asignaciones?: SectionAssign[];
    };
    const auxRows = Array.isArray(raw.auxiliares) ? raw.auxiliares : [];
    const auxAsigs = Array.isArray(raw.asignaciones) ? raw.asignaciones : [];

    const dniSeen = new Set<string>();
    const dniDupes = new Set<string>();
    const auxSecSet = new Set<string>();
    const turnos = { manana: 0, tarde: 0 };

    const normalizedAux = auxRows.map((a) => {
      const nombre = String(a.auxiliar || a.nombre || '').trim();
      const dni = String(a.dni || '').trim();
      if (dni) {
        if (dniSeen.has(dni)) dniDupes.add(dni);
        dniSeen.add(dni);
      }
      const turnoRaw = String(a.turno ?? '').trim().toLowerCase();
      const turno: 'manana' | 'tarde' = turnoRaw === 'tarde' ? 'tarde' : 'manana';
      turnos[turno]++;
      const aulas = auxAsigs
        .filter((r) => normalizeNameKey(String(r.auxiliar || '')) === normalizeNameKey(nombre))
        .map((r) => {
          const code = `${String(r.grado ?? '').trim()}${String(r.seccion ?? '').trim().toUpperCase()}`;
          auxSecSet.add(code);
          return code;
        })
        .sort();
      return { nombre, dni, turno, aulas };
    });

    auxiliaresSummary = {
      totalAuxiliares: normalizedAux.length,
      seccionesCubiertas: auxSecSet.size,
      seccionesFaltantes: [...expectedSections].filter((s) => !auxSecSet.has(s)).sort(),
      turnosNormalizados: turnos,
      duplicadosDni: [...dniDupes],
      auxiliares: normalizedAux,
    };
  }

  const report = {
    generatedAt: new Date().toISOString(),
    anio: args.anio,
    mode: args.apply ? 'apply' : 'dry-run',
    expectedSections: TOTAL_EXPECTED_SECTIONS,
    expectedStudents: TOTAL_EXPECTED_STUDENTS,
    adminPipCount: 1,
    totalAccesosConsolidado:
      docentesSummary.uniqueCount + auxiliaresSummary.totalAuxiliares + 1,
    docentes: {
      rawCount: docentesSummary.rawCount,
      uniqueCount: docentesSummary.uniqueCount,
      tutorCount: docentesSummary.tutorCount,
      soloDocenteCount: docentesSummary.soloDocenteCount,
      asignacionesCount: docentesSummary.asignacionesCount,
      tutoriasCount: docentesSummary.tutoriasCount,
      inglesNormalizados: docentesSummary.inglesNormalizados,
      seccionesCubiertas: docentesSummary.seccionesCubiertas,
      seccionesFaltantes: docentesSummary.seccionesFaltantes,
      observacionesNoBloqueantes: docentesSummary.observacionesNoBloqueantes,
    },
    auxiliares: {
      totalAuxiliares: auxiliaresSummary.totalAuxiliares,
      seccionesCubiertas: auxiliaresSummary.seccionesCubiertas,
      seccionesFaltantes: auxiliaresSummary.seccionesFaltantes,
      turnosNormalizados: auxiliaresSummary.turnosNormalizados,
      duplicadosDni: auxiliaresSummary.duplicadosDni,
    },
    comportamientoPolicy: behaviorPolicy,
    criteriosValidados: criteriosSummary,
  };

  console.log('=== Reporte consolidado Anexo N.° 3 (sin secretos) ===');
  console.log(`- Modo: ${args.apply ? 'APPLY' : 'DRY-RUN (por defecto, sin escribir en Redis)'}`);
  console.log(`- Referencia real: ${TOTAL_EXPECTED_SECTIONS} secciones / ${TOTAL_EXPECTED_STUDENTS} estudiantes`);
  if (resolvedDocentes) {
    console.log(
      `- Docentes: ${docentesSummary.uniqueCount} únicos (${docentesSummary.rawCount} base; ${docentesSummary.tutorCount} tutores, ${docentesSummary.soloDocenteCount} solo docente; ${docentesSummary.asignacionesCount} asignaciones; INGLES normalizados=${docentesSummary.inglesNormalizados}; secciones=${docentesSummary.seccionesCubiertas}/${TOTAL_EXPECTED_SECTIONS})`,
    );
    if (docentesSummary.observacionesNoBloqueantes.length > 0) {
      console.log(
        `- Observaciones no bloqueantes: ${docentesSummary.observacionesNoBloqueantes.join(' | ')}`,
      );
    }
  }
  if (resolvedAuxiliares) {
    console.log(
      `- Auxiliares: ${auxiliaresSummary.totalAuxiliares} (manana=${auxiliaresSummary.turnosNormalizados.manana}, tarde=${auxiliaresSummary.turnosNormalizados.tarde}; secciones=${auxiliaresSummary.seccionesCubiertas}/${TOTAL_EXPECTED_SECTIONS}; duplicados DNI=${auxiliaresSummary.duplicadosDni.length})`,
    );
  }
  console.log(`- Total accesos consolidado (con 1 Admin/PIP): ${report.totalAccesosConsolidado}`);
  console.log(
    `- Comportamiento: sustento obligatorio < ${behaviorPolicy.sustentoObligatorioSiMenorQue} | escala_confirmada=${behaviorPolicy.escalaConfirmada ?? 'null'} | estado=${behaviorPolicy.estadoDesempate}`,
  );
  console.log(`- Auditoría: ${behaviorPolicy.notaAuditoriaDesempate}`);

  if (!args.apply) {
    fs.mkdirSync(resolvedOutDir, { recursive: true });
    const outPath = path.join(resolvedOutDir, 'anexo3-consolidado-dry-run.json');
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`- Reporte dry-run guardado fuera de public/: ${path.basename(resolvedOutDir)}/anexo3-consolidado-dry-run.json`);
    console.log('- Upstash Redis NO fue modificado.');
    return;
  }

  // Explicit --apply ONLY
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) {
    throw new Error(
      'Para usar --apply debes configurar UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN en el entorno.',
    );
  }
  const redis = { url, token };

  if (!resolvedDocentes || !resolvedAuxiliares) {
    throw new Error(
      'Aplicado bloqueado: --apply consolidado requiere pasar --docentes y --auxiliares completos (nunca parciales).',
    );
  }
  if (docentesSummary.uniqueCount === 0 || auxiliaresSummary.totalAuxiliares === 0) {
    throw new Error(
      'Aplicado bloqueado: los archivos de docentes o auxiliares no contienen registros válidos.',
    );
  }
  if (
    docentesSummary.seccionesCubiertas !== TOTAL_EXPECTED_SECTIONS ||
    auxiliaresSummary.seccionesCubiertas !== TOTAL_EXPECTED_SECTIONS ||
    docentesSummary.seccionesFaltantes.length > 0 ||
    auxiliaresSummary.seccionesFaltantes.length > 0
  ) {
    throw new Error(
      `Aplicado bloqueado: se requiere cobertura exacta de ${TOTAL_EXPECTED_SECTIONS}/${TOTAL_EXPECTED_SECTIONS} aulas en docentes y auxiliares.`,
    );
  }
  if (auxiliaresSummary.duplicadosDni.length > 0) {
    throw new Error('Aplicado bloqueado: existen DNIs duplicados en auxiliares.');
  }
  if (criteriosSummary && criteriosSummary.sustentoMenorQue !== 14) {
    throw new Error(
      'Aplicado bloqueado: el umbral obligatorio de comportamiento debe permanecer en < 14.',
    );
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prevMeta = await upstashCommand<string | null>(redis, ['GET', ANEXO3_META_KEY]);
  if (prevMeta) {
    await upstashCommand(redis, [
      'SET',
      `sanramon:backup:${timestamp}:anexo3-consolidado`,
      prevMeta,
      'EX',
      String(BACKUP_TTL_SECONDS),
    ]);
  }
  const prevPolicy = await upstashCommand<string | null>(redis, ['GET', COMPORTAMIENTO_POLICY_KEY]);
  if (prevPolicy) {
    await upstashCommand(redis, [
      'SET',
      `sanramon:backup:${timestamp}:comportamiento-policy`,
      prevPolicy,
      'EX',
      String(BACKUP_TTL_SECONDS),
    ]);
  }

  await upstashCommand(redis, [
    'SET',
    COMPORTAMIENTO_POLICY_KEY,
    JSON.stringify(behaviorPolicy),
  ]);
  await upstashCommand(redis, [
    'SET',
    ANEXO3_META_KEY,
    JSON.stringify({
      ...report,
      docentesUnificados: docentesSummary.docentesUnificados,
      asignacionesNormalizadas: docentesSummary.asignacionesNormalizadas,
      auxiliares: auxiliaresSummary.auxiliares,
    }),
  ]);

  console.log('- APLICADO en Upstash Redis con respaldo previo de 30 días.');
  console.log('- No se alteraron notas del Bloque IV, respaldos previos, claves de acceso ni semáforo.');
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
