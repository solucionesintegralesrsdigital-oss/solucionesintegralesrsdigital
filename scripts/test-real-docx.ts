// Test the parser against the user's real DOCX
import fs from "fs";
import { parseTemplateFields } from "../src/lib/template-parser";

async function main() {
  const docxPath = "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx";
  const buf = fs.readFileSync(docxPath);
  const file = new File([buf], "FORMATO DE ASISTENCIA GENERAL.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });

  console.log("Parsing real DOCX...");
  const result = await parseTemplateFields(file);
  console.log("\n--- Result ---");
  console.log("Source:", result.source);
  console.log("Warnings:", result.warnings);
  console.log(`Fields (${result.fields.length}):`);
  for (const f of result.fields) {
    const extras: string[] = [];
    if (f.options) extras.push(`opciones: ${f.options.join(" / ")}`);
    if (f.columns) extras.push(`columnas: ${f.columns.join(" / ")}`);
    console.log(
      `  - [${f.type}]${f.required ? "*" : ""} ${f.label}${
        extras.length ? `  (${extras.join(" · ")})` : ""
      }`
    );
  }
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
