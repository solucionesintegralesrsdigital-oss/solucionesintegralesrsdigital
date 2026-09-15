// Test del parser para Socialización infografía
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/Socialización infografia.docx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'Socialización infografia.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.columns ? ` (cols: ${JSON.stringify(f.columns)})` : ''}${f.placeholder ? ` (ph: "${f.placeholder}")` : ''}${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 100)}...")` : ''}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
