import fs from 'fs';

const file = fs.readFileSync('scripts/sample-template.pdf');
const blob = new Blob([file], { type: 'application/pdf' });
const fakeFile = new File([blob], 'sample-template.pdf', { type: 'application/pdf' });

const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
const result = await parseTemplateFields(fakeFile);
console.log('=== sample-template.pdf ===');
for (const f of result.fields) {
  console.log(`- [${f.type}] ${f.label}` + (f.columns ? ` (cols: ${f.columns.join(', ')})` : '') + (f.options ? ` (opts: ${f.options.join(' / ')})` : ''));
}
console.log(`Total: ${result.fields.length} fields`);
