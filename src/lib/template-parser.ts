// ============================================================
// DocFlow Móvil - Parser de plantillas
// Detecta automáticamente los campos de un formulario a partir
// del contenido de un documento subido (PDF, DOCX, TXT, MD, CSV).
// ============================================================

import type { FieldType, TemplateField } from "./types";

export type ParseResult = {
  fields: TemplateField[];
  extractedText: string;
  source: string; // "pdf" | "docx" | "text" | "unknown"
  warnings: string[];
};

// ------------------------------------------------------------
// Extracción de texto según el tipo de archivo
// ------------------------------------------------------------

async function extractTextFromFile(file: File): Promise<{
  text: string;
  source: ParseResult["source"];
  warnings: string[];
}> {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  const warnings: string[] = [];

  // --- PDF ---
  if (type === "application/pdf" || name.endsWith(".pdf")) {
    try {
      const text = await extractPdfText(file);
      if (!text.trim()) {
        warnings.push(
          "No se pudo extraer texto del PDF. Puede ser un documento escaneado (imagen). En ese caso los campos deben agregarse manualmente."
        );
      }
      return { text, source: "pdf", warnings };
    } catch (err) {
      console.error("[parser] PDF error:", err);
      warnings.push(
        "No se pudo procesar el PDF. Puedes agregar los campos manualmente."
      );
      return { text: "", source: "pdf", warnings };
    }
  }

  // --- DOCX ---
  if (
    type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx")
  ) {
    try {
      const text = await extractDocxText(file);
      return { text, source: "docx", warnings };
    } catch (err) {
      console.error("[parser] DOCX error:", err);
      warnings.push(
        "No se pudo procesar el DOCX. Puedes agregar los campos manualmente."
      );
      return { text: "", source: "docx", warnings };
    }
  }

  // --- Texto plano ---
  if (
    type.startsWith("text/") ||
    name.endsWith(".txt") ||
    name.endsWith(".md") ||
    name.endsWith(".csv")
  ) {
    const text = await file.text();
    return { text, source: "text", warnings };
  }

  // --- Imagen (sin OCR) ---
  if (type.startsWith("image/")) {
    warnings.push(
      "Las imágenes no se pueden analizar automáticamente. Agrega los campos manualmente."
    );
    return { text: "", source: "unknown", warnings };
  }

  // --- Otros ---
  warnings.push(
    "Tipo de archivo no soportado para detección automática. Agrega los campos manualmente."
  );
  return { text: "", source: "unknown", warnings };
}

// ------------------------------------------------------------
// PDF: usa pdfjs-dist cargado dinámicamente
// ------------------------------------------------------------
async function extractPdfText(file: File): Promise<string> {
  // En Node/SSR usar el build "legacy" (sin DOMMatrix).
  // En el navegador usar el build principal.
  const isBrowser = typeof window !== "undefined" && typeof window.DOMMatrix !== "undefined";
  const pdfjsLib: any = isBrowser
    ? await import("pdfjs-dist")
    : await import("pdfjs-dist/legacy/build/pdf.mjs");

  // Worker desde CDN (mismo versión que la librería instalada)
  // Solo necesario en el navegador.
  if (isBrowser) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
  } else {
    // En Node: importar directamente el worker handler para evitar el worker
    try {
      const workerModule: any = await import(
        "pdfjs-dist/legacy/build/pdf.worker.mjs"
      );
      pdfjsLib.GlobalWorkerOptions.workerPort = workerModule;
    } catch {
      /* noop */
    }
    // Fallback: dummy string para evitar el error "No workerSrc specified"
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "data:application/javascript,";
    }
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    isEvalSupported: false,
    useSystemFonts: true,
    // En Node, evitar cargar el worker
    ...(isBrowser ? {} : { disableWorker: true }),
  });
  const pdf = await loadingTask.promise;

  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // Reconstruir líneas respetando saltos de línea del PDF
    let lastY: number | null = null;
    let line = "";
    const lines: string[] = [];
    for (const item of content.items as any[]) {
      if (!item.str) continue;
      const y = item.transform?.[5];
      if (lastY === null) {
        lastY = y;
      }
      if (y !== lastY && line.trim()) {
        lines.push(line.trim());
        line = "";
        lastY = y;
      }
      line += item.str;
      if (item.hasEOL) {
        if (line.trim()) lines.push(line.trim());
        line = "";
        lastY = null;
      }
    }
    if (line.trim()) lines.push(line.trim());
    fullText += lines.join("\n") + "\n";
  }
  return fullText;
}

