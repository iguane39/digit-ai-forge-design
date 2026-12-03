#!/usr/bin/env node
// oracle-navigation-servie — Domaine « Navigation servie : chaque entrée est un lien vers une page, et la liste est celle de la maquette ».
//
// TF-3043 (retour de Produit-82 du 03/12/2026, RT-123). Un badge d'état inerte, « Mise en service 0/3 », a vécu 7 jours comme entrée du volet de
// navigation d'une composition reprise d'une maquette, entre deux liens, alors que la maquette le plaçait dans l'inspecteur. render_page,
// oracle-exploitabilite et la comparaison des 6 écrans à la maquette ont rendu PASS ; le porteur l'a vu à l'œil. Aucun juge ne lisait la LISTE des
// entrées d'une navigation : render_page juge la boîte et le contraste, oracle-fidelite-maquette compte des régions (une navigation y vaut 1,
// quel que soit son contenu), oracle-declencheurs juge la nature d'un déclencheur, jamais ce qu'une navigation contient. Cet oracle la lit.
//
// CE QU'IL FAIT. Sur la page rendue (instance servie, ou page rendue par le navigateur), il relève chaque navigation (nav, [role="navigation"],
// [data-navigation], et l'aside dont le nom — classe, id, aria-label — dit une navigation : navigation, nav, menu, volet, sidebar, sommaire),
// en lit les ENTRÉES, et juge chacune :
//   NS1  une entrée de navigation qui n'est pas un lien vers une page — bloquant : un texte ou un badge sans lien, un <a> sans href, à href vide,
//        à « # » ou à javascript:. Une navigation mène à des pages ; un état se met dans l'en-tête ou l'inspecteur, un lien vers sa page fait l'entrée.
//   NS2  une entrée qui est une ACTION (bouton, role="button" ou "tab" ou "menuitem") et non une page — avertissement : légitime (déconnexion,
//        réglage), à confirmer. Une bascule de groupe (aria-expanded, aria-controls, aria-haspopup, <summary>) n'est pas une entrée.
//   Avec une maquette (--maquette <maquette.html[#ecran]|url>, qui est --fidele-a du point d'entrée) : la liste des libellés d'entrées servis est
//   comparée à celle de la maquette, libellés normalisés (accents, casse, chiffres, ponctuation) :
//   NS3  une entrée SERVIE absente de la navigation de la maquette — bloquant : la maquette ne la porte pas là.
//   NS4  une entrée de la MAQUETTE absente de la navigation servie — avertissement.
//   NS5  écart voulu (--admettre-entree "<libellé>=<motif>") : lève NS1 et NS3 pour cette entrée, l'écart restant écrit avec son motif ; un motif de
//        moins de 12 caractères n'est pas une admission (bloquant), une admission qui ne correspond à aucune entrée est un avertissement.
//   NS0  porte d'appel (page refusée, redirigée vers une connexion : avertissement ; cible, maquette ou navigateur indisponible : SKIP exit 2).
//
// CE QUI EST UNE ENTRÉE. Dans une navigation, un lien <a>, une action, ou un élément de texte seul (sans lien ni action dedans). Ne sont PAS des
// entrées : un titre (h1 à h6, [role="heading"]), un séparateur, un champ de recherche, la bascule d'un groupe, le premier élément d'un groupe
// dont le reste est des liens (« GESTION » au-dessus de ses liens), le texte d'un <li> qui porte une sous-liste, et le texte accolé à un lien dans
// la même unité (le compteur d'« Messages 3 »). Une page courante sans lien (aria-current) est admise. Un fil d'Ariane et une pagination ne sont pas
// des listes d'entrées : leur <nav> est écartée, et le non_juge dit combien.
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[],registre[],mesures} · exit 0/1/2.
// Usage : node oracle-navigation-servie.mjs <fichier.html|url> [<autre cible>…] [--maquette <maquette.html[#ecran]|url>]
//           [--admettre-entree "<libellé>=<motif>"]… [--etat-connexion etat.json] [--attente ms] [--accepter-certificat-local]
//           [--statut-attendu <code>] [--json-only]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detecterOutillageRendu, direInterpreteur } from './lib/rendu.mjs';
import { lireGrille } from './lib/grille.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';
import { lireStatutAttendu, ecranRefuse, motifDuRefus } from './lib/statut-attendu.mjs';
import { estHoteLocal } from './lib/lire-page-servie.mjs';

