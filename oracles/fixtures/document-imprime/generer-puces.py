#!/usr/bin/env python3
"""generer-puces.py — fabrique les fixtures de la règle DP6 de oracle-document-imprime (TF-2803, lot du 05/12/2026).

Les PPTX et les PDF sont des binaires : cette fabrique est LEUR SOURCE, versionnée avec eux. Rejouer :
    python oracles/fixtures/document-imprime/generer-puces.py
Chaque paire est la même diapositive (ou page) avant et après le défaut : une liste de 5 items, chacun fait d'une pastille (disque de 8 pt) et
d'un texte de 14 pt. Dans la verte, le centre de la pastille tombe sur la première ligne du texte ; dans la rouge, la pastille est posée
4 pt SOUS cette ligne — le défaut que le porteur a relevé le 23/11/2026 sur 7 diapositives (« pastille à décalage fixe, 4 pt sous la première
ligne, 56 occurrences »), que quatre juges avaient rendu conformes.

  puces-verte.pptx / puces-rouge.pptx   DP6 sur un PPTX : la première ligne est ESTIMÉE (marge haute du cadre + 0,6 × la taille)
  puces-verte.pdf / puces-rouge.pdf     DP6 sur un PDF : la ligne est MESURÉE (boîte de chaque ligne de texte lue par PyMuPDF)
  puces-milieu.pptx                     DP6 non mesurable : texte ancré au milieu, sur plusieurs paragraphes — dit au non_juge, jamais PASS en silence
Dépendances : python-pptx, reportlab.
"""
import os

ICI = os.path.dirname(os.path.abspath(__file__))
TAILLE = 14.0
DIAMETRE = 8.0
DECALAGE_ROUGE = 4.0     # points, vers le bas
MARGE_HAUTE = 3.6        # marge haute par défaut d'un cadre de texte PowerPoint (45720 EMU)
ITEMS = ['Cadrer le besoin avec les équipes métier', 'Concevoir le parcours cible', 'Construire et tester par lots',
         'Mettre en production avec un plan de retour', 'Mesurer les gains constatés']


def pptx_liste(rouge, chemin, milieu=False):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import MSO_ANCHOR
    from pptx.util import Pt

    prs = Presentation()
    prs.slide_width, prs.slide_height = Pt(960), Pt(540)
    s = prs.slides.add_slide(prs.slide_layouts[6])  # vierge
    noir = RGBColor(0x1A, 0x1A, 0x2E)
    if milieu:
        # un seul cadre, ancré au milieu, trois paragraphes : la première ligne ne s'estime pas sur le fichier seul
        pastille = s.shapes.add_shape(MSO_SHAPE.OVAL, Pt(60), Pt(120), Pt(DIAMETRE), Pt(DIAMETRE))
        pastille.fill.solid(); pastille.fill.fore_color.rgb = RGBColor(0x25, 0x63, 0xEB); pastille.line.fill.background()
        t = s.shapes.add_textbox(Pt(84), Pt(100), Pt(700), Pt(120))
        tf = t.text_frame; tf.vertical_anchor = MSO_ANCHOR.MIDDLE; tf.word_wrap = True
        for i, item in enumerate(ITEMS[:3]):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            r = p.add_run(); r.text = item; r.font.size = Pt(TAILLE); r.font.color.rgb = noir
        prs.save(chemin)
        return
    for i, item in enumerate(ITEMS):
        y = 100 + i * 50
        t = s.shapes.add_textbox(Pt(84), Pt(y), Pt(700), Pt(30))
        tf = t.text_frame; tf.vertical_anchor = MSO_ANCHOR.TOP; tf.word_wrap = True
        r = tf.paragraphs[0].add_run(); r.text = item; r.font.size = Pt(TAILLE); r.font.color.rgb = noir
        centre_ligne = y + MARGE_HAUTE + 0.6 * TAILLE
        centre = centre_ligne + (DECALAGE_ROUGE if rouge else 0.0)
        pastille = s.shapes.add_shape(MSO_SHAPE.OVAL, Pt(60), Pt(centre - DIAMETRE / 2), Pt(DIAMETRE), Pt(DIAMETRE))
        pastille.fill.solid(); pastille.fill.fore_color.rgb = RGBColor(0x25, 0x63, 0xEB); pastille.line.fill.background()
    prs.save(chemin)


def pdf_liste(rouge, chemin):
    from reportlab.lib.colors import HexColor
    from reportlab.pdfgen import canvas

    c = canvas.Canvas(chemin, pagesize=(960, 540))
    c.setTitle('puces')
    for i, item in enumerate(ITEMS):
        haut = 100 + i * 50                       # haut de la ligne, repère « origine en haut »
        base = 540 - (haut + 0.8 * TAILLE)        # ligne de base, repère de reportlab (origine en bas)
        c.setFillColor(HexColor('#1A1A2E')); c.setFont('Helvetica', TAILLE)
        c.drawString(84, base, item)
        # le centre de la boîte de la ligne que PyMuPDF lira : à mi-hauteur entre ascendante et descendante de Helvetica
        centre_ligne = 540 - (base + (0.905 - 0.212) / 2 * TAILLE)
        centre = centre_ligne + (DECALAGE_ROUGE if rouge else 0.0)
        c.setFillColor(HexColor('#2563EB'))
        c.circle(64, 540 - centre, DIAMETRE / 2, stroke=0, fill=1)
    c.showPage(); c.save()


if __name__ == '__main__':
    pptx_liste(False, os.path.join(ICI, 'puces-verte.pptx'))
    pptx_liste(True, os.path.join(ICI, 'puces-rouge.pptx'))
    pptx_liste(False, os.path.join(ICI, 'puces-milieu.pptx'), milieu=True)
    pdf_liste(False, os.path.join(ICI, 'puces-verte.pdf'))
    pdf_liste(True, os.path.join(ICI, 'puces-rouge.pdf'))
    print('fixtures DP6 écrites dans', ICI)
