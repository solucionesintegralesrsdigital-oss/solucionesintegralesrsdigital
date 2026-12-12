// ============================================================
// FORMATO "INDUCCIÓN 2027" (Inducción SST 2027.docx)
// ------------------------------------------------------------
// Cuestionario por secciones con 32 preguntas valoradas (la suma de
// las valoraciones es EXACTAMENTE 100 pts → la CALIFICACIÓN se genera
// como porcentaje sobre 100) + 2 listas SI/NO de constancia que NO
// califican. El modelo sigue el patrón del formato Inducción SEACOR:
//  - factory canónico del campo tipo "quiz" (opción correcta, tipo y
//    valoración por pregunta) para que la plantilla quede lista sin
//    depender del parser genérico;
//  - campos complementarios (RESPONSABLE con texto por defecto, FIRMA,
//    FECHA, CALIFICACIÓN y PARTICIPANTES);
//  - calificación ponderada (computeQuizScore2027);
//  - constructor del HTML modular del PDF (buildInduccion2027ModularHtml).
//
// Tipos de pregunta propios de este formato (extendidos en types.ts):
//  multi | matrix | match | vf | vfshort | shortmulti | imagehunt |
//  sinolist  (además de los genéricos multiple/yesno/short)
// ============================================================
import type { DocumentTemplate, FormSubmission, QuizQuestion, TemplateField } from "./types";
import { buildAttendanceNoteHtml } from "./attendance-note";
import { IND27_IMG_CAJA, IND27_IMG_POSTURA, IND27_IMG_FERRETERIA } from "./induccion2027-images";

/** ¿El nombre corresponde al formato Inducción 2027? */
export function isInduccion2027Name(name: string): boolean {
  const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return /induccion/.test(n) && /2027/.test(n);
}

/** Texto por defecto del campo RESPONSABLE DE LA ACTIVIDAD (requisito del formato 2027). */
export const IND27_RESPONSABLE_DEFAULT = "Soluciones Integrales RYS S.A.S";

// ============================================================
// RESPUESTAS DEL CUESTIONARIO (payload por tipo de pregunta)
// ============================================================
export type Quiz2027Answer = {
  n: number;
  prompt: string;
  kind?: string;
  // single (multiple / yesno):
  selectedIdx?: number | null;
  selected?: string;
  // multi: índices de las opciones marcadas con X
  checked?: number[];
  // matrix / sinolist: columna marcada por fila (null = sin marcar)
  cells?: (number | null)[];
  // match: opción (letra) elegida por item
  matches?: (number | null)[];
  // vf / vfshort: V o F marcado por enunciado
  vf?: ("V" | "F" | null)[];
  // shortmulti / vfshort / imagehunt: textos de las líneas, en orden
  shorts?: string[];
  // Imagen subida al diligenciar (prioridad sobre la de la plantilla)
  image?: string;
  correct?: boolean;
};

// ============================================================
// CALIFICACIÓN PONDERADA POR VALORACIONES (→ 100%)
// ------------------------------------------------------------
// CALIFICACIÓN = Σ valoración de las partes correctas / Σ valoraciones × 100
// Para las preguntas con varias partes (matrix, vf, match, multi,
// shortmulti, imagehunt, vfshort) el puntaje es PROPORTIONAL a las
// partes bien respondidas. Las preguntas con scored=false (listas SI/NO
// de constancia) NO suman al puntaje.
// ============================================================
function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** ¿Texto de una respuesta corta aceptado? (sin respuestas aceptadas → vale si no está vacío) */
function shortTextAccepted(q: QuizQuestion, text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return false;
  if (!q.acceptedAnswers || q.acceptedAnswers.length === 0) return true;
  const n = normalizeText(t);
  return q.acceptedAnswers.some((a) => normalizeText(a) === n);
}

function questionWeight(q: QuizQuestion): number {
  return typeof q.valuation === "number" && q.valuation > 0 ? q.valuation : 0;
}

/**
 * Evalúa el cuestionario 2027 a partir del arreglo de respuestas
 * (payload JSON guardado en el envío). Devuelve earned/totalWeight en
 * puntos y percent (0-100).
 */
export function computeQuizScore2027(
  questions: QuizQuestion[],
  answers: Quiz2027Answer[]
): { earned: number; totalWeight: number; percent: number; answered: number; total: number } {
  let earned = 0;
  let totalWeight = 0;
  let answered = 0;
  const answerFor = (i: number) => answers.find((a) => a && a.n === i + 1) ?? answers[i];

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q) continue;
    if (q.scored === false) continue; // constancias SI/NO: no califican
    const weight = questionWeight(q);
    totalWeight += weight;
    const a = answerFor(i);
    if (!a) continue;

    switch (q.kind) {
      case "multi": {
        const correctSet = new Set(q.multiCorrect ?? []);
        const opts = q.options.length || 1;
        const marked = new Set(a.checked ?? []);
        let ok = 0;
        for (let j = 0; j < opts; j++) {
          if (marked.has(j) === correctSet.has(j)) ok++;
        }
        if (marked.size > 0 || ok > 0) answered++;
        earned += (weight * ok) / opts;
        break;
      }
      case "matrix": {
        const rows = q.matrixRows ?? [];
        if (rows.length === 0) break;
        let ok = 0;
        let any = false;
        rows.forEach((_r, ri) => {
          const picked = a.cells?.[ri];
          if (picked !== undefined && picked !== null) any = true;
          if (picked !== undefined && picked !== null && picked === q.matrixCorrect?.[ri]) ok++;
        });
        if (any) answered++;
        earned += (weight * ok) / rows.length;
        break;
      }
      case "match": {
        const items = q.matchItems ?? [];
        if (items.length === 0) break;
        let ok = 0;
        let any = false;
        items.forEach((_it, ii) => {
          const picked = a.matches?.[ii];
          if (picked !== undefined && picked !== null) any = true;
          if (picked !== undefined && picked !== null && picked === q.matchCorrect?.[ii]) ok++;
        });
        if (any) answered++;
        earned += (weight * ok) / items.length;
        break;
      }
      case "vf": {
        const rows = q.matrixRows ?? [];
        if (rows.length === 0) break;
        let ok = 0;
        let any = false;
        rows.forEach((_r, ri) => {
          const picked = a.vf?.[ri];
          if (picked) any = true;
          if (picked && picked === q.vfCorrect?.[ri]) ok++;
        });
        if (any) answered++;
        earned += (weight * ok) / rows.length;
        break;
      }
      case "vfshort": {
        const st = q.shortStatements ?? [];
        const crit = q.shortCriteria ?? [];
        const totalSub = st.length + crit.reduce((s, c) => s + (c.lines || 0), 0);
        if (totalSub === 0) break;
        let ok = 0;
        let any = false;
        st.forEach((_s, si) => {
          const picked = a.vf?.[si];
          if (picked) any = true;
          if (picked && picked === q.vfCorrect?.[si]) ok++;
        });
        const shorts = a.shorts ?? [];
        let li = 0; // shorts = SOLO las líneas de los criterios (los V/F viven en vf)
        crit.forEach((c) => {
          for (let k = 0; k < (c.lines || 0); k++) {
            const t = (shorts[li] ?? "").trim();
            if (t) {
              any = true;
              ok++;
            }
            li++;
          }
        });
        if (any) answered++;
        earned += (weight * ok) / totalSub;
        break;
      }
      case "shortmulti":
      case "imagehunt": {
        const crit = q.shortCriteria ?? [];
        const totalLines = crit.reduce((s, c) => s + (c.lines || 0), 0) || (q.huntLines ?? 3);
        const shorts = a.shorts ?? [];
        let filled = 0;
        for (let k = 0; k < totalLines; k++) {
          if ((shorts[k] ?? "").trim()) filled++;
        }
        if (filled > 0) answered++;
        earned += (weight * filled) / totalLines;
        break;
      }
      case "sinolist":
        break; // no califica
      default: {
        // multiple / yesno: índice elegido === correctIndex
        if (typeof a.selectedIdx === "number" && a.selectedIdx >= 0) {
          answered++;
          if (a.selectedIdx === q.correctIndex) earned += weight;
        }
        break;
      }
    }
  }
  const percent = totalWeight > 0 ? Math.round((earned / totalWeight) * 100) : 0;
  return {
    earned: Math.round(earned * 10) / 10,
    totalWeight,
    percent,
    answered,
    total: questions.filter((q) => q.scored !== false).length,
  };
}

