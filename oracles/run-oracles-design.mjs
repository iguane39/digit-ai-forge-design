#!/usr/bin/env node
// run-oracles-design — point d'entrée unique des oracles de la forge design.
//
// Un seul chemin à connaître pour les skills, au lieu de cinq. Détecte quels
// oracles s'appliquent à la cible, les lance, agrège les verdicts, et déclare
// explicitement ceux qui sont SANS OBJET ou indisponibles — jamais PASS par défaut.
//
// Résolution de la racine de forge, dans l'ordre :
//   1. --racine <chemin>
//   2. $FORGE_DESIGN_ROOT
//   3. FORGE_DESIGN_ROOT dans le .env voisin (celui de la forge, dossier parent de ce script ; jamais le .env du
//      dossier courant : le verdict ne dépend pas du dossier de lancement, TF-2431)
//   4. le dossier parent de ce script
// Aucune racine résolue ⇒ exit 2 et verdict SKIP. Un contrôle qui ne trouve pas
// ses oracles ne se tait pas : il le dit.
//
// Contrat : JSON sur stdout, exit 0 = PASS, 1 = FAIL, 2 = indéterminé.
// Usage :
//   node run-oracles-design.mjs <fichier.html> [--mobile] [--tokens t.css] [--json-only] [--rendu] [--largeur-unique <px>] [--rejuger]   (TF-3000 : --rejuger force le rejugement complet)
//   node run-oracles-design.mjs <deck.pptx|livret.pdf> [--seuil-mm 10] [--pages-libres 1,4]   (TF-2386 : oracle-document-imprime seul)
//   node run-oracles-design.mjs <page.html|url> --fidele-a <maquette.html[#ecran]> [--admettre-ecart "<genre>=<motif>"] [--largeurs-fidelite 1440,390]   (TF-2890)
//   node run-oracles-design.mjs --corpus <dossier-corpus>
//   node run-oracles-design.mjs --dtcg <source.tokens.json> <tokens.css>
//   node run-oracles-design.mjs --barre-externe <BARRE-EXTERNE.md> [--minimum N]   (TF-2466 : l'étape 0 de systeme-de-marque, oracle-barre-externe)
//   node run-oracles-design.mjs --liste-demande <REVUE.md>                          (TF-2466 : la revue de critique-le-design, oracle-liste-demande)
//
// TF-2466 — oracle-textes-application (T4-1…T4-4) entre dans la passe d'une page d'APPLICATION (C14 de ameliore-le-design, avant C15 ;
// D7 de critique-le-design) : classée comme pour X7 (déclaration, marqueur de structure, --type-page). Une page éditoriale ou non classée,
// ou une page d'application dont aucune chaîne n'est extraite, est dite SANS OBJET à voix haute ; elle ne tombe pas en SKIP.
//
// --rendu : détecte render_page.py (digit-ai-page-html) et oracle-a11y.py
// (quality-oracles) aux chemins canoniques sous ~/.claude/skills/. Si les deux
// scripts, un interpréteur Python et le module playwright sont disponibles,
// les exécute sur une copie temporaire du HTML fourni (thème clair) ET sur
// une copie temporaire avec data-theme="dark" injecté (thème sombre), puis
// lance oracle-a11y.py sur l'original — jamais d'écriture à côté du fichier
// cible. Sans --rendu, comportement strictement inchangé. Outillage manquant
// ⇒ SKIP motivé dans les résultats, jamais une erreur.
//
// --etats-visibilite [--visibilite-selecteur <css>] (TF-2678) : une page dont des éléments (clips, blocs, cartes) ne s'affichent qu'à
// une date ou sous une condition de données se rend dans ses DEUX états extrêmes, aucun élément piloté visible puis tous visibles,
// chacun en thème clair et sombre : deux jeux de rendus, jamais le seul état forcé « tout visible » ni le seul état servi. Les éléments
// pilotés sont ceux du sélecteur (défaut [data-visibilite-pilotee]) ; la page les masque par `hidden` ou par un style en ligne. Sans
// l'option, une page qui porte le marqueur le dit au non_juge : seul son état servi a été rendu. Sans --rendu, l'option ne joue rien.
//
// --fluidite (D-108 (b)) : force oracle-fluidite (durée d'image de bout en bout d'une page animée) sur une
// page dont le canevas WebGL n'est pas lisible dans le fichier (moteur 3D embarqué, bundle externe). Sans
// l'option, il part tout seul quand le document porte un canevas WebGL ET une boucle d'animation.
//
// --instance <url|page.html> [--instance …] [--etat-connexion etat.json] (TF-1687) : enrôle
// oracle-exploitabilite (règles au README de la forge) sur l'instance ALIMENTÉE fournie — une URL servie, ou la page
// rendue au volume réel —, jamais sur le fichier de conception. Opt-in : sans --instance, l'oracle
// est déclaré SANS OBJET à voix haute et ne pèse pas sur le verdict d'un projet sans instance.
// TF-2172 : la même option enrôle oracle-erreurs-formulaire (EF0–EF5), qui saisit une valeur fausse par champ de l'instance,
// tente l'envoi (les écritures sont interceptées) et mesure où le refus se dit ; SANS OBJET dit si l'instance n'a aucun champ éprouvable.
// --etat-connexion passe l'état Playwright (storageState) d'une application derrière une connexion.
// --accepter-certificat-local (TF-2122) : l'instance est servie en https avec un certificat auto-signé ; transmis à
// oracle-exploitabilite, oracle-faits-commerciaux et oracle-valeur-affichee (qui lisent l'instance), et n'est accepté que pour un hôte de
// boucle locale (localhost, 127.0.0.1, ::1) ; tout autre hôte avec l'option est refusé (SKIP).
//
// --statut-attendu <code> (TF-2432) : l'instance est un ÉCRAN D'ÉTAT voulu (« Page introuvable » servie en 404, par exemple). Servie avec CE code,
// elle est jugée comme un écran par les quatre juges qui lisent l'instance (exploitabilité, erreurs de formulaire, faits commerciaux, valeur
// affichée) ; servie avec un autre code, y compris 200, elle reste refusée (X0, EF0, SKIP exit 2). Sans l'option, toute réponse en 400 ou plus est
// refusée comme avant. Une valeur qui n'est pas un code HTTP de trois chiffres est refusée (SKIP exit 2) ; sans --instance, l'option est dite sans effet.
// Une seule valeur par appel : des écrans de codes différents se jouent en appels séparés.
//
// TF-2121 — une page d'APPLICATION sans --instance ne rend plus « SANS OBJET » : elle rend FAIL (X7, oracle-exploitabilite),
// car un contrôle jamais joué ne se lit pas « vert » (lot Produit-86 : dix pages PASS, deux défauts à l'instance). La
// nature de la page vient de l'appel (--type-page application|editoriale), de la page (<meta name="forge-type-page">
// ou data-type-page) ou de sa structure (data-panneau-tache, data-branche, data-exigence) — lib/type-page.mjs. Une MAQUETTE
// n'a pas d'instance par nature : --maquette l'exempte, à voix haute (SANS OBJET dit au non_juge, jamais un PASS).
//
// --origine <url> (TF-2309) : la cible est une PAGE CAPTURÉE d'une instance servie, dont les feuilles de style et les
// scripts sont restés des ressources externes (`/assets/app.css`). Avant la première passe, chaque ressource liée qui ne se
// retrouve pas à côté du fichier est lue à cette origine et INTÉGRÉE à la page (lib/rendre-autonome.mjs) : sans cela les
// oracles statiques jugent une page sans CSS ni script, et render_page.py une copie aux liens cassés. L'origine doit être de
// la boucle locale (localhost, 127.0.0.1, ::1) : aucun accès réseau vers un tiers, une ressource d'un autre hôte reste liée
// et est dite au non_juge. Sans --origine, une page dont toutes les ressources se résolvent sur le disque est jugée telle
// quelle, comme avant ; ce qui ne se résout pas est listé au non_juge avec le remède.
//
// TF-2888 (lot Produit-82 du 26/11/2026) — une page enregistrée dont les feuilles sont en `/actifs/…` (chemins relatifs à la
// racine du site) rendait une cascade de FAIL sans cause (oracle-tokens T0, oracle-bascule B-T2 à B-T4, oracle-surcouche SC1 et
// SC2, render_page V1), alors qu'aucune feuille n'avait été lue. Deux gestes. 1) Quand une --instance est une URL de la boucle
// locale et qu'aucune --origine n'est donnée, ses chemins relatifs se résolvent contre l'origine de l'instance (même borne :
// jamais d'hôte tiers). 2) Sans origine, une feuille ou un script lié et introuvable (hors hôte tiers, qui n'a jamais été lu)
// remplace la cascade par UN constat nommé « ressources non intégrées : <liste> » (oracle `ressources-non-integrees`, SKIP, exit 2,
// INDÉTERMINÉ) : les juges qui lisent la ressource absente (FEUILLES / SCRIPTS ci-dessous) ne sont pas joués et sont listés au
// non_juge, render_page.py de même sous --rendu (oracle-a11y, structurel, reste joué). Ce que les autres juges trouvent reste dit.
//
// TF-2956 — oracle-contraste-series (CS1, CS2) : la couleur d'une série d'un graphique contre son fond, 3:1 (WCAG 1.4.11), thèmes clair et
// sombre. Il se joue sur la page rendue par --rendu et sur chaque --instance ; sans l'un ni l'autre, il est dit SANS OBJET à voix haute, comme
// une page sans série déclarée ni reconnue (data-serie, jeton --series-*, <svg> de graphique). `--oracle contraste-series` le joue seul.
//
// TF-3017 — oracle-effets-controles (EC1, EC2) : pour chaque ligne de table ou carte de la page rendue ou de l'instance servie, l'effet de chaque
// contrôle (méthode, adresse, champs cachés, valeur choisie d'un sélecteur ; adresse d'un lien ; attribut déclaratif d'un bouton à script) ; deux
// contrôles d'une même ligne qui mènent au même effet sur le même objet sont signalés (EC1 écriture, bloquant ; EC2 navigation, avertissement).
// Il se joue sur la page rendue par --rendu et sur chaque --instance ; sans l'un ni l'autre, ou sans ligne ni carte à deux contrôles, il est dit
// SANS OBJET à voix haute. `--oracle effets-controles` le joue seul.
//
// TF-3043 — oracle-navigation-servie (NS1–NS5) : la LISTE des entrées d'une navigation servie (nav, [role="navigation"], aside de navigation) est lue sur
// la page rendue ou l'instance servie. NS1 : une entrée qui n'est pas un lien vers une page (texte, badge, <a> sans href, à href vide ou « # ») est un
// échec ; NS2 : une action (bouton) dans la navigation est un avertissement. Avec --fidele-a <maquette.html[#ecran]>, la liste des libellés d'entrées servis
// est comparée à celle de la maquette : NS3, une entrée servie absente de la maquette, est un échec ; NS4, une entrée de la maquette absente du servi, un
// avertissement. `--admettre-entree "<libellé>=<motif>"` (répétable) déclare un écart voulu. Il se joue sur la page rendue par --rendu, sur chaque --instance
// servie, sur la page d'une comparaison à la maquette (--fidele-a), ou seul (--oracle navigation-servie) ; sinon, ou sans navigation reconnue, il est dit
// SANS OBJET à voix haute. Le fait : un badge d'état « Mise en service 0/3 » a vécu 7 jours comme entrée du volet de navigation d'une page reprise d'une
// maquette qui le plaçait dans l'inspecteur ; render_page, oracle-exploitabilite et la comparaison des 6 écrans à la maquette étaient au vert.
//
// TF-3152 — oracle-entete-balayage (EB1–EB3) : les en-têtes et barres de navigation (header de page, [role="banner"], nav, classes topbar, navbar, toolbar…) sont
// mesurés à TOUTES les largeurs de 1024 à 1600 px, par pas de 16 px (`--pas-balayage <8 à 16>`), dans un seul navigateur, la fenêtre redimensionnée. EB1 : un
// débordement horizontal à une largeur du balayage est un échec ; EB2 : un en-tête dont la hauteur atteint le double (avertissement) ou le triple (échec) de celle qu'il a à
// 1920 px ; EB3 : un logo sous les trois quarts (avertissement) ou la moitié (échec) de sa largeur à 1920 px. Il se joue sur la page rendue par --rendu, sur chaque
// --instance servie, ou seul (--oracle entete-balayage) ; sinon, ou sans en-tête reconnu, il est dit SANS OBJET à voix haute. Le fait : un en-tête débordait de 1208 à
// 1320 px sur 9 rôles, et la critique, à sa grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390), le jugeait PASS.
//
// TF-3000 — des contrôles d'écran INCRÉMENTAUX. Une page dont l'EMPREINTE n'a pas bougé depuis son dernier verdict ne se rejuge pas : son PASS
// est repris, et le rapport dit « verdict repris du <date> (empreinte inchangée) ». L'empreinte réunit le contenu de la page, les feuilles et
// scripts locaux qu'elle charge (et la page servie de chaque --instance avec ses ressources de même origine), les fichiers que les options
// désignent, la version des oracles (le CONTENU de oracles/, corpus/, skills/ et scripts/, pas le seul commit : un arbre modifié change l'empreinte) et les
// options de la commande (lib/verdict-repris.mjs). Seul un PASS se reprend : un FAIL ou un SKIP efface la reprise et ne se reprend jamais.
// `--rejuger` force le rejugement complet. Le cache est un dossier du poste (FORGE_DESIGN_CACHE : un dossier, ou `off` ; par défaut
// forge-design-verdicts sous le dossier temporaire), jamais le dépôt du produit. Le mode --site passe --rejuger aux pages et reprend page par page.
//
// TF-2818 — chaque verdict porte `version_oracles` : le sha (10 caractères) du commit du dépôt de la forge qui l'a rendu, `modifie` (le dossier
// oracles/ diffère de ce commit), la date du commit. Hors dépôt git (copie installée) le sha est null et la source le dit. `--comparer-a <verdict.json>`
// joint `comparaison` au verdict : les juges dont le verdict a bougé depuis le précédent (PASS → SANS OBJET compris), et si les oracles ont changé entre
// les deux, les commits d'oracles qui les séparent. Sans cela, deux verdicts sur la même page ne se comparaient pas (14/11/2026, oracle-saisie).
//
// TF-2957 — chaque enfant du lanceur (oracles, render_page.py, oracle-a11y.py) est BORNÉ (lib/lancer-borne.mjs) : 240 s sans verdict complet
// (FORGE_DESIGN_DELAI_S) rendent SKIP motivé, et un enfant dont le verdict est écrit en entier mais qui ne rend pas la main sous 10 s
// (FORGE_DESIGN_GRACE_S) est arrêté AVEC ses navigateurs, son verdict lu tel qu'écrit et l'arrêt dit au non_juge. Jamais un PASS par défaut.
//
// TF-3064, TF-3068 — la tenue sous charge. Un enfant qui démarre un navigateur (render_page.py, oracle-a11y.py, les juges de l'instance) attend sa
// place dans une FILE (lib/file-lanceurs.mjs : 2 places, FORGE_DESIGN_LANCEURS ; 0 = sans file) AVANT de démarrer, hors de son délai : plusieurs
// lanceurs simultanés se sérialisent au lieu de se couper. Un PLANTAGE (l'enfant s'arrête sans verdict complet) se distingue d'un DÉPASSEMENT DE
// DÉLAI : il se rejoue (FORGE_DESIGN_REJEUX, 1 par défaut) avant tout SKIP, et render_page.py qui plante encore sur la copie de rendu est rejoué sur la
// page servie (l'instance, sinon le fichier d'origine) ; le non_juge dit ce qui s'est passé. `--largeur-unique <px>` rend la page à UNE largeur au lieu
// de la grille entière, pour un écran dont la structure n'a pas changé : le verdict porte `grille_rendu.reduite` et le non_juge nomme les largeurs
// non rendues.
//
// TF-3070 — `--etat-connexion` atteint tous les oracles de la version servie : les juges du navigateur par l'état Playwright, faits-commerciaux et
// valeur-affichee par les cookies de l'état (lib/lire-page-servie.mjs) ; composition, charte et maquette, lues par adresse sans cet état, se déclarent
// HORS SESSION au non_juge.
//
// --valeurs-derivees <valeurs-derivees.json> (TF-2043) : enrôle oracle-valeur-affichee (VA1–VA4), qui compare
// chaque valeur dérivée affichée (version, environnement, date) à la commande qui la donne. Opt-in par la
// DÉCLARATION du produit : le fichier passé, sinon `valeurs-derivees.json` voisin de la page (dossier puis
// parents). La page jugée est chaque --instance fournie, sinon la cible. Sans déclaration, l'oracle est dit
// SANS OBJET à voix haute — il rendrait SKIP, et un SKIP sur tout projet qui n'a rien déclaré ferait tomber
// l'agrégat en INDÉTERMINÉ ; c'est donc ce rapport, jamais un PASS, qui dit que rien n'a été comparé.
//
// oracle-faits-commerciaux (FC1–FC7, TF-2050) tourne SANS déclaration du produit, sur toute page : il
// repère les formes d'un fait commercial (données d'avis, note, prix barré, rareté, volume de clients,
// allégation de santé) et les rend en AVERTISSEMENTS « à faire confirmer » — jamais un échec, le verdict
// reste celui des autres juges. Ces avertissements sont REPRIS dans le rapport : le compte sur stderr, leurs
// lignes (ligne, sélecteur, texte exact), `a_confirmer` par juge et `a_faire_confirmer` au niveau de l'agrégat. Chaque --instance
// fournie est lue aussi : c'est la page servie qui porte les vrais avis.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detecterOutillageRendu, direInterpreteur, injecterThemeSombre, neutraliserVisite, forcerVisibilite, SELECTEUR_VISIBILITE } from './lib/rendu.mjs';
import { lireGrille } from './lib/grille.mjs';
import { blocsDuSocle, neutraliser } from './lib/socle.mjs';
import { estCibleMobile, MOTIF_SANS_OBJET } from './lib/cible-mobile.mjs';
import { pageAUneSurcouche, pageAUnThemeSombre } from './lib/surcouche.mjs';
import { trouverDeclaration, NOM_DECLARATION } from './lib/declaration-valeurs.mjs';
import { typerPage } from './lib/type-page.mjs';
import { rendreAutonome } from './lib/rendre-autonome.mjs';
import { estHoteLocal } from './lib/lire-page-servie.mjs';
import { lireStatutAttendu } from './lib/statut-attendu.mjs';
import { capturesManquantes } from './lib/captures.mjs';
import { elementsRepliables } from './lib/etats-ouverts.mjs';
import { releverSite, departAcceptable } from './lib/site-servi.mjs';
import { lancerBorne, direArret, delaiBorne, graceBorne } from './lib/lancer-borne.mjs';
import { parse as parseHtml } from './lib/html.mjs';
import { feuillesLiees } from './lib/feuilles-liees.mjs';
import { versionDesOracles, comparerVerdicts } from './lib/version-oracles.mjs';
import { prendrePlace, direFile, ORACLES_NAVIGATEUR } from './lib/file-lanceurs.mjs';
import { dossierDuCache, empreinteDuJugement, identiteDePage, lireEntree, ecrireEntree, sortieReprise, composantsChanges } from './lib/verdict-repris.mjs';

