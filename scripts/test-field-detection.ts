// Quick verification of inferType for responsable / hora / firma
import { parseTemplateFields } from "../src/lib/template-parser";

async function main() {
  // Simular un archivo de texto con varios campos
  const text = `Formato de inspección
Fecha:
Hora inicio:
Hora fin:
Responsable de actividad:
Firma del responsable:
Descripción:
Correo electrónico:
Teléfono:
Empresa:
N°:
Nombre y Apellido:
Cédula:
Cargo:`;

  const file = new File([text], "test.txt", { type: "text/plain" });
  const result = await parseTemplateFields(file);

  console.log("Source:", result.source);
  console.log("Warnings:", result.warnings);
  console.log("Detected fields:");
  for (const f of result.fields) {
    console.log(`  - ${f.label.padEnd(35)} → ${f.type}`);
  }

  // Verificaciones específicas
  const checks: Array<{ label: string; expected: string }> = [
    { label: "Hora inicio", expected: "time" },
    { label: "Hora fin", expected: "time" },
    { label: "Responsable de actividad", expected: "textarea" },
    { label: "Firma del responsable", expected: "signature" },
    { label: "Descripción", expected: "textarea" },
    { label: "Correo electrónico", expected: "email" },
    { label: "Teléfono", expected: "tel" },
    { label: "Empresa", expected: "company" },
    { label: "Fecha", expected: "date" },
  ];

  console.log("\nVerificaciones:");
  let ok = 0;
  let fail = 0;
  for (const c of checks) {
    const f = result.fields.find(
      (x) => x.label.toLowerCase().includes(c.label.toLowerCase())
    );
    if (!f) {
      console.log(`  ✗ NO ENCONTRADO: "${c.label}"`);
      fail++;
      continue;
    }
    if (f.type === c.expected) {
      console.log(`  ✓ "${c.label}" → ${f.type} (esperado: ${c.expected})`);
      ok++;
    } else {
      console.log(
        `  ✗ "${c.label}" → ${f.type} (esperado: ${c.expected})`
      );
      fail++;
    }
  }
  console.log(`\nResultado: ${ok}/${ok + fail} correctos`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
