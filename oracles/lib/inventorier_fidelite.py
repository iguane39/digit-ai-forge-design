#!/usr/bin/env python3
"""inventorier_fidelite.py — le geste de navigateur d'oracle-fidelite-maquette.mjs (TF-2890).

Usage : python inventorier_fidelite.py <spec.json>
  spec : {"largeur": 1440, "hauteur": 900, "hauteur_max": 6000,
          "sources": [{"adresse": "<file://…#ecran ou http://127.0.0.1…>", "capture": "<fichier.png>"}]}
Sortie (stdout) : {"resultats": [{"adresse": …, "ok": true, "inventaire": {…}} | {"adresse": …, "ok": false, "motif": "…"}]}
Code de sortie : 0 fait (chaque source dit son propre résultat), 2 impossible (module ou navigateur absent, spec illisible : motif sur stderr).

L'inventaire ne compte que ce qui est VISIBLE à la largeur donnée : l'écran d'une maquette à plusieurs écrans se choisit par
son ancre (#ecran), les écrans cachés ne comptent pas. Le mouvement est réduit à sa fin (prefers-reduced-motion: reduce) :
deux rendus d'une même page rendent le même inventaire.
"""
import json
import sys

# Le relevé joué dans la page. Il rend des comptes par genre, jamais des sélecteurs : la maquette et la page n'ont pas à
# partager leur balisage, seulement leurs régions, leurs composants et leur squelette de colonnes.
RELEVE = r"""
() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
      if (a.hidden) return false;
      const s = getComputedStyle(a);
      if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || parseFloat(s.opacity) === 0) return false;
    }
    return true;
  };
  const tous = (sel) => [...document.querySelectorAll(sel)].filter(visible);
  const horsSection = (el) => !el.parentElement || !el.parentElement.closest('article, section, aside, main, [role=main]');
  const compter = (els) => new Set(els).size;

  const regions = {
    'en-tête': compter([...tous('header').filter(horsSection), ...tous('[role=banner]')]),
    'navigation': compter(tous('nav, [role=navigation]')),
    'contenu principal': compter(tous('main, [role=main]')),
    'panneau latéral': compter(tous('aside, [role=complementary]')),
    'pied de page': compter([...tous('footer').filter(horsSection), ...tous('[role=contentinfo]')]),
    'recherche': compter([...tous('search, [role=search]'), ...tous('input[type=search]').map((i) => i.closest('form') || i)]),
  };

  const champs = tous('input, select, textarea').filter((i) => !/^(hidden|submit|button|reset|image|checkbox|radio|file|range|color)$/i.test(i.type || ''));
  const tableaux = [...tous('table').filter((t) => t.rows && t.rows.length >= 2), ...tous('[role=table], [role=grid], [role=treegrid]')];
  const graphiques = tous('svg, canvas').filter((g) => {
    if (g.parentElement && g.parentElement.closest('svg')) return false;
    if (g.closest('button, a, [role=button], label')) return false;
    const r = g.getBoundingClientRect();
    return r.width >= 80 && r.height >= 60;
  });
  const images = tous('img, picture').filter((i) => { const r = i.getBoundingClientRect(); return r.width >= 48 && r.height >= 48 && !(i.tagName === 'IMG' && i.parentElement && i.parentElement.tagName === 'PICTURE'); });
  const listes = tous('ul, ol').filter((l) => !l.closest('nav, [role=navigation], table, [role=tablist], [role=menu], [role=listbox]') && [...l.children].filter((c) => c.tagName === 'LI' && visible(c)).length >= 3);
  // Une série de cartes : un parent dont au moins 3 enfants visibles partagent la balise et la classe, chacun assez haut pour
  // porter un contenu (60 px), hors navigation, tableau et liste à puces simple.
  const series = [];
  for (const parent of tous('body *')) {
    if (parent.closest('nav, [role=navigation], table, [role=tablist], select, svg, [role=listbox], [role=menu]')) continue;
    const enfants = [...parent.children].filter((c) => c.className && typeof c.className === 'string' && c.className.trim() && visible(c) && c.getBoundingClientRect().height >= 60 && !/^(OPTION|TR|TD|TH|BR|SCRIPT|STYLE)$/.test(c.tagName));
    const groupes = new Map();
    for (const c of enfants) { const cle = c.tagName + '.' + c.className.trim().split(/\s+/).sort().join('.'); groupes.set(cle, (groupes.get(cle) || 0) + 1); }
    if ([...groupes.values()].some((n) => n >= 3)) series.push(parent);
  }
  const ariane = tous('nav[aria-label], [class*=breadcrumb], [class*=ariane]').filter((n) => /ariane|breadcrumb/i.test((n.getAttribute('aria-label') || '') + ' ' + (typeof n.className === 'string' ? n.className : '')));
  const pagination = tous('nav[aria-label], [class*=pagination]').filter((n) => /pagination/i.test((n.getAttribute('aria-label') || '') + ' ' + (typeof n.className === 'string' ? n.className : '')));

  const composants = {
    'tableau': compter(tableaux),
    'formulaire': compter(tous('form')),
    'champ de saisie': compter(champs),
    'case ou bascule': compter(tous('input[type=checkbox], input[type=radio], [role=switch], [role=checkbox], [role=radio]')),
    'bouton': compter(tous('button, [role=button], input[type=submit], input[type=button], input[type=reset]')),
    'graphique': compter(graphiques),
    'image': compter(images),
    'onglets': compter(tous('[role=tablist]')),
    'liste': compter(listes),
    'série de cartes': compter(series),
    'dialogue': compter(tous('dialog[open], [role=dialog], [role=alertdialog]')),
    'fil d\'Ariane': compter(ariane),
    'pagination': compter(pagination),
  };

  const intitules = tous('h1, h2, h3').map((h) => (h.innerText || h.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 60);

  // Le squelette : le plus grand nombre de blocs de mise en page posés CÔTE À CÔTE sur une même ligne, relevé tous les 40 px
  // dans le premier écran et demi. Un bloc fait au moins 12 % de la largeur et 160 px de haut ; deux blocs côte à côte ne se
  // recouvrent pas de plus de 4 px. Une ligne compte le nombre maximal de blocs disjoints qui la traversent.
  const blocs = tous('body *').map((el) => el.getBoundingClientRect()).filter((r) => r.width >= vw * 0.12 && r.height >= 160 && r.width <= vw + 1)
    .map((r) => ({ x0: r.left + window.scrollX, x1: r.right + window.scrollX, y0: r.top + window.scrollY, y1: r.bottom + window.scrollY }));
  let colonnes = 0; let ligneColonnes = null;
  for (let y = 20; y < vh * 1.5; y += 40) {
    const coupes = blocs.filter((b) => b.y0 <= y && b.y1 >= y).sort((a, b) => a.x1 - b.x1);
    let n = 0; let fin = -Infinity;
    for (const b of coupes) { if (b.x0 >= fin - 4) { n++; fin = b.x1; } }
    if (n > colonnes) { colonnes = n; ligneColonnes = y; }
  }
  return {
    largeur_fenetre: vw,
    hauteur_document: document.documentElement.scrollHeight,
    titre: document.title || '',
    regions, composants, intitules, colonnes, ligne_colonnes: ligneColonnes,
  };
}
"""


