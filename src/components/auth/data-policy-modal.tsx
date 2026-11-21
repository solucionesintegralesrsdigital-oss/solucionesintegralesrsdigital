"use client";

import { useEffect, useState } from "react";
import { FileDown, ShieldCheck } from "lucide-react";

/**
 * Ventana flotante de POLÍTICA DE TRATAMIENTO Y PROTECCIÓN DE DATOS
 * PERSONALES que se muestra después del inicio de sesión, antes de
 * dejar entrar al usuario a la aplicación.
 *
 * Diseño tomado de la imagen de referencia (upload/Politica de datos.jpeg):
 *  - Franja del título: azul marino #00306E, texto blanco, icono escudo
 *    con candado a la izquierda.
 *  - Cuerpo: blanco #F8F9FD, 4 párrafos justificados con espacio entre sí.
 *  - Franja informativa: azul claro #D9EAFE con bordes redondeados, icono
 *    de documento a la izquierda (botón de descarga del PDF de la política).
 *  - Botón "Continuar": azul #044BC0, esquinas redondeadas, sombra hacia
 *    abajo-derecha y leve relieve 3D; deshabilitado hasta marcar el check.
 */

const STORAGE_KEY = "rsd-data-policy-accepted-v1";

/** Ruta del PDF de la Política de Tratamiento y Protección de Datos.
 *  Documento oficial "POLITICA DE TRATAMIENTO Y PROTECCIÓN DE DATOS
 *  PERSONALES - RYS SAS.pdf" servido desde /public/politica-datos.pdf. */
const POLICY_PDF_URL = "/politica-datos.pdf";

/** Nombre con el que se descarga el documento. */
const POLICY_PDF_FILENAME =
  "POLITICA DE TRATAMIENTO Y PROTECCIÓN DE DATOS PERSONALES - RYS SAS.pdf";

export function hasAcceptedDataPolicy(userId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw) as Record<string, { acceptedAt: string }>;
    return Boolean(map[userId]?.acceptedAt);
  } catch {
    return false;
  }
}

function acceptDataPolicy(userId: string): void {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, { acceptedAt: string }>) : {};
    map[userId] = { acceptedAt: new Date().toISOString() };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // localStorage no disponible: se acepta solo para esta sesión.
  }
}

