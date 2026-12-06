#!/usr/bin/env python3
"""generer-police.py — fabrique la police d'essai de la fixture capture-polices (TF-3089).

Le fichier assets/fonts/marque-essai.ttf est un binaire : cette fabrique est SA source, versionnée avec lui. Rejouer :
    python oracles/fixtures/capture-polices/generer-police.py
Dépendance : fontTools. Chaque lettre, majuscule ou minuscule, a la chasse d'un em (1000 unités sur 1000) : la largeur
d'un texte mesurée dans la page dit sans ambiguïté si la police a chargé (large) ou si le navigateur est resté sur sa
police de repli (étroite). La police ne dessine qu'un carré : elle ne sert qu'à mesurer. Rejouée, la fabrique rend
un fichier qui ne diffère que par les horodatages de l'en-tête `head` : le binaire versionné n'est pas à remplacer.
"""
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(ICI, "assets", "fonts", "marque-essai.ttf")

LETTRES = [chr(c) for c in range(ord("a"), ord("z") + 1)] + [chr(c) for c in range(ord("A"), ord("Z") + 1)]
NOMS = [".notdef", "space"] + LETTRES


def carre():
    stylo = TTGlyphPen(None)
    stylo.moveTo((100, 0))
    stylo.lineTo((100, 700))
    stylo.lineTo((900, 700))
    stylo.lineTo((900, 0))
    stylo.closePath()
    return stylo.glyph()


def main():
    constructeur = FontBuilder(1000, isTTF=True)
    constructeur.setupGlyphOrder(NOMS)
    constructeur.setupCharacterMap({32: "space", **{ord(c): c for c in LETTRES}})
    vide = TTGlyphPen(None).glyph()
    constructeur.setupGlyf({nom: (vide if nom in (".notdef", "space") else carre()) for nom in NOMS})
    constructeur.setupHorizontalMetrics({nom: (1000, 0) for nom in NOMS})
    constructeur.setupHorizontalHeader(ascent=800, descent=-200)
    constructeur.setupNameTable({"familyName": "Marque Essai", "styleName": "Regular"})
    constructeur.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    constructeur.setupPost()
    os.makedirs(os.path.dirname(SORTIE), exist_ok=True)
    constructeur.save(SORTIE)
    print(f"police d'essai écrite : {SORTIE}")


if __name__ == "__main__":
    main()
