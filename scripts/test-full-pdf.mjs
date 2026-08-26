// Prueba end-to-end completa: simula la generación del PDF del Acta CCL.
// Carga el DOCX, convierte a HTML, e inyecta valores de prueba usando
// las mismas funciones que docx-fill-pdf.ts. Luego verifica el HTML
// resultante para comprobar que todo se inyectó correctamente.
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
  const text = (cell.textContent || "").replace(/\s/g, "");
  return text.length === 0 && !cell.querySelector("img");
}

function formatMonthYear(value) {
  if (!value) return "";
  const m = value.match(/^(\d{4})-(\d{2})$/);
  if (!m) return value;
  const months = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
  return `${months[parseInt(m[2])-1] ?? m[2]} ${m[1]}`;
}

// ===== Funciones de inyección (simulando docx-fill-pdf.ts) =====

function injectGenericField(root, field, value) {
  const normLabel = normalizeText(field.label).replace(/[:;\s]+$/, "").trim();
  let displayValue = value;
  if (field.type === "month-year") displayValue = formatMonthYear(value);

  // 1. Buscar en celdas de tabla
  const allCells = Array.from(root.querySelectorAll("td, th"));
  for (const cell of allCells) {
    if (cell.querySelector(".rs-filled-value")) continue;
    const tableAncestor = cell.closest("table");
    if (tableAncestor) {
      if (tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true") continue;
      // Saltar tablas de actividades/temas
      const firstRow = tableAncestor.querySelector("tr");
      if (firstRow) {
        const hCells = Array.from(firstRow.querySelectorAll("td, th"));
        const hTexts = hCells.map(c => normalizeText(c.textContent || "").trim());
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

    // Inyectar en la siguiente celda vacía
    const tr = cell.closest("tr");
    if (tr) {
      const rowCells = Array.from(tr.querySelectorAll("td, th"));
      const cellIdx = rowCells.indexOf(cell);
      for (let i = cellIdx + 1; i < rowCells.length; i++) {
        const target = rowCells[i];
        if (isEmptyCell(target)) {
          while (target.firstChild) target.removeChild(target.firstChild);
          const span = doc.createElement("span");
          span.className = "rs-filled-value";
          span.textContent = displayValue;
          target.appendChild(span);
          return true;
        }
      }
    }
    // Reemplazar contenido de la celda del label
    while (cell.firstChild) cell.removeChild(cell.firstChild);
    const span = doc.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = displayValue;
    cell.appendChild(span);
    // Marcar otros elementos con el mismo label para evitar duplicados
    const allEls2 = Array.from(root.querySelectorAll("td, th, li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
    for (const el2 of allEls2) {
      if (el2.querySelector(".rs-filled-value")) continue;
      const t2 = normalizeText(el2.textContent || "").replace(/[:;\s]+$/, "").trim();
      if (!t2) continue;
      if (t2 === normLabel || (normLabel.length >= 5 && t2.startsWith(normLabel))) {
        const marker = doc.createElement("span");
        marker.className = "rs-filled-value";
        marker.style.display = "none";
        marker.textContent = "";
        el2.appendChild(marker);
      }
    }
    return true;
  }

  // 2. Buscar en <li>, <p>, <strong>
  const allElements = Array.from(root.querySelectorAll("li, p, strong, b, div, span, h1, h2, h3, h4, h5, h6"));
  for (const el of allElements) {
    if (el.querySelector(".rs-filled-value")) continue;
    const tableAncestor = el.closest("table");
    if (tableAncestor) {
      if (tableAncestor.getAttribute("data-rs-activities-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-topics-replaced") === "true" ||
          tableAncestor.getAttribute("data-rs-injected") === "true") continue;
    }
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
    while (targetEl.firstChild) targetEl.removeChild(targetEl.firstChild);
    const span = doc.createElement("span");
    span.className = "rs-filled-value";
    span.textContent = displayValue;
    targetEl.appendChild(span);
    return true;
  }
  return false;
}

function markSelectedOption(root, field, selectedValue) {
  const normLabel = normalizeText(field.label);
  const options = field.options || [];
  // Caso especial: Tipo de Reunión
  if (normLabel.includes("tipo") && normLabel.includes("reunion") && options.includes("Ordinaria") && options.includes("Extraordinaria")) {
    const cells = Array.from(root.querySelectorAll("td, th"));
    for (const cell of cells) {
      const normText = normalizeText(cell.textContent || "");
      if (normText.includes("ordinaria") && normText.includes("extraordinaria")) {
        while (cell.firstChild) cell.removeChild(cell.firstChild);
        const span = doc.createElement("span");
        span.className = "rs-filled-value";
        span.textContent = selectedValue;
        cell.appendChild(span);
        return true;
      }
    }
  }
  return false;
}

// ===== Reemplazo de tablas =====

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

  // Crear nueva tabla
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

  // Reemplazar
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
      // Crear nueva tabla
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
        tCell.textContent = `Tema: ${topic.tema}`;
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

// ===== Simular inyección con valores de prueba =====

const fields = [
  { label: "N° acta", type: "text", value: "08" },
  { label: "Tipo de Reunión", type: "select", value: "Ordinaria", options: ["Ordinaria","Extraordinaria"] },
  { label: "Fecha", type: "date", value: "2026-08-25" },
  { label: "Hora inicio", type: "time", value: "09:00" },
  { label: "Hora fin", type: "time", value: "11:00" },
  { label: "Lugar", type: "textarea", value: "Sala de juntas principal" },
  { label: "OBJETIVO DE LA REUNIÓN", type: "notepad", value: "Objetivo de prueba línea 1\nObjetivo de prueba línea 2" },
  { label: "Desarrollo de la reunión", type: "notepad", value: "Desarrollo de prueba línea 1\nDesarrollo de prueba línea 2" },
  { label: "Capacitación al Comité de Convivencia Laboral – CCL", type: "notepad", value: "Capacitación de prueba" },
  { label: "Seguimiento y gestión del CCL", type: "notepad", value: "Seguimiento de prueba" },
  { label: "Proposiciones y varios", type: "textarea", value: "Proposiciones de prueba" },
  { label: "Próxima Reunión", type: "month-year", value: "2026-09" },
  { label: "Tabla de actividades", type: "activities-table", value: JSON.stringify([
    {actividad:"Próxima reunión del CCL",responsable:"Juan Pérez",mesEjecucion:"2026-09",estado:"Abierta"},
    {actividad:"Capacitación al CCL",responsable:"Ana Gómez",mesEjecucion:"2026-09",estado:"Abierta"},
  ]) },
  { label: "Compromisos próxima reunión", type: "activities-table", value: JSON.stringify([
    {actividad:"Próxima reunión del CCL",responsable:"María López",mesEjecucion:"2026-10",estado:"Abierta"},
  ]) },
  { label: "Temas a tratar", type: "topics-table", value: JSON.stringify([
    {tema:"Clima intralaboral",aspectos:[
      {aspecto:"Evaluación de la percepción",revisado:"Sí",observaciones:"Sin novedades"},
    ]},
  ]) },
];

console.log("=== INYECTANDO CAMPOS ===\n");

// Primero procesar activities-table y topics-table
for (const field of fields) {
  if (field.type === "activities-table") {
    const rows = JSON.parse(field.value);
    const replaced = replaceActivitiesTable(root, field, rows);
    console.log(`${replaced ? "✓" : "✗"} activities-table "${field.label}": ${replaced ? "REEMPLAZADA" : "NO ENCONTRADA"}`);
  } else if (field.type === "topics-table") {
    const topics = JSON.parse(field.value);
    const replaced = replaceTopicsTable(root, field, topics);
    console.log(`${replaced ? "✓" : "✗"} topics-table "${field.label}": ${replaced ? "REEMPLAZADA" : "NO ENCONTRADA"}`);
  }
}

// Luego procesar select
for (const field of fields) {
  if (field.type === "select") {
    const marked = markSelectedOption(root, field, field.value);
    console.log(`${marked ? "✓" : "✗"} select "${field.label}": ${marked ? "MARCADO" : "NO ENCONTRADO"}`);
  }
}

// Finalmente procesar el resto
for (const field of fields) {
  if (field.type === "select" || field.type === "activities-table" || field.type === "topics-table") continue;
  const injected = injectGenericField(root, field, field.value);
  console.log(`${injected ? "✓" : "✗"} ${field.type} "${field.label}": ${injected ? "INYECTADO" : "NO ENCONTRADO"}`);
}

// ===== Verificar resultados =====
console.log("\n=== VERIFICACIÓN DE RESULTADOS ===\n");

// Contar cuántas veces aparece cada valor inyectado
const filledValues = Array.from(root.querySelectorAll(".rs-filled-value"));
console.log(`Total valores inyectados: ${filledValues.length}`);
const valueTexts = filledValues.map(el => el.textContent.trim());
const duplicates = valueTexts.filter((v, i) => valueTexts.indexOf(v) !== i);
if (duplicates.length > 0) {
  console.log(`⚠️ VALORES DUPLICADOS: ${JSON.stringify([...new Set(duplicates)])}`);
} else {
  console.log("✓ No hay valores duplicados");
}

// Verificar que las tablas originales fueron reemplazadas
const remainingActivityTables = Array.from(root.querySelectorAll("table")).filter(t => {
  const firstRow = t.querySelector("tr");
  if (!firstRow) return false;
  const hTexts = Array.from(firstRow.querySelectorAll("td, th")).map(c => normalizeText(c.textContent || "").trim());
  return hTexts.some(t => t === "actividad") && hTexts.some(t => t === "responsable") && !hTexts.some(t => t.includes("tipo de reunion"));
});
console.log(`Tablas de actividades originales restantes: ${remainingActivityTables.length}`);

const remainingTopicsTables = Array.from(root.querySelectorAll("table")).filter(t => {
  const firstRow = t.querySelector("tr");
  if (!firstRow) return false;
  const hTexts = Array.from(firstRow.querySelectorAll("td, th")).map(c => normalizeText(c.textContent || "").trim());
  return hTexts.some(t => t === "tema") && hTexts.some(t => t.includes("aspecto")) && !hTexts.some(t => t.includes("tipo de reunion"));
});
console.log(`Tablas de temas originales restantes: ${remainingTopicsTables.length}`);

// Verificar tablas inyectadas
const injectedTables = Array.from(root.querySelectorAll("table[data-rs-injected='true']"));
console.log(`Tablas inyectadas: ${injectedTables.length}`);
injectedTables.forEach((t, i) => {
  const firstRow = t.querySelector("tr");
  const hTexts = firstRow ? Array.from(firstRow.querySelectorAll("th, td")).map(c => c.textContent.trim()).join(" | ") : "";
  console.log(`  Tabla inyectada ${i + 1}: ${hTexts.slice(0, 80)}`);
});

// Guardar HTML resultante para inspección
fs.writeFileSync("/home/z/my-project/scripts/result-html.html", root.innerHTML);
console.log("\nHTML resultante guardado en scripts/result-html.html");
