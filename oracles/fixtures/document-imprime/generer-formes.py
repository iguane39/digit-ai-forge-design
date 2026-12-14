#!/usr/bin/env python3
"""generer-formes.py — fabrique les fixtures de TF-3188 de oracle-document-imprime : un aplat se juge par son tracé, pas par son rectangle englobant.

Les PDF sont des binaires : cette fabrique est LEUR SOURCE, versionnée avec eux. Rejouer :
    python oracles/fixtures/document-imprime/generer-formes.py
Chaque fichier est une diapositive de 960 × 540 pt, aux métadonnées d'un export PowerPoint (DP4 et DP5 n'y sont pas jouées). Dépendance : reportlab.

  anneau-verte.pdf / anneau-rouge.pdf       DP2, DP3 : un anneau en 3 arcs pleins (sombre, bleu, clair), le sombre peint en dernier. Son rectangle
                                            englobant couvre le trou, l'arc clair et un coin vide. La verte pose le texte sombre « 42 % » SUR l'arc clair
                                            (14:1 réels), « IA » dans le trou (sur le papier) et « 3 à 4 » dans le coin vide de l'arc sombre : l'ancien code
                                            lisait « 42 % » et « IA » à 1,00:1 sur l'arc sombre et « 3 à 4 » comme débordant de l'arc. La rouge éclaircit
                                            « 42 % » à #C5D6EF : 1,3:1 réels sur l'arc clair, que l'ancien code lisait sur l'arc sombre (passait à tort).
  disques-verte.pdf / disques-rouge.pdf     DP3 : trois disques pleins, chacun avec une étiquette « Étape n » à cheval sur son bord, dont le centre est hors
                                            du disque (le rectangle englobant du disque en recouvre un tiers : l'ancien code les disait déborder). La rouge ajoute
                                            un disque de 30 pt de rayon qui porte une étiquette de 140 pt : centre dans le disque, texte qui en sort, DP3 refusé.
  lien-pastille-verte.pdf / -rouge.pdf      DP6 : trois points d'attache de lien (pastille de 8 pt reliée à un trait qui part de son bord), à 4,3 pt SOUS la
                                            ligne du texte voisin : l'ancien code les lisait comme des puces décalées. La rouge laisse deux points d'attache
                                            et détache la 3e pastille de son trait : une vraie puce décalée de 4,3 pt, seul DP6 attendu.
"""
import math
import os

ICI = os.path.dirname(os.path.abspath(__file__))
HAUTEUR = 540.0


def hexc(h):
    from reportlab.lib.colors import HexColor
    return HexColor(h)


def pdf_diapositive(nom, dessiner):
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(os.path.join(ICI, nom), pagesize=(960, HAUTEUR), invariant=1)
    exporteur = 'Microsoft® PowerPoint® pour Microsoft 365'
    c.setCreator(exporteur)
    c.setProducer(exporteur)
    dessiner(c)
    c.showPage()
    c.save()


def texte(c, x, y, contenu, taille, couleur, gras=False):  # y mesuré depuis le haut de la diapositive : ligne de base
    c.setFillColor(hexc(couleur))
    c.setFont('Helvetica-Bold' if gras else 'Helvetica', taille)
    c.drawString(x, HAUTEUR - y, contenu)


def arc_plein(c, cx, cy, r_ext, r_int, debut, fin, fond):
    """Secteur d'anneau plein, angles en degrés (sens trigonométrique, repère de reportlab : origine en bas)."""
    p = c.beginPath()
    p.moveTo(cx + r_ext * math.cos(math.radians(debut)), cy + r_ext * math.sin(math.radians(debut)))
    p.arcTo(cx - r_ext, cy - r_ext, cx + r_ext, cy + r_ext, startAng=debut, extent=fin - debut)
    p.lineTo(cx + r_int * math.cos(math.radians(fin)), cy + r_int * math.sin(math.radians(fin)))
    p.arcTo(cx - r_int, cy - r_int, cx + r_int, cy + r_int, startAng=fin, extent=debut - fin)
    p.close()
    c.setFillColor(hexc(fond))
    c.drawPath(p, stroke=0, fill=1)


