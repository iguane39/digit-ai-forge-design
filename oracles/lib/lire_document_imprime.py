#!/usr/bin/env python3
"""lire_document_imprime.py — la géométrie d'un PPTX ou d'un PDF, en points, pour oracle-document-imprime (TF-2386).

Les oracles de la forge design lisent du HTML. Un deck PPTX ou un PDF imprimé n'a ni CSS ni DOM : ce lecteur en tire ce
qu'un rendu pose réellement, des éléments rectangulaires (aplats, textes, images) dans l'ordre de superposition, et
l'oracle les juge. Il ne juge rien lui-même.

Usage : python lire_document_imprime.py <fichier.pdf|.pptx>
Sortie (stdout, JSON) :
  { "format": "pdf"|"pptx", "metadonnees": { "createur", "producteur" },   # PDF seulement (TF-2979) : créateur et producteur déclarés par le fichier
    "pages": [ { "n": 1, "largeur": pt, "hauteur": pt, "fond": "#RRGGBB"|null,
      "tableaux": [ { "x", "y", "w", "h" } ],     # PDF seulement (TF-2892) : les tableaux lus par leurs traits, 2 lignes et 2 colonnes au moins
      "traits": [ { "x0", "y0", "x1", "y1" } ],   # PDF seulement (TF-3188) : les segments qui relient deux points (6 pt au moins), pour reconnaître un point d'attache de lien
      "elements": [ { "type": "forme"|"texte"|"image", "x", "y", "w", "h",   # points, origine en haut à gauche
          forme : "fond": "#RRGGBB"|null, "opacite": 0..1 (PPTX : <a:alpha> de l'aplat, TF-3166 ; PDF : fill_opacity), "indecidable": "dégradé"|"motif"|null,
                  PDF seulement (TF-3188) quand l'aplat peint moins de 95 % de sa boîte (disque, arc, polygone) : "chemin": [ [ [x, y] … ] … ] (sous-tracés,
                  courbes aplaties), "pair_impair": bool (règle de remplissage) ; sans "chemin", l'aplat est son rectangle
          texte : "spans": [ { "texte", "taille", "gras", "couleur": "#RRGGBB"|null, "herite": bool, "bbox": [x0,y0,x1,y1] } ]
      } ] } ], "non_juge": [ ... ] }
Ordre des éléments : PPTX, l'ordre de l'arbre des formes (arrière vers avant). PDF, tous les aplats dans l'ordre de
peinture, puis les textes et les images : l'ordre de peinture ENTRE texte et aplat n'est pas lu dans un PDF, le texte est
supposé au-dessus des aplats qui le contiennent (dit au non_juge).
Code de sortie : 0 lu, 2 illisible (motif sur stderr).
"""
import json
import os
import sys

NON_JUGE = []
MARGE = 400.0  # points ajoutés autour d'une page PDF, en mémoire, pour lire ce qui en sort
SOUS_TRACES_CONTOUR = 4  # TF-2978 : un tracé rempli fait d'au moins 4 sous-tracés disjoints est un contour (tirets, pointillé), pas un aplat
COURBE_PAS = 16  # TF-3188 : segments d'une courbe de Bézier aplatie, pour le test d'appartenance au tracé d'un aplat
RECTANGLE_PLEIN = 0.95  # TF-3188 : part de sa boîte qu'un aplat peint au moins pour être lu comme son rectangle (un rectangle arrondi à 8 px en peint 99,8 %, un disque 78,5 %)
LONGUEUR_TRAIT_MIN = 6.0  # TF-3188 : un trait relie deux points distants d'au moins 6 pt
EPAISSEUR_TRAIT_MAX = 2.0  # TF-3188 : un aplat de 2 pt ou moins de large, et long, est un trait (bordure d'un pixel de Chromium)


