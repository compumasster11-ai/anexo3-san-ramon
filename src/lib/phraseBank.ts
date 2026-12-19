import type { NivelLogro, StudentRecord } from '../types';

export type PerfilSugerencia = NivelLogro;

export interface PhraseGroup {
  label: string;
  phrases: string[];
}

export const PERFIL_META: Array<{
  key: PerfilSugerencia;
  title: string;
  shortDesc: string;
}> = [
  { key: 'AD', title: 'Logro destacado', shortDesc: 'Autonomía y retos avanzados (18–20)' },
  { key: 'A', title: 'Logro esperado', shortDesc: 'Cumple lo esperado (14–17)' },
  { key: 'B', title: 'En proceso', shortDesc: 'Avances con apoyo (11–13)' },
  { key: 'C', title: 'Requiere acompañamiento', shortDesc: 'Apoyo continuo e intensivo (0–10)' },
];

export const AREAS_CNEB_SECUNDARIA: string[] = [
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
];

export const COMPETENCIAS_POR_AREA: Record<string, string[]> = {
  Matemática: [
    'Resuelve problemas de cantidad',
    'Resuelve problemas de regularidad, equivalencia y cambio',
    'Resuelve problemas de forma, movimiento y localización',
    'Resuelve problemas de gestión de datos e incertidumbre',
  ],
  Comunicación: [
    'Se comunica oralmente en su lengua materna',
    'Lee diversos tipos de textos escritos en su lengua materna',
    'Escribe diversos tipos de textos en su lengua materna',
  ],
  'Ciencias Sociales': [
    'Construye interpretaciones históricas',
    'Gestiona responsablemente el espacio y el ambiente',
    'Gestiona responsablemente los recursos económicos',
  ],
  'Desarrollo Personal, Ciudadanía y Cívica': [
    'Construye su identidad',
    'Convive y participa democráticamente en la búsqueda del bien común',
  ],
  'Ciencia y Tecnología': [
    'Indaga mediante métodos científicos para construir conocimientos',
    'Explica el mundo físico basándose en conocimientos sobre los seres vivos, materia y energía',
    'Diseña y construye soluciones tecnológicas para resolver problemas de su entorno',
  ],
  'Inglés como lengua extranjera': [
    'Se comunica oralmente en inglés como lengua extranjera',
    'Lee diversos tipos de textos escritos en inglés como lengua extranjera',
    'Escribe diversos tipos de textos en inglés como lengua extranjera',
  ],
  'Arte y Cultura': [
    'Aprecia de manera crítica manifestaciones artístico-culturales',
    'Crea proyectos desde los lenguajes artísticos',
  ],
  'Educación Física': [
    'Se desenvuelve de manera autónoma a través de su motricidad',
    'Asume una vida saludable',
    'Interactúa a través de sus habilidades sociomotrices',
  ],
  'Educación Religiosa': [
    'Construye su identidad como persona humana, amada por Dios',
    'Asume la experiencia del encuentro personal y comunitario con Dios',
  ],
  'Educación para el Trabajo': [
    'Gestiona proyectos de emprendimiento económico o social',
  ],
  Otras: [
    'Castellano como segunda lengua',
    'Competencias transversales (TIC / Autonomía)',
  ],
};

export function scoreToNivelLogro(raw: string): NivelLogro | null {
  const cleaned = String(raw || '').trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 20) return null;
  if (n >= 18) return 'AD';
  if (n >= 14) return 'A';
  if (n >= 11) return 'B';
  return 'C';
}

export function togglePhraseInText(current: string, phrase: string): string {
  const trimmedPhrase = phrase.trim();
  if (!trimmedPhrase) return current;
  const lines = String(current || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Check if exact line (with or without bullet) already exists
  const existsIdx = lines.findIndex(
    (l) => l === trimmedPhrase || l.replace(/^[•\-]\s*/, '') === trimmedPhrase
  );
  if (existsIdx >= 0) {
    lines.splice(existsIdx, 1);
    return lines.join('\n');
  }
  lines.push(trimmedPhrase);
  return lines.join('\n');
}

export function hasPhrase(current: string, phrase: string): boolean {
  const trimmedPhrase = phrase.trim();
  if (!trimmedPhrase) return false;
  const lines = String(current || '')
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[•\-]\s*/, ''))
    .filter(Boolean);
  return lines.includes(trimmedPhrase);
}

// Section II — Familia Observaciones
export const FAMILIA_OBS_PHRASES = {
  viveCon: [
    'Vive con sus abuelos; sus padres trabajan en otra ciudad.',
    'Vive con su madre y su padrastro.',
    'Los padres están separados; alterna entre ambas casas.',
    'Vive con sus tíos durante la semana por la cercanía a la IE.',
    'Vive con sus hermanos mayores.',
    'Vive en una residencia estudiantil o albergue durante el año escolar.',
    'Vive en un anexo o comunidad y se traslada a diario a la IE.',
  ],
  participacion: [
    'Asistió a todas las reuniones y actividades de la IE.',
    'Asistió a 2 de 4 reuniones de aula.',
    'Participa en faenas y actividades de la APAFA.',
    'Solo asiste a la entrega de informes de progreso.',
    'No puede asistir por su horario de trabajo; envía a otro familiar.',
    'Vive lejos (zona rural) y asiste cuando consigue transporte.',
    'No asistió a ninguna reunión pese a las citaciones.',
  ],
  comunicacion: [
    'Responde los comunicados el mismo día.',
    'Se comunica por WhatsApp, a veces con demora.',
    'Cambia de número con frecuencia; es difícil contactarla.',
    'Solo se logra contacto mediante llamada o visita.',
    'En su comunidad no hay señal; el contacto es por otro familiar o por la radio local.',
    'Se acerca a la IE por iniciativa propia a preguntar por su hijo.',
  ],
  situacionAfecta: [
    'Separación de los padres durante el año.',
    'Cambio de domicilio a mitad de año.',
    'Enfermedad o fallecimiento de un familiar cercano.',
    'Uno de los padres migró por trabajo.',
    'Dificultades económicas en el hogar.',
    'Nacimiento de un hermano; asume más tareas en casa.',
    'No se identifica ninguna situación familiar que afecte su desempeño.',
  ],
  apoyo: [
    'Revisa sus cuadernos y tareas a diario.',
    'Apoya sobre todo cuando hay evaluaciones o exposiciones.',
    'Le compra los materiales, pero no puede acompañarlo por el trabajo.',
    'Un hermano mayor lo ayuda con las tareas.',
    'No cuenta con un adulto que lo acompañe en casa.',
    'La familia apoya con motivación, aunque no puede ayudarlo con los contenidos.',
  ],
};