const DOM = 'Navigation servie : chaque entrée est un lien vers une page, et la liste est celle de la maquette';
const ici = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json-only');
const AVEC_VALEUR = ['--etat-connexion', '--attente', '--statut-attendu', '--maquette', '--admettre-entree'];
const opt = n => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const valeurs = n => args.flatMap((a, i) => (a === n && args[i + 1] !== undefined ? [args[i + 1]] : []));
const cibles = args.filter((a, i) => !a.startsWith('--') && !AVEC_VALEUR.includes(args[i - 1]));
const ETAT = opt('--etat-connexion');
const ATTENTE = Number(opt('--attente')) || 800;
const CERT_LOCAL = args.includes('--accepter-certificat-local');
const STATUT = lireStatutAttendu(args);   // TF-2432 : le code HTTP d'un écran d'état voulu
const MAQUETTE = opt('--maquette');
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const LARGEUR = lireGrille().largeurConception;
const HAUTEUR = 1080;
const MOTIF_MIN = 12;           // un motif plus court n'est pas une admission (comme FM6)
const MAX_ENTREES = 300;        // entrées relevées par écran (la borne se dit)
const MAX_REGISTRE = 120;       // entrées rendues dans `registre` (le total se dit)

// Les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive (lib/regles-jouees.mjs).
const REGLES_JOUEES = ['NS1', 'NS2', 'NS3', 'NS4', 'NS5'];
const REGLES_HORS_PLAGE = ['NS0'];   // NS0 : porte de la cible (écran refusé, redirection), jamais un jugement de la navigation
const NJ = [
  'seules les navigations RECONNUES sont lues : nav, [role="navigation"], [data-navigation], et l\'aside dont la classe, l\'id ou l\'aria-label dit navigation, nav, menu, volet, sidebar ou sommaire ; un aside de navigation qui contient un <nav> est lu par ce <nav> seul : un élément posé dans l\'aside hors de ce <nav> n\'est pas lu',
  'un fil d\'Ariane et une pagination ne sont pas des listes d\'entrées : le <nav> que son nom (classe, id, aria-label) dit tel est écarté, et le nombre écarté est dit',
  'un texte accolé à un lien dans la même unité (un <li> ou un conteneur qui ne porte qu\'un lien : le compteur de « Messages 3 », une icône) est tenu pour la décoration de ce lien ; un titre (h1 à h6, [role="heading"]) et le premier élément d\'un groupe dont le reste est des liens (« GESTION » au-dessus de ses liens) ne sont pas des entrées. Un titre de groupe écrit en simple <p> ou <span> au milieu d\'une liste à plat est lu comme une entrée de texte : le poser en titre, ou le déclarer (--admettre-entree)',
  'un lien dont le href est un fragment non vide (#ecran) est tenu pour un lien (une maquette à plusieurs écrans s\'y navigue) ; sa cible n\'est jamais suivie : une adresse qui mène à une erreur est jugée par oracle-declencheurs et le parcours, pas ici',
  'un bouton qui n\'est pas la bascule d\'un groupe est un avertissement (NS2), jamais un échec : la lettre « pas un lien vers une page » vise le texte, le badge et le lien sans adresse, pas une déconnexion ou un réglage',
  'la comparaison à la maquette porte sur les LIBELLÉS normalisés (accents, casse, ponctuation retirés, chaque suite de chiffres lue « # ») pris dans toutes les navigations de la page : l\'ordre, le regroupement, la cible des liens et l\'état actif ne sont pas comparés ; une entrée renommée vaut une entrée absente et une entrée en trop ; une entrée sans libellé (icône sans aria-label) n\'est pas comparée',
  `l'unité est l'état RENDU à ${LARGEUR} px, thème clair : une entrée cachée par la mise en page (display: none, visibility: hidden, contenu masqué à l'œil) n'est pas lue (un tiroir mobile fermé n'est donc pas jugé), une entrée dans un <details> replié ou un [popover] fermé l'est ; au plus ${MAX_ENTREES} entrées par écran sont relevées, la borne est dite quand elle joue`,
];
const F = [];
const add = (sev, regle, msg, where, extra) => F.push({ sev, regle, msg, where, ...(extra || {}) });
const REGISTRE = [];
const MESURES = {
  ecrans: 0, navigations: 0, navigations_ecartees: 0, entrees: 0, entrees_liens: 0, entrees_pas_des_liens: 0, entrees_actions: 0,
  entrees_non_rendues: 0, bascules_de_groupe: 0, titres_de_groupe: 0, entrees_maquette: 0, entrees_hors_borne: 0,
};