/**
 * Igual que computeQuizScore2027 pero desde los valores crudos del
 * formulario (values[`${quizField.id}__q${i}`]): para multiple/yesno es
 * el índice como texto; para los demás tipos es un JSON del payload.
 */
/**
 * Serializa los valores crudos del formulario (values[`${id}__q${i}`])
 * al arreglo Quiz2027Answer que se guarda en el envío y evalúa el PDF:
 * multiple/yesno → índice; tipos compuestos → payload JSON parseado.
 * También lo usa handleSave para construir data[quizField.id].
 */
export function parseQuiz2027RawAnswers(
  questions: QuizQuestion[],
  rawValues: (string | undefined)[]
): Quiz2027Answer[] {
  const answers: Quiz2027Answer[] = [];
  for (let i = 0; i < questions.length; i++) {
    const raw = rawValues[i];
    if (raw === undefined || raw === "") continue;
    const q = questions[i];
    const isComposite = q && COMPOSITE_KINDS.includes(q.kind ?? "");
    if (isComposite) {
      try {
        const payload = JSON.parse(raw) as Omit<Quiz2027Answer, "n" | "prompt" | "kind">;
        answers.push({ n: i + 1, prompt: q.prompt, kind: q.kind, ...payload });
      } catch {
        // payload corrupto → respuesta ignorada
      }
    } else {
      const idx = parseInt(raw, 10);
      if (!isNaN(idx)) {
        answers.push({
          n: i + 1,
          prompt: q.prompt,
          kind: q.kind ?? "multiple",
          selectedIdx: idx,
          selected: q.options[idx] ?? "",
        });
      }
    }
  }
  return answers;
}

const COMPOSITE_KINDS = [
  "multi",
  "matrix",
  "match",
  "vf",
  "vfshort",
  "shortmulti",
  "imagehunt",
  "sinolist",
];

export function computeQuizScore2027FromRaw(
  questions: QuizQuestion[],
  rawValues: (string | undefined)[]
): { earned: number; totalWeight: number; percent: number; answered: number; total: number } {
  const answers = parseQuiz2027RawAnswers(questions, rawValues);
  return computeQuizScore2027(questions, answers);
}

// ============================================================
// CUESTIONARIO CANÓNICO DEL FORMATO 2027
// ------------------------------------------------------------
// 32 preguntas valoradas (suma EXACTA = 100 pts) en 6 secciones +
// 2 listas SI/NO de constancia (scored: false, no califican).
// Las imágenes de las preguntas 15, 16 y 30 son las REALES del DOCX
// (ver src/lib/induccion2027-images.ts).
// ============================================================

const SECCION_COMERCIO = "SECTOR COMERCIO";
const SECCION_RESTAURANTES = "RESTAURANTES";
const SECCION_ADMIN = "ADMINISTRATIVO";
const SECCION_ALUMBRADO = "ALUMBRADO PUBLICO";
const SECCION_VEHICULOS = "VEHICULOS";
const SECCION_FERRETERIA = "FERRETERIA";

/** Selección única (multiple con una correcta). */
function single(
  prompt: string,
  options: string[],
  correctIndex: number,
  valuation: number,
  section: string,
  image?: string
): QuizQuestion {
  return {
    prompt,
    options,
    correctIndex,
    kind: "multiple",
    valuation,
    section,
    ...(image ? { image } : {}),
  };
}

