// End-to-end test: simulate a submission with participants and generate a PDF
import fs from "fs";
import { generateSubmissionPdf } from "../src/lib/pdf-generator";
import type { DocumentTemplate, FormSubmission } from "../src/lib/types";

async function main() {
  const template: DocumentTemplate = {
    id: "test-tpl",
    name: "Formato de Asistencia",
    description: "Prueba de tabla de participantes",
    icon: "FileText",
    fileName: "test.docx",
    fileDataUrl: "",
    fileSize: 0,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    createdAt: Date.now(),
    fields: [
      {
        id: "f1",
        label: "Tema",
        type: "textarea",
        required: false,
      },
      {
        id: "f2",
        label: "Fecha",
        type: "date",
        required: true,
      },
      {
        id: "f3",
        label: "Participantes",
        type: "participants",
        required: true,
        columns: ["Nombre", "Cédula", "Cargo", "Firma"],
      },
    ],
  };

  const submission: FormSubmission = {
    id: "sub-1",
    templateId: template.id,
    templateName: template.name,
    createdAt: Date.now(),
    status: "saved-locally",
    data: {
      f1: "Capacitación de seguridad industrial",
      f2: "2026-07-30",
      f3: JSON.stringify([
        {
          Nombre: "Juan Pérez",
          Cédula: "12345678",
          Cargo: "Operario",
          Firma: "",
        },
        {
          Nombre: "María Gómez",
          Cédula: "87654321",
          Cargo: "Supervisora",
          Firma: "",
        },
        {
          Nombre: "Carlos Ruiz",
          Cédula: "11223344",
          Cargo: "Técnico",
          Firma: "",
        },
      ]),
    },
  };

  console.log("Generating PDF with participants...");
  const result = await generateSubmissionPdf(template, submission, {
    company: { name: "Soluciones NEW S.A.S.", logoDataUrl: null },
  });
  
  const outPath = "/home/z/my-project/scripts/test-participants-output.pdf";
  fs.writeFileSync(outPath, Buffer.from(result.content, "base64"));
  console.log(`PDF saved to: ${outPath}`);
  console.log(`Size: ${Math.round(result.content.length * 0.75 / 1024)} KB`);

  // Verify with pdfinfo
  console.log("\n--- PDF info ---");
  try {
    const { execSync } = await import("child_process");
    const info = execSync(`pdfinfo ${outPath}`).toString();
    console.log(info);
  } catch (e) {
    console.log("(pdfinfo no disponible)");
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
