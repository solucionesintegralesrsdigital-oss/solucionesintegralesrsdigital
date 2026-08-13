// Test del parser de cuestionario con ambos formatos
import { extractQuizFromText } from "../src/lib/quiz";

// Formato 1: opciones en líneas separadas (el del pantallazo)
const formatoSeparado = `1. ¿A quien debes reportar un accidente de trabajo?
a. Al compañero
b. Al jefe inmediato, SST y ARL
c. No reporta

2. ¿Cuál es el elemento de protección personal obligatorio?
a. Casco de seguridad
b. Zapatos de vestir
c. Gafas de sol`;

// Formato 2: opciones inline (PDF que extrae todo en una línea)
const formatoInline = `1. ¿A quien debes reportar un accidente de trabajo? a. Al compañero b. Al jefe inmediato, SST y ARL c. No reporta
2. ¿Cuál es el EPP obligatorio? a) Casco b) Zapatos c) Gafas`;

console.log("=== FORMATO SEPARADO (del pantallazo) ===");
const qs1 = extractQuizFromText(formatoSeparado);
console.log(`Preguntas: ${qs1.length}`);
qs1.forEach((q, i) => {
  console.log(`  ${i + 1}. ${q.prompt}`);
  q.options.forEach((o, j) => {
    console.log(`    ${String.fromCharCode(97 + j)}) ${o}${j === q.correctIndex ? " ✓" : ""}`);
  });
});

console.log("\n=== FORMATO INLINE (PDF todo en una línea) ===");
const qs2 = extractQuizFromText(formatoInline);
console.log(`Preguntas: ${qs2.length}`);
qs2.forEach((q, i) => {
  console.log(`  ${i + 1}. ${q.prompt}`);
  q.options.forEach((o, j) => {
    console.log(`    ${String.fromCharCode(97 + j)}) ${o}${j === q.correctIndex ? " ✓" : ""}`);
  });
});
