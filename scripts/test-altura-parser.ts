// Test del parser para INSPECCIÓN EQUIPOS DE ALTURA
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/INSPECCIÓN EQUIPOS DE ALTURA.xlsx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'INSPECCIÓN EQUIPOS DE ALTURA.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.placeholder ? ` (ph: "${f.placeholder}")` : ''}${f.columns ? ` (cols: ${JSON.stringify(f.columns)})` : ''}${f.topicRevisadoOptions ? ` (opts: ${JSON.stringify(f.topicRevisadoOptions)})` : ''}${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 80)}...")` : ''}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
