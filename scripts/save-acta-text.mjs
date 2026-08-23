// Extrae texto del DOCX Acta CCL para ver su estructura.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.extractRawText({ buffer });
const text = result.value;

fs.writeFileSync("/home/z/my-project/scripts/acta-text.txt", text);
console.log("Texto guardado en /home/z/my-project/scripts/acta-text.txt");
console.log(`Total líneas: ${text.split(/\r?\n/).length}`);
console.log(`Total chars: ${text.length}`);
