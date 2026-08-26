// Prueba exhaustiva: simula la generación del PDF del Acta CCL.
// Verifica: 1) No duplicación de notepads 2) Conservación de títulos
// 3) Tabla de participantes en sección correcta 4) Tablas originales eliminadas
import mammoth from "mammoth";
import fs from "node:fs";
import { JSDOM } from "jsdom";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

const dom = new JSDOM(`<div id="rs-root">${html}</div>`);
const doc = dom.window.document;
const root = doc.getElementById("rs-root");

function normalizeText(s) {
  return (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "").replace(/[_\s]+/g, " ").trim();
}
function isEmptyCell(cell) {
  return (cell.textContent || "").replace(/\s/g, "").length === 0 && !cell.querySelector("img");
}
function formatMonthYear(value) {
  if (!value) return "";
  const m = value.match(/^(\d{4})-(\d{2})$/);
  if (!m) return value;
  const months = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
  return `${months[parseInt(m[2])-1] ?? m[2]} ${m[1]}`;
}

// ===== INYECTAR CAMPOS CON MARCADOR ANTI-DUPLICADOS =====

function injectField(root, field, value) {
  const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
  let displayValue = value;
  if (field.type === "month-year") displayValue = formatMonthYear(value);

  // 1. Buscar en celdas de tabla (principal)
  const allCells = Array.from(root.querySelectorAll("td, th"));
  for (const cell of allCells) {
    if (cell.querySelector(".rs-filled-value")) continue;
    const tableAncestor = cell.closest("table");
    if (tableAncestor) {
      if (tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true") continue;
      const firstRow = tableAncestor.querySelector("tr");
      if (firstRow) {
        const hTexts = Array.from(firstRow.querySelectorAll("td, th")).map(c => normalizeText(c.textContent || "").trim());
        const isAct = hTexts.some(t => t === "actividad") && hTexts.some(t => t === "responsable");
        const isTop = hTexts.some(t => t === "tema") && hTexts.some(t => t.includes("aspecto"));
        const isMain = hTexts.some(t => t.includes("tipo de reunion"));
        if ((isAct || isTop) && !isMain) continue;
      }
    }
    const cellText = normalizeText(cell.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!cellText) continue;
    const isExact = cellText === normLabel;
    const startsWith = normLabel.length >= 5 && cellText.startsWith(normLabel) && field.type !== "notepad";
    if (!isExact && !startsWith) continue;

    // Inyectar en siguiente celda vacía o reemplazar contenido
    const tr = cell.closest("tr");
    let injected = false;
    if (tr) {
      const rowCells = Array.from(tr.querySelectorAll("td, th"));
      const cellIdx = rowCells.indexOf(cell);
      for (let i = cellIdx + 1; i < rowCells.length; i++) {
        if (isEmptyCell(rowCells[i])) {
          while (rowCells[i].firstChild) rowCells[i].removeChild(rowCells[i].firstChild);
          const span = doc.createElement("span");
          span.className = "rs-filled-value";
          span.textContent = displayValue;
          rowCells[i].appendChild(span);
          injected = true;
          break;
        }
      }
    }
    if (!injected) {
      // AÑADIR el valor DESPUÉS del contenido existente (preservar título)
      const br = doc.createElement("br");
      cell.appendChild(br);
      const span = doc.createElement("span");
      span.className = "rs-filled-value";
      span.textContent = displayValue;
      cell.appendChild(span);
      injected = true;
    }
    // Marcar TODOS los demás elementos con el mismo label
    markAllMatching(root, normLabel);
    return true;
  }

  // 2. Buscar en <li>, <p>, <strong>
  const allElements = Array.from(root.querySelectorAll("li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
  for (const el of allElements) {
    if (el.querySelector(".rs-filled-value")) continue;
    const elText = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!elText) continue;
    const isExact = elText === normLabel;
    const startsWith = normLabel.length >= 5 && elText.startsWith(normLabel);
    if (!isExact && !startsWith) continue;
    let targetEl = el;
    if (el.tagName === "STRONG" || el.tagName === "B") {
      const li = el.closest("li, p, td, div");
      if (li) targetEl = li;
    }
    // AÑADIR el valor DESPUÉS del contenido existente (preservar título)
    const br2 = doc.createElement("br");
    targetEl.appendChild(br2);
    const span = doc.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = displayValue;
    targetEl.appendChild(span);
    // Marcar todos los demás
    markAllMatching(root, normLabel);
    return true;
  }
  return false;
}

function replaceActivitiesTable(root, field, rows) {
  const tables = Array.from(root.querySelectorAll("table"));
  const activityTables = [];
  for (const table of tables) {
    if (table.getAttribute("data-rs-activities-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const hCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (hCells.length < 3) continue;
    const hTexts = hCells.map(c => normalizeText(c.textContent || "").trim());
    const hasAct = hTexts.some(t => t === "actividad");
    const hasResp = hTexts.some(t => t === "responsable");
    const hasEstado = hTexts.some(t => t === "estado");
    const hasMes = hTexts.some(t => t.includes("mes de ejecucion"));
    const hasTipo = hTexts.some(t => t.includes("tipo de reunion"));
    if (hasAct && hasResp && (hasEstado || hasMes) && !hasTipo) {
      activityTables.push(table);
    }
  }
  if (activityTables.length === 0) return false;
  const isCompromisos = normalizeText(field.label).includes("compromisos");
  const targetTable = (isCompromisos && activityTables.length >= 2) ? activityTables[1] : activityTables[0];
  if (!targetTable) return false;
  const newTable = doc.createElement("table");
  newTable.setAttribute("data-rs-injected", "true");
  newTable.style.cssText = "border-collapse: collapse; width: 100%;";
  const thead = doc.createElement("thead");
  const hRow = doc.createElement("tr");
  for (const h of ["Actividad","Responsable","Mes de ejecución","Estado"]) {
    const th = doc.createElement("th");
    th.textContent = h;
    th.style.cssText = "border: 1px solid #999; padding: 4px 8px; background: #f0f0f0;";
    hRow.appendChild(th);
  }
  thead.appendChild(hRow);
  newTable.appendChild(thead);
  const tbody = doc.createElement("tbody");
  for (const row of rows) {
    const tr = doc.createElement("tr");
    for (const v of [row.actividad, row.responsable, row.mesEjecucion ? formatMonthYear(row.mesEjecucion) : "", row.estado]) {
      const td = doc.createElement("td");
      td.textContent = v || "";
      td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px;";
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  newTable.appendChild(tbody);
  newTable.setAttribute("data-rs-activities-replaced", "true");
  const parent = targetTable.parentElement;
  if (parent) {
    parent.insertBefore(newTable, targetTable);
    parent.removeChild(targetTable);
    return true;
  }
  return false;
}

function replaceTopicsTable(root, field, topics) {
  const tables = Array.from(root.querySelectorAll("table"));
  for (const table of tables) {
    if (table.getAttribute("data-rs-topics-replaced") === "true") continue;
    if (table.getAttribute("data-rs-injected") === "true") continue;
    const firstRow = table.querySelector("tr");
    if (!firstRow) continue;
    const hCells = Array.from(firstRow.querySelectorAll("td, th"));
    if (hCells.length < 3) continue;
    const hTexts = hCells.map(c => normalizeText(c.textContent || "").trim());
    const hasTema = hTexts.some(t => t === "tema");
    const hasAspecto = hTexts.some(t => t.includes("aspecto"));
    const hasTipo = hTexts.some(t => t.includes("tipo de reunion"));
    if (hasTema && hasAspecto && !hasTipo) {
      const newTable = doc.createElement("table");
      newTable.setAttribute("data-rs-injected", "true");
      newTable.style.cssText = "border-collapse: collapse; width: 100%;";
      const thead = doc.createElement("thead");
      const hRow = doc.createElement("tr");
      for (const h of ["Aspecto para revisar","Revisado","Observaciones"]) {
        const th = doc.createElement("th");
        th.textContent = h;
        th.style.cssText = "border: 1px solid #999; padding: 4px 8px; background: #f0f0f0;";
        hRow.appendChild(th);
      }
      thead.appendChild(hRow);
      newTable.appendChild(thead);
      const tbody = doc.createElement("tbody");
      for (const topic of topics) {
        const tRow = doc.createElement("tr");
        const tCell = doc.createElement("td");
        tCell.colSpan = 3;
        tCell.textContent = "Tema: " + topic.tema;
        tCell.style.cssText = "border: 1px solid #999; padding: 4px 8px; background: #e8e8e8; font-weight: bold;";
        tRow.appendChild(tCell);
        tbody.appendChild(tRow);
        for (const aspect of topic.aspectos) {
          const aRow = doc.createElement("tr");
          for (const v of [aspect.aspecto, aspect.revisado, aspect.observaciones]) {
            const td = doc.createElement("td");
            td.textContent = v || "";
            td.style.cssText = "border: 1px solid #ccc; padding: 4px 8px;";
            aRow.appendChild(td);
          }
          tbody.appendChild(aRow);
        }
      }
      newTable.appendChild(tbody);
      newTable.setAttribute("data-rs-topics-replaced", "true");
      const parent = table.parentElement;
      if (parent) {
        parent.insertBefore(newTable, table);
        parent.removeChild(table);
        return true;
      }
    }
  }
  return false;
}

function markAllMatching(root, normLabel) {
  const allEls = Array.from(root.querySelectorAll("td, th, li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
  for (const el of allEls) {
    if (el.querySelector(".rs-filled-value")) continue;
    const t = normalizeText(el.textContent || "").replace(/[:;\s]+$/, "").trim();
    if (!t) continue;
    if (t === normLabel || (normLabel.length >= 5 && t.startsWith(normLabel))) {
      const marker = doc.createElement("span");
      marker.className = "rs-filled-value";
      marker.style.display = "none";
      marker.textContent = "";
      el.appendChild(marker);
    }
  }
}

// ===== SIMULAR DATOS DEL FORMULARIO =====

const testFields = [
  { label: "N° acta", type: "text", value: "08" },
  { label: "Tipo de Reunión", type: "select", value: "Ordinaria" },
  { label: "Fecha", type: "date", value: "2026-08-25" },
  { label: "Hora inicio", type: "time", value: "09:00" },
  { label: "Hora fin", type: "time", value: "11:00" },
  { label: "Lugar", type: "textarea", value: "Sala de juntas" },
  { label: "OBJETIVO DE LA REUNIÓN", type: "notepad", value: "Objetivo línea 1\nObjetivo línea 2" },
  { label: "Desarrollo de la reunión", type: "notepad", value: "Desarrollo línea 1\nDesarrollo línea 2" },
  { label: "Capacitación al Comité de Convivencia Laboral – CCL", type: "notepad", value: "Capacitación texto" },
  { label: "Seguimiento y gestión del CCL", type: "notepad", value: "Seguimiento texto" },
  { label: "Proposiciones y varios", type: "textarea", value: "Proposiciones texto" },
  { label: "Próxima Reunión", type: "month-year", value: "2026-09" },
];

console.log("=== INYECTANDO CAMPOS ===\n");

// Primero procesar activities-table y topics-table
const tableFields = [
  { label: "Tabla de actividades", type: "activities-table", value: JSON.stringify([
    {actividad:"Próxima reunión del CCL",responsable:"Juan",mesEjecucion:"2026-09",estado:"Abierta"},
    {actividad:"Capacitación al CCL",responsable:"Ana",mesEjecucion:"2026-09",estado:"Abierta"},
  ]) },
  { label: "Compromisos próxima reunión", type: "activities-table", value: JSON.stringify([
    {actividad:"Próxima reunión del CCL",responsable:"María",mesEjecucion:"2026-10",estado:"Abierta"},
  ]) },
  { label: "Temas a tratar", type: "topics-table", value: JSON.stringify([
    {tema:"Clima intralaboral",aspectos:[
      {aspecto:"Evaluación",revisado:"Sí",observaciones:"OK"},
    ]},
  ]) },
];
for (const field of tableFields) {
  if (field.type === "activities-table") {
    const rows = JSON.parse(field.value);
    const ok = replaceActivitiesTable(root, field, rows);
    console.log(`${ok ? "✓" : "✗"} ${field.type} "${field.label}": ${ok ? "REEMPLAZADA" : "NO ENCONTRADA"}`);
  } else if (field.type === "topics-table") {
    const topics = JSON.parse(field.value);
    const ok = replaceTopicsTable(root, field, topics);
    console.log(`${ok ? "✓" : "✗"} ${field.type} "${field.label}": ${ok ? "REEMPLAZADA" : "NO ENCONTRADA"}`);
  }
}

// Luego procesar el resto
for (const field of testFields) {
  const ok = injectField(root, field, field.value);
  console.log(`${ok ? "✓" : "✗"} ${field.type} "${field.label}"`);
}

// ===== VERIFICACIONES =====
console.log("\n=== VERIFICACIONES ===\n");

// 1. Verificar que no haya textos duplicados
const filledSpans = Array.from(root.querySelectorAll('span.rs-filled-value'));
console.log(`1. Valores inyectados: ${filledSpans.length}`);
const texts = filledSpans.map(s => s.textContent.trim());
const dupes = texts.filter((t, i) => t && texts.indexOf(t) !== i);
console.log(`   Duplicados: ${dupes.length === 0 ? "NINGUNO ✓" : JSON.stringify([...new Set(dupes)]) + " ✗"}`);

// 2. Verificar que los títulos de secciones se conserven
const sectionTitles = [
  "VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ",
  "OBJETIVO DE LA REUNIÓN",
  "DESARROLLO DE LA REUNIÓN",
  "EVIDENCIAS FOTOGRAFICAS",
];
console.log(`\n2. Títulos de secciones:`);
for (const title of sectionTitles) {
  const normTitle = normalizeText(title);
  const found = Array.from(root.querySelectorAll("td, th, p, li, strong"))
    .some(el => normalizeText(el.textContent || "").includes(normTitle));
  console.log(`   ${found ? "✓" : "✗"} "${title}"`);
}

// 3. Verificar posición de la tabla de participantes
// (debe estar en la sección VERIFICACIÓN DE ASISTENCIA, no antes de EVIDENCIAS)
console.log(`\n3. Posición de tabla de participantes:`);
const verifCell = Array.from(root.querySelectorAll("td, th")).find(c =>
  normalizeText(c.textContent || "").includes("verificacion de asistencia"));
const evidCell = Array.from(root.querySelectorAll("td, th")).find(c =>
  normalizeText(c.textContent || "").includes("evidencias fotog"));
if (verifCell && evidCell) {
  const verifPos = getTextPosition(root, verifCell.textContent);
  const evidPos = getTextPosition(root, evidCell.textContent);
  console.log(`   Verificación de asistencia en posición: ${verifPos}`);
  console.log(`   Evidencias fotográficas en posición: ${evidPos}`);
  console.log(`   ${verifPos < evidPos ? "✓" : "✗"} Verificación está ANTES de evidencias`);
} else {
  console.log(`   ⚠️ No se encontraron las secciones (verif: ${!!verifCell}, evid: ${!!evidCell})`);
}

// 4. Verificar que las tablas originales de actividades/temas fueron eliminadas
console.log(`\n4. Tablas originales eliminadas:`);
const remainingActTables = Array.from(root.querySelectorAll("table")).filter(t => {
  if (t.getAttribute("data-rs-injected") === "true") return false;
  const firstRow = t.querySelector("tr");
  if (!firstRow) return false;
  const hTexts = Array.from(firstRow.querySelectorAll("td, th")).map(c => normalizeText(c.textContent || "").trim());
  return hTexts.some(t => t === "actividad") && hTexts.some(t => t === "responsable") && !hTexts.some(t => t.includes("tipo de reunion"));
});
console.log(`   Tablas de actividades originales restantes: ${remainingActTables.length} ${remainingActTables.length === 0 ? "✓" : "✗"}`);

const remainingTopicTables = Array.from(root.querySelectorAll("table")).filter(t => {
  if (t.getAttribute("data-rs-injected") === "true") return false;
  const firstRow = t.querySelector("tr");
  if (!firstRow) return false;
  const hTexts = Array.from(firstRow.querySelectorAll("td, th")).map(c => normalizeText(c.textContent || "").trim());
  return hTexts.some(t => t === "tema") && hTexts.some(t => t.includes("aspecto")) && !hTexts.some(t => t.includes("tipo de reunion"));
});
console.log(`   Tablas de temas originales restantes: ${remainingTopicTables.length} ${remainingTopicTables.length === 0 ? "✓" : "✗"}`);

// Guardar HTML final
fs.writeFileSync("/home/z/my-project/scripts/result-final.html", root.innerHTML);
console.log(`\nHTML guardado en scripts/result-final.html`);

function getTextPosition(root, text) {
  const html = root.innerHTML;
  const norm = normalizeText(text);
  // Buscar una porción única del texto
  const snippet = text.trim().slice(0, 30);
  return html.indexOf(snippet);
}
