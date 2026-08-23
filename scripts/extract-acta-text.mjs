// Extrae texto del DOCX Acta CCL para ver su estructura.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.extractRawText({ buffer });
const text = result.value;

const lines = text.split(/\r?\n/);
console.log(`Total líneas: ${lines.length}\n`);
lines.slice(0, 100).forEach((l, i) => {
  if (l.trim()) console.log(`${String(i + 1).padStart(4, " ")} | ${l}`);
  else console.log(`${String(i + 1).padStart(4, " ")} | (vacío)`);
});
