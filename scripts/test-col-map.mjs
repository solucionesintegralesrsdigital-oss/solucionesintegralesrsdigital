// Test del mapColumnsToHeaderIndices y findMatchingKey
function normalizeText(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[:：.\-_*]+$/g, "")
    .replace(/[_\s]+/g, " ")
    .trim();
}

const headerCells = ["N°", "NOMBRE Y APELLIDO", "CEDULA", "CARGO", "FIRMA"];
const columns = ["N°", "NOMBRE Y APELLIDO", "CEDULA", "CARGO", "FIRMA"];

console.log("=== normalizeText de cada header ===");
headerCells.forEach(h => console.log(`  "${h}" → "${normalizeText(h)}"`));

console.log("\n=== mapColumnsToHeaderIndices (algoritmo actual) ===");
const map = {};
headerCells.forEach((cell, idx) => {
  const normHeader = normalizeText(cell);
  for (const col of columns) {
    const normCol = normalizeText(col);
    if (!(col in map) && (normHeader.includes(normCol) || normCol.includes(normHeader))) {
      console.log(`  Header "${cell}" (idx=${idx}, norm="${normHeader}") matchea col "${col}" (norm="${normCol}") → map["${col}"] = ${idx}`);
      map[col] = idx;
    }
  }
});
console.log("\nResultado del mapeo:", map);

console.log("\n=== rowData de ejemplo ===");
const rowData = {
  "NOMBRE Y APELLIDO": "JUAN ALVAREZ",
  "CEDULA": "32104526",
  "CARGO": "MENSAJERO",
  "FIRMA": "JUAN ALVAREZ"
};

console.log("\n=== buildParticipantRow (simulación) ===");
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

const maxIdx = Math.max(...Object.values(map), columns.length - 1);
console.log(`maxIdx = ${maxIdx}`);
for (let i = 0; i <= maxIdx; i++) {
  const colEntry = Object.entries(map).find(([, idx]) => idx === i);
  const colName = colEntry ? colEntry[0] : null;
  if (colName) {
    const key = findMatchingKey(rowData, colName);
    const value = key ? rowData[key] : "";
    console.log(`  i=${i}: colName="${colName}", key="${key}", value="${value}"`);
  } else if (i === 0) {
    console.log(`  i=${i}: (sin colName, es N°) → rowNum`);
  } else {
    console.log(`  i=${i}: (sin colName) → &nbsp;`);
  }
}
