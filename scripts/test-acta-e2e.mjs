// Prueba end-to-end del PDF del acta: parsea el DOCX real, arma un envío
// con valores (Tipo de Reunión = Extraordinaria, participantes, temas,
// actividades) y genera el HTML modular con el CSS real para inspección
// visual (borde negro, franjas grises, títulos centrados, Tipo de Reunión).
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import { buildActaModularHtml, getFormStyles } from "../src/lib/docx-fill-pdf.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL.docx");
const file = new File([buffer], "Acta CCL.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);

const f = (pred) => template.fields.find((f) => pred(f.label));
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const data = {};
for (const fl of template.fields) {
  const l = norm(fl.label);
  if (l.includes("tipo") && l.includes("reunion")) data[fl.id] = "Extraordinaria";
  if (l.startsWith("n ") || l.startsWith("n acta")) data[fl.id] = "001";
  if (l === "fecha" || l.startsWith("fecha")) data[fl.id] = "2026-11-14";
  if (l.includes("hora inicio")) data[fl.id] = "08:00";
  if (l.includes("hora fin")) data[fl.id] = "14:30";
  if (l === "lugar" || l.startsWith("lugar")) data[fl.id] = "Auditorio principal";
  if (/proxima reunion/.test(l) && fl.type === "month-year") data[fl.id] = "2026-12";
  if (l.startsWith("objetivo") && fl.type === "notepad") {
    // Texto precargado + una línea en negrita para probar el marcado.
    data[fl.id] = (fl.defaultValue ?? "") + "\n**Texto en negrita de prueba en el objetivo.**";
  }
  if (fl.type === "participants") {
    data[fl.id] = JSON.stringify([
      { "N°": "1", "Nombres y Apellidos": "Ana María Rodríguez", "Cargo": "Presidente", "Asistió": "SI", "Firma": "" },
      { "N°": "2", "Nombres y Apellidos": "Carlos Pérez Gómez", "Cargo": "Secretario", "Asistió": "NO", "Firma": "" },
    ]);
  }
  if (fl.type === "topics-table") {
    data[fl.id] = fl.defaultValue ?? "";
  }
  if (fl.type === "activities-table" && !data[fl.id]) {
    // Simula lo que hace el editor: defaults + mes dinámico (noviembre 2026)
    const rows = (JSON.parse(fl.defaultValue ?? "[]") ?? []).map((r) => ({ ...r, mesEjecucion: r.mesEjecucion || "2026-11" }));
    data[fl.id] = JSON.stringify(rows);
  }
  // Un notepad de desarrollo con negrita también
  if (fl.type === "notepad" && !data[fl.id] && l.includes("capacitacion")) {
    data[fl.id] = "**Párrafo en negrita** y texto normal del desarrollo, justificado en el documento final generado.";
  }
}

const submission = { id: "test", templateId: template.id, templateName: template.name, data, createdAt: Date.now(), status: "local" };
const html = buildActaModularHtml(template, submission, false, false);

const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getFormStyles()}</style></head><body><div id="rs-root">${html}</div></body></html>`;
fs.writeFileSync("/tmp/acta-e2e.html", full);
console.log("HTML escrito:", full.length, "chars");

// Diagnóstico: ¿Tipo de Reunión está en el HTML?
const m = html.match(/rs-acta-tipo-reunion-value">([^<]*)</);
console.log("Tipo de Reunión en HTML:", m?.[1]);
const c = html.match(/rs-acta-tipo-reunion-comite">([^<]*)</);
console.log("Comité debajo:", c?.[1]);
