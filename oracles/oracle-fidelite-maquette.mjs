#!/usr/bin/env node
// oracle-fidelite-maquette — Domaine « Fidélité d'une page à la maquette dont elle se réclame : mêmes régions, mêmes composants, même squelette ? ».
//
// POURQUOI IL EXISTE (TF-2890, lot Produit-82 du 26/11/2026, RT-60). Une page déclarée « portée de la maquette » a passé
// render_page, la critique d'implémentation et la relecture d'intention sans avoir ni la structure ni les composants de la
// maquette ; le porteur l'a vu sur deux captures côte à côte. Tous ces juges lisent la page contre des règles générales,
// aucun contre la maquette elle-même. Celui-ci rend la maquette et la page à la MÊME largeur, en relève l'inventaire, et
// pose les deux captures côte à côte dans une planche que la relecture d'intention peut lire.
//
// COMMENT IL JUGE. Chaque source est rendue par un navigateur (lib/inventorier_fidelite.py) ; seul ce qui est VISIBLE à la
// largeur compte, et l'écran d'une maquette à plusieurs écrans se choisit par son ancre (maquette.html#tableau). L'inventaire
// est fait de comptes par genre, jamais de sélecteurs : la page n'a pas à reprendre le balisage de la maquette.
//   - régions : en-tête, navigation, contenu principal, panneau latéral, pied de page, recherche (balises et rôles ARIA) ;
//   - composants : tableau, formulaire, champ de saisie, case ou bascule, bouton, graphique, image, onglets, liste,
//     série de cartes (au moins 3 enfants de même balise et classe, 60 px de haut chacun), dialogue, fil d'Ariane, pagination ;
//   - squelette : le plus grand nombre de blocs de mise en page posés côte à côte dans le premier écran et demi ;
//   - intitulés : les titres h1 à h3.
//
// LES RÈGLES.
//   FM1  région de la maquette absente de la page (bloquant) : la maquette en montre au moins une, la page aucune.
//   FM2  composant de la maquette absent de la page (bloquant) : même lecture, par genre de composant.
//   FM3  composant en nombre très inférieur (avertissement) : la maquette en montre au moins 2, la page moins de la moitié.
//   FM4  squelette différent (bloquant) : le nombre de colonnes côte à côte n'est pas celui de la maquette.
//   FM5  intitulés de la maquette introuvables (avertissement) : un titre h1 à h3 de la maquette n'est dans aucun titre de
//        la page. Un texte de maquette peut être provisoire : l'écart se nomme, il ne fait pas échouer.
//   FM6  écart admis (information) : `--admettre "<genre>=<motif>"` (genre : un nom de région ou de composant, « colonnes »
//        ou « intitulés ») lève FM1 à FM5 pour ce genre, l'écart restant écrit avec son motif ; un motif de moins de 12
//        caractères n'est pas une admission (bloquant), une admission qui ne correspond à aucun écart est un avertissement.
//   FM0  porte d'appel : page ou maquette absente, illisible, servie par un hôte tiers, ou navigateur indisponible (SKIP, exit 2).
//
// LA PLANCHE. Les captures pleine page (6 000 px au plus) de chaque paire et de chaque largeur sont posées côte à côte dans
// `planche.html`, photographiée en `planche.png`, sous `--sortie` (un dossier temporaire sinon, dont le chemin est rendu au
// champ `planche`). Elle est écrite même quand le verdict est PASS : c'est elle que l'œil humain compare.
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[],planche} · exit 0 PASS, 1 FAIL, 2 SKIP.
// Usage : node oracle-fidelite-maquette.mjs <page.html|url> --maquette <maquette.html[#ecran]|url>
//         [--paire <maquette>::<page>]… [--largeurs 1440,390] [--sortie <dossier>] [--admettre "<genre>=<motif>"]… [--json-only]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detecterOutillageRendu, direInterpreteur } from './lib/rendu.mjs';
import { estHoteLocal } from './lib/lire-page-servie.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';

