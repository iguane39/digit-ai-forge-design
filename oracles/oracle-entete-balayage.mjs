#!/usr/bin/env node
// oracle-entete-balayage — Domaine « En-têtes et barres de navigation : tenue à TOUTES les largeurs d'un balayage fin, de 1024 à 1600 px ».
//
// TF-3152 (retour de Produit-82 du 07/12/2026, RT-171). Un en-tête débordait de 1208 à 1320 px, sur 9 rôles de l'application, alors que
// `run-oracles-design`, à sa grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390), le jugeait PASS : la grille ne pose aucune largeur entre
// 1440 et 1024, et un défaut qui ne vit qu'entre deux largeurs de la grille n'existe pas pour elle. Au-dessus de 1320 px, le même en-tête se
// comprimait : 666 px de haut, logo à 40 px, sans qu'aucun juge le relève. La grille ne bouge pas (chaque largeur de la BASELINE est un PNG
// versionné, `corpus/grille-viewports.json`) : ce juge-ci balaie, en plus, UNE zone et UN type d'élément.
//
// CE QU'IL FAIT. Un navigateur (`lib/mesure_exploitabilite.py`, avec `largeurs`) ouvre la page UNE fois et redimensionne la fenêtre de 1024 à
// 1600 px par pas de 16 px (`--pas`, de 8 à 16) ; à chaque largeur, il mesure chaque en-tête et chaque barre de navigation reconnus (`header`
// de page, `[role="banner"]`, `nav`, `[role="navigation"]`, `[data-navigation]`, `[data-entete]`, et les classes `topbar`, `navbar`, `appbar`,
// `toolbar`, `entete`, `masthead`, `menubar`…) : débordement horizontal, hauteur, largeur du logo. Une dernière mesure, à la largeur de
// conception (1920 px), sert de RÉFÉRENCE à l'en-tête sain. `lib/entete-balayage.mjs` juge :
//   EB1  débordement horizontal à une largeur du balayage — bloquant
//   EB2  en-tête qui s'empile : hauteur au double (avertissement) ou au triple (bloquant) de celle de la référence
//   EB3  logo comprimé : largeur sous les trois quarts (avertissement) ou la moitié (bloquant) de celle de la référence
//   EB0  porte d'appel (page refusée, redirigée vers une connexion : avertissement ; cible ou navigateur indisponible : SKIP exit 2)
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[],mesures} · exit 0/1/2.
// Usage : node oracle-entete-balayage.mjs <fichier.html|url> [<autre cible>…] [--pas 8..16] [--etat-connexion etat.json] [--attente ms]
//           [--accepter-certificat-local] [--statut-attendu <code>] [--json-only]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detecterOutillageRendu, direInterpreteur } from './lib/rendu.mjs';
import { lireGrille } from './lib/grille.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';
import { lireStatutAttendu, ecranRefuse, motifDuRefus } from './lib/statut-attendu.mjs';
import { BALAYAGE, SEUILS, largeursDuBalayage, jugerBalayage } from './lib/entete-balayage.mjs';

const DOM = 'En-têtes et barres de navigation : tenue à toutes les largeurs d\'un balayage fin, de 1024 à 1600 px';
const ici = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json-only');
const AVEC_VALEUR = ['--pas', '--etat-connexion', '--attente', '--statut-attendu'];
const opt = n => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const cibles = args.filter((a, i) => !a.startsWith('--') && !AVEC_VALEUR.includes(args[i - 1]));
const ETAT = opt('--etat-connexion');
const ATTENTE = Number(opt('--attente')) || 800;
const CERT_LOCAL = args.includes('--accepter-certificat-local');
const STATUT = lireStatutAttendu(args);
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const REFERENCE = lireGrille().largeurConception;
const HAUTEUR = 900;
const PAS = opt('--pas') === null ? BALAYAGE.pas_defaut : Number(opt('--pas'));
const MAX_ELEMENTS = 40;        // en-têtes et barres relevés par écran (la borne se dit)