// Section III — Estudiante
export const FORTALEZAS_GROUPS: Record<PerfilSugerencia, PhraseGroup[]> = {
  AD: [
    {
      label: 'Fortalezas',
      phrases: [
        'Es responsable y entrega sus trabajos completos y en los plazos acordados.',
        'Destaca por su pensamiento crítico y capacidad para argumentar con fundamentos.',
        'Lidera positivamente el trabajo en equipo y promueve la participación de todos.',
        'Muestra alta autonomía en su aprendizaje e investiga más allá de lo solicitado.',
      ],
    },
    {
      label: 'Cualidades',
      phrases: [
        'Es solidario y colabora con el orden y el cuidado del aula.',
        'Es respetuoso con docentes y compañeros, y escucha con empatía.',
        'Demuestra constancia, organización y compromiso con sus metas escolares.',
      ],
    },
    {
      label: 'Intereses',
      phrases: [
        'Se interesa por el deporte (fútbol, vóley) y participa en campeonatos.',
        'Se expresa con creatividad en el dibujo, la música o los medios digitales.',
        'Muestra interés por proyectos de ciencia, tecnología o emprendimiento.',
      ],
    },
  ],
  A: [
    {
      label: 'Fortalezas',
      phrases: [
        'Cumple oportunamente con sus actividades escolares y mantiene sus cuadernos ordenados.',
        'Participa activamente en clase y trabaja bien en equipo.',
        'Comprende con claridad las consignas y solicita apoyo cuando lo necesita.',
        'Aprende mejor haciendo, en actividades vivenciales y prácticas.',
      ],
    },
    {
      label: 'Cualidades',
      phrases: [
        'Es solidario y colabora con el orden y el cuidado del aula.',
        'Es respetuoso con los adultos y atiende cuando se le orienta.',
        'Muestra disposición para mejorar a partir de la retroalimentación.',
      ],
    },
    {
      label: 'Intereses',
      phrases: [
        'Se interesa por el deporte (fútbol, vóley) y participa en campeonatos.',
        'Se expresa con creatividad en el dibujo, la música o los medios digitales.',
        'Le interesan la tecnología, los medios digitales o las actividades culturales.',
      ],
    },
  ],
  B: [
    {
      label: 'Fortalezas',
      phrases: [
        'Destaca en [área o actividad en la que le va bien] y se motiva con ella.',
        'Muestra habilidades prácticas y manuales; se compromete en actividades de taller.',
        'Se desenvuelve bien en tareas de su entorno (chacra, crianza de animales, comercio).',
        'Aprende mejor haciendo, en actividades vivenciales y en movimiento.',
      ],
    },
    {
      label: 'Cualidades',
      phrases: [
        'Es solidario y colabora con el orden y el cuidado del aula.',
        'Responde positivamente cuando un docente le brinda atención y confianza.',
        'Es respetuoso con los adultos y atiende cuando se le habla en privado.',
        'Muestra responsabilidad fuera de la escuela (ayuda en casa o en el trabajo familiar).',
      ],
    },
    {
      label: 'Intereses',
      phrases: [
        'Se interesa por el deporte (fútbol, vóley) y participa en campeonatos.',
        'Se expresa con creatividad en el dibujo, la música o los medios digitales.',
        'Le interesan los videojuegos, la tecnología o la mecánica.',
        'Muestra interés por aprender un oficio o iniciar un emprendimiento.',
      ],
    },
  ],
  C: [
    {
      label: 'Fortalezas',
      phrases: [
        'Destaca en [área o actividad en la que le va bien] y se motiva con ella.',
        'Muestra habilidades prácticas y manuales; se compromete en actividades de taller.',
        'Se desenvuelve bien en tareas de su entorno (chacra, pesca, crianza de animales, comercio).',
        'Aprende mejor haciendo, en actividades vivenciales y en movimiento.',
      ],
    },
    {
      label: 'Cualidades',
      phrases: [
        'Es solidario y colabora con el orden y el cuidado del aula.',
        'Responde positivamente cuando un docente le brinda atención y confianza.',
        'Es respetuoso con los adultos y atiende cuando se le habla en privado.',
        'Muestra responsabilidad fuera de la escuela (ayuda en casa o en el trabajo familiar).',
      ],
    },
    {
      label: 'Intereses',
      phrases: [
        'Se interesa por el deporte (fútbol, vóley) y participa en campeonatos.',
        'Se expresa con creatividad en el dibujo, la música o los medios digitales.',
        'Le interesan los videojuegos, la tecnología o la mecánica.',
        'Muestra interés por aprender un oficio o iniciar un emprendimiento.',
      ],
    },
  ],
};

