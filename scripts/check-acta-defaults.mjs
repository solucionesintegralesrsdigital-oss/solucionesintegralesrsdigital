// Prueba de los requisitos de actas GS-FR-06:
//   - columna "Asistió" con lista desplegable SI/NO
//   - responsables por defecto desde el formato original
//   - Próxima Reunión month-year; helpers de mes actual/siguiente
//   - normalizeActaFields actualiza plantillas ya guardadas
import { parseTemplateFields, normalizeActaFields, getCurrentMonthValue, getNextMonthValue } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL.docx");
const file = new File([buffer], "Acta CCL.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const result = await parseTemplateFields(file);
const fields = result.fields;

console.log("=== 1. Participants: Asistió como lista SI/NO ===");
const part = fields.find((f) => f.type === "participants");
console.log("columns:", part?.columns);
console.log("participantColumnSelects:", JSON.stringify(part?.participantColumnSelects));

console.log("\n=== 2. Tabla de actividades: responsables del formato original ===");
const tabla = fields.find((f) => f.type === "activities-table" && f.label === "Tabla de actividades");
for (const r of JSON.parse(tabla?.defaultValue ?? "[]")) {
  console.log(`  ${r.actividad} | resp: ${r.responsable} | mes: ${r.mesEjecucion || "(dinámico)"}`);
}
console.log("\n=== 3. Compromisos próxima reunión: responsables ===");
const comp = fields.find((f) => f.type === "activities-table" && f.label.startsWith("Compromisos"));
for (const r of JSON.parse(comp?.defaultValue ?? "[]")) {
  console.log(`  ${r.actividad} | resp: ${r.responsable} | mes: ${r.mesEjecucion || "(dinámico)"}`);
}

console.log("\n=== 4. Próxima Reunión ===");
const prox = fields.find((f) => {
  const l = f.label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return l === "proxima reunion" && f.type !== "activities-table";
});
console.log("label:", prox?.label, "| type:", prox?.type, "| defaultValue:", prox?.defaultValue ?? "(se prefiere dinámico)");

console.log("\n=== 5. Helpers de mes ===");
console.log("mes actual:", getCurrentMonthValue(), "| mes siguiente:", getNextMonthValue());

console.log("\n=== 6. normalizeActaFields sobre plantilla legacy ===");
const legacy = [
  { id: "p1", label: "Integrantes", type: "participants", required: false, columns: ["Nombres y Apellidos", "Cargo", "Asistió", "Firma"] },
  { id: "a1", label: "Compromisos próxima reunión", type: "activities-table", required: false, defaultValue: JSON.stringify([
    { actividad: "Próxima reunión del CCL", responsable: "", mesEjecucion: "", estado: "Abierta" },
    { actividad: "Seguimiento a la vigencia de los integrantes del CCL", responsable: "", mesEjecucion: "", estado: "Abierta" },
  ]) },
];
const upgraded = normalizeActaFields(legacy);
console.log("selects:", JSON.stringify(upgraded[0].participantColumnSelects));
for (const r of JSON.parse(upgraded[1].defaultValue)) {
  console.log(`  ${r.actividad} | resp: ${r.responsable}`);
}
const noActa = normalizeActaFields([{ id: "x", label: "Nombre", type: "text", required: false }]);
console.log("no-acta intacta:", noActa.length === 1 && noActa[0].participantColumnSelects === undefined);
