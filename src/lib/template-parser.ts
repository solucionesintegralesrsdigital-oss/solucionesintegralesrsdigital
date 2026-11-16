// ============================================================
// R&S DIGITAL - Parser de plantillas
// Detecta automáticamente los campos de un formulario a partir
// del contenido de un documento subido (PDF, DOCX, TXT, MD, CSV).
//
// Reglas clave:
//   1. Los TÍTULOS del documento (FORMATO DE…, ACTA DE…, etc.) NO
//      se convierten en campos.
//   2. Los ENCABEZADOS DE SECCIÓN (DATOS DEL RESPONSABLE, INFORMACIÓN
//      DEL EVENTO, PARTICIPANTES EN LA REUNIÓN, MIEMBROS DEL COMITÉ,
//      INVITADOS A LA REUNIÓN, etc.) NO se convierten en campos.
//      Se detectan mirando si la siguiente línea no vacía es otra
//      etiqueta o un encabezado (en cuyo caso esta línea es un título
//      agrupador).
//   3. Las TABLAS DE PARTICIPANTES (N° | NOMBRE | CÉDULA | CARGO |
//      FIRMA con filas de datos) se detectan y se devuelven como un
//      único campo de tipo "participants" con las columnas halladas.
//   4. Las REJILLAS DE ETIQUETAS REPETIDAS (típicas de actas con varios
//      firmantes dispuestos en columnas: "Firma: Firma: / Nombre:
//      Nombre: / Cargo: Cargo:" repetido N veces) se detectan y se
//      devuelven como un campo "participants" por grupo (usando como
//      etiqueta el título de sección más cercano, p.ej. "Miembros del
//      Comité" o "Invitados a la reunión").
// ============================================================

import type { FieldType, TemplateField } from "./types";

export type ParseResult = {
  fields: TemplateField[];
  extractedText: string;
  source: string; // "pdf" | "docx" | "text" | "unknown"
  warnings: string[];
};

/**
 * Información de posición de una línea de texto extraída del PDF.
 * Coordenadas en puntos PDF (origen abajo-izquierda, eje Y hacia arriba).
 * `page` es 1-indexado.
 */
export type TextLinePosition = {
  page: number;
  x: number; // coordenada X del primer char de la línea
  y: number; // coordenada Y de la línea
  width: number; // ancho aproximado de la línea
  height: number; // alto aproximado de la línea
};

/**
 * Mapa de etiqueta normalizada → posición en el PDF.
 * Lo usamos para superponer los valores diligenciados sobre el PDF original.
 * La clave es la línea de texto (post-normalización) tal como aparecía en el PDF.
 */
export type PositionMap = Record<string, TextLinePosition>;

// ------------------------------------------------------------
// Extracción de texto según el tipo de archivo
// ------------------------------------------------------------

async function extractTextFromFile(file: File): Promise<{
  text: string;
  source: ParseResult["source"];
  warnings: string[];
  positions: PositionMap;
}> {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  const warnings: string[] = [];

  // --- PDF ---
  if (type === "application/pdf" || name.endsWith(".pdf")) {
    try {
      const { text, positions } = await extractPdfText(file);
      if (!text.trim()) {
        warnings.push(
          "No se pudo extraer texto del PDF. Puede ser un documento escaneado (imagen). En ese caso los campos deben agregarse manualmente."
        );
      }
      return { text, source: "pdf", warnings, positions };
    } catch (err) {
      console.error("[parser] PDF error:", err);
      warnings.push(
        "No se pudo procesar el PDF. Puedes agregar los campos manualmente."
      );
      return { text: "", source: "pdf", warnings, positions: {} };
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
      return { text, source: "docx", warnings, positions: {} };
    } catch (err) {
      console.error("[parser] DOCX error:", err);
      warnings.push(
        "No se pudo procesar el DOCX. Puedes agregar los campos manualmente."
      );
      return { text: "", source: "docx", warnings, positions: {} };
    }
  }

  // --- DOC (Word 97-2003) ---
  // El formato .doc no es soportado por mammoth. Intentamos extraer
  // texto básico leyendo el binario como string (los .doc tienen texto
  // legible embebido entre caracteres de control). Si no funciona,
  // devolvemos texto vacío y el parser usará el nombre del archivo
  // para detectar el tipo de documento.
  if (
    type === "application/msword" ||
    name.endsWith(".doc")
  ) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      // Extraer texto legible del binario .doc: buscar secuencias de
      // caracteres ASCII/UTF-8 imprimibles.
      const bytes = new Uint8Array(arrayBuffer);
      let text = "";
      let currentRun = "";
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        // Caracteres imprimibles ASCII + ñ/Ñ/acentos Latin-1 + saltos
        if ((b >= 32 && b <= 126) || b === 10 || b === 13 ||
            (b >= 160 && b <= 255)) {
          currentRun += String.fromCharCode(b);
        } else {
          if (currentRun.length > 3) {
            text += currentRun + "\n";
          }
          currentRun = "";
        }
      }
      if (currentRun.length > 3) text += currentRun;
      // Filtrar líneas muy cortas o basura
      const lines = text.split("\n").filter((l) => l.trim().length >= 3);
      text = lines.join("\n");
      console.log("[parser] DOC: texto extraído, longitud:", text.length);

      if (!text.trim()) {
        warnings.push(
          "No se pudo extraer texto del .doc. El sistema intentará detectar el tipo de documento por el nombre del archivo."
        );
      }
      return { text, source: "docx" as any, warnings, positions: {} };
    } catch (err) {
      console.error("[parser] DOC error:", err);
      warnings.push(
        "No se pudo procesar el .doc. El sistema intentará detectar el tipo de documento por el nombre del archivo."
      );
      return { text: "", source: "docx" as any, warnings, positions: {} };
    }
  }

  // --- XLSX (Excel) ---
  if (
    type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    type === "application/vnd.ms-excel" ||
    name.endsWith(".xlsx") ||
    name.endsWith(".xls")
  ) {
    try {
      const text = await extractXlsxText(file);
      return { text, source: "xlsx", warnings, positions: {} };
    } catch (err) {
      console.error("[parser] XLSX error:", err);
      warnings.push(
        "No se pudo procesar el XLSX. Puedes agregar los campos manualmente."
      );
      return { text: "", source: "xlsx", warnings, positions: {} };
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
    return { text, source: "text", warnings, positions: {} };
  }

  // --- Imagen (sin OCR) ---
  if (type.startsWith("image/")) {
    warnings.push(
      "Las imágenes no se pueden analizar automáticamente. Agrega los campos manualmente."
    );
    return { text: "", source: "unknown", warnings, positions: {} };
  }

  // --- Otros ---
  warnings.push(
    "Tipo de archivo no soportado para detección automática. Agrega los campos manualmente."
  );
  return { text: "", source: "unknown", warnings, positions: {} };
}

// ------------------------------------------------------------
// PDF: usa pdfjs-dist cargado dinámicamente
// ------------------------------------------------------------
async function extractPdfText(file: File): Promise<{
  text: string;
  positions: PositionMap;
}> {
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
  const positions: PositionMap = {};
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let line = "";
    let lineX: number | null = null;
    let lineY: number | null = null;
    let lineWidth = 0;
    let lineHeightVal = 0;
    const lines: string[] = [];
    const flushLine = () => {
      if (line.trim()) {
        lines.push(line.trim());
        // Guardar la posición de la línea (en coords PDF: origen abajo-izquierda)
        // pdfjs devuelve coords en sistema del viewport (origen arriba-izquierda).
        // Convertimos a coords PDF restando Y de la altura del viewport.
        if (lineX !== null && lineY !== null) {
          const pdfY = viewport.height - lineY;
          // Clave: la línea normalizada tal cual aparece en el texto
          const key = line.trim();
          // Solo guardar la primera ocurrencia (si la etiqueta se repite,
          // el campo ya se deduplica por label, así que está bien).
          if (!positions[key]) {
            positions[key] = {
              page: i,
              x: lineX,
              y: pdfY,
              width: lineWidth,
              height: lineHeightVal || 12,
            };
          }
        }
      }
      line = "";
      lineX = null;
      lineY = null;
      lineWidth = 0;
      lineHeightVal = 0;
    };
    for (const item of content.items as any[]) {
      if (!item.str) continue;
      const y = item.transform?.[5];
      const x = item.transform?.[4];
      const h = item.height ?? 12;
      const w = item.width ?? 0;
      if (lastY === null) {
        lastY = y;
      }
      if (y !== lastY && line.trim()) {
        flushLine();
        lastY = y;
      }
      if (lineX === null && x !== undefined) lineX = x;
      if (lineY === null && y !== undefined) lineY = y;
      line += item.str;
      lineWidth += w;
      lineHeightVal = Math.max(lineHeightVal, h);
      if (item.hasEOL) {
        flushLine();
        lastY = null;
      }
    }
    flushLine();
    fullText += lines.join("\n") + "\n";
  }
  return { text: fullText, positions };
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

/**
 * Extrae texto de un archivo XLSX (Excel) preservando la estructura de
 * hojas, filas y columnas. El texto se formatea como:
 *   [Hoja: NOMBRE]
 *   <fila 1>: celdaA | celdaB | celdaC
 *   <fila 2>: ...
 * Esto permite que el parser detecte cabeceras y campos igual que con DOCX.
 */