export const DEBILIDADES_GROUPS: PhraseGroup[] = [
  {
    label: 'Debilidades',
    phrases: [
      'Muestra poco interés por las actividades académicas y las realiza solo con acompañamiento constante.',
      'Evita las tareas que requieren esfuerzo prolongado y las deja incompletas o sin iniciar.',
      'Incumple con frecuencia las tareas y los trabajos asignados.',
      'Muestra desmotivación y abandona la tarea cuando no la entiende.',
      'Usa el celular en clase sin autorización y le cuesta autorregularse.',
      'Necesita que se le recuerde constantemente traer sus cuadernos y materiales.',
    ],
  },
  {
    label: 'Limitaciones',
    phrases: [
      'Presenta dificultades de comprensión lectora que afectan su avance en varias áreas.',
      'Le cuesta mantener la atención en clase; a veces se queda dormido por cansancio.',
      'Tiene responsabilidades fuera de la escuela (trabajo, cuidado de hermanos) que reducen su tiempo de estudio.',
      'Arrastra vacíos de aprendizaje de grados anteriores que dificultan su avance.',
    ],
  },
  {
    label: 'Necesidades (emocionales, físicas u otras)',
    phrases: [
      'Muestra baja autoestima o expresa que “no puede” o que “no sirve para estudiar”.',
      'Presenta cambios de ánimo, aislamiento o irritabilidad que requieren seguimiento de tutoría.',
      'Llega cansado o sin desayunar, lo que afecta su atención y rendimiento.',
      'Presenta dificultades visuales o auditivas que requieren evaluación.',
      'Necesita acompañamiento cercano para organizarse y terminar sus trabajos.',
      'No presenta debilidades ni necesidades especiales significativas.',
    ],
  },
];

export const RELACION_GROUPS: PhraseGroup[] = [
  {
    label: 'Aspectos positivos',
    phrases: [
      'Es aceptado por el grupo y tiene amigos en el aula.',
      'Responde bien al diálogo y a la mediación cuando un adulto interviene.',
      'Es solidario con sus compañeros en actividades deportivas o de campo.',
      'Mantiene una convivencia respetuosa y colaborativa en el aula y en los recreos.',
    ],
  },
  {
    label: 'Aspectos por mejorar',
    phrases: [
      'A veces resuelve los desacuerdos de forma brusca.',
      'Tiende a aislarse en los recreos y participa poco en actividades grupales.',
      'Se deja influenciar por compañeros en conductas que afectan su desempeño.',
      'Ha tenido conflictos con compañeros que requirieron la intervención del docente o del tutor.',
      'Usa lenguaje inapropiado o bromas pesadas con sus compañeros.',
      'Busca llamar la atención con conductas que interrumpen la clase.',
      'Se presentó una situación de convivencia que requirió activar los protocolos; se recomienda seguimiento de tutoría.',
    ],
  },
];

