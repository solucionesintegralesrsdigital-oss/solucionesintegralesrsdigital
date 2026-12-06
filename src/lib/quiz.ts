// ============================================================
// R&S DIGITAL — Helpers para cuestionarios (plantillas tipo
// "inducción" / "reinducción")
// ============================================================
//
// Una plantilla se considera cuestionario cuando su nombre
// contiene "inducción" o "reinducción" (case-insensitive,
// ignorando tildes). En ese caso se detectan CUATRO tipos de
// bloques dentro del documento:
//
//   1. Preguntas de opción múltiple (formato libre):
//      líneas que terminan con "?" o ":", seguidas de líneas
//      que son las opciones.
//
//   2. Secciones SI/NO: encabezados como
//      "¿ME FUERON SOCIALIZADO LOS SIGUIENTES TEMAS?" o
//      "TALENTO HUMANO" seguidos de "SI" y "NO" como
//      cabeceras. Cada ítem siguiente (no vacío, no encabezado)
//      se convierte en una pregunta con opciones ["Sí", "No"].
//
//   3. Declaración de compromiso: líneas que empiezan con
//      "Doy constancia..." → pregunta con opciones
//      ["Acepto", "No acepto"].
//
//   4. Sección de emparejamiento: encabezado "Relaciona la
//      letra..." seguido de una mezcla de definiciones (líneas
//      largas) y términos (líneas cortas). Cada definición se
//      convierte en una pregunta con TODOS los términos como
//      opciones. El administrador debe marcar la correcta.
//
// También se soporta el formato numerado/letrado clásico
// (1. 2. 3. / a. b. c.) como fallback.
//
// En todos los casos, la primera opción se marca como correcta
// por defecto; el administrador puede cambiarla en el editor.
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
const QUESTION_RE = /^\s*(\d{1,3})\s*[.):,\-]\s+(.+)$/i;
const OPTION_RE = /^\s*([a-zA-Z])\s*[.):,\-]\s+(.+)$/i;
const INLINE_OPTION_RE = /(?:^|\s)([a-j])\s*[.):\-]\s+(.+?)(?=\s+[a-j]\s*[.):\-]|$)/gi;

// ------------------------------------------------------------
// Patrones específicos para DOCX de Inducción/Reinducción
// ------------------------------------------------------------

// Encabezados que INICIAN una sección SI/NO.
const YESNO_SECTION_HEADERS: RegExp[] = [
  /^\u00bfme fueron socializado/i, // "¿ME FUERON SOCIALIZADO..."
  /^talento humano/i,
];

// Encabezados que marcan el FIN de cualquier sección
// (incluida SI/NO y emparejamiento).
const SECTION_END_MARKERS: RegExp[] = [
  /^participantes/i,
  /^doy constancia/i,
  /^relaciona la letra/i,
  /^\u00bfme fueron socializado/i,
  /^talento humano/i,
];

// Patrones de líneas que NO deben tratarse como pregunta ni como opción
// en el extractor libre (encabezados, separadores, cabeceras de tabla...).
const SKIP_PATTERNS: RegExp[] = [
  /^marque con una x/i,
  /^relaciona la letra/i,
  /^doy constancia/i,
  /^participantes/i,
  /^talento humano/i,
  /^\u00bfme fueron socializado/i,
  /^responsable de la actividad/i,
  /^firma$/i,
  /^fecha$/i,
  /^calificaci[oó]n/i,
  /^soluciones integrales/i,
  /^si$/i,
  /^no$/i,
  /^nombres y apellidos$/i,
  /^c[eé]dula$/i,
  // Las líneas que empiezan con "Mencione" o "Menciona" se tratan como
  // preguntas de respuesta corta (las procesa buildShortAnswerFieldsFromText
  // en templates-view.tsx), NO como preguntas de opción múltiple.
  /^menciona(?:\s|$)/i,
];

function isSkipLine(line: string): boolean {
  return SKIP_PATTERNS.some((p) => p.test(line.trim()));
}

function isYesNoHeader(line: string): boolean {
  return YESNO_SECTION_HEADERS.some((p) => p.test(line.trim()));
}

