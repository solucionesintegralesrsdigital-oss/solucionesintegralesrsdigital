// Inspecciona el HTML que genera mammoth para el DOCX de inducción,
// específicamente cómo se ven las <img> (src, alt, etc.).
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Inducción SST 2026.docx";
const buffer = fs.readFileSync(file);

const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

// Buscar todas las <img> y mostrar su src y los alrededores
const imgRegex = /<img\b[^>]*>/gi;
const matches = [...html.matchAll(imgRegex)];
console.log(`=== Total <img> tags: ${matches.length} ===\n`);
matches.slice(0, 5).forEach((m, i) => {
  const tag = m[0];
  const start = Math.max(0, m.index - 200);
  const end = Math.min(html.length, m.index + tag.length + 200);
  console.log(`--- IMG ${i + 1} ---`);
  console.log(`Contexto anterior: ...${html.slice(start, m.index)}<<<IMG>>>`);
  console.log(`Tag: ${tag}`);
  console.log(`Contexto siguiente: <<<${html.slice(m.index + tag.length, end)}...`);
  console.log("");
});

// Mostrar también la estructura del .docx como ZIP (lista de archivos)
console.log("\n=== Estructura del .docx como ZIP ===");
const JSZip = (await import("jszip")).default;
const zip = await JSZip.loadAsync(buffer);
const fileNames = Object.keys(zip.files).filter((n) => n.includes("media") || n.includes("image"));
console.log(`Archivos relacionados con media/imagen: ${fileNames.length}`);
fileNames.slice(0, 20).forEach((n) => {
  const entry = zip.files[n];
  console.log(`  ${n}  (${entry._data?.uncompressedSize ?? "?"} bytes)`);
});