// Section IV — Ejemplos por área y nivel (AD / A / B / C)
export const AREA_EJEMPLOS_CNEB: Record<string, Record<NivelLogro, string[]>> = {
  Matemática: {
    AD: [
      'Resuelve problemas de cantidad, regularidad, forma y gestión de datos con estrategias propias, y justifica sus procedimientos con argumentos matemáticos.',
      'Modela situaciones reales con expresiones algebraicas y funciones, y evalúa la pertinencia de sus resultados.',
      'Interpreta y elabora tablas y gráficos estadísticos, y toma decisiones a partir de ellos.',
      'Comunica sus razonamientos con lenguaje matemático preciso.',
    ],
    A: [
      'Resuelve problemas usando operaciones, ecuaciones y representaciones geométricas pertinentes.',
      'Interpreta tablas y gráficos estadísticos sencillos para sustentar sus respuestas.',
      'Explica los procedimientos empleados al resolver situaciones cotidianas.',
    ],
    B: [
      'Comprende los datos principales del problema y aplica estrategias básicas con guía.',
      'Requiere acompañamiento para justificar sus procedimientos y verificar sus resultados.',
      'Muestra avances al trabajar con representaciones gráficas y esquemas.',
    ],
    C: [
      'Presenta dificultades para identificar datos y seleccionar operaciones básicas.',
      'Requiere apoyo continuo para resolver problemas sencillos y leer gráficos.',
      'Necesita reforzar nociones numéricas y geométricas previas.',
    ],
  },
  Comunicación: {
    AD: [
      'Se comunica oralmente con fluidez, adecúa su discurso al público y argumenta con fundamentos.',
      'Lee textos de diversa complejidad: infiere, interpreta y evalúa críticamente su contenido y su forma.',
      'Escribe textos argumentativos y expositivos coherentes y cohesionados, y revisa su ortografía y estructura.',
      'Participa en debates sustentando su postura con fuentes.',
    ],
    A: [
      'Expresa sus ideas oralmente con claridad y escucha con respeto las intervenciones.',
      'Identifica ideas principales e infiere información relevante en textos escritos.',
      'Redacta textos coherentes respetando la estructura y normas básicas de ortografía.',
    ],
    B: [
      'Identifica información explícita en textos sencillos, requiriendo apoyo para inferir.',
      'Redacta ideas breves, pero necesita reforzar conectores, coherencia y revisión ortográfica.',
      'Requiere orientación para organizar sus exposiciones orales.',
    ],
    C: [
      'Presenta dificultades para comprender textos breves y extraer ideas principales.',
      'Le cuesta estructurar párrafos claros y expresar sus ideas por escrito.',
      'Requiere lectura guiada constante y acompañamiento oral.',
    ],
  },
  'Ciencias Sociales': {
    AD: [
      'Analiza críticamente procesos históricos contrastando diversas fuentes y sustentando su postura.',
      'Explica problemáticas ambientales y territoriales proponiendo alternativas sostenibles.',
      'Evalúa decisiones económicas considerando el bienestar individual y colectivo.',
    ],
    A: [
      'Explica hechos históricos utilizando fuentes y líneas de tiempo con pertinencia.',
      'Interpreta mapas y describe el espacio geográfico vinculándolo con su comunidad.',
      'Comprende nociones económicas básicas y su relación con la vida cotidiana.',
    ],
    B: [
      'Reconoce hechos históricos principales con apoyo, aunque le cuesta contrastar fuentes.',
      'Identifica elementos básicos del espacio geográfico con guía del docente.',
      'Necesita reforzar la comprensión de procesos económicos sencillos.',
    ],
    C: [
      'Presenta dificultades para ubicar hechos históricos en el tiempo y para usar fuentes.',
      'Le cuesta interpretar mapas y describir el espacio geográfico.',
      'Requiere acompañamiento para comprender nociones económicas básicas.',
    ],
  },
  'Desarrollo Personal, Ciudadanía y Cívica': {
    AD: [
      'Demuestra autorregulación emocional, empatía y liderazgo ético en situaciones complejas.',
      'Delibera sobre asuntos públicos con argumentos sólidos y promueve acuerdos democráticos.',
    ],
    A: [
      'Reconoce sus emociones y actúa con respeto hacia sí mismo y los demás.',
      'Cumple los acuerdos de convivencia y participa en espacios de diálogo y reflexión.',
    ],
    B: [
      'Identifica sus emociones, aunque requiere orientación para autorregularlas en momentos de tensión.',
      'Participa ocasionalmente en la deliberación y requiere recordatorios para cumplir acuerdos.',
    ],
    C: [
      'Presenta dificultades para reconocer y regular sus emociones.',
      'Le cuesta respetar los acuerdos y las normas de convivencia.',
      'Participa poco en las actividades de reflexión y deliberación.',
    ],
  },
  'Ciencia y Tecnología': {
    AD: [
      'Indaga mediante métodos científicos: formula hipótesis, controla variables y argumenta sus conclusiones.',
      'Explica fenómenos científicos con rigor conceptual y diseña soluciones tecnológicas viables.',
    ],
    A: [
      'Formula preguntas investigables, recoge evidencias y elabora conclusiones pertinentes.',
      'Explica fenómenos cotidianos usando conceptos científicos adecuados al grado.',
    ],
    B: [
      'Sigue procedimientos experimentales guiados y registra datos básicos.',
      'Requiere apoyo para relacionar evidencias con conclusiones y conceptos científicos.',
    ],
    C: [
      'Presenta dificultades para seguir procedimientos experimentales y registrar datos.',
      'Le cuesta explicar fenómenos con conceptos científicos.',
      'Requiere acompañamiento para participar en proyectos tecnológicos.',
    ],
  },
  'Inglés como lengua extranjera': {
    AD: [
      'Comprende y produce diálogos y textos en inglés con fluidez, vocabulario variado y buena pronunciación.',
      'Infiere información relevante y adapta su mensaje a diferentes contextos comunicativos.',
    ],
    A: [
      'Identifica información específica en textos sencillos en inglés y responde preguntas básicas.',
      'Elabora oraciones y diálogos cortos empleando estructuras gramaticales del grado.',
    ],
    B: [
      'Reconoce vocabulario cotidiano y frases familiares con apoyo visual.',
      'Necesita práctica adicional en comprensión auditiva y producción escrita breve.',
    ],
    C: [
      'Reconoce palabras aisladas en inglés; aún no logra comunicarse en situaciones sencillas.',
      'Presenta dificultades para comprender textos breves, incluso con apoyo visual.',
      'Requiere reforzar el vocabulario básico y las estructuras gramaticales elementales.',
    ],
  },
  'Arte y Cultura': {
    AD: [
      'Crea proyectos artísticos originales integrando lenguajes y reflexionando sobre su impacto cultural.',
      'Aprecia críticamente manifestaciones artístico-culturales de Cajamarca y del Perú.',
    ],
    A: [
      'Aplica técnicas artísticas con creatividad y culmina sus proyectos con dedicación.',
      'Valora las expresiones culturales locales y comparte sus apreciaciones con respeto.',
    ],
    B: [
      'Participa en proyectos artísticos siguiendo indicaciones y requiere estímulo para expresarse.',
      'Identifica características generales de manifestaciones culturales con guía.',
    ],
    C: [
      'Participa poco en las actividades de apreciación artística.',
      'No completa sus proyectos artísticos o los presenta sin planificación.',
      'Requiere motivación y acompañamiento para expresarse a través del arte.',
    ],
  },
  'Educación Física': {
    AD: [
      'Domina habilidades motrices, lidera dinámicas deportivas y promueve hábitos saludables y juego limpio.',
      'Interactúa positivamente integrando a todos sus compañeros en las actividades.',
    ],
    A: [
      'Ejecuta actividades físicas con coordinación, respeta reglas y practica hábitos saludables.',
      'Participa activamente y con compañerismo en juegos y deportes.',
    ],
    B: [
      'Participa en rutinas motrices y juegos colectivos, requiriendo constancia para mejorar su coordinación.',
      'Necesita recordatorios para portar sus implementos y mantener continuidad en la actividad.',
    ],
    C: [
      'Participa con poca frecuencia en las actividades físicas.',
      'No asiste con el uniforme o los implementos necesarios para la clase.',
      'Requiere motivación para integrarse a juegos y deportes.',
    ],
  },
  'Educación Religiosa': {
    AD: [
      'Reflexiona con madurez sobre valores éticos y espirituales, evidenciando solidaridad activa.',
      'Relaciona sus acciones diarias con el respeto y el compromiso comunitario.',
    ],
    A: [
      'Participa con respeto en actividades de reflexión y practica valores de solidaridad y empatía.',
    ],
    B: [
      'Reconoce valores básicos en clase, requiriendo acompañamiento para aplicarlos en su convivencia.',
    ],
    C: [
      'Participa poco en las actividades de reflexión.',
      'Requiere acompañamiento para relacionar los valores con su conducta.',
      'Muestra poco interés en las actividades del área.',
    ],
  },
  'Educación para el Trabajo': {
    AD: [
      'Diseña y gestiona proyectos de emprendimiento viables con liderazgo, creatividad y uso responsable de recursos.',
    ],
    A: [
      'Planifica y desarrolla proyectos productivos básicos cumpliendo responsablemente sus tareas en equipo.',
    ],
    B: [
      'Cumple tareas asignadas con orientación, requiriendo apoyo para organizar etapas del proyecto.',
    ],
    C: [
      'Participa poco en las actividades del proyecto de emprendimiento.',
      'No completa los productos o tareas asignadas.',
      'Requiere acompañamiento para desarrollar habilidades técnicas.',
    ],
  },
  Otras: {
    AD: ['Destaca en las actividades complementarias y talleres institucionales asignados.'],
    A: ['Cumple satisfactoriamente con las actividades de las áreas complementarias del grado.'],
    B: ['Muestra avances en las áreas complementarias; requiere seguimiento para consolidar su ritmo.'],
    C: ['Requiere apoyo continuo en las actividades complementarias asignadas.'],
  },
};

