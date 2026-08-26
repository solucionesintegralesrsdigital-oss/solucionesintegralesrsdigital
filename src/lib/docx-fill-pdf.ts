// ============================================================
// Generador de PDF a partir de una plantilla DOCX
// ------------------------------------------------------------
// PRESERVA EL DISEÑO ORIGINAL del documento subido:
//   1. Convierte el DOCX a HTML con mammoth (preserva tablas,
//      párrafos, encabezados, imágenes, listas).
//   2. Inyecta los valores diligenciados en el HTML, en las
//      celdas vacías que siguen a cada etiqueta. Para ello
//      calcula posiciones de columna (acumulando colspan) y
//      ubica la celda destino correcta.
//   3. Para campos tipo "select" (p.ej. TIPO DE ACTIVIDAD con
//      opciones Capacitación/Socialización/Charla/Pausa Activa/
//      Otro), marca la opción seleccionada con ✓ y resaltado.
//   4. Para tablas de participantes, encuentra la fila de
//      encabezado (N° | NOMBRE | CEDULA | CARGO | FIRMA) y
//      agrega las filas diligenciadas al final.
//   5. Para firmas, inserta un <img> con la imagen.
//   6. Aplica CSS tipo formulario (bordes azules, encabezado
//      de tabla con fondo, padding, etc.) para que el resultado
//      se vea estructurado y profesional.
//   7. Renderiza el HTML final a un PDF multi-página A4 usando
//      html2canvas + jsPDF.
//
// NO guarda copia del documento original: solo se produce y
// sube el PDF resultante con los valores diligenciados.
// ============================================================

import type { DocumentTemplate, FormSubmission, TemplateField, HeaderConfig } from "./types";

/**
 * Genera un PDF que conserva el diseño del DOCX original, con
 * los valores del formulario inyectados en sus posiciones.
 *
 * Si se provee `headerConfig`, se dibuja un encabezado de 3 columnas
 * (logo + título + metadata) al principio de TODAS las páginas.
 *
 * Devuelve { content: base64, dataUrl } o null si no se pudo generar.
 */
export async function generateFilledPdfFromDocx(
  template: DocumentTemplate,
  submission: FormSubmission,
  headerConfig?: HeaderConfig
): Promise<{ content: string; dataUrl: string } | null> {
  const LOG_PREFIX = "[docx-fill-pdf]";
  console.log(LOG_PREFIX, "=== INICIO generateFilledPdfFromDocx ===");
  console.log(LOG_PREFIX, "Template:", {
    id: template.id,
    name: template.name,
    fileName: template.fileName,
    mimeType: template.mimeType,
    fileSize: template.fileSize,
    fileDataUrlLength: template.fileDataUrl?.length ?? 0,
    fieldsCount: template.fields?.length ?? 0,
  });
  console.log(LOG_PREFIX, "Submission:", {
    id: submission.id,
    dataKeys: Object.keys(submission.data ?? {}),
    dataValues: Object.entries(submission.data ?? {}).map(([k, v]) => ({
      key: k,
      valuePreview: typeof v === "string" ? v.slice(0, 80) : typeof v,
      valueLength: typeof v === "string" ? v.length : 0,
    })),
  });

  try {
    // 1. DOCX → HTML con mammoth
    console.log(LOG_PREFIX, "Paso 1: importando mammoth...");
    const mammoth: any = await import("mammoth");
    console.log(LOG_PREFIX, "  mammoth importado, tipo:", typeof mammoth);
    console.log(LOG_PREFIX, "  mammoth.convertToHtml existe?", typeof mammoth.convertToHtml);

    console.log(LOG_PREFIX, "Paso 1b: convirtiendo dataUrl → arrayBuffer...");
    const arrayBuffer = dataUrlToArrayBuffer(template.fileDataUrl);
    console.log(LOG_PREFIX, "  arrayBuffer listo, bytes:", arrayBuffer.byteLength);

    console.log(LOG_PREFIX, "Paso 1c: mammoth.convertToHtml...");
    let result;
    try {
      result = await mammoth.convertToHtml({ arrayBuffer });
      console.log(LOG_PREFIX, "  mammoth OK (arrayBuffer)");
    } catch (e1) {
      console.warn(LOG_PREFIX, "  mammoth con arrayBuffer falló:", e1);
      console.log(LOG_PREFIX, "  reintentando con buffer...");
      result = await mammoth.convertToHtml({ buffer: arrayBuffer });
      console.log(LOG_PREFIX, "  mammoth OK (buffer)");
    }

    const html = result?.value || "";
    console.log(
      LOG_PREFIX,
      "  HTML extraído, longitud:",
      html.length,
      "primeros 300 chars:",
      html.slice(0, 300)
    );
    console.log(LOG_PREFIX, "  mammoth messages:", result?.messages);

    if (!html.trim()) {
      console.warn(LOG_PREFIX, "  HTML vacío, return null");
      return null;
    }

    // 2. Parsear el HTML a un documento DOM para manipularlo
    console.log(LOG_PREFIX, "Paso 2: parseando HTML con DOMParser...");
    const parser = new DOMParser();
    const doc = parser.parseFromString(
      `<div id="rs-root">${html}</div>`,
      "text/html"
    );
    const root = doc.getElementById("rs-root");
    if (!root) {
      console.warn(LOG_PREFIX, "  root no encontrado, return null");
      return null;
    }
    console.log(LOG_PREFIX, "  root creado, childCount:", root.children.length);

    // 2b. Las imágenes del DOCX original se conservan porque ahora son
    // parte del cuestionario (cada imagen está asociada a una pregunta
    // y se muestra al usuario cuando diligencia el formulario).
    // Si más adelante se quiere que una imagen concreta NO aparezca,
    // basta con eliminarla en el editor de la plantilla.
    console.log(
      LOG_PREFIX,
      `  Paso 2b: conservando imágenes originales del DOCX (son parte del cuestionario)`
    );

    // 3. Reestructurar tablas: mover todas las filas excepto la
    // primera a <tbody> (mammoth pone todo en <thead> cuando la
    // primera fila del DOCX tiene estilo "fila de encabezado").
    console.log(LOG_PREFIX, "Paso 3: normalizando tablas...");
    normalizeTables(root);
    const tablesAfter = root.querySelectorAll("table");
    console.log(
      LOG_PREFIX,
      "  tablas:",
      tablesAfter.length,
      "filas en tabla[0]:",
      tablesAfter[0]?.querySelectorAll("tr").length
    );

    // 3b. Extraer metadatos (código, versión, fecha) del HTML del DOCX
    // para usarlos en el encabezado de cada página del PDF.
    // IMPORTANTE: mammoth NO extrae los headers/footers del DOCX, por
    // eso también leemos el archivo como ZIP y buscamos word/header*.xml.
    console.log(LOG_PREFIX, "Paso 3b: extrayendo metadatos del DOCX...");
    const docxMetadata = await extractDocxMetadataFull(template.fileDataUrl, root);
    console.log(LOG_PREFIX, "  metadatos extraídos:", docxMetadata);
    // Sobrescribir headerConfig con los valores del DOCX (si existen)
    if (headerConfig) {
      if (docxMetadata.code) headerConfig.code = docxMetadata.code;
      if (docxMetadata.version) headerConfig.version = docxMetadata.version;
      if (docxMetadata.date) headerConfig.date = docxMetadata.date;
      // Si el DOCX tiene un título en el header, usarlo en lugar de template.name
      if (docxMetadata.title) headerConfig.title = docxMetadata.title;
    }

    // 4. Construir un mapa de celdas por fila con posiciones
    // acumuladas de colspan, para poder ubicar celdas destino.
    console.log(LOG_PREFIX, "Paso 4: construyendo table model...");
    const tableModel = buildTableModel(root);
    console.log(LOG_PREFIX, "  table model construido");

    // 5. Inyectar los valores de cada campo
    console.log(LOG_PREFIX, "Paso 5: inyectando valores en campos...");
    let injectedCount = 0;

    // 5a. Primero, colectar TODOS los campos tipo "image" y "image-gallery"
    // y asignarlos a las celdas "FOTO N" de la sección SOPORTES en orden.
    // Para image-gallery, deserializamos el JSON y emitimos cada imagen
    // como un slot individual.
    const imageFields = template.fields.filter(
      (f) =>
        (f.type === "image" &&
          (submission.data[f.id] ?? "").startsWith("data:image/")) ||
        f.type === "image-gallery"
    );
    if (imageFields.length > 0) {
      console.log(
        LOG_PREFIX,
        `  ${imageFields.length} campo(s) tipo image/image-gallery con valor — asignando a sección SOPORTES`
      );
      const assigned = assignImagesToSoportesSlots(root, tableModel, imageFields, submission);
      console.log(
        LOG_PREFIX,
        `  asignadas ${assigned} imágenes a slots FOTO N en sección SOPORTES`
      );
      injectedCount += assigned;
    }

    // 5b. Inyectar el resto de campos (text, select, signature, notepad, etc.)
    for (const field of template.fields) {
      // Los campos image y image-gallery ya fueron procesados en 5a
      if (field.type === "image" || field.type === "image-gallery") continue;
      // Los campos activities-table y topics-table ya fueron procesados
      // en injectFieldValue (que reemplaza la tabla original). NO deben
      // pasar por el bloque genérico de inyección porque eso causaría
      // que el texto se inyecte también en celdas de la tabla original.
      if (field.type === "activities-table" || field.type === "topics-table") {
        const value = submission.data[field.id] || field.defaultValue || "";
        if (value) {
          try {
            injectFieldValue(root, tableModel, field, value);
            injectedCount++;
          } catch (err) {
            console.error(LOG_PREFIX, `  ERROR inyectando "${field.label}":`, err);
          }
        }
        continue;
      }
      const value = submission.data[field.id] ?? "";
      // Usar el valor del formulario. Si está vacío, usar defaultValue.
      // Pero NO usar AMBOS — solo uno para evitar duplicados.
      const finalValue = value || field.defaultValue || "";
      if (!finalValue) {
        console.log(
          LOG_PREFIX,
          `  campo "${field.label}" (id=${field.id}, type=${field.type}): sin valor, saltar`
        );
        continue;
      }
      console.log(
        LOG_PREFIX,
        `  campo "${field.label}" (id=${field.id}, type=${field.type}): valor=`,
        typeof finalValue === "string" ? finalValue.slice(0, 80) : finalValue
      );
      try {
        injectFieldValue(root, tableModel, field, finalValue);
        injectedCount++;
      } catch (err) {
        console.error(LOG_PREFIX, `  ERROR inyectando "${field.label}":`, err);
      }
    }
    console.log(LOG_PREFIX, `  valores inyectados: ${injectedCount}/${template.fields.length}`);

    // 6. Crear contenedor temporal oculto con CSS tipo formulario
    console.log(LOG_PREFIX, "Paso 6: creando contenedor temporal...");
    const container = document.createElement("div");
    container.id = "rs-pdf-container";
    container.style.position = "fixed";
    container.style.left = "-99999px";
    container.style.top = "0";
    container.style.width = "794px"; // A4 @ 96dpi
    container.style.padding = "6px 36px 28px 36px"; // padding superior reducido para que la tabla quede cerca del header
    container.style.background = "#ffffff";
    container.style.color = "#000000";
    container.style.fontFamily = "'Calibri', 'Arial', 'Helvetica', sans-serif";
    container.style.fontSize = "10.5pt";
    container.style.lineHeight = "1.4";
    container.style.boxSizing = "border-box";
    container.innerHTML = `
      <style>${getFormStyles()}</style>
      ${root.innerHTML}
    `;
    document.body.appendChild(container);
    console.log(LOG_PREFIX, "  contenedor agregado al DOM");

    try {
      // 7. Renderizar el contenedor a canvas con html2canvas
      console.log(LOG_PREFIX, "Paso 7: importando html2canvas...");
      // html2canvas v1.4.1 es un ESM con `export default` — NO se adjunta
      // a `window` al importarlo dinámicamente. Hay que leer el módulo.
      const html2canvasModule: any = await import("html2canvas");
      const html2canvasFn =
        html2canvasModule?.default ?? html2canvasModule?.html2canvas ?? html2canvasModule;
      if (typeof html2canvasFn !== "function") {
        console.error(
          LOG_PREFIX,
          "  html2canvas no es función después del import (module keys:",
          Object.keys(html2canvasModule ?? {}),
          ")"
        );
        return null;
      }
      console.log(LOG_PREFIX, "  html2canvas OK, renderizando container...");

      const canvas = await html2canvasFn(container, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: 794,
      });
      console.log(
        LOG_PREFIX,
        "  canvas listo, dimensiones:",
        canvas.width,
        "x",
        canvas.height
      );

      // 8. Convertir canvas → PDF multi-página con jsPDF
      console.log(LOG_PREFIX, "Paso 8: importando jsPDF...");
      const { jsPDF } = await import("jspdf");
      console.log(LOG_PREFIX, "  jsPDF OK, creando PDF...");
      const pdf = new jsPDF({
        unit: "pt",
        format: "a4",
        compress: true,
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      console.log(LOG_PREFIX, "  page size:", pageWidth, "x", pageHeight);

      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;
      console.log(LOG_PREFIX, "  img dimensions:", imgWidth, "x", imgHeight);

      // Si hay headerConfig, reservar espacio para el HEADER (encabezado)
      // en la parte SUPERIOR de cada página.
      const hasHeader = !!headerConfig && (
        !!headerConfig.companyName ||
        !!headerConfig.title ||
        !!headerConfig.code ||
        !!headerConfig.logoDataUrl
      );
      const headerHeight = hasHeader ? 72 : 0; // pt reservados al INICIO de cada página (header)
      const contentHeight = pageHeight - headerHeight;
      console.log(LOG_PREFIX, "  hasHeader:", hasHeader, "headerHeight:", headerHeight);

      const imgData = canvas.toDataURL("image/jpeg", 0.92);
      console.log(LOG_PREFIX, "  imgData length:", imgData.length);

      // Pre-cargar el logo como imagen si existe
      let logoImg: any = null;
      let logoFormat: "PNG" | "JPEG" = "PNG";
      if (hasHeader && headerConfig?.logoDataUrl) {
        try {
          const logoDataUrl = headerConfig.logoDataUrl;
          if (logoDataUrl.startsWith("data:image/png")) {
            logoFormat = "PNG";
          } else if (logoDataUrl.startsWith("data:image/jpeg") || logoDataUrl.startsWith("data:image/jpg")) {
            logoFormat = "JPEG";
          }
          logoImg = logoDataUrl;
        } catch (e) {
          console.warn(LOG_PREFIX, "  no se pudo procesar el logo:", e);
        }
      }

      // Función para dibujar el encabezado en la página actual
      const drawHeaderOnCurrentPage = (pageNum: number) => {
        if (!hasHeader || !headerConfig) return;
        drawHeader(pdf, headerConfig, pageWidth, pageHeight, headerHeight, logoImg, logoFormat, pageNum);
      };

      // ============================================================
      // Paginación con HEADER en cada página + SMART PAGE BREAKS
      // ============================================================
      // SISTEMA DE COORDENADAS de jsPDF:
      //   (0, 0) = esquina SUPERIOR izquierda.
      //   y crece hacia ABAJO.
      //   y = 0 → parte SUPERIOR de la página.
      //   y = pageHeight → parte INFERIOR de la página.
      //
      // El HEADER se dibuja en y = 0..headerHeight (parte SUPERIOR).
      // El área de contenido visible es y = headerHeight..pageHeight.
      //
      // SMART PAGE BREAKS (con slicing de canvas):
      // Cada página muestra EXACTAMENTE el contenido entre [yStart, yEnd]
      // del canvas, recortando un slice con un canvas temporal. Así:
      //   - Si cortamos ANTES del teórico (yEnd < theoreticalEnd), el
      //     espacio sobrante queda como blanco al final de la página
      //     y NINGÚN elemento se divide entre dos páginas.
      //   - Si un elemento es más alto que una página completa, no hay
      //     breakpoint disponible y se corta forzadamente en el teórico
      //     (única opción, caso extremo).
      //
      // IMPORTANTE: el approach previo de "dibujar el canvas completo
      // a diferentes offsets" NO funciona para smart page breaks, porque
      // el contenido visible por página siempre es [yStart, yStart +
      // pageContentCanvasPx] sin importar el yEnd. Eso causa duplicación
      // o pérdida de contenido. El slicing es la única forma correcta.

      const scaleFactor = imgWidth / canvas.width; // pt por px de canvas
      const pageContentCanvasPx = contentHeight / scaleFactor; // px de canvas por página
      console.log(
        LOG_PREFIX,
        "  scaleFactor (pt/px):",
        scaleFactor,
        "pageContentCanvasPx:",
        pageContentCanvasPx
      );

      // ------------------------------------------------------------
      // Recopilar breakpoints (bordes Y en px de canvas) de elementos
      // que NO deberían quedar cortados entre páginas.
      // ------------------------------------------------------------
      const UNBREAKABLE_SELECTORS = [
        "tr",
        "img",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        ".rs-participants-section",
        ".rs-injected-img",
        "table",
        "hr",
      ];
      const containerRect = container.getBoundingClientRect();
      const domToCanvasScale = canvas.height / containerRect.height;
      const breakPointsSet = new Set<number>();
      breakPointsSet.add(0);
      breakPointsSet.add(canvas.height);
      for (const sel of UNBREAKABLE_SELECTORS) {
        const els = container.querySelectorAll(sel);
        els.forEach((el) => {
          const r = (el as HTMLElement).getBoundingClientRect();
          if (r.height === 0) return;
          const top = (r.top - containerRect.top) * domToCanvasScale;
          const bottom = (r.bottom - containerRect.top) * domToCanvasScale;
          if (top >= 0 && top <= canvas.height) breakPointsSet.add(top);
          if (bottom >= 0 && bottom <= canvas.height) breakPointsSet.add(bottom);
        });
      }
      const breakPoints = Array.from(breakPointsSet).sort((a, b) => a - b);
      console.log(
        LOG_PREFIX,
        "  breakpoints recolectados:",
        breakPoints.length,
        "elementos insecables"
      );

      // ------------------------------------------------------------
      // Bucle principal de paginación con cortes inteligentes + slicing
      // ------------------------------------------------------------
      // Estrategia: para cada página, buscamos el breakpoint más grande
      // en (yStart + MIN_ADVANCE, theoreticalEnd]. Si lo encontramos,
      // cortamos ahí — el contenido entre el corte y el final teórico
      // queda como espacio en blanco al final de la página, pero
      // NINGÚN elemento queda dividido entre dos páginas.
      //
      // Si no encontramos ningún breakpoint antes del corte teórico
      // (caso raro: un elemento más alto que la página), cortamos
      // forzadamente en el teórico.
      //
      // Con slicing, NUNCA usamos yEnd > theoreticalEnd porque el
      // contenido más allá del área visible de la página se perdería.

      const MIN_ADVANCE = 100; // px mínimo por página (evita bucle infinito)
      const MAX_PAGES = 200; // safety counter

      // Pre-crear un canvas reutilizable para los slices (mejor performance)
      const sliceCanvas = document.createElement("canvas");
      sliceCanvas.width = canvas.width;
      const sliceCtx = sliceCanvas.getContext("2d");
      if (!sliceCtx) {
        throw new Error("No se pudo obtener contexto 2D para slice de página");
      }

      let yStart = 0;
      let pageNum = 0;
      while (yStart < canvas.height && pageNum < MAX_PAGES) {
        pageNum++;
        if (pageNum > 1) pdf.addPage();

        const theoreticalEnd = yStart + pageContentCanvasPx;
        let yEnd: number;

        // Buscar el breakpoint más grande en (yStart + MIN_ADVANCE, theoreticalEnd]
        // para cortar ANTES del límite teórico y no partir ningún elemento.
        let best = -1;
        for (const bp of breakPoints) {
          if (bp <= yStart + MIN_ADVANCE) continue;
          if (bp > theoreticalEnd) break;
          if (bp > best) best = bp;
        }

        if (best > 0) {
          yEnd = best;
        } else {
          // No hay breakpoint antes del teórico (elemento más alto que la
          // página, o gap muy grande entre elementos). Corte forzado.
          yEnd = theoreticalEnd;
        }

        if (yEnd > canvas.height) yEnd = canvas.height;

        // Recortar el slice [yStart, yEnd] del canvas original.
        const sliceHeightPx = Math.max(1, Math.round(yEnd - yStart));
        sliceCanvas.height = sliceHeightPx;
        // Fondo blanco (por si hay transparencia)
        sliceCtx.fillStyle = "#ffffff";
        sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        // Dibujar la porción correspondiente del canvas original
        sliceCtx.drawImage(
          canvas,
          0, yStart, canvas.width, sliceHeightPx,
          0, 0, sliceCanvas.width, sliceCanvas.height
        );

        const sliceData = sliceCanvas.toDataURL("image/jpeg", 0.92);
        const sliceHeightPt = sliceHeightPx * scaleFactor;
        // Colocar el slice en el área de contenido (debajo del header).
        pdf.addImage(sliceData, "JPEG", 0, headerHeight, imgWidth, sliceHeightPt);
        drawHeaderOnCurrentPage(pageNum);

        console.log(
          LOG_PREFIX,
          `  página ${pageNum}: yStart=${yStart.toFixed(0)} yEnd=${yEnd.toFixed(0)} (teórico=${theoreticalEnd.toFixed(0)}, slice=${sliceHeightPx}px)`
        );

        yStart = yEnd;
      }
      console.log(LOG_PREFIX, `  total páginas: ${pageNum}`);

      const pdfBytes = pdf.output("arraybuffer");
      const base64 = arrayBufferToBase64(pdfBytes);
      console.log(LOG_PREFIX, "  PDF generado, base64 length:", base64.length);
      console.log(LOG_PREFIX, "=== FIN generateFilledPdfFromDocx (OK) ===");
      return {
        content: base64,
        dataUrl: `data:application/pdf;base64,${base64}`,
      };
    } finally {
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    }
  } catch (err) {
    console.error(LOG_PREFIX, "=== ERROR en generateFilledPdfFromDocx ===");
    console.error(LOG_PREFIX, "Error:", err);
    if (err instanceof Error) {
      console.error(LOG_PREFIX, "  message:", err.message);
      console.error(LOG_PREFIX, "  stack:", err.stack);
    } else {
      console.error(LOG_PREFIX, "  (no es instancia de Error):", JSON.stringify(err, null, 2));
    }
    return null;
  }
}

// ============================================================
// Normalización de tablas
// ============================================================

/**
 * Para cada <table>: si todas las filas están dentro de <thead>,
 * mueve todas excepto la primera a un <tbody> nuevo.
 */
function normalizeTables(root: HTMLElement): void {
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    const thead = table.querySelector("thead");
    if (!thead) continue;
    const theadRows = Array.from(thead.querySelectorAll("tr"));
    if (theadRows.length <= 1) continue;

    // Dejar la primera fila en thead, mover el resto a tbody
    let tbody = table.querySelector("tbody");
    if (!tbody) {
      tbody = document.createElement("tbody");
      table.appendChild(tbody);
    }
    for (let i = 1; i < theadRows.length; i++) {
      tbody.appendChild(theadRows[i]);
    }
  }
}

