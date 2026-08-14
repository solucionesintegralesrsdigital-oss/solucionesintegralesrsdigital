// Test rápido del nuevo parser extractQuizFromText usando el texto del DOCX.
// Compila quiz.ts con esbuild y ejecuta extractQuizFromText contra el .txt extraído.
import { buildQuizField, extractQuizFromText } from "../src/lib/quiz.ts";
import fs from "node:fs";

const text = fs.readFileSync("/home/z/my-project/scripts/induccion-text.txt", "utf-8");

const questions = extractQuizFromText(text);
console.log(`=== Preguntas detectadas: ${questions.length} ===\n`);
questions.forEach((q, i) => {
  console.log(`P${i + 1}: ${q.prompt}`);
  q.options.forEach((o, j) => {
    const mark = j === q.correctIndex ? "✓" : " ";
    console.log(`  ${mark} [${String.fromCharCode(97 + j)}] ${o}`);
  });
  console.log("");
});

const field = buildQuizField(text, "Cuestionario");
console.log(`=== buildQuizField devolvió: ${field ? "OK" : "null"} ===`);
if (field) {
  console.log(`  id: ${field.id}`);
  console.log(`  label: ${field.label}`);
  console.log(`  type: ${field.type}`);
  console.log(`  questions: ${field.questions?.length ?? 0}`);
}
