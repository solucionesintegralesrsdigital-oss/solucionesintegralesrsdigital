// ============================================================
// Generador de PDF a partir de una plantilla DOCX
// ------------------------------------------------------------
// PRESERVA EL DISEÑO ORIGINAL del documento subido:
//   1. Convierte el DOCX a HTML con mammoth (preserva tablas,
//      párrafos, encabezados, imágenes, listas).
//   2. Inyecta los valores diligenciados en el HTML, justo
//      después de la etiqueta correspondiente (búsqueda por
//      texto normalizado: sin acentos, sin mayúsculas, sin ":").
//   3. Para tablas de participantes, encuentra la tabla cuyo
//      encabezado coincide con las columnas del campo y le
//      agrega las filas diligenciadas.
//   4. Para firmas/fotos, inserta un <img> con la imagen.
//   5. Aplica CSS tipo formulario (bordes azules, encabezado
//      de tabla con fondo, padding, etc.) para que el resultado
//      se vea estructurado y profesional.
//   6. Renderiza el HTML final a un PDF multi-página A4 usando
//      html2canvas + jsPDF.
//
// NO guarda copia del documento original: solo se produce y
// sube el PDF resultante con los valores diligenciados.
// ============================================================

import type { DocumentTemplate, FormSubmission, TemplateField } from "./types";

/**
 * Genera un PDF que conserva el diseño del DOCX original, con
 * los valores del formulario inyectados en sus posiciones.
 *
 * Devuelve { content: base64, dataUrl } o null si no se pudo generar.
 */