def est_contour_de_segments(dessin):
    """TF-2978 — vrai d'un tracé rempli qui est un CONTOUR fait de segments, pas un aplat. Chromium dessine une bordure `dashed` ou
    `dotted` comme des centaines de petits polygones remplis d'une même couleur, réunis en un seul tracé dont la boîte englobante est
    celle de la carte entière (bordure à coins arrondis : 4 tracés de 622 segments sur le rectangle de la carte). Lue comme un aplat,
    cette boîte « porte » le texte de la carte, qui se trouvait alors posé sur sa propre couleur de bordure (1,00:1). Un aplat est un
    tracé d'un seul tenant (un rectangle, un polygone, un rectangle arrondi) ; un tracé de 4 sous-tracés disjoints ou plus, sans
    rectangle plein, ne couvre pas la boîte qu'il englobe."""
    items = dessin.get('items') or []
    if any(it[0] in ('re', 'qu') for it in items):
        return False
    sous_traces, fin = 0, None
    for it in items:
        debut = it[1]
        if fin is None or abs(debut.x - fin.x) > 1e-3 or abs(debut.y - fin.y) > 1e-3:
            sous_traces += 1
        fin = it[-1]
    return sous_traces >= SOUS_TRACES_CONTOUR


def sous_traces_aplatis(dessin):
    """TF-3188 — les sous-tracés d'un tracé PyMuPDF, courbes aplaties en segments : une liste de polygones, chacun une liste de [x, y]
    arrondis au centième de point. `re` et `qu` sont des sous-tracés fermés ; `l` et `c` se chaînent tant que le début d'un item est la fin
    du précédent. Une courbe de Bézier se coupe en COURBE_PAS segments : à 120 pt de rayon, l'écart au cercle est inférieur à 0,05 pt."""
    sous, courant, fin = [], [], None

    def clore():
        nonlocal courant
        if len(courant) >= 3:
            sous.append(courant)
        courant = []

    for it in dessin.get('items') or []:
        genre = it[0]
        if genre == 're':
            clore(); fin = None
            r = it[1]
            sous.append([[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]])
            continue
        if genre == 'qu':
            clore(); fin = None
            q = it[1]
            sous.append([[p.x, p.y] for p in (q.ul, q.ur, q.lr, q.ll)])
            continue
        debut = it[1]
        if fin is None or abs(debut.x - fin.x) > 1e-3 or abs(debut.y - fin.y) > 1e-3:
            clore()
            courant = [[debut.x, debut.y]]
        if genre == 'l':
            courant.append([it[2].x, it[2].y])
            fin = it[2]
        elif genre == 'c':
            p0, p1, p2, p3 = it[1], it[2], it[3], it[4]
            for k in range(1, COURBE_PAS + 1):
                t = k / COURBE_PAS
                u = 1 - t
                courant.append([u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
                                u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y])
            fin = p3
    clore()
    return [[[round(x, 2), round(y, 2)] for x, y in sp] for sp in sous]


def chemin_reel(dessin):
    """TF-3188 — le tracé réel d'un aplat, quand il n'est PAS son rectangle : {'chemin': sous-tracés, 'pair_impair': bool}, ou None.
    Un aplat dont l'aire atteint RECTANGLE_PLEIN de sa boîte englobante (rectangle, rectangle à coins arrondis) reste lu par sa boîte, comme
    avant : le comportement des rectangles pleins ne change pas. Un disque (78,5 % de sa boîte), un arc d'anneau, un polygone n'ont pas cette aire,
    et leur boîte recouvre ce qu'ils ne peignent pas (le trou d'un anneau, le coin d'un disque) : l'oracle juge alors l'appartenance au tracé.
    Un tracé de plusieurs sous-tracés (anneau d'un seul tenant, trou) est toujours rendu : son aire ne se lit pas par un seul polygone."""
    rc = dessin['rect']
    boite = rc.width * rc.height
    if boite <= 0:
        return None
    sous = sous_traces_aplatis(dessin)
    if not sous:
        return None
    if len(sous) == 1:
        sp = sous[0]
        aire = abs(sum(sp[i][0] * sp[(i + 1) % len(sp)][1] - sp[(i + 1) % len(sp)][0] * sp[i][1] for i in range(len(sp)))) / 2.0
        if aire >= RECTANGLE_PLEIN * boite:
            return None
    return {'chemin': sous, 'pair_impair': bool(dessin.get('even_odd'))}