/** Las 34 preguntas del formato 2027, en el orden del documento. */
function buildInduccion2027Questions(): QuizQuestion[] {
  return [
    // ---- SECCIÓN GENERAL (preguntas 1-4, selección única) ----
    single(
      "¿Cuál es el marco normativo que rige Sistema de Gestión de Seguridad y Salud en el Trabajo?",
      [
        "Decreto 1443 de 2014",
        "Resolución 1111 de 2017",
        "Decreto 1072 de 2015",
        "Resolución 0312 de 2019",
        "Demás normas aplicables a la organización en materia de la actividad económica",
      ],
      2,
      2.5,
      ""
    ),
    single(
      "¿Cuál es el documento que establece los compromisos de la empresa para proteger la salud y seguridad de sus trabajadores:",
      [
        "Política de seguridad Vial",
        "Reglamento Interno de Trabajo",
        "Política de SST",
        "Política del Uso de EPP",
      ],
      2,
      2.5,
      ""
    ),
    single(
      "¿Cuál es la sigla correcta que identifica al Sistema de Gestión de la Seguridad y Salud en el Trabajo?",
      ["SST", "SG-SST", "COPASST", "SST-SG"],
      1,
      2.5,
      ""
    ),
    single(
      "No es una responsabilidad del trabajador:",
      [
        "Informar sobre mi estado de salud",
        "Cumplir las normas de seguridad y salud en el trabajo",
        "Participar de las actividades de SST cuando yo dispongo",
        "Reportar los accidentes y usar los EPP.",
      ],
      2,
      2.5,
      ""
    ),

    // ---- SECTOR COMERCIO (preguntas 5-9) ----
    {
      prompt: "Relaciona con una línea cada peligro con su respectivo ejemplo:",
      options: [],
      correctIndex: -1,
      kind: "match",
      valuation: 4,
      section: SECCION_COMERCIO,
      matchItems: ["Biomecánico", "Físico", "Químico", "Biológico"],
      matchOptions: [
        "Contacto con sustancias químicas",
        "Movimientos repetitivos y posturas prolongadas.",
        "Exposición a ruido",
        "Contacto con microorganismos.",
      ],
      matchCorrect: [1, 2, 0, 3],
    },
    {
      prompt: "Brinde tres ejemplos de acto inseguro y condición insegura.",
      options: [],
      correctIndex: -1,
      kind: "shortmulti",
      valuation: 3,
      section: SECCION_COMERCIO,
      shortCriteria: [
        { label: "ACTO INSEGURO", lines: 3 },
        { label: "CONDICIÓN INSEGURA", lines: 3 },
      ],
    },
    {
      prompt:
        "De acuerdo con los conceptos explicados, marque con X el tipo de riesgo al que corresponda:",
      options: [],
      correctIndex: -1,
      kind: "matrix",
      valuation: 7,
      section: SECCION_COMERCIO,
      matrixColumns: [
        "Eléctrico",
        "Locativo",
        "Mecánico",
        "Biomecánico",
        "Químico",
        "Público",
        "Biológico",
        "Psicosocial",
      ],
      matrixRows: [
        "Caídas al mismo o diferente nivel.",
        "Sobreesfuerzos, molestias musculoesqueléticas.",
        "Cortes, golpes, atrapamientos o caída de objetos.",
        "Contacto eléctrico, quemaduras o incendio.",
        "Irritación, intoxicación o quemaduras.",
        "Agresiones, amenazas, estrés o lesiones.",
        "Exposición a microorganismos.",
      ],
      matrixCorrect: [1, 3, 2, 0, 4, 7, 6],
    },
    {
      prompt:
        "Situación de emergencia: Se activa la alarma de evacuación mientras te encuentras trabajando en la oficina. Marca con una X las acciones correctas.",
      options: [
        "Dirigirse al punto de encuentro",
        "Recoger todos los objetos personales antes de salir.",
        "Mantener la calma y suspender las actividades.",
        "Utilizar los ascensores para salir más rápido.",
        "Regresar a la oficina sin autorización.",
        "Seguir las instrucciones de los brigadistas.",
        "Seguir las rutas de evacuación señalizadas.",
      ],
      correctIndex: -1,
      kind: "multi",
      valuation: 4,
      section: SECCION_COMERCIO,
      multiCorrect: [0, 2, 5, 6],
    },
    {
      prompt: "Responda falso o verdadero las siguientes afirmaciones y responda:",
      options: [],
      correctIndex: -1,
      kind: "vfshort",
      valuation: 4,
      section: SECCION_COMERCIO,
      shortStatements: [
        "Un accidente de trabajo es un evento repentino que causa una lesión o enfermedad",
        "Un incidente de trabajo es una situación normal del día a día y no tengo que reportarlo",
      ],
      vfCorrect: ["V", "F"],
      shortCriteria: [
        { label: "Cuánto tiempo tengo para reportar un accidente ante la ARL", lines: 1 },
        { label: "¿Cuándo la empresa debe reportar al Ministerio de Trabajo y a la EPS?", lines: 1 },
      ],
    },

    // ---- RESTAURANTES (preguntas 10-13) ----
    single(
      "Cuando un trabajador identifica una condición insegura en el restaurante, como una fuga de gas, un piso mojado, ¿qué debe hacer?",
      [
        "Continuar con sus actividades y evitar involucrarse.",
        "Informar al jefe inmediato o responsable, señalizar si es necesario y evitar exponerse al peligro.",
        "Esperar a que otro compañero reporte la situación.",
        "Intentar solucionar el problema sin importar el riesgo",
      ],
      1,
      2.5,
      SECCION_RESTAURANTES
    ),
    single(
      "¿En materia de SG-SST, cuál es su responsabilidad frente a la ejecución de labores en el área de cocina y/o servicio?",
      [
        "Modificar los procedimientos de trabajo sin autorización.",
        "Identificar y reportar condiciones inseguras, utilizar adecuadamente los EPP y cumplir los procedimientos de seguridad.",
        "Realizar actividades para las cuales no ha recibido capacitación.",
        "Continuar trabajando, aunque identifique un riesgo que pueda ocasionar un accidente.",
      ],
      1,
      2.5,
      SECCION_RESTAURANTES
    ),
    {
      prompt:
        "De acuerdo a la clasificación de Peligros (GTC 45): Marque con una (X) el tipo de peligro al que corresponde cada situación presentada en el restaurante:",
      options: [],
      correctIndex: -1,
      kind: "matrix",
      valuation: 5,
      section: SECCION_RESTAURANTES,
      // Nota: en el DOCX la segunda columna dice "Cond. Seguridad"; se
      // corrige a "Mecánico" para que cada situación tenga un tipo de
      // peligro correcto asignable (cortaduras = peligro mecánico).
      matrixColumns: ["Biomecánico", "Mecánico", "Físico", "Biológico", "Químico"],
      matrixRows: [
        "a) Permanecer de pie durante periodos prolongados en la cocina",
        "b) Cortaduras por manipulación de cuchillos u otros utensilios de cocina",
        "c) Exposición a altas temperaturas de hornos y estufas",
        "d) Contacto con residuos orgánicos y microorganismos",
        "e) Manipulación de detergentes y desengrasantes",
      ],
      matrixCorrect: [0, 1, 2, 3, 4],
    },
    {
      prompt:
        "Protocolos de Emergencia Vial, Actos Inseguros y Reporte (Marque V si es Verdadero o F si es Falso):",
      options: [],
      correctIndex: -1,
      kind: "vf",
      valuation: 4,
      section: SECCION_RESTAURANTES,
      matrixRows: [
        "En caso de incendio en la cocina, debo activar el procedimiento de emergencia y seguir las instrucciones de evacuación",
        "Puedo usar un cuchillo con el mango deteriorado",
        "Si observo el piso mojado del restaurante debo señalizar el área",
        "La Política de Prevención de Alcohol y Sustancias Psicoactivas aplica antes y durante toda la jornada laboral, con tolerancia cero (0.0)",
      ],
      vfCorrect: ["V", "F", "V", "V"],
    },

    // ---- ADMINISTRATIVO (preguntas 14-18) ----
    single(
      "Si se lastima en la oficina, ¿qué debe hacer primero?",
      [
        "Esperar a ver si el dolor pasa.",
        "Reportarlo al final del mes.",
        "Informar de inmediato a su jefe y al área de SST, y recibir atención.",
        "Reportarlo solo si le dan incapacidad.",
      ],
      2,
      2.5,
      SECCION_ADMIN
    ),
    single(
      "¿Cuál es la forma correcta de levantar la caja de la imagen?",
      [
        "Doblar la espalda y levantarla rápido.",
        "Flexionar las rodillas, espalda recta y carga cerca del cuerpo, o pedir ayuda.",
        "Girar el tronco con la carga en las manos.",
        "Levantarla con una sola mano.",
      ],
      1,
      2.5,
      SECCION_ADMIN,
      IND27_IMG_CAJA
    ),
    single(
      "¿Según la GTC 45 qué tipo de peligro representa la siguiente imagen?",
      ["Físico", "Químico", "Biomecánico", "Locativo"],
      2,
      2.5,
      SECCION_ADMIN,
      IND27_IMG_POSTURA
    ),
    single(
      "Para alcanzar una carpeta en un estante alto del archivo, lo correcto es:",
      [
        "Subirse a una silla giratoria.",
        "Apilar cajas y pararse sobre ellas.",
        "Usar una escalera de tijera o banco estable, en buen estado.",
        "Apoyar un pie en el archivador y otro en el escritorio.",
      ],
      2,
      2.5,
      SECCION_ADMIN
    ),
    {
      prompt:
        "¿Cuáles de los siguientes son peligros a los que está expuesto el personal administrativo? (puede haber más de una correcta)",
      options: [
        "Postura prolongada y movimientos repetitivos de manos y muñecas.",
        "Presión por entrega de informes, atención a usuarios difíciles y jornadas largas.",
        "Cables sueltos, pisos húmedos y cajas en pasillos.",
        "Atmósferas explosivas y espacios confinados.",
        "Multitomas sobrecargadas y equipos en mal estado.",
      ],
      correctIndex: -1,
      kind: "multi",
      valuation: 5,
      section: SECCION_ADMIN,
      multiCorrect: [0, 1, 2, 4],
    },

    // ---- ALUMBRADO PUBLICO (preguntas 19-23) ----
    single(
      "Durante una actividad que implique exposición a riesgo eléctrico, ¿cuál es la conducta segura que debe adoptar el trabajador?",
      [
        "Intervenir equipos o redes si la tarea parece sencilla.",
        "Manipular conductores usando guantes de uso común.",
        "Cumplir el procedimiento de trabajo seguro y permitir la intervención únicamente a personal autorizado y competente.",
        "Continuar la labor aunque no se hayan identificado ni controlado las fuentes de energía.",
      ],
      2,
      2.5,
      SECCION_ALUMBRADO
    ),
    single(
      "Durante una emergencia en las instalaciones de la empresa, ¿cuál debe ser la actuación correcta de un trabajador?",
      [
        "Salir corriendo por cualquier puerta disponible.",
        "Mantener la calma, seguir las rutas de evacuación y atender las instrucciones de la brigada de emergencias.",
        "Regresar por sus pertenencias antes de evacuar.",
        "Permanecer en el puesto de trabajo hasta recibir una llamada del jefe inmediato.",
      ],
      1,
      2.5,
      SECCION_ALUMBRADO
    ),
    single(
      "Antes de iniciar un desplazamiento en un vehículo de la empresa, ¿cuál es la obligación principal del conductor?",
      [
        "Encender el motor y salir de inmediato.",
        "Realizar y registrar la inspección preoperacional y reportar las fallas identificadas.",
        "Revisar el vehículo únicamente cuando escuche un ruido extraño.",
        "Conducir unos minutos para comprobar si los frenos responden.",
      ],
      1,
      2.5,
      SECCION_ALUMBRADO
    ),
    single(
      "¿Cuál de los siguientes elementos de protección personal puede ser requerido para las actividades operativas en campo y desplazamientos?",
      [
        "EPP definido según la matriz de peligros y la tarea: casco, protección ocular, guantes adecuados, calzado de seguridad y prendas de alta visibilidad cuando aplique.",
        "Únicamente gorra y gafas oscuras.",
        "Guantes de tela para cualquier actividad eléctrica.",
        "Ninguno, los EPP solo se utilizan dentro de oficinas.",
      ],
      0,
      2.5,
      SECCION_ALUMBRADO
    ),
    single(
      "¿Cuál es la principal medida de seguridad que debe cumplir un trabajador antes de realizar una actividad en alturas?",
      [
        "Verificar que cuenta con los elementos de protección personal y el sistema de protección contra caídas adecuado.",
        "Realizar la actividad rápidamente para reducir el tiempo de exposición.",
        "Subir únicamente con la autorización verbal de un compañero.",
        "Utilizar cualquier arnés disponible, sin verificar su estado.",
      ],
      0,
      2.5,
      SECCION_ALUMBRADO
    ),

    // ---- VEHICULOS (preguntas 24-28) ----
    single(
      "De acuerdo con el Plan Estratégico de Seguridad Vial (PESV) y las normas de tránsito, sobre el uso del teléfono celular durante la conducción se establece que:",
      [
        "Está permitido si el vehículo va a menos de 30 km/h.",
        "Se puede usar libremente para responder mensajes de clientes o ubicación.",
        "Está estrictamente prohibido manipular dispositivos móviles; para atender llamadas o GPS se debe estacionar en un lugar seguro.",
        "Solo los auxiliares de ruta pueden usar el celular del conductor mientras este conduce.",
      ],
      2,
      2.5,
      SECCION_VEHICULOS
    ),
    single(
      "Si durante un recorrido largo o jornada nocturna el conductor percibe señales de fatiga, cansancio visual o microsueños, ¿qué acción debe tomar?",
      [
        "Abrir la ventana, subir el volumen de la radio y acelerar para llegar pronto.",
        "Detener el vehículo en un lugar seguro e iluminado, realizar una pausa activa/descanso de 15 a 20 minutos y reportar la novedad.",
        "Tomar bebidas energizantes y continuar conduciendo sin detenerse.",
        "Pedirle al auxiliar de ruta que conduzca aunque no tenga licencia vigente.",
      ],
      1,
      2.5,
      SECCION_VEHICULOS
    ),
    single(
      "Durante la operación en patios de maniobras, muelles de carga o vías públicas, ¿cuál de los siguientes Elementos de Protección Personal (EPP) es indispensable para ser visible ante otros vehículos?",
      [
        "Chaleco o prenda de alta visibilidad con cintas reflectivas, además del calzado de seguridad con puntera.",
        "Únicamente gafas oscuras y gorra.",
        "Guantes de látex desechables.",
        "Ninguno, los EPP solo se utilizan dentro de oficinas.",
      ],
      0,
      2.5,
      SECCION_VEHICULOS
    ),
    {
      prompt:
        "Clasificación de Peligros (GTC 45) en Operaciones Logísticas: Marque con una (X) el tipo de peligro al que corresponde cada situación descrita en el transporte y bodega:",
      options: [],
      correctIndex: -1,
      kind: "matrix",
      valuation: 5,
      section: SECCION_VEHICULOS,
      matrixColumns: ["Biomecánico", "Cond. Seguridad (Vial/Locativo)", "Físico", "Público", "Químico"],
      matrixRows: [
        "a) Postura sedente prolongada al volante y vibración de cuerpo entero.",
        "b) Piso húmedo o con derrame de aceite en el patio de maniobras / muelle.",
        "c) Robo, atraco o asonada durante la entrega de mercancía en zona urbana.",
        "d) Exposición a ruido constante del motor y altas temperaturas en ruta.",
        "e) Manipulación de baterías, combustibles o productos de limpieza sin etiqueta.",
      ],
      matrixCorrect: [0, 1, 3, 2, 4],
    },
    {
      prompt:
        "Protocolos de Emergencia Vial, Actos Inseguros y Reporte (Marque V si es Verdadero o F si es Falso):",
      options: [],
      correctIndex: -1,
      kind: "vf",
      valuation: 4,
      section: SECCION_VEHICULOS,
      matrixRows: [
        "Si ocurre un choque leve sin heridos o un incidente (casi accidente), no es necesario reportarlo.",
        "Si en la zona de descargue se encuentra un derrame de aceite se considera un acto inseguro.",
        "El extintor del vehículo debe revisarse mensualmente verificando que la aguja del manómetro esté en la zona verde y su carga vigente de acuerdo al Plan de Emergencia.",
        "La Política de Prevención de Alcohol y Sustancias Psicoactivas aplica antes y durante toda la jornada laboral, con tolerancia cero (0.0), así como la política de SST busca proteger a los trabajadores.",
      ],
      vfCorrect: ["F", "F", "V", "V"],
    },

    // ---- FERRETERIA (preguntas 29-32) ----
    {
      prompt: "Teniendo en cuenta cada situación (Marque V si es Verdadero o F si es Falso):",
      options: [],
      correctIndex: -1,
      kind: "vf",
      valuation: 4,
      section: SECCION_FERRETERIA,
      matrixRows: [
        "Una caja que cae cerca de un trabajador: se debe reportar para investigar causas y prevenir que se repita",
        "Situación de accidente de trabajo: una lesión ocurrida por causa o con ocasión del trabajo.",
        "En una estantería, los materiales más pesados se deben ubicar en la orilla",
        "Si el material es voluminoso y pesado, debo solicitar apoyo o usar una ayuda mecánica",
        "Acto inseguro: subirse a la estantería para alcanzar un producto.",
        "¿Girar el dorso en el levantamiento de una carga, es una práctica segura?",
        "Condición insegura: piso resbaloso sin señalizar.",
        "Responsabilidades de los trabajadores: cumplir procedimientos, usar EPP y reportar peligros.",
        "Escuchar la alarma de evacuación es sinónimo de correr y salir",
        "A un compañero lesionado lo muevo inmediatamente del lugar de los hechos",
      ],
      vfCorrect: ["V", "V", "F", "V", "V", "F", "V", "V", "F", "F"],
    },
    {
      prompt:
        "Encierra y enumera 3 peligros que encuentres en la imagen y escribe qué riesgo puede generar:",
      options: [],
      correctIndex: -1,
      kind: "imagehunt",
      valuation: 2,
      section: SECCION_FERRETERIA,
      image: IND27_IMG_FERRETERIA,
      shortCriteria: [
        { label: "Peligro encontrado", lines: 3 },
        { label: "Riesgo que puede generar", lines: 3 },
      ],
    },
    {
      prompt: "Escribe 3 de los principales peligros a los que estás expuesto en tu puesto de trabajo",
      options: [],
      correctIndex: -1,
      kind: "shortmulti",
      valuation: 2,
      section: SECCION_FERRETERIA,
      shortCriteria: [{ label: "PELIGROS", lines: 3 }],
    },
    {
      prompt: "Relaciona la letra correspondiente de la definición correcta",
      options: [],
      correctIndex: -1,
      kind: "match",
      valuation: 2,
      section: SECCION_FERRETERIA,
      matchItems: [
        "Política de No Alcohol y Sustancias psicoactivas",
        "Reglamento de Higiene y seguridad industrial",
        "Política de prevención acoso laboral, sexual y de género",
        "Mecanismos de comunicación del SG-SST",
        "Reglamento Interno de Trabajo",
        "Manual de Funciones",
      ],
      matchOptions: [
        "Documento que establece las normas, derechos, obligaciones y prohibiciones que deben cumplir empleados y empleadores en una empresa.",
        "Son medidas para evitar y sancionar cualquier tipo de acoso dentro del trabajo.",
        "Es un documento formal de gestión que describe detalladamente las responsabilidades, tareas, objetivos, requisitos y relaciones jerárquicas de cada cargo dentro de una empresa.",
        "Son los medios que usa la empresa y/o trabajadores para informar sobre seguridad y salud en el trabajo, como lo son los comités del SG-SST, carteleras, medios digitales y/o electrónicos, entre otros.",
        "Es una política que prohíbe el consumo de alcohol y cualquier otra sustancia psicoactiva en el trabajo para prevenir accidentes.",
        "Documento técnico que contiene: información general de la empresa, identificación de riesgo, obligaciones de la empresa y los trabajadores, actividades de medicina preventiva.",
      ],
      matchCorrect: [4, 2, 5, 3, 0, 1],
    },

    // ---- CONSTANCIAS SI/NO (no califican) ----
    {
      prompt: "¿ME FUERON SOCIALIZADOS LOS SIGUIENTES TEMAS?",
      options: [],
      correctIndex: -1,
      kind: "sinolist",
      section: "",
      scored: false,
      matrixColumns: ["SI", "NO"],
      matrixRows: [
        "Política de SST, No Alcohol y Sustancias Psicoactivas, Política de Prevención de acoso laboral, sexual y de género.",
        "Matriz de Identificación de Peligros y valoración de riesgos",
        "Matriz de Elementos de Protección Personal",
        "Mecanismos de comunicación en materia del SG-SST",
        "Roles y Responsabilidades de acuerdo al rol que desempeño en el SG-SST",
        "Comités dentro del SG-SST (COPASST, CCL, Brigadas de Emergencia)",
        "Procedimiento de reporte de accidente, incidente y enfermedad laboral",
        "Plan de Emergencia",
        "Actos y condiciones inseguras",
        "Reglamento de Higiene y Seguridad Industrial",
        "Matriz de requisitos legales",
      ],
    },
    {
      prompt: "TALENTO HUMANO",
      options: [],
      correctIndex: -1,
      kind: "sinolist",
      section: "",
      scored: false,
      matrixColumns: ["SI", "NO"],
      matrixRows: [
        "¿Le han socializado el reglamento Interno de Trabajo de la empresa, conoce cuales son las prohibiciones, derechos y deberes?",
        "¿Conoce usted las funciones de su cargo?",
      ],
    },
  ];
}

