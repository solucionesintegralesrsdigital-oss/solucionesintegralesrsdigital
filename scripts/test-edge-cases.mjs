// Test the new helper functions directly
const mod = await import('../src/lib/template-parser.ts');

// We can't access internal functions directly, so let's test by creating
// synthetic files. Instead, just test by feeding text content via a .txt file.

import fs from 'fs';

function makeTxtFile(content, name = 'test.txt') {
  const blob = new Blob([content], { type: 'text/plain' });
  return new File([blob], name, { type: 'text/plain' });
}

async function test(name, content) {
  const file = makeTxtFile(content, name);
  const result = await mod.parseTemplateFields(file);
  console.log(`\n=== ${name} ===`);
  for (const f of result.fields) {
    console.log(`- [${f.type}] ${f.label}` + (f.columns ? ` (cols: ${f.columns.join(', ')})` : '') + (f.options ? ` (opts: ${f.options.join(', ')})` : ''));
  }
}

// Test 1: Single participant group
await test('single-group.txt', `
ACTA DE REUNIÓN

Tipo de reunión:

Fecha:

Hora inicio:

PARTICIPANTES EN LA REUNIÓN
Miembros del Comité

Firma: Firma:
Nombre: Nombre:
Cargo: Cargo:

Firma: Firma:
Nombre: Nombre:
Cargo: Cargo:
`);

// Test 2: No participant group (just regular fields)
await test('no-participants.txt', `
FORMATO DE INSPECCIÓN

Fecha:
Hora:
Lugar:
Responsable:
`);

// Test 3: A line with single label and content (should NOT be a grid)
await test('single-label-with-content.txt', `
Cargo: Supervisor
Nombre: Juan Pérez
Firma: Juan Pérez
`);

// Test 4: A line with 2 different participant labels (grid with 2 columns)
await test('two-different-labels.txt', `
PARTICIPANTES
Nombre: Apellido:
Cargo: Cargo:
Firma: Firma:
`);

// Test 5: Mixed non-participant labels (should NOT be a grid)
await test('mixed-labels.txt', `
Hola: Mundo: Test:
`);

// Test 6: Repeated structure but with non-participant first label
await test('non-participant-first.txt', `
Color: Color:
Tamaño: Tamaño:
`);
