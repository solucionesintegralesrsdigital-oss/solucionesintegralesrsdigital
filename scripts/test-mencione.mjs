// Prueba con texto sintético que contiene Mencione.
import { buildShortAnswerFieldsFromText } from "../src/lib/quiz.ts";

const text = `
¿Cuál es el objetivo de la seguridad?
Opción A
Opción B
Opción C

Mencione los elementos de protección personal que conoce:

Mencione tres tipos de riesgo laboral.

Menciona cómo se reporta un accidente laboral

Mencione los pasos a seguir en una evacuación.
`;

console.log("=== Preguntas de respuesta corta (Mencione) ===");
const fields = buildShortAnswerFieldsFromText(text);
fields.forEach((f) => {
  console.log(`- label="${f.label}" type="${f.type}"`);
});
console.log(`\nTotal: ${fields.length}`);
