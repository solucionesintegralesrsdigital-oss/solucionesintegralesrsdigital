// Replica fiel de drawHeader() de src/lib/docx-fill-pdf.ts para VER el
// header del PDF de actas tal como lo genera el navegador.
import { jsPDF } from "jspdf";

const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
const pdf = doc;
const pageWidth = pdf.internal.pageSize.getWidth();
const pageHeight = pdf.internal.pageSize.getHeight();
const headerHeight = 72;
const headerTop = 0;
const margin = 32;
const boxTop = headerTop + 6;
const boxBottom = headerHeight - 2;

pdf.setFillColor(255, 255, 255);
pdf.rect(0, headerTop, pageWidth, headerHeight, "F");

const innerWidth = pageWidth - 2 * margin;
const col1Width = innerWidth * 0.25;
const col2Width = innerWidth * 0.496;
const col1End = margin + col1Width;
const col2End = col1End + col2Width;

// Logo placeholder
pdf.setDrawColor(150);
pdf.rect(margin + 10, headerTop + 10, col1Width - 20, 40);

const title = "ACTA DE REUNIÓN CCL".trim().toUpperCase();
pdf.setFont("helvetica", "bold");
pdf.setFontSize(13);
pdf.setTextColor(0, 0, 0);
const titleLines = pdf.splitTextToSize(title, col2Width - 16);
const col2Center = (col1End + col2End) / 2;
const lineHeight = 14;
const totalH = titleLines.length * lineHeight;
const fontHeight = 10;
const startY = headerTop + (headerHeight - totalH) / 2 + (lineHeight + fontHeight) / 2 - 4;
titleLines.forEach((line, i) => {
  const w = pdf.getTextWidth(line);
  pdf.text(line, col2Center - w / 2, startY + i * lineHeight);
});

const col3Center = (col2End + pageWidth - margin) / 2;
pdf.setFont("helvetica", "normal");
pdf.setFontSize(8);
pdf.setTextColor(60, 60, 60);

const drawCenteredMeta = (label, value, y) => {
  if (value) {
    pdf.setFont("helvetica", "bold");
    const labelW = pdf.getTextWidth(label);
    pdf.setFont("helvetica", "normal");
    const valueW = pdf.getTextWidth(" " + value);
    const startX = col3Center - (labelW + valueW) / 2;
    pdf.setFont("helvetica", "bold");
    pdf.text(label, startX, y);
    pdf.setFont("helvetica", "normal");
    pdf.text(" " + value, startX + labelW, y);
  } else {
    pdf.setFont("helvetica", "bold");
    const labelW = pdf.getTextWidth(label);
    pdf.text(label, col3Center - labelW / 2, y);
  }
};

const metaBlockH = 1 * 10.5 + 1 * 10.5 + 2 * 10.5;
let textY3 = boxTop + (boxBottom - boxTop - metaBlockH) / 2 + 8;

const config = { code: "GS-FR-06", version: "03", date: "22 de agosto de 2026" }; // valores extraídos del DOCX real
if (config.code) { drawCenteredMeta("Código:", config.code, textY3); textY3 += 10.5; }
if (config.version) { drawCenteredMeta("Versión:", config.version, textY3); textY3 += 10.5; }
if (config.date) {
  drawCenteredMeta("Fecha de Actualización:", null, textY3); textY3 += 10.5;
  pdf.setFont("helvetica", "normal");
  const dateW = pdf.getTextWidth(config.date);
  pdf.text(config.date, col3Center - dateW / 2, textY3);
}

// Bordes
pdf.setDrawColor(0, 0, 0);
pdf.setLineWidth(0.75);
pdf.rect(margin, boxTop, innerWidth, boxBottom - boxTop);
pdf.setLineWidth(0.5);
pdf.line(col1End, boxTop, col1End, boxBottom);
pdf.line(col2End, boxTop, col2End, boxBottom);

// Medidas de diagnóstico
pdf.setFontSize(8);
const col3W = pageWidth - margin - col2End;
const m = (lbl, w) => console.log(lbl, "=", w.toFixed(1), "pt / col3 =", col3W.toFixed(1), "pt", w > col3W - 8 ? ">>> DESBORDA" : "ok");
pdf.setFont("helvetica", "bold");
m('"Código:" bold', pdf.getTextWidth("Código:"));
pdf.setFont("helvetica", "normal");
m('" GS-FR-06"', pdf.getTextWidth(" GS-FR-06"));
pdf.setFont("helvetica", "bold");
m('"Fecha de Actualización:" bold', pdf.getTextWidth("Fecha de Actualización:"));
pdf.setFont("helvetica", "normal");
m('"22 de agosto de 2026"', pdf.getTextWidth("22 de agosto de 2026"));

pdf.save("/tmp/header-replica.pdf");
console.log("OK /tmp/header-replica.pdf");
