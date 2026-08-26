import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";
const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL 08-2026.docx");
const file = new File([buffer], "Acta CCL 08-2026.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const result = await parseTemplateFields(file);
const f = result.fields.find(f => f.label.includes("Lectura"));
if (f) {
  console.log("Label:", f.label);
  console.log("Type:", f.type);
  console.log("DefaultValue:", f.defaultValue);
} else {
  console.log("No Lectura field found");
  console.log("All notepad fields:");
  result.fields.filter(f => f.type === "notepad").forEach(f => {
    console.log("  -", f.label, "=>", (f.defaultValue || "").slice(0, 60));
  });
}
