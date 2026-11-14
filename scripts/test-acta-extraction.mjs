// Reproduce extractTextFromDataUrl + extractMetadataFromPlainText del
// pipeline real (browser) sobre el Acta CCL.docx para ver qué code/version/date
// terminan en el header del PDF.
import fs from "node:fs";
import mammoth from "mammoth";
import JSZip from "jszip";

function extractMetadataFromPlainText(text) {
  const result = { code: "", version: "", date: "" };
  if (!text) return result;
  const codeMatch = text.match(/c[oó]digo\s*:\s*([A-Z]{1,6}[-_]?\d{0,3}[A-Z0-9\-_]*)/i);
  if (codeMatch && codeMatch[1]) result.code = codeMatch[1].trim();
  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
  if (versionMatch && versionMatch[1]) result.version = versionMatch[1].trim();
  const dateMatch = text.match(/fecha\s+de\s+(?:vigencia|actualizaci[oó]n)\s*:\s*([\d]{1,2}\s+de\s+\w+\s+de\s+\d{4}|[\d]{1,2}[\/\-][\d]{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})/i);
  if (dateMatch && dateMatch[1]) result.date = dateMatch[1].trim().replace(/\s+/g, " ");
  return result;
}

const arrayBuffer = fs.readFileSync("/home/z/my-project/upload/Acta CCL.docx");
const buffer = arrayBuffer; // mammoth fallback usa { buffer }
let text = "";
try {
  const result = await mammoth.extractRawText({ arrayBuffer }).catch(() =>
    mammoth.extractRawText({ buffer })
  );
  text = result?.value || "";
} catch (e) { console.log("mammoth fail", e.message); }

const zip = await JSZip.loadAsync(arrayBuffer);
const headerFiles = Object.keys(zip.files).filter(
  (n) => /^word\/(header|footer)\d*\.xml$/i.test(n)
);
console.log("header files:", headerFiles);
for (const fname of headerFiles) {
  const xml = await zip.files[fname].async("string");
  const headerText = (xml.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [])
    .map((m) => m.replace(/<[^>]+>/g, ""))
    .join(" ");
  if (headerText.trim()) text += "\n" + headerText;
}

// ¿Hay alguna otra ocurrencia de "código" en el cuerpo?
const idx = [];
let re = /c[oó]digo/gi;
let m;
while ((m = re.exec(text)) !== null) {
  idx.push(m.index);
  console.log("ocurrencia 'código' @", m.index, ":", JSON.stringify(text.slice(m.index, m.index + 60)));
}
console.log("\nRESULTADO extracción:", JSON.stringify(extractMetadataFromPlainText(text)));
