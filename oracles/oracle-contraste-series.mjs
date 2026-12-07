#!/usr/bin/env node
// oracle-contraste-series — Domaine « Graphique : la couleur d'une série se distingue de son fond » (rendu, déterministe).
//
// TF-2956 (décision R-58 du 01/12/2026). Le 28/11/2026, 31 couleurs de séries de deux tableaux de bord passaient toutes les critiques
// alors qu'elles étaient sous 3:1 contre la surface des panneaux : aucun oracle de la critique ne lisait la couleur d'une série. Une
// mesure propre à l'étape (`mesures/contraste-series.py` de l'étape version-20261127-tableaux-de-bord d'un produit, lue ici en lecture
// seule) l'avait faite à la main, sur les classes et les variables de CE produit, derrière SA connexion. Cet oracle en reprend le geste
// pour n'importe quelle page : la couleur que le navigateur calcule pour une série, telle qu'elle s'affiche, contre le fond qui la porte.
//
// Le seuil est celui d'un objet graphique : 3:1 (WCAG 2.2, critère 1.4.11 « Contraste des éléments non textuels »).
//
// Deux règles. Une série n'existe pour l'oracle que si la page la DÉCLARE ou si son tracé est reconnu sans ambiguïté :
//   CS1  une MARQUE de série (barre, tranche, courbe, pastille de légende) sous 3:1 contre le fond effectif derrière elle. Sont des
//        marques : tout élément portant `data-serie` ou `data-series` (la déclaration du produit, la voie sûre) ; et les formes d'un
//        <svg> de graphique reconnu (svg[role="img"], ou dans <figure>, .chart, [data-chart], .graphique) d'au moins 64 × 64 px, hors
//        axes, grilles, repères et fonds (classe ou identifiant qui les nomme, aria-hidden, forme qui couvre l'essentiel du graphique).
//        La couleur d'une marque est son remplissage, à défaut son trait (SVG), ou son fond (HTML), composée avec son opacité.
//        Exception (TF-3156) : un <rect> RECONNU (non déclaré), peint par son remplissage, qui porte du texte (le centre d'un <text> visible
//        tombe dans sa boîte) est une boîte de nœud, pas une marque de série : il n'est pas mesuré et le non_juge le compte. Une marque
//        DÉCLARÉE (data-serie) reste mesurée, texte ou non ; un <rect> sans texte, un cercle, un tracé et un rect peint par son seul trait aussi.
//   CS2  un JETON de série (`--serie-*`, `--series-*`, `--chart-*`, `--graph-*`, `--viz-*`, déclaré dans une feuille de la page) sous 3:1
//        contre la surface de la page (`--surface`, `--fond-surface`…, à défaut le fond effectif du <body>).
// Les deux thèmes sont mesurés (clair, puis sombre par data-theme="dark") ; un constat est dit une fois, avec les thèmes qu'il touche.
//
// Ce que l'oracle NE juge PAS est déclaré en non_juge, à chaque sortie (série non déclarée, dégradé, distinction entre séries…).
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[]} · exit 0/1/2. Sans série à juger : SKIP motivé (« aucune série à
// juger »), que le point d'entrée unique dit SANS OBJET.
// Usage : node oracle-contraste-series.mjs <fichier.html|url> [<autre cible>…] [--etat-connexion etat.json] [--attente ms]
//           [--accepter-certificat-local] [--json-only]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detecterOutillageRendu } from './lib/rendu.mjs';
import { lireGrille } from './lib/grille.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';
import { parse as couleur, contrast } from './lib/color.mjs';

const DOM = 'Graphique : contraste de la couleur d\'une série contre son fond';
const ici = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json-only');
const AVEC_VALEUR = ['--etat-connexion', '--attente'];
const opt = n => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const cibles = args.filter((a, i) => !a.startsWith('--') && !AVEC_VALEUR.includes(args[i - 1]));
const ETAT = opt('--etat-connexion');
const ATTENTE = Number(opt('--attente')) || 800;
const CERT_LOCAL = args.includes('--accepter-certificat-local');
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const SEUIL = 3;                       // WCAG 2.2, 1.4.11 : objet graphique
const LARGEUR = lireGrille().largeurConception;
const HAUTEUR = 1080;

// Les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive (lib/regles-jouees.mjs).
const REGLES_JOUEES = ['CS1', 'CS2'];
const NJ = [
  'une série que la page ne déclare pas (ni data-serie / data-series, ni jeton --serie-* / --series-* / --chart-* / --graph-* / --viz-*) et qui n\'est pas tracée dans un <svg> de graphique reconnu (svg[role="img"], <figure>, .chart, [data-chart], .graphique) n\'est pas vue : un graphique en <canvas>, en barres HTML sans déclaration ou en bibliothèque qui peint hors du DOM passe sans être mesuré — déclarer ses séries (data-serie) pour qu\'elles le soient',
  'la DISTINCTION des séries entre elles (WCAG 1.4.1, ne pas porter l\'information par la seule couleur) et la lisibilité des étiquettes : hors périmètre, cet oracle ne mesure que la couleur d\'une série contre son fond',
  'une série peinte par un dégradé, un motif ou une image (fill: url(#…)) n\'a pas de couleur unique : comptée plus bas quand elle existe, non mesurée',
  'le seuil de 3:1 est celui d\'un objet graphique (WCAG 1.4.11) ; un trait très fin ou une petite pastille exige parfois davantage pour être perçu — jugement visuel, non rendu ici',
];
const F = [];
const add = (sev, regle, msg, where) => F.push({ sev, regle, msg, where });

function sortir(verdict, code) {
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-contraste-series', domaine: DOM, artefact: cibles.join(' ') || null,
    verdict, findings: F.length || verdict === 'SKIP' ? F : [{ sev: 'info', regle: '—', msg: `${plageDeRegles(REGLES_JOUEES)} sans écart`, where: cibles.join(' ') }],
    non_juge: NJ,
  }, null, jsonOnly ? 0 : 2));
  process.exit(code);
}

