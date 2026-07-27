// ============================================================
// Generador de archivo de envío (PDF simple + JSON + metadata)
// ============================================================
import type { DocumentTemplate, FormSubmission } from "./types";

/** Devuelve el nombre de archivo amigable con timestamp */
export function buildSubmissionFileName(template: DocumentTemplate): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const safeName = template.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
  return `${safeName}_${stamp}.pdf`;
}

/**
 * Genera un PDF simple con los campos diligenciados.
 * Usa jsPDF-free / pdfkit-free fallback en frontend: implementación
 * minimalista manual con estructura básica PDF.
 */
export function generateSubmissionPdf(
  template: DocumentTemplate,
  submission: FormSubmission
): { content: string; dataUrl: string } {
  const lines: string[] = [];
  const now = new Date(submission.createdAt);

  lines.push(template.name);
  lines.push("=".repeat(40));
  lines.push(`Fecha: ${now.toLocaleString("es-CO")}`);
  if (template.description) {
    lines.push("");
    lines.push("Descripción:");
    lines.push(template.description);
  }
  lines.push("");
  lines.push("=".repeat(40));
  lines.push("INFORMACIÓN DILIGENCIADA");
  lines.push("=".repeat(40));
  lines.push("");

  for (const field of template.fields) {
    const value = submission.data[field.id] ?? "";
    const display =
      value && value.length > 0 ? value : "(sin diligenciar)";
    lines.push(`${field.label}:`);
    lines.push(`  ${display}`);
    lines.push("");
  }

  lines.push("=".repeat(40));
  lines.push(`DocFlow Móvil — Generado el ${now.toLocaleString("es-CO")}`);

  // Convertir texto a PDF simple
  const pdf = textToSimplePdf(lines.join("\n"));
  return {
    content: pdf.base64,
    dataUrl: `data:application/pdf;base64,${pdf.base64}`,
  };
}

/**
 * Genera un PDF 1.4 mínimo con texto plano.
 * Soporta ASCII imprimible; caracteres no ASCII se reemplazan por '?'.
 * Suficiente para guardado en Drive y apertura posterior.
 */
function textToSimplePdf(text: string): { base64: string } {
  // Reemplazar caracteres no Latin-1
  const sanitized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x00-\xFF]/g, "?");
  const lines = sanitized.split("\n");

  // Layout: PDF en puntos (1pt = 1/72 inch), A4 = 595 x 842
  const pageWidth = 595;
  const pageHeight = 842;
  const marginLeft = 50;
  const marginTop = 60;
  const marginBottom = 60;
  const fontSize = 10;
  const lineHeight = 14;
  const linesPerPage = Math.floor((pageHeight - marginTop - marginBottom) / lineHeight);

  const objects: string[] = [];
  // 1: catalog
  // 2: pages
  // 3: page
  // 4..N: content streams per page
  // N+1: font

  const catalogObj = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const pagesObj = "2 0 obj\n<< /Type /Pages /Kids [KIDS] /Count COUNT >>\nendobj\n";

  // Split content into pages
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([""]);

  const pageObjs: string[] = [];
  const contentObjs: string[] = [];
  // First page object number starts at 3
  // Page i has number 3 + 2*(i) for page, 3 + 2*i + 1 for content
  const fontObjNumber = 3 + pages.length * 2;

  const pageRefs: string[] = [];
  pages.forEach((pageLines, idx) => {
    const pageObjNum = 3 + idx * 2;
    const contentObjNum = pageObjNum + 1;
    pageRefs.push(`${pageObjNum} 0 R`);

    // Build content stream
    let stream = `BT\n/F1 ${fontSize} Tf\n${marginLeft} ${pageHeight - marginTop} Td\n${lineHeight} TL\n`;
    pageLines.forEach((line, li) => {
      const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      if (li === 0) {
        stream += `(${escaped}) Tj\n`;
      } else {
        stream += `T*\n(${escaped}) Tj\n`;
      }
    });
    stream += "ET\n";

    const contentLen = stream.length;
    contentObjs.push(
      `${contentObjNum} 0 obj\n<< /Length ${contentLen} >>\nstream\n${stream}endstream\nendobj\n`
    );

    pageObjs.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontObjNumber} 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
    );
  });

  const finalPagesObj = pagesObj.replace("KIDS", pageRefs.join(" ")).replace("COUNT", String(pages.length));
  const fontObj = `${fontObjNumber} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  const parts: string[] = [];
  function push(obj: string) {
    offsets.push(pdf.length + parts.map((p) => p.length).reduce((a, b) => a + b, 0));
    parts.push(obj);
  }
  push(catalogObj);
  push(finalPagesObj);
  pageObjs.forEach(push);
  contentObjs.forEach(push);
  push(fontObj);

  pdf += parts.join("");
  const xrefOffset = pdf.length;
  const xref = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n` +
    offsets
      .slice(1)
      .map((off) => String(off).padStart(10, "0") + " 00000 n \n")
      .join("");
  pdf += xref;
  pdf += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  // Encode to base64 (binary-safe)
  const base64 = btoa(unescape(encodeURIComponent(pdf)));
  return { base64 };
}
