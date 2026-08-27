// Test del generador HTML modular para Informe de actividades
// Las funciones internas (buildInformeModularHtml, detectIsInforme) no
// se exportan públicamente. Las replicamos aquí para validar la lógica.
import type { DocumentTemplate, FormSubmission } from '../src/lib/types';
import type { TemplateField } from '../src/lib/types';

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function escapeHtml(s: string): string {
  if (!s) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
function renderMultilineText(text: string): string {
  if (!text || !text.trim()) return '<p class="rs-empty">&nbsp;</p>';
  return text.split(/\r?\n/).filter((l) => l.trim().length > 0).map((l) => `<p>${escapeHtml(l)}</p>`).join("");
}
function formatDateForDocx(s: string): string {
  if (!s) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

function buildInformeModularHtml(
  template: DocumentTemplate,
  submission: FormSubmission
): string {
  const fields = template.fields;
  const data = submission.data ?? {};
  const findField = (predicate: (lbl: string) => boolean): TemplateField | undefined =>
    fields.find((f) => predicate(normalizeText(f.label)));
  const getValue = (field: TemplateField | undefined): string => {
    if (!field) return "";
    return data[field.id] ?? field.defaultValue ?? "";
  };
  const modulo1 = buildMod1(findField, getValue);
  const modulo2 = buildMod2(findField, getValue);
  const modulo3 = buildMod3(findField, getValue);
  return `
    <div class="rs-acta-document">
      <h1 class="rs-main-title">INFORME DE ACTIVIDADES</h1>
      ${modulo1}
      ${modulo2}
      ${modulo3}
    </div>
  `;
}

function buildMod1(
  findField: (p: (l: string) => boolean) => TemplateField | undefined,
  getValue: (f: TemplateField | undefined) => string
): string {
  const empresa = getValue(findField((l) => l === "empresa"));
  const sede = getValue(findField((l) => l === "sede"));
  const fecha = formatDateForDocx(getValue(findField((l) => l === "fecha" || l.startsWith("fecha"))));
  const tipoActividad = getValue(findField((l) => l.startsWith("tipo de actividad")));
  const tema = getValue(findField((l) => l === "tema"));
  const objetivo = getValue(findField((l) => l === "objetivo"));
  const enfoque = getValue(findField((l) => l.startsWith("enfoque")));
  const responsable = getValue(findField((l) => l === "responsable"));
  const dirigida = getValue(findField((l) => l.startsWith("dirigida")));
  const tematica = getValue(findField((l) => l === "tematica"));
  return `
    <h2 class="rs-section-title">1. GENERALIDADES</h2>
    <table class="rs-data-table">
      <tr><td><strong>Empresa:</strong></td><td>${escapeHtml(empresa)}</td><td><strong>Sede:</strong></td><td>${escapeHtml(sede)}</td></tr>
      <tr><td><strong>Fecha:</strong></td><td>${escapeHtml(fecha)}</td><td><strong>Tipo de Actividad:</strong></td><td>${escapeHtml(tipoActividad)}</td></tr>
      <tr><td><strong>Tema:</strong></td><td colspan="3">${escapeHtml(tema)}</td></tr>
      <tr><td><strong>Objetivo:</strong></td><td colspan="3">${renderMultilineText(objetivo)}</td></tr>
      <tr><td><strong>Enfoque:</strong></td><td colspan="3">${escapeHtml(enfoque)}</td></tr>
      <tr><td><strong>Responsable:</strong></td><td>${escapeHtml(responsable)}</td><td><strong>Dirigida a:</strong></td><td>${escapeHtml(dirigida)}</td></tr>
      <tr><td><strong>Temática:</strong></td><td colspan="3">${escapeHtml(tematica)}</td></tr>
    </table>
  `;
}
function buildMod2(
  findField: (p: (l: string) => boolean) => TemplateField | undefined,
  getValue: (f: TemplateField | undefined) => string
): string {
  const value = getValue(findField((l) => l.startsWith("desarrollo de la actividad")));
  return `
    <h2 class="rs-section-title">2. DESARROLLO DE LA ACTIVIDAD (TEMAS A TRATAR)</h2>
    <div class="rs-notepad-content">${renderMultilineText(value)}</div>
  `;
}
function buildMod3(
  findField: (p: (l: string) => boolean) => TemplateField | undefined,
  getValue: (f: TemplateField | undefined) => string
): string {
  const value = getValue(findField((l) => l.startsWith("conclusiones")));
  return `
    <h2 class="rs-section-title">3. CONCLUSIONES Y/O RECOMENDACIÓN GENERALES</h2>
    <div class="rs-notepad-content">${renderMultilineText(value)}</div>
  `;
}

const template: DocumentTemplate = {
  id: 'test-informe',
  name: 'Informe de actividades',
  description: 'Test informe',
  fields: [
    { id: 'f1', label: 'Empresa', type: 'company', required: false },
    { id: 'f2', label: 'Sede', type: 'text', required: false },
    { id: 'f3', label: 'Fecha', type: 'date', required: false },
    { id: 'f4', label: 'Tipo de Actividad', type: 'select', required: false, options: ['Reunión', 'Capacitación'], defaultValue: 'Capacitación' },
    { id: 'f5', label: 'Tema', type: 'text', required: false },
    { id: 'f6', label: 'Objetivo', type: 'textarea', required: false },
    { id: 'f7', label: 'Enfoque a intervenir', type: 'text', required: false },
    { id: 'f8', label: 'Responsable', type: 'text', required: false },
    { id: 'f9', label: 'Firma', type: 'signature', required: false },
    { id: 'f10', label: 'Dirigida a', type: 'text', required: false },
    { id: 'f11', label: 'Temática', type: 'text', required: false },
    { id: 'f12', label: 'Desarrollo de la actividad (Temas a tratar)', type: 'notepad', required: false, defaultValue: 'Texto del desarrollo...' },
    { id: 'f13', label: 'Conclusiones y/o recomendación generales', type: 'notepad', required: false, defaultValue: 'Texto conclusiones...' },
    { id: 'f14', label: 'Foto 1', type: 'image', required: false },
    { id: 'f15', label: 'Foto 2', type: 'image', required: false },
    { id: 'f16', label: 'Foto 3', type: 'image', required: false },
    { id: 'f17', label: 'Foto 4', type: 'image', required: false },
  ],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const submission: FormSubmission = {
  id: 'sub-1',
  templateId: 'test-informe',
  data: {
    f1: 'Mi Empresa SAC',
    f2: 'Bogotá',
    f3: '2026-08-27',
    f4: 'Capacitación',
    f5: 'Orden y 5S en el trabajo',
    f6: 'Sensibilizar sobre el orden y la metodología 5S',
    f7: 'Comportamiento organizacional',
    f8: 'Juan Pérez',
    f10: 'Personal operativo',
    f11: 'Seguridad y salud ocupacional',
    f12: 'Párrafo 1 del desarrollo.\nPárrafo 2 del desarrollo.',
    f13: 'Conclusión principal del informe.',
  },
  status: 'draft',
  createdAt: new Date(),
  updatedAt: new Date(),
};

console.log('Generando HTML modular (réplica)...');
const html = buildInformeModularHtml(template, submission);
console.log('--- HTML GENERADO ---');
console.log(html);
