#!/usr/bin/env python3
"""generer.py — fabrique les fixtures de oracle-document-imprime (TF-2386, TF-2385).

Les PPTX et les PDF sont des binaires : cette fabrique est LEUR SOURCE, versionnée avec eux. Rejouer :
    python oracles/fixtures/document-imprime/generer.py
Chaque paire est la même page avant et après le défaut. Dépendances : python-pptx, reportlab.

  deck-verte.pptx / deck-rouge.pptx          DP1 forme accolée, DP2 contraste, DP3 débordement (PPTX)
  livret-verte.pdf / livret-rouge.pdf        DP1, DP2, DP3 (PDF imprimé)
  colonnes-verte.pdf / colonnes-rouge.pdf    DP4 pieds de colonnes inégaux, DP5 vide sous le contenu (PDF, 3 pages)
  filet-verte.pdf                            DP1 : un filet de 1 pt accolé à un bloc n'est pas un bandeau (seuil 2 px)
  programme-une-colonne-verte.pdf            DP4 (TF-2892) : une colonne de texte et deux tableaux, aucune colonne de page
  colonnes-tableau-rouge.pdf                 DP4 (TF-2892) : un tableau ET deux vraies colonnes inégales, DP4 reste rouge
  programme-sans-trait-verte.pdf             DP4 (TF-2892, 2e passe) : un tableau SANS trait ni aplat de cellule
  colonnes-texte-rouge.pdf                   DP4 (TF-2892, 2e passe) : deux colonnes de texte non alignées, DP4 reste rouge
  programme-lignes-fusionnees-verte.pdf      DP4 (TF-2892, 3e passe) : un tableau sans trait dont les lignes sont fusionnées en blocs
  colonnes-pleine-largeur-verte.pdf / -rouge.pdf  DP4 (TF-3052) : panneau latéral, deux colonnes de cartes et une carte de pleine largeur en bas ;
                                             la verte a des pieds égaux, la rouge une carte de moins à droite (32,5 mm d'écart réel)
  aplat-alpha-*.pptx (5 fichiers)          DP2 (TF-3166) : bandeau PPTX à aplat translucide ; verte, verte à fond de masque, rouge et sa jumelle composée
  cartes-pointillees-verte.pdf / -rouge.pdf  DP1, DP2 (TF-2978) : cartes à bord en tirets, imprimées par Chromium (Playwright requis)
  deck-colonnes-verte.pdf / -rouge.pdf       DP4 (TF-2979) : diapositive de 3 colonnes d'encadrés de hauteurs différentes ; la verte porte les
                                             métadonnées d'un export PowerPoint (DP4 non jouée), la rouge est la même page sans elles
  deck-intercalaire-verte.pdf / -rouge.pdf   DP5 (TF-2982) : deck de 3 diapositives dont un intercalaire ; mêmes métadonnées, mêmes jumelles
"""
import os

ICI = os.path.dirname(os.path.abspath(__file__))
MM = 72 / 25.4


def hexc(h):
    from reportlab.lib.colors import HexColor
    return HexColor(h)


# ── PPTX ────────────────────────────────────────────────────────────────────
def deck(rouge):
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.util import Pt

    prs = Presentation()
    prs.slide_width, prs.slide_height = Pt(960), Pt(540)
    s = prs.slides.add_slide(prs.slide_layouts[6])  # vierge

    def rect(x, y, w, h, fond):
        r = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Pt(x), Pt(y), Pt(w), Pt(h))
        r.fill.solid()
        r.fill.fore_color.rgb = RGBColor.from_string(fond[1:])
        r.line.fill.background()
        return r

    def texte(x, y, w, h, contenu, taille, couleur, gras=False):
        t = s.shapes.add_textbox(Pt(x), Pt(y), Pt(w), Pt(h))
        t.text_frame.word_wrap = True
        run = t.text_frame.paragraphs[0].add_run()
        run.text = contenu
        run.font.size = Pt(taille)
        run.font.bold = gras
        run.font.color.rgb = RGBColor.from_string(couleur[1:])
        return t

    texte(48, 30, 700, 50, 'Bilan du trimestre', 32, '#111827', True)
    # la carte et la barre qui l'accompagne
    rect(48, 110, 420, 120, '#F1F5F9')
    texte(60, 120, 396, 100, 'Trois chantiers livrés, deux en cours.', 20, '#111827')
    # verte : la barre à 0,15 po du bloc ; rouge : la barre ACCOLÉE au bord gauche du bloc (4,3 pt de large)
    rect(48 - 4.32 if rouge else 48 - 4.32 - 10.8, 110, 4.32, 120, '#1D4ED8')
    # le bandeau sombre et son texte
    rect(48, 270, 420, 80, '#0B1F3A')
    texte(60, 285, 396, 50, 'Prochaine étape : la recette', 20, '#3B4A63' if rouge else '#F9FAFB')
    if rouge:
        texte(820, 400, 300, 40, 'Annexe : voir le détail', 18, '#111827')  # 820 + 300 > 960
    else:
        texte(500, 400, 300, 40, 'Annexe : voir le détail', 18, '#111827')
    prs.save(os.path.join(ICI, 'deck-rouge.pptx' if rouge else 'deck-verte.pptx'))


