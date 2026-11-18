// Prueba end-to-end del Formato de asistencia a formación: parsea el DOCX
// real, arma un envío de prueba y genera el HTML con el CSS real para
// verificar la zona de datos generales reorganizada y las firmas 1cm x 1cm.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import { buildAsistenciaModularHtml, getFormStyles } from "../src/lib/docx-fill-pdf.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx");
const file = new File([buffer], "FORMATO DE ASISTENCIA GENERAL.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);

console.log("--- Campos del formulario (orden):");
for (const f of template.fields) console.log(`  [${f.type}] ${f.label}`);

const firmaPng = fs.readFileSync("/home/z/my-project/scripts/firma-test.txt", "utf8");

const data = {};
for (const fl of template.fields) {
  const l = (fl.label || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (l.startsWith("tipo de actividad")) data[fl.id] = "Capacitación interna";
  if (l.startsWith("tema a tratar")) data[fl.id] = "Trabajo seguro en alturas";
  if (l.startsWith("tematica")) data[fl.id] = "Seguridad y salud en el trabajo";
  if (l.startsWith("dirigido a")) data[fl.id] = "Personal operativo";
  if (l.startsWith("lugar")) data[fl.id] = "Auditorio principal";
  if (l.startsWith("responsable de actividad")) data[fl.id] = "Camilo Rodriguez Ayubi";
  if (l === "fecha") data[fl.id] = "2026-11-18";
  if (l.startsWith("hora inicio")) data[fl.id] = "08:00";
  if (l.startsWith("hora fin")) data[fl.id] = "10:30";
  if (fl.type === "signature") data[fl.id] = firmaPng;
  if (fl.type === "participants") {
    data[fl.id] = JSON.stringify([
      { "Nombre y Apellido": "Ana María Rodríguez", "Cédula": "1020304050", "Cargo": "Coordinadora SST", "Firma": firmaPng },
      { "Nombre y Apellido": "Carlos Pérez Gómez", "Cédula": "80907060", "Cargo": "Operario", "Firma": "" },
    ]);
  }
}

const submission = { id: "test", templateId: template.id, templateName: template.name, data, createdAt: Date.now(), status: "local" };
const html = buildAsistenciaModularHtml(template, submission);

const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${getFormStyles()}</style></head><body><div id="rs-root">${html}</div></body></html>`;
fs.writeFileSync("/tmp/asistencia-e2e.html", full);
console.log("HTML escrito:", full.length, "chars");

// ---- Diagnóstico de orden y agrupación ----
const order = ["TEMA A TRATAR", "TEMATICA", "DIRIGIDO A:", "LUGAR", "RESPONSABLE DE ACTIVIDAD", "Fecha", "FIRMA"];
const pos = order.map((k) => html.indexOf(k));
console.log("--- Posiciones en el HTML:", order.map((k, i) => `${k}=${pos[i]}`).join(", "));
console.log("Orden ascendente:", pos.every((p, i) => p >= 0 && (i === 0 || p > pos[i - 1])) ? "OK" : "FALLO");

// TEMATICA y DIRIGIDO A: en la MISMA fila (<tr> que los contiene ambos)
const sameRow = (a, b) => {
  const re = new RegExp(`<tr>[\\s\\S]*?${a}[\\s\\S]*?${b}[\\s\\S]*?</tr>`);
  return re.test(html);
};
console.log("TEMATICA + DIRIGIDO A: misma fila:", sameRow("TEMATICA", "DIRIGIDO A:") ? "OK" : "FALLO");
console.log("LUGAR + RESPONSABLE misma fila:", sameRow("LUGAR", "RESPONSABLE DE ACTIVIDAD") ? "OK" : "FALLO");
console.log("Fecha + Hora inicio + Hora fin + FIRMA misma fila:", sameRow(">Fecha<", ">FIRMA<") ? "OK" : "FALLO");

// TEMA A TRATAR: etiqueta a la IZQUIERDA y valor a la DERECHA en la misma fila
// rowOf: devuelve la fila <tr> que CONTIENE el marcador (sin cruzar </tr>).
const rowOf = (marker) => {
  const re = new RegExp(`<tr>(?:(?!<\\/tr>)[\\s\\S])*?${marker}(?:(?!<\\/tr>)[\\s\\S])*?<\\/tr>`);
  return (html.match(re) || [""])[0];
};
const temaRow = rowOf("TEMA A TRATAR");
console.log("TEMA A TRATAR (etiqueta) + valor misma fila:", temaRow.includes("Trabajo seguro en alturas") ? "OK" : "FALLO");
console.log("TEMA: etiqueta a la izquierda del valor:", temaRow.indexOf("TEMA A TRATAR") < temaRow.indexOf("Trabajo seguro en alturas") ? "OK" : "FALLO");
// Fila TEMATICA: 4 celdas [label][valor][label][valor]
const temaRow2 = rowOf("TEMATICA");
const tds = (temaRow2.match(/<td/g) || []).length;
const okEstructura = tds === 4 && temaRow2.indexOf("TEMATICA") < temaRow2.indexOf("Seguridad y salud") && temaRow2.indexOf("DIRIGIDO A:") > temaRow2.indexOf("Seguridad y salud") && temaRow2.indexOf("Personal operativo") > temaRow2.indexOf("DIRIGIDO A:");
console.log("TEMATICA fila 4 celdas [label|valor|label|valor]:", okEstructura ? "OK" : "FALLO");

// ---- Firmas 1,40cm x 4,50cm ----
const sigCount = (html.match(/class="rs-asist-sig"/g) || []).length;
console.log("Imágenes con clase rs-asist-sig (esperado 2: responsable + asistente):", sigCount, sigCount === 2 ? "OK" : "FALLO");
console.log("Sin renderSignatureCell en este formato:", !html.includes("max-height: 50px") ? "OK" : "FALLO");
console.log("Hora 12h (10:30 a.m.):", html.includes("10:30 a.m.") ? "OK" : "FALLO");
