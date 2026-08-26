import fs from 'fs';

const file = fs.readFileSync('upload/FORMATO DE INDUCCION O REINDUCCION.docx');
const blob = new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
const fakeFile = new File([blob], 'FORMATO DE INDUCCION O REINDUCCION.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });

const { parseTemplateFields } = await import('../src/lib/template-parser.ts');
const result = await parseTemplateFields(fakeFile);

// Find "Plan de Emergencia" in the extracted text and print surrounding lines
const lines = result.extractedText.split("\n");
const idx = lines.findIndex(l => l.trim() === "Plan de Emergencia");
console.log('=== Lines around "Plan de Emergencia" (idx=' + idx + ') ===');
for (let j = Math.max(0, idx - 3); j < Math.min(lines.length, idx + 8); j++) {
  console.log(`  [${j}] ${JSON.stringify(lines[j])}`);
}
