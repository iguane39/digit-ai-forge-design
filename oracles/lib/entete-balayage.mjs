// lib/entete-balayage.mjs — le jugement du balayage des en-têtes et des barres de navigation entre 1024 et 1600 px (TF-3152).
//
// LE FAIT (Produit-82, retour du 07/12/2026, RT-171). Un en-tête débordait de 1208 à 1320 px, sur 9 rôles de l'application, alors que
// `run-oracles-design` le jugeait PASS : sa grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390) ne pose aucune largeur entre 1440 et 1024,
// et un débordement qui ne vit qu'entre deux largeurs de la grille n'existe pas pour elle. Au-dessus de 1320 px, le même en-tête se comprimait :
// 666 px de haut, logo à 40 px, sans qu'aucun juge le relève.
//
// CE MODULE EST PUR. Il ne lance aucun navigateur : `oracle-entete-balayage.mjs` mesure, ce module juge. Entrée : une mesure par largeur
//   [{ largeur, mesures: { vw, elements: [{ i, nom, anc, h, l, debord, defile, logo: { nom, l, h } | null }] } }]
// où `i` désigne l'élément (le même d'une largeur à l'autre), `anc` l'élément reconnu qui le contient (-1 : aucun), `debord` la part, en px,
// de son contenu visible qui dépasse sa boîte ou la fenêtre, `defile` un défilement horizontal voulu (overflow-x auto ou scroll).
//
// LES RÈGLES, SEUILS CHOISIS PAR LA FORGE (jamais une norme ; ils se lisent ici et dans `mesures.seuils` du rapport) :
//   EB1  débordement horizontal d'un en-tête ou d'une barre de navigation, à une largeur du balayage — bloquant
//   EB2  en-tête qui s'EMPILE : sa hauteur à une largeur du balayage, contre sa hauteur à la largeur de référence (la largeur de conception).
//        Bloquant au triple et à 120 px de plus ; avertissement au double et à 64 px de plus
//   EB3  logo COMPRIMÉ : sa largeur rendue contre sa largeur à la largeur de référence. Bloquant sous la moitié ; avertissement sous les trois quarts
export const SEUILS = {
  debord_px: 1,              // sous ce dépassement (sous-pixel, arrondi), rien n'est dit
  hauteur_avert: { ratio: 2, delta_px: 64 },
  hauteur_bloquant: { ratio: 3, delta_px: 120 },
  logo_avert: 0.75,
  logo_bloquant: 0.5,
};
export const BALAYAGE = { min: 1024, max: 1600, pas_defaut: 16, pas_min: 8, pas_max: 16 };

/** Les largeurs du balayage : de `min` à `max` inclus, par `pas`. Un pas hors de 8 à 16 px est refusé (rend null), jamais corrigé en silence. */
export function largeursDuBalayage(pas = BALAYAGE.pas_defaut, { min = BALAYAGE.min, max = BALAYAGE.max } = {}) {
  if (!Number.isInteger(pas) || pas < BALAYAGE.pas_min || pas > BALAYAGE.pas_max) return null;
  const out = [];
  for (let w = min; w <= max; w += pas) out.push(w);
  if (out[out.length - 1] !== max) out.push(max);
  return out;
}

/** Les suites de largeurs CONSÉCUTIVES du balayage : [[1216, 1232, 1248], [1400]] → des intervalles lus « de 1216 à 1248 px ». */
export function intervalles(largeurs, grille) {
  const rang = new Map(grille.map((w, k) => [w, k]));
  const tri = [...new Set(largeurs)].filter(w => rang.has(w)).sort((a, b) => a - b);
  const suites = [];
  for (const w of tri) {
    const fin = suites[suites.length - 1];
    if (fin && rang.get(w) === rang.get(fin[fin.length - 1]) + 1) fin.push(w); else suites.push([w]);
  }
  return suites;
}
export const direIntervalles = suites => suites.map(s => (s.length === 1 ? `${s[0]} px` : `de ${s[0]} à ${s[s.length - 1]} px`)).join(', ');

/**
 * Juge un écran. `grille` : les largeurs du balayage (sans la référence). `reference` : la largeur à laquelle l'en-tête est tenu pour sain.
 * Rend { constats, compte } ; un constat porte { sev, regle, msg, element, largeurs, extra }.
 */