/**
 * Crea el campo tipo "quiz" del formato Inducción 2027 con sus 34
 * preguntas canónicas (32 valoradas que suman 100 pts + 2 listas SI/NO
 * de constancia que no califican).
 */
export function buildInduccion2027QuizField(label = "Cuestionario"): TemplateField {
  const questions = buildInduccion2027Questions();
  // Verificación dura: las valoraciones de las preguntas calificables
  // DEBEN sumar exactamente 100 pts (requisito del formato).
  const total = questions
    .filter((q) => q.scored !== false)
    .reduce((s, q) => s + (typeof q.valuation === "number" && q.valuation > 0 ? q.valuation : 0), 0);
  if (Math.round(total * 10) / 10 !== 100) {
    console.error(
      "[induccion2027] ERROR DE VALORACIONES: la suma de las preguntas calificables es",
      total,
      "pts y debe ser 100."
    );
  }
  return {
    id: cryptoRandomId(),
    label,
    type: "quiz",
    required: true,
    questions,
  };
}

/**
 * Campos complementarios del formato Inducción 2027: responsable (con el
 * texto por defecto), firma del responsable, fecha, calificación (auto) y
 * tabla de participantes con las columnas del formato.
 */
export function buildInduccion2027ExtraFields(): TemplateField[] {
  return [
    {
      id: cryptoRandomId(),
      label: "Responsable de la actividad",
      type: "text",
      required: false,
      defaultValue: IND27_RESPONSABLE_DEFAULT,
      placeholder: "Nombre del responsable",
    },
    {
      id: cryptoRandomId(),
      label: "Firma del responsable",
      type: "signature",
      required: false,
    },
    {
      id: cryptoRandomId(),
      label: "Fecha",
      type: "date",
      required: false,
    },
    {
      id: cryptoRandomId(),
      label: "Calificación",
      type: "text",
      required: false,
      placeholder: "Se calcula automáticamente",
    },
    {
      id: cryptoRandomId(),
      label: "Participantes",
      type: "participants",
      required: false,
      columns: ["Nombres y Apellidos", "Cédula", "Firma"],
    },
  ];
}