export const COMPRENSION_LECTORA_DESC: Record<string, string> = {
  Logrado:
    'Nivel crítico logrado: obtiene información explícita, infiere ideas implícitas y el propósito del autor, y reflexiona y evalúa con argumentos el contenido, la forma y el contexto del texto.',
  'En proceso':
    'Nivel inferencial en proceso: obtiene información explícita e infiere ideas principales en textos sencillos, requiriendo apoyo para reflexionar críticamente sobre la intención del autor.',
  'En inicio':
    'Nivel literal en inicio: reconoce información explícita básica con guía, presentando dificultades para inferir y evaluar el contenido del texto.',
};

// Section V — Asistencia y puntualidad
export const ASISTENCIA_GROUPS: PhraseGroup[] = [
  {
    label: 'Asiste con regularidad',
    phrases: [
      'Asiste con regularidad; solo faltó por motivos de salud justificados.',
      'Faltas ocasionales por citas médicas o trámites familiares.',
      'Registra [número] faltas en el año.',
    ],
  },
  {
    label: 'Situaciones que explican faltas',
    phrases: [
      'Falta ante cualquier incidente, por pequeño que sea (un resfrío leve, una lluvia ligera, un compromiso familiar).',
      'Trabaja para apoyar a su familia y por eso falta algunos días.',
      'Cuida a sus hermanos menores o a un familiar cuando sus padres trabajan.',
      'Falta con frecuencia los lunes o después de los feriados.',
      'Falta en días de evaluación o de exposición.',
      'Presenta problemas de salud recurrentes.',
      'Sus faltas aumentaron desde [mes] por un cambio en su situación familiar.',
    ],
  },
  {
    label: 'Zona rural y amazónica',
    phrases: [
      'Ayuda en la chacra en época de siembra o cosecha.',
      'Viaja con su familia por campañas agrícolas o fiestas patronales.',
      'La crecida del río o el mal estado del camino le impide llegar.',
      'Falta por lluvias intensas, huaicos o friaje.',
    ],
  },
  {
    label: 'Zona urbana',
    phrases: [
      'Vive lejos y depende de un transporte que a veces no consigue.',
      'Falta por paros de transporte o inseguridad en su zona.',
      'Trabaja con su familia en el mercado o en el comercio ambulatorio.',
    ],
  },
];

export const PUNTUALIDAD_GROUPS: PhraseGroup[] = [
  {
    label: 'Puntual',
    phrases: [
      'Llega puntualmente de manera constante.',
      'Tardanzas ocasionales por el transporte o el tráfico.',
      'Registra [número] tardanzas en el año.',
    ],
  },
  {
    label: 'Situaciones que explican tardanzas',
    phrases: [
      'Se queda dormido por desvelarse con el celular o los videojuegos.',
      'Trabaja en las noches o madrugadas y llega cansado.',
      'Llega tarde porque deja a sus hermanos en otra IE.',
      'Llega tarde al regresar del recreo o en el cambio de horas.',
      'Se queda dormido en clase por cansancio o falta de sueño.',
    ],
  },
  {
    label: 'Zona rural y amazónica',
    phrases: [
      'Camina más de una hora desde su comunidad.',
      'Depende de la movilidad o del bote, que tienen horario fijo.',
      'Atiende a los animales o la chacra antes de venir a la IE.',
    ],
  },
  {
    label: 'Zona urbana',
    phrases: [
      'Ayuda a abrir el puesto del mercado o el negocio familiar antes de clases.',
      'El tráfico en horas punta retrasa su llegada.',
    ],
  },
];

export const JUSTIFICA_PHRASES: string[] = [
  'La familia justifica oportunamente, por escrito o con certificado médico.',
  'Justifica algunas faltas, pero no las tardanzas.',
  'La familia justifica solo cuando el docente o el tutor lo solicita.',
  'Justifica por WhatsApp, pero sin documento.',
  'El estudiante justifica verbalmente, sin comunicación de la familia.',
  'No presenta justificación; la familia no responde a los comunicados.',
];

// Section VI — Nota de conducta (0 a 20)
export const CONDUCTA_GROUPS: PhraseGroup[] = [
  {
    label: 'Cumple las normas',
    phrases: [
      'Cumple los acuerdos de convivencia y las normas de la IE; trata con respeto a todos.',
      'Es puntual, ordenado y cuida los materiales y espacios de la IE.',
      'Muestra un liderazgo positivo y es ejemplo para sus compañeros.',
      'Respeta las normas sobre el uso del celular, el uniforme y la presentación personal.',
      'Asume sus responsabilidades y reconoce sus errores cuando se equivoca.',
      'Colabora con el orden y la limpieza del aula sin necesidad de recordatorios.',
      'Participa en las actividades cívicas de la IE con respeto y compromiso.',
    ],
  },
  {
    label: 'Cumple parcialmente',
    phrases: [
      'Respeta a docentes y compañeros, aunque a veces conversa en momentos de trabajo.',
      'Cumple la mayoría de normas; ocasionalmente incumple el uniforme o la presentación personal.',
      'Usa el celular en clase sin autorización en algunas ocasiones, pero corrige cuando se le indica.',
      'Presenta tardanzas o inasistencias que afectan su calificación de conducta.',
      'A veces usa bromas o apodos inadecuados, pero acepta las llamadas de atención.',
      'Mejoró su conducta en el segundo semestre gracias al seguimiento de tutoría.',
      'Necesita recordatorios para cumplir los acuerdos del aula.',
    ],
  },
  {
    label: 'Le cuesta cumplir las normas',
    phrases: [
      'Incumple con frecuencia los acuerdos de convivencia y las normas de la IE.',
      'Usa el celular reiteradamente sin autorización y le cuesta aceptar las indicaciones.',
      'Protagonizó conflictos o agresiones verbales con compañeros que requirieron intervención.',
      'Falta el respeto a docentes o compañeros en algunas situaciones.',
      'Sale del aula sin permiso o se ausenta de clases estando en la IE.',
      'No cumple con el uniforme ni con la presentación personal pese a los recordatorios.',
      'Se registraron incidencias; se coordinó con la familia y con tutoría.',
      'Muestra disposición a mejorar cuando se le asignan responsabilidades concretas.',
    ],
  },
];