// Les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive (lib/regles-jouees.mjs).
const REGLES_JOUEES = ['EB1', 'EB2', 'EB3'];
const REGLES_HORS_PLAGE = ['EB0'];   // EB0 : porte de la cible (écran refusé, redirection), jamais un jugement de l'en-tête
// Les règles jugées par lib/entete-balayage.mjs, nommées ICI : le verrou de self-test-regles-jouees.mjs lit ce fichier pour savoir ce qu'il émet,
// et le rapport les cite par leur titre (non_juge) au lieu d'une liste écrite deux fois.
const TITRES_DES_REGLES = [
  { regle: 'EB1', titre: 'débordement horizontal à une largeur du balayage' },
  { regle: 'EB2', titre: 'en-tête qui s\'empile (hauteur contre la référence)' },
  { regle: 'EB3', titre: 'logo comprimé (largeur contre la référence)' },
];
const NJ = [
  `le balayage ne couvre que ${BALAYAGE.min} à ${BALAYAGE.max} px, par pas de ${PAS} px, et la largeur de référence (${REFERENCE} px) : un défaut plus étroit que le pas, ou hors de ces largeurs (sous ${BALAYAGE.min} px, le tiroir mobile ; entre ${BALAYAGE.max} et ${REFERENCE} px), n'est pas vu ; \`--pas 8\` resserre le balayage`,
  'seuls les en-têtes et barres RECONNUS sont mesurés : header de page (hors article, section, aside, main, dialog), [role="banner"], nav (fil d\'Ariane et pagination exclus), [role="navigation"], [data-navigation], [data-entete], et les classes topbar, navbar, appbar, toolbar, entete, masthead, menubar ; un en-tête bâti sous un autre nom n\'est pas vu',
  'le DÉBORDEMENT est celui du contenu VISIBLE (hors éléments cachés, aria-hidden, détails repliés, popovers fermés, position fixe, ce que clippe un conteneur intérieur) au-delà de la boîte de l\'élément ou de la fenêtre ; un défilement horizontal voulu (overflow-x: auto ou scroll sur l\'élément) n\'est pas un débordement et est compté',
  'EB2 et EB3 se jugent CONTRE la largeur de référence : un en-tête déjà cassé à 1920 px sert de référence à sa propre casse ; une hauteur plus FAIBLE que celle de la référence (un en-tête qui se replie en menu) n\'est pas jugée ; un logo se reconnaît à son NOM (logo, brand, marque, wordmark dans la classe, l\'id, l\'alt, l\'aria-label, le titre ou la source), un pictogramme sans ce nom n\'est pas mesuré',
  `les seuils (débordement au-delà de ${SEUILS.debord_px} px ; hauteur ${SEUILS.hauteur_avert.ratio}× et ${SEUILS.hauteur_avert.delta_px} px de plus en avertissement, ${SEUILS.hauteur_bloquant.ratio}× et ${SEUILS.hauteur_bloquant.delta_px} px en bloquant ; logo sous ${SEUILS.logo_avert * 100} % puis ${SEUILS.logo_bloquant * 100} %) sont un choix de la forge, pas une norme`,
  `règles jugées : ${TITRES_DES_REGLES.map(t => `${t.regle} ${t.titre}`).join(' ; ')}`,
  `la fenêtre mesure ${HAUTEUR} px de haut à chaque largeur, thème clair : un en-tête qui ne se défait qu'en thème sombre, au survol ou après une interaction n'est pas vu`,
];
const F = [];
const add = (sev, regle, msg, where, extra) => F.push({ sev, regle, msg, where, ...(extra || {}) });
const MESURES = { ecrans: 0, elements: 0, largeurs: 0, defilent: 0, sans_reference: 0, elements_hors_borne: 0, duree_ms: 0, seuils: SEUILS };

// TF-2535 — « sans écart » dit qu'un jugement a eu lieu : un SKIP n'a rien jugé, il ne rend jamais cette ligne.
function sortir(verdict, code) {
  const sansEcart = verdict !== 'SKIP' && !F.some(f => !REGLES_HORS_PLAGE.includes(f.regle) && f.sev !== 'info');
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-entete-balayage', domaine: DOM, artefact: cibles.join(' ') || null,
    verdict, findings: sansEcart ? [...F, { sev: 'info', regle: '—', msg: `${plageDeRegles(REGLES_JOUEES)} sans écart`, where: cibles.join(' ') }] : F,
    non_juge: NJ, mesures: MESURES,
  }, null, jsonOnly ? 0 : 2));
  process.exit(code);
}