// ------------------------------------------------------------
// DOCX: usa mammoth cargado dinámicamente
// ------------------------------------------------------------
async function extractDocxText(file: File): Promise<string> {
  const mammoth: any = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return result.value || "";
}

// ------------------------------------------------------------
// Detección de campos a partir del texto extraído
// ------------------------------------------------------------

/** Patrones comunes de "huecos" en formularios. */
const FILL_PATTERNS: Array<{
  regex: RegExp;
  labelGroup: number;
  optionsGroup?: number;
}> = [
  // "Nombre: __________________"  o "Nombre: ____"
  { regex: /^([^:\n*]{2,80}?):\s*_{2,}\s*$/, labelGroup: 1 },
  // "Nombre:"  solitario en la línea
  { regex: /^([^:\n*]{2,80}?):\s*$/, labelGroup: 1 },
  // "Nombre: [_______________]"
  { regex: /^([^:\n*]{2,80}?):\s*\[\s*_{0,}\s*\]\s*$/, labelGroup: 1 },
  // "Nombre: (_______________)"
  { regex: /^([^:\n*]{2,80}?):\s*\(\s*_{0,}\s*\)\s*$/, labelGroup: 1 },
  // "Nombre: Opción1 / Opción2 / Opción3" (select)
  {
    regex: /^([^:\n*]{2,80}?):\s*([^:\n]{3,120})\s*$/,
    labelGroup: 1,
    optionsGroup: 2,
  },
];

/** Detecta si una línea "Label: algo" tiene opciones múltiples */
function tryParseOptions(value: string): string[] | null {
  const cleaned = value.trim();
  // Opciones separadas por "/"  →  "Sí / No"  o  "Bajo / Medio / Alto"
  if (/^[^/\n]{1,40}(?:\s*\/\s*[^/\n]{1,40}){1,5}$/.test(cleaned)) {
    const parts = cleaned
      .split("/")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 40 && !/[_\.\-]{3,}/.test(p));
    if (parts.length >= 2 && parts.length <= 6) {
      return parts;
    }
  }
  // "Sí, No" con comas (más raro)
  if (/^[^,\n]{1,30}(?:\s*,\s*[^,\n]{1,30}){1,5}$/.test(cleaned)) {
    const parts = cleaned
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 30 && !/[_\.\-]{3,}/.test(p));
    if (parts.length >= 2 && parts.length <= 6) {
      return parts;
    }
  }
  return null;
}

/** Limpia una etiqueta detectada: quita numeración, prefijos, etc. */
function cleanLabel(raw: string): string {
  let s = raw.trim();
  // Quitar numeración inicial: "1.", "1)", "a)", "a.-", "•", "-", "*"
  s = s.replace(/^\s*(?:\d{1,3}[.)]\s*|[a-zA-Z][.)]\s*|[•\-*]\s*)+/, "");
  // Quitar prefijos comunes: "Ingrese", "Digite", "Escriba", "Registre", "Indique"
  s = s.replace(
    /^(?:ingrese|digite|escriba|registre|indique|diligencie|coloque)\s+(el|la|los|las|su|tus)?\s*/i,
    ""
  );
  // Quitar asteriscos de obligatorio
  s = s.replace(/\*+\s*$/, "").trim();
  // Capitalizar primera letra
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

/** Infiere el tipo de campo según el texto de la etiqueta. */
function inferType(label: string): FieldType {
  // Normalizar: quitar acentos, lower, colapsar espacios
  // (algunos PDFs mangle los caracteres acentuados: Teléfono→TelØfono, etc.)
  const raw = label.toLowerCase();
  const l = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // quitar diacríticos estándar
    .replace(/[^a-z0-9\s]/g, " ") // cualquier otro símbolo raro → espacio
    .replace(/\s+/g, " ")
    .trim();
  // Versión compacta (sin espacios) — útil cuando el PDF pierde un carácter
  // entre dos letras (ej: "descripci n" → "descripcin")
  const c = l.replace(/\s+/g, "");
  const test = (rx: RegExp) => rx.test(l) || rx.test(c);

  // Usar prefijos cortos para tolerar pérdida de caracteres en PDFs
  if (test(/(correo|email|electr)/)) return "email";
  if (test(/(tel|celular|movil|whatsapp|contacto)/)) return "tel";
  if (test(/(fecha|dia|hora)/)) return "date";
  if (
    test(/(numero|cantidad|valor|precio|total|monto|porcentaje|costo|saldo|cuota|documento|identific|c[eé]dula|cedula)/)
  )
    return "number";
  if (test(/(empresa|compania|razonsocial|nit|proveedor|contratista|cliente)/))
    return "company";
  if (test(/(actividad|proceso|tarea|proyecto|operacion|servicio)/))
    return "activity";
  if (
    test(/(descrip|observ|comenta|detalle|justific|notas|nota|resumen|explic|novedad|anteced)/)
  )
    return "textarea";

  return "text";
}