const args = process.argv.slice(2);
// TF-2901 : les options à valeur du mode --site et de la comparaison à la composition ; leur valeur n'est pas la cible.
// TF-2910 : et celles de la comparaison à la charte de l'application.
// TF-2890 : et celles de la fidélité à la maquette dont la page se réclame.
const OPTIONS_SITE_ET_COMPOSITION = ['--site', '--pages-max', '--composition', '--classes-libres', '--charte', '--dispense-charte', '--dispenser-charte', '--fidele-a', '--admettre-ecart', '--largeurs-fidelite', '--admettre-entree'];
const jsonOnly = args.includes('--json-only');
const rendu = args.includes('--rendu');
const etatsVisibilite = args.includes('--etats-visibilite');
// Grille de rendu — LUE au corpus, jamais écrite ici (TF-1066, loi n° 4 du noyau :
// une donnée volatile est une donnée, pas du code). Source, date et raison de chaque
// largeur : corpus\grille-viewports.json, entrée GL45 de corpus\guidelines.csv.
const GRILLE = lireGrille();
const opt = n => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
// TF-3064 — `--largeur-unique <px>` : un écran dont la structure n'a pas changé depuis son dernier rendu complet se rend à UNE largeur au lieu de la
// grille entière (5 largeurs × 2 thèmes, la première cause de durée sous charge). Option déclarée, jamais un défaut : le verdict dit la grille
// réduite (`grille_rendu.reduite`), les largeurs non rendues, et le non_juge l'écrit. Une valeur qui n'est pas un entier de 200 à 4000 est refusée.
const LARGEUR_UNIQUE_BRUTE = opt('--largeur-unique');
const LARGEUR_UNIQUE = LARGEUR_UNIQUE_BRUTE !== null && /^\d{3,4}$/.test(LARGEUR_UNIQUE_BRUTE) && Number(LARGEUR_UNIQUE_BRUTE) >= 200 && Number(LARGEUR_UNIQUE_BRUTE) <= 4000
  ? Number(LARGEUR_UNIQUE_BRUTE) : null;
const LARGEURS_RENDU = LARGEUR_UNIQUE === null ? GRILLE.rendus : String(LARGEUR_UNIQUE);
const LARGEURS_NON_RENDUES = LARGEUR_UNIQUE === null ? [] : String(GRILLE.rendus).split(',').map(Number).filter(w => w !== LARGEUR_UNIQUE);
const LARGEUR_CONCEPTION = GRILLE.largeurConception;
const cible = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--racine'
  && args[args.indexOf(a) - 1] !== '--tokens' && args[args.indexOf(a) - 1] !== '--corpus'
  && args[args.indexOf(a) - 1] !== '--oracle' && args[args.indexOf(a) - 1] !== '--instance'
  && args[args.indexOf(a) - 1] !== '--etat-connexion' && args[args.indexOf(a) - 1] !== '--valeurs-derivees'
  && args[args.indexOf(a) - 1] !== '--type-page' && args[args.indexOf(a) - 1] !== '--origine'
  && args[args.indexOf(a) - 1] !== '--seuil-mm' && args[args.indexOf(a) - 1] !== '--pages-libres' && args[args.indexOf(a) - 1] !== '--statut-attendu'
  && args[args.indexOf(a) - 1] !== '--minimum' && args[args.indexOf(a) - 1] !== '--visibilite-selecteur' && args[args.indexOf(a) - 1] !== '--comparer-a'
  && args[args.indexOf(a) - 1] !== '--largeur-unique' && args[args.indexOf(a) - 1] !== '--pas-balayage'
  && !OPTIONS_SITE_ET_COMPOSITION.includes(args[args.indexOf(a) - 1]));
// TF-1687 — les instances alimentées, une par --instance (URL ou page rendue au volume réel).
const instances = args.filter((a, i) => args[i - 1] === '--instance');
const etatConnexion = opt('--etat-connexion');
// TF-2122 — certificat auto-signé accepté pour une instance locale (boucle locale seulement, dit à l'oracle).
const certificatLocal = args.includes('--accepter-certificat-local');
// TF-2432 — un écran d'état voulu (404, 410…) : servi avec le code ANNONCÉ, il est jugé comme un écran par les juges de l'instance ; tout autre code reste refusé.
const statutAttendu = lireStatutAttendu(args);
const optStatut = statutAttendu.code === null ? [] : ['--statut-attendu', String(statutAttendu.code)];
// TF-2121 — une page d'application sans instance servie n'est pas « sans objet » ; --maquette l'exempte à voix haute.
const maquette = args.includes('--maquette');

// ── TF-1241 (22/09/2026) · UN SEUL JUGE, AVEC LA PASSE DU SOCLE, À LA FORME DU LANCEUR GÉNÉRAL ──
// Le lanceur général de quality-oracles (`run-oracles.mjs`) indexait oracle-slop et oracle-tokens
// par leur commande DIRECTE : il les jouait un par un, SANS la passe d'imputation au socle que ce
// point d'entrée porte depuis TF-0830. Mesuré le 19/09 sur une même page, le même jour : ce point
// d'entrée rendait PASS (22 constats au compte du socle, 0 à la page), le lanceur général rendait
// NON CONFORME sur 26 constats — tous portés par un composant que l'auteur n'a pas le droit de
// modifier. Et c'est le lanceur général qui écrit le journal de la page. La passe n'est pas
// dupliquée chez lui : elle vit ici, et deux options la rendent empruntable.
//   --oracle <nom>     ne joue QUE ce juge (« slop », « tokens »…), sur la page puis sur la copie
//                      sans socle — la liste des juges reste décidée une fois, sur le document.
//   --contrat-runner   rend la forme d'ENTRÉE du lanceur, `{oracle, domaine, artefact, verdict,
//                      findings[], non_juge[]}`, exit 0/1/2 — celle d'un oracle direct, imputation
//                      faite, les constats du socle restant RENDUS dans `socle_exempte`.
const seul = opt('--oracle');
const contratRunner = args.includes('--contrat-runner');

function racineDeForge() {
  const ici = path.dirname(fileURLToPath(import.meta.url));
  if (opt('--racine')) return opt('--racine');
  if (process.env.FORGE_DESIGN_ROOT) return process.env.FORGE_DESIGN_ROOT;
  // TF-2431 : seul le `.env` de la forge elle-même (dossier parent du script, lieu fixe de l'installation) est lu. Celui du
  // dossier COURANT ne l'est plus : le même fichier et la même commande rendaient SKIP ou PASS selon le dossier de lancement.
  const candidat = path.join(ici, '..', '.env');
  if (fs.existsSync(candidat)) {
    const m = /^FORGE_DESIGN_ROOT\s*=\s*(.+)$/m.exec(fs.readFileSync(candidat, 'utf8'));
    if (m && m[1].trim()) return m[1].trim();
  }
  return path.join(ici, '..');
}

const RACINE = racineDeForge();
const ORACLES = path.join(RACINE, 'oracles');

// `socle_exempte` n'est rempli qu'en mode livrable (TF-0830) : les blocs du socle
// reconnus, ceux qui n'ont pas pu l'être avec leur raison, et — nommés un par un — les
// constats mis au compte du socle. Rien n'est effacé : ce qui sort du verdict reste lisible.
let socleExempte = null;
// TF-2309 : ce que l'intégration des ressources d'une page capturée a fait, dit au rapport quand elle a eu lieu.
let autonomieDite = null;
// TF-2901 : le relevé d'un site servi (mode --site), dit au rapport quand il a eu lieu.
let siteDit = null;
// TF-3000 : le jeu du cache de verdicts de CETTE page (dossier, identité, empreinte) et ce qu'il a dit (rejugée parce que…, cache écarté).
let cacheJeu = null;
let cacheDit = null;
const jourHeure = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('sv-SE').slice(0, 16); };

function sortir(verdict, resultats, nonJuge, code) {
  const version = versionDesOracles(RACINE);
  if (cacheDit) nonJuge = [...nonJuge, ...cacheDit.non_juge];
  // TF-1241 — la forme d'ENTRÉE du lanceur général, pour un seul juge. Le verdict et le code sont
  // ceux du juge APRÈS imputation au socle ; les constats mis au compte du socle ne sont pas
  // effacés, ils partent dans `socle_exempte`, et le non_juge dit pourquoi.
  if (contratRunner && seul) {
    const r = resultats[0] || { oracle: `oracle-${seul}`, verdict, findings: [], non_juge: [] };
    const v = r.verdict || verdict;
    process.stdout.write(JSON.stringify({
      oracle: r.oracle || `oracle-${seul}`, domaine: r.domaine || null,
      artefact: cible || null, verdict: v, findings: r.findings || [], non_juge: nonJuge,
      version_oracles: version,
      ...(socleExempte ? { socle_exempte: socleExempte } : {}),
      emprunte: 'run-oracles-design --oracle (passe d\'imputation au socle, TF-0830 / TF-1241)',
    }));
    process.exit(v === 'FAIL' ? 1 : v === 'PASS' ? 0 : 2);
  }
  const sortie = {
    orchestrateur: 'run-oracles-design', racine: RACINE, artefact: cible || opt('--corpus') || opt('--site') || null,
    // TF-2818 : la version des oracles qui ont rendu ce verdict, pour que deux verdicts sur la même page se comparent.
    version_oracles: version,
    // La grille est DITE, pas seulement passée à render_page.py : un lecteur du JSON
    // doit pouvoir constater à quelles largeurs le verdict a été rendu (TF-1066).
    grille_rendu: {
      largeur_conception: LARGEUR_CONCEPTION, largeurs: LARGEURS_RENDU.split(',').map(Number),
      source: 'corpus/grille-viewports.json', date: GRILLE.date,
      // TF-3064 : la grille réduite à une largeur (--largeur-unique) se dit, avec les largeurs que ce verdict n'a PAS rendues.
      ...(LARGEUR_UNIQUE === null ? {} : { reduite: true, non_rendues: LARGEURS_NON_RENDUES }),
    },
    verdict, oracles: resultats, non_juge: nonJuge,
    ...(autonomieDite ? { page_rendue_autonome: autonomieDite } : {}),
    ...(siteDit ? { site: siteDit } : {}),
    // TF-2050 : le total des faits commerciaux « à faire confirmer », pour que l'agrégat le porte lui-même.
    a_faire_confirmer: resultats.reduce((n, r) => n + (r.a_confirmer || 0), 0),
    ...(socleExempte ? { socle_exempte: socleExempte } : {}),
    ...(cacheJeu ? { empreinte_jugement: { sha: cacheJeu.empreinte, composants: cacheJeu.composants } } : {}),
  };
  // TF-3000 : le dernier verdict de la page s'écrit AVANT la comparaison et l'affichage ; un PASS se reprendra, tout autre verdict efface la reprise.
  if (cacheJeu) ecrireEntree(cacheJeu.dossier, cacheJeu.identite, { verdict, empreinte: cacheJeu.empreinte, composants: cacheJeu.composants, sortie, cible });
  // TF-2818 : --comparer-a <verdict.json> joint la comparaison au verdict précédent (oracles changés, juges dont le verdict a bougé).
  const precedent = opt('--comparer-a');
  if (precedent) {
    let lu = null; let erreur = null;
    // trim() retire aussi une marque d'ordre des octets en tête (U+FEFF), qu'une redirection PowerShell écrit.
    try { lu = JSON.parse(fs.readFileSync(precedent, 'utf8').trim()); } catch (e) { erreur = String((e && e.message) || e).split('\n')[0]; }
    sortie.comparaison = lu ? comparerVerdicts(lu, sortie, RACINE) : { comparable: false, lecture: `--comparer-a ${precedent} : verdict précédent illisible (${erreur})` };
    if (!jsonOnly) {
      const bouges = (sortie.comparaison.changements || []).map(c => `    ${c.oracle} : ${c.avant} → ${c.apres}\n`).join('');
      process.stderr.write(`  comparaison au verdict précédent : ${sortie.comparaison.lecture}\n${bouges}`);
    }
  }
  if (!jsonOnly) process.stderr.write(`  oracles ${version.sha ? `${version.sha}${version.modifie ? ' (modifiés, non commités)' : ''}` : 'version non lisible'}\n`);
  process.stdout.write(JSON.stringify(sortie, null, jsonOnly ? 0 : 2));
  process.exit(code);
}

if (!fs.existsSync(ORACLES)) {
  sortir('SKIP', [], [`racine de forge non résolue : ${ORACLES} introuvable. Poser FORGE_DESIGN_ROOT dans .env ou passer --racine`], 2);
}

// ── TF-3064, TF-3068 · la tenue du lanceur sous charge ──────────────────────────────────────────────────────────────────
// Le 05/12/2026, pendant que 3 autres lots tournaient : 6,5 à 10 minutes par écran, render_page en SKIP au-delà de 2 lanceurs simultanés, et un
// état d'écran non jugé parce que render_page avait PLANTÉ sur la copie de rendu alors que la page servie rendait PASS. Trois gestes.
//   1. Un enfant qui démarre un navigateur passe par la FILE (lib/file-lanceurs.mjs) : il attend une place AVANT de démarrer, hors de son délai, au
//      lieu de ramer contre les autres et d'être coupé. Places : FORGE_DESIGN_LANCEURS (2 par défaut, 0 = pas de file).
//   2. Un PLANTAGE (l'enfant s'arrête sans verdict complet, sans dépassement de délai) n'est pas un dépassement de délai : il se REJOUE
//      (FORGE_DESIGN_REJEUX, 1 par défaut) avant tout SKIP, et le SKIP dit lequel des deux est arrivé. Un dépassement de délai ne se rejoue pas : il a
//      déjà coûté un délai entier.
//   3. render_page.py qui plante encore sur la copie de rendu est rejoué sur la PAGE SERVIE (l'instance, sinon le fichier d'origine) avant le SKIP ;
//      le verdict ainsi obtenu est celui de la page servie, et le non_juge le dit.
const REJEUX = (() => { const t = String(process.env.FORGE_DESIGN_REJEUX ?? '').trim(); const n = Number(t); return t !== '' && Number.isInteger(n) && n >= 0 ? n : 1; })();
const jsonComplet = texte => { const t = String(texte || '').trim(); if (!t || !/[}\]]$/.test(t)) return false; try { JSON.parse(t); return true; } catch { return false; } };
/** Un enfant qui s'est arrêté sans verdict complet et sans dépassement de délai : un plantage, pas un délai. */
const plante = r => !r.error && r.arret !== 'delai' && !jsonComplet(r.stdout);
const resumeErreur = r => String(r.stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]?.slice(0, 200) || 'aucune erreur écrite';

/**
 * Lance un enfant borné, éventuellement par la file des navigateurs, et le rejoue s'il plante.
 * @returns le résultat de `lancerBorne` du dernier essai, plus `file` (la prise de place), `essais` et `plantages`.
 */
function lancerSousCharge(commande, argv, { navigateur = true } = {}) {
  // l'âge au-delà duquel une place est reprise couvre le pire cas de CETTE prise : tous les essais, chacun jusqu'à son délai et sa grâce
  const prise = navigateur ? prendrePlace({ ageMaxS: Math.max(900, (delaiBorne() + graceBorne() + 30) * (REJEUX + 1) + 60) }) : null;
  try {
    let r = lancerBorne(commande, argv);
    let essais = 1, plantages = plante(r) ? 1 : 0;
    while (plante(r) && essais <= REJEUX) { r = lancerBorne(commande, argv); essais++; if (plante(r)) plantages++; }
    return { ...r, file: prise, essais, plantages };
  } finally { if (prise) prise.relacher(); }
}
/** Les lignes du non_juge qui disent ce que la file et le rejeu ont fait pour un enfant : rien à dire, rien d'écrit. */
function direCharge(r, nom) {
  const lignes = [];
  const f = r.file ? direFile(r.file) : null;
  if (f) lignes.push(`${nom} : ${f}`);
  if (r.plantages && !plante(r)) lignes.push(`${nom} : a planté ${r.plantages} fois sur ${r.essais} essai(s), puis rendu son verdict au rejeu (poste chargé ?) — le verdict est celui du dernier essai (TF-3068)`);
  return lignes;
}

