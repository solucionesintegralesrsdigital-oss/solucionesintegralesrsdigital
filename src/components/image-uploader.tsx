"use client";

import { useRef, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Camera, Upload, Trash2, Check, RefreshCw } from "lucide-react";
import { toast } from "sonner";

// ============================================================
// ImageUploader
// ------------------------------------------------------------
// Permite capturar o cargar una imagen (foto) de tres formas:
//   1) Cámara: usa <input capture="environment"> para abrir la
//      cámara trasera en móviles. En escritorio abre el selector
//      de archivos normal.
//   2) Galería / archivo: selector de archivos tradicional
//      (acepta image/*).
//   3) (Opcional) Mostrar vista previa y permitir reemplazar /
//      eliminar la imagen cargada.
//
// Devuelve SIEMPRE un data URL JPEG (con fondo blanco) listo
// para embeber en el PDF.
//
// Se reescala a un máximo de 1024 px en el lado mayor para evitar
// almacenar imágenes enormes en el store (que vive en
// localStorage) y en el PDF resultante.
// ============================================================

const MAX_DIMENSION = 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB

export function ImageUploader({
  value,
  onChange,
}: {
  value: string; // data URL JPEG (o "" si vacío)
  onChange: (dataUrl: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);

  const processFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        toast.error("Solo se permiten imágenes (PNG, JPG, HEIC, WEBP)");
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        toast.error("La imagen es muy grande. Máximo 8 MB.");
        return;
      }
      setProcessing(true);
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const scaled = await scaleToJpeg(dataUrl, MAX_DIMENSION);
        if (!scaled) {
          toast.error("No se pudo procesar la imagen");
          return;
        }
        onChange(scaled);
        toast.success("Imagen cargada");
      } catch (err) {
        console.error("[ImageUploader] error:", err);
        toast.error("No se pudo procesar la imagen");
      } finally {
        setProcessing(false);
        // Reset inputs para que el mismo archivo se pueda volver a seleccionar
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (cameraInputRef.current) cameraInputRef.current.value = "";
      }
    },
    [onChange]
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const handleClear = useCallback(() => {
    onChange("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  }, [onChange]);

  return (
    <div className="space-y-2">
      {/* Inputs ocultos */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Vista previa si ya hay imagen */}
      {value && value.startsWith("data:image") ? (
        <div className="space-y-2">
          <div className="rounded-md border border-[#C9D6E5] bg-white p-2 flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value}
              alt="Foto cargada"
              className="max-h-64 w-auto object-contain rounded"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => cameraInputRef.current?.click()}
              disabled={processing}
              className="text-xs"
            >
              {processing ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <Camera className="size-3.5" />
              )}
              Tomar otra foto
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={processing}
              className="text-xs"
            >
              <Upload className="size-3.5" />
              Cambiar imagen
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClear}
              className="text-xs text-destructive"
            >
              <Trash2 className="size-3.5" />
              Quitar
            </Button>
            <div className="flex items-center gap-1 text-xs text-green-700 ml-auto">
              <Check className="size-3.5" />
              Imagen lista
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={processing}
            className="rounded-lg border-2 border-dashed border-[#C9D6E5] bg-white p-4 text-center hover:border-[#105090] hover:bg-brand-gradient-soft transition-colors disabled:opacity-50"
          >
            {processing ? (
              <RefreshCw className="size-6 mx-auto text-[#7090D0] mb-2 animate-spin" />
            ) : (
              <Camera className="size-6 mx-auto text-[#7090D0] mb-2" />
            )}
            <span className="block text-sm font-medium text-brand-ink">
              Tomar foto
            </span>
            <span className="block text-[11px] text-muted-foreground mt-0.5">
              Abre la cámara
            </span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={processing}
            className="rounded-lg border-2 border-dashed border-[#C9D6E5] bg-white p-4 text-center hover:border-[#105090] hover:bg-brand-gradient-soft transition-colors disabled:opacity-50"
          >
            {processing ? (
              <RefreshCw className="size-6 mx-auto text-[#7090D0] mb-2 animate-spin" />
            ) : (
              <Upload className="size-6 mx-auto text-[#7090D0] mb-2" />
            )}
            <span className="block text-sm font-medium text-brand-ink">
              Cargar imagen
            </span>
            <span className="block text-[11px] text-muted-foreground mt-0.5">
              PNG · JPG · máx 8 MB
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Escala la imagen a un máximo de `maxDimension` px en el lado mayor
 * y la devuelve como JPEG (con fondo blanco) para embeber en el PDF.
 */
function scaleToJpeg(
  sourceDataUrl: string,
  maxDimension: number
): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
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
          // Fondo blanco para que PNGs transparentes no queden negros en JPEG
          ctx.fillStyle = "#FFFFFF";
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
