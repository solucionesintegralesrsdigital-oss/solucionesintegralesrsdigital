import fs from 'fs';

async function testDoc(relPath, label) {
  const file = fs.readFileSync(relPath);
  const blob = new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const fakeFile = new File([blob], label, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
  const result = await parseTemplateFields(fakeFile);
  console.log(`\n=== ${label} ===`);
  for (const f of result.fields) {
    console.log(`- [${f.type}] ${f.label}` + (f.columns ? ` (cols: ${f.columns.join(', ')})` : '') + (f.options ? ` (opts: ${f.options.join(' / ')})` : ''));
  }
  console.log(`Total: ${result.fields.length} fields`);
}

await testDoc('upload/FORMATO DE ASISTENCIA GENERAL.docx', 'FORMATO DE ASISTENCIA GENERAL.docx');
await testDoc('upload/Acta de Reunión CCL.docx', 'Acta de Reunión CCL.docx');
