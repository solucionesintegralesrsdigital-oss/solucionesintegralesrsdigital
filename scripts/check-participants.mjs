// Verifica las columnas del participants.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
const participants = result.fields.filter((f) => f.type === "participants");
for (const f of participants) {
  console.log("Campo:", f.label);
  console.log("Columnas:", JSON.stringify(f.columns));
  console.log("");
}