export async function generateFilledPdfFromDocx(
  template: DocumentTemplate,
  submission: FormSubmission
): Promise<{ content: string; dataUrl: string } | null> {
  try {
    // 1. DOCX → HTML con mammoth
    const mammoth: any = await import("mammoth");
    const arrayBuffer = dataUrlToArrayBuffer(template.fileDataUrl);
    let result;
    try {
      result = await mammoth.convertToHtml({ arrayBuffer });
    } catch {
      result = await mammoth.convertToHtml({ buffer: arrayBuffer });
    }
    const html = result?.value || "";
    if (!html.trim()) return null;

    // 2. Parsear el HTML a un documento DOM para manipularlo
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<div id="rs-root">${html}</div>`,
      "text/html"
    );
    const root = doc.getElementById("rs-root");
    if (!root) return null;

    // 3. Inyectar los valores de cada campo junto a su etiqueta
    for (const field of template.fields) {
      const value = submission.data[field.id] ?? "";
      if (!value) continue;
      injectFieldValue(root, field, value);
    }

    // 4. Crear contenedor temporal oculto con CSS tipo formulario
    const container = document.createElement("div");
    container.id = "rs-pdf-container";
    container.style.position = "fixed";
    container.style.left = "-99999px";
    container.style.top = "0";
    container.style.width = "794px"; // A4 @ 96dpi
    container.style.padding = "28px 36px";
    container.style.background = "#ffffff";
    container.style.color = "#000000";
    container.style.fontFamily =
      "'Calibri', 'Arial', 'Helvetica', sans-serif";
    container.style.fontSize = "10.5pt";
    container.style.lineHeight = "1.4";
    container.style.boxSizing = "border-box";
    container.innerHTML = `
      <style>${getFormStyles()}</style>
      ${root.innerHTML}
    `;
    document.body.appendChild(container);

    try {
      // 5. Renderizar el contenedor a canvas con html2canvas
      await import("html2canvas");
      const html2canvasFn = (window as any).html2canvas;
      if (typeof html2canvasFn !== "function") {
        console.error("[docx-fill-pdf] html2canvas no disponible");
        return null;
      }

      const canvas = await html2canvasFn(container, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: 794,
      });

      // 6. Convertir canvas → PDF multi-página con jsPDF
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({
        unit: "pt",
        format: "a4",
        compress: true,
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let heightLeft = imgHeight;
      let position = 0;
      const imgData = canvas.toDataURL("image/jpeg", 0.92);

      pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }

      const pdfBytes = pdf.output("arraybuffer");
      const base64 = arrayBufferToBase64(pdfBytes);
      return {
        content: base64,
        dataUrl: `data:application/pdf;base64,${base64}`,
      };
    } finally {
      // Siempre limpiar el contenedor del DOM
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  } catch (err) {
    console.error("[generateFilledPdfFromDocx] error:", err);
    return null;
  }
}

// ============================================================
// Inyección de valores en el HTML
// ============================================================

/**
 * Busca nodos de texto cuyo contenido coincide con la etiqueta
 * del campo (normalizado) e inserta el valor justo después.
 */
function injectFieldValue(
  root: HTMLElement,
  field: TemplateField,
  value: string
): void {
  // Caso especial: participantes → encontrar la tabla con
  // encabezados que coincidan con field.columns
  if (field.type === "participants") {
    const table = findParticipantsTable(root, field);
    if (table) {
      injectParticipantsIntoTable(table, value, field);
      return;
    }
    // Si no encontramos la tabla, crear una al final del documento
    const newTable = buildParticipantsTable(field, value);
    if (newTable) {
      root.appendChild(newTable);
    }
    return;
  }

  // Para el resto de tipos, buscar la etiqueta en los nodos de texto
  const matches = findLabelTextNode(root, field.label);
  if (matches.length === 0) return;

  // Usar la primera coincidencia para no duplicar
  const textNode = matches[0];
  const parent = textNode.parentElement;
  if (!parent) return;

  // Insertar el valor después del texto de la etiqueta
  if (field.type === "signature" || field.type === "image") {
    if (value.startsWith("data:image/")) {
      const wrap = document.createElement("span");
      wrap.className = "rs-injected-img";
      wrap.style.display = "inline-block";
      wrap.style.verticalAlign = "middle";
      wrap.style.marginLeft = "10px";

      const img = document.createElement("img");
      img.src = value;
      img.style.maxWidth = field.type === "signature" ? "180px" : "260px";
      img.style.maxHeight = field.type === "signature" ? "55px" : "110px";
      img.style.display = "inline-block";
      wrap.appendChild(img);
      parent.appendChild(wrap);
    } else {
      appendTextValue(parent, value);
    }
  } else {
    appendTextValue(parent, value);
  }
}

/**
 * Inserta un span con el valor del texto después de la etiqueta.
 */
function appendTextValue(parent: HTMLElement, value: string): void {
  const span = document.createElement("span");
  span.className = "rs-filled-value";
  span.textContent = " " + value;
  // Salto de línea si el valor es muy largo
  if (value.length > 40) {
    span.style.display = "block";
    span.style.marginTop = "2px";
    span.style.marginLeft = "8px";
  }
  parent.appendChild(span);
}

/**
 * Busca nodos de texto cuyo contenido (normalizado) contiene
 * la etiqueta del campo (normalizada).
 */
function findLabelTextNode(
  root: HTMLElement,
  label: string
): Text[] {
  const norm = normalizeText(label);
  if (!norm) return [];

  const matches: Text[] = [];
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode(node: Text) {
        const text = node.nodeValue || "";
        const normText = normalizeText(text);
        if (!normText) return NodeFilter.FILTER_REJECT;
        // Coincidencia exacta o que la etiqueta sea una subcadena
        if (
          normText === norm ||
          normText.includes(norm) ||
          // Permitir que la etiqueta termine con ":" o "."
          normText.replace(/[:.]+$/g, "") === norm
        ) {
          return NodeFilter.FILTER_ACCEPT;
        }
        return NodeFilter.FILTER_REJECT;
      },
    }
  );
  let n: Node | null;
  while ((n = walker.nextNode())) {
    matches.push(n as Text);
  }
  return matches;
}

/**
 * Normaliza un texto para comparación: minúsculas, sin acentos,
 * sin signos de puntuación finales, sin espacios extra.
 */
function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ============================================================
// Tabla de participantes
// ============================================================

/**
 * Busca en el HTML una tabla cuyas celdas de encabezado coincidan
 * (parcialmente, normalizado) con las columnas del campo.
 */
function findParticipantsTable(
  root: HTMLElement,
  field: TemplateField
): HTMLTableElement | null {
  const columns = field.columns ?? [];
  if (columns.length === 0) return null;

  const normColumns = columns.map(normalizeText).filter(Boolean);
  if (normColumns.length === 0) return null;

  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    // Tomar la primera fila como encabezado (las tablas DOCX de
    // mammoth no siempre generan <thead>).
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const cells = Array.from(firstRow.querySelectorAll("td, th"));
    const cellTexts = cells.map(
      (c) => normalizeText(c.textContent || "")
    );
    // Contar cuántas columnas del campo están presentes
    let matchCount = 0;
    for (const col of normColumns) {
      if (cellTexts.some((t) => t.includes(col) || col.includes(t))) {
        matchCount++;
      }
    }
    // Si al menos el 50% de las columnas coinciden, considerar match
    if (matchCount >= Math.ceil(normColumns.length / 2)) {
      return table;
    }
  }
  return null;
}

/**
 * Inyecta las filas de participantes en la tabla encontrada.
 * Conserva las filas existentes con contenido y reemplaza
 * las vacías (típicas líneas en blanco para diligenciar).
 */
function injectParticipantsIntoTable(
  table: HTMLTableElement,
  value: string,
  field: TemplateField
): void {
  const rows = parseParticipants(value);
  if (rows.length === 0) return;

  const columns = field.columns ?? [];

  // Asegurar que la tabla tenga thead/tbody
  let tbody = table.querySelector("tbody");
  if (!tbody) {
    tbody = document.createElement("tbody");
    // Mover filas existentes al tbody
    const existingRows = Array.from(table.querySelectorAll("tr"));
    let headerMoved = false;
    for (const tr of existingRows) {
      if (!headerMoved) {
        // La primera fila es el encabezado → crear thead
        let thead = table.querySelector("thead");
        if (!thead) {
          thead = document.createElement("thead");
          table.insertBefore(thead, table.firstChild);
        }
        thead.appendChild(tr);
        headerMoved = true;
      } else {
        tbody!.appendChild(tr);
      }
    }
    table.appendChild(tbody);
  }

  // Eliminar filas vacías (para diligenciar) existentes
  const existingRows = Array.from(tbody.querySelectorAll("tr"));
  for (const tr of existingRows) {
    const text = (tr.textContent || "").replace(/\s/g, "");
    if (text.length < 2) {
      tr.remove();
    }
  }

  // Agregar las filas diligenciadas
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const col of columns) {
      const td = document.createElement("td");
      const key = findMatchingKey(row, col);
      const cellValue = key ? row[key] : "";

      if (/firma|signature|rubrica|r[uú]brica/i.test(col)) {
        if (cellValue && cellValue.startsWith("data:image/")) {
          const img = document.createElement("img");
          img.src = cellValue;
          img.style.maxWidth = "90px";
          img.style.maxHeight = "32px";
          img.style.display = "inline-block";
          td.appendChild(img);
        } else if (cellValue) {
          td.textContent = cellValue;
        } else {
          td.innerHTML = "&nbsp;";
        }
      } else {
        td.textContent = cellValue || "";
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
}

/**
 * Construye una tabla de participantes nueva (cuando no se
 * encontró una existente en el HTML).
 */
function buildParticipantsTable(
  field: TemplateField,
  value: string
): HTMLTableElement | null {
  const rows = parseParticipants(value);
  if (rows.length === 0) return null;
  const columns = field.columns ?? [];
  if (columns.length === 0) return null;

  const table = document.createElement("table");
  table.className = "rs-participants-table";

  // Encabezado
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const col of columns) {
    const th = document.createElement("th");
    th.textContent = col;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  // Filas
  const tbody = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const col of columns) {
      const td = document.createElement("td");
      const key = findMatchingKey(row, col);
      const cellValue = key ? row[key] : "";

      if (/firma|signature|rubrica|r[uú]brica/i.test(col)) {
        if (cellValue && cellValue.startsWith("data:image/")) {
          const img = document.createElement("img");
          img.src = cellValue;
          img.style.maxWidth = "90px";
          img.style.maxHeight = "32px";
          td.appendChild(img);
        } else {
          td.textContent = cellValue || "";
        }
      } else {
        td.textContent = cellValue || "";
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);

  return table;
}

/**
 * Encuentra la llave en el objeto row que coincide con la
 * columna (por texto normalizado).
 */
function findMatchingKey(
  row: Record<string, string>,
  col: string
): string | null {
  const normCol = normalizeText(col);
  if (!normCol) return null;
  // Coincidencia exacta
  for (const key of Object.keys(row)) {
    if (normalizeText(key) === normCol) return key;
  }
  // Coincidencia parcial
  for (const key of Object.keys(row)) {
    const nk = normalizeText(key);
    if (nk.includes(normCol) || normCol.includes(nk)) return key;
  }
  return null;
}

function parseParticipants(value: string): Record<string, string>[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r) => r && typeof r === "object" && !Array.isArray(r)
    ) as Record<string, string>[];
  } catch {
    return [];
  }
}

// ============================================================
// CSS tipo formulario profesional
// ============================================================

function getFormStyles(): string {
  return `
    /* Reset y tipografía base */
    * { box-sizing: border-box; }
    body, div, p, span, td, th, h1, h2, h3, h4, h5, h6, li {
      font-family: 'Calibri', 'Arial', 'Helvetica', sans-serif;
    }

    /* Encabezados */
    h1 {
      font-size: 15pt;
      color: #1a3a5c;
      text-align: center;
      margin: 6px 0 10px 0;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    h2 {
      font-size: 13pt;
      color: #1a3a5c;
      margin: 12px 0 6px 0;
      font-weight: bold;
    }
    h3 {
      font-size: 11.5pt;
      color: #1a3a5c;
      margin: 10px 0 4px 0;
      font-weight: bold;
    }
    h4, h5, h6 {
      font-size: 10.5pt;
      color: #2a4a6c;
      margin: 8px 0 4px 0;
      font-weight: bold;
    }
    p {
      margin: 4px 0;
      line-height: 1.45;
    }

    /* Tablas: estilo formulario con bordes azules */
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 8px 0 12px 0;
      font-size: 10pt;
      page-break-inside: avoid;
    }
    td, th {
      border: 1px solid #4a90e2;
      padding: 5px 7px;
      vertical-align: middle;
      word-wrap: break-word;
    }
    th {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
      font-size: 9.5pt;
      letter-spacing: 0.3px;
    }
    /* Primera fila aunque sea <td> también se vea como encabezado */
    table thead td {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
    }

    /* Filas alternadas para legibilidad */
    tbody tr:nth-child(even) {
      background-color: #f5f9ff;
    }

    /* Valores inyectados: resaltado sutil */
    .rs-filled-value {
      background-color: #fff7c5;
      border-bottom: 1px dotted #999;
      padding: 0 3px;
      font-weight: 500;
      color: #1a1a1a;
      border-radius: 2px;
    }
    .rs-injected-img {
      display: inline-block;
    }

    /* Imágenes: que no se desborden */
    img {
      max-width: 100%;
      height: auto;
    }

    /* Listas */
    ul, ol {
      margin: 4px 0 8px 0;
      padding-left: 22px;
    }
    li {
      margin: 2px 0;
    }

    /* Celdas vacías: mostrar como línea punteada para diligenciar */
    td:empty::before {
      content: "\\00a0";
    }
  `;
}

// ============================================================
// Utilidades
// ============================================================

function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let s = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    s += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(s);
}
