// ============================================================
// Generador de archivo de envío (PDF con logo de empresa + datos)
// ============================================================
import type { Company, DocumentTemplate, FormSubmission } from "./types";

/** Devuelve el nombre de archivo amigable con timestamp.
 *
 * Si se pasa `customName`, se usa ese nombre como base (útil para
 * plantillas como "Informe de actividades" donde el usuario diligencia
 * un campo "Nombre del informe" específico).
 * Si no, se usa `template.name` con timestamp.
 */
export function buildSubmissionFileName(
  template: DocumentTemplate,
  customName?: string
): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  const baseRaw = (customName && customName.trim().length > 0) ? customName.trim() : template.name;
  const safeName = baseRaw.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 80);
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
 *    - Los campos tipo "signature" se embeben como imágenes JPEG en el cuerpo.
 *    - Los campos tipo "image" (fotos) se embeben como imágenes JPEG en el cuerpo.
 *    - El resto se imprime como texto "Etiqueta: valor".
 *  - Pie: R&S DIGITAL + fecha de generación
 *
 * ASÍNCRONA porque necesita cargar las firmas/fotos (Image.onload) para
 * dibujarlas en un canvas con fondo blanco y exportarlas como JPEG.
 */
export async function generateSubmissionPdf(
  template: DocumentTemplate,
  submission: FormSubmission,
  options?: { company?: { name: string; logoDataUrl: string | null } | null }
): Promise<{ content: string; dataUrl: string }> {
  const now = new Date(submission.createdAt);

  // Construir las líneas del cuerpo y la lista de imágenes embebidas (firmas)
  const bodyLines: string[] = [];
  // Cada entrada: { label, pngBase64, width, height (px de la imagen original) }
  const signatures: Array<{
    label: string;
    pngBase64: string;
    width: number;
    height: number;
  }> = [];
  // Fotos (campos tipo "image"): se embeben como JPEG en página de ANEXOS.
  // Cada entrada ya está en formato JPEG listo para embeber.
  const photos: Array<{
    label: string;
    jpegBase64: string;
    width: number;
    height: number;
  }> = [];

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

    // --- Tabla de participantes ---
    if (field.type === "participants") {
      const columns = field.columns ?? [];
      const rows = parseParticipantsForPdf(value);
      bodyLines.push(`${field.label}:`);
      if (rows.length === 0) {
        bodyLines.push("  (sin participantes)");
      } else {
        rows.forEach((row, idx) => {
          bodyLines.push(`  Participante ${idx + 1}:`);
          for (const col of columns) {
            const cellVal = row[col] ?? "";
            const isSignature = /firma|rubrica|r\u00fabrica|signature/i.test(col);
            if (isSignature) {
              const m = cellVal.match(/^data:image\/png;base64,(.+)$/);
              if (m) {
                const pngBase64 = m[1];
                const dims = pngDimensions(pngBase64);
                if (dims) {
                  signatures.push({
                    label: `${field.label} - Participante ${idx + 1} - ${col}`,
                    pngBase64,
                    width: dims.width,
                    height: dims.height,
                  });
                  bodyLines.push(`    ${col}: (firma adjunta abajo)`);
                } else {
                  bodyLines.push(`    ${col}: (firma inv\u00e1lida)`);
                }
              } else {
                bodyLines.push(
                  `    ${col}: ${cellVal && cellVal.length > 0 ? cellVal : "(sin firmar)"}`
                );
              }
            } else {
              bodyLines.push(
                `    ${col}: ${cellVal && cellVal.length > 0 ? cellVal : "(sin diligenciar)"}`
              );
            }
          }
        });
      }
      bodyLines.push("");
      continue;
    }

    // --- Firma simple (campo de tipo signature) ---
    if (field.type === "signature") {
      // ¿Es un data URL PNG?
      const m = value.match(/^data:image\/png;base64,(.+)$/);
      if (m) {
        const pngBase64 = m[1];
        const dims = pngDimensions(pngBase64);
        if (dims) {
          signatures.push({
            label: field.label,
            pngBase64,
            width: dims.width,
            height: dims.height,
          });
          bodyLines.push(`${field.label}: (firma adjunta abajo)`);
        } else {
          bodyLines.push(`${field.label}: (firma inválida)`);
        }
      } else {
        bodyLines.push(
          `${field.label}: ${value && value.length > 0 ? value : "(sin firmar)"}`
        );
      }
    } else if (field.type === "image") {
      // --- Foto / imagen (campo de tipo image) ---
      // El ImageUploader siempre produce JPEG, pero aceptamos PNG también.
      const parsed = parseDataUrlImage(value);
      if (parsed) {
        // Si es PNG, convertir a JPEG con fondo blanco (las fotos
        // normalmente ya son JPEG y no necesitan conversión, pero por
        // robustez lo manejamos).
        if (parsed.mime === "image/png") {
          const pngDims = pngDimensions(parsed.base64);
          if (pngDims) {
            const jpeg = await pngToJpegOnWhite(
              parsed.base64,
              pngDims.width,
              pngDims.height
            );
            if (jpeg) {
              photos.push({
                label: field.label,
                jpegBase64: jpeg.base64,
                width: jpeg.width,
                height: jpeg.height,
              });
              bodyLines.push(`${field.label}: (foto adjunta abajo)`);
            } else {
              bodyLines.push(`${field.label}: (foto inválida)`);
            }
          } else {
            bodyLines.push(`${field.label}: (foto inválida)`);
          }
        } else {
          // JPEG: usar directamente, pero re-escalar si es muy grande.
          const bytes = atobBinary(parsed.base64);
          const dims = imageDimensions(bytes, "image/jpeg");
          if (dims) {
            const scaled = await jpegScaleIfNeeded(
              parsed.base64,
              dims.w,
              dims.h
            );
            if (scaled) {
              photos.push({
                label: field.label,
                jpegBase64: scaled.base64,
                width: scaled.width,
                height: scaled.height,
              });
              bodyLines.push(`${field.label}: (foto adjunta abajo)`);
            } else {
              // Si no se pudo escalar, usar el original tal cual.
              photos.push({
                label: field.label,
                jpegBase64: parsed.base64,
                width: dims.w,
                height: dims.h,
              });
              bodyLines.push(`${field.label}: (foto adjunta abajo)`);
            }
          } else {
            bodyLines.push(`${field.label}: (foto inválida)`);
          }
        }
      } else {
        bodyLines.push(
          `${field.label}: ${value && value.length > 0 ? value : "(sin foto)"}`
        );
      }
    } else {
      const display = value && value.length > 0 ? value : "(sin diligenciar)";
      bodyLines.push(`${field.label}: ${display}`);
    }
  }

  bodyLines.push("");
  bodyLines.push("-".repeat(50));
  bodyLines.push(`R&S DIGITAL — Generado el ${now.toLocaleString("es-CO")}`);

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

  // Convertir firmas PNG a JPEG con fondo blanco (para embeber en PDF).
  // Necesitamos cargar cada PNG en un Image y dibujarlo en un canvas.
  const signatureImages: Array<{
    label: string;
    jpegBase64: string;
    width: number;
    height: number;
  }> = [];
  for (const sig of signatures) {
    const jpeg = await pngToJpegOnWhite(
      sig.pngBase64,
      sig.width,
      sig.height
    );
    if (jpeg) {
      signatureImages.push({
        label: sig.label,
        jpegBase64: jpeg.base64,
        width: jpeg.width,
        height: jpeg.height,
      });
    }
  }

  const pdf = buildPdf({
    title: template.name,
    companyName,
    bodyLines,
    logo: logoInfo,
    signatures: signatureImages,
    photos,
  });

  return {
    content: pdf.base64,
    dataUrl: `data:application/pdf;base64,${pdf.base64}`,
  };
}

