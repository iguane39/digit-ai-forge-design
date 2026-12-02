#!/usr/bin/env node
// oracle-effets-controles — Domaine « Ligne ou carte : deux contrôles ne mènent pas au même effet » (rendu, déterministe).
//
// TF-3017 (retour de Produit-82 du 02/12/2026). Une correction a ajouté un sélecteur de rôle sur chaque ligne d'une page de gestion des
// identités, alors que le bouton « Accorder Opérateur » de la même ligne changeait déjà le rôle. Le porteur l'a vu à la première capture ;
// 3 parcours e2e, 2 tests ciblés et la critique d'implémentation étaient au vert. C15 (check_maquette) juge qu'UN MÊME LIBELLÉ mène à la
// même cible ; la réciproque, UNE MÊME CIBLE atteinte par DEUX contrôles d'une même ligne, n'était jugée nulle part. Cet oracle la juge.
//
// CE QU'IL FAIT. Sur la page rendue (instance servie, ou page rendue par le navigateur), pour chaque ligne de table ou carte, il relève
// l'EFFET de chaque contrôle, puis compare les effets des contrôles d'une même ligne :
//   formulaire  méthode (`_method` pris en compte), adresse (action, ou formaction du bouton d'envoi), champs cachés, bouton d'envoi
//               (name/value), et la VALEUR CHOISIE d'un sélecteur (select, boutons radio, case) : chaque option est une variante
//               d'effet, celle qui est choisie est dite. Un champ libre (texte, nombre…) est un effet « n=* » : il ne peut être égal
//               qu'à un champ libre du même nom. Les jetons anti-falsification (csrf, authenticity_token…) ne comptent pas.
//   lien        méthode GET et adresse normalisée (paramètres triés, ancre retirée) ; un formulaire GET se ramène à la même forme.
//   bouton à script  l'attribut déclaratif qu'il porte : data-action, data-url / data-href / data-endpoint, data-method, hx-get / hx-post /
//               hx-put / hx-patch / hx-delete (+ hx-vals) et le reste de ses data-* hors présentation. Sans attribut déclaratif, l'effet
//               est dit non lisible au non_juge : il n'est jamais deviné.
//   EC1  deux contrôles d'une même ligne ou carte mènent au même effet d'ÉCRITURE (méthode autre que GET, ou action de script) sur le
//        même objet : l'un des deux est de trop — bloquant. Le constat nomme la ligne, les deux contrôles, la valeur du sélecteur qui
//        coïncide et l'effet. Un constat est dit une fois par paire de libellés et par forme d'effet, avec les lignes qu'il touche.
//   EC2  deux contrôles d'une même ligne ou carte mènent à la même NAVIGATION (même lien) — avertissement : redondant, rarement faux.
//   EC0  écran non jugé (réponse HTTP refusée, redirection vers une connexion) — avertissement ; sans ligne ni carte à deux contrôles :
//        SKIP motivé, que le point d'entrée unique dit SANS OBJET.
//
// QU'EST-CE QU'UNE LIGNE OU UNE CARTE. `tr` hors `thead`, `[role="row"]` ; une carte : `[data-carte]`, `[data-card]`, `[data-ligne]`,
// `[data-row]`, un élément dont la classe est `card`, `carte`, `tuile` ou `tile`, et un `article` ou un `li` répété (au moins 2 frères
// de même balise) hors navigation et menu. Seule la ligne FEUILLE est une unité : un conteneur qui porte d'autres lignes ou cartes n'en
// est pas une. Un `article` ou un `li` qui contient une ligne franche ou en est contenu n'est pas une unité.
//
// UN CONTRÔLE EST COMPTÉ s'il est rendu (une boîte à l'écran), ou s'il ne l'est pas parce qu'il est dans un `<details>` replié ou un
// `[popover]` fermé (un menu de ligne). Un contrôle caché par la mise en page (display: none, doublon d'un autre gabarit) n'est pas compté
// et le non_juge dit combien.
//
// Deux contrôles de MÊME LIBELLÉ ne se signalent pas : « même libellé, même cible » est la règle C15, admise.
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[],registre[],mesures} · exit 0/1/2.
// Usage : node oracle-effets-controles.mjs <fichier.html|url> [<autre cible>…] [--etat-connexion etat.json] [--attente ms]
//           [--accepter-certificat-local] [--statut-attendu <code>] [--json-only]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { detecterOutillageRendu, direInterpreteur } from './lib/rendu.mjs';
import { lireGrille } from './lib/grille.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';
import { lireStatutAttendu, ecranRefuse, motifDuRefus } from './lib/statut-attendu.mjs';

