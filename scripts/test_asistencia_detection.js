// Prueba la detección isAsistencia con el texto real del DOCX.
// Usa el mismo criterio que template-parser.ts.
const fs = require("fs");
const path = require("path");

async function main() {
  const JSZip = require("jszip");
  const mammoth = require("mammoth");
  const buf = fs.readFileSync("/home/z/my-project/upload/Formato de asistencia a formación.docx");
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

  // 1. Texto del cuerpo (mammoth — en Node usa {path})
  let text = "";
  const result = await mammoth.extractRawText({ path: "/home/z/my-project/upload/Formato de asistencia a formación.docx" });
  text = result.value || "";
  console.log("=== TEXTO DEL CUERPO (primeros 800 chars) ===");
  console.log(text.slice(0, 800));
  console.log("...\nlongitud total:", text.length);

  // 2. Headers del ZIP
  const zip = await JSZip.loadAsync(arrayBuffer);
  const headerFiles = Object.keys(zip.files).filter((n) =>
    /^word\/(header|footer)\d*\.xml$/i.test(n)
  );
  for (const fname of headerFiles) {
    const xml = await zip.files[fname].async("string");
    const headerText = (xml.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || [])
      .map((m) => m.replace(/<[^>]+>/g, ""))
      .join(" ");
    console.log(`\n=== HEADER ${fname} ===`);
    console.log(headerText);
    text += "\n" + headerText;
  }

  // 3. Test detección isAsistencia (mismo criterio del parser)
  const firmasName = "formato de asistencia a formación.docx";
  const isAsistencia =
    /asistencia\s+a\s+formacion/i.test(firmasName) ||
    /formato\s+de\s+asistencia/i.test(firmasName) ||
    (/tipo\s+de\s+actividad/i.test(text.slice(0, 5000)) &&
      /tema\s+a\s+tratar/i.test(text.slice(0, 5000)) &&
      /dirigido\s+a/i.test(text.slice(0, 5000)) &&
      /objetivo\s+de\s+la\s+ac/i.test(text.slice(0, 5000)));

  console.log("\n=== DETECCIÓN ===");
  console.log("isAsistencia (por nombre):", /asistencia\s+a\s+formacion/i.test(firmasName));
  console.log("isAsistencia (por texto):",
    /tipo\s+de\s+actividad/i.test(text.slice(0, 5000)) &&
    /tema\s+a\s+tratar/i.test(text.slice(0, 5000)) &&
    /dirigido\s+a/i.test(text.slice(0, 5000)) &&
    /objetivo\s+de\s+la\s+ac/i.test(text.slice(0, 5000)));
  console.log("isAsistencia:", isAsistencia);

  // 4. Test extracción de metadatos (mismo criterio de extractMetadataFromPlainText)
  const codeMatch = text.match(/c[oó]digo\s*:\s*([A-Z]{1,6}[-_]?\d{0,3}[A-Z0-9\-_]*)/i);
  const versionMatch = text.match(/versi[oó]n\s*:\s*(\d{1,3})/i);
  const dateMatch = text.match(/fecha\s+(?:de\s+vigencia|de\s+actualizaci[oó]n)\s*:\s*([\d]{1,2}\s+de\s+\w+\s+de\s+\d{4}|[\d]{1,2}[\/\-][\d]{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})/i);
  console.log("\n=== METADATOS ===");
  console.log("código:", codeMatch ? codeMatch[1] : "NO ENCONTRADO");
  console.log("versión:", versionMatch ? versionMatch[1] : "NO ENCONTRADO");
  console.log("fecha:", dateMatch ? dateMatch[1] : "NO ENCONTRADO");
}

main().catch((e) => { console.error(e); process.exit(1); });
