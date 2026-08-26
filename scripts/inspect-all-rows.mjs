import mammoth from "mammoth";

const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
const result = await mammoth.convertToHtml({ path: docxPath });
const html = result.value;

// Check for images in the HTML
const imgCount = (html.match(/<img/gi) || []).length;
console.log(`Images in HTML: ${imgCount}`);
if (imgCount > 0) {
  const imgMatches = html.match(/<img[^>]*>/gi) || [];
  imgMatches.forEach((img, i) => console.log(`  img ${i}: ${img.substring(0, 200)}`));
}

// Check for "GENERAL" or "FORMATO DE ASISTENCIA" text outside of expected rows
const generalMatches = html.match(/GENERAL|FORMATO DE ASISTENCIA/gi) || [];
console.log(`\n"GENERAL/FORMATO DE ASISTENCIA" matches: ${generalMatches.length}`);

// Get all rows
const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/i;
const tableMatch = html.match(tableRegex);
if (tableMatch) {
  const tableContent = tableMatch[1];
  const allRows = tableContent.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
  console.log(`\nTotal rows: ${allRows.length}`);
  // Show last 15 rows
  console.log("\n=== LAST 15 ROWS ===");
  for (let i = Math.max(0, allRows.length - 15); i < allRows.length; i++) {
    const cells = allRows[i].match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
    const cellTexts = cells.map(c => c.replace(/<[^>]+>/g, "").trim().substring(0, 60));
    console.log(`Fila ${i + 1} (${cells.length} celdas): ${JSON.stringify(cellTexts)}`);
  }
}
