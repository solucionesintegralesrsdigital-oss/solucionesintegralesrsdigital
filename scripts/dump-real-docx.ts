// Dump the extracted text from the real DOCX to understand the structure
import fs from "fs";
import mammoth from "mammoth";

async function main() {
  const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
  const buf = fs.readFileSync(docxPath);
  const result = await mammoth.extractRawText({ buffer: buf });
  const text = result.value || "";
  // Normalize like the parser does
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\u00A0/g, " ")
    .trim();
  const lines = normalized.split("\n");
  console.log(`Total lines: ${lines.length}`);
  console.log("---");
  lines.forEach((line, i) => {
    console.log(`${String(i).padStart(3, "0")}: "${line}"`);
  });
}

main().catch(console.error);
