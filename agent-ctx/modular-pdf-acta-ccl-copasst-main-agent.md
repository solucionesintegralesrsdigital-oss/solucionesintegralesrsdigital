# Task: Modular PDF Generation for Acta CCL/COPASST

## Task ID
modular-pdf-acta-ccl-copasst

## Summary
Replaced the injection-into-original-HTML approach in `src/lib/docx-fill-pdf.ts` with a **MODULAR PDF GENERATION** approach that builds the PDF content from scratch, module by module, in the correct order.

## Changes Made

### 1. `src/lib/template-parser.ts`
- Changed `image-gallery` field handling for Acta CCL/COPASST documents
- Added a new block in the `isActaCCL` post-processing section that:
  - Filters out any existing `image-gallery` field or "Evidencias fotográficas" labeled field
  - Adds 4 individual `image` fields named "Foto 1", "Foto 2", "Foto 3", "Foto 4"
- Updated the `ORDER_MATCHERS` to:
  - Match `Foto 1`-`Foto 4` fields individually (in numeric order)
  - Catch any remaining `image-gallery` or "Evidencias" labeled field at the end
- Updated the conditional in `enriched.map()` so the `image-gallery` `maxImages` is only set for non-Acta documents

### 2. `src/lib/docx-fill-pdf.ts`
Complete rewrite of the file with the following structure:

**Entry point (`generateFilledPdfFromDocx`)**:
1. Convert DOCX to HTML with mammoth (for metadata extraction)
2. Extract DOCX metadata (code, version, date, title)
3. Detect `isActaCCL` and `isCopasst`
4. If `isActaCCL`: call `buildActaModularHtml()` to construct modular HTML
   - If not: fall back to legacy injection logic (preserved for non-Acta documents)
5. Render the resulting HTML to PDF using `renderHtmlToPdf()`

**Modular HTML builders**:
- `buildActaModularHtml()` — orchestrates all 4 modules + main title
- `buildModule0GeneralData()` — Tipo de Reunión, N° acta, Fecha, Hora inicio, Hora fin, Lugar table
- `buildModule1Participants()` — Participants table with N°, Nombres y Apellidos, Cargo, Asistió, Firma
- `buildModule2ObjetivoOrden()` — "2. OBJETIVO DE LA REUNIÓN" (CCL) or "2. ORDEN DEL DÍA DE LA REUNIÓN" (COPASST)
- `buildModule3Desarrollo()` — "3. DESARROLLO DE LA REUNIÓN (TEMAS A TRATAR)" with:
  1. Verificación del quórum (notepad)
  2. Lectura del acta anterior (notepad)
  3. First activities table
  4. Capacitación al CCL/COPASST (notepad)
  5. Seguimiento y gestión del CCL/COPASST (notepad)
  6. Topics table
  7. Proposiciones y varios (textarea)
  8. Compromisos próxima reunión (second activities table)
  9. Próxima Reunión (month-year)
- `buildModule4Evidencias()` — "4. EVIDENCIAS FOTOGRÁFICAS" with 4 individual image fields in a 2x2 grid

**Helper functions**:
- `detectIsActaCCL()` — checks template name and fields to detect Acta documents
- `detectIsCopasst()` — checks template name and fields for COPASST vs CCL
- `escapeHtml()`, `renderMultilineText()`, `formatDateForDocx()`
- `buildActivitiesTableHtml()`, `buildTopicsTableHtml()`
- `renderSignatureCell()`, `getRowValue()`

**Renderer**:
- `renderHtmlToPdf(htmlContent, headerConfig)` — extracted from the original code, takes an HTML string and renders it to PDF using html2canvas + jsPDF with smart page breaks

**Preserved functions**:
- Metadata extraction: `extractDocxMetadataFull`, `extractDocxMetadataFromHeaders`, `parseMetadataFromText`, `extractDocxMetadataFromBody`
- Styling: `getFormStyles` (extended with new CSS classes for modular HTML)
- PDF header: `drawHeader`
- Utilities: `dataUrlToArrayBuffer`, `arrayBufferToBase64`, `normalizeText`, `formatMonthYearForDocx`
- Parsers: `parseActivitiesTableRows`, `parseTopicsTableRows`, `parseParticipants`
- Legacy injection logic: `injectFieldValue`, `injectParticipants`, `replaceActivitiesTableInDoc`, `replaceTopicsTableInDoc`, etc. (simplified but functional, used as fallback for non-Acta documents)

### 3. `src/components/views/forms-view.tsx`
No changes needed — the existing `ImageUploader` component is already used for individual `image` type fields. Since the parser now creates 4 individual `image` fields (Foto 1-4) instead of an `image-gallery` field for Acta documents, the existing code path handles them correctly without any modifications.

## Verification
- `npx tsc --noEmit` passes (only pre-existing errors in `src/lib/auth.ts` and `src/lib/exam.ts` remain)
- `bun run lint` shows the same number of errors/warnings as before my changes (no new lint issues introduced)
- Dev server compiles successfully

## Notes
- The system works for BOTH Acta CCL and Acta COPASST documents
- The `isCopasst` flag determines which labels are used:
  - CCL: "2. OBJETIVO DE LA REUNIÓN", "Capacitación al Comité de Convivencia Laboral – CCL:", "Seguimiento y gestión del CCL:"
  - COPASST: "2. ORDEN DEL DÍA DE LA REUNIÓN", "Capacitación al COPASST:", "Seguimiento y gestión del COPASST:"
- Original DOCX header/footer metadata is still extracted and used (via `extractDocxMetadataFull`)
- CSS styling is professional with borders, padding, fonts matching the original DOCX style
- The `generateFilledPdfFromDocx` function remains the entry point but now builds modular HTML for Acta documents
- For non-Acta documents (e.g., Inducción), the legacy injection logic is preserved as a fallback
