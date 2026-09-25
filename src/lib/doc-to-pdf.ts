// ============================================================
// Conversión de documentos a PDF
// ------------------------------------------------------------
// Para que el PDF generado preserve el diseño del documento
// original, necesitamos convertirlo a PDF primero si es que
// no lo es (DOCX, etc.).
//
// Estrategia:
//   - PDF  → se usa directamente como base
//   - DOCX → se convierte a HTML con mammoth, luego se imprime
//            a PDF usando un iframe oculto + window.print()
//   - Otros → no soportado (se usa el layout genérico)
//
// Para DOCX usamos el navegador para imprimir a PDF. Esto
// requiere interacción del usuario (diálogo de impresión), por
// lo que solo se invoca cuando el usuario hace clic en "Guardar".
// ============================================================

import type { DocumentTemplate } from "./types";

/** Tipo de documento detectado a partir del mimeType y la extensión. */
export type TemplateKind = "pdf" | "docx" | "xlsx" | "other";

/**
 * Determina el tipo de documento de la plantilla a partir del
 * MIME type y la extensión del nombre del archivo.
 */
export function getTemplateKind(template: DocumentTemplate): TemplateKind {
  const mime = (template.mimeType || "").toLowerCase();
  const name = (template.fileName || "").toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx") ||
    mime === "application/msword" ||
    name.endsWith(".doc")
  ) {
    return "docx";
  }
  if (
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    mime === "application/vnd.ms-excel" ||
    name.endsWith(".xlsx") ||
    name.endsWith(".xls")
  ) {
    return "xlsx";
  }
  return "other";
}

/**
 * Convierte el archivo de la plantilla a bytes PDF.
 *
 * - Si ya es PDF, devuelve los bytes directamente.
 * - Si es DOCX, lo convierte a HTML con mammoth, lo renderiza
 *   en un iframe oculto y dispara la impresión a PDF.
 *
 * Devuelve null si no se pudo convertir.
 *
 * NOTA: Para DOCX se recomienda usar `generateFilledPdfFromDocx`
 * en `docx-fill-pdf.ts`, que preserva el diseño e inyecta los
 * valores del formulario directamente en el HTML antes de
 * renderizarlo a PDF. Esta función se mantiene solo para
 * compatibilidad con flujos que necesiten el PDF "en blanco".
 */
export async function templateToPdfBytes(
  template: DocumentTemplate
): Promise<Uint8Array | null> {
  const kind = getTemplateKind(template);

  if (kind === "pdf") {
    return dataUrlToBytes(template.fileDataUrl);
  }

  if (kind === "docx") {
    return docxToPdfBytes(template.fileDataUrl);
  }

  return null;
}

/**
 * Convierte un data URL a Uint8Array.
 */
export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Convierte un DOCX (data URL) a bytes PDF.
 *
 * Estrategia: usa mammoth para extraer HTML, luego renderiza
 * el HTML en un iframe oculto y usa html2pdf-style approach
 * (jsPDF + html2canvas) para generar el PDF.
 *
 * Si no se puede convertir, devuelve null.
 */
async function docxToPdfBytes(fileDataUrl: string): Promise<Uint8Array | null> {
  try {
    // 1. Extraer HTML del DOCX con mammoth
    const mammoth: any = await import("mammoth");
    const arrayBuffer = dataUrlToArrayBuffer(fileDataUrl);
    const result = await mammoth
      .convertToHtml({ arrayBuffer })
      .catch(() => mammoth.convertToHtml({ buffer: arrayBuffer }));
    const html = result.value || "";
    if (!html.trim()) return null;

    // Las imágenes del DOCX se conservan: son parte del cuestionario
    // (cada imagen está asociada a una pregunta del quiz).

    // 2. Convertir el HTML a PDF usando jsPDF + html2canvas
    const { jsPDF } = await import("jspdf");
    // html2canvas v1.4.1 es un ESM con `export default` — NO se adjunta a `window`.
    const html2canvasModule: any = await import("html2canvas");
    const html2canvasFn =
      html2canvasModule?.default ?? html2canvasModule?.html2canvas ?? html2canvasModule;

    // 3. Crear un contenedor temporal oculto
    const container = document.createElement("div");
    container.style.position = "absolute";
    container.style.left = "-9999px";
    container.style.top = "0";
    container.style.width = "794px"; // ~A4 en px @ 96dpi
    container.style.padding = "40px";
    container.style.background = "#ffffff";
    container.style.color = "#000000";
    container.style.fontFamily = "Arial, Helvetica, sans-serif";
    container.style.fontSize = "12pt";
    container.style.lineHeight = "1.5";
    container.innerHTML = `
      <style>
        table { border-collapse: collapse; width: 100%; }
        td, th { border: 1px solid #000; padding: 4px 8px; }
        h1, h2, h3 { margin-top: 0.5em; }
        p { margin: 0.3em 0; }
        img { max-width: 100%; height: auto; }
      </style>
      ${html}
    `;
    document.body.appendChild(container);

    try {
      const canvas = await html2canvasFn(container, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
      });

      const pdf = new jsPDF({ unit: "pt", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();

      // Calcular dimensiones para que el canvas quepa en la página
      const imgWidth = pageWidth;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      // Si la imagen es más alta que la página, partir en múltiples páginas
      let heightLeft = imgHeight;
      let position = 0;
      const imgData = canvas.toDataURL("image/jpeg", 0.95);

      pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - imgHeight;
        pdf.addPage();
        pdf.addImage(imgData, "JPEG", 0, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;
      }

      const pdfBytes = pdf.output("arraybuffer");
      return new Uint8Array(pdfBytes);
    } finally {
      document.body.removeChild(container);
    }
  } catch (err) {
    console.error("[docxToPdfBytes] error:", err);
    return null;
  }
}

/**
 * Convierte un data URL a ArrayBuffer.
 */
function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(",");
  const base64 = idx >= 0 ? dataUrl.substring(idx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
