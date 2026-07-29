// Test PDF generation with the REAL logo from the user's app
import fs from "fs";
import sharp from "sharp";
import { generateSubmissionPdf } from "../src/lib/pdf-generator";
import type { DocumentTemplate, FormSubmission } from "../src/lib/types";

async function main() {
  // 1. Load the real logo (PNG) and convert to JPEG like the browser does
  const pngDataUrl = fs
    .readFileSync("/home/z/my-project/scripts/real-logo-data-url.txt", "utf-8")
    .trim();
  const pngBase64 = pngDataUrl.replace(/^data:image\/png;base64,/, "");
  const pngBuf = Buffer.from(pngBase64, "base64");
  console.log("Original PNG:", pngBuf.length, "bytes");

  // Simulate browser canvas conversion: resize max 400px, white bg, JPEG 0.85
  const jpegBuf = await sharp(pngBuf)
    .resize(400, 400, { fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#FFFFFF" })
    .jpeg({ quality: 85 })
    .toBuffer();
  const jpegBase64 = jpegBuf.toString("base64");
  const jpegDataUrl = `data:image/jpeg;base64,${jpegBase64}`;
  console.log("Converted JPEG:", jpegBuf.length, "bytes");

  // 2. Build a template that mimics the DOCX-parsed one
  const template: DocumentTemplate = {
    id: "tpl-1",
    name: "FORMATO DE ASISTENCIA GENERAL",
    description: "",
    icon: "file-text",
    fileName: "FORMATO DE ASISTENCIA GENERAL.docx",
    fileDataUrl: "",
    fileSize: 0,
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fields: [
      { id: "f1", label: "TIPO DE ACTIVIDAD", type: "select", required: false, options: ["Capacitación", "Socialización", "Charla", "Pausa Activa", "Otro"] },
      { id: "f2", label: "TEMA A TRATAR", type: "textarea", required: false },
      { id: "f3", label: "TEMATICA", type: "textarea", required: false },
      { id: "f4", label: "DIRIGIDO A", type: "textarea", required: false },
      { id: "f5", label: "LUGAR", type: "textarea", required: false },
      { id: "f6", label: "RESPONSABLE DE ACTIVIDAD", type: "activity", required: false },
      { id: "f7", label: "Fecha", type: "date", required: false },
      { id: "f8", label: "Hora inicio", type: "date", required: false },
      { id: "f9", label: "Hora fin", type: "date", required: false },
      { id: "f10", label: "FIRMA", type: "textarea", required: false },
      { id: "f11", label: "OBJETIVO DE LA ACITIVDAD", type: "textarea", required: false },
    ],
    createdAt: Date.now(),
  };

  const submission: FormSubmission = {
    id: "sub-1",
    templateId: "tpl-1",
    templateName: template.name,
    data: {
      f1: "Capacitación",
      f2: "Seguridad en alturas",
      f3: "Prevención de riesgos",
      f4: "Empleados nuevos",
      f5: "Sala de capacitación 1",
      f6: "Capacitación",
      f7: "2026-07-28",
      f8: "08:00",
      f9: "17:00",
      f10: "Firma del responsable",
      f11: "Capacitar al personal en normativas de seguridad",
    },
    createdAt: Date.now(),
    status: "draft",
  };

  // 3. Generate PDF with the real company + logo
  const result = await generateSubmissionPdf(template, submission, {
    company: {
      name: "Soluciones NEW S.A.S.",
      logoDataUrl: jpegDataUrl,
    },
  });

  const pdfBuf = Buffer.from(result.content, "base64");
  const outPath = "/home/z/my-project/scripts/test-output-real-logo.pdf";
  fs.writeFileSync(outPath, pdfBuf);
  console.log(`PDF written: ${outPath} (${pdfBuf.length} bytes)`);

  // 4. Validate
  const pdfStr = pdfBuf.toString("latin1");
  console.log("Header:", JSON.stringify(pdfStr.slice(0, 8)));
  console.log("Has image XObject:", pdfStr.includes("/Subtype /Image"));
  console.log("Has DCTDecode (JPEG):", pdfStr.includes("/DCTDecode"));
  console.log("Has company name:", pdfStr.includes("Soluciones NEW"));
  console.log("Has form value (Capacitacion):", pdfStr.includes("Capacitacion"));
  console.log("Has form value (Seguridad):", pdfStr.includes("Seguridad"));
  console.log("Has template name:", pdfStr.includes("FORMATO DE ASISTENCIA"));
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