// Helper local para generar IDs (evita importar uuid aquí)
function cryptoRandomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "q" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ============================================================
// CONSTRUCTOR DEL HTML MODULAR DEL PDF (estilo cuestionario)
// ------------------------------------------------------------
// Cada pregunta es una TABLA (modelo SEACOR):
//   fila 1 → enunciado con franja gris + valoración;
//   fila 2 → col 1 respuestas / col 2 imagen centrada (si la hay).
// Las preguntas se listan una debajo de la otra, agrupadas por sección
// (franja gris por sección). Al final: tablas SI/NO de constancia,
// PARTICIPANTES y la Nota en negrita justificada.
// ============================================================

function escapeHtml27(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseParticipants27(value: string): Record<string, string>[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as Record<string, string>[]) : [];
  } catch {
    return [];
  }
}

function getRowValue27(row: Record<string, string>, possibleKeys: string[]): string {
  for (const key of possibleKeys) {
    const hit = Object.keys(row).find((k) => k.toLowerCase().trim() === key.toLowerCase().trim());
    if (hit && row[hit]) return row[hit];
  }
  return "";
}

const LETTERS27 = "abcdefghij";
const fmtPts27 = (n: number) => {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

/** Recuadro de respuesta (la X es un gradiente CSS, modelo SEACOR). */
function box27(marked: boolean): string {
  return `<span class="rs-i27-box${marked ? " rs-i27-box-x" : ""}"></span>`;
}

/** Cuerpo de la respuesta según el tipo de pregunta. */
function questionBody27(q: QuizQuestion, a: Quiz2027Answer | undefined): string {
  if (!q) return "";

  switch (q.kind) {
    // ---- Selección única / Sí-No ----
    case "multiple":
    case "yesno": {
      let selectedIdx: number | null = null;
      if (typeof a?.selectedIdx === "number" && a.selectedIdx >= 0) selectedIdx = a.selectedIdx;
      else if (a?.selected) {
        const found = q.options.findIndex(
          (o) => o.trim().toLowerCase() === a.selected!.trim().toLowerCase()
        );
        if (found >= 0) selectedIdx = found;
      }
      const opts = q.options
        .map((opt, i) => {
          // La imagen de la opción (si la plantilla la define) va debajo
          // de la etiqueta, indentada (modelo SEACOR).
          const optImg = q.optionImages?.[i];
          const optImgHtml =
            optImg && optImg.startsWith("data:image/")
              ? `<img src="${escapeHtml27(optImg)}" alt="Opción ${LETTERS27[i] ?? i + 1}" class="rs-i27-opt-img" />`
              : "";
          return (
            `<div class="rs-i27-opt-wrap">` +
            `<div class="rs-i27-opt">${box27(selectedIdx === i)}` +
            `<span class="rs-i27-opt-label">${escapeHtml27(opt)}</span></div>` +
            optImgHtml +
            `</div>`
          );
        })
        .join("");
      return `<div class="rs-i27-options">${opts}</div>`;
    }

    // ---- Marcar con X TODAS las correctas ----
    case "multi": {
      const checked = new Set(a?.checked ?? []);
      const opts = q.options
        .map(
          (opt, i) =>
            `<div class="rs-i27-opt-wrap">` +
            `<div class="rs-i27-opt">${box27(checked.has(i))}` +
            `<span class="rs-i27-opt-label">${escapeHtml27(opt)}</span></div>` +
            `</div>`
        )
        .join("");
      return `<div class="rs-i27-options">${opts}</div>`;
    }

    // ---- Tabla situaciones × tipos (una X por fila) ----
    case "matrix": {
      const cols = q.matrixColumns ?? [];
      const rows = q.matrixRows ?? [];
      const head = cols
        .map((c) => `<th>${escapeHtml27(c)}</th>`)
        .join("");
      const body = rows
        .map((row, ri) => {
          const picked = a?.cells?.[ri];
          const cells = cols
            .map((_c, ci) => `<td class="rs-i27-mcell">${box27(picked === ci)}</td>`)
            .join("");
          return `<tr><td class="rs-i27-mrow">${escapeHtml27(row)}</td>${cells}</tr>`;
        })
        .join("");
      return (
        `<table class="rs-i27-matrix"><tbody>` +
        `<tr><th class="rs-i27-mrow-head"></th>${head}</tr>${body}` +
        `</tbody></table>`
      );
    }

    // ---- Relacione por letra ----
    case "match": {
      const items = q.matchItems ?? [];
      const options = q.matchOptions ?? [];
      const correct = q.matchCorrect ?? [];
      const rows = items
        .map((item, ii) => {
          const picked = a?.matches?.[ii];
          const isOk = picked !== undefined && picked !== null && picked === correct[ii];
          const letter = picked !== undefined && picked !== null ? LETTERS27[picked]?.toUpperCase() ?? "?" : "";
          return (
            `<tr>` +
            `<td class="rs-i27-mi-item">${escapeHtml27(item)}</td>` +
            `<td class="rs-i27-mi-letter"><span class="rs-i27-letter${isOk ? "" : ""}">${escapeHtml27(letter)}</span></td>` +
            `</tr>`
          );
        })
        .join("");
      const legend = options
        .map((opt, oi) => `<div class="rs-i27-legend-item"><b>${LETTERS27[oi]})</b> ${escapeHtml27(opt)}</div>`)
        .join("");
      return (
        `<table class="rs-i27-match"><tbody>${rows}</tbody></table>` +
        `<div class="rs-i27-match-legend">${legend}</div>`
      );
    }

    // ---- Afirmaciones V/F ----
    case "vf": {
      const rows = q.matrixRows ?? [];
      const body = rows
        .map((row, ri) => {
          const picked = a?.vf?.[ri];
          return (
            `<tr><td class="rs-i27-mrow">${escapeHtml27(row)}</td>` +
            `<td class="rs-i27-mcell">${box27(picked === "V")}</td>` +
            `<td class="rs-i27-mcell">${box27(picked === "F")}</td></tr>`
          );
        })
        .join("");
      return (
        `<table class="rs-i27-matrix rs-i27-vf"><tbody>` +
        `<tr><th class="rs-i27-mrow-head"></th><th>V</th><th>F</th></tr>${body}` +
        `</tbody></table>`
      );
    }

    // ---- Respuesta corta con criterios y N líneas ----
    case "shortmulti":
    case "imagehunt": {
      const shorts = a?.shorts ?? [];
      const crit = q.shortCriteria ?? [{ label: "", lines: q.huntLines ?? 3 }];
      if (q.kind === "imagehunt") {
        // P30: 3 pares "peligro → riesgo" (primera mitad / segunda mitad).
        const half = Math.floor((q.shortCriteria ?? []).reduce((s, c) => s + c.lines, 0) / 2);
        const rows = [0, 1, 2]
          .map((k) => {
            const pel = shorts[k] ?? "";
            const ris = shorts[half + k] ?? "";
            return (
              `<div class="rs-i27-short-crit">` +
              `${k + 1}. Peligro: <span class="rs-i27-line">${escapeHtml27(pel) || "&nbsp;"}</span>` +
              ` &nbsp;→&nbsp; Riesgo: <span class="rs-i27-line">${escapeHtml27(ris) || "&nbsp;"}</span>` +
              `</div>`
            );
          })
          .join("");
        return `<div class="rs-i27-options">${rows}</div>`;
      }
      let li = 0;
      const blocks = crit
        .map((c) => {
          const lines = Array.from({ length: c.lines || 0 }, (_x, k) => {
            const t = shorts[li] ?? "";
            li++;
            return (
              `<div class="rs-i27-short-line">` +
              `${c.lines > 1 ? `${k + 1}) ` : ""}` +
              `<span class="rs-i27-line">${escapeHtml27(t) || "&nbsp;"}</span>` +
              `</div>`
            );
          }).join("");
          return (
            `<div class="rs-i27-short-crit">` +
            (c.label ? `<div class="rs-i27-short-crit-label">${escapeHtml27(c.label)}</div>` : "") +
            lines +
            `</div>`
          );
        })
        .join("");
      return `<div class="rs-i27-options">${blocks}</div>`;
    }

    // ---- V/F por enunciado + cortas ----
    case "vfshort": {
      const st = q.shortStatements ?? [];
      const vf = a?.vf ?? [];
      const vfRows = st
        .map((row, ri) => {
          const picked = vf[ri];
          return (
            `<tr><td class="rs-i27-mrow">${escapeHtml27(row)}</td>` +
            `<td class="rs-i27-mcell">${box27(picked === "V")}</td>` +
            `<td class="rs-i27-mcell">${box27(picked === "F")}</td></tr>`
          );
        })
        .join("");
      const shorts = a?.shorts ?? [];
      const crit = q.shortCriteria ?? [];
      let li = 0;
      const shortBlocks = crit
        .map((c) => {
          const lines = Array.from({ length: c.lines || 0 }, (_x, k) => {
            const t = shorts[li] ?? "";
            li++;
            return `<div class="rs-i27-short-line"><span class="rs-i27-line">${escapeHtml27(t) || "&nbsp;"}</span></div>`;
          }).join("");
          return `<div class="rs-i27-short-crit"><div class="rs-i27-short-crit-label">${escapeHtml27(c.label)}</div>${lines}</div>`;
        })
        .join("");
      return (
        `<div class="rs-i27-options">` +
        `<table class="rs-i27-matrix rs-i27-vf"><tbody>` +
        `<tr><th class="rs-i27-mrow-head"></th><th>V</th><th>F</th></tr>${vfRows}` +
        `</tbody></table>` +
        shortBlocks +
        `</div>`
      );
    }

    default:
      return "";
  }
}

