// Prueba rápida de buildExtraFieldsFromText y buildShortAnswerFieldsFromText.
import {
  buildExtraFieldsFromText,
  buildShortAnswerFieldsFromText,
} from "../src/lib/quiz.ts";
import fs from "node:fs";

const text = fs.readFileSync("/home/z/my-project/scripts/induccion-text.txt", "utf-8");

console.log("=== Campos extra (Responsable / Firma / Fecha) ===");
const extra = buildExtraFieldsFromText(text);
extra.forEach((f) => {
  console.log(`- label="${f.label}" type="${f.type}" placeholder="${f.placeholder ?? ""}"`);
});

console.log("\n=== Preguntas de respuesta corta (Mencione) ===");
const short = buildShortAnswerFieldsFromText(text);
if (short.length === 0) {
  console.log("(ninguna detectada en este DOCX)");
} else {
  short.forEach((f) => {
    console.log(`- label="${f.label}" type="${f.type}" placeholder="${f.placeholder ?? ""}"`);
  });
}
