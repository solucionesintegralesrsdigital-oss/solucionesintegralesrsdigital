// Test script: verify PDF generation with a signature field
// Run: npx tsx scripts/test-signature-pdf.ts
import { generateSubmissionPdf } from "../src/lib/pdf-generator";
import type { DocumentTemplate, FormSubmission } from "../src/lib/types";
import { readFileSync, writeFileSync } from "fs";
import { execSync } from "child_process";

// Use a real JPEG signature image
const sigJpeg = readFileSync("/tmp/test-signature.jpg").toString("base64");

const template: DocumentTemplate = {
  id: "test-1",
  name: "Test Firma",
  description: "Test de generación PDF con firma",
  icon: "file-text",
  fileName: "test.pdf",
  fileDataUrl: "data:application/pdf;base64,",
  fileSize: 0,
  mimeType: "application/pdf",
  fields: [
    { id: "f1", label: "Nombre", type: "text", required: true },
    { id: "f2", label: "Firma del responsable", type: "signature", required: true },
    { id: "f3", label: "Firma del testigo", type: "signature", required: false },
  ],
  createdAt: Date.now(),
};

const submission: FormSubmission = {
  id: "sub-1",
  templateId: template.id,
  templateName: template.name,
  data: {
    f1: "Camilo Rodriguez Ayubi",
    f2: `data:image/jpeg;base64,${sigJpeg}`,
    f3: `data:image/jpeg;base64,${sigJpeg}`,
  },
  createdAt: Date.now(),
  status: "draft",
};

const result = generateSubmissionPdf(template, submission, {
  company: { name: "Soluciones S.A.S.", logoDataUrl: null },
});

console.log("PDF generado:");
console.log("  - bytes base64:", result.content.length);
console.log("  - data URL prefix:", result.dataUrl.slice(0, 30) + "...");

// Verificar que el PDF tenga los objetos de firma
const pdfText = Buffer.from(result.content, "base64").toString("latin1");
console.log("  - contiene /Sig1:", pdfText.includes("/Sig1"));
console.log("  - contiene /Sig2:", pdfText.includes("/Sig2"));
console.log("  - contiene FIRMAS:", pdfText.includes("FIRMAS"));
console.log("  - contiene /DCTDecode:", pdfText.includes("/DCTDecode"));
console.log("  - contiene /XObject:", pdfText.includes("/XObject"));
// Contar objetos Image
const imageCount = (pdfText.match(/\/Subtype \/Image/g) || []).length;
console.log("  - objetos /Image:", imageCount);

// Escribir a archivo para inspección
const buf = Buffer.from(result.content, "base64");
writeFileSync("/home/z/my-project/scripts/test-signature-output.pdf", buf);
console.log("\nPDF escrito a: scripts/test-signature-output.pdf");

// Validar con pdfinfo si está disponible
try {
  const out = execSync("pdfinfo /home/z/my-project/scripts/test-signature-output.pdf 2>&1").toString();
  console.log("\npdfinfo:");
  console.log(out);
} catch (e) {
  console.log("\n(pdfinfo no disponible, omitiendo validación)");
}

try {
  const out = execSync("qpdf --check /home/z/my-project/scripts/test-signature-output.pdf 2>&1").toString();
  console.log("qpdf --check:");
  console.log(out);
} catch (e: any) {
  console.log("qpdf output:", e.stdout?.toString() || e.message);
}
