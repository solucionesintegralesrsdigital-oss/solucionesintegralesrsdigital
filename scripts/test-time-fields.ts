// Test específico: Hora inicio, Hora final, Hora inicial, Hora finalización
import { parseTemplateFields } from "../src/lib/template-parser";

async function main() {
  const text = `Formato
Fecha:
Hora inicio:
Hora final:
Hora inicial:
Hora de finalización:
Hora:
Tiempo:
Tiempo inicio:
Tiempo final:`;

  const file = new File([text], "test.txt", { type: "text/plain" });
  const result = await parseTemplateFields(file);

  console.log("Detected fields:");
  for (const f of result.fields) {
    console.log(`  - ${f.label.padEnd(25)} → ${f.type}`);
  }

  const checks: Array<{ label: string; expected: string }> = [
    { label: "Hora inicio", expected: "time" },
    { label: "Hora final", expected: "time" },
    { label: "Hora inicial", expected: "time" },
    { label: "Hora de finalización", expected: "time" },
    { label: "Hora", expected: "time" },
    { label: "Tiempo", expected: "time" },
    { label: "Tiempo inicio", expected: "time" },
    { label: "Tiempo final", expected: "time" },
  ];

  console.log("\nVerificaciones:");
  let ok = 0;
  let fail = 0;
  for (const c of checks) {
    const f = result.fields.find(
      (x) => x.label.toLowerCase() === c.label.toLowerCase()
    );
    if (!f) {
      console.log(`  ✗ NO ENCONTRADO: "${c.label}"`);
      fail++;
      continue;
    }
    if (f.type === c.expected) {
      console.log(`  ✓ "${c.label}" → ${f.type}`);
      ok++;
    } else {
      console.log(`  ✗ "${c.label}" → ${f.type} (esperado: ${c.expected})`);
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
