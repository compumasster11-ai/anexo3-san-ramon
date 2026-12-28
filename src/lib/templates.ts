import type {
  BulkProfilePayload,
  ClassroomConfig,
  ClassroomData,
  ComprensionLectoraOption,
  FrecuenciaItem,
  NivelEducativo,
  NivelLogro,
  SedeColegio,
  SituacionAfectaOption,
  StudentRecord,
  ViveConOption,
  ViveConSingle,
} from '../types';

export const SEDES: SedeColegio[] = [
  'Sede Chontapaccha',
  'Sede La Recoleta',
  'Turno Tarde Chontapaccha',
];

export const SEDE_DISPLAY_LABELS: Record<SedeColegio, string> = {
  'Sede Chontapaccha': 'Local Chontapaccha (Mañana)',
  'Sede La Recoleta': 'Sede La Recoleta',
  'Turno Tarde Chontapaccha': 'Turno Tarde Chontapaccha',
};

export function getSedeAndTurno(sede: SedeColegio): {
  sedeName: string;
  turno: string;
  displayLabel: string;
} {
  if (sede === 'Sede La Recoleta') {
    return {
      sedeName: 'Sede La Recoleta',
      turno: 'Mañana',
      displayLabel: 'Sede La Recoleta · Turno Mañana',
    };
  }
  if (sede === 'Turno Tarde Chontapaccha') {
    return {
      sedeName: 'Local Chontapaccha',
      turno: 'Tarde',
      displayLabel: 'Local Chontapaccha · Turno Tarde',
    };
  }
  return {
    sedeName: 'Local Chontapaccha',
    turno: 'Mañana',
    displayLabel: 'Local Chontapaccha · Turno Mañana',
  };
}

export function formatTutorSignature(rawTutor: string): {
  hasName: boolean;
  displayLine: string;
  cleanName: string;
} {
  const clean = String(rawTutor || '').trim().replace(/\s+/g, ' ');
  if (!clean) {
    return {
      hasName: false,
      displayLine: 'Prof. ___________________________',
      cleanName: '',
    };
  }
  const hasPrefix = /^(prof\.?|lic\.?|mg\.?|mag\.?|dr\.?|dra\.?|doc\.?|tutor(a)?)\s+/i.test(clean);
  return {
    hasName: true,
    displayLine: hasPrefix ? clean : `Prof. ${clean}`,
    cleanName: clean,
  };
}

export function matchesLocalBackupFilter(
  sede: SedeColegio,
  filter: 'Chontapaccha' | 'La Recoleta' | 'Todas'
): boolean {
  if (filter === 'Todas') return true;
  if (filter === 'La Recoleta') return sede === 'Sede La Recoleta';
  return sede === 'Sede Chontapaccha' || sede === 'Turno Tarde Chontapaccha';
}

/**
 * Población Estudiantil Año Escolar 2026 — I.E.E. "San Ramón" (Cajamarca, agosto 2026)
 * Total: 80 secciones · 2,516 estudiantes
 */
export const POBLACION_SAN_RAMON_2026: Record<
  SedeColegio,
  Record<string, Record<string, number>>
> = {
  'Sede Chontapaccha': {
    '1.° de Secundaria': {
      A: 28, B: 28, C: 28, D: 28, E: 29, F: 27,
      G: 27, H: 28, I: 27, J: 28, K: 28, L: 16,
    },
    '2.° de Secundaria': {
      A: 38, B: 38, C: 38, D: 39, E: 39, F: 38,
      G: 39, H: 37, I: 39, J: 36, K: 37,
    },
    '3.° de Secundaria': {
      A: 33, B: 34, C: 33, D: 32, E: 32, F: 32,
      G: 26, H: 31, I: 29, J: 30,
    },
    '4.° de Secundaria': {
      A: 33, B: 34, C: 33, D: 31, E: 31, F: 31,
      G: 32, H: 32, I: 35, J: 31,
    },
    '5.° de Secundaria': {
      A: 28, B: 29, C: 29, D: 27, E: 29, F: 26,
      G: 28, H: 27, I: 26, J: 23,
    },
  },
  'Sede La Recoleta': {
    '1.° de Secundaria': { M: 37, N: 37, O: 36, P: 37 },
    '2.° de Secundaria': { L: 37, M: 36, N: 34, O: 36, P: 39 },
    '3.° de Secundaria': { K: 24, L: 28, M: 26, N: 28, O: 26 },
    '4.° de Secundaria': { K: 43, L: 41, M: 45, N: 38 },
    '5.° de Secundaria': { K: 26, L: 29, M: 24, N: 22 },
  },
  'Turno Tarde Chontapaccha': {
    '1.° de Secundaria': { Q: 28, R: 28, S: 28, T: 28, U: 28 },
  },
};

export function getRealSectionsFor(
  sede: SedeColegio,
  grado: string
): Array<{ seccion: string; count: number }> {
  const byGrade = POBLACION_SAN_RAMON_2026[sede]?.[grado];
  if (!byGrade) return [];
  return Object.entries(byGrade).map(([seccion, count]) => ({ seccion, count }));
}

export function getExpectedStudentCount(
  sede: SedeColegio,
  grado: string,
  seccion: string
): number | null {
  const key = (seccion || '').trim().toUpperCase();
  const count = POBLACION_SAN_RAMON_2026[sede]?.[grado]?.[key];
  return typeof count === 'number' ? count : null;
}

