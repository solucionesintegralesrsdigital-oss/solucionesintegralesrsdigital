"use client";

import { Info } from "lucide-react";

/**
 * Banner informativo para indicar que los datos de una vista son
 * compartidos por todos los usuarios del sistema.
 */
export function SharedDataBanner({
  entity = "los datos",
}: {
  entity?: string;
}) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-[#7090D0]/30 bg-brand-gradient-soft p-3 text-xs text-[#105090]">
      <Info className="size-4 shrink-0 mt-0.5" />
      <p>
        Estos {entity} son <b>compartidos por todos los usuarios</b> del
        sistema. Lo que agregues o edites aquí lo verán también los demás.
      </p>
    </div>
  );
}
