// Prueba extractTopicsFromText con el texto del DOCX Acta CCL.
import { extractTopicsFromText } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const text = fs.readFileSync("/home/z/my-project/scripts/acta-text.txt", "utf-8");
const topics = extractTopicsFromText(text);

console.log(`=== Total temas: ${topics.length} ===\n`);
topics.forEach((t, i) => {
  console.log(`Tema ${i + 1}: ${t.tema}`);
  console.log(`  Aspectos (${t.aspectos.length}):`);
  t.aspectos.forEach((a, j) => {
    console.log(`    ${j + 1}. ${a.aspecto}`);
    console.log(`       revisado: "${a.revisado}" | observaciones: "${a.observaciones}"`);
  });
  console.log("");
});
