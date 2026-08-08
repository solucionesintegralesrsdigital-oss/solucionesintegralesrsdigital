import fs from "fs";
const html = fs.readFileSync("/home/z/my-project/scripts/docx-output.html", "utf8");

const trRegex = /<tr[^>]*>[\s\S]*?<\/tr>/gi;
const rows = html.match(trRegex) || [];

// Ver fila 12 (la primera de datos) y fila 13
for (const idx of [11, 12, 13]) {
  console.log(`\n=== Fila ${idx + 1} ===`);
  console.log(`HTML (primeros 500 chars): ${rows[idx].substring(0, 500)}`);
  const cells = rows[idx].match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
  console.log(`Celdas (${cells.length}):`);
  cells.forEach((c, i) => {
    const colspanMatch = c.match(/colspan="(\d+)"/i);
    const colspan = colspanMatch ? colspanMatch[1] : "1";
    const text = c.replace(/<[^>]+>/g, "").trim();
    console.log(`  [${i}] colspan=${colspan} text="${text}"`);
  });
}
