"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Pen,
  Type,
  Trash2,
  Upload,
  Check,
} from "lucide-react";
import { toast } from "sonner";

// ============================================================
// SignaturePad
// ------------------------------------------------------------
// Permite capturar una firma de tres formas:
//   1) Dibujo a mano alzada (lápiz óptico, dedo o mouse)
//      sobre un <canvas> HTML5 con Pointer Events.
//   2) Carga de un archivo de imagen (PNG/JPG) con la firma digital.
//   3) Escritura del nombre en texto (firma tipográfica).
//
// Devuelve SIEMPRE un data URL PNG (transparente) listo para
// embeber en el PDF.
// ============================================================

export type SignatureMode = "draw" | "type" | "upload";

type Point = { x: number; y: number; pressure: number };

export function SignaturePad({
  value,
  onChange,
}: {
  value: string; // data URL PNG (o "" si vacío)
  onChange: (dataUrl: string) => void;
}) {
  const [mode, setMode] = useState<SignatureMode>("draw");
  const [typedName, setTypedName] = useState<string>("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<Point | null>(null);
  const hasInkRef = useRef(false);

  // ----- Sincronizar nombre escrito cuando llega un valor type -----
  useEffect(() => {
    if (mode === "type" && !typedName && value && !value.startsWith("data:image/png")) {
      // Si el valor previo era texto, restaurar el nombre
      setTypedName(value);
    }
  }, [mode, typedName, value]);

  // ----- Render del canvas: re dibujar cuando cambia el modo -----
  useEffect(() => {
    if (mode !== "draw") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Ajustar tamaño lógico del canvas al tamaño CSS (HiDPI)
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0) return;
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 2.2;
    // Tinta negra: la firma debe quedar en negro en el PDF.
    ctx.strokeStyle = "#000000";
    // Si ya hay una firma cargada, dibujarla
    if (value && value.startsWith("data:image/png")) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
        hasInkRef.current = true;
      };
      img.src = value;
    } else {
      hasInkRef.current = false;
    }
  }, [mode, value]);

  // ----- Pointer Events: dibujo -----
  const getPoint = useCallback((e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure: e.pressure && e.pressure > 0 ? e.pressure : 0.5,
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      drawingRef.current = true;
      lastPointRef.current = getPoint(e);
      // Marcar un punto inicial
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx && lastPointRef.current) {
        ctx.beginPath();
        ctx.arc(
          lastPointRef.current.x,
          lastPointRef.current.y,
          1.1,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = "#000000";
        ctx.fill();
        hasInkRef.current = true;
      }
    },
    [getPoint]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawingRef.current) return;
      e.preventDefault();
      const ctx = canvasRef.current?.getContext("2d");
      const last = lastPointRef.current;
      const cur = getPoint(e);
      if (!ctx || !last) return;
      // Variar grosor según presión (si el lápiz óptico la reporta)
      const pressure = cur.pressure;
      ctx.lineWidth = Math.max(1.2, Math.min(4, pressure * 4));
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(cur.x, cur.y);
      ctx.stroke();
      lastPointRef.current = cur;
    },
    [getPoint]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drawingRef.current) return;
      drawingRef.current = false;
      lastPointRef.current = null;
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* noop */
      }
      // Volcar el canvas a PNG y notificar al padre
      const canvas = canvasRef.current;
      if (canvas && hasInkRef.current) {
        try {
          const dataUrl = canvas.toDataURL("image/png");
          onChange(dataUrl);
        } catch {
          /* noop */
        }
      }
    },
    [onChange]
  );

  const handleClear = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const rect = canvas.getBoundingClientRect();
        ctx.clearRect(0, 0, rect.width, rect.height);
      }
    }
    hasInkRef.current = false;
    setTypedName("");
    onChange("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [onChange]);

  // ----- Carga de imagen -----
  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast.error("Solo se permiten imágenes (PNG o JPG)");
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        toast.error("La imagen es muy grande. Máximo 4 MB.");
        return;
      }
      // Recortar/escalar a un lienzo transparente de tamaño fijo para
      // evitar PNGs enormes que hinchen el PDF.
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const targetW = 480;
          const ratio = img.height / img.width;
          const targetH = Math.max(80, Math.min(220, Math.floor(targetW * ratio)));
          const out = document.createElement("canvas");
          out.width = targetW;
          out.height = targetH;
          const ctx = out.getContext("2d");
          if (!ctx) return;
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          try {
            const dataUrl = out.toDataURL("image/png");
            onChange(dataUrl);
            toast.success("Firma digital cargada");
          } catch {
            toast.error("No se pudo procesar la imagen");
          }
        };
        img.onerror = () => toast.error("Imagen inválida");
        img.src = src;
      };
      reader.onerror = () => toast.error("No se pudo leer el archivo");
      reader.readAsDataURL(file);
    },
    [onChange]
  );

  // ----- Firma tipográfica -----
  const handleTypeChange = useCallback(
    (v: string) => {
      setTypedName(v);
      if (!v.trim()) {
        onChange("");
        return;
      }
      // Renderizar el texto en un canvas para obtener un data URL PNG
      const canvas = document.createElement("canvas");
      const fontSize = 36;
      canvas.width = 480;
      canvas.height = 110;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = `italic ${fontSize}px "Segoe Script", "Bradley Hand", "Comic Sans MS", cursive`;
      // Tinta negra (misma que el dibujo a mano alzada).
      ctx.fillStyle = "#000000";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      // Soporte básico para múltiples palabras: envolver si es muy largo
      const maxWidth = canvas.width - 30;
      let text = v.trim();
      // Reducir tamaño si no cabe
      let curSize = fontSize;
      while (curSize > 14 && ctx.measureText(text).width > maxWidth) {
        curSize -= 2;
        ctx.font = `italic ${curSize}px "Segoe Script", "Bradley Hand", "Comic Sans MS", cursive`;
      }
      ctx.fillText(text, 15, canvas.height / 2);
      try {
        const dataUrl = canvas.toDataURL("image/png");
        onChange(dataUrl);
      } catch {
        /* noop */
      }
    },
    [onChange]
  );

  return (
    <div className="space-y-2">
      {/* Selector de modo */}
      <div className="flex gap-1 rounded-lg bg-muted p-1 text-xs">
        <ModeButton
          active={mode === "draw"}
          onClick={() => setMode("draw")}
          icon={<Pen className="size-3.5" />}
          label="Lápiz óptico"
        />
        <ModeButton
          active={mode === "type"}
          onClick={() => setMode("type")}
          icon={<Type className="size-3.5" />}
          label="Escribir"
        />
        <ModeButton
          active={mode === "upload"}
          onClick={() => setMode("upload")}
          icon={<Upload className="size-3.5" />}
          label="Cargar"
        />
      </div>

      {/* Área según modo */}
      {mode === "draw" && (
        <div className="space-y-2">
          <div className="relative">
            <canvas
              ref={canvasRef}
              className="w-full h-36 rounded-lg border-2 border-dashed border-[#C9D6E5] bg-white touch-none cursor-crosshair"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />
            {!hasInkRef.current && !value && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-xs text-muted-foreground">
                  Dibuja tu firma aquí con el lápiz o el dedo
                </span>
              </div>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Compatible con lápiz óptico (pressure-sensitive), táctil y mouse.
          </p>
        </div>
      )}

      {mode === "type" && (
        <div className="space-y-2">
          <Label className="text-xs text-muted-foreground">
            Escribe tu nombre completo para usarlo como firma
          </Label>
          <input
            type="text"
            value={typedName}
            onChange={(e) => handleTypeChange(e.target.value)}
            placeholder="Ej: Camilo Rodriguez Ayubi"
            className="w-full rounded-md border border-[#C9D6E5] bg-white px-3 py-2 text-sm italic"
            style={{ fontFamily: '"Segoe Script", "Bradley Hand", cursive' }}
          />
          <div className="rounded-md border border-[#C9D6E5] bg-white p-3 h-24 flex items-center justify-center">
            {typedName ? (
              <span
                className="text-2xl italic text-black"
                style={{
                  fontFamily:
                    '"Segoe Script", "Bradley Hand", "Comic Sans MS", cursive',
                }}
              >
                {typedName}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">
                Vista previa de la firma tipográfica
              </span>
            )}
          </div>
        </div>
      )}

      {mode === "upload" && (
        <div className="space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-lg border-2 border-dashed border-[#C9D6E5] bg-white p-6 text-center hover:border-[#105090] hover:bg-brand-gradient-soft transition-colors"
          >
            <Upload className="size-7 mx-auto text-[#7090D0] mb-2" />
            <span className="block text-sm font-medium text-brand-ink">
              Cargar firma digital
            </span>
            <span className="block text-xs text-muted-foreground mt-0.5">
              PNG o JPG · máx 4 MB
            </span>
          </button>
          {value && value.startsWith("data:image/png") && (
            <div className="rounded-md border border-[#C9D6E5] bg-white p-2 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={value}
                alt="Firma cargada"
                className="max-h-20 w-auto object-contain"
              />
            </div>
          )}
        </div>
      )}

      {/* Acciones comunes */}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleClear}
          className="text-xs"
        >
          <Trash2 className="size-3.5" />
          Limpiar
        </Button>
        {value && value.startsWith("data:image") && (
          <div className="flex items-center gap-1 text-xs text-green-700 ml-auto">
            <Check className="size-3.5" />
            Firma lista
          </div>
        )}
      </div>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex-1 flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors ${
        active
          ? "bg-white text-[#105090] shadow-sm font-semibold"
          : "text-muted-foreground hover:text-brand-ink"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
