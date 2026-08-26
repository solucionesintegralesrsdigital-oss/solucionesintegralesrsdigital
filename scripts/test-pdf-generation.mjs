// Prueba end-to-end: simula la generación del PDF del Acta CCL.
// Carga el DOCX, genera el HTML con mammoth, e inyecta valores de prueba
// usando las mismas funciones que docx-fill-pdf.ts.
import mammoth from "mammoth";
import fs from "node:fs";
import { JSDOM } from "jsdom";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

// Crear DOM
const dom = new JSDOM(`<div id="rs-root">${html}</div>`);
const doc = dom.window.document;
const root = doc.getElementById("rs-root");

// Función normalizeText (igual que en docx-fill-pdf.ts)
function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

// Simular valores del formulario
const testValues = {
  "N° acta": "08",
  "Tipo de Reunión": "Ordinaria",
  "Fecha": "2026-08-25",
  "Hora inicio": "09:00",
  "Hora fin": "11:00",
  "Lugar": "Sala de juntas",
  "OBJETIVO DE LA REUNIÓN": "Verificar asistencia\nLectura del acta\nCapacitar al comité",
  "Desarrollo de la reunión": "Se inició la reunión...\nSe leyó el acta anterior...",
  "Capacitación al Comité de Convivencia Laboral – CCL": "Durante la reunión se desarrolló el tema...",
  "Seguimiento y gestión del CCL": "Posteriormente, el comité realiza la verificación...",
  "Proposiciones y varios": "Ninguna proposición",
  "Próxima Reunión": "2026-09",
};

// Probar cada campo
console.log("=== PRUEBA DE INYECCIÓN DE CAMPOS ===\n");
for (const [label, value] of Object.entries(testValues)) {
  const normLabel = normalizeText(label).replace(/[:;\s]+$/, "").trim();

  // Buscar en celdas de tabla
  const allCells = Array.from(root.querySelectorAll("td, th"));
  let found = false;
  for (const cell of allCells) {
    if (cell.querySelector(".rs-filled-value")) continue;
    const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!cellText) continue;
    const isExact = cellText === normLabel;
    const startsWith = normLabel.length >= 5 && cellText.startsWith(normLabel);
    if (isExact || startsWith) {
      console.log(`✓ "${label}" → Encontrado en <td>: "${cell.textContent.trim().slice(0, 60)}"`);
      found = true;
      break;
    }
  }

  if (!found) {
    // Buscar en <li>, <p>, <strong>
    const allElements = Array.from(root.querySelectorAll("li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
    for (const el of allElements) {
      if (el.querySelector(".rs-filled-value")) continue;
      const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!elText) continue;
      const isExact = elText === normLabel;
      const startsWith = normLabel.length >= 5 && elText.startsWith(normLabel);
      if (isExact || startsWith) {
        console.log(`✓ "${label}" → Encontrado en <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 60)}"`);
        found = true;
        break;
      }
    }
  }

  if (!found) {
    console.log(`✗ "${label}" → NO ENCONTRADO (normLabel: "${normLabel}")`);
    // Mostrar qué elementos contienen la primera palabra del label
    const firstWord = normLabel.split(/\s+/)[0] || "";
    if (firstWord.length >= 4) {
      const matches = Array.from(root.querySelectorAll("td, th, p, li, strong"))
        .filter(el => {
          const t = normalizeText(el.textContent || "");
          return t.includes(firstWord) && t.length < 80;
        })
        .slice(0, 3);
      if (matches.length > 0) {
        matches.forEach(el => {
          console.log(`    ~ <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 70)}"`);
        });
      }
    }
  }
}

// También verificar si las tablas de actividades y temas se detectan
console.log("\n=== DETECCIÓN DE TABLAS ===\n");
const tables = Array.from(root.querySelectorAll("table"));
tables.forEach((table, i) => {
  const headerCells = Array.from(table.querySelectorAll("thead td, thead th, tr:first-child td, tr:first-child th"));
  if (headerCells.length === 0) return;
  const headerText = headerCells.map(c => normalizeText(c.textContent || "")).join(" ");
  console.log(`Tabla ${i + 1}: ${headerText.slice(0, 80)}`);
  if (headerText.includes("actividad") && (headerText.includes("responsable") || headerText.includes("estado"))) {
    console.log("  → Tabla de ACTIVIDADES detectada");
  }
  if (headerText.includes("tema") && headerText.includes("aspecto")) {
    console.log("  → Tabla de TEMAS detectada");
  }
});
