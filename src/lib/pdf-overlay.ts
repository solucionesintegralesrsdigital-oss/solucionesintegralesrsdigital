// ============================================================
// Generador de PDF que preserva el diseño del documento original
// ------------------------------------------------------------
// En lugar de crear un PDF genérico con "Etiqueta: valor", este
// generador TOMA el PDF original de la plantilla, lo clona, y
// superpone los valores diligenciados en las posiciones donde
// estaban las etiquetas. Así el resultado conserva exactamente
// el diseño y la estructura del documento subido.
//
// Para DOCX: primero se convierte a PDF (ver doc-to-pdf.ts), y
// luego se usa el mismo enfoque de superposición.
//
// Para campos sin posición (p.ej. agregados manualmente), se
// agregan al final en una sección "Información adicional".
// ============================================================

import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import type { DocumentTemplate, FormSubmission, TemplateField, HeaderConfig } from "./types";
import {
  templateToPdfBytes,
  dataUrlToBytes,
  getTemplateKind,
} from "./doc-to-pdf";

/**
 * Genera un PDF que preserva el diseño del documento original.
 *
 * - Si la plantilla es un PDF: lo clona con pdf-lib y superpone
 *   los valores en las posiciones detectadas de las etiquetas.
 * - Si la plantilla es un DOCX: la convierte a HTML con mammoth,
 *   inyecta los valores en sus posiciones y la renderiza a PDF
 *   con html2canvas + jsPDF (preservando tablas, encabezados,
 *   bordes y la estructura original).
 * - Si no se puede procesar, cae en el generador genérico.
 *
 * Si se provee `headerConfig`, se dibuja un encabezado de 3 columnas
 * (logo + título + metadata) al principio de TODAS las páginas (solo
 * aplicable a la rama DOCX; la rama PDF no lo usa porque el PDF original
 * ya tiene su propio encabezado).
 *
 * Devuelve { content: base64, dataUrl: data URL }.
 */
export async function generateFilledPdf(
  template: DocumentTemplate,
  submission: FormSubmission,
  headerConfig?: HeaderConfig
): Promise<{ content: string; dataUrl: string }> {
  const kind = getTemplateKind(template);
  console.log("[generateFilledPdf] template kind:", kind, "fileName:", template.fileName, "mimeType:", template.mimeType);

  // Para DOCX y XLSX: usar el generador modular que construye el HTML
  // desde cero (módulo por módulo) y lo renderiza a PDF. Esto permite
  // tener arquitectura modular para todos los tipos de documento que
  // detectamos (CCL, COPASST, VIGÍA, Informe, Firmas, Socialización,
  // Norma, Infografía, Preoperacional, etc.).
  if (kind === "docx" || kind === "xlsx") {
    console.log(`[generateFilledPdf] usando rama ${kind.toUpperCase()} → generateFilledPdfFromDocx`);
    const { generateFilledPdfFromDocx } = await import("./docx-fill-pdf");
    const docxResult = await generateFilledPdfFromDocx(template, submission, headerConfig);
    if (docxResult) {
      console.log("[generateFilledPdf] generateFilledPdfFromDocx OK, base64 length:", docxResult.content.length);
      return docxResult;
    }
    // Si falla, caer al generador genérico
    console.warn(
      "[generateFilledPdf] generateFilledPdfFromDocx devolvió null; usando fallback genérico (texto lineal)"
    );
    const { generateSubmissionPdf } = await import("./pdf-generator");
    return generateSubmissionPdf(template, submission);
  }

  console.log("[generateFilledPdf] usando rama PDF → overlay con pdf-lib");

  // Para PDF: usar el enfoque de superposición (overlay) sobre
  // el PDF original clonado.
  // 1. Obtener bytes del PDF base
  const basePdfBytes = await templateToPdfBytes(template);

  if (!basePdfBytes) {
    // No se pudo convertir el documento a PDF → usar el generador
    // genérico como fallback.
    const { generateSubmissionPdf } = await import("./pdf-generator");
    const result = await generateSubmissionPdf(template, submission);
    return result;
  }

  // 2. Cargar el PDF con pdf-lib
  const pdfDoc = await PDFDocument.load(basePdfBytes);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pages = pdfDoc.getPages();

  // 3. Imágenes embebidas (firmas y fotos)
  // Las cargamos una vez y las reutilizamos.
  const imageCache = new Map<string, { ref: any; width: number; height: number }>();

  // 4. Para cada campo, dibujar el valor en su posición
  const fieldsWithoutPosition: Array<{
    field: TemplateField;
    value: string;
  }> = [];

  for (const field of template.fields) {
    const value = submission.data[field.id] ?? "";
    if (!value) continue;

    if (field.position && field.position.page >= 1 && field.position.page <= pages.length) {
      const page = pages[field.position.page - 1];
      const pos = field.position;
      try {
        await drawFieldValueOnPage(
          page,
          field,
          value,
          pos,
          helvetica,
          helveticaBold,
          pdfDoc,
          imageCache
        );
      } catch (err) {
        console.warn("[generateFilledPdf] error dibujando campo:", field.label, err);
        fieldsWithoutPosition.push({ field, value });
      }
    } else {
      // Campo sin posición → lo agregamos al final
      fieldsWithoutPosition.push({ field, value });
    }
  }

  // 5. Agregar página de "Información adicional" para los campos sin posición
  // (incluye firmas y fotos que no se pudieron posicionar)
  if (fieldsWithoutPosition.length > 0) {
    await appendAdditionalInfoPage(
      pdfDoc,
      fieldsWithoutPosition,
      helvetica,
      helveticaBold,
      imageCache
    );
  }

  // 6. Guardar el PDF modificado
  const pdfBytes = await pdfDoc.save();
  const base64 = bytesToBase64(pdfBytes);
  return {
    content: base64,
    dataUrl: `data:application/pdf;base64,${base64}`,
  };
}

