// ============================================================
// Utilidades para convertir imágenes PNG → JPEG en el navegador
// usando <canvas>.
// ============================================================

/**
 * Convierte cualquier imagen (data URL) a JPEG data URL.
 * Útil para embeber en PDFs simples que solo soportan DCTDecode.
 * Devuelve null si no puede convertir (SSR o error).
 */
export async function convertToJpegDataUrl(
  sourceDataUrl: string,
  maxDimension = 400,
  background = "#FFFFFF"
): Promise<string | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          // Escalar manteniendo relación, máximo `maxDimension` en el lado mayor
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDimension || h > maxDimension) {
            const ratio = w / h;
            if (ratio >= 1) {
              w = maxDimension;
              h = Math.round(maxDimension / ratio);
            } else {
              h = maxDimension;
              w = Math.round(maxDimension * ratio);
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          // Rellenar fondo blanco (PNGs transparentes quedarían con fondo negro en JPEG)
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.85);
          resolve(jpegDataUrl);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = sourceDataUrl;
    } catch {
      resolve(null);
    }
  });
}