def traits_de_dessin(dessin):
    """TF-3188 — les TRAITS d'un tracé : des segments (ou polylignes ouvertes) qui relient deux points, rendus comme {x0, y0, x1, y1} (les deux
    bouts), au moins LONGUEUR_TRAIT_MIN de long. Un trait est un tracé sans remplissage dont les sous-tracés sont ouverts (un contour de
    rectangle est fermé : ce n'en est pas un), ou un aplat très mince (2 pt au plus) et long, comme Chromium dessine une bordure d'un pixel.
    L'oracle s'en sert pour reconnaître le point d'attache d'un lien : une pastille d'où un trait part n'est pas une puce de liste."""
    traits = []
    fill = dessin.get('fill')
    if fill is None:
        if dessin.get('color') is None:
            return traits
        debut = fin = None
        bouts = []  # (début, fin) de chaque sous-tracé de segments ou de courbes
        for it in dessin.get('items') or []:
            if it[0] not in ('l', 'c'):  # un rectangle tracé n'est pas un trait
                if debut is not None:
                    bouts.append((debut, fin))
                debut = fin = None
                continue
            if fin is None or abs(it[1].x - fin.x) > 1e-3 or abs(it[1].y - fin.y) > 1e-3:
                if debut is not None:
                    bouts.append((debut, fin))
                debut = it[1]
            fin = it[-1]
        if debut is not None:
            bouts.append((debut, fin))
        for a, b in bouts:
            if abs(a.x - b.x) <= 1e-3 and abs(a.y - b.y) <= 1e-3:
                continue  # sous-tracé fermé
            if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) ** 0.5 >= LONGUEUR_TRAIT_MIN:
                traits.append({'x0': round(a.x, 2), 'y0': round(a.y, 2), 'x1': round(b.x, 2), 'y1': round(b.y, 2)})
        return traits
    rc = dessin['rect']
    petit, grand = min(rc.width, rc.height), max(rc.width, rc.height)
    if petit <= EPAISSEUR_TRAIT_MAX and grand >= LONGUEUR_TRAIT_MIN:
        if rc.width >= rc.height:
            cy = (rc.y0 + rc.y1) / 2
            traits.append({'x0': round(rc.x0, 2), 'y0': round(cy, 2), 'x1': round(rc.x1, 2), 'y1': round(cy, 2)})
        else:
            cx = (rc.x0 + rc.x1) / 2
            traits.append({'x0': round(cx, 2), 'y0': round(rc.y0, 2), 'x1': round(cx, 2), 'y1': round(rc.y1, 2)})
    return traits


def hexa(r, g, b):
    return '#%02X%02X%02X' % (int(round(r)), int(round(g)), int(round(b)))


def hexa_flottants(t):
    return hexa(t[0] * 255, t[1] * 255, t[2] * 255)


