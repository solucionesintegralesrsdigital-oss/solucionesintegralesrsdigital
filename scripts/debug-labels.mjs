// Debug: muestra los labels normalizados de los campos.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
console.log(`Total: ${result.fields.length}\n`);
result.fields.forEach((f, i) => {
  const lbl = f.label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  console.log(`${String(i + 1).padStart(3, " ")}. label="${f.label}" → norm="${lbl}"`);
});
