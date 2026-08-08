// Inspecciona el DOCX real para entender la estructura del header
// (Código, Versión, Fecha) y por qué el título aparece en orden invertido.
import mammoth from "mammoth";
import fs from "node:fs";

const FILE = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";

const buffer = fs.readFileSync(FILE);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value || "";

console.log("=== MAMMOTH MESSAGES ===");
console.log(result.messages);

console.log("\n=== HTML LENGTH ===", html.length);
console.log("\n=== FIRST 3000 CHARS ===");
console.log(html.slice(0, 3000));

console.log("\n=== SEARCH 'código' / 'codigo' ===");
const codeMatches = html.match(/c[oó]digo[^<]*</gi) || [];
console.log("matches:", codeMatches);

console.log("\n=== SEARCH 'versión' / 'version' ===");
const verMatches = html.match(/versi[oó]n[^<]*</gi) || [];
console.log("matches:", verMatches);

console.log("\n=== SEARCH 'fecha' ===");
const fechaMatches = html.match(/fecha[^<]*</gi) || [];
console.log("matches:", fechaMatches);

console.log("\n=== SEARCH 'general' / 'asistencia' ===");
const titleMatches = html.match(/(general|asistencia)[^<]*</gi) || [];
console.log("matches:", titleMatches);

// Guardar el HTML completo para análisis posterior
fs.writeFileSync("/home/z/my-project/scripts/real-docx-output.html", html);
console.log("\nHTML completo guardado en: /home/z/my-project/scripts/real-docx-output.html");
