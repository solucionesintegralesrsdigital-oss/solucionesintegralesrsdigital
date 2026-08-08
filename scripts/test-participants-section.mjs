// Test rápido: simula la estructura del DOCX "Acta de Reunión" y
// verifica que tryInsertIntoParticipantsSection inserta correctamente
// las dos tablas (miembros + invitados) en la sección PARTICIPANTES.
import { DOMParser, DOMImplementation } from "@xmldom/xmldom";

// Crear document vacío
const impl = new DOMImplementation();
const doc = impl.createDocument(null, "html", null);

// Simular el HTML del DOCX Acta de Reunión
const html = `<div id="root"><table><tbody>
<tr><td colspan="2"><p><strong>Tipo de reunión:</strong></p></td><td colspan="3"></td><td><p><strong>Fecha:</strong></p></td><td></td><td><p><strong>Hora inicio:</strong></p></td><td></td></tr>
<tr><td><p><strong>N° acta:</strong></p></td><td colspan="2"></td><td><p><strong>Sede:</strong></p></td><td colspan="3"></td><td><p><strong>Hora fin:</strong></p></td><td></td></tr>
<tr><td colspan="9"><p><strong>PARTICIPANTES EN LA REUNIÓN</strong></p></td></tr>
<tr><td colspan="9"><ul><li><strong>Miembros del Comité</strong></li></ul><p>             Firma:                                                                        Firma:                                                      </p><p>             Nombre:<strong>                                                                    </strong>Nombre: </p><p>             Cargo en el comité:                                                   Cargo en el comité: </p><p>             Firma:                                                                        Firma:                                                                                           </p><p>             Nombre:<strong>                                                                    </strong>Nombre: </p><p>             Cargo en el comité:                                                  Cargo en el comité:                     </p><p>             Firma:                                                                        Firma:                                                    </p><p>             Nombre:<strong>                                                                    </strong>Nombre: </p><p>             Cargo en el comité:                                                  Cargo en el comité:                 </p><p>             Firma:                                                                        Firma:                                                    </p><p>             Nombre:<strong> </strong>                                                                   Nombre: </p><p>             Cargo en el comité:                                                  Cargo en el comité: </p><ul><li><strong>Invitados a la reunión</strong></li></ul><p>             Firma:                                                                        Firma:                                                    </p><p>             Nombre:                                                                    Nombre:</p><p>             Cargo:                                                                        Cargo:</p></td></tr>
</tbody></table></div>`;

const parser = new DOMParser();
const parsedDoc = parser.parseFromString(html, "text/html");
const root = parsedDoc.getElementById("root");

// Función normalizeText (copia de docx-fill-pdf.ts)
function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

// Replicar la lógica de tryInsertIntoParticipantsSection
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
    console.log("FAIL: no se encontró sección 'participantes'");
    return false;
  }
  console.log("OK: celda 'participantes' encontrada");

  const participantesRow = participantesCell.parentNode;
  if (!participantesRow || participantesRow.nodeName.toLowerCase() !== "tr") {
    console.log("FAIL: celda sin <tr> ancestro");
    return false;
  }
  console.log("OK: fila encontrada");

  const participantesTable = participantesRow.parentNode;
  if (!participantesTable) {
    console.log("FAIL: fila sin <table> ancestro");
    return false;
  }

  const allRows = Array.from(participantesTable.getElementsByTagName("tr"));
  const participantesRowIdx = allRows.indexOf(participantesRow);
  console.log(`OK: índice de fila participantes = ${participantesRowIdx}`);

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
      console.log(`OK: celda gigante encontrada con colspan=${bestCs}`);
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
  // Eliminar <ul> con "Miembros"/"Invitados"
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
  console.log(`OK: ${removedPCount} párrafos pre-cargados eliminados`);

  // Insertar
  containerCell.appendChild(wrappedTable);
  console.log("OK: tabla insertada");
  return true;
}

// Crear dos tablas simuladas
function makeFakeTable(label) {
  const wrap = doc.createElement("div");
  wrap.setAttribute("data-rs-participants-label", label);
  const h = doc.createElement("h3");
  h.textContent = label;
  wrap.appendChild(h);
  const table = doc.createElement("table");
  const tr = doc.createElement("tr");
  for (const c of ["N°", "Nombre", "Cargo", "Firma"]) {
    const th = doc.createElement("th");
    th.textContent = c;
    tr.appendChild(th);
  }
  table.appendChild(tr);
  wrap.appendChild(table);
  return wrap;
}

console.log("\n=== PRIMERA TABLA (Miembros del Comité) ===");
const t1 = makeFakeTable("Miembros del Comité");
const r1 = tryInsertIntoParticipantsSection(root, t1);
console.log("Resultado:", r1);

console.log("\n=== SEGUNDA TABLA (Invitados a la reunión) ===");
const t2 = makeFakeTable("Invitados a la reunión");
const r2 = tryInsertIntoParticipantsSection(root, t2);
console.log("Resultado:", r2);

// Verificar que ambas tablas estén en el contenedor
console.log("\n=== VERIFICACIÓN ===");
const sections = Array.from(root.getElementsByTagName("div")).filter(
  (d) => d.getAttribute("data-rs-participants-label")
);
console.log(`Secciones de participantes encontradas: ${sections.length}`);
for (const s of sections) {
  console.log(`  - ${s.getAttribute("data-rs-participants-label")}`);
}

// Verificar que se eliminaron los párrafos pre-cargados
const remainingPars = Array.from(root.getElementsByTagName("p"));
const nombrePars = remainingPars.filter((p) => /nombre:/i.test(p.textContent || ""));
const firmaPars = remainingPars.filter((p) => /firma:/i.test(p.textContent || ""));
console.log(`\nPárrafos restantes: ${remainingPars.length}`);
console.log(`  con "Nombre:": ${nombrePars.length}`);
console.log(`  con "Firma:": ${firmaPars.length}`);

// Verificar que se eliminaron los <ul> con "Miembros"/"Invitados"
const remainingUls = Array.from(root.getElementsByTagName("ul"));
console.log(`<ul> restantes: ${remainingUls.length}`);
for (const ul of remainingUls) {
  console.log(`  - "${ul.textContent.slice(0, 60)}"`);
}
