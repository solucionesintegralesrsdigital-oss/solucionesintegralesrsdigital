// Prueba completa del nuevo parser de cuestionario con kind.
import { extractQuizFromText } from "../src/lib/quiz.ts";
import fs from "node:fs";

const text = fs.readFileSync("/home/z/my-project/scripts/induccion-text.txt", "utf-8");
const questions = extractQuizFromText(text);

console.log(`=== Total preguntas: ${questions.length} ===\n`);

// Agrupar por kind
const multiple = questions.filter((q) => !q.kind || q.kind === "multiple");
const yesno = questions.filter((q) => q.kind === "yesno");
const short = questions.filter((q) => q.kind === "short");

console.log(`- Opción múltiple: ${multiple.length}`);
console.log(`- Sí/No:          ${yesno.length}`);
console.log(`- Respuesta corta: ${short.length}`);

console.log("\n=== Preguntas Sí/No (yesno) ===");
yesno.forEach((q) => {
  console.log(`  • ${q.prompt.slice(0, 100)}${q.prompt.length > 100 ? "..." : ""}`);
});

console.log("\n=== Preguntas Respuesta corta (short) ===");
short.forEach((q) => {
  console.log(`  • ${q.prompt.slice(0, 100)}${q.prompt.length > 100 ? "..." : ""}`);
});

// Probar con texto sintético que tenga "¿Te comprometes...?" y "Mencione"
const syntheticText = `
¿Cuál es el objetivo de los EPP?
Proteger al trabajador
Cumplir normas
Decoración

¿Te comprometes a usar siempre tu EPP?

Mencione los EPP que conoce:

Menciona cómo se reporta un accidente laboral
`;

console.log("\n\n=== Prueba con texto sintético ===");
const synth = extractQuizFromText(syntheticText);
console.log(`Total: ${synth.length}`);
synth.forEach((q) => {
  console.log(`  [${q.kind ?? "multiple"}] ${q.prompt.slice(0, 70)}`);
});
