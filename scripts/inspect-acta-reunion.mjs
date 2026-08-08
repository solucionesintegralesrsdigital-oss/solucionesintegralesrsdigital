// Inspeccionar el DOCX "Acta de Reunión CCL" para entender
// por qué solo se está renderizando una tabla de participantes.
import mammoth from "mammoth";
import fs from "node:fs";

const FILE = "/home/z/my-project/upload/Acta de Reunión CCL.docx";

const buffer = fs.readFileSync(FILE);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value || "";

console.log("=== HTML LENGTH ===", html.length);
console.log("\n=== MAMMOTH MESSAGES ===");
console.log(result.messages);

// Guardar HTML completo para análisis
fs.writeFileSync("/home/z/my-project/scripts/acta-reunion-output.html", html);

// Buscar todas las tablas
const tableMatches = html.match(/<table>/g) || [];
console.log(`\n=== TABLAS ENCONTRADAS: ${tableMatches.length} ===`);

// Buscar filas con encabezados típicos de participantes
const headerPatterns = [
  /<tr[^>]*>[\s\S]*?n[°ºo][\s\S]*?<\/tr>/gi,
  /<tr[^>]*>[\s\S]*?nombre[\s\S]*?<\/tr>/gi,
  /<tr[^>]*>[\s\S]*?c[eé]dula[\s\S]*?<\/tr>/gi,
  /<tr[^>]*>[\s\S]*?cargo[\s\S]*?<\/tr>/gi,
  /<tr[^>]*>[\s\S]*?firma[\s\S]*?<\/tr>/gi,
];
for (const p of headerPatterns) {
  const matches = html.match(p) || [];
  console.log(`  patrón ${p}: ${matches.length} filas`);
}

// Buscar "participantes" / "asistentes"
const participantes = html.match(/participantes/gi) || [];
const asistentes = html.match(/asistentes/gi) || [];
console.log(`\n  'participantes': ${participantes.length} ocurrencias`);
console.log(`  'asistentes': ${asistentes.length} ocurrencias`);

// Imprimir las primeras 2000 chars
console.log("\n=== FIRST 2500 CHARS ===");
console.log(html.slice(0, 2500));
