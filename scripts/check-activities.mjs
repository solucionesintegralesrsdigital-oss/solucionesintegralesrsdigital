// Verifica el defaultValue de los activities-table.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", {
  type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
});

const result = await parseTemplateFields(file);
const activities = result.fields.filter((f) => f.type === "activities-table");
for (const f of activities) {
  console.log("=== " + f.label + " ===");
  console.log("defaultValue:", f.defaultValue);
  console.log("");
}

// Mostrar también los notepads para ver si sus contenidos están bien
const notepads = result.fields.filter((f) => f.type === "notepad");
for (const f of notepads) {
  console.log("=== NOTEPAD: " + f.label + " ===");
  console.log("defaultValue length:", f.defaultValue?.length ?? 0);
  console.log("first 100 chars:", f.defaultValue?.slice(0, 100) ?? "");
  console.log("");
}
