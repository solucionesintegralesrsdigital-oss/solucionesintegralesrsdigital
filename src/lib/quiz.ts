// ============================================================
// R&S DIGITAL — Helpers para cuestionarios (plantillas tipo
// "inducción" / "reinducción")
// ============================================================
//
// Una plantilla se considera cuestionario cuando su nombre
// contiene "inducción" o "reinducción" (case-insensitive,
// ignorando tildes). En ese caso:
//
//   - Las preguntas se detectan por líneas que terminan con "?"
//     o ":" (formato típico de los DOCX de inducción colombianos).
//     También se soporta el formato numerado (1., 2., 3...).
//   - Las opciones son las líneas siguientes (no vacías, no
//     preguntas, no encabezados de sección) hasta encontrar
//     la siguiente pregunta o un separador.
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

// Patrones (fallback) para formato numerado/letrado clásico.
// Pregunta: "1. ...", "1) ...", "1- ...", "1, ..."  (número seguido de puntuación)
const QUESTION_RE = /^\s*(\d{1,3})\s*[.):,\-]\s+(.+)$/i;
// Opción: "a. ...", "a) ...", "a- ...", "a, ...", "a)" (letra sola a-z)
const OPTION_RE = /^\s*([a-zA-Z])\s*[.):,\-]\s+(.+)$/i;
// Opción inline: detectar "a) ..." o "a. ..." dentro de una línea de texto
const INLINE_OPTION_RE = /(?:^|\s)([a-j])\s*[.):\-]\s+(.+?)(?=\s+[a-j]\s*[.):\-]|$)/gi;

// ------------------------------------------------------------
// Patrones para el FORMATO REAL de los DOCX de Inducción/Reinducción:
// las preguntas NO llevan numeración, son líneas que terminan con
// "?" o ":". Las opciones son las líneas siguientes.
// ------------------------------------------------------------

// Patrones de líneas que NO deben tratarse como pregunta ni como opción
// (encabezados de sección, separadores, declaraciones, listas SI/NO...).
const SKIP_PATTERNS: RegExp[] = [
  /^marque con una x/i,
  /^relaciona la letra/i,
  /^doy constancia/i,
  /^participantes/i,
  /^talento humano/i,
  /^\u00bfme fueron socializado/i, // "¿ME FUERON SOCIALIZADO..."
  /^responsable de la actividad/i,
  /^firma$/i,
  /^fecha$/i,
  /^calificaci[oó]n/i,
  /^soluciones integrales/i,
  /^si$/i,
  /^no$/i,
  /^nombres y apellidos$/i,
  /^c[eé]dula$/i,
];

function isSkipLine(line: string): boolean {
  return SKIP_PATTERNS.some((p) => p.test(line.trim()));
}

/**
 * ¿Es una línea de pregunta en el formato "¿...?" o "statement:"?
 * Requiere que termine con "?" o ":" y que no sea un patrón de salto.
 */
function isQuestionLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (isSkipLine(trimmed)) return false;
  // Debe terminar con "?" o ":"
  return /[?:]\s*$/.test(trimmed);
}

/**
 * ¿Es una línea de opción válida? Cualquier línea no vacía que no sea
 * pregunta, no sea patrón de salto, y no sea excesivamente larga
 * (las opciones suelen ser frases cortas).
 */
function isOptionCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (isSkipLine(trimmed)) return false;
  if (isQuestionLine(trimmed)) return false;
  // Evitar capturar párrafos largos como opciones
  if (trimmed.length > 200) return false;
  return true;
}

/**
 * Extrae preguntas y opciones de un texto plano.
 *
 * Estrategia:
 *  1. Intenta primero el parser "formato libre" (preguntas terminadas en
 *     "?" o ":", opciones = líneas siguientes). Es el formato real de los
 *     DOCX de Inducción colombianos.
 *  2. Si no encuentra nada, cae al parser "numerado/letrado" clásico
 *     (1. 2. 3. / a. b. c.).
 *
 * Solo se conservan preguntas con ≥2 opciones.
 * La respuesta correcta por defecto es la primera opción.
 */
export function extractQuizFromText(text: string): QuizQuestion[] {
  if (!text) return [];

  // 1) Intentar el parser de formato libre primero
  const free = extractFreeFormat(text);
  if (free.length > 0) return free;

  // 2) Fallback: parser numerado/letrado clásico
  return extractNumberedFormat(text);
}

/**
 * Parser para el formato real de los DOCX de inducción:
 *   - Pregunta: cualquier línea que termina con "?" o ":"
 *   - Opciones: líneas siguientes (no vacías) hasta la siguiente pregunta
 *     o un separador.
 */
function extractFreeFormat(text: string): QuizQuestion[] {
  const questions: QuizQuestion[] = [];
  // Normalizar y filtrar líneas vacías, pero conservar el orden.
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isQuestionLine(line)) {
      const prompt = line;
      const options: string[] = [];
      let j = i + 1;
      // Recoger opciones hasta la siguiente pregunta, separador, o límite
      while (j < lines.length) {
        const next = lines[j];
        if (isQuestionLine(next)) break;
        if (isSkipLine(next)) break;
        if (!isOptionCandidate(next)) break;
        options.push(next);
        j++;
        // Límite razonable: máximo 8 opciones por pregunta
        if (options.length >= 8) break;
      }
      // Solo aceptar preguntas con ≥2 opciones
      if (options.length >= 2) {
        questions.push({
          prompt,
          options,
          correctIndex: 0,
        });
      }
      i = j;
    } else {
      i++;
    }
  }
  return questions;
}

/**
 * Parser para el formato numerado/letrado clásico (fallback).
 *   - Pregunta: "1. ...", "1) ...", etc.
 *   - Opción:   "a. ...", "b) ...", etc.
 *   - Opciones inline: "1. ¿Pregunta? a) ... b) ..."
 */
function extractNumberedFormat(text: string): QuizQuestion[] {
  const lines = text.split(/\r?\n/);
  const questions: QuizQuestion[] = [];
  let currentQ: { prompt: string; options: string[] } | null = null;
  let lastTarget: { append: (s: string) => void } | null = null;

  const flushCurrent = () => {
    if (currentQ && currentQ.options.length > 0) {
      questions.push({
        prompt: currentQ.prompt.trim(),
        options: currentQ.options.map((o) => o.trim()).filter(Boolean),
        correctIndex: 0,
      });
    }
    currentQ = null;
    lastTarget = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      flushCurrent();
      continue;
    }

    const qm = line.match(QUESTION_RE);
    if (qm) {
      flushCurrent();
      let promptText = qm[2].trim();
      const inlineOptions: string[] = [];

      const inlineMatches = [...promptText.matchAll(INLINE_OPTION_RE)];
      if (inlineMatches.length >= 2) {
        const firstMatchIdx = inlineMatches[0].index ?? -1;
        if (firstMatchIdx >= 0) {
          promptText = promptText.substring(0, firstMatchIdx).trim();
        }
        for (const m of inlineMatches) {
          inlineOptions.push(m[2].trim());
        }
      }

      currentQ = { prompt: promptText, options: inlineOptions };
      lastTarget =
        inlineOptions.length === 0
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
      const letter = om[1].toLowerCase();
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

    if (lastTarget && line.trim()) {
      lastTarget.append(line.trim());
    }
  }
  flushCurrent();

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
