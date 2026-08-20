// ============================================================
// R&S DIGITAL — Extracción de imágenes de un DOCX
// ------------------------------------------------------------
// Cuando se sube un DOCX con imágenes embebidas (por ejemplo
// las fotos de señales de seguridad en una plantilla de
// inducción), estas se detectan automáticamente y se asocian
// a la pregunta más cercana del cuestionario.
//
// El flujo es:
//   1. Convertir el DOCX a HTML con mammoth (preserva <img>
//      como data URLs base64).
//   2. Para cada <img>, extraer su data URL y buscar en el
//      texto que la rodea la frase más cercana que termine con
//      "?" o ":" — esa es la pregunta asociada.
//   3. Devolver la lista de imágenes con su dataUrl y su
//      pregunta asociada (si se pudo inferir).
//
// Estas imágenes se inyectan después en las preguntas del
// cuestionario (campo `image` de QuizQuestion), para que se
// muestren al usuario al diligenciar el formulario.
//
// IMPORTANTE: NO se pide al usuario subir imágenes. Las
// imágenes del DOCX original se conservan y se muestran como
// parte del cuestionario.
// ============================================================

/**
 * Imagen extraída del DOCX, con su dataUrl y la pregunta
 * asociada si se pudo determinar.
 */
export type ExtractedImage = {
  /** data URL base64 de la imagen (ej: "data:image/png;base64,...") */
  dataUrl: string;
  /** Texto de la pregunta más cercana (sin el signo final) */
  question?: string;
  /** Texto de la pregunta normalizado para matching con preguntas del quiz */
  normalizedQuestion?: string;
};

/**
 * Extrae las imágenes de un DOCX y devuelve la información de
 * cada una con su dataUrl y la pregunta asociada.
 *
 * @param fileDataUrl data URL del archivo .docx
 * @param maxImages   número máximo de imágenes a extraer (default 30)
 */
export async function extractImagesFromDocx(
  fileDataUrl: string,
  maxImages = 30
): Promise<ExtractedImage[]> {
  try {
    const mammoth: any = await import("mammoth");
    const arrayBuffer = dataUrlToArrayBuffer(fileDataUrl);
    const result = await mammoth
      .convertToHtml({ arrayBuffer })
      .catch(() => mammoth.convertToHtml({ buffer: arrayBuffer }));
    const html: string = result?.value || "";
    if (!html.trim()) return [];

    const imgRegex = /<img\b[^>]*src=["']([^"']+)["'][^>]*>/gi;
    const imgMatches = [...html.matchAll(imgRegex)];
    if (imgMatches.length === 0) return [];

    const results: ExtractedImage[] = [];
    imgMatches.slice(0, maxImages).forEach((m) => {
      const fullTag = m[0];
      const src = m[1];
      const idx = m.index ?? 0;
      if (!src || !src.startsWith("data:image/")) return;

      const before = html.slice(Math.max(0, idx - 600), idx);
      const after = html.slice(idx + fullTag.length, idx + fullTag.length + 600);

      const beforeText = stripHtml(before);
      const afterText = stripHtml(after);

      const question = findNearestQuestion(beforeText, afterText);
      const cleaned = question ? cleanQuestion(question).replace(/[?:]\s*$/, "").trim() : undefined;

      results.push({
        dataUrl: src,
        question: cleaned && cleaned.length >= 5 ? cleaned : undefined,
        normalizedQuestion: cleaned ? normalizeForMatching(cleaned) : undefined,
      });
    });

    return results;
  } catch (err) {
    console.error("[extractImagesFromDocx] error:", err);
    return [];
  }
}

// ============================================================
// Helpers internos
// ============================================================

/** Quita tags HTML y normaliza espacios. */
function stripHtml(html: string): string {
  return html
    .replace(/<img\b[^>]*>/gi, " ") // quitar imágenes primero
    .replace(/<[^>]+>/g, " ") // luego cualquier otro tag
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Busca la pregunta más cercana en el texto que rodea a la imagen.
 * Devuelve la frase (incluyendo el "?" o ":" final) o undefined.
 */
function findNearestQuestion(
  before: string,
  after: string
): string | undefined {
  const qPattern = /([A-Za-zÁÉÍÓÚáéíóúÑñ0-9¿¡(),\s'"\-:.]{5,150}[?:])/g;

  const beforeSlice = before.slice(-300);
  const beforeMatches = [...beforeSlice.matchAll(qPattern)];
  if (beforeMatches.length > 0) {
    const candidate = beforeMatches[beforeMatches.length - 1][1].trim();
    if (isValidQuestion(candidate)) return candidate;
  }

  const afterSlice = after.slice(0, 300);
  const afterMatches = [...afterSlice.matchAll(qPattern)];
  if (afterMatches.length > 0) {
    const candidate = afterMatches[0][1].trim();
    if (isValidQuestion(candidate)) return candidate;
  }

  return undefined;
}

/** Valida que la frase candidata sea una pregunta legible. */
function isValidQuestion(candidate: string): boolean {
  if (candidate.includes("=")) return false;
  if (candidate.includes("<") || candidate.includes(">")) return false;
  const letterCount = (candidate.match(/[A-Za-zÁÉÍÓÚáéíóúÑñ]/g) || []).length;
  if (letterCount < 5) return false;
  const longRun = candidate.match(/\S{30,}/);
  if (longRun) return false;
  if (/\d{4,}/.test(candidate)) return false;
  const upperRun = candidate.match(/\b[A-Z]{3,}\b/g);
  if (upperRun && upperRun.length > 2) return false;
  return true;
}

/** Limpia la pregunta quitando cabeceras y ruido. */
function cleanQuestion(raw: string): string {
  let s = raw.trim();
  const qStartIdx = s.indexOf("¿");
  if (qStartIdx > 0) {
    s = s.slice(qStartIdx).trim();
  }
  const unwantedPrefixes = [
    /^Escriba debajo de cada imagen\s+/i,
    /^Marque con una x\s+/i,
    /^Soluciones Integrales.*?\s+/i,
  ];
  for (const p of unwantedPrefixes) {
    s = s.replace(p, "");
  }
  return s;
}

/**
 * Normaliza una pregunta para matching: quita tildes, lower, colapsa
 * espacios y elimina signos de puntuación no alfanuméricos.
 */
export function normalizeForMatching(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Convierte un data URL a ArrayBuffer. */
function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