if (!cibles.length) { NJ.unshift('aucune cible fournie (fichier HTML ou URL http(s))'); sortir('SKIP', 2); }
const GRILLE = largeursDuBalayage(PAS);
if (!GRILLE) { NJ.unshift(`--pas ${opt('--pas')} refusé : le pas du balayage est un entier de ${BALAYAGE.pas_min} à ${BALAYAGE.pas_max} px — rien n'a été jugé`); sortir('SKIP', 2); }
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

const outillage = detecterOutillageRendu();
if (!outillage.python || outillage.manques.some(m => /playwright|python/i.test(m))) {
  NJ.unshift(`outillage de rendu indisponible : ${outillage.manques.join(' ; ')}`);
  sortir('SKIP', 2);
}

// ── Mesure, exécutée DANS la page rendue, à chaque largeur ─────────────────
// Rend, pour chaque en-tête ou barre reconnu et rendu à cette largeur : sa boîte, son débordement, son logo. Le jugement vit dans lib/entete-balayage.mjs.
const MESURE = String.raw`(cfg) => {
  const JETONS = new Set(['header', 'site-header', 'app-header', 'main-header', 'top-header', 'topbar', 'top-bar', 'navbar', 'nav-bar', 'appbar', 'app-bar',
    'toolbar', 'entete', 'masthead', 'banner', 'menubar', 'menu-bar']);
  const NOM_ECARTE = /fil[-_ ]?d.?ariane|breadcrumb|ariane|paginat|pager/i;
  const txt = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const nomsDe = (el) => [typeof el.className === 'string' ? el.className : '', el.id || '', el.getAttribute('aria-label') || ''].join(' ');
  const reconnu = (el) => {
    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (el.matches('nav, [role="navigation"], [data-navigation]')) return !NOM_ECARTE.test(nomsDe(el));
    if (tag === 'header') return !el.closest('article, section, aside, main, dialog, [role="dialog"]');
    if (role === 'banner' || el.hasAttribute('data-entete')) return true;
    const jetons = typeof el.className === 'string' ? el.className.toLowerCase().split(/\s+/) : [];
    return jetons.some((j) => JETONS.has(j)) && !el.closest('dialog, [role="dialog"]');
  };
  const tous = [...document.querySelectorAll('header, nav, [role], [data-navigation], [data-entete], [class]')].filter(reconnu);
  const liste = tous.slice(0, cfg.maxElements);
  const rendu = (el) => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden') return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const nomCourt = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '')
    + (el.getAttribute('aria-label') ? ' [' + el.getAttribute('aria-label').trim().slice(0, 40) + ']' : '');
  const vw = document.documentElement.clientWidth;
  const cache = (d) => {
    const s = getComputedStyle(d);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0 || s.position === 'fixed') return true;
    if (d.closest('[aria-hidden="true"], [hidden]')) return true;
    const det = d.closest('details'); if (det && !det.open && !d.closest('summary')) return true;
    const pop = d.closest('[popover]'); if (pop) { let ouvert = false; try { ouvert = pop.matches(':popover-open'); } catch (x) { ouvert = false; } if (!ouvert) return true; }
    return false;
  };
  const clippeEntre = (d, el) => {
    for (let p = d.parentElement; p && p !== el; p = p.parentElement) { if (getComputedStyle(p).overflowX !== 'visible') return true; }
    return false;
  };
  const debordDe = (el, r) => {
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowX)) return { debord: 0, defile: true };
    const limite = Math.min(r.right, vw);
    let max = Math.max(0, r.right - vw);
    for (const d of el.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|OPTION)$/.test(d.tagName)) continue;
      const b = d.getBoundingClientRect();
      if (b.width <= 1 || b.height <= 1 || b.right <= limite) continue;
      if (cache(d) || clippeEntre(d, el)) continue;
      max = Math.max(max, b.right - limite);
    }
    return { debord: Math.round(max * 10) / 10, defile: false };
  };
  const LOGO = /logo|brand|marque|wordmark/i;
  const logoDe = (el) => {
    for (const x of el.querySelectorAll('img, svg, picture')) {
      const nom = [typeof x.className === 'object' ? (x.className.baseVal || '') : (x.className || ''), x.id || '', x.getAttribute('alt') || '', x.getAttribute('aria-label') || '',
        x.getAttribute('title') || '', x.getAttribute('src') || '', x.parentElement ? (typeof x.parentElement.className === 'string' ? x.parentElement.className : '') : ''].join(' ');
      if (!LOGO.test(nom)) continue;
      const b = x.getBoundingClientRect();
      if (b.width <= 0 || b.height <= 0 || getComputedStyle(x).display === 'none') continue;
      return { nom: (x.getAttribute('alt') || x.getAttribute('aria-label') || x.id || x.tagName.toLowerCase()).slice(0, 40), l: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 };
    }
    return null;
  };
  const elements = [];
  liste.forEach((el, i) => {
    if (!rendu(el)) return;
    const r = el.getBoundingClientRect();
    let anc = -1;
    for (let p = el.parentElement; p; p = p.parentElement) { const k = liste.indexOf(p); if (k !== -1) { anc = k; break; } }
    const dep = debordDe(el, r);
    elements.push({ i, nom: nomCourt(el), anc, h: Math.round(r.height * 10) / 10, l: Math.round(r.width * 10) / 10, debord: dep.debord, defile: dep.defile, logo: logoDe(el) });
  });
  return { vw, elements, hors_borne: Math.max(0, tous.length - liste.length) };
}`;

