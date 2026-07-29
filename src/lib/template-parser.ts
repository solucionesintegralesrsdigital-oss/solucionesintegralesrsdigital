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
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "data:application/javascript,";
    }
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    isEvalSupported: false,
    useSystemFonts: true,
    ...(isBrowser ? {} : { disableWorker: true }),
  });
  const pdf = await loadingTask.promise;

  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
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
  // Mammoth acepta `buffer` en Node y `arrayBuffer` en browser bundle.
  const result = await mammoth.extractRawText({ arrayBuffer }).catch(() =>
    mammoth.extractRawText({ buffer: arrayBuffer })
  );
  return result.value || "";
}

// ============================================================
// Detección de campos a partir del texto extraído
// ============================================================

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
  // Quitar ":" final si quedó
  s = s.replace(/[:\s]+$/, "").trim();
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
  const c = l.replace(/\s+/g, "");
  // "test" prueba contra versión con espacios y compacta
  // "testExact" exige coincidencia exacta (palabra completa)
  const test = (rx: RegExp) => rx.test(l) || rx.test(c);
  const testWord = (word: string) =>
    new RegExp(`(^|\\s)${word}(\\s|$)`).test(l) ||
    new RegExp(`(^|\\s)${word}(\\s|$)`).test(c);
  // testStart: la etiqueta empieza con la palabra indicada (para "telefono", "tel")
  const testStart = (word: string) =>
    new RegExp(`^${word}`).test(l) || new RegExp(`^${word}`).test(c);

  // --- Firma: debe ir primero, ya que "firma" no debe caer en textarea ---
  // Detecta "firma", "firmar", "firmante", "rubrica", "signature"
  if (
    testWord("firma") ||
    testWord("firmar") ||
    testWord("firmante") ||
    testWord("rubrica") ||
    testWord("signature") ||
    test(/(firm)/)
  ) {
    return "signature";
  }

  // --- Hora / Tiempo: distinto de fecha ---
  // "hora inicio", "hora fin", "hora", "tiempo"
  // debe verificarse ANTES que "fecha" porque algunos textos traen
  // "Fecha y Hora" y queremos que "hora" se quede como tiempo.
  if (
    testWord("hora") ||
    testWord("tiempo") ||
    test(/(horainicio|horafin|horaini|horafin)/)
  ) {
    return "time";
  }

  // --- Responsable: siempre texto largo, según requisito del usuario.
  //     Debe ir ANTES que la regla de "actividad" para que
  //     "Responsable de actividad" sea textarea y no activity.
  if (testWord("responsable")) {
    return "textarea";
  }

  if (testWord("correo") || testWord("email") || test(/(electr)/)) return "email";

  // --- Teléfono: aceptar "tel" como prefijo (telefono, telefono, tel)
  //     o como palabra completa (tel, celular, movil, whatsapp, contacto) ---
  if (
    testStart("tel") || // telefono, teléfono, tel, teléfono
    testWord("tel") ||
    testWord("celular") ||
    testWord("movil") ||
    testWord("whatsapp") ||
    testWord("contacto")
  )
    return "tel";

  // --- Fecha: solo "fecha", NO "dia" suelto (que coincidiría con "Diaz") ---
  if (testWord("fecha")) return "date";

  if (
    test(
      /(numero|cantidad|valor|precio|total|monto|porcentaje|costo|saldo|cuota|documento|identific|cedula)/
    )
  )
    return "number";
  if (
    test(/(empresa|compania|razonsocial|nit|proveedor|contratista|cliente)/)
  )
    return "company";
  if (test(/(actividad|proceso|tarea|proyecto|operacion|servicio)/))
    return "activity";

  // --- Texto largo: descripción, observaciones, cargo, etc. ---
  //     ("responsable" ya se manejó arriba.)
  if (
    test(
      /(descrip|observ|comenta|detalle|justific|notas|resumen|explic|novedad|anteced|objetivo|tema|tematic|dirigid|lugar|cargo|tipo)/
    )
  )
    return "textarea";

  return "text";
}

/** Detecta si la etiqueta sugiere campo obligatorio. */
function inferRequired(label: string): boolean {
  return /\*/.test(label) || /\(obligatorio\)/i.test(label);
}