# ── PDF ─────────────────────────────────────────────────────────────────────
def lire_pdf(chemin):
    import pymupdf
    # find_tables (TF-2892) fait écrire à PyMuPDF, sur la SORTIE STANDARD, une recommandation de paquet qui rend le JSON illisible ;
    # l'API documentée la coupe (absente des versions qui n'écrivent pas ce message).
    getattr(pymupdf, 'no_recommend_layout', lambda: None)()
    doc = pymupdf.open(chemin)
    pages = []
    ordre_pdf = False
    contours_ecartes = 0
    formes_au_trace = 0
    tableaux_indisponibles = []
    for n, page in enumerate(doc, 1):
        r = page.rect
        elements = []
        traits = []
        for d in page.get_drawings():
            traits.extend(traits_de_dessin(d))  # TF-3188 : les traits de la page (point d'attache d'un lien, filet)
            fill = d.get('fill')
            if fill is None:
                continue
            if est_contour_de_segments(d):
                contours_ecartes += 1
                continue
            rc = d['rect']
            op = d.get('fill_opacity')
            forme = {'type': 'forme', 'x': rc.x0, 'y': rc.y0, 'w': rc.width, 'h': rc.height,
                     'fond': hexa_flottants(fill), 'opacite': 1.0 if op is None else float(op), 'indecidable': None}
            reel = chemin_reel(d)  # TF-3188 : un aplat qui n'est pas son rectangle (disque, arc, polygone) porte son tracé
            if reel:
                forme.update(reel)
                formes_au_trace += 1
            elements.append(forme)
        # TF-2892 : les tableaux de la page, par la lecture de leurs traits et de leurs aplats de cellule (PyMuPDF), AVANT l'élargissement
        # de la boîte ci-dessous : leurs coordonnées sont celles de la page. Un tableau est d'au moins 2 lignes et 2 colonnes (une carte
        # seule, ou une carte et son filet, n'en est pas un). L'oracle s'en sert pour ne pas lire les cellules comme des colonnes de page.
        tableaux = []
        try:
            for t in page.find_tables().tables:
                if t.row_count >= 2 and t.col_count >= 2:
                    tableaux.append({'x': t.bbox[0], 'y': t.bbox[1], 'w': t.bbox[2] - t.bbox[0], 'h': t.bbox[3] - t.bbox[1]})
        except Exception as e:  # PyMuPDF sans find_tables, ou lecture impossible : dit au non_juge, aucun tableau reconnu
            if not tableaux_indisponibles:
                tableaux_indisponibles.append("la reconnaissance des tableaux d'un PDF a échoué (%s) : aucun tableau n'est écarté de la lecture des colonnes (DP4)" % str(e).split('\n')[0][:120])
        # Un texte qui sort de la page doit être LU pour être jugé débordant : MuPDF écarte les glyphes hors de la boîte
        # de la page, même sans TEXT_MEDIABOX_CLIP. La boîte est donc élargie de MARGE pt de chaque côté, EN MÉMOIRE (le
        # fichier n'est jamais réécrit), et les coordonnées ramenées au repère de la page d'origine.
        boite = page.mediabox
        page.set_mediabox(pymupdf.Rect(boite.x0 - MARGE, boite.y0 - MARGE, boite.x1 + MARGE, boite.y1 + MARGE))
        blocs = page.get_text('dict', flags=pymupdf.TEXTFLAGS_DICT & ~pymupdf.TEXT_MEDIABOX_CLIP)['blocks']
        for b in blocs:
            bx0, by0, bx1, by1 = [v - MARGE for v in b['bbox']]
            if b['type'] == 1:
                elements.append({'type': 'image', 'x': bx0, 'y': by0, 'w': bx1 - bx0, 'h': by1 - by0})
                continue
            spans = []
            for ligne in b.get('lines', []):
                for s in ligne.get('spans', []):
                    if not s['text'].strip():
                        continue
                    c = s['color']
                    spans.append({'texte': s['text'], 'taille': float(s['size']),
                                  'gras': bool(s['flags'] & 16) or 'bold' in s['font'].lower(),
                                  'couleur': hexa((c >> 16) & 255, (c >> 8) & 255, c & 255), 'herite': False,
                                  'bbox': [s['bbox'][0] - MARGE, s['bbox'][1] - MARGE, s['bbox'][2] - MARGE, s['bbox'][3] - MARGE]})
            if spans:
                elements.append({'type': 'texte', 'x': bx0, 'y': by0, 'w': bx1 - bx0, 'h': by1 - by0, 'spans': spans})
        pages.append({'n': n, 'largeur': r.width, 'hauteur': r.height, 'fond': '#FFFFFF', 'elements': elements, 'tableaux': tableaux, 'traits': traits})
        ordre_pdf = True
    NON_JUGE.extend(tableaux_indisponibles)
    if formes_au_trace:
        NON_JUGE.append("%d aplat(s) non rectangulaire(s) (disque, arc, polygone ; moins de %d %% de leur boîte peinte) lu(s) par leur TRACÉ : DP2 et DP3 y testent l'appartenance du centre du texte au tracé réel, pas à la boîte englobante (TF-3188)" % (formes_au_trace, int(RECTANGLE_PLEIN * 100)))
    if contours_ecartes:
        NON_JUGE.append("%d tracé(s) rempli(s) fait(s) d'au moins %d sous-tracés disjoints (bordure en tirets ou en points) écarté(s) de la lecture des aplats : un contour n'est ni le fond d'un texte ni un bandeau (TF-2978)" % (contours_ecartes, SOUS_TRACES_CONTOUR))
    if ordre_pdf:
        NON_JUGE.append("l'ordre de peinture entre un texte et un aplat n'est pas lu dans un PDF : le texte est supposé au-dessus des aplats qui le contiennent")
        NON_JUGE.append("le fond d'une page PDF est supposé blanc (le papier) ; un aplat de page entière dessiné par le document est lu comme n'importe quel aplat")
    # TF-2979, TF-2982 : ce que l'exporteur déclare de lui-même ; l'oracle y reconnaît le PDF d'une présentation.
    meta = doc.metadata or {}
    return {'format': 'pdf', 'pages': pages, 'metadonnees': {'createur': meta.get('creator') or '', 'producteur': meta.get('producer') or ''}}


