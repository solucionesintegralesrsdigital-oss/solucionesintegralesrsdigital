// ============================================================
// Nota de constancia de firma digital y tratamiento de datos
// ------------------------------------------------------------
// Se agrega al FINAL del listado de asistencia en el PDF generado
// para los formatos configurados (en negrita y justificado):
//   1. Formato de asistencia a formación
//   2. Inducción SG-SST 2026 - SEACOR
//   3. Firmas de Reunión
//   4. GS-FR-20 Acta de recibido a satisfacción
//   5. FORMATO DE SOCIALIZACION DE AT
//   6. Norma de seguridad
//   7. Socialización infografía
//   8. Inducción SST 2027
//
// Punto único de mantenimiento: si se necesita cambiar el texto,
// los formatos o el estilo, se edita SOLO este archivo.
// ============================================================

/** Texto exacto de la nota (requerimiento del usuario). */
export const ATTENDANCE_NOTE_TEXT =
  "Nota: Mediante la firma digital del presente documento, el participante deja constancia de haber recibido la información aquí descrita. Los datos personales suministrados serán tratados conforme a la Política de Tratamiento de Datos Personales de SOLUCIONES INTEGRALES RYS S.A.S. y a la normatividad legal vigente.";

/**
 * Patrones sobre el nombre NORMALIZADO del formato (minúsculas, sin
 * acentos, sin puntuación — misma normalización de docx-fill-pdf.ts)
 * que identifican los formatos que deben llevar la nota.
 */
const ATTENDANCE_FORMAT_PATTERNS: RegExp[] = [
  /formato de asistencia/,      // "Formato de asistencia a formación" y variantes
  /asistencia a formacion/,     // variante sin la palabra "formato"
  /induccion/,                  // "Inducción SG-SST 2026 - SEACOR", "Inducción SST 2027"
  /firmas de reunion/,          // "Firmas de Reunión"
  /acta de recibido/,           // "GS-FR-20 Acta de recibido a satisfacción"
  /recibido a satisfaccion/,    // variante del nombre anterior
  /socializacion de at/,        // "FORMATO DE SOCIALIZACION DE AT"
  /norma de seguridad/,         // "Norma de seguridad"
  /infografia/,                 // "Socialización infografía"
];

/** Normaliza un nombre igual que el resto de detectores del proyecto. */
function normalizeName(name: string): string {
  return (name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** ¿Este formato (por nombre) debe llevar la nota al final del listado? */
export function isAttendanceNoteFormat(name: string): boolean {
  const n = normalizeName(name);
  return ATTENDANCE_FORMAT_PATTERNS.some((re) => re.test(n));
}

/** ¿Esta plantilla debe llevar la nota? (envuelven isAttendanceNoteFormat) */
export function templateHasAttendanceNote(
  template: { name?: string } | null | undefined
): boolean {
  return isAttendanceNoteFormat(template?.name ?? "");
}

/**
 * HTML de la nota para las rutas HTML→PDF (docx-fill-pdf.ts).
 * Estilos INLINE (negrita + justificado) para que no dependan del CSS
 * del documento y html2canvas los aplique siempre. break-inside: avoid
 * evita que la nota quede partida entre dos páginas.
 */
export function buildAttendanceNoteHtml(): string {
  return (
    `<p class="rs-attendance-note" ` +
    `style="font-weight: bold; text-align: justify; text-justify: inter-word; ` +
    `font-size: 9.5pt; line-height: 1.45; margin: 14px 0 0 0; ` +
    `break-inside: avoid; page-break-inside: avoid;">` +
    `${ATTENDANCE_NOTE_TEXT}</p>`
  );
}

/** Parte un texto en líneas de ~95 caracteres sin cortar palabras. */
function wordWrap(text: string, maxChars = 95): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + (current ? " " : "") + w).length > maxChars) {
      if (current) lines.push(current);
      current = w;
    } else {
      current += (current ? " " : "") + w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Líneas de la nota para el generador PDF genérico (pdf-generator.ts),
 * que imprime una línea de texto por renglón (sin ajuste automático):
 * se pre-corta en ~95 caracteres para que no se desborde de la página.
 */
export function buildAttendanceNoteLines(): string[] {
  return wordWrap(ATTENDANCE_NOTE_TEXT);
}