def aplat_alpha(nom, fond_diapositive, fond_masque, bandeau, alpha, couleur_texte):
    """TF-3166 : un bandeau PPTX à aplat TRANSLUCIDE (`<a:alpha>` dans son `<a:solidFill>`) sous un texte de 14 pt, sur un fond sombre.
    `alpha` en centièmes de pour cent comme en OOXML (80000 = 80 % d'opacité, soit 20 % de transparence ; None = opaque). Le fond sombre
    se pose sur la diapositive (`fond_diapositive`) ou sur son masque (`fond_masque`, la diapositive n'en déclare pas)."""
    from pptx import Presentation
    from pptx.dml.color import RGBColor
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.oxml.ns import qn
    from pptx.util import Pt
    from lxml import etree

    prs = Presentation()
    prs.slide_width, prs.slide_height = Pt(960), Pt(540)
    s = prs.slides.add_slide(prs.slide_layouts[6])  # vierge
    cible = s if fond_diapositive else prs.slide_master
    if fond_diapositive or fond_masque:
        cible.background.fill.solid()
        cible.background.fill.fore_color.rgb = RGBColor.from_string('0B1F3A')
    b = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Pt(48), Pt(200), Pt(420), Pt(80))
    b.fill.solid()
    b.fill.fore_color.rgb = RGBColor.from_string(bandeau[1:])
    b.line.fill.background()
    if alpha is not None:
        couleur_xml = b._element.spPr.find(qn('a:solidFill'))[0]
        etree.SubElement(couleur_xml, qn('a:alpha')).set('val', str(alpha))
    t = s.shapes.add_textbox(Pt(60), Pt(220), Pt(396), Pt(40))
    t.text_frame.word_wrap = True
    run = t.text_frame.paragraphs[0].add_run()
    run.text = 'Prochaine étape : la recette'
    run.font.size = Pt(14)
    run.font.color.rgb = RGBColor.from_string(couleur_texte[1:])
    prs.save(os.path.join(ICI, nom))


def aplats_alpha():
    """Les cinq PPTX de TF-3166 (RP-248 : 1,00:1 mesuré sur un PPTX quand son PDF montrait 4,24:1). Fond #0B1F3A, bandeau #6B7C93 à 20 %
    de transparence (alpha 80000), texte de 14 pt ; l'aplat composé sur le fond vaut #586981.
      aplat-alpha-verte.pptx           texte #FFFFFF : 5,60:1 sur l'aplat composé (4,26:1 sur la couleur nue, que l'ancien lecteur mesurait)
      aplat-alpha-fond-masque-verte.pptx  la même diapositive, fond posé sur le masque : le fond effectif se cherche diapositive, disposition, masque
      aplat-alpha-rouge.pptx           texte #9FB0C6 : 2,53:1 sur l'aplat composé (1,93:1 sur la couleur nue), refusé pour sa vraie valeur
      aplat-alpha-rouge-composee.pptx  la jumelle de la rouge, le bandeau OPAQUE de la couleur composée #586981 : même contraste à 0,1 près
      aplat-alpha-sans-fond-verte.pptx aucun fond posé (thème par défaut) : bandeau #0B1F3A à 20 % de transparence composé sur le blanc supposé
                                       (#3C4C61, texte #FFFFFF à 8,76:1), et le non_juge le dit"""
    aplat_alpha('aplat-alpha-verte.pptx', True, False, '#6B7C93', 80000, '#FFFFFF')
    aplat_alpha('aplat-alpha-fond-masque-verte.pptx', False, True, '#6B7C93', 80000, '#FFFFFF')
    aplat_alpha('aplat-alpha-rouge.pptx', True, False, '#6B7C93', 80000, '#9FB0C6')
    aplat_alpha('aplat-alpha-rouge-composee.pptx', True, False, '#586981', None, '#9FB0C6')
    aplat_alpha('aplat-alpha-sans-fond-verte.pptx', False, False, '#0B1F3A', 80000, '#FFFFFF')