function lancer(oracle, argv) {
  const script = path.join(ORACLES, oracle);
  if (!fs.existsSync(script)) {
    return { oracle, verdict: 'SKIP', raison: `${oracle} absent de ${ORACLES}`, findings: [], non_juge: [] };
  }
  // TF-2957 : chaque oracle est BORNÉ (lib/lancer-borne.mjs). Sans verdict complet dans le délai, il rend SKIP avec son motif ; avec un
  // verdict complet mais un processus qui ne rend pas la main, le verdict est lu tel qu'il est écrit et l'arrêt est dit au non_juge.
  // TF-3064, TF-3068 : un oracle qui démarre un navigateur attend sa place dans la file, et un plantage se rejoue avant le SKIP.
  const r = lancerSousCharge(process.execPath, [script, ...argv, '--json-only'], { navigateur: ORACLES_NAVIGATEUR.has(oracle) });
  if (r.error) return { oracle, verdict: 'SKIP', raison: 'exécution impossible : ' + r.error.message, findings: [], non_juge: [] };
  if (r.arret === 'delai') return { oracle, verdict: 'SKIP', raison: `dépassement de délai — ${direArret(r, oracle)}`, findings: [], non_juge: direCharge(r, oracle) };
  try {
    const j = JSON.parse(r.stdout.trim());
    const durs = (j.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
    return {
      oracle: j.oracle, domaine: j.domaine, verdict: j.verdict, exit: r.status,
      ecarts_durs: durs.length,
      avertissements: (j.findings || []).filter(f => f.sev === 'avertissement').length,
      // TF-2050 : un constat « à faire confirmer » est compté à part pour que le rapport le nomme.
      a_confirmer: (j.findings || []).filter(f => f.a_confirmer).length,
      findings: j.findings || [], non_juge: [...(j.non_juge || []), ...(r.arret ? [direArret(r, oracle)] : []), ...direCharge(r, oracle)],
    };
  } catch {
    return { oracle, verdict: 'SKIP', raison: `plantage — sortie illisible (exit ${r.status}) après ${r.essais} essai(s) : ${resumeErreur(r)}`, findings: [], non_juge: direCharge(r, oracle) };
  }
}

// ── --rendu : détection + exécution de render_page.py et oracle-a11y.py ────
// Chemins canoniques, ceux que grille.md et criteres-sortie.md documentent :
//   ~/.claude/skills/digit-ai-page-html/scripts/render_page.py
//   ~/.claude/skills/quality-oracles/scripts/oracle-a11y.py
// Détection mutualisée dans lib/rendu.mjs (réutilisée par oracle-baseline.mjs).

function nettoyerRendu(tmpHtml) {
  const dir = path.dirname(tmpHtml);
  const stem = path.basename(tmpHtml, path.extname(tmpHtml));
  for (const f of fs.readdirSync(dir)) {
    if (f === path.basename(tmpHtml) || f.startsWith(stem + '-w')) {
      try { fs.unlinkSync(path.join(dir, f)); } catch { /* best-effort */ }
    }
  }
}

// TF-1100 (14/09/2026, récidive de la classe close en TF-0885/TF-0278) — cet agrégateur
// tenait sa PROPRE COPIE de la sévérité par famille (durs/avert/info ci-dessous, en
// commentaire pour mémoire), pendant que render_page.py fait évoluer son registre FAMILLES
// (nouvelles familles bloquantes : l2_conteneur, l2_filet, etat_muet, v9_actif_invisible,
// contenu_rogne, controles_desalignes, rognage_donnees, prose_etroite,
// conteneur_bride_donnees, sommaire_perdu, etats_indiscernables, entete_pose_sur_lignes,
// entete_masque_par_collants, v18_prose_etiree, v18_tableau_etrique…). Le garde-fou de
// TF-0278 (le bloc « inconnues » plus bas) REND VISIBLE une famille non répertoriée ici,
// mais il ne corrige pas sa sévérité : il la démontait systématiquement en avertissement,
// puis rattrapait l'incohérence de verdict par un finding bloquant PLACEHOLDER (« relancer
// render_page.py pour le détail ») — visible, mais faux : v18_prose_etiree EST bloquante
// pour render_page.py lui-même (FAMILLES, sev="bloquant"), pas seulement pour son verdict
// global. Le fichier source le dit explicitement : « --familles publie cette table : un
// consommateur la LIT au lieu d'en tenir une copie. » Cet agrégateur ne la lisait pas.
// Fait mesuré le 14/09 : `render_page.py --familles` liste 21 familles ; ce fichier n'en
// codait que 8 en dur avant ce correctif.
let FAMILLES_CACHE = null;
function familles(outillage) {
  if (FAMILLES_CACHE !== null) return FAMILLES_CACHE;
  const r = lancerBorne(outillage.python, [outillage.renderPage, '--familles']);
  if (r.error || r.arret === 'delai' || r.status !== 0) { FAMILLES_CACHE = null; return null; }
  try {
    const j = JSON.parse(r.stdout.trim());
    FAMILLES_CACHE = (j.schema === 'digit-ai/familles-mesure@1' && j.familles) ? j.familles : null;
  } catch { FAMILLES_CACHE = null; }
  return FAMILLES_CACHE;
}
// Repli si `--familles` est indisponible (render_page.py trop ancien, ou exécution
// impossible) : la copie historique, connue incomplète — mieux qu'un agrégateur muet,
// mais le bloc « inconnues » plus bas reste la seule garantie tant que ce repli sert.
const REPLI_DUR = { v1_overflow: 'V1', v2_contrast: 'V2', v4_overlap: 'V4', l2_width: 'L2', l2_gouttiere: 'L2' };
const REPLI_AVERT = { v3_align: 'V3', v7_spacing: 'V7' };
const REPLI_INFO = { unmeasured: '—' };

// Le code court (« V1 », « L2 »…) qui préfixe le libellé d'une famille — repris tel quel
// pour que les règles publiées par cet agrégateur ne changent pas de nom au fil des versions
// de render_page.py. Sans préfixe reconnaissable (ex. « État vide MUET… »), le nom de la
// famille elle-même sert de règle, jamais un code inventé.
const codeDe = libelle => (/^([A-Z]+\d+)\b/.exec(libelle || '') || [, null])[1];

function lancerRenderPage(tmpHtml, etiquette, outillage, extra = [], { servie = null } = {}) {
  // TF-2957 : borné. Pas de verdict complet dans le délai : SKIP motivé, navigateurs arrêtés ; verdict complet mais processus qui ne
  // rend pas la main (navigateur qui ne se ferme pas sur un poste chargé) : le verdict est lu tel qu'écrit, l'arrêt est dit au non_juge.
  // TF-3064, TF-3068 : par la file des navigateurs ; un plantage est rejoué sur la copie, puis sur la PAGE SERVIE (`servie` : { page, extra }),
  // avant tout SKIP ; un dépassement de délai et un plantage sont deux motifs, dits comme tels.
  const argvDe = (page, plus) => [outillage.renderPage, page, '--widths', LARGEURS_RENDU, '--output', 'json', ...plus];
  let r = lancerSousCharge(outillage.python, argvDe(tmpHtml, extra));
  let surLaPageServie = null;
  if (plante(r) && servie) {
    const copie = r;
    r = lancerSousCharge(outillage.python, argvDe(servie.page, [...extra, ...(servie.extra || [])]));
    surLaPageServie = { page: servie.page, copie };
  }
  const dites = [...direCharge(r, 'render_page.py')];
  if (surLaPageServie) {
    const c = surLaPageServie.copie;
    dites.push(plante(r)
      ? `render_page.py a planté sur la copie de rendu (exit ${c.status}, ${c.essais} essai(s) : ${resumeErreur(c)}) puis sur la page servie ${surLaPageServie.page} : aucun verdict (TF-3068)`
      : `render_page.py a planté sur la copie de rendu (exit ${c.status}, ${c.essais} essai(s) : ${resumeErreur(c)}) : le verdict ci-dessous est celui de la PAGE SERVIE ${surLaPageServie.page}, `
        + 'rendue sans les neutralisations de la copie (visite guidée masquée, thème forcé par la copie) ; il reste celui d\'un rendu complet (TF-3068)');
  }
  if (r.error) {
    return { oracle: `render_page(${etiquette})`, verdict: 'SKIP',
      raison: 'exécution impossible : ' + r.error.message, findings: [], non_juge: dites };
  }
  if (r.arret === 'delai') {
    return { oracle: `render_page(${etiquette})`, verdict: 'SKIP', raison: `dépassement de délai — ${direArret(r, 'render_page.py')}`, findings: [], non_juge: dites };
  }
  let j;
  try { j = JSON.parse(r.stdout.trim()); }
  catch {
    return { oracle: `render_page(${etiquette})`, verdict: 'SKIP',
      raison: `plantage de render_page.py (exit ${r.status}, ${r.essais} essai(s)${surLaPageServie ? ', rejoué sur la page servie' : ''}) : ${(r.stderr || '').slice(0, 300)}`, findings: [], non_juge: dites };
  }

  const reg = familles(outillage);
  const repliUtilise = reg === null;
  const findings = [];
  const inconnues = new Set();
  for (const [largeur, bp] of Object.entries(j.breakpoints || {})) {
    const issues = bp.issues || {};
    for (const [cle, liste] of Object.entries(issues)) {
      if (!Array.isArray(liste) || !liste.length) continue;
      const fam = reg && reg[cle];
      let sev, regle;
      if (fam) { sev = fam.severite; regle = codeDe(fam.libelle) || `render_page:${cle}`; }
      else if (cle in REPLI_DUR) { sev = 'bloquant'; regle = REPLI_DUR[cle]; }
      else if (cle in REPLI_AVERT) { sev = 'avertissement'; regle = REPLI_AVERT[cle]; }
      else if (cle in REPLI_INFO) { sev = 'info'; regle = REPLI_INFO[cle]; }
      else { sev = 'avertissement'; regle = `render_page:${cle}`; inconnues.add(cle); }
      for (const it of liste) findings.push({ sev, regle, msg: `${largeur}px — ${it.what} — ${it.detail}` });
    }
  }
  // D-108 (b) (29/10/2026) — UNE CAPTURE MANQUANTE À UNE LARGEUR EXIGÉE EST UN ÉCHEC. Une capture à 390 px
  // exigée n'avait pas pu être faite et le rendu avait été jugé PASS : render_page.py déclare la capture
  // manquée et rend quand même son verdict sur le DOM, et cet agrégateur ne lisait que les constats par
  // largeur — pas de constat à 390 px, donc rien à dire. Chaque largeur de la grille sans capture devient
  // un constat bloquant qui la NOMME, avec le motif de render_page.py (lib/captures.mjs).
  const manquantes = capturesManquantes(j, LARGEURS_RENDU.split(',').map(Number));
  for (const m of manquantes) {
    findings.push({ sev: 'bloquant', regle: 'CAP-1',
      msg: `${m.largeur}px — capture MANQUANTE à une largeur exigée par la grille de rendu : ${m.motif}. `
        + 'Sans capture, ni V5 ni V6 ni la lecture à l\'œil ne peuvent avoir lieu à cette largeur : '
        + 'un rendu non vu n\'est pas un rendu conforme. Rejouer la capture (page trop haute : la répartir en vues d\'un fichier unique '
        + 'avec le composant d\'onglets du socle digit-ai-page-html, assets/tabs.js, règle D11 — jamais en fichiers séparés ; '
        + 'navigateur en échec : relancer) — jamais la requalifier en PASS' });
  }
  // Filet de cohérence : un FAIL sans aucun constat dur propagé serait
  // exactement le défaut que ce correctif ferme. Le dire plutôt que le taire.
  if (j.verdict === 'FAIL' && !findings.some(f => f.sev === 'bloquant')) {
    findings.push({ sev: 'bloquant', regle: '—',
      msg: `render_page rend FAIL sans constat bloquant propageable — relancer render_page.py sur ${path.basename(tmpHtml)} pour le détail` });
  }
  const nonJugeRendu = ['V5 croisements de flèches et V6 images déformées — inspection visuelle des PNG produits, non jugés ici'];
  if (r.arret) nonJugeRendu.push(direArret(r, 'render_page.py'));
  nonJugeRendu.push(...dites);
  // TF-1775 — un thème demandé que la page a réécrit n'a pas été mesuré : le dire au rapport agrégé.
  for (const l of j.non_juge || []) if (/THEME DEMANDE NON RENDU/.test(l)) nonJugeRendu.push(l);
  // TF-2918 — --etats-ouverts qui n'a rien ouvert à une largeur : render_page le déclare NON JOUÉ, et le rapport le reprend (une fois par motif).
  for (const l of j.non_juge || []) if (/^etats ouverts NON JOUES/.test(l) && !nonJugeRendu.includes(l)) nonJugeRendu.push(l);
  if (repliUtilise) {
    nonJugeRendu.push('`render_page.py --familles` indisponible (exécution impossible, ou schéma inattendu) : sévérités lues '
      + 'depuis la copie de repli de cet agrégateur, connue incomplète — une famille bloquante absente de ce repli '
      + `redescendrait en avertissement${inconnues.size ? ` (ici : ${[...inconnues].join(', ')})` : ''}`);
  } else if (inconnues.size) {
    // Ne devrait plus arriver : `reg` vient de la même exécution de render_page.py que les
    // issues[] elles-mêmes. Une clé absente du registre qu'il publie lui-même est une
    // incohérence INTERNE à render_page.py, pas un oubli de cet agrégateur — à signaler côté socle.
    nonJugeRendu.push(`famille(s) présente(s) dans issues[] mais absente(s) du registre --familles de render_page.py `
      + `lui-même : ${[...inconnues].join(', ')} — incohérence à signaler côté digit-ai-page-html`);
  }
  return {
    oracle: `render_page(${etiquette})`, verdict: manquantes.length ? 'FAIL' : j.verdict, exit: manquantes.length ? 1 : r.status,
    ecarts_durs: findings.filter(f => f.sev === 'bloquant').length,
    avertissements: findings.filter(f => f.sev === 'avertissement').length,
    findings,
    non_juge: nonJugeRendu,
  };
}

function lancerOracleA11y(cible, outillage) {
  const r = lancerSousCharge(outillage.python, [outillage.oracleA11y, cible]);   // TF-2957 : borné, comme render_page.py ; TF-3064 : par la file, rejoué s'il plante
  if (r.error) {
    return { oracle: 'oracle-a11y', verdict: 'SKIP',
      raison: 'exécution impossible : ' + r.error.message, findings: [], non_juge: [] };
  }
  if (r.arret === 'delai') return { oracle: 'oracle-a11y', verdict: 'SKIP', raison: `dépassement de délai — ${direArret(r, 'oracle-a11y.py')}`, findings: [], non_juge: direCharge(r, 'oracle-a11y.py') };
  let j;
  try { j = JSON.parse(r.stdout.trim()); }
  catch {
    return { oracle: 'oracle-a11y', verdict: 'SKIP',
      raison: `plantage de oracle-a11y.py (exit ${r.status}, ${r.essais} essai(s)) : ${(r.stderr || '').slice(0, 300)}`, findings: [], non_juge: direCharge(r, 'oracle-a11y.py') };
  }
  const findings = (j.findings || []).map(f => ({ sev: f.sev === 'warn' ? 'avertissement' : f.sev, regle: '—', msg: f.msg }));
  return {
    oracle: 'oracle-a11y', verdict: j.verdict, exit: r.status,
    ecarts_durs: findings.filter(f => f.sev === 'bloquant').length,
    avertissements: findings.filter(f => f.sev === 'avertissement').length,
    findings, non_juge: [...(j.non_juge || []), ...(r.arret ? [direArret(r, 'oracle-a11y.py')] : []), ...direCharge(r, 'oracle-a11y.py')],
  };
}

// TF-2888 : `sansPage` (une feuille de la page n'a pas été reçue) ne rend pas la page — render_page.py jugerait un document sans sa
// mise en forme (V1 factice) —, et laisse oracle-a11y, structurel, sur le fichier tel quel.
function lancerRendu(cible, { sansPage = false, cibleRendu = null } = {}) {
  const outillage = detecterOutillageRendu({ racine: RACINE });
  if (!outillage.ok) {
    return [{ oracle: 'rendu(render_page+a11y)', verdict: 'SKIP',
      raison: `--rendu demandé mais outillage indisponible : ${outillage.manques.join(' ; ')}`,
      findings: [], non_juge: [] }];
  }
  const html = fs.readFileSync(cible, 'utf8');
  const base = `forge-design-rendu-${process.pid}-${Date.now()}`;
  // TF-2199 : la visite guidée ouverte au premier affichage recouvre la page statique et fabrique des écarts ; elle est
  // masquée dans les copies de rendu (son câblage est jugé par X8 sur l'instance), et le rapport le dit.
  // TF-3089 : les copies de rendu partent de la page AVEC ses polices intégrées (cibleRendu) quand il y en a ; a11y et les détections lisent l'original.
  const statique = neutraliserVisite(cibleRendu && cibleRendu !== cible ? fs.readFileSync(cibleRendu, 'utf8') : html);
  // TF-2678 : une page à visibilité pilotée par des données se rend dans ses deux états extrêmes quand l'option le demande.
  // Le marqueur par défaut se lit dans la page ; un sélecteur propre au produit ne se lit pas, il est pris pour présent.
  const selecteurVisibilite = opt('--visibilite-selecteur') || SELECTEUR_VISIBILITE;
  const pilotee = selecteurVisibilite === SELECTEUR_VISIBILITE ? /data-visibilite-pilotee/.test(html) : true;
  const etats = sansPage ? [] : etatsVisibilite && pilotee ? ['aucun', 'tous'] : [null];
  // TF-2918 : une page qui porte des éléments repliés (details, lignes de détail, panneau de filtre, recherche — la détection de
  // render_page.py --etats-ouverts, lib/etats-ouverts.mjs) se rend aussi ouverte : render_page.py ouvre puis mesure CET état, il ne
  // remplace pas l'état fermé, qui reste rendu comme avant. Sans élément replié, rien ne change (ni passe en plus, ni durée).
  const repliables = elementsRepliables(html);
  const out = [];
  for (const etat of etats) {
    const copie = etat ? forcerVisibilite(statique, etat, selecteurVisibilite) : statique;
    const suffixe = etat ? `, visibilité ${etat}` : '';
    const tmpClair = path.join(os.tmpdir(), `${base}-${etat || 'servi'}-clair.html`);
    const tmpSombre = path.join(os.tmpdir(), `${base}-${etat || 'servi'}-sombre.html`);
    fs.writeFileSync(tmpClair, copie, 'utf8');
    fs.writeFileSync(tmpSombre, injecterThemeSombre(copie), 'utf8');
    // TF-3068 : la page SERVIE sur laquelle un rendu qui plante sur la copie est rejoué avant le SKIP : l'instance fournie, sinon le fichier d'origine.
    // Un état de visibilité forcé n'existe que dans la copie : il n'a pas de page servie.
    const servie = etat ? null : { page: instances.length ? instances[0] : cible, extra: instances.length && etatConnexion ? ['--etat-connexion', etatConnexion] : [] };
    try {
      out.push(lancerRenderPage(tmpClair, `clair${suffixe}`, outillage, [], { servie }));
      // TF-1775 : le schéma du navigateur suit le thème demandé, et render_page dit si la page l'a réécrit.
      out.push(lancerRenderPage(tmpSombre, `sombre${suffixe}`, outillage, ['--theme', 'sombre'], { servie }));
      if (repliables.total) {
        out.push(lancerRenderPage(tmpClair, `clair${suffixe}, états ouverts`, outillage, ['--etats-ouverts'], { servie }));
        out.push(lancerRenderPage(tmpSombre, `sombre${suffixe}, états ouverts`, outillage, ['--theme', 'sombre', '--etats-ouverts'], { servie }));
      }
    } finally {
      nettoyerRendu(tmpClair);
      nettoyerRendu(tmpSombre);
    }
  }
  if (etatsVisibilite && pilotee) {
    const note = `visibilité pilotée par des données (${selecteurVisibilite}) : deux jeux de rendus, « aucun » (les éléments pilotés masqués par style) puis « tous » (hidden et display:none en ligne retirés, même sur ce que la page crée après le chargement) ; `
      + 'un élément que la page masque par une classe n\'est pas défait, et l\'état réellement servi, entre les deux, n\'est pas rendu (TF-2678)';
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  } else if (etatsVisibilite) {
    const note = `--etats-visibilite : aucun élément ${SELECTEUR_VISIBILITE} dans la page, une seule passe (l'état servi) — SANS OBJET ; marquer les éléments dont la visibilité vient des données, ou passer --visibilite-selecteur <css> (TF-2678)`;
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  } else if (pilotee && selecteurVisibilite === SELECTEUR_VISIBILITE) {
    const note = `page à visibilité pilotée par des données (${SELECTEUR_VISIBILITE}) : seul l'état SERVI a été rendu ; --etats-visibilite rend les deux états extrêmes, aucun élément piloté visible puis tous visibles (TF-2678)`;
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  }
  if (repliables.total && etats.length) {
    const note = `états ouverts joués (render_page.py --etats-ouverts, TF-2918) : la page porte des éléments repliés (${repliables.dit}) ; ils sont ouverts puis mesurés en plus de l'état fermé, en thème clair et sombre`
      + (repliables.non_ouverts ? `. ${repliables.non_ouverts} autre(s) élément(s) replié(s) que cette option n'ouvre pas (dialog, aria-expanded="false" hors déclencheur .tf-btn/.dd-btn et ligne de détail) : leurs états restent à jouer par render_page.py --matrice-etats ou à la main` : '');
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  } else if (repliables.non_ouverts && etats.length) {
    const note = `${repliables.non_ouverts} élément(s) replié(s) (dialog, aria-expanded="false") que render_page.py --etats-ouverts n'ouvre pas : leurs états restent à jouer par render_page.py --matrice-etats ou à la main (TF-2918)`;
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  }
  if (/data-visite/.test(html)) {
    const note = 'visite guidée masquée dans la copie rendue (style sur [data-visite-etape], TF-2199) : le rendu statique ne juge pas la page recouverte par sa bulle ; '
      + 'le câblage de la visite est jugé par X8 (--instance), et une bulle qui ne porte pas [data-visite-etape] n\'est pas masquée';
    for (const r of out) r.non_juge = [...(r.non_juge || []), note];
  }
  out.push(lancerOracleA11y(cible, outillage)); // structurel, non sensible au thème — sur l'original, lecture seule
  // TF-2461 : l'interpréteur qui a joué le rendu est nommé au non_juge de chaque résultat (l'agrégat le dédoublonne).
  const joue = direInterpreteur(outillage);
  for (const r of out) r.non_juge = [...(r.non_juge || []), joue];
  return out;
}

// ── Mode corpus ────────────────────────────────────────────────────────────
if (opt('--corpus')) {
  const r = lancer('oracle-corpus.mjs', [opt('--corpus')]);
  const code = r.verdict === 'PASS' ? 0 : r.verdict === 'FAIL' ? 1 : 2;
  if (!jsonOnly) process.stderr.write(`${r.verdict} — corpus\n`);
  sortir(r.verdict, [r], r.non_juge, code);
}

// ── Mode dtcg : synchronisation source .tokens.json → tokens.css dérivé ────
if (opt('--dtcg')) {
  const dtcgSource = opt('--dtcg');
  const dtcgDerive = args[args.indexOf('--dtcg') + 2];
  const r = lancer('oracle-dtcg.mjs', [dtcgSource, dtcgDerive || '']);
  const code = r.verdict === 'PASS' ? 0 : r.verdict === 'FAIL' ? 1 : 2;
  if (!jsonOnly) process.stderr.write(`${r.verdict} — dtcg (${dtcgSource} → ${dtcgDerive})\n`);
  sortir(r.verdict, [r], r.non_juge, code);
}

// ── Modes d'artefact de conception : un document Markdown, pas une page (TF-2466) ─────────────────────────
// Deux oracles jugent un DOCUMENT que les skills de la forge font écrire et que ce point d'entrée ne savait pas
// recevoir : le relevé de barre externe (étape 0 de systeme-de-marque, B1–B4) et la revue à liste de contrôle de la
// demande (critique-le-design, D1–D5). Passé comme cible, un .md partait aux juges HTML et rendait un verdict sur
// du bruit. Chaque mode rend le verdict du seul oracle de son document, sous la forme des modes --corpus et --dtcg.
// Un verdict hors PASS/FAIL (`sans_objet` de oracle-liste-demande : aucune section « Liste de contrôle de la demande »,
// `donnees_insuffisantes` : fichier introuvable) se rend SKIP exit 2 et le dit : un contrôle qui n'a rien jugé ne se lit pas « vert ».
for (const mode of [
  { option: '--barre-externe', oracle: 'oracle-barre-externe.mjs', nom: 'barre externe', reglages: () => (opt('--minimum') ? ['--minimum', opt('--minimum')] : []) },
  { option: '--liste-demande', oracle: 'oracle-liste-demande.mjs', nom: 'liste de contrôle de la demande', reglages: () => [] },
]) {
  if (!args.includes(mode.option)) continue;
  const fichier = opt(mode.option);
  if (!fichier || fichier.startsWith('--')) sortir('SKIP', [], [`${mode.option} sans fichier : passer le document à juger (${mode.option} <fichier.md>) — rien n'a été jugé`], 2);
  const r = lancer(mode.oracle, [fichier, ...mode.reglages()]);
  const verdict = r.verdict === 'PASS' || r.verdict === 'FAIL' ? r.verdict : 'SKIP';
  const code = verdict === 'PASS' ? 0 : verdict === 'FAIL' ? 1 : 2;
  if (!jsonOnly) process.stderr.write(`${verdict} — ${mode.nom} (${path.basename(fichier)})\n`);
  sortir(verdict, [r], [
    ...(r.non_juge || []),
    ...(verdict === 'SKIP' ? [`${r.oracle || mode.oracle} a rendu « ${r.verdict} »${r.raison ? ` (${r.raison})` : ''} : rien n'a été jugé de ${path.basename(fichier)}, et un contrôle sans objet ne vaut pas PASS`] : []),
    'oracle-slop, oracle-tokens, oracle-taste, oracle-images, oracle-mobile, oracle-surcouche, render_page.py et oracle-a11y : SANS OBJET — entrée Markdown, ni page ni CSS',
  ], code);
}

// ── Mode site : toutes les pages que la navigation d'un site servi sert (TF-2901) ─────────────────────────
// Le 26/11/2026, une nouvelle composition a été jugée sur la liste des 6 écrans refaits (12 pages, tout PASS) ; 9 autres écrans servis
// sous la même adresse gardaient l'ancienne composition, et aucun oracle ne les avait rendus : ils n'étaient pas nommés. Ici la liste ne
// se nomme pas, elle se RELÈVE : à partir d'une page servie, les liens de même origine des éléments de navigation (<nav>, <header>, rôle
// navigation / menu / menubar), de page en page (lib/site-servi.mjs). Chaque page lue est jugée par CE point d'entrée, comme une page
// servie (--instance, sauf --sans-instance), avec les mêmes options ; le verdict est rendu page par page. Un écran relevé et non lu se
// DIT (non_juge, verdict INDÉTERMINÉ), il ne disparaît pas du rapport.
if (args.includes('--site')) {
  const depart = opt('--site');
  const pagesMaxLu = opt('--pages-max');
  const refus = !depart || depart.startsWith('--') ? '--site sans adresse : passer l\'URL d\'une page servie de la boucle locale (--site <url>)'
    : departAcceptable(depart)
      || (pagesMaxLu !== null && !/^\d+$/.test(pagesMaxLu) ? `--pages-max « ${pagesMaxLu} » illisible : un nombre de pages entier` : null);
  if (refus) sortir('SKIP', [], [`${refus} — rien n'a été jugé`], 2);
  const pagesMax = pagesMaxLu === null ? 40 : Number(pagesMaxLu);
  const sansInstanceSite = args.includes('--sans-instance');
  const releve = await releverSite(depart, { pagesMax, certificatLocal });
  const dossierSite = fs.mkdtempSync(path.join(os.tmpdir(), `forge-design-site-${process.pid}-`));
  const moi = fileURLToPath(import.meta.url);
  // Les options qui valent pour chaque page : celles que le point d'entrée comprend déjà, passées telles quelles.
  const OPTIONS_SEULES = ['--rendu', '--mobile', '--maquette', '--etats-visibilite', '--fluidite', '--accepter-certificat-local', '--rejuger'];
  const OPTIONS_VALEUR = ['--tokens', '--type-page', '--etat-connexion', '--valeurs-derivees', '--racine', '--visibilite-selecteur', '--classes-libres', '--dispense-charte', '--largeur-unique'];
  const OPTIONS_REPETEES = ['--composition', '--charte', '--dispenser-charte', '--admettre-entree'];
  const passe = [
    ...args.filter(a => OPTIONS_SEULES.includes(a)),
    ...OPTIONS_VALEUR.flatMap(o => (opt(o) ? [o, opt(o)] : [])),
    ...OPTIONS_REPETEES.flatMap(o => args.flatMap((a, i) => (a === o && args[i + 1] ? [o, args[i + 1]] : []))),
  ];
  const pagesRendues = [];
  const nonJugeSite = [];
  const echecsDe = (j) => (j.oracles || []).flatMap(o => (o.findings || [])
    .filter(f => f.sev === 'bloquant' || f.sev === 'majeur').map(f => ({ oracle: o.oracle, regle: f.regle, msg: String(f.msg || '').slice(0, 400), ...(f.where ? { where: f.where } : {}) })));
  let numero = 0;
  try {
    for (const page of releve.pages) {
      const base = { url: page.url, ...(page.finale !== page.url ? { finale: page.finale } : {}), trouvee_par: page.trouvee_par };
      if (page.doublon) { pagesRendues.push({ ...base, verdict: 'DOUBLON', raison: page.raison }); continue; }
      if (page.html === null) { pagesRendues.push({ ...base, verdict: 'NON_JUGEE', raison: page.raison }); continue; }
      const fichier = path.join(dossierSite, `page-${String(++numero).padStart(2, '0')}.html`);
      fs.writeFileSync(fichier, page.html, 'utf8');
      // TF-2957 : la page est jugée par un point d'entrée imbriqué, dont chaque enfant est déjà borné ; la borne de la page est celle de
      // quatre enfants, pour qu'elle ne coupe jamais un jugement qui avance (un rendu clair, un rendu sombre, a11y, les oracles).
      const r = lancerBorne(process.execPath, [moi, fichier, ...passe, ...(sansInstanceSite ? ['--origine', releve.origine] : ['--instance', page.finale]), '--json-only'],
        { delaiS: delaiBorne() * 4, env: { ...process.env, PYTHONUTF8: '1', FORGE_DESIGN_PAGE_SITE: page.finale } });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : dit ci-dessous */ }
      if (!j) { pagesRendues.push({ ...base, verdict: 'NON_JUGEE', raison: r.arret ? direArret(r, 'le jugement de la page') : `sortie du jugement illisible (exit ${r.status}) : ${String(r.stderr || '').slice(0, 200)}` }); continue; }
      // Les constats citent l'adresse servie, jamais la copie temporaire.
      const jeton = s => JSON.stringify(s).slice(1, -1);
      const citee = JSON.parse(JSON.stringify(j).split(jeton(fichier)).join(jeton(page.finale)));
      const echecs = echecsDe(citee);
      pagesRendues.push({
        ...base, verdict: citee.verdict, exit: r.status, ecarts_durs: echecs.length,
        oracles_joues: (citee.oracles || []).length, oracles_en_echec: (citee.oracles || []).filter(o => o.verdict === 'FAIL').map(o => o.oracle),
        echecs, non_juge: citee.non_juge || [],
        // TF-3000 : une page dont l'empreinte n'a pas bougé depuis son PASS n'est pas rejugée ; le rapport le dit page par page.
        ...(citee.verdict_repris ? { verdict_repris: citee.verdict_repris.lecture, repris_du: citee.verdict_repris.date } : {}),
      });
    }
  } finally {
    fs.rmSync(dossierSite, { recursive: true, force: true, maxRetries: 5 });
  }

  const jugees = pagesRendues.filter(p => p.verdict === 'PASS' || p.verdict === 'FAIL' || p.verdict === 'SKIP');
  const nonJugees = pagesRendues.filter(p => p.verdict === 'NON_JUGEE');
  const doublons = pagesRendues.filter(p => p.verdict === 'DOUBLON');
  if (nonJugees.length) nonJugeSite.push(`${nonJugees.length} écran(s) relevé(s) par la navigation et NON JUGÉ(S) : ${nonJugees.map(p => `${p.url} (${p.raison})`).join(' ; ')} — un écran non lu n'est pas un écran conforme`);
  if (doublons.length) nonJugeSite.push(`${doublons.length} adresse(s) relevée(s) qui servent une page déjà jugée (même page après redirection) : ${doublons.map(p => p.url).join(', ')}`);
  if (releve.au_dela_du_plafond.length) nonJugeSite.push(`${releve.au_dela_du_plafond.length} page(s) relevée(s) au-delà du plafond --pages-max ${pagesMax}, NON jugée(s) : ${releve.au_dela_du_plafond.join(', ')} — relancer avec un plafond plus haut`);
  if (releve.hors_origine.length) nonJugeSite.push(`${releve.hors_origine.length} lien(s) de navigation d'une AUTRE origine, ni suivis ni jugés (aucun accès réseau vers un tiers) : ${releve.hors_origine.slice(0, 10).join(', ')}${releve.hors_origine.length > 10 ? `, … (${releve.hors_origine.length} au total)` : ''}`);
  if (releve.hors_page.length) nonJugeSite.push(`${releve.hors_page.length} lien(s) de navigation vers un fichier qui n'est pas une page (image, feuille, document), non suivis : ${releve.hors_page.slice(0, 10).join(', ')}${releve.hors_page.length > 10 ? `, … (${releve.hors_page.length} au total)` : ''}`);
  if (releve.pages.length === 1) nonJugeSite.push('aucun lien de navigation relevé sur la page de départ (ni <nav>, ni <header>, ni rôle navigation/menu/menubar) : une seule page a été jugée, le reste du site ne l\'a pas été');
  nonJugeSite.push('la navigation est lue dans le HTML SERVI : un menu construit par script après le chargement n\'est pas relevé, et un écran que seul un lien du corps de page ou un bouton atteint (hors <nav>, <header> et rôle ARIA de navigation) n\'est pas relevé non plus');
  if (!args.some((a, i) => a === '--composition' && args[i + 1])) nonJugeSite.push('comparaison à la feuille de la composition NON JOUÉE sur toutes les pages : aucune --composition fournie (TF-2901) ; sans elle, une page restée dans l\'ancienne composition ne se distingue que par ce que les autres oracles en voient');
  if (sansInstanceSite) nonJugeSite.push('--sans-instance : les pages sont jugées comme des fichiers (--origine du site), sans l\'exploitabilité au volume réel (oracle-exploitabilite) ni les erreurs de formulaire (oracle-erreurs-formulaire) que --instance joue sur l\'écran servi');
  // TF-3000 : les pages au verdict repris (un PASS dont l'empreinte n'a pas bougé) se disent en une ligne ; leurs lignes de cache, qui portent chacune une date, ne se répètent pas.
  const reprises = jugees.filter(p => p.verdict_repris);
  if (reprises.length) nonJugeSite.push(`${reprises.length} page(s) sur ${jugees.length} au verdict REPRIS, non rejugées (empreinte inchangée depuis leur PASS) : ${reprises.map(p => `${p.url} (${p.verdict_repris})`).join(' ; ')} — --rejuger force le rejugement complet`);
  const ligneDeCache = n => n.startsWith('cache de verdicts (TF-3000) : ') && /verdict repris du|page jugée en entier/.test(n);
  // Ce que chaque page a dit à son non_juge, une fois chacun, sans les lignes de page qui se répètent d'une page à l'autre.
  for (const ligne of new Set(jugees.flatMap(p => p.non_juge).filter(n => !ligneDeCache(n)))) nonJugeSite.push(ligne);
  for (const p of jugees) delete p.non_juge;

  siteDit = { depart, origine: releve.origine, pages_relevees: releve.pages.length, pages_jugees: jugees.length, pages: pagesRendues };
  const echecsSite = jugees.filter(p => p.verdict === 'FAIL');
  const indetermines = jugees.filter(p => p.verdict === 'SKIP');
  // Un écran relevé et non jugé (illisible, ou au-delà du plafond) rend le verdict INDÉTERMINÉ : jamais PASS sur ce qu'on n'a pas vu.
  const sansVerdict = indetermines.length + nonJugees.length + releve.au_dela_du_plafond.length;
  if (!jsonOnly) {
    process.stderr.write(`\n  site ${depart} — ${releve.pages.length} page(s) relevée(s) par la navigation, ${jugees.length} jugée(s)\n`);
    for (const p of pagesRendues) {
      const detail = p.verdict === 'FAIL' ? ` — ${p.ecarts_durs} écart(s) dur(s) : ${[...new Set(p.echecs.map(e => `${e.oracle.replace(/^oracle-/, '')} ${e.regle || ''}`.trim()))].join(', ')}`
        : p.verdict === 'NON_JUGEE' || p.verdict === 'DOUBLON' ? ` — ${p.raison}` : p.verdict_repris ? ` — ${p.verdict_repris}` : '';
      process.stderr.write(`  ${p.verdict.padEnd(9)} ${p.url}${detail}\n`);
    }
    process.stderr.write(echecsSite.length ? `\nFAIL — ${echecsSite.length} page(s) sur ${jugees.length} en échec\n`
      : sansVerdict ? `\nINDÉTERMINÉ — ${sansVerdict} page(s) non jugée(s) ou indéterminée(s)\n`
      : '\nPASS — toutes les pages relevées sont vertes\n');
  }
  if (echecsSite.length) sortir('FAIL', [], nonJugeSite, 1);
  if (sansVerdict || !jugees.length) sortir('SKIP', [], nonJugeSite, 2);
  sortir('PASS', [], nonJugeSite, 0);
}