def disque(c, cx, cy_haut, r, fond):
    c.setFillColor(hexc(fond))
    c.circle(cx, HAUTEUR - cy_haut, r, stroke=0, fill=1)


def anneau(rouge):
    """L'anneau de 120 pt de rayon extérieur, 70 pt de trou, centré en (480, 270). Peint du clair vers le sombre : le rectangle de l'arc sombre
    (x 360 à 600, y 152 à 390 du bas) est le dernier peint, il recouvre donc tout ce que l'ancien code lisait sous lui."""
    def dessiner(c):
        texte(c, 48, 70, 'Répartition des usages', 28, '#111827', True)
        cx, cy = 480.0, HAUTEUR - 270.0
        arc_plein(c, cx, cy, 120, 70, 300, 360, '#DCE9FB')   # l'arc clair, 60°, en bas à droite
        arc_plein(c, cx, cy, 120, 70, 260, 300, '#2563EB')   # l'arc bleu, 40°
        arc_plein(c, cx, cy, 120, 70, 0, 260, '#0B1F3A')     # l'arc sombre, 260°, peint en dernier
        texte(c, 550, 322, '42 %', 12, '#C5D6EF' if rouge else '#0B1F3A')  # sur l'arc clair, au milieu de son épaisseur
        texte(c, 463, 278, 'IA', 24, '#0B1F3A', True)                      # dans le trou : sur le papier
        texte(c, 346, 384, '3 à 4', 12, '#111827')                         # dans le coin vide du rectangle de l'arc sombre
    pdf_diapositive('anneau-rouge.pdf' if rouge else 'anneau-verte.pdf', dessiner)


def disques(rouge):
    def dessiner(c):
        texte(c, 48, 70, 'Trois étapes', 28, '#111827', True)
        for i, cx in enumerate((160, 340, 520), 1):
            disque(c, cx, 200, 34, '#2563EB')
            # l'étiquette commence à 20 pt à droite du centre : elle recouvre le bas du disque et sort de son bord ; son centre est à 48 pt du centre du disque
            texte(c, cx + 20, 230, 'Étape %d' % i, 12, '#111827')
        if rouge:
            disque(c, 700, 200, 30, '#2563EB')
            texte(c, 630, 205, 'Validation finale du lot', 12, '#FFFFFF')   # centrée dans le disque de 60 pt, 140 pt de large
    pdf_diapositive('disques-rouge.pdf' if rouge else 'disques-verte.pdf', dessiner)


def liens(rouge):
    """Un nœud = une ligne de texte de 14 pt et, à sa gauche, une pastille de 8 pt dont le centre est 4,3 pt SOUS le centre de la ligne ; la pastille
    d'un point d'attache part d'un trait qui rejoint le nœud suivant. Helvetica : le centre de la boîte de ligne lue par PyMuPDF est à
    (0,905 − 0,212) / 2 × taille au-dessus de la ligne de base (même calcul que generer-puces.py)."""
    taille, diametre, decalage = 14.0, 8.0, 3.7
    def dessiner(c):
        for i, (nom, relie) in enumerate((('Source de données', True), ('Transformation', True), ('Restitution', not rouge))):
            haut = 120 + i * 90
            base = HAUTEUR - (haut + 0.8 * taille)
            c.setFillColor(hexc('#1A1A2E')); c.setFont('Helvetica', taille)
            c.drawString(84, base, nom)
            centre_ligne = HAUTEUR - (base + (0.905 - 0.212) / 2 * taille)
            centre = centre_ligne + decalage
            if relie:
                c.setStrokeColor(hexc('#64748B')); c.setLineWidth(1.5)
                c.line(64 - diametre / 2, HAUTEUR - centre, 20, HAUTEUR - centre - 50)   # le trait part du bord gauche de la pastille
            c.setFillColor(hexc('#2563EB'))
            c.circle(64, HAUTEUR - centre, diametre / 2, stroke=0, fill=1)
    pdf_diapositive('lien-pastille-rouge.pdf' if rouge else 'lien-pastille-verte.pdf', dessiner)


if __name__ == '__main__':
    for r in (False, True):
        anneau(r)
        disques(r)
        liens(r)
    print('fixtures TF-3188 écrites dans', ICI)
