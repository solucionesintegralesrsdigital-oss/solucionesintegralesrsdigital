// ============================================================
// R&S DIGITAL — Helpers para cuestionarios (plantillas tipo
// "inducción" / "reinducción")
// ============================================================
//
// Una plantilla se considera cuestionario cuando su nombre
// contiene "inducción" o "reinducción" (case-insensitive,
// ignorando tildes). En ese caso:
//
//   - Los ítems numerados (1., 2., 3... o 1), 2), ...) son
//     las PREGUNTAS.
//   - Los ítems con letras (a., b., c... o a), b), ...) son
//     las OPCIONES de la pregunta inmediatamente anterior.
//   - La primera opción se marca como correcta por defecto;
//     el administrador puede cambiarla en el editor.
//   - En la zona de participantes, las columnas por defecto
//     son: "Nombre completo", "Cédula", "Firma".
//   - Se añade automáticamente un campo "Calificación" que
//     muestra el porcentaje de respuestas correctas.
// ============================================================

import type { QuizQuestion, TemplateField } from "@/lib/types";

/**
 * Devuelve true si el nombre de la plantilla contiene
 * "inducción" o "reinducción" (sin tildes, case-insensitive).
 */
export function isQuizTemplate(name: string): boolean {
  const normalized = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return /induccion|reinduccion/.test(normalized);
}

// Patrones para detectar preguntas y opciones
// Pregunta: "1. ...", "1) ...", "1- ...", "1, ..."  (número seguido de puntuación)
const QUESTION_RE = /^\s*(\d{1,3})\s*[.):,\-]\s+(.+)$/i;
// Opción: "a. ...", "a) ...", "a- ...", "a, ...", "a)" (letra sola a-z)
const OPTION_RE = /^\s*([a-zA-Z])\s*[.):,\-]\s+(.+)$/i;
// Opción inline: detectar "a) ..." o "a. ..." dentro de una línea de texto
// (para PDFs que extraen todo en una sola línea). Captura la letra y el texto
// hasta la siguiente opción o el final de la línea.
// Usamos (.+?) en lugar de [^a-j] para permitir mayúsculas iniciales.
const INLINE_OPTION_RE = /(?:^|\s)([a-j])\s*[.):\-]\s+(.+?)(?=\s+[a-j]\s*[.):\-]|$)/gi;

/**
 * Extrae preguntas y opciones de un texto plano.
 *
 * Reglas:
 *   - Una línea que empieza con número → nueva pregunta.
 *   - Una línea que empieza con letra sola → opción de la pregunta actual.
 *   - Las líneas subsiguientes sin marcador se concatenan al texto de la
 *     pregunta u opción anterior (p. ej. preguntas largas que ocupan 2 líneas).
 *   - Si una pregunta no tiene opciones, se omite.
 *   - Si una línea de pregunta contiene opciones inline (ej: "1. ¿...? a) ... b) ..."),
 *     se separan automáticamente.
 *   - La respuesta correcta por defecto es la primera opción (índice 0);
 *     el administrador puede cambiarla en el editor.
 */
export function extractQuizFromText(text: string): QuizQuestion[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const questions: QuizQuestion[] = [];
  let currentQ: { prompt: string; options: string[] } | null = null;
  let lastTarget: { append: (s: string) => void } | null = null;

  const flushCurrent = () => {
    if (currentQ && currentQ.options.length > 0) {
      questions.push({
        prompt: currentQ.prompt.trim(),
        options: currentQ.options.map((o) => o.trim()).filter(Boolean),
        correctIndex: 0, // por defecto la primera opción
      });
    }
    currentQ = null;
    lastTarget = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      // línea en blanco: cierra la pregunta actual
      flushCurrent();
      continue;
    }

    const qm = line.match(QUESTION_RE);
    if (qm) {
      // nueva pregunta
      flushCurrent();
      let promptText = qm[2].trim();
      const inlineOptions: string[] = [];

      // Detectar opciones inline en la misma línea de la pregunta
      // (ej: "1. ¿Pregunta? a) Opción A b) Opción B")
      const inlineMatches = [...promptText.matchAll(INLINE_OPTION_RE)];
      if (inlineMatches.length >= 2) {
        // La pregunta es el texto antes de la primera opción inline.
        // Usamos el índice del primer match (que incluye el espacio inicial)
        // para cortar el prompt.
        const firstMatchIdx = inlineMatches[0].index ?? -1;
        if (firstMatchIdx >= 0) {
          promptText = promptText.substring(0, firstMatchIdx).trim();
        }
        for (const m of inlineMatches) {
          inlineOptions.push(m[2].trim());
        }
      }

      currentQ = { prompt: promptText, options: inlineOptions };
      lastTarget = inlineOptions.length === 0
        ? {
            append: (s: string) => {
              if (currentQ) currentQ.prompt += " " + s;
            },
          }
        : null;
      continue;
    }

    const om = line.match(OPTION_RE);
    if (om && currentQ) {
      // nueva opción de la pregunta actual
      const letter = om[1].toLowerCase();
      // Solo aceptamos letras a-j (máx 10 opciones) para evitar falsos
      // positivos con palabras que empiezan por letra ("A continuación...")
      if (letter.length === 1 && letter >= "a" && letter <= "j") {
        currentQ.options.push(om[2].trim());
        lastTarget = {
          append: (s: string) => {
            if (currentQ && currentQ.options.length > 0) {
              currentQ.options[currentQ.options.length - 1] += " " + s;
            }
          },
        };
        continue;
      }
    }

    // línea sin marcador: concatenar al último target
    if (lastTarget && line.trim()) {
      lastTarget.append(line.trim());
    }
  }
  flushCurrent();

  // Filtrar preguntas vacías o con menos de 2 opciones
  return questions.filter((q) => q.prompt && q.options.length >= 2);
}

/**
 * Crea un campo de tipo "quiz" con las preguntas extraídas del texto.
 * Devuelve null si no se encontraron preguntas válidas.
 */
export function buildQuizField(
  text: string,
  label = "Cuestionario"
): TemplateField | null {
  const questions = extractQuizFromText(text);
  if (questions.length === 0) return null;
  return {
    id: cryptoRandomId(),
    label,
    type: "quiz",
    required: true,
    questions,
  };
}

/**
 * Crea el campo "Calificación" (read-only, se rellena automáticamente
 * con el porcentaje de respuestas correctas al diligenciar el cuestionario).
 */
export function buildCalificacionField(): TemplateField {
  return {
    id: cryptoRandomId(),
    label: "Calificación",
    type: "text",
    required: false,
    placeholder: "Se calcula automáticamente",
  };
}

/**
 * Devuelve las columnas por defecto para la tabla de participantes
 * de un cuestionario: Nombre completo, Cédula, Firma.
 */
export function defaultQuizParticipantColumns(): string[] {
  return ["Nombre completo", "Cédula", "Firma"];
}

/**
 * Dado el estado actual de respuestas de un quiz (Record<questionIndex, selectedIndex>),
 * calcula el porcentaje de respuestas correctas (0-100).
 */
export function computeQuizScore(
  questions: QuizQuestion[],
  answers: Record<number, number>
): { correct: number; total: number; percent: number } {
  const total = questions.length;
  if (total === 0) return { correct: 0, total: 0, percent: 0 };
  let correct = 0;
  for (let i = 0; i < total; i++) {
    const ans = answers[i];
    if (ans !== undefined && ans === questions[i].correctIndex) {
      correct++;
    }
  }
  return { correct, total, percent: Math.round((correct / total) * 100) };
}

// Helper local para generar IDs (evita importar uuid aquí)
function cryptoRandomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "q" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