# ── PPTX ────────────────────────────────────────────────────────────────────
NOMS_SCHEMA = {
    'TEXT_1': 'dk1', 'BACKGROUND_1': 'lt1', 'TEXT_2': 'dk2', 'BACKGROUND_2': 'lt2',
    'DARK_1': 'dk1', 'LIGHT_1': 'lt1', 'DARK_2': 'dk2', 'LIGHT_2': 'lt2',
    'ACCENT_1': 'accent1', 'ACCENT_2': 'accent2', 'ACCENT_3': 'accent3', 'ACCENT_4': 'accent4',
    'ACCENT_5': 'accent5', 'ACCENT_6': 'accent6', 'HYPERLINK': 'hlink', 'FOLLOWED_HYPERLINK': 'folHlink',
}
APPROX = {'brightness': 0}


def palette_du_theme(prs):
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    from lxml import etree
    try:
        part = prs.slide_masters[0].part.part_related_by(RT.THEME)
    except Exception:
        return {}
    racine = etree.fromstring(part.blob)
    ns = {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'}
    palette = {}
    schema = racine.find('.//a:clrScheme', ns)
    if schema is None:
        return {}
    for enfant in schema:
        nom = etree.QName(enfant).localname
        for c in enfant:
            if etree.QName(c).localname == 'srgbClr':
                palette[nom] = '#' + c.get('val').upper()
            elif etree.QName(c).localname == 'sysClr':
                palette[nom] = '#' + (c.get('lastClr') or 'FFFFFF').upper()
    return palette


def eclaircir(h, brightness):
    """Teinte (brightness > 0) ou ombre (< 0) d'une couleur, comme le fait PowerPoint pour lumMod/lumOff."""
    r, g, b = int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)
    if brightness > 0:
        r, g, b = [c + (255 - c) * brightness for c in (r, g, b)]
    else:
        r, g, b = [c * (1 + brightness) for c in (r, g, b)]
    return hexa(r, g, b)


def couleur_pptx(cf, palette):
    """(hex|None, herite) d'un ColorFormat python-pptx. None = couleur non résolue."""
    from pptx.enum.dml import MSO_COLOR_TYPE
    try:
        t = cf.type
    except Exception:
        return None, True
    if t == MSO_COLOR_TYPE.RGB:
        return '#' + str(cf.rgb).upper(), False
    if t == MSO_COLOR_TYPE.SCHEME:
        nom = NOMS_SCHEMA.get(cf.theme_color.name if cf.theme_color is not None else '', None)
        base = palette.get(nom) if nom else None
        if base is None:
            return None, False
        try:
            br = float(cf.brightness or 0)
        except Exception:
            br = 0.0
        if br:
            APPROX['brightness'] += 1
            return eclaircir(base, br), False
        return base, False
    return None, True


def opacite_de_aplat(sh):
    """TF-3166 — l'opacité (0..1) de l'aplat d'une forme : le `<a:alpha val>` de la couleur de son `<a:solidFill>`, en centièmes de pour
    cent en OOXML (80000 = 80 % d'opacité, soit 20 % de transparence ; 100000 ou absent = opaque). L'oracle compose l'aplat sur ce qui
    est dessous (fondDe) : sans cette lecture, un bandeau translucide se mesurait comme s'il était plein (1,00:1 pour 4,24:1 au PDF)."""
    from pptx.oxml.ns import qn
    try:
        plein = sh._element.spPr.find(qn('a:solidFill'))
        alpha = plein[0].find(qn('a:alpha')) if plein is not None and len(plein) else None
        if alpha is None:
            return 1.0
        val = alpha.get('val').strip()
        return max(0.0, min(1.0, (float(val[:-1]) * 1000 if val.endswith('%') else float(val)) / 100000.0))
    except Exception:
        return 1.0