// ============================================================
// Dibujar un valor en una página del PDF
// ============================================================

async function drawFieldValueOnPage(
  page: PDFPage,
  field: TemplateField,
  value: string,
  pos: { x: number; y: number; width?: number; height?: number },
  font: PDFFont,
  boldFont: PDFFont,
  pdfDoc: PDFDocument,
  imageCache: Map<string, { ref: any; width: number; height: number }>
) {
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();

  // El PDF original ya tiene la etiqueta dibujada (p.ej. "Nombre:").
  // Solo necesitamos dibujar el VALOR justo después de la etiqueta.
  // Calculamos un offset a la derecha de la posición de la etiqueta.
  const labelOffset = (pos.width ?? 60) + 8;
  const valueX = pos.x + labelOffset;
  const valueY = pos.y - 2; // ligero ajuste vertical para alinear con el texto

  // Ancho máximo disponible hasta el margen derecho
  const maxWidth = pageWidth - valueX - 30;

  switch (field.type) {
    case "signature": {
      // Dibujar la firma como imagen
      await embedImage(
        pdfDoc,
        page,
        value,
        valueX,
        valueY - 5,
        maxWidth,
        60,
        imageCache
      );
      break;
    }
    case "image": {
      // Dibujar la foto como imagen
      await embedImage(
        pdfDoc,
        page,
        value,
        valueX,
        valueY - 5,
        maxWidth,
        100,
        imageCache
      );
      break;
    }
    case "image-gallery": {
      // Galería de imágenes: deserializar JSON array de data URLs
      // y dibujarlas en grid 2x2.
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          const imgs = parsed.filter(
            (v) => typeof v === "string" && v.startsWith("data:image/")
          );
          const cellW = maxWidth / 2;
          const cellH = 90;
          for (let i = 0; i < imgs.length; i++) {
            const col = i % 2;
            const row = Math.floor(i / 2);
            await embedImage(
              pdfDoc,
              page,
              imgs[i],
              valueX + col * cellW,
              valueY - row * cellH - 5,
              cellW,
              cellH,
              imageCache
            );
          }
        }
      } catch {
        /* noop */
      }
      break;
    }
    case "notepad": {
      // Texto pre-rellenado: dibujar como texto multilínea.
      const lines = value.split(/\r?\n/);
      let yy = valueY + 8;
      const fontSize = 9;
      for (const ln of lines) {
        if (!ln.trim()) {
          yy -= 6;
          continue;
        }
        // Wrap text al ancho disponible
        const wrapped = wrapText(ln, maxWidth, fontSize, font);
        for (const w of wrapped) {
          if (yy < 30) break;
          page.drawText(w, {
            x: valueX,
            y: yy,
            size: fontSize,
            font,
            color: rgb(0.1, 0.1, 0.1),
          });
          yy -= 12;
        }
      }
      break;
    }
    case "participants": {
      // Para participantes, dibujar una mini-tabla debajo de la posición
      drawParticipantsTable(
        page,
        field,
        value,
        pos.x,
        valueY - 20,
        maxWidth,
        font,
        boldFont
      );
      break;
    }
    case "activities-table": {
      // Tabla de actividades (Acta CCL): dibujar como mini-tabla.
      drawActivitiesTable(
        page,
        value,
        valueX,
        valueY - 20,
        maxWidth,
        font,
        boldFont
      );
      break;
    }
    case "topics-table": {
      // Tabla de temas a tratar: dibujar como mini-tabla jerárquica.
      drawTopicsTable(
        page,
        value,
        valueX,
        valueY - 20,
        maxWidth,
        font,
        boldFont
      );
      break;
    }
    case "quiz": {
      // Dibujar cada pregunta con su respuesta y marca de correcto/incorrecto
      const quizText = formatQuizValueForPdf(value);
      const quizLines = quizText.split("\n");
      let quizY = valueY + 8;
      for (const ln of quizLines) {
        if (quizY < 30) break; // límite inferior de la página
        drawTextWrapped(
          page,
          ln,
          valueX,
          quizY,
          maxWidth,
          10,
          font,
          rgb(0, 0, 0)
        );
        quizY -= 14;
      }
      break;
    }
    default: {
      // Texto: dibujar el valor con wrapping
      const displayValue = formatFieldValue(value, field.type);
      drawTextWrapped(
        page,
        displayValue,
        valueX,
        valueY + 8,
        maxWidth,
        11,
        font,
        rgb(0, 0, 0)
      );
      break;
    }
  }
}

