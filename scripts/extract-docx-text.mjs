// Extrae texto plano de un .docx usando mammoth (más confiable que leer el XML a mano)
// Uso: node extract-docx-text.mjs <ruta-docx>
import mammoth from "mammoth";
import fs from "node:fs";

const file = process.argv[2] || "/home/z/my-project/upload/Inducción SST 2026.docx";

try {
  const buffer = fs.readFileSync(file);
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value;

  // Imprimir las primeras 400 líneas con numeración
  const lines = text.split(/\r?\n/);
  console.log(`=== TOTAL LÍNEAS: ${lines.length} ===\n`);
  lines.slice(0, 400).forEach((l, i) => {
    if (l.trim()) console.log(`${String(i + 1).padStart(4, " ")} | ${l}`);
    else console.log(`${String(i + 1).padStart(4, " ")} | (vacío)`);
  });

  // Guardar texto completo a archivo para inspección posterior
  fs.writeFileSync("/home/z/my-project/scripts/induccion-text.txt", text);
  console.log("\n=== Texto completo guardado en /home/z/my-project/scripts/induccion-text.txt ===");
} catch (err) {
  console.error("ERROR:", err.message);
  process.exit(1);
}
