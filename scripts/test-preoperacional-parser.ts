// Test del parser para Formato preoperacional EPP Y EPCC
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/Formato preoperacional EPP Y EPCC.xlsx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'Formato preoperacional EPP Y EPCC.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.placeholder ? ` (ph: "${f.placeholder}")` : ''}${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 100)}...")` : ''}`);
  }
  console.log('--- Texto extraído (primeros 1000 chars) ---');
  console.log(result.extractedText.slice(0, 1000));
})().catch(e => { console.error(e); process.exit(1); });
