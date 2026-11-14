// Verifica la extracción de metadatos del header (código/versión/fecha)
// con la lógica REAL (paragraph-aware) sobre los DOCX de actas.
import { extractMetadataFromPlainText } from "../src/lib/docx-fill-pdf.ts";
import fs from "node:fs";
import JSZip from "jszip";

function extractHeaderTextParagraphAware(xml) {
  const paragraphs = xml.split(/<\/w:p>/i);
  const paragraphTexts = [];
  for (const p of paragraphs) {
    const runs = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    const t = runs.map((m) => m.replace(/<[^>]+>/g, "")).join("");
    if (t.trim().length > 0) paragraphTexts.push(t.trim());
  }
  return paragraphTexts.join(" ");
}

for (const name of ["Acta CCL.docx", "Acta CCL 08-2026.docx", "Acta Copasst 08 -2026.docx", "Acta Vigía SST.docx"]) {
  const bytes = fs.readFileSync(`/home/z/my-project/upload/${name}`);
  const zip = await JSZip.loadAsync(bytes);
  const headerFiles = Object.keys(zip.files).filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n));
  let headerText = "";
  for (const fname of headerFiles) {
    const xml = await zip.files[fname].async("string");
    headerText += " " + extractHeaderTextParagraphAware(xml);
  }
  const meta = extractMetadataFromPlainText(headerText);
  console.log(`${name}:`, JSON.stringify(meta));
}
