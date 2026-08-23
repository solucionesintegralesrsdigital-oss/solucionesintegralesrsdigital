// Prueba el parser con el DOCX Acta CCL.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
console.log(`Total campos detectados: ${result.fields.length}\n`);

result.fields.forEach((f, i) => {
  const typeStr = `[${f.type}]`;
  console.log(`${String(i + 1).padStart(3, " ")}. ${typeStr.padEnd(18)} ${f.label}`);
  if (f.options) console.log(`       opciones: ${JSON.stringify(f.options)}`);
  if (f.defaultValue) {
    const preview = f.defaultValue.slice(0, 100).replace(/\n/g, " | ");
    console.log(`       defaultValue: "${preview}${f.defaultValue.length > 100 ? "..." : ""}"`);
  }
  if (f.maxImages) console.log(`       maxImages: ${f.maxImages}`);
});