/** Normaliza el texto extraído. */
function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\u00A0/g, " ")
    .trim();
}

/** ¿La línea parece un encabezado de sección de un formulario? */
const SECTION_HEADER_WORDS = new Set([
  // Encabezados de sección típicos en formularios
  "TEMA A TRATAR",
  "TEMATICA",
  "OBJETIVO",
  "OBJETIVO DE LA ACTIVIDAD",
  "OBJETIVO DE LA ACITIVDAD",
  "LUGAR",
  "RESPONSABLE DE ACTIVIDAD",
  "RESPONSABLE",
  "FIRMA",
  "OBSERVACIONES",
  "DESCRIPCION",
  "NOMBRE Y APELLIDO",
  "NOMBRE COMPLETO",
  "CEDULA",
  "CARGO",
  "DIRECCION",
  "CIUDAD",
  "DEPARTAMENTO",
  "HORA INICIO",
  "HORA FIN",
  "HORA",
  "FECHA",
]);

/** Encabezados de tabla que NO queremos convertir en campos (suelen ir seguidos
 * de datos pre-existentes en filas posteriores). */
const TABLE_DATA_HINTS = [
  "NOMBRE Y APELLIDO",
  "CEDULA",
  "CARGO",
];

/** ¿Es una línea de cabecera numérica de tabla? (N°, Nº, N°.) */
function isNumberHeader(line: string): boolean {
  return /^(n\s*°\s*\.?|n\s*º\s*\.?|n[oó]\.?\s*)$/i.test(line.trim());
}

/** ¿Es una fila de tabla con datos pre-existentes (un número seguido de texto)? */
function isTableDataRow(line: string): boolean {
  // "1" "123 Anaya Nisperuza Carlos Mario"
  // La línea completa tras trim() o bien empieza con número solo
  return /^\d{1,4}$/.test(line.trim());
}

/** ¿La línea es un encabezado de columna de tabla? */
function isTableColumnHeader(line: string): boolean {
  const upper = line.trim().toUpperCase();
  return (
    isNumberHeader(line) ||
    TABLE_DATA_HINTS.some((h) => upper === h || upper.includes(h + " "))
  );
}

/** Palabras reservadas que NO deben convertirse en campos (títulos, secciones ya tratadas). */
const BLACKLIST_TITLES = new Set([
  "FORMATO",
  "FORMATO DE INSPECCION",
  "FORMATO DE ASISTENCIA",
  "FORMATO DE ASISTENCIA GENERAL",
  "INFORMACION DILIGENCIADA",
]);

/** ¿La línea parece una opción marcada con underscore? (Capacitación____) */
function matchCheckboxOption(
  line: string
): { label: string } | null {
  const m = line.match(/^([A-Za-zÀ-ÿ0-9\s]{2,40}?)_{2,}$/);
  if (m) {
    const label = m[1].trim();
    if (label.length >= 2 && label.length <= 40) {
      return { label };
    }
  }
  return null;
}

/** ¿La línea es "Etiqueta:" con o sin underscore? */
function matchLabelColon(
  line: string
): { label: string; optionsRaw?: string } | null {
  // "Etiqueta: ____"
  let m = line.match(/^([^:\n*]{2,80}?):\s*_{2,}\s*$/);
  if (m) return { label: m[1] };
  // "Etiqueta: A / B / C" (opciones)
  m = line.match(/^([^:\n*]{2,80}?):\s*([^:\n]{3,120})$/);
  if (m) {
    return { label: m[1], optionsRaw: m[2].trim() };
  }
  // "Etiqueta:" solo
  m = line.match(/^([^:\n*]{2,80}?):\s*$/);
  if (m) return { label: m[1] };
  // "Etiqueta: [____]" o "(____)"
  m = line.match(/^([^:\n*]{2,80}?):\s*[\[\(]\s*_{0,}\s*[\]\)]\s*$/);
  if (m) return { label: m[1] };
  return null;
}

