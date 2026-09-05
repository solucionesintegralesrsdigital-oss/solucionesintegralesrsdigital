import { parseTemplateFields } from '../src/lib/template-parser';
import * as fs from 'fs';

(async () => {
  const buffer = fs.readFileSync('/home/z/my-project/upload/Firmas de Reunión.docx');
  const file = new File([buffer], 'Firmas de Reunión.docx', {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const result = await parseTemplateFields(file);
  const tipoReunion = result.fields.find((f) =>
    f.label.toLowerCase().includes('tipo') && f.label.toLowerCase().includes('reunión')
  );
  console.log('Tipo de Reunión:', JSON.stringify(tipoReunion, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