// ============================================================
// Modelo de tabla con posiciones de columna
// ============================================================

type CellInfo = {
  el: HTMLTableCellElement;
  rowIdx: number;
  colStart: number;
  colEnd: number; // exclusive
  rowspan: number;
};

type TableModel = {
  cells: CellInfo[]; // aplanadas, en orden
  rowCount: number;
};

type TableModels = WeakMap<HTMLTableElement, TableModel>;

function buildTableModel(root: HTMLElement): TableModels {
  const models: TableModels = new WeakMap();
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    models.set(table, buildSingleTableModel(table));
  }
  return models;
}

function buildSingleTableModel(table: HTMLTableElement): TableModel {
  const rows = Array.from(table.querySelectorAll("tr"));
  const cells: CellInfo[] = [];
  // Para manejar rowspan: llevar un array de "columnas pendientes"
  // que indica cuántas filas más está ocupando cada columna.
  const pending: number[] = []; // pending[colIdx] = filas restantes

  rows.forEach((tr, rowIdx) => {
    const cellEls = Array.from(
      tr.querySelectorAll("td, th")
    ) as HTMLTableCellElement[];
    let colCursor = 0;
    for (const cell of cellEls) {
      // Saltar columnas que todavía están ocupadas por rowspan
      while (pending[colCursor] > 0) {
        pending[colCursor] -= 1;
        colCursor += 1;
      }
      const cs = cell.colSpan || 1;
      const rs = cell.rowSpan || 1;
      const colStart = colCursor;
      const colEnd = colCursor + cs;
      cells.push({
        el: cell,
        rowIdx,
        colStart,
        colEnd,
        rowspan: rs,
      });
      // Marcar las columnas como ocupadas si hay rowspan
      if (rs > 1) {
        for (let c = colStart; c < colEnd; c++) {
          pending[c] = rs - 1;
        }
      }
      colCursor = colEnd;
    }
    // Decrementar pendings al final de la fila
    for (let c = 0; c < pending.length; c++) {
      if (pending[c] > 0 && !cellEls.some(() => false)) {
        // Already decremented above; nothing to do here
      }
    }
  });

  return { cells, rowCount: rows.length };
}

// ============================================================
// Inyección de valores
// ============================================================