/** Tabla SI/NO de constancia (preguntas kind="sinolist", no califican). */
function sinoTable27(q: QuizQuestion, a: Quiz2027Answer | undefined): string {
  const cols = q.matrixColumns ?? ["SI", "NO"];
  const rows = q.matrixRows ?? [];
  const body = rows
    .map((row, ri) => {
      const picked = a?.cells?.[ri];
      const cells = cols
        .map((_c, ci) => `<td class="rs-i27-sino-cell">${box27(picked === ci)}</td>`)
        .join("");
      return `<tr><td class="rs-i27-sino-item">${escapeHtml27(row)}</td>${cells}</tr>`;
    })
    .join("");
  const head = cols.map((c) => `<th class="rs-i27-sino-col">${escapeHtml27(c)}</th>`).join("");
  return (
    `<table class="rs-i27-sino">` +
    `<tr><td class="rs-i27-sino-title" colspan="${1 + cols.length}">${escapeHtml27(q.prompt)}</td></tr>` +
    `<tr><th class="rs-i27-sino-head"></th>${head}</tr>` +
    body +
    `</table>`
  );
}

/** CSS del documento (autocontenido, prefijo rs-i27-). */
const IND27_CSS = `
    .rs-i27-document {
      font-family: Calibri, "Segoe UI", Arial, sans-serif;
      color: #000000;
      font-size: 10.5pt;
      width: 100%;
    }
    .rs-i27-table { width: 100%; border-collapse: collapse; }
    .rs-i27-table td, .rs-i27-table th { border: 1px solid #000000; padding: 3px 6px; }
    .rs-i27-header th { background-color: #d9d9d9; text-align: center; font-weight: bold; }
    .rs-i27-header td { text-align: center; }
    .rs-i27-calif { font-weight: bold; }
    .rs-i27-instruction {
      text-align: center; font-weight: bold; font-size: 11pt;
      margin: 12px 0 10px 0;
    }
    .rs-i27-section {
      background-color: #d9d9d9; border: 1px solid #000000;
      text-align: center; font-weight: bold; font-size: 11pt;
      padding: 4px 6px; margin: 10px 0 8px 0;
    }
    .rs-i27-qtable {
      width: 100%; border-collapse: collapse; table-layout: fixed;
      margin: 0 0 7px 0;
    }
    .rs-i27-qtable td { border: 1px solid #000000; }
    .rs-i27-qhead {
      background-color: #d9d9d9; font-weight: bold; font-size: 10.5pt;
      text-align: left; padding: 4px 6px;
    }
    .rs-i27-qpts { float: right; font-weight: normal; font-size: 9pt; }
    .rs-i27-qbody { vertical-align: top; padding: 5px 6px 5px 10px; }
    .rs-i27-qimgcell { width: 190px; vertical-align: middle; text-align: center; padding: 5px 6px; }
    .rs-i27-qimgcell img {
      max-width: 178px; max-height: 120px; object-fit: contain;
      display: inline-block;
    }
    .rs-i27-options { margin-left: 8px; }
    .rs-i27-opt-wrap { margin: 0 0 4px 0; }
    .rs-i27-opt {
      display: flex; align-items: center; gap: 7px;
      font-size: 10.5pt; margin: 0; text-align: left;
    }
    .rs-i27-box {
      flex: 0 0 auto; width: 15px; height: 15px;
      border: 1.4px solid #000000; display: block; padding: 0;
    }
    .rs-i27-box-x {
      background-image:
        linear-gradient(45deg, transparent 40%, #000000 40%, #000000 60%, transparent 60%),
        linear-gradient(-45deg, transparent 40%, #000000 40%, #000000 60%, transparent 60%);
      background-size: 66% 66%; background-position: center; background-repeat: no-repeat;
    }
    .rs-i27-opt-label { flex: 1 1 auto; min-width: 0; }
    .rs-i27-opt-img {
      max-height: 72px; max-width: 140px; display: block;
      margin: 2px 0 4px 24px; object-fit: contain;
    }
    .rs-i27-matrix { width: 100%; border-collapse: collapse; margin: 2px 0; }
    .rs-i27-matrix th, .rs-i27-matrix td {
      border: 1px solid #000000; padding: 3px 4px;
    }
    .rs-i27-matrix th {
      font-size: 7.5pt; font-weight: bold; text-align: center;
      background-color: #f0f0f0;
    }
    .rs-i27-vf th { font-size: 10.5pt; width: 36px; }
    .rs-i27-mrow { text-align: left; font-size: 10pt; }
    .rs-i27-mrow-head { width: auto; }
    .rs-i27-mcell { text-align: center; vertical-align: middle; }
    .rs-i27-mcell .rs-i27-box { display: inline-block; }
    .rs-i27-match { width: 62%; border-collapse: collapse; margin: 2px 0; }
    .rs-i27-match td { border: 1px solid #000000; padding: 3px 6px; }
    .rs-i27-mi-item { text-align: left; font-size: 10pt; }
    .rs-i27-mi-letter { width: 40px; text-align: center; }
    .rs-i27-letter {
      display: inline-block; min-width: 18px; text-align: center;
      font-weight: bold; font-size: 11pt;
    }
    .rs-i27-match-legend { margin: 6px 0 0 0; }
    .rs-i27-legend-item { font-size: 9pt; margin: 0 0 3px 0; text-align: left; }
    .rs-i27-short-crit { margin: 0 0 6px 0; }
    .rs-i27-short-crit-label { font-weight: bold; font-size: 10pt; margin: 0 0 3px 0; }
    .rs-i27-short-line { margin: 0 0 6px 8px; font-size: 10.5pt; text-align: left; }
    .rs-i27-line {
      display: inline-block; min-width: 260px; min-height: 18px;
      border-bottom: 1px solid #000000; padding: 0 6px 4px 6px;
      font-weight: bold; vertical-align: bottom;
    }
    .rs-i27-sino { width: 100%; border-collapse: collapse; margin: 0 0 8px 0; }
    .rs-i27-sino td, .rs-i27-sino th { border: 1px solid #000000; padding: 3px 6px; }
    .rs-i27-sino-title {
      background-color: #d9d9d9; font-weight: bold; text-align: center;
      font-size: 10.5pt;
    }
    .rs-i27-sino-head { background-color: #d9d9d9; font-weight: bold; text-align: center; }
    .rs-i27-sino-col { width: 70px; text-align: center; font-weight: bold; background-color: #d9d9d9; }
    .rs-i27-sino-item { text-align: left; font-size: 10pt; }
    .rs-i27-sino-cell { text-align: center; vertical-align: middle; }
    .rs-i27-sino-cell .rs-i27-box { display: inline-block; }
    .rs-i27-participants { margin-top: 14px; }
    .rs-i27-participants .rs-i27-part-title {
      text-align: center; font-weight: bold; background-color: #d9d9d9;
    }
    .rs-i27-participants th {
      text-align: center; font-weight: bold; background-color: #d9d9d9;
    }
    .rs-i27-participants td { height: 34px; text-align: left; }
    .rs-i27-note {
      font-weight: bold; text-align: justify; font-size: 10pt;
      margin: 12px 0 0 0;
    }
`;

