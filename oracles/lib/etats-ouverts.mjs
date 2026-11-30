// lib/etats-ouverts.mjs — la page porte-t-elle des éléments repliés que `render_page.py --etats-ouverts` sait ouvrir ? (TF-2918)
//
// La détection n'est pas inventée ici : elle reprend, sur le texte de la page, ce que TOUT_DEPLIER_JS de render_page.py
// (digit-ai-page-html) ouvre et compte à l'exécution, et le champ de recherche que l'option remplit :
//   - tout <details>                                                         → « details »
//   - une ligne de détail : un élément portant data-detail (tr[data-detail]) → « lignes de détail »
//     (render_page l'ouvre par le bouton[aria-controls] dont la cible porte data-detail)
//   - le premier déclencheur de panneau, .tf-btn ou .dd-btn                  → « déclencheurs de panneau »
//   - le premier champ de recherche, input[type=search] ou .tf-search        → « champs de recherche »
// Ce que render_page n'ouvre pas ne vaut PAS détection : un <dialog>, un aria-expanded="false" qui n'est ni un déclencheur .tf-btn/.dd-btn
// ni le bouton d'une ligne de détail. L'option jouée dessus ne ferait rien et render_page rendrait « états ouverts NON JOUÉS » ;
// ces éléments se comptent à part (`non_ouverts`) pour que le rapport dise ce que l'option ne couvre pas.
//
// Une page dont les éléments repliés naissent d'un script (rien dans le texte statique) n'est pas détectée ici : le rapport garde alors
// la phrase de limite de render_page (--etats-ouverts, --matrice-etats) et la page se rejoue par l'option explicite.

const sansCommentaires = (html) => String(html || '').replace(/<!--[\s\S]*?-->/g, '');
const compter = (texte, re) => (texte.match(re) || []).length;
// Les balises ouvrantes dont l'attribut class porte ce jeton.
const classe = (nom) => new RegExp(`<[a-z][^>]*\\sclass\\s*=\\s*(?:"[^"]*(?<![\\w-])${nom}(?![\\w-])[^"]*"|'[^']*(?<![\\w-])${nom}(?![\\w-])[^']*')`, 'gi');
const BALISE_DETAIL = /<[a-z][^>]*\sdata-detail(?=[\s=>/])[^>]*>/gi;
const BALISE_REPLIEE = /<[a-z][^>]*\saria-expanded\s*=\s*["']false["'][^>]*>/gi;
const DECLENCHEUR = /\sclass\s*=\s*["'][^"']*(?<![\w-])(tf-btn|dd-btn)(?![\w-])/i;

export function elementsRepliables(html) {
  const t = sansCommentaires(html);
  const details = compter(t, /<details\b/gi);
  const lignes = compter(t, BALISE_DETAIL);
  const declencheurs = compter(t, classe('tf-btn')) + compter(t, classe('dd-btn'));
  const recherche = compter(t, /<input\b[^>]*\stype\s*=\s*["']?search\b/gi) + compter(t, classe('tf-search'));
  const dialogues = compter(t, /<dialog\b/gi);
  // aria-expanded="false" que render_page n'ouvre pas : ni un déclencheur .tf-btn/.dd-btn, ni le bouton (aria-controls) d'une ligne de détail.
  const idsDetail = new Set((t.match(BALISE_DETAIL) || []).map(b => (/\sid\s*=\s*["']([^"']+)["']/i.exec(b) || [])[1]).filter(Boolean));
  const repliesAutres = (t.match(BALISE_REPLIEE) || []).filter(b =>
    !DECLENCHEUR.test(b) && !idsDetail.has((/\saria-controls\s*=\s*["']([^"']+)["']/i.exec(b) || [])[1])).length;
  const total = details + lignes + declencheurs + recherche;
  const parties = [];
  if (details) parties.push(`${details} details`);
  if (lignes) parties.push(`${lignes} ligne(s) de détail (data-detail)`);
  if (declencheurs) parties.push(`${declencheurs} déclencheur(s) de panneau (.tf-btn, .dd-btn)`);
  if (recherche) parties.push(`${recherche} champ(s) de recherche`);
  return {
    total, details, lignes, declencheurs, recherche,
    non_ouverts: dialogues + repliesAutres,
    dit: parties.join(', '),
  };
}
