// Test the PDF generator with long MCQ labels (to verify text wrapping)
import fs from "fs";
import { generateSubmissionPdf } from "../src/lib/pdf-generator";
import type { DocumentTemplate, FormSubmission } from "../src/lib/types";

async function main() {
  const template: DocumentTemplate = {
    id: "tpl-1",
    name: "FORMATO DE INDUCCION O REINDUCCION",
    description: "Formato de prueba con preguntas de opción múltiple",
    icon: "file-text",
    fileName: "test.docx",
    fileDataUrl: "",
    fileSize: 0,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fields: [
      { id: "f1", label: "RESPONSABLE DE LA ACTIVIDAD", type: "textarea", required: true },
      { id: "f2", label: "FECHA", type: "date", required: true },
      { id: "f3", label: "CALIFICACIÓN", type: "text", required: false },
      {
        id: "f4",
        label: "¿Cuál es el objetivo principal del uso de los Elementos de Protección Personal (EPP)?",
        type: "select",
        required: true,
        options: [
          "Reemplazar las medidas de control",
          "Evitar el cumplimiento de normas",
          "Proteger al trabajador de riesgos que no se pueden eliminar",
          "Aumentar la productividad",
        ],
      },
      {
        id: "f5",
        label: "¿Cuál es el documento que establece los compromisos de la empresa para proteger la salud y seguridad de sus trabajadores",
        type: "select",
        required: true,
        options: [
          "Política de seguridad Vial",
          "Reglamento Interno de Trabajo",
          "Política de SST",
          "Política del Uso de EPP",
        ],
      },
      {
        id: "f6",
        label: "PARTICIPANTES DE LA INDUCCIÓN Y/O REINDUCCIÓN",
        type: "participants",
        required: true,
        columns: ["NOMBRES Y APELLIDOS", "CÉDULA", "FIRMA"],
      },
    ],
    createdAt: Date.now(),
  };

  const submission: FormSubmission = {
    id: "sub-1",
    templateId: "tpl-1",
    templateName: template.name,
    data: {
      f1: "María González",
      f2: "2026-07-31",
      f3: "4.5",
      f4: "Proteger al trabajador de riesgos que no se pueden eliminar",
      f5: "Política de SST",
      f6: JSON.stringify([
        { "NOMBRES Y APELLIDOS": "Juan Pérez", "CÉDULA": "12345678", "FIRMA": "" },
        { "NOMBRES Y APELLIDOS": "Ana Torres", "CÉDULA": "87654321", "FIRMA": "" },
      ]),
    },
    createdAt: Date.now(),
    status: "draft",
  };

  const result = await generateSubmissionPdf(template, submission, {
    company: { name: "Soluciones Integrales RYS S.A.S.", logoDataUrl: null },
  });

  const pdfBuf = Buffer.from(result.content, "base64");
  const outPath = "/home/z/my-project/scripts/test-output-induccion.pdf";
  fs.writeFileSync(outPath, pdfBuf);
  console.log(`PDF written: ${outPath} (${pdfBuf.length} bytes)`);

  // Validate
  const header = pdfBuf.slice(0, 8).toString("latin1");
  if (!header.startsWith("%PDF-1.4")) {
    console.error("INVALID PDF HEADER");
    process.exit(1);
  }
  if (!pdfBuf.slice(-6).toString("latin1").includes("%%EOF")) {
    console.error("MISSING %%EOF");
    process.exit(1);
  }
  console.log("✓ PDF is structurally valid");

  // Use pdftotext to verify content
  const { execSync } = await import("child_process");
  try {
    const text = execSync(`pdftotext "${outPath}" -`, { encoding: "utf-8" });
    console.log("\n=== EXTRACTED PDF TEXT (first 2000 chars) ===");
    console.log(text.substring(0, 2000));
  } catch (e) {
    console.log("(pdftotext not available, skipping text verification)");
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