const largeurs = [...GRILLE, REFERENCE];
const debut = Date.now();
const r = spawnSync(outillage.python, [path.join(ici, 'lib', 'mesure_exploitabilite.py')], {
  input: JSON.stringify({ cibles: urls, largeur: REFERENCE, hauteur: HAUTEUR, etat: ETAT ? path.resolve(ETAT) : null, certificat_local: CERT_LOCAL, theme: null, attente: ATTENTE,
    largeurs, attente_largeur: 50, mesure: MESURE, seuils: { maxElements: MAX_ELEMENTS } }),
  encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, maxBuffer: 128 * 1024 * 1024, timeout: 200000,
});
MESURES.duree_ms = Date.now() - debut;
let sortie = null;
try { sortie = JSON.parse((r.stdout || '').trim().split(/\r?\n/).pop()); } catch { /* illisible, dit ci-dessous */ }
if (!sortie || !sortie.ok) {
  NJ.push(`rendu impossible : ${(sortie && sortie.erreur) || (r.error && r.error.message) || (r.stderr || '').trim().split(/\r?\n/).pop() || 'sortie du pilote illisible'}`);
  sortir('SKIP', 2);
}

// ── Jugement ───────────────────────────────────────────────────────────────
const sansSlashFinal = u => { try { const x = new URL(u); const c = x.origin + x.pathname.replace(/\/+$/, ''); return x.protocol === 'file:' ? c.toLowerCase() : c; } catch { return u; } };
let jugees = 0;
for (let i = 0; i < urls.length; i++) {
  const res = sortie.resultats[i];
  const ou = res.cible.startsWith('file:') ? cibles[urls.indexOf(res.cible)] : res.cible;
  if (res.erreur) {
    const indice = !CERT_LOCAL && /ERR_CERT|SSL|certificate/i.test(res.erreur)
      ? ' — certificat non reconnu : pour une instance LOCALE en TLS auto-signé, --accepter-certificat-local (hôtes de boucle locale seulement)' : '';
    NJ.push(`${ou} : non jugé, chargement en échec (${res.erreur})${indice}`);
    continue;
  }
  if (ecranRefuse(res.statut, STATUT.code)) { add('avertissement', 'EB0', motifDuRefus(res.statut, STATUT.code), ou); continue; }
  if (sansSlashFinal(res.url_finale) !== sansSlashFinal(res.cible)) {
    add('avertissement', 'EB0', `redirigé vers ${res.url_finale} : écran non jugé, la page d'arrivée n'est pas celle demandée (connexion ?) — fournir --etat-connexion ; l'état se fabrique : node <forge-design>/scripts/fabriquer-etat-connexion.mjs`, ou);
    continue;
  }
  const horsBorne = Math.max(0, ...res.mesures.map(x => x.mesures.hors_borne || 0));
  const { constats, compte } = jugerBalayage(res.mesures, { grille: GRILLE, reference: REFERENCE, pas: PAS });
  MESURES.ecrans++;
  MESURES.elements += compte.elements;
  MESURES.largeurs = compte.largeurs_mesurees;
  MESURES.defilent += compte.defilent;
  MESURES.sans_reference += compte.sans_reference;
  MESURES.elements_hors_borne += horsBorne;
  if (horsBorne) NJ.push(`${ou} : ${horsBorne} en-tête(s) ou barre(s) au-delà de la borne de ${MAX_ELEMENTS} par écran non mesurée(s)`);
  for (const c of constats) add(c.sev, c.regle, c.msg, ou, { element: c.element, largeurs: c.largeurs, ...(c.extra || {}) });
  jugees++;
}

