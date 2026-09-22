// Map each image to its row (which tool it represents) and extract data URLs
import JSZip from 'jszip';
import * as fs from 'fs';
import * as path from 'path';

const filePath = '/home/z/my-project/upload/Inspección herramientas manuales.xlsx';

(async () => {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);

  // Parse drawing1.xml to get rId → row mapping
  const drawingXml = await zip.files['xl/drawings/drawing1.xml'].async('string');
  // Match all <xdr:twoCellAnchor> blocks and extract rId + from row
  const anchorRegex = /<xdr:twoCellAnchor[^>]*>[\s\S]*?<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>[\s\S]*?<\/xdr:from>[\s\S]*?r:embed="([^"]+)"/g;
  let match;
  const imagesByRow: { row: number; rId: string }[] = [];
  while ((match = anchorRegex.exec(drawingXml)) !== null) {
    imagesByRow.push({ row: parseInt(match[1], 10), rId: match[2] });
  }
  // Sort by row
  imagesByRow.sort((a, b) => a.row - b.row);
  console.log(`Found ${imagesByRow.length} image anchors:`);
  for (const img of imagesByRow) {
    console.log(`  row ${img.row} (Excel row ${img.row + 1}): ${img.rId}`);
  }

  // Parse drawing1.xml.rels to get rId → image file
  const relsXml = await zip.files['xl/drawings/_rels/drawing1.xml.rels'].async('string');
  const relRegex = /<Relationship Id="([^"]+)"[^>]*Target="([^"]+)"/g;
  const relMap: { [rId: string]: string } = {};
  let relMatch;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    relMap[relMatch[1]] = relMatch[2].replace('../', 'xl/');
  }

  // Tool names (from the XLSX, rows 13-53 = tools 1-41)
  const toolNames = [
    'ZUNCHADORA', 'ENSUNCHADORA', 'PINZA VOLTIAMPERIMETRICA', 'ROTOMARTILLO',
    'TALADRO', 'PULIDORA', 'EQUIPO SOLDADURA', 'SEGUETA', 'PISTOLA PORTASILICONA',
    'CORTAFRIO', 'JUEGO LLAVES ALLEN', 'PINZAS', 'LLAVE DE EXPANSION', 'RATCHET',
    'MARTILLO', 'CEPILLO DE ACERO LATONADO', 'DESTORNILLADOR DE ESTRIAS',
    'DESTORNILLADOR DE PALA', 'LIMA TRIANGULAR', 'PINZA PUNTA AGUDA', 'TIJERAS',
    'LINTERNA MINERA', 'ALICATE', 'PERILLERO', 'DADO 9 MM', 'DADO 16 MM',
    'DADO # 15/16', 'DADO # 13', 'DADO # 3/4', 'DADO # 24', 'LLAVE MIXTA #13',
    'LLAVE MIXTA #14', 'LLAVE MIXTA #24', 'LLAVE MIXTA # 15/16', 'LLAVE MIXTA # 19',
    'LLAVE MIXTA # 9/16', 'LLAVE MIXTA # 3/4', 'LLAVE MIXTA # 10', 'LLAVE MIXTA # 12',
    'LLAVE MIXTA # 17', 'MANILA DE 10 M',
  ];

  // Extract images and map to tools
  console.log('\n=== Image → Tool mapping ===');
  const toolImages: { name: string; dataUrl: string }[] = [];
  let toolIdx = 0;
  for (const img of imagesByRow) {
    // row 12 (0-indexed) = Excel row 13 = tool 1
    // row 13 = Excel row 14 = tool 2, etc.
    if (img.row >= 12 && img.row < 12 + toolNames.length) {
      toolIdx = img.row - 12;
      const toolName = toolNames[toolIdx];
      const imagePath = relMap[img.rId];
      if (imagePath) {
        const imgData = await zip.files[imagePath].async('base64');
        const ext = path.extname(imagePath).slice(1).toLowerCase();
        const dataUrl = `data:image/${ext === 'jpeg' ? 'jpg' : ext};base64,${imgData}`;
        toolImages.push({ name: toolName, dataUrl });
        console.log(`  ${toolIdx + 1}. ${toolName}: ${imagePath} (rId ${img.rId})`);
      }
    }
  }
  console.log(`\nTotal tool images: ${toolImages.length}`);

  // Save as JSON for use in the parser
  const outputPath = '/home/z/my-project/scripts/herramientas-images.json';
  // We'll save the mapping without the full dataUrls (too big)
  const summary = toolImages.map((t) => ({ name: t.name, dataUrlLength: t.dataUrl.length }));
  fs.writeFileSync(outputPath, JSON.stringify(summary, null, 2));
  console.log(`Summary saved to ${outputPath}`);
})();
