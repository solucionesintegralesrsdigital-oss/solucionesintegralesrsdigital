// Lista los campos que produce el parser para Socialización infografía.docx.
import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Socialización infografia.docx");
const file = new File([buffer], "Socialización infografia.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const template = await parseTemplateFields(file);
console.log("Template:", template.name);
for (const f of template.fields) {
  const dv = (f.defaultValue ?? "").slice(0, 40).replace(/\n/g, "\\n");
  console.log(`- [${f.type}] "${f.label}" default="${dv}"`);
}
