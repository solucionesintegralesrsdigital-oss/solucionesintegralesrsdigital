// Extract text from the user's DOCX to understand what fields it has
import fs from "fs";
import path from "path";
import mammoth from "mammoth";

async function main() {
  const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
  const buf = fs.readFileSync(docxPath);
  const result = await mammoth.extractRawText({ buffer: buf });
  const text = result.value;

  console.log("=== EXTRACTED TEXT ===");
  console.log(text);
  console.log("\n=== END (length: " + text.length + ") ===");

  // Save it to a file for inspection
  fs.writeFileSync("/home/z/my-project/scripts/sample-doc-text.txt", text);
  console.log("\nText saved to /home/z/my-project/scripts/sample-doc-text.txt");
}

main().catch(console.error);
