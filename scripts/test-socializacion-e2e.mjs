// Prueba end-to-end del PDF de Socialización infografía: parsea el DOCX
// real, arma un envío con valores (horas 12h, tabla de divulgación con
// negrita, firma, participantes) y genera el HTML con el CSS real para
// inspección visual (franjas grises, bordes negros, orden de módulos).
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import { buildInfografiaModularHtml, getFormStyles, extractDocxMetadataFromHeaders } from "../src/lib/docx-fill-pdf.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Socialización infografia.docx");
const file = new File([buffer], "Socialización infografia.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);

// Metadatos del ENCABEZADO del DOCX original (lo que dibuja el header
// del PDF en todas las páginas).
const dataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${buffer.toString("base64")}`;
const meta = await extractDocxMetadataFromHeaders(dataUrl);
console.log("--- Metadatos del encabezado DOCX:", meta);

console.log("--- Campos del formulario (orden):");
for (const f of template.fields) console.log(`  [${f.type}] ${f.label}`);

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const data = {};
for (const fl of template.fields) {
  const l = norm(fl.label);
  if (l === "empresa") data[fl.id] = "TecnoSeguridad S.A.S";
  if (l === "tema") data[fl.id] = "Trabajo seguro en alturas";
  if (l.startsWith("enfoque")) data[fl.id] = "Seguridad en el trabajo";
  if (l === "lugar") data[fl.id] = "Auditorio principal";
  if (l === "fecha") data[fl.id] = "2026-11-14";
  if (l === "hora inicio") data[fl.id] = "08:00";
  if (l === "hora fin") data[fl.id] = "14:30";
  if (l.startsWith("objetivo")) data[fl.id] = fl.defaultValue ?? "";
  if (l === "temas a divulgacion") data[fl.id] = "Uso correcto del arnés y punto de anclaje.\n**Párrafo en negrita de prueba.**";
  if (l === "fecha divulgacion") data[fl.id] = "2026-11-14";
  if (l === "dirigido a") data[fl.id] = "Personal operativo y contratistas";
  if (l === "hora de inicio divulgacion") data[fl.id] = "09:15";
  if (l === "hora de finalizacion divulgacion") data[fl.id] = "13:45";
  if (l === "responsable") data[fl.id] = "Juan Pérez Gómez";
  if (fl.type === "participants") {
    data[fl.id] = JSON.stringify([
      { "Nombre y Apellido": "Ana María Rodríguez", "Cédula": "1020304050", "Cargo": "Coordinadora SST", "Firma": "" },
      { "Nombre y Apellido": "Carlos Pérez Gómez", "Cédula": "80907060", "Cargo": "Operario", "Firma": "" },
    ]);
  }
}

// Firma de prueba (PNG 1x1 data URI)
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const firmaField = template.fields.find((f) => f.type === "signature");
if (firmaField) data[firmaField.id] = png;

const submission = { id: "test", templateId: template.id, templateName: template.name, data, createdAt: Date.now(), status: "local" };
const html = buildInfografiaModularHtml(template, submission);

const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getFormStyles()}</style></head><body><div id="rs-root">${html}</div></body></html>`;
fs.writeFileSync("/tmp/socializacion-e2e.html", full);
console.log("HTML escrito:", full.length, "chars");

// Diagnóstico: campos clave presentes en el HTML
for (const key of ["TEMAS A DE DIVULGACIÓN", "DIRIGIDO A:", "RESPONSABLE:", "FIRMA:", "Hora de Inicio:", "Hora de Finalización:", "08:00 a.m.", "02:30 p.m.", "09:15 a.m.", "01:45 p.m."]) {
  console.log(key, "→", html.includes(key) ? "OK" : "FALTA");
}
// El texto SOCIALIZACIÓN DE INFOGRAFÍA ya NO debe estar en el cuerpo
// (el encabezado del PDF lo reemplaza por el del DOCX original).
console.log("h1 SOCIALIZACIÓN DE INFOGRAFÍA en cuerpo →", html.includes("SOCIALIZACIÓN DE INFOGRAFÍA") ? "AÚN PRESENTE (mal)" : "eliminado (OK)");
console.log("h1 FORMATO en cuerpo →", html.includes("FORMATO DE SOCIALIZACIÓN") ? "presente (debe ir solo en el header)" : "no está (OK)");
