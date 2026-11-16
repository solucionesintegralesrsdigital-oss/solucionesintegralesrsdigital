// Prueba end-to-end del PDF de Firmas de Reunión: parsea el DOCX real,
// arma un envío con valores (datos generales 12h, miembros con firma,
// invitados) y genera el HTML con el CSS real para inspección visual
// (tabla sin bordes, franjas grises, firmas en párrafos 2 por línea).
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import { buildFirmasModularHtml, getFormStyles, extractDocxMetadataFromHeaders } from "../src/lib/docx-fill-pdf.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Firmas de Reunión.docx");
const file = new File([buffer], "Firmas de Reunión.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);

// Metadatos del ENCABEZADO del DOCX original (lo que dibuja el header
// del PDF en todas las páginas).
const dataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${buffer.toString("base64")}`;
const meta = await extractDocxMetadataFromHeaders(dataUrl);
console.log("--- Metadatos del encabezado DOCX:", meta);

console.log("--- Campos del formulario (orden):");
for (const f of template.fields) console.log(`  [${f.type}] ${f.label}`);

// Envío de prueba
const data = {};
for (const fl of template.fields) {
  const l = (fl.label || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (l.startsWith("tipo")) data[fl.id] = "Comité de Convivencia Laboral";
  if (l === "fecha") data[fl.id] = "2026-11-16";
  if (l.startsWith("hora inicio")) data[fl.id] = "14:30";
  if (l.startsWith("hora fin")) data[fl.id] = "16:00";
  if (l.startsWith("n acta") || l.startsWith("n° acta") || l.startsWith("nacta")) data[fl.id] = "021";
  if (l.startsWith("sede")) data[fl.id] = "Sede principal - Sala de reuniones";
  if (fl.type === "participants") {
    const esMiembros = l === "miembros del comite";
    data[fl.id] = esMiembros
      ? JSON.stringify([
          { "Nombres y Apellidos": "Camilo Rodriguez Ayubi", "Cargo": "Presidente del comité", "Firma": fs.readFileSync("/home/z/my-project/scripts/firma-test.txt", "utf8") },
          { "Nombres y Apellidos": "Ana María Rodríguez Peña", "Cargo": "Secretaria del comité", "Firma": "" },
          { "Nombres y Apellidos": "Jorge Iván Restrepo", "Cargo": "Vocal principal", "Firma": "" },
        ])
      : JSON.stringify([
          { "Nombres y Apellidos": "Laura Díaz Méndez", "Cargo": "Invitada externa", "Firma": fs.readFileSync("/home/z/my-project/scripts/firma-test.txt", "utf8") },
        ]);
  }
}

const submission = { id: "test", templateId: template.id, templateName: template.name, data, createdAt: Date.now(), status: "local" };
const html = buildFirmasModularHtml(template, submission);

const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getFormStyles()}</style></head><body><div id="rs-root">${html}</div></body></html>`;
fs.writeFileSync("/tmp/firmas-e2e.html", full);
console.log("HTML escrito:", full.length, "chars");

// Diagnóstico
console.log("--- Diagnóstico:");
const checks = [
  ["Etiqueta Tipo de reunión:", html.includes("Tipo de reunión:")],
  ["Etiqueta N° acta:", html.includes("N° acta:")],
  ["Etiqueta Hora inicio:", html.includes("Hora inicio:")],
  ["Título PARTICIPANTES EN LA REUNIÓN", html.includes("PARTICIPANTES EN LA REUNIÓN")],
  ["Grupo Miembros del Comité", html.includes("Miembros del Comité")],
  ["Grupo Invitados a la reunión", html.includes("Invitados a la reunión")],
  ["Cargo en el comité: (miembros)", html.includes("Cargo en el comité:")],
  ["Cargo: (invitados)", html.includes("Cargo:</b>") || /<p>Cargo: </.test(html)],
  ["Firma imagen incrustada", html.includes('class="rs-firmas-sig"')],
  ["Hora 12h (02:30 p.m.)", html.includes("02:30 p.m.")],
  ["Hora 12h (04:00 p.m.)", html.includes("04:00 p.m.")],
  ["SIN tabla de participantes (rs-participants-table)", !html.includes("rs-participants-table")],
  ["SIN h1 FIRMAS DE REUNIÓN en cuerpo", !html.includes("FIRMAS DE REUNIÓN")],
  ["SIN h2 DATOS GENERALES en cuerpo", !html.includes("DATOS GENERALES")],
];
for (const [k, v] of checks) console.log(`  ${k} →`, v ? "OK" : "FALLO");
// Número de filas de firmantes (4 miembros + 1 invitados = 5)
const rowCount = (html.match(/class="rs-firmas-row"/g) || []).length;
console.log("  Filas de firmantes (esperado 5) →", rowCount, rowCount === 5 ? "OK" : "FALLO");
// Firmantes con datos: Camilo (par 1 izquierda), Ana (par 1 derecha), Jorge (par 2 izquierda)
for (const nombre of ["Camilo Rodriguez Ayubi", "Ana María Rodríguez Peña", "Jorge Iván Restrepo", "Laura Díaz Méndez"]) {
  console.log(`  Firmante ${nombre} →`, html.includes(nombre) ? "OK" : "FALTA");
}
