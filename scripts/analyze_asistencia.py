#!/usr/bin/env python3
"""Analiza el DOCX 'Formato de asistencia a formación': estructura, tablas, colores."""
import sys
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

PATH = "/home/z/my-project/upload/Formato de asistencia a formación.docx"

doc = Document(PATH)

def iter_block_items(parent):
    """Itera párrafos y tablas en orden documental."""
    from docx.oxml.ns import qn
    body = parent.element.body if hasattr(parent, 'element') else parent
    for child in body.iterchildren():
        if child.tag == qn('w:p'):
            yield Paragraph(child, parent)
        elif child.tag == qn('w:tbl'):
            yield Table(child, parent)

print("=" * 70)
print("ESTRUCTURA DEL DOCUMENTO (en orden)")
print("=" * 70)

idx = 0
for block in iter_block_items(doc):
    if isinstance(block, Paragraph):
        txt = block.text.strip()
        if txt:
            # Detectar estilo / alineación
            style = block.style.name if block.style else ""
            align = str(block.alignment) if block.alignment else ""
            # Detectar color del texto
            colors = set()
            for run in block.runs:
                if run.font.color and run.font.color.rgb:
                    colors.add(str(run.font.color.rgb))
                bold = run.bold
            print(f"[P{idx}] ({style}) {txt[:120]}")
            if colors:
                print(f"      colores texto: {colors}")
            idx += 1
    elif isinstance(block, Table):
        rows = len(block.rows)
        cols = len(block.columns)
        print(f"\n[TABLA {idx}] {rows} filas x {cols} columnas:")
        # Detectar sombreado de celdas
        for ri, row in enumerate(block.rows):
            cells_txt = []
            for cell in row.cells:
                ct = cell.text.strip().replace("\n", " / ")[:60]
                # Sombreado
                shd = cell._tc.find('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}shd')
                fill = shd.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}fill') if shd is not None else None
                cells_txt.append(f"{ct}[{fill}]" if fill else ct)
            print(f"   fila {ri}: {cells_txt[:10]}")
            if ri > 25:
                print("   ... (más filas)")
                break
        idx += 1
        print()

print("\n" + "=" * 70)
print(f"Total bloques: {idx}")
