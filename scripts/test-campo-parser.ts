// Test del parser para INSPECCIONES EN CAMPO
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const filePath = '/home/z/my-project/upload/INSPECCIONES EN CAMPO.xlsx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'INSPECCIONES EN CAMPO.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.placeholder ? ` (ph: "${f.placeholder}")` : ''}${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 80)}...")` : ''}${f.columns ? ` (cols: ${JSON.stringify(f.columns)})` : ''}${f.topicRevisadoOptions ? ` (opts: ${JSON.stringify(f.topicRevisadoOptions)})` : ''}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
