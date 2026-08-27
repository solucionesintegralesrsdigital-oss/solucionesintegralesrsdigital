// Test del parser para Informe de actividades
import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';
import * as path from 'path';

(async () => {
  const filePath = '/home/z/my-project/upload/Informe de actividades.docx';
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], 'Informe de actividades.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  console.log('Parseando archivo:', file.name, 'size:', file.size);
  const result = await parseTemplateFields(file);
  console.log('--- Campos detectados ---');
  console.log('Total:', result.fields.length);
  for (const f of result.fields) {
    console.log(`  - [${f.type}] "${f.label}"${f.defaultValue ? ` (default: "${f.defaultValue.slice(0, 80)}...")` : ''}`);
  }
  console.log('--- Texto extraído (primeros 500 chars) ---');
  console.log(result.extractedText.slice(0, 500));
})().catch(e => { console.error(e); process.exit(1); });
