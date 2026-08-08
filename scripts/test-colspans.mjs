import { JSDOM } from "jsdom";
import mammoth from "mammoth";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

const dom = new JSDOM(`<!DOCTYPE html><html><body>${html}</body></html>`);
const document = dom.window.document;
const root = document.body;

function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

const columns = ["N°", "NOMBRE Y APELLIDO", "CEDULA", "CARGO", "FIRMA"];

// Buscar la fila de encabezado
const tables = Array.from(root.querySelectorAll("table"));
let foundTable = null, foundHeaderRow = null, foundHeaderRowIndex = -1;
for (const table of tables) {
  const allRows = Array.from(table.querySelectorAll("tr"));
  for (let i = 0; i < allRows.length; i++) {
    const row = allRows[i];
    const cells = Array.from(row.querySelectorAll("td, th"));
    if (cells.length === 0) continue;
    const cellTexts = cells.map((c) => normalizeText(c.textContent || ""));
    let matchCount = 0;
    for (const col of columns) {
      const normCol = normalizeText(col);
      if (cellTexts.some((t) => t.includes(normCol) || normCol.includes(t))) {
        matchCount++;
      }
    }
    if (matchCount >= Math.ceil(columns.length / 2) && cells.length >= columns.length) {
      foundTable = table;
      foundHeaderRow = row;
      foundHeaderRowIndex = i;
      break;
    }
  }
  if (foundTable) break;
}

console.log(`Encabezado encontrado en fila índice: ${foundHeaderRowIndex}`);
const headerCells = Array.from(foundHeaderRow.querySelectorAll("td, th"));
console.log(`Celdas del encabezado: ${headerCells.length}`);
const colspans = headerCells.map((cell) => {
  const cs = cell.getAttribute("colspan");
  const n = cs ? parseInt(cs, 10) : 1;
  return Number.isFinite(n) && n > 0 ? n : 1;
});
console.log(`Colspans: ${JSON.stringify(colspans)}`);
console.log(`Total columnas visuales: ${colspans.reduce((a, b) => a + b, 0)}`);

// Construir una fila nueva con colspans
function mapColumnsToHeaderIndices(headerCells, columns) {
  const map = {};
  headerCells.forEach((cell, idx) => {
    const normHeader = normalizeText(cell.textContent || "");
    for (const col of columns) {
      const normCol = normalizeText(col);
      if (!(col in map) && (normHeader.includes(normCol) || normCol.includes(normHeader))) {
        map[col] = idx;
      }
    }
  });
  return map;
}

function findMatchingKey(row, col) {
  const normCol = normalizeText(col);
  if (!normCol) return null;
  for (const key of Object.keys(row)) {
    if (normalizeText(key) === normCol) return key;
  }
  for (const key of Object.keys(row)) {
    const nk = normalizeText(key);
    if (nk.includes(normCol) || normCol.includes(nk)) return key;
  }
  return null;
}

const colMap = mapColumnsToHeaderIndices(headerCells, columns);
console.log(`\ncolMap: ${JSON.stringify(colMap)}`);

const rowData = {
  "N°": "",
  "NOMBRE Y APELLIDO": "JUAN ALVAREZ",
  "CEDULA": "32104526",
  "CARGO": "MENSAJERO",
  "FIRMA": "JUAN ALVAREZ"
};

// Construir fila CON colspans
const tr = document.createElement("tr");
const maxIdx = Math.max(...Object.values(colMap), columns.length - 1);
for (let i = 0; i <= maxIdx; i++) {
  const td = document.createElement("td");
  if (colspans[i] && colspans[i] > 1) {
    td.colSpan = colspans[i];
  }
  const colEntry = Object.entries(colMap).find(([, idx]) => idx === i);
  const colName = colEntry ? colEntry[0] : null;
  if (colName) {
    const key = findMatchingKey(rowData, colName);
    const value = key ? rowData[key] : "";
    if (/n°|n\b|num/i.test(colName)) {
      td.textContent = String(1);
    } else {
      td.textContent = value || "";
    }
  } else if (i === 0) {
    td.textContent = String(1);
  } else {
    td.innerHTML = "&nbsp;";
  }
  tr.appendChild(td);
}

console.log(`\n=== Fila nueva CON colspans ===`);
const newCells = Array.from(tr.querySelectorAll("td"));
console.log(`Celdas: ${newCells.length}`);
newCells.forEach((c, i) => {
  const cs = c.getAttribute("colspan") || "1";
  console.log(`  [${i}] colspan=${cs} text="${c.textContent}"`);
});

// Verificar que la fila se alinea con el encabezado
console.log(`\n=== Alineación con encabezado ===`);
let visualCol = 0;
newCells.forEach((c, i) => {
  const cs = parseInt(c.getAttribute("colspan") || "1", 10);
  const headerText = headerCells[i].textContent.trim();
  console.log(`  Celda ${i} (cols visuales ${visualCol}-${visualCol + cs - 1}): "${c.textContent}" → bajo encabezado "${headerText}"`);
  visualCol += cs;
});
