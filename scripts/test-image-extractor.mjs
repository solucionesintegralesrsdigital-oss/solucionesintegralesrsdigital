// Prueba extractImageFieldsFromDocx contra el DOCX real.
import { extractImageFieldsFromDocx } from "../src/lib/docx-images.ts";
import fs from "node:fs";

// Leer el DOCX como data URL
const buffer = fs.readFileSync("/home/z/my-project/upload/Inducción SST 2026.docx");
const base64 = buffer.toString("base64");
const dataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`;

console.log("=== Iniciando extracción de imágenes del DOCX ===");
const fields = await extractImageFieldsFromDocx(dataUrl, 20);
console.log(`\nTotal campos tipo image extraídos: ${fields.length}\n`);

fields.forEach((f, i) => {
  console.log(`--- CAMPO ${i + 1} ---`);
  console.log(`  id:          ${f.id}`);
  console.log(`  label:       ${f.label}`);
  console.log(`  type:        ${f.type}`);
  console.log(`  required:    ${f.required}`);
  console.log(`  placeholder: ${f.placeholder}`);
  console.log("");
});