// TF-2535 — « sans écart » dit qu'un jugement a eu lieu : un SKIP n'a rien jugé, il ne rend jamais cette ligne.
function sortir(verdict, code) {
  const sansEcart = verdict !== 'SKIP' && !F.some(f => !REGLES_HORS_PLAGE.includes(f.regle) && f.sev !== 'info');
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-navigation-servie', domaine: DOM, artefact: cibles.join(' ') || null,
    verdict, findings: sansEcart ? [...F, { sev: 'info', regle: '—', msg: `${plageDeRegles(REGLES_JOUEES)} sans écart`, where: cibles.join(' ') }] : F,
    non_juge: NJ, registre: REGISTRE, mesures: MESURES,
  }, null, jsonOnly ? 0 : 2));
  process.exit(code);
}

if (!cibles.length) { NJ.unshift('aucune cible fournie (fichier HTML ou URL http(s))'); sortir('SKIP', 2); }
if (ETAT && !fs.existsSync(ETAT)) { NJ.unshift(`état de connexion introuvable : ${ETAT}`); sortir('SKIP', 2); }
if (STATUT.erreur) { NJ.unshift(STATUT.erreur); sortir('SKIP', 2); }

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

// La maquette : un fichier (avec son ancre éventuelle) ou une URL de la boucle locale, jamais un hôte tiers (comme oracle-fidelite-maquette).
let urlMaquette = null;
if (MAQUETTE) {
  if (/^https?:\/\//i.test(MAQUETTE)) {
    if (!estHoteLocal(MAQUETTE)) { NJ.unshift(`maquette illisible (hôte non local : aucun accès réseau vers un tiers, servir la maquette en local ou passer le fichier) : ${MAQUETTE} — rien n'a été comparé`); sortir('SKIP', 2); }
    urlMaquette = MAQUETTE;
  } else {
    let fichier = MAQUETTE; let ancre = '';
    if (!fs.existsSync(path.resolve(fichier)) && MAQUETTE.includes('#')) { fichier = MAQUETTE.slice(0, MAQUETTE.indexOf('#')); ancre = MAQUETTE.slice(MAQUETTE.indexOf('#')); }
    const absolu = path.resolve(fichier);
    if (!fs.existsSync(absolu) || !fs.statSync(absolu).isFile()) { NJ.unshift(`maquette introuvable (${absolu}) — rien n'a été comparé`); sortir('SKIP', 2); }
    urlMaquette = pathToFileURL(absolu).href + ancre;
  }
}

const admissions = valeurs('--admettre-entree').map(brut => {
  const i = brut.indexOf('=');
  return { brut, libelle: (i < 0 ? brut : brut.slice(0, i)).trim(), motif: i < 0 ? '' : brut.slice(i + 1).trim(), servie: false };
});

const outillage = detecterOutillageRendu();
if (!outillage.python || outillage.manques.some(m => /playwright|python/i.test(m))) {
  NJ.unshift(`outillage de rendu indisponible : ${outillage.manques.join(' ; ')}`);
  sortir('SKIP', 2);
}