// Section VII — Barreras educativas
export const BARRERAS_GROUPS: PhraseGroup[] = [
  {
    label: 'Conectividad y recursos',
    phrases: [
      'No tiene señal de internet en su casa.',
      'No cuenta con celular ni computadora propios, o los comparte con sus hermanos.',
      'No cuenta con los materiales y útiles necesarios.',
      'No tiene un espacio adecuado para estudiar en casa.',
      'No tiene luz eléctrica estable en su vivienda.',
    ],
  },
  {
    label: 'Situación económica y familiar',
    phrases: [
      'Trabaja para apoyar la economía de su familia.',
      'Cuida a sus hermanos menores o a un familiar enfermo.',
      'Cuenta con poco acompañamiento familiar por los horarios de trabajo de sus padres.',
      'Vive con familiares distintos a sus padres, que trabajan en otra ciudad o país.',
      'Atravesó cambios de domicilio o en su situación familiar durante el año.',
    ],
  },
  {
    label: 'Curriculares y didácticas (general)',
    phrases: [
      'Los textos y materiales no tienen apoyo visual ni están adaptados a su ritmo.',
      'Las evaluaciones son solo escritas y no consideran otras formas de expresión.',
      'Arrastra brechas de aprendizaje de grados anteriores.',
      'Llegó por traslado de otra IE o de otro país, con contenidos distintos.',
      'Algunas actividades tienen un reto menor al que puede alcanzar.',
    ],
  },
  {
    label: 'Curriculares y didácticas · zona rural',
    phrases: [
      'Los textos y ejemplos no se relacionan con su realidad agrícola o ganadera.',
      'El calendario agrícola (siembra, cosecha) coincide con periodos de clases.',
      'La IE tiene escaso acceso a biblioteca, laboratorio o internet.',
      'Estudia en secundaria con residencia o alternancia, con periodos largos fuera de la IE.',
    ],
  },
  {
    label: 'Curriculares y didácticas · zona amazónica',
    phrases: [
      'Su lengua materna es [asháninka / awajún / shipibo-konibo / otra] y los materiales están solo en castellano.',
      'Los contenidos no recogen los saberes de su pueblo (pesca, plantas medicinales, territorio).',
      'Se traslada en bote o peque peque y la crecida de los ríos interrumpe su asistencia.',
      'Las lluvias intensas y el friaje interrumpen las clases.',
    ],
  },
  {
    label: 'Curriculares y didácticas · zona urbana',
    phrases: [
      'Las aulas numerosas limitan la atención personalizada.',
      'El uso intensivo de redes sociales y videojuegos compite con su tiempo de estudio.',
      'Los largos tiempos de traslado por el tráfico reducen su tiempo de estudio.',
      'Hay inseguridad o pandillaje cerca de la IE o de su hogar.',
    ],
  },
  {
    label: 'Comunicacionales y de accesibilidad',
    phrases: [
      'Su lengua materna es una lengua originaria y le cuesta comprender textos en castellano.',
      'Habla castellano como segunda lengua y le cuesta expresarse oralmente en clase.',
      'Tiene dificultades de lenguaje o pronunciación que lo cohíben al participar.',
      'Tiene baja visión y necesita letra ampliada y ubicarse cerca de la pizarra.',
      'Tiene dificultades auditivas y necesita ubicarse adelante y que se le hable de frente.',
      'No cuenta con los lentes o audífonos que necesita.',
      'Tiene una discapacidad física y algunos espacios de la IE no son accesibles.',
      'Tiene un diagnóstico (por ejemplo, TEA o TDAH) y necesita rutinas anticipadas y consignas claras.',
      'Tiene una condición de salud que limita su participación en algunas actividades.',
    ],
  },
  {
    label: 'Actitudinales',
    phrases: [
      'Recibe burlas por su forma de hablar, su origen o su apariencia.',
      'Enfrenta estereotipos de género que limitan su participación en algunas actividades.',
      'Siente discriminación por provenir de zona rural o de otro país.',
      'Las bajas expectativas sobre su desempeño reducen su motivación.',
      'Las etiquetas de “flojo” o “problemático” afectan su autoestima y participación.',
    ],
  },
  {
    label: 'Organizacionales',
    phrases: [
      'Sus responsabilidades fuera de la escuela se cruzan con el horario escolar.',
      'Los horarios de clase no se adaptan a los estudiantes que trabajan.',
      'Hubo rotación de docentes o plazas sin cubrir durante parte del año.',
      'Falta coordinación entre docentes para dar seguimiento a su caso.',
      'Las inasistencias recurrentes cortan la continuidad de sus aprendizajes.',
      'No se identificaron barreras significativas.',
    ],
  },
];