def lire_pptx(chemin):
    from pptx import Presentation
    from pptx.enum.dml import MSO_FILL
    from pptx.enum.shapes import MSO_SHAPE_TYPE
    prs = Presentation(chemin)
    palette = palette_du_theme(prs)
    ECHELLE = 1 / 12700.0  # EMU -> points
    largeur, hauteur = prs.slide_width * ECHELLE, prs.slide_height * ECHELLE
    sans_taille = {'n': 0}
    tableaux = {'n': 0}
    translucides = {'n': 0, 'sur_fond_suppose': 0}
    pages = []

    def fond_de_diapositive(slide):
        """(couleur, declare) : le fond effectif, cherché sur la diapositive, sa disposition puis son masque ; `declare` est faux quand
        aucun des trois n'en pose un (couleur claire 1 du thème, blanc à défaut)."""
        for source in (slide, slide.slide_layout, slide.slide_layout.slide_master):
            try:
                f = source.background.fill
                if f.type == MSO_FILL.SOLID:
                    c, _ = couleur_pptx(f.fore_color, palette)
                    if c:
                        return c, True
            except Exception:
                continue
        return palette.get('lt1', '#FFFFFF'), False

    def parcourir(formes, elements, dx=0.0, dy=0.0, ex=1.0, ey=1.0):
        for sh in formes:
            try:
                x = (dx + sh.left * ECHELLE * ex) if sh.left is not None else None
                y = (dy + sh.top * ECHELLE * ey) if sh.top is not None else None
                w = sh.width * ECHELLE * ex if sh.width is not None else None
                h = sh.height * ECHELLE * ey if sh.height is not None else None
            except Exception:
                continue
            if x is None or w is None:
                continue
            if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
                try:
                    xfrm = sh._element.grpSpPr.xfrm
                    cx, cy = xfrm.chExt.cx or 1, xfrm.chExt.cy or 1
                    ox, oy = xfrm.chOff.x, xfrm.chOff.y
                    ex2, ey2 = (sh.width / cx) * ex, (sh.height / cy) * ey
                    parcourir(sh.shapes, elements, x - ox * ECHELLE * ex2, y - oy * ECHELLE * ey2, ex2, ey2)
                except Exception:
                    parcourir(sh.shapes, elements, x, y, ex, ey)
                continue
            if sh.shape_type == MSO_SHAPE_TYPE.PICTURE:
                elements.append({'type': 'image', 'x': x, 'y': y, 'w': w, 'h': h})
                continue
            if getattr(sh, 'has_table', False) and sh.has_table:
                tableaux['n'] += 1
                elements.append({'type': 'forme', 'x': x, 'y': y, 'w': w, 'h': h, 'fond': None, 'opacite': 1.0, 'indecidable': 'tableau'})
                continue
            # aplat
            try:
                f = sh.fill
                ft = f.type
            except Exception:
                f, ft = None, None
            if f is not None and ft == MSO_FILL.SOLID:
                c, _ = couleur_pptx(f.fore_color, palette)
                opacite = opacite_de_aplat(sh) if c else 1.0  # TF-3166 : l'aplat translucide est composé par l'oracle sur ce qu'il recouvre
                if opacite < 1.0:
                    translucides['n'] += 1
                elements.append({'type': 'forme', 'x': x, 'y': y, 'w': w, 'h': h, 'fond': c, 'opacite': opacite,
                                 'indecidable': None if c else 'couleur de thème non résolue'})
            elif f is not None and ft in (MSO_FILL.GRADIENT, MSO_FILL.PATTERNED, MSO_FILL.PICTURE):
                elements.append({'type': 'forme', 'x': x, 'y': y, 'w': w, 'h': h, 'fond': None, 'opacite': 1.0,
                                 'indecidable': {MSO_FILL.GRADIENT: 'dégradé', MSO_FILL.PATTERNED: 'motif', MSO_FILL.PICTURE: 'image'}[ft]})
            # texte
            if getattr(sh, 'has_text_frame', False) and sh.has_text_frame and sh.text_frame.text.strip():
                spans = []
                for p in sh.text_frame.paragraphs:
                    for r in p.runs:
                        if not r.text.strip():
                            continue
                        taille = r.font.size.pt if r.font.size is not None else (p.font.size.pt if p.font.size is not None else None)
                        if taille is None:
                            sans_taille['n'] += 1
                            taille = 18.0
                        c, herite = couleur_pptx(r.font.color, palette) if r.font.color is not None else (None, True)
                        if c is None and herite:
                            c = palette.get('dk1', '#000000')
                        gras = bool(r.font.bold) if r.font.bold is not None else bool(p.font.bold)
                        spans.append({'texte': r.text, 'taille': float(taille), 'gras': gras, 'couleur': c, 'herite': herite,
                                      'bbox': [x, y, x + w, y + h],
                                      'taille_supposee': r.font.size is None and p.font.size is None})
                if spans:
                    tf = sh.text_frame
                    # TF-2803 : de quoi estimer où tombe la première ligne (DP6) : marges du cadre, ancrage vertical (l'attribut absent vaut « haut »
                    # au schéma OOXML), interligne du premier paragraphe qui porte du texte. Aucun de ces champs n'est lu par DP1 à DP5.
                    ancres = {'TOP': 'haut', 'MIDDLE': 'milieu', 'BOTTOM': 'bas'}
                    try:
                        ancrage = ancres.get(tf.vertical_anchor.name, 'autre') if tf.vertical_anchor is not None else 'haut'
                    except Exception:
                        ancrage = 'autre'
                    interligne = None
                    premier = next((p for p in tf.paragraphs if p.text.strip()), None)
                    if premier is not None and premier.line_spacing is not None:
                        ls = premier.line_spacing
                        interligne = {'type': 'multiple', 'valeur': float(ls)} if isinstance(ls, float) else {'type': 'exact', 'valeur': float(ls) * ECHELLE}
                    elements.append({'type': 'texte', 'x': x, 'y': y, 'w': w, 'h': h, 'spans': spans,
                                     'retour_auto': bool(tf.word_wrap) if tf.word_wrap is not None else True,
                                     'ajuste': str(tf.auto_size) if tf.auto_size is not None else None,
                                     'marge_haut': float(tf.margin_top) * ECHELLE, 'marge_gauche': float(tf.margin_left) * ECHELLE,
                                     'marge_droite': float(tf.margin_right) * ECHELLE, 'ancrage': ancrage, 'interligne': interligne,
                                     'paragraphes': sum(1 for p in tf.paragraphs if p.text.strip())})

    for i, slide in enumerate(prs.slides, 1):
        elements = []
        avant = translucides['n']
        parcourir(slide.shapes, elements)
        fond, declare = fond_de_diapositive(slide)
        if translucides['n'] > avant and not declare:
            translucides['sur_fond_suppose'] += 1
        pages.append({'n': i, 'largeur': largeur, 'hauteur': hauteur, 'fond': fond, 'elements': elements})
    if sans_taille['n']:
        NON_JUGE.append(f"{sans_taille['n']} texte(s) sans taille de police explicite : 18 pt supposés (la taille héritée du masque n'est pas résolue)")
    if tableaux['n']:
        NON_JUGE.append(f"{tableaux['n']} tableau(x) PPTX : cellules non lues, rendu à mesurer sur l'export PDF")
    if translucides['sur_fond_suppose']:
        NON_JUGE.append(f"{translucides['sur_fond_suppose']} diapositive(s) à aplat translucide sans fond posé par la diapositive, sa disposition ni son masque (ou par une référence de style de thème, non lue) : l'aplat est composé sur la couleur claire 1 du thème, blanc à défaut (TF-3166)")
    if APPROX['brightness']:
        NON_JUGE.append(f"{APPROX['brightness']} couleur(s) de thème à luminosité modifiée : teinte/ombre approchée, contraste à confirmer sur l'export PDF")
    NON_JUGE.append("couleur d'un texte non explicite : la couleur de texte 1 du thème est supposée (héritage du masque non résolu)")
    NON_JUGE.append("le fond d'un texte PPTX est lu au centre de sa boîte, pas sous chaque ligne : une boîte à cheval sur deux aplats est jugée sur celui de son centre")
    return {'format': 'pptx', 'pages': pages}


def main():
    if len(sys.argv) < 2 or not os.path.isfile(sys.argv[1]):
        sys.stderr.write('fichier absent\n')
        return 2
    chemin = sys.argv[1]
    ext = os.path.splitext(chemin)[1].lower()
    try:
        if ext == '.pdf':
            doc = lire_pdf(chemin)
        elif ext == '.pptx':
            doc = lire_pptx(chemin)
        else:
            sys.stderr.write('extension non prise en charge : %s (attendu .pdf ou .pptx)\n' % ext)
            return 2
    except ImportError as e:
        sys.stderr.write('module Python manquant : %s\n' % e)
        return 2
    except Exception as e:  # fichier illisible : dit, jamais deviné
        sys.stderr.write('fichier illisible : %s: %s\n' % (type(e).__name__, e))
        return 2
    doc['non_juge'] = NON_JUGE
    sys.stdout.write(json.dumps(doc, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
