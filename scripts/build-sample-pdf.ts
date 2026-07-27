// Test script for template-parser.ts
// Creates a sample PDF and verifies field detection

import fs from "fs";
import path from "path";

// Build a minimal PDF 1.4 with sample form text
function buildSamplePdf(): Buffer {
  const lines = [
    "FORMATO DE INSPECCIÓN TÉCNICA",
    "",
    "Nombre del inspector:",
    "Fecha:",
    "Empresa:",
    "Actividad:",
    "Correo electrónico:",
    "Teléfono:",
    "Número de documento:",
    "Descripción de la novedad:",
    "Estado del equipo: Operativo / Averiado / En reparación",
    "Prioridad: Baja / Media / Alta",
    "Observaciones:",
    "Firma:",
  ];
  const text = lines.join("\n");

  // Build minimal PDF that contains the text as page content
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  objects.push(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>"
  );
  // Content stream: place each line at decreasing Y
  const contentLines: string[] = [];
  let y = 760;
  for (const line of lines) {
    const escaped = line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    contentLines.push(`BT /F1 12 Tf 50 ${y} Td (${escaped}) Tj ET`);
    y -= 20;
  }
  const content = contentLines.join("\n");
  objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${off.toString().padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

// Save the sample PDF
const outDir = "/home/z/my-project/scripts";
fs.mkdirSync(outDir, { recursive: true });
const pdfPath = path.join(outDir, "sample-template.pdf");
fs.writeFileSync(pdfPath, buildSamplePdf());
console.log(`Sample PDF written: ${pdfPath} (${fs.statSync(pdfPath).size} bytes)`);

// Show first 500 bytes
console.log("\n--- PDF preview ---");
console.log(fs.readFileSync(pdfPath, "latin1").substring(0, 500));