async function extractXlsxText(file: File): Promise<string> {
  const XLSX: any = await import("xlsx");
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: "array" });
  const lines: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    lines.push(`[Hoja: ${sheetName}]`);
    const sheet = workbook.Sheets[sheetName];
    // sheet_to_json con header:1 devuelve array de arrays (filas).
    const rows: any[][] = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: false,
      defval: "",
    });
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || [];
      // Saltar filas completamente vacías.
      if (row.every((c) => c === "" || c === null || c === undefined)) continue;
      const cells = row.map((c) => String(c ?? "").trim()).filter((c) => c !== "");
      if (cells.length === 0) continue;
      lines.push(`<fila ${i + 1}>: ${cells.join(" | ")}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Extrae imágenes embebidas en un XLSX y las mapea por número de fila
 * (0-indexed). Devuelve un mapa { [row: number]: string } donde el
 * valor es un data URL de la imagen.
 *
 * Usa JSZip para leer el XLSX como ZIP y extraer:
 *   - xl/drawings/drawing1.xml: posiciones de imágenes (rId + fila)
 *   - xl/drawings/_rels/drawing1.xml.rels: mapeo rId → archivo de imagen
 *   - xl/media/imageN.ext: datos binarios de las imágenes
 */
async function extractXlsxImages(file: File): Promise<Map<number, string>> {
  try {
    const JSZip = (await import("jszip")).default;
    const arrayBuffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);

    // Find drawing XML files
    const drawingFiles = Object.keys(zip.files).filter(
      (f) => f.includes("drawing") && f.endsWith(".xml") && !f.includes("_rels")
    );
    if (drawingFiles.length === 0) return new Map();

    const imageMap = new Map<number, string>();

    for (const drawingPath of drawingFiles) {
      const drawingXml = await zip.files[drawingPath].async("string");
      // Find the corresponding .rels file
      const relsPath = drawingPath.replace("xl/drawings/", "xl/drawings/_rels/") + ".rels";
      if (!zip.files[relsPath]) continue;
      const relsXml = await zip.files[relsPath].async("string");

      // Parse rId → image file mapping
      const relMap: { [rId: string]: string } = {};
      const relRegex = /<Relationship\s+Id="([^"]+)"[^>]*Target="([^"]+)"/g;
      let relMatch;
      while ((relMatch = relRegex.exec(relsXml)) !== null) {
        relMap[relMatch[1]] = relMatch[2].replace(/^\.\.\//, "xl/");
      }

      // Parse drawing XML: extract row + rId for each anchor
      // Pattern: <xdr:from>...<xdr:row>N</xdr:row>...</xdr:from>...r:embed="rIdN"
      const anchorRegex = /<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>[\s\S]*?r:embed="([^"]+)"/g;
      let match;
      const rowToRIds = new Map<number, string[]>();
      while ((match = anchorRegex.exec(drawingXml)) !== null) {
        const row = parseInt(match[1], 10);
        const rId = match[2];
        if (!rowToRIds.has(row)) rowToRIds.set(row, []);
        rowToRIds.get(row)!.push(rId);
      }

      // For each row, extract the first image
      for (const [row, rIds] of rowToRIds) {
        for (const rId of rIds) {
          const imagePath = relMap[rId];
          if (!imagePath || !zip.files[imagePath]) continue;
          const imgData = await zip.files[imagePath].async("base64");
          const ext = imagePath.split(".").pop()?.toLowerCase() ?? "png";
          const dataUrl = `data:image/${ext === "jpeg" ? "jpg" : ext};base64,${imgData}`;
          if (!imageMap.has(row)) {
            imageMap.set(row, dataUrl);
          }
          break; // Only take the first image per row
        }
      }
    }

    return imageMap;
  } catch (err) {
    console.error("[extractXlsxImages] Error:", err);
    return new Map();
  }
}

// ============================================================
// Utilidades de detección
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

  // --- Foto / Imagen: debe ir primero, ya que "foto" no debe caer en textarea ---
  // Detecta "foto", "fotografia", "imagen", "image", "picture", "photo"
  // Si el label sugiere múltiples fotos (como "Evidencias fotográficas"),
  // lo devolvemos como "image-gallery" en lugar de "image".
  if (
    testWord("evidencias") &&
    (testWord("foto") || testWord("fotografia") || testWord("fotograficas"))
  ) {
    return "image-gallery";
  }
  if (
    testWord("foto") ||
    testWord("fotografia") ||
    testWord("imagen") ||
    testWord("image") ||
    testWord("picture") ||
    testWord("photo") ||
    test(/(foto|imagen|image|picture|photo)/)
  ) {
    return "image";
  }

  // --- Tipo de Reunión: select con Ordinaria/Extraordinaria ---
  // Debe ir antes que "tipo" genérico (que cae en textarea).
  if (
    (testWord("tipo") && testWord("reunion")) ||
    test(/(tipodereunion|tiporeunion)/)
  ) {
    return "select";
  }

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

// ------------------------------------------------------------
// Detección de TÍTULes y ENCABEZADOS DE SECCIÓN (para omitirlos)
// ------------------------------------------------------------

/**
 * Palabras/frases que indican que la línea es un TÍTULO de documento
 * o un ENCABEZADO DE SECCIÓN (no un campo a diligenciar).
 */
const TITLE_PATTERNS: RegExp[] = [
  // Títulos de documento
  /^(formato\s+(de\s+)?|acta\s+(de\s+)?|informe\s+(de\s+)?|registro\s+(de\s+)?|formulario\s+(de\s+)?|ficha\s+(de\s+)?|control\s+(de\s+)?|planilla\s+(de\s+)?|lista\s+(de\s+)?|encuesta\s+(de\s+)?)/i,
  // Encabezados de sección típicos
  /^(datos\s+(del|de\s+la|de\s+los|de\s+las|generales))/i,
  /^(informaci[oó]n\s+(del|de\s+la|de\s+los|de\s+las|general))/i,
  /^(secci[oó]n\s+)/i,
  /^(datos\s+del\s+(responsable|evento|proyecto|cliente|asistente|participante|proveedor))/i,
  /^(datos\s+de\s+la\s+(empresa|actividad|inspecci[oó]n|visita|capacitaci[oó]n|reuni[oó]n))/i,
  /^(informaci[oó]n\s+(complementaria|adicional|del\s+evento|de\s+la\s+actividad))/i,
  /^(deta(lles|lles\s+del\s+evento))/i,
  // Encabezados de sección de PARTICIPANTES (títulos agrupadores
  // que NO deben convertirse en campos). Estas líneas sí se usan
  // como ETIQUETA del bloque "participants" que les sigue.
  /^(participantes|miembros|invitados|asistentes|firmantes)\b/i,
  /^(lista\s+de\s+(participantes|asistentes|invitados|miembros|firmantes))\b/i,
  /^(relaci[oó]n\s+de\s+(participantes|asistentes|invitados|miembros|firmantes))\b/i,
];

/** ¿La línea parece un título o encabezado de sección por su contenido? */
function looksLikeTitle(line: string): boolean {
  const s = line.trim();
  if (!s) return false;
  // Coincidencia directa con patrones de título
  for (const rx of TITLE_PATTERNS) {
    if (rx.test(s)) return true;
  }
  return false;
}

/** ¿Es una línea de cabecera numérica de tabla? (N°, Nº, N°.) */
function isNumberHeader(line: string): boolean {
  return /^(n\s*°\s*\.?|n\s*º\s*\.?|n[oó]\.?\s*|no\.?\s*)$/i.test(line.trim());
}

/**
 * ¿Es una cabecera típica de tabla de PARTICIPANTES?
 * Estas cabeceras se convertirán en columnas de un campo "participants"
 * en vez de en campos individuales.
 */
const PARTICIPANT_COLUMN_HINTS = [
  "NOMBRES Y APELLIDOS",
  "NOMBRE Y APELLIDO",
  "NOMBRES",
  "APELLIDOS",
  "NOMBRE COMPLETO",
  "NOMBRE",
  "APELLIDO",
  "CEDULA",
  "CÉDULA",
  "DOCUMENTO",
  "IDENTIFICACION",
  "IDENTIFICACIÓN",
  "CARGO",
  "ROL",
  "EMPRESA",
  "DEPENDENCIA",
  "AREA",
  "ÁREA",
  "EMAIL",
  "CORREO",
  "TELEFONO",
  "TELÉFONO",
  "CELULAR",
  "CONTACTO",
  "FIRMA",
  "RUBRICA",
  "RÚBRICA",
  "ASISTENCIA",
  "OBSERVACIONES",
];

/** Devuelve true si la línea es una cabecera típica de tabla de participantes. */
function isParticipantColumnHeader(line: string): boolean {
  const upper = line.trim().toUpperCase();
  if (!upper) return false;
  if (isNumberHeader(line)) return true;
  // Coincidencia exacta o seguida de espacio (no queremos que "NOMBRES DEL RESPONSABLE" caiga aquí)
  return PARTICIPANT_COLUMN_HINTS.some(
    (h) => upper === h || upper.startsWith(h + " ") || upper === h + ":"
  );
}

/** ¿Es una fila de tabla con datos pre-existentes (un número solo, típico de "N°")? */
function isTableNumberRow(line: string): boolean {
  return /^\d{1,4}$/.test(line.trim());
}

/** ¿Es una fila de tabla con datos pre-existentes (N° seguido de texto)? */
function isParticipantDataRow(line: string): boolean {
  const s = line.trim();
  // "1  Juan Pérez  12345678  Operario" — empieza con número y tiene texto
  if (/^\d{1,4}\s+\S/.test(s)) return true;
  // Solo un número (caso en que cada celda quedó en su propia línea)
  if (/^\d{1,4}$/.test(s)) return true;
  return false;
}

/** Palabras reservadas que NO deben convertirse en campos (títulos principales). */
const BLACKLIST_EXACT_TITLES = new Set([
  "FORMATO",
  "FORMATO DE INSPECCION",
  "FORMATO DE INSPECCIÓN",
  "FORMATO DE ASISTENCIA",
  "FORMATO DE ASISTENCIA GENERAL",
  "FORMATO DE CAPACITACION",
  "FORMATO DE CAPACITACIÓN",
  "FORMATO DE REUNION",
  "FORMATO DE REUNIÓN",
  "ACTA DE REUNION",
  "ACTA DE REUNIÓN",
  "ACTA DE ASISTENCIA",
  "ACTA DE CAPACITACION",
  "ACTA DE CAPACITACIÓN",
  "INFORMACION DILIGENCIADA",
  "INFORMACIÓN DILIGENCIADA",
  "INFORMACION GENERAL",
  "INFORMACIÓN GENERAL",
]);

/** ¿La línea es un título principal de documento que debe omitirse siempre? */
function isBlacklistedTitle(line: string): boolean {
  const upper = line.trim().toUpperCase();
  if (!upper) return false;
  if (BLACKLIST_EXACT_TITLES.has(upper)) return true;
  for (const t of BLACKLIST_EXACT_TITLES) {
    if (upper === t || upper.startsWith(t + " ")) return true;
  }
  return false;
}

// ------------------------------------------------------------
// Patrones de coincidencia de campos
// ------------------------------------------------------------

/** ¿La línea parece una opción marcada con underscore? (Capacitación____) */
function matchCheckboxOption(line: string): { label: string } | null {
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
    // Filtrar títulos principales de documento (FORMATO…)
    if (isBlacklistedTitle(s)) return null;
    // Filtrar títulos por patrón ("DATOS DEL…", "INFORMACIÓN DE…", etc.)
    if (looksLikeTitle(s)) return null;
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
// Detección de bloque de participantes
// ------------------------------------------------------------

/**
 * Intenta consumir un bloque de tabla de participantes a partir de `startIdx`.
 * Devuelve { columns, nextIdx } si lo detecta, o null si no.
 *
 * Estructura que detecta:
 *   - Cabeceras separadas por líneas vacías (caso DOCX):
 *       N°
 *       NOMBRE Y APELLIDO
 *       CEDULA
 *       CARGO
 *       FIRMA
 *       1
 *       Anaya ...
 *       70529855
 *       2
 *       ...
 *   - Cabeceras en una sola línea separadas por 2+ espacios o "|":
 *       N°  NOMBRE  CÉDULA  CARGO  FIRMA
 *       1   Juan    123     Op     ___
 *       2   María   456     Op     ___
 *
 * Criterios de parada de la fase de datos:
 *   - Una etiqueta con ":"
 *   - Una opción con underscore ("Palabra____")
 *   - Una línea que parece un encabezado NO listado como columna
 *   - Una línea muy larga (>80 chars, párrafo)
 */
function tryParseParticipantBlock(
  lines: string[],
  startIdx: number
): { columns: string[]; nextIdx: number } | null {
  const collected: string[] = [];

  // ---- Fase 1: recolectar cabeceras ----
  // Avanzamos saltando líneas vacías. Cualquier línea que sea cabecera
  // de participante se agrega. Si vemos una línea que NO es cabecera,
  // terminamos la fase 1.
  let i = startIdx;
  let firstNonHeaderIdx = -1;

  // Caso especial: varias cabeceras en la misma línea (separadas por 2+ espacios o "|")
  const firstLine = lines[startIdx].trim();
  const sameLineParts = firstLine
    .split(/\s{2,}|\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sameLineParts.length >= 2 && sameLineParts.every(isParticipantColumnHeader)) {
    for (const p of sameLineParts) {
      const clean = p.replace(/[:]+$/, "").trim();
      if (clean && !collected.includes(clean)) collected.push(clean);
    }
    i = startIdx + 1;
  } else {
    // Cabeceras en líneas separadas (posiblemente con líneas vacías entre ellas)
    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        i++;
        continue;
      }
      if (isParticipantColumnHeader(trimmed)) {
        const clean = trimmed.replace(/[:]+$/, "").trim();
        if (clean && !collected.includes(clean)) collected.push(clean);
        i++;
      } else {
        firstNonHeaderIdx = i;
        break;
      }
    }
  }

  if (collected.length < 2) return null;

  // ---- Fase 2: consumir filas de datos ----
  // Saltamos líneas vacías. Cualquier línea que no sea una señal de parada
  // se considera dato y se consume.
  if (firstNonHeaderIdx === -1) {
    // Consumimos todo hasta el final sin encontrar más cabeceras.
    // Probablemente era un bloque de sólo cabeceras (raro). Lo aceptamos
    // sólo si vimos al menos una fila de datos después.
    // Como no hay datos, mejor rechazar.
    // Pero si el documento termina justo después de las cabeceras, sí lo
    // aceptamos (tabla vacía para que el usuario la diligencie).
    return { columns: collected, nextIdx: i };
  }

  i = firstNonHeaderIdx;
  let sawData = false;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }
    // Señales de parada:
    if (matchLabelColon(trimmed)) break;
    if (matchCheckboxOption(trimmed)) break;
    if (trimmed.length > 80) break;
    if (looksLikeTitle(trimmed)) break;
    if (isBlacklistedTitle(trimmed)) break;
    // ALL CAPS que NO es cabecera de participante → probablemente
    // una nueva sección (ej: "OBSERVACIONES", "ANEXOS").
    // OJO: NO romper con Title Case, que son típicamente nombres de personas.
    // OJO: Tampoco romper con números solos ("1", "70529855") que son datos.
    const hasUpper = /[A-ZÁÉÍÓÚÑ]/.test(trimmed);
    const hasLower = /[a-záéíóúñ]/.test(trimmed);
    if (hasUpper && !hasLower && !isParticipantColumnHeader(trimmed)) {
      break;
    }
    // Si no es señal de parada, lo consumimos como dato
    sawData = true;
    i++;
  }

  // Si no vimos ningún dato después de las cabeceras, probablemente no era
  // una tabla de participantes real. Aun así lo aceptamos: el usuario
  // puede querer una tabla vacía para diligenciar.
  void sawData;

  return { columns: collected, nextIdx: i };
}

// ------------------------------------------------------------
// ¿La siguiente línea no vacía parece indicar que `headerLine` es
// un título de sección (no un campo)?
// ------------------------------------------------------------

/**
 * Determina si una línea que coincide con matchHeaderLine() es en realidad
 * un ENCABEZADO DE SECCIÓN (debe omitirse) y no un campo.
 *
 * Criterio: si la siguiente línea no vacía también parece:
 *   - una etiqueta con ":" (campo de formulario con valor a un lado), o
 *   - una opción con underscore (Capacitación____),
 * entonces la línea actual es un TÍTULO AGRUPADOR, no un campo.
 *
 * Si la siguiente es OTRO encabezado sin colon, NO es un divisor:
 * son dos campos consecutivos (caso típico: TEMA A TRATAR / TEMATICA / LUGAR).
 */
function isSectionDivider(lines: string[], idx: number): boolean {
  for (let j = idx + 1; j < lines.length; j++) {
    const next = lines[j].trim();
    if (!next) continue;
    if (matchLabelColon(next)) return true;
    if (matchCheckboxOption(next)) return true;
    // Cualquier otra cosa (otro header, párrafo, dato, etc.) → NO es divisor
    return false;
  }
  return false;
}

// ============================================================
// Detección de REJILLA DE ETIQUETAS REPETIDAS
// (varios participantes listados como "Firma: Firma: / Nombre:
//  Nombre: / Cargo: Cargo:" repetido N veces en columnas)
// ============================================================

/**
 * Palabras base que identifican etiquetas típicas de un participante.
 * Se usan para detectar rejillas donde la misma etiqueta se repite
 * varias veces (una por cada participante) en la misma línea.
 */
const PARTICIPANT_LABEL_BASES = [
  "firma",
  "firmante",
  "rubrica",
  "nombre",
  "apellido",
  "cargo",
  "rol",
  "funcion",
  "cedula",
  "documento",
  "identificacio",
  "email",
  "correo",
  "telefono",
  "celular",
  "contacto",
  "empresa",
  "dependencia",
  "area",
  "sede",
  "asistencia",
  "observacione",
  "nota",
];

/** Normaliza una etiqueta para comparación (lowercase, sin acentos). */
function normalizeLabel(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/** ¿La etiqueta parece referirse a un dato de participante? */
function isParticipantLabel(label: string): boolean {
  const n = normalizeLabel(label);
  if (!n) return false;
  return PARTICIPANT_LABEL_BASES.some((base) => n.startsWith(base));
}

/**
 * Extrae todas las "etiqueta:" que aparezcan al inicio de una palabra
 * en la línea. Devuelve un array de etiquetas (sin el ":"), en orden
 * de aparición.
 *
 * Ejemplos:
 *   "Firma: Firma:"                                → ["Firma", "Firma"]
 *   "Cargo en el comité: Cargo en el comité:"      → ["Cargo en el comité", "Cargo en el comité"]
 *   "Nombre: Juan Pérez"                           → ["Nombre"]
 *   "Hola mundo"                                   → []
 */
function extractLabelColonTokens(line: string): string[] {
  const tokens: string[] = [];
  const rx = /\b([A-Za-zÁÉÍÓÚÑáéíóúñ][A-Za-zÁÉÍÓÚÑáéíóúñ\s]{1,40}?):/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(line)) !== null) {
    const label = m[1].trim();
    if (label.length >= 2 && label.length <= 50) {
      tokens.push(label);
    }
  }
  return tokens;
}

/**
 * Patrones que identifican títulos de sección relacionados con
 * participantes (PARTICIPANTES, MIEMBROS, INVITADOS, ASISTENTES,
 * FIRMANTES, LISTA DE…, RELACIÓN DE…). Se usan para detectar el
 * título que sirve como etiqueta del bloque "participants" que le
 * sigue.
 */
const PARTICIPANT_SECTION_TITLE_PATTERNS: RegExp[] = [
  /^(participantes|miembros|invitados|asistentes|firmantes)\b/i,
  /^(lista\s+de\s+(participantes|asistentes|invitados|miembros|firmantes))\b/i,
  /^(relaci[oó]n\s+de\s+(participantes|asistentes|invitados|miembros|firmantes))\b/i,
];

/** ¿La línea es un título de sección de participantes? */
function isParticipantSectionTitle(line: string): boolean {
  const s = line.trim();
  if (!s) return false;
  return PARTICIPANT_SECTION_TITLE_PATTERNS.some((rx) => rx.test(s));
}

/**
 * Busca hacia atrás el título de sección de participantes más cercano
 * que preceda a la posición `endIdx`. Devuelve el texto del título o
 * null si no encuentra ninguno en las últimas ~10 líneas no vacías.
 *
 * Se detiene (devolviendo null) si encuentra primero una etiqueta de
 * campo (con colon) u opción con underscore, porque eso significa que
 * el título no era inmediatamente precedente.
 */
function findPrecedingParticipantSectionTitle(
  lines: string[],
  endIdx: number
): string | null {
  let nonEmptySeen = 0;
  for (let j = endIdx - 1; j >= 0; j--) {
    const t = lines[j].trim();
    if (!t) continue;
    nonEmptySeen++;
    if (nonEmptySeen > 10) return null;
    // Si vemos una etiqueta de campo u opción, no seguimos buscando:
    // el título habría estado después de esta línea.
    if (matchLabelColon(t)) return null;
    if (matchCheckboxOption(t)) return null;
    // Si es un título de sección de participantes, lo usamos.
    if (isParticipantSectionTitle(t)) return t;
  }
  return null;
}

/**
 * Intenta consumir un bloque de participantes que está estructurado
 * como una REJILLA DE ETIQUETAS REPETIDAS (típico de actas de reunión
 * con varios firmantes dispuestos en columnas).
 *
 * Estructura que detecta (tras normalizeText):
 *   "Firma: Firma:"
 *   "Nombre: Nombre:"
 *   "Cargo en el comité: Cargo en el comité:"
 *   ( ... líneas vacías ... )
 *   "Firma: Firma:"
 *   "Nombre: Nombre:"
 *   "Cargo en el comité: Cargo en el comité:"
 *   ( ... )
 *
 * Criterios:
 *   - La primera línea tiene 2+ tokens "etiqueta:".
 *   - Al menos uno de los tokens es una etiqueta de participante.
 *   - Y además: o bien hay 2 tokens idénticos (p.ej. "Firma: Firma:"),
 *     o bien todos los tokens son etiquetas de participante.
 *
 * El bloque se extiende consumiendo líneas consecutivas que también
 * tengan tokens de participante. Se detiene al encontrar un título de
 * sección, una etiqueta ajena, o una línea demasiado larga.
 *
 * Devuelve { columns, nextIdx } si detecta la rejilla, o null si no.
 * Las columnas se devuelven con las de FIRMA al final (orden natural
 * para una tabla de participantes: Nombre, Cargo, ..., Firma).
 */
function tryParseLabelGrid(
  lines: string[],
  startIdx: number
): { columns: string[]; nextIdx: number } | null {
  const firstLine = lines[startIdx];
  const firstTokens = extractLabelColonTokens(firstLine);
  if (firstTokens.length < 2) return null;

  const participantTokens = firstTokens.filter(isParticipantLabel);
  if (participantTokens.length === 0) return null;

  // Aceptamos la línea si hay 2+ tokens idénticos (caso "Firma: Firma:")
  // o si TODOS los tokens son etiquetas de participante (caso "Nombre: Apellido:").
  const hasTwoIdentical = firstTokens.some(
    (t, idx) => firstTokens.indexOf(t) !== idx
  );
  const allParticipant = participantTokens.length === firstTokens.length;
  if (!hasTwoIdentical && !allParticipant) return null;

  const columns: string[] = [];
  const seen = new Set<string>();
  const addColumn = (label: string) => {
    const key = normalizeLabel(label);
    if (!seen.has(key)) {
      seen.add(key);
      // Capitalizar primera letra para presentación consistente.
      const cap =
        label.charAt(0).toUpperCase() + label.slice(1);
      columns.push(cap);
    }
  };
  for (const t of firstTokens) addColumn(t);

  let i = startIdx + 1;
  let consecutiveEmpty = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) {
      consecutiveEmpty++;
      // Tras normalizeText lo normal es 0-1 líneas vacías; permitimos
      // hasta 5 por si el documento trae más separación.
      if (consecutiveEmpty > 5) break;
      i++;
      continue;
    }
    consecutiveEmpty = 0;

    // Señales de parada:
    if (isParticipantSectionTitle(t)) break;
    if (looksLikeTitle(t)) break;
    if (isBlacklistedTitle(t)) break;
    if (t.length > 100) break;

    const tokens = extractLabelColonTokens(t);
    // Si no hay tokens, no es parte de la rejilla → parar
    if (tokens.length === 0) break;
    // Si ningún token es etiqueta de participante → parar
    if (!tokens.some(isParticipantLabel)) break;

    for (const tok of tokens) addColumn(tok);
    i++;
  }

  // Reordenar columnas: las de FIRMA/RÚBRICA van al final.
  const sigRx = /firma|rubrica|rúbrica|signature/i;
  const reordered = [
    ...columns.filter((c) => !sigRx.test(c)),
    ...columns.filter((c) => sigRx.test(c)),
  ];

  return { columns: reordered, nextIdx: i };
}

// ------------------------------------------------------------
// API pública
// ------------------------------------------------------------

export async function parseTemplateFields(file: File): Promise<ParseResult> {
  const { text, source, warnings, positions } = await extractTextFromFile(file);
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
    options?: string[],
    columns?: string[]
  ): boolean => {
    const label = cleanLabel(labelRaw);
    if (label.length < 2 || label.length > 80) return false;
    if (/^\d+$/.test(label)) return false;
    const key = dedupeKey(label);
    if (seenLabels.has(key)) return false;

    // Buscar la posición de la etiqueta en el PDF original.
    // Probamos varias claves porque el "labelRaw" puede no coincidir
    // exactamente con la línea del PDF (p.ej. "Nombre:" vs "Nombre").
    let position: TemplateField["position"] | undefined;
    if (positions && Object.keys(positions).length > 0) {
      const candidates = [
        labelRaw.trim(),
        labelRaw.trim().replace(/[:]+$/, "").trim(),
        label + ":",
        label,
      ];
      for (const c of candidates) {
        if (c && positions[c]) {
          position = positions[c];
          break;
        }
      }
    }

    fields.push({
      id: crypto.randomUUID(),
      label,
      type: type ?? inferType(label),
      required: inferRequired(labelRaw),
      options,
      columns,
      position,
    });
    seenLabels.add(key);
    return true;
  };

  const lines = normalized.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();

    if (!line) {
      i++;
      continue;
    }

    // 1) ¿Título principal de documento? (FORMATO…, ACTA…)
    if (isBlacklistedTitle(line)) {
      i++;
      continue;
    }

    // 2) ¿Título por patrón? (DATOS DEL…, INFORMACIÓN DE…)
    if (looksLikeTitle(line)) {
      i++;
      continue;
    }

    // 3) ¿Es "Etiqueta: ..." con o sin opciones?
    //    Se verifica ANTES que isParticipantColumnHeader para que las
    //    etiquetas con ":" (como "Observaciones:", "Firma:") se traten
    //    como campos normales y no como columnas de tabla de participantes.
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
      let peekIdx = i + 1;
      while (peekIdx < lines.length && !lines[peekIdx].trim()) peekIdx++;
      const firstPeekOpt =
        peekIdx < lines.length
          ? matchCheckboxOption(lines[peekIdx].trim())
          : null;
      if (firstPeekOpt) {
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

    // 4) ¿Es una REJILLA DE ETIQUETAS DE PARTICIPANTES?
    //    (varios "Firma: Firma: / Nombre: Nombre: / Cargo: Cargo:"
    //    repetidos, típico de actas con varios firmantes dispuestos
    //    en columnas). Se detecta ANTES que matchCheckboxOption y
    //    del bloque tabular porque estas líneas tienen varios ":"
    //    y no encajan en matchLabelColon.
    const labelGrid = tryParseLabelGrid(lines, i);
    if (labelGrid) {
      const sectionTitle = findPrecedingParticipantSectionTitle(lines, i);
      const fieldLabel = sectionTitle ?? "Participantes";
      addField(fieldLabel, "participants", undefined, labelGrid.columns);
      i = labelGrid.nextIdx;
      continue;
    }

    // 6) ¿Es una opción con underscore? (Capacitación____)
    const optMatch = matchCheckboxOption(line);
    if (optMatch) {
      const groupStartIdx = i;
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

    // 7) ¿Inicio de bloque de participantes?
    //    Sólo lo intentamos si la línea actual es una cabecera de
    //    participante Y la siguiente línea no vacía también lo es o es
    //    un dato numerado. Si no se forma un bloque, cae a la regla 8
    //    (matchHeaderLine) para ver si es un campo normal.
    if (isParticipantColumnHeader(line)) {
      // Buscar la siguiente línea no vacía
      let peekIdx = i + 1;
      while (peekIdx < lines.length && !lines[peekIdx].trim()) peekIdx++;
      const nextNonEmpty = peekIdx < lines.length ? lines[peekIdx].trim() : "";

      const sameLineHeaders = line
        .split(/\s{2,}|\s*\|\s*/)
        .map((p) => p.trim())
        .filter((p) => p && isParticipantColumnHeader(p));

      const looksLikeBlock =
        sameLineHeaders.length >= 2 ||
        isParticipantColumnHeader(nextNonEmpty) ||
        isParticipantDataRow(nextNonEmpty);

      if (looksLikeBlock) {
        const block = tryParseParticipantBlock(lines, i);
        if (block) {
          addField("Participantes", "participants", undefined, block.columns);
          i = block.nextIdx;
          continue;
        }
      }
      // Si no es un bloque de participantes, NO la omitimos:
      // cae a la regla 8 (matchHeaderLine).
    }

    // 7b) ¿Es fila de datos numerados suelta? (1, 2, 3...)
    //     (Datos fuera de un bloque de participantes — los omitimos.)
    if (isTableNumberRow(line)) {
      i++;
      continue;
    }

    // 8) ¿Es un encabezado de sección sin colon? (TEMA A TRATAR, LUGAR, ...)
    //    PERO sólo si NO es un divisor de sección (su siguiente línea no vacía
    //    no debe ser otra etiqueta/encabezado).
    const header = matchHeaderLine(line);
    if (header) {
      if (isSectionDivider(lines, i)) {
        // Es un título agrupador → omitir
        i++;
        continue;
      }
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

  // Post-procesamiento específico para plantillas tipo "Acta CCL":
  //   - Tipo de Reunión → select con opciones ["Ordinaria", "Extraordinaria"]
  //     y defaultValue = "Ordinaria".
  //   - Objetivo de la Reunión → tipo "notepad" con defaultValue = texto
  //     pre-rellenado del DOCX (hasta el siguiente encabezado).
  //   - Desarrollo de la Reunión → tipo "notepad" con defaultValue = texto
  //     pre-rellenado del DOCX.
  //   - Tabla de actividades → un único campo "activities-table" con columnas
  //     Actividad (select), Responsable (text), Mes ejecución (month-year),
  //     Estado (select Abierta/Cerrada).
  //   - image-gallery → maxImages = 4.

  // Filtrar campos espurios que el parser detectó como campos individuales
  // pero que en realidad son: cabeceras de sección (no campos), datos de la
  // tabla de actividades, o cabeceras de columnas.
  const SPURIOUS_LABELS: RegExp[] = [
    // Sección de verificación de asistencia (no es campo, es cabecera)
    /^verificacion\s+de\s+asistencia\s+integrantes/i,
    // "Verificación de los asistentes del comité y quórum" es una viñeta
    // del Objetivo de la Reunión, NO un campo a diligenciar.
    /^verificacion\s+de\s+los\s+asistentes\s+del\s+comite/i,
    // Cabeceras de columnas de la tabla de actividades
    /^actividad$/i,
    /^responsable$/i,
    /^estado$/i,
    /^mes\s+de\s+ejecucion/i,
    // Cabeceras de columnas de la tabla de temas
    /^tema$/i,
    /^aspecto\s+para\s+revisar/i,
    /^revisado$/i,
    /^observaciones?$/i,
    // Valores de la tabla de actividades (datos del DOCX, no campos a diligenciar)
    /^abierta$/i,
    /^cerrada$/i,
    /^proxima\s+reunion\s+del\s+ccl/i,
    /^proxima\s+reunion\s+del\s+copasst/i,
    /^proxima\s+reunion/i,
    /^capacitacion\s+al\s+ccl/i,
    /^capacitacion\s+al\s+copasst/i,
    /^capacitacion\s+al\s+vig[ií]a\s+sst/i,
    /^registro\s+de\s+indicadores/i,
    /^proponer\s+acciones\s+preventivas/i,
    /^seguimiento\s+a\s+(proposiciones|la\s+vigencia|los\s+casos)/i,
    /^seguimiento\s+a\s+proposiciones\s+y\s+varios/i,
    // Nombres de meses/años sueltos que vienen como datos de la tabla
    /^(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+\d{4}$/i,
    /^septiembre\s+de\s+\d{4}$/i,
    // Marcas de casilla "X"
    /^x$/i,
    // Soluciones Integrales / CCL (valores de responsable en el DOCX)
    /^ccl\s*[-–]/i,
    /^soluciones\s+integrales/i,
    // "Próxima reunión del CCL" también como valor
    /^ccl\s+soluciones/i,
    // NOTA: "Compromisos próxima reunión" NO se filtra aquí porque lo
    // creamos nosotros como campo activities-table más abajo. El parser
    // general podría detectar el label original del DOCX y duplicarlo;
    // por eso en el bloque isActaCCL filtramos específicamente esa
    // versión "text" antes de añadir la nuestra.
    // Temas y subtemas detectados como campos individuales (los parseamos
    // específicamente en extractTopicsFromText y los ponemos en el
    // campo topics-table).
    /^clima\s+intralaboral/i,
    /^comunicacion\s+y\s+convivencia/i,
    /^acoso\s+laboral/i,
    /^gestion\s+del\s+ccl/i,
    /^evaluacion\s+de\s+la\s+percepcion/i,
    /^analisis\s+de\s+las\s+relaciones/i,
    /^revision\s+de\s+los\s+canales/i,
    /^identificacion\s+de\s+(posibles|oportunidades)/i,
    /^verificacion\s+de\s+practicas/i,
    /^verificacion\s+de\s+la\s+existencia/i,
    /^revision\s+del\s+registro/i,
    /^seguimiento\s+a\s+las\s+acciones/i,
    /^seguimiento\s+al\s+cumplimiento/i,
    /^verificacion\s+de\s+las\s+condiciones/i,
    // COPASST: temas de la tabla de temas detectados como campos individuales
    /^gestion\s+de\s+riesgos/i,
    /^comunicacion\s+preventiva/i,
    /^accidentalidad$/i,
    /^lecciones\s+aprendidas/i,
    /^ausentismo\s+y\s+salud/i,
    /^item$/i,
    // COPASST: textos del Desarrollo que el parser detecta como campos
    /^verificacion\s+del\s+quorum/i,
    // NO filtrar "Lectura, revisión y aprobación" — se crea como notepad
    // /^lectura\s+revision\s+y\s+aprobacion/i,
    /^acto\s+seguido/i,
  ];

  let enriched = limited.filter((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return !SPURIOUS_LABELS.some((rx) => rx.test(lbl));
  });

  // Detectar si el documento es un Acta (CCL, COPASST o VIGÍA SST) por el texto.
  const isActaCCL = /n\s*°\s*acta/i.test(text.slice(0, 2000)) ||
    /comite\s+convivencia/i.test(text.slice(0, 5000)) ||
    /tipo\s+de\s+reunion/i.test(text.slice(0, 2000)) ||
    /\bccl\b/i.test(text.slice(0, 5000)) ||
    /copasst/i.test(text.slice(0, 5000)) ||
    /comite\s+paritario/i.test(text.slice(0, 5000)) ||
    /vig[ií]a\s+sst/i.test(text.slice(0, 5000)) ||
    /vigia\s+de\s+seguridad/i.test(text.slice(0, 5000));
  // Detectar tipo específico (para usar labels correctos)
  const isCopasst = /copasst/i.test(text.slice(0, 5000)) ||
    /comite\s+paritario/i.test(text.slice(0, 5000));
  const isVigia = /vig[ií]a\s+sst/i.test(text.slice(0, 5000)) ||
    /vigia\s+de\s+seguridad/i.test(text.slice(0, 5000));
  // Detectar "Informe de actividades": documento con cabeceras
  // "GENERALIDADES", "DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR)",
  // "CONCLUSIONES Y/O RECOMENDACIÓN GENERALES" y "EVIDENCIAS FOTOGRÁFICAS".
  const isInforme = /informe\s+de\s+actividades/i.test(text.slice(0, 5000)) ||
    (/generalidades/i.test(text.slice(0, 3000)) &&
      /desarrollo\s+de\s+la\s+actividad/i.test(text.slice(0, 5000)) &&
      /conclusiones/i.test(text.slice(0, 5000)));
  // Detectar "Firmas de Reunión": documento con cabeceras
  // "Tipo de reunión", "PARTICIPANTES EN LA REUNIÓN", "Miembros del Comité"
  // e "Invitados a la reunión".
  const firmasName = (file.name || "").toLowerCase();
  const isFirmas = /firmas\s+de\s+reunion/i.test(firmasName) ||
    /firmas/i.test(firmasName) ||
    (/participantes\s+en\s+la\s+reunion/i.test(text.slice(0, 5000)) &&
      /miembros\s+del\s+comite/i.test(text.slice(0, 5000)) &&
      /invitados\s+a\s+la\s+reunion/i.test(text.slice(0, 5000)));
  // Detectar "Socialización infografía": documento con cabeceras
  // "EMPRESA", "TEMA", "Enfoque a intervenir", "MATERIAL DE DIVULGACIÓN",
  // "OBJETIVO DE LA ACTIVIDAD" y tabla con N°/NOMBRE/CEDULA/CARGO/FIRMA.
  const isInfografia = /infografia/i.test(firmasName) ||
    /socializacion\s+infografia/i.test(firmasName) ||
    (/material\s+de\s+divulgacion/i.test(text.slice(0, 5000)) &&
      /objetivo\s+de\s+la\s+ac/i.test(text.slice(0, 5000)) &&
      /enfoque\s+a\s+intervenir/i.test(text.slice(0, 5000)));
  // Detectar "Formato preoperacional EPP y EPCC": documento con cabeceras
  // "PERIODO (FECHA) DE LA SEMANA", "RESPONSABLE DE LA INSPECCIÓN",
  // "SISTEMA DEL VEHÍCULO", "ÍTEM DE REVISIÓN", "HALLAZGO Y SEGUIMIENTO",
  // "ELEMENTOS DE PROTECCIÓN PERSONAL", "ARNÉS DIELÉCTRICO", etc.
  // IMPORTANTE: si el archivo es "INSPECCION PREOPERACIONAL DE VEHICULOS",
  // NO es un preoperacional de EPP/EPCC — se detecta como isVehiculos.
  const isPreoperacional = (/preoperacional/i.test(firmasName) && !/vehiculos/i.test(firmasName)) ||
    /epp\s+y\s+epcc/i.test(firmasName) ||
    (/periodo\s*\(.*\)\s*de\s+la\s+semana/i.test(text.slice(0, 5000)) &&
      /responsable\s+de\s+la\s+inspec/i.test(text.slice(0, 5000)) &&
      /hallazgo\s+y\s+seguimiento/i.test(text.slice(0, 5000))) ||
    (/elementos\s+de\s+proteccion\s+personal/i.test(text.slice(0, 5000)) &&
      /arnes\s+dielectrico/i.test(text.slice(0, 5000)) &&
      /eslinga\s+en\s+y\s+dielectrica/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCION PREOPERACIONAL DE VEHICULOS": documento con
  // cabeceras "PLACA", "MODELO", "MARCA", "TIPO DE VEHICULO",
  // "SISTEMA DEL VEHICULO", "ITEM DE REVISION", "HALLAZGO Y SEGUIMIENTO".
  // IMPORTANTE: la detección de isVehiculos se hace ANTES que isPreoperacional
  // porque el nombre del archivo contiene "preoperacional" pero NO es un
  // preoperacional de EPP/EPCC sino de vehículos.
  const isVehiculos = /vehiculos/i.test(firmasName) ||
    /inspeccion\s+preoperacional\s+de\s+vehiculos/i.test(firmasName) ||
    (/placa/i.test(text.slice(0, 5000)) &&
      /modelo/i.test(text.slice(0, 5000)) &&
      /marca/i.test(text.slice(0, 5000)) &&
      /tipo\s+de\s+vehiculo/i.test(text.slice(0, 5000)) &&
      /sistema\s+del\s+vehiculo/i.test(text.slice(0, 5000)) &&
      /hallazgo\s+y\s+seguimiento/i.test(text.slice(0, 5000)));
  // Detectar "FORMATO INSPECCION - ESCALERA": documento con cabeceras
  // "Área o Zona", "Inspeccionado por", "Tipo de Escalera",
  // "CRITERIOS DE REVISION", "Resultados de la Evaluación".
  const isEscalera = /escalera/i.test(firmasName) ||
    /inspeccion.*escalera/i.test(firmasName) ||
    (/criterios\s+de\s+revision/i.test(text.slice(0, 5000)) &&
      /resultados\s+de\s+la\s+evaluacion/i.test(text.slice(0, 5000)) &&
      /tipo\s+de\s+escalera/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCIONES EN CAMPO": documento con cabeceras
  // "Lugar de la inspección", "SITUACIÓN O CONDICIÓN A INSPECCIONAR",
  // "CUMPLIMIENTO (marcar con una X)", tabla INSPECTORES con NOMBRE/CARGO/FIRMA.
  const isCampo = /inspeccion.*campo/i.test(firmasName) ||
    /campo/i.test(firmasName) ||
    (/situacion\s+o\s+condicion\s+a\s+inspeccionar/i.test(text.slice(0, 5000)) &&
      /lugar\s+de\s+la\s+inspeccion/i.test(text.slice(0, 5000)) &&
      /cumplimiento/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCIÓN EQUIPOS DE ALTURA": documento con cabeceras
  // "Fecha de realización de la inspección", "Lugar de la inspección",
  // "Área de trabajo a inspeccionar", "SITUACIÓN O CONDICIÓN A INSPECCIONAR",
  // "ARNÉS", "ADAPTADOR DE ANCLAJE", "ESLINGA CON ABSORCIÓN", "LÍNEA DE VIDA",
  // "Coordinador Certificado", "Responsable de la Inspección".
  const isAltura = /altura/i.test(firmasName) ||
    /equipos.*altura/i.test(firmasName) ||
    (/inspeccion\s+equipo.*altura/i.test(text.slice(0, 5000)) ||
      (/situacion\s+o\s+condicion\s+a\s+inspeccionar/i.test(text.slice(0, 5000)) &&
        /arnes/i.test(text.slice(0, 5000)) &&
        /eslinga\s+con\s+absorcion/i.test(text.slice(0, 5000)) &&
        /linea\s+de\s+vida/i.test(text.slice(0, 5000))));
  // Detectar "INSPECCIÓN DE HERRAMIENTAS MANUALES": documento con
  // cabeceras "UBICACIÓN O AREA", "RESPONSABLE DE LA INSPECCIÓN",
  // "HERRAMIENTA A REVISAR", "BUENO (B), MALO (M), NO APLICA (NA)",
  // "EN CASO DE PRESENTARSE DAÑOS".
  const isHerramientas = /herramientas/i.test(firmasName) ||
    (/herramienta\s+a\s+revisar/i.test(text.slice(0, 5000)) &&
      /ubicacion\s+o\s+area/i.test(text.slice(0, 5000)) &&
      /bueno.*malo/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCIONES DE SEGURIDAD": documento con cabeceras
  // "Nombre de las personas que realizan la inspección",
  // "INFRAESTRUCTURA DE LA ORGANIZACIÓN", "CONFORME / NO CONFORME / N/A",
  // "Representante del Vigia SST y/o Empresa".
  const isSeguridad = /seguridad/i.test(firmasName) ||
    /inspeccion.*seguridad/i.test(firmasName) ||
    (/infraestructura\s+de\s+la\s+organizacion/i.test(text.slice(0, 5000)) &&
      /conforme.*no\s+conforme/i.test(text.slice(0, 5000)) &&
      /representante\s+del\s+vigia/i.test(text.slice(0, 5000)));
  // Detectar "ENCUESTA DE PELIGRO": documento con cabeceras
  // "ENCUESTA PARA LA IDENTIFICACIÓN DE PELIGROS Y/O RIESGOS",
  // "Nombre colaborador", "Peligros / Riesgo", "Firma del responsable de la encuesta".
  const isPeligro = /peligro/i.test(firmasName) ||
    /encuesta.*peligro/i.test(firmasName) ||
    (/identificacion\s+de\s+peligros/i.test(text.slice(0, 5000)) &&
      /nombre\s+colaborador/i.test(text.slice(0, 5000)) &&
      /firma\s+del\s+responsable\s+de\s+la\s+encuesta/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCIÓN DE EPP": documento con cabeceras
  // "ELEMENTOS A INSPECCIONAR", "NOMBRE DEL TRABAJADOR", "CÉDULA",
  // "PROTECCIÓN CABEZA Y ROSTRO", "SOCIALIZACIÓN", "INSPECTORES".
  const isEpp = /inspeccion.*epp/i.test(firmasName) ||
    /epp/i.test(firmasName) ||
    (/elementos\s+a\s+inspeccionar/i.test(text.slice(0, 5000)) &&
      /nombre\s+del\s+trabajador/i.test(text.slice(0, 5000)) &&
      /proteccion\s+cabeza/i.test(text.slice(0, 5000)));
  // Detectar "INSPECCIÓN DISPOSITIVOS DE EMERGENCIA": documento con
  // "VERIFICACIÓN DE BOTIQUÍN", "UBICACIONES Y SEÑALIZACIONES",
  // "SEÑALIZACIÓN EMERGENCIA", "PUNTO DE ENCUENTRO".
  const isEmergencia = /dispositivos\s+de\s+emergencia/i.test(firmasName) ||
    /dispositiv.*emerg/i.test(firmasName) ||
    (/verificacion\s+de\s+botiquin/i.test(text.slice(0, 5000)) &&
      /señalizacion\s+emergencia/i.test(text.slice(0, 5000)) &&
      /punto\s+de\s+encuentro/i.test(text.slice(0, 5000)));
  // Detectar "Acta de recibido a satisfacción": documento con
  // "socialización", "Funciones, roles y Responsabilidades",
  // "Sistema de Gestión de la Seguridad y Salud en el Trabajo".
  const isActaRecibido = /acta\s+de\s+recibido/i.test(firmasName) ||
    /recibido\s+a\s+satisfaccion/i.test(firmasName) ||
    (/socializacion/i.test(text.slice(0, 5000)) &&
      /funciones.*roles.*responsabilidades/i.test(text.slice(0, 5000)) &&
      /sistema\s+de\s+gestion\s+de\s+la\s+seguridad/i.test(text.slice(0, 5000)));
  // Detectar "Formato de asistencia a formación": documento con
  // "TIPO DE ACTIVIDAD", "TEMA A TRATAR", "TEMATICA", "DIRIGIDO A",
  // "LUGAR", "RESPONSABLE DE ACTIVIDAD", "Hora inicio", "Hora fin",
  // "OBJETIVO DE LA ACTIVIDAD", tabla N°/NOMBRE Y APELLIDO/CEDULA/CARGO/FIRMA
  // y sección SOPORTES con FOTO 1-4.
  const isAsistencia = /asistencia\s+a\s+formacion/i.test(firmasName) ||
    /formato\s+de\s+asistencia/i.test(firmasName) ||
    (/tipo\s+de\s+actividad/i.test(text.slice(0, 5000)) &&
      /tema\s+a\s+tratar/i.test(text.slice(0, 5000)) &&
      /dirigido\s+a/i.test(text.slice(0, 5000)) &&
      /objetivo\s+de\s+la\s+ac/i.test(text.slice(0, 5000)));

  // Detectar si el documento tiene cabeceras de tabla de actividades
  // (Actividad, Responsable, etc.) ANTES de filtrarlas.
  const hasActivityTableHeader = limited.some((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return (
      lbl === "actividad" ||
      lbl === "responsable" ||
      lbl === "estado" ||
      lbl === "mes de ejecucion"
    );
  });

  if ((hasActivityTableHeader || isActaCCL) && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Responsables pre-asignados en el formato original de las actas
    // (Acta CCL 08-2026 / Acta Copasst 08-2026 diligenciadas). La clave es
    // la actividad normalizada (minúsculas, sin acentos, sin puntuación).
    // VIGÍA SST no trae responsables asignados en el formato original.
    const actaResponsables: Record<string, Record<string, string>> = {
      ccl: {
        "proxima reunion del ccl": "CCL / Soluciones Integrales R&S SAS",
        "seguimiento a la vigencia de los integrantes del ccl": "Soluciones Integrales R&S SAS",
        "capacitacion al ccl": "CCL / Soluciones Integrales R&S SAS",
        "seguimiento a los casos de acoso laboral": "CCL / Soluciones Integrales R&S SAS",
        "proponer acciones preventivas": "CCL / Soluciones Integrales R&S SAS",
        "seguimiento a proposiciones y varios": "CCL / Soluciones Integrales R&S SAS",
      },
      copasst: {
        "proxima reunion del copasst": "COPASST / Soluciones Integrales R&S SAS",
        "seguimiento a la vigencia de los integrantes del comite": "COPASST / Soluciones Integrales R&S SAS",
        "capacitacion al copasst": "COPASST / Soluciones Integrales R&S SAS",
        "registro de indicadores 0312 vigencia 2026": "Soluciones Integrales R&S SAS",
      },
      vigia: {},
    };
    const committeeKey = isVigia ? "vigia" : isCopasst ? "copasst" : "ccl";
    const responsableFor = (actividad: string): string => {
      const key = actividad
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return actaResponsables[committeeKey][key] ?? "";
    };

    // Tabla de actividades (compromisos de la reunión actual):
    // 5 filas pre-rellenadas con las actividades estándar.
    // Usamos actividades de CCL o COPASST según el documento.
    const defaultActivities = (isVigia
      ? [
          { actividad: "Próxima reunión del VIGÍA SST", estado: "Abierta" },
          { actividad: "Seguimiento a la vigencia de los integrantes del Comité", estado: "Abierta" },
          { actividad: "Capacitación al VIGÍA SST", estado: "Abierta" },
          { actividad: "Registro de indicadores 0312 – Vigencia 2026", estado: "Abierta" },
          { actividad: "Seguimiento a las acciones preventivas", estado: "Abierta" },
        ]
      : isCopasst
      ? [
          { actividad: "Próxima reunión del COPASST", estado: "Abierta" },
          { actividad: "Seguimiento a la vigencia de los integrantes del Comité", estado: "Abierta" },
          { actividad: "Capacitación al COPASST", estado: "Abierta" },
          { actividad: "Registro de indicadores 0312 – Vigencia 2026", estado: "Abierta" },
          { actividad: "Seguimiento a las acciones preventivas", estado: "Abierta" },
        ]
      : [
          { actividad: "Próxima reunión del CCL", estado: "Abierta" },
          { actividad: "Seguimiento a la vigencia de los integrantes del CCL", estado: "Abierta" },
          { actividad: "Capacitación al CCL", estado: "Abierta" },
          { actividad: "Seguimiento a los casos de acoso laboral", estado: "Abierta" },
          { actividad: "Proponer acciones preventivas", estado: "Abierta" },
        ]
    ).map((a) => ({
      actividad: a.actividad,
      // Responsable por defecto: el asignado en el formato original.
      responsable: responsableFor(a.actividad),
      // El mes de ejecución se prefiere dinámicamente al abrir el
      // formulario (mes actual / mes siguiente según la tabla).
      mesEjecucion: "",
      estado: a.estado,
    }));
    enriched.push({
      id: crypto.randomUUID(),
      label: "Tabla de actividades",
      type: "activities-table" as FieldType,
      required: false,
      defaultValue: JSON.stringify(defaultActivities),
    });

    // Tabla de compromisos próxima reunión (segunda tabla de actividades):
    // pre-rellenada con las mismas actividades para que el usuario las diligencie.
    enriched.push({
      id: crypto.randomUUID(),
      label: "Compromisos próxima reunión",
      type: "activities-table" as FieldType,
      required: false,
      defaultValue: JSON.stringify(defaultActivities),
    });

    // Campo "Próxima Reunión" — fecha mes/año para indicar cuándo será
    // la próxima reunión del CCL (típicamente el mes siguiente).
    enriched.push({
      id: crypto.randomUUID(),
      label: "Próxima Reunión",
      type: "month-year" as FieldType,
      required: false,
    });
  }

  // Detectar tabla de temas (Tema | Aspecto para revisar | Revisado | Observaciones)
  // Si el documento tiene la cabecera "Aspecto para revisar", o si es un
  // Acta CCL, añadimos el campo topics-table.
  const hasTopicsTableHeader = limited.some((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return lbl === "tema" || lbl.startsWith("aspecto para revisar") || lbl === "item";
  });

  if ((hasTopicsTableHeader || isActaCCL) && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Extraer la estructura jerárquica de temas y aspectos del DOCX
    const topics = extractTopicsFromText(text);
    enriched.push({
      id: crypto.randomUUID(),
      label: "Temas a tratar",
      type: "topics-table" as FieldType,
      required: false,
      defaultValue: JSON.stringify(topics),
    });
  }

  // Para Acta CCL: asegurar que existan 3 secciones adicionales:
  //   - Capacitación al CCL → notepad con el texto del DOCX (entre
  //     "Capacitación al Comité de Convivencia Laboral" y "Seguimiento
  //     y gestión del CCL").
  //   - Seguimiento y gestión del CCL → notepad con el texto del DOCX
  //     (entre "Seguimiento y gestión del CCL" y "Tema").
  //   - Proposiciones y varios → textarea vacío para diligenciar.
  // SKIP para Informe de actividades y Firmas de Reunión (no aplica).
  if (isActaCCL && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Filtrar los campos individuales que el parser detectó con estos
    // labels (los vamos a reemplazar por versiones notepad/textarea).
    enriched = enriched.filter((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      // Eliminar la versión "text" detectada por el parser para reemplazarla
      // por una versión "notepad" más abajo.
      if (/^capacitacion\s+al\s+(comite|ccl|copasst|vigia)/i.test(lbl)) return false;
      if (/^seguimiento\s+y\s+gestion\s+del\s+(ccl|copasst|vigia)/i.test(lbl)) return false;
      if (/^seguimiento\s+del\s+(ccl|copasst|vigia)/i.test(lbl)) return false;
      if (/^proposiciones\s+y\s+varios/i.test(lbl)) return false;
      if (/^orden\s+del\s+dia/i.test(lbl)) return false;
      if (/^lectura\s+(revision|del)\s+acta/i.test(lbl)) return false;
      // "Compromisos próxima reunión": solo filtramos si es tipo "text"
      if (f.type === "text" && /^compromisos\s+(proxima|pro[xpima]+a)\s+reunion/i.test(lbl)) return false;
      return true;
    });

    // Capacitación al CCL, COPASST o VIGÍA SST
    const capacitacionLabel = isVigia
      ? "Capacitación al VIGÍA SST"
      : isCopasst
      ? "Capacitación al COPASST"
      : "Capacitación al Comité de Convivencia Laboral – CCL";
    const capacitacionContent = isVigia
      ? extractSectionContent(text, [
          /^capacitacion\s+al\s+vig[ií]a\s+sst/i,
        ], [
          /^seguimiento\s+y\s+gestion\s+del\s+vig[ií]a\s+sst/i,
          /^seguimiento\s+del\s+vig[ií]a\s+sst/i,
          /^tema$/i,
          /^compromisos/i,
        ])
      : isCopasst
      ? extractSectionContent(text, [
          /^capacitacion\s+al\s+copasst/i,
        ], [
          /^seguimiento\s+y\s+gestion\s+del\s+copasst/i,
          /^seguimiento\s+del\s+copasst/i,
          /^tema$/i,
          /^compromisos/i,
        ])
      : extractSectionContent(text, [
          /^capacitacion\s+al\s+comite\s+de\s+convivencia/i,
        ], [
          /^seguimiento\s+y\s+gestion\s+del\s+ccl/i,
          /^seguimiento\s+del\s+ccl/i,
          /^tema$/i,
          /^compromisos/i,
        ]);
    enriched.push({
      id: crypto.randomUUID(),
      label: capacitacionLabel,
      type: "notepad" as FieldType,
      required: false,
      defaultValue: capacitacionContent || "",
    });

    // Seguimiento y gestión del CCL, COPASST o VIGÍA SST
    const seguimientoLabel = isVigia
      ? "Seguimiento y gestión del VIGÍA SST"
      : isCopasst
      ? "Seguimiento y gestión del COPASST"
      : "Seguimiento y gestión del CCL";
    const seguimientoContent = isVigia
      ? extractSectionContent(text, [
          /^seguimiento\s+y\s+gestion\s+del\s+vig[ií]a\s+sst/i,
        ], [
          /^tema$/i,
          /^proposiciones\s+y\s+varios/i,
          /^compromisos/i,
        ])
      : isCopasst
      ? extractSectionContent(text, [
          /^seguimiento\s+y\s+gestion\s+del\s+copasst/i,
        ], [
          /^tema$/i,
          /^proposiciones\s+y\s+varios/i,
          /^compromisos/i,
        ])
      : extractSectionContent(text, [
          /^seguimiento\s+y\s+gestion\s+del\s+ccl/i,
        ], [
          /^tema$/i,
          /^proposiciones\s+y\s+varios/i,
          /^compromisos/i,
        ]);
    enriched.push({
      id: crypto.randomUUID(),
      label: seguimientoLabel,
      type: "notepad" as FieldType,
      required: false,
      defaultValue: seguimientoContent || "",
    });

    // Proposiciones y varios (campo vacío para diligenciar)
    enriched.push({
      id: crypto.randomUUID(),
      label: "Proposiciones y varios",
      type: "textarea" as FieldType,
      required: false,
      placeholder: "Espacio destinado para registrar proposiciones y/o temas varios derivados de la reunión",
    });
  }

  // Asegurar que exista el campo "N° acta" como PRIMER CAMPO del formulario.
  // Si no se detectó (porque el parser general no lo captura bien),
  // lo creamos al inicio.
  // SKIP para Informe de actividades (no aplica) y Firmas de Reunión
  // (se crea en su propio bloque modular más adelante).
  const hasNActa = !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && enriched.some((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return lbl.startsWith("n ") || lbl.startsWith("n°") || lbl.startsWith("num") || lbl === "n acta" || lbl.startsWith("n acta");
  });
  if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && !hasNActa) {
    enriched.unshift({
      id: crypto.randomUUID(),
      label: "N° acta",
      type: "text" as FieldType,
      required: false,
      placeholder: "Número del acta",
    });
  } else if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Si ya existe, lo movemos al inicio
    const nActaIdx = enriched.findIndex((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return lbl.startsWith("n ") || lbl.startsWith("n°") || lbl.startsWith("num") || lbl === "n acta" || lbl.startsWith("n acta");
    });
    if (nActaIdx > 0) {
      const [nActaField] = enriched.splice(nActaIdx, 1);
      enriched.unshift(nActaField);
    }
  }

  // Aplicar transformaciones específicas a los campos restantes
  enriched = enriched.map((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // Tipo de Reunión → select con Ordinaria/Extraordinaria
    if (
      (lbl.includes("tipo") && lbl.includes("reunion")) ||
      lbl === "tipodereunion" ||
      lbl === "tiporeunion"
    ) {
      return {
        ...f,
        type: "select" as FieldType,
        options: ["Ordinaria", "Extraordinaria"],
        defaultValue: "Ordinaria",
      };
    }
    // Estado → select con Abierta/Cerrada (si no está en la tabla de actividades)
    if (lbl === "estado") {
      return {
        ...f,
        type: "select" as FieldType,
        options: ["Abierta", "Cerrada"],
        defaultValue: "Abierta",
      };
    }
    // Mes de ejecución → month-year (si no está en la tabla de actividades)
    if (
      lbl === "mes de ejecucion" ||
      lbl === "mesdeejecucion" ||
      (lbl.startsWith("mes") && lbl.includes("ejecucion"))
    ) {
      return { ...f, type: "month-year" as FieldType };
    }
    // Evidencias fotográficas → image-gallery con maxImages=4
    // (Solo para documentos que NO sean Acta CCL/COPASST — esos usan
    // 4 campos individuales tipo "image" llamados "Foto 1".."Foto 4",
    // añadidos en el bloque isActaCCL más abajo.)
    if (f.type === "image-gallery" && !isActaCCL) {
      return { ...f, maxImages: f.maxImages ?? 4 };
    }
    return f;
  });

  // Para Acta CCL/COPASST: reemplazar el campo image-gallery
  // ("Evidencias fotográficas") por 4 campos individuales tipo "image"
  // llamados "Foto 1", "Foto 2", "Foto 3" y "Foto 4". Cada uno permite
  // tomar una foto o subir una imagen independiente.
  if (isActaCCL && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Filtrar cualquier campo image-gallery o cuyo label sea
    // "Evidencias fotográficas" (lo añade el parser general).
    enriched = enriched.filter((f) => {
      if (f.type === "image-gallery") return false;
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (lbl.startsWith("evidencias") && (lbl.includes("fotogra") || lbl.includes("foto"))) {
        return false;
      }
      return true;
    });
    // Añadir 4 campos image individuales (solo si no existían ya).
    // Si el parser ya detectó 4 campos "Foto N" (porque el DOCX los
    // traía explícitamente), no los duplicamos.
    const fotoLabels = ["Foto 1", "Foto 2", "Foto 3", "Foto 4"];
    for (const fotoLabel of fotoLabels) {
      const normFoto = fotoLabel
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const exists = enriched.some((f) => {
        const lbl = f.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return lbl === normFoto && f.type === "image";
      });
      if (!exists) {
        enriched.push({
          id: crypto.randomUUID(),
          label: fotoLabel,
          type: "image" as FieldType,
          required: false,
        });
      }
    }
  }

  // Para "Objetivo de la Reunión" y "Desarrollo de la Reunión": los
  // convertimos en tipo "notepad" y les asignamos como defaultValue el
  // texto que sigue al encabezado en el DOCX hasta el próximo título.
  // Si no se detectó alguno de los dos encabezados como campo, lo creamos.
  const contentLines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());

  // Helper: ¿ya existe un campo con este label normalizado?
  const hasField = (predicate: (lbl: string) => boolean) =>
    enriched.some((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return predicate(lbl);
    });

  // Asegurar que existe el campo "Objetivo de la Reunión" o
  // "Orden del día" (dependiendo del tipo de acta: CCL usa "Objetivo",
  // COPASST usa "Orden del día").
  // SKIP para Informe de actividades y Firmas de Reunión (no aplica).
  const hasObjetivo = !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && hasField(
    (lbl) => lbl.startsWith("objetivo") && lbl.includes("reunion")
  );
  if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && !hasObjetivo) {
    enriched.push({
      id: crypto.randomUUID(),
      label: "Objetivo de la reunión",
      type: "notepad",
      required: false,
    });
  }
  const hasOrdenDia = !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && hasField(
    (lbl) => lbl.startsWith("orden del dia") || lbl.startsWith("orden del d")
  );
  if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && !hasOrdenDia) {
    enriched.push({
      id: crypto.randomUUID(),
      label: "Orden del día",
      type: "notepad",
      required: false,
    });
  }
  // Asegurar que existe el campo "Desarrollo de la Reunión"
  const hasDesarrollo = !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && hasField(
    (lbl) => lbl.startsWith("desarrollo") && lbl.includes("reunion")
  );
  if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && !hasDesarrollo) {
    enriched.push({
      id: crypto.randomUUID(),
      label: "Desarrollo de la reunión",
      type: "notepad",
      required: false,
    });
  }
  // Asegurar que existe el campo de lectura del acta anterior como notepad.
  // El label depende del tipo de acta:
  //   - COPASST/VIGÍA SST: "Lectura, revisión y aprobación del acta anterior"
  //   - CCL:     "Lectura del acta anterior y verificación de compromisos"
  // El defaultValue depende del tipo de acta:
  //   - COPASST/VIGÍA SST: texto extraído del DOCX entre "Lectura, revisión..." y "Capacitación al"
  //   - CCL:     "Posteriormente, se lleva a cabo la lectura del acta de la reunión
  //              anterior, con el propósito de verificar el cumplimiento y
  //              seguimiento de los compromisos establecidos previamente."
  // SKIP para Informe de actividades y Firmas de Reunión (no aplica).
  const lecturaLabelForType = (isCopasst || isVigia)
    ? "Lectura, revisión y aprobación del acta anterior"
    : "Lectura del acta anterior y verificación de compromisos";
  // Default value para CCL (texto fijo del DOCX)
  const cclLecturaDefault = "Posteriormente, se lleva a cabo la lectura del acta de la reunión anterior, con el propósito de verificar el cumplimiento y seguimiento de los compromisos establecidos previamente.";
  const existingLectura = !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia ? enriched.find((f) => {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return lbl.startsWith("lectura") && lbl.includes("acta anterior");
  }) : undefined;
  if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia && existingLectura) {
    existingLectura.type = "notepad";
    existingLectura.label = lecturaLabelForType;
    if (!existingLectura.defaultValue) {
      if (isCopasst || isVigia) {
        const lecturaContent = extractSectionContent(text, [
          /^lectura\s+revision\s+y\s+aprobacion/i,
          /^lectura\s+del\s+acta\s+anterior/i,
        ], [
          /^capacitacion\s+al\s+(copasst|comite|ccl|vig[ií]a)/i,
          /^tema$/i,
          /^compromisos/i,
        ]);
        existingLectura.defaultValue = lecturaContent || "";
      } else {
        existingLectura.defaultValue = cclLecturaDefault;
      }
    }
  } else if (!isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    let lecturaContent = "";
    if (isCopasst || isVigia) {
      lecturaContent = extractSectionContent(text, [
        /^lectura\s+revision\s+y\s+aprobacion/i,
        /^lectura\s+del\s+acta\s+anterior/i,
      ], [
        /^capacitacion\s+al\s+(copasst|comite|ccl|vig[ií]a)/i,
        /^tema$/i,
        /^compromisos/i,
      ]);
    } else {
      lecturaContent = cclLecturaDefault;
    }
    enriched.push({
      id: crypto.randomUUID(),
      label: lecturaLabelForType,
      type: "notepad" as FieldType,
      required: false,
      defaultValue: lecturaContent,
    });
  }

  for (const f of enriched) {
    const lbl = f.label
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // Detectar "OBJETIVO DE LA REUNIÓN" / "Objetivo de la reunión"
    if (
      (lbl.startsWith("objetivo") && lbl.includes("reunion")) ||
      lbl === "objetivodelareunion"
    ) {
      // Para Objetivo: el contenido debe incluir SOLO las 5 viñetas,
      // deteniéndose en "DESARROLLO DE LA REUNIÓN" (siguiente sección).
      const objetivoStopPatterns: RegExp[] = [
        /^objetivo\s+de\s+la\s+reunion/i,
        /^desarrollo\s+de\s+la\s+reunion/i,
        /^evidencias\s+fotograf/i,
        /^proposiciones\s+y\s+varios/i,
        /^compromisos\s+proxima\s+reunion/i,
        /^tema$/i,
      ];
      const content = extractContentUntilNextHeader(contentLines, f.label, objetivoStopPatterns);
      if (content) {
        f.type = "notepad";
        f.defaultValue = content;
      }
    }
    // Detectar "ORDEN DEL DIA" / "Orden del día"
    if (
      lbl.startsWith("orden del dia") ||
      lbl.startsWith("orden del d") ||
      lbl === "ordendeldiadelareunion"
    ) {
      const ordenStopPatterns: RegExp[] = [
        /^orden\s+del\s+dia/i,
        /^desarrollo\s+de\s+la\s+reunion/i,
        /^evidencias\s+fotograf/i,
        /^proposiciones\s+y\s+varios/i,
        /^compromisos\s+proxima\s+reunion/i,
        /^tema$/i,
      ];
      const content = extractContentUntilNextHeader(contentLines, f.label, ordenStopPatterns);
      if (content) {
        f.type = "notepad";
        f.defaultValue = content;
      }
    }
    // Detectar "DESARROLLO DE LA REUNIÓN" / "Desarrollo de la reunión"
    if (
      (lbl.startsWith("desarrollo") && lbl.includes("reunion")) ||
      lbl === "desarrollodelareunion"
    ) {
      // Para Desarrollo: el contenido debe incluir TODO el texto hasta
      // la cabecera "Actividad" (que inicia la tabla de compromisos),
      // INCLUYENDO el segundo tema "Lectura del acta anterior y verificación
      // de compromisos" con su párrafo "Posteriormente...". Después de
      // "Actividad" vienen los datos de la tabla que NO queremos incluir.
      const desarrolloStopPatterns: RegExp[] = [
        /^objetivo\s+de\s+la\s+reunion/i,
        /^desarrollo\s+de\s+la\s+reunion/i,
        /^actividad$/i,
        /^capacitacion\s+al\s+comite\s+de\s+convivencia/i,
        /^capacitacion\s+al\s+ccl/i,
        /^seguimiento\s+y\s+gestion\s+del\s+ccl/i,
        /^evidencias\s+fotograf/i,
        /^proposiciones\s+y\s+varios/i,
        /^compromisos\s+proxima\s+reunion/i,
      ];
      const content = extractContentUntilNextHeader(contentLines, f.label, desarrolloStopPatterns);
      if (content) {
        f.type = "notepad";
        f.defaultValue = content;
      }
    }
  }

  // Filtrar notepads sin contenido (excepto los que no tienen defaultValue
  // porque el usuario los diligencia manualmente, como "Proposiciones y varios"
  // que es textarea, no notepad).
  // Los notepads sin defaultValue se eliminan porque no tienen texto que mostrar.
  // PERO conservamos "Desarrollo de la reunión" y "Lectura, revisión..." incluso
  // si no tienen defaultValue, porque pueden tener contenido del DOCX extraído
  // después en el loop de extracción.
  enriched = enriched.filter((f) => {
    if (f.type !== "notepad") return true;
    // Conservar si tiene defaultValue
    if (f.defaultValue) return true;
    // Conservar si es "Desarrollo de la reunión" o "Lectura, revisión..."
    const lbl = f.label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (lbl.startsWith("desarrollo") && lbl.includes("reunion")) return true;
    if (lbl.startsWith("lectura") && lbl.includes("acta anterior")) return true;
    // Eliminar otros notepads sin contenido
    return false;
  });

  // Reordenar los campos para que aparezcan en el orden esperado para
  // un Acta CCL. Si el documento NO es Acta CCL, se mantiene el orden
  // original.
  if (isActaCCL && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    // Función auxiliar para normalizar labels
    const norm = (s: string) =>
      s
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Orden deseado (cada función devuelve true si el campo debe ir en
    // esa posición). El orden de los elementos en este array determina
    // el orden final de los campos.
    const ORDER_MATCHERS: Array<(f: TemplateField) => boolean> = [
      // 1. N° acta
      (f) => {
        const l = norm(f.label);
        return l.startsWith("n ") || l.startsWith("n°") || l === "n acta" || l.startsWith("n acta");
      },
      // 2. Tipo de Reunión
      (f) => {
        const l = norm(f.label);
        return (l.includes("tipo") && l.includes("reunion")) || l === "tipodereunion";
      },
      // 3. Fecha
      (f) => norm(f.label) === "fecha",
      // 4. Hora inicio
      (f) => {
        const l = norm(f.label);
        return l === "hora inicio" || l === "hora de inicio" || l.startsWith("hora inicio");
      },
      // 5. Hora fin
      (f) => {
        const l = norm(f.label);
        return l === "hora fin" || l === "hora de fin" || l.startsWith("hora fin");
      },
      // 6. Lugar
      (f) => norm(f.label) === "lugar",
      // 7. Participantes
      (f) => f.type === "participants",
      // 8. ORDEN DEL DIA (COPASST) u OBJETIVO DE LA REUNIÓN (CCL)
      (f) => {
        const l = norm(f.label);
        return l.startsWith("orden del dia") || l.startsWith("orden del d");
      },
      (f) => {
        const l = norm(f.label);
        return l.startsWith("objetivo") && l.includes("reunion");
      },
      // 9. Desarrollo de la reunión
      (f) => {
        const l = norm(f.label);
        return l.startsWith("desarrollo") && l.includes("reunion");
      },
      // 9b. Lectura del acta anterior (notepad) — CCL o COPASST
      (f) => {
        const l = norm(f.label);
        return l.startsWith("lectura") && l.includes("acta anterior");
      },
      // 10. Tabla de actividades (primera)
      (f) => f.type === "activities-table" && norm(f.label) === "tabla de actividades",
      // 11. Capacitación (CCL o COPASST)
      (f) => {
        const l = norm(f.label);
        return l.startsWith("capacitacion al comite") || l.startsWith("capacitacion al ccl") || l.startsWith("capacitacion al copasst") || l.startsWith("capacitacion al vigia");
      },
      // 12. Seguimiento y gestión (CCL o COPASST)
      (f) => {
        const l = norm(f.label);
        return l.startsWith("seguimiento y gestion") || l.startsWith("seguimiento del ccl") || l.startsWith("seguimiento del copasst") || l.startsWith("seguimiento y gestion del copasst") || l.startsWith("seguimiento y gestion del vigia") || l.startsWith("seguimiento del vigia");
      },
      // 13. Temas a tratar
      (f) => f.type === "topics-table",
      // 14. Proposiciones y varios
      (f) => {
        const l = norm(f.label);
        return l.startsWith("proposiciones y varios");
      },
      // 15. Compromisos próxima reunión (segunda tabla de actividades)
      (f) => f.type === "activities-table" && norm(f.label).startsWith("compromisos"),
      // 16. Próxima Reunión
      (f) => {
        const l = norm(f.label);
        return l === "proxima reunion";
      },
      // 17. EVIDENCIAS FOTOGRÁFICAS → ahora son 4 campos "Foto 1".."Foto 4"
      //     (tipo image individual). Los ordenamos en orden numérico.
      (f) => {
        if (f.type !== "image") return false;
        const l = norm(f.label);
        // Acepta "foto 1", "foto 2", "foto 3", "foto 4"
        return /^foto\s+[1-4]$/.test(l);
      },
      // 18. Cualquier campo "Evidencias fotográficas" remanente (image-gallery)
      //     o cualquier otra imagen suelta que no sea "Foto N".
      (f) => {
        if (f.type === "image-gallery") return true;
        const l = norm(f.label);
        return (
          f.type === "image" &&
          !/^foto\s+[1-4]$/.test(l) &&
          (l.startsWith("evidencias") || l.includes("fotogra") || l.includes("foto"))
        );
      },
    ];

    const reordered: TemplateField[] = [];
    const used = new Set<string>();
    for (const matcher of ORDER_MATCHERS) {
      for (const f of enriched) {
        if (used.has(f.id)) continue;
        if (matcher(f)) {
          reordered.push(f);
          used.add(f.id);
        }
      }
    }
    // Añadir al final cualquier campo que no haya sido clasificado (para
    // no perder información si el parser detectó algo inesperado).
    for (const f of enriched) {
      if (!used.has(f.id)) {
        reordered.push(f);
        used.add(f.id);
      }
    }
    enriched = reordered;
  }

  // Forzar las columnas de la tabla de participantes para Actas (CCL/COPASST).
  // Esto se hace al final para asegurar que se aplique incluso después del
  // reordenamiento. Las columnas deben ser: Nombres y Apellidos, Cargo,
  // Asistió (Sí/No), Firma. La columna "Asistió" se diligencia con una
  // lista desplegable SI/NO.
  if (isActaCCL && !isInforme && !isFirmas && !isInfografia && !isPreoperacional && !isVehiculos && !isEscalera && !isCampo && !isAltura && !isHerramientas && !isSeguridad && !isPeligro && !isEpp && !isEmergencia && !isActaRecibido && !isAsistencia) {
    enriched = enriched.map((f) => {
      if (f.type === "participants") {
        return {
          ...f,
          columns: ["Nombres y Apellidos", "Cargo", "Asistió", "Firma"],
          participantColumnSelects: {
            ...(f.participantColumnSelects ?? {}),
            "Asistió": ["SI", "NO"],
          },
        };
      }
      return f;
    });
  }

  // ============================================================
  // BLOQUE INFORME DE ACTIVIDADES
  // ============================================================
  // Si el documento es un "Informe de actividades", construimos la
  // estructura modular de 4 secciones:
  //   1. GENERALIDADES (datos generales)
  //   2. DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR) — notepad
  //   3. CONCLUSIONES Y/O RECOMENDACIÓN GENERALES — notepad
  //   4. EVIDENCIAS FOTOGRÁFICAS — 4 campos image individuales
  if (isInforme) {
    // Filtrar cualquier campo image-gallery o cuyo label sea
    // "Evidencias fotográficas" (lo añade el parser general).
    enriched = enriched.filter((f) => {
      if (f.type === "image-gallery") return false;
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (lbl.startsWith("evidencias") && (lbl.includes("fotogra") || lbl.includes("foto"))) {
        return false;
      }
      // Filtrar campos espurios de Acta que el parser general podría
      // haber detectado: "N° acta", "Tipo de Reunión", "Lugar",
      // "Hora inicio", "Hora fin", "Desarrollo de la reunión",
      // "Lectura del acta anterior...", "Objetivo de la reunión",
      // "Orden del día".
      if (lbl.startsWith("n ") || lbl.startsWith("n°") || lbl === "n acta" || lbl.startsWith("n acta")) return false;
      if (lbl.includes("tipo") && lbl.includes("reunion")) return false;
      if (lbl === "lugar" || lbl.startsWith("lugar")) return false;
      if (lbl.startsWith("hora inicio") || lbl.startsWith("hora fin")) return false;
      if (lbl.startsWith("desarrollo") && lbl.includes("reunion")) return false;
      if (lbl.startsWith("lectura") && lbl.includes("acta anterior")) return false;
      if (lbl.startsWith("objetivo") && lbl.includes("reunion")) return false;
      if (lbl.startsWith("orden del dia") || lbl.startsWith("orden del d")) return false;
      return true;
    });

    // Convertir "Tipo de Actividad" en select con las opciones del DOCX
    // (Reunión, Capacitación, Charla de Seguridad, Inducción, Reinducción,
    // Ludo aprendizaje, Otra).
    enriched = enriched.map((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (lbl === "tipo de actividad" || lbl.startsWith("tipo de actividad")) {
        return {
          ...f,
          type: "select" as FieldType,
          options: [
            "Reunión",
            "Capacitación",
            "Charla de seguridad",
            "Inducción",
            "Reinducción",
            "Ludo aprendizaje",
            "Otra",
          ],
          defaultValue: f.defaultValue || "Capacitación",
        };
      }
      // Empresa → tipo company (si existe el catálogo)
      if (lbl === "empresa") {
        return { ...f, type: "company" as FieldType };
      }
      // Fecha → tipo date
      if (lbl === "fecha" || lbl.startsWith("fecha")) {
        return { ...f, type: "date" as FieldType };
      }
      // Responsable → text (queda igual)
      return f;
    });

    // Asegurar la existencia de los campos de generalidades. El DOCX
    // trae: Empresa, Sede, Fecha, Tipo de Actividad, Tema, Objetivo,
    // Enfoque a intervenir, Responsable, Firma, Dirigida a, Temática.
    // Si alguno falta, lo creamos (al final se reordenará al inicio).
    // "Nombre del informe" es un campo adicional que el usuario diligencia
    // para nombrar el PDF al guardarlo en Drive.
    const informeGeneralLabels: Array<{ label: string; type: FieldType; options?: string[]; defaultValue?: string }> = [
      { label: "Nombre del informe", type: "text" },
      { label: "Empresa", type: "company" },
      { label: "Sede", type: "text" },
      { label: "Fecha", type: "date" },
      { label: "Tipo de Actividad", type: "select", options: [
        "Reunión", "Capacitación", "Charla de seguridad",
        "Inducción", "Reinducción", "Ludo aprendizaje", "Otra",
      ], defaultValue: "Capacitación" },
      { label: "Tema", type: "text" },
      { label: "Objetivo", type: "textarea" },
      { label: "Enfoque a intervenir", type: "text" },
      { label: "Responsable", type: "text" },
      { label: "Firma", type: "signature" },
      { label: "Dirigida a", type: "text" },
      { label: "Temática", type: "text" },
    ];
    for (const spec of informeGeneralLabels) {
      const exists = enriched.some((f) => {
        const lbl = f.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        const specNorm = spec.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return lbl === specNorm;
      });
      if (!exists) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          options: spec.options,
          defaultValue: spec.defaultValue,
        });
      }
    }

    // Crear campo notepad "Desarrollo de la actividad (Temas a tratar)"
    // con el texto del DOCX entre "DESARROLLO DE LA ACTIVIDAD" y
    // "CONCLUSIONES Y/O RECOMENDACIÓN".
    const desarrolloLabel = "Desarrollo de la actividad (Temas a tratar)";
    const existingDesarrollo = enriched.find((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return lbl.startsWith("desarrollo de la actividad") ||
        lbl === "desarrollo de la actividad temas a tratar";
    });
    const desarrolloContent = extractContentUntilNextHeader(
      contentLines,
      "DESARROLLO DE LA ACTIVIDAD",
      [
        /^conclusiones/i,
        /^evidencias\s+fotograf/i,
      ]
    );
    if (existingDesarrollo) {
      existingDesarrollo.type = "notepad";
      existingDesarrollo.label = desarrolloLabel;
      if (!existingDesarrollo.defaultValue) {
        existingDesarrollo.defaultValue = desarrolloContent;
      }
    } else {
      enriched.push({
        id: crypto.randomUUID(),
        label: desarrolloLabel,
        type: "notepad" as FieldType,
        required: false,
        defaultValue: desarrolloContent,
      });
    }

    // Crear campo notepad "Conclusiones y/o recomendación generales"
    // con el texto del DOCX entre "CONCLUSIONES" y "EVIDENCIAS".
    const conclusionesLabel = "Conclusiones y/o recomendación generales";
    const existingConclusiones = enriched.find((f) => {
      const lbl = f.label
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      return lbl.startsWith("conclusiones") && (lbl.includes("recomendacion") || lbl.includes("generales"));
    });
    const conclusionesContent = extractContentUntilNextHeader(
      contentLines,
      "CONCLUSIONES Y/O RECOMENDACIÓN",
      [
        /^evidencias\s+fotograf/i,
      ]
    );
    if (existingConclusiones) {
      existingConclusiones.type = "notepad";
      existingConclusiones.label = conclusionesLabel;
      if (!existingConclusiones.defaultValue) {
        existingConclusiones.defaultValue = conclusionesContent;
      }
    } else {
      enriched.push({
        id: crypto.randomUUID(),
        label: conclusionesLabel,
        type: "notepad" as FieldType,
        required: false,
        defaultValue: conclusionesContent,
      });
    }

    // Crear 4 campos image individuales (Foto 1..Foto 4).
    const fotoLabels = ["Foto 1", "Foto 2", "Foto 3", "Foto 4"];
    for (const fotoLabel of fotoLabels) {
      const normFoto = fotoLabel
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const exists = enriched.some((f) => {
        const lbl = f.label
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        return lbl === normFoto && f.type === "image";
      });
      if (!exists) {
        enriched.push({
          id: crypto.randomUUID(),
          label: fotoLabel,
          type: "image" as FieldType,
          required: false,
        });
      }
    }

    // Reordenar los campos según el orden modular del Informe:
    //   1. Generalidades (Empresa, Sede, Fecha, Tipo Actividad, Tema,
    //      Objetivo, Enfoque, Responsable, Firma, Dirigida a, Temática)
    //   2. Desarrollo de la actividad (notepad)
    //   3. Conclusiones y/o recomendación (notepad)
    //   4. Foto 1..Foto 4
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const informeOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "nombre del informe",
      (f) => normLbl(f.label) === "empresa",
      (f) => normLbl(f.label) === "sede",
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label).startsWith("tipo de actividad"),
      (f) => normLbl(f.label) === "tema",
      (f) => normLbl(f.label) === "objetivo",
      (f) => normLbl(f.label).startsWith("enfoque"),
      (f) => normLbl(f.label) === "responsable",
      (f) => normLbl(f.label) === "firma",
      (f) => normLbl(f.label).startsWith("dirigida"),
      (f) => normLbl(f.label) === "tematica",
      (f) => normLbl(f.label).startsWith("desarrollo de la actividad"),
      (f) => normLbl(f.label).startsWith("conclusiones"),
      (f) => f.type === "image" && /^foto\s+1$/.test(normLbl(f.label)),
      (f) => f.type === "image" && /^foto\s+2$/.test(normLbl(f.label)),
      (f) => f.type === "image" && /^foto\s+3$/.test(normLbl(f.label)),
      (f) => f.type === "image" && /^foto\s+4$/.test(normLbl(f.label)),
    ];
    const informeReordered: TemplateField[] = [];
    const informeUsed = new Set<string>();
    for (const matcher of informeOrderMatchers) {
      for (const f of enriched) {
        if (informeUsed.has(f.id)) continue;
        if (matcher(f)) {
          informeReordered.push(f);
          informeUsed.add(f.id);
        }
      }
    }
    // Añadir al final cualquier campo no clasificado.
    for (const f of enriched) {
      if (!informeUsed.has(f.id)) {
        informeReordered.push(f);
        informeUsed.add(f.id);
      }
    }
    enriched = informeReordered;
  }

  // ============================================================
  // BLOQUE FIRMAS DE REUNIÓN
  // ============================================================
  // Si el documento es "Firmas de Reunión", construimos la estructura
  // modular con 2 secciones:
  //   1. Datos generales (Tipo de reunión, Fecha, Hora inicio, N° acta,
  //      Sede, Hora fin)
  //   2. PARTICIPANTES EN LA REUNIÓN con 2 listados:
  //      - "Miembros del Comité" (participants)
  //      - "Invitados a la reunión" (participants)
  if (isFirmas) {
    // Asegurar la existencia de los 6 campos de datos generales. El
    // parser general normalmente los detecta del DOCX; si falta alguno,
    // lo creamos aquí (al final se reordenan).
    const firmasGeneralLabels: Array<{ label: string; type: FieldType; options?: string[]; defaultValue?: string }> = [
      { label: "Tipo de Reunión", type: "select", options: ["VIGÍA SST", "COPASST", "CCL"], defaultValue: "CCL" },
      { label: "Fecha", type: "date" },
      { label: "Hora inicio", type: "time" },
      { label: "N° acta", type: "text" },
      { label: "Sede", type: "text" },
      { label: "Hora fin", type: "time" },
    ];
    const normLabel = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    for (const spec of firmasGeneralLabels) {
      const specNorm = normLabel(spec.label);
      const exists = enriched.some((f) => normLabel(f.label) === specNorm);
      if (!exists) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          options: spec.options,
          defaultValue: spec.defaultValue,
        });
      }
    }

    // Convertir "Tipo de Reunión" existente en select con Ordinaria/Extraordinaria
    enriched = enriched.map((f) => {
      const lbl = normLabel(f.label);
      if (
        (lbl.includes("tipo") && lbl.includes("reunion")) ||
        lbl === "tipodereunion" ||
        lbl === "tiporeunion"
      ) {
        // Para Firmas de Reunión: las opciones son los tipos de comité
        // (VIGÍA SST / COPASST / CCL), no Ordinaria/Extraordinaria.
        // Si el defaultValue actual no es una opción válida, lo
        // reemplazamos por "CCL" (valor por defecto).
        const validOptions = ["VIGÍA SST", "COPASST", "CCL"];
        const currentDefault = f.defaultValue || "";
        const isValidDefault = validOptions.includes(currentDefault);
        return {
          ...f,
          type: "select" as FieldType,
          options: validOptions,
          defaultValue: isValidDefault ? currentDefault : "CCL",
        };
      }
      // Fecha → date
      if (lbl === "fecha" || lbl.startsWith("fecha")) {
        return { ...f, type: "date" as FieldType };
      }
      // Hora inicio / Hora fin → time
      if (lbl === "hora inicio" || lbl.startsWith("hora inicio") || lbl.startsWith("horainicio")) {
        return { ...f, type: "time" as FieldType };
      }
      if (lbl === "hora fin" || lbl.startsWith("hora fin") || lbl.startsWith("horafin")) {
        return { ...f, type: "time" as FieldType };
      }
      return f;
    });

    // Filtrar cualquier campo "participants" que el parser general haya
    // detectado por error (lo vamos a crear específicamente con labels
    // "Miembros del Comité" e "Invitados a la reunión").
    // Mantenemos solo los que tengan label que coincida con los 2 esperados.
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      const lbl = normLabel(f.label);
      return lbl === "miembros del comite" || lbl === "invitados a la reunion";
    });

    // Filtrar campos espurios del parser general para listas de
    // participantes (líneas "Miembros del Comité" / "Invitados a la reunión"
    // detectadas como campos de texto).
    const firmasSpuriousLabels = [
      /^participantes\s+en\s+la\s+reunion$/i,
      /^miembros\s+del\s+comite$/i,
      /^invitados\s+a\s+la\s+reunion$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLabel(f.label);
      // Si es un campo participants con label correcto, lo conservamos.
      if (f.type === "participants") return true;
      // Si es un campo de texto con label espurio, lo filtramos.
      return !firmasSpuriousLabels.some((rx) => rx.test(lbl));
    });

    // Crear campo participants "Miembros del Comité" si no existe.
    const existeMiembros = enriched.some((f) => f.type === "participants" && normLabel(f.label) === "miembros del comite");
    if (!existeMiembros) {
      enriched.push({
        id: crypto.randomUUID(),
        label: "Miembros del Comité",
        type: "participants" as FieldType,
        required: false,
        columns: ["Nombres y Apellidos", "Cargo", "Firma"],
      });
    } else {
      // Forzar columnas correctas en el existente.
      enriched = enriched.map((f) => {
        if (f.type === "participants" && normLabel(f.label) === "miembros del comite") {
          return { ...f, columns: ["Nombres y Apellidos", "Cargo", "Firma"] };
        }
        return f;
      });
    }

    // Crear campo participants "Invitados a la reunión" si no existe.
    const existeInvitados = enriched.some((f) => f.type === "participants" && normLabel(f.label) === "invitados a la reunion");
    if (!existeInvitados) {
      enriched.push({
        id: crypto.randomUUID(),
        label: "Invitados a la reunión",
        type: "participants" as FieldType,
        required: false,
        columns: ["Nombres y Apellidos", "Cargo", "Firma"],
      });
    } else {
      enriched = enriched.map((f) => {
        if (f.type === "participants" && normLabel(f.label) === "invitados a la reunion") {
          return { ...f, columns: ["Nombres y Apellidos", "Cargo", "Firma"] };
        }
        return f;
      });
    }

    // Reordenar los campos en el orden modular esperado:
    //   1. Tipo de Reunión, Fecha, Hora inicio, N° acta, Sede, Hora fin
    //   2. Miembros del Comité (participants)
    //   3. Invitados a la reunión (participants)
    const firmasOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => {
        const l = normLabel(f.label);
        return l.includes("tipo") && l.includes("reunion");
      },
      (f) => normLabel(f.label) === "fecha" || normLabel(f.label).startsWith("fecha"),
      (f) => normLabel(f.label) === "hora inicio" || normLabel(f.label).startsWith("hora inicio"),
      (f) => {
        const l = normLabel(f.label);
        return l.startsWith("n ") || l.startsWith("n°") || l === "n acta" || l.startsWith("n acta");
      },
      (f) => normLabel(f.label) === "sede",
      (f) => normLabel(f.label) === "hora fin" || normLabel(f.label).startsWith("hora fin"),
      (f) => f.type === "participants" && normLabel(f.label) === "miembros del comite",
      (f) => f.type === "participants" && normLabel(f.label) === "invitados a la reunion",
    ];
    const firmasReordered: TemplateField[] = [];
    const firmasUsed = new Set<string>();
    for (const matcher of firmasOrderMatchers) {
      for (const f of enriched) {
        if (firmasUsed.has(f.id)) continue;
        if (matcher(f)) {
          firmasReordered.push(f);
          firmasUsed.add(f.id);
        }
      }
    }
    // Añadir al final cualquier campo no clasificado.
    for (const f of enriched) {
      if (!firmasUsed.has(f.id)) {
        firmasReordered.push(f);
        firmasUsed.add(f.id);
      }
    }
    enriched = firmasReordered;
  }

  // ============================================================
  // BLOQUE SOCIALIZACIÓN INFOGRAFÍA
  // ============================================================
  // Si el documento es "Socialización infografía", construimos la
  // estructura modular con:
  //   Módulo 1: "Datos generales" (Empresa, Tema, Enfoque, Lugar, Fecha,
  //     Hora inicio, Hora fin, Objetivo de la actividad)
  //   Módulo 2: "MATERIAL DE DIVULGACIÓN" (1 imagen)
  //   Tabla de participantes: N° (auto), Nombre y Apellido, Cédula, Cargo, Firma.
  if (isInfografia) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar cualquier campo participants existente que el parser
    // general haya detectado por error. Lo vamos a crear específicamente
    // con las columnas correctas (Nombre y Apellido, Cédula, Cargo, Firma).
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      const cols = (f.columns ?? []).map(normLbl);
      return cols.includes("nombre y apellido") && cols.includes("cedula") &&
        cols.includes("cargo") && cols.includes("firma");
    });

    // Filtrar campos espurios del parser general: las líneas del DOCX
    // (N°, NOMBRE Y APELLIDO, CEDULA, CARGO, FIRMA, TEMAS A DE DIVULGACIÓN,
    // DIRIGIDO A, RESPONSABLE, etc.) se detectan como campos individuales
    // que NO queremos.
    const infografiaSpurious = [
      /^n\s*°$/i,
      /^nombre\s+y\s+apellido$/i,
      /^cedula$/i,
      /^cargo$/i,
      /^firma$/i,
      /^empresa$/i,
      /^tema$/i,
      /^enfoque\s+a\s+intervenir$/i,
      /^lugar$/i,
      /^fecha$/i,
      /^hora\s+inicio$/i,
      /^hora\s+fin$/i,
      /^objetivo\s+de\s+la\s+ac/i,
      /^material\s+de\s+divulgacion$/i,
      /^temas\s+a\s+de\s+divulgacion$/i,
      /^dirigido\s+a$/i,
      /^hora\s+de\s+inicio$/i,
      /^hora\s+de\s+finalizacion$/i,
      /^responsable$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !infografiaSpurious.some((rx) => rx.test(lbl));
    });

    // Filtrar image-gallery y convertir a campo image individual.
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Texto por defecto del objetivo (extraído del DOCX original).
    const defaultObjetivo =
      "Brindar a los colaboradores información clara sobre el procedimiento a seguir en caso de presentarse un accidente de trabajo, con el fin de garantizar una actuación adecuada, oportuna y alineada con los lineamientos del Sistema de Seguridad y Salud en el Trabajo.";

    // Definir los campos del módulo infografía en orden.
    const infografiaFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[] }> = [
      // Módulo 1: Datos generales.
      { label: "Empresa", type: "company" },
      { label: "Tema", type: "text" },
      { label: "Enfoque a intervenir", type: "text" },
      { label: "Lugar", type: "text" },
      { label: "Fecha", type: "date" },
      { label: "Hora inicio", type: "time" },
      { label: "Hora fin", type: "time" },
      { label: "Objetivo de la actividad", type: "notepad", defaultValue: defaultObjetivo },
      // Módulo 2: Material de divulgación (1 imagen).
      { label: "Material de divulgación", type: "image" },
      // Tabla flotante de divulgación (aparece antes de la tabla de
      // participantes en el documento original): TEMAS A DE DIVULGACIÓN,
      // FECHA, DIRIGIDO A, Hora de Inicio, Hora de Finalización,
      // RESPONSABLE y FIRMA.
      { label: "Temas a divulgación", type: "notepad" },
      { label: "Fecha divulgación", type: "date" },
      { label: "Dirigido a", type: "text" },
      { label: "Hora de inicio divulgación", type: "time" },
      { label: "Hora de finalización divulgación", type: "time" },
      { label: "Responsable", type: "text" },
      { label: "Firma responsable", type: "signature" },
      // Tabla de participantes.
      { label: "Participantes", type: "participants", columns: ["Nombre y Apellido", "Cédula", "Cargo", "Firma"] },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of infografiaFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
        });
      } else {
        // Si ya existe, forzamos columnas/defaultValue correctos.
        if (spec.columns) {
          enriched[existingIdx].columns = spec.columns;
        }
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const infografiaOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "empresa",
      (f) => normLbl(f.label) === "tema",
      (f) => normLbl(f.label) === "enfoque a intervenir",
      (f) => normLbl(f.label) === "lugar",
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "hora inicio",
      (f) => normLbl(f.label) === "hora fin",
      (f) => normLbl(f.label) === "objetivo de la actividad",
      (f) => f.type === "image" && normLbl(f.label) === "material de divulgacion",
      (f) => normLbl(f.label) === "temas a divulgacion",
      (f) => normLbl(f.label) === "fecha divulgacion",
      (f) => normLbl(f.label) === "dirigido a",
      (f) => normLbl(f.label) === "hora de inicio divulgacion",
      (f) => normLbl(f.label) === "hora de finalizacion divulgacion",
      (f) => normLbl(f.label) === "responsable",
      (f) => f.type === "signature" && normLbl(f.label) === "firma responsable",
      (f) => f.type === "participants" && normLbl(f.label) === "participantes",
    ];
    const infografiaReordered: TemplateField[] = [];
    const infografiaUsed = new Set<string>();
    for (const matcher of infografiaOrderMatchers) {
      for (const f of enriched) {
        if (infografiaUsed.has(f.id)) continue;
        if (matcher(f)) {
          infografiaReordered.push(f);
          infografiaUsed.add(f.id);
        }
      }
    }
    // Añadir al final cualquier campo no clasificado.
    for (const f of enriched) {
      if (!infografiaUsed.has(f.id)) {
        infografiaReordered.push(f);
        infografiaUsed.add(f.id);
      }
    }
    enriched = infografiaReordered;
  }

  // ============================================================
  // BLOQUE FORMATO PREOPERACIONAL EPP Y EPCC
  // ============================================================
  // Si el documento es "Formato preoperacional EPP y EPCC", construimos
  // la estructura modular conservando la estructura del XLSX original:
  //   Módulo 1: Datos generales (Periodo, Responsable inspección, Firma operarios)
  //   Módulo 2: Tabla de inspección (4 categorías x 22 ítems, con columnas
  //     N/A + 6 días [Lun-Sáb] c/u con E/S + Observaciones)
  //   Módulo 3: HALLAZGO Y SEGUIMIENTO (tabla con Fecha, Hallazgo,
  //     Acción correctiva/preventiva, Responsable, Fecha)
  if (isPreoperacional) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos espurios del parser general: las celdas del XLSX
    // se detectan como campos individuales que NO queremos. Conservamos
    // solo los que NO coincidan con las cabeceras/labels del XLSX.
    const preoperacionalSpurious = [
      /^periodo\s*\(.*\)\s*de\s+la\s+semana$/i,
      /^firma\s+de\s+los\s+operarios$/i,
      /^responsable\s+de\s+la\s+inspec/i,
      /^sistema\s+del\s+vehiculo$/i,
      /^item\s+de\s+revision$/i,
      /^n\/?a$/i,
      /^lunes$/i,
      /^martes$/i,
      /^mierc\.?$/i,
      /^jueves$/i,
      /^viernes$/i,
      /^sabado$/i,
      /^observaciones$/i,
      /^e$/i,
      /^s$/i,
      /^elementos\s+de\s+proteccion\s+personal$/i,
      /^arnes\s+dielectrico$/i,
      /^eslinga\s+en\s+y\s+dielectrica$/i,
      /^eslinga\s+de\s+posicionamiento\s+dielectrico$/i,
      /^hallazgo\s+y\s+seguimiento$/i,
      /^fecha$/i,
      /^hallazgo$/i,
      /^accion\s+correctiva\s*\/\s*preventiva$/i,
      /^responsable$/i,
      /^casco\s+dielectrico$/i,
      /^guantes\s+dielectricos$/i,
      /^calzado\s+dielectrico$/i,
      /^gafas\s+de\s+seguridad$/i,
      /^protector\s+auditivo/i,
      /^ropa\s+de\s+seguridad/i,
      /^arnes\s+limpio/i,
      /^material\s+no\s+rigido/i,
      /^cintas\s+sin\s+cortes/i,
      /^no\s+presenta\s+abrasion/i,
      /^costuras\s+completas/i,
      /^etiquetas\s+legibles/i,
      /^argollas\s+sin\s+grietas/i,
      /^no\s+presentan\s+corrosion$/i,
      /^funcionamiento\s+correcto/i,
      /^eslinga\s+limpia/i,
      /^sin\s+cortes/i,
      /^no\s+presenta\s+quemaduras/i,
      /^costuras\s+intactas/i,
      /^apertura\s+y\s+cierre/i,
      /^material\s+dielectrico$/i,
      /^longitud\s+adecuada/i,
      /^no\s+presenta\s+fisuras/i,
      /^sin\s+corrosion$/i,
      /^cierre\s+seguro/i,
      /^material\s+no\s+conductor/i,
      /^codigo\s*:/i,
      /^version\s*:/i,
      /^fecha\s+de\s+vigencia/i,
      /^formato\s+preoperacional/i,
      // Campos espurios del extractor XLSX: etiquetas como "<fila N>"
      // o "[Hoja" que el parser general detecta como campos.
      // Nota: la normalización quita [] y <>, por lo que "<fila 4>" se
      // convierte en "fila 4" y "[Hoja" se convierte en "hoja".
      /^fila\s+\d+$/i,
      /^hoja$/i,
      /^hoja:.*$/i,
      // Texto suelto de celdas del XLSX que se detecta como campos.
      /^epp\s*-/i,
      /^arnes\s*-/i,
      /^eslinga\s+y\s*-/i,
      /^eslinga\s+posic\s*\./i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !preoperacionalSpurious.some((rx) => rx.test(lbl));
    });
    // Filtrar image-gallery también.
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Definir los campos del módulo preoperacional en orden.
    // Módulo 1: Datos generales.
    // Módulo 2: Tabla de inspección (topics-table con 4 temas y aspectos).
    // Módulo 3: Hallazgos (activities-table).
    const preoperacionalFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicHasDia?: boolean }> = [
      // Módulo 1: Datos generales.
      { label: "Periodo (Fecha) de la Semana", type: "text", placeholder: "Ej: 10 al 14 de Febrero de 2026" },
      { label: "Responsable de la Inspección", type: "text", placeholder: "Nombre del responsable" },
      { label: "Firma del Responsable", type: "signature" },
      { label: "Firma de los Operarios", type: "signature" },
      // Módulo 2: Tabla de inspección preoperacional.
      // Se usa topics-table con 4 temas (categorías) y aspectos predefinidos
      // extraídos del XLSX original. Cada aspecto tiene:
      //   - revisado: opciones ["N/A", "E", "S"]
      //   - dia: select Lunes-Sábado
      //   - observaciones: texto libre
      {
        label: "Tabla de Inspección Preoperacional",
        type: "topics-table",
        topicRevisadoOptions: ["N/A", "E", "S"],
        topicHasDia: true,
        defaultValue: JSON.stringify([
          {
            tema: "ELEMENTOS DE PROTECCIÓN PERSONAL",
            aspectos: [
              { aspecto: "Casco dieléctrico", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Guantes dieléctricos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Calzado dieléctrico", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Gafas de seguridad", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Protector auditivo (uso de motosierra)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Ropa de seguridad ceñida y reflectiva", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ARNÉS DIELÉCTRICO",
            aspectos: [
              { aspecto: "Arnés limpio, seco y sin contaminación (aceites, grasas, químicos)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Material no rígido, quebradizo ni cristalizado", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Cintas sin cortes, deshilachados o perforaciones", revisado: "", dia: "", observaciones: "" },
              { aspecto: "No presenta abrasión, quemaduras o decoloración", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Costuras completas, firmes y sin hilos sueltos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Etiquetas legibles (marca, certificación, fecha)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Argollas sin grietas, deformaciones o desgaste", revisado: "", dia: "", observaciones: "" },
              { aspecto: "No presentan corrosión", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Funcionamiento correcto de ajuste y cierre", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESLINGA EN Y DIELÉCTRICA",
            aspectos: [
              { aspecto: "Eslinga limpia y en buen estado", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Etiquetas legibles", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Sin cortes, nudos o deshilachados", revisado: "", dia: "", observaciones: "" },
              { aspecto: "No presenta quemaduras o decoloración", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Costuras intactas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Apertura y cierre automático funcional", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Material dieléctrico", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESLINGA DE POSICIONAMIENTO DIELÉCTRICO",
            aspectos: [
              { aspecto: "Sin cortes, abrasión o desgaste", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Longitud adecuada y regulable", revisado: "", dia: "", observaciones: "" },
              { aspecto: "No presenta fisuras ni deformaciones", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Sin corrosión", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Cierre seguro y automático", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Material no conductor", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Módulo 3: HALLAZGO Y SEGUIMIENTO.
      // Tabla de hallazgos con 5 columnas: fecha (date), hallazgo (textarea),
      // acción correctiva/preventiva (textarea), responsable (text),
      // fecha nueva revisión (date).
      {
        label: "Hallazgo y Seguimiento",
        type: "findings-table",
        defaultValue: JSON.stringify([
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
        ]),
      },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of preoperacionalFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicHasDia: spec.topicHasDia,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        // Forzar las opciones personalizadas si se especifican.
        if (spec.topicRevisadoOptions) {
          enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        }
        if (spec.topicHasDia !== undefined) {
          enriched[existingIdx].topicHasDia = spec.topicHasDia;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const preopOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label).includes("periodo") && normLbl(f.label).includes("semana"),
      (f) => normLbl(f.label).includes("responsable") && normLbl(f.label).includes("inspec"),
      (f) => normLbl(f.label) === "firma del responsable",
      (f) => normLbl(f.label) === "firma de los operarios",
      (f) => f.type === "activities-table" && normLbl(f.label).includes("tabla de inspeccion"),
      (f) => f.type === "activities-table" && normLbl(f.label).includes("hallazgo"),
    ];
    const preopReordered: TemplateField[] = [];
    const preopUsed = new Set<string>();
    for (const matcher of preopOrderMatchers) {
      for (const f of enriched) {
        if (preopUsed.has(f.id)) continue;
        if (matcher(f)) {
          preopReordered.push(f);
          preopUsed.add(f.id);
        }
      }
    }
    for (const f of enriched) {
      if (!preopUsed.has(f.id)) {
        preopReordered.push(f);
        preopUsed.add(f.id);
      }
    }
    enriched = preopReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIÓN PREOPERACIONAL DE VEHÍCULOS
  // ============================================================
  // Si el documento es "INSPECCION PREOPERACIONAL DE VEHICULOS",
  // construimos la estructura modular con:
  //   Módulo 1: Datos generales del vehículo (Placa, Modelo, Marca,
  //     Tipo, Firma conductor, Periodo evaluado, Capacidad, Licencia,
  //     Revisión, SOAT).
  //   Módulo 2: Tabla de inspección (topics-table con 7 categorías
  //     y 44 ítems, cada aspecto con Revisado N/A/E/S + Día + Observaciones).
  //   Módulo 3: HALLAZGO Y SEGUIMIENTO (findings-table con Fecha,
  //     Hallazgo, Acción correctiva/preventiva, Responsable, Fecha
  //     nueva revisión).
  if (isVehiculos) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos participants existentes que el parser general haya
    // detectado por error (lo vamos a crear específicamente).
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      return false;
    });

    // Filtrar campos espurios del parser general: las celdas del XLSX
    // (PLACA, MODELO, MARCA, etc.) se detectan como campos individuales
    // que NO queremos.
    const vehiculosSpurious = [
      /^codigo\s*:/i,
      /^version\s*:?/i,
      /^fecha\s+de\s+vigencia/i,
      /^formato\s+preoperacional/i,
      /^inspeccion\s+preoperacional/i,
      /^placa$/i,
      /^modelo$/i,
      /^marca$/i,
      /^tipo\s+de\s+vehiculo$/i,
      /^firma\s+conductor$/i,
      /^periodo\s+evaluado$/i,
      /^capacidad$/i,
      /^licencia\s+de\s+transito$/i,
      /^revision\s+tecnico\s*-*\s*mecanica$/i,
      /^soat$/i,
      /^sistema\s+del\s+vehiculo$/i,
      /^item\s+de\s+revision$/i,
      /^n\/?a$/i,
      /^lunes$/i,
      /^martes$/i,
      /^mierc\.?$/i,
      /^jueves$/i,
      /^viernes$/i,
      /^sabado$/i,
      /^observaciones$/i,
      /^e$/i,
      /^s$/i,
      /^hallazgo\s+y\s+seguimiento$/i,
      /^fecha$/i,
      /^hallazgo$/i,
      /^accion\s+correctiva\s*\/\s*preventiva$/i,
      /^responsable$/i,
      // Categorías de inspección
      /^electrico\s*\/\s*tablero\s+de\s+control$/i,
      /^luces\s*\/\s*senales$/i,
      /^hidraulico$/i,
      /^general$/i,
      /^mecanico$/i,
      /^equipo\s+de\s+carretera$/i,
      /^orden\s+y\s+aseo$/i,
      // Items de inspección (texto del XLSX que se detecta como campos)
      /^indicador\s+de\s+/i,
      /^direccionales\s+/i,
      /^traseras\s+de\s+trabajo/i,
      /^de\s+estacionamiento$/i,
      /^de\s+stop\s+y\s+reversa$/i,
      /^\*?\s*nivel\s+de\s+/i,
      /^\*?\s*espejo/i,
      /^alarma\s+de\s+retroceso$/i,
      /^pito$/i,
      /^\*?\s*freno\s+de\s+/i,
      /^cinturones\s+de\s+seguridad$/i,
      /^vidrio\s+frontal/i,
      /^asientos\s+y\s+tapiceria$/i,
      /^llantas?\s*:/i,
      /^llanta\s+de\s+repuesto/i,
      /^\*?\s*caja\s+de\s+cambios/i,
      /^\*?\s*suspension/i,
      /^\*?\s*direccion$/i,
      /^ausencia\s+de\s+ruidos/i,
      /^humo\s+de\s+escape$/i,
      /^\*?\s*gato\s+con\s+capacidad/i,
      /^\*?\s*botiquin$/i,
      /^\*?\s*cruceta$/i,
      /^\*?\s*tacos\s+para\s+bloquear/i,
      /^\*?\s*triangulos\s+reflectivos/i,
      /^\*?\s*linterna$/i,
      /^\*?\s*caja\s+de\s+herramientas/i,
      /^\*?\s*extintor\s+de\s+incendios/i,
      /^limpieza\s+exterior/i,
      /^limpieza\s+interior/i,
      /^libre\s+de\s+basuras/i,
      /^maletero\s+o\s+zona/i,
      /^sin\s+olores\s+desagradables/i,
      // Campos espurios del extractor XLSX
      /^fila\s+\d+$/i,
      /^hoja$/i,
      /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      if (f.type === "findings-table") return true;
      if (f.type === "topics-table") return true;
      return !vehiculosSpurious.some((rx) => rx.test(lbl));
    });
    // Filtrar image-gallery.
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Definir los campos del módulo vehículos en orden.
    const vehiculosFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicHasDia?: boolean }> = [
      // Módulo 1: Datos generales del vehículo.
      { label: "Placa", type: "text", placeholder: "Ej: ABC123" },
      { label: "Modelo", type: "text", placeholder: "Ej: 2024" },
      { label: "Marca", type: "text", placeholder: "Ej: Toyota" },
      { label: "Tipo de Vehículo", type: "text", placeholder: "Ej: Camioneta" },
      { label: "Firma del Conductor", type: "signature" },
      { label: "Periodo Evaluado", type: "text", placeholder: "Ej: 10 al 14 de Febrero de 2026" },
      { label: "Capacidad", type: "text", placeholder: "Ej: 5 pasajeros" },
      { label: "Licencia de Tránsito", type: "text", placeholder: "N° de licencia" },
      { label: "Revisión Técnico-Mecánica", type: "text", placeholder: "N° / fecha de vencimiento" },
      { label: "SOAT", type: "text", placeholder: "N° / fecha de vencimiento" },
      // Módulo 2: Tabla de inspección preoperacional (topics-table).
      // 7 categorías con 44 ítems en total. Cada aspecto tiene:
      //   - revisado: opciones ["N/A", "E", "S"]
      //   - dia: select Lunes-Sábado
      //   - observaciones: texto libre
      {
        label: "Tabla de Inspección Preoperacional",
        type: "topics-table",
        topicRevisadoOptions: ["N/A", "E", "S"],
        topicHasDia: true,
        defaultValue: JSON.stringify([
          {
            tema: "ELÉCTRICO / TABLERO DE CONTROL",
            aspectos: [
              { aspecto: "Indicador de temperatura", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Indicador de aceite", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Indicador de batería", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Indicador de combustible", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Indicador de velocidad (velocímetro)/Horómetro", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "LUCES / SEÑALES",
            aspectos: [
              { aspecto: "Exteriores (Altas y bajas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Direccionales delanteras", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Direccionales traseras", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Traseras de trabajo (reflector)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "De estacionamiento", revisado: "", dia: "", observaciones: "" },
              { aspecto: "De Stop y reversa", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "HIDRÁULICO",
            aspectos: [
              { aspecto: "Nivel de aceite del motor (verificar ausencia de fugas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Nivel de aceite hidráulico de la dirección (verificar ausencia de fugas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Nivel del líquido de frenos (verificar ausencia de fugas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Nivel del líquido de refrigerante (verificar ausencia de fugas)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "GENERAL",
            aspectos: [
              { aspecto: "Espejo central convexo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Espejos laterales", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Alarma de retroceso", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Pito", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Freno de servicio", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Freno de emergencia", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Cinturones de seguridad", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Vidrio frontal / Limpia brisas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Asientos y tapicería", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Llantas: Sin cortaduras profundas y sin abultamientos. Estado de las llantas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Llanta de repuesto (CALIBRADA)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "MECÁNICO",
            aspectos: [
              { aspecto: "Caja de cambios/Transmisión", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Suspensión (muelles, amortiguadores)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Dirección", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Ausencia de ruidos extraños en el motor", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Humo de escape", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "EQUIPO DE CARRETERA",
            aspectos: [
              { aspecto: "Gato con capacidad de elevar el vehículo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Botiquín", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Cruceta", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Tacos para bloquear el vehículo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Triángulos reflectivos-Conos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Linterna", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Caja de herramientas (alicate, destornilladores, llave de expansión y llaves fijas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Extintor de incendios capacidad: PQS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ORDEN Y ASEO",
            aspectos: [
              { aspecto: "Limpieza exterior (carrocería, vidrios, espejos)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Limpieza interior (tablero, asientos, alfombrillas)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Libre de basuras u objetos sueltos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Maletero o zona de cargas ordenada", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Sin olores desagradables", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Módulo 3: HALLAZGO Y SEGUIMIENTO (findings-table).
      {
        label: "Hallazgo y Seguimiento",
        type: "findings-table",
        defaultValue: JSON.stringify([
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
          { fecha: "", hallazgo: "", accionCorrectiva: "", responsable: "", fechaNuevaRevision: "" },
        ]),
      },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of vehiculosFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicHasDia: spec.topicHasDia,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) {
          enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        }
        if (spec.topicHasDia !== undefined) {
          enriched[existingIdx].topicHasDia = spec.topicHasDia;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const vehiculosOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "placa",
      (f) => normLbl(f.label) === "modelo",
      (f) => normLbl(f.label) === "marca",
      (f) => normLbl(f.label) === "tipo de vehiculo",
      (f) => normLbl(f.label) === "firma del conductor",
      (f) => normLbl(f.label) === "periodo evaluado",
      (f) => normLbl(f.label) === "capacidad",
      (f) => normLbl(f.label) === "licencia de transito",
      (f) => normLbl(f.label).includes("revision tecnico"),
      (f) => normLbl(f.label) === "soat",
      (f) => f.type === "topics-table" && normLbl(f.label).includes("tabla de inspeccion"),
      (f) => f.type === "findings-table" && normLbl(f.label).includes("hallazgo"),
    ];
    const vehiculosReordered: TemplateField[] = [];
    const vehiculosUsed = new Set<string>();
    for (const matcher of vehiculosOrderMatchers) {
      for (const f of enriched) {
        if (vehiculosUsed.has(f.id)) continue;
        if (matcher(f)) {
          vehiculosReordered.push(f);
          vehiculosUsed.add(f.id);
        }
      }
    }
    for (const f of enriched) {
      if (!vehiculosUsed.has(f.id)) {
        vehiculosReordered.push(f);
        vehiculosUsed.add(f.id);
      }
    }
    enriched = vehiculosReordered;
  }

  // ============================================================
  // BLOQUE FORMATO INSPECCIÓN - ESCALERA
  // ============================================================
  // Si el documento es "FORMATO INSPECCION - ESCALERA", construimos la
  // estructura modular con:
  //   Módulo 1: Datos generales (Área/Zona, Fecha, Inspeccionado por,
  //     Cargo, Tipo de Escalera, Observaciones, Firma Responsable).
  //   Módulo 2: Tabla CRITERIOS DE REVISION (topics-table con 10 ítems,
  //     opciones SI/NO/N/A).
  //   Módulo 3: Tabla Resultados de la Evaluación (topics-table con 3
  //     ítems, opciones SI/NO).
  if (isEscalera) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos espurios del parser general: las cabeceras del DOCX
    // (Área o Zona, Fecha, Inspeccionado por, Cargo, etc.) se detectan
    // como campos individuales que NO queremos.
    const escaleraSpurious = [
      /^area\s+o\s+zona$/i,
      /^fecha$/i,
      /^inspeccionado\s+por$/i,
      /^cargo$/i,
      /^marque\s+con\s+x/i,
      /^tipo\s+de\s+escalera$/i,
      /^escalera\s+tipo\s+tijera/i,
      /^criterios\s+de\s+revision$/i,
      /^si$/i,
      /^no$/i,
      /^n\/?a$/i,
      /^resultados\s+de\s+la\s+evaluacion$/i,
      /^observaciones$/i,
      /^firma\s+responsable\s+inspeccion$/i,
      // Items de criterios de revisión
      /^la\s+escalera\s+es\s+certificada/i,
      /^la\s+escalera\s+tiene\s+zapatas/i,
      /^los\s+largueros\s+estan/i,
      /^los\s+peldanos\s+estan/i,
      /^las\s+extensiones\s+de\s+las\s+escaleras/i,
      /^los\s+ganchos\s+de\s+seguridad/i,
      /^las\s+bisagras\s+estan/i,
      /^las\s+partes\s+de\s+metal/i,
      /^la\s+escalera\s+en\s+general/i,
      /^la\s+escalera\s+se\s+encuentra\s+almacenada/i,
      // Items de resultados
      /^escalera\s+en\s+buen\s+estado/i,
      /^necesidad\s+de\s+reparacion/i,
      /^necesidad\s+de\s+mantenimiento/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      if (f.type === "topics-table") return true;
      return !escaleraSpurious.some((rx) => rx.test(lbl));
    });
    // Filtrar image-gallery.
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Definir los campos del módulo escalera en orden.
    const escaleraFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicHasDia?: boolean }> = [
      // Módulo 1: Datos generales.
      { label: "Área o Zona", type: "text", placeholder: "Área o zona inspeccionada" },
      { label: "Fecha", type: "date" },
      { label: "Inspeccionado por", type: "text", placeholder: "Nombre del inspector" },
      { label: "Cargo", type: "text", placeholder: "Cargo del inspector" },
      { label: "Tipo de Escalera", type: "text", placeholder: "Tijera o Extensión" },
      // Módulo 2: Tabla CRITERIOS DE REVISION.
      // topics-table con 10 ítems, opciones SI/NO/N/A.
      {
        label: "Criterios de Revisión",
        type: "topics-table",
        topicRevisadoOptions: ["SI", "NO", "N/A"],
        topicHasDia: false,
        defaultValue: JSON.stringify([
          {
            tema: "CRITERIOS DE REVISIÓN",
            aspectos: [
              { aspecto: "La escalera es certificada?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "La escalera tiene zapatas antideslizantes?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Los largueros están en buen estado?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Los peldaños están limpios de cualquier elemento que los haga más deslizantes?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Las extensiones de las escaleras ruedan correctamente dentro de las guías de la escalera principal?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Los ganchos de seguridad de la extensión aseguran correctamente en los peldaños de la escalera?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Las bisagras están en buen estado?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Las partes de metal no tienen señal de corrosión?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "La escalera en general presenta desgaste excesivo?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "La escalera se encuentra almacenada correctamente?", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Módulo 3: Tabla Resultados de la Evaluación.
      // topics-table con 3 ítems, opciones SI/NO.
      {
        label: "Resultados de la Evaluación",
        type: "topics-table",
        topicRevisadoOptions: ["SI", "NO"],
        topicHasDia: false,
        defaultValue: JSON.stringify([
          {
            tema: "RESULTADOS DE LA EVALUACIÓN",
            aspectos: [
              { aspecto: "Escalera en buen estado, apto para su uso", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Necesidad de reparación para desarrollar la próxima actividad", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Necesidad de mantenimiento para desarrollar la próxima actividad", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Observaciones + Firma.
      { label: "Observaciones", type: "textarea", placeholder: "Observaciones de la inspección" },
      { label: "Firma Responsable Inspección", type: "signature" },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of escaleraFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicHasDia: spec.topicHasDia,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) {
          enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        }
        if (spec.topicHasDia !== undefined) {
          enriched[existingIdx].topicHasDia = spec.topicHasDia;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const escaleraOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "area o zona",
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "inspeccionado por",
      (f) => normLbl(f.label) === "cargo",
      (f) => normLbl(f.label) === "tipo de escalera",
      (f) => f.type === "topics-table" && normLbl(f.label).includes("criterios de revision"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("resultados de la evaluacion"),
      (f) => normLbl(f.label) === "observaciones",
      (f) => normLbl(f.label).includes("firma responsable"),
    ];
    const escaleraReordered: TemplateField[] = [];
    const escaleraUsed = new Set<string>();
    for (const matcher of escaleraOrderMatchers) {
      for (const f of enriched) {
        if (escaleraUsed.has(f.id)) continue;
        if (matcher(f)) {
          escaleraReordered.push(f);
          escaleraUsed.add(f.id);
        }
      }
    }
    for (const f of enriched) {
      if (!escaleraUsed.has(f.id)) {
        escaleraReordered.push(f);
        escaleraUsed.add(f.id);
      }
    }
    enriched = escaleraReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIONES EN CAMPO
  // ============================================================
  // Si el documento es "INSPECCIONES EN CAMPO", construimos la estructura
  // modular con:
  //   Módulo 1: Datos generales (Fecha, Lugar, Área de trabajo).
  //   Módulo 2: Tabla SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table
  //     con 7 categorías y ~24 ítems, opciones SI/NO/PARCIAL/N/A).
  //   Módulo 3: Observaciones (textarea).
  //   Módulo 4: Tabla INSPECTORES (participants con NOMBRE/CARGO/FIRMA).
  if (isCampo) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos participants existentes que el parser general haya
    // detectado por error. Lo vamos a crear específicamente con columnas
    // correctas (Nombre, Cargo, Firma).
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      const cols = (f.columns ?? []).map(normLbl);
      // Conservar solo si tiene EXACTAMENTE las columnas Nombre/Cargo/Firma
      // (sin mayúsculas) — las variantes en mayúsculas del parser general
      // se filtran.
      return cols.length === 3 &&
        cols.includes("nombre") &&
        cols.includes("cargo") &&
        cols.includes("firma");
    });
    // Filtrar también cualquier campo participants con label "Participantes"
    // (el parser general lo detecta del XLSX).
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      return normLbl(f.label) !== "participantes";
    });

    // Filtrar campos espurios del parser general: las cabeceras del XLSX
    // (Lugar, Área, SITUACIÓN, CUMPLIMIENTO, SI, NO, PARCIAL, N/A,
    // OBSERVACIONES, NOMBRE, CARGO, FIRMA, etc.) se detectan como campos
    // individuales que NO queremos.
    const campoSpurious = [
      /^inspeccion.*campo$/i,
      /^codigo\s*:/i,
      /^version\s*:?/i,
      /^fecha\s*:?\s*$/i,
      /^fecha\s+de\s+realizacion/i,
      /^lugar\s+de\s+la\s+inspeccion/i,
      /^area\s+de\s+trabajo/i,
      /^situacion\s+o\s+condicion/i,
      /^cumplimiento/i,
      /^si$/i,
      /^no$/i,
      /^parcial$/i,
      /^n\/?a$/i,
      /^observaciones$/i,
      /^nombre\s*:/i,
      /^cargo\s*:/i,
      /^firma\s*:/i,
      // Categorías de inspección
      /^condiciones\s+locativas$/i,
      /^condiciones\s+mecanicas$/i,
      /^condiciones\s+medio\s+ambientales$/i,
      /^condiciones\s+de\s+seguridad\s+quimica$/i,
      /^escaleras$/i,
      /^ropa\s+de\s+seguridad$/i,
      // Items de inspección
      /^las\s+areas\s+estan/i,
      /^el\s+personal\s+cuenta/i,
      /^los\s+pisos\s+son/i,
      /^existe\s+visibilidad/i,
      /^las\s+herramientas\s+estan/i,
      /^el\s+uso\s+de\s+cinturones/i,
      /^el\s+uso\s+de\s+herramientas/i,
      /^los\s+trabajadores\s+se\s+encuentran/i,
      /^los\s+sitios\s+de\s+disposicion/i,
      /^las\s+sustancias\s+se\s+reenvasan/i,
      /^estan\s+disponibles\s+las\s+hojas/i,
      /^se\s+detecta\s+presencia\s+de\s+animales/i,
      /^largueros/i,
      /^peldanos/i,
      /^union\s+de\s+peldanos/i,
      /^zapatas\s+antideslizantes/i,
      /^piezas\s+de\s+ajuste/i,
      /^aseo\s+de\s+escalera/i,
      /^identificacion\s+legible/i,
      /^cuenta\s+con\s+senalizacion/i,
      /^ganchos\s+trabapeldanos/i,
      /^guias\s+externas/i,
      /^ropa\s+de\s+seguridad\s+cenida/i,
      /^si\s+considera\s+otras/i,
      /^casco\s+dielectrico$/i,
      /^guantes\s+dielectricos$/i,
      /^calzado\s+dielectrico$/i,
      /^gafas\s+de\s+seguridad$/i,
      /^elementos\s+de\s+proteccion\s+personal$/i,
      /^inspeccion\s+de\s+elementos/i,
      // Campos espurios del extractor XLSX
      /^fila\s+\d+$/i,
      /^hoja$/i,
      /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      if (f.type === "topics-table") return true;
      return !campoSpurious.some((rx) => rx.test(lbl));
    });
    // Filtrar image-gallery.
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Definir los campos del módulo inspección en campo en orden.
    const campoFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicHasDia?: boolean }> = [
      // Módulo 1: Datos generales.
      { label: "Fecha de realización de la inspección", type: "date" },
      { label: "Lugar de la inspección", type: "text", placeholder: "Lugar donde se realiza la inspección" },
      { label: "Área de trabajo a inspeccionar", type: "text", placeholder: "Área específica a inspeccionar" },
      // Módulo 2: Tabla SITUACIÓN O CONDICIÓN A INSPECCIONAR.
      // topics-table con 7 categorías y ~24 ítems, opciones SI/NO/PARCIAL/N/A.
      {
        label: "Situación o Condición a Inspeccionar",
        type: "topics-table",
        topicRevisadoOptions: ["SI", "NO", "PARCIAL", "N/A"],
        topicHasDia: false,
        defaultValue: JSON.stringify([
          {
            tema: "CONDICIONES LOCATIVAS",
            aspectos: [
              { aspecto: "Las áreas están delimitadas y señalizadas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "El personal cuenta con elementos de protección adecuados", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Los pisos son regulares y uniformes, libres de puntillas salientes, huecos, astillas, bordes sueltos u otras obstrucciones que causen riesgos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Existe visibilidad adecuada en zonas de paso de vehículos", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CONDICIONES MECÁNICAS",
            aspectos: [
              { aspecto: "Las herramientas están en buen estado y adecuadas para la tarea", revisado: "", dia: "", observaciones: "" },
              { aspecto: "El uso de cinturones porta herramientas (cuando los hay) es el adecuado", revisado: "", dia: "", observaciones: "" },
              { aspecto: "El uso de herramientas de trabajo según la tarea desarrollada es el adecuado y ergonómico", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Los trabajadores se encuentran capacitados en la utilización de herramientas", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CONDICIONES MEDIO AMBIENTALES",
            aspectos: [
              { aspecto: "Los sitios de disposición de residuos se encuentran bien manejados (clasificación adecuada)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CONDICIONES DE SEGURIDAD QUÍMICA",
            aspectos: [
              { aspecto: "Las sustancias se reenvasan en recipientes originales o en recipientes debidamente etiquetados", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Están disponibles las hojas de seguridad de las sustancias químicas almacenadas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Se detecta presencia de animales que puedan causar picaduras o mordeduras", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESCALERAS",
            aspectos: [
              { aspecto: "Largueros (en buen estado)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Peldaños (antideslizantes, no torcidos y en buen estado)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Unión de peldaños y largueros", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Zapatas antideslizantes", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Piezas de ajuste (tornillos, pernos, otros)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Aseo de escalera (libre de sustancias deslizantes)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Identificación legible en la escalera", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Cuenta con señalización de seguridad en peldaño", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Ganchos trabapeldaños (aplica en tijeras extensibles)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Guías externas para unión de largueros (aplica a tijeras extensibles)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ROPA DE SEGURIDAD",
            aspectos: [
              { aspecto: "Ropa de seguridad ceñida y reflectiva", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "OTRAS CONDICIONES",
            aspectos: [
              { aspecto: "Si considera otras condiciones a inspeccionar regístrelas a continuación", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Módulo 3: Observaciones.
      { label: "Observaciones", type: "textarea", placeholder: "Observaciones de la inspección" },
      // Módulo 4: Tabla INSPECTORES (participants con NOMBRE/CARGO/FIRMA).
      { label: "Inspectores", type: "participants", columns: ["Nombre", "Cargo", "Firma"] },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of campoFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicHasDia: spec.topicHasDia,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.columns) {
          enriched[existingIdx].columns = spec.columns;
        }
        if (spec.topicRevisadoOptions) {
          enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        }
        if (spec.topicHasDia !== undefined) {
          enriched[existingIdx].topicHasDia = spec.topicHasDia;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const campoOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label).includes("fecha de realizacion"),
      (f) => normLbl(f.label).includes("lugar de la inspeccion"),
      (f) => normLbl(f.label).includes("area de trabajo"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("situacion o condicion"),
      (f) => normLbl(f.label) === "observaciones",
      (f) => f.type === "participants" && normLbl(f.label) === "inspectores",
    ];
    const campoReordered: TemplateField[] = [];
    const campoUsed = new Set<string>();
    for (const matcher of campoOrderMatchers) {
      for (const f of enriched) {
        if (campoUsed.has(f.id)) continue;
        if (matcher(f)) {
          campoReordered.push(f);
          campoUsed.add(f.id);
        }
      }
    }
    for (const f of enriched) {
      if (!campoUsed.has(f.id)) {
        campoReordered.push(f);
        campoUsed.add(f.id);
      }
    }
    enriched = campoReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIÓN EQUIPOS DE ALTURA
  // ============================================================
  // Si el documento es "INSPECCIÓN EQUIPOS DE ALTURA", construimos la
  // estructura modular con:
  //   Módulo 1: Datos generales (Fecha, Lugar, Área de trabajo).
  //   Módulo 2: Tabla SITUACIÓN O CONDICIÓN A INSPECCIONAR (topics-table
  //     con 8 categorías y ~60 ítems, opciones SI/NO/PARCIAL/N/A +
  //     observaciones por ítem).
  //   Módulo 3: Observaciones (textarea).
  //   Módulo 4: Tabla INSPECTORES (participants con NOMBRE/CÉDULA/CARGO/FIRMA).
  if (isAltura) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos participants existentes.
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      const cols = (f.columns ?? []).map(normLbl);
      return cols.includes("nombre") && cols.includes("cedula") &&
        cols.includes("cargo") && cols.includes("firma");
    });
    // Filtrar cualquier campo participants con label "Participantes".
    enriched = enriched.filter((f) => {
      if (f.type !== "participants") return true;
      return normLbl(f.label) !== "participantes";
    });

    // Filtrar campos espurios del parser general: cabeceras del XLSX
    // (Fecha, Lugar, Área, SITUACIÓN, CUMPLIMIENTO, SI, NO, PARCIAL, N/A,
    // OBSERVACIONES, NOMBRE, CÉDULA, CARGO, FIRMA, categorías, ítems).
    const alturaSpurious = [
      /^inspeccion\s+equipo/i,
      /^codigo\s*:/i,
      /^version\s*:?/i,
      /^fecha\s*:?\s*$/i,
      /^fecha\s+de\s+realizacion/i,
      /^lugar\s+de\s+la\s+inspeccion/i,
      /^area\s+de\s+trabajo/i,
      /^condicion\s+elementos/i,
      /^situacion\s+o\s+condicion/i,
      /^cumplimiento/i,
      /^si$/i,
      /^no$/i,
      /^parcial$/i,
      /^n\/?a$/i,
      /^observaciones$/i,
      /^nombre\s*:/i,
      /^cedula\s*:/i,
      /^cargo\s*:/i,
      /^firma\s*:/i,
      /^coordinador\s+certificado/i,
      /^responsable\s+de\s+la\s+inspeccion/i,
      // Categorías de inspección
      /^arnes$/i,
      /^adaptador\s+de\s+anclaje$/i,
      /^eslinga\s+con\s+absorcion/i,
      /^cinturon\s+de\s+posicionamiento/i,
      /^mosquetones\s+y\s+manustop/i,
      /^casco\s*,?\s*gafas\s*,?\s*guantes/i,
      /^linea\s+de\s+vida$/i,
      // Ítems de inspección (texto del XLSX que se detecta como campos)
      /^tejido\s+o\s+correa/i,
      /^\d+\.\d+\s+/i,
      /^\d+\s+/i,
      /^fibras\s+externas/i,
      /^cortes\s+o\s+rotura/i,
      /^grietas$/i,
      /^estiramiento\s+excesivo/i,
      /^deterioro\s+general/i,
      /^corrosion\s+o\s+desgaste/i,
      /^quemaduras\s+o\s+fibras/i,
      /^puntos\s+o\s+areas\s+duras/i,
      /^decoloracion\s+del\s+material/i,
      /^presencia\s+de\s+moho/i,
      /^otros$/i,
      /^costuras$/i,
      /^cortaduras$/i,
      /^deshilachamiento$/i,
      /^hilos\s+faltantes/i,
      /^exposicion\s+a\s+productos/i,
      /^argollas\s+en\s+/i,
      /^con\s+deformaciones/i,
      /^picaduras/i,
      /^defecto\s+de\s+funcionamiento/i,
      /^corrosion$/i,
      /^ajuste\s+de\s+los\s+mosquetones/i,
      /^desgaste\s+excesivo/i,
      /^piezas\s+faltantes/i,
      /^resortes/i,
      /^freno\s+automatico/i,
      /^puntos\s+de\s+apoyo/i,
      /^rayones\s+en\s+visor/i,
      /^rotos\s+en\s+guantes/i,
      /^deformaciones/i,
      /^presenta\s+desgaste/i,
      /^corrosion\s+u\s+oxidacion/i,
      /^corrosion\s+en\s+partes/i,
      /^cuenta\s+con\s+la\s+etiqueta/i,
      /^se\s+protege\s+de\s+las\s+aristas/i,
      /^presencia\s+de\s+sustancias/i,
      // Campos espurios del extractor XLSX
      /^fila\s+\d+$/i,
      /^hoja$/i,
      /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      if (f.type === "topics-table") return true;
      return !alturaSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Definir los campos del módulo altura en orden.
    const alturaFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicHasDia?: boolean }> = [
      // Módulo 1: Datos generales.
      { label: "Fecha de realización de la inspección", type: "date" },
      { label: "Lugar de la inspección", type: "text", placeholder: "Lugar donde se realiza la inspección" },
      { label: "Área de trabajo a inspeccionar", type: "text", placeholder: "Área específica a inspeccionar" },
      // Módulo 2: Tabla SITUACIÓN O CONDICIÓN A INSPECCIONAR.
      // topics-table con 8 categorías y ~60 ítems, opciones SI/NO/PARCIAL/N/A.
      {
        label: "Situación o Condición a Inspeccionar",
        type: "topics-table",
        topicRevisadoOptions: ["SI", "NO", "PARCIAL", "N/A"],
        topicHasDia: false,
        defaultValue: JSON.stringify([
          {
            tema: "ARNÉS",
            aspectos: [
              { aspecto: "1.1 FIBRAS EXTERNAS CORTADAS, DESGASTADAS, DESGARRADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.2 CORTES O ROTURA DEL TEJIDO O COSTURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.3 GRIETAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.4 ESTIRAMIENTO EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.5 DETERIORO GENERAL", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.6 CORROSIÓN O DESGASTE POR EXPOSICIÓN A ÁCIDOS O PRODUCTOS QUÍMICOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.7 QUEMADURAS O FIBRAS DERRETIDAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.8 DECOLORACIÓN DEL MATERIAL", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.9 PRESENCIA DE MOHO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.10 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "COSTURAS",
            aspectos: [
              { aspecto: "2.1 CORTADURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.2 DESHILACHAMIENTO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.3 HILOS FALTANTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.4 QUEMADURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.5 EXPOSICIÓN A PRODUCTOS QUÍMICOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.6 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ARGOLLAS EN \"D\", ANILLOS, HEBILLAS Y REMACHES",
            aspectos: [
              { aspecto: "3.1 CON DEFORMACIONES O DESGASTE EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.2 PICADURAS, GRIETAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.3 DETERIORO GENERAL", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.4 DEFECTO DE FUNCIONAMIENTO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.5 CORROSIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.6 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ADAPTADOR DE ANCLAJE",
            aspectos: [
              { aspecto: "4.1 FIBRAS EXTERNAS CORTADAS, DESGASTADAS, DESGARRADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.2 CORTES O ROTURA DEL TEJIDO O COSTURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.3 AJUSTE DE LOS MOSQUETONES EN CIERRES DE SEGURIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.4 ESTIRAMIENTO EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.5 DESGASTE EXCESIVO O DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.6 PIEZAS FALTANTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.7 QUEMADURAS O FIBRAS DERRETIDAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.8 PRESENCIA DE MOHO Y/O CORROSIÓN EN PARTES METÁLICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.9 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESLINGA CON ABSORCIÓN DE IMPACTO",
            aspectos: [
              { aspecto: "5.1 FIBRAS EXTERNAS CORTADAS, DESGASTADAS, DESGARRADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.2 CORTES O ROTURA DEL TEJIDO O COSTURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.3 AJUSTE DE LOS MOSQUETONES EN CIERRES DE SEGURIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.4 ESTIRAMIENTO EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.5 DESGASTE EXCESIVO O DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.6 PIEZAS FALTANTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.7 QUEMADURAS O FIBRAS DERRETIDAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.8 PRESENCIA DE MOHO Y/O CORROSIÓN EN PARTES METÁLICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.9 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CINTURÓN DE POSICIONAMIENTO",
            aspectos: [
              { aspecto: "6.1 FIBRAS EXTERNAS CORTADAS, DESGASTADAS, DESGARRADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.2 CORTES O ROTURA DEL TEJIDO O COSTURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.3 AJUSTE DE LOS MOSQUETONES EN CIERRES DE SEGURIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.4 ESTIRAMIENTO EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.5 DESGASTE EXCESIVO O DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.6 PIEZAS FALTANTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.7 QUEMADURAS O FIBRAS DERRETIDAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.8 PRESENCIA DE MOHO Y/O CORROSIÓN EN PARTES METÁLICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.9 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "MOSQUETONES Y MANUSTOP",
            aspectos: [
              { aspecto: "7.1 DESGASTE EXCESIVO O DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.2 AJUSTE DE LOS MOSQUETONES EN CIERRES DE SEGURIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.3 GRIETAS O PICADURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.4 RESORTES (DETECTAR FALLAS)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.5 FRENO AUTOMÁTICO DE MANUSTOP (HACER PRUEBA)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.6 DETERIORO GENERAL", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.7 CORROSIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.8 PRESENCIA DE MOHO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.9 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CASCO, GAFAS, GUANTES",
            aspectos: [
              { aspecto: "8.1 PUNTOS DE APOYO DEL CASCO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.2 GRIETAS, PICADURAS EN CASCO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.3 QUEMADURAS EN CASCO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.4 RAYONES EN VISOR DE GAFAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.5 ROTOS EN GUANTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.6 OTROS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "LÍNEA DE VIDA",
            aspectos: [
              { aspecto: "9.1 DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.2 PICADURAS, GRIETAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.3 PRESENTA DESGASTE", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.4 CORROSIÓN U OXIDACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.5 FIBRAS EXTERNAS CORTADAS, DESGASTADAS, DESGARRADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.6 CORTES O ROTURA DEL TEJIDO O COSTURAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.7 AJUSTE DE LOS MOSQUETONES EN CIERRES DE SEGURIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.8 ESTIRAMIENTO EXCESIVO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.9 DEFORMACIONES (DOBLADURAS, ETC)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.10 QUEMADURAS O FIBRAS DERRETIDAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.11 PUNTOS O ÁREAS DURAS O BRILLANTES INDICAN DAÑO POR EXPOSICIÓN AL CALOR O A RADIACIÓN UV", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.12 CORROSIÓN EN PARTES METÁLICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.13 PRESENCIA DE MOHO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.14 PRESENCIA DE SUSTANCIAS QUÍMICAS EN PARTES METÁLICAS Y EN LAS REATAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.15 CUENTA CON LA ETIQUETA DE CERTIFICACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.16 SE PROTEGE DE LAS ARISTAS VIVAS DE MUROS (CONTACTO CON BORDES CONTUNDENTES)", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Módulo 3: Observaciones.
      { label: "Observaciones", type: "textarea", placeholder: "Observaciones de la inspección" },
      // Módulo 4: Tabla INSPECTORES (participants con NOMBRE/CÉDULA/CARGO/FIRMA).
      { label: "Inspectores", type: "participants", columns: ["Nombre", "Cédula", "Cargo", "Firma"] },
    ];

    // Añadir los campos modulares si no existen ya.
    for (const spec of alturaFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicHasDia: spec.topicHasDia,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.columns) {
          enriched[existingIdx].columns = spec.columns;
        }
        if (spec.topicRevisadoOptions) {
          enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        }
        if (spec.topicHasDia !== undefined) {
          enriched[existingIdx].topicHasDia = spec.topicHasDia;
        }
      }
    }

    // Reordenar los campos en el orden modular esperado.
    const alturaOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label).includes("fecha de realizacion"),
      (f) => normLbl(f.label).includes("lugar de la inspeccion"),
      (f) => normLbl(f.label).includes("area de trabajo"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("situacion o condicion"),
      (f) => normLbl(f.label) === "observaciones",
      (f) => f.type === "participants" && normLbl(f.label) === "inspectores",
    ];
    const alturaReordered: TemplateField[] = [];
    const alturaUsed = new Set<string>();
    for (const matcher of alturaOrderMatchers) {
      for (const f of enriched) {
        if (alturaUsed.has(f.id)) continue;
        if (matcher(f)) {
          alturaReordered.push(f);
          alturaUsed.add(f.id);
        }
      }
    }
    for (const f of enriched) {
      if (!alturaUsed.has(f.id)) {
        alturaReordered.push(f);
        alturaUsed.add(f.id);
      }
    }
    enriched = alturaReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIÓN DE HERRAMIENTAS MANUALES
  // ============================================================
  if (isHerramientas) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Extraer imágenes del XLSX y mapearlas a herramientas por fila.
    // Las herramientas están en filas 13-53 (1-indexed) = rows 12-52 (0-indexed).
    const imageMap = await extractXlsxImages(file);

    // Nombres de las 41 herramientas (del XLSX original).
    const toolNames = [
      "ZUNCHADORA", "ENSUNCHADORA", "PINZA VOLTIAMPERIMETRICA", "ROTOMARTILLO",
      "TALADRO", "PULIDORA", "EQUIPO SOLDADURA", "SEGUETA", "PISTOLA PORTASILICONA",
      "CORTAFRIO", "JUEGO LLAVES ALLEN", "PINZAS", "LLAVE DE EXPANSION", "RATCHET",
      "MARTILLO", "CEPILLO DE ACERO LATONADO", "DESTORNILLADOR DE ESTRIAS",
      "DESTORNILLADOR DE PALA", "LIMA TRIANGULAR", "PINZA PUNTA AGUDA", "TIJERAS",
      "LINTERNA MINERA", "ALICATE", "PERILLERO", "DADO 9 MM", "DADO 16 MM",
      "DADO # 15/16", "DADO # 13", "DADO # 3/4", "DADO # 24", "LLAVE MIXTA #13",
      "LLAVE MIXTA #14", "LLAVE MIXTA #24", "LLAVE MIXTA # 15/16", "LLAVE MIXTA # 19",
      "LLAVE MIXTA # 9/16", "LLAVE MIXTA # 3/4", "LLAVE MIXTA # 10", "LLAVE MIXTA # 12",
      "LLAVE MIXTA # 17", "MANILA DE 10 M",
    ];

    // Construir los aspectos con imágenes precargadas.
    const aspectos = toolNames.map((name, idx) => {
      const row = 12 + idx; // row 12 = tool 1 (0-indexed)
      const imagen = imageMap.get(row) || imageMap.get(row + 1) || undefined;
      return {
        aspecto: name,
        revisado: "",
        dia: "",
        observaciones: "",
        imagen,
      };
    });

    // Filtrar campos espurios.
    const herramientasSpurious = [
      /^codigo\s*:/i, /^version\s*:?/i, /^vigente\s+desde/i, /^pagina/i,
      /^inspeccion\s+de\s+herramientas/i, /^megalumbrados/i,
      /^ubicacion\s+o\s+area/i, /^responsable\s+de\s+la\s+inspeccion/i,
      /^fecha\s*:?\s*$/i, /^hora\s*:?\s*$/i, /^grupo\s+de\s+trabajo/i,
      /^items\s+de\s+calificacion/i, /^bueno\s*\(.*\).*malo/i,
      /^no\s+aplica/i, /^no$/i, /^na$/i, /^b$/i, /^m$/i,
      /^herramienta\s+a\s+revisar/i, /^ca$/i,
      /^lun$/i, /^mar$/i, /^mierc?\.?$/i, /^jue$/i, /^vier$/i, /^sab$/i,
      /^\d+$/i,
      /^en\s+caso\s+de\s+presentarse/i, /^punto\s+critico/i,
      /^observacion\s*:?\s*$/i,
      /^firma\s+de\s+quien\s+realiza/i, /^firma\s+o\s+nombre\s+del\s+trabajador/i,
      /^nota\s+importante/i,
      // Tool names (detected as fields by parser general)
      ...toolNames.map((n) => new RegExp("^" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")),
      // XLSX extractor artifacts
      /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "topics-table") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !herramientasSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Texto fijo de la nota importante.
    const notaText = "La inspección pre operacional debe realizarla el TRABAJADOR en compañía de un integrante de los siguientes grupos; COPASST, grupo de brigadas de emergencia o a quien la empresa determine para tal fin.";

    const herramientasFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; topicRevisadoOptions?: string[]; topicMultiDia?: boolean; topicHasImages?: boolean }> = [
      // Módulo 1: Datos generales.
      { label: "Ubicación o Área", type: "text", placeholder: "Ubicación o área de inspección" },
      { label: "Responsable de la Inspección", type: "text", placeholder: "Nombre del responsable" },
      { label: "Fecha", type: "date" },
      { label: "Hora", type: "time" },
      { label: "Grupo de Trabajo", type: "text", placeholder: "Grupo de trabajo" },
      // Módulo 2: HERRAMIENTA A REVISAR (topics-table con imágenes + BUENO/MALO/N/A + multi-día).
      {
        label: "Herramienta a Revisar",
        type: "topics-table",
        topicRevisadoOptions: ["BUENO", "MALO", "N/A"],
        topicMultiDia: true,
        topicHasImages: true,
        defaultValue: JSON.stringify([{ tema: "HERRAMIENTAS", aspectos }]),
      },
      // Sección: EN CASO DE PRESENTARSE DAÑOS.
      { label: "* Punto crítico que inhabilita la herramienta para operar", type: "textarea", placeholder: "Describa el punto crítico…" },
      { label: "Observación", type: "textarea", placeholder: "Observaciones…" },
      { label: "Firma de quien realiza la inspección", type: "signature" },
      { label: "Firma o nombre del trabajador", type: "signature" },
      // NOTA IMPORTANTE.
      { label: "Nota Importante", type: "notepad", defaultValue: notaText },
    ];

    // Añadir campos modulares.
    for (const spec of herramientasFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          topicRevisadoOptions: spec.topicRevisadoOptions,
          topicMultiDia: spec.topicMultiDia,
          topicHasImages: spec.topicHasImages,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
        if (spec.topicMultiDia !== undefined) enriched[existingIdx].topicMultiDia = spec.topicMultiDia;
        if (spec.topicHasImages !== undefined) enriched[existingIdx].topicHasImages = spec.topicHasImages;
      }
    }

    // Reordenar.
    const hOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "ubicacion o area",
      (f) => normLbl(f.label).includes("responsable de la inspeccion"),
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "hora",
      (f) => normLbl(f.label).includes("grupo de trabajo"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("herramienta a revisar"),
      (f) => normLbl(f.label).includes("punto critico"),
      (f) => normLbl(f.label) === "observacion",
      (f) => normLbl(f.label).includes("firma de quien realiza"),
      (f) => normLbl(f.label).includes("firma o nombre del trabajador"),
      (f) => normLbl(f.label).includes("nota importante"),
    ];
    const hReordered: TemplateField[] = [];
    const hUsed = new Set<string>();
    for (const matcher of hOrderMatchers) {
      for (const f of enriched) {
        if (hUsed.has(f.id)) continue;
        if (matcher(f)) { hReordered.push(f); hUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!hUsed.has(f.id)) { hReordered.push(f); hUsed.add(f.id); }
    }
    enriched = hReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIONES DE SEGURIDAD
  // ============================================================
  if (isSeguridad) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos espurios.
    const seguridadSpurious = [
      /^codigo\s*:/i, /^version\s*:?/i, /^fecha\s+de\s+vigencia/i,
      /^inspeccion\s+de\s+las\s+instalaciones/i,
      /^nombre\s+de\s+las\s+personas/i, /^fecha\s+de\s+realizacion/i,
      /^dia\s+.*mes.*ano/i, /^item$/i,
      /^infraestructura\s+de\s+la\s+organizacion/i,
      /^estructura\s+externa/i, /^estructura\s+interna/i,
      /^infraestructura\s+de\s+seguridad/i,
      /^orden\s+y\s+aseo\s+general/i,
      /^unidades\s+sanitarias/i,
      /^telecomunicaciones\s+y\s+sistema/i,
      /^maquinas\s+y\/o\s+equipos/i,
      /^gestion\s+ante\s+emergencias/i, /^gestion\s+ambiental/i,
      /^estado$/i, /^conforme$/i, /^no\s+conforme$/i, /^n\/?a$/i,
      /^observaciones\s*:?\s*$/i, /^indicar\s+area/i,
      /^\d+\.\d+\.?\s+/i, /^\d+\s+/i,
      /^fachada\s+externa/i, /^estado\s+del\s+piso/i,
      /^malla\s+de\s+cerramiento/i, /^estado\s+de\s+puertas/i,
      /^pintura\s+externa/i, /^ventanas\s*,?\s*vidrios/i,
      /^puertas\s+de\s+acceso/i, /^paredes\s+y\s+muros/i,
      /^area\s+de\s+cocineta/i, /^estado\s+de\s+banos/i,
      /^iluminacion$/i, /^estado\s+de\s+los\s+muebles/i,
      /^estado\s+de\s+escaleras/i,
      /^senalizacion\s+y\s+demarcacion/i, /^estado\s+de\s+ventilacion/i,
      /^almacenamiento\s+de\s+materiales/i,
      /^estado\s+y\s+funcionamiento\s+de\s+camaras/i,
      /^estado\s+y\s+funcionamiento\s+de\s+alarmas/i,
      /^funcionamiento\s+de\s+estado\s+de\s+la\s+sirena/i,
      /^estado\s+de\s+concertinas/i,
      /^puestos\s+de\s+trabajo/i, /^equipos\s+electronicos/i,
      /^residuos\s+ubicados/i, /^canecas\s+en\s+estado/i,
      /^implementos\s+de\s+aseo/i,
      /^piso\s+y\s+corredores/i, /^elementos\s+ordenados/i,
      /^muebles\s+y\s+estanterias/i, /^arrume/i,
      /^estado\s+fisico\s+de\s+las\s+unidades/i,
      /^existen\s+goteras/i, /^estado\s+y\s+desinfeccion/i,
      /^estado\s+de\s+los\s+equipos\s+de\s+computo/i,
      /^estado\s+de\s+lamparas/i, /^estado\s+de\s+breaker/i,
      /^estado\s+de\s+las\s+regletas/i, /^estado\s+de\s+acometidas/i,
      /^estado\s+de\s+tomacorriente/i,
      /^las\s+areas\s+de\s+trabajo/i, /^las\s+maquinas/i,
      /^estado\s+del\s+cableado/i, /^estado\s+de\s+la\s+planta/i,
      /^estado\s+del\s+equipo\s+de\s+aire/i,
      /^estado\s+de\s+botiquin/i, /^estado\s+de\s+la\s+camilla/i,
      /^estado\s+de\s+los\s+extintores/i, /^rutas\s+de\s+evacuacion/i,
      /^punto\s+de\s+encuentro/i, /^plan\s+de\s+emergencia/i,
      /^se\s+implementan\s+practicas/i,
      /^cuenta\s+con\s+contenedores/i,
      /^se\s+identifican\s+riesgos/i,
      /^representante\s+del\s+vigia/i,
      /^responsable\s+de\s+la\s+inspeccion\s*:?\s*$/i,
      // XLSX extractor artifacts
      /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "topics-table") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !seguridadSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    const seguridadFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; topicRevisadoOptions?: string[] }> = [
      // Módulo 1: Datos generales.
      { label: "Nombre de las personas que realizan la inspección", type: "text", placeholder: "Nombres de los inspectores" },
      { label: "Fecha de Realización de la Inspección", type: "date" },
      // Módulo 2: INFRAESTRUCTURA DE LA ORGANIZACIÓN (topics-table).
      {
        label: "Infraestructura de la Organización",
        type: "topics-table",
        topicRevisadoOptions: ["CONFORME", "NO CONFORME", "N/A"],
        defaultValue: JSON.stringify([
          {
            tema: "ESTRUCTURA EXTERNA",
            aspectos: [
              { aspecto: "1.1 FACHADA EXTERNA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.2 ESTADO DEL PISO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.3 MALLA DE CERRAMIENTO EXTERNO (JARDÍN LATERAL)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.4 ESTADO DE PUERTAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.5 PINTURA EXTERNA DE LAS INSTALACIONES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "1.7 VENTANAS, VIDRIOS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESTRUCTURA INTERNA ÁREA ADMINISTRATIVA EN GENERAL",
            aspectos: [
              { aspecto: "2.1 PUERTAS DE ACCESO, RECEPCIÓN Y/O OFICINAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.2 ESTADO DE PISOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.3 PAREDES Y MUROS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.4 ÁREA DE COCINETA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.5 ESTADO DE BAÑOS Y LAVAMANOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.7 ILUMINACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.8 ESTADO DE LOS MUEBLES Y SILLAS DE TRABAJO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "2.9 ESTADO DE ESCALERAS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ESTRUCTURA INTERNA ÁREA DE OPERACIONES EN GENERAL",
            aspectos: [
              { aspecto: "3.1 PAREDES Y MUROS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.2 TECHOS Y PISOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.3 SEÑALIZACIÓN Y DEMARCACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.4 ESTADO DE BAÑOS Y LAVAMANOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.5 ESTADO DE VENTILACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.6 ILUMINACIÓN", revisado: "", dia: "", observaciones: "" },
              { aspecto: "3.7 ESTADO DE ESCALERAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.5 ALMACENAMIENTO DE MATERIALES ES ADECUADO Y SEGURO", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "INFRAESTRUCTURA DE SEGURIDAD DE LA EMPRESA",
            aspectos: [
              { aspecto: "4.2 ESTADO Y FUNCIONAMIENTO DE CÁMARAS, CCTV", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.3 ESTADO Y FUNCIONAMIENTO DE ALARMAS Y SENSORES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.4 FUNCIONAMIENTO DE ESTADO DE LA SIRENA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "4.5 ESTADO DE CONCERTINAS, REJAS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ORDEN Y ASEO GENERAL",
            aspectos: [
              { aspecto: "5.1 PUESTOS DE TRABAJO LIBRE DE OBSTÁCULOS Y/O ELEMENTOS INNECESARIOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.2 EQUIPOS ELECTRÓNICOS LIBRES DE POLVO Y SUCIEDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.3 RESIDUOS UBICADOS EN LAS CANECAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.4 CANECAS EN ESTADO DE LIMPIEZA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.5 IMPLEMENTOS DE ASEO UBICADOS DE MANERA ORDENADA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.6 IMPLEMENTOS DE ASEO DEBIDAMENTE ROTULADOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.7 PISO Y CORREDORES LIBRES DE OBSTÁCULO Y EN ESTADO DE LIMPIEZA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.8 ELEMENTOS ORDENADOS EN ÁREAS COMUNES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.9 MUEBLES Y ESTANTERÍAS ORGANIZADAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.10 ARRUME SEGUROS Y ORDENADOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "5.11 ESCALERAS LIBRES DE OBSTÁCULOS", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "UNIDADES SANITARIAS EN GENERAL",
            aspectos: [
              { aspecto: "6.1 ESTADO FÍSICO DE LAS UNIDADES SANITARIAS (LAVAMANOS, SANITARIOS, DUCHAS, ÁREA DE DESAGÜES)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.2 EXISTEN GOTERAS O HUMEDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "6.3 ESTADO Y DESINFECCIÓN DE LOS TANQUES DE AGUA", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "TELECOMUNICACIONES Y SISTEMA INFORMÁTICO",
            aspectos: [
              { aspecto: "7.2 ESTADO DE LOS EQUIPOS DE CÓMPUTO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.5 ESTADO DE LÁMPARAS GENERALES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.6 ESTADO DE BREAKER", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.7 ESTADO DE LAS REGLETAS DE DISTRIBUCIÓN CABLEADO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.8 ESTADO DE ACOMETIDAS ELÉCTRICAS Y TELEFÓNICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "7.9 ESTADO DE TOMACORRIENTE (110V - 220V)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "MÁQUINAS Y/O EQUIPOS",
            aspectos: [
              { aspecto: "8.1 LAS ÁREAS DE TRABAJO SE ENCUENTRAN LIMPIAS DE DERRAMES DE ACEITE, AGUA U OTRAS SUSTANCIAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.2 LAS MÁQUINAS Y/O EQUIPOS ESTÁN LIBRES DE OBJETOS DISTINTOS A SU ACTIVIDAD", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.3 ESTADO DEL CABLEADO Y ACOMETIDAS ELÉCTRICAS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.4 ESTADO DE BREAKER, CONECTORES Y TOMACORRIENTE", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.5 ALMACENAMIENTO DE MATERIALES ES ADECUADO Y SEGURO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.6 ESTADO DE LA PLANTA ELÉCTRICA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "8.7 ESTADO DEL EQUIPO DE AIRE ACONDICIONADO", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "GESTIÓN ANTE EMERGENCIAS",
            aspectos: [
              { aspecto: "9.1 ESTADO DE BOTIQUÍN Y TELÉFONOS DE EMERGENCIA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.2 ESTADO DE LA CAMILLA RÍGIDA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.3 ESTADO DE LOS EXTINTORES, SEÑALIZADOS Y VIGENTES", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.4 RUTAS DE EVACUACIÓN Y SEÑALIZACIÓN EN GENERAL", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.5 PUNTO DE ENCUENTRO SEÑALIZADO", revisado: "", dia: "", observaciones: "" },
              { aspecto: "9.6 PLAN DE EMERGENCIA DISPONIBLE", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "GESTIÓN AMBIENTAL",
            aspectos: [
              { aspecto: "10.1 SE IMPLEMENTAN PRÁCTICAS PARA EL AHORRO DE AGUA Y ENERGÍA", revisado: "", dia: "", observaciones: "" },
              { aspecto: "10.2 CUENTA CON CONTENEDORES Y BOLSAS DE ACUERDO AL CÓDIGO DE COLORES ESTABLECIDOS PARA LA SEPARACIÓN EN LA FUENTE DE RESIDUOS", revisado: "", dia: "", observaciones: "" },
              { aspecto: "10.3 SE IDENTIFICAN RIESGOS AMBIENTALES", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // OBSERVACIONES GENERALES.
      { label: "Observaciones Generales", type: "textarea", placeholder: "Observaciones generales de la inspección" },
      // Firmas.
      { label: "Representante del Vigía SST y/o Empresa", type: "signature" },
      { label: "Responsable de la inspección", type: "signature" },
    ];

    // Añadir campos modulares.
    for (const spec of seguridadFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          topicRevisadoOptions: spec.topicRevisadoOptions,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
      }
    }

    // Reordenar.
    const sOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label).includes("nombre de las personas"),
      (f) => normLbl(f.label).includes("fecha de realizacion"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("infraestructura"),
      (f) => normLbl(f.label).includes("observaciones generales"),
      (f) => normLbl(f.label).includes("representante del vigia"),
      (f) => normLbl(f.label) === "responsable de la inspeccion",
    ];
    const sReordered: TemplateField[] = [];
    const sUsed = new Set<string>();
    for (const matcher of sOrderMatchers) {
      for (const f of enriched) {
        if (sUsed.has(f.id)) continue;
        if (matcher(f)) { sReordered.push(f); sUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!sUsed.has(f.id)) { sReordered.push(f); sUsed.add(f.id); }
    }
    enriched = sReordered;
  }

  // ============================================================
  // BLOQUE ENCUESTA DE PELIGRO
  // ============================================================
  if (isPeligro) {
    const normLbl = (s: string) =>
      s.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    // Filtrar campos espurios.
    const peligroSpurious = [
      /^encuesta\s+para\s+la\s+identificacion/i,
      /^codigo\s*:/i, /^version\s*:?/i, /^fecha\s+de\s+vigencia/i,
      /^fecha\s*:?\s*$/i, /^area\s*:?\s*$/i, /^proceso\s*:?\s*$/i,
      /^nombre\s+colaborador/i, /^cargo\s*:?\s*$/i,
      /^marque\s+en\s+la\s+casilla/i,
      /^peligros\s*\/\s*riesgo/i, /^si$/i,
      /^biologico$/i, /^psicosocial$/i, /^quimico$/i,
      /^fisicos$/i, /^biomecanico$/i, /^naturales$/i,
      /^condiciones\s+de\s+seguridad/i,
      // Items de peligros
      /^virus\s*,?\s*hongos/i,
      /^picaduras\s*-/i, /^salpicadura\s+de\s+fluidos/i,
      /^gestion\s+organizacional/i,
      /^caracteristicas\s+de\s+la\s+organizacion/i,
      /^caracteristicas\s+del\s+grupo/i,
      /^condiciones\s+de\s+la\s+tarea/i,
      /^jornada\s+de\s+trabajo/i,
      /^polvos\s+organicos/i, /^fibras$/i,
      /^liquidos\s*\(/i, /^gases\s+y\s+vapores/i,
      /^humos\s+metalicos/i, /^material\s+particulado/i,
      /^ruido\s*\(/i, /^iluminacion\s*\(/i,
      /^vibracion\s*\(/i, /^temperaturas\s+extremas/i,
      /^presion\s+atmosferica/i,
      /^radiaciones\s+ionizantes/i, /^radiaciones\s+no\s+ionizantes/i,
      /^postura\s*\(/i, /^esfuerzo$/i,
      /^movimiento\s+repetitivo/i, /^manipulacion\s+manual/i,
      /^sismo\s+y\s+terremoto/i, /^inundacion\s*,?\s*derrumbe/i,
      /^vendaval\s*,?\s+tormenta/i,
      /^mecanico\s*\(/i, /^electrico\s*\(/i,
      /^locativo\s*\(/i, /^tecnologico\s*\(/i,
      /^accidentes\s+de\s+transito/i,
      /^publicos\s*\(/i, /^trabajo\s+en\s+alturas/i,
      /^trabajo\s+en\s+espacios\s+confinados/i,
      /^ventilacion\s+inadecuada/i,
      /^orden\s+y\s+aseo$/i, /^caida\s+de\s+objetos/i,
      /^manejo\s+de\s+armas/i,
      /^otros\s+peligros/i,
      /^firma\s+del\s+responsable\s+de\s+la\s+encuesta/i,
      /^firma\s+del\s+participante\s+de\s+la\s+inspeccion/i,
      // XLSX extractor artifacts
      /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "topics-table") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !peligroSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    const peligroFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; topicRevisadoOptions?: string[] }> = [
      // Módulo 1: Datos generales.
      { label: "Fecha", type: "date" },
      { label: "Área", type: "text", placeholder: "Área de trabajo" },
      { label: "Proceso", type: "text", placeholder: "Proceso" },
      { label: "Nombre colaborador", type: "text", placeholder: "Nombre del colaborador" },
      { label: "Cargo", type: "text", placeholder: "Cargo del colaborador" },
      // Módulo 2: IDENTIFICACIÓN DE PELIGROS Y/O RIESGOS.
      {
        label: "Identificación de Peligros y/o Riesgos",
        type: "topics-table",
        topicRevisadoOptions: ["SI", "NO"],
        defaultValue: JSON.stringify([
          {
            tema: "BIOLÓGICO",
            aspectos: [
              { aspecto: "Virus, hongos, bacterias, parásitos, otros similares", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Picaduras - Mordeduras, rasguños de animales", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Salpicadura de fluidos corporales", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "PSICOSOCIAL",
            aspectos: [
              { aspecto: "Gestión organizacional (estilo de mando, pago, contratación, participación, inducción y capacitación, bienestar social, evaluación del desempeño, manejo de cambios)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Características de la organización del trabajo (comunicación, tecnología, organización del trabajo, demandas cualitativas y cuantitativas de la labor)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Características del grupo social del trabajo (relaciones, cohesión, calidad de interacciones, trabajo en equipo)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Condiciones de la tarea (Carga mental, contenido de la tarea, demandas emocionales, sistema de control, definición de roles, monotonía, otros)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Jornada de trabajo (pausas, trabajo nocturno, rotación, horas extras, descansos)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "QUÍMICO",
            aspectos: [
              { aspecto: "Polvos orgánicos e inorgánicos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Fibras", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Líquidos (nieblas y rocíos)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Gases y vapores", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Humos metálicos, no metálicos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Material particulado", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "FÍSICOS",
            aspectos: [
              { aspecto: "Ruido (impacto, intermitente, o continuo)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Iluminación (luz visible por exceso o deficiencia)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Vibración (cuerpo entero, o segmentaria)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Temperaturas extremas (calor, o frío)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Presión atmosférica (normal y ajustada)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Radiaciones ionizantes (rayos x, gama, beta, alfa)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Radiaciones no ionizantes (láser, ultravioleta, infrarroja, Radiofrecuencia, microondas)", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "BIOMECÁNICO",
            aspectos: [
              { aspecto: "Postura (prolongada, mantenida, forzada, antigravitacionales)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Esfuerzo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Movimiento repetitivo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Manipulación manual de cargas", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "NATURALES",
            aspectos: [
              { aspecto: "Sismo y terremoto", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Inundación, derrumbe, deslizamiento", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Vendaval, tormenta, granizada", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "CONDICIONES DE SEGURIDAD",
            aspectos: [
              { aspecto: "Mecánico (elementos o partes de máquinas, herramientas, equipos, piezas a trabajar, materiales proyectados sólidos o fluido)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Eléctrico (alta o baja tensión, estática)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Locativo (Sistemas y medios de Almacenamiento, superficies de trabajo irregularidades, deslizantes, con diferencia del nivel)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Tecnológico (explosión, fuga, derrame, incendio)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Accidentes de tránsito (por cualquier tipo de Movilidad)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Públicos (Robos, atracos, asaltos, atentados, desorden público, otro)", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Trabajo en Alturas", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Trabajo en espacios confinados", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Ventilación inadecuada", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Orden y aseo", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Caída de objetos", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Manejo de armas", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // OTROS PELIGROS / OBSERVACIONES.
      { label: "Otros Peligros / Observaciones", type: "textarea", placeholder: "Describa brevemente otros peligros relacionados con la tarea que usted realiza y que no se encuentren en el listado" },
      // Firmas.
      { label: "Responsable de la encuesta", type: "signature" },
      { label: "Participante de la inspección", type: "signature" },
    ];

    // Añadir campos modulares.
    for (const spec of peligroFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          topicRevisadoOptions: spec.topicRevisadoOptions,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
      }
    }

    // Reordenar.
    const pOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "area",
      (f) => normLbl(f.label) === "proceso",
      (f) => normLbl(f.label) === "nombre colaborador",
      (f) => normLbl(f.label) === "cargo",
      (f) => f.type === "topics-table" && normLbl(f.label).includes("identificacion de peligros"),
      (f) => normLbl(f.label).includes("otros peligros"),
      (f) => normLbl(f.label) === "responsable de la encuesta",
      (f) => normLbl(f.label) === "participante de la inspeccion",
    ];
    const pReordered: TemplateField[] = [];
    const pUsed = new Set<string>();
    for (const matcher of pOrderMatchers) {
      for (const f of enriched) {
        if (pUsed.has(f.id)) continue;
        if (matcher(f)) { pReordered.push(f); pUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!pUsed.has(f.id)) { pReordered.push(f); pUsed.add(f.id); }
    }
    enriched = pReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIÓN DE EPP
  // ============================================================
  if (isEpp) {
    const normLbl = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

    // Filtrar campos espurios.
    const eppSpurious = [
      /^fecha\s*:?\s*$/i, /^sede\s*:?\s*$/i,
      /^responsable\s+de\s+la\s+inspeccion/i, /^area\s+evaluada/i,
      /^elementos\s+a\s+inspeccionar/i,
      /^no$/i, /^nombre\s+del\s+trabajador/i, /^cedula/i, /^cargo\s*:?\s*$/i,
      /^proteccion\s+cabeza/i, /^careta/i, /^tipo\??$/i,
      /^proteccion\s+auditiva/i, /^orejeras/i, /^tapones/i,
      /^proteccion\s+respiratoria/i, /^respirador/i, /^mascara/i,
      /^proteccion\s+visual/i, /^gafas/i, /^lentes/i,
      /^proteccion\s+de\s+manos/i, /^guantes/i,
      /^proteccion\s+de\s+pies/i, /^botas/i, /^calzado/i,
      /^proteccion\s+contra\s+caidas/i, /^arnes/i, /^eslinga/i,
      /^ropa\s+de\s+trabajo/i, /^overol/i, /^camisa/i, /^pantalon/i,
      /^observaciones\s*:?\s*$/i,
      /^hallazgos\s+encontrados/i, /^recomendaciones/i,
      /^socializacion/i, /^decreto\s+1072/i,
      /^inspectores\s*:?\s*$/i, /^firma\s*:?\s*$/i,
      /^codigo\s*:/i, /^version\s*:?/i, /^fecha\s+de\s+vigencia/i,
      // XLSX extractor artifacts
      /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "epp-inspection-table") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !eppSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Categorías EPP predefinidas (basadas en el ejemplo del usuario).
    const eppCategoriesList = [
      "PROTECCIÓN CABEZA Y ROSTRO: Careta ¿Tipo?",
      "PROTECCIÓN CABEZA Y ROSTRO: Casco ¿Tipo?",
      "PROTECCIÓN AUDITIVA: Orejeras ¿Tipo?",
      "PROTECCIÓN AUDITIVA: Tapones ¿Tipo?",
      "PROTECCIÓN RESPIRATORIA: Respirador ¿Tipo?",
      "PROTECCIÓN RESPIRATORIA: Máscara ¿Tipo?",
      "PROTECCIÓN VISUAL: Gafas de seguridad",
      "PROTECCIÓN VISUAL: Lentes ¿Tipo?",
      "PROTECCIÓN DE MANOS: Guantes ¿Tipo?",
      "PROTECCIÓN DE PIES: Botas ¿Tipo?",
      "PROTECCIÓN DE PIES: Calzado dieléctrico",
      "PROTECCIÓN CONTRA CAÍDAS: Arnés ¿Tipo?",
      "PROTECCIÓN CONTRA CAÍDAS: Eslinga ¿Tipo?",
      "ROPA DE TRABAJO: Overol",
      "ROPA DE TRABAJO: Camisa",
      "ROPA DE TRABAJO: Pantalón",
    ];

    const socializacionText = "Por la presente damos constancia que fueron socializado los hallazgos de las inspecciones de los Elementos de Protección Personal, lo anterior se encuentra enmarcado en el Decreto 1072 de 2015 Art. 2.2.4.6.12";

    const eppFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; eppCategories?: string[] }> = [
      // Módulo 1: Datos generales.
      { label: "Fecha", type: "date" },
      { label: "Sede", type: "text", placeholder: "Sede" },
      { label: "Responsable de la Inspección", type: "text", placeholder: "Nombre del responsable" },
      { label: "Área Evaluada", type: "text", placeholder: "Área evaluada" },
      // Módulo 2: ELEMENTOS A INSPECCIONAR (epp-inspection-table).
      {
        label: "Elementos a Inspeccionar",
        type: "epp-inspection-table",
        eppCategories: eppCategoriesList,
        defaultValue: JSON.stringify([]),
      },
      // HALLAZGOS ENCONTRADOS / RECOMENDACIONES.
      { label: "Hallazgos Encontrados / Recomendaciones", type: "textarea", placeholder: "Describa los hallazgos y recomendaciones" },
      // SOCIALIZACIÓN (notepad editable).
      { label: "Socialización", type: "notepad", defaultValue: socializacionText },
      // Tabla INSPECTORES.
      { label: "Inspectores", type: "participants", columns: ["Nombre", "Cargo", "Firma"] },
    ];

    // Añadir campos modulares.
    for (const spec of eppFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          eppCategories: spec.eppCategories,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.columns) enriched[existingIdx].columns = spec.columns;
        if (spec.eppCategories) (enriched[existingIdx] as any).eppCategories = spec.eppCategories;
      }
    }

    // Reordenar.
    const eOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "sede",
      (f) => normLbl(f.label).includes("responsable de la inspeccion"),
      (f) => normLbl(f.label).includes("area evaluada"),
      (f) => f.type === "epp-inspection-table" && normLbl(f.label).includes("elementos a inspeccionar"),
      (f) => normLbl(f.label).includes("hallazgos encontrados"),
      (f) => normLbl(f.label) === "socializacion",
      (f) => f.type === "participants" && normLbl(f.label) === "inspectores",
    ];
    const eReordered: TemplateField[] = [];
    const eUsed = new Set<string>();
    for (const matcher of eOrderMatchers) {
      for (const f of enriched) {
        if (eUsed.has(f.id)) continue;
        if (matcher(f)) { eReordered.push(f); eUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!eUsed.has(f.id)) { eReordered.push(f); eUsed.add(f.id); }
    }
    enriched = eReordered;
  }

  // ============================================================
  // BLOQUE INSPECCIÓN DISPOSITIVOS DE EMERGENCIA
  // ============================================================
  if (isEmergencia) {
    const normLbl = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

    // Filtrar campos espurios.
    const emerSpurious = [
      /^fecha\s*:?\s*$/i, /^area\s*:?\s*$/i, /^proceso\s+evaluado/i,
      /^empresa\s*:?\s*$/i, /^inspector\s*:?\s*$/i,
      /^elementos\s+a\s+inspeccionar/i,
      /^area\s*\/\s*proceso/i, /^e$/i, /^s$/i, /^n\/?a$/i,
      /^fecha\s+de\s+vencimiento/i, /^observaciones\s*:?\s*$/i,
      /^verificacion\s+de\s+botiquin/i,
      /^elementos?\s*:?\s*$/i, /^unidades\s*:?\s*$/i,
      /^cantidad\s+recomendada/i, /^calificacion/i,
      /^botiquin\s+1/i, /^botiquin\s+2/i,
      /^cantidad\s+actual/i, /^fecha\s+de\s+vencimiento\s*\(si\s+aplica\)/i,
      /^estado$/i, /^bueno$/i, /^malo$/i, /^cumple\s*:?\s*$/i,
      /^si$/i, /^no$/i,
      // Items del botiquín
      /^guantes/i, /^tapabocas/i, /^esparadrapo/i, /^algodon/i,
      /^alcohol/i, /^yodo/i, /^curitas/i, /^tijeras/i,
      /^termometro/i, /^vendajes/i, /^gasas/i, /^torniquete/i,
      /^lubricante/i, /^solucion\s+salina/i, /^analgesico/i,
      /^antialergico/i, /^antiespasmodico/i,
      // Ubicaciones y señalizaciones
      /^ubicaciones\s+y\s+señalizacion/i,
      /^ubicacion\s+camilla/i, /^señalizacion\s*:?\s*$/i,
      /^inmovilizador/i, /^correa\s+de\s+ajuste/i,
      /^limpieza\s+general/i,
      // Señalización emergencia
      /^señalizacion\s+emergencia/i,
      /^descripcion\s+de\s+señalizacion/i,
      /^señalizacion\s+adecuada/i, /^ubicacion\s+adecuada/i,
      /^cantidad\s+adecuada/i,
      /^estado\s+punto\s+de\s+encuentro/i,
      /^estado\s+planos\s+de\s+evacuacion/i,
      // Firmas
      /^responsable\s+de\s+la\s+inspeccion/i,
      /^participante\s+de\s+la\s+inspeccion/i,
      /^codigo\s*:/i, /^version\s*:?/i, /^fecha\s+de\s+vigencia/i,
      /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "topics-table") return true;
      return !emerSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    const emerFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; topicRevisadoOptions?: string[] }> = [
      // Módulo 1: Datos generales.
      { label: "Fecha", type: "date" },
      { label: "Área", type: "text", placeholder: "Área" },
      { label: "Proceso Evaluado", type: "text", placeholder: "Proceso evaluado" },
      { label: "Empresa", type: "text", placeholder: "Empresa" },
      { label: "Inspector", type: "text", placeholder: "Nombre del inspector" },
      // Tabla 1: ELEMENTOS A INSPECCIONAR (topics-table con E/S/N/A).
      {
        label: "Elementos a Inspeccionar",
        type: "topics-table",
        topicRevisadoOptions: ["E", "S", "N/A"],
        defaultValue: JSON.stringify([
          {
            tema: "EXTINTORES",
            aspectos: [
              { aspecto: "Extintores portátiles — Ubicación y acceso", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Extintores portátiles — Vigencia y carga", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Extintores portátiles — Señalización", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Extintores rodantes — Ubicación y acceso", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Extintores rodantes — Vigencia y carga", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "SISTEMA DE DETECCIÓN Y ALARMA",
            aspectos: [
              { aspecto: "Detectores de humo — Funcionamiento", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Pulsadores de alarma — Estado y acceso", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Central de alarma — Funcionamiento", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Sirenas o altavoces — Funcionamiento", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "SISTEMA DE ROCIADORES (SPRINKLERS)",
            aspectos: [
              { aspecto: "Rociadores — Estado visual", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Válvulas de control — Acceso y estado", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Bomba de incendio — Funcionamiento", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "EQUIPOS DE PRIMEROS AUXILIOS",
            aspectos: [
              { aspecto: "Camillas — Estado y ubicación", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Botiquines de primeros auxilios — Estado", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Kit de quemaduras — Estado", revisado: "", dia: "", observaciones: "" },
            ],
          },
          {
            tema: "ILUMINACIÓN DE EMERGENCIA",
            aspectos: [
              { aspecto: "Luminarias de emergencia — Funcionamiento", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Luminarias de emergencia — Ubicación", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Letreros luminosos de salida — Funcionamiento", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Tabla 2: VERIFICACIÓN DE BOTIQUÍN TIPO A.
      {
        label: "Verificación de Botiquín Tipo A",
        type: "topics-table",
        topicRevisadoOptions: ["Bueno", "Malo"],
        defaultValue: JSON.stringify([
          {
            tema: "ELEMENTOS DEL BOTIQUÍN TIPO A",
            aspectos: [
              { aspecto: "Guantes de exploración (Par) — Unidades: 2 — Cantidad recomendada: 2", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Tapabocas (Unidades) — Unidades: 2 — Cantidad recomendada: 2", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Esparadrapo (Rollo) — Unidades: 1 — Cantidad recomendada: 1", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Algodón (Paquete) — Unidades: 1 — Cantidad recomendada: 1", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Alcohol antiséptico (ml) — Unidades: 100 — Cantidad recomendada: 100", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Yodo (ml) — Unidades: 50 — Cantidad recomendada: 50", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Curitas (Unidades) — Unidades: 10 — Cantidad recomendada: 10", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Tijeras (Unidades) — Unidades: 1 — Cantidad recomendada: 1", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Termómetro (Unidades) — Unidades: 1 — Cantidad recomendada: 1", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Vendaje (Rollo) — Unidades: 2 — Cantidad recomendada: 2", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Gasas (Paquete) — Unidades: 2 — Cantidad recomendada: 2", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Torniquete (Unidades) — Unidades: 1 — Cantidad recomendada: 1", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Solución salina (ml) — Unidades: 100 — Cantidad recomendada: 100", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Analgésico (Tabletas) — Unidades: 10 — Cantidad recomendada: 10", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Antialérgico (Tabletas) — Unidades: 5 — Cantidad recomendada: 5", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Tabla 3: UBICACIONES Y SEÑALIZACIONES.
      {
        label: "Ubicaciones y Señalizaciones",
        type: "topics-table",
        topicRevisadoOptions: ["Sí", "No", "N/A"],
        defaultValue: JSON.stringify([
          {
            tema: "UBICACIONES Y SEÑALIZACIONES",
            aspectos: [
              { aspecto: "Ubicación Camilla", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Señalización", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Inmovilizador", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Correa de Ajuste", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Limpieza General", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Tabla 4: SEÑALIZACIÓN EMERGENCIA.
      {
        label: "Señalización Emergencia",
        type: "topics-table",
        topicRevisadoOptions: ["Sí", "No"],
        defaultValue: JSON.stringify([
          {
            tema: "SEÑALIZACIÓN DE EMERGENCIA",
            aspectos: [
              { aspecto: "¿Señalización adecuada?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "¿Ubicación adecuada?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "¿Cantidad adecuada?", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Estado Punto de Encuentro", revisado: "", dia: "", observaciones: "" },
              { aspecto: "Estado Planos de Evacuación", revisado: "", dia: "", observaciones: "" },
            ],
          },
        ]),
      },
      // Firmas.
      { label: "Responsable de la Inspección", type: "signature" },
      { label: "Participante de la Inspección", type: "signature" },
    ];

    // Añadir campos modulares.
    for (const spec of emerFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          topicRevisadoOptions: spec.topicRevisadoOptions,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.topicRevisadoOptions) enriched[existingIdx].topicRevisadoOptions = spec.topicRevisadoOptions;
      }
    }

    // Reordenar.
    const emOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "area",
      (f) => normLbl(f.label).includes("proceso evaluado"),
      (f) => normLbl(f.label) === "empresa",
      (f) => normLbl(f.label) === "inspector",
      (f) => f.type === "topics-table" && normLbl(f.label).includes("elementos a inspeccionar"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("verificacion de botiquin"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("ubicaciones y señalizacion"),
      (f) => f.type === "topics-table" && normLbl(f.label).includes("señalizacion emergencia"),
      (f) => normLbl(f.label) === "responsable de la inspeccion",
      (f) => normLbl(f.label) === "participante de la inspeccion",
    ];
    const emReordered: TemplateField[] = [];
    const emUsed = new Set<string>();
    for (const matcher of emOrderMatchers) {
      for (const f of enriched) {
        if (emUsed.has(f.id)) continue;
        if (matcher(f)) { emReordered.push(f); emUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!emUsed.has(f.id)) { emReordered.push(f); emUsed.add(f.id); }
    }
    enriched = emReordered;
  }

  // ============================================================
  // BLOQUE ACTA DE RECIBIDO A SATISFACCIÓN
  // ============================================================
  if (isActaRecibido) {
    const normLbl = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

    // Filtrar campos espurios.
    const actaRSpurious = [
      /^codigo\s*:/i, /^version\s*:?/i, /^fecha\s+de\s+vigencia/i,
      /^gs-fr/i, /^acta\s+de\s+recibido/i,
      /^nombre\s+del\s+documento/i, /^nombre\s+y\s+apellido/i,
      /^cedula/i, /^cargo/i, /^firma/i,
      /^no$/i, /^fila\s+\d+$/i, /^hoja$/i, /^hoja:.*$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      if (f.type === "participants") return true;
      if (f.type === "rich-text") return true;
      if (f.type === "image" || f.type === "image-gallery") return true;
      return !actaRSpurious.some((rx) => rx.test(lbl));
    });
    enriched = enriched.filter((f) => f.type !== "image-gallery");

    // Texto de la socialización con formato HTML.
    const socializacionHtml = `<p>El presente documento tiene como propósito oficializar la socialización de las Funciones, roles y Responsabilidades frente al Sistema de Gestión de la Seguridad y Salud en el Trabajo, cumpliendo el rol como:</p><p>&nbsp;</p><p>La Alta Dirección de la empresa <strong>PROYECTOS BAMBOLE S.A.S</strong></p><p>&nbsp;</p><p><strong>HACE CONSTAR:</strong></p><p>&nbsp;</p><p>Que el día _____ de _____ de _____, se realizó a satisfacción la socialización sobre los roles y responsabilidades que tienen frente al _____, entendiendo a cabalidad cada una de estas y recibiendo copia física de la misma:</p>`;

    const actaRFields: Array<{ label: string; type: FieldType; defaultValue?: string; placeholder?: string; columns?: string[]; customPdfName?: boolean }> = [
      // Campo: Nombre del documento (para nombrar el PDF al guardar en Drive).
      { label: "Nombre del documento", type: "text", placeholder: "Nombre con el que se guardará el PDF", customPdfName: true },
      // Campo: Texto con formato (rich-text).
      { label: "Socialización", type: "rich-text", defaultValue: socializacionHtml },
      // Tabla de participantes.
      { label: "Participantes", type: "participants", columns: ["Nombre y Apellido", "Cédula", "Cargo", "Firma"] },
    ];

    // Añadir campos modulares.
    for (const spec of actaRFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          defaultValue: spec.defaultValue,
          placeholder: spec.placeholder,
          columns: spec.columns,
          customPdfName: spec.customPdfName,
        });
      } else {
        if (spec.defaultValue && !enriched[existingIdx].defaultValue) {
          enriched[existingIdx].defaultValue = spec.defaultValue;
        }
        if (spec.columns) enriched[existingIdx].columns = spec.columns;
        if (spec.customPdfName !== undefined) enriched[existingIdx].customPdfName = spec.customPdfName;
      }
    }

    // Reordenar.
    const arOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label).includes("nombre del documento"),
      (f) => f.type === "rich-text" && normLbl(f.label) === "socializacion",
      (f) => f.type === "participants" && normLbl(f.label) === "participantes",
    ];
    const arReordered: TemplateField[] = [];
    const arUsed = new Set<string>();
    for (const matcher of arOrderMatchers) {
      for (const f of enriched) {
        if (arUsed.has(f.id)) continue;
        if (matcher(f)) { arReordered.push(f); arUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!arUsed.has(f.id)) { arReordered.push(f); arUsed.add(f.id); }
    }
    enriched = arReordered;
  }

  // ============================================================
  // BLOQUE FORMATO DE ASISTENCIA A FORMACIÓN
  // ============================================================
  // Conserva la estructura del formato original:
  //   - Datos de la actividad: Tipo de actividad, Tema a tratar,
  //     Temática, Dirigido a, Lugar, Responsable de actividad,
  //     Fecha, Hora inicio, Hora fin, Firma (responsable).
  //   - Objetivo de la actividad (textarea).
  //   - Tabla de asistencia: N°, Nombre y Apellido, Cédula, Cargo, Firma.
  //   - SOPORTES: es un TÍTULO (no un campo de formulario); las fotos
  //     se cargan en un campo image-gallery y en el PDF quedan todas
  //     en una misma hoja con tamaño 5cm x 5cm.
  if (isAsistencia) {
    const normLbl = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

    // Filtrar campos espurios del parser general: las cabeceras del
    // DOCX (TIPO DE ACTIVIDAD, TEMA A TRATAR, etc.) se detectan como
    // campos individuales que NO queremos (los creamos específicamente
    // con las etiquetas correctas).
    const asistSpurious = [
      /^tipo\s+de\s+actividad$/i,
      /^tema\s+a\s+tratar$/i,
      /^tematica$/i,
      /^dirigido\s+a:?$/i,
      /^lugar$/i,
      /^responsable\s+de\s+actividad$/i,
      /^fecha$/i,
      /^hora\s+inicio$/i,
      /^hora\s+fin$/i,
      /^firma$/i,
      /^objetivo\s+de\s+la\s+acitivdad$/i,
      /^objetivo\s+de\s+la\s+actividad$/i,
      /^n\s*°$/i,
      /^nombre\s+y\s+apellido$/i,
      /^cedula$/i,
      /^cargo$/i,
      /^soportes$/i,
      /^foto\s*\d*$/i,
      /^no$/i,
      /^fila\s+\d+$/i,
    ];
    enriched = enriched.filter((f) => {
      const lbl = normLbl(f.label);
      // Conservar participants (se renombra a "Asistencia" más abajo).
      if (f.type === "participants") return true;
      // Descartar las imágenes individuales del parser general
      // (FOTO 1-4) y cualquier image-gallery: las fotos van en un
      // único campo "Soportes (fotos)" creado más abajo.
      if (f.type === "image" || f.type === "image-gallery") return false;
      // El resto de espurios (incluye FIRMA, SOPORTES, cabeceras de
      // datos y de la tabla de asistencia) se descartan: los creamos
      // específicamente con las etiquetas y tipos correctos.
      return !asistSpurious.some((rx) => rx.test(lbl));
    });

    // Conservar un único campo participants con las columnas correctas.
    // Si el parser general detectó varios, nos quedamos con el primero.
    const partsFields = enriched.filter((f) => f.type === "participants");
    if (partsFields.length > 1) {
      const keep = partsFields[0];
      keep.columns = ["Nombre y Apellido", "Cédula", "Cargo", "Firma"];
      keep.label = "Asistencia";
      enriched = enriched.filter((f) => f === keep || f.type !== "participants");
    } else if (partsFields.length === 1) {
      partsFields[0].columns = ["Nombre y Apellido", "Cédula", "Cargo", "Firma"];
      partsFields[0].label = "Asistencia";
    }

    // Campos modulares del formato, en el orden del documento original.
    const asistFields: Array<{ label: string; type: FieldType; placeholder?: string; columns?: string[]; maxImages?: number }> = [
      // Datos de la actividad. "Tipo de actividad" es un desplegable con
      // las actividades registradas en la sección de actividades.
      { label: "Tipo de actividad", type: "activity" },
      { label: "Tema a tratar", type: "text" },
      { label: "Temática", type: "text" },
      { label: "Dirigido a", type: "text" },
      { label: "Lugar", type: "text" },
      { label: "Responsable de actividad", type: "text" },
      { label: "Fecha", type: "date" },
      { label: "Hora inicio", type: "time" },
      { label: "Hora fin", type: "time" },
      { label: "Firma del responsable", type: "signature" },
      // Objetivo de la actividad.
      { label: "Objetivo de la actividad", type: "textarea" },
      // Tabla de asistencia.
      { label: "Asistencia", type: "participants", columns: ["Nombre y Apellido", "Cédula", "Cargo", "Firma"] },
      // Soportes: título en el PDF (no campo de formulario);
      // las fotos (máx. 4) se muestran en una misma hoja a 5cm x 5cm.
      { label: "Soportes (fotos)", type: "image-gallery", maxImages: 4 },
    ];

    for (const spec of asistFields) {
      const specNorm = normLbl(spec.label);
      const existingIdx = enriched.findIndex((f) => {
        if (f.type !== spec.type) return false;
        return normLbl(f.label) === specNorm;
      });
      if (existingIdx === -1) {
        enriched.push({
          id: crypto.randomUUID(),
          label: spec.label,
          type: spec.type,
          required: false,
          placeholder: spec.placeholder,
          columns: spec.columns,
          maxImages: spec.maxImages,
        });
      } else {
        if (spec.columns) enriched[existingIdx].columns = spec.columns;
        if (spec.maxImages) enriched[existingIdx].maxImages = spec.maxImages;
        if (spec.placeholder && !enriched[existingIdx].placeholder) {
          enriched[existingIdx].placeholder = spec.placeholder;
        }
      }
    }

    // Reordenar en el orden del documento original.
    const asOrderMatchers: Array<(f: TemplateField) => boolean> = [
      (f) => normLbl(f.label) === "tipo de actividad",
      (f) => normLbl(f.label) === "tema a tratar",
      (f) => normLbl(f.label) === "tematica",
      (f) => normLbl(f.label) === "dirigido a",
      (f) => normLbl(f.label) === "lugar",
      (f) => normLbl(f.label) === "responsable de actividad",
      (f) => normLbl(f.label) === "fecha",
      (f) => normLbl(f.label) === "hora inicio",
      (f) => normLbl(f.label) === "hora fin",
      (f) => normLbl(f.label) === "firma del responsable",
      (f) => normLbl(f.label).startsWith("objetivo de la ac"),
      (f) => f.type === "participants" && normLbl(f.label) === "asistencia",
      (f) => f.type === "image-gallery",
    ];
    const asReordered: TemplateField[] = [];
    const asUsed = new Set<string>();
    for (const matcher of asOrderMatchers) {
      for (const f of enriched) {
        if (asUsed.has(f.id)) continue;
        if (matcher(f)) { asReordered.push(f); asUsed.add(f.id); }
      }
    }
    for (const f of enriched) {
      if (!asUsed.has(f.id)) { asReordered.push(f); asUsed.add(f.id); }
    }
    enriched = asReordered;
  }

  return {
    fields: enriched,
    extractedText: text,
    source,
    warnings,
  };
}

/**
 * Extrae el contenido del texto entre el encabezado `headerLine` y el
 * siguiente encabezado de sección. Devuelve el texto unido por saltos de
 * línea, listo para usar como defaultValue de un campo "notepad".
 *
 * Ej: si el texto es:
 *   OBJETIVO DE LA REUNIÓN
 *   Verificación de los asistentes del comité y quórum
 *   Lectura del acta anterior
 *   DESARROLLO DE LA REUNIÓN
 *   ...
 *
 * Y `headerLine` = "OBJETIVO DE LA REUNIÓN", devuelve:
 *   "Verificación de los asistentes del comité y quórum\nLectura del acta anterior"
 */
function extractContentUntilNextHeader(
  lines: string[],
  headerLine: string,
  customStopPatterns?: RegExp[]
): string {
  // Normalizamos el header buscado
  const h = headerLine
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Patrones de cabeceras de sección comunes que detienen la extracción.
  // Cualquier línea que coincida con alguna de estas detiene el consumo.
  // Si se pasa customStopPatterns, se usan SOLO esos (sobrescriben los
  // por defecto). Útil para el notepad de Desarrollo, que debe continuar
  // hasta "Capacitación al Comité" sin detenerse en "Actividad".
  const STOP_PATTERNS: RegExp[] = customStopPatterns ?? [
    /^objetivo\s+de\s+la\s+reunion/i,
    /^desarrollo\s+de\s+la\s+reunion/i,
    /^evidencias\s+fotograf/i,
    /^proposiciones\s+y\s+varios/i,
    /^compromisos/i,
    /^verificacion\s+de\s+asistencia/i,
    /^seguimiento/i,
    /^capacitacion\s+al/i,
    /^tema$/i,
    /^actividad$/i,
    /^responsable$/i,
    /^estado$/i,
    /^mes\s+de\s+ejecucion/i,
    /^proxima\s+reunion/i,
    /^ccl\s*[-–]/i,
  ];

  // Buscar el índice de la línea que coincide con el header
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (ln === h || ln.startsWith(h)) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx === -1) return "";

  // Consumir líneas hasta encontrar un patrón de stop o hasta 80 líneas.
  const content: string[] = [];
  const maxLines = 80;
  let emptyStreak = 0;
  // Permitir hasta 7 líneas vacías consecutivas (en el DOCX original hay
  // muchos saltos de párrafo vacíos entre los párrafos de una sección).
  const maxEmptyStreak = 7;
  for (let i = startIdx; i < Math.min(startIdx + maxLines, lines.length); i++) {
    const line = lines[i].trim();
    if (!line) {
      emptyStreak++;
      if (emptyStreak >= maxEmptyStreak) break;
      continue;
    }
    emptyStreak = 0;
    // Si la línea coincide con un patrón de stop, terminamos.
    // Normalizamos la línea (sin tildes, lower) antes de probarla,
    // porque las regex de stop patterns están en formato normalizado.
    const lineNorm = line
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (STOP_PATTERNS.some((p) => p.test(line)) || STOP_PATTERNS.some((p) => p.test(lineNorm))) break;
    // Si la línea empieza con "X" (casilla marcada) la saltamos
    if (/^x$/i.test(line)) continue;
    content.push(line);
  }

  if (content.length === 0) return "";
  // Unir con saltos de línea. Limitar a 1500 chars para no inflar el JSON.
  const result = content.join("\n");
  return result.length > 1500 ? result.slice(0, 1500) + "…" : result;
}

// ============================================================
// Extracción de la tabla de Temas a tratar
// ============================================================

type TopicAspect = {
  aspecto: string;
  revisado: string; // "Sí" | "No" | "" (sin responder)
  observaciones: string;
};

type Topic = {
  tema: string;
  aspectos: TopicAspect[];
};

/**
 * Extrae la estructura jerárquica de temas y aspectos a partir del
 * texto extraído del DOCX.
 *
 * La estructura esperada en el DOCX es:
 *   Tema
 *   Aspecto para revisar
 *   Revisado
 *   Observaciones
 *   Clima intralaboral
 *   Evaluación de la percepción del ambiente laboral por parte de los trabajadores
 *   Análisis de las relaciones interpersonales entre compañeros de trabajo
 *   ...
 *   Comunicación y convivencia
 *   Verificación de prácticas de comunicación asertiva y manejo adecuado de conversaciones difíciles
 *   ...
 *
 * Heurística:
 *   - Las cabeceras "Tema", "Aspecto para revisar", "Revisado",
 *     "Observaciones" se saltan.
 *   - Las líneas que son nombres de tema (Clima intralaboral, Comunicación
 *     y convivencia, Acoso laboral, Gestión del CCL, etc.) inician un
 *     nuevo tema. Se detectan por ser cortas (<60 chars) y NO empezar
 *     con verbos típicos de aspectos ("Evaluación", "Análisis",
 *     "Revisión", "Identificación", "Verificación", "Seguimiento").
 *   - Las líneas largas o que empiezan con esos verbos son aspectos del
 *     tema actual.
 */
export function extractTopicsFromText(text: string): Topic[] {
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 0);

  // Cabeceras de columnas a ignorar
  const HEADER_RE = /^(tema|aspecto\s+para\s+revisar|item|[íi]tem|revisado|observaciones?)$/i;

  // Stop: cuando encontramos esta línea, terminamos la tabla de temas
  const STOP_RE = /^proposiciones\s+y\s+varios/i;

  // Verbos típicos al inicio de un aspecto (línea larga).
  // Incluimos "¿" para detectar preguntas del COPASST como aspectos.
  const ASPECT_VERB_RE = /^(\u00bf|evaluacion|analisis|revision|identificacion|verificacion|seguimiento|deteccion|revisión|análisis|identificación|verificación|seguimiento|detecci|se\s)/i;

  // Patrones de nombre de tema (líneas cortas que NO empiezan con verbos
  // de aspecto y NO son cabeceras ni stops)
  const KNOWN_TOPICS: RegExp[] = [
    /^clima\s+intralaboral/i,
    /^comunicacion\s+y\s+convivencia/i,
    /^acoso\s+laboral/i,
    /^gestion\s+del\s+ccl/i,
    /^gestion\s+de\s+riesgos/i,
    /^comunicacion\s+preventiva/i,
    /^accidentalidad/i,
    /^lecciones\s+aprendidas/i,
    /^ausentismo\s+y\s+salud/i,
  ];

  const topics: Topic[] = [];
  let currentTopic: Topic | null = null;
  let inTopicsSection = false;

  for (const line of lines) {
    // Detectar inicio de la tabla de temas (cuando vemos la cabecera "Tema")
    if (/^tema$/i.test(line) && !inTopicsSection) {
      inTopicsSection = true;
      continue;
    }

    if (!inTopicsSection) continue;

    // Stop al encontrar "Proposiciones y varios"
    if (STOP_RE.test(line)) break;

    // Saltar cabeceras de columnas
    if (HEADER_RE.test(line)) continue;

    // Saltar "X" (marcas de casilla)
    if (/^x$/i.test(line)) continue;

    // ¿Es un nombre de tema conocido?
    const isKnownTopic = KNOWN_TOPICS.some((rx) => rx.test(line));
    // ¿Es una línea corta que podría ser un tema?
    const isShortTopicCandidate =
      line.length <= 60 && !ASPECT_VERB_RE.test(line) && line.length > 3;

    if (isKnownTopic || isShortTopicCandidate) {
      // Heurística adicional: si la línea NO empieza con un verbo de aspecto
      // y es corta, asumimos que es un nuevo tema.
      // Pero para evitar falsos positivos, verificamos que la siguiente
      // línea (si existe) parezca un aspecto.
      // Como no podemos mirar la siguiente línea aquí fácilmente, lo
      // aceptamos si coincide con un tema conocido, o si la línea corta
      // no contiene verbos de acción.
      if (isKnownTopic || (isShortTopicCandidate && !ASPECT_VERB_RE.test(line))) {
        currentTopic = { tema: line, aspectos: [] };
        topics.push(currentTopic);
        continue;
      }
    }

    // Si llegamos aquí y hay un tema actual, es un aspecto
    if (currentTopic && line.length > 10) {
      currentTopic.aspectos.push({
        aspecto: line,
        revisado: "",
        observaciones: "",
      });
    }
  }

  // Si no se detectó ningún tema pero sí aspectos sueltos, agruparlos
  // en un tema "General" para no perder información.
  if (topics.length === 0) {
    const allAspects: TopicAspect[] = [];
    for (const line of lines) {
      if (HEADER_RE.test(line)) continue;
      if (STOP_RE.test(line)) break;
      if (/^x$/i.test(line)) continue;
      if (ASPECT_VERB_RE.test(line) && line.length > 10) {
        allAspects.push({
          aspecto: line,
          revisado: "",
          observaciones: "",
        });
      }
    }
    if (allAspects.length > 0) {
      topics.push({ tema: "General", aspectos: allAspects });
    }
  }

  return topics;
}

/**
 * Extrae el contenido de texto entre una cabecera de inicio y la primera
 * cabecera de stop que encuentre. Útil para secciones como "Capacitación
 * al CCL" o "Seguimiento y gestión del CCL" donde queremos preservar
 * el texto del DOCX como defaultValue de un campo notepad.
 *
 * @param text Texto completo del DOCX
 * @param startPatterns Patrones de cabecera de inicio (cualquiera coincide)
 * @param stopPatterns Patrones de cabecera de stop (la primera que coincida detiene)
 * @returns El texto entre el inicio y el stop, unido por saltos de línea.
 *          String vacío si no encuentra el inicio.
 */
function extractSectionContent(
  text: string,
  startPatterns: RegExp[],
  stopPatterns: RegExp[]
): string {
  if (!text) return "";
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim());

  // Normalizar patrones (sin tildes, lower) para comparación
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  // Buscar TODAS las ocurrencias de la cabecera de inicio. Para cada
  // una, extraeremos el contenido y nos quedaremos con el que tenga
  // más texto (la sección real, no una fila de tabla vacía).
  const startIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = norm(lines[i]);
    if (startPatterns.some((p) => p.test(lines[i])) || startPatterns.some((p) => p.test(ln))) {
      startIndices.push(i + 1);
    }
  }
  if (startIndices.length === 0) return "";

  // Para cada ocurrencia, extraer contenido y quedarse con el más largo
  let bestContent = "";
  const maxLines = 80;
  const maxEmptyStreak = 7;
  for (const startIdx of startIndices) {
    const content: string[] = [];
    let emptyStreak = 0;
    for (let i = startIdx; i < Math.min(startIdx + maxLines, lines.length); i++) {
      const line = lines[i].trim();
      if (!line) {
        emptyStreak++;
        if (emptyStreak >= maxEmptyStreak) break;
        continue;
      }
      emptyStreak = 0;
      const ln = norm(line);
      if (stopPatterns.some((p) => p.test(line)) || stopPatterns.some((p) => p.test(ln))) break;
      if (/^x$/i.test(line)) continue;
      content.push(line);
    }
    if (content.length === 0) continue;
    const result = content.join("\n");
    const trimmed = result.length > 2000 ? result.slice(0, 2000) + "…" : result;
    if (trimmed.length > bestContent.length) {
      bestContent = trimmed;
    }
  }
  return bestContent;
}

// ============================================================
// Actas (GS-FR-06): helpers de valores dinámicos y normalización
// de plantillas ya guardadas
// ============================================================

/** Mes/año actual en formato YYYY-MM (para input type="month"). */
export function getCurrentMonthValue(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Mes/año siguiente al actual en formato YYYY-MM. */
export function getNextMonthValue(): string {
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Normaliza EN MEMORIA los campos de una plantilla de Acta (CCL/COPASST/
 * VIGÍA SST) ya guardada, para que las mejoras nuevas apliquen sin tener
 * que volver a subir el DOCX:
 *   - Participants: la columna "Asistió" se diligencia con lista
 *     desplegable SI/NO.
 *   - Activities-table: las filas sin responsable reciben el responsable
 *     asignado en el formato original (según el comité).
 * Devuelve los campos sin cambios si la plantilla no es un acta.
 */
export function normalizeActaFields(fields: TemplateField[]): TemplateField[] {
  // Señal de acta: algún campo participants con columna "Asistió".
  const isActa = fields.some(
    (f) =>
      f.type === "participants" &&
      (f.columns ?? []).some((c) => normalizeLabel(c).includes("asistio"))
  );
  if (!isActa) return fields;

  const actaResponsables: Record<string, Record<string, string>> = {
    ccl: {
      "proxima reunion del ccl": "CCL / Soluciones Integrales R&S SAS",
      "seguimiento a la vigencia de los integrantes del ccl": "Soluciones Integrales R&S SAS",
      "capacitacion al ccl": "CCL / Soluciones Integrales R&S SAS",
      "seguimiento a los casos de acoso laboral": "CCL / Soluciones Integrales R&S SAS",
      "proponer acciones preventivas": "CCL / Soluciones Integrales R&S SAS",
      "seguimiento a proposiciones y varios": "CCL / Soluciones Integrales R&S SAS",
    },
    copasst: {
      "proxima reunion del copasst": "COPASST / Soluciones Integrales R&S SAS",
      "seguimiento a la vigencia de los integrantes del comite": "COPASST / Soluciones Integrales R&S SAS",
      "capacitacion al copasst": "COPASST / Soluciones Integrales R&S SAS",
      "registro de indicadores 0312 vigencia 2026": "Soluciones Integrales R&S SAS",
    },
    vigia: {},
  };

  const isCopasst = fields.some((f) => {
    if (f.type !== "activities-table" || !f.defaultValue) return false;
    try {
      const rows = JSON.parse(f.defaultValue) as Array<{ actividad?: string }>;
      return rows.some((r) => /copasst/i.test(r?.actividad ?? ""));
    } catch {
      return false;
    }
  });
  const isVigia = fields.some((f) => {
    if (f.type !== "activities-table" || !f.defaultValue) return false;
    try {
      const rows = JSON.parse(f.defaultValue) as Array<{ actividad?: string }>;
      return rows.some((r) => /vig[ií]a\s+sst/i.test(r?.actividad ?? ""));
    } catch {
      return false;
    }
  });
  const committeeKey = isVigia ? "vigia" : isCopasst ? "copasst" : "ccl";

  return fields.map((f) => {
    if (f.type === "participants") {
      const alreadySelects = (f.participantColumnSelects?.["Asistió"] ?? []).length > 0;
      if (alreadySelects) return f;
      return {
        ...f,
        participantColumnSelects: {
          ...(f.participantColumnSelects ?? {}),
          "Asistió": ["SI", "NO"],
        },
      };
    }
    if (f.type === "activities-table" && f.defaultValue) {
      try {
        const rows = JSON.parse(f.defaultValue) as Array<Record<string, string>>;
        if (!Array.isArray(rows)) return f;
        const mapping = actaResponsables[committeeKey];
        const upgraded = rows.map((r) => {
          const key = String(r?.actividad ?? "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-z0-9]+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
          const responsable = mapping[key] ?? "";
          if (!responsable || (r.responsable ?? "").trim()) return r;
          return { ...r, responsable };
        });
        return { ...f, defaultValue: JSON.stringify(upgraded) };
      } catch {
        return f;
      }
    }
    return f;
  });
}