def main():
    if len(sys.argv) != 2:
        sys.stderr.write('usage : inventorier_fidelite.py <spec.json>\n')
        return 2
    try:
        with open(sys.argv[1], encoding='utf-8') as f:
            spec = json.load(f)
    except Exception as e:
        sys.stderr.write('spec illisible : %s\n' % e)
        return 2
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as e:
        sys.stderr.write('module Python manquant : %s\n' % e)
        return 2
    largeur, hauteur = int(spec.get('largeur', 1440)), int(spec.get('hauteur', 900))
    hauteur_max = int(spec.get('hauteur_max', 6000))
    resultats = []
    try:
        with sync_playwright() as p:
            navigateur = p.chromium.launch()
            for s in spec['sources']:
                contexte = navigateur.new_context(viewport={'width': largeur, 'height': hauteur}, reduced_motion='reduce')
                page = contexte.new_page()
                try:
                    reponse = page.goto(s['adresse'], wait_until='load', timeout=30000)
                    if reponse is not None and reponse.status >= 400:
                        raise RuntimeError('HTTP %d' % reponse.status)
                    page.evaluate('() => document.fonts && document.fonts.ready')
                    page.wait_for_timeout(300)
                    inventaire = page.evaluate(RELEVE)
                    if s.get('capture'):
                        haut = min(int(inventaire['hauteur_document']), hauteur_max)
                        page.screenshot(path=s['capture'], full_page=True, clip={'x': 0, 'y': 0, 'width': largeur, 'height': max(haut, 1)})
                    resultats.append({'adresse': s['adresse'], 'ok': True, 'inventaire': inventaire})
                except Exception as e:
                    resultats.append({'adresse': s['adresse'], 'ok': False, 'motif': '%s: %s' % (type(e).__name__, str(e)[:200])})
                finally:
                    contexte.close()
            navigateur.close()
    except Exception as e:
        sys.stderr.write('navigateur impossible : %s: %s\n' % (type(e).__name__, str(e)[:200]))
        return 2
    sys.stdout.write(json.dumps({'resultats': resultats}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
