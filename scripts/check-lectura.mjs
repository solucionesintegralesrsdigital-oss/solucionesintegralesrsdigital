import { parseTemplateFields } from "../src/lib/template-parser.ts";
import fs from "node:fs";
const buffer = fs.readFileSync("/home/z/my-project/upload/Acta Copasst.docx");
const file = new File([buffer], "Acta Copasst.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
const result = await parseTemplateFields(file);
const f = result.fields.find(f => f.label.includes("Lectura"));
console.log("Label:", f.label);
console.log("Type:", f.type);
console.log("DefaultValue:", f.defaultValue);