/** ¿La línea es un encabezado de sección sin colon? (TODO MAYÚSCULAS o Title Case) */
function matchHeaderLine(line: string): string | null {
  const s = line.trim();
  if (s.length < 3 || s.length > 60) return null;
  // No debe contener números sueltos
  if (/^\d+$/.test(s)) return null;
  // No debe ser un párrafo (con puntuación interna)
  if (/[.]\s+[A-Z]/.test(s)) return null;
  // No debe contener ":" (esos los maneja matchLabelColon)
  if (s.includes(":")) return null;
  // No debe contener guiones bajos solos
  if (/^_{2,}$/.test(s)) return null;
  // No debe ser un correo/URL
  if (/@|https?:\/\//i.test(s)) return null;

  // ¿Todo mayúsculas con letras y espacios?
  const isAllCaps = /^[A-ZÁÉÍÓÚÑ0-9\s°]+$/.test(s);
  // ¿Title Case (cada palabra empieza con mayúscula)?
  const isTitleCase =
    /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9]*(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9]*)*$/.test(s) ||
    /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9]*(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]+){0,4}$/.test(s);

  if (isAllCaps || isTitleCase) {
    // Filtrar encabezados de columna de tabla
    if (isTableColumnHeader(s)) return null;
    // Filtrar títulos principales de documento (FORMATO…)
    const upper = s.toUpperCase();
    for (const t of BLACKLIST_TITLES) {
      if (upper === t || upper.startsWith(t + " ")) return null;
    }
    return s;
  }
  return null;
}

