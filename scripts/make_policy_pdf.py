#!/usr/bin/env python3
# OJO: public/politica-datos.pdf ya contiene el DOCUMENTO OFICIAL
# ("POLITICA DE TRATAMIENTO Y PROTECCIÓN DE DATOS PERSONALES - RYS SAS.pdf").
# Este script solo regeneraba la versión provisional; por seguridad NO debe
# ejecutarse sin --force para no pisar el documento oficial.
import sys

if "--force" not in sys.argv:
    sys.exit("ABORTADO: public/politica-datos.pdf es el documento oficial. "
             "Ejecuta con --force solo si de verdad quieres reemplazarlo.")

from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

pdfmetrics.registerFont(TTFont("NotoSerif", "/usr/share/fonts/truetype/noto-serif-sc/NotoSerifSC-Regular.ttf"))
pdfmetrics.registerFont(TTFont("NotoSans", "/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf"))
pdfmetrics.registerFont(TTFont("NotoSansB", "/usr/share/fonts/truetype/chinese/NotoSansSC-Bold.ttf"))

OUT = "/home/z/my-project/public/politica-datos.pdf"

title_style = ParagraphStyle("title", fontName="NotoSansB", fontSize=13, leading=17, alignment=1, textColor="#00306E", spaceAfter=4)
sub_style = ParagraphStyle("sub", fontName="NotoSans", fontSize=8.5, leading=11, alignment=1, textColor="#00306E", spaceAfter=14)
body = ParagraphStyle("body", fontName="NotoSerif", fontSize=9.5, leading=14, alignment=4, spaceAfter=10)

doc = SimpleDocTemplate(OUT, pagesize=A4, leftMargin=2.2 * cm, rightMargin=2.2 * cm, topMargin=2.0 * cm, bottomMargin=2.0 * cm, title="Política de Tratamiento y Protección de Datos Personales")

story = [
    Paragraph("POLÍTICA DE TRATAMIENTO Y PROTECCIÓN DE DATOS PERSONALES", title_style),
    Paragraph("<b>Soluciones Integrales R&amp;S S.A.S. — RYS DIGITAL</b>", sub_style),
    Paragraph("<b>DOCUMENTO PROVISIONAL</b> — versión de referencia en espera del documento oficial de la política. Este archivo será reemplazado por el documento definitivo cuando sea suministrado.", ParagraphStyle("note", parent=body, fontName="NotoSans", fontSize=8.5, textColor="#5A6472")),
    Spacer(1, 8),
    Paragraph("En <b>RYS DIGITAL</b>, aplicativo de <b>Soluciones Integrales R&amp;S S.A.S.</b>, estamos comprometidos con la protección, seguridad y confidencialidad de los datos personales.", body),
    Paragraph("En cumplimiento de la Ley 1581 de 2012 y demás normas aplicables en Colombia, la información registrada será utilizada exclusivamente para fines autorizados relacionados con la gestión empresarial, laboral y de Seguridad y Salud en el Trabajo (SG-SST).", body),
    Paragraph("Garantizamos el tratamiento responsable de los datos, mediante controles de seguridad, acceso restringido y protección de la información sensible. Los titulares podrán conocer, actualizar, rectificar y solicitar la supresión de sus datos cuando legalmente corresponda.", body),
    Paragraph("El uso del aplicativo implica el deber de respetar la privacidad y confidencialidad de la información consultada.", body),
]

doc.build(story)
print("PDF generado:", OUT)
