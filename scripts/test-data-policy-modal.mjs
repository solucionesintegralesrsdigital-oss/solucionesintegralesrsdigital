// Prueba e2e de la ventana flotante de Política de Datos.
// Empaqueta el componente REAL (src/components/auth/data-policy-modal.tsx)
// con esbuild (incluye react/react-dom/lucide-react desde node_modules) y lo
// monta en una página autocontenida. Luego agent-browser verifica:
//  - Título, franja azul #00306E, 4 párrafos justificados y negritas.
//  - Franja #D9EAFE con botón de descarga del PDF.
//  - Checkbox desmarcado → Continuar deshabilitado; al marcarlo se habilita.
//  - Continuar persiste la aceptación en localStorage y llama onContinue.
import esbuild from "esbuild";
import fs from "node:fs";

esbuild.buildSync({
  entryPoints: ["/home/z/my-project/scripts/test-data-policy-entry.tsx"],
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "transform",
  outfile: "/tmp/data-policy-modal.bundled.js",
  loader: { ".tsx": "tsx", ".ts": "ts" },
});

// El bundle monta el modal real en #root con react-dom incluido.

// Tailwind CDN mínimo: solo las clases usadas por el modal, definidas a mano
// para reproducir el CSS real del proyecto (sin red).
const css = `
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,'Segoe UI',sans-serif;background:#1a2a40}
  .fixed{position:fixed}.inset-0{top:0;right:0;bottom:0;left:0}
  .z-\[100\]{z-index:100}
  .flex{display:flex}.flex-col{flex-direction:column}.items-center{align-items:center}.items-start{align-items:flex-start}.justify-center{justify-content:center}.justify-end{justify-content:flex-end}.shrink-0{flex-shrink:0}
  .relative{position:relative}.overflow-hidden{overflow:hidden}.overflow-y-auto{overflow-y:auto}
  .w-full{width:100%}.max-w-2xl{max-width:672px}
  .rounded-3xl{border-radius:24px}.rounded-xl{border-radius:12px}.rounded-lg{border-radius:8px}.rounded-md{border-radius:6px}
  .gap-3{gap:12px}.gap-4{gap:16px}
  .px-5{padding-left:20px;padding-right:20px}.py-4{padding-top:16px;padding-bottom:16px}
  .py-5{padding-top:20px;padding-bottom:20px}.py-3\.5{padding-top:14px;padding-bottom:14px}
  .pb-5{padding-bottom:20px}.py-4\.5{}
  .mt-5{margin-top:20px}.mt-0\.5{margin-top:2px}
  .text-white{color:#fff}.uppercase{text-transform:uppercase}
  .bg-\\[\\#00306E\\]{background-color:#00306E}
  .bg-\\[\\#D9EAFE\\]{background-color:#D9EAFE}
  .bg-\\[\\#F8F9FD\\]{background-color:#F8F9FD}
  .bg-\\[\\#044BC0\\]{background-color:#044BC0}
  .bg-\\[\\#044BC0\\]\\/35{background-color:rgba(4,75,192,.35)}
  .bg-\\[\\#050C16\\]\\/70{background-color:rgba(5,12,22,.7)}
  .font-bold{font-weight:700}.font-semibold{font-weight:600}
  .leading-relaxed{line-height:1.625}.leading-snug{line-height:1.375}
  .tracking-wide{letter-spacing:0.025em}
  .text-justify{text-align:justify}
  .space-y-3\.5>p:not(:last-child){margin-bottom:14px}
  .space-y-3\.5{line-height:1.625}
  .cursor-pointer{cursor:pointer}.cursor-not-allowed{cursor:not-allowed}
  .select-none{user-select:none}
  .bg-white{background:#fff}
  .transition-transform{transition:transform .15s}
  .h-11{height:44px}.min-w-\[170px\]{min-width:170px}
  .size-5{width:20px;height:20px}.size-6{width:24px;height:24px}
  .size-10{width:40px;height:40px}.size-11{width:44px;height:44px}
  .size-14{width:56px;height:56px}
  input[type=checkbox].appearance-none{appearance:none}
  /* Estilos embebidos del componente (se aplican igual por style/class) */
  [aria-modal="true"]{background:rgba(5,12,22,.7)}
`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head>
<body><div id="root"></div>
<script src="./data-policy-modal.bundled.js"></script>
</body></html>`;

fs.writeFileSync("/tmp/data-policy-e2e.html", html);
console.log("HTML de prueba escrito:", html.length, "chars (JS externo aparte)");