export function getAllSectionsForSede(
  sede: SedeColegio
): Array<{ seccion: string; grades: string[]; firstGrade: string }> {
  const byGrades = POBLACION_SAN_RAMON_2026[sede];
  if (!byGrades) return [];
  const map = new Map<string, string[]>();
  for (const [grado, sections] of Object.entries(byGrades)) {
    for (const sec of Object.keys(sections)) {
      const existing = map.get(sec) || [];
      existing.push(grado);
      map.set(sec, existing);
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([seccion, grades]) => ({
      seccion,
      grades,
      firstGrade: grades[0],
    }));
}

export function formatGradesShort(grades: string[]): string {
  const nums = grades.map((g) => g.replace(/ de Secundaria/, '').trim());
  if (nums.length === 1) return `solo ${nums[0]}`;
  if (nums.length === 2) return `${nums[0]} y ${nums[1]}`;
  return `${nums[0]} a ${nums[nums.length - 1]}`;
}

export function getViveConMulti(student: Pick<StudentRecord, 'viveCon' | 'viveConMulti'>): ViveConSingle[] {
  if (Array.isArray(student.viveConMulti) && student.viveConMulti.length > 0) {
    return student.viveConMulti;
  }
  switch (student.viveCon) {
    case 'Madre y Padre':
      return ['Madre', 'Padre'];
    case 'Madre':
      return ['Madre'];
    case 'Padre':
      return ['Padre'];
    case 'Otro familiar o cuidador':
    default:
      return ['Otro familiar o cuidador'];
  }
}

export function viveConFromMulti(list: ViveConSingle[]): ViveConOption {
  const hasMadre = list.includes('Madre');
  const hasPadre = list.includes('Padre');
  if (hasMadre && hasPadre) return 'Madre y Padre';
  if (hasMadre) return 'Madre';
  if (hasPadre) return 'Padre';
  return 'Otro familiar o cuidador';
}

export const AREAS_OFICIALES_ANEXO_3: string[] = [
  'Matemática',
  'Comunicación',
  'Personal Social',
  'Ciencia y Tecnología',
  'Inglés',
  'Arte',
  'Educación Física',
  'Otras',
];

export const NIVELES: NivelEducativo[] = ['Secundaria'];

export const GRADOS_POR_NIVEL: Record<NivelEducativo, string[]> = {
  Secundaria: [
    '1.° de Secundaria',
    '2.° de Secundaria',
    '3.° de Secundaria',
    '4.° de Secundaria',
    '5.° de Secundaria',
  ],
};

export const AREAS_POR_NIVEL: Record<NivelEducativo, string[]> = {
  Secundaria: [
    'Matemática',
    'Comunicación',
    'Ciencias Sociales',
    'Desarrollo Personal, Ciudadanía y Cívica',
    'Ciencia y Tecnología',
    'Inglés como lengua extranjera',
    'Arte y Cultura',
    'Educación Física',
    'Educación Religiosa',
    'Educación para el Trabajo',
    'Otras',
  ],
};

export const NOTA_LABELS: Record<NivelLogro, string> = {
  AD: 'AD - Logro destacado',
  A: 'A - Logro esperado',
  B: 'B - En proceso',
  C: 'C - En inicio',
};

export const AREA_DESCRIPTIONS: Record<string, Record<NivelLogro, string>> = {
  Matemática: {
    AD: 'Resuelve problemas complejos con autonomía, argumenta estrategias y propone modelos matemáticos en situaciones reales.',
    A: 'Representa relaciones y resuelve problemas con números racionales, regularidades y formas geométricas de manera pertinente.',
    B: 'Comprende el enunciado de los problemas y plantea estrategias básicas, requiriendo acompañamiento en la justificación de sus procedimientos.',
    C: 'Requiere apoyo continuo para interpretar datos, seleccionar operaciones básicas y verificar resultados en problemas cotidianos.',
  },
  Comunicación: {
    AD: 'Lee comprensivamente diversos tipos de texto evaluando intención y contexto; redacta textos coherentes y expone con solvencia.',
    A: 'Identifica información relevante e ideas principales en textos escritos; produce textos claros respetando la estructura y ortografía.',
    B: 'Obtiene información explícita en textos sencillos y redacta ideas breves, pero requiere reforzar coherencia y uso de conectores.',
    C: 'Presenta dificultades para inferir el propósito de los textos y organizar párrafos coherentes; requiere lectura guiada frecuente.',
  },
  'Ciencias Sociales': {
    AD: 'Analiza críticamente procesos históricos y problemáticas territoriales usando diversas fuentes con rigor argumentativo.',
    A: 'Explica hechos históricos, procesos geográficos y económicos vinculándolos con el contexto local y nacional.',
    B: 'Reconoce hechos principales y ubicaciones geográficas, aunque requiere guía para comparar fuentes y argumentar causas.',
    C: 'Necesita acompañamiento permanente para secuenciar procesos históricos y comprender relaciones básicas del espacio geográfico.',
  },
  'Desarrollo Personal, Ciudadanía y Cívica': {
    AD: 'Demuestra liderazgo ético, autorregulación emocional y promueve acuerdos democráticos en favor del bien común.',
    A: 'Construye su identidad con respeto, dialoga asertivamente y cumple las normas de convivencia escolar.',
    B: 'Reconoce sus emociones y deberes ciudadanos, aunque en ocasiones requiere orientación para resolver conflictos con empatía.',
    C: 'Requiere acompañamiento cercano para autorregular sus emociones y participar activamente en acuerdos de convivencia.',
  },
  'Ciencia y Tecnología': {
    AD: 'Diseña indagaciones rigurosas, formula hipótesis verificables y explica fenómenos científicos con vocabulario preciso.',
    A: 'Formula preguntas investigables, recoge evidencias en experiencias guiadas y explica conceptos científicos básicos.',
    B: 'Identifica variables observables y describe fenómenos cotidianos, requiriendo apoyo para interpretar datos y elaborar conclusiones.',
    C: 'Necesita guía directa para seguir procedimientos de indagación y relacionar causas con efectos en fenómenos naturales.',
  },
  Inglés: {
    AD: 'Comprende y produce diálogos y textos breves con fluidez, vocabulario variado y pronunciación adecuada al grado.',
    A: 'Identifica información específica en textos sencillos y elabora oraciones coherentes usando estructuras básicas del idioma.',
    B: 'Reconoce vocabulario cotidiano y frases familiares, necesitando práctica adicional en comprensión auditiva y escritura.',
    C: 'Requiere refuerzo sistemático de vocabulario esencial y estructuras simples para comprender consignas básicas.',
  },
  'Arte y Cultura': {
    AD: 'Crea propuestas artísticas originales integrando diversos lenguajes y valora críticamente manifestaciones culturales locales.',
    A: 'Aplica técnicas artísticas con creatividad y aprecia las expresiones culturales de Cajamarca y del país.',
    B: 'Participa en proyectos creativos siguiendo indicaciones, con margen para profundizar su expresión personal.',
    C: 'Requiere motivación constante y guía paso a paso para concluir producciones artísticas y expresarse con seguridad.',
  },
  'Educación Física': {
    AD: 'Domina habilidades motrices, lidera actividades grupales y promueve hábitos saludables con juego limpio.',
    A: 'Ejecuta actividades físicas con coordinación, respeta reglas de juego y cuida su bienestar corporal.',
    B: 'Participa en las rutinas motrices y juegos colectivos, aunque requiere constancia para mejorar resistencia y coordinación.',
    C: 'Necesita motivación y ejercicios graduales para participar de manera activa y segura en las sesiones.',
  },
  'Educación para el Trabajo': {
    AD: 'Desarrolla propuestas de emprendimiento viables, gestiona recursos con eficiencia y trabaja en equipo con iniciativa.',
    A: 'Planifica y ejecuta proyectos productivos básicos demostrando responsabilidad en el uso de herramientas y materiales.',
    B: 'Cumple tareas asignadas dentro del equipo, requiriendo acompañamiento para organizar cronogramas y prototipos.',
    C: 'Necesita seguimiento cercano para comprender las etapas de un proyecto y sostener su participación en equipo.',
  },
  'Educación Religiosa': {
    AD: 'Reflexiona con profundidad sobre valores éticos y espirituales, evidenciando solidaridad activa en la comunidad educativa.',
    A: 'Comprende y practica valores de respeto, empatía y solidaridad en su convivencia diaria.',
    B: 'Participa en espacios de reflexión y reconoce valores básicos, requiriendo acompañamiento para llevarlos a la práctica.',
    C: 'Necesita acompañamiento orientador para interiorizar normas de respeto y actitudes solidarias.',
  },
  'Personal Social': {
    AD: 'Actúa con autonomía, expresa sus emociones adecuadamente y promueve la convivencia armónica en el aula.',
    A: 'Reconoce sus cualidades, respeta normas acordadas y convive positivamente con sus compañeros.',
    B: 'Requiere recordatorios ocasionales para compartir materiales, escuchar turnos y manejar frustraciones.',
    C: 'Necesita acompañamiento afectivo constante para integrarse al grupo y seguir acuerdos básicos.',
  },
  Psicomotriz: {
    AD: 'Realiza movimientos coordinados con equilibrio, precisión y seguridad en actividades lúdicas y gráficas.',
    A: 'Explora sus posibilidades motrices con autonomía y mantiene buena coordinación en juegos y trazos.',
    B: 'Avanza en coordinación motora gruesa y fina, requiriendo ejercicios guiados de equilibrio y precisión.',
    C: 'Necesita actividades psicomotoras personalizadas y apoyo cercano para ganar confianza corporal.',
  },
  'Castellano como segunda lengua': {
    AD: 'Se comunica oralmente con fluidez en diversas situaciones cotidianas del entorno escolar.',
    A: 'Comprende consignas usuales y responde con claridad utilizando expresiones cotidianas.',
    B: 'Entiende indicaciones frecuentes y utiliza palabras clave, requiriendo mayor práctica oral.',
    C: 'Requiere acompañamiento visual y repetición pausada para incorporar vocabulario básico.',
  },
  Arte: {
    AD: 'Crea propuestas artísticas originales integrando diversos lenguajes y valora críticamente manifestaciones culturales locales.',
    A: 'Aplica técnicas artísticas con creatividad y aprecia las expresiones culturales de Cajamarca y del país.',
    B: 'Participa en proyectos creativos siguiendo indicaciones, con margen para profundizar su expresión personal.',
    C: 'Requiere motivación constante y guía paso a paso para concluir producciones artísticas y expresarse con seguridad.',
  },
  Otras: {
    AD: 'Destaca de manera sobresaliente en las áreas complementarias y proyectos institucionales asignados.',
    A: 'Cumple satisfactoriamente con las competencias esperadas en las demás áreas curriculares del grado.',
    B: 'Muestra avances en las áreas complementarias; se recomienda acompañamiento para sostener su ritmo de trabajo.',
    C: 'Requiere apoyo continuo en las actividades y proyectos de las demás áreas curriculares.',
  },
};

const AREA_DESCRIPTION_ALIASES: Record<string, string> = {
  'Inglés como lengua extranjera': 'Inglés',
  'Arte y Cultura': 'Arte',
  'Educación para el Trabajo': 'Otras',
  'Educación Religiosa': 'Otras',
};

export function getAreaDefaultDescription(area: string, nota: NivelLogro): string {
  const canonicalKey = AREA_DESCRIPTION_ALIASES[area] ?? area;
  const byArea = AREA_DESCRIPTIONS[area] ?? AREA_DESCRIPTIONS[canonicalKey];
  if (byArea && byArea[nota]) return byArea[nota];
  if (nota === 'AD') return 'Demuestra dominio sobresaliente de las competencias del área, aplicando sus aprendizajes con autonomía y creatividad.';
  if (nota === 'A') return 'Alcanza los aprendizajes esperados del grado, aplicando conocimientos y habilidades de forma pertinente.';
  if (nota === 'B') return 'Muestra avances en las competencias del área, requiriendo acompañamiento pedagógico para consolidar sus logros.';
  return 'Evidencia progreso inicial en el área; requiere apoyo continuo y estrategias diferenciadas.';
}

export const BULK_PROFILE_PRESETS: Record<NivelLogro, BulkProfilePayload> = {
  AD: {
    nota: 'AD',
    comprensionLectora: 'Logrado',
    conductaNota: 'AD',
    conductaPuntaje: '18',
    conductaDescripcion: 'Evidencia un comportamiento ejemplar, iniciativa positiva y respeto constante hacia la comunidad educativa.',
    asistencia: 'Siempre',
    viveCon: 'Madre y Padre',
    participacionFamilia: 'Siempre',
    comunicacionFamilia: 'Siempre',
    apoyoFamilia: 'Siempre',
    situacionAfecta: 'No ha sido afectado',
    fortalezas:
      '• Demuestra alto compromiso académico, autonomía y responsabilidad en sus deberes.\n• Lidera positivamente el trabajo colaborativo y contribuye a un clima de respeto.\n• Muestra curiosidad intelectual y participa con argumentos sólidos en clase.',
    debilidades:
      '• No presenta necesidades emocionales, físicas ni de aprendizaje que requieran atención especial.\n• Se sugiere proponer retos de mayor profundidad para sostener su motivación.',
    relacionCompaneros:
      '• Mantiene una convivencia armónica, solidaria y respetuosa con todos sus compañeros en el aula y en los recreos.',
    barreraEducativa: 'Ninguna identificada.',
    apoyoRequerido: 'Enriquecimiento pedagógico y actividades de liderazgo estudiantil.',
    recomendaciones:
      '• Continuar estimulando su autonomía, pensamiento crítico y participación en proyectos interdisciplinarios.\n• Fortalecer sus habilidades de liderazgo y trabajo en equipo durante el nuevo grado.',
    usarDescripcionPorArea: true,
  },
  A: {
    nota: 'A',
    comprensionLectora: 'Logrado',
    conductaNota: 'A',
    conductaPuntaje: '16',
    conductaDescripcion: 'Comportamiento adecuado, acorde a las normas de convivencia escolar acordadas en el aula.',
    asistencia: 'Siempre',
    viveCon: 'Madre y Padre',
    participacionFamilia: 'Siempre',
    comunicacionFamilia: 'Siempre',
    apoyoFamilia: 'Siempre',
    situacionAfecta: 'No ha sido afectado',
    fortalezas:
      '• Mantiene en orden sus cuadernos y cumple oportunamente con las actividades asignadas.\n• Su actitud solidaria y respetuosa contribuye a la buena convivencia del grupo.\n• Estas fortalezas constituyen una base sólida para afrontar el siguiente grado.',
    debilidades:
      '• No presenta necesidades emocionales, físicas ni de aprendizaje que requieran atención especial.\n• No requiere apoyos adicionales a los brindados regularmente en el aula.\n• Se sugiere seguir estimulando su autonomía y expresión oral.',
    relacionCompaneros:
      '• Mantiene una relación respetuosa y colaborativa con sus compañeros en el aula, los recreos y las actividades institucionales.',
    barreraEducativa: 'Ninguna identificada.',
    apoyoRequerido: 'Acompañamiento pedagógico regular en el aula.',
    recomendaciones:
      '• Consolidar hábitos de estudio autónomo y planificación del tiempo escolar.\n• Fomentar su participación activa en debates, exposiciones y actividades colaborativas.',
    usarDescripcionPorArea: true,
  },
  B: {
    nota: 'B',
    comprensionLectora: 'En proceso',
    conductaNota: 'A',
    conductaPuntaje: '14',
    conductaDescripcion: 'Muestra trato respetuoso, aunque requiere recordatorios ocasionales para sostener la atención y normas del aula.',
    asistencia: 'Ocasionalmente',
    viveCon: 'Madre y Padre',
    participacionFamilia: 'Ocasionalmente',
    comunicacionFamilia: 'Ocasionalmente',
    apoyoFamilia: 'Ocasionalmente',
    situacionAfecta: 'No ha sido afectado',
    fortalezas:
      '• Participa con disposición cuando recibe orientación cercana del docente.\n• Muestra trato cordial hacia sus compañeros y acepta retroalimentación constructiva.',
    debilidades:
      '• Requiere reforzar hábitos de organización escolar y entrega puntual de actividades.\n• Necesita seguimiento en la comprensión de consignas extensas y resolución autónoma.',
    relacionCompaneros:
      '• Se integra gradualmente al grupo; responde favorablemente al trabajo en parejas o equipos pequeños.',
    barreraEducativa: 'Ritmo de aprendizaje que requiere retroalimentación paso a paso y refuerzo de hábitos de estudio.',
    apoyoRequerido: 'Acompañamiento pedagógico focalizado, rúbricas claras y mayor comunicación con la familia.',
    recomendaciones:
      '• Establecer un horario de estudio en casa supervisado por la familia.\n• Brindar retroalimentación formativa frecuente y dividir tareas complejas en pasos concretos.\n• Programar reuniones periódicas de seguimiento con el PPFF.',
    usarDescripcionPorArea: true,
  },
  C: {
    nota: 'C',
    comprensionLectora: 'En inicio',
    conductaNota: 'B',
    conductaPuntaje: '12',
    conductaDescripcion: 'Requiere acompañamiento constante para mantener la concentración y cumplir con los acuerdos de convivencia.',
    asistencia: 'Ocasionalmente',
    viveCon: 'Madre y Padre',
    participacionFamilia: 'Casi Nunca',
    comunicacionFamilia: 'Ocasionalmente',
    apoyoFamilia: 'Casi Nunca',
    situacionAfecta: 'Sí, en relación con sus aprendizajes',
    fortalezas:
      '• Demuestra receptividad afectiva cuando se le brinda trato cercano e individualizado.\n• Muestra avances en actividades prácticas y visuales.',
    debilidades:
      '• Presenta vacíos previos en competencias básicas de lectura y resolución de problemas.\n• Requiere apoyo continuo para iniciar y culminar actividades de forma independiente.',
    relacionCompaneros:
      '• Requiere mediación docente ocasional para participar activamente en dinámicas grupales y expresar sus ideas.',
    barreraEducativa: 'Brecha en competencias básicas previas y escaso acompañamiento escolar en el hogar.',
    apoyoRequerido: 'Plan de refuerzo escolar individualizado, material concreto/visual y compromiso formal con la familia.',
    recomendaciones:
      '• Derivar al programa de refuerzo escolar desde el inicio del periodo lectivo.\n• Implementar adaptaciones metodológicas y seguimiento semanal de asistencia y evidencias.\n• Coordinar activamente con el área de Tutoría y el PPFF.',
    usarDescripcionPorArea: true,
  },
};

export function createStudentId(index: number): string {
  return `est_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createStudentFromProfile(
  name: string,
  edad: string,
  areas: string[],
  profile: BulkProfilePayload,
  index: number,
  hermanos = '',
  contacto = ''
): StudentRecord {
  const areasLogros: Record<string, { nota: NivelLogro; descripcion: string }> = {};
  for (const area of areas) {
    areasLogros[area] = {
      nota: profile.nota,
      descripcion: profile.usarDescripcionPorArea
        ? getAreaDefaultDescription(area, profile.nota)
        : `Alcanza nivel ${profile.nota}.`,
    };
  }
  return {
    id: createStudentId(index),
    name: name.trim(),
    edad: edad.trim(),
    hermanos: hermanos.trim(),
    contacto: contacto.trim(),
    viveCon: profile.viveCon,
    viveConMulti:
      profile.viveCon === 'Madre y Padre'
        ? ['Madre', 'Padre']
        : profile.viveCon === 'Madre'
        ? ['Madre']
        : profile.viveCon === 'Padre'
        ? ['Padre']
        : ['Otro familiar o cuidador'],
    viveConObs:
      profile.viveCon === 'Madre y Padre'
        ? 'Vive con su madre y su padre.'
        : `Vive con: ${profile.viveCon}.`,
    participacionFamilia: profile.participacionFamilia,
    participacionObs:
      profile.participacionFamilia === 'Siempre'
        ? 'Asiste y participa activamente en la vida escolar.'
        : profile.participacionFamilia === 'Ocasionalmente'
        ? 'Participa en algunas convocatorias del aula.'
        : 'Poca participación en reuniones y actividades.',
    comunicacionFamilia: profile.comunicacionFamilia,
    comunicacionObs:
      profile.comunicacionFamilia === 'Siempre'
        ? 'Comunicación fluida durante el año escolar.'
        : 'Se sugiere fortalecer canales de comunicación.',
    situacionAfecta: profile.situacionAfecta,
    situacionAfectaObs:
      profile.situacionAfecta === 'No ha sido afectado'
        ? 'No se observaron situaciones que afecten su desempeño.'
        : 'Requiere seguimiento y contención socioemocional.',
    apoyoFamilia: profile.apoyoFamilia,
    apoyoFamiliaObs:
      profile.apoyoFamilia === 'Siempre'
        ? 'Acompaña su aprendizaje en casa.'
        : 'Requiere mayor supervisión de tareas en el hogar.',
    fortalezas: profile.fortalezas,
    debilidades: profile.debilidades,
    relacionCompaneros: profile.relacionCompaneros,
    comprensionLectora: profile.comprensionLectora,
    areasLogros,
    asisteRegularmente: profile.asistencia,
    asisteObs:
      profile.asistencia === 'Siempre'
        ? 'Registra asistencia completa o casi completa.'
        : 'Presenta inasistencias esporádicas que requieren seguimiento.',
    llegaPuntualmente: profile.asistencia,
    puntualObs:
      profile.asistencia === 'Siempre'
        ? 'Sin dificultades de puntualidad.'
        : 'Se recomienda reforzar el ingreso puntual.',
    justificaFaltas: profile.asistencia,
    justificaObs:
      profile.asistencia === 'Siempre'
        ? 'Justifica oportunamente cuando es necesario.'
        : 'Se solicita justificar oportunamente las inasistencias.',
    conductaNota: profile.conductaNota,
    conductaPuntaje: profile.conductaPuntaje,
    conductaDescripcion: profile.conductaDescripcion,
    barreraEducativa: profile.barreraEducativa,
    apoyoRequerido: profile.apoyoRequerido,
    recomendaciones: profile.recomendaciones,
    personalizado: false,
  };
}

export function applyProfileToStudent(
  student: StudentRecord,
  areas: string[],
  profile: BulkProfilePayload
): StudentRecord {
  const updatedAreas: Record<string, { nota: NivelLogro; descripcion: string }> = {};
  for (const area of areas) {
    updatedAreas[area] = {
      nota: profile.nota,
      descripcion: profile.usarDescripcionPorArea
        ? getAreaDefaultDescription(area, profile.nota)
        : `Nivel ${NOTA_LABELS[profile.nota]}.`,
    };
  }
  return {
    ...student,
    viveCon: profile.viveCon,
    viveConMulti:
      profile.viveCon === 'Madre y Padre'
        ? ['Madre', 'Padre']
        : profile.viveCon === 'Madre'
        ? ['Madre']
        : profile.viveCon === 'Padre'
        ? ['Padre']
        : ['Otro familiar o cuidador'],
    viveConObs:
      profile.viveCon === 'Madre y Padre'
        ? 'Vive con su madre y su padre.'
        : `Vive con: ${profile.viveCon}.`,
    participacionFamilia: profile.participacionFamilia,
    participacionObs:
      profile.participacionFamilia === 'Siempre'
        ? 'Asiste y participa activamente en la vida escolar.'
        : profile.participacionFamilia === 'Ocasionalmente'
        ? 'Participa en algunas convocatorias del aula.'
        : 'Poca participación en reuniones y actividades.',
    comunicacionFamilia: profile.comunicacionFamilia,
    comunicacionObs:
      profile.comunicacionFamilia === 'Siempre'
        ? 'Comunicación fluida durante el año escolar.'
        : 'Se sugiere fortalecer canales de comunicación.',
    situacionAfecta: profile.situacionAfecta,
    situacionAfectaObs:
      profile.situacionAfecta === 'No ha sido afectado'
        ? 'No se observaron situaciones que afecten su desempeño.'
        : 'Requiere seguimiento y contención socioemocional.',
    apoyoFamilia: profile.apoyoFamilia,
    apoyoFamiliaObs:
      profile.apoyoFamilia === 'Siempre'
        ? 'Acompaña su aprendizaje en casa.'
        : 'Requiere mayor supervisión de tareas en el hogar.',
    fortalezas: profile.fortalezas,
    debilidades: profile.debilidades,
    relacionCompaneros: profile.relacionCompaneros,
    comprensionLectora: profile.comprensionLectora,
    areasLogros: updatedAreas,
    asisteRegularmente: profile.asistencia,
    asisteObs:
      profile.asistencia === 'Siempre'
        ? 'Registra asistencia completa o casi completa.'
        : 'Presenta inasistencias esporádicas que requieren seguimiento.',
    llegaPuntualmente: profile.asistencia,
    puntualObs:
      profile.asistencia === 'Siempre'
        ? 'Sin dificultades de puntualidad.'
        : 'Se recomienda reforzar el ingreso puntual.',
    justificaFaltas: profile.asistencia,
    justificaObs:
      profile.asistencia === 'Siempre'
        ? 'Justifica oportunamente cuando es necesario.'
        : 'Se solicita justificar oportunamente las inasistencias.',
    conductaNota: profile.conductaNota,
    conductaPuntaje: profile.conductaPuntaje,
    conductaDescripcion: profile.conductaDescripcion,
    barreraEducativa: profile.barreraEducativa,
    apoyoRequerido: profile.apoyoRequerido,
    recomendaciones: profile.recomendaciones,
    personalizado: false,
  };
}

export function slugifyClassroomId(config: ClassroomConfig): string {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  const id = `${clean(config.sede)}_${clean(config.anio)}_${clean(config.grado)}_${clean(config.seccion || 'a')}`;
  return id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 76) || `aula_${Date.now()}`;
}

export function createDefaultClassroom(): ClassroomData {
  const config: ClassroomConfig = {
    sede: 'Sede Chontapaccha',
    nivel: 'Secundaria',
    anio: '2026',
    grado: '3.° de Secundaria',
    seccion: 'A',
    tutor: '',
    areasSeleccionadas: [...AREAS_POR_NIVEL.Secundaria],
  };
  return {
    id: slugifyClassroomId(config),
    config,
    students: [],
    updatedAt: new Date().toISOString(),
  };
}

export const SAMPLE_STUDENTS_RAW = [
  'AGUILAR QUISPE, María Fernanda, 14',
  'BARRANTES LÓPEZ, Carlos Daniel, 14',
  'CASTAÑEDA SALAS, Lucía Valentina, 13',
  'DÍAZ HUAMÁN, Jorge Luis, 14',
  'ESPINOZA VERA, Sofía Alejandra, 14',
  'FLORES MENDOZA, Diego Armando, 13',
  'GÁLVEZ TORRES, Camila Andrea, 14',
  'HUAMÁN CCAPA, Luis Alberto, 14',
].join('\n');

export interface ParsedStudentLine {
  name: string;
  edad: string;
  hermanos: string;
  contacto: string;
  conQuienVive: string;
  comprensionLectora: ComprensionLectoraOption | '';
  asisteRegularmente: FrecuenciaItem | '';
  conductaPuntaje: string;
  criteriosResumen: string;
  calificativosResumen: string;
  areasLogros: Record<string, { nota: NivelLogro; descripcion: string }>;
}

const AREA_ALIAS_MAP: Array<{ re: RegExp; canonical: string }> = [
  { re: /^(mat|mate|matematica|matematicas)$/i, canonical: 'Matemática' },
  { re: /^(com|comu|comunicacion)$/i, canonical: 'Comunicación' },
  { re: /^(ps|pers|personal social|dpcc|ccss|ciencias sociales)$/i, canonical: 'Personal Social' },
  { re: /^(cyt|cta|ciencia|ciencia y tecnologia)$/i, canonical: 'Ciencia y Tecnología' },
  { re: /^(ing|ingles|ingles como lengua extranjera)$/i, canonical: 'Inglés como lengua extranjera' },
  { re: /^(art|arte|arte y cultura)$/i, canonical: 'Arte y Cultura' },
  { re: /^(ef|ed fisica|educacion fisica)$/i, canonical: 'Educación Física' },
  { re: /^(otr|otras|rel|erel|religion|ept|educacion para el trabajo|tutoria)$/i, canonical: 'Otras' },
];

const VIVE_CON_RE =
  /\b(madre|padre|mam[aá]|pap[aá]|abuel[ao]|t[ií][ao]|herman[ao]s?|padrastro|madrastra|apoderad[ao]|tutor[ao]?|cuidador[ao]?|solo|sola|familiar)\b/i;

const HERMANO_PREFIX_RE = /^(herman[ao]s?|hermanos?\s*\/?\s*lugar)\s*:/i;
const CRITERIOS_RE = /(?:^|\s|·)(cl|lectura|asist\.?|asistencia|cond\.?|conducta)\s*[:=]|\/\s*20\b/i;
const CALIFICATIVOS_COUNT_RE = /\b(AD|A|B|C)\s*:\s*\d+\b/gi;
const CALIFICATIVOS_AREA_RE = /([A-Za-zÁÉÍÓÚÜÑáéíóúüñ.\s]{2,35}?)\s*[:=]\s*(AD|A|B|C)\b/gi;

function isPhoneToken(value: string): boolean {
  const digits = value.replace(/[\s\-().+]/g, '');
  return /^9\d{8}$/.test(digits) || (/^\d{9,11}$/.test(digits) && digits.includes('9'));
}

function isAgeToken(value: string): boolean {
  if (!/^\d{1,2}$/.test(value)) return false;
  const n = Number(value);
  return n >= 5 && n <= 25;
}

function resolveCanonicalArea(raw: string, validAreas: string[] = []): string | null {
  const norm = raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!norm) return null;
  for (const area of validAreas) {
    const aNorm = area
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (aNorm === norm || aNorm.startsWith(norm)) return area;
  }
  for (const alias of AREA_ALIAS_MAP) {
    if (alias.re.test(norm)) return alias.canonical;
  }
  return null;
}

export function parseViveConFields(conQuienViveRaw: string): {
  conQuienVive: string;
  viveCon: ViveConOption;
  viveConMulti: ViveConSingle[];
  viveConObs: string;
} {
  const text = conQuienViveRaw.trim();
  if (!text) {
    return {
      conQuienVive: '',
      viveCon: '' as ViveConOption,
      viveConMulti: [],
      viveConObs: '',
    };
  }
  const hasMadre = /\b(madre|mam[aá])\b/i.test(text);
  const hasPadre = /\b(padre|pap[aá])\b/i.test(text);
  const hasOtro =
    /\b(t[ií][ao]|abuel[ao]|herman[ao]s?|cuidador[ao]?|tutor[ao]?|apoderad[ao]|padrastro|madrastra|familiar|solo|sola|otro)\b/i.test(
      text
    );

  const viveConMulti: ViveConSingle[] = [];
  if (hasMadre) viveConMulti.push('Madre');
  if (hasPadre) viveConMulti.push('Padre');
  if (hasOtro || (!hasMadre && !hasPadre)) viveConMulti.push('Otro familiar o cuidador');

  const viveCon: ViveConOption =
    hasMadre && hasPadre
      ? 'Madre y Padre'
      : hasMadre
      ? 'Madre'
      : hasPadre
      ? 'Padre'
      : 'Otro familiar o cuidador';

  return {
    conQuienVive: text,
    viveCon,
    viveConMulti,
    viveConObs: `Vive con: ${text}.`,
  };
}

function parseCriteriosToken(text: string): {
  comprensionLectora: ComprensionLectoraOption | '';
  asisteRegularmente: FrecuenciaItem | '';
  conductaPuntaje: string;
  resumen: string;
} {
  let comprensionLectora: ComprensionLectoraOption | '' = '';
  let asisteRegularmente: FrecuenciaItem | '' = '';
  let conductaPuntaje = '';

  if (/en\s+inicio/i.test(text)) comprensionLectora = 'En inicio';
  else if (/en\s+proceso/i.test(text)) comprensionLectora = 'En proceso';
  else if (/logrado/i.test(text)) comprensionLectora = 'Logrado';

  if (/casi\s+nunca/i.test(text)) asisteRegularmente = 'Casi Nunca';
  else if (/ocasionalmente/i.test(text)) asisteRegularmente = 'Ocasionalmente';
  else if (/siempre/i.test(text)) asisteRegularmente = 'Siempre';

  const condMatch =
    text.match(/(?:cond\.?|conducta)\s*[:=]?\s*(\d{1,2}(?:[.,]\d)?)(?:\s*\/\s*20)?/i) ||
    text.match(/\b(\d{1,2}(?:[.,]\d)?)\s*\/\s*20\b/);
  if (condMatch) {
    const score = Number(condMatch[1].replace(',', '.'));
    if (Number.isFinite(score) && score >= 0 && score <= 20) {
      conductaPuntaje = condMatch[1].replace(',', '.');
    }
  }

  return {
    comprensionLectora,
    asisteRegularmente,
    conductaPuntaje,
    resumen: text.trim(),
  };
}

function parseCalificativosToken(
  text: string,
  validAreas: string[] = []
): {
  resumen: string;
  areasLogros: Record<string, { nota: NivelLogro; descripcion: string }>;
} {
  const trimmed = text.trim();
  const areasLogros: Record<string, { nota: NivelLogro; descripcion: string }> = {};
  if (!trimmed) return { resumen: '', areasLogros };

  // Extract explicit area:nota pairs (e.g. "Matemática:AD", "Mat:A")
  CALIFICATIVOS_AREA_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CALIFICATIVOS_AREA_RE.exec(trimmed)) !== null) {
    const rawArea = m[1].trim();
    const nota = m[2].toUpperCase() as NivelLogro;
    if (/^(AD|A|B|C|CL|COND|ASIST)$/i.test(rawArea)) continue;
    const canonical = resolveCanonicalArea(rawArea, validAreas);
    if (canonical) {
      areasLogros[canonical] = { nota, descripcion: '' };
    }
  }

  return {
    resumen: trimmed,
    areasLogros,
  };
}

function isCalificativosToken(value: string): boolean {
  const t = value.trim();
  if (!t) return false;
  CALIFICATIVOS_COUNT_RE.lastIndex = 0;
  if (CALIFICATIVOS_COUNT_RE.test(t)) return true;
  CALIFICATIVOS_AREA_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CALIFICATIVOS_AREA_RE.exec(t)) !== null) {
    const canonical = resolveCanonicalArea(m[1]);
    if (canonical) return true;
  }
  return false;
}

export function createStudentFromParsedLine(
  parsed: ParsedStudentLine,
  index: number
): StudentRecord {
  const viveInfo = parseViveConFields(parsed.conQuienVive);
  const condNum = Number(String(parsed.conductaPuntaje || '').replace(',', '.'));
  const requiereSustentoConducta =
    Boolean(parsed.conductaPuntaje.trim()) && Number.isFinite(condNum) && condNum < 14;

  const porArea = Object.entries(parsed.areasLogros).map(([area, entry]) => ({
    area,
    nota: entry.nota,
  }));
  const hasCriterios = Boolean(
    parsed.criteriosResumen ||
      parsed.comprensionLectora ||
      parsed.asisteRegularmente ||
      parsed.conductaPuntaje
  );
  const hasCalificativos = Boolean(parsed.calificativosResumen || porArea.length > 0);

  return {
    id: createStudentId(index),
    name: parsed.name.trim(),
    edad: parsed.edad.trim(),
    hermanos: parsed.hermanos.trim(),
    contacto: parsed.contacto.trim(),
    conQuienVive: viveInfo.conQuienVive,
    viveCon: viveInfo.viveCon,
    viveConMulti: viveInfo.viveConMulti,
    viveConObs: viveInfo.viveConObs,
    participacionFamilia: '' as FrecuenciaItem,
    participacionObs: '',
    comunicacionFamilia: '' as FrecuenciaItem,
    comunicacionObs: '',
    situacionAfecta: '' as SituacionAfectaOption,
    situacionAfectaObs: '',
    apoyoFamilia: '' as FrecuenciaItem,
    apoyoFamiliaObs: '',
    fortalezas: '',
    debilidades: '',
    relacionCompaneros: '',
    comprensionLectora: parsed.comprensionLectora as ComprensionLectoraOption,
    areasLogros: parsed.areasLogros,
    asisteRegularmente: parsed.asisteRegularmente as FrecuenciaItem,
    asisteObs: '',
    llegaPuntualmente: '' as FrecuenciaItem,
    puntualObs: '',
    justificaFaltas: '' as FrecuenciaItem,
    justificaObs: '',
    conductaNota: '' as NivelLogro,
    conductaPuntaje: parsed.conductaPuntaje,
    conductaDescripcion: '',
    barreraEducativa: '',
    apoyoRequerido: '',
    recomendaciones: '',
    ...(hasCriterios
      ? {
          criterios: {
            resumen: parsed.criteriosResumen,
            comprensionLectora: parsed.comprensionLectora,
            asistencia: parsed.asisteRegularmente,
            conductaPuntaje: parsed.conductaPuntaje,
            requiereSustentoConducta,
          },
        }
      : {}),
    ...(hasCalificativos
      ? {
          calificativos: {
            resumen: parsed.calificativosResumen,
            areasCount: porArea.length,
            porArea,
          },
        }
      : {}),
    personalizado: false,
  };
}

export function parseStudentLines(
  raw: string,
  validAreas: string[] = []
): ParsedStudentLine[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const results: ParsedStudentLine[] = [];

  for (const line of lines) {
    // Skip pasted header row
    if (
      /apellidos|estudiante/i.test(line) &&
      /(edad|contacto|vive|criterios|calificativos|hermanos)/i.test(line)
    ) {
      continue;
    }

    // Remove optional leading list numbers like "1. " or "01\t"
    const cleaned = line.replace(/^\d{1,3}[\.\)\-\t]+\s*/, '').trim();
    if (!cleaned) continue;

    // Determine primary delimiter preserving empty columns (e.g. ", ,")
    let rawCols: string[];
    let usedComma = false;
    if (cleaned.includes('\t')) {
      rawCols = cleaned.split('\t').map((c) => c.trim());
    } else if (cleaned.includes(';')) {
      rawCols = cleaned.split(';').map((c) => c.trim());
    } else if (cleaned.includes('|')) {
      rawCols = cleaned.split('|').map((c) => c.trim());
    } else {
      usedComma = true;
      rawCols = cleaned.split(',').map((c) => c.trim());
    }

    // Build student full name and extra columns
    let name = rawCols[0] || '';
    let extraStart = 1;

    if (usedComma && rawCols.length >= 2) {
      const second = rawCols[1] || '';
      const secondIsData =
        !second ||
        /\d/.test(second) ||
        isPhoneToken(second) ||
        HERMANO_PREFIX_RE.test(second) ||
        CRITERIOS_RE.test(second) ||
        isCalificativosToken(second) ||
        VIVE_CON_RE.test(second);
      if (!secondIsData) {
        name = `${name}, ${second}`.trim();
        extraStart = 2;
      }
    }

    if (!name.trim()) continue;

    const extras = rawCols.slice(extraStart);
    let edad = '';
    let hermanos = '';
    let contacto = '';
    let conQuienVive = '';
    let criteriosToken = '';
    let calificativosToken = '';

    const assigned = new Array<boolean>(extras.length).fill(false);

    // Pass 1: classify unambiguous tokens by content
    for (let i = 0; i < extras.length; i++) {
      const token = extras[i];
      if (!token) {
        assigned[i] = true;
        continue;
      }
      if (!edad && isAgeToken(token)) {
        edad = token;
        assigned[i] = true;
      } else if (!contacto && isPhoneToken(token)) {
        contacto = token;
        assigned[i] = true;
      } else if (!hermanos && HERMANO_PREFIX_RE.test(token)) {
        hermanos = token;
        assigned[i] = true;
      } else if (!criteriosToken && CRITERIOS_RE.test(token)) {
        criteriosToken = token;
        assigned[i] = true;
      } else if (!calificativosToken && isCalificativosToken(token)) {
        calificativosToken = token;
        assigned[i] = true;
      }
    }

    // Pass 2: assign remaining text tokens (conQuienVive vs hermanos)
    for (let i = 0; i < extras.length; i++) {
      if (assigned[i]) continue;
      const token = extras[i];
      if (!conQuienVive && VIVE_CON_RE.test(token) && !HERMANO_PREFIX_RE.test(token)) {
        conQuienVive = token;
        assigned[i] = true;
      } else if (!hermanos && i <= 1) {
        hermanos = token;
        assigned[i] = true;
      } else if (!conQuienVive) {
        conQuienVive = token;
        assigned[i] = true;
      } else if (!hermanos) {
        hermanos = token;
        assigned[i] = true;
      }
    }

    const critParsed = criteriosToken
      ? parseCriteriosToken(criteriosToken)
      : {
          comprensionLectora: '' as const,
          asisteRegularmente: '' as const,
          conductaPuntaje: '',
          resumen: '',
        };
    const califParsed = calificativosToken
      ? parseCalificativosToken(calificativosToken, validAreas)
      : { resumen: '', areasLogros: {} };

    results.push({
      name: name.trim(),
      edad,
      hermanos,
      contacto,
      conQuienVive,
      comprensionLectora: critParsed.comprensionLectora,
      asisteRegularmente: critParsed.asisteRegularmente,
      conductaPuntaje: critParsed.conductaPuntaje,
      criteriosResumen: critParsed.resumen,
      calificativosResumen: califParsed.resumen,
      areasLogros: califParsed.areasLogros,
    });
  }

  return results;
}

export function getAverageNota(student: StudentRecord, areas: string[]): NivelLogro {
  const weights: Record<NivelLogro, number> = { AD: 4, A: 3, B: 2, C: 1 };
  let sum = 0;
  let count = 0;
  for (const area of areas) {
    const entry = student.areasLogros[area];
    if (entry) {
      sum += weights[entry.nota];
      count += 1;
    }
  }
  if (!count) return student.conductaNota || 'A';
  const avg = sum / count;
  if (avg >= 3.5) return 'AD';
  if (avg >= 2.5) return 'A';
  if (avg >= 1.5) return 'B';
  return 'C';
}

export const FRECUENCIAS: FrecuenciaItem[] = ['Siempre', 'Ocasionalmente', 'Casi Nunca'];
export const COMPRENSION_OPTIONS: ComprensionLectoraOption[] = ['Logrado', 'En proceso', 'En inicio'];
