// ============================================================
// R&S DIGITAL — Extracción de imágenes de un DOCX
// ------------------------------------------------------------
// Cuando se sube un DOCX con imágenes embebidas (por ejemplo
// las fotos de señales de seguridad en una plantilla de
// inducción), estas se detectan automáticamente y se convierten
// en campos tipo "image" del formulario.
//
// Para cada imagen detectada:
//   - Se intenta inferir la pregunta asociada buscando en el
//     texto que la rodea (la frase más cercana que termine con
//     "?" o ":").
//   - El label del campo se deriva de esa pregunta.
//   - El placeholder explica al usuario qué debe subir.
//
// El extractor devuelve los campos listos para añadirse al
// array `fields` de la plantilla.
// ============================================================

import type { TemplateField } from "@/lib/types";

/**
 * Imagen extraída del DOCX, con la pregunta asociada si se pudo
 * determinar.
 */
export type ExtractedImageField = {
  /** Label sugerido para el campo de imagen */
  label: string;
  /** Placeholder con instrucciones */
  placeholder: string;
  /** Pregunta original detectada en el texto (sin "imagen") */
  question?: string;
};

/**
 * Extrae las imágenes de un DOCX y devuelve la información de
 * cada una con la pregunta asociada (si se pudo inferir).
 *
 * Internamente:
 *   1. Convierte el DOCX a HTML con mammoth (preserva <img>).
 *   2. Para cada <img>, busca en el texto que la rodea (antes
 *      y después) la frase más cercana que termine con "?" o ":".
 *   3. Construye un label y placeholder a partir de esa frase.
 *
 * El parámetro `maxImages` limita el número de imágenes a
 * devolver (por defecto 20).
 */
export async function extractImagesFromDocx(
  fileDataUrl: string,
  maxImages = 20
): Promise<ExtractedImageField[]> {
  try {
    const mammoth: any = await import("mammoth");
    const arrayBuffer = dataUrlToArrayBuffer(fileDataUrl);
    const result = await mammoth
      .convertToHtml({ arrayBuffer })
      .catch(() => mammoth.convertToHtml({ buffer: arrayBuffer }));
    const html: string = result?.value || "";
    if (!html.trim()) return [];

    // Quitar las <img> embebidas para quedarnos solo con el texto plano,
    // y registramos los offsets de cada imagen en el HTML original.
    const imgRegex = /<img\b[^>]*>/gi;
    const imgMatches = [...html.matchAll(imgRegex)];
    if (imgMatches.length === 0) return [];

    // Para cada imagen, extraer el texto que la rodea (400 chars antes
    // y 400 después), quitando TODOS los tags HTML (incluyendo otras <img>).
    const results: ExtractedImageField[] = [];
    imgMatches.slice(0, maxImages).forEach((m, i) => {
      const tag = m[0];
      const idx = m.index ?? 0;
      const before = html.slice(Math.max(0, idx - 600), idx);
      const after = html.slice(idx + tag.length, idx + tag.length + 600);

      // Strip HTML tags del contexto para buscar preguntas legibles.
      // Importante: esto quita también otros <img> que estén cerca,
      // evitando que el base64 de imágenes adyacentes contamine el texto.
      const beforeText = stripHtml(before);
      const afterText = stripHtml(after);

      // Buscar la pregunta más cercana (en before, de derecha a izquierda;
      // si no hay, en after de izquierda a derecha).
      const question = findNearestQuestion(beforeText, afterText);

      // Si no encontramos una pregunta, generamos un label genérico.
      let label: string;
      let placeholder: string;
      if (question) {
        // Limpiar la pregunta (quitar cabeceras, ruido)
        const cleanQ = cleanQuestion(question)
          .replace(/[?:]\s*$/, "")
          .trim()
          .slice(0, 150);
        if (cleanQ.length >= 5) {
          label = `Imagen: ${cleanQ}`;
          placeholder = `Sube la imagen correspondiente a: "${cleanQ}"`;
        } else {
          label = `Imagen ${i + 1}`;
          placeholder = `Sube la imagen ${i + 1}`;
        }
      } else {
        label = `Imagen ${i + 1}`;
        placeholder = `Sube la imagen ${i + 1}`;
      }

      results.push({ label, placeholder, question });
    });

    return results;
  } catch (err) {
    console.error("[extractImagesFromDocx] error:", err);
    return [];
  }
}

/**
 * Construye campos TemplateField tipo "image" a partir de la lista
 * de imágenes extraídas. Los IDs se generan con crypto.randomUUID.
 */
export function buildImageFields(
  images: ExtractedImageField[]
): TemplateField[] {
  return images.map((img) => ({
    id: crypto.randomUUID(),
    label: img.label,
    type: "image" as const,
    required: false,
    placeholder: img.placeholder,
  }));
}

