// Prueba end-to-end: extrae imágenes del DOCX, extrae preguntas del texto,
// y verifica que las imágenes se asocian a las preguntas correctas.
import { extractImagesFromDocx } from "../src/lib/docx-images.ts";
import { extractQuizFromText, buildQuizField } from "../src/lib/quiz.ts";
import fs from "node:fs";

const buffer = fs.readFileSync("/home/z/my-project/upload/Inducción SST 2026.docx");
const base64 = buffer.toString("base64");
const dataUrl = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${base64}`;

console.log("=== 1) Extrayendo imágenes del DOCX ===");
const images = await extractImagesFromDocx(dataUrl, 30);
console.log(`Total imágenes: ${images.length}\n`);
images.forEach((img, i) => {
  console.log(`IMG ${i + 1}: question="${img.question ?? "(sin pregunta)"}"`);
});

console.log("\n=== 2) Extrayendo texto y construyendo cuestionario con imágenes ===");
const text = fs.readFileSync("/home/z/my-project/scripts/induccion-text.txt", "utf-8");
const quizField = buildQuizField(text, "Cuestionario", images);

if (!quizField || !quizField.questions) {
  console.log("No se pudo construir el cuestionario");
  process.exit(1);
}

console.log(`Total preguntas: ${quizField.questions.length}`);
const withImage = quizField.questions.filter((q) => !!q.image);
console.log(`Preguntas con imagen asociada: ${withImage.length}/${quizField.questions.length}\n`);

console.log("=== 3) Listado detallado de preguntas con imagen ===");
quizField.questions.forEach((q, i) => {
  if (q.image) {
    const imgIdx = images.findIndex((img) => img.dataUrl === q.image);
    console.log(`P${i + 1}: ${q.prompt}`);
    console.log(`     ← IMG ${imgIdx + 1} (question: "${images[imgIdx].question ?? "?"}")`);
    console.log("");
  }
});

console.log("\n=== 4) Listado de preguntas SIN imagen ===");
quizField.questions.forEach((q, i) => {
  if (!q.image) {
    console.log(`P${i + 1}: ${q.prompt.slice(0, 80)}${q.prompt.length > 80 ? "..." : ""}`);
  }
});

console.log("\n=== 5) Imágenes no asignadas a ninguna pregunta ===");
const assigned = new Set(quizField.questions.map((q) => q.image));
images.forEach((img, i) => {
  if (!assigned.has(img.dataUrl)) {
    console.log(`IMG ${i + 1}: ${img.question ?? "(sin pregunta detectada)"}`);
  }
});
