// Extract text from "INSPECCION PREOPERACIONAL DE VEHICULOS.xlsx"
import * as XLSX from 'xlsx';
import * as fs from 'fs';

const filePath = '/home/z/my-project/upload/INSPECCION PREOPERACIONAL DE VEHICULOS.xlsx';

const buffer = fs.readFileSync(filePath);
const workbook = XLSX.read(buffer, { type: 'buffer' });
console.log('Sheets:', workbook.SheetNames);
for (const sheetName of workbook.SheetNames) {
  console.log(`\n=== Sheet: ${sheetName} ===`);
  const sheet = workbook.Sheets[sheetName];
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const cells = row.map((c) => String(c ?? '').trim()).filter((c) => c !== '');
    if (cells.length === 0) continue;
    console.log(`<fila ${i + 1}>: ${cells.join(' | ')}`);
  }
}