const DOM = 'Ligne ou carte : deux contrôles ne mènent pas au même effet';
const ici = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json-only');
const AVEC_VALEUR = ['--etat-connexion', '--attente', '--statut-attendu'];
const opt = n => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const cibles = args.filter((a, i) => !a.startsWith('--') && !AVEC_VALEUR.includes(args[i - 1]));
const ETAT = opt('--etat-connexion');
const ATTENTE = Number(opt('--attente')) || 800;
const CERT_LOCAL = args.includes('--accepter-certificat-local');
const STATUT = lireStatutAttendu(args);   // TF-2432 : le code HTTP d'un écran d'état voulu
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const LARGEUR = lireGrille().largeurConception;
const HAUTEUR = 1080;
const MAX_LIGNES = 400;        // lignes ou cartes relevées par écran (la borne se dit)
const MAX_VARIANTES = 64;      // variantes d'effet d'un formulaire (produit des choix) ; au-delà, seule la valeur choisie est comparée
const MAX_REGISTRE = 200;      // lignes rendues dans `registre` (le total se dit)

// Les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive (lib/regles-jouees.mjs).
const REGLES_JOUEES = ['EC1', 'EC2'];
const REGLES_HORS_PLAGE = ['EC0'];   // EC0 : porte de la cible (écran refusé, redirection), jamais un jugement des contrôles
const NJ = [
  'le même effet atteint par DEUX voies d\'un même écran hors d\'une ligne ou d\'une carte (barre d\'outils et menu de la page, par exemple) : seule l\'unité « ligne » ou « carte » est jugée',
  'un bouton à script sans attribut déclaratif (data-action, data-url, data-href, data-endpoint, data-method, hx-*) : son effet n\'est pas lisible dans le DOM, il n\'est ni deviné ni comparé — déclarer data-action pour qu\'il le soit',
  'l\'égalité est celle des effets DÉCLARÉS : deux contrôles qui poussent à la même donnée par deux adresses ou deux champs différents (une API et un formulaire qui écrivent le même rôle) ne sont pas rapprochés ; le jeton anti-falsification (csrf, authenticity_token, _token, nonce…) ne compte pas dans l\'effet',
  'un champ libre (texte, nombre, date, zone de texte, fichier) est un effet « nom=* » : il ne coïncide qu\'avec un champ libre du même nom ; sa valeur saisie n\'est pas devinée, et une liste à choix multiple (select multiple) n\'est pas variée',
  'deux contrôles de même libellé ne sont pas signalés (« même libellé, même cible » est admis par C15) ; deux contrôles de libellés différents qui mènent au même effet le sont, même si l\'un est une icône : son libellé est son aria-label, son texte, son title',
  'l\'unité est l\'état RENDU : un contrôle caché par la mise en page (display: none, visibility: hidden) n\'est pas compté, un contrôle dans un <details> replié ou un [popover] fermé l\'est ; les lignes qu\'une pagination ou un défilement infini n\'a pas encore rendues ne sont pas lues',
  `au plus ${MAX_LIGNES} lignes ou cartes par écran sont relevées et ${MAX_VARIANTES} variantes d'effet par formulaire (au-delà, seule la valeur choisie est comparée) ; la borne est dite quand elle joue`,
];
const F = [];
const add = (sev, regle, msg, where, extra) => F.push({ sev, regle, msg, where, ...(extra || {}) });
const REGISTRE = [];
const MESURES = { ecrans: 0, lignes: 0, lignes_a_comparer: 0, controles: 0, controles_non_rendus: 0, controles_sans_effet_lisible: 0, formulaires_variantes_limitees: 0, lignes_hors_borne: 0 };