// ── Mesure, exécutée DANS la page rendue ───────────────────────────────────
// Rend, pour chaque navigation reconnue, ses entrées (libellé, nature, cible). L'égalité, le verdict et les messages vivent ici, en Node.
const MESURE = String.raw`(cfg) => {
  const txt = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const rendu = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const masque = (el) => { const r = el.getBoundingClientRect(); return r.width <= 1 && r.height <= 1; };   // contenu réservé aux lecteurs d'écran
  const replie = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      if (e.tagName === 'DETAILS' && !e.open) return true;
      if (e.hasAttribute && e.hasAttribute('popover')) { let ouvert = false; try { ouvert = e.matches(':popover-open'); } catch (x) { ouvert = false; } if (!ouvert) return true; }
    }
    return false;
  };
  const compte = { non_rendues: 0, bascules: 0, titres: 0, ecartees: 0, hors_borne: 0 };
  const libelle = (el) => {
    const t = (el.getAttribute('aria-label') || '').trim() || txt(el) || (el.getAttribute('title') || '').trim()
      || ((el.querySelector('img[alt]') || { getAttribute: () => '' }).getAttribute('alt') || '');
    return t.replace(/\s+/g, ' ').trim().slice(0, 80);
  };
  const cibleDe = (href) => { try { const x = new URL(href, document.baseURI); return (x.protocol === 'file:' ? x.pathname.replace(/^\/[A-Za-z]:(?=\/)/, '') : x.pathname) + x.search + x.hash; } catch (e) { return href; } };
  const rendue = (el) => {
    if (rendu(el)) { if (masque(el)) { compte.non_rendues++; return false; } return true; }
    if (replie(el)) return true;
    compte.non_rendues++; return false;
  };

  // ── Les navigations reconnues ───────────────────────────────────────────
  const NOM_NAV = /(^|[^a-z0-9])(nav|navigation|navbar|sidenav|sidebar|menu|volet|sommaire)([^a-z0-9]|$)/i;
  const NOM_ECARTE = /fil[-_ ]?d.?ariane|breadcrumb|ariane|paginat|pager/i;
  const nomsDe = (el) => {
    const par = el.getAttribute('aria-labelledby');
    const lie = par ? par.split(/\s+/).map((i) => { const x = document.getElementById(i); return x ? txt(x) : ''; }).join(' ') : '';
    return [typeof el.className === 'string' ? el.className : '', el.id || '', el.getAttribute('aria-label') || '', el.getAttribute('data-role') || '', lie].join(' ');
  };
  const DANS_NAV = 'nav, [role="navigation"], [data-navigation]';
  const brutes = new Set(document.querySelectorAll(DANS_NAV));
  for (const a of document.querySelectorAll('aside')) {
    if (a.hasAttribute('data-navigation') || (NOM_NAV.test(nomsDe(a)) && !a.querySelector(DANS_NAV))) brutes.add(a);
  }
  const regions = [];
  for (const r of brutes) {
    if (NOM_ECARTE.test(nomsDe(r))) { compte.ecartees++; continue; }
    const nom = r.tagName.toLowerCase() + (r.id ? '#' + r.id : '') + (typeof r.className === 'string' && r.className.trim() ? '.' + r.className.trim().split(/\s+/)[0] : '')
      + (r.getAttribute('aria-label') ? ' [' + r.getAttribute('aria-label').trim().slice(0, 40) + ']' : '');
    regions.push({ el: r, nom, entrees: [] });
  }

  // ── Les entrées ──────────────────────────────────────────────────────────
  const ACTION = 'button, [role="button"], [role="tab"], [role="menuitem"], input[type="submit"], input[type="button"]';
  const INTERACTIF = 'a, summary, ' + ACTION;
  const LISTE = 'ul, ol, li, menu, dl';
  const TITRE = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
  const IGNORES = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'IMG', 'PICTURE', 'CANVAS', 'BR', 'HR', 'SELECT', 'TEXTAREA', 'LABEL', 'OPTION', 'DATALIST', 'IFRAME', 'VIDEO', 'AUDIO']);
  const vus = new Set();
  const pousser = (region, el, e) => {
    if (region.entrees.length >= cfg.maxEntrees) { compte.hors_borne++; return; }
    if (!rendue(el)) return;
    region.entrees.push(e);
  };
  const courante = (el) => el.hasAttribute('aria-current') || !!el.querySelector('[aria-current]');
  const classer = (x) => {
    const tag = x.tagName.toUpperCase();
    if (tag === 'SUMMARY' || x.hasAttribute('aria-expanded') || x.hasAttribute('aria-controls') || x.hasAttribute('aria-haspopup')) return { nature: 'bascule' };
    if (tag === 'A' && x.getAttribute('role') !== 'button' && x.getAttribute('role') !== 'tab' && x.getAttribute('role') !== 'menuitem') {
      const href = x.getAttribute('href');
      if (href !== null && href.trim() !== '' && href.trim() !== '#' && !/^javascript:/i.test(href.trim())) return { nature: 'lien', cible: cibleDe(href.trim()) };
      if (courante(x)) return { nature: 'page courante' };
      if (href === null) return { nature: 'lien sans href' };
      if (href.trim() === '') return { nature: 'lien à href vide' };
      if (href.trim() === '#') return { nature: 'lien à href #' };
      return { nature: 'lien à href javascript' };
    }
    return { nature: 'action' };
  };
  const entreeDe = (region, x) => {
    if (vus.has(x)) return;
    vus.add(x);
    const c = classer(x);
    if (c.nature === 'bascule') { compte.bascules++; return; }
    pousser(region, x, { libelle: libelle(x), nature: c.nature, cible: c.cible || '' });
  };
  const visiter = (e, region) => {
    const tag = e.tagName.toUpperCase();
    if (IGNORES.has(tag) || vus.has(e)) return;
    if (tag === 'INPUT') { if (e.matches('input[type="submit"], input[type="button"]')) entreeDe(region, e); return; }
    if ((e.getAttribute('role') || '').toLowerCase() === 'separator') return;
    if (e.matches(TITRE)) { compte.titres++; return; }
    if (tag === 'FORM' && (e.getAttribute('role') === 'search' || e.querySelector('input[type="search"]'))) return;
    if (e.matches('a, summary, ' + ACTION)) { entreeDe(region, e); return; }
    const interactifs = [...e.querySelectorAll(INTERACTIF)];
    // une unité d'un seul lien (ou d'une seule action) : ce qui l'accompagne (compteur, icône, texte) est sa décoration
    // (un <details> dont le seul contrôle est son <summary> n'est pas une unité : son contenu est lu)
    if (e !== region.el && interactifs.length === 1 && interactifs[0].tagName.toUpperCase() !== 'SUMMARY' && !e.querySelector(LISTE) && !e.querySelector(TITRE)) { entreeDe(region, interactifs[0]); vus.add(e); return; }
    if (interactifs.length === 0 && !e.querySelector(LISTE) && !e.querySelector(TITRE)) {
      vus.add(e);
      const t = txt(e);
      if (!t) return;
      const parent = e.parentElement;
      if (parent && parent !== region.el) {
        // titre de groupe : premier élément d'un groupe dont le reste est des liens (jamais un item de liste : le premier <li> d'une liste est une entrée),
        // ou texte d'un <li> qui porte une sous-liste
        if (parent.firstElementChild === e && !/^(UL|OL|MENU)$/.test(parent.tagName.toUpperCase()) && parent.querySelector(INTERACTIF)) { compte.titres++; return; }
        if (parent.tagName === 'LI' && parent.querySelector(':scope > ul, :scope > ol')) { compte.titres++; return; }
      }
      pousser(region, e, { libelle: t.slice(0, 80), nature: courante(e) ? 'page courante' : 'texte', cible: '' });
      return;
    }
    for (const c of e.children) visiter(c, region);
  };
  for (const r of regions) for (const c of r.el.children) visiter(c, r);
  return {
    regions: regions.map((r) => ({ nom: r.nom, entrees: r.entrees })),
    ecartees: compte.ecartees, non_rendues: compte.non_rendues, bascules: compte.bascules, titres: compte.titres, hors_borne: compte.hors_borne,
  };
}`;