# ── PDF ─────────────────────────────────────────────────────────────────────
def pdf(nom, dessiner):
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(os.path.join(ICI, nom), pagesize=(595.276, 841.89), invariant=1)
    dessiner(c)
    c.save()


def haut(y):  # y mesuré depuis le haut de la page -> repère reportlab (origine en bas)
    return 841.89 - y


def aplat(c, x, y, w, h, fond):
    c.setFillColor(hexc(fond))
    c.rect(x, haut(y) - h, w, h, stroke=0, fill=1)


def ligne(c, x, y, contenu, taille, couleur, gras=False):
    c.setFillColor(hexc(couleur))
    c.setFont('Helvetica-Bold' if gras else 'Helvetica', taille)
    c.drawString(x, haut(y), contenu)


def livret(rouge):
    def dessiner(c):
        ligne(c, 40, 60, 'Livret de compétences', 24, '#111827', True)
        aplat(c, 40, 100, 300, 90, '#F1F5F9')
        ligne(c, 56, 130, 'Trois chantiers livrés', 14, '#111827')
        ligne(c, 56, 152, 'deux en cours', 14, '#111827')
        # verte : la barre à 12 pt du bloc ; rouge : ACCOLÉE à son bord gauche (4 pt de large)
        aplat(c, 40 - 4 if rouge else 40 - 4 - 12, 100, 4, 90, '#1D4ED8')
        aplat(c, 40, 230, 300, 60, '#0B1F3A')
        ligne(c, 56, 265, 'Prochaine étape : la recette', 14, '#3B4A63' if rouge else '#F9FAFB')
        # rouge : une ligne qui sort de la page par la droite
        ligne(c, 520 if rouge else 300, 400, 'Annexe : voir le détail complet', 14, '#111827')
        c.showPage()
    pdf('livret-rouge.pdf' if rouge else 'livret-verte.pdf', dessiner)


def colonnes(rouge):
    def page(c, n, gauche, droite, hauteur_carte):
        ligne(c, 40, 56, 'Dossier de compétences — page %d' % n, 16, '#111827', True)
        for x0, nb in ((40, gauche), (310, droite)):
            for i in range(nb):
                y = 90 + i * (hauteur_carte + 12)
                aplat(c, x0, y, 240, hauteur_carte, '#F1F5F9')
                ligne(c, x0 + 12, y + 28, 'Compétence %d.%d' % (n, i + 1), 12, '#111827')
        ligne(c, 280, 820, '%d / 3' % n, 9, '#4B5563')  # pied de page courant, hors contenu
        c.showPage()

    def dessiner(c):
        if rouge:
            page(c, 1, 7, 5, 88)   # DP4 : la colonne de droite finit 200 pt (70 mm) plus haut que celle de gauche
            page(c, 2, 7, 7, 80)   # DP5 : les deux colonnes finissent à 722 pt, la page la plus pleine à 778 : 19,8 mm de vide
            page(c, 3, 2, 2, 80)   # dernière page : exemptée de DP5
        else:
            page(c, 1, 7, 7, 86)   # pieds égaux (764 pt), 4,9 mm sous la page la plus pleine
            page(c, 2, 7, 7, 88)   # la page la plus pleine (778 pt)
            page(c, 3, 2, 2, 80)
    pdf('colonnes-rouge.pdf' if rouge else 'colonnes-verte.pdf', dessiner)


def filet():
    def dessiner(c):
        ligne(c, 40, 60, 'Livret de compétences', 24, '#111827', True)
        aplat(c, 40, 100, 300, 90, '#F1F5F9')
        ligne(c, 56, 130, 'Trois chantiers livrés', 14, '#111827')
        aplat(c, 40 - 1.0, 100, 1.0, 90, '#1D4ED8')  # 1 pt (1,3 px) : le filet du bloc, pas un bandeau
        c.showPage()
    pdf('filet-verte.pdf', dessiner)