// ── Mode livrable ──────────────────────────────────────────────────────────
if (!cible || !fs.existsSync(cible)) {
  sortir('SKIP', [], ['cible absente : passer un fichier .html ou --corpus <dossier>'], 2);
}

if (statutAttendu.erreur) sortir('SKIP', [], [`${statutAttendu.erreur} — rien n'a été jugé`], 2);
if (LARGEUR_UNIQUE_BRUTE !== null && LARGEUR_UNIQUE === null) {
  sortir('SKIP', [], [`--largeur-unique « ${LARGEUR_UNIQUE_BRUTE} » refusé : un nombre entier de pixels, de 200 à 4000 (la largeur de conception est ${LARGEUR_CONCEPTION}) — rien n'a été jugé`], 2);
}

// TF-2386 — un deck PPTX ou un PDF n'a ni CSS ni DOM : lui lancer les oracles HTML lisait un binaire et rendait PASS (slop, tokens…)
// sur du bruit. Il part à sa variante, oracle-document-imprime (DP1–DP5), et les juges HTML sont dits SANS OBJET, à voix haute.
if (/\.(pptx|pdf)$/i.test(cible)) {
  const reglages = [...(opt('--seuil-mm') ? ['--seuil-mm', opt('--seuil-mm')] : []), ...(opt('--pages-libres') ? ['--pages-libres', opt('--pages-libres')] : [])];
  const r = lancer('oracle-document-imprime.mjs', [cible, ...reglages]);
  const code = r.verdict === 'PASS' ? 0 : r.verdict === 'FAIL' ? 1 : 2;
  if (!jsonOnly) process.stderr.write(`${r.verdict} — ${path.basename(cible)} (support sans CSS)\n`);
  sortir(r.verdict, [r], [
    ...(r.non_juge || []),
    'oracle-slop, oracle-tokens, oracle-taste, oracle-images, oracle-mobile, oracle-surcouche, render_page.py et oracle-a11y : SANS OBJET — entrée HTML seulement ; sur un deck PPTX ou un PDF, la grille se joue par oracle-document-imprime, le reste est déclaré non_juge',
  ], code);
}