function isSectionEnd(line: string): boolean {
  return SECTION_END_MARKERS.some((p) => p.test(line.trim()));
}

/**
 * ¿Es una línea de pregunta en el formato "¿...?" o "statement:"?
 */
function isQuestionLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (isSkipLine(trimmed)) return false;
  return /[?:]\s*$/.test(trimmed);
}

/**
 * ¿Es una línea de opción válida para el extractor libre?
 */
function isOptionCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (isSkipLine(trimmed)) return false;
  if (isQuestionLine(trimmed)) return false;
  if (trimmed.length > 200) return false;
  return true;
}

/**
 * ¿Es una declaración de compromiso ("Doy constancia...")?
 */
function isDeclarationLine(line: string): boolean {
  return /^doy constancia/i.test(line.trim());
}

/**
 * ¿Es el encabezado de la sección de emparejamiento?
 */
function isMatchingHeader(line: string): boolean {
  return /^relaciona la letra/i.test(line.trim());
}

// ============================================================
// Extractor principal — combina los 4 tipos de bloques
// ============================================================

/**
 * Extrae preguntas y opciones de un texto plano.
 *
 * Recorre el texto y detecta, en orden:
 *   - Sección de emparejamiento ("Relaciona la letra...")
 *   - Declaración de compromiso ("Doy constancia...")
 *   - Secciones SI/NO (encabezados específicos)
 *   - Preguntas de opción múltiple (líneas con "?" o ":")
 *
 * Si el extractor libre no encuentra nada, cae al parser
 * numerado/letrado clásico como fallback.
 */
