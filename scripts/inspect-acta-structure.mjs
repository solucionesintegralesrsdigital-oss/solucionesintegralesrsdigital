// Inspeccionar el DOCX "Acta de Reunión CCL" estructuradamente.
// El usuario dice que el DOCX tiene 2 tablas de participantes
// (miembros del comité + invitados) pero el PDF solo muestra una.
import mammoth from "mammoth";
import fs from "node:fs";

const FILE = "/home/z/my-project/upload/Acta de Reunión CCL.docx";

const buffer = fs.readFileSync(FILE);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value || "";

// Parser XML sencillo usando @xmldom
import { DOMParser } from "@xmldom/xmldom";
const parser = new DOMParser();
const doc = parser.parseFromString(`<div id="root">${html}</div>`, "text/html");
const root = doc.getElementById("root");

// Listar todas las tablas y sus filas
const tables = Array.from(root.getElementsByTagName("table"));
console.log(`\n=== TOTAL DE TABLAS: ${tables.length} ===\n`);

for (let t = 0; t < tables.length; t++) {
  const table = tables[t];
  const rows = Array.from(table.getElementsByTagName("tr"));
  console.log(`\n--- TABLA ${t + 1}: ${rows.length} filas ---`);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const cells = Array.from(row.getElementsByTagName("td")).concat(
      Array.from(row.getElementsByTagName("th"))
    );
    const cellSummaries = cells.map((c) => {
      const cs = c.getAttribute("colspan");
      const text = (c.textContent || "").trim().slice(0, 80);
      return `[${cs ? `cs=${cs} ` : ""}"${text}"]`;
    });
    console.log(`  Fila ${r + 1} (${cells.length} celdas): ${cellSummaries.join(" ")}`);
  }
}

// Buscar todas las secciones de encabezado con palabras clave
console.log("\n=== BÚSQUEDA DE PALABRAS CLAVE EN TEXTOS ===");
const allText = (root.textContent || "").toLowerCase();
const keywords = ["participantes", "miembros", "invitados", "comité", "comite", "objetivo", "orden del día", "orden del dia", "desarrollo", "compromisos"];
for (const kw of keywords) {
  const matches = (allText.match(new RegExp(kw, "g")) || []).length;
  console.log(`  "${kw}": ${matches} ocurrencia(s)`);
}

// Buscar párrafos con campos tipo "Nombre:", "Cargo:", "Firma:"
console.log("\n=== PÁRRAFOS CON 'Nombre:' / 'Cargo:' / 'Firma:' ===");
const paragraphs = Array.from(root.getElementsByTagName("p"));
let pCount = 0;
for (const p of paragraphs) {
  const text = (p.textContent || "").trim();
  if (/nombre:|cargo|firma:/i.test(text)) {
    console.log(`  Párrafo ${++pCount}: "${text.slice(0, 150)}"`);
  }
}
