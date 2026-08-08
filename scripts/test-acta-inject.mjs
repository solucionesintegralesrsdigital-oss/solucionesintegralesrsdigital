// Test exhaustivo: simula el flujo completo de inyección de
// 2 campos participants (Miembros del Comité + Invitados a la reunión)
// en el DOCX Acta de Reunión, para encontrar por qué la primera
// tabla aparece vacía y la segunda no aparece.
import mammoth from "mammoth";
import fs from "node:fs";
import { DOMParser, DOMImplementation } from "@xmldom/xmldom";

const FILE = "/home/z/my-project/upload/Acta de Reunión CCL.docx";
const buffer = fs.readFileSync(FILE);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value || "";

// Parsear HTML del DOCX
const parser = new DOMParser();
const doc = parser.parseFromString(`<div id="root">${html}</div>`, "text/html");
const root = doc.getElementById("root");

// Función normalizeText (copia)
function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

// Función parseParticipants (copia)
function parseParticipants(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  } catch {
    return [];
  }
}

// Función buildParticipantsTable (copia simplificada)
function buildParticipantsTable(field, value) {
  const rows = parseParticipants(value);
  console.log(`  buildParticipantsTable: ${rows.length} filas parseadas`);
  if (rows.length === 0) return null;
  const columns = field.columns ?? [];
  if (columns.length === 0) return null;

  const table = doc.createElement("table");
  table.setAttribute("class", "rs-participants-table");
  table.setAttribute("data-rs-injected", "true");

  const thead = doc.createElement("thead");
  const headerRow = doc.createElement("tr");
  for (const col of columns) {
    const th = doc.createElement("th");
    th.textContent = col;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = doc.createElement("tbody");
  rows.forEach((rowData, idx) => {
    const tr = doc.createElement("tr");
    for (const col of columns) {
      const td = doc.createElement("td");
      // Buscar el valor en rowData por clave coincidente
      const keys = Object.keys(rowData);
      const matchingKey = keys.find((k) => normalizeText(k) === normalizeText(col)) ||
                          keys.find((k) => {
                            const nk = normalizeText(k);
                            const nc = normalizeText(col);
                            return nk.includes(nc) || nc.includes(nk);
                          });
      td.textContent = matchingKey ? rowData[matchingKey] : "";
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

// Función wrapParticipantsTableWithTitle (copia)
function wrapParticipantsTableWithTitle(table, title) {
  table.setAttribute("data-rs-injected", "true");
  if (!title || !title.trim()) return table;
  const wrap = doc.createElement("div");
  wrap.setAttribute("class", "rs-participants-section");
  wrap.setAttribute("data-rs-participants-label", title.trim());
  wrap.setAttribute("data-rs-injected", "true");
  const h = doc.createElement("h3");
  h.textContent = title.trim();
  wrap.appendChild(h);
  wrap.appendChild(table);
  return wrap;
}

// Función tryInsertIntoParticipantsSection (copia)
function tryInsertIntoParticipantsSection(root, wrappedTable) {
  const allCells = Array.from(root.getElementsByTagName("td")).concat(
    Array.from(root.getElementsByTagName("th"))
  );
  let participantesCell = null;
  for (const cell of allCells) {
    const text = normalizeText(cell.textContent || "");
    if (!text) continue;
    if (text.includes("participantes en la reunion") ||
        text.includes("participantes en reunion") ||
        text === "participantes" ||
        /^participantes\b/.test(text)) {
      participantesCell = cell;
      break;
    }
  }
  if (!participantesCell) {
    console.log("  tryInsertIntoParticipantsSection: no se encontró 'participantes'");
    return false;
  }

  const participantesRow = participantesCell.parentNode;
  if (!participantesRow || participantesRow.nodeName.toLowerCase() !== "tr") {
    console.log("  tryInsertIntoParticipantsSection: sin <tr> ancestro");
    return false;
  }
  const participantesTable = participantesRow.parentNode;
  if (!participantesTable) return false;

  const allRows = Array.from(participantesTable.getElementsByTagName("tr"));
  const participantesRowIdx = allRows.indexOf(participantesRow);
  let targetCell = null;
  for (let i = participantesRowIdx + 1; i < allRows.length; i++) {
    const row = allRows[i];
    const cells = Array.from(row.getElementsByTagName("td")).concat(
      Array.from(row.getElementsByTagName("th"))
    );
    if (cells.length === 0) continue;
    let best = null;
    let bestCs = 0;
    for (const c of cells) {
      const cs = parseInt(c.getAttribute("colspan") || "1", 10);
      if (cs >= bestCs) {
        best = c;
        bestCs = cs;
      }
    }
    if (best) {
      targetCell = best;
      break;
    }
  }
  const containerCell = targetCell || participantesCell;

  // Limpiar párrafos
  const paragraphs = Array.from(containerCell.getElementsByTagName("p"));
  let removedPCount = 0;
  for (const p of paragraphs) {
    const text = (p.textContent || "").toLowerCase();
    if (/^\s*(nombre|cargo|firma)\s*:/i.test(p.textContent || "") ||
        /nombre:.*nombre:|cargo.*cargo|firma:.*firma:/i.test(p.textContent || "") ||
        /^\s*(nombre|cargo|firma)\s*:/i.test(text)) {
      p.parentNode.removeChild(p);
      removedPCount++;
    }
  }
  // Eliminar <ul>
  const uls = Array.from(containerCell.getElementsByTagName("ul"));
  for (const ul of uls) {
    const text = normalizeText(ul.textContent || "");
    if (text.includes("miembros del comite") ||
        text.includes("invitados a la reunion") ||
        text.includes("miembros") ||
        text.includes("invitados")) {
      ul.parentNode.removeChild(ul);
    }
  }
  console.log(`  tryInsertIntoParticipantsSection: ${removedPCount} párrafos eliminados, insertando tabla...`);

  containerCell.appendChild(wrappedTable);
  return true;
}

// Función injectParticipants (copia simplificada — solo el flujo del fallback)
function injectParticipants(root, field, value) {
  console.log(`\n=== INJECT PARTICIPANTS: "${field.label}" ===`);
  console.log(`  value length: ${value?.length || 0}`);
  console.log(`  columns: ${field.columns}`);

  const rows = parseParticipants(value);
  console.log(`  rows parseadas: ${rows.length}`);
  if (rows.length === 0) {
    console.log("  SALIENDO: sin rows");
    return;
  }
  const columns = field.columns ?? [];
  if (columns.length === 0) {
    console.log("  SALIENDO: sin columns");
    return;
  }

  // Buscar tabla existente con encabezado coincidente
  const tables = Array.from(root.getElementsByTagName("table"));
  console.log(`  Buscando tabla existente entre ${tables.length} tablas...`);

  let foundTable = null;
  let foundHeaderRow = null;
  let foundHeaderRowIndex = -1;

  for (const table of tables) {
    // Saltar tablas marcadas como inyectadas
    if (table.getAttribute("data-rs-injected") === "true") continue;
    let ancestor = table.parentNode;
    let isInjected = false;
    while (ancestor && ancestor !== root) {
      if (ancestor.getAttribute && ancestor.getAttribute("data-rs-injected") === "true") {
        isInjected = true;
        break;
      }
      ancestor = ancestor.parentNode;
    }
    if (isInjected) continue;

    // Función manual para obtener filas DIRECTAS de la tabla (sin anidadas)
    function getDirectRows(table) {
      const result = [];
      for (let i = 0; i < table.childNodes.length; i++) {
        const child = table.childNodes[i];
        if (child.nodeName && child.nodeName.toLowerCase() === "tr") {
          result.push(child);
        } else if (child.nodeName && (child.nodeName.toLowerCase() === "thead" || child.nodeName.toLowerCase() === "tbody")) {
          for (let j = 0; j < child.childNodes.length; j++) {
            const grandchild = child.childNodes[j];
            if (grandchild.nodeName && grandchild.nodeName.toLowerCase() === "tr") {
              result.push(grandchild);
            }
          }
        }
      }
      return result;
    }
    // Función manual para obtener celdas DIRECTAS de una fila
    function getDirectCells(row) {
      const result = [];
      for (let i = 0; i < row.childNodes.length; i++) {
        const child = row.childNodes[i];
        if (child.nodeName && (child.nodeName.toLowerCase() === "td" || child.nodeName.toLowerCase() === "th")) {
          result.push(child);
        }
      }
      return result;
    }
    const allRows = getDirectRows(table);
    for (let i = 0; i < allRows.length; i++) {
      const row = allRows[i];
      const cells = getDirectCells(row);
      if (cells.length === 0) continue;
      // FIX: filtrar celdas vacías para evitar falsos positivos
      const nonEmptyCells = cells.filter((c) => (c.textContent || "").trim().length > 0);
      const cellTexts = nonEmptyCells.map((c) => normalizeText(c.textContent || ""));
      let matchCount = 0;
      for (const col of columns) {
        const normCol = normalizeText(col);
        if (!normCol) continue;
        if (cellTexts.some((t) => t.length > 0 && (t.includes(normCol) || normCol.includes(t)))) {
          matchCount++;
        }
      }
      if (
        matchCount >= Math.ceil(columns.length / 2) &&
        nonEmptyCells.length >= Math.ceil(columns.length / 2) &&
        cells.length >= columns.length
      ) {
        foundTable = table;
        foundHeaderRow = row;
        foundHeaderRowIndex = i;
        console.log(`  MATCH encontrado: tabla idx=${tables.indexOf(table)}, fila ${i}, matchCount=${matchCount}/${columns.length}, cells=${cells.length}, nonEmpty=${nonEmptyCells.length}`);
        break;
      }
    }
    if (foundTable) break;
  }

  if (foundTable && foundHeaderRow) {
    console.log(`  CASO ENCONTRADO: fila idx=${foundHeaderRowIndex}`);
    console.log("  WARN: esto NO debería pasar para el Acta de Reunión");
    return;
  }

  console.log("  No se encontró tabla existente, vamos al fallback...");
  const newTable = buildParticipantsTable(field, value);
  if (!newTable) {
    console.log("  buildParticipantsTable devolvió null");
    return;
  }
  const wrapped = wrapParticipantsTableWithTitle(newTable, field.label);

  console.log("  Intentando insertar en sección PARTICIPANTES...");
  const inserted = tryInsertIntoParticipantsSection(root, wrapped);
  console.log(`  Resultado de la inserción: ${inserted}`);
}

// Simular 2 campos participants
const field1 = {
  id: "f1",
  label: "Miembros del Comité",
  type: "participants",
  columns: ["N°", "Nombre", "Cargo", "Firma"],
};
const value1 = JSON.stringify([
  { Nombre: "Carlos Mario", Cargo: "Presidente", Firma: "" },
  { Nombre: "Ana García", Cargo: "Secretaria", Firma: "" },
]);

const field2 = {
  id: "f2",
  label: "Invitados a la reunión",
  type: "participants",
  columns: ["N°", "Nombre", "Cargo", "Firma"],
};
const value2 = JSON.stringify([
  { Nombre: "Pedro Pérez", Cargo: "Invitado", Firma: "" },
]);

// Ejecutar
injectParticipants(root, field1, value1);
injectParticipants(root, field2, value2);

// Verificar resultado final
console.log("\n=== VERIFICACIÓN FINAL ===");
const sections = Array.from(root.getElementsByTagName("div")).filter(
  (d) => d.getAttribute("data-rs-participants-label")
);
console.log(`Secciones de participantes: ${sections.length}`);
for (const s of sections) {
  console.log(`\n--- Sección: ${s.getAttribute("data-rs-participants-label")} ---`);
  const tables = Array.from(s.getElementsByTagName("table"));
  console.log(`  Tablas: ${tables.length}`);
  for (const t of tables) {
    const trs = Array.from(t.getElementsByTagName("tr"));
    console.log(`  Tabla con ${trs.length} filas:`);
    for (const tr of trs) {
      const cells = Array.from(tr.getElementsByTagName("td")).concat(
        Array.from(tr.getElementsByTagName("th"))
      );
      console.log(`    [${cells.map((c) => c.textContent).join(" | ")}]`);
    }
  }
}

// Serializar resultado para inspección
const XMLSerializer = (await import("@xmldom/xmldom")).XMLSerializer;
const serializer = new XMLSerializer();
const finalHtml = serializer.serializeToString(root);
fs.writeFileSync("/home/z/my-project/scripts/acta-final.html", finalHtml);
console.log("\nHTML final guardado en scripts/acta-final.html");