function injectFieldValue(
  root: HTMLElement,
  tableModels: TableModels,
  field: TemplateField,
  value: string
): void {
  // Caso especial: participantes → encontrar la tabla con
  // encabezado que coincida con field.columns y agregar filas
  if (field.type === "participants") {
    injectParticipants(root, tableModels, field, value);
    return;
  }

  // Caso especial: activities-table → REEMPLAZAR la tabla original del
  // DOCX que tiene cabeceras "Actividad | Responsable | Mes de ejecución
  // | Estado" con los datos diligenciados.
  if (field.type === "activities-table") {
    const rows = parseActivitiesTableRows(value);
    if (rows.length === 0) return;
    const replaced = replaceActivitiesTableInDoc(root, field, rows);
    if (replaced) return;
    // Si no se encontró la tabla original, crear una nueva tabla al final
    const newTable = buildActivitiesTableElement(field, rows);
    if (newTable) {
      root.appendChild(document.createElement("hr"));
      root.appendChild(newTable);
    }
    return;
  }

  // Caso especial: topics-table → REEMPLAZAR la tabla original del DOCX
  // que tiene cabeceras "Tema | Aspecto para revisar | Revisado |
  // Observaciones" con los datos diligenciados.
  if (field.type === "topics-table") {
    const topics = parseTopicsTableRows(value);
    if (topics.length === 0) return;
    const replaced = replaceTopicsTableInDoc(root, field, topics);
    if (replaced) return;
    const newTable = buildTopicsTableElement(field, topics);
    if (newTable) {
      root.appendChild(document.createElement("hr"));
      root.appendChild(newTable);
    }
    return;
  }

  // Caso especial: quiz → inyectar como texto formateado (preguntas + respuestas + ✓/✗)
  if (field.type === "quiz") {
    const formatted = formatQuizValueForDocx(value);
    const labelMatches = findCellsMatchingLabel(root, field.label);
    if (labelMatches.length === 0) return;
    for (const match of labelMatches) {
      const targetCell = findTargetCellForLabel(root, tableModels, match);
      if (!targetCell) continue;
      injectTextIntoCell(targetCell, formatted);
      break;
    }
    return;
  }

  // Los campos notepad, month-year, text, textarea, date, time, etc.
  // se manejan todos en el bloque genérico al final de esta función,
  // que usa una estrategia simple y robusta con startsWith matching.

  // Para "select": buscar la celda que contiene la opción
  // seleccionada y marcarla (✓ + resaltado)
  if (field.type === "select" && field.options && field.options.length > 0) {
    const marked = markSelectedOption(root, field, value);
    if (marked) return;
    // Si markSelectedOption no pudo inyectar, continuar con el bloque
    // genérico de abajo.
  }

  // Para el resto (text, textarea, date, time, number, month-year, notepad,
  // y select si markSelectedOption falló):
  // Estrategia SIMPLE y ROBUSTA:
  // 1. Buscar el elemento que contiene el label (en td, th, p, li, strong)
  // 2. Si está en una celda de tabla, poner el valor en la SIGUIENTE celda
  //    de la misma fila (si está vacía) o REEMPLAZAR el contenido del
  //    elemento si no hay siguiente celda.
  // 3. Si está en un <li>, <p> fuera de tabla, REEMPLAZAR el contenido.
  // IMPORTANTE: usamos startsWith para matching — el texto de la celda
  // debe EMPEZAR con el label. Esto evita que "Capacitación al Comité..."
  // coincida con celdas de la tabla de actividades que dicen
  // "Capacitación al CCL" (que es más corto).
  {
    const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
    let displayValue = value;
    if (field.type === "month-year") {
      displayValue = formatMonthYearForDocx(value);
    }

    // Buscar en celdas de tabla
    const allCells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
    let injected = false;
    for (const cell of allCells) {
      if (cell.querySelector(".rs-filled-value") || cell.querySelector(".rs-injected-img")) continue;
      // Saltar celdas dentro de tablas que ya fueron reemplazadas o inyectadas
      const tableAncestor = cell.closest("table");
      if (tableAncestor) {
        if (
          tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true"
        ) {
          continue;
        }
        // También saltar celdas dentro de tablas que SON tablas de
        // actividades o temas (detectadas por cabeceras).
        const firstRow = tableAncestor.querySelector("tr");
        if (firstRow) {
          const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
          const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
          const isActivityTable = headerTexts.some(t => t === "actividad" || t.startsWith("actividad")) &&
            headerTexts.some(t => t === "responsable" || t.startsWith("responsable"));
          const isTopicsTable = headerTexts.some(t => t === "tema" || t.startsWith("tema")) &&
            headerTexts.some(t => t.includes("aspecto"));
          const isMainTable = headerTexts.some(t => t.includes("tipo de reunion"));
          if ((isActivityTable || isTopicsTable) && !isMainTable) {
            continue;
          }
        }
      }
      const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!cellText) continue;
      const isExact = cellText === normLabel;
      const startsWith = normLabel.length >= 5 && cellText.startsWith(normLabel) &&
        field.type !== "notepad";
      if (!isExact && !startsWith) continue;

      // Marcar TODOS los elementos que coincidan con este label como
      // ya procesados, para que el paso 2 (búsqueda en <li>/<p>) no
      // los vuelva a inyectar. Primero inyectamos en este elemento.
      const tr = cell.closest("tr");
      if (tr) {
        const rowCells = Array.from(tr.querySelectorAll("td, th")) as HTMLTableCellElement[];
        const cellIdx = rowCells.indexOf(cell);
        for (let i = cellIdx + 1; i < rowCells.length; i++) {
          const target = rowCells[i];
          const targetText = (target.textContent || "").replace(/\s/g, "");
          if (targetText.length === 0) {
            while (target.firstChild) target.removeChild(target.firstChild);
            if (field.type === "textarea" || field.type === "notepad") {
              const lines = displayValue.split(/\r?\n/);
              for (let j = 0; j < lines.length; j++) {
                if (j > 0) target.appendChild(document.createElement("br"));
                const span = document.createElement("span");
                span.textContent = lines[j];
                target.appendChild(span);
              }
            } else {
              const span = document.createElement("span");
              span.textContent = displayValue;
              target.appendChild(span);
            }
            injected = true;
            break;
          }
        }
      }
      if (!injected) {
        // REEMPLAZAR el contenido de TODAS las filas siguientes que
        // pertenezcan a esta sección (hasta encontrar otra cabecera de
        // sección o una tabla de actividades/temas). En el DOCX del Acta,
        // el título está en una fila y el contenido puede ocupar varias
        // filas más. Necesitamos eliminar TODO ese contenido original
        // y reemplazarlo por el valor del notepad.
        const currentTr = cell.closest("tr");
        if (currentTr) {
          const table = currentTr.closest("table");
          if (table) {
            const allTableRows = Array.from(table.querySelectorAll("tr"));
            const currentTrIdx = allTableRows.indexOf(currentTr);
            // Patrones que indican que llegamos a OTRA sección:
            // - "Actividad" + "Responsable" (tabla de actividades)
            // - "Tema" + "Aspecto" (tabla de temas)
            // - "Capacitación al" (notepad)
            // - "Seguimiento y gestión" (notepad)
            // - "Proposiciones y varios"
            // - "Compromisos próxima reunión"
            // - "EVIDENCIAS"
            const isOtherSection = (rowText: string): boolean => {
              const t = normalizeText(rowText);
              if (t.includes("actividad") && t.includes("responsable")) return true;
              if (t.includes("tema") && t.includes("aspecto")) return true;
              if (t.startsWith("capacitacion al")) return true;
              if (t.startsWith("seguimiento y gestion")) return true;
              if (t.startsWith("proposiciones y varios")) return true;
              if (t.startsWith("compromisos proxima")) return true;
              if (t.startsWith("evidencias")) return true;
              return false;
            };
            // Recoger todas las filas siguientes hasta encontrar otra sección
            const rowsToReplace: HTMLTableRowElement[] = [];
            for (let r = currentTrIdx + 1; r < allTableRows.length; r++) {
              const nextTr = allTableRows[r];
              const nextTrText = nextTr.textContent || "";
              // Si la fila está vacía, saltarla (puede ser separador)
              if (!nextTrText.trim()) continue;
              // Si es otra sección, parar
              if (isOtherSection(nextTrText)) break;
              // Si tiene contenido, marcarla para reemplazo
              rowsToReplace.push(nextTr);
            }
            // Si hay filas para reemplazar, eliminarlas todas y poner
            // el valor del notepad en una nueva fila
            if (rowsToReplace.length > 0) {
              // Eliminar todas las filas de contenido original
              for (const row of rowsToReplace) {
                row.parentElement?.removeChild(row);
              }
              // Crear una nueva fila con el valor del notepad
              const newTr = document.createElement("tr");
              const newTd = document.createElement("td");
              newTd.colSpan = cell.colSpan || 5;
              if (field.type === "textarea" || field.type === "notepad") {
                const lines = displayValue.split(/\r?\n/);
                for (let j = 0; j < lines.length; j++) {
                  if (j > 0) newTd.appendChild(document.createElement("br"));
                  const span = document.createElement("span");
                  span.textContent = lines[j];
                  newTd.appendChild(span);
                }
              } else {
                const span = document.createElement("span");
                span.textContent = displayValue;
                newTd.appendChild(span);
              }
              newTr.appendChild(newTd);
              // Insertar la nueva fila después de la fila del título
              currentTr.parentElement?.insertBefore(newTr, currentTr.nextSibling);
              injected = true;
            }
          }
        }
        // Si no se pudo inyectar en filas siguientes, añadir DESPUÉS
        if (!injected) {
          const br = document.createElement("br");
          cell.appendChild(br);
          if (field.type === "textarea" || field.type === "notepad") {
            const lines = displayValue.split(/\r?\n/);
            for (let j = 0; j < lines.length; j++) {
              if (j > 0) cell.appendChild(document.createElement("br"));
              const span = document.createElement("span");
              span.textContent = lines[j];
              cell.appendChild(span);
            }
          } else {
            const span = document.createElement("span");
            span.textContent = displayValue;
            cell.appendChild(span);
          }
          injected = true;
        }
      }
      break;
    }

    if (injected) {
      // Marcar TODOS los elementos que contengan el label como ya
      // procesados, para evitar que el mismo texto se inyecte dos veces
      // (el label puede aparecer tanto en un <td> como en un <li>).
      const allElements2 = Array.from(root.querySelectorAll("td, th, li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
      for (const el of allElements2) {
        if (el.querySelector(".rs-filled-value") || el.querySelector(".rs-injected-img")) continue;
        const elText2 = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
        if (!elText2) continue;
        if (elText2 === normLabel || (normLabel.length >= 5 && elText2.startsWith(normLabel))) {
          // Marcar este elemento con un span vacío para que no se vuelva
          // a inyectar en él.
          const marker = document.createElement("span");
          marker.className = "rs-filled-value";
          marker.style.display = "none";
          marker.textContent = "";
          el.appendChild(marker);
        }
      }
      return;
    }

    // Si no se encontró en celdas, buscar en <li>, <p>, <strong>
    // Para notepads, aquí es donde normalmente están los labels en el
    // DOCX (dentro de <ol><li><strong>LABEL</strong></li></ol>).
    const allElements = Array.from(root.querySelectorAll("li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
    for (const el of allElements) {
      if (el.querySelector(".rs-filled-value") || el.querySelector(".rs-injected-img")) continue;
      // Saltar elementos dentro de tablas reemplazadas o inyectadas
      const tableAncestor = el.closest("table");
      if (tableAncestor) {
        if (
          tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true"
        ) {
          continue;
        }
      }
      const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!elText) continue;
      // Para notepads: coincidencia exacta o startsWith en <li>/<p>/<strong>
      // Para otros campos: startsWith
      const isExact = elText === normLabel;
      const startsWith = normLabel.length >= 5 && elText.startsWith(normLabel);
      if (!isExact && !startsWith) continue;

      let targetEl: Element = el;
      if (el.tagName === "STRONG" || el.tagName === "B") {
        const li = el.closest("li, p, td, div");
        if (li) targetEl = li;
      }
      // REEMPLAZAR el contenido del elemento por el valor del campo.
      // El elemento puede ser un <li> que contiene el título + texto
      // original del DOCX. Reemplazamos todo por solo el valor del
      // notepad. El título se conserva porque está en un elemento
      // separado (el <strong> que encontramos arriba).
      while (targetEl.firstChild) targetEl.removeChild(targetEl.firstChild);
      if (field.type === "textarea" || field.type === "notepad") {
        const lines = displayValue.split(/\r?\n/);
        for (let j = 0; j < lines.length; j++) {
          if (j > 0) targetEl.appendChild(document.createElement("br"));
          const span = document.createElement("span");
          span.textContent = lines[j];
          targetEl.appendChild(span);
        }
      } else {
        const span = document.createElement("span");
        span.textContent = displayValue;
        targetEl.appendChild(span);
      }
      injected = true;
      break;
    }

    if (!injected) {
      console.log(
        `[docx-fill-pdf] campo "${field.label}" (type: ${field.type}): NO se encontró el label en el documento.`
      );
    }
    return;
  }
}

/**
 * Convierte "2026-08" → "Agosto 2026" (o el valor original si no coincide).
 * Usado para campos tipo "month-year" en el DOCX.
 */
function formatMonthYearForDocx(value: string): string {
  if (!value) return "";
  const m = value.match(/^(\d{4})-(\d{2})$/);
  if (!m) return value;
  const year = m[1];
  const monthNum = parseInt(m[2], 10);
  const months = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
  ];
  const monthName = months[monthNum - 1] ?? m[2];
  return `${monthName} ${year}`;
}

// ============================================================
// Funciones para REEMPLAZAR tablas originales del DOCX
// ============================================================

type ActivityRowData = {
  actividad: string;
  responsable: string;
  mesEjecucion: string;
  estado: string;
};

type TopicAspectData = {
  aspecto: string;
  revisado: string;
  observaciones: string;
};

type TopicData = {
  tema: string;
  aspectos: TopicAspectData[];
};

function parseActivitiesTableRows(value: string): ActivityRowData[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) =>
        item && typeof item === "object" &&
        typeof item.actividad === "string" &&
        typeof item.responsable === "string" &&
        typeof item.mesEjecucion === "string" &&
        typeof item.estado === "string"
    ) as ActivityRowData[];
  } catch {
    return [];
  }
}

function parseTopicsTableRows(value: string): TopicData[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) =>
        item && typeof item === "object" &&
        typeof item.tema === "string" &&
        Array.isArray(item.aspectos)
    ) as TopicData[];
  } catch {
    return [];
  }
}

