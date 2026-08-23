// Muestra el defaultValue completo de los campos notepad.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
const notepads = result.fields.filter((f) => f.type === "notepad");
for (const f of notepads) {
  console.log(`\n=== ${f.label} ===`);
  console.log(f.defaultValue || "(vacío)");
  console.log("---");
}
