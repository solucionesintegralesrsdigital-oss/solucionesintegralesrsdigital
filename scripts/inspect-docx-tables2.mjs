// Inspeccionar más a fondo - ver todas las filas con sus celdas
import mammoth from "mammoth";
import fs from "fs";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

// Ver el HTML completo
const tableRegex = /<table[^>]*>[\s\S]*?<\/table>/gi;
const tables = html.match(tableRegex) || [];
console.log(`Total de tablas: ${tables.length}`);

// Mostrar todas las filas de la primera tabla
const table = tables[0];
const allRows = table.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
console.log(`Tabla 1 tiene ${allRows.length} filas:\n`);

allRows.forEach((row, idx) => {
  const cells = row.match(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi) || [];
  const cellTexts = cells.map(c => c.replace(/<[^>]+>/g, "").trim().substring(0, 40));
  console.log(`Fila ${idx + 1} (${cells.length} celdas): ${JSON.stringify(cellTexts)}`);
});