const toutes = urlMaquette ? [...urls, urlMaquette] : urls;
const r = spawnSync(outillage.python, [path.join(ici, 'lib', 'mesure_exploitabilite.py')], {
  input: JSON.stringify({ cibles: toutes, largeur: LARGEUR, hauteur: HAUTEUR, etat: ETAT ? path.resolve(ETAT) : null, certificat_local: CERT_LOCAL, theme: null, attente: ATTENTE,
    mesure: MESURE, seuils: { maxEntrees: MAX_ENTREES } }),
  encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, maxBuffer: 64 * 1024 * 1024, timeout: 200000,
});
let sortie = null;
try { sortie = JSON.parse((r.stdout || '').trim().split(/\r?\n/).pop()); } catch { /* illisible, dit ci-dessous */ }
if (!sortie || !sortie.ok) {
  NJ.push(`rendu impossible : ${(sortie && sortie.erreur) || (r.error && r.error.message) || (r.stderr || '').trim().split(/\r?\n/).pop() || 'sortie du pilote illisible'}`);
  sortir('SKIP', 2);
}

// ── Jugement ───────────────────────────────────────────────────────────────
// une page ouverte depuis un fichier : le navigateur écrit le lecteur en majuscule (file:///C:/…), l'appel peut l'avoir écrit en minuscule
const sansSlashFinal = u => { try { const x = new URL(u); const c = x.origin + x.pathname.replace(/\/+$/, ''); return x.protocol === 'file:' ? c.toLowerCase() : c; } catch { return u; } };
const normer = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim();
const NATURES_DURES = new Set(['texte', 'lien sans href', 'lien à href vide', 'lien à href #', 'lien à href javascript']);
const toutesLesEntrees = res => res.mesures.regions.flatMap(g => g.entrees.map(e => ({ ...e, region: g.nom })));
const admise = libelle => {
  const a = admissions.find(x => normer(x.libelle) === normer(libelle) && x.motif.length >= MOTIF_MIN);
  if (a) a.servie = true;
  return a;
};
const remede = e => e.nature === 'texte'
  ? 'Une navigation mène à des pages : un état, un compteur ou un titre se pose ailleurs (en-tête, inspecteur), ou devient un lien vers la page qu\'il annonce'
  : 'Une entrée de navigation mène à une page : lui donner son adresse (href), ou la sortir de la navigation si elle n\'annonce rien';