if (!jugees) { NJ.push('aucun écran jugé'); sortir('SKIP', 2); }
if (!MESURES.elements) {
  NJ.unshift(`aucun en-tête à juger sur ${MESURES.ecrans} écran(s) : ni header de page, ni nav, ni [role="banner"], ni classe topbar ou navbar rendu — ${plageDeRegles(REGLES_JOUEES)} sans objet. Ce n'est pas un PASS : rien n'a été jugé`);
  sortir('SKIP', 2);
}
if (MESURES.defilent) NJ.push(`${MESURES.defilent} mesure(s) d'un élément à défilement horizontal voulu (overflow-x: auto ou scroll) : son débordement n'est pas jugé`);
if (MESURES.sans_reference) NJ.push(`${MESURES.sans_reference} mesure(s) d'un élément absent à ${REFERENCE} px (replié, masqué) : sa hauteur et son logo n'ont pas de référence, EB2 et EB3 ne les jugent pas à cette largeur`);
NJ.push(`mesuré : ${MESURES.elements} en-tête(s) ou barre(s) reconnu(s) sur ${MESURES.ecrans} écran(s), à ${MESURES.largeurs} largeur(s) de ${BALAYAGE.min} à ${BALAYAGE.max} px (pas ${PAS} px) plus la référence de ${REFERENCE} px, en ${MESURES.duree_ms} ms navigateur compris`);
NJ.push(direInterpreteur(outillage));   // TF-2461 : l'interpréteur qui a joué, dit à chaque rendu
if (ETAT) NJ.push(`état de connexion chargé : ${ETAT} — l'oracle ne vérifie pas qu'il est encore valide au-delà du constat EB0 de redirection`);
if (CERT_LOCAL) {
  const bloques = [...new Set(sortie.resultats.flatMap(x => x.bloques || []))];
  NJ.push('certificat auto-signé accepté pour les hôtes de boucle locale seulement (--accepter-certificat-local)'
    + (bloques.length ? ` ; requête(s) https vers un hôte non local BLOQUÉE(S) : ${bloques.join(', ')}` : ''));
}

F.sort((a, b) => ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[a.sev] - ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[b.sev]);
const durs = F.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
if (!jsonOnly) process.stderr.write(durs.length
  ? `FAIL — ${durs.length} constat(s) dur(s) : un en-tête déborde ou s'empile, ou son logo se comprime, entre deux largeurs de la grille de rendu\n`
  : `PASS — ${MESURES.elements} en-tête(s) ou barre(s) tenu(s) à ${MESURES.largeurs} largeur(s), ${plageDeRegles(REGLES_JOUEES)} sans écart dur\n`);
sortir(durs.length ? 'FAIL' : 'PASS', durs.length ? 1 : 0);
