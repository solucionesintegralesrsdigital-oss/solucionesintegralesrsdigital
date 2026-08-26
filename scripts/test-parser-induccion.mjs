import fs from 'fs';

const file = fs.readFileSync('upload/FORMATO DE INDUCCION O REINDUCCION.docx');
const blob = new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
const fakeFile = new File([blob], 'FORMATO DE INDUCCION O REINDUCCION.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
const result = await parseTemplateFields(fakeFile);
console.log('=== FIELDS DETECTED ===');
for (const f of result.fields) {
  console.log(`- [${f.type}] ${f.label}` + (f.columns ? ` (cols: ${f.columns.join(', ')})` : '') + (f.options ? ` (opts: ${f.options.join(', ')})` : ''));
}
console.log('');
console.log('Total fields:', result.fields.length);
console.log('');
console.log('=== WARNINGS ===');
for (const w of result.warnings) console.log('-', w);
