// Test de integración del bloque Asistencia en template-parser.ts.
// Emula el entorno del navegador (crypto.randomUUID) y ejecuta el parser real.
const fs = require("fs");

// Polyfill crypto.randomUUID (Node < 19)
if (!globalThis.crypto?.randomUUID) {
  globalThis.crypto = {
    ...globalThis.crypto,
    randomUUID: () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    }),
  };
}

async function main() {
  // Cargar el módulo TS compilado on-the-fly con ts-node si existe,
  // si no, usar un enfoque de transpilación manual con esbuild.
  const { parseTemplateFields } = await loadParser();
  const buf = fs.readFileSync("/home/z/my-project/upload/Formato de asistencia a formación.docx");
  const file = new File([buf], "Formato de asistencia a formación.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
  const result = await parseTemplateFields(file);
  console.log("=== CAMPOS GENERADOS ===");
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.columns ? ` cols=[${f.columns.join(", ")}]` : ""}${f.maxImages ? ` maxImages=${f.maxImages}` : ""}`);
  }
  console.log(`\nTotal: ${result.fields.length} campos`);

  // Validaciones
  const labels = result.fields.map((f) => f.label);
  const checks = [
    ["Tipo de actividad", "activity"],
    ["Tema a tratar", "text"],
    ["Temática", "text"],
    ["Dirigido a", "text"],
    ["Lugar", "text"],
    ["Responsable de actividad", "text"],
    ["Fecha", "date"],
    ["Hora inicio", "time"],
    ["Hora fin", "time"],
    ["Firma del responsable", "signature"],
    ["Objetivo de la actividad", "textarea"],
    ["Asistencia", "participants"],
    ["Soportes (fotos)", "image-gallery"],
  ];
  let ok = true;
  for (const [label, type] of checks) {
    const found = result.fields.find((f) => f.label === label && f.type === type);
    if (!found) {
      console.error(`FALTA: "${label}" (${type})`);
      ok = false;
    }
  }
  // No debe haber duplicados
  const dupLabels = labels.filter((l, i) => labels.indexOf(l) !== i);
  if (dupLabels.length > 0) {
    console.error("DUPLICADOS:", dupLabels);
    ok = false;
  }
  // No debe haber campos sueltos FOTO/SOPORTES/FIRMA
  const spurious = labels.filter((l) =>
    /^(SOPORTES|FOTO\s*\d*|FIRMA)$/i.test(l.trim())
  );
  if (spurious.length > 0) {
    console.error("ESPURIOS:", spurious);
    ok = false;
  }
  console.log(ok ? "\n✅ VALIDACIÓN OK" : "\n❌ VALIDACIÓN FALLÓ");
  if (!ok) process.exit(1);
}

async function loadParser() {
  // El parser fue compilado a /tmp/parser_build por run_parser_test.sh
  // (tsc --module commonjs). Sus imports dinámicos de mammoth/xlsx se
  // resuelven contra node_modules del proyecto.
  const mod = require("/tmp/parser_build/template-parser.js");
  return mod;
}

main().catch((e) => { console.error(e); process.exit(1); });