// TF-2535 — « sans écart » dit qu'un jugement a eu lieu : un SKIP n'a rien jugé, il ne rend jamais cette ligne.
function sortir(verdict, code) {
  const sansEcart = verdict !== 'SKIP' && !F.some(f => !REGLES_HORS_PLAGE.includes(f.regle));
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-effets-controles', domaine: DOM, artefact: cibles.join(' ') || null,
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

const outillage = detecterOutillageRendu();
if (!outillage.python || outillage.manques.some(m => /playwright|python/i.test(m))) {
  NJ.unshift(`outillage de rendu indisponible : ${outillage.manques.join(' ; ')}`);
  sortir('SKIP', 2);
}

// ── Mesure, exécutée DANS la page rendue ───────────────────────────────────
// Rend, pour chaque ligne ou carte feuille, ses contrôles et les variantes d'effet de chacun (clé normalisée + parties lisibles).
// L'égalité, le verdict et les messages vivent ici, en Node.
const MESURE = String.raw`(cfg) => {
  const txt = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const replie = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      if (e.tagName === 'DETAILS' && !e.open) return true;
      if (e.hasAttribute && e.hasAttribute('popover')) { let ouvert = false; try { ouvert = e.matches(':popover-open'); } catch (x) { ouvert = false; } if (!ouvert) return true; }
    }
    return false;
  };
  const compte = { non_rendus: 0, sans_effet_lisible: 0, variantes_limitees: 0, selects_multiples: 0 };

  // ── Les unités : lignes et cartes ────────────────────────────────────────
  const JETONS_CARTE = new Set(['card', 'carte', 'tuile', 'tile']);
  const horsNavigation = (el) => !el.closest('nav, [role="navigation"], [role="menu"], [role="menubar"], [role="listbox"], [role="tablist"], header');
  const frereMeme = (el, jeton) => {
    const p = el.parentElement; if (!p) return 0;
    return [...p.children].filter((c) => c.tagName === el.tagName && (!jeton || c.classList.contains(jeton))).length;
  };
  const franches = new Set(); const faibles = new Set();
  for (const el of document.querySelectorAll('tr, [role="row"], [data-carte], [data-card], [data-ligne], [data-row], [class], article, li')) {
    const tag = el.tagName;
    if (tag === 'TR') { if (!el.closest('thead')) franches.add(el); continue; }
    if (el.getAttribute('role') === 'row') { if (!el.querySelector('[role="columnheader"]')) franches.add(el); continue; }
    if (el.hasAttribute('data-carte') || el.hasAttribute('data-card') || el.hasAttribute('data-ligne') || el.hasAttribute('data-row')) { franches.add(el); continue; }
    const jetonCarte = [...el.classList].find((c) => JETONS_CARTE.has(c.toLowerCase()));
    if (jetonCarte) { if (frereMeme(el, jetonCarte) >= 2) franches.add(el); continue; }
    if ((tag === 'ARTICLE' || tag === 'LI') && frereMeme(el) >= 2 && horsNavigation(el)) faibles.add(el);
  }
  // une unité faible qui contient une franche, ou en est contenue, n'est pas une unité
  const unites = new Set([...franches]);
  for (const w of faibles) {
    let conflit = false;
    for (const f of franches) { if (w.contains(f) || f.contains(w)) { conflit = true; break; } }
    if (!conflit) unites.add(w);
  }
  // seule la feuille est une unité
  const feuilles = [...unites].filter((u) => ![...unites].some((v) => v !== u && u.contains(v)));
  const feuilleSet = new Set(feuilles);
  const uniteDe = (el) => { for (let e = el; e; e = e.parentElement) if (feuilleSet.has(e)) return e; return null; };
  const horsBorne = Math.max(0, feuilles.length - cfg.maxLignes);
  const retenues = feuilles.slice(0, cfg.maxLignes);

  // ── Libellés ─────────────────────────────────────────────────────────────
  const libelleControle = (el) => {
    const t = (el.getAttribute('aria-label') || '').trim() || txt(el) || (el.getAttribute('title') || '').trim()
      || (el.tagName === 'INPUT' ? (el.value || '') : '') || '';
    return t.replace(/\s+/g, ' ').slice(0, 80);
  };
  const libelleChamp = (c) => {
    const e = c.id ? document.querySelector('label[for="' + c.id + '"]') : null;
    const parent = c.closest('label');
    const t = (c.getAttribute('aria-label') || '').trim() || (e && txt(e)) || (parent && txt(parent).replace(txt(c), '').trim()) || c.getAttribute('title') || c.name || '';
    return String(t).replace(/\s+/g, ' ').replace(/\s*[:*]\s*$/, '').trim().slice(0, 60);
  };
  const libelleUnite = (u, i) => {
    let d = '';
    if (u.tagName === 'TR' || u.getAttribute('role') === 'row') {
      const cell = [...u.querySelectorAll('th, td, [role="cell"], [role="gridcell"], [role="rowheader"]')].map((c) => txt(c)).find((t) => t && t.length > 1);
      d = cell || '';
    } else {
      const h = u.querySelector('h1, h2, h3, h4, h5, h6, [data-titre], .titre, .title') || null;
      d = (u.getAttribute('aria-label') || '').trim() || (h && txt(h)) || txt(u);
    }
    const id = u.getAttribute('data-id') || u.id || '';
    return (d.slice(0, 60) || '(sans texte)') + (id ? ' [' + id + ']' : '') + ' — ' + (u.tagName === 'TR' || u.getAttribute('role') === 'row' ? 'ligne' : 'carte') + ' n° ' + (i + 1);
  };

  // ── Normalisation d'un effet ─────────────────────────────────────────────
  const JETON_ANTI = /^(_?csrf|csrfmiddlewaretoken|_?xsrf|authenticity_token|__requestverificationtoken|_token|nonce|anti-?forgery)/i;
  const origineDe = (x) => (x.protocol === 'file:' || x.origin === location.origin) ? '' : x.origin;
  const adresseDe = (brut) => {
    try { const x = new URL(brut, document.baseURI); return { origine: origineDe(x), chemin: x.protocol === 'file:' ? x.pathname.replace(/^\/[A-Za-z]:(?=\/)/, '') : x.pathname, requete: [...x.searchParams.entries()] }; }
    catch (e) { return null; }
  };
  const construire = (methode, brut, champs) => {
    const a = adresseDe(brut); if (!a) return null;
    let m = String(methode || 'get').toUpperCase();
    let cs = champs.slice();
    const sp = cs.find((c) => c[0] === '_method');
    if (m === 'POST' && sp) { m = String(sp[1]).toUpperCase(); cs = cs.filter((c) => c[0] !== '_method'); }
    const tri = (l) => l.map((c) => c[0] + '=' + c[1]).sort();
    const adresse = a.origine + a.chemin;
    if (m === 'GET') {
      const q = tri([...a.requete, ...cs]);
      return { cle: 'GET ' + adresse + (q.length ? '?' + q.join('&') : ''), methode: 'GET', adresse, champs: q };
    }
    const q = tri(a.requete); const c2 = tri(cs);
    return { cle: m + ' ' + adresse + (q.length ? '?' + q.join('&') : '') + ' {' + c2.join('&') + '}', methode: m, adresse: adresse + (q.length ? '?' + q.join('&') : ''), champs: c2 };
  };

  // ── Les champs d'un formulaire pour l'unité ──────────────────────────────
  const champsDe = (form, unite) => {
    const fixes = []; const libres = []; const choix = []; const radios = new Map();
    for (const c of form.elements) {
      if (!c.name || c.disabled) continue;
      const u = uniteDe(c); if (u && u !== unite) continue;
      const t = c.tagName;
      if (t === 'INPUT') {
        const ty = (c.type || 'text').toLowerCase();
        if (ty === 'hidden') { if (!JETON_ANTI.test(c.name)) fixes.push([c.name, c.value]); }
        else if (ty === 'radio') { if (!radios.has(c.name)) radios.set(c.name, []); radios.get(c.name).push(c); }
        else if (ty === 'checkbox') choix.push({ nom: c.name, libelle: libelleChamp(c), options: [{ valeur: null, texte: 'décoché' }, { valeur: c.value || 'on', texte: 'coché' }], courant: c.checked ? 1 : 0 });
        else if (['submit', 'button', 'image', 'reset'].includes(ty)) continue;
        else libres.push([c.name, '*']);
      } else if (t === 'SELECT') {
        if (c.multiple) { compte.selects_multiples++; libres.push([c.name, '*']); continue; }
        const opts = [...c.options].filter((o) => !o.disabled);
        const courant = Math.max(0, opts.findIndex((o) => o.selected));
        choix.push({ nom: c.name, libelle: libelleChamp(c), options: opts.map((o) => ({ valeur: o.value, texte: txt(o) })), courant });
      } else if (t === 'TEXTAREA') libres.push([c.name, '*']);
    }
    for (const [nom, liste] of radios) {
      const actifs = liste.filter((r) => !r.disabled);
      const courant = Math.max(0, actifs.findIndex((r) => r.checked));
      const groupe = (actifs[0] || liste[0]).closest('fieldset'); const legende = groupe && groupe.querySelector('legend');
      choix.push({ nom, libelle: (legende && txt(legende)) || (liste[0].getAttribute('aria-label') || '').trim() || nom, options: actifs.map((r) => ({ valeur: r.value, texte: libelleChamp(r) || r.value })), courant });
    }
    return { fixes, libres, choix };
  };
  // le produit cartésien des choix, borné ; au-delà, seule la valeur choisie
  const variantesDe = (choix) => {
    const choisis = choix.map((c) => c.courant);
    const total = choix.reduce((n, c) => n * Math.max(1, c.options.length), 1);
    const toutes = [];
    const limite = total > cfg.maxVariantes;
    if (limite) { compte.variantes_limitees++; toutes.push(choisis); }
    else {
      const rec = (i, cur) => { if (i === choix.length) { toutes.push(cur.slice()); return; } for (let k = 0; k < Math.max(1, choix[i].options.length); k++) { cur.push(k); rec(i + 1, cur); cur.pop(); } };
      rec(0, []);
    }
    return { toutes, choisis, limite };
  };

  const controlesDe = (unite) => {
    const out = [];
    const rendu = (el) => { if (visible(el)) return true; if (replie(el)) return true; compte.non_rendus++; return false; };
    const formsVus = new Set();
    // 1. les formulaires dont un bouton d'envoi, ou un champ, est dans l'unité
    const forms = new Set([...unite.querySelectorAll('form')]);
    for (const e of unite.querySelectorAll('button, input, select, textarea')) if (e.form) forms.add(e.form);
    for (const form of forms) {
      if (formsVus.has(form)) continue; formsVus.add(form);
      const { fixes, libres, choix } = champsDe(form, unite);
      const envois = [...form.elements].filter((e) => ((e.tagName === 'BUTTON' && (e.type || 'submit') === 'submit') || (e.tagName === 'INPUT' && ['submit', 'image'].includes((e.type || '').toLowerCase()))) && !e.disabled && uniteDe(e) === unite);
      const enUnite = (c) => uniteDe(c) === unite;
      let porteurs = envois.map((b) => ({ b, implicite: false }));
      if (!envois.length) {
        const champ = [...form.elements].find((c) => c.name && !c.disabled && (c.tagName === 'SELECT' || c.tagName === 'TEXTAREA' || (c.tagName === 'INPUT' && !['hidden', 'submit', 'button', 'image', 'reset'].includes((c.type || 'text').toLowerCase()))) && enUnite(c));
        if (!champ) continue;
        porteurs = [{ b: champ, implicite: true }];
      }
      const { toutes, choisis, limite } = variantesDe(choix);
      for (const p of porteurs) {
        if (!rendu(p.b)) continue;
        const methodeAttr = (!p.implicite && p.b.hasAttribute('formmethod')) ? p.b.formMethod : form.method;
        if (String(methodeAttr).toLowerCase() === 'dialog') continue;
        const actionBrute = (!p.implicite && p.b.hasAttribute('formaction')) ? p.b.formAction : form.action;
        const envoi = (!p.implicite && p.b.name) ? [[p.b.name, p.b.value]] : [];
        const variantes = [];
        for (const combi of toutes) {
          const champs = [...fixes, ...libres, ...envoi];
          const choixDits = [];
          combi.forEach((k, i) => {
            const c = choix[i]; const o = c.options[k] || { valeur: null, texte: '' };
            if (o.valeur !== null) champs.push([c.nom, o.valeur]);
            choixDits.push({ champ: c.nom, libelle: c.libelle, valeur: o.valeur, texte: o.texte });
          });
          const eff = construire(methodeAttr, actionBrute, champs); if (!eff) continue;
          variantes.push({ ...eff, choix: choixDits, choisie: JSON.stringify(combi) === JSON.stringify(choisis) });
        }
        if (!variantes.length) continue;
        const lib = p.implicite ? (choix[0] ? choix[0].libelle : libelleChamp(p.b)) : libelleControle(p.b);
        out.push({ nature: p.implicite ? 'formulaire sans bouton d\'envoi' : (choix.length ? 'bouton d\'envoi d\'un formulaire à choix' : 'bouton d\'envoi'),
          libelle: lib, choix: choix.map((c) => ({ champ: c.nom, libelle: c.libelle, options: c.options.length })), variantes_limitees: limite, variantes });
      }
    }
    // 2. les liens et les boutons à script
    const SCRIPT = '[data-action], [data-url], [data-href], [data-endpoint], [data-method], [hx-get], [hx-post], [hx-put], [hx-patch], [hx-delete]';
    const NON_EFFET = /^data-(tooltip|tip|title|label|testid|test|cy|icon|toggle|placement|bs-.*|forge-.*|tf-.*|visite-.*|index|ordre|tri)$/;
    const vus = new Set();
    for (const el of unite.querySelectorAll('a[href], button, [role="button"], [role="link"], ' + SCRIPT)) {
      if (vus.has(el)) continue; vus.add(el);
      if (el.tagName === 'SUMMARY' || el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.form && ((el.tagName === 'BUTTON' && (el.type || 'submit') === 'submit') || (el.tagName === 'INPUT'))) continue;   // bouton d'envoi : traité avec son formulaire
      if (el.tagName === 'INPUT') continue;
      const href = el.tagName === 'A' ? (el.getAttribute('href') || '').trim() : '';
      const hrefReel = href !== '' && !href.startsWith('#') && !/^javascript:/i.test(href);
      const attrsEffet = [...el.attributes].filter((a) => /^(data-(action|url|href|endpoint|method)|hx-(get|post|put|patch|delete))$/.test(a.name));
      if (hrefReel) {
        if (!rendu(el)) continue;
        const eff = construire('get', href, []); if (!eff) continue;
        out.push({ nature: 'lien', libelle: libelleControle(el), choix: [], variantes_limitees: false, variantes: [{ ...eff, choix: [], choisie: true }] });
        continue;
      }
      if (el.tagName === 'A' && !attrsEffet.length) continue;   // ancre de page (#…) ou lien mort : hors de ce contrôle (DE1 le juge)
      const pose = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || el.tagName === 'A' || attrsEffet.length;
      if (!pose) continue;
      if (!rendu(el)) continue;
      if (!attrsEffet.length) { compte.sans_effet_lisible++; continue; }
      const hx = attrsEffet.find((a) => a.name.startsWith('hx-'));
      let eff = null;
      if (hx) {
        let vals = []; try { const j = JSON.parse(el.getAttribute('hx-vals') || '{}'); vals = Object.entries(j).map(([k, v]) => [k, String(v)]); } catch (e) { vals = []; }
        eff = construire(hx.name.slice(3), hx.value, vals);
      } else if (el.hasAttribute('data-url') || el.hasAttribute('data-href') || el.hasAttribute('data-endpoint')) {
        const u = el.getAttribute('data-url') || el.getAttribute('data-href') || el.getAttribute('data-endpoint');
        const autres = [...el.attributes].filter((a) => a.name.startsWith('data-') && !/^data-(url|href|endpoint|method)$/.test(a.name) && !NON_EFFET.test(a.name)).map((a) => [a.name.slice(5), a.value]);
        eff = construire(el.getAttribute('data-method') || 'post', u, autres);
      }
      if (!eff) {
        const donnees = [...el.attributes].filter((a) => a.name.startsWith('data-') && !NON_EFFET.test(a.name)).map((a) => a.name + '=' + a.value).sort();
        eff = { cle: 'script {' + donnees.join(';') + '}', methode: 'script', adresse: '', champs: donnees };
      }
      out.push({ nature: 'bouton à script', libelle: libelleControle(el), choix: [], variantes_limitees: false, variantes: [{ ...eff, choix: [], choisie: true }] });
    }
    return out;
  };

  const lignes = [];
  retenues.forEach((u, i) => {
    const controles = controlesDe(u);
    lignes.push({ libelle: libelleUnite(u, i), nature: (u.tagName === 'TR' || u.getAttribute('role') === 'row') ? 'ligne' : 'carte', controles });
  });
  return { lignes, hors_borne: horsBorne, total_unites: feuilles.length, ...compte };
}`;

const r = spawnSync(outillage.python, [path.join(ici, 'lib', 'mesure_exploitabilite.py')], {
  input: JSON.stringify({ cibles: urls, largeur: LARGEUR, hauteur: HAUTEUR, etat: ETAT ? path.resolve(ETAT) : null, certificat_local: CERT_LOCAL, theme: null, attente: ATTENTE,
    mesure: MESURE, seuils: { maxLignes: MAX_LIGNES, maxVariantes: MAX_VARIANTES } }),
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
const normaliserLibelle = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// la forme d'un effet, valeurs d'identifiant effacées : c'est elle qui groupe les lignes d'un même constat
const formeDe = cle => cle.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '#').replace(/\d+/g, '#');
const effetDit = e => e.methode === 'script' ? `action de script ${e.champs.join(' ; ')}` : `${e.methode} ${e.adresse}${e.methode === 'GET' ? '' : (e.champs.length ? ` (${e.champs.join(', ')})` : '')}`;
const quiDit = (c, v) => {
  const avec = (v.choix || []).filter(x => x.valeur !== null).map(x => `le sélecteur « ${x.libelle || x.champ} » sur « ${x.texte} »`);
  return `« ${c.libelle || '(sans libellé)'} » (${c.nature}${avec.length ? `, ${avec.join(' et ')}` : ''})`;
};

let jugees = 0;
const groupes = new Map();
const registreComplet = [];
for (const res of sortie.resultats) {
  const ou = res.cible.startsWith('file:') ? cibles[urls.indexOf(res.cible)] : res.cible;
  if (res.erreur) {
    const indice = !CERT_LOCAL && /ERR_CERT|SSL|certificate/i.test(res.erreur)
      ? ' — certificat non reconnu : pour une instance LOCALE en TLS auto-signé, --accepter-certificat-local (hôtes de boucle locale seulement)' : '';
    NJ.push(`${ou} : non jugé, chargement en échec (${res.erreur})${indice}`);
    continue;
  }
  if (ecranRefuse(res.statut, STATUT.code)) { add('avertissement', 'EC0', motifDuRefus(res.statut, STATUT.code), ou); continue; }
  if (sansSlashFinal(res.url_finale) !== sansSlashFinal(res.cible)) {
    add('avertissement', 'EC0', `redirigé vers ${res.url_finale} : écran non jugé, la page d'arrivée n'est pas celle demandée (connexion ?) — fournir --etat-connexion ; l'état se fabrique : node <forge-design>/scripts/fabriquer-etat-connexion.mjs --url <page de connexion> --sortie <etat.json> --identifiant-env <VARIABLE> --secret-env <VARIABLE>`, ou);
    continue;
  }
  const m = res.mesures;
  MESURES.ecrans++;
  MESURES.lignes += m.lignes.length;
  MESURES.controles_non_rendus += m.non_rendus;
  MESURES.controles_sans_effet_lisible += m.sans_effet_lisible;
  MESURES.formulaires_variantes_limitees += m.variantes_limitees;
  MESURES.lignes_hors_borne += m.hors_borne;
  if (m.hors_borne) NJ.push(`${ou} : ${m.total_unites} lignes ou cartes sur l'écran, ${m.hors_borne} au-delà de la borne de ${MAX_LIGNES} non relevée(s)`);
  if (m.selects_multiples) NJ.push(`${ou} : ${m.selects_multiples} liste(s) à choix multiple lue(s) comme champ libre (valeurs non variées)`);
  for (const ligne of m.lignes) {
    MESURES.controles += ligne.controles.length;
    registreComplet.push({ cible: ou, ligne: ligne.libelle, controles: ligne.controles.map(c => {
      const v = c.variantes.find(x => x.choisie) || c.variantes[0];
      return { libelle: c.libelle, nature: c.nature, effet: effetDit(v), variantes: c.variantes.length, ...(c.choix.length ? { choix: c.choix } : {}), ...(c.variantes_limitees ? { variantes_limitees: true } : {}) };
    }) });
    if (ligne.controles.length < 2) continue;
    MESURES.lignes_a_comparer++;
    for (let i = 0; i < ligne.controles.length; i++) {
      for (let j = i + 1; j < ligne.controles.length; j++) {
        const a = ligne.controles[i], b = ligne.controles[j];
        const la = normaliserLibelle(a.libelle), lb = normaliserLibelle(b.libelle);
        if (la && la === lb) continue;   // même libellé : C15 l'admet
        const clesB = new Map(b.variantes.map(v => [v.cle, v]));
        const va = a.variantes.find(v => clesB.has(v.cle));
        if (!va) continue;
        const vb = clesB.get(va.cle);
        const ecriture = va.methode !== 'GET';
        const cleGroupe = `${ecriture ? 'EC1' : 'EC2'}|${[la, lb].sort().join('|')}|${formeDe(va.cle)}|${ou}`;
        const g = groupes.get(cleGroupe) || { regle: ecriture ? 'EC1' : 'EC2', ou, a, b, va, vb, lignes: [] };
        g.lignes.push(ligne.libelle); groupes.set(cleGroupe, g);
      }
    }
  }
  jugees++;
}

for (const e of registreComplet.slice(0, MAX_REGISTRE)) REGISTRE.push(e);
if (registreComplet.length > MAX_REGISTRE) NJ.push(`registre : ${MAX_REGISTRE} lignes rendues sur ${registreComplet.length} relevées (le JSON de findings[] porte tous les constats)`);

if (!jugees) { NJ.push('aucun écran jugé'); sortir('SKIP', 2); }
if (MESURES.controles_non_rendus) NJ.push(`${MESURES.controles_non_rendus} contrôle(s) non rendu(s) (display: none, visibility: hidden) non compté(s), hors d'un <details> replié ou d'un [popover] fermé`);
if (MESURES.controles_sans_effet_lisible) NJ.push(`${MESURES.controles_sans_effet_lisible} bouton(s) à script sans attribut déclaratif : effet non lisible, non comparé (déclarer data-action)`);
if (MESURES.formulaires_variantes_limitees) NJ.push(`${MESURES.formulaires_variantes_limitees} formulaire(s) à plus de ${MAX_VARIANTES} variantes d'effet : seule la valeur choisie a été comparée`);
if (!MESURES.lignes_a_comparer) {
  NJ.unshift(MESURES.lignes
    ? `aucune ligne ni carte à juger sur ${MESURES.ecrans} écran(s) : ${MESURES.lignes} ligne(s) ou carte(s) relevée(s), aucune ne porte deux contrôles à effet lisible — ${plageDeRegles(REGLES_JOUEES)} sans objet. Ce n'est pas un PASS : rien n'a été comparé`
    : `aucune ligne ni carte à juger sur ${MESURES.ecrans} écran(s) : ni ligne de table, ni carte reconnue (data-carte, classe card, article ou li répété) — ${plageDeRegles(REGLES_JOUEES)} sans objet. Ce n'est pas un PASS : rien n'a été comparé`);
  sortir('SKIP', 2);
}

for (const g of [...groupes.values()].sort((x, y) => (x.regle < y.regle ? -1 : x.regle > y.regle ? 1 : y.lignes.length - x.lignes.length))) {
  const n = g.lignes.length;
  const lignesDites = `${g.lignes.slice(0, 3).map(l => `« ${l} »`).join(', ')}${n > 3 ? ` et ${n - 3} autre(s)` : ''}`;
  const effet = effetDit(g.va);
  if (g.regle === 'EC1') {
    add('bloquant', 'EC1', `${n > 1 ? `${n} lignes ou cartes (${lignesDites})` : `${lignesDites}`} : ${quiDit(g.a, g.va)} et ${quiDit(g.b, g.vb)} mènent au MÊME EFFET sur le même objet — ${effet}. `
      + 'Deux contrôles pour un seul effet : l\'un des deux est de trop (le contrôle déjà présent fait ce travail ; ajouter un second le double, et les deux se lisent comme deux choses différentes). Retirer l\'un, ou le faire mener ailleurs', g.ou,
      { lignes: g.lignes.slice(0, 10), nb_lignes: n, effet });
  } else {
    add('avertissement', 'EC2', `${n > 1 ? `${n} lignes ou cartes (${lignesDites})` : `${lignesDites}`} : ${quiDit(g.a, g.va)} et ${quiDit(g.b, g.vb)} mènent à la MÊME destination — ${effet}. `
      + 'Redondant : un seul des deux suffit (avertissement, une navigation en double est rarement fausse)', g.ou,
      { lignes: g.lignes.slice(0, 10), nb_lignes: n, effet });
  }
}
NJ.push(`mesuré : ${MESURES.controles} contrôle(s) sur ${MESURES.lignes} ligne(s) ou carte(s), dont ${MESURES.lignes_a_comparer} à deux contrôles ou plus comparée(s), sur ${MESURES.ecrans} écran(s)`);
NJ.push(direInterpreteur(outillage));   // TF-2461 : l'interpréteur qui a joué, dit à chaque rendu
if (ETAT) NJ.push(`état de connexion chargé : ${ETAT} — l'oracle ne vérifie pas qu'il est encore valide au-delà du constat EC0 de redirection`);
if (CERT_LOCAL) {
  const bloques = [...new Set(sortie.resultats.flatMap(x => x.bloques || []))];
  NJ.push('certificat auto-signé accepté pour les hôtes de boucle locale seulement (--accepter-certificat-local)'
    + (bloques.length ? ` ; requête(s) https vers un hôte non local BLOQUÉE(S) : ${bloques.join(', ')}` : ''));
}

F.sort((a, b) => ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[a.sev] - ({ bloquant: 0, majeur: 1, avertissement: 2, info: 3 })[b.sev]);
const durs = F.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
if (!jsonOnly) process.stderr.write(durs.length
  ? `FAIL — ${durs.length} constat(s) dur(s) : deux contrôles d'une même ligne mènent au même effet\n`
  : `PASS — ${MESURES.lignes_a_comparer} ligne(s) ou carte(s) comparée(s), ${plageDeRegles(REGLES_JOUEES)} sans écart dur\n`);
sortir(durs.length ? 'FAIL' : 'PASS', durs.length ? 1 : 0);