export function jugerBalayage(parLargeur, { grille, reference, pas }) {
  const constats = [];
  const compte = { elements: 0, defilent: 0, sans_reference: 0, largeurs_mesurees: 0 };
  const dans = parLargeur.filter(x => grille.includes(x.largeur));
  const ref = parLargeur.find(x => x.largeur === reference);
  compte.largeurs_mesurees = dans.length;
  const noms = new Map();   // i → nom (le premier vu)
  const ancetre = new Map();
  for (const x of parLargeur) for (const e of x.mesures.elements) { if (!noms.has(e.i)) { noms.set(e.i, e.nom); ancetre.set(e.i, e.anc); } }
  compte.elements = noms.size;

  // EB1 : les largeurs où chaque élément déborde, et de combien au plus.
  const debords = new Map();   // i → { largeurs: [], max: 0 }
  for (const x of dans) {
    for (const e of x.mesures.elements) {
      if (e.defile) { compte.defilent++; continue; }
      if (e.debord > SEUILS.debord_px) {
        const d = debords.get(e.i) || { largeurs: [], max: 0 };
        d.largeurs.push(x.largeur); d.max = Math.max(d.max, e.debord); debords.set(e.i, d);
      }
    }
  }
  // Un défaut n'est pas dit deux fois : un élément reconnu qui n'est en défaut qu'aux largeurs où le conteneur reconnu qui l'enferme l'est aussi
  // (la navigation d'un en-tête qui déborde, le logo d'une barre qui se comprime) est tu, et son conteneur le nomme (« dont : … »).
  const ancetreDe = (i, de) => { for (let a = ancetre.get(i); a !== undefined && a !== -1; a = ancetre.get(a)) if (a === de) return true; return false; };
  const externes = m => [...m.keys()].filter(i => ![...m.keys()].some(j => j !== i && ancetreDe(i, j) && m.get(i).largeurs.every(w => m.get(j).largeurs.includes(w))));
  const contenus = (m, i) => [...m.keys()].filter(j => j !== i && ancetreDe(j, i) && m.get(j).largeurs.every(w => m.get(i).largeurs.includes(w))).map(j => noms.get(j));
  const dont = (m, i) => { const c = contenus(m, i); return c.length ? ` (dont : ${c.join(', ')})` : ''; };
  for (const i of externes(debords)) {
    const d = debords.get(i);
    const suites = intervalles(d.largeurs, grille);
    constats.push({ sev: 'bloquant', regle: 'EB1', element: noms.get(i), largeurs: d.largeurs,
      msg: `${noms.get(i)}${dont(debords, i)} DÉBORDE à ${d.largeurs.length} largeur(s) sur ${grille.length} du balayage (pas ${pas} px) : ${direIntervalles(suites)}, jusqu'à ${Math.round(d.max)} px au-delà de sa boîte ou de la fenêtre. `
        + 'Entre deux largeurs de la grille de rendu, cet en-tête casse : un point de rupture manque, ou un élément ne se replie pas — le replier, ou ouvrir un défilement voulu (overflow-x: auto)',
      extra: { intervalles: suites.map(s => [s[0], s[s.length - 1]]), debord_max_px: Math.round(d.max) } });
  }

  // EB2 et EB3 : contre la largeur de référence.
  const hauts = new Map(); const logos = new Map();
  for (const x of dans) {
    for (const e of x.mesures.elements) {
      const r = ref && ref.mesures.elements.find(y => y.i === e.i);
      if (!r) { compte.sans_reference++; continue; }
      const dh = e.h - r.h;
      const rh = r.h > 0 ? e.h / r.h : 1;
      if (rh >= SEUILS.hauteur_avert.ratio && dh >= SEUILS.hauteur_avert.delta_px) {
        const bloque = rh >= SEUILS.hauteur_bloquant.ratio && dh >= SEUILS.hauteur_bloquant.delta_px;
        const h = hauts.get(e.i) || { largeurs: [], bloquant: false, max: 0, ref: r.h };
        h.largeurs.push(x.largeur); h.bloquant = h.bloquant || bloque; h.max = Math.max(h.max, e.h); hauts.set(e.i, h);
      }
      if (e.logo && r.logo && r.logo.l > 0) {
        const rl = Math.min(e.logo.l / r.logo.l, r.logo.h > 0 ? e.logo.h / r.logo.h : 1);
        if (rl < SEUILS.logo_avert) {
          const l = logos.get(e.i) || { largeurs: [], bloquant: false, min: Infinity, ref: r.logo.l, nom: e.logo.nom };
          l.largeurs.push(x.largeur); l.bloquant = l.bloquant || rl < SEUILS.logo_bloquant; l.min = Math.min(l.min, e.logo.l); logos.set(e.i, l);
        }
      }
    }
  }
  const hautsRetenus = externes(hauts); const logosRetenus = externes(logos);
  for (const [i, h] of [...hauts].filter(([i]) => hautsRetenus.includes(i))) {
    const suites = intervalles(h.largeurs, grille);
    constats.push({ sev: h.bloquant ? 'bloquant' : 'avertissement', regle: 'EB2', element: noms.get(i), largeurs: h.largeurs,
      msg: `${noms.get(i)}${dont(hauts, i)} S'EMPILE à ${h.largeurs.length} largeur(s) sur ${grille.length} du balayage : ${direIntervalles(suites)}, jusqu'à ${Math.round(h.max)} px de haut contre ${Math.round(h.ref)} px à ${reference} px `
        + `(seuil ${SEUILS.hauteur_avert.ratio}× et ${SEUILS.hauteur_avert.delta_px} px de plus, bloquant à ${SEUILS.hauteur_bloquant.ratio}× et ${SEUILS.hauteur_bloquant.delta_px} px). Un en-tête qui s'empile mange l'écran : replier ses éléments, ou les ranger dans un menu`,
      extra: { intervalles: suites.map(s => [s[0], s[s.length - 1]]), hauteur_max_px: Math.round(h.max), hauteur_reference_px: Math.round(h.ref) } });
  }
  for (const [i, l] of [...logos].filter(([i]) => logosRetenus.includes(i))) {
    const suites = intervalles(l.largeurs, grille);
    constats.push({ sev: l.bloquant ? 'bloquant' : 'avertissement', regle: 'EB3', element: noms.get(i), largeurs: l.largeurs,
      msg: `le logo de ${noms.get(i)}${dont(logos, i)} (${l.nom}) est COMPRIMÉ à ${l.largeurs.length} largeur(s) sur ${grille.length} du balayage : ${direIntervalles(suites)}, jusqu'à ${Math.round(l.min)} px de large contre ${Math.round(l.ref)} px à ${reference} px `
        + `(avertissement sous ${Math.round(SEUILS.logo_avert * 100)} %, bloquant sous ${Math.round(SEUILS.logo_bloquant * 100)} %). Un logo ne rétrécit pas sous la pression de son voisin : lui poser flex-shrink: 0 et une largeur minimale`,
      extra: { intervalles: suites.map(s => [s[0], s[s.length - 1]]), logo_min_px: Math.round(l.min), logo_reference_px: Math.round(l.ref) } });
  }
  return { constats, compte };
}