/**
 * Versión combinada: extrae imágenes del DOCX y devuelve directamente
 * la lista de TemplateField[] listos para añadir.
 */
export async function extractImageFieldsFromDocx(
  fileDataUrl: string,
  maxImages = 20
): Promise<TemplateField[]> {
  const images = await extractImagesFromDocx(fileDataUrl, maxImages);
  return buildImageFields(images);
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
 * Devuelve la frase (incluyendo el "?" o ":" final) o undefined si
 * no encuentra ninguna.
 *
 * Estrategia:
 *   - En `before`: busca la última frase que termine con "?" o ":",
 *     dentro de los últimos 300 chars limpios.
 *   - Si no encuentra, en `after`: busca la primera frase que termine
 *     con "?" o ":", dentro de los primeros 300 chars limpios.
 *
 * Una "frase" es una secuencia de 5-150 chars alfanuméricos y signos
 * de puntuación comunes (sin incluir base64 ni tags HTML).
 */
function findNearestQuestion(
  before: string,
  after: string
): string | undefined {
  // Patrón: captura texto que termine con "?" o ":"
  // - Caracteres permitidos: letras (incluye acentos), números,
  //   espacios, comas, paréntesis, guiones, comillas, apóstrofes.
  // - Longitud 5-150 chars (preguntas reales son cortas).
  // - Rechazamos frases que contengan "=" (base64), tags HTML,
  //   o secuencias largas de caracteres no alfanuméricos.
  const qPattern = /([A-Za-zÁÉÍÓÚáéíóúÑñ0-9¿¡(),\s'"\-:.]{5,150}[?:])/g;

  // Buscar en BEFORE (de derecha a izquierda)
  const beforeSlice = before.slice(-300);
  const beforeMatches = [...beforeSlice.matchAll(qPattern)];
  if (beforeMatches.length > 0) {
    const candidate = beforeMatches[beforeMatches.length - 1][1].trim();
    if (isValidQuestion(candidate)) return candidate;
  }

  // Buscar en AFTER (de izquierda a derecha)
  const afterSlice = after.slice(0, 300);
  const afterMatches = [...afterSlice.matchAll(qPattern)];
  if (afterMatches.length > 0) {
    const candidate = afterMatches[0][1].trim();
    if (isValidQuestion(candidate)) return candidate;
  }

  return undefined;
}

/**
 * Valida que una frase candidata sea realmente una pregunta legible
 * y no un fragmento de base64 o un tag HTML.
 */
function isValidQuestion(candidate: string): boolean {
  // Rechazar si contiene "=" (típico de base64)
  if (candidate.includes("=")) return false;
  // Rechazar si contiene "<" o ">" (tags HTML residuales)
  if (candidate.includes("<") || candidate.includes(">")) return false;
  // Rechazar si tiene menos de 5 letras (probable ruido)
  const letterCount = (candidate.match(/[A-Za-zÁÉÍÓÚáéíóúÑñ]/g) || []).length;
  if (letterCount < 5) return false;
  // Rechazar si tiene secuencias muy largas sin espacios (>30 chars)
  // (típico de base64 o hashes)
  const longRun = candidate.match(/\S{30,}/);
  if (longRun) return false;
  // Rechazar si tiene más de 3 dígitos consecutivos (no es una pregunta natural)
  if (/\d{4,}/.test(candidate)) return false;
  // Rechazar frases que sean listas de cabeceras de tabla
  // (típicas en la primera imagen del documento).
  // Si la frase contiene más de 2 palabras en MAYÚSCULAS separadas por
  // espacios, probablemente no es una pregunta sino un encabezado.
  const upperRun = candidate.match(/\b[A-Z]{3,}\b/g);
  if (upperRun && upperRun.length > 2) return false;
  return true;
}

/**
 * Limpia una pregunta candidata quitando texto de cabecera o ruido
 * que pueda haberse colado antes de la pregunta real.
 *
 * Por ejemplo: "FIRMA FECHA CALIFICACIÓN: ... ¿Cuál es el objetivo..."
 * → se queda solo con "¿Cuál es el objetivo..." (a partir del primer
 * signo de interrogación inicial "¿").
 */
function cleanQuestion(raw: string): string {
  let s = raw.trim();
  // Si la frase contiene un "¿" seguido de texto, cortar desde ahí
  // (el texto anterior suele ser ruido de cabeceras).
  const qStartIdx = s.indexOf("¿");
  if (qStartIdx > 0) {
    s = s.slice(qStartIdx).trim();
  }
  // Quitar prefijos comunes no deseados que aparecen antes de la pregunta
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

/** Convierte un data URL a ArrayBuffer. */
function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