// Section VII — Apoyos educativos
export const APOYOS_GROUPS: PhraseGroup[] = [
  {
    label: 'Pedagógicos',
    phrases: [
      'Refuerzo en comprensión lectora con textos breves y de su interés.',
      'Instrucciones cortas, claras y por pasos.',
      'Más tiempo para tareas y evaluaciones.',
      'Evaluaciones con formatos variados: orales, gráficos o prácticos.',
      'Actividades de ampliación y retos de mayor complejidad.',
      'Fichas impresas o material descargable cuando no tiene internet en casa.',
      'Ubicación cerca del docente y lejos de distractores.',
      'Monitoreo frecuente de sus tareas con retroalimentación oportuna.',
      'Material concreto y del entorno (semillas, piedras, productos locales) para aprender.',
      'Uso de su lengua originaria como apoyo para comprender los contenidos.',
      'Audios o videos cortos por WhatsApp para repasar en casa.',
      'Horario de reforzamiento antes o después de clases.',
    ],
  },
  {
    label: 'Socioemocionales',
    phrases: [
      'Acompañamiento individual de tutoría.',
      'Espacios de escucha y diálogo con el tutor.',
      'Derivación al psicólogo de la IE o a un centro de salud.',
      'Tutoría entre pares: un compañero monitor que lo apoye.',
      'Fortalecimiento de su autoestima y de su proyecto de vida.',
      'Orientación vocacional para 4.° y 5.° de secundaria.',
      'Acompañamiento por duelo o por un cambio familiar difícil.',
    ],
  },
  {
    label: 'Socioemocionales · zona urbana',
    phrases: [
      'Orientación sobre el uso responsable de redes sociales y prevención del ciberacoso.',
      'Prevención del consumo de alcohol y drogas, y del pandillaje.',
      'Acompañamiento para manejar la presión del grupo.',
    ],
  },
  {
    label: 'Socioemocionales · zona rural y amazónica',
    phrases: [
      'Acompañamiento por vivir lejos de su familia para estudiar.',
      'Fortalecimiento de su identidad cultural y del orgullo por su lengua y su comunidad.',
      'Acompañamiento para conciliar el trabajo familiar con los estudios.',
    ],
  },
  {
    label: 'Familia y comunidad',
    phrases: [
      'Reuniones periódicas con la familia para acordar compromisos.',
      'Seguimiento de la asistencia y la puntualidad junto con la familia.',
      'Orientación a la familia sobre horarios de estudio, descanso y uso del celular.',
      'Escuela de padres o talleres para familias.',
      'Visitas domiciliarias coordinadas con la familia (zona rural).',
      'Coordinación con autoridades comunales o el teniente gobernador.',
      'Coordinación con instituciones de protección (DEMUNA, centro de salud) si hay indicios de riesgo.',
    ],
  },
  {
    label: 'Inclusión',
    phrases: [
      'Elaborar el Informe Pedagógico (Anexo N° 1) y solicitar evaluación psicopedagógica.',
      'Solicitar orientación al SAANEE o al servicio de apoyo educativo.',
      'Ajustes razonables según su plan educativo personalizado.',
      'Materiales en formato accesible (letra ampliada, audio o apoyo visual).',
    ],
  },
];

// Section VIII — Recomendaciones para el nuevo grado
export const RECOMENDACIONES_GROUPS: PhraseGroup[] = [
  {
    label: 'Para cualquier área',
    phrases: [
      'Partir de sus saberes previos y de situaciones de su contexto.',
      'Usar organizadores gráficos para ordenar la información.',
      'Brindar retroalimentación oportuna y descriptiva.',
      'Asignarle tareas cortas con metas claras y verificar su cumplimiento.',
      'Promover el trabajo en pares con un compañero que lo apoye.',
      'Diversificar las actividades (visuales, prácticas y orales).',
      'Fomentar la autoevaluación y la reflexión sobre su avance.',
      'Reconocer sus logros para mantener su motivación.',
      'Ubicarlo en un lugar del aula que favorezca su atención.',
      'Plantear proyectos vinculados a su comunidad (agricultura, pesca, comercio o ambiente).',
    ],
  },
  {
    label: 'Aprendizaje',
    phrases: [
      'Priorizar la comprensión lectora desde la primera semana de clases.',
      'Reforzar las operaciones básicas antes de avanzar a contenidos más complejos.',
      'Proponerle retos de mayor complejidad para mantener su motivación.',
      'Fomentar el hábito de lectura con textos de su interés.',
      'Usar una agenda o lista de verificación para organizar sus tareas.',
      'Evaluar con formatos variados que le permitan demostrar lo que sabe.',
      'Seguir fortaleciendo sus habilidades en [área en la que destaca].',
    ],
  },
  {
    label: 'Socioemocional',
    phrases: [
      'Continuar el seguimiento de tutoría individual.',
      'Fortalecer el manejo de sus emociones y de la frustración.',
      'Trabajar su proyecto de vida y su orientación vocacional.',
      'Asignarle responsabilidades y roles de liderazgo en el aula.',
      'Integrarlo en equipos diversos para ampliar sus relaciones.',
    ],
  },
  {
    label: 'Familia y asistencia',
    phrases: [
      'Coordinar una reunión con la familia en marzo para acordar compromisos.',
      'Hacer seguimiento a su asistencia y comunicar al director ante faltas recurrentes.',
      'Orientar a la familia sobre las horas de sueño y el uso del celular.',
      'Acordar con la familia horarios de estudio compatibles con sus responsabilidades.',
    ],
  },
  {
    label: 'Convivencia e inclusión',
    phrases: [
      'Reforzar los acuerdos de convivencia y el uso responsable del celular.',
      'Monitorear sus relaciones con los compañeros.',
      'Continuar con los ajustes razonables y el plan educativo personalizado.',
      'Coordinar con el SAANEE o el psicólogo de la IE.',
    ],
  },
];

/**
 * Official MINEDU Anexo N.° 3 row mapping for Secundaria:
 * - Ciencias Sociales y DPCC → "Personal Social"
 * - Inglés como lengua extranjera → "Inglés"
 * - Arte y Cultura → "Arte"
 * - Educación Religiosa, Educación para el Trabajo y Otras → "Otras"
 * - Comunicación appends the Nivel de comprensión lectora description.
 */