// ============================================================
// Dibujar texto con wrapping
// ============================================================

function drawTextWrapped(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  font: PDFFont,
  color: any
) {
  const lines = wrapText(text, maxWidth, fontSize, font);
  page.drawText(lines[0] || "", { x, y, size: fontSize, font, color });
  for (let i = 1; i < lines.length; i++) {
    page.drawText(lines[i], { x, y: y - i * (fontSize + 2), size: fontSize, font, color });
  }
}

function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  font: PDFFont
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? current + " " + word : word;
    const width = font.widthOfTextAtSize(test, fontSize);
    if (width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

// ============================================================
// Embeber imágenes (firmas, fotos)
// ============================================================

async function embedImage(
  pdfDoc: PDFDocument,
  page: PDFPage,
  dataUrl: string,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
  cache: Map<string, { ref: any; width: number; height: number }>
) {
  // Sanitizar el data URL: algunos ImageUploader devuelven PNG, otros JPEG
  if (!dataUrl.startsWith("data:image/")) return;

  let cached = cache.get(dataUrl);
  if (!cached) {
    const isPng = dataUrl.startsWith("data:image/png");
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    if (!isPng && !isJpeg) return;

    const bytes = dataUrlToBytes(dataUrl);
    try {
      let img: any;
      if (isPng) {
        img = await pdfDoc.embedPng(bytes);
      } else {
        img = await pdfDoc.embedJpg(bytes);
      }
      cached = { ref: img, width: img.width, height: img.height };
      cache.set(dataUrl, cached);
    } catch (err) {
      console.warn("[embedImage] error:", err);
      return;
    }
  }

  // Calcular tamaño para que quepa en maxWidth × maxHeight manteniendo aspect ratio
  const ratio = cached.width / cached.height;
  let w = cached.width;
  let h = cached.height;
  if (w > maxWidth) {
    w = maxWidth;
    h = w / ratio;
  }
  if (h > maxHeight) {
    h = maxHeight;
    w = h * ratio;
  }

  page.drawImage(cached.ref, {
    x,
    y: y - h + 10,
    width: w,
    height: h,
  });
}

// ============================================================
// Tabla de participantes
// ============================================================

function drawParticipantsTable(
  page: PDFPage,
  field: TemplateField,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  boldFont: PDFFont
) {
  const rows = parseParticipants(value);
  const columns = field.columns ?? [];
  if (rows.length === 0 || columns.length === 0) return;

  const colWidth = Math.min(maxWidth / columns.length, 120);
  const rowHeight = 20;
  const headerHeight = 16;

  // Cabecera
  let cx = x;
  for (const col of columns) {
    page.drawRectangle({
      x: cx,
      y: y - headerHeight,
      width: colWidth,
      height: headerHeight,
      borderColor: rgb(0.5, 0.5, 0.5),
      borderWidth: 0.5,
    });
    page.drawText(truncateText(col, colWidth - 4, 8, boldFont), {
      x: cx + 2,
      y: y - headerHeight + 4,
      size: 8,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    cx += colWidth;
  }

  // Filas
  rows.forEach((row, idx) => {
    const ry = y - headerHeight - (idx + 1) * rowHeight;
    cx = x;
    for (const col of columns) {
      const cellVal = row[col] ?? "";
      const isSignature = /firma|rúbrica|rubrica|signature/i.test(col);

      page.drawRectangle({
        x: cx,
        y: ry,
        width: colWidth,
        height: rowHeight,
        borderColor: rgb(0.7, 0.7, 0.7),
        borderWidth: 0.3,
      });

      if (isSignature) {
        // Para firmas, solo dibujamos una línea como marcador
        // (la firma real se embebe en la página de anexos)
        page.drawText("(firma)", {
          x: cx + 2,
          y: ry + 6,
          size: 7,
          font,
          color: rgb(0.5, 0.5, 0.5),
        });
      } else {
        page.drawText(truncateText(cellVal, colWidth - 4, 8, font), {
          x: cx + 2,
          y: ry + 6,
          size: 8,
          font,
          color: rgb(0, 0, 0),
        });
      }
      cx += colWidth;
    }
  });
}

// ============================================================
// Tabla de actividades (Acta CCL)
// ============================================================

/**
 * Dibuja una tabla de actividades con columnas:
 *   Actividad | Responsable | Mes ejecución | Estado
 * Las filas se obtienen del valor JSON del campo activities-table.
 */
function drawActivitiesTable(
  page: PDFPage,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  boldFont: PDFFont
) {
  // Parsear filas
  let rows: Array<{
    actividad?: string;
    responsable?: string;
    mesEjecucion?: string;
    estado?: string;
  }> = [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) rows = parsed;
  } catch {
    /* noop */
  }
  if (rows.length === 0) return;

  const columns = ["Actividad", "Responsable", "Mes ejecución", "Estado"];
  // Anchos relativos: Actividad 40%, Responsable 25%, Mes 20%, Estado 15%
  const widths = [maxWidth * 0.4, maxWidth * 0.25, maxWidth * 0.2, maxWidth * 0.15];
  const rowHeight = 16;
  const headerHeight = 14;

  // Cabecera
  let cx = x;
  for (let i = 0; i < columns.length; i++) {
    page.drawRectangle({
      x: cx,
      y: y - headerHeight,
      width: widths[i],
      height: headerHeight,
      borderColor: rgb(0.5, 0.5, 0.5),
      borderWidth: 0.5,
    });
    page.drawText(truncateText(columns[i], widths[i] - 4, 8, boldFont), {
      x: cx + 2,
      y: y - headerHeight + 4,
      size: 8,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    cx += widths[i];
  }

  // Filas
  rows.forEach((row, idx) => {
    const ry = y - headerHeight - (idx + 1) * rowHeight;
    cx = x;
    const cells = [
      row.actividad ?? "",
      row.responsable ?? "",
      row.mesEjecucion ? formatMonthYearForPdf(row.mesEjecucion) : "",
      row.estado ?? "",
    ];
    for (let i = 0; i < cells.length; i++) {
      page.drawRectangle({
        x: cx,
        y: ry,
        width: widths[i],
        height: rowHeight,
        borderColor: rgb(0.7, 0.7, 0.7),
        borderWidth: 0.3,
      });
      page.drawText(truncateText(cells[i], widths[i] - 4, 8, font), {
        x: cx + 2,
        y: ry + 4,
        size: 8,
        font,
        color: rgb(0, 0, 0),
      });
      cx += widths[i];
    }
  });
}

// ============================================================
// Tabla de temas a tratar (Acta CCL)
// ============================================================

/**
 * Dibuja la tabla jerárquica de temas y aspectos. Cada tema se muestra
 * como una fila destacada, seguida de sus aspectos (uno por fila) con
 * las columnas: Aspecto | Revisado | Observaciones.
 */
function drawTopicsTable(
  page: PDFPage,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  boldFont: PDFFont
) {
  type TopicAspect = { aspecto?: string; revisado?: string; observaciones?: string };
  type Topic = { tema?: string; aspectos?: TopicAspect[] };

  let topics: Topic[] = [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) topics = parsed;
  } catch {
    /* noop */
  }
  if (topics.length === 0) return;

  // Anchos de columnas: Aspecto 50%, Revisado 15%, Observaciones 35%
  const colAspecto = maxWidth * 0.5;
  const colRevisado = maxWidth * 0.15;
  const colObs = maxWidth * 0.35;
  const rowHeight = 14;
  const headerHeight = 12;
  const topicHeaderHeight = 14;

  let cy = y;

  // Cabecera de columnas
  let cx = x;
  const headers = ["Aspecto para revisar", "Revisado", "Observaciones"];
  const widths = [colAspecto, colRevisado, colObs];
  for (let i = 0; i < headers.length; i++) {
    page.drawRectangle({
      x: cx,
      y: cy - headerHeight,
      width: widths[i],
      height: headerHeight,
      borderColor: rgb(0.5, 0.5, 0.5),
      borderWidth: 0.5,
    });
    page.drawText(truncateText(headers[i], widths[i] - 4, 8, boldFont), {
      x: cx + 2,
      y: cy - headerHeight + 3,
      size: 8,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    cx += widths[i];
  }
  cy -= headerHeight;

  // Filas: para cada tema, una fila destacada + filas de aspectos
  for (const topic of topics) {
    // Fila del tema (destacada con fondo gris claro)
    cx = x;
    page.drawRectangle({
      x: cx,
      y: cy - topicHeaderHeight,
      width: maxWidth,
      height: topicHeaderHeight,
      borderColor: rgb(0.5, 0.5, 0.5),
      borderWidth: 0.5,
      color: rgb(0.9, 0.9, 0.9), // fondo gris claro
    });
    page.drawText(truncateText(`Tema: ${topic.tema ?? ""}`, maxWidth - 4, 9, boldFont), {
      x: cx + 2,
      y: cy - topicHeaderHeight + 3,
      size: 9,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    cy -= topicHeaderHeight;

    // Filas de aspectos
    const aspectos = topic.aspectos ?? [];
    for (const aspect of aspectos) {
      cx = x;
      // Columna Aspecto
      page.drawRectangle({
        x: cx,
        y: cy - rowHeight,
        width: colAspecto,
        height: rowHeight,
        borderColor: rgb(0.7, 0.7, 0.7),
        borderWidth: 0.3,
      });
      page.drawText(truncateText(aspect.aspecto ?? "", colAspecto - 4, 8, font), {
        x: cx + 2,
        y: cy - rowHeight + 3,
        size: 8,
        font,
        color: rgb(0, 0, 0),
      });
      cx += colAspecto;
      // Columna Revisado
      page.drawRectangle({
        x: cx,
        y: cy - rowHeight,
        width: colRevisado,
        height: rowHeight,
        borderColor: rgb(0.7, 0.7, 0.7),
        borderWidth: 0.3,
      });
      page.drawText(truncateText(aspect.revisado ?? "", colRevisado - 4, 8, font), {
        x: cx + 2,
        y: cy - rowHeight + 3,
        size: 8,
        font,
        color: rgb(0, 0, 0),
      });
      cx += colRevisado;
      // Columna Observaciones
      page.drawRectangle({
        x: cx,
        y: cy - rowHeight,
        width: colObs,
        height: rowHeight,
        borderColor: rgb(0.7, 0.7, 0.7),
        borderWidth: 0.3,
      });
      page.drawText(truncateText(aspect.observaciones ?? "", colObs - 4, 8, font), {
        x: cx + 2,
        y: cy - rowHeight + 3,
        size: 8,
        font,
        color: rgb(0, 0, 0),
      });
      cy -= rowHeight;
    }
  }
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
// Página de "Información adicional"
// ============================================================

async function appendAdditionalInfoPage(
  pdfDoc: PDFDocument,
  fields: Array<{ field: TemplateField; value: string }>,
  font: PDFFont,
  boldFont: PDFFont,
  imageCache: Map<string, { ref: any; width: number; height: number }>
) {
  const page = pdfDoc.addPage([595, 842]);
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  const margin = 40;
  let y = pageHeight - margin;

  // Título
  page.drawText("Información adicional", {
    x: margin,
    y,
    size: 14,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  y -= 24;

  for (const { field, value } of fields) {
    if (y < margin + 60) {
      // Nueva página si no cabe
      const newPage = pdfDoc.addPage([595, 842]);
      y = newPage.getHeight() - margin;
    }

    // Etiqueta
    page.drawText(`${field.label}:`, {
      x: margin,
      y,
      size: 10,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    y -= 14;

    // Valor
    if (field.type === "signature" || field.type === "image") {
      const imgHeight = field.type === "signature" ? 60 : 100;
      await embedImage(
        pdfDoc,
        page,
        value,
        margin,
        y - imgHeight + 10,
        pageWidth - 2 * margin,
        imgHeight,
        imageCache
      );
      y -= imgHeight + 10;
    } else if (field.type === "image-gallery") {
      // Galería de imágenes en grid 2x2
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) {
          const imgs = parsed.filter(
            (v) => typeof v === "string" && v.startsWith("data:image/")
          );
          const cellW = (pageWidth - 2 * margin) / 2;
          const cellH = 90;
          for (let i = 0; i < imgs.length; i++) {
            const col = i % 2;
            const row = Math.floor(i / 2);
            await embedImage(
              pdfDoc,
              page,
              imgs[i],
              margin + col * cellW,
              y - row * cellH,
              cellW,
              cellH,
              imageCache
            );
          }
          y -= cellH * Math.ceil(imgs.length / 2) + 10;
        }
      } catch {
        /* noop */
      }
    } else if (field.type === "notepad") {
      // Texto pre-rellenado multilínea
      const lines = value.split(/\r?\n/);
      for (const ln of lines) {
        if (!ln.trim()) {
          y -= 6;
          continue;
        }
        const wrapped = wrapText(ln, pageWidth - 2 * margin, 10, font);
        for (const w of wrapped) {
          if (y < margin) break;
          page.drawText(w, {
            x: margin,
            y,
            size: 10,
            font,
            color: rgb(0, 0, 0),
          });
          y -= 12;
        }
      }
      y -= 6;
    } else if (field.type === "participants") {
      const columns = field.columns ?? [];
      const rows = parseParticipants(value);
      for (const row of rows) {
        const line = columns
          .map((c) => `${c}: ${row[c] ?? ""}`)
          .join("  |  ");
        const lines = wrapText(line, pageWidth - 2 * margin, 9, font);
        for (const ln of lines) {
          if (y < margin) break;
          page.drawText(ln, {
            x: margin,
            y,
            size: 9,
            font,
            color: rgb(0, 0, 0),
          });
          y -= 12;
        }
        y -= 4;
      }
    } else if (field.type === "activities-table") {
      // Tabla de actividades: una línea por fila con sus columnas.
      try {
        const parsed = JSON.parse(value) as Array<{
          actividad?: string;
          responsable?: string;
          mesEjecucion?: string;
          estado?: string;
        }>;
        if (Array.isArray(parsed)) {
          for (const row of parsed) {
            const mes = row.mesEjecucion
              ? formatMonthYearForPdf(row.mesEjecucion)
              : "";
            const line = `• ${row.actividad ?? ""} | Responsable: ${row.responsable ?? ""} | Mes: ${mes} | Estado: ${row.estado ?? ""}`;
            const lines = wrapText(line, pageWidth - 2 * margin, 9, font);
            for (const ln of lines) {
              if (y < margin) break;
              page.drawText(ln, {
                x: margin,
                y,
                size: 9,
                font,
                color: rgb(0, 0, 0),
              });
              y -= 12;
            }
            y -= 4;
          }
        }
      } catch {
        /* noop */
      }
    } else if (field.type === "topics-table") {
      // Tabla de temas a tratar: una línea por tema con sus aspectos.
      try {
        const parsed = JSON.parse(value) as Array<{
          tema?: string;
          aspectos?: Array<{
            aspecto?: string;
            revisado?: string;
            observaciones?: string;
          }>;
        }>;
        if (Array.isArray(parsed)) {
          for (const topic of parsed) {
            // Línea del tema
            const topicLine = `■ TEMA: ${topic.tema ?? ""}`;
            const tLines = wrapText(topicLine, pageWidth - 2 * margin, 10, boldFont);
            for (const ln of tLines) {
              if (y < margin) break;
              page.drawText(ln, {
                x: margin,
                y,
                size: 10,
                font: boldFont,
                color: rgb(0, 0, 0),
              });
              y -= 12;
            }
            // Líneas de aspectos
            for (const aspect of topic.aspectos ?? []) {
              const aLine = `  • ${aspect.aspecto ?? ""} | Revisado: ${aspect.revisado ?? "-"} | Observaciones: ${aspect.observaciones ?? ""}`;
              const aLines = wrapText(aLine, pageWidth - 2 * margin, 9, font);
              for (const ln of aLines) {
                if (y < margin) break;
                page.drawText(ln, {
                  x: margin,
                  y,
                  size: 9,
                  font,
                  color: rgb(0, 0, 0),
                });
                y -= 12;
              }
            }
            y -= 4;
          }
        }
      } catch {
        /* noop */
      }
    } else if (field.type === "findings-table") {
      // Tabla de hallazgos: una línea por cada hallazgo con sus 5 campos.
      try {
        const parsed = JSON.parse(value) as Array<{
          fecha?: string;
          hallazgo?: string;
          accionCorrectiva?: string;
          responsable?: string;
          fechaNuevaRevision?: string;
        }>;
        if (Array.isArray(parsed)) {
          for (let i = 0; i < parsed.length; i++) {
            const h = parsed[i];
            // Formatear fechas YYYY-MM-DD → DD/MM/YYYY.
            const fmtDate = (s: string) => {
              const m = (s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
              return m ? `${m[3]}/${m[2]}/${m[1]}` : (s || "");
            };
            const fechaStr = fmtDate(h.fecha ?? "");
            const fechaRevStr = fmtDate(h.fechaNuevaRevision ?? "");
            const line = `${i + 1}. Fecha: ${fechaStr} | Hallazgo: ${h.hallazgo ?? ""} | Acción Correctiva/Preventiva: ${h.accionCorrectiva ?? ""} | Responsable: ${h.responsable ?? ""} | Fecha Nueva Revisión: ${fechaRevStr}`;
            const lines = wrapText(line, pageWidth - 2 * margin, 9, font);
            for (const ln of lines) {
              if (y < margin) break;
              page.drawText(ln, {
                x: margin,
                y,
                size: 9,
                font,
                color: rgb(0, 0, 0),
              });
              y -= 12;
            }
            y -= 4;
          }
        }
      } catch {
        /* noop */
      }
    } else if (field.type === "quiz") {
      // Renderizar el cuestionario: cada pregunta con su respuesta
      const quizText = formatQuizValueForPdf(value);
      const quizLines = quizText.split("\n");
      for (const ln of quizLines) {
        const wrapped = wrapText(ln, pageWidth - 2 * margin, 10, font);
        for (const w of wrapped) {
          if (y < margin) break;
          page.drawText(w, {
            x: margin,
            y,
            size: 10,
            font,
            color: rgb(0, 0, 0),
          });
          y -= 14;
        }
      }
    } else {
      const lines = wrapText(
        formatFieldValue(value, field.type),
        pageWidth - 2 * margin,
        10,
        font
      );
      for (const ln of lines) {
        if (y < margin) break;
        page.drawText(ln, {
          x: margin,
          y,
          size: 10,
          font,
          color: rgb(0, 0, 0),
        });
        y -= 14;
      }
    }
    y -= 8;
  }
}

// ============================================================
// Utilidades
// ============================================================

function truncateText(
  text: string,
  maxWidth: number,
  fontSize: number,
  font: PDFFont
): string {
  if (font.widthOfTextAtSize(text, fontSize) <= maxWidth) return text;
  let truncated = text;
  while (
    truncated.length > 1 &&
    font.widthOfTextAtSize(truncated + "…", fontSize) > maxWidth
  ) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + "…";
}

function formatValueForPdf(value: string): string {
  if (!value) return "";
  // Reemplazar saltos de línea por espacios para texto simple
  return value.replace(/\r?\n/g, " · ");
}

/**
 * Formatea el valor de un campo según su tipo para el PDF.
 * - month-year: "2026-08" → "Agosto 2026"
 * - otros: usa formatValueForPdf
 */
function formatFieldValue(value: string, type?: string): string {
  if (!value) return "";
  if (type === "month-year") {
    return formatMonthYearForPdf(value);
  }
  return formatValueForPdf(value);
}

/** Convierte "2026-08" → "Agosto 2026" (o el valor original si no coincide). */
function formatMonthYearForPdf(value: string): string {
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

/**
 * Formatea el valor de un campo tipo "quiz" para el PDF.
 * El valor almacenado es un JSON string con la estructura:
 *   [{ n, prompt, kind?, selected?, correct? }, ...]
 * Lo convierte a texto legible:
 *   - Opción múltiple: "1. pregunta → respuesta (✓/✗)"
 *   - Sí/No:           "1. pregunta → Sí (✓)"
 *   - Respuesta corta: "1. pregunta → [respuesta escrita por el usuario]"
 */
function formatQuizValueForPdf(value: string): string {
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
          // Respuesta corta: mostramos la respuesta del usuario entre comillas.
          // Si no respondió, indicamos "sin respuesta".
          const sel = a.selected && a.selected.trim().length > 0 ? a.selected : "(sin respuesta)";
          return `${a.n}. ${a.prompt} → "${sel}"`;
        }
        // Opción múltiple o Sí/No
        const mark = a.correct ? "✓" : "✗";
        return `${a.n}. ${a.prompt} → ${a.selected ?? ""} [${mark}]`;
      })
      .join("\n");
  } catch {
    return formatValueForPdf(value);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === "function") {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  return Buffer.from(bytes).toString("base64");
}