let html = fs.readFileSync(cible, 'utf8');
// TF-2309 — une page capturée d'une instance servie est rendue AUTONOME avant toute passe : ses feuilles de style et ses
// scripts liés sont lus (à côté du fichier, ou à l'origine donnée) et intégrés. Les oracles et le rendu jugent alors le
// fichier autonome (copie temporaire, jamais d'écriture à côté de la cible) ; les constats citent la cible.
const origineDonnee = opt('--origine');
// TF-2888 : sans --origine, la première --instance qui est une URL de la boucle locale donne l'origine des chemins relatifs à la
// racine du site (/actifs/app.css). Une instance qui est un fichier, ou un hôte tiers, ne donne rien : aucun accès réseau vers un tiers.
const origineInstance = origineDonnee ? null : (instances.map(i => {
  try { const u = new URL(i); return /^https?:$/.test(u.protocol) && estHoteLocal(i) ? u.origin : null; } catch { return null; }
}).find(Boolean) || null);
const origine = origineDonnee || origineInstance;
if (origineDonnee) {
  let refus = null;
  try {
    const u = new URL(origine);
    if (!/^https?:$/.test(u.protocol)) refus = 'ni http ni https';
    else if (!estHoteLocal(origine)) refus = `hôte « ${u.hostname} » non local`;
  } catch { refus = 'adresse illisible'; }
  if (refus) sortir('SKIP', [], [`--origine REFUSÉ pour ${origine} (${refus}) : l'origine d'une page capturée est bornée aux hôtes de boucle locale (localhost, 127.0.0.1, ::1), aucun accès réseau vers un tiers — rien n'a été jugé`], 2);
}
const autonomie = await rendreAutonome(html, { dossier: path.dirname(path.resolve(cible)), origine, certificatLocal, polices: rendu });
let fichierJuge = cible;
if (autonomie.declenche) {
  html = autonomie.html;
  const tmpAutonome = path.join(os.tmpdir(), `forge-design-autonome-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmpAutonome, html, 'utf8');
  process.on('exit', () => { try { fs.unlinkSync(tmpAutonome); } catch { /* best-effort */ } });
  fichierJuge = tmpAutonome;
}
// TF-3089 (RT-149 de Produit-82) — la copie que le RENDU mesure embarque les polices que la page déclare (lues à la boucle locale, posées en data:) :
// un document file:// ne recharge pas une police http (face en erreur) et mesurait en police de repli (667 px contre 649 px sur la page servie).
// Les oracles statiques gardent la copie sans ces blobs ; une police qui n'a pas pu être intégrée se dit au non_juge (mesure en police de repli).
let fichierRendu = fichierJuge;
if (rendu && autonomie.polices.integrees.length) {
  fichierRendu =path.join(os.tmpdir(), `forge-design-autonome-polices-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(fichierRendu, autonomie.htmlRendu, 'utf8');
  const tmpRendu = fichierRendu;
  process.on('exit', () => { try { fs.unlinkSync(tmpRendu); } catch { /* best-effort */ } });
}
if (autonomie.declenche || autonomie.non_integrees.length || autonomie.polices.integrees.length || autonomie.polices.non_integrees.length) {
  autonomieDite = { integrees: autonomie.integrees, non_integrees: autonomie.non_integrees, notes: autonomie.notes,
    ...(autonomie.polices.integrees.length || autonomie.polices.non_integrees.length ? { polices: autonomie.polices } : {}) };
}
// ── TF-3000 · la porte du cache de verdicts : une empreinte inchangée depuis un PASS ne se rejuge pas ─────────────────────────────────────────
// Après l'intégration des ressources (le contenu jugé est établi) et avant toute passe. Hors cache : `--oracle` (un juge seul, forme du lanceur
// général qui a son propre cache), `--contrat-runner`, `FORGE_DESIGN_CACHE=off`. `--rejuger` ne lit pas la reprise mais écrit le verdict neuf.
const PREFIXE_CACHE = 'cache de verdicts (TF-3000) : ';
const dossierCache = dossierDuCache();
if (dossierCache && !seul && !contratRunner) {
  const emp = await empreinteDuJugement({
    html, cible, dossierPage: path.dirname(path.resolve(cible)), args, racine: RACINE, instances, certificatLocal, etatConnexion,
    rendu, outillageRendu: rendu ? detecterOutillageRendu({ racine: RACINE }) : null,
  });
  if (emp.ecartee) {
    cacheDit = { non_juge: [`${PREFIXE_CACHE}ÉCARTÉ, la page est jugée en entier : ${emp.ecartee}`] };
  } else {
    const identite = identiteDePage(cible, instances, process.env.FORGE_DESIGN_PAGE_SITE || '');
    const avant = lireEntree(dossierCache, identite);
    cacheJeu = { dossier: dossierCache, identite, empreinte: emp.sha, composants: emp.composants };
    if (!args.includes('--rejuger') && avant && avant.verdict === 'PASS' && avant.empreinte === emp.sha && avant.sortie) {
      const lecture = `verdict repris du ${jourHeure(avant.date)} (empreinte inchangée)`;
      const repris = sortieReprise(avant, cible);
      repris.artefact = cible;
      repris.verdict_repris = { lecture, date: avant.date, empreinte: emp.sha };
      repris.empreinte_jugement = { sha: emp.sha, composants: emp.composants };
      repris.non_juge = [
        `${PREFIXE_CACHE}${lecture} : la page n'a PAS été rejugée ; ce PASS vaut pour le contenu, les feuilles et scripts locaux, la version des oracles et les options de cette empreinte (--rejuger force le rejugement complet)`,
        ...(instances.length || rendu ? [`${PREFIXE_CACHE}l'empreinte ne couvre PAS les données qu'une instance sert par API, ni l'interpréteur et le navigateur du rendu : après un changement de données ou d'outillage, --rejuger`] : []),
        ...(repris.non_juge || []).filter(n => !n.startsWith(PREFIXE_CACHE)),
      ];
      if (!jsonOnly) process.stderr.write(`PASS — ${lecture} — ${path.basename(cible)}\n`);
      process.stdout.write(JSON.stringify(repris, null, jsonOnly ? 0 : 2));
      process.exit(0);
    }
    const pourquoi = args.includes('--rejuger') ? '--rejuger : rejugement complet demandé'
      : !avant ? 'aucun verdict précédent pour cette page'
      : avant.verdict !== 'PASS' ? `le dernier verdict de cette page était ${avant.verdict} (du ${jourHeure(avant.date)}) : seul un PASS se reprend`
      : `empreinte changée depuis le PASS du ${jourHeure(avant.date)} : ${composantsChanges(avant.composants, emp.composants).join(', ') || 'composants inchangés (empreinte de format différent)'}`;
    cacheDit = { non_juge: [`${PREFIXE_CACHE}page jugée en entier — ${pourquoi}`] };
  }
}

// TF-2888 — les ressources liées que la page n'a pas pu recevoir : introuvables à côté du fichier et sans origine à lire, ou illisibles
// à l'origine. Un hôte tiers n'a jamais été lu (raison dite « tiers » par lib/rendre-autonome.mjs) : il ne suspend aucun juge.
const manquantes = autonomie.non_integrees.filter(x => !/tiers/.test(x.raison));
// Les juges dont le verdict se lit dans la ressource absente. Une feuille absente : tous ceux qui lisent le CSS de la page ;
// un script absent : ceux qui lisent sa logique. Sans la ressource ils rendraient FAIL pour une page qu'ils n'ont pas vue, ou PASS à vide.
const FEUILLES = ['oracle-slop', 'oracle-tokens', 'oracle-motion', 'oracle-bascule', 'oracle-taste', 'oracle-mobile', 'oracle-panneau-tache',
  'oracle-declencheurs', 'oracle-surcouche', 'oracle-perceptibilite'];
const SCRIPTS = ['oracle-bascule', 'oracle-panneau-tache'];
const feuillesAbsentes = !seul && manquantes.some(x => x.type === 'style');
const suspendus = new Set(!seul ? [...(feuillesAbsentes ? FEUILLES : []), ...(manquantes.some(x => x.type === 'script') ? SCRIPTS : [])] : []);
// Les constats d'une passe sur la copie autonome citent la cible, jamais le chemin temporaire.
const citerLaCible = r => {
  if (fichierJuge === cible) return r;
  const jeton = s => JSON.stringify(s).slice(1, -1);
  return JSON.parse(JSON.stringify(r).split(jeton(fichierJuge)).join(jeton(cible)));
};
// TF-2121 — la nature de la page (application | éditoriale), qui décide si l'absence d'instance échoue.
const typePage = typerPage(html, args);
if (typePage.valeur_inconnue !== undefined) {
  sortir('SKIP', [], [`--type-page « ${typePage.valeur_inconnue} » inconnu : application ou editoriale`], 2);
}
// TF-3006 (RT-110 du 01/12/2026) — sans --instance, X7 fait échouer toute page d'APPLICATION, et le refus ne se lisait qu'au bout de la passe
// (rendu compris) : 18 écrans jugés pour rien. Le remède se dit AVANT la passe, nommé : l'instance servie pour une critique d'implémentation,
// --maquette pour une maquette, --type-page editoriale pour une page éditoriale. Même condition que X7 plus bas ; JSON seul : le constat X7 le porte.
if (!jsonOnly && !seul && typePage.type === 'application' && !instances.length && !maquette) {
  process.stderr.write(`\n  ATTENTION — page d'application (${typePage.source}) jouée sans --instance : oracle-exploitabilite échouera en X7 au bout de cette passe. `
    + 'Avant de la lancer : --instance <url servie|page rendue au volume réel> [--etat-connexion etat.json] pour une critique d\'implémentation, '
    + '--maquette pour une maquette, --type-page editoriale pour une page éditoriale.\n');
}
const aDesImages = /<img\b|<source\b[^>]*srcset/i.test(html);
// TF-0736/TF-0739 et TF-0707/TF-0708 : deux domaines qui n'existaient nulle part avant les
// retours Produit-12. Détection par contenu, jamais imposée — une page sans champ de saisie
// n'a pas de champ mal typé, et une page sans panneau de création n'a pas de branche exclusive.
const aDesChamps = /<input\b|<textarea\b|<select\b/i.test(html);
const aUnPanneau = /data-panneau-tache|data-branche\s*=/i.test(html);
// TF-0796 : un composant rendu en top-layer (dialog, popover) ou déclaré en sur-couche
// (role="dialog") est peint EN PARTIE par le navigateur — c'est le seul cas où la page
// n'a pas le dernier mot. Détection par contenu, comme les deux précédentes : une page
// sans sur-couche n'a pas de sur-couche nue.
// TF-0797 : la nature d'un déclencheur se juge sur TOUTE page qui en porte un — un bouton
// qui a l'air d'un lien coûte deux tours de retour utilisateur, quel que soit le domaine de
// la page. Une page sans déclencheur, elle, n'a pas de déclencheur mal formé.
const aUnDeclencheur = /<button[\s>]|<a[\s>]|<summary[\s>]|data-action|onclick|role\s*=\s*["'](button|link)["']/i.test(html);
// TF-1772 (lot Produit-83 du 15/10) : le mot « ::backdrop » cité dans un COMMENTAIRE de tokens.css
// lançait oracle-surcouche sur une page sans sur-couche — SKIP, et l'agrégat tombait en SKIP exit 2.
// La détection se fait sur le document sans ses commentaires HTML ni CSS : ce qui est cité n'agit pas.
// TF-2092 (lot Produit-86 du 03/11) : récidive par la voie du SCRIPT. Une page sans <dialog> dont le script
// citait `showModal(`, `role="dialog"` ou `<dialog` en chaîne lançait l'oracle, qui ne trouvait rien : SKIP,
// agrégat SKIP exit 2. La détection ne lit plus de texte : elle lit l'ARBRE, par la même règle que l'oracle
// (lib/surcouche.mjs — éléments du DOM et des gabarits de script, règles ::backdrop des feuilles de style).
const aUneSurcouche = pageAUneSurcouche(html);
// TF-2384 (28/09/2026) : SC4 (`color-scheme` par thème) juge le THÈME de la page, pas un composant. Une page sans
// sur-couche mais dotée d'un thème sombre (bloc [data-theme="dark"], règle prefers-color-scheme), dans son CSS ou dans
// le fichier --tokens, lance donc oracle-surcouche, qui n'y évalue que SC4. Même définition que l'oracle (lib/surcouche.mjs).
const jetonsCss = opt('--tokens') && fs.existsSync(opt('--tokens')) ? fs.readFileSync(opt('--tokens'), 'utf8') : '';
const aUnThemeSombre = pageAUnThemeSombre(html, jetonsCss);
// TF-1219 : une action nommée par une exigence (data-exigence="<id>", convention posée au
// 10e oracle) — une page sans aucune action nommée n'a rien à juger en perceptibilité.
const aUneActionNommee = /data-exigence\s*=/i.test(html);
// D-108 (b) : une page ANIMÉE EN WEBGL se juge sur la durée d'image de bout en bout, pas sur un compte de
// rappels. Détection par contenu, comme les précédentes, sur le document sans ses commentaires : un canevas
// WebGL (getContext webgl, WebGLRenderer) ET une boucle d'animation (requestAnimationFrame, setAnimationLoop).
// Un moteur 3D que le fichier ne montre pas (bundle externe) se force par --fluidite.
// Le document sans ses commentaires se calcule ici : la détection des sur-couches qui l'employait lit l'arbre depuis.
const htmlSansCommentaires = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
const aUneAnimationWebgl = /getContext\s*\(\s*['"](?:experimental-)?webgl2?['"]|WebGL2?RenderingContext|WebGLRenderer/i.test(htmlSansCommentaires)
  && /requestAnimationFrame|setAnimationLoop/.test(htmlSansCommentaires);
// TF-1322 (23/09/2026) : la règle vit dans lib/cible-mobile.mjs, que le lanceur général de
// quality-oracles consulte aussi (par oracle-mobile --si-cible-mobile) — une portée, deux juges.
const estMobile = estCibleMobile(html, args);

// TF-2810, TF-2811 (constats du 14/11/2026) — oracle-motion et oracle-bascule SUIVENT les feuilles locales liées par <link rel="stylesheet">
// (lib/feuilles-liees.mjs) ; le fichier jugé peut être une copie temporaire (sans socle), dont le dossier n'est pas celui de la page : le
// dossier de la page d'origine leur est passé. Les autres juges de feuille lisent la page sans ses feuilles liées : c'est dit au non_juge.
const SUIT_LES_FEUILLES = ['oracle-motion.mjs', 'oracle-bascule.mjs'];
const dossierDeLaPage = path.dirname(path.resolve(cible));
const baseDesFeuilles = ['--dossier-base', dossierDeLaPage];
// TF-3075 (RT-139 de Produit-82) — avec une instance servie (adresse de la boucle locale), la bascule se juge sur la PAGE SERVIE, plus bas, et le
// fichier est jugé en capture : un fichier sans aucun script (capture dont les scripts sont ôtés) ne voit plus B-T2 et B-T3 accusées à tort ;
// un fichier qui porte des scripts reste jugé en entier. Sans instance servie, rien ne change.
const instancesServies = instances.filter(i => /^https?:\/\//i.test(i) && estHoteLocal(i));
const optCapture = instancesServies.length ? ['--capture'] : [];
const feuillesLieesLues = feuillesLiees(html, parseHtml(html), { dossier: dossierDeLaPage }).lues;

const sansObjet = [];
// TF-2888 : les juges applicables à la page mais suspendus faute d'une ressource, nommés au constat unique.
const nonJoues = new Set();

// Une passe complète d'oracles de fichier sur UNE cible. Les oracles applicables sont
// décidés une fois pour toutes sur le document réel (ci-dessus) : une passe sur la copie
// sans socle ne doit jamais changer la LISTE des juges, seulement leurs constats.
function passeFichier(fichier, { muet = false } = {}) {
  // TF-1241 : avec `--oracle`, un seul juge est joué — et aucun « SANS OBJET » n'est écrit pour
  // les autres : ils ne sont pas sans objet, ils n'ont simplement pas été demandés.
  if (seul) {
    // TF-2043 : l'oracle de valeur affichée se joue HORS de cette passe (voir plus bas) — sur la copie
    // sans socle, dans le dossier temporaire, il ne retrouverait pas la déclaration voisine de la page.
    if (seul === 'valeur-affichee' || seul === 'composition' || seul === 'charte-application' || seul === 'fidelite-maquette' || seul === 'contraste-series' || seul === 'effets-controles' || seul === 'navigation-servie' || seul === 'entete-balayage') return [];
    const script = `oracle-${seul}.mjs`;
    const avecTokens = ['oracle-tokens.mjs', 'oracle-declencheurs.mjs', 'oracle-surcouche.mjs', 'oracle-perceptibilite.mjs', 'oracle-bascule.mjs'].includes(script);
    return [lancer(script, [fichier, ...(avecTokens && opt('--tokens') ? ['--tokens', opt('--tokens')] : []), ...(SUIT_LES_FEUILLES.includes(script) ? baseDesFeuilles : []), ...(script === 'oracle-bascule.mjs' ? optCapture : [])])];
  }
  const out = [];
  // TF-2576 : un oracle qui rend SKIP motivé « aucun objet à juger » (page sans mouvement, sans image, sans panneau de création) est un SANS OBJET
  // dit à voix haute, pas un juge indisponible : il ne fait pas tomber l'agrégat en SKIP. Sur la copie sans socle (muet), son résultat reste dans
  // la liste, pour que la comparaison des constats retrouve l'oracle des deux côtés. Tout autre SKIP de ces oracles reste un SKIP.
  const sansObjetDit = (res, motif) => res.verdict === 'SKIP' && !res.raison && (res.non_juge || []).some(n => motif.test(n));
  out.push(lancer('oracle-slop.mjs', [fichier]));
  out.push(lancer('oracle-tokens.mjs', opt('--tokens') ? [fichier, '--tokens', opt('--tokens')] : [fichier]));
  const motion = lancer('oracle-motion.mjs', [fichier, ...baseDesFeuilles]);
  if (!muet && sansObjetDit(motion, /^aucun mouvement dans le document/)) sansObjet.push('oracle-motion : SANS OBJET — aucun mouvement dans le document (ni transition, ni animation, ni token de mouvement) et aucun contrôle pressable');
  else out.push(motion);
  out.push(lancer('oracle-bascule.mjs', [fichier, ...(opt('--tokens') ? ['--tokens', opt('--tokens')] : []), ...baseDesFeuilles, ...optCapture]));
  // TF-1980 : un octet de contrôle dans la page ou une feuille de style locale (« \25F7 » lu en octal par un script).
  out.push(lancer('oracle-caracteres-controle.mjs', [fichier]));
  out.push(lancer('oracle-taste.mjs', [fichier]));
  // TF-2050 : les formes d'un fait commercial, en avertissement « à faire confirmer » (jamais un échec).
  out.push(lancer('oracle-faits-commerciaux.mjs', [fichier]));

  if (estMobile) out.push(lancer('oracle-mobile.mjs', [fichier]));
  else if (!muet) sansObjet.push(`oracle-mobile : SANS OBJET — ${MOTIF_SANS_OBJET}`);

  if (aDesImages) {
    const images = lancer('oracle-images.mjs', [fichier]);
    if (!muet && sansObjetDit(images, /^aucune image dans le document/)) sansObjet.push('oracle-images : SANS OBJET — aucune image dans le document (aucun élément <img> ni <source> dans l\'arbre de la page, ni manifeste d\'images)');
    else out.push(images);
  } else if (!muet) sansObjet.push('oracle-images : SANS OBJET — aucune image dans le document');

  if (aDesChamps) {
    // TF-2535 : une page qui ne porte que des cases, des boutons radio, des champs cachés ou des fichiers a des balises <input> sans
    // aucune saisie à juger ; oracle-saisie rend alors SKIP motivé. Ce SKIP-là est un SANS OBJET (dit à voix haute), pas un juge
    // indisponible : il ne fait pas tomber l'agrégat en SKIP. Tout autre SKIP de l'oracle reste un SKIP.
    const saisie = lancer('oracle-saisie.mjs', [fichier]);
    if (saisie.verdict === 'SKIP' && (saisie.non_juge || []).some(n => /^aucun champ de saisie dans le document/.test(n))) {
      if (!muet) sansObjet.push('oracle-saisie : SANS OBJET — aucun champ de saisie à juger dans le document (cases, boutons radio, champs cachés et fichiers ne sont pas des saisies)');
    } else out.push(saisie);
  } else if (!muet) sansObjet.push('oracle-saisie : SANS OBJET — aucun champ de saisie dans le document');

  if (aUnPanneau) {
    const panneau = lancer('oracle-panneau-tache.mjs', [fichier]);
    if (!muet && sansObjetDit(panneau, /^aucun panneau de création détecté/)) sansObjet.push('oracle-panneau-tache : SANS OBJET — aucun panneau de création ni écran qui annonce une création dans le document');
    else out.push(panneau);
  } else if (!muet) sansObjet.push('oracle-panneau-tache : SANS OBJET — aucun panneau de création balisé (data-panneau-tache / data-branche) dans le document');

  if (aUnDeclencheur) {
    out.push(lancer('oracle-declencheurs.mjs', opt('--tokens') ? [fichier, '--tokens', opt('--tokens')] : [fichier]));
  } else if (!muet) sansObjet.push('oracle-declencheurs : SANS OBJET — aucun déclencheur (bouton, lien, élément porteur de data-action/onclick) dans le document');

  if (aUneSurcouche || aUnThemeSombre) {
    out.push(lancer('oracle-surcouche.mjs', opt('--tokens') ? [fichier, '--tokens', opt('--tokens')] : [fichier]));
  } else if (!muet) sansObjet.push('oracle-surcouche : SANS OBJET — aucun composant en sur-couche (<dialog>, [popover], role="dialog") ni thème sombre déclaré dans le document');

  if (aUneActionNommee) {
    out.push(lancer('oracle-perceptibilite.mjs', opt('--tokens') ? [fichier, '--tokens', opt('--tokens')] : [fichier]));
  } else if (!muet) sansObjet.push('oracle-perceptibilite : SANS OBJET — aucune action nommée par une exigence (data-exigence) dans le document');

  // TF-2466 : les textes d'application (T4-1…T4-4 : une erreur dit sa cause et sa réparation, un état vide invite à agir, un libellé
  // dit ce que la personne contrôle) sont dus à une page d'APPLICATION — C14 de ameliore-le-design, joué avant C15, et D7 de
  // critique-le-design. Même classement que pour X7 (déclaration, marqueur de structure, --type-page), décidé une fois sur le document.
  // Une page d'application dont le fichier ne porte aucune chaîne extractible (texte rendu par script, par API) fait rendre SKIP à
  // l'oracle : l'agrégat ne tombe pas en INDÉTERMINÉ pour autant, le défaut de lecture est dit SANS OBJET et non rendu « vert ».
  if (typePage.type === 'application') {
    const textes = lancer('oracle-textes-application.mjs', [fichier]);
    if (textes.verdict === 'SKIP' && !textes.raison) {
      if (!muet) sansObjet.push('oracle-textes-application : SANS OBJET — ' + ((textes.non_juge || []).filter(n => /^aucune chaîne extraite/.test(n))[0] || 'aucune chaîne extraite du fichier')
        + '. Ce n\'est pas un PASS des textes d\'application : les chaînes rendues par un script ou venues d\'une API se jugent à part (oracle-textes-application <chaines.json>)');
    } else out.push(textes);
  } else if (!muet) {
    sansObjet.push(`oracle-textes-application : SANS OBJET — page non classée application (${typePage.type === 'editoriale' ? `déclarée éditoriale, ${typePage.source}` : 'ni déclaration, ni marqueur data-panneau-tache / data-branche / data-exigence'}) : `
      + 'ses erreurs, états vides et libellés ne sont pas jugés par T4 ; pour les juger, la déclarer (--type-page application, ou <meta name="forge-type-page" content="application">) ou jouer l\'oracle seul (--oracle textes-application)');
  }

  // TF-2888 : un juge qui lit une ressource que la page n'a pas reçue ne rend pas de verdict, il est dit non joué (constat unique ci-dessous).
  if (!muet) for (const r of out) if (suspendus.has(r.oracle)) nonJoues.add(r.oracle);
  return out.filter(r => !suspendus.has(r.oracle));
}

const resultats = passeFichier(fichierJuge).map(citerLaCible);
// TF-2888 — UN constat nommé remplace la cascade de FAIL : la cause (la ressource absente) et le remède, au lieu de cinq règles sans cause.
if (manquantes.length && !seul) {
  const liste = manquantes.map(x => x.ref).join(', ');
  resultats.push({
    oracle: 'ressources-non-integrees', domaine: 'Ressources liées de la page (feuilles de style, scripts)',
    verdict: 'SKIP', exit: 2, ecarts_durs: 0, avertissements: 0, a_confirmer: 0,
    raison: `ressources non intégrées : ${liste}`,
    findings: [{
      sev: 'bloquant', regle: 'RN1', where: cible,
      msg: `ressources non intégrées : ${manquantes.map(x => `${x.ref} (${x.raison})`).join(' ; ')}`,
      voie: 'donner l\'instance servie (--instance <url de la boucle locale>) ou son origine (--origine <url de la boucle locale>) : les chemins relatifs à la racine du site s\'y résolvent ; '
        + 'ou poser les ressources à côté de la page',
    }],
    non_juge: [
      `${[...nonJoues].sort().join(', ') || 'aucun juge applicable'} : NON JOUÉS — le verdict de ces juges se lit dans ${manquantes.map(x => x.ref).join(', ')}, que la page n'a pas reçu${rendu && feuillesAbsentes ? ' ; render_page.py (V1–V7) de même, la page se rendrait sans sa feuille' : ''} ; `
      + 'ce n\'est pas un PASS ni un FAIL de la page, elle se rejoue avec les ressources (TF-2888)',
    ],
  });
}
// TF-2432 — le code annoncé ne vaut que pour une INSTANCE servie : sans --instance, l'option n'a rien à qualifier, et le dire vaut mieux qu'un effet muet.
if (statutAttendu.code !== null && !instances.length && !seul) {
  sansObjet.push(`--statut-attendu ${statutAttendu.code} sans effet : aucune --instance fournie, aucun écran servi n'a été lu`);
}

// ── TF-0830 · ce que l'auteur n'a pas le droit de changer ne lui est pas imputé ──
// Les blocs `COMPOSANT-EMBARQUE` scellés viennent du socle et sont sous parité d'asset :
// les éditer sur place est REFUSÉ par ailleurs. Leur imputer des écarts durs rendait FAIL
// trois pages neuves et conformes (19 à 20 écarts chacune, TOUS du socle). On ne les efface
// pas pour autant : la passe complète reste la vérité, et chaque constat mis de côté est
// RENDU, nommé, avec le bloc qui le porte. Un bloc seulement DÉCLARÉ — socle absent,
// empreinte fausse, copie éditée — reste jugé comme le CSS de l'auteur.
const socle = blocsDuSocle(html);
socleExempte = { verifies: [], declares: socle.declares.map(b => ({ nom: b.nom, socle: b.socle, ...(b.origine ? { origine: b.origine } : {}), raison: b.raison })), findings: [] };
if (socle.verifies.length) {
  const tmp = path.join(os.tmpdir(), `forge-design-socle-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, neutraliser(html, socle.verifies), 'utf8');
  try {
    const sansSocle = passeFichier(tmp, { muet: true });
    // La copie sans socle vit dans un fichier temporaire : son chemin apparaît dans les
    // constats qui citent l'artefact. Le neutraliser avant de comparer, sinon un constat
    // identique des deux côtés passerait pour un constat disparu.
    const norm = s => String(s ?? '').split(tmp).join(cible);
    // L'IDENTITÉ D'UN CONSTAT NE PORTE AUCUNE POSITION (22/09/2026). Le neutraliseur garde les lignes
    // du HTML, mais la balise <style> du bloc vidé disparaît : les lignes du CSS, que l'oracle des
    // jetons cite (« ligne ~N du CSS »), se DÉCALENT pour tout ce qui suit le bloc. Le même constat
    // changeait d'identité d'une passe à l'autre, et une couleur en dur écrite par l'AUTEUR après un
    // composant du socle passait au compte du socle — effacée du verdict. Mesuré sur une page d'étude
    // du pilot : T1 sur « .find-count.zero » imputé au socle, verdict PASS. Deux constats identiques
    // restent distincts par leur NOMBRE (multiensemble ci-dessous), pas par leur position.
    const sansPosition = s => String(s ?? '').replace(/\b(ligne|line|l\.)\s*~?\s*\d+/gi, '').replace(/:\d+(:\d+)?\b/g, '');
    const cle = f => `${f.sev}|${f.regle}|${sansPosition(norm(f.msg))}|${sansPosition(norm(f.where))}`;
    for (const r of resultats) {
      const pair = sansSocle.find(x => x.oracle === r.oracle);
      if (!pair) continue;
      const restants = new Map();
      for (const f of pair.findings || []) restants.set(cle(f), (restants.get(cle(f)) || 0) + 1);
      const gardes = [];
      for (const f of r.findings || []) {
        // Un `info` ne pèse dans aucun verdict : il n'a rien à faire dans une exemption,
        // et le placeholder « sans écart » d'un oracle muet en est un.
        if (f.sev === 'info') { gardes.push(f); continue; }
        const k = cle(f);
        if (restants.get(k)) { restants.set(k, restants.get(k) - 1); gardes.push(f); continue; }
        // Présent AVEC le socle, absent SANS : c'est le socle qui le porte.
        socleExempte.findings.push({ oracle: r.oracle, ...f });
      }
      if (gardes.length === (r.findings || []).length) continue;
      r.findings = gardes;
      r.ecarts_durs = gardes.filter(f => f.sev === 'bloquant' || f.sev === 'majeur').length;
      r.avertissements = gardes.filter(f => f.sev === 'avertissement').length;
      r.exemptes_socle = (socleExempte.findings.filter(f => f.oracle === r.oracle) || []).length;
      if (r.verdict === 'FAIL' && r.ecarts_durs === 0) r.verdict = 'PASS';
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* best-effort */ }
  }
  // TF-2430 : un composant servi (feuille ou script intégré à l'origine) n'a pas de sceau, il est reconnu à son contenu : `origine` et `reconnu_par` le disent.
  socleExempte.verifies = socle.verifies.map(b => ({ nom: b.nom, socle: b.socle, empreinte: `sha256:${b.empreinte}`, ...(b.origine ? { origine: b.origine, reconnu_par: b.par } : {}) }));
}

// ── TF-1687 · l'exploitabilité au volume réel, sur l'instance alimentée seulement ──
// oracle-exploitabilite juge l'écran que l'utilisateur subit quand les données ont leur volume
// réel (TF-1654). Joué sur le fichier de conception, il ne prouverait rien : il n'entre donc dans
// la passe que sur une instance FOURNIE, hors de la passe du socle (le socle ne vit pas dans
// l'instance). Sans instance, il n'est ni lancé ni en échec : il est dit SANS OBJET, à voix haute.
if (!seul) {
  if (instances.length) {
    resultats.push(lancer('oracle-exploitabilite.mjs',
      [...instances, ...(etatConnexion ? ['--etat-connexion', etatConnexion] : []),
        ...(certificatLocal ? ['--accepter-certificat-local'] : []), ...optStatut]));
  } else if (typePage.type === 'application' && !maquette) {
    // TF-2121 — une page d'APPLICATION sans instance servie : le contrôle n'a pas eu lieu, et le dire
    // dans le non_juge laissait lire un PASS (lot Produit-86 : dix pages PASS, deux défauts à l'instance).
    resultats.push({
      oracle: 'oracle-exploitabilite', domaine: 'Écran d\'application : exploitabilité au volume réel des données',
      verdict: 'FAIL', exit: 1, ecarts_durs: 1, avertissements: 0, a_confirmer: 0,
      findings: [{
        sev: 'bloquant', regle: 'X7', where: cible,
        msg: `page d'application (${typePage.source}) jugée sans instance servie : l'exploitabilité au volume réel (oracle-exploitabilite, règles au README de la forge) n'a pas été jouée, `
          + 'et un écran jamais mesuré ne se déclare pas conforme',
        voie: 'fournir l\'instance alimentée (--instance <url|page rendue au volume réel> [--etat-connexion etat.json]) ; '
          + 'pour une maquette, qui n\'a pas d\'instance par nature : --maquette ; pour une page éditoriale : --type-page editoriale ou <meta name="forge-type-page" content="editoriale">',
      }],
      non_juge: [],
    });
  } else if (typePage.type === 'application') {
    sansObjet.push('oracle-exploitabilite : SANS OBJET — page d\'application déclarée MAQUETTE (--maquette) : aucune instance n\'existe encore. '
      + 'Ce n\'est pas un PASS de l\'exploitabilité : elle se rejoue sur l\'instance alimentée (--instance) après la première alimentation réelle');
  } else {
    sansObjet.push('oracle-exploitabilite : SANS OBJET — aucune instance alimentée fournie '
      + '(--instance <url|page rendue au volume réel> [--etat-connexion etat.json]) : l\'exploitabilité '
      + 'au volume réel ne se juge pas sur le fichier de conception, elle se rejoue après la première alimentation réelle'
      + (typePage.type === 'editoriale' ? ` — page déclarée éditoriale (${typePage.source}), le contrôle ne lui est pas dû`
        : typePage.probable ? ' — ATTENTION : la page porte un champ de saisie et un tableau, elle ressemble à une APPLICATION mais n\'est pas classée comme telle ; '
          + 'la déclarer (--type-page application, ou <meta name="forge-type-page" content="application">) pour que l\'absence d\'instance échoue'
          : ' — page non classée application (ni déclaration, ni marqueur data-panneau-tache / data-branche / data-exigence), traitée comme éditoriale'));
  }
}

// ── TF-2172 · une saisie refusée se dit sous son champ, sur l'instance servie ──
// oracle-erreurs-formulaire saisit une valeur fausse par champ, quitte le champ, tente l'envoi (les écritures sont
// interceptées) et mesure où le refus se dit. Même chemin que l'exploitabilité, pour la même raison : joué sur le
// fichier de conception il ne prouverait rien, et sans lui aucun des juges n'envoie une valeur fausse (lot Produit-86
// du 05/11/2026). Une instance sans champ éprouvable est dite SANS OBJET à voix haute — son SKIP ferait tomber
// l'agrégat en INDÉTERMINÉ sur tout écran sans formulaire.
if (!seul && instances.length) {
  const ef = lancer('oracle-erreurs-formulaire.mjs',
    [...instances, ...(etatConnexion ? ['--etat-connexion', etatConnexion] : []),
      ...(certificatLocal ? ['--accepter-certificat-local'] : []), ...optStatut]);
  if (ef.verdict === 'SKIP' && (ef.findings || []).some(f => f.regle === 'EF0' && f.sans_objet)) {
    sansObjet.push('oracle-erreurs-formulaire : SANS OBJET — aucun champ éprouvable sur l\'instance (aucun formulaire visible, ou aucun champ à contrainte ni à data-valeur-fausse) : '
      + 'aucune valeur fausse n\'a été saisie. Ce n\'est pas un PASS des erreurs de formulaire ; déclarer data-valeur-fausse sur un champ à règle du produit');
  } else {
    if (ef.verdict === 'SKIP' && !ef.raison) ef.raison = (ef.non_juge || []).slice(-1)[0] || 'non jugé';
    resultats.push(ef);
  }
}

// ── TF-2901 · les composants de la page sont-ils dessinés par la feuille de la composition ? ──
// oracle-composition compare les classes de la page aux classes que la feuille de la composition dessine (--composition, répétable : une
// feuille, une page servie ou une URL de la boucle locale). Hors de la passe du socle : une composition n'est pas un composant du socle.
// Sans --composition, il n'est ni lancé ni en échec : il est dit SANS OBJET, à voix haute, et le mode --site le répète sur chaque page.
if (!seul || seul === 'composition') {
  const compositions = args.flatMap((a, i) => (a === '--composition' && args[i + 1] ? [args[i + 1]] : []));
  if (compositions.length) {
    const r = lancer('oracle-composition.mjs', [fichierJuge, ...compositions.flatMap(c => ['--composition', c]),
      ...(opt('--classes-libres') ? ['--classes-libres', opt('--classes-libres')] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : [])]);
    if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.findings.find(f => f.regle === 'CO0') || {}).msg || 'non jugé';
    resultats.push(citerLaCible(r));
  } else if (!seul) {
    sansObjet.push('oracle-composition : SANS OBJET — aucune feuille de composition fournie (--composition <feuille.css|page servie|url>) : les composants de la page n\'ont pas été comparés à ce que la composition dessine ; '
      + 'à jouer dès qu\'une composition change, sur CHAQUE page servie (--site <url>)');
  }
}

