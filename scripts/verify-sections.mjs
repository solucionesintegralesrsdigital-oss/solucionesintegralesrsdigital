// Extrae el texto del DOCX y lista las secciones en orden.
// Luego simula la inyección y verifica duplicidad desde "DESARROLLO".
import mammoth from "mammoth";
import fs from "node:fs";
import { JSDOM } from "jsdom";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);

// 1. Extraer texto plano para enumerar secciones
const textResult = await mammoth.extractRawText({ buffer });
const text = textResult.value;
const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim());

console.log("=== SECCIONES DEL DOCX EN ORDEN ===\n");
let sectionNum = 0;
lines.forEach((line, i) => {
  if (!line) return;
  // Detectar títulos de sección (líneas en MAYÚSCULAS o que parecen cabeceras)
  const isUpper = line === line.toUpperCase() && line.length > 5;
  const isHeader = /^(VERIFICACION|OBJETIVO|DESARROLLO|EVIDENCIAS|PROPOSICIONES|COMPROMISOS|PARTICIPANTES|RESPONSABLE|FIRMA|FECHA|HORA|LUGAR|TIPO|N°|CALIFICACION|SOLUCIONES|COMITÉ|COPASST|CCL)/i.test(line);
  if (isUpper || isHeader) {
    sectionNum++;
    console.log(`${String(sectionNum).padStart(2, "0")}. [línea ${i+1}] ${line.slice(0, 80)}`);
  }
});

// 2. Extraer HTML y simular inyección
console.log("\n=== SIMULACIÓN DE INYECCIÓN ===\n");
const htmlResult = await mammoth.convertToHtml({ buffer });
const html = htmlResult.value;
const dom = new JSDOM(`<div id="rs-root">${html}</div>`);
const doc = dom.window.document;
const root = doc.getElementById("rs-root");

function normalizeText(s) {
  return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "").replace(/[_\s]+/g, " ").trim();
}

// Simular inyección de Desarrollo de la reunión
const notepadValue = "Desarrollo línea 1\nDesarrollo línea 2\nDesarrollo línea 3";
const normLabel = normalizeText("Desarrollo de la reunión").replace(/[:;\s]+$/, "").trim();

console.log(`Buscando label: "${normLabel}"`);
console.log(`Valor a inyectar: "${notepadValue}"\n`);

// Buscar en celdas de tabla
const allCells = Array.from(root.querySelectorAll("td, th"));
let found = false;
for (const cell of allCells) {
  if (cell.querySelector(".rs-filled-value")) continue;
  const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
  if (!cellText) continue;
  const isExact = cellText === normLabel;
  const startsWith = normLabel.length >= 5 && cellText.startsWith(normLabel);
  if (!isExact && !startsWith) continue;
  
  console.log(`✓ Encontrado en <td>: "${cell.textContent.trim().slice(0, 80)}"`);
  console.log(`  Texto de la celda (normalizado): "${cellText}"`);
  console.log(`  ¿Coincidencia exacta? ${isExact}`);
  console.log(`  ¿Empieza con el label? ${startsWith}`);
  
  // Ver qué hay en las filas siguientes
  const tr = cell.closest("tr");
  if (tr) {
    const table = tr.closest("table");
    if (table) {
      const allTableRows = Array.from(table.querySelectorAll("tr"));
      const trIdx = allTableRows.indexOf(tr);
      console.log(`  Fila actual (idx ${trIdx}): ${tr.textContent.trim().slice(0, 60)}`);
      // Mostrar las 5 filas siguientes
      for (let r = trIdx + 1; r < Math.min(trIdx + 6, allTableRows.length); r++) {
        const nextText = allTableRows[r].textContent.trim().replace(/\s+/g, " ");
        console.log(`  Fila ${r}: ${nextText.slice(0, 80)}`);
      }
    }
  }
  found = true;
  break;
}

if (!found) {
  console.log("✗ No encontrado en celdas de tabla");
  // Buscar en <li>, <p>, <strong>
  const allElements = Array.from(root.querySelectorAll("li, p, strong, b"));
  for (const el of allElements) {
    if (el.querySelector(".rs-filled-value")) continue;
    const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!elText) continue;
    const isExact = elText === normLabel;
    const startsWith = normLabel.length >= 5 && elText.startsWith(normLabel);
    if (!isExact && !startsWith) continue;
    console.log(`✓ Encontrado en <${el.tagName.toLowerCase()}>: "${el.textContent.trim().slice(0, 80)}"`);
    found = true;
    break;
  }
}

if (!found) {
  console.log("✗ No encontrado en ningún elemento");
}

// 3. Verificar cuántas veces aparece "Desarrollo de la reunión" en el HTML
const lowerHtml = html.toLowerCase();
let count = 0;
let pos = 0;
while ((pos = lowerHtml.indexOf("desarrollo de la reunion", pos)) !== -1) {
  const ctx = html.slice(Math.max(0, pos - 40), pos + 60).replace(/<[^>]*>/g, " ").trim();
  console.log(`\n  Ocurrencia ${count + 1} en pos ${pos}: ${ctx.slice(0, 80)}`);
  count++;
  pos++;
}
console.log(`\nTotal ocurrencias de "desarrollo de la reunión" en HTML: ${count}`);
