# DocFlow Móvil — Worklog

---
Task ID: autodetect-fields
Agent: main
Task: Al subir una plantilla, detectar automáticamente los campos/datos que pide el documento y generar el formulario automáticamente.

Work Log:
- Inspeccioné `templates-view.tsx` y `types.ts` para entender el flujo actual (campos manuales).
- Instalé `pdfjs-dist@6.1.200` y `mammoth@1.12.0` para parsear PDFs y DOCX respectivamente.
- Creé `/home/z/my-project/src/lib/template-parser.ts` con:
  - `parseTemplateFields(file)` — API pública async que recibe un File y devuelve `{ fields, extractedText, source, warnings }`.
  - Extracción de texto multi-formato: PDF (pdfjs-dist), DOCX (mammoth), TXT/MD/CSV (File.text).
  - Patrones de detección de "huecos" en formularios: `Label: ____`, `Label:`, `Label: [ ]`, `Label: ( )`, `Label: A / B / C` (select).
  - `cleanLabel()`: quita numeración, prefijos comunes ("Ingrese", "Digite", etc.) y asteriscos.
  - `inferType()`: normaliza acentos y símbolos, prueba contra versión con espacios y compacta para tolerar PDFs que pierden caracteres ("Teléfono" → "TelØfono"). Mapea a email/tel/date/number/company/activity/textarea/text.
  - `tryParseOptions()`: detecta listas separadas por "/" o "," para tipo select.
  - Deduplicación por etiqueta (case/acento insensible) y límite de 40 campos.
  - SSR-safe: usa `pdfjs-dist/legacy/build/pdf.mjs` en Node, build principal en navegador con worker desde CDN.
- Modifiqué `/home/z/my-project/src/components/views/templates-view.tsx`:
  - Al subir un archivo, llama `runAutoDetect(file)` automáticamente.
  - Muestra spinner "Analizando documento…" mientras parsea.
  - Banner de estado: "PDF analizado · N campos en el formulario" + advertencias si las hay.
  - Botón "Volver a analizar" (RefreshCw) para re-ejecutar la detección sin re-subir el archivo.
  - Conserva campos agregados manualmente al re-analizar (evita duplicados).
  - Toast informativo: "Se detectaron N campos automáticamente" o "No se detectaron campos".
  - Empty state actualizado con icono Wand2 explicando la detección automática.
- Script de prueba: `/home/z/my-project/scripts/build-sample-pdf.ts` genera un PDF de inspección técnica de muestra con 12 campos.
- Script de prueba: `/home/z/my-project/scripts/test-parser.ts` verifica el parser en Node (usando legacy build).

Verificación en navegador (Agent Browser, iPhone 14):
- Cargué la app, registré un usuario Administrador y entré.
- Fui a Plantillas → Subir nueva plantilla → subí `sample-template.pdf`.
- El parser detectó automáticamente 12 campos:
  - Nombre del inspector → texto
  - Fecha → date
  - Empresa → company (lista desplegable)
  - Actividad → activity (lista desplegable)
  - Correo electrónico → email
  - Teléfono → tel
  - Número de documento → number
  - Descripción de la novedad → textarea
  - Estado del equipo → select con opciones Operativo / Averiado / En reparación
  - Prioridad → select con opciones Baja / Media / Alta
  - Observaciones → textarea
  - Firma → text
- Guardé la plantilla → aparece en lista con badge "12 campos".
- Fui a Formularios → abrí la plantilla → el formulario se generó con TODOS los campos detectados y los selects mostraron las opciones automáticas correctamente.
- Sin errores en consola del navegador.

Stage Summary:
- Funcionalidad completada: al subir una plantilla (PDF/DOCX/TXT/MD/CSV), se detectan automáticamente los campos del formulario con su tipo inferido y se generan las opciones para los select.
- Para imágenes (PNG/JPG) se muestra advertencia amigable pidiendo agregar campos manualmente.
- Los campos detectados son editables (cambiar etiqueta, tipo, opciones, obligatoriedad) y se pueden agregar más manualmente.
- Botón "Volver a analizar" permite re-ejecutar la detección sin re-subir el archivo.
- El flujo completo subir → detectar → guardar → diligenciar funciona end-to-end en el navegador.
