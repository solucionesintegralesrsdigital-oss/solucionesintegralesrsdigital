// Test del parser para Firmas de Reunión
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/Firmas de Reunión.docx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'Firmas de Reunión.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.columns ? ` (cols: ${JSON.stringify(f.columns)})` : ''}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
