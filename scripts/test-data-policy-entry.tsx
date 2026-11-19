// Entrada para la prueba e2e: monta el modal REAL en #root.
// (Los errores de tsc aquí no afectan: esbuild lo compila aparte.)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createRoot } from "react-dom/client";
import { createElement } from "react";
import * as DP from "/home/z/my-project/src/components/auth/data-policy-modal";

const root = createRoot(document.getElementById("root") as HTMLElement);
let continued = false;
root.render(
  createElement((DP as any).DataPolicyModal, {
    userName: "user-123",
    onContinue: () => {
      continued = true;
    },
  })
);
(window as any).__getContinued = () => continued;
