#!/usr/bin/env python3
"""Detalles del DOCX: colores de texto, headers/footers, merges, imágenes."""
from docx import Document
from docx.oxml.ns import qn
import zipfile

PATH = "/home/z/my-project/upload/Formato de asistencia a formación.docx"
doc = Document(PATH)

print("=== COLORES DE TEXTO Y MERGES (tabla 0) ===")
tbl = doc.tables[0]
for ri, row in enumerate(tbl.rows):
    seen = set()
    for ci, cell in enumerate(row.cells):
        if id(cell._tc) in seen:
            continue
        seen.add(id(cell._tc))
        txt = cell.text.strip()[:40]
        if txt:
            colors = set()
            for p in cell.paragraphs:
                for run in p.runs:
                    if run.font.color and run.font.color.rgb:
                        colors.add(str(run.font.color.rgb))
            print(f"  r{ri}c{ci}: '{txt}' colores:{colors or 'auto'}")

print("\n=== IMÁGENES EN EL DOC ===")
with zipfile.ZipFile(PATH) as z:
    for n in z.namelist():
        if "media" in n or "header" in n or "footer" in n:
            info = z.getinfo(n)
            print(f"  {n} ({info.file_size} bytes)")

print("\n=== SECCIÓN: tamaño página / márgenes ===")
sec = doc.sections[0]
print(f"  page: {sec.page_width.cm:.1f} x {sec.page_height.cm:.1f} cm, orient: {sec.orientation}")
print(f"  margins L{sec.left_margin.cm:.1f} R{sec.right_margin.cm:.1f} T{sec.top_margin.cm:.1f} B{sec.bottom_margin.cm:.1f} cm")

print("\n=== Fuentes de párrafos en celdas clave ===")
tbl1 = doc.tables[1]
for ri, row in enumerate(tbl1.rows):
    for cell in row.cells:
        t = cell.text.strip()
        if t:
            szs = set()
            for p in cell.paragraphs:
                for run in p.runs:
                    if run.font.size:
                        szs.add(run.font.size.pt)
            print(f"  SOPORTES tabla r{ri}: '{t}' tamaños:{szs or 'default'}")
            break

# Anchos de columna aproximados de tabla 0
print("\n=== Grid de tabla 0 (anchos) ===")
grid = tbl._tbl.find(qn('w:tblGrid'))
if grid is not None:
    total = 0
    widths = []
    for gc in grid.findall(qn('w:gridCol')):
        w = int(gc.get(qn('w:w')) or 0)
        widths.append(w)
        total += w
    print(f"  anchos (twips): {widths}, total={total} twips = {total/567:.1f} cm")
