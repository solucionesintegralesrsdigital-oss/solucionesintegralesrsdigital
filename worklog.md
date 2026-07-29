# R&S DIGITAL — Worklog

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

---
Task ID: improve-detection-and-logo
Agent: main
Task: Mejorar la detección de campos para identificar TODOS los campos del documento subido, y agregar el logo de la empresa al encabezado del PDF generado.

Work Log:
- Extraje el texto del DOCX real del usuario (`FORMATO DE ASISTENCIA GENERAL.docx`) usando mammoth para entender la estructura completa.
- Identifiqué los problemas de detección:
  1. Muchas etiquetas NO tenían `:` (TEMA A TRATAR, TEMATICA, LUGAR, RESPONSABLE DE ACTIVIDAD, Fecha, Hora inicio, Hora fin, FIRMA, OBJETIVO).
  2. Las opciones de TIPO DE ACTIVIDAD estaban como `Capacitación____`, `Socialización_____`, etc. (palabra + underscore) y debían agruparse como un campo select con opciones.
  3. La tabla con datos de asistentes pre-existentes (N°, NOMBRE Y APELLIDO, CEDULA, CARGO, FIRMA seguidos de 60 filas de datos) debía ignorarse.
- Reescribí `template-parser.ts` con las siguientes mejoras:
  - `matchHeaderLine()`: detecta etiquetas sin `:` en MAYÚSCULAS o Title Case (TEMA A TRATAR, LUGAR, FIRMA, etc.).
  - `matchCheckboxOption()`: detecta patrones `Palabra____` y los agrupa con `peek-ahead` desde `Etiqueta:` para crear un select con opciones.
  - Detección de bloque de tabla: cuando se ven >=2 cabeceras de columna consecutivas (N°, NOMBRE Y APELLIDO, CEDULA, CARGO, FIRMA), se entra en modo "tabla" y se ignoran todas las líneas subsiguientes hasta encontrar 2+ líneas vacías.
  - `inferType()` mejorado: usa `testWord()` (palabra completa) en vez de prefijos sueltos para evitar falsos positivos (ej: "Diaz" ya no se interpreta como "día" → date).
  - Sanitización de etiquetas mejorada con `cleanLabel()` que también elimina `:` finales.
- Reescribí completamente `pdf-generator.ts`:
  - Nuevo parámetro `options.company` con `{ name, logoDataUrl }`.
  - Encabezado con logo a la izquierda (máx 80x80 pt) + nombre empresa (Helvetica-Bold 14pt) + título del formato (Helvetica 11pt).
  - Línea separadora horizontal entre encabezado y cuerpo.
  - Embebe el logo como XObject JPEG (`/Filter /DCTDecode`) en el PDF.
  - Cálculo de xref por BYTES (no por caracteres) para evitar corrupción con datos binarios.
  - Sanitiza NBSP → espacio normal para evitar problemas con parsers PDF.
  - Solo soporta JPEG; PNG se convierte antes vía canvas.
- Creé `image-convert.ts` con `convertToJpegDataUrl()` que usa `<canvas>` en el navegador para convertir cualquier imagen (PNG/JPEG) a JPEG con fondo blanco, escalado máximo a 400px.
- Modifiqué `forms-view.tsx`:
  - Agregué un selector de empresa "Empresa para el encabezado" arriba del formulario (independiente de los campos de la plantilla), con preview del logo.
  - En `handleSave()`: busca el primer campo tipo `company` diligenciado; si no hay, usa el selector de encabezado.
  - Convierte el logo PNG→JPEG antes de pasarlo a `generateSubmissionPdf()`.
- Scripts de prueba:
  - `scripts/extract-docx.ts` extrae texto de cualquier DOCX.
  - `scripts/test-real-docx.ts` verifica el parser contra el DOCX real.
  - `scripts/test-pdf-gen.ts` verifica el generador de PDF con logo de prueba.
  - `scripts/test-pdf-real-logo.ts` verifica el generador con el logo REAL del usuario.
- Verificación end-to-end en navegador:
  - Subí el DOCX real → detectó 11 campos (todos los del formulario, sin las filas de tabla).
  - TIPO DE ACTIVIDAD quedó como select con las 5 opciones: Capacitación, Socialización, Charla, Pausa Activa, Otro.
  - Guardé la plantilla, abrí el formulario, seleccioné "Soluciones NEW S.A.S." en el selector de empresa → apareció preview del logo.
  - El PDF generado incluye el logo en el encabezado (verificado con pdftoppm + análisis de píxeles) y el nombre de la empresa.
  - qpdf confirma: "No syntax or stream encoding errors found".

Stage Summary:
- Detección de campos mejorada: ahora reconoce etiquetas sin `:` (headers en mayúsculas/Title Case), agrupa opciones `Palabra____` en selects, e ignora tablas con datos pre-existentes.
- PDF con logo de empresa: el encabezado del PDF generado incluye el logo de la empresa seleccionada (convertido a JPEG si es PNG) junto al nombre de la empresa y el título del formato.
- Selector de empresa siempre visible en el formulario, independiente de los campos de la plantilla.
- PDFs válidos según qpdf/pdftotext/pdfinfo.

---
Task ID: rename-app-rs-digital
Agent: main
Task: Cambiar el nombre visible de la aplicación a "R&S DIGITAL".

Work Log:
- Busqué todas las referencias a "DocFlow" / "DocFlow Móvil" en el proyecto.
- Clasifiqué las referencias en dos grupos:
  1. Cadenas visibles para el usuario (título del navegador, encabezados, login, registro, ajustes, usuarios, pie del PDF) → RENOMBRADAS.
  2. Identificadores internos NO visibles que romperían sesiones/datos existentes → CONSERVADOS:
     - Modelo Prisma `docflowUser` (requeriría migración).
     - Cookie de sesión `docflow_session` (rompería sesiones activas).
     - Secreto de sesión `docflow-movil-dev-secret-change-in-prod`.
     - Clave de localStorage `docflow-movil-store` (rompería datos guardados localmente).
     - Boundary multipart `-------docflow-` (irrelevante para el usuario).
- Archivos modificados (cadenas visibles):
  - `src/app/layout.tsx`: title, keywords, openGraph.
  - `src/components/mobile-shell.tsx`: texto "Cargando…" y título en el header.
  - `src/components/views/settings-view.tsx`: pie con la versión.
  - `src/components/views/users-view.tsx`: descripción de la vista.
  - `src/components/auth/login-view.tsx`: h1 y copyright.
  - `src/components/auth/register-view.tsx`: texto de políticas.
  - `src/lib/pdf-generator.ts`: pie del PDF generado.
  - `package.json`: campo `name` → "rs-digital".
- Archivos modificados (comentarios internos): `src/lib/types.ts`, `src/lib/template-parser.ts`, `src/lib/auth.ts`, `worklog.md`.
- Verifiqué con `npx tsc --noEmit`: no se introdujeron errores nuevos (los únicos errores reportados son preexistentes en `examples/`, `skills/` y un issue de tipos `BufferSource` en `auth.ts` ajeno a este cambio).

Stage Summary:
- La aplicación ahora se muestra como "R&S DIGITAL" en todas las superficies visibles para el usuario (pestaña del navegador, header, login, registro, ajustes, usuarios, pie de PDF).
- Se conservan intactos los identificadores internos (modelo de DB, cookies, secreto, localStorage) para no romper sesiones ni datos locales existentes.