export interface OfficialAreaRow {
  label: string;
  contentLines: Array<{ prefix?: string; nota?: NivelLogro; text: string }>;
}

export function mapAreasToOfficialRows(student: StudentRecord, selectedAreas: string[]): OfficialAreaRow[] {
  const logs = student.areasLogros || {};
  const pick = (keys: string[]) =>
    keys
      .filter((k) => selectedAreas.includes(k) || Boolean(logs[k]?.descripcion?.trim()))
      .filter((v, i, arr) => arr.indexOf(v) === i)
      .map((k) => ({ key: k, entry: logs[k] }))
      .filter((item) => item.entry && (item.entry.descripcion?.trim() || item.entry.nota));

  const formatEntry = (
    key: string,
    includePrefix: boolean,
    extraSuffix?: string
  ): { prefix?: string; nota?: NivelLogro; text: string } | null => {
    const entry = logs[key];
    if (!entry) return null;
    const desc = (entry.descripcion || '').trim();
    const text = [desc, extraSuffix].filter(Boolean).join(' ');
    if (!text && !entry.nota) return null;
    return {
      prefix: includePrefix ? key : undefined,
      nota: entry.nota,
      text: text || 'En evaluación.',
    };
  };

  const rows: OfficialAreaRow[] = [];

  // 1. Matemática
  const mat = formatEntry('Matemática', false);
  rows.push({
    label: 'Matemática',
    contentLines: mat ? [mat] : [],
  });

  // 2. Comunicación (+ Nivel de comprensión lectora)
  const compText =
    COMPRENSION_LECTORA_DESC[student.comprensionLectora] ||
    `Nivel de comprensión lectora: ${student.comprensionLectora}.`;
  const com = formatEntry('Comunicación', false, compText);
  rows.push({
    label: 'Comunicación',
    contentLines: com ? [com] : [{ text: compText }],
  });

  // 3. Personal Social (CC.SS. + DPCC + legacy Personal Social)
  const psKeys = ['Ciencias Sociales', 'Desarrollo Personal, Ciudadanía y Cívica', 'Personal Social'];
  const psItems = pick(psKeys);
  rows.push({
    label: 'Personal Social',
    contentLines: psItems.map(({ key, entry }) => ({
      prefix: key === 'Personal Social' ? undefined : key,
      nota: entry.nota,
      text: (entry.descripcion || '').trim() || 'En evaluación.',
    })),
  });

  // 4. Ciencia y Tecnología
  const cyt = formatEntry('Ciencia y Tecnología', false);
  rows.push({
    label: 'Ciencia y Tecnología',
    contentLines: cyt ? [cyt] : [],
  });

  // 5. Inglés
  const ingItem = pick(['Inglés como lengua extranjera', 'Inglés']);
  rows.push({
    label: 'Inglés',
    contentLines: ingItem.slice(0, 1).map(({ entry }) => ({
      nota: entry.nota,
      text: (entry.descripcion || '').trim() || 'En evaluación.',
    })),
  });

  // 6. Arte
  const artItem = pick(['Arte y Cultura', 'Arte']);
  rows.push({
    label: 'Arte',
    contentLines: artItem.slice(0, 1).map(({ entry }) => ({
      nota: entry.nota,
      text: (entry.descripcion || '').trim() || 'En evaluación.',
    })),
  });

  // 7. Educación Física
  const ef = formatEntry('Educación Física', false);
  rows.push({
    label: 'Educación Física',
    contentLines: ef ? [ef] : [],
  });

  // 8. Otras (Educación Religiosa + EPT + Otras)
  const otherKeys = ['Educación Religiosa', 'Educación para el Trabajo', 'Otras'];
  const otherItems = pick(otherKeys);
  rows.push({
    label: 'Otras',
    contentLines: otherItems.map(({ key, entry }) => ({
      prefix: key === 'Otras' ? undefined : key,
      nota: entry.nota,
      text: (entry.descripcion || '').trim() || 'En evaluación.',
    })),
  });

  return rows;
}

export function computeFichaCompleteness(student: StudentRecord): {
  percent: number;
  isComplete: boolean;
} {
  let filled = 0;
  let total = 0;

  const check = (cond: boolean) => {
    total += 1;
    if (cond) filled += 1;
  };

  // I. Datos generales
  check(Boolean(student.name?.trim()));
  check(Boolean(student.edad?.trim()));
  check(Boolean(student.hermanos?.trim()));

  // II. Familia
  check(Boolean(student.viveConObs?.trim()));
  check(Boolean(student.participacionObs?.trim()));
  check(Boolean(student.comunicacionObs?.trim()));
  check(Boolean(student.situacionAfectaObs?.trim()));
  check(Boolean(student.apoyoFamiliaObs?.trim()));

  // III. Estudiante
  check(Boolean(student.fortalezas?.trim()));
  check(Boolean(student.debilidades?.trim()));
  check(Boolean(student.relacionCompaneros?.trim()));

  // IV. Aprendizaje (core áreas + comprensión lectora)
  check(Boolean(student.comprensionLectora));
  const areaEntries = Object.values(student.areasLogros || {});
  check(areaEntries.filter((e) => e?.descripcion?.trim().length > 4).length >= 4);

  // V. Asistencia y puntualidad
  check(Boolean(student.asisteObs?.trim()));
  check(Boolean(student.puntualObs?.trim()));
  check(Boolean(student.justificaObs?.trim()));

  // VI. Conducta
  check(Boolean(student.conductaPuntaje?.trim() || student.conductaNota));
  check(Boolean(student.conductaDescripcion?.trim()));

  // VII. Barreras y apoyos
  check(Boolean(student.barreraEducativa?.trim()));
  check(Boolean(student.apoyoRequerido?.trim()));

  // VIII. Recomendaciones
  check(Boolean(student.recomendaciones?.trim()));

  const percent = total ? Math.round((filled / total) * 100) : 0;
  return { percent, isComplete: percent >= 85 };
}
