import fs from "fs";
const html = fs.readFileSync("/home/z/my-project/scripts/docx-output.html", "utf8");

// Buscar la fila que contiene "NOMBRE Y APELLIDO"
const trRegex = /<tr[^>]*>[\s\S]*?<\/tr>/gi;
const rows = html.match(trRegex) || [];
console.log(`Total de <tr>: ${rows.length}`);

for (let i = 0; i < rows.length; i++) {
  if (rows[i].includes("NOMBRE") || rows[i].includes("N°")) {
    console.log(`\n=== Fila ${i + 1} ===`);
    console.log(`HTML: ${rows[i]}`);
    // Extraer celdas
    const cells = rows[i].match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
    console.log(`Celdas (${cells.length}):`);
    cells.forEach((c, idx) => {
      const text = c.replace(/<[^>]+>/g, "").trim();
      console.log(`  [${idx}] "${text}"`);
    });
    if (i > 15) break; // solo las primeras
  }
}