// ── TF-2910 · la maquette suit-elle la charte graphique de l'application existante ? ──
// oracle-charte-application compare les jetons de couleur et les familles de polices de la maquette à ceux de la charte de l'application
// (--charte, répétable : feuille, page servie ou URL de la boucle locale). Consigne du porteur du 27/11/2026 : « les maquettes doivent suivre
// la charte graphique de l'application existante, sinon il est difficile de se projeter sur le résultat final une fois implémenté. »
// Sans --charte, il n'est ni lancé ni en échec : il est dit SANS OBJET, à voix haute — une maquette d'un produit déjà servi doit la passer.
if (!seul || seul === 'charte-application') {
  const chartes = args.flatMap((a, i) => (a === '--charte' && args[i + 1] ? [args[i + 1]] : []));
  if (chartes.length) {
    const r = lancer('oracle-charte-application.mjs', [fichierJuge, ...chartes.flatMap(c => ['--charte', c]),
      ...(opt('--tokens') ? ['--tokens', opt('--tokens')] : []),
      ...(opt('--dispense-charte') !== null ? ['--dispense', opt('--dispense-charte')] : []),
      ...args.flatMap((a, i) => (a === '--dispenser-charte' && args[i + 1] ? ['--dispenser', args[i + 1]] : [])),
      ...(certificatLocal ? ['--accepter-certificat-local'] : [])]);
    if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.findings.find(f => f.regle === 'CH0') || {}).msg || 'non jugé';
    resultats.push(citerLaCible(r));
  } else if (!seul) {
    sansObjet.push('oracle-charte-application : SANS OBJET — aucune charte d\'application fournie (--charte <feuille.css|page servie|url>) : ni les couleurs ni les polices de la page n\'ont été comparées à celles de l\'application servie. '
      + 'Pour la maquette d\'un produit déjà servi, ce n\'est pas un PASS : elle part de l\'interface servie et se juge contre sa charte (consigne du porteur du 27/11/2026, TF-2910)');
  }
}