// TF-2287 — les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive.
const REGLES_JOUEES = ['FM1', 'FM2', 'FM3', 'FM4', 'FM5', 'FM6'];
// La porte d'appel : rien à comparer, ou rien pour rendre. Elle rend SKIP, elle ne fait pas partie de la plage jugée.
const REGLES_HORS_PLAGE = ['FM0'];
const PLAGE_JOUEE = plageDeRegles(REGLES_JOUEES);
void REGLES_HORS_PLAGE;

const ICI = path.dirname(fileURLToPath(import.meta.url));
const DOM = 'Fidélité d\'une page à la maquette dont elle se réclame : mêmes régions, mêmes composants, même squelette ?';
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json-only');
const AVEC_VALEUR = ['--maquette', '--paire', '--largeurs', '--sortie', '--admettre'];
const valeurs = (n) => args.flatMap((a, i) => (a === n && args[i + 1] !== undefined ? [args[i + 1]] : []));
const cible = args.find((a, i) => !a.startsWith('--') && !AVEC_VALEUR.includes(args[i - 1]));
const maquetteArg = valeurs('--maquette')[0] || null;
const largeurs = (valeurs('--largeurs')[0] || '1440').split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n >= 320 && n <= 3840);
const MOTIF_MIN = 12;
const admissions = valeurs('--admettre').map((brut) => {
  const i = brut.indexOf('=');
  return { brut, genre: (i < 0 ? brut : brut.slice(0, i)).trim(), motif: i < 0 ? '' : brut.slice(i + 1).trim(), servie: false };
});

const NJ = [];
const F = [];
const add = (sev, regle, msg, where) => F.push({ sev, regle, msg, where });
let planche = null;

function sortir(verdict, code) {
  const sansEcart = verdict !== 'SKIP' && !F.some((f) => f.sev !== 'info');
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-fidelite-maquette', domaine: DOM, artefact: cible || null, verdict,
    findings: sansEcart ? [...F, { sev: 'info', regle: '—', msg: `${PLAGE_JOUEE} sans écart`, where: cible }] : F,
    non_juge: NJ, planche,
  }, null, jsonOnly ? 0 : 2) + '\n');
  process.exit(code);
}

NJ.push('l\'inventaire compte des genres (régions, composants, colonnes), pas leur dessin : une page qui reprend les mêmes composants avec une autre composition, d\'autres couleurs ou d\'autres proportions passe ; la planche côte à côte est là pour que l\'œil le voie, et oracle-composition et oracle-charte-application jugent le dessin');
NJ.push('seul l\'état initial est rendu, en thème clair, à chaque largeur demandée (1440 par défaut) : un écran ouvert par un clic (panneau, dialogue, onglet) n\'est comparé que si l\'ancre de la maquette et l\'adresse de la page l\'ouvrent toutes deux');
NJ.push('un composant de la page ABSENT de la maquette n\'est pas jugé : un ajout n\'est pas une infidélité au sens de ce juge, la relecture d\'intention le lit sur la planche');

// ── La porte d'appel ─────────────────────────────────────────────────────────────────────────────────────
const paires = [];
if (cible && maquetteArg) paires.push({ maquette: maquetteArg, page: cible });
for (const p of valeurs('--paire')) {
  const i = p.indexOf('::');
  if (i < 0) { add('bloquant', 'FM0', `paire illisible : « ${p} » (attendu <maquette>::<page>)`, p); NJ.push('appel incomplet : paire sans séparateur ::'); sortir('SKIP', 2); }
  paires.push({ maquette: p.slice(0, i), page: p.slice(i + 2) });
}
if (!paires.length) {
  add('bloquant', 'FM0', 'rien à comparer : passer <page.html|url> --maquette <maquette.html|url>, ou --paire <maquette>::<page>', cible);
  NJ.push('comparaison à la maquette NON JOUÉE : aucune paire maquette et page');
  sortir('SKIP', 2);
}
if (!largeurs.length) { add('bloquant', 'FM0', 'aucune largeur valable dans --largeurs (320 à 3840 px)', null); sortir('SKIP', 2); }
for (const a of admissions) {
  if (a.motif.length < MOTIF_MIN) add('bloquant', 'FM6', `admission sans motif suffisant : « ${a.brut} » — un motif de moins de ${MOTIF_MIN} caractères n'est pas une admission, l'écart reste jugé`, a.genre);
}

