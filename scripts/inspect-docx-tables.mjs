// Inspeccionar el DOCX para ver cuántas tablas con encabezado de participantes hay
import mammoth from "mammoth";
import fs from "fs";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

// Guardar el HTML completo
fs.writeFileSync("/home/z/my-project/scripts/docx-output.html", html);

// Buscar todas las tablas y sus headers
const tableRegex = /<table[^>]*>[\s\S]*?<\/table>/gi;
const tables = html.match(tableRegex) || [];
console.log(`Total de tablas encontradas: ${tables.length}`);
console.log("");

tables.forEach((table, idx) => {
  // Extraer la primera fila
  const firstRowMatch = table.match(/<tr[^>]*>[\s\S]*?<\/tr>/i);
  if (!firstRowMatch) {
    console.log(`Tabla ${idx + 1}: SIN FILAS`);
    return;
  }
  const firstRow = firstRowMatch[0];
  // Extraer texto de celdas
  const cells = firstRow.match(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi) || [];
  const cellTexts = cells.map(c => c.replace(/<[^>]+>/g, "").trim());
  console.log(`Tabla ${idx + 1}:`);
  console.log(`  Primera fila: ${JSON.stringify(cellTexts)}`);
  // Contar filas totales
  const allRows = table.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  console.log(`  Total filas: ${allRows.length}`);
  // Ver las siguientes filas (para ver si tienen datos)
  if (allRows.length > 1) {
    for (let i = 1; i < Math.min(allRows.length, 4); i++) {
      const rowCells = allRows[i].match(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi) || [];
      const rowTexts = rowCells.map(c => c.replace(/<[^>]+>/g, "").trim());
      console.log(`  Fila ${i + 1}: ${JSON.stringify(rowTexts)}`);
    }
  }
  console.log("");
});
