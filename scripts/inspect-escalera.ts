// Extract text from "FORMATO INSPECCION - ESCALERA.docx"
import mammoth from 'mammoth';
import * as fs from 'fs';

const filePath = '/home/z/my-project/upload/FORMATO INSPECCION - ESCALERA.docx';

(async () => {
  const buffer = fs.readFileSync(filePath);
  const result = await mammoth.extractRawText({ buffer });
  const text = result.value;

  console.log('=== TEXTO COMPLETO ===');
  console.log('Length:', text.length);
  console.log('---');
  console.log(text);
})().catch(e => { console.error(e); process.exit(1); });