// ── TF-2890 · la page est-elle fidèle à la maquette dont elle se réclame ? ──
// oracle-fidelite-maquette rend la maquette (--fidele-a, son écran choisi par son ancre) et la page à la même largeur, compare leurs régions,
// leurs composants et leur squelette de colonnes, et pose les deux captures côte à côte (planche.png, chemin au constat d'information).
// La page est passée telle que donnée, jamais sa copie autonome : le navigateur la rend avec ses ressources. Hors du mode --site : une maquette
// se compare à UNE page. Sans --fidele-a, il est dit SANS OBJET à voix haute — une page portée d'une maquette doit le passer.
if (!seul || seul === 'fidelite-maquette') {
  const maquetteSource = opt('--fidele-a');
  if (maquetteSource) {
    const r = lancer('oracle-fidelite-maquette.mjs', [cible, '--maquette', maquetteSource,
      ...(opt('--largeurs-fidelite') ? ['--largeurs', opt('--largeurs-fidelite')] : []),
      ...args.flatMap((a, i) => (a === '--admettre-ecart' && args[i + 1] ? ['--admettre', args[i + 1]] : []))]);
    if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.findings.find(f => f.regle === 'FM0') || {}).msg || 'non jugé';
    resultats.push(r);
  } else if (!seul) {
    sansObjet.push("oracle-fidelite-maquette : SANS OBJET — aucune maquette fournie (--fidele-a <maquette.html[#ecran]|url>) : la page n'a pas été comparée à une maquette. "
      + "Pour une page portée d'une maquette, ce n'est pas un PASS : elle se juge contre sa maquette, mêmes écrans à la même largeur (TF-2890)");
  }
}

// ── TF-2043 · la valeur affichée égale sa source, sur la DÉCLARATION du produit ──
// Hors de la passe du socle, pour la même raison qu'oracle-exploitabilite : la déclaration vit chez le
// produit, à côté de sa page, et un constat d'une copie temporaire ne s'impute pas à un composant du socle.
if (!seul || seul === 'valeur-affichee') {
  const declaration = opt('--valeurs-derivees') || trouverDeclaration(cible);
  if (declaration || seul) {
    const pages = instances.length ? instances : [cible];
    for (const p of pages) {
      // TF-3070 : l'instance servie se lit avec la session du lanceur (--etat-connexion), comme pour les juges du navigateur.
      const r = lancer('oracle-valeur-affichee.mjs', [p, ...(declaration ? ['--declaration', declaration] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : []), ...(instances.length ? [...optStatut, ...(etatConnexion ? ['--etat-connexion', etatConnexion] : [])] : [])]);
      if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.findings.find(f => f.regle === 'VA0') || {}).msg || 'non jugé';
      resultats.push(r);
    }
  } else {
    sansObjet.push(`oracle-valeur-affichee : SANS OBJET — aucune déclaration de valeurs dérivées (${NOM_DECLARATION} voisin de la page, ou `
      + '--valeurs-derivees <fichier>) : aucune version, environnement ou date affichés n\'a été comparé à sa source');
  }
}

// ── TF-2050 · les faits commerciaux de chaque instance SERVIE ──
// La passe du fichier a déjà lu la cible. Une instance (URL, ou page rendue au volume réel) porte les
// vrais avis, les vrais prix : elle est lue aussi. Une instance illisible rend SKIP, dit à voix haute.
if (!seul || seul === 'faits-commerciaux') {
  for (const i of instances) {
    // TF-3070 : l'instance servie se lit avec la session du lanceur (--etat-connexion) : sans elle, l'oracle recevait la page publique (RT-137, 05/12/2026).
    const r = lancer('oracle-faits-commerciaux.mjs', [i, ...(certificatLocal ? ['--accepter-certificat-local'] : []), ...optStatut, ...(etatConnexion ? ['--etat-connexion', etatConnexion] : [])]);
    if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.findings.find(f => f.regle === 'FC0') || {}).msg || 'non jugé';
    resultats.push(r);
  }
}

// ── TF-3075 · la bascule sombre de chaque instance SERVIE ──
// La passe du fichier juge la page déposée ; une capture dont les scripts sont ôtés (sans aucun script) y rendait B-T2 et B-T3 en bloquant, pour une
// bascule qui marche quand elle est servie (RT-139 de Produit-82). Avec une instance de la boucle locale, le fichier est jugé en capture (--capture :
// B-T2 et B-T3 suspendues SEULEMENT s'il ne porte aucun script, dites non jugées) et la bascule se joue ICI, sur la page telle que l'instance la sert,
// ses scripts et feuilles de la même origine intégrés. Une bascule sans écouteur sur la page servie reste refusée en B-T2 ; une instance illisible
// rend SKIP motivé, jamais un PASS.
if (!seul || seul === 'bascule') {
  for (const i of instancesServies) {
    const r = lancer('oracle-bascule.mjs', [i, ...(opt('--tokens') ? ['--tokens', opt('--tokens')] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : []),
      ...optStatut, ...(etatConnexion ? ['--etat-connexion', etatConnexion] : [])]);
    if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.non_juge || []).find(n => /^page servie non jugée/.test(n)) || 'non jugé';
    resultats.push(r);
  }
}

// D-108 (b) — la fluidité se joue dans un navigateur, hors de la passe du socle (le socle ne l'anime pas) :
// comme l'exploitabilité, elle n'entre qu'une fois. Mesure impossible ⇒ SKIP motivé, qui rend le point
// d'entrée indéterminé : jamais un PASS sur une durée d'image que personne n'a mesurée.
if (!seul) {
  if (aUneAnimationWebgl || args.includes('--fluidite')) {
    resultats.push(lancer('oracle-fluidite.mjs', [cible]));
  } else {
    sansObjet.push('oracle-fluidite : SANS OBJET — aucun canevas WebGL animé (getContext webgl + requestAnimationFrame) lisible dans le document ; '
      + 'une page dont le moteur 3D est embarqué ailleurs se juge avec --fluidite');
  }
}

// ── TF-2956 · la couleur d'une série contre son fond ──
// 31 couleurs de séries sous 3:1 passaient toutes les critiques le 28/11/2026 : aucun juge ne lisait la couleur d'un graphique. Elle se
// MESURE AU RENDU (couleur calculée, fond effectif, deux thèmes) : sur la page rendue par --rendu, sur chaque --instance servie, ou seule
// (--oracle contraste-series). Hors de la passe du socle, comme l'exploitabilité : un navigateur, pas un fichier. Sans rendu ni instance,
// il n'est ni lancé ni en échec : il est dit SANS OBJET à voix haute. Une page sans série déclarée ni reconnue est dite SANS OBJET aussi.
if (!seul || seul === 'contraste-series') {
  const cibleSeries = instances.length ? instances : (rendu || seul ? [fichierJuge] : []);
  if (cibleSeries.length) {
    const r = lancer('oracle-contraste-series.mjs', [...cibleSeries,
      ...(etatConnexion && instances.length ? ['--etat-connexion', etatConnexion] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : [])]);
    const sansSerie = (r.non_juge || []).find(n => /^aucune série à juger/.test(n));
    if (r.verdict === 'SKIP' && !r.raison && sansSerie) {
      if (!seul) sansObjet.push(`oracle-contraste-series : SANS OBJET — ${sansSerie}`);
      else resultats.push(citerLaCible({ ...r, raison: sansSerie }));
    } else {
      if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.non_juge || []).slice(-1)[0] || 'non jugé';
      resultats.push(citerLaCible(r));
    }
  } else {
    sansObjet.push('oracle-contraste-series : SANS OBJET — ni --rendu ni --instance : la couleur d\'une série se mesure sur la page rendue (couleur calculée contre son fond effectif, thèmes clair et sombre), '
      + 'jamais sur le fichier ; un graphique dont la page ne fait pas rendre ses séries n\'a pas été mesuré (ajouter --rendu ou --instance <url>)');
  }
}

