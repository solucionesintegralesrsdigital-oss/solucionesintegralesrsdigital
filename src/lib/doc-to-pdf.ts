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

/**
 * Convierte el archivo de la plantilla a bytes PDF.
 *
 * - Si ya es PDF, devuelve los bytes directamente.
 * - Si es DOCX, lo convierte a HTML con mammoth, lo renderiza
 *   en un iframe oculto y dispara la impresión a PDF.
 *
 * Devuelve null si no se pudo convertir.
 */
export async function templateToPdfBytes(
  template: DocumentTemplate
): Promise<Uint8Array | null> {
  const mime = template.mimeType.toLowerCase();
  const isPdf =
    mime === "application/pdf" || template.fileName.toLowerCase().endsWith(".pdf");
  const isDocx =
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    template.fileName.toLowerCase().endsWith(".docx");

  if (isPdf) {
    return dataUrlToBytes(template.fileDataUrl);
  }

  if (isDocx) {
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

    // 2. Convertir el HTML a PDF usando jsPDF + html2canvas
    const { jsPDF } = await import("jspdf");
    await import("html2canvas");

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
      </style>
      ${html}
    `;
    document.body.appendChild(container);

    try {
      // @ts-ignore - html2canvas se carga dinámicamente
      const canvas = await (window as any).html2canvas(container, {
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