def tableau(c, x, y, lignes, largeurs, traits=True):
    """Pose un tableau à traits et à en-tête teinté, comme l'export d'un tableau Word : le haut du tableau à y (depuis le haut).
    `traits=False` : le même tableau SANS trait ni aplat de cellule (TF-2892, 2e passe), que `find_tables` ne reconnaît pas."""
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, Table, TableStyle
    style = ParagraphStyle('cellule', fontName='Helvetica', fontSize=10, leading=13)
    paragraphes = [[Paragraph(t, style) for t in ligne_] for ligne_ in lignes]
    hauteurs = [[p.wrap(w - 12, 1000)[1] for p, w in zip(ligne_, largeurs)] for ligne_ in paragraphes]
    lignes_h = [max(ligne_) + 8 for ligne_ in hauteurs]
    # Le quadrillage et l'en-tête teinté d'abord, cellules vides : ce sont les traits du tableau.
    t = Table([[''] * len(largeurs) for _ in lignes], colWidths=largeurs, rowHeights=lignes_h)
    t.setStyle(TableStyle([
        ('GRID', (0, 0), (-1, -1), 0.5, hexc('#9CA3AF')),
        ('BACKGROUND', (0, 0), (-1, 0), hexc('#E5E7EB')),
    ]))
    if traits:
        t.wrapOn(c, sum(largeurs), 800)
        t.drawOn(c, x, haut(y) - sum(lignes_h))
    # Puis le texte COLONNE PAR COLONNE : l'ordre d'écriture fait lire à MuPDF un bloc par colonne de cellules, comme dans les PDF
    # exportés par Word dont le retour RD-16 vient (« la colonne de gauche (x=12.7 mm) », « celle de droite (x=144.0 mm) »).
    for k, w in enumerate(largeurs):
        haut_ligne = y
        for r, p in enumerate(paragraphes):
            p[k].drawOn(c, x + sum(largeurs[:k]) + 6, haut(haut_ligne) - 4 - hauteurs[r][k])
            haut_ligne += lignes_h[r]
    return y + sum(lignes_h)


def programme():
    """Un document Word à UNE colonne de texte qui porte des tableaux (TF-2892, retour RD-16 du 25/11/2026) : un tableau « Module /
    Contenu / Durée » de 3 colonnes à 9 lignes, un tableau « Rubrique / Détail » de 2 colonnes à 9 lignes. Les cellules d'une même
    colonne de tableau finissent à des hauteurs très différentes (une cellule de 6 lignes, ses voisines d'une ligne) : lues comme des
    colonnes de page, elles font rendre DP4 (écarts de plus de 10 mm). Aucune colonne de page : PASS attendu."""
    def dessiner(c):
        ligne(c, 36, 60, 'Programme de formation — session 2', 18, '#111827', True)
        ligne(c, 36, 84, 'Un parcours de deux jours, à une seule colonne de texte, avec deux tableaux.', 10, '#374151')
        y = tableau(c, 36, 100, [['Module', 'Contenu', 'Durée']] + [
            ['Module %d' % i, 'Notions et cas pratiques', ('Mise en situation, restitution en groupe et évaluation des acquis ; ' * (6 if i == 9 else 1)).strip()]
            for i in range(1, 10)], [174, 174, 175])
        tableau(c, 36, y + 24, [['Rubrique', 'Détail']] + [
            ['Rubrique %d' % i, ('Public concerné, prérequis, modalités d\'évaluation et d\'accès ; ' * (5 if i == 9 else 1)).strip()]
            for i in range(1, 10)], [120, 300])
        c.showPage()
    pdf('programme-une-colonne-verte.pdf', dessiner)


def programme_sans_trait():
    """Le motif des pages 5 et 6 d'un programme Word réel (TF-2892, 2e passe) : une colonne de texte, un tableau « Objectif / Évaluation
    associée » SANS trait ni aplat de cellule, dont la colonne de droite s'arrête bien plus haut que des paragraphes étroits qui suivent
    le tableau à gauche. `find_tables` ne le reconnaît pas ; seul l'alignement de ses lignes (chaque cellule de droite commence à la
    même ordonnée qu'une cellule de gauche) le désigne. La forme, pas le contenu du programme réel. PASS attendu."""
    def dessiner(c):
        ligne(c, 36, 60, 'Programme — objectifs', 18, '#111827', True)
        lignes_ = [['Objectif', 'Évaluation associée']] + [
            ['Objectif %d : savoir mener une activité de mise en pratique sur un cas réel' % i, 'Grille de validation, cas %d' % i]
            for i in range(1, 8)]
        y = tableau(c, 36, 80, lignes_, [250, 270], traits=False)
        # La suite du document : des paragraphes étroits à gauche, sous le tableau.
        for i in range(4):
            ligne(c, 36, y + 30 + i * 40, 'Critère de réussite %d : le stagiaire produit un livrable conforme.' % (i + 1), 10, '#374151')
        c.showPage()
    pdf('programme-sans-trait-verte.pdf', dessiner)


