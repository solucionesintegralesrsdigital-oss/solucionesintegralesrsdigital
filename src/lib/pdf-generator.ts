// ============================================================
// Generador de archivo de envío (PDF con logo de empresa + datos)
// ============================================================
import type { Company, DocumentTemplate, FormSubmission } from "./types";

/** Devuelve el nombre de archivo amigable con timestamp */
export function buildSubmissionFileName(template: DocumentTemplate): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const safeName = template.name.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
  return `${safeName}_${stamp}.pdf`;
}

export type PdfLogoInfo = {
  /** data URL del logo: "data:image/png;base64,..." o "data:image/jpeg;base64,..." */
  dataUrl: string;
  /** Nombre de la empresa para el encabezado */
  companyName: string;
};

/**
 * Genera un PDF con:
 *  - Encabezado: logo de la empresa (si existe) + nombre + título del formato
 *  - Cuerpo: los campos diligenciados
 *  - Pie: DocFlow Móvil + fecha de generación
 */
export function generateSubmissionPdf(
  template: DocumentTemplate,
  submission: FormSubmission,
  options?: { company?: { name: string; logoDataUrl: string | null } | null }
): { content: string; dataUrl: string } {
  const now = new Date(submission.createdAt);

  // Construir las líneas del cuerpo
  const bodyLines: string[] = [];

  bodyLines.push(`Fecha: ${now.toLocaleString("es-CO")}`);
  if (template.description) {
    bodyLines.push("");
    bodyLines.push("Descripción:");
    bodyLines.push(template.description);
  }
  bodyLines.push("");
  bodyLines.push("INFORMACIÓN DILIGENCIADA");
  bodyLines.push("-".repeat(50));
  bodyLines.push("");

  for (const field of template.fields) {
    const value = submission.data[field.id] ?? "";
    const display = value && value.length > 0 ? value : "(sin diligenciar)";
    bodyLines.push(`${field.label}: ${display}`);
  }

  bodyLines.push("");
  bodyLines.push("-".repeat(50));
  bodyLines.push(`DocFlow Móvil — Generado el ${now.toLocaleString("es-CO")}`);

  // Logo de la empresa
  let logoInfo: { mime: "image/png" | "image/jpeg"; base64: string } | null = null;
  const companyLogoDataUrl = options?.company?.logoDataUrl ?? null;
  if (companyLogoDataUrl) {
    const parsed = parseDataUrlImage(companyLogoDataUrl);
    if (parsed) {
      logoInfo = parsed;
    }
  }
  const companyName = options?.company?.name ?? "";

  const pdf = buildPdf({
    title: template.name,
    companyName,
    bodyLines,
    logo: logoInfo,
  });

  return {
    content: pdf.base64,
    dataUrl: `data:application/pdf;base64,${pdf.base64}`,
  };
}

// ============================================================
// Utilidades
// ============================================================

function parseDataUrlImage(
  dataUrl: string
): { mime: "image/png" | "image/jpeg"; base64: string } | null {
  const m = dataUrl.match(/^data:(image\/(png|jpeg|jpg));base64,(.+)$/i);
  if (!m) return null;
  const ext = m[2].toLowerCase();
  const mime = ext === "png" ? "image/png" : "image/jpeg";
  return { mime, base64: m[3] };
}

function atobBinary(base64: string): Uint8Array {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ============================================================
// Constructor de PDF con logo en el encabezado
// ============================================================

type BuildPdfArgs = {
  title: string;
  companyName: string;
  bodyLines: string[];
  logo: { mime: "image/png" | "image/jpeg"; base64: string } | null;
};

/**
 * Codifica un string Latin-1 a Uint8Array (1 byte por char).
 * Acepta chars en 0x00-0xFF; cualquier char fuera de ese rango se reemplaza
 * por 0x3F ('?').
 */
function latin1ToBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i] = c > 0xff ? 0x3f : c;
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  // Implementación manual compatible con navegador y Node
  if (typeof btoa === "function") {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  // Node fallback
  return Buffer.from(bytes).toString("base64");
}

