// Extract text from "FORMATO DE INDUCCION O REINDUCCION.docx" to understand its structure
import fs from "fs";
import mammoth from "mammoth";

async function main() {
  const docxPath = "/home/z/my-project/upload/FORMATO DE INDUCCION O REINDUCCION.docx";
  const buf = fs.readFileSync(docxPath);
  const result = await mammoth.extractRawText({ buffer: buf });
  const text = result.value;

  console.log("=== EXTRACTED TEXT ===");
  console.log(text);
  console.log("\n=== END (length: " + text.length + ") ===");

  fs.writeFileSync("/home/z/my-project/scripts/induccion-doc-text.txt", text);
  console.log("\nText saved to /home/z/my-project/scripts/induccion-doc-text.txt");
}

main().catch(console.error);
