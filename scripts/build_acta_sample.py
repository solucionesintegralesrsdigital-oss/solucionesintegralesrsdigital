#!/usr/bin/env python3
"""Extrae el CSS de getFormStyles() en docx-fill-pdf.ts y genera un HTML
de muestra del acta (módulos 0, 1 y evidencias) para verificación visual."""
import re

SRC = "/home/z/my-project/src/lib/docx-fill-pdf.ts"
src = open(SRC, encoding="utf-8").read()

# Localizar function getFormStyles(): string { return `...`; }
m = re.search(r"function getFormStyles\(\): string \{\s*return `(.*?)`;\s*\}", src, re.S)
if not m:
    raise SystemExit("No se encontró getFormStyles")
css = m.group(1)

# Imagen de prueba 400x400 (cuadrada, como una foto)
import base64, io
try:
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (400, 400), (90, 140, 90))
    d = ImageDraw.Draw(im)
    d.rectangle([40, 40, 360, 360], outline=(255, 255, 255), width=8)
    d.ellipse([140, 140, 260, 260], fill=(230, 200, 60))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    foto = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
except Exception:
    foto = ""

fila_participante = """
        <tr>
          <td>{i}</td>
          <td>{nombre}</td>
          <td>{cargo}</td>
          <td>{si}</td>
          <td>{no}</td>
        </tr>"""

participantes = "".join([
    fila_participante.format(i=1, nombre="Ana María Rodríguez Pérez", cargo="Presidenta del comité", si="X", no="&nbsp;"),
    fila_participante.format(i=2, nombre="Carlos Andrés Gómez Ruiz", cargo="Secretario", si="X", no="&nbsp;"),
    fila_participante.format(i=3, nombre="Luisa Fernanda Martínez", cargo="Principal", si="&nbsp;", no="X"),
])

html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
body {{ margin: 0; }}
.contenedor {{ width: 794px; padding: 6px 36px 28px 36px; box-sizing: border-box; background: #fff; color: #000;
  font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; line-height: 1.4; }}
{css}
</style></head>
<body>
<div class="contenedor">
  <div class="rs-acta-document">
    <table class="rs-acta-datos">
      <tbody>
        <tr>
          <td class="rs-acta-tipo-reunion" rowspan="5">
            <div class="rs-acta-tipo-reunion-label">Tipo de Reunión:</div>
            <div class="rs-acta-tipo-reunion-value">Comité Convivencia Laboral (CCL)</div>
          </td>
          <td class="rs-acta-dato-label">N° acta</td>
          <td class="rs-acta-dato-value">004</td>
        </tr>
        <tr><td class="rs-acta-dato-label">Fecha:</td><td class="rs-acta-dato-value">14 de noviembre de 2026</td></tr>
        <tr><td class="rs-acta-dato-label">Hora inicio:</td><td class="rs-acta-dato-value">02:30 p.m.</td></tr>
        <tr><td class="rs-acta-dato-label">Hora fin:</td><td class="rs-acta-dato-value">04:00 p.m.</td></tr>
        <tr><td class="rs-acta-dato-label">Lugar:</td><td class="rs-acta-dato-value">Sala de reuniones principal</td></tr>
      </tbody>
    </table>

    <h2 class="rs-section-title">1. VERIFICACIÓN DE ASISTENCIA INTEGRANTES DEL COMITÉ</h2>
    <table class="rs-participants-table">
      <thead>
        <tr>
          <th rowspan="2" style="width: 6%;">N°</th>
          <th rowspan="2" style="width: 44%;">Nombres y Apellidos</th>
          <th rowspan="2" style="width: 26%;">Cargo</th>
          <th colspan="2" style="width: 24%;">¿Asistió?</th>
        </tr>
        <tr><th style="width: 12%;">Si</th><th style="width: 12%;">No</th></tr>
      </thead>
      <tbody>{participantes}
      </tbody>
    </table>

    <h2 class="rs-section-title">2. OBJETIVO DE LA REUNIÓN</h2>
    <div class="rs-notepad-content"><p>Realizar la reunión ordinaria del Comité de Convivencia Laboral correspondiente al mes de noviembre.</p></div>

    <h2 class="rs-section-title">3. DESARROLLO DE LA REUNIÓN (TEMAS A TRATAR)</h2>
    <p class="rs-desarrollo-item"><strong>1. Verificación del quórum:</strong></p>
    <div class="rs-notepad-content"><p>Se verificó el quórum con la asistencia de los integrantes principales del comité.</p></div>

    <p class="rs-desarrollo-item"><strong>Próxima Reunión:</strong> Diciembre de 2026</p>

    <div class="rs-force-page-break" style="height:1px; background:#eee;"></div>
    <div class="rs-evidencias-section">
      <h2 class="rs-section-title">4. EVIDENCIAS FOTOGRÁFICAS</h2>
      <table class="rs-asist-photos-table">
        <tbody>
          <tr>
            <td class="rs-asist-photo-cell"><img src="{foto}" style="width: 378px; height: 378px; object-fit: cover; display: block; margin: 0 auto;" /></td>
            <td class="rs-asist-photo-cell"><img src="{foto}" style="width: 378px; height: 378px; object-fit: cover; display: block; margin: 0 auto;" /></td>
          </tr>
          <tr>
            <td class="rs-asist-photo-cell"><div class="rs-asist-photo-placeholder">FOTO 3</div></td>
            <td class="rs-asist-photo-cell"><div class="rs-asist-photo-placeholder">FOTO 4</div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</div>
</body></html>"""

open("/tmp/acta_sample.html", "w", encoding="utf-8").write(html)
print("HTML de muestra escrito en /tmp/acta_sample.html")