const natureDite = n => n === 'texte' ? 'un texte sans lien' : n === 'lien sans href' ? 'un lien sans href' : n === 'lien à href vide' ? 'un lien à href vide' : n === 'lien à href #' ? 'un lien à href « # »' : 'un lien à href javascript:';

// La maquette : sa liste de libellés, lue avec la même mesure. Une maquette non rendue arrête la comparaison (SKIP), comme oracle-fidelite-maquette.
let maquette = null;
if (urlMaquette) {
  const res = sortie.resultats[urls.length];
  if (!res || res.erreur) { NJ.unshift(`maquette non rendue (${res ? res.erreur : 'aucun résultat'}) : ${MAQUETTE} — rien n'a été comparé`); sortir('SKIP', 2); }
  const entrees = toutesLesEntrees(res);
  maquette = { entrees, libelles: new Set(entrees.map(e => normer(e.libelle)).filter(Boolean)), navigations: res.mesures.regions.length };
  MESURES.entrees_maquette = entrees.length;
}
for (const a of admissions) {
  if (a.motif.length < MOTIF_MIN) add('bloquant', 'NS5', `admission sans motif suffisant : « ${a.brut} » — un motif de moins de ${MOTIF_MIN} caractères n'est pas une admission, l'écart reste jugé`, a.libelle);
}

