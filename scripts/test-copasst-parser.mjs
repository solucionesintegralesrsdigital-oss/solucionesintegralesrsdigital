// Prueba el parser con el DOCX Acta Copasst.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta Copasst.docx");
const file = new File([buffer], "Acta Copasst.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
console.log(`Total campos: ${result.fields.length}\n`);
result.fields.forEach((f, i) => {
  const typeStr = `[${f.type}]`;
  console.log(`${String(i + 1).padStart(3, " ")}. ${typeStr.padEnd(18)} "${f.label}"`);
  if (f.columns) console.log(`       columnas: ${JSON.stringify(f.columns)}`);
  if (f.options) console.log(`       opciones: ${JSON.stringify(f.options)}`);
  if (f.defaultValue) {
    const preview = f.defaultValue.slice(0, 80).replace(/\n/g, " | ");
    console.log(`       defaultValue: "${preview}${f.defaultValue.length > 80 ? "..." : ""}"`);
  }
  if (f.maxImages) console.log(`       maxImages: ${f.maxImages}`);
});
