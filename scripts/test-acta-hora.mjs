// Casos límite de formatTime12h + numeración vía el HTML del acta.
import { formatTime12h, buildActaModularHtml } from "../src/lib/docx-fill-pdf.ts";
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

for (const t of ["08:00", "14:30", "12:00", "00:15", "8:05", "23:59", "08:00 am", "9:15 a.m.", "07:15:30", "abc"]) {
  console.log(JSON.stringify(t), "→", JSON.stringify(formatTime12h(t)));
}
console.log("--- numeración en el HTML del acta (objetivo):");
const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL.docx");
const file = new File([buffer], "Acta CCL.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const data = {};
for (const fl of template.fields) {
  const l = norm(fl.label);
  if (l.startsWith("objetivo") && fl.type === "notepad") {
    // Línea ya numerada por el usuario + líneas nuevas
    data[fl.id] = "Punto nuevo uno\n2. Ya numerado por el usuario\nPunto nuevo dos";
  }
}
const html = buildActaModularHtml(template, { id: "t", templateId: template.id, templateName: "t", data, createdAt: Date.now(), status: "local" }, false, false);
const objetivo = html.match(/rs-objetivo-list">([\s\S]*?)<\/div>/)?.[1] ?? "";
console.log(objetivo.replace(/<\/p>/g, "\n").replace(/<p>/g, "").trim());
