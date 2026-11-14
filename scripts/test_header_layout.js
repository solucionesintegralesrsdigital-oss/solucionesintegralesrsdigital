// Verificación visual del encabezado tipo tabla (drawHeader).
// Replica los comandos de dibujo de drawHeader() en Node con jsPDF
// y genera /tmp/header_test.pdf para inspección con pdftoppm.
const path = "/home/z/my-project/node_modules/jspdf";
const { jsPDF } = require(path);
const fs = require("fs");

// Logo de prueba con proporción horizontal (como el original 3.32x1.54cm):
// PNG 332x154 generado con PIL se pasa por argumento como data URL.
const logoDataUrl = process.argv[2] || null;

const config = {
  title: "FORMATO DE ASISTENCIA A FORMACIÓN",
  code: "GS-FR-04",
  version: "03",
  date: "22 de Agosto de 2026",
  logoDataUrl,
};

const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait", compress: true });
const pageWidth = pdf.internal.pageSize.getWidth();
const headerHeight = 72;
const logoFormat = "PNG";
const logoImg = config.logoDataUrl || null;

function drawHeader() {
  const margin = 32;
  const headerTop = 0;
  const headerBottom = headerHeight;
  const boxTop = headerTop + 6;
  const boxBottom = headerBottom - 2;

  pdf.setFillColor(255, 255, 255);
  pdf.rect(0, headerTop, pageWidth, headerHeight, "F");

  const innerWidth = pageWidth - 2 * margin;
  const col1Width = innerWidth * 0.25;
  const col2Width = innerWidth * 0.496;
  const col1End = margin + col1Width;
  const col2End = col1End + col2Width;

  if (logoImg) {
    try {
      const maxLogoH = 40;
      const maxLogoW = col1Width - 10;
      let logoW = maxLogoH;
      let logoH = maxLogoH;
      try {
        const props = pdf.getImageProperties(logoImg);
        if (props?.width && props?.height) {
          const ratio = props.width / props.height;
          logoH = maxLogoH;
          logoW = logoH * ratio;
          if (logoW > maxLogoW) {
            logoW = maxLogoW;
            logoH = logoW / ratio;
          }
        }
      } catch (e) {
        console.log("getImageProperties fallback:", e.message);
      }
      console.log("logo dibujado en:", logoW.toFixed(1), "x", logoH.toFixed(1), "pt");
      const logoX = margin + (col1Width - logoW) / 2;
      const logoY = headerTop + (headerHeight - logoH) / 2;
      pdf.addImage(logoImg, logoFormat, logoX, logoY, logoW, logoH);
    } catch (e) {
      console.warn("error logo:", e.message);
    }
  }

  const title = (config.title || "").trim().toUpperCase();
  if (title) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(0, 0, 0);
    const titleLines = pdf.splitTextToSize(title, col2Width - 16);
    console.log("title lines:", titleLines.length, titleLines);
    const col2Center = (col1End + col2End) / 2;
    const lineHeight = 14;
    const totalH = titleLines.length * lineHeight;
    const fontHeight = 10;
    const startY = headerTop + (headerHeight - totalH) / 2 + (lineHeight + fontHeight) / 2 - 4;
    titleLines.forEach((line, i) => {
      const w = pdf.getTextWidth(line);
      pdf.text(line, col2Center - w / 2, startY + i * lineHeight);
    });
  }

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

  const metaBlockH =
    (config.code ? 1 : 0) * 10.5 +
    (config.version ? 1 : 0) * 10.5 +
    (config.date ? 2 : 0) * 10.5;
  let textY3 = boxTop + (boxBottom - boxTop - metaBlockH) / 2 + 8;

  if (config.code) {
    drawCenteredMeta("Código:", config.code, textY3);
    textY3 += 10.5;
  }
  if (config.version) {
    drawCenteredMeta("Versión:", config.version, textY3);
    textY3 += 10.5;
  }
  if (config.date) {
    drawCenteredMeta("Fecha de Actualización:", null, textY3);
    textY3 += 10.5;
    pdf.setFont("helvetica", "normal");
    const dateW = pdf.getTextWidth(config.date);
    pdf.text(config.date, col3Center - dateW / 2, textY3);
  }

  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.7);
  pdf.rect(margin, boxTop, innerWidth, boxBottom - boxTop);
  pdf.line(col1End, boxTop, col1End, boxBottom);
  pdf.line(col2End, boxTop, col2End, boxBottom);
}

drawHeader();

// Simular el área de contenido (lo que habría debajo del encabezado)
pdf.setDrawColor(180, 180, 180);
pdf.setLineWidth(0.3);
pdf.rect(32, headerHeight, pageWidth - 64, 700);

fs.writeFileSync("/tmp/header_test.pdf", Buffer.from(pdf.output("arraybuffer")));
console.log("PDF escrito en /tmp/header_test.pdf");
