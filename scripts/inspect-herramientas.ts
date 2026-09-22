// Inspect "Inspección herramientas manuales.xlsx" + extract embedded images
import * as XLSX from 'xlsx';
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';

const filePath = '/home/z/my-project/upload/Inspección herramientas manuales.xlsx';

(async () => {
  // 1. Extract text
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

  // 2. Extract images
  console.log('\n=== Images in XLSX ===');
  const zip = await JSZip.loadAsync(buffer);
  const imageFiles = Object.keys(zip.files).filter((f) => f.startsWith('xl/media/'));
  console.log(`Found ${imageFiles.length} images:`);
  for (const imgPath of imageFiles) {
    const imgData = await zip.files[imgPath].async('base64');
    const ext = path.extname(imgPath).slice(1).toLowerCase();
    const dataUrl = `data:image/${ext === 'jpeg' ? 'jpg' : ext};base64,${imgData}`;
    console.log(`  ${imgPath}: ${imgData.length} bytes (dataUrl length: ${dataUrl.length})`);
  }

  // 3. Check drawing relationships (to map images to cells/sheets)
  console.log('\n=== Drawing relationships ===');
  const drawingFiles = Object.keys(zip.files).filter((f) => f.includes('drawing') && f.endsWith('.xml'));
  for (const drf of drawingFiles) {
    console.log(`\n--- ${drf} ---`);
    const content = await zip.files[drf].async('string');
    // Print first 2000 chars
    console.log(content.slice(0, 2000));
  }
})().catch(e => { console.error(e); process.exit(1); });