let jugees = 0;
const registreComplet = [];
for (let i = 0; i < urls.length; i++) {
  const res = sortie.resultats[i];
  const ou = res.cible.startsWith('file:') ? cibles[urls.indexOf(res.cible)] : res.cible;
  if (res.erreur) {
    const indice = !CERT_LOCAL && /ERR_CERT|SSL|certificate/i.test(res.erreur)
      ? ' — certificat non reconnu : pour une instance LOCALE en TLS auto-signé, --accepter-certificat-local (hôtes de boucle locale seulement)' : '';
    NJ.push(`${ou} : non jugé, chargement en échec (${res.erreur})${indice}`);
    continue;
  }
  if (ecranRefuse(res.statut, STATUT.code)) { add('avertissement', 'NS0', motifDuRefus(res.statut, STATUT.code), ou); continue; }
  if (sansSlashFinal(res.url_finale) !== sansSlashFinal(res.cible)) {
    add('avertissement', 'NS0', `redirigé vers ${res.url_finale} : écran non jugé, la page d'arrivée n'est pas celle demandée (connexion ?) — fournir --etat-connexion ; l'état se fabrique : node <forge-design>/scripts/fabriquer-etat-connexion.mjs --url <page de connexion> --sortie <etat.json> --identifiant-env <VARIABLE> --secret-env <VARIABLE>`, ou);
    continue;
  }
  const m = res.mesures;
  MESURES.ecrans++;
  MESURES.navigations += m.regions.length;
  MESURES.navigations_ecartees += m.ecartees;
  MESURES.entrees_non_rendues += m.non_rendues;
  MESURES.bascules_de_groupe += m.bascules;
  MESURES.titres_de_groupe += m.titres;
  MESURES.entrees_hors_borne += m.hors_borne;
  if (m.hors_borne) NJ.push(`${ou} : ${m.hors_borne} entrée(s) au-delà de la borne de ${MAX_ENTREES} par navigation non relevée(s)`);
  const entrees = toutesLesEntrees(res);
  MESURES.entrees += entrees.length;
  registreComplet.push(...m.regions.map(g => ({ cible: ou, navigation: g.nom, entrees: g.entrees.map(e => ({ libelle: e.libelle, nature: e.nature, ...(e.cible ? { cible: e.cible } : {}) })) })));

  // NS1 et NS2 : la nature de chaque entrée. Un constat est dit une fois par libellé et par nature, avec les navigations qu'il touche.
  const groupes = new Map();
  for (const e of entrees) {
    if (e.nature === 'lien' || e.nature === 'page courante') MESURES.entrees_liens++;
    else if (e.nature === 'action') MESURES.entrees_actions++;
    else MESURES.entrees_pas_des_liens++;
    if (!NATURES_DURES.has(e.nature) && e.nature !== 'action') continue;
    const cle = `${e.nature}|${normer(e.libelle)}`;
    const g = groupes.get(cle) || { e, regions: [] };
    g.regions.push(e.region); groupes.set(cle, g);
  }
  for (const g of groupes.values()) {
    const { e } = g;
    const dans = `${g.regions.length > 1 ? `${g.regions.length} navigations (${[...new Set(g.regions)].slice(0, 3).join(', ')})` : `la navigation « ${g.regions[0]} »`}`;
    if (e.nature === 'action') {
      add('avertissement', 'NS2', `« ${e.libelle || '(sans libellé)'} » est une ACTION (bouton), pas un lien vers une page, dans ${dans} : légitime pour une déconnexion ou un réglage, à confirmer que la maquette la place bien dans la navigation`, ou,
        { entree: e.libelle, nature: e.nature });
      continue;
    }
    const a = admise(e.libelle);
    if (a) { add('info', 'NS1', `« ${e.libelle || '(sans libellé)'} » (${natureDite(e.nature)}) dans ${dans} — ADMIS (--admettre-entree) : ${a.motif}`, ou, { entree: e.libelle, nature: e.nature }); continue; }
    add('bloquant', 'NS1', `« ${e.libelle || '(sans libellé)'} » est ${natureDite(e.nature)} dans ${dans} : ce n'est pas un lien vers une page. ${remede(e)}`, ou,
      { entree: e.libelle, nature: e.nature, navigations: [...new Set(g.regions)].slice(0, 10) });
  }

  // NS3 et NS4 : la liste servie contre celle de la maquette.
  if (maquette) {
    if (!maquette.navigations) {
      add('avertissement', 'NS0', `la maquette ${MAQUETTE} ne porte aucune navigation reconnue : la liste des entrées servies n'a pas été comparée à la sienne`, ou);
    } else {
      const servis = new Map();
      for (const e of entrees) { const n = normer(e.libelle); if (n && !servis.has(n)) servis.set(n, e); }
      for (const [n, e] of servis) {
        if (maquette.libelles.has(n)) continue;
        const a = admise(e.libelle);
        if (a) { add('info', 'NS3', `entrée servie « ${e.libelle} » absente de la navigation de la maquette — ADMIS (--admettre-entree) : ${a.motif}`, ou, { entree: e.libelle }); continue; }
        add('bloquant', 'NS3', `entrée servie « ${e.libelle} » (${e.nature}, ${e.region}) ABSENTE de la navigation de la maquette (${maquette.entrees.length} entrée(s) dans ${maquette.navigations} navigation(s), contre ${MAQUETTE}) : `
          + 'la maquette ne la porte pas dans sa navigation — la poser où la maquette la place (en-tête, inspecteur, contenu), ou, si l\'écart est voulu, le déclarer (--admettre-entree "<libellé>=<motif>")', ou,
          { entree: e.libelle, nature: e.nature });
      }
      const absentes = [...new Map(maquette.entrees.map(e => [normer(e.libelle), e]).filter(([n]) => n && !servis.has(n))).values()];
      if (absentes.length) {
        const liste = absentes.slice(0, 8).map(e => `« ${e.libelle} »`).join(', ');
        add('avertissement', 'NS4', `${absentes.length} entrée(s) de la navigation de la maquette absente(s) de la navigation servie : ${liste}${absentes.length > 8 ? ', …' : ''} (${ou}, contre ${MAQUETTE}) : une page de la maquette n'est pas atteignable par la navigation servie, ou l'entrée a été renommée`, ou,
          { entrees: absentes.map(e => e.libelle).slice(0, 20) });
      }
    }
  }
  jugees++;
}
for (const a of admissions) {
  if (a.motif.length >= MOTIF_MIN && !a.servie) add('avertissement', 'NS5', `admission sans objet : « ${a.libelle} » ne correspond à aucune entrée en écart (NS1 ou NS3)`, a.libelle);
}