export function DataPolicyModal({
  userName,
  onContinue,
}: {
  userName: string;
  onContinue: () => void;
}) {
  const [checked, setChecked] = useState(false);

  // Bloquear el scroll del fondo mientras el modal esté abierto.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function handleContinue() {
    if (!checked) return;
    acceptDataPolicy(userName);
    onContinue();
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#050C16]/70 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-policy-title"
    >
      <div
        className="relative flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-[#F8F9FD] shadow-[0_24px_60px_rgba(5,12,22,0.35)]"
        style={{ maxHeight: "min(92vh, 720px)" }}
      >
        {/* ===== Franja del título: mismo azul marino de la imagen ===== */}
        <div className="flex items-center gap-4 bg-[#00306E] px-5 py-4 sm:px-7 sm:py-5">
          {/* Icono escudo con candado (el mismo de la imagen) */}
          <ShieldCheck
            className="size-11 shrink-0 text-white sm:size-14"
            strokeWidth={1.8}
            aria-hidden="true"
          />
          <h2
            id="data-policy-title"
            className="text-base font-bold leading-snug tracking-wide text-white uppercase sm:text-lg"
          >
            Política de Tratamiento y Protección de Datos Personales
          </h2>
        </div>

        {/* ===== Cuerpo con scroll: párrafos justificados ===== */}
        <div className="overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
          <div className="space-y-3.5 text-[13.5px] leading-relaxed text-[#1F2937] sm:text-[15px]">
            <p className="text-justify">
              En <strong>RYS DIGITAL</strong>, aplicativo de{" "}
              <strong>Soluciones Integrales R&S S.A.S.</strong>, estamos
              comprometidos con la protección, seguridad y confidencialidad de
              los datos personales.
            </p>
            <p className="text-justify">
              En cumplimiento de la Ley 1581 de 2012 y demás normas aplicables
              en Colombia, la información registrada será utilizada
              exclusivamente para fines autorizados relacionados con la gestión
              empresarial, laboral y de Seguridad y Salud en el Trabajo
              (SG-SST).
            </p>
            <p className="text-justify">
              Garantizamos el tratamiento responsable de los datos, mediante
              controles de seguridad, acceso restringido y protección de la
              información sensible. Los titulares podrán conocer, actualizar,
              rectificar y solicitar la supresión de sus datos cuando
              legalmente corresponda.
            </p>
            <p className="text-justify">
              El uso del aplicativo implica el deber de respetar la privacidad
              y confidencialidad de la información consultada.
            </p>
          </div>

          {/* ===== Franja informativa: azul claro con bordes redondeados ===== */}
          <div className="mt-5 flex items-center gap-3 rounded-xl bg-[#D9EAFE] px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
            {/* Icono de documento a la izquierda: botón de descarga del PDF */}
            <button
              type="button"
              onClick={() => {
                const a = document.createElement("a");
                a.href = POLICY_PDF_URL;
                a.download = POLICY_PDF_FILENAME;
                document.body.appendChild(a);
                a.click();
                a.remove();
              }}
              aria-label="Descargar documento PDF de la Política de Tratamiento y Protección de Datos Personales"
              title="Descargar documento PDF de la política"
              className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white text-[#00306E] shadow-sm transition-transform hover:scale-105 active:scale-95 sm:size-11"
            >
              <FileDown className="size-6 sm:size-7" strokeWidth={2} aria-hidden="true" />
            </button>
            <p className="text-[12.5px] font-semibold leading-snug text-[#00306E] sm:text-[14px]">
              Para mayor información, consulte nuestra Política de Tratamiento
              y Protección de Datos Personales.
            </p>
          </div>

          {/* ===== Check de aceptación ===== */}
          <label
            htmlFor="data-policy-accept"
            className="mt-5 flex cursor-pointer select-none items-start gap-3 sm:gap-3.5"
          >
            <input
              id="data-policy-accept"
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 cursor-pointer appearance-none rounded-md border-2 border-[#00306E]/60 bg-white transition-colors checked:border-[#044BC0] checked:bg-[#044BC0] checked:bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22white%22 stroke-width=%224%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22%3E<polyline points=%2220 6 9 17 4 12%22/%3E</svg>')] checked:bg-[length:14px_14px] checked:bg-center checked:bg-no-repeat sm:size-6"
            />
            <span className="text-[12.5px] leading-snug text-[#1F2937] sm:text-[14px]">
              He leído y acepto la Política de Tratamiento y Protección de
              Datos Personales.
            </span>
          </label>
        </div>

        {/* ===== Botón Continuar: azul, redondeado, sombra inferior derecha y relieve 3D ===== */}
        <div className="flex justify-end px-5 pb-5 sm:px-7 sm:pb-6">
          <button
            type="button"
            onClick={handleContinue}
            disabled={!checked}
            className={[
              "h-11 min-w-[170px] rounded-xl px-7 text-[15px] font-semibold transition-all sm:h-12 sm:text-base",
              checked
                ? "cursor-pointer bg-[#044BC0] text-white shadow-[6px_6px_0_0_rgba(2,8,20,0.28)] ring-[3px] ring-[#044BC0]/35 brightness-110 hover:brightness-115 active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_0_rgba(2,8,20,0.28)]"
                : "cursor-not-allowed bg-[#044BC0]/35 text-white/70 shadow-none ring-0 brightness-100",
            ].join(" ")}
            aria-disabled={!checked}
          >
            Continuar
          </button>
        </div>
      </div>
    </div>
  );
}