// ============================================================
// Utilidades
// ============================================================

/** Parsea el valor JSON de un campo "participants" a un array de objetos. */
function parseParticipantsForPdf(value: string): Record<string, string>[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r) => r && typeof r === "object" && !Array.isArray(r)
    ) as Record<string, string>[];
  } catch {
    return [];
  }
}

/** Decodifica un PNG base64 y devuelve { width, height } en píxeles. */
function pngDimensions(
  base64: string
): { width: number; height: number } | null {
  try {
    const bytes = atobBinary(base64);
    if (bytes.length < 24) return null;
    if (
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    )
      return null;
    const width =
      (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
    const height =
      (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
    if (width <= 0 || height <= 0) return null;
    return { width, height };
  } catch {
    return null;
  }
}

/**
 * Carga una imagen desde un data URL y espera a que esté lista.
 */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * Convierte un PNG base64 (típicamente con transparencia) en un JPEG base64
 * con fondo blanco. Solo funciona en el navegador (usa <canvas>).
 * Devuelve null si el entorno no tiene canvas disponible.
 */
async function pngToJpegOnWhite(
  pngBase64: string,
  width: number,
  height: number
): Promise<{ base64: string; width: number; height: number } | null> {
  // Recortar a un máximo razonable para no hinchar el PDF
  const maxW = 360;
  const maxH = 140;
  let targetW = width;
  let targetH = height;
  const ratio = width / height;
  if (targetW > maxW) {
    targetW = maxW;
    targetH = Math.round(maxW / ratio);
  }
  if (targetH > maxH) {
    targetH = maxH;
    targetW = Math.round(maxH * ratio);
  }
  if (typeof document === "undefined") return null;
  try {
    const img = await loadImage(`data:image/png;base64,${pngBase64}`);
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Fondo blanco
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const out = canvas.toDataURL("image/jpeg", 0.92);
    const m = out.match(/^data:image\/jpeg;base64,(.+)$/);
    if (!m) return null;
    return { base64: m[1], width: targetW, height: targetH };
  } catch {
    return null;
  }
}

/**
 * Re-escala un JPEG data URL si su ancho o alto superan los máximos
 * indicados. Devuelve null si el entorno no tiene canvas disponible
 * (SSR) o si ocurre un error; en ese caso el llamador puede usar la
 * imagen original sin escalar.
 *
 * Las fotos se re-escalan a un máximo de 480 px de ancho (suficiente
 * para verse nítidas en el PDF sin hinchar el archivo).
 */
async function jpegScaleIfNeeded(
  jpegBase64: string,
  width: number,
  height: number
): Promise<{ base64: string; width: number; height: number } | null> {
  const maxW = 480;
  const maxH = 360;
  // Si ya está dentro de los límites, no hace falta escalar.
  if (width <= maxW && height <= maxH) {
    return { base64: jpegBase64, width, height };
  }
  if (typeof document === "undefined") return null;
  try {
    const img = await loadImage(`data:image/jpeg;base64,${jpegBase64}`);
    let targetW = width;
    let targetH = height;
    const ratio = width / height;
    if (targetW > maxW) {
      targetW = maxW;
      targetH = Math.round(maxW / ratio);
    }
    if (targetH > maxH) {
      targetH = maxH;
      targetW = Math.round(maxH * ratio);
    }
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const out = canvas.toDataURL("image/jpeg", 0.85);
    const m = out.match(/^data:image\/jpeg;base64,(.+)$/);
    if (!m) return null;
    return { base64: m[1], width: targetW, height: targetH };
  } catch {
    return null;
  }
}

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
// Constructor de PDF con logo en el encabezado + firmas embebidas
// ============================================================

type SignatureImage = {
  label: string;
  jpegBase64: string;
  width: number;
  height: number;
};

type BuildPdfArgs = {
  title: string;
  companyName: string;
  bodyLines: string[];
  logo: { mime: "image/png" | "image/jpeg"; base64: string } | null;
  signatures: SignatureImage[];
  photos: SignatureImage[];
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
  const safeSignatures = args.signatures.map((s) => ({
    ...s,
    label: sanitize(s.label),
  }));
  const safePhotos = args.photos.map((s) => ({
    ...s,
    label: sanitize(s.label),
  }));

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

  // ----- Gestión de objetos PDF -----
  // Usamos un Map<objectNum, Uint8Array> para no depender del orden de inserción.
  let nextObj = 1;
  const catalogNum = nextObj++;
  const pagesNum = nextObj++;
  const fontRegularNum = nextObj++;
  const fontBoldNum = nextObj++;
  let logoObjNum = 0;
  if (useLogo) {
    logoObjNum = nextObj++; // 5
  }
  // Signature image objects
  const signatureObjNums: number[] = [];
  for (let i = 0; i < safeSignatures.length; i++) {
    signatureObjNums.push(nextObj++);
  }
  // Photo image objects
  const photoObjNums: number[] = [];
  for (let i = 0; i < safePhotos.length; i++) {
    photoObjNums.push(nextObj++);
  }

  // Partir cuerpo en páginas
  const pageBodies: string[][] = [];
  for (let i = 0; i < safeBody.length; i += linesPerPage) {
    pageBodies.push(safeBody.slice(i, i + linesPerPage));
  }
  if (pageBodies.length === 0) pageBodies.push([""]);

  // Si hay firmas, agregar una página final para mostrarlas.
  // Si hay fotos, agregar otra página para mostrarlas.
  // Mantenemos los índices para identificarlas en el loop de páginas.
  const hasSignaturePage = safeSignatures.length > 0;
  const hasPhotosPage = safePhotos.length > 0;
  let signaturePageIndex = -1;
  let photosPageIndex = -1;
  if (hasSignaturePage) {
    signaturePageIndex = pageBodies.length;
    pageBodies.push([]); // página vacía que se rellenará con firmas
  }
  if (hasPhotosPage) {
    photosPageIndex = pageBodies.length;
    pageBodies.push([]); // página vacía que se rellenará con fotos
  }

  // Asignar números de objeto a cada página y su contenido
  const pageObjNumbers: number[] = [];
  const contentObjNumbers: number[] = [];
  for (let i = 0; i < pageBodies.length; i++) {
    pageObjNumbers.push(nextObj++);
    contentObjNumbers.push(nextObj++);
  }

  // ----- Contenido de cada página (streams) -----
  const objectBytes = new Map<number, Uint8Array>();

  function addObject(num: number, bytes: Uint8Array) {
    objectBytes.set(num, bytes);
  }

  function escapePdfString(s: string): string {
    return s
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
  }

  for (let p = 0; p < pageBodies.length; p++) {
    const isFirst = p === 0;
    const isSignaturePage = p === signaturePageIndex;
    const isPhotosPage = p === photosPageIndex;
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
        const escaped = escapePdfString(hl.text);
        stream += `${font} ${hl.size} Tf\n${hl.x} ${hl.y} Td\n(${escaped}) Tj\n`;
      }
      stream += "ET\n";
      // Línea separadora
      stream += `0.5 w\n${marginLeft} ${separatorY} m ${pageWidth - marginRight} ${separatorY} l S\n`;
    }

    if (isSignaturePage) {
      // Página de firmas: dibujar título + cada firma con su etiqueta
      const sigTitleY = pageHeight - 60;
      stream += "BT\n";
      stream += `/F2 13 Tf\n${marginLeft} ${sigTitleY} Td\n(${escapePdfString("FIRMAS")}) Tj\n`;
      stream += "ET\n";
      stream += `0.5 w\n${marginLeft} ${sigTitleY - 8} m ${pageWidth - marginRight} ${sigTitleY - 8} l S\n`;

      // Cada firma ocupa ~110pt de alto
      const sigBlockHeight = 110;
      const sigLabelGap = 14;
      let cursorY = sigTitleY - 30;
      for (let si = 0; si < safeSignatures.length; si++) {
        const sig = safeSignatures[si];
        const objNum = signatureObjNums[si];
        const availableWidth = pageWidth - marginLeft - marginRight;
        // Escalar la imagen al ancho disponible o a su ancho natural
        let drawW = Math.min(sig.width, availableWidth);
        let drawH = (sig.height / sig.width) * drawW;
        // Limitar alto a sigBlockHeight - sigLabelGap
        const maxImgH = sigBlockHeight - sigLabelGap - 10;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = (sig.width / sig.height) * drawH;
        }
        // Etiqueta
        stream += "BT\n";
        stream += `/F2 10 Tf\n${marginLeft} ${cursorY} Td\n(${escapePdfString(sig.label)}) Tj\n`;
        stream += "ET\n";
        // Imagen
        const imgY = cursorY - sigLabelGap - drawH;
        stream += `q\n${drawW} 0 0 ${drawH} ${marginLeft} ${imgY} cm\n/Sig${si + 1} Do\nQ\n`;
        // Línea bajo la firma
        const lineY = imgY - 4;
        stream += `0.3 w\n${marginLeft} ${lineY} m ${marginLeft + Math.max(drawW, 200)} ${lineY} l S\n`;
        cursorY = lineY - 24;
      }
    } else if (isPhotosPage) {
      // Página de fotos: dibujar título + cada foto con su etiqueta.
      // Las fotos se muestran más grandes que las firmas.
      const photoTitleY = pageHeight - 60;
      stream += "BT\n";
      stream += `/F2 13 Tf\n${marginLeft} ${photoTitleY} Td\n(${escapePdfString("FOTOS")}) Tj\n`;
      stream += "ET\n";
      stream += `0.5 w\n${marginLeft} ${photoTitleY - 8} m ${pageWidth - marginRight} ${photoTitleY - 8} l S\n`;

      // Cada foto ocupa hasta ~280pt de alto (la foto es grande).
      const photoBlockHeight = 280;
      const photoLabelGap = 14;
      let cursorY = photoTitleY - 30;
      for (let pi = 0; pi < safePhotos.length; pi++) {
        const photo = safePhotos[pi];
        const objNum = photoObjNums[pi];
        const availableWidth = pageWidth - marginLeft - marginRight;
        // Si no queda espacio suficiente para esta foto, pasar a otra
        // página (no implementado aquí por simplicidad: asumimos que
        // caben 2 fotos por página).
        // Escalar la imagen al ancho disponible o a su ancho natural
        let drawW = Math.min(photo.width, availableWidth);
        let drawH = (photo.height / photo.width) * drawW;
        // Limitar alto a photoBlockHeight - photoLabelGap
        const maxImgH = photoBlockHeight - photoLabelGap - 10;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = (photo.width / photo.height) * drawH;
        }
        // Si no hay suficiente espacio en Y, romper (no paginamos fotos)
        if (cursorY - photoLabelGap - drawH < marginBottom) {
          break;
        }
        // Etiqueta
        stream += "BT\n";
        stream += `/F2 10 Tf\n${marginLeft} ${cursorY} Td\n(${escapePdfString(photo.label)}) Tj\n`;
        stream += "ET\n";
        // Imagen
        const imgY = cursorY - photoLabelGap - drawH;
        stream += `q\n${drawW} 0 0 ${drawH} ${marginLeft} ${imgY} cm\n/Photo${pi + 1} Do\nQ\n`;
        // Marco ligero alrededor de la foto
        stream += `0.5 w\n${marginLeft} ${imgY} ${drawW} 0 re S\n`;
        cursorY = imgY - 24;
      }
    } else {
      // Cuerpo normal
      const bodyStartY = isFirst ? separatorY - 20 : pageHeight - 50;
      stream += `BT\n/F1 ${fontSize} Tf\n${marginLeft} ${bodyStartY} Td\n${lineHeight} TL\n`;
      pageBody.forEach((line, li) => {
        const escaped = escapePdfString(line);
        if (li === 0) {
          stream += `(${escaped}) Tj\n`;
        } else {
          stream += `T*\n(${escaped}) Tj\n`;
        }
      });
      stream += "ET\n";
    }

    addObject(contentObjNumbers[p], latin1ToBytes(stream));
  }

  // ----- Cabecera PDF -----
  const pdfHeader = latin1ToBytes("%PDF-1.4\n");

  // ----- Catalog -----
  addObject(
    catalogNum,
    latin1ToBytes(
      `${catalogNum} 0 obj\n<< /Type /Catalog /Pages ${pagesNum} 0 R >>\nendobj\n`
    )
  );

  // ----- Pages (referencias a todas las páginas) -----
  const pageRefs = pageObjNumbers.map((n) => `${n} 0 R`).join(" ");
  addObject(
    pagesNum,
    latin1ToBytes(
      `${pagesNum} 0 obj\n<< /Type /Pages /Kids [${pageRefs}] /Count ${pageObjNumbers.length} >>\nendobj\n`
    )
  );

  // ----- Fonts -----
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

  // ----- Logo XObject -----
  if (useLogo && logoBytes && logoDims) {
    const header = `<< /Type /XObject /Subtype /Image /Width ${logoDims.w} /Height ${logoDims.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBytes.length} >>\nstream\n`;
    const footer = "\nendstream\nendobj\n";
    addObject(
      logoObjNum,
      concatBytes([
        latin1ToBytes(`${logoObjNum} 0 obj\n`),
        latin1ToBytes(header),
        logoBytes,
        latin1ToBytes(footer),
      ])
    );
  }

  // ----- Signature XObjects -----
  for (let si = 0; si < safeSignatures.length; si++) {
    const sig = safeSignatures[si];
    const num = signatureObjNums[si];
    const sigBytes = atobBinary(sig.jpegBase64);
    const header = `<< /Type /XObject /Subtype /Image /Width ${sig.width} /Height ${sig.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${sigBytes.length} >>\nstream\n`;
    const footer = "\nendstream\nendobj\n";
    addObject(
      num,
      concatBytes([
        latin1ToBytes(`${num} 0 obj\n`),
        latin1ToBytes(header),
        sigBytes,
        latin1ToBytes(footer),
      ])
    );
  }

  // ----- Photo XObjects -----
  for (let pi = 0; pi < safePhotos.length; pi++) {
    const photo = safePhotos[pi];
    const num = photoObjNums[pi];
    const photoBytes = atobBinary(photo.jpegBase64);
    const header = `<< /Type /XObject /Subtype /Image /Width ${photo.width} /Height ${photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photoBytes.length} >>\nstream\n`;
    const footer = "\nendstream\nendobj\n";
    addObject(
      num,
      concatBytes([
        latin1ToBytes(`${num} 0 obj\n`),
        latin1ToBytes(header),
        photoBytes,
        latin1ToBytes(footer),
      ])
    );
  }

  // ----- Page objects -----
  for (let p = 0; p < pageBodies.length; p++) {
    const pn = pageObjNumbers[p];
    const cn = contentObjNumbers[p];
    const isSignaturePage = p === signaturePageIndex;
    const isPhotosPage = p === photosPageIndex;

    let xObjectRef = "";
    if (p === 0 && useLogo) {
      xObjectRef += `/Im1 ${logoObjNum} 0 R `;
    }
    if (isSignaturePage) {
      for (let si = 0; si < safeSignatures.length; si++) {
        xObjectRef += `/Sig${si + 1} ${signatureObjNums[si]} 0 R `;
      }
    }
    if (isPhotosPage) {
      for (let pi = 0; pi < safePhotos.length; pi++) {
        xObjectRef += `/Photo${pi + 1} ${photoObjNums[pi]} 0 R `;
      }
    }
    const resources = `<< /Font << /F1 ${fontRegularNum} 0 R /F2 ${fontBoldNum} 0 R >> ${xObjectRef ? `/XObject << ${xObjectRef.trim()} >>` : ""} >>`;

    addObject(
      pn,
      latin1ToBytes(
        `${pn} 0 obj\n<< /Type /Page /Parent ${pagesNum} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources ${resources} /Contents ${cn} 0 R >>\nendobj\n`
      )
    );
    const content = objectBytes.get(cn)!;
    addObject(
      cn,
      concatBytes([
        latin1ToBytes(`${cn} 0 obj\n<< /Length ${content.length} >>\nstream\n`),
        content,
        latin1ToBytes("\nendstream\nendobj\n"),
      ])
    );
  }

  // ----- Construir secuencia final de bytes -----
  // Iteramos los objetos en orden numérico.
  const objectNumbers = Array.from(objectBytes.keys()).sort((a, b) => a - b);
  const offsetsByObjNum = new Map<number, number>();
  let cursor = pdfHeader.length;
  for (const n of objectNumbers) {
    offsetsByObjNum.set(n, cursor);
    cursor += objectBytes.get(n)!.length;
  }

  // ----- Construir xref -----
  const maxObj = nextObj; // último número de objeto + 1
  let xrefStr = `xref\n0 ${maxObj}\n0000000000 65535 f \n`;
  for (let n = 1; n < maxObj; n++) {
    const off = offsetsByObjNum.get(n) ?? 0;
    xrefStr += String(off).padStart(10, "0") + " 00000 n \n";
  }
  const xrefOffset = cursor;
  xrefStr += `trailer\n<< /Size ${maxObj} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  // ----- Concatenar todo -----
  const orderedChunks: Uint8Array[] = [pdfHeader];
  for (const n of objectNumbers) {
    orderedChunks.push(objectBytes.get(n)!);
  }
  orderedChunks.push(latin1ToBytes(xrefStr));

  const finalBytes = concatBytes(orderedChunks);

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