def programme_lignes_fusionnees():
    """Le motif de la page 4 d'un 2e programme Word réel (TF-2892, 3e passe) : un tableau sans trait dont MuPDF FUSIONNE la plupart des
    lignes en blocs qui traversent la gouttière (cellule de gauche et cellule de droite dans le même bloc, plus larges que 60 % de la page),
    et ne laisse séparés que 2 blocs de la colonne de droite. Aucun alignement de blocs n'y atteint 3 ; seuls les blocs qui traversent la
    gouttière désignent les lignes du tableau. Écrit ligne à ligne, les cellules de droite des lignes 1 et 3 en dernier : la forme, pas le
    contenu. PASS attendu ; la colonne de droite finit bien plus haut que la suite du texte à gauche."""
    def dessiner(c):
        ligne(c, 36, 60, 'Programme — objectifs', 18, '#111827', True)
        pas, y0 = 34, 100
        for r in range(5):
            y = y0 + r * pas
            ligne(c, 36, y, 'Objectif O%d : conduire une activité de mise en pratique' % (r + 1) if r else 'Objectif', 10, '#111827', r == 0)
            if r % 2 == 0:  # lignes 0, 2, 4 : la cellule de droite s'écrit entre les deux lignes de celle de gauche, d'où un bloc qui traverse la gouttière
                ligne(c, 322, y, 'Évaluation associée' if r == 0 else 'Grille de validation, cas %d' % (r + 1), 10, '#111827', r == 0)
            if r:
                ligne(c, 36, y + 13, 'et la restituer à l\'oral devant le groupe.', 10, '#111827')
        for r in (1, 3):  # lignes 1 et 3 : la cellule de droite écrite à part, donc un bloc à elle
            ligne(c, 322, y0 + r * pas, 'Productions %d et %d : mise en situation' % (r, r + 1), 10, '#111827')
        # La suite du document : des paragraphes étroits à gauche, sous le tableau.
        for i in range(4):
            ligne(c, 36, y0 + 5 * pas + 50 + i * 40, 'Critère de réussite %d : le stagiaire produit un livrable conforme.' % (i + 1), 10, '#374151')
        c.showPage()
    pdf('programme-lignes-fusionnees-verte.pdf', dessiner)


def colonnes_texte():
    """Le sens rouge de la 2e passe : deux vraies colonnes de TEXTE (aucun aplat), inégales, dont les blocs ne commencent pas aux mêmes
    ordonnées. L'alignement ligne à ligne ne les prend pas pour un tableau : DP4 reste rouge."""
    def dessiner(c):
        ligne(c, 40, 56, 'Notes de séance', 16, '#111827', True)
        for x0, nb, pas, decalage in ((40, 7, 80, 0), (310, 3, 97, 23)):
            for i in range(nb):
                yc = 100 + decalage + i * pas
                ligne(c, x0, yc, 'Note %d' % (i + 1), 12, '#111827', True)
                ligne(c, x0, yc + 16, 'Le texte de la note tient sur une ligne.', 10, '#374151')
        c.showPage()
    pdf('colonnes-texte-rouge.pdf', dessiner)


def colonnes_tableau():
    """Le sens rouge de TF-2892 : une page qui porte un tableau ET deux vraies colonnes de cartes inégales (6 et 3 cartes). Écarter le
    tableau de la lecture des colonnes ne doit pas masquer les colonnes de page : DP4 reste rouge, sur les cartes seules."""
    def dessiner(c):
        ligne(c, 40, 56, 'Dossier de compétences', 16, '#111827', True)
        y = tableau(c, 40, 74, [['Module', 'Contenu', 'Durée']] + [['Module %d' % i, 'Notions et cas pratiques', '2 h'] for i in range(1, 4)], [120, 280, 100])
        for x0, nb in ((40, 6), (310, 3)):
            for i in range(nb):
                yc = y + 30 + i * 72
                aplat(c, x0, yc, 240, 60, '#F1F5F9')
                ligne(c, x0 + 12, yc + 28, 'Compétence %d' % (i + 1), 12, '#111827')
        c.showPage()
    pdf('colonnes-tableau-rouge.pdf', dessiner)


