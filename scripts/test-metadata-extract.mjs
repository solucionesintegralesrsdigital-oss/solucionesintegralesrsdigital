// Test del extractor de metadatos (código/versión/fecha) del DOCX
// para entender qué se está capturando y por qué aparece "acta" o "versión"
// junto al código, y por qué falta la fecha.

import fs from "node:fs";
import JSZip from "jszip";

const FILES = [
  "/home/z/my-project/upload/FORMATO DE ASISTENCIA GENERAL.docx",
  "/home/z/my-project/upload/FORMATO DE INDUCCION O REINDUCCION.docx",
  "/home/z/my-project/upload/Acta de Reunión CCL.docx",
];

// === FIX propuesto ===

// FIX 1: extraer texto del header separando por párrafos (<w:p>), no
// concatenando todos los <w:t>. Esto evita que "Código: GS-FR-04" se
// pegue con "Versión: 03" → "GS-FR-04Versión: 03".
function extractHeaderTextByParagraph(xml) {
  const paragraphs = xml.split(/<\/w:p>/);
  const paragraphTexts = paragraphs.map((p) => {
    const textMatches = p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [];
    return textMatches
      .map((m) => m.replace(/<w:t[^>]*>/, "").replace(/<\/w:t>/, ""))
      .join("");
  }).filter((t) => t.trim().length > 0);
  return paragraphTexts.join(" ").replace(/\s+/g, " ").trim();
}

// FIX 2: regex anclada para código. Cada segmento después del inicial
// debe empezar con - o _ y tener 1-4 caracteres alfanuméricos, para
// no capturar "Versi" / "Acta" / "Formato" pegados al código.
// FIX 3: regex de fecha más flexible: acepta "Fecha:", "Fecha de
// Actualización:", "Fecha actualización:", "Fecha de Vigencia:", etc.
function parseMetadataFromTextFixed(text) {
  const result = { code: "", version: "", date: "", title: "" };
  if (!text) return result;

  // Código
  const codeMatch = text.match(
    /c[oó]digo\s*:\s*([A-Z]{1,6}(?:[-_][A-Z0-9]{1,4}){0,4})/i
  );
  if (codeMatch && codeMatch[1]) result.code = codeMatch[1].trim();

  // Versión
  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
  if (versionMatch && versionMatch[1]) result.version = versionMatch[1].trim();

  // Fecha de Actualización (o Vigencia, emisión, etc.)
  const dateMatch = text.match(
    /fecha(?:\s+de)?(?:\s+(?:actualizaci[oó]n|vigencia|emisi[oó]n|creaci[oó]n|elaboraci[oó]n))?\s*:\s*([^\n]{4,40}?)(?=\s+(?:versi[oó]n|c[oó]digo|formato|acta)\b|$)/i
  );
  if (dateMatch && dateMatch[1]) result.date = dateMatch[1].trim();

  // Título
  const titleMatch = text.match(
    /(formato\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s\/\-]{2,80}|acta\s+de\s+[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s\/\-]{2,80})/i
  );
  if (titleMatch && titleMatch[1]) {
    let t = titleMatch[1].trim();
    t = t.replace(/\s+(?:versi[oó]n|c[oó]digo|fecha)\b.*$/i, "").trim();
    result.title = t;
  }

  return result;
}

for (const file of FILES) {
  console.log("\n========================================");
  console.log("FILE:", file);
  console.log("========================================");
  const buf = fs.readFileSync(file);
  const zip = await JSZip.loadAsync(buf);

  const headerFiles = Object.keys(zip.files).filter((n) =>
    /^word\/header\d*\.xml$/i.test(n)
  );
  console.log("Headers encontrados:", headerFiles);

  let allText = "";
  for (const fname of headerFiles) {
    const xml = await zip.files[fname].async("string");
    const text = extractHeaderTextByParagraph(xml);
    allText += " " + text;
    console.log(`--- ${fname} (raw XML length: ${xml.length}) ---`);
    console.log("Texto extraído (por párrafo):", text);
  }

  allText = allText.replace(/\s+/g, " ").trim();
  console.log("\nTexto combinado normalizado:", allText);

  const meta = parseMetadataFromTextFixed(allText);
  console.log("\nMetadata parseada (FIXED):");
  console.log("  code   =", JSON.stringify(meta.code));
  console.log("  version=", JSON.stringify(meta.version));
  console.log("  date   =", JSON.stringify(meta.date));
  console.log("  title  =", JSON.stringify(meta.title));
}