// Une source : un fichier (avec son ancre éventuelle) ou une URL de la boucle locale, jamais un hôte tiers.
function adresseDe(brut) {
  if (/^https?:\/\//i.test(brut)) return estHoteLocal(brut) ? { adresse: brut } : { erreur: 'hôte non local : aucun accès réseau vers un tiers (servir la page en local, ou passer le fichier)' };
  let fichier = brut; let ancre = '';
  if (!fs.existsSync(path.resolve(fichier)) && brut.includes('#')) { fichier = brut.slice(0, brut.indexOf('#')); ancre = brut.slice(brut.indexOf('#')); }
  const absolu = path.resolve(fichier);
  if (!fs.existsSync(absolu) || !fs.statSync(absolu).isFile()) return { erreur: `fichier introuvable (${absolu})` };
  return { adresse: pathToFileURL(absolu).href + ancre };
}
for (const p of paires) {
  for (const role of ['maquette', 'page']) {
    const a = adresseDe(p[role]);
    if (a.erreur) { add('bloquant', 'FM0', `${role} illisible (${a.erreur}) : ${p[role]}`, p[role]); NJ.push(`${role} ${p[role]} non lue : rien n'a été comparé`); sortir('SKIP', 2); }
    p[`adresse_${role}`] = a.adresse;
  }
}

const outillage = detecterOutillageRendu();
if (!outillage.python) {
  add('bloquant', 'FM0', `outillage de navigateur indisponible : ${outillage.manques.join(' ; ')}`, cible);
  NJ.push('aucune comparaison : sans navigateur, ni la maquette ni la page n\'ont été rendues (SKIP, jamais un PASS)');
  sortir('SKIP', 2);
}
NJ.push(direInterpreteur(outillage));

// ── Le rendu : chaque paire, à chaque largeur ────────────────────────────────────────────────────────────
const dossier = path.resolve(valeurs('--sortie')[0] || fs.mkdtempSync(path.join(os.tmpdir(), 'fidelite-')));
const dossierCaptures = path.join(dossier, 'captures');
fs.mkdirSync(dossierCaptures, { recursive: true });
const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(-40) || 'source';

function rendre(largeur, sources) {
  const spec = path.join(dossier, `spec-${largeur}.json`);
  fs.writeFileSync(spec, JSON.stringify({ largeur, hauteur: 900, hauteur_max: 6000, sources }), 'utf8');
  const r = spawnSync(outillage.python, [path.join(ICI, 'lib', 'inventorier_fidelite.py'), spec], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
  fs.rmSync(spec, { force: true });
  if (r.status !== 0) return { erreur: (r.stderr || r.error?.message || `exit ${r.status}`).trim().slice(0, 300) };
  try { return { resultats: JSON.parse(r.stdout).resultats }; } catch { return { erreur: 'sortie du navigateur illisible' }; }
}

const comparaisons = []; // { paire, largeur, maquette: inv, page: inv, capture_maquette, capture_page }
for (const largeur of largeurs) {
  const sources = [];
  paires.forEach((p, i) => {
    const n = String(i + 1).padStart(2, '0');
    p.captures = p.captures || {};
    p.captures[largeur] = {
      maquette: path.join(dossierCaptures, `${n}-${largeur}-maquette-${slug(p.maquette)}.png`),
      page: path.join(dossierCaptures, `${n}-${largeur}-page-${slug(p.page)}.png`),
    };
    sources.push({ adresse: p.adresse_maquette, capture: p.captures[largeur].maquette }, { adresse: p.adresse_page, capture: p.captures[largeur].page });
  });
  const r = rendre(largeur, sources);
  if (r.erreur) { add('bloquant', 'FM0', `rendu impossible à ${largeur} px : ${r.erreur}`, cible); NJ.push('aucune comparaison : le navigateur n\'a rien rendu'); sortir('SKIP', 2); }
  paires.forEach((p, i) => {
    const m = r.resultats[2 * i]; const g = r.resultats[2 * i + 1];
    for (const [role, res] of [['maquette', m], ['page', g]]) {
      if (!res || !res.ok) { add('bloquant', 'FM0', `${role} non rendue à ${largeur} px (${res ? res.motif : 'aucun résultat'}) : ${p[role]}`, p[role]); NJ.push(`${role} ${p[role]} non rendue : rien n'a été comparé`); sortir('SKIP', 2); }
    }
    comparaisons.push({ paire: p, largeur, maquette: m.inventaire, page: g.inventaire });
  });
}

// ── Le jugement ──────────────────────────────────────────────────────────────────────────────────────────
const admise = (genre) => {
  const a = admissions.find((x) => x.genre.toLowerCase() === genre.toLowerCase() && x.motif.length >= MOTIF_MIN);
  if (a) a.servie = true;
  return a;
};
const normer = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Un écart admis reste écrit, en information, sous sa propre règle et avec son motif ; la fonction dit s'il l'a été.
const admis = (genre, regle, msg, where) => {
  const a = admise(genre);
  if (a) F.push({ sev: 'info', regle, msg: `${msg} — ADMIS (--admettre) : ${a.motif}`, where });
  return Boolean(a);
};

for (const c of comparaisons) {
  const ou = `${c.paire.page} @ ${c.largeur} px`;
  const contre = `contre ${c.paire.maquette}`;
  for (const [genre, n] of Object.entries(c.maquette.regions)) {
    if (n > 0 && (c.page.regions[genre] || 0) === 0) {
      const msg = `région absente : « ${genre} » — la maquette en montre ${n}, la page aucune (${ou}, ${contre})`;
      if (!admis(genre, 'FM1', msg, ou)) add('bloquant', 'FM1', msg, ou);
    }
  }
  for (const [genre, n] of Object.entries(c.maquette.composants)) {
    const p = c.page.composants[genre] || 0;
    if (n > 0 && p === 0) {
      const msg = `composant absent : « ${genre} » — la maquette en montre ${n}, la page aucun (${ou}, ${contre})`;
      if (!admis(genre, 'FM2', msg, ou)) add('bloquant', 'FM2', msg, ou);
    } else if (n >= 2 && p < n / 2) {
      const msg = `composant en nombre très inférieur : « ${genre} » — la maquette en montre ${n}, la page ${p} (${ou}, ${contre})`;
      if (!admis(genre, 'FM3', msg, ou)) add('avertissement', 'FM3', msg, ou);
    }
  }
  if (c.maquette.colonnes !== c.page.colonnes) {
    const msg = `squelette différent : la maquette pose ${c.maquette.colonnes} bloc(s) côte à côte (à ${c.maquette.ligne_colonnes} px du haut), la page ${c.page.colonnes} (${ou}, ${contre})`;
    if (!admis('colonnes', 'FM4', msg, ou)) add('bloquant', 'FM4', msg, ou);
  }
  const titresPage = c.page.intitules.map(normer);
  const manquants = c.maquette.intitules.filter((t) => { const n = normer(t); return n && !titresPage.some((p) => p.includes(n) || (p && n.includes(p) && p.length >= 4)); });
  if (manquants.length) {
    const liste = manquants.slice(0, 8).map((t) => `« ${t.slice(0, 60)} »`).join(', ');
    const msg = `${manquants.length} intitulé(s) de la maquette sur ${c.maquette.intitules.length} introuvable(s) dans les titres de la page : ${liste}${manquants.length > 8 ? ', …' : ''} (${ou})`;
    if (!admis('intitulés', 'FM5', msg, ou)) add('avertissement', 'FM5', msg, ou);
  }
}
for (const a of admissions) {
  if (a.motif.length >= MOTIF_MIN && !a.servie) add('avertissement', 'FM6', `admission sans objet : « ${a.genre} » ne correspond à aucun écart relevé (genres : les régions et composants de l'inventaire, « colonnes », « intitulés »)`, a.genre);
}

// ── La planche côte à côte ───────────────────────────────────────────────────────────────────────────────
const echapper = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const relatif = (f) => path.relative(dossier, f).split(path.sep).join('/');
const lignesInventaire = (c) => {
  const genres = [...Object.keys(c.maquette.regions), ...Object.keys(c.maquette.composants)];
  const val = (inv, g) => (g in inv.regions ? inv.regions[g] : inv.composants[g] || 0);
  return [...genres.map((g) => [g, val(c.maquette, g), val(c.page, g)]), ['colonnes côte à côte', c.maquette.colonnes, c.page.colonnes]]
    .filter(([, m, p]) => m || p)
    .map(([g, m, p]) => `<tr${m !== p ? ' class="ecart"' : ''}><th scope="row">${echapper(g)}</th><td>${m}</td><td>${p}</td></tr>`).join('');
};
const sections = comparaisons.map((c, i) => `
<section aria-labelledby="t${i}">
  <h2 id="t${i}">${echapper(path.basename(c.paire.page))} contre ${echapper(path.basename(c.paire.maquette))}, à ${c.largeur} px</h2>
  <div class="cote">
    <figure><figcaption>Maquette</figcaption><img src="${relatif(c.paire.captures[c.largeur].maquette)}" alt="Capture de la maquette ${echapper(c.paire.maquette)} à ${c.largeur} px"></figure>
    <figure><figcaption>Page</figcaption><img src="${relatif(c.paire.captures[c.largeur].page)}" alt="Capture de la page ${echapper(c.paire.page)} à ${c.largeur} px"></figure>
  </div>
  <table><caption>Inventaire comparé</caption><thead><tr><th scope="col">Genre</th><th scope="col">Maquette</th><th scope="col">Page</th></tr></thead><tbody>${lignesInventaire(c)}</tbody></table>
</section>`).join('');
const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fidélité à la maquette : planche côte à côte</title>
<style>
  :root { --encre: #1f2328; --fond: #ffffff; --trait: #d0d7de; --ecart: #fff1e5; }
  body { margin: 0; padding: 32px; font: 16px/1.5 system-ui, sans-serif; color: var(--encre); background: var(--fond); }
  .cote { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; align-items: start; }
  figure { margin: 0; border: 1px solid var(--trait); }
  figcaption { padding: 8px 12px; font-weight: 600; border-bottom: 1px solid var(--trait); }
  img { display: block; width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 16px 0 48px; }
  th, td { padding: 4px 12px; border-bottom: 1px solid var(--trait); text-align: left; }
  tr.ecart { background: var(--ecart); }
</style></head>
<body><main><h1>Fidélité à la maquette</h1>${sections}</main></body></html>
`;
const fichierPlanche = path.join(dossier, 'planche.html');
fs.writeFileSync(fichierPlanche, html, 'utf8');
planche = { dossier, html: fichierPlanche, png: null };
const spec = path.join(dossier, 'spec-planche.json');
fs.writeFileSync(spec, JSON.stringify({ mode: 'photographier', page: pathToFileURL(fichierPlanche).href, sortie: path.join(dossier, 'planche.png'), largeur: 2400 }), 'utf8');
const photo = spawnSync(outillage.python, [path.join(ICI, 'lib', 'capturer_planche.py'), spec], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
fs.rmSync(spec, { force: true });
try {
  const res = JSON.parse(photo.stdout).resultats[0];
  if (res.ok) planche.png = res.sortie; else NJ.push(`planche non photographiée (${res.motif}) : planche.html reste lisible`);
} catch { NJ.push('planche non photographiée (sortie du navigateur illisible) : planche.html reste lisible'); }
F.push({ sev: 'info', regle: '—', msg: `planche côte à côte : ${planche.png || fichierPlanche}`, where: dossier });
NJ.push(`${paires.length} paire(s) comparée(s) à ${largeurs.join(', ')} px`);

const bloque = F.some((f) => f.sev === 'bloquant');
sortir(bloque ? 'FAIL' : 'PASS', bloque ? 1 : 0);
