// Diagnóstico: campo Tipo de Reunión parseado + HTML del módulo 0 del acta.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL.docx");
const file = new File([buffer], "Acta CCL.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const result = await parseTemplateFields(file);

console.log("Campos cuyo label menciona tipo/reunion:");
for (const f of result.fields) {
  const l = f.label.toLowerCase();
  if (l.includes("tipo") || l.includes("reunion")) {
    console.log(`  id=${f.id} label=${JSON.stringify(f.label)} type=${f.type} options=${JSON.stringify(f.options)} default=${JSON.stringify(f.defaultValue)}`);
  }
}