function buildPdf(args: BuildPdfArgs): { base64: string } {
  // Layout: A4 = 595 x 842 pt
  const pageWidth = 595;
  const pageHeight = 842;
  const marginLeft = 50;
  const marginRight = 50;
  const marginBottom = 50;
  const fontSize = 10;
  const lineHeight = 14;

  // ----- Sanitizar texto (Latin-1 + reemplazo) -----
  const sanitize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x00-\xFF]/g, "?")
      .replace(/\u00A0/g, " "); // NBSP → espacio normal (más seguro)

  const safeTitle = sanitize(args.title);
  const safeCompany = sanitize(args.companyName);
  const safeBody = args.bodyLines.map(sanitize);

  // ----- Dimensiones del logo -----
  const logoMaxSize = 80;
  let logoW = 0;
  let logoH = 0;
  let logoBytes: Uint8Array | null = null;
  let logoMime: "image/png" | "image/jpeg" | null = null;
  let logoDims: { w: number; h: number } | null = null;

  if (args.logo) {
    logoBytes = atobBinary(args.logo.base64);
    logoMime = args.logo.mime;
    logoDims = imageDimensions(logoBytes, args.logo.mime);
    if (logoDims) {
      const ratio = logoDims.w / logoDims.h;
      if (ratio >= 1) {
        logoW = logoMaxSize;
        logoH = logoMaxSize / ratio;
      } else {
        logoH = logoMaxSize;
        logoW = logoMaxSize * ratio;
      }
    } else {
      logoW = logoMaxSize;
      logoH = logoMaxSize;
    }
  }

  // Solo soportamos JPEG en este generador.
  // (PNG requeriría descomprimir el IDAT, fuera de scope.)
  const useLogo = !!(logoBytes && logoMime === "image/jpeg" && logoDims);

  // ----- Encabezado -----
  const headerTop = pageHeight - 40;
  const headerBottom = headerTop - Math.max(logoH, 36);
  const separatorY = headerBottom - 6;

  const headerLines: Array<{
    text: string;
    size: number;
    bold: boolean;
    x: number;
    y: number;
  }> = [];

  const textX = marginLeft + logoW + (logoW > 0 ? 15 : 0);

  if (safeCompany) {
    headerLines.push({ text: safeCompany, size: 14, bold: true, x: textX, y: headerTop });
    headerLines.push({ text: safeTitle, size: 11, bold: false, x: textX, y: headerTop - 18 });
  } else {
    headerLines.push({ text: safeTitle, size: 14, bold: true, x: textX, y: headerTop });
  }

  // ----- Paginación del cuerpo -----
  const linesPerPage = Math.floor(
    (separatorY - 20 - marginBottom) / lineHeight
  );

  // ----- Construir PDF como secuencia de bytes -----
  // Asignamos números de objeto:
  // 1: catalog
  // 2: pages
  // 3: font Helvetica
  // 4: font Helvetica-Bold
  // 5: (opcional) image XObject
  // 6+: page objects (2 per page: page + content)

  let nextObj = 1;
  const catalogNum = nextObj++;
  const pagesNum = nextObj++;
  const fontRegularNum = nextObj++;
  const fontBoldNum = nextObj++;
  let imageObjNum = 0;
  if (useLogo) {
    imageObjNum = nextObj++; // 5
  }

  // Partir cuerpo en páginas
  const pageBodies: string[][] = [];
  for (let i = 0; i < safeBody.length; i += linesPerPage) {
    pageBodies.push(safeBody.slice(i, i + linesPerPage));
  }
  if (pageBodies.length === 0) pageBodies.push([""]);

  // Asignar números de objeto a cada página y su contenido
  const pageObjNumbers: number[] = [];
  const contentObjNumbers: number[] = [];
  for (let i = 0; i < pageBodies.length; i++) {
    pageObjNumbers.push(nextObj++);
    contentObjNumbers.push(nextObj++);
  }

  // ----- Contenido de cada página (streams) -----
  const pageContents: Uint8Array[] = [];
  const pageRefs: string[] = [];

  for (let p = 0; p < pageBodies.length; p++) {
    const isFirst = p === 0;
    const pageBody = pageBodies[p];
    let stream = "";

    if (isFirst) {
      // Dibujar logo
      if (useLogo) {
        const x = marginLeft;
        const y = headerTop - logoH;
        stream += `q\n${logoW} 0 0 ${logoH} ${x} ${y} cm\n/Im1 Do\nQ\n`;
      }
      // Dibujar texto del encabezado
      stream += "BT\n";
      for (const hl of headerLines) {
        const font = hl.bold ? "/F2" : "/F1";
        const escaped = hl.text
          .replace(/\\/g, "\\\\")
          .replace(/\(/g, "\\(")
          .replace(/\)/g, "\\)");
        stream += `${font} ${hl.size} Tf\n${hl.x} ${hl.y} Td\n(${escaped}) Tj\n`;
      }
      stream += "ET\n";
      // Línea separadora
      stream += `0.5 w\n${marginLeft} ${separatorY} m ${pageWidth - marginRight} ${separatorY} l S\n`;
    }

    // Cuerpo
    const bodyStartY = isFirst ? separatorY - 20 : pageHeight - 50;
    stream += `BT\n/F1 ${fontSize} Tf\n${marginLeft} ${bodyStartY} Td\n${lineHeight} TL\n`;
    pageBody.forEach((line, li) => {
      const escaped = line
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)");
      if (li === 0) {
        stream += `(${escaped}) Tj\n`;
      } else {
        stream += `T*\n(${escaped}) Tj\n`;
      }
    });
    stream += "ET\n";

    pageContents.push(latin1ToBytes(stream));
    pageRefs.push(`${pageObjNumbers[p]} 0 R`);
  }

  // ----- Construir objetos PDF (todos como Uint8Array) -----
  const objectChunks: Uint8Array[] = [];
  const objectOffsets: number[] = []; // byte offset de cada objeto (indexado por número de objeto)
  // Inicializamos con nulls; llenaremos según vayamos agregando
  for (let i = 0; i < nextObj; i++) objectOffsets.push(0);

  function addObject(num: number, bytes: Uint8Array) {
    objectOffsets[num] = 0; // se calculará después
    objectChunks.push(bytes);
  }

  // Cabecera
  const header = latin1ToBytes("%PDF-1.4\n");

  // Catalog
  addObject(
    catalogNum,
    latin1ToBytes(
      `${catalogNum} 0 obj\n<< /Type /Catalog /Pages ${pagesNum} 0 R >>\nendobj\n`
    )
  );

  // Pages (sin kids aún — los agregaremos al final)
  // Lo reservamos con placeholder
  const pagesObjIndex = objectChunks.length;
  objectChunks.push(new Uint8Array(0)); // placeholder
  objectOffsets[pagesNum] = 0;

  // Fonts
  addObject(
    fontRegularNum,
    latin1ToBytes(
      `${fontRegularNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`
    )
  );
  addObject(
    fontBoldNum,
    latin1ToBytes(
      `${fontBoldNum} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n`
    )
  );

  // Image XObject
  if (useLogo && logoBytes && logoDims) {
    const header = `<< /Type /XObject /Subtype /Image /Width ${logoDims.w} /Height ${logoDims.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`;
    const footer = "\nendstream\nendobj\n";
    const objHeader = latin1ToBytes(`${imageObjNum} 0 obj\n`);
    addObject(
      imageObjNum,
      concatBytes([objHeader, latin1ToBytes(header), logoBytes, latin1ToBytes(footer)])
    );
  }

  // Page objects + content streams
  for (let p = 0; p < pageBodies.length; p++) {
    const pn = pageObjNumbers[p];
    const cn = contentObjNumbers[p];
    const content = pageContents[p];
    const resources = `<< /Font << /F1 ${fontRegularNum} 0 R /F2 ${fontBoldNum} 0 R >> ${
      p === 0 && useLogo ? `/XObject << /Im1 ${imageObjNum} 0 R >>` : ""
    } >>`;
    addObject(
      pn,
      latin1ToBytes(
        `${pn} 0 obj\n<< /Type /Page /Parent ${pagesNum} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources ${resources} /Contents ${cn} 0 R >>\nendobj\n`
      )
    );
    addObject(
      cn,
      concatBytes([
        latin1ToBytes(`${cn} 0 obj\n<< /Length ${content.length} >>\nstream\n`),
        content,
        latin1ToBytes("\nendstream\nendobj\n"),
      ])
    );
  }

  // ----- Reemplazar el placeholder de Pages con el contenido real -----
  const pagesObjStr = `${pagesNum} 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(" ")}] /Count ${pageBodies.length} >>\nendobj\n`;
  objectChunks[pagesObjIndex] = latin1ToBytes(pagesObjStr);

  // ----- Calcular offsets reales de cada objeto -----
  let cursor = header.length;
  // Sabemos que objectChunks[i] corresponde al i-ésimo objeto agregado.
  // Necesitamos mapear el orden de inserción al número de objeto.
  // Para simplicidad, recorremos en orden de número de objeto:
  // catalog(1), pages(2), fonts(3,4), [image(5)], pages...
  // Pero los agregamos en orden: catalog, [pages placeholder], fonts, [image], pages...
  // Eso coincide con el orden numérico. Verifiquemos:
  // - addObject(catalogNum=1, ...)  → chunks[0]
  // - pagesObjIndex = 1              → chunks[1]
  // - addObject(fontRegularNum=3,…)  → chunks[2]
  // - addObject(fontBoldNum=4,…)     → chunks[3]
  // - if image: addObject(imageObjNum=5,…) → chunks[4]
  // - then pages: addObject(pageObjNumbers[0]=6or5, ...) → chunks[5or4]
  //   etc.
  // El orden de `objectChunks` es exactamente el orden numérico de los objetos.

  // Calculamos el offset de cada chunk en orden
  const offsetsByChunk: number[] = [];
  for (let i = 0; i < objectChunks.length; i++) {
    offsetsByChunk.push(cursor);
    cursor += objectChunks[i].length;
  }

  // Mapeo chunkIndex → número de objeto
  // Como agregamos en orden 1, 2, 3, 4, [5], 6, 7, 8, 9, ...
  // el chunk i corresponde al objeto (i+1) para los primeros, pero las páginas
  // están en el orden pageObjNumbers que es estrictamente creciente.
  // Verifiquemos el mapeo simplemente enumerando:
  //  chunk 0 → catalogNum (1)
  //  chunk 1 → pagesNum (2)
  //  chunk 2 → fontRegularNum (3)
  //  chunk 3 → fontBoldNum (4)
  //  chunk 4 → imageObjNum (5) si existe, else primera página
  //  chunk 5+ → páginas
  // Esto da una correspondencia 1:1 entre chunkIndex+1 = objectNum
  // (siempre y cuando no haya saltos, que no los hay).

  // ----- Construir xref -----
  const maxObj = nextObj; // último número de objeto + 1
  let xrefStr = `xref\n0 ${maxObj}\n0000000000 65535 f \n`;
  for (let n = 1; n < maxObj; n++) {
    // El chunk correspondiente al objeto n es (n-1)
    const off = offsetsByChunk[n - 1] ?? 0;
    xrefStr += String(off).padStart(10, "0") + " 00000 n \n";
  }
  const xrefOffset = cursor;
  xrefStr += `trailer\n<< /Size ${maxObj} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  // ----- Concatenar todo -----
  const finalBytes = concatBytes([
    header,
    ...objectChunks,
    latin1ToBytes(xrefStr),
  ]);

  const base64 = bytesToBase64(finalBytes);
  return { base64 };
}

// ============================================================
// Decodificación de dimensiones de imagen
// ============================================================

function imageDimensions(
  bytes: Uint8Array,
  mime: "image/png" | "image/jpeg"
): { w: number; h: number } | null {
  if (mime === "image/png") {
    // PNG signature: 8 bytes, luego IHDR chunk: 4 bytes length, 4 bytes "IHDR", 4 bytes width, 4 bytes height
    if (bytes.length < 24) return null;
    if (
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    )
      return null;
    const w = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
    const h = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
    return { w, h };
  }
  if (mime === "image/jpeg") {
    // JPEG: buscar marcadores SOFx (0xFF 0xC0..0xCF, excepto C4, C8, CC)
    let i = 2; // después del SOI (0xFF 0xD8)
    while (i < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      i += 2;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        // SOF: 2 bytes length, 1 byte precision, 2 bytes height, 2 bytes width
        if (i + 7 > bytes.length) return null;
        const h = (bytes[i + 3] << 8) | bytes[i + 4];
        const w = (bytes[i + 5] << 8) | bytes[i + 6];
        return { w, h };
      }
      // Otro marcador: leer length y saltar
      if (i + 2 > bytes.length) return null;
      const len = (bytes[i] << 8) | bytes[i + 1];
      i += len;
    }
  }
  return null;
}
