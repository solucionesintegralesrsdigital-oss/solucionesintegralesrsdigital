import fs from 'fs';

const file = fs.readFileSync('upload/Acta de Reunión CCL.docx');
const blob = new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
const fakeFile = new File([blob], 'Acta de Reunión CCL.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
const result = await parseTemplateFields(fakeFile);
console.log('=== EXTRACTED TEXT ===');
console.log(JSON.stringify(result.extractedText));
console.log('');
console.log('=== FIELDS DETECTED ===');
for (const f of result.fields) {
  console.log(`- [${f.type}] ${f.label}` + (f.columns ? ` (cols: ${f.columns.join(', ')})` : '') + (f.options ? ` (opts: ${f.options.join(', ')})` : ''));
}
console.log('');
console.log('=== WARNINGS ===');
for (const w of result.warnings) console.log('-', w);