for (const e of registreComplet.slice(0, MAX_REGISTRE)) REGISTRE.push(e);
if (registreComplet.length > MAX_REGISTRE) NJ.push(`registre : ${MAX_REGISTRE} navigations rendues sur ${registreComplet.length} relevées (le JSON de findings[] porte tous les constats)`);

if (!jugees) { NJ.push('aucun écran jugé'); sortir('SKIP', 2); }
if (MESURES.navigations_ecartees) NJ.push(`${MESURES.navigations_ecartees} navigation(s) écartée(s) : fil d'Ariane ou pagination, dont ni les entrées ni les séparateurs ne sont jugés`);
if (MESURES.entrees_non_rendues) NJ.push(`${MESURES.entrees_non_rendues} entrée(s) non rendue(s) (display: none, visibility: hidden, contenu réservé aux lecteurs d'écran) non lue(s), hors d'un <details> replié ou d'un [popover] fermé`);
if (!maquette) NJ.push('aucune maquette fournie (--maquette, ou --fidele-a au point d\'entrée) : la liste des entrées servies n\'a pas été comparée à celle de la maquette — NS3 et NS4 ne sont pas joués. Ce n\'est pas un PASS de la fidélité de la navigation');
if (!MESURES.entrees && !(maquette && maquette.entrees.length)) {
  NJ.unshift(`aucune navigation à juger sur ${MESURES.ecrans} écran(s) : ${MESURES.navigations ? `${MESURES.navigations} navigation(s) reconnue(s) mais aucune entrée rendue` : 'ni <nav>, ni [role="navigation"], ni aside de navigation reconnu'}`
    + ` — ${plageDeRegles(REGLES_JOUEES)} sans objet. Ce n'est pas un PASS : rien n'a été jugé`);
  sortir('SKIP', 2);
}
if (!MESURES.entrees) NJ.push('la page servie ne porte aucune entrée de navigation rendue : NS1 et NS2 sans objet, NS4 compare la maquette à une navigation vide');
NJ.push(`mesuré : ${MESURES.entrees} entrée(s) dans ${MESURES.navigations} navigation(s) sur ${MESURES.ecrans} écran(s), dont ${MESURES.entrees_liens} lien(s), ${MESURES.entrees_pas_des_liens} qui n'est pas un lien vers une page, ${MESURES.entrees_actions} action(s)${maquette ? ` ; ${maquette.entrees.length} entrée(s) dans ${maquette.navigations} navigation(s) de la maquette` : ''}`);
NJ.push(direInterpreteur(outillage));   // TF-2461 : l'interpréteur qui a joué, dit à chaque rendu
if (ETAT) NJ.push(`état de connexion chargé : ${ETAT} — l'oracle ne vérifie pas qu'il est encore valide au-delà du constat NS0 de redirection`);
if (CERT_LOCAL) {
  const bloques = [...new Set(sortie.resultats.flatMap(x => x.bloques || []))];
  NJ.push('certificat auto-signé accepté pour les hôtes de boucle locale seulement (--accepter-certificat-local)'
    + (bloques.length ? ` ; requête(s) https vers un hôte non local BLOQUÉE(S) : ${bloques.join(', ')}` : ''));
}

F.sort((a, b) => ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[a.sev] - ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[b.sev]);
const durs = F.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
if (!jsonOnly) process.stderr.write(durs.length
  ? `FAIL — ${durs.length} constat(s) dur(s) : une entrée de la navigation servie n'est pas un lien vers une page, ou n'est pas celle de la maquette\n`
  : `PASS — ${MESURES.entrees} entrée(s) de navigation lue(s), ${plageDeRegles(REGLES_JOUEES)} sans écart dur\n`);
sortir(durs.length ? 'FAIL' : 'PASS', durs.length ? 1 : 0);
