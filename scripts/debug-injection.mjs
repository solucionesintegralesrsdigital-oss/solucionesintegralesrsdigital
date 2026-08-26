// Simula la inyección de campos en el HTML del DOCX para debug.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

// Guardar HTML para inspección
fs.writeFileSync("/home/z/my-project/scripts/acta-html.html", html);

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

// Parsear el HTML con DOMParser simulado (usamos jsdom)
const { JSDOM } = await import("jsdom");
const dom = new JSDOM(`<div id="rs-root">${html}</div>`);
const doc = dom.window.document;
const root = doc.getElementById("rs-root");

// Probar cada campo que debería inyectarse
const fields = [
  { label: "N° acta", type: "text", value: "08" },
  { label: "Tipo de Reunión", type: "select", value: "Ordinaria" },
  { label: "Fecha", type: "date", value: "2026-08-25" },
  { label: "Hora inicio", type: "time", value: "09:00" },
  { label: "Hora fin", type: "time", value: "11:00" },
  { label: "Lugar", type: "textarea", value: "Sala de juntas" },
  { label: "OBJETIVO DE LA REUNIÓN", type: "notepad", value: "Objetivo de prueba" },
  { label: "Desarrollo de la reunión", type: "notepad", value: "Desarrollo de prueba" },
  { label: "Capacitación al Comité de Convivencia Laboral – CCL", type: "notepad", value: "Capacitación de prueba" },
  { label: "Seguimiento y gestión del CCL", type: "notepad", value: "Seguimiento de prueba" },
  { label: "Proposiciones y varios", type: "textarea", value: "Proposiciones de prueba" },
  { label: "Próxima Reunión", type: "month-year", value: "2026-09" },
];

console.log("=== Búsqueda de labels en el HTML ===\n");

for (const field of fields) {
  const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
  console.log(`\n--- Campo: "${field.label}" (type: ${field.type}) ---`);
  console.log(`  normLabel: "${normLabel}"`);

  // 1. Buscar en celdas <td>/<th>
  const cells = Array.from(root.querySelectorAll("td, th"));
  let foundInCell = false;
  for (const cell of cells) {
    const cellText = normalizeText(cell.textContent || "");
    if (!cellText) continue;
    if (cellText === normLabel || (cellText.includes(normLabel) && cellText.length <= normLabel.length + 20)) {
      console.log(`  ✓ Encontrado en <td>: "${cell.textContent.trim().slice(0, 60)}"`);
      foundInCell = true;
      break;
    }
  }
  if (foundInCell) continue;

  // 2. Buscar en otros elementos
  const allElements = Array.from(root.querySelectorAll("p, li, strong, b, h1, h2, h3, h4, h5, h6, div, span"));
  for (const el of allElements) {
    const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!elText) continue;
    if (elText === normLabel || (elText.includes(normLabel) && elText.length <= normLabel.length + 5)) {
      console.log(`  ✓ Encontrado en <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 60)}"`);
      foundInCell = true;
      break;
    }
  }
  if (foundInCell) continue;

  // 3. Búsqueda fuzzy
  const labelWords = normLabel.split(/\s+/).filter(w => w.length > 3);
  for (const el of allElements) {
    const elText = normalizeText(el.textContent || "");
    if (!elText || elText.length > 200) continue;
    const matchingWords = labelWords.filter(w => elText.includes(w));
    if (matchingWords.length >= Math.min(2, labelWords.length)) {
      console.log(`  ~ Encontrado (fuzzy) en <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 60)}" (${matchingWords.length} palabras)`);
      foundInCell = true;
      break;
    }
  }

  if (!foundInCell) {
    console.log(`  ✗ NO ENCONTRADO`);
    // Mostrar elementos que contienen al menos una palabra del label
    const firstWord = labelWords[0] || "";
    if (firstWord) {
      const matches = allElements.filter(el => {
        const t = normalizeText(el.textContent || "");
        return t.includes(firstWord) && t.length < 100;
      });
      if (matches.length > 0) {
        console.log(`  Elementos que contienen "${firstWord}":`);
        matches.slice(0, 5).forEach(el => {
          console.log(`    <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 80)}"`);
        });
      }
    }
  }
}

// También verificar la tabla de verificación de asistencia
console.log("\n\n=== Tabla de verificación de asistencia ===\n");
const verifCells = Array.from(root.querySelectorAll("td, th")).filter(c => {
  const t = normalizeText(c.textContent || "");
  return t.includes("verificacion de asistencia") || t.includes("asistencia integrantes") || t.includes("integrantes del comite");
});
if (verifCells.length > 0) {
  console.log(`✓ Sección de verificación encontrada (${verifCells.length} celdas)`);
  for (const cell of verifCells) {
    console.log(`  Celda: "${cell.textContent.trim().slice(0, 80)}"`);
  }
} else {
  console.log("✗ NO se encontró la sección de verificación");
}