if (!cibles.length) { NJ.unshift('aucune cible fournie (fichier HTML ou URL http(s))'); sortir('SKIP', 2); }
if (ETAT && !fs.existsSync(ETAT)) { NJ.unshift(`état de connexion introuvable : ${ETAT}`); sortir('SKIP', 2); }

const urls = [];
for (const c of cibles) {
  if (CERT_LOCAL && /^https:\/\//i.test(c)) {
    let hote = null; try { hote = new URL(c).hostname.toLowerCase(); } catch { /* URL illisible : refusée ci-dessous */ }
    if (!HOTES_LOCAUX.has(hote)) {
      NJ.unshift(`--accepter-certificat-local REFUSÉ pour ${c} : borné aux hôtes de boucle locale (localhost, 127.0.0.1, ::1) — rien n'a été jugé`);
      sortir('SKIP', 2);
    }
  }
  if (/^https?:\/\//i.test(c)) { urls.push(c); continue; }
  if (!fs.existsSync(c)) { NJ.unshift(`cible introuvable : ${c}`); sortir('SKIP', 2); }
  urls.push(pathToFileURL(path.resolve(c)).href);
}

const outillage = detecterOutillageRendu();
if (!outillage.python || outillage.manques.some(m => /playwright|python/i.test(m))) {
  NJ.unshift(`outillage de rendu indisponible : ${outillage.manques.join(' ; ')}`);
  sortir('SKIP', 2);
}

// ── Mesure, exécutée DANS la page rendue ───────────────────────────────────
// Rend les COULEURS résolues (sRGB) des séries et de leur fond ; le seuil et le verdict vivent ici, en Node.
const MESURE = String.raw`(seuils) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const sombreParDefaut = /dark/.test(getComputedStyle(document.documentElement).colorScheme || '') && !/light/.test(getComputedStyle(document.documentElement).colorScheme || '');
  const mixer = (haut, bas) => { const a = haut[3]; return [haut[0] * a + bas[0] * (1 - a), haut[1] * a + bas[1] * (1 - a), haut[2] * a + bas[2] * (1 - a), 1]; };
  // Le fond EFFECTIF derrière un élément : les fonds de ses ancêtres, composés de l'opaque le plus proche vers l'élément.
  const fondDerriere = (el) => {
    const couches = [];
    for (let e = el.parentElement; e; e = e.parentElement) {
      const c = rgba(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) { couches.push(c); if (c[3] >= 1) break; }
    }
    let fond = sombreParDefaut ? [18, 18, 18, 1] : [255, 255, 255, 1];
    for (let i = couches.length - 1; i >= 0; i--) fond = mixer(couches[i], fond);
    return fond;
  };
  const opaciteChaine = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0; return o; };
  const etiquette = (el) => {
    const serie = el.getAttribute('data-serie') || el.getAttribute('data-series');
    const classe = typeof el.className === 'string' ? el.className : (el.className && el.className.baseVal) || '';
    const nom = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (classe.trim() ? '.' + classe.trim().split(/\s+/)[0] : '');
    return serie ? nom + '[data-serie="' + serie + '"]' : nom;
  };
  const NOMME_DECOR = /(^|[\s_-])(axis|axes?|grid|grille|gridlines?|ticks?|graduations?|baseline|domain|background|bg|fond|cadre|frame|border|bordure|quadrillage)([\s_-]|$)/i;
  // Un <text> visible dont le centre tombe dans la boîte du <rect> : le rect porte du texte (boîte de nœud).
  let boitesTexte = 0;
  const porteTexte = (el) => {
    const svg = el.ownerSVGElement; if (!svg) return false;
    const b = el.getBoundingClientRect();
    for (const t of svg.querySelectorAll('text')) {
      if (!(t.textContent || '').trim() || !visible(t)) continue;
      const r = t.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return true;
    }
    return false;
  };
  const marques = [];
  const sansCouleur = [];
  const vu = new Set();
  const poser = (el, source) => {
    if (vu.has(el)) return; vu.add(el);
    if (!visible(el)) return;
    const s = getComputedStyle(el);
    const svg = el instanceof SVGElement;
    let paint = null; let via = null;
    if (svg) {
      const motifs = [s.fill, s.stroke];
      if (motifs.some((m) => /^url\(/.test(m))) { sansCouleur.push(etiquette(el)); return; }
      if (s.fill && s.fill !== 'none') { paint = rgba(s.fill); via = 'fill'; paint[3] *= parseFloat(s.fillOpacity); }
      if ((!paint || paint[3] === 0) && s.stroke && s.stroke !== 'none' && parseFloat(s.strokeWidth) > 0) { paint = rgba(s.stroke); via = 'stroke'; paint[3] *= parseFloat(s.strokeOpacity); }
    } else {
      const fond = rgba(s.backgroundColor);
      if (fond[3] > 0) { paint = fond; via = 'background'; }
      else if (parseFloat(s.borderTopWidth) > 0) { paint = rgba(s.borderTopColor); via = 'border'; }
    }
    if (!paint || paint[3] === 0) return;
    // TF-3156 · un <rect> RECONNU (non déclaré) peint par son remplissage qui PORTE du texte est une boîte de nœud : le texte porte l'information,
    // ce n'est pas une marque de série. Il est compté et dit au non_juge, non mesuré. Une marque déclarée (data-serie) reste mesurée.
    if (source === 'svg' && via === 'fill' && el.tagName.toLowerCase() === 'rect' && porteTexte(el)) { boitesTexte++; return; }
    paint[3] *= opaciteChaine(el);
    const fond = fondDerriere(el);
    const rendu = mixer(paint, fond);
    marques.push({ id: etiquette(el), source, via, couleur: hex(rendu), fond: hex(fond) });
  };
  // CS1 · la déclaration du produit, puis les formes d'un graphique SVG reconnu.
  for (const el of document.querySelectorAll('[data-serie], [data-series]')) poser(el, 'declaree');
  for (const svg of document.querySelectorAll('svg')) {
    const r = svg.getBoundingClientRect();
    if (r.width < 64 || r.height < 64) continue;
    const graphique = svg.matches('[role="img"]') || svg.closest('figure, .chart, [data-chart], .graphique, .graph');
    if (!graphique) continue;
    for (const el of svg.querySelectorAll('rect, path, circle, ellipse, polygon, polyline, line')) {
      if (el.matches('[data-serie], [data-series]')) continue;
      if (el.closest('[aria-hidden="true"], defs, clipPath, mask, marker, pattern, symbol')) continue;
      let decor = false;
      for (let e = el; e && e !== svg.parentElement; e = e.parentElement) {
        const classe = typeof e.className === 'string' ? e.className : (e.className && e.className.baseVal) || '';
        if (NOMME_DECOR.test(classe) || NOMME_DECOR.test(e.id || '') || NOMME_DECOR.test(e.getAttribute('data-role') || '')) { decor = true; break; }
        if (e === svg) break;
      }
      if (decor) continue;
      const b = el.getBoundingClientRect();
      if (b.width * b.height >= 0.9 * r.width * r.height) continue;   // le fond du graphique, pas une série
      poser(el, 'svg');
    }
  }
  // CS2 · les jetons de série déclarés dans les feuilles de la page, contre la surface.
  const NOM_JETON = /^--(series?|serie|chart|graph|viz)([-_0-9].*)?$/;
  const noms = new Set();
  const parcourir = (regles) => {
    for (const r of regles) {
      if (r.style) for (const n of r.style) if (n.startsWith('--') && NOM_JETON.test(n)) noms.add(n);
      if (r.cssRules) parcourir(r.cssRules);
    }
  };
  let feuillesIllisibles = 0;
  for (const feuille of document.styleSheets) { try { parcourir(feuille.cssRules); } catch (e) { feuillesIllisibles++; } }
  const hote = document.body || document.documentElement;
  const sonde = (nom) => {
    const s = document.createElement('span'); s.style.setProperty('background-color', 'var(' + nom + ')');
    hote.appendChild(s); const c = rgba(getComputedStyle(s).backgroundColor); s.remove(); return c;
  };
  let surface = null; let surfaceNom = null;
  for (const n of ['--surface', '--fond-surface', '--bg-surface', '--surface-panneau', '--surface-1', '--panel', '--card', '--carte']) {
    if (!getComputedStyle(document.documentElement).getPropertyValue(n).trim()) continue;
    const c = sonde(n); if (c[3] > 0) { surface = mixer(c, fondDerriere(hote)); surfaceNom = n; break; }
  }
  if (!surface) { const b = rgba(getComputedStyle(hote).backgroundColor); surface = mixer(b, fondDerriere(hote)); surfaceNom = 'le fond du <body>'; }
  const jetons = [];
  for (const nom of [...noms].sort()) {
    const c = sonde(nom);
    if (c[3] === 0) continue;   // valeur absente ou non-couleur (--series-count: 8)
    jetons.push({ nom, couleur: hex(mixer(c, surface)), fond: hex(surface), surface: surfaceNom });
  }
  return { marques, jetons, sans_couleur: sansCouleur, feuilles_illisibles: feuillesIllisibles, boites_texte: boitesTexte };
}`;

function mesurer(theme) {
  const r = spawnSync(outillage.python, [path.join(ici, 'lib', 'mesure_exploitabilite.py')], {
    input: JSON.stringify({ cibles: urls, largeur: LARGEUR, hauteur: HAUTEUR, etat: ETAT ? path.resolve(ETAT) : null, certificat_local: CERT_LOCAL, theme, attente: ATTENTE, mesure: MESURE, seuils: {} }),
    encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, maxBuffer: 16 * 1024 * 1024, timeout: 100000,
  });
  let sortie = null;
  try { sortie = JSON.parse((r.stdout || '').trim().split(/\r?\n/).pop()); } catch { /* illisible, dit ci-dessous */ }
  if (!sortie || !sortie.ok) return { erreur: (sortie && sortie.erreur) || (r.error && r.error.message) || (r.stderr || '').trim().split(/\r?\n/).pop() || 'sortie du pilote illisible' };
  return sortie;
}

const THEMES = [['clair', null], ['sombre', 'dark']];
// Un constat par (règle, couleur, fond) : il porte les thèmes qui le montrent, le nombre de marques et la première.
const constats = new Map();
let jugees = 0, marquesTotal = 0, jetonsTotal = 0, sansCouleur = 0, boitesTexte = 0;
const dejaVu = new Map();   // cible -> signature de la mesure du thème clair, pour dire un thème sombre identique (page sans thème sombre)
for (const [nomTheme, optTheme] of THEMES) {
  const sortie = mesurer(optTheme);
  if (sortie.erreur) { NJ.push(`thème ${nomTheme} : rendu impossible (${sortie.erreur})`); continue; }
  for (const res of sortie.resultats) {
    const ou = res.cible.startsWith('file:') ? cibles[urls.indexOf(res.cible)] : res.cible;
    if (res.erreur) { NJ.push(`${ou} : non jugé en thème ${nomTheme}, chargement en échec (${res.erreur})`); continue; }
    const m = res.mesures;
    const signature = JSON.stringify([m.marques.map(x => [x.id, x.couleur, x.fond]), m.jetons.map(x => [x.nom, x.couleur, x.fond])]);
    if (nomTheme === 'clair') dejaVu.set(res.cible, signature);
    else if (dejaVu.get(res.cible) === signature) { NJ.push(`${ou} : le thème sombre rend les mêmes couleurs que le clair — aucun thème sombre déclaré par la page, rien de plus à juger`); continue; }
    if (nomTheme === 'clair') { jugees++; marquesTotal += m.marques.length; jetonsTotal += m.jetons.length; }
    sansCouleur += m.sans_couleur.length;
    if (nomTheme === 'clair') boitesTexte += m.boites_texte;
    if (m.feuilles_illisibles) NJ.push(`${ou} : ${m.feuilles_illisibles} feuille(s) de style d'une autre origine non lue(s) : leurs jetons de série ne sont pas relevés (CS2)`);
    for (const x of m.marques) {
      const ratio = contrast(couleur(x.couleur), couleur(x.fond));
      if (ratio >= SEUIL) continue;
      const cle = `CS1|${x.couleur}|${x.fond}|${ou}`;
      const c = constats.get(cle) || { regle: 'CS1', ou, couleur: x.couleur, fond: x.fond, ratio, themes: new Set(), parTheme: {}, premier: x.id };
      c.themes.add(nomTheme); c.parTheme[nomTheme] = (c.parTheme[nomTheme] || 0) + 1; constats.set(cle, c);
    }
    for (const x of m.jetons) {
      const ratio = contrast(couleur(x.couleur), couleur(x.fond));
      if (ratio >= SEUIL) continue;
      const cle = `CS2|${x.nom}|${x.couleur}|${x.fond}|${ou}`;
      const c = constats.get(cle) || { regle: 'CS2', ou, couleur: x.couleur, fond: x.fond, ratio, themes: new Set(), parTheme: {}, premier: x.nom, surface: x.surface };
      c.themes.add(nomTheme); constats.set(cle, c);
    }
  }
}

if (!jugees && !constats.size) { NJ.push('rien n\'a pu être rendu : aucune série mesurée'); sortir('SKIP', 2); }
if (jugees && !marquesTotal && !jetonsTotal && !constats.size) {
  NJ.unshift('aucune série à juger dans le document : ni élément data-serie / data-series, ni forme d\'un <svg> de graphique reconnu, ni jeton de série (--serie-*, --series-*, --chart-*, --graph-*, --viz-*) — '
    + `${plageDeRegles(REGLES_JOUEES)} sans objet. Ce n'est pas un PASS du contraste des séries : un graphique que la page ne déclare pas n'est pas vu`);
  sortir('SKIP', 2);
}

for (const c of [...constats.values()].sort((a, b) => a.ratio - b.ratio)) {
  const themes = [...c.themes].sort().join(' et ');
  if (c.regle === 'CS1') {
    const n = Math.max(...Object.values(c.parTheme));
    add('majeur', 'CS1', `série ${c.premier}${n > 1 ? ` et ${n - 1} autre(s) marque(s) de cette couleur` : ''} : couleur ${c.couleur} sur ${c.fond}, contraste ${c.ratio.toFixed(2)}:1 < ${SEUIL}:1 (WCAG 1.4.11, objet graphique), thème ${themes} — éclaircir ou assombrir la série, ou changer le fond qui la porte`, c.ou);
  } else {
    add('majeur', 'CS2', `jeton de série ${c.premier} : couleur ${c.couleur} sur ${c.fond} (${c.surface}), contraste ${c.ratio.toFixed(2)}:1 < ${SEUIL}:1 (WCAG 1.4.11, objet graphique), thème ${themes} — corriger la valeur du jeton`, c.ou);
  }
}
if (sansCouleur) NJ.push(`${sansCouleur} série(s) peinte(s) par un dégradé, un motif ou une image : couleur non mesurée`);
if (boitesTexte) NJ.push(`${boitesTexte} boîte(s) de nœud (<rect> reconnu, peint par son remplissage, qui porte du texte) non jugée(s) comme série : le texte porte l'information. Une barre étiquetée que la page ne déclare pas passe ici sans mesure : la déclarer (data-serie) pour qu'elle soit jugée (CS1, TF-3156)`);
NJ.push(`mesuré : ${marquesTotal} marque(s) de série et ${jetonsTotal} jeton(s) de série sur ${jugees} page(s), en thème clair puis sombre`);

const durs = F.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
if (!jsonOnly) process.stderr.write(durs.length ? `FAIL — ${durs.length} série(s) sous ${SEUIL}:1\n` : `PASS — ${marquesTotal} marque(s) et ${jetonsTotal} jeton(s) de série à ${SEUIL}:1 au moins, ${plageDeRegles(REGLES_JOUEES)} sans écart\n`);
sortir(durs.length ? 'FAIL' : 'PASS', durs.length ? 1 : 0);
