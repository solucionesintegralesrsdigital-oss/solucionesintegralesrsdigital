// Test del parser para INSPECCION PREOPERACIONAL DE VEHICULOS
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/INSPECCION PREOPERACIONAL DE VEHICULOS.xlsx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'INSPECCION PREOPERACIONAL DE VEHICULOS.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.placeholder ? ` (ph: "${f.placeholder}")` : ''}${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 80)}...")` : ''}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
