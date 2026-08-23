// Versión debug: muestra los campos limited (antes del post-procesamiento).
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
console.log(`Total campos LIMITED (parser general): ${result.fields.length}\n`);
result.fields.slice(0, 25).forEach((f, i) => {
  const typeStr = `[${f.type}]`;
  console.log(`${String(i + 1).padStart(3, " ")}. ${typeStr.padEnd(18)} ${f.label}`);
});
