// End-to-end test of template-parser.ts against the sample PDF
import fs from "fs";
import path from "path";
import { parseTemplateFields } from "../src/lib/template-parser";

async function main() {
  const pdfPath = path.join(__dirname, "sample-template.pdf");
  const buf = fs.readFileSync(pdfPath);
  // Simulate a File object (Bun supports File)
  const file = new File([buf], "sample-template.pdf", {
    type: "application/pdf",
  });

  console.log("Parsing template fields...");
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
  console.log("\n--- Extracted text preview ---");
  console.log(result.extractedText.substring(0, 500));
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
