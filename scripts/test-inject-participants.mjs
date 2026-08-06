// Test del algoritmo de injectParticipants en Node.js
// Simula el comportamiento usando jsdom
import { JSDOM } from "jsdom";
import mammoth from "mammoth";
import fs from "fs";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

const dom = new JSDOM(`<!DOCTYPE html><html><body>${html}</body></html>`);
const document = dom.window.document;
const root = document.body;

// Función normalizeText igual que en el código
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

// Buscar la fila de encabezado de participantes en cualquier fila de cualquier tabla
const tables = Array.from(root.querySelectorAll("table"));
let foundTable = null;
let foundHeaderRow = null;
let foundHeaderRowIndex = -1;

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
    if (
      matchCount >= Math.ceil(columns.length / 2) &&
      cells.length >= columns.length
    ) {
      foundTable = table;
      foundHeaderRow = row;
      foundHeaderRowIndex = i;
      break;
    }
  }
  if (foundTable) break;
}

console.log(`Tabla encontrada: ${foundTable ? "SÍ" : "NO"}`);
console.log(`Fila de encabezado en índice: ${foundHeaderRowIndex}`);
console.log(`Total de filas en la tabla: ${foundTable ? foundTable.querySelectorAll("tr").length : 0}`);
console.log(`Encabezado: ${foundHeaderRow ? Array.from(foundHeaderRow.querySelectorAll("td, th")).map(c => c.textContent.trim()) : "N/A"}`);

// Simular el caso (b): crear nueva tabla y eliminar filas pre-cargadas
if (foundTable && foundHeaderRow && foundHeaderRowIndex > 0) {
  const allRows = Array.from(foundTable.querySelectorAll("tr"));
  const newTable = document.createElement("table");
  
  const newTbody = document.createElement("tbody");
  const newThead = document.createElement("thead");
  newThead.appendChild(foundHeaderRow);
  newTable.appendChild(newThead);
  newTable.appendChild(newTbody);

  const headerCellCount = foundHeaderRow.querySelectorAll("td, th").length;
  const rowsToRemove = [];
  for (let i = foundHeaderRowIndex + 1; i < allRows.length; i++) {
    const row = allRows[i];
    const cells = row.querySelectorAll("td, th");
    if (cells.length === headerCellCount) {
      rowsToRemove.push(row);
    } else {
      break;
    }
  }

  console.log(`\nFilas pre-cargadas a eliminar: ${rowsToRemove.length}`);
  for (const row of rowsToRemove) {
    row.parentElement?.removeChild(row);
  }

  // Insertar nueva tabla después de la original
  const parent = foundTable.parentElement;
  if (parent) {
    const nextSibling = foundTable.nextElementSibling;
    if (nextSibling) {
      parent.insertBefore(newTable, nextSibling);
    } else {
      parent.appendChild(newTable);
    }
  }

  // Verificar estructura final
  console.log(`\n=== DESPUÉS DE LA TRANSFORMACIÓN ===`);
  console.log(`Tabla original - filas restantes: ${foundTable.querySelectorAll("tr").length}`);
  console.log(`  Últimas 3 filas:`);
  const remainingRows = Array.from(foundTable.querySelectorAll("tr"));
  for (let i = Math.max(0, remainingRows.length - 3); i < remainingRows.length; i++) {
    const cells = Array.from(remainingRows[i].querySelectorAll("td, th"));
    console.log(`    Fila ${i + 1}: ${cells.map(c => c.textContent.trim().substring(0, 30))}`);
  }
  
  console.log(`\nNueva tabla de participantes - filas: ${newTable.querySelectorAll("tr").length}`);
  console.log(`  Encabezado: ${Array.from(newTable.querySelector("thead").querySelectorAll("td, th")).map(c => c.textContent.trim())}`);
  
  // Simular inserción de 2 participantes
  const testRows = [
    { "NOMBRE Y APELLIDO": "JUAN ALVAREZ", "CEDULA": "3210012", "CARGO": "MENSAJERO", "FIRMA": "JUAN ALVAREZ" },
    { "NOMBRE Y APELLIDO": "ENRIQUE SEGOVIANO", "CEDULA": "32455489", "CARGO": "AUXILIAR DE ASEO", "FIRMA": "ENRIQUE SEGOVIANO" }
  ];
  
  for (const rowData of testRows) {
    const tr = document.createElement("tr");
    for (let i = 0; i < columns.length; i++) {
      const td = document.createElement("td");
      if (i === 0) {
        td.textContent = String(testRows.indexOf(rowData) + 1);
      } else {
        const colName = columns[i];
        const key = Object.keys(rowData).find(k => normalizeText(k) === normalizeText(colName));
        td.textContent = key ? rowData[key] : "";
      }
      tr.appendChild(td);
    }
    newTbody.appendChild(tr);
  }
  
  console.log(`\n=== DESPUÉS DE INSERTAR PARTICIPANTES ===`);
  console.log(`Nueva tabla - filas totales: ${newTable.querySelectorAll("tr").length}`);
  console.log(`  Filas en tbody:`);
  const tbodyRows = Array.from(newTbody.querySelectorAll("tr"));
  for (let i = 0; i < tbodyRows.length; i++) {
    const cells = Array.from(tbodyRows[i].querySelectorAll("td"));
    console.log(`    Fila ${i + 1}: ${cells.map(c => c.textContent.trim())}`);
  }
}