/** Intenta parsear opciones separadas por "/" o "," */
function tryParseOptions(value: string): string[] | null {
  const cleaned = value.trim();
  if (/^[^/\n]{1,40}(?:\s*\/\s*[^/\n]{1,40}){1,5}$/.test(cleaned)) {
    const parts = cleaned
      .split("/")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 40 && !/[_\.\-]{3,}/.test(p));
    if (parts.length >= 2 && parts.length <= 6) return parts;
  }
  if (/^[^,\n]{1,30}(?:\s*,\s*[^,\n]{1,30}){1,5}$/.test(cleaned)) {
    const parts = cleaned
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && p.length <= 30 && !/[_\.\-]{3,}/.test(p));
    if (parts.length >= 2 && parts.length <= 6) return parts;
  }
  return null;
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
  const dedupeKey = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();
  const addField = (
    labelRaw: string,
    type?: FieldType,
    options?: string[]
  ): boolean => {
    const label = cleanLabel(labelRaw);
    if (label.length < 2 || label.length > 80) return false;
    if (/^\d+$/.test(label)) return false;
    const key = dedupeKey(label);
    if (seenLabels.has(key)) return false;
    fields.push({
      id: crypto.randomUUID(),
      label,
      type: type ?? inferType(label),
      required: inferRequired(labelRaw),
      options,
    });
    seenLabels.add(key);
    return true;
  };

  const lines = normalized.split("\n");
  let i = 0;
  // Detección de bloque de tabla: cuando vemos >=2 cabeceras de columna
  // seguidas (N°, NOMBRE Y APELLIDO, CEDULA, CARGO, FIRMA, etc.), entramos
  // en modo "tabla" e ignoramos todas las líneas subsiguientes hasta
  // encontrar >=2 líneas vacías consecutivas (que indican fin del bloque).
  let inTableBlock = false;
  let pendingColumnHeaders = 0;
  let consecutiveEmpty = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (!line) {
      consecutiveEmpty++;
      if (inTableBlock && consecutiveEmpty >= 2) {
        inTableBlock = false;
        pendingColumnHeaders = 0;
      }
      i++;
      continue;
    }
    consecutiveEmpty = 0;

    // Si estamos en bloque de tabla, ignorar TODO
    if (inTableBlock) {
      i++;
      continue;
    }

    // 1) ¿Es fila de datos numerados de una tabla? "1", "2", ...
    if (isTableDataRow(line)) {
      inTableBlock = true;
      pendingColumnHeaders = 0;
      i++;
      continue;
    }

    // 2) ¿Es cabecera de columna de tabla?
    if (isTableColumnHeader(line)) {
      pendingColumnHeaders++;
      if (pendingColumnHeaders >= 2) {
        inTableBlock = true;
        // Quitar los últimos campos que sean cabeceras de tabla
        while (fields.length > 0) {
          const last = fields[fields.length - 1];
          const up = last.label.toUpperCase();
          if (
            isNumberHeader(last.label) ||
            TABLE_DATA_HINTS.some(
              (h) => up === h || up.includes(h) || h.includes(up)
            )
          ) {
            seenLabels.delete(dedupeKey(last.label));
            fields.pop();
          } else {
            break;
          }
        }
      }
      i++;
      continue;
    }
    pendingColumnHeaders = 0;

    // 3) ¿Es "Etiqueta: ..." con o sin opciones?
    const colonMatch = matchLabelColon(line);
    if (colonMatch) {
      // Si trae opciones en la misma línea ("A / B / C"), usar esas
      if (colonMatch.optionsRaw) {
        const opts = tryParseOptions(colonMatch.optionsRaw);
        if (opts && opts.length >= 2) {
          addField(colonMatch.label, "select", opts);
          i++;
          continue;
        }
        addField(colonMatch.label);
        i++;
        continue;
      }
      // Peek-ahead: ¿las siguientes líneas son opciones tipo "Palabra____"?
      let peekIdx = i + 1; // empezar en la línea SIGUIENTE a "Etiqueta:"
      while (peekIdx < lines.length && !lines[peekIdx].trim()) peekIdx++;
      const firstPeekOpt =
        peekIdx < lines.length
          ? matchCheckboxOption(lines[peekIdx].trim())
          : null;
      if (firstPeekOpt) {
        // Es un select con opciones en líneas siguientes
        const opts: string[] = [firstPeekOpt.label];
        i = peekIdx + 1;
        while (i < lines.length) {
          const next = lines[i].trim();
          if (!next) {
            const nextNext = (lines[i + 1] ?? "").trim();
            const m2 = nextNext ? matchCheckboxOption(nextNext) : null;
            if (m2) {
              i += 2;
              opts.push(m2.label);
              continue;
            }
            break;
          }
          const m2 = matchCheckboxOption(next);
          if (m2) {
            opts.push(m2.label);
            i++;
            continue;
          }
          break;
        }
        // Dedupe opciones
        const uniqueOpts: string[] = [];
        const seenOpts = new Set<string>();
        for (const o of opts) {
          const k = dedupeKey(o);
          if (!seenOpts.has(k)) {
            seenOpts.add(k);
            uniqueOpts.push(o);
          }
        }
        addField(colonMatch.label, "select", uniqueOpts);
        continue;
      }
      // Sin opciones → campo simple
      addField(colonMatch.label);
      i++;
      continue;
    }

    // 4) ¿Es una opción con underscore? (Capacitación____)
    //    Agrupar múltiples opciones consecutivas en un select
    const optMatch = matchCheckboxOption(line);
    if (optMatch) {
      const groupStartIdx = i; // índice de la primera opción en `lines`
      const opts: string[] = [optMatch.label];
      i++;
      while (i < lines.length) {
        const next = lines[i].trim();
        if (!next) {
          const nextNext = (lines[i + 1] ?? "").trim();
          const m2 = nextNext ? matchCheckboxOption(nextNext) : null;
          if (m2) {
            i += 2;
            opts.push(m2.label);
            continue;
          }
          break;
        }
        const m2 = matchCheckboxOption(next);
        if (m2) {
          opts.push(m2.label);
          i++;
          continue;
        }
        break;
      }
      // Buscar la etiqueta del campo: mirar hacia atrás a la última
      // línea no vacía ANTES del inicio del grupo
      let label = "";
      for (let j = groupStartIdx - 1; j >= 0; j--) {
        const prev = lines[j].trim();
        if (prev) {
          if (prev.includes(":")) {
            label = prev.replace(/[:]+$/, "").trim();
          } else if (prev.length > 3 && prev.length < 60) {
            label = prev.replace(/[:]+$/, "").trim();
          }
          break;
        }
      }
      if (!label) label = "Opción";
      // Dedupe opciones
      const uniqueOpts: string[] = [];
      const seenOpts = new Set<string>();
      for (const o of opts) {
        const k = dedupeKey(o);
        if (!seenOpts.has(k)) {
          seenOpts.add(k);
          uniqueOpts.push(o);
        }
      }
      addField(label, "select", uniqueOpts);
      continue;
    }

    // 5) ¿Es un encabezado de sección sin colon? (TEMA A TRATAR, LUGAR, ...)
    const header = matchHeaderLine(line);
    if (header) {
      addField(header);
      i++;
      continue;
    }

    // Otros: ignorar
    i++;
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