/** Detecta si la etiqueta sugiere campo obligatorio. */
function inferRequired(label: string): boolean {
  return /\*/.test(label) || /\(obligatorio\)/i.test(label);
}

/**
 * Limpia texto extraído de PDFs que suele venir con dobles espacios,
 * guiones raros, etc.
 */
function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[*•·]\s*/g, "")
    .replace(/\u00A0/g, " ");
}

/** ¿La línea parece una etiqueta de campo de formulario? */
function looksLikeFieldLabel(line: string): boolean {
  if (line.length < 3 || line.length > 120) return false;
  // Evitar líneas que parecen párrafos (muy largas o con puntuación final)
  if (/[.]\s*[A-Z]/.test(line)) return false;
  // Debe tener un ":" seguido de nada o de un patrón de relleno
  if (!/:\s*(?:_{2,}|\[\s*_{0,}\s*\]|\(\s*_{0,}\s*\)|$)/.test(line)) return false;
  return true;
}

/**
 * Heurística adicional: detecta campos aunque no tengan ":"
 * - Líneas con puro underscore (campo sin etiqueta conocida) → "Línea X"
 * - "Opciones: A / B / C"
 */
function detectExtraFields(text: string): TemplateField[] {
  const fields: TemplateField[] = [];
  const lines = text.split("\n");

  // Buscar bloques de underscore en una sola línea sin etiqueta clara
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const underscoreMatch = line.match(/^_{3,}$/);
    if (underscoreMatch) {
      // Mirar la línea anterior por si es la etiqueta
      const prev = (lines[i - 1] ?? "").trim();
      if (prev && !prev.includes(":")) {
        // Etiqueta en línea anterior — ya fue procesada probablemente
        continue;
      }
      fields.push({
        id: crypto.randomUUID(),
        label: `Campo línea ${i + 1}`,
        type: "text",
        required: false,
      });
    }
  }

  return fields;
}

// ------------------------------------------------------------
// API pública
// ------------------------------------------------------------

export async function parseTemplateFields(file: File): Promise<ParseResult> {
  const { text, source, warnings } = await extractTextFromFile(file);
  const normalized = normalizeText(text);

  if (!normalized.trim()) {
    return {
      fields: [],
      extractedText: text,
      source,
      warnings,
    };
  }

  const fields: TemplateField[] = [];
  const seenLabels = new Set<string>();
  const lines = normalized.split("\n");

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    let matched = false;

    for (const pattern of FILL_PATTERNS) {
      const m = line.match(pattern.regex);
      if (!m) continue;

      const rawLabel = m[pattern.labelGroup] ?? "";
      const label = cleanLabel(rawLabel);
      if (label.length < 2 || label.length > 80) break;
      // Evitar etiquetas numéricas puras o muy genéricas
      if (/^\d+$/.test(label)) break;

      // Clave deduplicada (sin case, sin acentos)
      const key = label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
      if (seenLabels.has(key)) {
        matched = true;
        break;
      }

      // ¿Tiene opciones?
      let type: FieldType;
      let options: string[] | undefined;
      if (pattern.optionsGroup) {
        const opts = tryParseOptions(m[pattern.optionsGroup] ?? "");
        if (opts && opts.length >= 2) {
          type = "select";
          options = opts;
        } else {
          // No eran opciones válidas → no es un campo, saltar
          break;
        }
      } else {
        type = inferType(label);
      }

      fields.push({
        id: crypto.randomUUID(),
        label,
        type,
        required: inferRequired(rawLabel),
        options,
      });
      seenLabels.add(key);
      matched = true;
      break;
    }

    if (matched) continue;
  }

  // Limitar a 40 campos para evitar ruido excesivo
  const limited = fields.slice(0, 40);

  if (limited.length === 0) {
    warnings.push(
      "No se detectaron campos automáticamente. Puedes agregarlos manualmente."
    );
  }

  return {
    fields: limited,
    extractedText: text,
    source,
    warnings,
  };
}