def pdf_diapositives(nom, dessiner, presentation):
    """Un PDF de DIAPOSITIVES (16/9, 960 × 540 pt, le format d'une présentation PowerPoint). `presentation` pose les métadonnées que
    l'export PDF de PowerPoint écrit (créateur et producteur « Microsoft® PowerPoint® … ») ; sans elles, le même PDF est celui d'une page
    quelconque : l'oracle le juge comme une page imprimée (TF-2979, TF-2982)."""
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(os.path.join(ICI, nom), pagesize=(960, 540), invariant=1)
    exporteur = 'Microsoft® PowerPoint® pour Microsoft 365' if presentation else 'ReportLab PDF Library'
    c.setCreator(exporteur)
    c.setProducer(exporteur)
    dessiner(c)
    c.save()


def aplat_diapo(c, x, y, w, h, fond):  # y mesuré depuis le haut de la diapositive (540 pt)
    c.setFillColor(hexc(fond))
    c.rect(x, 540 - y - h, w, h, stroke=0, fill=1)


def ligne_diapo(c, x, y, contenu, taille, couleur, gras=False):
    c.setFillColor(hexc(couleur))
    c.setFont('Helvetica-Bold' if gras else 'Helvetica', taille)
    c.drawString(x, 540 - y, contenu)


def deck_colonnes(presentation):
    """TF-2979 (décision R-58 du 01/12/2026) : une diapositive de schéma de flux, trois colonnes d'encadrés de hauteurs différentes
    (250, 160 et 90 pt), chacune sous son intitulé. Sur une page imprimée, c'est un déséquilibre de colonnes (DP4 : 3 écarts de 24,7 à 56,4 mm) ;
    sur une diapositive, c'est la composition. Verte : métadonnées de PowerPoint, DP4 non jouée, PASS. Rouge : la même page sans elles,
    DP4 la lit comme des colonnes de page et la refuse."""
    def dessiner(c):
        ligne_diapo(c, 48, 70, 'Parcours de la demande', 28, '#111827', True)
        for x0, titre, hauteur, etapes in ((48, 'Avant', 250, ('Dépôt de la demande', 'Pièces jointes', 'Premier tri')),
                                           (348, 'Pendant', 160, ('Instruction', 'Avis du comité')),
                                           (648, 'Après', 90, ('Décision notifiée',))):
            ligne_diapo(c, x0, 130, titre, 18, '#111827', True)
            aplat_diapo(c, x0, 150, 264, hauteur, '#F1F5F9')
            for i, etape in enumerate(etapes):
                ligne_diapo(c, x0 + 14, 182 + i * 36, etape, 14, '#111827')
        c.showPage()
    pdf_diapositives('deck-colonnes-verte.pdf' if presentation else 'deck-colonnes-rouge.pdf', dessiner, presentation)


def deck_intercalaire(presentation):
    """TF-2982 (décision R-58 du 01/12/2026) : un deck de 3 diapositives dont la deuxième est un INTERCALAIRE (un titre de partie sur fond
    sombre, rien dessous). Sur une page imprimée, la page 2 s'arrête 50 mm plus haut que la plus pleine (DP5) ; sur une présentation,
    un intercalaire est fait ainsi. Verte : métadonnées de PowerPoint, DP5 non jouée, PASS. Rouge : la même page sans elles, DP5 la refuse."""
    def contenu(c, titre):
        ligne_diapo(c, 48, 70, titre, 28, '#111827', True)
        for i in range(10):
            ligne_diapo(c, 48, 130 + i * 32, 'Point %d : un constat posé, sa cause et le geste prévu.' % (i + 1), 14, '#111827')

    def dessiner(c):
        contenu(c, 'Contexte')
        c.showPage()
        aplat_diapo(c, 0, 0, 960, 540, '#0B1F3A')
        ligne_diapo(c, 48, 270, 'Partie 2 : la démarche', 32, '#F9FAFB', True)
        c.showPage()
        contenu(c, 'Démarche')
        c.showPage()
    pdf_diapositives('deck-intercalaire-verte.pdf' if presentation else 'deck-intercalaire-rouge.pdf', dessiner, presentation)