export function extractQuizFromText(text: string): QuizQuestion[] {
  if (!text) return [];

  // Normalizar líneas: colapsar espacios, eliminar vacías
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  // Identificar rangos de líneas que pertenecen a secciones SI/NO
  // y a la sección de emparejamiento, para que el extractor libre
  // las ignore (las procesan sus extractores específicos).
  const yesNoRanges: Array<[number, number]> = [];
  const matchRange: Array<[number, number]> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isMatchingHeader(line)) {
      const start = i + 1;
      let end = start;
      while (end < lines.length && !isSectionEnd(lines[end])) end++;
      matchRange.push([start, end]);
      i = end;
      continue;
    }
    if (isYesNoHeader(line)) {
      const start = i + 1;
      let end = start;
      while (end < lines.length && !isSectionEnd(lines[end])) end++;
      yesNoRanges.push([start, end]);
      i = end;
      continue;
    }
    i++;
  }

  const isInYesNoSection = (idx: number) =>
    yesNoRanges.some(([a, b]) => idx >= a && idx < b);
  const isInMatchSection = (idx: number) =>
    matchRange.some(([a, b]) => idx >= a && idx < b);

  // 1) Preguntas de opción múltiple (formato libre), ignorando
  //    las líneas dentro de secciones SI/NO y emparejamiento.
  const freeQuestions = extractFreeFormat(lines, isInYesNoSection, isInMatchSection);

  // 1b) Preguntas de respuesta corta con "Mencione" / "Menciona".
  //     Estas NO son de opción múltiple: el usuario escribe su respuesta.
  //     Se incluyen en el cuestionario y se evalúan como respondidas si
  //     el usuario escribió algo.
  const shortAnswerQuestions: QuizQuestion[] = [];
  const seenShort = new Set<string>();
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    if (isInYesNoSection(k) || isInMatchSection(k)) continue;
    const trimmed = line.trim();
    const m = trimmed.match(/^(?:mencione|menciona)\b\s*(.+)?$/i);
    if (!m) continue;
    let label = trimmed.replace(/[?:]\s*$/, "").trim();
    if (label.length < 10 || label.length > 200) continue;
    const wordCount = label.split(/\s+/).length;
    if (wordCount < 2) continue;
    const norm = label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
    if (seenShort.has(norm)) continue;
    seenShort.add(norm);
    shortAnswerQuestions.push({
      prompt: label,
      options: [], // no hay opciones (respuesta corta)
      correctIndex: 0,
      kind: "short",
    });
  }

  // 1c) Pregunta "¿Te comprometes a usar siempre tu EPP?" → SI/NO
  //     (y cualquier pregunta que empiece con "¿Te comprometes" o
  //     mencione "EPP" y "comprometes").
  const compromisoQuestions: QuizQuestion[] = [];
  const seenCompromiso = new Set<string>();
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    if (isInYesNoSection(k) || isInMatchSection(k)) continue;
    const trimmed = line.trim();
    // Detectar preguntas de compromiso con EPP
    if (/^\u00bfte comprometes\b/i.test(trimmed) || /comprometes.*epp/i.test(trimmed)) {
      const label = trimmed.replace(/[?:]\s*$/, "").trim();
      const norm = label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
      if (seenCompromiso.has(norm)) continue;
      seenCompromiso.add(norm);
      // Verificar que NO esté ya como pregunta de opción múltiple
      if (!freeQuestions.some((q) => q.prompt.includes(label) || label.includes(q.prompt))) {
        compromisoQuestions.push({
          prompt: label,
          options: ["Sí", "No"],
          correctIndex: 0,
          kind: "yesno",
        });
      }
    }
  }

  // 2) Preguntas SI/NO (de secciones como "¿ME FUERON SOCIALIZADO...?")
  const yesNoQuestions: QuizQuestion[] = [];
  for (const [start, end] of yesNoRanges) {
    for (let k = start; k < end; k++) {
      const line = lines[k];
      if (!line) continue;
      // Saltar cabeceras SI/NO repetidas dentro de la sección
      if (/^si$/i.test(line) || /^no$/i.test(line)) continue;
      // Saltar encabezados y separadores
      if (isSkipLine(line)) continue;
      // Tomar la línea como pregunta SI/NO
      yesNoQuestions.push({
        prompt: line,
        options: ["Sí", "No"],
        correctIndex: 0,
        kind: "yesno",
      });
    }
  }

  // 3) Declaración de compromiso
  const declarationQuestions: QuizQuestion[] = [];
  for (const line of lines) {
    if (isDeclarationLine(line)) {
      declarationQuestions.push({
        prompt: line,
        options: ["Acepto", "No acepto"],
        correctIndex: 0,
        kind: "yesno",
      });
    }
  }

  // 4) Sección de emparejamiento
  const matchingQuestions: QuizQuestion[] = [];
  for (const [start, end] of matchRange) {
    const sectionLines = lines.slice(start, end).filter((l) => {
      if (!l) return false;
      if (isSkipLine(l)) return false;
      return true;
    });
    // Heurística: las definiciones son largas (>60 chars), los términos cortos.
    // También detectamos patrones comunes en definiciones ("Es ", "Son ",
    // "Documento ", "Medidas ", "Son los medios ").
    const terms: string[] = [];
    const definitions: string[] = [];
    for (const l of sectionLines) {
      const isDefLike =
        /^(es\s+|son\s+|documento\s+|medidas\s+|son los medios\s+|es una\s+|es un\s+)/i.test(l) ||
        l.length > 60;
      if (isDefLike) definitions.push(l);
      else terms.push(l);
    }
    // Solo generar preguntas si hay al menos 2 términos y 1 definición
    if (terms.length >= 2 && definitions.length >= 1) {
      for (const def of definitions) {
        matchingQuestions.push({
          prompt: `Relaciona la letra correspondiente: "${def}"`,
          options: terms,
          correctIndex: 0, // el admin debe marcar la correcta
        });
      }
    }
  }

  // Combinar todas las preguntas, eliminando duplicados por prompt
  const all = [
    ...freeQuestions,
    ...compromisoQuestions,
    ...yesNoQuestions,
    ...declarationQuestions,
    ...shortAnswerQuestions,
    ...matchingQuestions,
  ];
  const seen = new Set<string>();
  const deduped = all.filter((q) => {
    const k = q.prompt.toLowerCase().trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (deduped.length > 0) return deduped;

  // Fallback final: parser numerado/letrado clásico
  return extractNumberedFormat(text);
}

/**
 * Parser para preguntas de opción múltiple en formato libre.
 *   - Pregunta: cualquier línea que termina con "?" o ":"
 *   - Opciones: líneas siguientes (no vacías) hasta la siguiente pregunta
 *     o un separador.
 *
 * Se le pasan dos predicados para omitir líneas que pertenezcan a
 * secciones SI/NO o de emparejamiento (esas las procesan otros
 * extractores).
 */
function extractFreeFormat(
  lines: string[],
  isInYesNoSection: (idx: number) => boolean = () => false,
  isInMatchSection: (idx: number) => boolean = () => false
): QuizQuestion[] {
  const questions: QuizQuestion[] = [];

  let i = 0;
  while (i < lines.length) {
    if (isInYesNoSection(i) || isInMatchSection(i)) {
      i++;
      continue;
    }
    const line = lines[i];
    if (isQuestionLine(line)) {
      const prompt = line;
      const options: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        if (isInYesNoSection(j) || isInMatchSection(j)) break;
        const next = lines[j];
        if (isQuestionLine(next)) break;
        if (isSkipLine(next)) break;
        if (!isOptionCandidate(next)) break;
        options.push(next);
        j++;
        if (options.length >= 8) break;
      }
      if (options.length >= 2) {
        questions.push({ prompt, options, correctIndex: 0 });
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
 *
 * Si se pasa `images`, se asocian las imágenes a las preguntas
 * correspondientes mediante matching normalizado de prompts.
 */
export function buildQuizField(
  text: string,
  label = "Cuestionario",
  images: { dataUrl: string; normalizedQuestion?: string; question?: string }[] = []
): TemplateField | null {
  const questions = extractQuizFromText(text);
  if (questions.length === 0) return null;

  // Asociar imágenes a las preguntas por matching de prompt.
  // Para cada pregunta, buscamos la imagen cuya `normalizedQuestion`
  // coincida (parcial o totalmente) con el prompt normalizado.
  if (images.length > 0) {
    for (const q of questions) {
      const qNorm = normalizeForMatching(q.prompt);
      // 1) Coincidencia exacta fuerte: el prompt está contenido en la
      //    pregunta de la imagen (o viceversa), con score alto (>=20).
      //    Rechazamos coincidencias débiles por palabras sueltas para
      //    evitar asociar imágenes a preguntas que solo comparten palabras
      //    genéricas como "imagen", "documento", "matriz", etc.
      let best: { dataUrl: string; score: number } | null = null;
      for (const img of images) {
        if (!img.normalizedQuestion) continue;
        const score = computeMatchScore(qNorm, img.normalizedQuestion);
        // Solo aceptar coincidencias con score >= 25 (= al menos 5 palabras
        // significativas compartidas, o coincidencia directa de frases largas)
        if (score >= 25 && (!best || score > best.score)) {
          best = { dataUrl: img.dataUrl, score };
        }
      }
      if (best) {
        q.image = best.dataUrl;
      }
    }

    // 2) Si quedaron imágenes sin asignar, asociarlas a las preguntas
    //    que mencionan "imagen" en su prompt, en orden de aparición.
    //    Esto cubre casos donde el parser no detectó bien la pregunta
    //    cercana a la imagen pero el cuestionario tiene preguntas
    //    explícitas sobre imágenes.
    const unassigned = images.filter(
      (img) => !questions.some((q) => q.image === img.dataUrl)
    );
    if (unassigned.length > 0) {
      const imgQuestionCandidates = questions.filter(
        (q) => !q.image && /imagen/i.test(q.prompt)
      );
      // Emparejar en orden: primera imagen sin asignar → primera
      // pregunta sin imagen que mencione "imagen", etc.
      const maxPairs = Math.min(unassigned.length, imgQuestionCandidates.length);
      for (let i = 0; i < maxPairs; i++) {
        imgQuestionCandidates[i].image = unassigned[i].dataUrl;
      }
    }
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
 * Normaliza un texto para matching: lower, sin tildes, sin signos
 * de puntuación, espacios colapsados.
 */
function normalizeForMatching(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Calcula un score de coincidencia entre dos textos normalizados.
 * 0 = sin coincidencia, >0 = coincidencia (mayor = mejor).
 *
 * Reglas:
 *   - Si uno contiene al otro exactamente (longitud >= 15), score = longitud
 *     del más corto. Esta es la coincidencia más fuerte.
 *   - Coincidencia por palabras compartidas: solo cuentan palabras de
 *     longitud >= 5, y excluyendo stopwords comunes (las, los, del, etc.).
 *     Score = palabras compartidas × 5.
 *   - Para evitar falsos positivos, solo se devuelve el score por palabras
 *     si es >= 20 (al menos 4 palabras significativas compartidas).
 */
function computeMatchScore(qPrompt: string, imgPrompt: string): number {
  if (!qPrompt || !imgPrompt) return 0;

  // Coincidencia directa (uno contiene al otro) — solo si son frases largas
  if (qPrompt.length >= 15 && imgPrompt.includes(qPrompt)) return qPrompt.length;
  if (imgPrompt.length >= 15 && qPrompt.includes(imgPrompt)) return imgPrompt.length;

  // Stopwords en español — no cuentan para matching
  const STOPWORDS = new Set([
    "el", "la", "los", "las", "un", "una", "unos", "unas",
    "de", "del", "al", "a", "ante", "bajo", "con", "contra",
    "desde", "durante", "en", "entre", "hacia", "hasta", "para",
    "por", "segun", "sin", "so", "sobre", "tras",
    "que", "es", "son", "fue", "fueron", "ser", "estar",
    "y", "o", "u", "ni", "pero", "sino", "aunque",
    "como", "cuando", "donde", "quien", "cual", "cuales",
    "este", "esta", "esto", "estos", "estas", "ese", "esa",
    "eso", "esos", "esas", "aquel", "aquella", "aquello",
    "su", "sus", "mi", "mis", "tu", "tus", "nuestro", "nuestra",
    "vuestro", "vuestra", "yo", "tu", "el", "ella", "ellos",
    "ellas", "nosotros", "vosotros", "ustedes",
    "tambien", "ademas", "luego", "entonces", "asi",
    "cada", "todo", "toda", "todos", "todas", "mismo", "misma",
    "otro", "otra", "otros", "otras", "algun", "alguna",
    "ningun", "ninguna", "mucho", "mucha", "muchos", "muchas",
    "poco", "poca", "pocos", "pocas", "mas", "menos",
  ]);

  // Coincidencia por palabras compartidas significativas
  const qWords = new Set(
    qPrompt
      .split(" ")
      .filter((w) => w.length >= 5 && !STOPWORDS.has(w))
  );
  const imgWords = new Set(
    imgPrompt
      .split(" ")
      .filter((w) => w.length >= 5 && !STOPWORDS.has(w))
  );
  let shared = 0;
  for (const w of qWords) if (imgWords.has(w)) shared++;
  const wordScore = shared * 5;
  // Solo devolver el score por palabras si es significativo (>=25 = 5 palabras)
  return wordScore >= 25 ? wordScore : 0;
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
 * Detecta en el texto del DOCX campos sueltos típicos de plantillas de
 * inducción: RESPONSABLE DE LA ACTIVIDAD, FIRMA (del responsable), FECHA.
 *
 * Retorna TemplateField[] listos para añadir al array de campos de la
 * plantilla. Si no se detecta ninguno, retorna array vacío.
 *
 * - "RESPONSABLE DE LA ACTIVIDAD" → campo de texto
 * - "FIRMA" (cuando NO es columna de tabla de participantes) → firma
 * - "FECHA" → campo de fecha
 */
export function buildExtraFieldsFromText(text: string): TemplateField[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);
  const fields: TemplateField[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const norm = line
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

    // RESPONSABLE DE LA ACTIVIDAD
    if (/^responsable de la actividad$/i.test(line.trim()) && !seen.has("responsable")) {
      seen.add("responsable");
      fields.push({
        id: cryptoRandomId(),
        label: "Responsable de la actividad",
        type: "text",
        required: false,
        placeholder: "Nombre del responsable",
      });
    }
    // FIRMA (suelta, no columna de participantes)
    else if (/^firma$/i.test(line.trim()) && !seen.has("firma")) {
      seen.add("firma");
      fields.push({
        id: cryptoRandomId(),
        label: "Firma del responsable",
        type: "signature",
        required: false,
      });
    }
    // FECHA
    else if (/^fecha$/i.test(line.trim()) && !seen.has("fecha")) {
      seen.add("fecha");
      fields.push({
        id: cryptoRandomId(),
        label: "Fecha",
        type: "date",
        required: false,
      });
    }
  }

  return fields;
}

/**
 * Detecta en el texto del DOCX preguntas de respuesta corta que empiezan
 * con la palabra "Mencione" (o variantes: "Menciona", "Mencione:",
 * "Mencione cómo", etc.). Cada una se convierte en un campo tipo "text"
 * con la pregunta como label.
 *
 * Solo se aceptan líneas que sean preguntas reales (longitud >= 15 chars,
 * que terminen con "?" o ":" o que tengan al menos 5 palabras después de
 * "mencione"). Se rechazan opciones de preguntas de opción múltiple que
 * casualmente contengan la palabra "mencione".
 */
export function buildShortAnswerFieldsFromText(text: string): TemplateField[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);
  const fields: TemplateField[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    // Coincidir con líneas que empiecen con "Mencione" o "Menciona"
    // (con o sin dos puntos, con o sin signo de interrogación)
    const match = trimmed.match(
      /^(?:mencione|menciona)\b\s*(.+)?$/i
    );
    if (!match) continue;

    // El label de la pregunta es la línea completa (limpiando signos finales)
    let label = trimmed.replace(/[?:]\s*$/, "").trim();
    // Limitar longitud razonable
    if (label.length < 10 || label.length > 200) continue;
    // Rechazar si parece una opción de opción múltiple (pocos palabras o muy corta)
    const wordCount = label.split(/\s+/).length;
    if (wordCount < 2) continue;

    const norm = label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
    if (seen.has(norm)) continue;
    seen.add(norm);

    fields.push({
      id: cryptoRandomId(),
      label,
      type: "text",
      required: false,
      placeholder: "Escribe tu respuesta…",
    });
  }

  return fields;
}

/**
 * Devuelve las columnas por defecto para la tabla de participantes
 * de un cuestionario: Nombre completo, Cédula, Firma.
 */
export function defaultQuizParticipantColumns(): string[] {
  return ["Nombre completo", "Cédula", "Firma"];
}

/**
 * Normaliza una respuesta corta para compararla con las respuestas
 * aceptadas: minúsculas, sin tildes, sin puntuación, espacios colapsados.
 */
export function normalizeShortAnswer(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * ¿La respuesta corta dada es una de las respuestas aceptadas de la
 * pregunta? Compara normalizada (sin tildes ni mayúsculas). Si la
 * pregunta no define `acceptedAnswers`, se acepta cualquier respuesta
 * no vacía (comportamiento histórico).
 */
export function isShortAnswerAccepted(
  q: QuizQuestion,
  answer: string
): boolean {
  const given = normalizeShortAnswer(answer);
  if (!given) return false;
  const accepted = (q.acceptedAnswers ?? [])
    .map((a) => normalizeShortAnswer(a))
    .filter(Boolean);
  if (accepted.length === 0) return true;
  return accepted.includes(given);
}

/**
 * Peso (valoración) de una pregunta para el cálculo de la calificación.
 * Si la pregunta no tiene `valuation`, pesa 1 (todas las preguntas pesan
 * lo mismo).
 */
export function questionWeight(q: QuizQuestion): number {
  return typeof q.valuation === "number" && q.valuation > 0 ? q.valuation : 1;
}

/**
 * Dado el estado actual de respuestas de un quiz (Record<questionIndex, selectedIndex>),
 * calcula el porcentaje de aciertos (0-100) PONDERADO por las valoraciones:
 *
 *   CALIFICACIÓN = Σ valoración de preguntas correctas / Σ valoración total × 100
 *
 * Así, respondiendo todas las preguntas correctamente el resultado es 100%
 * sin importar cómo estén repartidas las valoraciones (ej: Inducción
 * SEACOR donde cada pregunta vale 7.7 pts y las 13 suman exactamente 100).
 *
 * - Opción múltiple / Sí-No: correcta si el índice elegido === correctIndex.
 * - Respuesta corta (kind="short"): correcta si la respuesta escrita
 *   coincide (normalizada) con una de `acceptedAnswers`; si la pregunta
 *   no define respuestas aceptadas, cuenta como correcta cualquier
 *   respuesta no vacía.
 */
export function computeQuizScore(
  questions: QuizQuestion[],
  answers: Record<number, number | string>
): {
  correct: number;
  total: number;
  percent: number;
  earned: number;
  totalWeight: number;
} {
  const total = questions.length;
  if (total === 0)
    return { correct: 0, total: 0, percent: 0, earned: 0, totalWeight: 0 };
  let correct = 0;
  let earned = 0;
  let totalWeight = 0;
  for (let i = 0; i < total; i++) {
    const q = questions[i];
    const weight = questionWeight(q);
    totalWeight += weight;
    const ans = answers[i];
    // Preguntas "short" (respuesta corta tipo "Mencione..."): se validan
    // contra las respuestas aceptadas (bacterias, virus, hongos, etc.).
    if (q.kind === "short") {
      if (typeof ans === "string" && isShortAnswerAccepted(q, ans)) {
        correct++;
        earned += weight;
      }
      continue;
    }
    // Preguntas de opción múltiple o SI/NO: comparar con correctIndex.
    if (typeof ans === "number" && ans === q.correctIndex) {
      correct++;
      earned += weight;
    }
  }
  const percent =
    totalWeight > 0 ? Math.round((earned / totalWeight) * 100) : 0;
  return { correct, total, percent, earned, totalWeight };
}

// ============================================================
// FORMATO INDUCCIÓN SEACOR — cuestionario canónico
// ------------------------------------------------------------
// El formato "Inducción SEACOR" (quiz de 13 preguntas) reemplaza al
// formato de inducciones anterior. Sus preguntas, opciones y respuestas
// correctas provienen del DOCX adjuntado por el usuario; se construyen
// aquí para que la plantilla quede lista para diligenciar sin depender
// del parser genérico (que no puede saber cuál opción es la correcta).
//
// Valoraciones: cada una de las 13 preguntas vale 7.7 pts, excepto la
// última (7.6 pts) para que la suma sea EXACTAMENTE 100 pts → la
// CALIFICACIÓN se genera como porcentaje (100% con todo correcto).
// ============================================================

/** ¿El nombre corresponde al formato Inducción SEACOR? */
export function isInduccionSeacorName(name: string): boolean {
  const n = normalizeForMatching(name);
  return /induccion/.test(n) && /seacor/.test(n);
}

/** Respuestas válidas de la pregunta 5 (peligro biológico). */
export const SEACOR_ACCEPTED_BIOLOGICO = [
  "bacterias",
  "virus",
  "hongos",
  "parásitos",
  "endotoxinas",
];

/** Respuestas válidas de la pregunta 6 (peligros para conductores). */
export const SEACOR_ACCEPTED_CONDUCTORES = [
  "físicos",
  "ergonómicos",
  "químicos",
  "viales",
];

const VALORACION_BASE = 7.7; // 12 preguntas × 7.7 = 92.4
const VALORACION_ULTIMA = 7.6; // + 7.6 = 100 exacto

/**
 * Las 13 preguntas canónicas del formato Inducción SEACOR, en el orden
 * del documento original, con la opción correcta marcada según el
 * material de inducción:
 *
 *   1-4   selección única · 5-6 respuesta corta (lista válida)
 *   7-8   selección única · 9   opciones con imagen (se cargan en editor)
 *   10-12 selección única · 13  Sí / No
 */
export function buildSeacorQuizQuestions(): QuizQuestion[] {
  const multiple = (
    prompt: string,
    options: string[],
    correctIndex: number,
    idx: number
  ): QuizQuestion => ({
    prompt,
    options,
    correctIndex,
    kind: "multiple",
    valuation: idx < 12 ? VALORACION_BASE : VALORACION_ULTIMA,
  });

  return [
    multiple(
      "¿A quien debes reportar un accidente de trabajo?",
      ["Al compañero", "Al jefe inmediato, SST y ARL", "No reporta"],
      1,
      0
    ),
    multiple(
      "¿Qué pasa si no usas los elementos de protección personal?",
      [
        "Nada",
        "Me expongo a un accidente y puede haber llamado de atención",
        "Me pagan menos",
      ],
      1,
      1
    ),
    multiple(
      "¿Qué es un peligro?",
      [
        "La probabilidad de que me pase algo",
        "La fuente que puede causar daño. Ej: un vehículo en movimiento",
        "Un accidente",
      ],
      1,
      2
    ),
    multiple(
      "¿Qué es un riesgo?",
      [
        "La probabilidad de que el peligro me cause daño",
        "Algo que ya paso",
        "Usar el EPP",
      ],
      0,
      3
    ),
    {
      prompt: "Menciona 1 peligro BIOLOGICO, en recolección de basura:",
      options: [],
      correctIndex: 0,
      kind: "short",
      acceptedAnswers: SEACOR_ACCEPTED_BIOLOGICO,
      valuation: VALORACION_BASE,
    },
    {
      prompt: "Menciona 1 peligro para CONDUCTORES:",
      options: [],
      correctIndex: 0,
      kind: "short",
      acceptedAnswers: SEACOR_ACCEPTED_CONDUCTORES,
      valuation: VALORACION_BASE,
    },
    multiple(
      "¿Cuál de los siguientes es un peligro ERGONOMICO?",
      ["Levantar peso y posturas forzadas", "Sol", "Basura"],
      0,
      6
    ),
    multiple(
      "¿Cuál de los siguiente es un peligro FISICO?",
      ["Calor y altas temperaturas", "Papel", "Descanso"],
      0,
      7
    ),
    {
      // En el DOCX original esta pregunta llega sin opciones (el espacio
      // es para encerrar en un círculo la imagen del EPP). El administrador
      // edita las opciones, les carga la imagen de cada EPP y marca la
      // correcta desde el editor de plantillas.
      prompt:
        "¿Encierre en un círculo qué EPP debes usar en barrido y recolección?",
      options: ["Guantes", "Tapabocas", "Gafas de seguridad"],
      correctIndex: 0,
      kind: "multiple",
      valuation: VALORACION_BASE,
    },
    multiple(
      "Si encuentras una jeringa en la basura, ¿Qué debes hacer?",
      [
        "Tomarla con la mano",
        "Usar pinza y depositarla en un recipiente rigido.",
        "Dejara tirada",
      ],
      1,
      9
    ),
    multiple(
      "¿Qué son los 3 puntos de apoyo al subir al camión?",
      ["2 manos y 1 pie o 2 pies y 1 mano", "Correr", "Saltar"],
      0,
      10
    ),
    multiple(
      "¿En cuanto tiempo se debe reportar un accidente a la ARL?",
      ["1 mes", "Maximo 2 dias habiles", "nunca"],
      1,
      11
    ),
    {
      prompt: "¿Te comprometes a usar siempre tu EPP?",
      options: ["Sí", "No"],
      correctIndex: 0,
      kind: "yesno",
      valuation: VALORACION_ULTIMA,
    },
  ];
}

/**
 * Texto por defecto del campo RESPONSABLE DE LA ACTIVIDAD (requisito
 * del usuario para Inducción SEACOR).
 */
export const SEACOR_RESPONSABLE_DEFAULT = "Soluciones Integrales RYS S.A.S";

/**
 * Crea el campo tipo "quiz" del formato Inducción SEACOR con sus 13
 * preguntas canónicas (opción correcta, tipo y valoración incluidos).
 */
export function buildSeacorQuizField(label = "Cuestionario"): TemplateField {
  return {
    id: cryptoRandomId(),
    label,
    type: "quiz",
    required: true,
    questions: buildSeacorQuizQuestions(),
  };
}

/**
 * Campos complementarios del formato Inducción SEACOR:
 * responsable (con el texto por defecto), firma del responsable, fecha,
 * calificación (auto) y tabla de participantes.
 */
export function buildSeacorExtraFields(): TemplateField[] {
  return [
    {
      id: cryptoRandomId(),
      label: "Responsable de la actividad",
      type: "text",
      required: false,
      defaultValue: SEACOR_RESPONSABLE_DEFAULT,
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