// ── TF-3017 · deux contrôles d'une même ligne ou carte ne mènent pas au même effet ──
// Le 02/12/2026, un sélecteur de rôle a été ajouté sur chaque ligne d'une page de gestion des identités, alors que le bouton « Accorder Opérateur »
// de la même ligne changeait déjà le rôle : 3 parcours e2e, 2 tests ciblés et la critique d'implémentation étaient au vert, le porteur l'a vu à la
// première capture. C15 juge qu'un même libellé mène à la même cible ; la réciproque (une même cible atteinte par deux contrôles) n'était jugée nulle
// part. L'effet se LIT AU RENDU (formulaires, valeur choisie d'un sélecteur, liens, attributs déclaratifs) : sur la page rendue par --rendu, sur chaque
// --instance servie, ou seul (--oracle effets-controles). Hors de la passe du socle, comme l'exploitabilité : un navigateur, pas un fichier. Sans rendu
// ni instance, il n'est ni lancé ni en échec : il est dit SANS OBJET à voix haute. Une page sans ligne ni carte à deux contrôles est dite SANS OBJET aussi.
if (!seul || seul === 'effets-controles') {
  const cibleEffets = instances.length ? instances : (rendu || seul ? [fichierJuge] : []);
  if (cibleEffets.length) {
    const r = lancer('oracle-effets-controles.mjs', [...cibleEffets,
      ...(etatConnexion && instances.length ? ['--etat-connexion', etatConnexion] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : []),
      ...(instances.length ? optStatut : [])]);
    const sansLigne = (r.non_juge || []).find(n => /^aucune ligne ni carte à juger/.test(n));
    if (r.verdict === 'SKIP' && !r.raison && sansLigne) {
      if (!seul) sansObjet.push(`oracle-effets-controles : SANS OBJET — ${sansLigne}`);
      else resultats.push(citerLaCible({ ...r, raison: sansLigne }));
    } else {
      if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.non_juge || []).slice(-1)[0] || 'non jugé';
      resultats.push(citerLaCible(r));
    }
  } else {
    sansObjet.push('oracle-effets-controles : SANS OBJET — ni --rendu ni --instance : l\'effet des contrôles d\'une ligne ou d\'une carte se lit sur la page rendue (formulaires, valeur choisie d\'un sélecteur, liens, attributs déclaratifs), '
      + 'jamais sur le fichier ; deux contrôles d\'une même ligne qui mènent au même effet n\'ont pas été cherchés (ajouter --rendu ou --instance <url>)');
  }
}

// ── TF-3043 · la navigation servie : des liens vers des pages, et la liste de la maquette ──
// Le 03/12/2026, un badge d'état inerte (« Mise en service 0/3 ») a vécu 7 jours comme entrée du volet de navigation d'une page reprise d'une maquette, entre
// deux liens ; la maquette le plaçait dans l'inspecteur. render_page, oracle-exploitabilite et la comparaison des 6 écrans à la maquette étaient au vert :
// aucun juge ne lisait la LISTE des entrées d'une navigation. Elle se lit sur la page RENDUE (une navigation bâtie par script n'est pas dans le fichier) : sur
// la page rendue par --rendu, sur chaque --instance servie, sur la page qu'une comparaison à la maquette (--fidele-a) juge, ou seul (--oracle navigation-servie).
// Hors de la passe du socle, comme l'exploitabilité : un navigateur, pas un fichier. --fidele-a fournit la maquette dont la liste est comparée ; sans elle, la
// comparaison n'a pas lieu et le non_juge le dit. Sans rendu, instance ni maquette, ou sans navigation reconnue, il est dit SANS OBJET à voix haute.
if (!seul || seul === 'navigation-servie') {
  const maquetteNav = opt('--fidele-a');
  const cibleNav = instances.length ? instances : (rendu || seul || maquetteNav ? [fichierJuge] : []);
  if (cibleNav.length) {
    const r = lancer('oracle-navigation-servie.mjs', [...cibleNav,
      ...(maquetteNav ? ['--maquette', maquetteNav] : []),
      ...args.flatMap((a, i) => (a === '--admettre-entree' && args[i + 1] ? ['--admettre-entree', args[i + 1]] : [])),
      ...(etatConnexion && instances.length ? ['--etat-connexion', etatConnexion] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : []),
      ...(instances.length ? optStatut : [])]);
    const sansNavigation = (r.non_juge || []).find(n => /^aucune navigation à juger/.test(n));
    if (r.verdict === 'SKIP' && !r.raison && sansNavigation) {
      if (!seul) sansObjet.push(`oracle-navigation-servie : SANS OBJET — ${sansNavigation}`);
      else resultats.push(citerLaCible({ ...r, raison: sansNavigation }));
    } else {
      if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.non_juge || []).slice(-1)[0] || 'non jugé';
      resultats.push(citerLaCible(r));
    }
  } else {
    sansObjet.push('oracle-navigation-servie : SANS OBJET — ni --rendu, ni --instance, ni --fidele-a : la liste des entrées d\'une navigation se lit sur la page rendue (un texte ou un badge posé entre deux liens, un lien sans adresse), '
      + 'jamais sur le fichier ; les entrées de la navigation n\'ont pas été jugées (ajouter --rendu ou --instance <url>, et --fidele-a <maquette> pour les comparer à la maquette)');
  }
}

// ── TF-3152 · les en-têtes et barres de navigation, à TOUTES les largeurs de 1024 à 1600 px ──
// Le 07/12/2026, un en-tête débordait de 1208 à 1320 px sur 9 rôles d'une application, alors que la critique, à sa grille de rendu (3840, 2560, 1920, 1440, 1024,
// 768, 390), le jugeait PASS : un défaut qui ne vit qu'entre deux largeurs de la grille n'existe pas pour elle ; au-dessus, le même en-tête se comprimait (666 px de
// haut, logo à 40 px) sans qu'aucun juge le relève. La grille ne bouge pas (une largeur de plus est un PNG de plus à versionner) : ce juge balaie, en plus, les
// en-têtes et les barres de navigation, de 1024 à 1600 px par pas de 16 px (`--pas-balayage`, de 8 à 16), dans un seul navigateur. Il se joue sur la page rendue par
// --rendu, sur chaque --instance servie, ou seul (--oracle entete-balayage) ; sinon, ou sans en-tête reconnu, il est dit SANS OBJET à voix haute.
if (!seul || seul === 'entete-balayage') {
  const cibleEntete = instances.length ? instances : (rendu || seul ? [fichierJuge] : []);
  if (cibleEntete.length) {
    const r = lancer('oracle-entete-balayage.mjs', [...cibleEntete,
      ...(opt('--pas-balayage') ? ['--pas', opt('--pas-balayage')] : []),
      ...(etatConnexion && instances.length ? ['--etat-connexion', etatConnexion] : []), ...(certificatLocal ? ['--accepter-certificat-local'] : []),
      ...(instances.length ? optStatut : [])]);
    const sansEntete = (r.non_juge || []).find(n => /^aucun en-tête à juger/.test(n));
    if (r.verdict === 'SKIP' && !r.raison && sansEntete) {
      if (!seul) sansObjet.push(`oracle-entete-balayage : SANS OBJET — ${sansEntete}`);
      else resultats.push(citerLaCible({ ...r, raison: sansEntete }));
    } else {
      if (r.verdict === 'SKIP' && !r.raison) r.raison = (r.non_juge || []).slice(-1)[0] || 'non jugé';
      resultats.push(citerLaCible(r));
    }
  } else {
    sansObjet.push('oracle-entete-balayage : SANS OBJET — ni --rendu ni --instance : la tenue d\'un en-tête entre deux largeurs de la grille se mesure sur la page rendue (fenêtre redimensionnée de 1024 à 1600 px), '
      + 'jamais sur le fichier ; les en-têtes et barres de navigation n\'ont pas été balayés (ajouter --rendu ou --instance <url>)');
  }
}

if (rendu) resultats.push(...lancerRendu(fichierJuge, { sansPage: feuillesAbsentes, cibleRendu: fichierRendu }).map(citerLaCible));

// ── TF-3070 · l'état de connexion atteint chaque oracle de la version servie, ou l'oracle se déclare HORS SESSION ──
// Avec --etat-connexion : les cinq juges du navigateur (exploitabilité, erreurs de formulaire, contraste des séries, effets des contrôles, navigation),
// faits-commerciaux et valeur-affichee (par les cookies de l'état) le reçoivent. Les trois qui lisent une SOURCE donnée par adresse (composition,
// charte de l'application, maquette de --fidele-a) ne le reçoivent pas : une source servie derrière une connexion y serait lue en page publique ; ils
// se déclarent hors session, à voix haute, plutôt que de laisser croire que la session les a atteints.
const horsSession = etatConnexion ? [
  ['composition', 'oracle-composition', args.flatMap((a, i) => (a === '--composition' ? [args[i + 1]] : []))],
  ['charte-application', 'oracle-charte-application', args.flatMap((a, i) => (a === '--charte' ? [args[i + 1]] : []))],
  ['fidelite-maquette', 'oracle-fidelite-maquette', opt('--fidele-a') ? [opt('--fidele-a')] : []],
].filter(([court]) => !seul || seul === court)
  .map(([, nom, sources]) => [nom, sources.filter(s => /^https?:\/\//i.test(String(s || '')))])
  .filter(([, sources]) => sources.length)
  .map(([nom, sources]) => `${nom} : HORS SESSION — la source ${sources.join(', ')} est lue SANS l'état de connexion ${etatConnexion} (--etat-connexion ne l'atteint pas cet oracle) : une source derrière une connexion y serait lue en page publique (TF-3070)`) : [];

// ── Ce que cet orchestrateur ne couvre pas, et qui reste dû ────────────────
const nonJuge = [
  ...new Set(resultats.flatMap(r => r.non_juge)),
  ...sansObjet,
  ...horsSession,
  ...(LARGEUR_UNIQUE !== null ? [
    `grille de rendu RÉDUITE à ${LARGEUR_UNIQUE} px (--largeur-unique, TF-3064) : les largeurs ${LARGEURS_NON_RENDUES.join(', ')} px ne sont PAS rendues, V1–V7 ne sont jugés qu'à ${LARGEUR_UNIQUE} px ; `
    + 'ce n\'est valable que pour un écran dont la structure n\'a pas changé depuis son dernier rendu complet, et ce n\'est pas un PASS de la grille entière',
  ] : []),
  ...(rendu ? [] : [
    'rendu réel (V1–V7) — render_page.py de digit-ai-page-html, 5 breakpoints × 2 thèmes : NON LANCÉ par cet orchestrateur',
    'accessibilité structurelle — oracle-a11y.py de quality-oracles : NON LANCÉ par cet orchestrateur',
  ]),
  ...(autonomie.declenche ? [
    `page capturée rendue AUTONOME avant les oracles (TF-2309) : ${autonomie.integrees.filter(x => x.type === 'style').length} feuille(s) de style et `
    + `${autonomie.integrees.filter(x => x.type === 'script').length} script(s) intégrés (${autonomie.integrees.map(x => x.ref).join(', ')}), lus à côté du fichier ou à l'origine ${origine ? `${origine}${origineInstance ? ' (celle de --instance, TF-2888)' : ''}` : 'déclarée dans la page'} ; `
    + 'les images, les @import et les imports relatifs d\'un module ne sont pas intégrés'
    + (autonomie.notes.length ? ` — ${autonomie.notes.join(' ; ')}` : ''),
  ] : []),
  // TF-3089 — ce que la copie de rendu a reçu de la charte typographique de la page, et ce qu'elle mesure faute de l'avoir reçu.
  ...(rendu && autonomie.polices.integrees.length ? [
    `${autonomie.polices.integrees.length} fichier(s) de police déclaré(s) par la page, lus à la boucle locale et posés en data: dans la copie que le RENDU mesure (TF-3089 ; `
    + `${autonomie.polices.integrees.map(x => `${x.ref.replace(/^https?:\/\/[^/]+/i, '')} ${x.octets} o`).join(', ')}) : `
    + 'les largeurs de la copie sont celles de la police de la page, comme sur la page servie ; les oracles statiques lisent la copie sans ces blobs',
  ] : []),
  ...(rendu && autonomie.polices.non_integrees.length ? [
    `${autonomie.polices.non_integrees.length} fichier(s) de police déclaré(s) par la page NON intégré(s) à la copie (${autonomie.polices.non_integrees.map(x => `${x.ref} : ${x.raison}`).join(' ; ')}) : `
    + 'la copie rendue peut les mesurer avec une POLICE DE REPLI — V1, L2 et les largeurs de colonnes y peuvent différer de la page servie (TF-3089) ; '
    + 'un rendu de la page servie elle-même (render_page.py sur l\'adresse de l\'instance) tranche',
  ] : []),
  ...(feuillesLieesLues.length && !seul ? [
    `${feuillesLieesLues.length} feuille(s) liée(s) locale(s) lue(s) à côté de la page (${feuillesLieesLues.map(x => x.ref).join(', ')}) par oracle-motion et oracle-bascule SEULEMENT (TF-2810, TF-2811) : `
    + 'oracle-slop, oracle-tokens, oracle-taste, oracle-mobile, oracle-panneau-tache, oracle-declencheurs, oracle-surcouche et oracle-perceptibilite jugent la page SANS elle(s) — NON MESURÉ pour ces juges ; '
    + 'pour qu\'ils la lisent, la feuille se pose en <style> dans la page',
  ] : []),
  ...(autonomie.non_integrees.length ? [
    `${autonomie.non_integrees.length} ressource(s) liée(s) NON intégrée(s), la page est jugée sans elle(s) : `
    + autonomie.non_integrees.map(x => `${x.ref} (${x.raison})`).join(' ; '),
  ] : []),
  'parcours de bout en bout (C13) — trace à produire à la main, voir references/criteres-sortie.md',
  ...(socleExempte && socleExempte.verifies.length ? [
    `conformité de ${socleExempte.verifies.length} composant(s) embarqué(s) du socle `
    + `(${socleExempte.verifies.map(b => b.nom).join(', ')}) : NON JUGÉE ici — ${socleExempte.verifies.every(b => b.origine) ? 'contenu confronté à la source' : 'sceau vérifié contre la source'}, `
    + `${socleExempte.findings.length} constat(s) mis à leur compte et listés dans socle_exempte. `
    + (socleExempte.verifies.some(b => b.origine)
      ? `${socleExempte.verifies.filter(b => b.origine).length} d'entre eux, servis en feuille ou script liés (${socleExempte.verifies.filter(b => b.origine).map(b => b.origine).join(', ')}), `
        + 'sont reconnus à leur CONTENU, identique à la source du socle installée, faute de sceau (TF-2430). '
      : '')
    + 'Leur correction relève du socle et se propage par R-47, pas de l\'auteur de la page',
  ] : []),
  ...(socleExempte ? socleExempte.declares.map(b => (b.origine
    ? `composant du socle servi « ${b.nom} » (${b.origine}) NON reconnu (${b.raison}) : aucune exemption`
    : `bloc COMPOSANT-EMBARQUE « ${b.nom} » DÉCLARÉ mais non vérifié (${b.raison}) : jugé comme le CSS de l'auteur, aucune exemption`)) : []),
];

const echecs = resultats.filter(r => r.verdict === 'FAIL');
const skips = resultats.filter(r => r.verdict === 'SKIP');

if (!jsonOnly) {
  const largeurs = LARGEURS_RENDU.split(',');
  process.stderr.write(`\n  grille de rendu (${largeurs.length} largeurs) : `
    + largeurs.map(w => (Number(w) === LARGEUR_CONCEPTION ? `${w}*` : w)).join(' / ')
    + ` px — * = largeur de conception (Full HD, E5)`
    + (LARGEUR_UNIQUE !== null ? ` — RÉDUITE à ${LARGEUR_UNIQUE} px (--largeur-unique), les autres largeurs ne sont pas rendues` : '')
    + (rendu ? '' : ' — NON LANCÉE ici (ajouter --rendu)') + '\n');
  for (const r of resultats) {
    process.stderr.write(`  ${r.verdict.padEnd(4)} ${r.oracle}` +
      (r.verdict === 'SKIP' ? ` — ${r.raison}` : ` — ${r.ecarts_durs} dur(s), ${r.avertissements} avert.`
        + (r.exemptes_socle ? `, ${r.exemptes_socle} au compte du socle` : '')) + '\n');
    // TF-2050 : un fait « à faire confirmer » ne se résume pas à un compte — ses lignes sont écrites ici,
    // bornées à 12 par juge avec le total dit, le JSON gardant tout.
    const aConfirmer = (r.findings || []).filter(f => f.a_confirmer);
    for (const f of aConfirmer.slice(0, 12)) process.stderr.write(`         ? ${f.regle} · ${f.where} · « ${f.texte} » — à faire confirmer\n`);
    if (aConfirmer.length > 12) process.stderr.write(`         ? … et ${aConfirmer.length - 12} autre(s) sur ${aConfirmer.length} : voir findings[] du JSON\n`);
    // TF-1860 : un refus qui porte son remède (`voie`) le dit ici, une fois par remède — le produit
    // ne lit pas toujours le JSON, et n'a pas à deviner qu'une exemption existe.
    const voies = new Set();
    for (const f of (r.findings || [])) {
      if (!f.voie || !(f.sev === 'bloquant' || f.sev === 'majeur') || voies.has(f.voie)) continue;
      voies.add(f.voie);
      process.stderr.write(`         ↳ ${f.regle} : ${f.voie}\n`);
    }
  }
  for (const s of sansObjet) process.stderr.write(`  —    ${s}\n`);
  if (socleExempte && socleExempte.verifies.length) {
    process.stderr.write(`  socle  ${socleExempte.verifies.map(b => b.nom).join(', ')} — ${socleExempte.verifies.every(b => b.origine) ? 'contenu identique à la source' : 'sceau vérifié'}, `
      + `${socleExempte.findings.length} constat(s) hors du verdict (correction chez le socle)\n`);
  }
  // TF-2050 : un PASS qui porte des faits à confirmer ne se lit pas comme un PASS sans reste.
  const totalAConfirmer = resultats.reduce((n, r) => n + (r.a_confirmer || 0), 0);
  if (totalAConfirmer) process.stderr.write(`\n  ${totalAConfirmer} fait(s) commercial(aux) à FAIRE CONFIRMER par le produit (avertissement, pas un échec) — véracité non jugée\n`);
  process.stderr.write(echecs.length ? `\nFAIL — ${echecs.length} oracle(s) en échec\n`
    : skips.length ? `\nINDÉTERMINÉ — ${skips.length} oracle(s) non exécuté(s)\n`
    : '\nPASS — tous les oracles applicables sont verts\n');
}

if (echecs.length) sortir('FAIL', resultats, nonJuge, 1);
if (skips.length) sortir('SKIP', resultats, nonJuge, 2);
sortir('PASS', resultats, nonJuge, 0);
