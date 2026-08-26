// Extrae texto del DOCX Acta Copasst para ver su estructura.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Acta Copasst.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.extractRawText({ buffer });
const text = result.value;

fs.writeFileSync("/home/z/my-project/scripts/copasst-text.txt", text);
console.log(`Total líneas: ${text.split(/\r?\n/).length}`);
console.log(`Total chars: ${text.length}\n`);

const lines = text.split(/\r?\n/);
lines.forEach((l, i) => {
  if (l.trim()) console.log(`${String(i + 1).padStart(4, " ")} | ${l}`);
  else console.log(`${String(i + 1).padStart(4, " ")} | (vacío)`);
});