function replaceActivitiesTableInDoc(
  root: HTMLElement,
  field: TemplateField,
  rows: ActivityRowData[]
): boolean {
  const tables = Array.from(root.querySelectorAll("table"));
  const activityTables: HTMLTableElement[] = [];
  for (const table of tables) {
    if (table.getAttribute("data-rs-activities-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;
    // Obtener las celdas de la PRIMERA fila
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (headerCells.length < 3) continue; // necesita al menos 3 columnas
    const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
    const headerText = headerTexts.join(" ");
    // Detectar tabla de actividades: la PRIMERA fila debe contener
    // "actividad" Y "responsable" Y ("estado" O "mes de ejecucion").
    // Esto evita que la tabla gigante principal (que tiene "Tipo de Reunión"
    // como primera celda) se detecte como tabla de actividades.
    const hasActividad = headerTexts.some(t => t === "actividad" || t.startsWith("actividad"));
    const hasResponsable = headerTexts.some(t => t === "responsable" || t.startsWith("responsable"));
    const hasEstado = headerTexts.some(t => t === "estado" || t.startsWith("estado"));
    const hasMes = headerTexts.some(t => t.includes("mes de ejecucion"));
    // La tabla debe tener EXACTAMENTE las 4 cabeceras de actividades
    // (no debe tener "tipo de reunion", "n° acta", "fecha", etc.)
    const hasTipoReunion = headerTexts.some(t => t.includes("tipo de reunion"));
    if (hasActividad && hasResponsable && (hasEstado || hasMes) && !hasTipoReunion) {
      activityTables.push(table);
    }
  }
  if (activityTables.length === 0) return false;
  const isCompromisosProxima = normalizeText(field.label).includes("compromisos");
  let targetTable: HTMLTableElement | null = null;
  if (isCompromisosProxima && activityTables.length >= 2) {
    targetTable = activityTables[1];
  } else if (!isCompromisosProxima) {
    targetTable = activityTables[0];
  } else {
    targetTable = activityTables[0];
  }
  if (!targetTable) return false;
  const newTable = buildActivitiesTableElement(field, rows);
  if (!newTable) return false;
  const parent = targetTable.parentElement;
  if (parent) {
    parent.insertBefore(newTable, targetTable);
    parent.removeChild(targetTable);
    newTable.setAttribute("data-rs-activities-replaced", "true");
    return true;
  }
  return false;
}

function buildActivitiesTableElement(
  field: TemplateField,
  rows: ActivityRowData[]
): HTMLTableElement | null {
  if (rows.length === 0) return null;
  const table = document.createElement("table");
  table.className = "rs-activities-table";
  table.setAttribute("data-rs-injected", "true");
  table.style.cssText = "border-collapse: collapse; width: 100%; margin: 8px 0;";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const headers = ["Actividad", "Responsable", "Mes de ejecución", "Estado"];
  const widths = ["40%", "25%", "20%", "15%"];
  for (let i = 0; i < headers.length; i++) {
    const th = document.createElement("th");
    th.textContent = headers[i];
    th.style.cssText = `border: 1px solid #999; padding: 4px 8px; background: #f0f0f0; font-size: 10pt; text-align: left; width: ${widths[i]};`;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    const cells = [
      row.actividad,
      row.responsable,
      row.mesEjecucion ? formatMonthYearForDocx(row.mesEjecucion) : "",
      row.estado,
    ];
    for (const cellText of cells) {
      const td = document.createElement("td");
      td.textContent = cellText || "";
      td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px; font-size: 10pt;";
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

function replaceTopicsTableInDoc(
  root: HTMLElement,
  field: TemplateField,
  topics: TopicData[]
): boolean {
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    if (table.getAttribute("data-rs-topics-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;
    // Obtener las celdas de la PRIMERA fila
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const headerCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (headerCells.length < 3) continue;
    const headerTexts = headerCells.map((c) => normalizeText(c.textContent || "").trim());
    // Detectar tabla de temas: la PRIMERA fila debe contener "tema"
    // Y "aspecto". NO debe contener "tipo de reunion" (que es la
    // tabla principal del documento).
    const hasTema = headerTexts.some(t => t === "tema" || t.startsWith("tema"));
    const hasAspecto = headerTexts.some(t => t.includes("aspecto"));
    const hasTipoReunion = headerTexts.some(t => t.includes("tipo de reunion"));
    if (hasTema && hasAspecto && !hasTipoReunion) {
      const newTable = buildTopicsTableElement(field, topics);
      if (!newTable) continue;
      const parent = table.parentElement;
      if (parent) {
        parent.insertBefore(newTable, table);
        parent.removeChild(table);
        newTable.setAttribute("data-rs-topics-replaced", "true");
        return true;
      }
    }
  }
  return false;
}

function buildTopicsTableElement(
  field: TemplateField,
  topics: TopicData[]
): HTMLTableElement | null {
  if (topics.length === 0) return null;
  const table = document.createElement("table");
  table.className = "rs-topics-table";
  table.setAttribute("data-rs-injected", "true");
  table.style.cssText = "border-collapse: collapse; width: 100%; margin: 8px 0;";
  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const headers = ["Aspecto para revisar", "Revisado", "Observaciones"];
  const widths = ["50%", "15%", "35%"];
  for (let i = 0; i < headers.length; i++) {
    const th = document.createElement("th");
    th.textContent = headers[i];
    th.style.cssText = `border: 1px solid #999; padding: 4px 8px; background: #f0f0f0; font-size: 10pt; text-align: left; width: ${widths[i]};`;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  for (const topic of topics) {
    const topicRow = document.createElement("tr");
    const topicCell = document.createElement("td");
    topicCell.colSpan = 3;
    topicCell.textContent = `Tema: ${topic.tema}`;
    topicCell.style.cssText = "border: 1px solid #999; padding: 4px 8px; background: #e8e8e8; font-size: 10pt; font-weight: bold;";
    topicRow.appendChild(topicCell);
    tbody.appendChild(topicRow);
    for (const aspect of topic.aspectos) {
      const tr = document.createElement("tr");
      const cells = [aspect.aspecto, aspect.revisado, aspect.observaciones];
      for (const cellText of cells) {
        const td = document.createElement("td");
        td.textContent = cellText || "";
        td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px; font-size: 10pt;";
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }
  table.appendChild(tbody);
  return table;
}

/**
 * Formatea el valor JSON de un campo "activities-table" como texto
 * legible para inyectar en el DOCX.
 */
function formatActivitiesTableForDocx(value: string): string {
  if (!value) return "";
  try {
    const rows = JSON.parse(value) as Array<{
      actividad?: string;
      responsable?: string;
      mesEjecucion?: string;
      estado?: string;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return "";
    return rows
      .map((r) => {
        const mes = r.mesEjecucion ? formatMonthYearForDocx(r.mesEjecucion) : "";
        return `• ${r.actividad ?? ""} | Responsable: ${r.responsable ?? ""} | Mes: ${mes} | Estado: ${r.estado ?? ""}`;
      })
      .join("\n");
  } catch {
    return "";
  }
}

/**
 * Formatea el valor JSON de un campo "topics-table" como texto legible
 * para inyectar en el DOCX. Cada tema se muestra como una cabecera y sus
 * aspectos como sub-líneas con revisado y observaciones.
 */
function formatTopicsTableForDocx(value: string): string {
  if (!value) return "";
  try {
    const topics = JSON.parse(value) as Array<{
      tema?: string;
      aspectos?: Array<{
        aspecto?: string;
        revisado?: string;
        observaciones?: string;
      }>;
    }>;
    if (!Array.isArray(topics) || topics.length === 0) return "";
    const out: string[] = [];
    for (const topic of topics) {
      out.push(`■ TEMA: ${topic.tema ?? ""}`);
      for (const aspect of topic.aspectos ?? []) {
        const rev = aspect.revisado || "-";
        const obs = aspect.observaciones || "";
        out.push(`  • ${aspect.aspecto ?? ""} | Revisado: ${rev} | Observaciones: ${obs}`);
      }
    }
    return out.join("\n");
  } catch {
    return "";
  }
}

/**
 * Formatea el valor JSON de un campo "quiz" como texto legible
 * para inyectar en el DOCX.
 */
function formatQuizValueForDocx(value: string): string {
  if (!value) return "";
  try {
    const answers = JSON.parse(value) as Array<{
      n: number;
      prompt: string;
      kind?: string;
      selected?: string;
      correct?: boolean;
    }>;
    if (!Array.isArray(answers) || answers.length === 0) return "";
    return answers
      .map((a) => {
        if (a.kind === "short") {
          const sel = a.selected && a.selected.trim().length > 0 ? a.selected : "(sin respuesta)";
          return `${a.n}. ${a.prompt} → "${sel}"`;
        }
        const mark = a.correct ? "CORRECTA" : "INCORRECTA";
        return `${a.n}. ${a.prompt} → ${a.selected ?? ""} [${mark}]`;
      })
      .join("\n");
  } catch {
    return value;
  }
}

/**
 * Inyecta texto (posiblemente multilínea) en una celda, preservando
 * el formato con saltos de línea.
 */
function injectTextIntoCell(
  cell: HTMLTableCellElement,
  text: string
): void {
  while (cell.firstChild) cell.removeChild(cell.firstChild);
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) cell.appendChild(document.createElement("br"));
    const span = document.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = lines[i];
    cell.appendChild(span);
  }
}

/**
 * Inyecta un valor en una celda, reemplazando o agregando
 * contenido según el tipo de campo.
 */
function injectValueIntoCell(
  cell: HTMLTableCellElement,
  field: TemplateField,
  value: string
): void {
  // Limpiar la celda (preservar cualquier atributo colspan/rowspan)
  while (cell.firstChild) cell.removeChild(cell.firstChild);

  if (field.type === "signature" || field.type === "image") {
    if (value.startsWith("data:image/")) {
      const wrap = document.createElement("div");
      wrap.className = "rs-injected-img";
      const img = document.createElement("img");
      img.src = value;
      // Fotos de soporte más grandes para que se vean como evidencia
      if (field.type === "image") {
        img.style.maxWidth = "360px";
        img.style.maxHeight = "200px";
        img.style.width = "100%";
        img.style.objectFit = "contain";
        // Asegurar que la celda tenga altura suficiente para la foto
        if (cell.tagName.toLowerCase() === "td") {
          (cell as HTMLTableCellElement).style.minHeight = "210px";
        }
      } else {
        // signature: tamaño compacto
        img.style.maxWidth = "180px";
        img.style.maxHeight = "55px";
      }
      img.style.display = "inline-block";
      wrap.appendChild(img);
      cell.appendChild(wrap);
    } else {
      cell.textContent = value;
    }
  } else {
    const span = document.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = value;
    cell.appendChild(span);
  }
}

/**
 * Para un campo tipo "select" con opciones, busca todas las
 * celdas que contienen alguna de las opciones y marca la que
 * coincide con el valor seleccionado.
 */
function markSelectedOption(
  root: HTMLElement,
  field: TemplateField,
  selectedValue: string
): boolean {
  const normSel = normalizeText(selectedValue);
  if (!normSel) return false;

  const options = field.options ?? [];

  // CASO ESPECIAL: "Tipo de Reunión" con opciones Ordinaria/Extraordinaria.
  // El DOCX original tiene "Ordinaria _X_, Extraordinaria __." en una sola
  // celda. REEMPLAZAMOS todo el contenido por solo la opción seleccionada.
  const normLabel = normalizeText(field.label);
  if (
    normLabel.includes("tipo") &&
    normLabel.includes("reunion") &&
    options.includes("Ordinaria") &&
    options.includes("Extraordinaria")
  ) {
    const cells = Array.from(
      root.querySelectorAll("td, th")
    ) as HTMLTableCellElement[];
    for (const cell of cells) {
      const text = cell.textContent || "";
      const normText = normalizeText(text);
      if (normText.includes("ordinaria") && normText.includes("extraordinaria")) {
        while (cell.firstChild) cell.removeChild(cell.firstChild);
        const span = document.createElement("span");
        span.className = "rs-filled-value";
        span.textContent = selectedValue;
        cell.appendChild(span);
        return true;
      }
    }
    return false;
  }

  // CASO ESPECIAL: "Estado" con opciones Abierta/Cerrada.
  // Buscar la celda con el label "Estado" y poner el valor en la
  // siguiente celda vacía.
  if (
    normLabel === "estado" &&
    options.includes("Abierta") &&
    options.includes("Cerrada")
  ) {
    const normFieldLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
    const cells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
    for (const cell of cells) {
      if (cell.querySelector(".rs-filled-value")) continue;
      const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (cellText === normFieldLabel || (normFieldLabel.length >= 5 && cellText.startsWith(normFieldLabel))) {
        // Buscar la siguiente celda vacía en la misma fila
        const tr = cell.closest("tr");
        if (tr) {
          const rowCells = Array.from(tr.querySelectorAll("td, th")) as HTMLTableCellElement[];
          const cellIdx = rowCells.indexOf(cell);
          for (let i = cellIdx + 1; i < rowCells.length; i++) {
            const target = rowCells[i];
            const targetText = (target.textContent || "").replace(/\s/g, "");
            if (targetText.length === 0) {
              while (target.firstChild) target.removeChild(target.firstChild);
              const span = document.createElement("span");
              span.textContent = selectedValue;
              target.appendChild(span);
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  // Comportamiento estándar para otros selects
  const cells = Array.from(
    root.querySelectorAll("td, th")
  ) as HTMLTableCellElement[];

  let marked = false;
  for (const cell of cells) {
    const text = cell.textContent || "";
    const normText = normalizeText(text);
    if (!normText) continue;
    const isOption = options.some(
      (opt) => normalizeText(opt) === normText || normText.includes(normalizeText(opt))
    );
    if (!isOption) continue;

    if (normText.includes(normSel) || normSel.includes(normText)) {
      cell.classList.add("rs-option-selected");
      const strong = document.createElement("strong");
      strong.textContent = "✓ ";
      cell.insertBefore(strong, cell.firstChild);
      marked = true;
    }
  }

  return marked;
}

// ============================================================
// Asignación de imágenes a sección SOPORTES
// ============================================================

/**
 * Normaliza labels tipo "FOTO 1", "FOTO1", "foto 2", etc. a
 * "foto1", "foto2" — para matching robusto (sin importar
 * espacios o mayúsculas). Maneja typos como "FOTO2".
 */
function normalizePhotoLabel(s: string): string {
  const m = (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .match(/foto\s*(\d+)/);
  return m ? `foto${m[1]}` : "";
}

/**
 * Encuentra la sección SOPORTES dentro del documento: la tabla
 * que contiene una celda con el texto "SOPORTES". Si no la
 * encuentra por texto exacto, busca la tabla con más celdas
 * cuyo texto coincida con el patrón "FOTO N".
 */
function findSoportesTable(root: HTMLElement): HTMLTableElement | null {
  const tables = Array.from(root.querySelectorAll("table"));
  // 1. Buscar tabla con celda que diga "SOPORTES"
  for (const t of tables) {
    const cells = Array.from(t.querySelectorAll("td, th"));
    if (
      cells.some((c) =>
        normalizeText(c.textContent || "").replace(/\s+/g, "") === "soportes"
      )
    ) {
      return t;
    }
  }
  // 2. Buscar tabla con más celdas "FOTO N"
  let best: HTMLTableElement | null = null;
  let bestCount = 0;
  for (const t of tables) {
    const cells = Array.from(t.querySelectorAll("td, th"));
    const count = cells.filter((c) => normalizePhotoLabel(c.textContent || "")).length;
    if (count > bestCount) {
      bestCount = count;
      best = t;
    }
  }
  return best;
}

/**
 * Encuentra todas las celdas "FOTO N" dentro de la tabla
 * SOPORTES y las devuelve ordenadas por N. Cada entrada
 * incluye la celda etiqueta y la celda destino donde debe
 * insertarse la imagen.
 *
 * Estrategia para encontrar la celda destino:
 *   1. Siguiente celda vacía en la misma fila.
 *   2. Si no hay, la propia celda "FOTO N" si está vacía.
 *   3. Si no, se pasa `targetCell: null` y la asignación
 *      creará una nueva celda <td> al lado de "FOTO N".
 */
function findSoportesSlots(
  root: HTMLElement,
  tableModels: TableModels,
  soportesTable: HTMLTableElement
): { labelCell: HTMLTableCellElement; targetCell: HTMLTableCellElement | null; photoNum: number; rowIdx: number }[] {
  const model = tableModels.get(soportesTable);
  if (!model) return [];

  const slots: { labelCell: HTMLTableCellElement; targetCell: HTMLTableCellElement | null; photoNum: number; rowIdx: number }[] = [];
  const cells = Array.from(soportesTable.querySelectorAll("td, th")) as HTMLTableCellElement[];
  for (const cell of cells) {
    const photoNum = parseInt(normalizePhotoLabel(cell.textContent || "").replace("foto", ""), 10);
    if (!photoNum) continue;
    const cellInfo = model.cells.find((c) => c.el === cell);
    if (!cellInfo) continue;
    // 1. Siguiente celda vacía en la misma fila
    const sameRowCells = model.cells
      .filter((c) => c.rowIdx === cellInfo.rowIdx && c.colStart >= cellInfo.colEnd)
      .sort((a, b) => a.colStart - b.colStart);
    let targetCell: HTMLTableCellElement | null = null;
    for (const c of sameRowCells) {
      if (isEmptyCell(c.el)) {
        targetCell = c.el;
        break;
      }
    }
    // 2. Si no hay celda vacía en la misma fila, usar la celda misma
    if (!targetCell && isEmptyCell(cell)) {
      targetCell = cell;
    }
    slots.push({ labelCell: cell, targetCell, photoNum, rowIdx: cellInfo.rowIdx });
  }
  slots.sort((a, b) => a.photoNum - b.photoNum);
  return slots;
}

/**
 * Asigna imágenes de los campos tipo "image" a las celdas "FOTO N"
 * de la sección SOPORTES. Estrategia:
 *   1. Si el label del campo coincide (con normalizePhotoLabel)
 *      con el número de un slot, asignarlo directamente.
 *   2. Si no hay coincidencia por label, asignar en orden:
 *      primer campo image sin asignar → primer slot libre.
 * Devuelve el número de imágenes asignadas.
 */
function assignImagesToSoportesSlots(
  root: HTMLElement,
  tableModels: TableModels,
  imageFields: TemplateField[],
  submission: FormSubmission
): number {
  const soportesTable = findSoportesTable(root);
  if (!soportesTable) {
    console.warn(
      "[docx-fill-pdf]",
      "  no se encontró tabla SOPORTES, las imágenes se insertarán por label directo"
    );
    // Fallback: no se encontró tabla SOPORTES con celdas "FOTO N".
    // Para image-gallery, buscar la celda con el label "EVIDENCIAS
    // FOTOGRAFICAS" usando startsWith matching e inyectar las imágenes
    // ahí. Para image normal, buscar por label directo.
    let count = 0;
    for (const field of imageFields) {
      const value = submission.data[field.id] ?? "";
      if (!value) continue;
      if (field.type === "image-gallery") {
        // Deserializar JSON array de data URLs
        try {
          const imgs = JSON.parse(value) as string[];
          if (!Array.isArray(imgs)) continue;
          // Buscar celda con el label del campo usando startsWith
          const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
          const allCells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
          let target: HTMLTableCellElement | null = null;
          for (const cell of allCells) {
            if (cell.querySelector(".rs-filled-value") || cell.querySelector(".rs-injected-img")) continue;
            const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
            if (!cellText) continue;
            if (cellText === normLabel || (normLabel.length >= 5 && cellText.startsWith(normLabel))) {
              target = cell;
              break;
            }
          }
          if (target) {
            // Crear galería de imágenes en la celda
            const galleryWrap = document.createElement("div");
            galleryWrap.className = "rs-evidencias-gallery";
            galleryWrap.style.cssText = "display: flex; flex-wrap: wrap; gap: 8px; padding: 8px;";
            for (const url of imgs) {
              if (typeof url === "string" && url.startsWith("data:image/")) {
                const imgWrap = document.createElement("div");
                imgWrap.style.cssText = "display: inline-block; margin: 4px; vertical-align: top;";
                const img = document.createElement("img");
                img.src = url;
                img.style.cssText = "max-width: 240px; max-height: 180px; width: auto; height: auto; object-fit: contain; border: 1px solid #ddd; border-radius: 4px; padding: 2px; background: #fff;";
                imgWrap.appendChild(img);
                galleryWrap.appendChild(imgWrap);
                count++;
              }
            }
            target.appendChild(galleryWrap);
          }
        } catch {
          /* noop */
        }
      } else if (value.startsWith("data:image/")) {
        // image normal: buscar celda con label y inyectar
        const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
        const allCells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
        for (const cell of allCells) {
          if (cell.querySelector(".rs-filled-value") || cell.querySelector(".rs-injected-img")) continue;
          const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
          if (!cellText) continue;
          if (cellText === normLabel || (normLabel.length >= 5 && cellText.startsWith(normLabel))) {
            const wrap = document.createElement("div");
            wrap.className = "rs-injected-img";
            const img = document.createElement("img");
            img.src = value;
            img.style.maxWidth = "360px";
            img.style.maxHeight = "200px";
            img.style.width = "100%";
            img.style.objectFit = "contain";
            wrap.appendChild(img);
            cell.appendChild(wrap);
            count++;
            break;
          }
        }
      }
    }
    return count;
  }

  const slots = findSoportesSlots(root, tableModels, soportesTable);
  console.log(
    "[docx-fill-pdf]",
    `  tabla SOPORTES encontrada, ${slots.length} slots FOTO disponibles`,
    slots.map((s) => `FOTO ${s.photoNum}(targetCell=${s.targetCell ? "OK" : "null"})`).join(", ")
  );

  if (slots.length === 0) return 0;

  let assigned = 0;
  const usedSlots = new Set<number>();

  // Helper: obtiene o crea la celda destino para un slot.
  // Si el slot no tiene targetCell, crea una nueva <td> al lado
  // de la celda "FOTO N" en la misma fila.
  const getOrCreateTargetCell = (slot: { labelCell: HTMLTableCellElement; targetCell: HTMLTableCellElement | null; photoNum: number; rowIdx: number }): HTMLTableCellElement => {
    if (slot.targetCell) return slot.targetCell;
    // Crear nueva celda al lado de la etiqueta FOTO N
    const tr = slot.labelCell.parentElement as HTMLTableRowElement | null;
    if (tr) {
      const td = document.createElement("td");
      td.className = "rs-soporte-target";
      // Insertar la nueva celda después de la celda "FOTO N"
      if (slot.labelCell.nextSibling) {
        tr.insertBefore(td, slot.labelCell.nextSibling);
      } else {
        tr.appendChild(td);
      }
      console.log(
        "[docx-fill-pdf]",
        `  creada nueva celda <td> para FOTO ${slot.photoNum} (no existía celda destino)`
      );
      slot.targetCell = td;
      return td;
    }
    // Último recurso: usar la propia celda "FOTO N" (limpiándola primero)
    console.warn(
      "[docx-fill-pdf]",
      `  no se pudo crear celda destino para FOTO ${slot.photoNum}, usando celda etiqueta`
    );
    slot.targetCell = slot.labelCell;
    return slot.labelCell;
  };

  // Construir lista plana de imágenes individuales a partir de los
  // campos image e image-gallery. Para image-gallery, deserializamos
  // el JSON y emitimos cada imagen como una entrada individual con
  // un label tipo "Foto 1", "Foto 2", etc.
  type FlatImage = { dataUrl: string; label: string; field: TemplateField };
  const flat: FlatImage[] = [];
  for (const field of imageFields) {
    const raw = submission.data[field.id] ?? "";
    if (field.type === "image-gallery") {
      // Deserializar JSON array de data URLs
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((url, i) => {
            if (typeof url === "string" && url.startsWith("data:image/")) {
              flat.push({ dataUrl: url, label: `Foto ${i + 1}`, field });
            }
          });
        }
      } catch {
        /* noop */
      }
    } else if (raw.startsWith("data:image/")) {
      flat.push({ dataUrl: raw, label: field.label, field });
    }
  }
  if (flat.length === 0) return 0;

  // Paso 1: matching directo por label (ej: campo "Foto 1" → slot photoNum=1)
  for (const img of flat) {
    const fieldPhotoNum = parseInt(normalizePhotoLabel(img.label).replace("foto", ""), 10);
    if (!fieldPhotoNum) continue;
    const slot = slots.find((s) => s.photoNum === fieldPhotoNum && !usedSlots.has(s.photoNum));
    if (slot) {
      const target = getOrCreateTargetCell(slot);
      injectValueIntoCell(target, img.field, img.dataUrl);
      usedSlots.add(slot.photoNum);
      assigned++;
      console.log(
        "[docx-fill-pdf]",
        `  asignado "${img.label}" → FOTO ${slot.photoNum} (match directo por label)`
      );
    }
  }

  // Paso 2: imágenes restantes → asignar al primer slot libre
  for (const img of flat) {
    const fieldPhotoNum = parseInt(normalizePhotoLabel(img.label).replace("foto", ""), 10);
    if (fieldPhotoNum && usedSlots.has(fieldPhotoNum)) continue;
    const slot = slots.find((s) => !usedSlots.has(s.photoNum));
    if (!slot) {
      console.warn(
        "[docx-fill-pdf]",
        `  no hay más slots FOTO disponibles para "${img.label}"`
      );
      break;
    }
    const target = getOrCreateTargetCell(slot);
    injectValueIntoCell(target, img.field, img.dataUrl);
    usedSlots.add(slot.photoNum);
    assigned++;
    console.log(
      "[docx-fill-pdf]",
      `  asignado "${img.label}" → FOTO ${slot.photoNum} (asignación en orden)`
    );
  }

  return assigned;
}

// ============================================================
// Búsqueda de celdas por etiqueta
// ============================================================

type LabelMatch = {
  cell: HTMLTableCellElement;
  rowIdx: number;
};

/**
 * Busca celdas cuyo texto (normalizado) coincide con la
 * etiqueta del campo. Usa matching tolerante:
 *  - Comparación normalizada exacta.
 *  - Subcadena en cualquier dirección.
 *  - Coincidencia de las primeras N palabras (para typos como
 *    "ACITIVDAD" vs "ACTIVIDAD").
 */
function findCellsMatchingLabel(
  root: HTMLElement,
  label: string
): LabelMatch[] {
  const norm = normalizeText(label);
  if (!norm) return [];

  // Palabras significativas de la etiqueta (ignorando
  // conectores comunes)
  const stopWords = new Set(["de", "la", "el", "en", "y", "a", "del", "los", "las"]);
  const labelWords = norm
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w));
  // Tomar las primeras 2 palabras significativas como núcleo
  const labelCore = labelWords.slice(0, 2).join(" ");
  const labelPrefix = norm.split(/\s+/).slice(0, 3).join(" ");

  const matches: LabelMatch[] = [];
  const cells = Array.from(
    root.querySelectorAll("td, th")
  ) as HTMLTableCellElement[];

  // Calcular rowIdx aproximado contando <tr> previos
  for (const cell of cells) {
    const text = cell.textContent || "";
    const normText = normalizeText(text);
    if (!normText) continue;

    const rowIdx = getCellRowIndex(cell);

    // 1. Coincidencia exacta (normalizada)
    if (normText === norm) {
      matches.push({ cell, rowIdx });
      continue;
    }
    // 1b. Coincidencia tipo "FOTO N" (maneja typos como "FOTO2")
    // Normaliza "FOTO 1", "FOTO1", "foto 1" → "foto1"
    const fieldPhoto = normalizePhotoLabel(label);
    const cellPhoto = normalizePhotoLabel(text);
    if (fieldPhoto && cellPhoto && fieldPhoto === cellPhoto) {
      matches.push({ cell, rowIdx });
      continue;
    }
    // 2. La etiqueta es subcadena del texto de la celda
    if (normText.includes(norm)) {
      matches.push({ cell, rowIdx });
      continue;
    }
    // 3. El texto de la celda es subcadena de la etiqueta
    if (norm.includes(normText) && normText.length >= 5) {
      matches.push({ cell, rowIdx });
      continue;
    }
    // 4. Coincidencia de prefijo (primeras 3 palabras)
    if (labelPrefix && normText.startsWith(labelPrefix)) {
      matches.push({ cell, rowIdx });
      continue;
    }
    // 5. Coincidencia de núcleo (primeras 2 palabras significativas)
    if (labelCore && normText.includes(labelCore)) {
      matches.push({ cell, rowIdx });
      continue;
    }
  }

  return matches;
}

function getCellRowIndex(cell: HTMLTableCellElement): number {
  const tr = cell.closest("tr");
  if (!tr) return 0;
  const table = tr.closest("table");
  if (!table) return 0;
  const allRows = Array.from(table.querySelectorAll("tr"));
  return allRows.indexOf(tr);
}

// ============================================================
// Encontrar la celda destino para inyectar el valor
// ============================================================

/**
 * Dada una celda que contiene la etiqueta, encuentra la celda
 * donde debe ir el valor. Estrategia:
 *
 *   1. Si la siguiente celda en la MISMA fila está vacía,
 *      usarla (ej: "TEMA A TRATAR" | <vacío>).
 *   2. Si no, buscar en la SIGUIENTE fila una celda cuyas
 *      columnas se solapen con las de la etiqueta
 *      (ej: fila 1 tiene "LUGAR" en col 0-7; fila 2 tiene
 *      <vacío> en col 0-7 → usar esa).
 *   3. Si no hay siguiente fila o no hay celda que se solape,
 *      devolver null.
 */
function findTargetCellForLabel(
  root: HTMLElement,
  tableModels: TableModels,
  match: LabelMatch
): HTMLTableCellElement | null {
  const table = match.cell.closest("table") as HTMLTableElement | null;
  if (!table) return null;
  const model = tableModels.get(table);
  if (!model) return null;

  // Posición de columna de la celda etiqueta
  const labelCellInfo = model.cells.find((c) => c.el === match.cell);
  if (!labelCellInfo) return null;

  // Estrategia 1: siguiente celda vacía en la misma fila
  const sameRowCells = model.cells
    .filter(
      (c) =>
        c.rowIdx === labelCellInfo.rowIdx &&
        c.colStart >= labelCellInfo.colEnd
    )
    .sort((a, b) => a.colStart - b.colStart);

  for (const c of sameRowCells) {
    if (isEmptyCell(c.el)) {
      return c.el;
    }
  }

  // Estrategia 2: celda en la siguiente fila que se solape
  const nextRowIdx = labelCellInfo.rowIdx + 1;
  const nextRowCells = model.cells
    .filter((c) => c.rowIdx === nextRowIdx)
    .sort((a, b) => a.colStart - b.colStart);

  // Buscar celda cuyo rango de columnas se solape con el de
  // la etiqueta (al menos 1 columna en común)
  for (const c of nextRowCells) {
    const overlap = Math.min(c.colEnd, labelCellInfo.colEnd) -
      Math.max(c.colStart, labelCellInfo.colStart);
    if (overlap > 0 && isEmptyCell(c.el)) {
      return c.el;
    }
  }

  // Estrategia 3: si la etiqueta ocupa toda la fila (colStart=0,
  // colEnd=ancho total), usar la primera celda de la siguiente
  // fila
  if (labelCellInfo.colStart === 0 && nextRowCells.length > 0) {
    const firstEmpty = nextRowCells.find((c) => isEmptyCell(c.el));
    if (firstEmpty) return firstEmpty.el;
  }

  return null;
}

function isEmptyCell(cell: HTMLTableCellElement): boolean {
  const text = (cell.textContent || "").replace(/\s/g, "");
  // También considerar vacío si solo tiene <br> o <p></p>
  const hasImg = cell.querySelector("img");
  return text.length === 0 && !hasImg;
}

// ============================================================
// Participantes
// ============================================================

function injectParticipants(
  root: HTMLElement,
  tableModels: TableModels,
  field: TemplateField,
  value: string
): void {
  const rows = parseParticipants(value);
  if (rows.length === 0) return;
  const columns = field.columns ?? [];
  if (columns.length === 0) return;

  // ============================================================
  // Buscar la sección de participantes dentro del documento.
  // ============================================================
  // El DOCX puede tener:
  //   (a) Una tabla dedicada cuyo encabezado coincide con las columnas
  //       de participantes. En ese caso, usamos esa tabla.
  //   (b) UNA SOLA tabla gigante que contiene todo el formulario
  //       (TIPO DE ACTIVIDAD, TEMA, OBJETIVO, etc.) y, en alguna fila
  //       intermedia, el encabezado de participantes (N° | NOMBRE |
  //       CÉDULA | CARGO | FIRMA) seguido de filas pre-cargadas.
  //       En este caso, necesitamos:
  //         - Identificar la fila de encabezado de participantes.
  //         - Crear una NUEVA tabla independiente con ese encabezado
  //           y las filas diligenciadas.
  //         - Eliminar las filas pre-cargadas (encabezado + datos)
  //           de la tabla original para que no aparezcan duplicadas.
  const tables = Array.from(root.querySelectorAll("table"));

  // Estrategia: buscar la primera fila <tr> (en cualquier tabla) cuyo
  // contenido coincida con las columnas de participantes.
  // IMPORTANTE: ignorar las tablas que hayan sido insertadas por una
  // llamada previa a `injectParticipants` (marcadas con
  // `data-rs-injected="true"`), porque esas tablas contienen el
  // encabezado N°|Nombre|... que SÍ coincidiría con las columnas
  // buscadas, pero NO queremos reutilizarlas para otro campo
  // participants.
  let foundTable: HTMLTableElement | null = null;
  let foundHeaderRow: HTMLTableRowElement | null = null;
  let foundHeaderRowIndex = -1;

  for (const table of tables) {
    // Saltar tablas marcadas como inyectadas previamente
    if (table.getAttribute("data-rs-injected") === "true") {
      continue;
    }
    // Saltar tablas dentro de un contenedor .rs-participants-section
    // (otra tabla insertada previamente, envuelta en un <div>)
    let ancestor: Element | null = table.parentElement;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (
        ancestor.getAttribute &&
        ancestor.getAttribute("data-rs-injected") === "true"
      ) {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentElement;
    }
    if (isInjected) continue;

    const allRows = Array.from(table.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr"));
    for (let i = 0; i < allRows.length; i++) {
      const row = allRows[i];
      // IMPORTANTE: usar `:scope > td, :scope > th` para obtener solo
      // las celdas DIRECTAS de esta fila, no las celdas de tablas
      // anidadas dentro de la fila (que podrían ser tablas
      // insertadas previamente por injectParticipants).
      const cells = Array.from(row.querySelectorAll(":scope > td, :scope > th"));
      if (cells.length === 0) continue;
      // Filtrar celdas vacías: no deben contar como match porque
      // `normCol.includes("")` es `true` (todo string incluye la
      // cadena vacía), lo que causaba falsos positivos en filas
      // con celdas vacías (ej: "Tipo de reunión:" + celdas vacías).
      const nonEmptyCells = cells.filter((c) => (c.textContent || "").trim().length > 0);
      const cellTexts = nonEmptyCells.map((c) => normalizeText(c.textContent || ""));
      let matchCount = 0;
      for (const col of columns) {
        const normCol = normalizeText(col);
        if (!normCol) continue;
        if (cellTexts.some((t) => t.length > 0 && (t.includes(normCol) || normCol.includes(t)))) {
          matchCount++;
        }
      }
      // Necesitamos que coincidan al menos la mitad de las columnas Y
      // que la fila tenga el mismo número de celdas que las columnas
      // (para evitar falsos positivos con filas que tienen pocas celdas).
      // Además, las celdas no vacías deben ser al menos la mitad de las
      // columnas buscadas (para evitar filas con solo 1-2 labels y el
      // resto vacío).
      if (
        matchCount >= Math.ceil(columns.length / 2) &&
        nonEmptyCells.length >= Math.ceil(columns.length / 2) &&
        cells.length >= columns.length
      ) {
        foundTable = table;
        foundHeaderRow = row as HTMLTableRowElement;
        foundHeaderRowIndex = i;
        break;
      }
    }
    if (foundTable) break;
  }

  let targetTable: HTMLTableElement | null = null;
  let headerRow: HTMLTableRowElement | null = null;

  if (foundTable && foundHeaderRow) {
    // Caso (a): la fila de encabezado es la primera fila de la tabla →
    // usamos la tabla entera.
    if (foundHeaderRowIndex === 0) {
      targetTable = foundTable;
      headerRow = foundHeaderRow;
    } else {
      // Caso (b): la fila de encabezado está en una posición intermedia
      // de una tabla más grande. Necesitamos:
      //   1. Crear una NUEVA tabla independiente con el encabezado.
      //   2. Eliminar de la tabla original la fila de encabezado y
      //      todas las filas subsiguientes que pertenezcan a la
      //      sección de participantes (hasta encontrar una fila
      //      vacía de separación o el final de la tabla).
      const allRows = Array.from(foundTable.querySelectorAll("tr"));
      const newTable = document.createElement("table");
      newTable.className = "rs-participants-table";
      // Marcar como inyectada para que no sea reutilizada por otra
      // llamada a injectParticipants.
      newTable.setAttribute("data-rs-injected", "true");

      // Mover la fila de encabezado a la nueva tabla
      const newTbody = document.createElement("tbody");
      const newThead = document.createElement("thead");
      newThead.appendChild(foundHeaderRow);
      newTable.appendChild(newThead);
      newTable.appendChild(newTbody);

      // Eliminar de la tabla original todas las filas desde el encabezado
      // de participantes hasta el final (o hasta una fila que tenga
      // diferente número de celdas, indicando fin de la sección).
      const headerCellCount = foundHeaderRow.querySelectorAll("td, th").length;
      const rowsToRemove: HTMLTableRowElement[] = [];
      for (let i = foundHeaderRowIndex + 1; i < allRows.length; i++) {
        const row = allRows[i];
        const cells = row.querySelectorAll("td, th");
        // Si la fila tiene el mismo número de celdas que el encabezado,
        // es parte de la sección de participantes → eliminarla.
        // Si tiene diferente número, podría ser otra sección → parar.
        if (cells.length === headerCellCount) {
          rowsToRemove.push(row);
        } else {
          // Si la fila tiene diferente estructura, paramos para no
          // eliminar contenido que no sea de participantes.
          break;
        }
      }

      // Remover las filas identificadas de la tabla original
      for (const row of rowsToRemove) {
        row.parentElement?.removeChild(row);
      }
      console.log(
        `[docx-fill-pdf] injectParticipants: ${rowsToRemove.length} filas pre-cargadas de participantes eliminadas de la tabla original.`
      );

      // Insertar la nueva tabla justo después de la tabla original
      const parent = foundTable.parentElement;
      if (parent) {
        const nextSibling = foundTable.nextElementSibling;
        if (nextSibling) {
          parent.insertBefore(newTable, nextSibling);
        } else {
          parent.appendChild(newTable);
        }
      }

      targetTable = newTable;
      headerRow = foundHeaderRow;
    }
  }

  // Si no encontramos la sección de participantes en ninguna tabla,
  // crear una nueva e insertarla:
  //   1. PRIMERO intentar dentro de la sección "PARTICIPANTES EN LA REUNIÓN"
  //      (si existe en el documento). Esto es necesario porque algunos DOCX
  //      (ej: Acta de Reunión) traen los participantes en una celda gigante
  //      con párrafos Nombre/Cargo/Firma pre-cargados, no en una tabla con
  //      columnas. En ese caso, limpiamos la celda pre-cargada y agregamos
  //      la nueva tabla dentro de esa sección.
  //   2. Si no existe la sección PARTICIPANTES, intentar debajo del OBJETIVO.
  //   3. Si tampoco hay OBJETIVO, agregar al final del documento.
  if (!targetTable || !headerRow) {
    const newTable = buildParticipantsTable(field, value);
    if (newTable) {
      // Envolver la tabla en un contenedor con el label del campo como
      // título, para que sea claro a qué sub-grupo pertenece (ej:
      // "Miembros del Comité" vs "Invitados a la reunión").
      const wrapped = wrapParticipantsTableWithTitle(newTable, field.label);

      // Estrategia 1: sección PARTICIPANTES EN LA REUNIÓN
      const insertedInSection = tryInsertIntoParticipantsSection(root, wrapped);
      if (insertedInSection) return;

      // Estrategia 2: debajo del OBJETIVO
      const insertedAfterObjective = tryInsertAfterObjective(root, wrapped);
      if (insertedAfterObjective) return;

      // Estrategia 3: al final del documento
      root.appendChild(document.createElement("hr"));
      root.appendChild(wrapped);
    }
    return;
  }

  // Asegurar que la tabla tenga <tbody>
  let tbody = targetTable.querySelector("tbody");
  if (!tbody) {
    tbody = document.createElement("tbody");
    targetTable.appendChild(tbody);
  }

  // ============================================================
  // Limpiar TODAS las filas preexistentes en la tabla objetivo.
  // ============================================================
  // El DOCX original suele venir con filas pre-cargadas (empleados
  // preexistentes como plantilla) que el usuario NO diligenció en
  // esta sesión. Esas filas no deben aparecer en el PDF final;
  // solo deben aparecer las filas que el usuario ingresó en el
  // formulario. Por eso removemos TODAS las filas existentes en
  // el tbody antes de insertar las filas diligenciadas.
  const preExistingRows = Array.from(tbody.querySelectorAll("tr"));
  let removedCount = 0;
  for (const tr of preExistingRows) {
    tbody.removeChild(tr);
    removedCount++;
  }
  if (removedCount > 0) {
    console.log(
      `[docx-fill-pdf] injectParticipants: ${removedCount} filas preexistentes eliminadas (se conservarán solo las diligenciadas).`
    );
  }

  // Insertar las filas diligenciadas por el usuario.
  const headerCells = Array.from(headerRow.querySelectorAll("td, th"));
  const colMap = mapColumnsToHeaderIndices(headerCells, columns);

  // Extraer los colspans del encabezado para replicarlos en cada fila
  // nueva. Si el encabezado tiene celdas con colspan (p.ej. N°=1,
  // NOMBRE=5, CÉDULA=1, CARGO=2, FIRMA=2 → 11 columnas visuales),
  // las filas nuevas deben tener los mismos colspans para que los
  // datos se alineen correctamente con las columnas del encabezado.
  const colspans = headerCells.map((cell) => {
    const cs = cell.getAttribute("colspan");
    const n = cs ? parseInt(cs, 10) : 1;
    return Number.isFinite(n) && n > 0 ? n : 1;
  });

  for (const rowData of rows) {
    const tr = buildParticipantRow(colMap, columns, rowData, tbody.children.length + 1, colspans);
    tbody.appendChild(tr);
  }

  // ============================================================
  // Reemplazar la sección "VERIFICACIÓN DE ASISTENCIA INTEGRANTES
  // DEL COMITÉ" del DOCX original por la tabla diligenciada.
  // Si no se encuentra, dejar la tabla en su posición actual.
  // ============================================================
  replaceVerificationSection(root, targetTable);
}

/**
 * Busca la sección "VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ"
 * del DOCX original y la REEMPLAZA por `targetTable`. Si la encuentra,
 * elimina todas las filas de la tabla que pertenezcan a esa sección
 * (cabecera "Nombres y Apellidos" / "Cargo" / "¿Asistió?" / "Si" / "No"
 * + filas de datos "Presidente", "Suplente", "Secretario", etc.) e
 * inserta la nueva tabla en su lugar.
 */
function replaceVerificationSection(
  root: HTMLElement,
  targetTable: HTMLElement
): void {
  // 1. Buscar la celda cuyo texto contenga "VERIFICACIÓN DE ASISTENCIA"
  const allCells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];
  let verificationCell: HTMLTableCellElement | null = null;
  for (const cell of allCells) {
    const text = normalizeText(cell.textContent || "");
    if (!text) continue;
    if (
      text.includes("verificacion de asistencia") ||
      text.includes("asistencia integrantes") ||
      text.includes("integrantes del comite")
    ) {
      verificationCell = cell;
      break;
    }
  }
  if (!verificationCell) {
    console.log("[docx-fill-pdf] replaceVerificationSection: no se encontró sección.");
    return;
  }

  // 2. Subir a la tabla que contiene esa celda
  const table = verificationCell.closest("table");
  if (!table) return;
  const allRows = Array.from(table.querySelectorAll("tr"));
  const verificationRow = verificationCell.closest("tr");
  if (!verificationRow) return;
  const verificationRowIdx = allRows.indexOf(verificationRow);

  // 3. Identificar y eliminar todas las filas de la sección de verificación
  const rowsToRemove: HTMLTableRowElement[] = [];
  const isVerificationRow = (row: HTMLTableRowElement): boolean => {
    const text = normalizeText(row.textContent || "");
    if (!text || text.replace(/\s/g, "").length === 0) return true;
    if (text.includes("verificacion de asistencia")) return true;
    if (text.includes("nombres y apellidos")) return true;
    if (text.includes("cargo")) return true;
    if (text.includes("asistio")) return true;
    if (text.includes("si") && text.includes("no")) return true;
    if (text === "si" || text === "no") return true;
    if (text.includes("presidente")) return true;
    if (text.includes("suplente")) return true;
    if (text.includes("secretario")) return true;
    return false;
  };

  for (let i = verificationRowIdx; i < allRows.length; i++) {
    if (isVerificationRow(allRows[i])) {
      rowsToRemove.push(allRows[i]);
    } else {
      break;
    }
  }

  // 4. Insertar la tabla diligenciada ANTES de la primera fila de verificación
  if (rowsToRemove.length > 0) {
    const insertBefore = rowsToRemove[0];
    const parent = insertBefore.parentElement;
    if (parent) {
      parent.insertBefore(targetTable, insertBefore);
    }
    // 5. Eliminar todas las filas de verificación
    for (const row of rowsToRemove) {
      row.parentElement?.removeChild(row);
    }
    console.log(`[docx-fill-pdf] replaceVerificationSection: ${rowsToRemove.length} filas eliminadas, tabla insertada en su lugar.`);
  }
}

/**
 * Envuelve una tabla de participantes en un <div> con un título H3
 * arriba, para que sea claro a qué sub-grupo pertenece (ej: "Miembros
 * del Comité" vs "Invitados a la reunión").
 *
 * Si `title` está vacío, devuelve la tabla sin envolver.
 */
function wrapParticipantsTableWithTitle(
  table: HTMLTableElement,
  title: string
): HTMLElement {
  // Marcar la tabla y el wrapper como inyectados para que NO sean
  // considerados como "tabla existente" en llamadas posteriores a
  // injectParticipants (que buscaría otra fila de encabezado y
  // reutilizaría esta tabla recién creada, eliminando las filas
  // previas).
  table.setAttribute("data-rs-injected", "true");

  if (!title || !title.trim()) {
    return table;
  }
  const wrap = document.createElement("div");
  wrap.className = "rs-participants-section";
  wrap.setAttribute("data-rs-participants-label", title.trim());
  wrap.setAttribute("data-rs-injected", "true");

  const h = document.createElement("h3");
  h.textContent = title.trim();
  h.style.cssText =
    "font-size: 11pt; color: #1a3a5c; font-weight: bold; margin: 12px 0 4px 0; text-transform: uppercase; letter-spacing: 0.3px;";
  wrap.appendChild(h);
  wrap.appendChild(table);
  return wrap;
}

/**
 * Busca la sección "PARTICIPANTES EN LA REUNIÓN" (o similares) dentro
 * del documento y, si la encuentra, inserta `wrappedTable` dentro de
 * esa sección. Si la sección contiene párrafos pre-cargados con
 * "Nombre:", "Cargo:", "Firma:" (como en el DOCX Acta de Reunión),
 * esos párrafos se eliminan para dejar sitio a la tabla diligenciada.
 *
 * Retorna `true` si se encontró la sección y se insertó la tabla;
 * `false` en caso contrario (el caller debe hacer fallback).
 *
 * Estrategia:
 *   1. Buscar la celda <td>/<th> cuyo texto contenga "participantes"
 *      (normalizado). Típicamente es una celda con colspan grande
 *      que sirve de título de sección.
 *   2. Tomar la fila siguiente (<tr> siguiente) dentro de la misma
 *      tabla: suele ser la celda gigante con los párrafos
 *      pre-cargados.
 *   3. Limpiar el contenido pre-cargado (eliminar los <p> que
 *      contengan "Nombre:", "Cargo:", "Firma:") de TODAS las celdas
 *      que estén en o después de la fila de participantes, dentro
 *      de la misma tabla.
 *   4. Insertar `wrappedTable` al final de la celda gigante (o de
 *      la celda "participantes" si no hay celda gigante).
 *
 * Si ya hay una tabla de participantes previa en esa sección
 * (porque se llamó antes con otro campo participants), la nueva
 * tabla se agrega DESPUÉS de la anterior, en orden.
 */
function tryInsertIntoParticipantsSection(
  root: HTMLElement,
  wrappedTable: HTMLElement
): boolean {
  // 1. Buscar celda cuyo texto contenga "participantes"
  const allCells = Array.from(
    root.querySelectorAll("td, th")
  ) as HTMLTableCellElement[];
  let participantesCell: HTMLTableCellElement | null = null;
  for (const cell of allCells) {
    const text = normalizeText(cell.textContent || "");
    if (!text) continue;
    if (text.includes("participantes en la reunion") ||
        text.includes("participantes en reunion") ||
        text === "participantes" ||
        /^participantes\b/.test(text)) {
      participantesCell = cell;
      break;
    }
  }
  if (!participantesCell) {
    console.log(
      "[docx-fill-pdf] tryInsertIntoParticipantsSection: no se encontró sección 'participantes'."
    );
    return false;
  }

  // 2. Subir a la fila (<tr>) que contiene la celda "participantes"
  const participantesRow = participantesCell.closest("tr");
  if (!participantesRow) {
    console.warn(
      "[docx-fill-pdf] tryInsertIntoParticipantsSection: celda 'participantes' sin <tr> ancestro."
    );
    return false;
  }

  // 3. Subir a la tabla que contiene esa fila
  const participantesTable = participantesRow.closest("table");
  if (!participantesTable) {
    console.warn(
      "[docx-fill-pdf] tryInsertIntoParticipantsSection: fila 'participantes' sin <table> ancestro."
    );
    return false;
  }

  // 4. Buscar la PRIMERA fila después de la fila "participantes"
  //    que tenga una celda con colspan grande (>=5) — esa suele ser
  //    la celda gigante con los párrafos Nombre/Cargo/Firma. Si no
  //    existe, usar la siguiente fila directamente.
  // IMPORTANTE: usar `:scope >` para obtener solo filas/celdas DIRECTAS
  // (sin anidadas), porque la celda gigante puede contener tablas
  // insertadas previamente por injectParticipants.
  const allRows = Array.from(
    participantesTable.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr")
  );
  const participantesRowIdx = allRows.indexOf(participantesRow as HTMLTableRowElement);
  let targetCell: HTMLTableCellElement | null = null;
  for (let i = participantesRowIdx + 1; i < allRows.length; i++) {
    const row = allRows[i];
    const cells = Array.from(
      row.querySelectorAll(":scope > td, :scope > th")
    ) as HTMLTableCellElement[];
    if (cells.length === 0) continue;
    // Tomar la celda con mayor colspan (la gigante)
    let best: HTMLTableCellElement | null = null;
    let bestCs = 0;
    for (const c of cells) {
      const cs = parseInt(c.getAttribute("colspan") || "1", 10);
      if (cs >= bestCs) {
        best = c;
        bestCs = cs;
      }
    }
    if (best) {
      targetCell = best;
      break;
    }
  }

  // Si no encontramos una celda gigante, usar directamente la celda
  // "participantes" como contenedor.
  const containerCell = targetCell || participantesCell;

  // 5. Limpiar el contenido pre-cargado: eliminar todos los <p> que
  //    contengan "Nombre:", "Cargo:", "Firma:" (los campos
  //    pre-cargados del DOCX original). También eliminar <ul>/<li>
  //    con encabezados como "Miembros del Comité", "Invitados a la
  //    reunión" si ya hemos insertado una tabla con ese mismo
  //    título (para no duplicar el encabezado).
  const paragraphs = Array.from(containerCell.querySelectorAll("p"));
  let removedPCount = 0;
  for (const p of paragraphs) {
    const text = (p.textContent || "").toLowerCase();
    if (/^\s*(nombre|cargo|firma)\s*:/i.test(p.textContent || "") ||
        /nombre:.*nombre:|cargo.*cargo|firma:.*firma:/i.test(p.textContent || "") ||
        /^\s*(nombre|cargo|firma)\s*:/i.test(text)) {
      p.parentElement?.removeChild(p);
      removedPCount++;
    }
  }
  // Eliminar también los <ul> que contengan "Miembros del Comité" /
  // "Invitados a la reunión" porque vamos a reemplazarlos por
  // encabezados H3 en las tablas.
  const uls = Array.from(containerCell.querySelectorAll("ul"));
  for (const ul of uls) {
    const text = normalizeText(ul.textContent || "");
    if (text.includes("miembros del comite") ||
        text.includes("invitados a la reunion") ||
        text.includes("miembros") ||
        text.includes("invitados")) {
      ul.parentElement?.removeChild(ul);
    }
  }
  if (removedPCount > 0) {
    console.log(
      `[docx-fill-pdf] tryInsertIntoParticipantsSection: ${removedPCount} párrafos pre-cargados eliminados.`
    );
  }

  // 6. Insertar la nueva tabla al FINAL de la celda contenedora.
  //    Si ya hay tablas de participantes previas (porque se llamó
  //    antes con otro campo), estas ya estarán en la celda y la
  //    nueva se agregará después, en orden.
  containerCell.appendChild(wrappedTable);
  console.log(
    "[docx-fill-pdf] tryInsertIntoParticipantsSection: tabla insertada en sección PARTICIPANTES."
  );
  return true;
}

/**
 * Intenta insertar `targetTable` inmediatamente DESPUÉS de la sección
 * "OBJETIVO DE LA ACTIVIDAD" en el documento.
 *
 * Retorna `true` si se encontró el OBJETIVO y se insertó la tabla;
 * `false` en caso contrario (el caller debe hacer fallback).
 *
 * Estrategia:
 *   1. Buscar el elemento (celda <td>/<th> o párrafo <p>) cuyo texto
 *      contenga "objetivo" (normalizado).
 *   2. Subir al <table> ancestro más cercano (la tabla que contiene
 *      la sección OBJETIVO). Si el objetivo está fuera de una tabla,
 *      usar el propio elemento como punto de inserción.
 *   3. Insertar `targetTable` justo después del punto de inserción.
 */
function tryInsertAfterObjective(
  root: HTMLElement,
  targetTable: HTMLElement
): boolean {
  // 1. Buscar elemento que contenga "objetivo"
  const allElements = Array.from(
    root.querySelectorAll("td, th, p, h1, h2, h3, h4, h5, h6, span, div")
  );
  let objectiveEl: Element | null = null;
  for (const el of allElements) {
    const text = normalizeText(el.textContent || "");
    if (!text) continue;
    // Coincidir "objetivo de la actividad" o solo "objetivo"
    if (text.includes("objetivo de la actividad") || text.includes("objetivo")) {
      objectiveEl = el;
      break;
    }
  }
  if (!objectiveEl) {
    console.log(
      "[docx-fill-pdf] tryInsertAfterObjective: no se encontró sección 'objetivo'."
    );
    return false;
  }

  // 2. Subir al <table> ancestro más cercano
  let insertionPoint: Element = objectiveEl;
  let ancestor: Element | null = objectiveEl.parentElement;
  while (ancestor && ancestor !== root) {
    if (ancestor.tagName.toLowerCase() === "table") {
      insertionPoint = ancestor;
      break;
    }
    ancestor = ancestor.parentElement;
  }

  // 3. Insertar la tabla justo después del insertionPoint
  const insertionParent = insertionPoint.parentElement;
  if (!insertionParent) {
    console.warn(
      "[docx-fill-pdf] tryInsertAfterObjective: insertionPoint sin parent."
    );
    return false;
  }
  // Si la tabla ya está en su sitio, no moverla
  if (targetTable.parentElement === insertionParent &&
      targetTable.previousElementSibling === insertionPoint) {
    console.log(
      "[docx-fill-pdf] tryInsertAfterObjective: tabla ya está después del OBJETIVO."
    );
    return true;
  }
  // Remover la tabla de su posición actual (si la tiene)
  if (targetTable.parentElement) {
    targetTable.parentElement.removeChild(targetTable);
  }
  const nextAfterInsertion = insertionPoint.nextElementSibling;
  if (nextAfterInsertion) {
    insertionParent.insertBefore(targetTable, nextAfterInsertion);
  } else {
    insertionParent.appendChild(targetTable);
  }
  console.log(
    "[docx-fill-pdf] tryInsertAfterObjective: tabla insertada debajo de la sección OBJETIVO."
  );
  return true;
}

/**
 * Mueve `targetTable` para que quede inmediatamente DESPUÉS de la
 * sección "OBJETIVO DE LA ACTIVIDAD" en el documento.
 *
 * Wrapper de `tryInsertAfterObjective` para el caso en que la tabla
 * ya existe en el documento y solo hay que moverla.
 */
function relocateTableAfterObjective(
  root: HTMLElement,
  targetTable: HTMLElement
): void {
  tryInsertAfterObjective(root, targetTable);
}

function mapColumnsToHeaderIndices(
  headerCells: Element[],
  columns: string[]
): Record<string, number> {
  const map: Record<string, number> = {};
  headerCells.forEach((cell, idx) => {
    const normHeader = normalizeText(cell.textContent || "");
    for (const col of columns) {
      const normCol = normalizeText(col);
      if (!(col in map) && (normHeader.includes(normCol) || normCol.includes(normHeader))) {
        map[col] = idx;
      }
    }
  });
  return map;
}

function findExistingParticipantRow(
  tbody: HTMLTableSectionElement,
  rowData: Record<string, string>,
  colMap: Record<string, number>
): HTMLTableRowElement | null {
  const cedulaKey = Object.keys(rowData).find((k) =>
    /cedula|c[eé]dula/i.test(k)
  );
  const cedula = cedulaKey ? rowData[cedulaKey] : "";
  const nombreKey = Object.keys(rowData).find((k) =>
    /nombre|name/i.test(k)
  );
  const nombre = nombreKey ? rowData[nombreKey] : "";

  const rows = Array.from(tbody.querySelectorAll("tr"));
  for (const tr of rows) {
    const cells = Array.from(tr.querySelectorAll("td, th"));
    // Buscar cédula
    if (cedula) {
      for (const cell of cells) {
        if ((cell.textContent || "").trim() === cedula.trim()) {
          return tr;
        }
      }
    }
    // Buscar nombre
    if (nombre) {
      for (const cell of cells) {
        if ((cell.textContent || "").trim() === nombre.trim()) {
          return tr;
        }
      }
    }
  }
  return null;
}

function fillParticipantRow(
  tr: HTMLTableRowElement,
  colMap: Record<string, number>,
  columns: string[],
  rowData: Record<string, string>
): void {
  const cells = Array.from(tr.querySelectorAll("td, th"));
  for (const col of columns) {
    const idx = colMap[col];
    if (idx === undefined || idx >= cells.length) continue;
    const cell = cells[idx] as HTMLTableCellElement;
    if (!isEmptyCell(cell)) continue; // no sobrescribir datos existentes
    const key = findMatchingKey(rowData, col);
    const value = key ? rowData[key] : "";
    if (!value) continue;
    if (/firma|signature|rubrica|r[uú]brica/i.test(col)) {
      if (value.startsWith("data:image/")) {
        const wrap = document.createElement("div");
        wrap.className = "rs-injected-img";
        const img = document.createElement("img");
        img.src = value;
        img.style.maxWidth = "90px";
        img.style.maxHeight = "32px";
        wrap.appendChild(img);
        cell.appendChild(wrap);
      } else {
        cell.textContent = value;
      }
    } else {
      cell.textContent = value;
    }
  }
}

function buildParticipantRow(
  colMap: Record<string, number>,
  columns: string[],
  rowData: Record<string, string>,
  rowNum: number,
  colspans?: number[]
): HTMLTableRowElement {
  const tr = document.createElement("tr");
  // Calcular número de columnas del encabezado
  const maxIdx = Math.max(...Object.values(colMap), columns.length - 1);
  for (let i = 0; i <= maxIdx; i++) {
    const td = document.createElement("td");
    // Aplicar el colspan del encabezado si está disponible, para que
    // la celda ocupe las mismas columnas visuales que su columna
    // correspondiente en el encabezado.
    if (colspans && colspans[i] && colspans[i] > 1) {
      td.colSpan = colspans[i];
    }
    // Buscar qué columna corresponde a este índice
    const colEntry = Object.entries(colMap).find(([, idx]) => idx === i);
    const colName = colEntry ? colEntry[0] : null;
    if (colName) {
      const key = findMatchingKey(rowData, colName);
      const value = key ? rowData[key] : "";
      if (/firma|signature|rubrica|r[uú]brica/i.test(colName)) {
        if (value && value.startsWith("data:image/")) {
          const wrap = document.createElement("div");
          wrap.className = "rs-injected-img";
          const img = document.createElement("img");
          img.src = value;
          img.style.maxWidth = "90px";
          img.style.maxHeight = "32px";
          wrap.appendChild(img);
          td.appendChild(wrap);
        } else {
          td.textContent = value || "";
        }
      } else if (/^(n°?|num|n[uú]mero)$/i.test(colName.trim())) {
        // Solo columnas literalmente llamadas "N°", "N", "Num" o
        // "Número" reciben el número de fila. Una regex anclada evita
        // falsos positivos con columnas como "Cargo en el comité",
        // donde la "n" de "en" caía en un límite de palabra.
        td.textContent = String(rowNum);
      } else {
        td.textContent = value || "";
      }
    } else if (i === 0) {
      td.textContent = String(rowNum);
    } else {
      td.innerHTML = "&nbsp;";
    }
    tr.appendChild(td);
  }
  return tr;
}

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
  // Marcar como inyectada para que no sea reutilizada por otra llamada
  // a injectParticipants (cuando hay 2+ campos participants).
  table.setAttribute("data-rs-injected", "true");

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const col of columns) {
    const th = document.createElement("th");
    th.textContent = col;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const colMap: Record<string, number> = {};
  columns.forEach((col, idx) => (colMap[col] = idx));
  rows.forEach((rowData, idx) => {
    const tr = buildParticipantRow(colMap, columns, rowData, idx + 1);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  return table;
}

function findMatchingKey(
  row: Record<string, string>,
  col: string
): string | null {
  const normCol = normalizeText(col);
  if (!normCol) return null;
  for (const key of Object.keys(row)) {
    if (normalizeText(key) === normCol) return key;
  }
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
    h2 { font-size: 13pt; color: #1a3a5c; margin: 12px 0 6px 0; font-weight: bold; }
    h3 { font-size: 11.5pt; color: #1a3a5c; margin: 10px 0 4px 0; font-weight: bold; }
    h4, h5, h6 { font-size: 10.5pt; color: #2a4a6c; margin: 8px 0 4px 0; font-weight: bold; }
    p { margin: 4px 0; line-height: 1.45; }

    /* Tablas: estilo formulario con bordes azules */
    table {
      border-collapse: collapse;
      width: 100%;
      margin: 0 0 8px 0; /* margen superior reducido para acercar la tabla al header */
      font-size: 10pt;
    }
    td, th {
      border: 1px solid #4a90e2;
      padding: 6px 8px;
      vertical-align: middle;
      word-wrap: break-word;
      text-align: center; /* TODO el contenido de las celdas centrado */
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
    /* La primera fila del thead siempre es encabezado destacado */
    thead tr:first-child td,
    thead tr:first-child th {
      background-color: #dce6f1;
      color: #1a3a5c;
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
    }
    /* Filas alternadas en tbody */
    tbody tr:nth-child(even) {
      background-color: #f5f9ff;
    }

    /* Valores inyectados: sin resaltado (estilo plano) */
    .rs-filled-value {
      background-color: transparent;
      border: none;
      padding: 0;
      font-weight: 500;
      color: #1a1a1a;
    }
    .rs-injected-img { display: inline-block; text-align: center; width: 100%; }
    .rs-injected-img img {
      /* Firmas e imágenes inyectadas: sin fondo y sin bordes
         para que la firma del usuario quede limpia sobre el
         documento, igual que las imágenes originales del DOCX. */
      border: none;
      border-radius: 0;
      background: transparent;
      padding: 0;
    }

    /* Opción seleccionada (p.ej. "✓ Socialización") — sin resaltado amarillo */
    .rs-option-selected {
      background-color: transparent !important;
      color: #1a3a5c !important;
      font-weight: bold !important;
    }

    img { max-width: 100%; height: auto; }
    ul, ol { margin: 4px 0 8px 0; padding-left: 22px; }
    li { margin: 2px 0; }

    td:empty::before { content: "\\00a0"; }
  `;
}

// ============================================================
// Extracción de metadatos del DOCX (código, versión, fecha, título)
// ============================================================

type DocxMetadata = { code: string; version: string; date: string; title: string };

/**
 * Extrae los valores de "Código", "Versión", "Fecha de Actualización" y
 * el "Título" del documento DOCX.
 *
 * ESTA FUNCIÓN USA DOS ESTRATEGIAS EN PARALELO:
 *
 *  1. Leer el DOCX como ZIP y procesar `word/header*.xml` (los headers
 *     del documento). Esto es necesario porque mammoth NO extrae los
 *     headers/footers del DOCX, y la mayoría de plantillas traen los
 *     campos Código/Versión/Fecha/Título en el header de la primera
 *     página.
 *
 *  2. Buscar en el HTML generado por mammoth (cuerpo del documento),
 *     por si los campos están en tablas dentro del cuerpo.
 *
 * Devuelve un objeto con los valores encontrados (strings vacíos si no).
 */
async function extractDocxMetadataFull(
  fileDataUrl: string,
  root: HTMLElement
): Promise<DocxMetadata> {
  // Empezar con la extracción desde el cuerpo (mammoth)
  const fromBody = extractDocxMetadataFromBody(root);
  const result: DocxMetadata = {
    code: fromBody.code,
    version: fromBody.version,
    date: fromBody.date,
    title: "",
  };

  // Intentar extraer desde los headers del DOCX (ZIP)
  try {
    const fromHeader = await extractDocxMetadataFromHeaders(fileDataUrl);
    if (fromHeader.code) result.code = fromHeader.code;
    if (fromHeader.version) result.version = fromHeader.version;
    if (fromHeader.date) result.date = fromHeader.date;
    if (fromHeader.title) result.title = fromHeader.title;
  } catch (e) {
    console.warn("[docx-fill-pdf] no se pudieron leer los headers del DOCX:", e);
  }

  return result;
}

/**
 * Lee el DOCX (data URL) como ZIP usando JSZip, busca todos los
 * archivos `word/header*.xml` y extrae el texto plano de ellos.
 * Luego busca los patrones:
 *   - "Código: <valor>"
 *   - "Versión: <valor>"
 *   - "Fecha de Actualización: <valor>"
 *   - "FORMATO DE <...>" (título del documento)
 */
async function extractDocxMetadataFromHeaders(
  fileDataUrl: string
): Promise<DocxMetadata> {
  const JSZip: any = await import("jszip");
  const zip = await JSZip.loadAsync(dataUrlToArrayBuffer(fileDataUrl));

  // Buscar todos los archivos header*.xml dentro de word/
  const headerFiles = Object.keys(zip.files).filter(
    (name: string) => /^word\/header\d*\.xml$/i.test(name)
  );
  if (headerFiles.length === 0) {
    return { code: "", version: "", date: "", title: "" };
  }

  // Concatenar el texto de todos los headers.
  // IMPORTANTE: hay que separar por PÁRRAFOS (<w:p>), no solo concatenar
  // todos los <w:t>. En un DOCX, cada etiqueta "Código:", "Versión:",
  // "Fecha de Actualización:" y el título "FORMATO DE ..." están en
  // párrafos separados. Si se concatenan los <w:t> sin separador, los
  // valores se pegan con el siguiente campo (p.ej. "GS-FR-04Versión:")
  // y las regex capturan mal ("GS-FR-04Versi" en vez de "GS-FR-04").
  let allText = "";
  for (const fname of headerFiles) {
    const xml = await zip.files[fname].async("string");
    // Dividir el XML por cierres de párrafo (</w:p>), extraer los <w:t>
    // de cada párrafo y unirlos con un espacio entre párrafos.
    const paragraphs = xml.split(/<\/w:p>/i);
    const paragraphTexts: string[] = [];
    for (const p of paragraphs) {
      const textMatches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
      const t = textMatches
        .map((m: string) => m.replace(/<w:t[^>]*>/, "").replace(/<\/w:t>/, ""))
        .join("");
      if (t.trim().length > 0) paragraphTexts.push(t);
    }
    allText += " " + paragraphTexts.join(" ");
  }

  // Normalizar espacios
  allText = allText.replace(/\s+/g, " ").trim();
  console.log("[docx-fill-pdf] header text:", allText);

  return parseMetadataFromText(allText);
}

/**
 * Dado un texto plano (ej: "Código: GS-FR-04 Versión: 03 Fecha de
 * Actualización: 02 de febrero de 2026 FORMATO DE ASISTENCIA A FORMACIÓN"),
 * extrae cada campo usando regex.
 */
function parseMetadataFromText(text: string): DocxMetadata {
  const result: DocxMetadata = { code: "", version: "", date: "", title: "" };
  if (!text) return result;

  // Código: captura tokens tipo "GS-FR-04", "FR-001", etc.
  // Cada segmento después del inicial DEBE empezar con - o _ y tener 1-4
  // caracteres alfanuméricos. Esto evita capturar letras pegadas al
  // código cuando el DOCX trae "GS-FR-04Versión:" o "GS-FR-06ACTA DE..."
  // (la regex anterior `[A-Z0-9]+` era greedy y capturaba "GS-FR-04Versi").
  const codeMatch = text.match(
    /c[oó]digo\s*:\s*([A-Z]{1,6}(?:[-_][A-Z0-9]{1,4}){0,4})/i
  );
  if (codeMatch && codeMatch[1]) {
    result.code = codeMatch[1].trim();
  }

  // Versión: captura 1-3 dígitos (ej: "03", "1", "12")
  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
  if (versionMatch && versionMatch[1]) {
    result.version = versionMatch[1].trim();
  }

  // Fecha de Actualización: soporta varios formatos de etiqueta y de valor.
  //   Etiquetas aceptadas (case-insensitive):
  //     - "Fecha:"
  //     - "Fecha de Actualización:"
  //     - "Fecha actualización:"        (sin "de")
  //     - "Fecha de Vigencia:"
  //     - "Fecha de Emisión:" / "Creación:" / "Elaboración:"
  //   Valores aceptados:
  //     - "02 de febrero de 2026"
  //     - "02/02/2026" o "02-02-2026"
  //     - "2026-02-02"
  //   El lookahead detiene la captura al encontrar el final del texto ($)
  //   o un espacio seguido de otro campo conocido (versión, código,
  //   formato, acta). El `acta` se añadió porque en "ACTA DE REUNIÓN"
  //   el título sigue inmediatamente a la fecha en algunos DOCX.
  const dateMatch = text.match(
    /fecha(?:\s+de)?(?:\s+(?:actualizaci[oó]n|vigencia|emisi[oó]n|creaci[oó]n|elaboraci[oó]n))?\s*:\s*([^\n]{4,40}?)(?=\s+(?:versi[oó]n|c[oó]digo|formato|acta)\b|$)/i
  );
  if (dateMatch && dateMatch[1]) {
    result.date = dateMatch[1].trim();
  }

  // Título: busca "FORMATO DE <algo>" o "ACTA DE <algo>"
  // La estrategia: tomar desde "FORMATO"/"ACTA" hasta que aparezca otro
  // campo conocido (versión, código, fecha). Se permiten letras, espacios,
  // barras (para "Y/O") y guiones en el título.
  const titleMatch = text.match(
    /(formato\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s\/\-]{2,80}|acta\s+de\s+[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s\/\-]{2,80})/i
  );
  if (titleMatch && titleMatch[1]) {
    // Recortar al primer keyword de campo conocido que aparezca dentro del título
    let t = titleMatch[1].trim();
    t = t.replace(/\s+(?:versi[oó]n|c[oó]digo|fecha)\b.*$/i, "").trim();
    result.title = t;
  }

  return result;
}

/**
 * Extrae los valores de "Código", "Versión" y "Fecha de Actualización"
 * del HTML generado por mammoth al convertir el DOCX (cuerpo del doc).
 *
 * Busca en todas las celdas <td>/<th> patrones como:
 *   - "Código:" seguido de un valor en la misma celda o en la siguiente
 *   - "Versión:" seguido de un valor en la misma celda o en la siguiente
 *   - "Fecha de Actualización:" seguido de un valor (puede estar en
 *     la misma celda o en la siguiente fila)
 *
 * Devuelve un objeto con los valores encontrados (strings vacíos si no).
 */
function extractDocxMetadataFromBody(root: HTMLElement): { code: string; version: string; date: string } {
  const result = { code: "", version: "", date: "" };
  const cells = Array.from(root.querySelectorAll("td, th")) as HTMLTableCellElement[];

  // Patrones regex para detectar cada campo y extraer el valor
  // Estrategia 1: "Código: GS-FR-04" (valor en la misma celda)
  // Estrategia 2: "Código:" en una celda, "GS-FR-04" en la siguiente celda
  const patterns: Array<{ key: keyof typeof result; label: RegExp; valueInSameCell: RegExp; labelTest: RegExp }> = [
    {
      key: "code",
      label: /c[oó]digo\s*:\s*/i,
      labelTest: /c[oó]digo\s*:?\s*/i,
      // Valor típico: letras, números, guiones (ej: GS-FR-04)
      valueInSameCell: /c[oó]digo\s*:\s*([A-Z]{1,6}[-_]?\d{0,3}[A-Z0-9-_]*)/i,
    },
    {
      key: "version",
      label: /versi[oó]n\s*:\s*/i,
      labelTest: /versi[oó]n\s*:?\s*/i,
      // Valor típico: 1-3 dígitos (ej: 03, 1, 12)
      valueInSameCell: /versi[oó]n\s*:\s*(\d{1,3})/i,
    },
    {
      key: "date",
      label: /fecha\s*(de\s*actualizaci[oó]n)?\s*:\s*/i,
      labelTest: /fecha\s*(de\s*actualizaci[oó]n)?\s*:?\s*/i,
      // Valor típico: "02 de febrero de 2026" o "02/02/2026" o "2026-02-02"
      valueInSameCell: /fecha\s*(de\s*actualizaci[oó]n)?\s*:\s*([\d]{1,2}\s+de\s+\w+\s+de\s+\d{4}|[\d]{1,2}[\/\-][\d]{1,2}[\/\-]\d{4}|\d{4}-\d{2}-\d{2})/i,
    },
  ];

  for (const { key, label, valueInSameCell, labelTest } of patterns) {
    let found = false;
    for (let i = 0; i < cells.length && !found; i++) {
      const cell = cells[i];
      const text = (cell.textContent || "").trim();

      // Estrategia 1: valor en la misma celda ("Código: GS-FR-04")
      const matchSame = text.match(valueInSameCell);
      if (matchSame && matchSame[1]) {
        result[key] = matchSame[1].trim();
        found = true;
        continue;
      }

      // Estrategia 2: label en esta celda, valor en la siguiente celda
      if (label.test(text)) {
        // Quitar el label del texto de esta celda; si queda algo, es el valor
        const remainder = text.replace(labelTest, "").trim();
        if (remainder && remainder.length <= 50) {
          result[key] = remainder;
          found = true;
          continue;
        }
        // Si no hay valor en esta celda, buscar en la siguiente celda
        if (i + 1 < cells.length) {
          const nextCell = cells[i + 1];
          const nextText = (nextCell.textContent || "").trim();
          if (nextText && nextText.length <= 50 && !labelTest.test(nextText)) {
            result[key] = nextText;
            found = true;
            continue;
          }
        }
      }
    }
  }

  return result;
}

// ============================================================
// Encabezado (header de 3 columnas) — parte SUPERIOR de cada página
// ============================================================

/**
 * Dibuja el HEADER (encabezado) en la parte SUPERIOR de la página actual.
 *
 * Layout de 3 columnas:
 *   [Logo] | [Título centrado] | [Código / Versión / Fecha]
 *
 * - Una línea horizontal INFERIOR separa el header del contenido.
 * - Dos líneas verticales separan las 3 columnas.
 * - El logo se dibuja como imagen (PNG o JPEG) en la esquina
 *   superior izquierda con tamaño 44x44pt.
 *
 * IMPORTANTE — sistema de coordenadas de jsPDF:
 *   (0, 0) está en la esquina SUPERIOR izquierda.
 *   `y` crece hacia ABAJO.
 *   Por lo tanto, y = 0 es la parte SUPERIOR, y = pageHeight es la INFERIOR.
 */
function drawHeader(
  pdf: any,
  config: HeaderConfig,
  pageWidth: number,
  pageHeight: number,
  headerHeight: number,
  logoImg: string | null,
  logoFormat: "PNG" | "JPEG",
  _pageNum: number
): void {
  const margin = 32;
  // Header area: y = 0 (top of page) to y = headerHeight (bottom edge of header)
  const headerTop = 0; // y superior del header (top of page)
  const headerBottom = headerHeight; // y inferior del header (donde empieza el contenido)
  const innerTop = headerTop + 8;
  const innerBottom = headerBottom - 8;

  // Fondo blanco del header (por si la imagen de fondo se asoma)
  pdf.setFillColor(255, 255, 255);
  pdf.rect(0, headerTop, pageWidth, headerHeight, "F");

  // Línea horizontal INFERIOR (separa el header del contenido)
  pdf.setDrawColor(150, 150, 150);
  pdf.setLineWidth(0.6);
  pdf.line(margin, headerBottom, pageWidth - margin, headerBottom);

  // Divisiones verticales entre columnas
  const col1Width = (pageWidth - 2 * margin) * 0.28;
  const col2Width = (pageWidth - 2 * margin) * 0.46;
  const col3Width = (pageWidth - 2 * margin) * 0.26;
  const col1End = margin + col1Width;
  const col2End = col1End + col2Width;
  pdf.setDrawColor(200, 200, 200);
  pdf.setLineWidth(0.4);
  pdf.line(col1End, innerTop, col1End, innerBottom);
  pdf.line(col2End, innerTop, col2End, innerBottom);

  // ===== Columna 1: Solo logo (sin nombre de empresa), CENTRADO =====
  if (logoImg) {
    try {
      const logoSize = 44;
      // Centrar HORIZONTALMENTE en la columna 1 y VERTICALMENTE en el header
      const logoX = margin + (col1Width - logoSize) / 2;
      const logoY = headerTop + (headerHeight - logoSize) / 2;
      pdf.addImage(logoImg, logoFormat, logoX, logoY, logoSize, logoSize);
    } catch (e) {
      console.warn("[docx-fill-pdf] error dibujando logo:", e);
    }
  }

  // ===== Columna 2: Título centrado (grande, negrita, mayúsculas) =====
  const title = (config.title || "").trim().toUpperCase();
  if (title) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(0, 0, 0);
    const titleLines = pdf.splitTextToSize(title, col2Width - 20);
    const col2Center = (col1End + col2End) / 2;
    const lineHeight = 14;
    const totalH = titleLines.length * lineHeight;
    // IMPORTANTE: en jsPDF, `y` crece hacia ABAJO. La baseline de la
    // primera línea debe estar MÁS ARRIBA (y menor) y cada línea
    // siguiente DEBAJO (y mayor). Por eso usamos `startY + i * lineHeight`.
    // El cálculo de startY ubica el bloque centrado verticalmente:
    //   - El bloque ocupa desde (startY - fontHeight) hasta
    //     (startY + (n-1) * lineHeight). Su centro debe ser
    //     headerTop + headerHeight/2.
    const fontHeight = 10; // aproximación para fontSize 13
    const startY =
      headerTop +
      (headerHeight - totalH) / 2 +
      (lineHeight + fontHeight) / 2 -
      4;
    titleLines.forEach((line: string, i: number) => {
      const w = pdf.getTextWidth(line);
      pdf.text(line, col2Center - w / 2, startY + i * lineHeight);
    });
  }

  // ===== Columna 3: Código / Versión / Fecha =====
  const col3X = col2End + 8;
  let textY3 = innerTop + 4; // empezar cerca del top, bajar (y crece hacia abajo)
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(60, 60, 60);

  if (config.code) {
    pdf.setFont("helvetica", "bold");
    pdf.text("Código:", col3X, textY3);
    pdf.setFont("helvetica", "normal");
    pdf.text(config.code, col3X + 38, textY3);
    textY3 += 11;
  }
  if (config.version) {
    pdf.setFont("helvetica", "bold");
    pdf.text("Versión:", col3X, textY3);
    pdf.setFont("helvetica", "normal");
    pdf.text(config.version, col3X + 38, textY3);
    textY3 += 11;
  }
  if (config.date) {
    pdf.setFont("helvetica", "bold");
    pdf.text("Fecha de Actualización:", col3X, textY3);
    textY3 += 10;
    pdf.setFont("helvetica", "normal");
    pdf.text(config.date, col3X, textY3);
  }
}

// ============================================================
// Utilidades
// ============================================================

function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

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
