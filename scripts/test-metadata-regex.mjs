// Test rápido de la función parseMetadataFromText
const text = "Código: GS-FR-04 Versión: 03 Fecha de Actualización: 02 de febrero de 2026 FORMATO DE ASISTENCIA A FORMACIÓN";

console.log("Input text:", text);

// Código
const codeMatch = text.match(/c[oó]digo\s*:\s*([A-Z]{1,6}(?:[-_]\d{0,3})*(?:[-_]?[A-Z0-9]+)*)/i);
console.log("Code match:", codeMatch?.[1] || "(no match)");

// Versión
const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
console.log("Version match:", versionMatch?.[1] || "(no match)");

// Fecha
const dateMatch = text.match(
  /fecha\s*(?:de\s*actualizaci[oó]n)?\s*:\s*([^\n]{4,40}?)(?=\s+(?:versi[oó]n|c[oó]digo|formato)\b|$)/i
);
console.log("Date match:", dateMatch?.[1] || "(no match)");

// Título
const titleMatch = text.match(
  /(formato\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s]{2,60})/i
);
console.log("Title match:", titleMatch?.[1] || "(no match)");