export function buildInduccion2027ModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};

  const quizField = fields.find((f) => f.type === "quiz");
  const questions = quizField?.questions ?? [];

  // ---- Respuestas diligenciadas (payload JSON por pregunta) ----
  let answers: Quiz2027Answer[] = [];
  if (quizField && data[quizField.id]) {
    try {
      const parsed = JSON.parse(data[quizField.id]);
      if (Array.isArray(parsed)) answers = parsed as Quiz2027Answer[];
    } catch {
      // payload malformado → cuestionario sin respuestas
    }
  }
  const answerFor = (i: number): Quiz2027Answer | undefined =>
    answers.find((a) => a && a.n === i + 1) ?? answers[i];

  // ---- Calificación ponderada (→ 100%) ----
  const score = computeQuizScore2027(questions, answers);
  const calificacionText = `${score.percent}% (${fmtPts27(score.earned)}/${fmtPts27(score.totalWeight)} pts)`;

  // ---- Campos complementarios por etiqueta ----
  const normLabel = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const getValue = (label: string, type?: TemplateField["type"]): string => {
    const f = fields.find(
      (fld) => normLabel(fld.label) === label && (!type || fld.type === type)
    );
    if (!f) return "";
    return data[f.id] ?? f.defaultValue ?? "";
  };

  const responsable =
    getValue("responsable de la actividad").trim() || IND27_RESPONSABLE_DEFAULT;

  const firmaValue = getValue("firma del responsable", "signature");
  const firmaCell = firmaValue && firmaValue.startsWith("data:image/")
    ? `<img src="${escapeHtml27(firmaValue)}" alt="Firma" style="max-height: 44px; max-width: 130px; object-fit: contain; display: block; margin: 0 auto;" />`
    : "&nbsp;";

  const fechaRaw = getValue("fecha");
  const fechaIso = fechaRaw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const fecha = fechaIso
    ? `${fechaIso[3]}/${fechaIso[2]}/${fechaIso[1]}`
    : escapeHtml27(fechaRaw) || "&nbsp;";

  // ---- Bloques de preguntas (una debajo de la otra, por sección) ----
  const scored = questions.filter((q) => q.scored !== false);
  const sinoLists = questions.filter((q) => q.scored === false);

  let questionsHtml = "";
  let lastSection: string | null = null;
  scored.forEach((q, qi) => {
    const a = answerFor(questions.indexOf(q) >= 0 ? questions.indexOf(q) : qi);
    // Franja de sección cuando cambia (las preguntas sin sección no llevan barra).
    if (q.section && q.section !== lastSection) {
      questionsHtml += `<div class="rs-i27-section">${escapeHtml27(q.section)}</div>`;
    }
    lastSection = q.section ?? "";

    const qImage =
      a?.image && a.image.startsWith("data:image/")
        ? a.image
        : q.image && q.image.startsWith("data:image/")
          ? q.image
          : "";

    const bodyHtml = questionBody27(q, a);
    const num = qi + 1;

    questionsHtml += `
      <table class="rs-i27-qtable">
        <tbody>
          <tr>
            <td class="rs-i27-qhead"${qImage ? ' colspan="2"' : ""}><span class="rs-i27-qnum">${num}.</span> ${escapeHtml27(q.prompt)}<span class="rs-i27-qpts">(${fmtPts27(q.valuation ?? 0)} pts)</span></td>
          </tr>
          <tr>
            <td class="rs-i27-qbody">${bodyHtml}</td>
            ${qImage ? `<td class="rs-i27-qimgcell"><img src="${escapeHtml27(qImage)}" alt="Imagen pregunta ${num}" /></td>` : ""}
          </tr>
        </tbody>
      </table>
    `;
  });

  // ---- Listas SI/NO de constancia (después del cuestionario) ----
  let sinoHtml = "";
  sinoLists.forEach((q) => {
    const idx = questions.indexOf(q);
    sinoHtml += sinoTable27(q, answerFor(idx));
  });

  // ---- Tabla de participantes ----
  const partField = fields.find((f) => f.type === "participants");
  const partValue = partField ? (data[partField.id] ?? "") : "";
  const partRows = parseParticipants27(partValue);
  const MIN_PARTICIPANT_ROWS = 6;
  let partRowsHtml = "";
  const shownRows = Math.max(partRows.length, MIN_PARTICIPANT_ROWS);
  for (let i = 0; i < shownRows; i++) {
    const row = partRows[i] ?? {};
    const nombre = getRowValue27(row, ["Nombres y Apellidos", "Nombre y Apellido", "Nombre", "Nombre completo"]);
    const cedula = getRowValue27(row, ["Cédula", "Cedula"]);
    const firma = getRowValue27(row, ["Firma"]);
    const firmaImg = firma && firma.startsWith("data:image/")
      ? `<img src="${escapeHtml27(firma)}" alt="Firma" style="max-height: 36px; max-width: 120px; object-fit: contain; display: block; margin: 0 auto;" />`
      : "&nbsp;";
    partRowsHtml += `
      <tr>
        <td>${escapeHtml27(nombre) || "&nbsp;"}</td>
        <td>${escapeHtml27(cedula) || "&nbsp;"}</td>
        <td>${firmaImg}</td>
      </tr>
    `;
  }

  return `
    <style>${IND27_CSS}</style>
    <div class="rs-i27-document">
      <table class="rs-i27-table rs-i27-header">
        <tbody>
          <tr>
            <th style="width: 38%;">RESPONSABLE DE LA ACTIVIDAD</th>
            <th style="width: 22%;">FIRMA</th>
            <th style="width: 18%;">FECHA</th>
            <th style="width: 22%;">CALIFICACIÓN:</th>
          </tr>
          <tr>
            <td>${escapeHtml27(responsable)}</td>
            <td>${firmaCell}</td>
            <td>${fecha}</td>
            <td class="rs-i27-calif">${escapeHtml27(calificacionText)}</td>
          </tr>
        </tbody>
      </table>

      <p class="rs-i27-instruction">Marque con una X las respuestas correctas:</p>

      <div class="rs-i27-questions">${questionsHtml}</div>

      ${sinoHtml}

      <table class="rs-i27-table rs-i27-participants">
        <tbody>
          <tr>
            <td colspan="3" class="rs-i27-part-title">PARTICIPANTES DE LA INDUCCIÓN Y/O REINDUCCIÓN</td>
          </tr>
          <tr>
            <th style="width: 55%;">NOMBRES Y APELLIDOS</th>
            <th style="width: 25%;">CÉDULA</th>
            <th style="width: 20%;">FIRMA</th>
          </tr>
          ${partRowsHtml}
        </tbody>
      </table>
      ${buildAttendanceNoteHtml()}
    </div>
  `;
}
