// Test the PDF generator with a JPEG logo
import fs from "fs";
import { generateSubmissionPdf } from "../src/lib/pdf-generator";
import type { DocumentTemplate, FormSubmission } from "../src/lib/types";

async function main() {
  // Create a tiny test logo as a base64 JPEG
  // 2x2 red pixel JPEG (minimal valid JPEG)
  // For simplicity, generate a 80x80 solid color PNG and convert with sharp
  const sharp = (await import("sharp")).default;
  const pngBuf = await sharp({
    create: { width: 200, height: 80, channels: 3, background: "#105090" },
  })
    .png()
    .toBuffer();
  const jpegBuf = await sharp(pngBuf).jpeg().toBuffer();
  const jpegBase64 = jpegBuf.toString("base64");
  const jpegDataUrl = `data:image/jpeg;base64,${jpegBase64}`;

  console.log("Test logo (JPEG):", jpegBuf.length, "bytes");

  const template: DocumentTemplate = {
    id: "tpl-1",
    name: "FORMATO DE ASISTENCIA GENERAL",
    description: "Formato de prueba para verificar detección de campos",
    icon: "file-text",
    fileName: "test.docx",
    fileDataUrl: "",
    fileSize: 0,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fields: [
      { id: "f1", label: "TIPO DE ACTIVIDAD", type: "select", required: true, options: ["Capacitación", "Socialización", "Charla", "Pausa Activa", "Otro"] },
      { id: "f2", label: "TEMA A TRATAR", type: "textarea", required: false },
      { id: "f3", label: "Fecha", type: "date", required: true },
      { id: "f4", label: "Empresa", type: "company", required: true },
      { id: "f5", label: "Hora inicio", type: "date", required: false },
    ],
    createdAt: Date.now(),
  };

  const submission: FormSubmission = {
    id: "sub-1",
    templateId: "tpl-1",
    templateName: template.name,
    data: {
      f1: "Capacitación",
      f2: "Seguridad industrial en alturas",
      f3: "2026-07-28",
      f4: "Soluciones NEW S.A.S.",
      f5: "08:00",
    },
    createdAt: Date.now(),
    status: "draft",
  };

  const result = await generateSubmissionPdf(template, submission, {
    company: {
      name: "Soluciones NEW S.A.S.",
      logoDataUrl: jpegDataUrl,
    },
  });

  // Decode and save
  const pdfBuf = Buffer.from(result.content, "base64");
  const outPath = "/home/z/my-project/scripts/test-output.pdf";
  fs.writeFileSync(outPath, pdfBuf);
  console.log(`PDF written: ${outPath} (${pdfBuf.length} bytes)`);

  // Validate PDF header
  const header = pdfBuf.slice(0, 8).toString("latin1");
  console.log("PDF header:", JSON.stringify(header));
  if (!header.startsWith("%PDF-1.4")) {
    console.error("INVALID PDF HEADER");
    process.exit(1);
  }
  if (!pdfBuf.slice(-6).toString("latin1").includes("%%EOF")) {
    console.error("MISSING %%EOF");
    process.exit(1);
  }
  console.log("✓ PDF is structurally valid");

  // Check that the image XObject is present
  const pdfStr = pdfBuf.toString("latin1");
  if (pdfStr.includes("/Subtype /Image")) {
    console.log("✓ Image XObject embedded");
  } else {
    console.log("✗ Image XObject NOT found");
  }
  if (pdfStr.includes("Soluciones NEW")) {
    console.log("✓ Company name present in header");
  } else {
    console.log("✗ Company name NOT found");
  }
  if (pdfStr.includes("Capacitación") || pdfStr.includes("Capacitacion")) {
    console.log("✓ Form values present");
  } else {
    console.log("✗ Form values NOT found");
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