def cartes_pointillees(rouge):
    """TF-2978 (décision R-58 du 01/12/2026) : des cartes à fond clair (#EFFDFB), bord de 2 px en tirets (`dashed`) foncé (#0C7369) et
    texte de la couleur du bord, IMPRIMÉES PAR CHROMIUM (lib/imprimer_page.py) : c'est Chromium qui dessine une bordure en tirets comme des
    centaines de petits polygones REMPLIS réunis en un tracé par côté, et la boîte de ce tracé est, sur une carte à coins arrondis, celle de
    la carte entière (4 tracés de 622 segments). Deux cartes : l'une à coins arrondis (le tracé couvre toute la carte : DP2 lisait le texte
    sur sa propre couleur, 1,00:1), l'autre à coins droits (les côtés étroits de 1,5 pt : DP1 les lisait comme des bandeaux latéraux).
    Verte : texte #0C7369 sur #EFFDFB (5,5:1), PASS attendu. Rouge : la même page, le texte éclairci à #8FD0C7 (1,7:1 sur #EFFDFB) :
    DP2 reste refusé, sur l'aplat de la carte et non sur sa bordure."""
    import subprocess
    import sys
    import tempfile
    couleur_texte = '#8FD0C7' if rouge else '#0C7369'
    html = ('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cartes pointillées</title><style>'
            '@page{size:A4;margin:12mm}body{font-family:sans-serif;margin:0;color:#111827}h1{font-size:20pt}'
            '.carte{background:#EFFDFB;border:2px dashed #0C7369;color:%s;padding:6mm;margin-bottom:6mm;font-size:14pt}'
            '.arrondie{border-radius:8px}</style></head><body><h1>Dossier</h1>'
            '<div class="carte arrondie">Trois chantiers livrés, deux en cours.</div>'
            '<div class="carte">Prochaine étape : la recette.</div></body></html>') % couleur_texte
    with tempfile.TemporaryDirectory() as dossier:
        page = os.path.join(dossier, 'cartes.html')
        with open(page, 'w', encoding='utf-8') as f:
            f.write(html)
        sortie = os.path.join(ICI, 'cartes-pointillees-rouge.pdf' if rouge else 'cartes-pointillees-verte.pdf')
        subprocess.run([sys.executable, os.path.join(ICI, '..', '..', 'lib', 'imprimer_page.py'), page, sortie], check=True)


def colonnes_pleine_largeur(rouge):
    """TF-3052 : un panneau latéral (deux blocs empilés), deux colonnes de cartes et, tout en bas, une carte de pleine largeur de la zone
    principale (350 pt, moins de 60 % de la page : le panneau la resserre). La verte : pieds égaux (3 cartes de chaque côté), DP4 ne juge pas la
    carte à cheval, que l'ancien code rangeait dans la colonne de gauche (la colonne finissait 25,4 mm sous le panneau). La rouge : une carte de
    moins à droite, soit 32,5 mm d'écart réel entre les deux colonnes : DP4 reste rouge, sur les deux colonnes de cartes seules."""
    def dessiner(c):
        ligne(c, 200, 56, 'Fiche de synthèse', 16, '#111827', True)
        aplat(c, 30, 90, 150, 126, '#E2E8F0')     # panneau latéral : deux blocs empilés, pied à 354 pt comme la colonne de gauche
        aplat(c, 30, 226, 150, 128, '#E2E8F0')
        for x0, nb in ((200, 3), (380, 2 if rouge else 3)):
            for i in range(nb):
                y = 90 + i * 92
                aplat(c, x0, y, 170, 80, '#F1F5F9')
                ligne(c, x0 + 12, y + 28, 'Carte %d' % (i + 1), 12, '#111827')
        aplat(c, 200, 366, 350, 60, '#F1F5F9')
        ligne(c, 212, 394, 'Carte pleine largeur', 12, '#111827')
        c.showPage()
    pdf('colonnes-pleine-largeur-rouge.pdf' if rouge else 'colonnes-pleine-largeur-verte.pdf', dessiner)


if __name__ == '__main__':
    for r in (False, True):
        deck(r)
        livret(r)
        colonnes(r)
        colonnes_pleine_largeur(r)
        cartes_pointillees(r)
        deck_colonnes(not r)
        deck_intercalaire(not r)
    aplats_alpha()
    filet()
    programme()
    colonnes_tableau()
    programme_sans_trait()
    programme_lignes_fusionnees()
    colonnes_texte()
    print('fixtures document-imprime fabriquées dans', ICI)
