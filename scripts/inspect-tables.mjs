// Extrae el HTML de mammoth para ver la estructura de tablas del DOCX.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Acta CCL 08-2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

// Guardar el HTML completo para inspección
fs.writeFileSync("/home/z/my-project/scripts/acta-html.html", html);
console.log(`HTML guardado. Total: ${html.length} chars`);

// Listar todas las tablas y sus primeras 2 filas
const tableRegex = /<table[^>]*>[\s\S]*?<\/table>/gi;
const tables = [...html.matchAll(tableRegex)];
console.log(`\n=== Total tablas: ${tables.length} ===\n`);
tables.slice(0, 10).forEach((t, i) => {
  const content = t[0];
  // Extraer texto plano de las primeras 2 filas
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/i;
  const trs = [...content.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].slice(0, 3);
  console.log(`\n--- TABLA ${i + 1} (offset ${t.index}, length ${content.length}) ---`);
  trs.forEach((tr, j) => {
    const text = tr[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    console.log(`  Fila ${j + 1}: ${text.slice(0, 150)}`);
  });
});
