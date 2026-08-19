// Versión simplificada — solo busca <img> en el HTML de mammoth.
import mammoth from "mammoth";
import fs from "node:fs";

const file = "/home/z/my-project/upload/Inducción SST 2026.docx";
const buffer = fs.readFileSync(file);
const result = await mammoth.convertToHtml({ buffer });
const html = result.value;

const imgRegex = /<img\b[^>]*>/gi;
const matches = [...html.matchAll(imgRegex)];
console.log(`Total <img> tags: ${matches.length}`);
matches.slice(0, 12).forEach((m, i) => {
  const tag = m[0];
  const idx = m.index;
  const before = html.slice(Math.max(0, idx - 120), idx);
  const after = html.slice(idx + tag.length, idx + tag.length + 120);
  console.log(`\n--- IMG ${i + 1} (offset ${idx}) ---`);
  console.log(`BEFORE: ...${before}`);
  console.log(`TAG:    ${tag.slice(0, 200)}${tag.length > 200 ? "..." : ""}`);
  console.log(`AFTER:  ${after}...`);
});
