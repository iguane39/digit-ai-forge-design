#!/usr/bin/env node
// self-test — verrou de non-régression des oracles de la forge design.
// Chaque oracle est rejoué sur sa fixture verte (doit PASS, exit 0) et sa
// fixture rouge (doit FAIL, exit 1, et déclencher TOUTES ses règles).
// À rejouer après toute modification d'un oracle ou de lib/.
//
// Usage : node self-test.mjs   ·   exit 0 = tout vert, 1 = régression.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detecterOutillageRendu } from './lib/rendu.mjs';
import { trouverFfprobe } from './lib/ffprobe.mjs';

const ici = path.dirname(fileURLToPath(import.meta.url));
const fx = f => path.join(ici, 'fixtures', f);
const skill = f => path.join(ici, '..', 'skills', 'ameliore-le-design', 'scripts', f);

// TF-3000 — run-oracles-design reprend le PASS d'une page dont l'empreinte n'a pas bougé. Cette recette rejoue les MÊMES pages sous des
// variables d'environnement qui changent le jugement sans changer l'empreinte (faux render_page, délais) et compte des lancements : elle
// coupe le cache de verdicts pour tous ses enfants. Le cache a son propre verrou, self-test-verdict-repris.mjs, joué plus bas avec son dossier.
process.env.FORGE_DESIGN_CACHE = 'off';

// Contrat JSON par défaut : celui des oracles .mjs de la forge.
const CONTRAT_MJS = ['oracle', 'domaine', 'artefact', 'verdict', 'findings', 'non_juge'];
// check_maquette.py est un contrôle de parcours, pas un oracle de domaine : son
// contrat de sortie nomme l'outil et le fichier, et ses findings portent un
// « critere » là où les oracles portent une « regle ».
const CONTRAT_PY = ['outil', 'fichier', 'verdict', 'findings', 'non_juge'];
// run-oracles-design agrège : ses constats vivent dans oracles[].findings.
const CONTRAT_AGREGATEUR = ['orchestrateur', 'racine', 'artefact', 'verdict', 'oracles', 'non_juge'];

function pythonDisponible() {
  for (const candidat of ['python', 'python3']) {
    const r = spawnSync(candidat, ['--version'], { encoding: 'utf8' });
    if (!r.error && r.status === 0) return candidat;
  }
  return null;
}
const PYTHON = pythonDisponible();

const CAS = [
  {
    // TF-0494 (22/08) — sur DIX-SEPT points de correction recus en une fois, seize ont ete traites ;
    // le dix-septieme n'a ete decouvert que parce que le client l'a redemande. Le skill decrivait la
    // boucle de controle du LIVRABLE, jamais le suivi de ce qui avait ete DEMANDE. La rouge porte les
    // trois defauts a la fois : un compte annonce qui ne colle pas (D2, le defaut du 22/08 en une
    // soustraction), une preuve creuse (D3), une ligne sans preuve (D1). La verte porte en plus un
    // point NON TRAITE et declare — un reste honnete n'est pas un defaut, un reste muet en est un.
    oracle: 'oracle-liste-demande.mjs',
    regles: ['D1', 'D2', 'D3'],
    verte: [fx('liste-demande-verte.md')],
    rouge: [fx('liste-demande-rouge.md')],
  },
  {
    // TF-1940 (21/10/2026) — LA PROMESSE CITE LA DEMANDE, ET UN MODELE DESIGNE SE JOUE. Demande, mot
    // pour mot : « Un selecteur de calendrier, comme pour la reservation, regle par defaut sur les 3
    // prochaines semaines, qui peut etre modifie pour selectionner une semaine en particulier ». La
    // reservation choisit une arrivee puis un depart ; la refonte a selectionne la semaine entiere du
    // jour clique. La promesse resumait (« semaine au choix ») et l'a jugee tenue. La rouge est ce cas
    // reel : une ligne resumee sans citation (D4) et une ligne citee dont le « comme pour la
    // reservation » ne nomme aucun critere de comparaison (D5). La verte joue le remede que les
    // messages prescrivent (citation + critere comparant le meme geste sur le modele et le livrable)
    // et declare un AJOUT, que D4 n'exige pas de citer.
    oracle: 'oracle-liste-demande.mjs',
    regles: ['D4', 'D5'],
    verte: [fx('liste-demande-modele-verte.md')],
    rouge: [fx('liste-demande-modele-rouge.md')],
  },
  {
    // TF-0578 (25/08) — LA PAGE DIT-ELLE LA MEME CHOSE QUE L'OFFRE ? Une une promettait « votre
    // produit, LIVRE avec ses preuves » quand les six services du MEME RUN disaient « vos equipes
    // executent les oracles SANS NOUS ». Aucun oracle ne l'a vu : tous jugent la page ISOLEMENT.
    // Celui-ci lit un SECOND artefact et compare QUI TRAVAILLE — le sujet du verbe d'action, pas
    // la simple presence d'un pronom. « Votre produit, LIVRE » contient « votre » et pourtant le
    // client n'y fait rien : il possede, c'est le fournisseur qui livre.
    oracle: 'oracle-coherence-promesse.mjs',
    // P3 SEULE au harnais, et le motif compte : P1 (cadrage sans promesse) et P2 (page sans
    // titre) sont des CONDITIONS D'ENTREE, pas des defauts cumulables — P1 empeche meme P3
    // d'etre evaluee. Une rouge qui les declencherait toutes n'existe pas. Elles sont jouees
    // par le `--self-test` de l'oracle, qui porte 7 cas dont ces deux bornes.
    regles: ['P3'],
    verte: [fx('promesse-page-verte.html'), '--cadrage', fx('promesse-cadrage.md')],
    rouge: [fx('promesse-page-rouge.html'), '--cadrage', fx('promesse-cadrage.md')],
  },
  {
    // TF-0483 (23/08) — LA BARRE EST DEHORS. Une direction artistique a passé TOUS les oracles de
    // cette forge au vert et a été rejetée EN BLOC par le commanditaire : « ça ne présente rien et
    // ça ne donne pas du tout envie ». Un tour complet conception+design perdu. Les oracles jugent
    // la discipline INTERNE ; aucun ne peut dire « ce n'est pas désirable pour la cible ». Cet
    // oracle ne juge pas le beau non plus : il exige que l'ENTRANT EXISTE (relevé daté, sourcé,
    // tranché) et que le GATE HUMAIN ait eu lieu SUR CAPTURES — le commanditaire arbitre des
    // images, pas une description. La rouge est le relevé tel qu'il se fait sans exigence : trois
    // noms sans ce qu'on en retient, rien d'écarté, un arbitrage décrit au lieu d'être soumis.
    oracle: 'oracle-barre-externe.mjs',
    regles: ['B2', 'B3', 'B4'],
    verte: [fx('barre-externe-verte.md')],
    rouge: [fx('barre-externe-rouge.md')],
  },
  {
    oracle: 'oracle-slop.mjs',
    regles: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10'],
    verte: [fx('slop-verte.html')],
    rouge: [fx('slop-rouge.html')],
  },
  {
    // Verrou du trou decouvert au run bout-en-bout : tout le slop est porte par
    // des gabarits JS. Un oracle aveugle au rendu dynamique renverrait PASS.
    oracle: 'oracle-slop.mjs',
    regles: ['S6', 'S7', 'S10'],
    verte: [fx('slop-verte.html')],
    rouge: [fx('slop-runtime-rouge.html')],
  },
  {
    // TF-2701 (constat du 15/11/2026, factory-digit-ai-fr) — S6 prenait pour un emoji la flèche « ↔ » du nom
    // exact d'un service du catalogue (« Réconcilier (Gold ↔ modèle sémantique) ») : 2 pages refusées à tort,
    // à arbitrer à la main. Les flèches typographiques (U+2190 à U+21FF), ©, ® et ™ s'affichent en texte ;
    // seule la sélection d'emoji explicite (U+FE0F) ou un vrai pictogramme en fait un emoji. La verte porte
    // ces signes nus et doit PASSER ; la rouge porte les mêmes avec U+FE0F, plus ➡️ et 🚀, et reste refusée.
    oracle: 'oracle-slop.mjs',
    regles: ['S6'],
    verte: [fx('slop-s6-verte.html')],
    rouge: [fx('slop-s6-rouge.html')],
  },
  {
    oracle: 'oracle-tokens.mjs',
    regles: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'],
    verte: [fx('tokens-verte.html')],
    rouge: [fx('tokens-rouge.html')],
  },
  {
    // TF-2955 (décision R-58 du 01/12/2026) — la négation du thème sombre est un bloc CLAIR. `:root[data-theme="light"]:not([data-theme=dark])`
    // porte « dark » dans son sélecteur : T4 le lisait comme un bloc sombre et déclarait chaque jeton « défini en sombre seulement ».
    // La verte pose le clair en négation, le sombre en [data-theme="dark"], parité complète : PASS. La rouge est sa jumelle privée d'UN jeton
    // sombre (--signal) : T4 bloquant « défini en clair mais absent du thème sombre », ce qui prouve que le bloc en négation est lu en clair.
    oracle: 'oracle-tokens.mjs',
    regles: ['T4'],
    verte: [fx('tokens-t4-negation-verte.html')],
    rouge: [fx('tokens-t4-negation-rouge.html')],
  },
  {
    // TF-1123 (mesuré le 14/09/2026 sur Produit-62, RD-18) — T1 cherchait des couleurs
    // littérales dans la valeur ENTIÈRE d'une déclaration sans écarter l'intérieur d'un
    // var() : le REPLI d'un var(--jeton, <repli>) comptait comme une couleur en dur, alors
    // qu'il n'est jamais la couleur appliquée. Un bloquant tombait sur la forme même que la
    // règle réclame (« passer par var(--token) ») ; le seul geste qui l'éteignait était de
    // SUPPRIMER le repli. Les deux fixtures ne diffèrent QUE par la présence du var()
    // autour des mêmes couleurs : la verte passe, la rouge (couleurs nues, hors var()) reste
    // bloquante — la règle n'est pas désarmée.
    oracle: 'oracle-tokens.mjs',
    regles: ['T1'],
    verte: [fx('tokens-t1-repli-verte.html')],
    rouge: [fx('tokens-t1-repli-rouge.html')],
  },
  {
    // TF-0276 : preuve dédiée du PÉRIMÈTRE de T5. Le produit cartésien
    // texte-* × fond-* sortait --texte-sur-accent en FAIL 1.0:1 sur --fond —
    // une paire qu'aucune règle ne pose — tout en restant AVEUGLE à la vraie
    // paire (--texte-sur-accent sur --accent). Les deux fixtures ne diffèrent
    // que par la valeur de --accent : la verte le garde sombre (le blanc y
    // tient), la rouge le passe en teinte claire (1.54:1). Le seuil de 4.5:1
    // est intact ; seul l'appariement a changé.
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-t5-verte.html')],
    rouge: [fx('tokens-t5-rouge.html')],
  },
  {
    // TF-0427 (lot Produit-05, 21/08) : une paire dont le texte est HÉRITÉ DE L'AMBIANCE (barre de
    // répartition sur --accent, sans texte) est un AVERTISSEMENT, plus un majeur — la vérité
    // est au rendu (V2). La verte porte cette paire présumée (1.9:1) et doit PASSER ; la rouge
    // reste celle de TF-0276 : une paire POSÉE par la même règle sous 4.5:1 échoue toujours.
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-t5-herite.html')],
    rouge: [fx('tokens-t5-rouge.html')],
  },
  {
    // TF-1057 (mesuré le 11/09 sur Produit-62, RD-16) : un bloc @media print redéclarant
    // `:root, :root[data-theme="dark"] { --bg:#FFFFFF; }` était lu comme le fond du thème
    // SOMBRE (le sélecteur porte « dark »), et confrontait l'encre sombre réelle à ce blanc
    // d'impression — 1.39:1 et 1.22:1 mesurés, faux positifs sur toute page correctement
    // contrastée. Les deux fixtures portent le MÊME bloc print ; seule la rouge porte, en
    // plus, un vrai défaut de thème sombre (--c-blue-fg à 2.17:1), pour prouver que le bloc
    // print n'est pas un prétexte pour taire un défaut réel.
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-print-verte.html')],
    rouge: [fx('tokens-print-rouge.html')],
  },
  {
    // TF-1058 (mesuré le 11/09 sur Produit-62, RD-17) : EST_SURFACE confond toute surface
    // nommée -bg avec une surface SUSCEPTIBLE DE PORTER UN FOCUS, remplissage de badge de
    // statut compris (20px de haut, jamais focusable) — un simple RENOMMAGE du jeton faisait
    // disparaître les 12 constats sans qu'une couleur change. Les deux fixtures ne diffèrent
    // QUE par la présence de --surfaces-hors-focus : la rouge ne la déclare pas et reste jugée
    // PAR DÉFAUT (1.45:1 mesuré) ; la verte la déclare et PASSE — l'exemption est la
    // déclaration, jamais le nom du jeton.
    oracle: 'oracle-tokens.mjs',
    regles: ['T8'],
    verte: [fx('tokens-t8-badge-verte.html')],
    rouge: [fx('tokens-t8-badge-rouge.html')],
  },
  {
    // TF-1662 (retour du 13/10/2026) — T8 confrontait l'anneau à des surfaces qu'aucun élément
    // focalisable ne peut occuper : celles d'une infobulle en pointer-events: none. Aucune couleur
    // ne tenait 3:1 sur ces fonds sombres ET sur les fonds pastel, la règle était irréparable sans
    // changer la charte. Les deux fixtures ne diffèrent QUE par « pointer-events: none » : la verte
    // écarte --tt-bg et --tt-code-bg par la structure du CSS, la rouge, surface interactive, les juge.
    oracle: 'oracle-tokens.mjs',
    regles: ['T8'],
    verte: [fx('tokens-t8-infobulle-verte.html')],
    rouge: [fx('tokens-t8-infobulle-rouge.html')],
  },
  {
    // TF-1662, seconde moitié — T5 présumait un texte hérité sur le fond d'un ::before à content
    // vide : une pastille, aucune lettre rendue. Les deux fixtures ne diffèrent QUE par la valeur
    // de content : vide (verte, PASS), un mot (rouge, T5 majeur — le texte y est bien rendu).
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-t5-pseudo-verte.html')],
    rouge: [fx('tokens-t5-pseudo-rouge.html')],
  },
  {
    // TF-2380 (retour du 16/09/2026, RV-200) — LA CASCADE DU THÈME SOMBRE. « .passer » pose --solid-ink sur
    // --blue, puis « :root[data-theme="dark"] .passer » REMPLACE cette pose en sombre. T5 jugeait quand même la
    // paire de base contre les jetons sombres (2.54:1, majeur) alors que render_page.py rendait PASS sur la même
    // page. Les deux fixtures portent la même page ; elles ne diffèrent que par la paire redéfinie en sombre :
    // lisible (verte, PASS) ou illisible (rouge, FAIL : la cascade n'aveugle pas T5, elle déplace sa cible).
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-t5-sombre-cascade-verte.html')],
    rouge: [fx('tokens-t5-sombre-cascade-rouge.html')],
  },
  {
    // TF-2381 (retour du 24/09/2026, RV-201) — LA DÉCLARATION LÈVE LA PRÉSOMPTION. Le message d'une paire
    // PRÉSUMÉE prescrit « déclarer la paire réelle par --paires-contraste » ; la déclaration jugeait la paire
    // réelle mais laissait les paires présumées du même texte (4 avertissements avant et après, page de garde du
    // livret du 24/09). La verte est le remède joué : texte clair déclaré sur --bande, plus aucun avertissement.
    // La rouge borne la porte : la paire déclarée reste jugée (majeur) et un texte NON déclaré garde sa présomption.
    oracle: 'oracle-tokens.mjs',
    regles: ['T5'],
    verte: [fx('tokens-t5-declaree-verte.html')],
    rouge: [fx('tokens-t5-declaree-rouge.html')],
  },
  {
    // TF-1106 (14/09/2026) — oracle-tokens ne résolvait pas les alias var() avant de parser
    // une couleur : --focus-anneau: var(--blue), la forme que le contrat de tokens.css de
    // cette forge prescrit et que scripts/generer-tokens-css.mjs émet, publiait « semi-
    // transparent ou illisible » au lieu d'être mesuré (même classe que TF-1035, résolue par
    // la MÊME fonction partagée, lib/color.mjs::resoudreVar). La verte reprend tokens-t8-verte
    // avec --focus-anneau en alias de --blue (mêmes ratios, mêmes seuils tenus) ; la rouge
    // porte un vrai défaut mesuré à travers le même alias (1.70:1, 1.50:1 < 3:1 en clair).
    oracle: 'oracle-tokens.mjs',
    regles: ['T8'],
    verte: [fx('tokens-t8-alias-verte.html')],
    rouge: [fx('tokens-t8-alias-rouge.html')],
  },
  {
    // TF-1108 (14/09/2026) — le boilerplate du socle prescrit --focus-anneau au format
    // RACCOURCI complet (« 2px solid var(--blue) »), pas seulement la couleur. Après
    // TF-1106 (résolution des alias), la valeur restait illisible : rien n'extrayait la
    // composante couleur d'un raccourci border/outline avant de la passer à resoudreVar.
    // La verte couvre les deux formes (couleur = alias en clair, couleur = littéral et
    // style différent en sombre) ; la rouge porte le même raccourci avec un vrai défaut
    // de contraste (1.70:1, 1.50:1 en clair).
    oracle: 'oracle-tokens.mjs',
    regles: ['T8'],
    verte: [fx('tokens-t8-shorthand-verte.html')],
    rouge: [fx('tokens-t8-shorthand-rouge.html')],
  },
  {
    // TF-0409, O4 : T7 mesure le contraste NON TEXTUEL (WCAG 1.4.11, seuil 3:1). Un trait
    // sous 3:1 est mesuré et signalé ; il ne devient un écart DUR que si l'auteur DÉCLARE la
    // frontière nécessaire par --paires-interface — WCAG n'exige 3:1 que des frontières qui
    // identifient un composant ou son état, et aucune lecture de CSS ne distingue une bordure
    // décorative d'une frontière nécessaire. Les deux fixtures ne diffèrent que par la valeur
    // de --trait-champ (5.92:1 → 1.20:1), la déclaration étant identique.
    oracle: 'oracle-tokens.mjs',
    regles: ['T7'],
    verte: [fx('tokens-t7-verte.html')],
    rouge: [fx('tokens-t7-rouge.html')],
  },
  {
    // TF-0409, O4 : T8 refuse DEUX choses — poser un focus sans le prescrire, et prescrire un
    // anneau qu'on ne voit pas. La rouge porte les trois branches : focus improvisé (un token
    // qui n'est pas un token de focus), anneau sous 3:1 sur chaque surface du thème, et
    // --focus-decalage nul. Ce qu'elle NE fait pas : réclamer des tokens de focus à un fichier
    // qui n'en pose aucun — mettre en échec tout l'existant ferait désactiver la règle.
    oracle: 'oracle-tokens.mjs',
    regles: ['T8'],
    verte: [fx('tokens-t8-verte.html')],
    rouge: [fx('tokens-t8-rouge.html')],
  },
  {
    // TF-0875 (lot Produit-61, 06/09) : M7 ajoutée. Le panier d'un produit rendu se vidait
    // après « Aide » puis « La carte » — 2 → 0 au navigateur sur qualif — alors que C13 était
    // 3/3 sur la maquette mono-fichier, où la navigation ne recharge JAMAIS le document. Les
    // deux fixtures portent la même saisie et la même barre basse qui navigue vers d'autres
    // documents ; elles ne diffèrent que par le support de survie — la verte confie la
    // quantité à sessionStorage, la rouge s'en remet à un <form action> qui ne prouve rien.
    // TF-0846 (lot Produit-61, 05/09) : M8 ajoutée. DIX-HUIT pages réelles en FAIL V4 à quatre
    // largeurs pour un seul motif — la barre basse hors flux recouvrait le bas du contenu —
    // quand la maquette mono-fichier passait V4 par le vide que sa mise en page laissait par
    // hasard. La verte pose la coquille défilante (écran borné, contenu à overflow-y: auto) ;
    // la rouge garde la même barre fixe sans coquille ni réserve de place.
    oracle: 'oracle-mobile.mjs',
    regles: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8'],
    verte: [fx('mobile-verte.html')],
    rouge: [fx('mobile-rouge.html')],
  },
  {
    // TF-1355 — M9 ajoutée. Un bandeau sticky mesuré sur un livrable réel : 717px de hauteur
    // sur 844px disponibles à 390px de large (85 % de l'écran) — WCAG 2.2 2.4.11 (AA) en jeu,
    // M1-M8 rendaient PASS. Les deux fixtures portent le MÊME bandeau collé en haut (sticky,
    // top:0) ; elles ne diffèrent que par le nombre d'onglets qu'il porte — 14, qui se replient
    // sur plusieurs rangs à largeur de téléphone (390/360/414px) et dépassent le seuil de 25 %
    // de la hauteur de viewport, contre 3, qui tiennent sur une seule rangée.
    oracle: 'oracle-mobile.mjs',
    regles: ['M9'],
    verte: [fx('mobile-m9-verte.html')],
    rouge: [fx('mobile-m9-rouge.html')],
  },
  {
    oracle: 'oracle-images.mjs',
    regles: ['I1', 'I2', 'I3', 'I4', 'I5', 'I6'],
    verte: [fx('images-verte.html')],
    // Plafonds abaissés : I2 et I3 sont des seuils, la fixture reste légère.
    rouge: [fx('images-rouge.html'), '--max-ko', '1', '--max-mo', '0.001'],
  },
  {
    // TF-0277 : I5/I6 supposaient toute image générée. Pour des photos réelles
    // reprises sur mandat, prompt et modèle n'ont pas d'objet — le manifeste du
    // run Produit-93.fr a été rempli de 18 « aucun », ce qui détruit
    // l'information au lieu de la tracer. « genere »: false dispense de prompt
    // et modèle AU PROFIT de source + date de relevé. La fixture rouge prouve
    // que ce n'est pas une porte de sortie : relevée sans source, relevée sans
    // date, source vide, générée sans prompt, et drapeau mal typé (chaîne
    // "false") qui ne dispense de rien.
    oracle: 'oracle-images.mjs',
    regles: ['I6'],
    verte: [fx('images-relevees-verte.html')],
    rouge: [fx('images-relevees-rouge.html')],
  },
  {
    // TF-1074 (16/09) — L'INVERSE DE LA PARITE. oracle-parite-assets (TF-0784) garde
    // qu'une COPIE declaree reste identique a sa source ; personne ne gardait l'invariant
    // inverse. Le 25/08, `logo-white.svg` a recu le contenu de `logo.svg` : logo bleu
    // fonce sur bandeau fonce, vu en production par l'exploitant (lot Produit-02
    // 20260825b RT-28, defaut E-06 du banc des defauts echappes).
    // La rouge porte les DEUX sens : la paire octet pour octet, et — c'est la le
    // sujet — la paire dont les EMPREINTES DIFFERENT et dont l'encre est la meme.
    // Un controle d'empreinte seule declarerait la seconde conforme.
    oracle: 'oracle-images.mjs',
    regles: ['I7'],
    verte: [fx('images-variantes-verte.html')],
    rouge: [fx('images-variantes-rouge.html')],
  },
  {
    // TF-2382 (retours des 25 et 28/09/2026, RV-202) — UNE RÉPÉTITION N'EST PAS UNE PAIRE DE VARIANTES. Un logo
    // posé en tête de chaque feuille donnait autant d'occurrences d'un même actif, appariées entre elles par la
    // convention de nommage : 2 bloquants « l'une des deux variantes n'a jamais été produite » sur tout document
    // à plusieurs feuilles. La verte répète trois variantes distinctes sur trois feuilles (PASS) ; la rouge répète
    // le même en-tête mais « logo-white » est la copie de « logo » : le défaut réel survit à la répétition.
    oracle: 'oracle-images.mjs',
    regles: ['I7'],
    verte: [fx('images-repetition-verte.html')],
    rouge: [fx('images-repetition-rouge.html')],
  },
  {
    oracle: 'oracle-corpus.mjs',
    regles: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'],
    verte: [fx('corpus-verte')],
    rouge: [fx('corpus-rouge')],
  },
  {
    // La fixture verte ne se contente plus d'éviter les sept refus : elle CONSOMME
    // les tokens de mouvement du systeme-de-marque (TF-0321), donc elle prouve aussi
    // que R4 sait résoudre var(--dur-…) — sans quoi prescrire proprement suffisait à
    // rendre la règle aveugle. La rouge n'a aucune révocation : R10 s'y ajoute, et R8
    // y prouve sa SECONDE branche — aucun token de mouvement déclaré, donc la feuille
    // est signalée comme non prescrite au lieu d'être refusée (durcir ici aurait
    // requalifié tout l'existant au lieu de le faire progresser).
    oracle: 'oracle-motion.mjs',
    regles: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R10'],
    verte: [fx('motion-verte.html')],
    rouge: [fx('motion-rouge.html')],
  },
  {
    // TF-0321 : preuve dédiée du CÂBLAGE prescription ↔ jugement. La forge jugeait le
    // mouvement (R1-R7, sept règles négatives) sans jamais le prescrire — la maquette
    // était notée sur des valeurs que la marque n'avait pas fixées. Le craft du geste
    // est irréprochable dans cette fixture ; seule la prescription est fautive :
    // R9 sur un token à 500 ms et sur une courbe à dépassement, R8 sur une durée en
    // dur alors que les tokens existent, R4 sur la durée résolue depuis le token.
    oracle: 'oracle-motion.mjs',
    regles: ['R4', 'R8', 'R9'],
    verte: [fx('motion-verte.html')],
    rouge: [fx('motion-prescription-rouge.html')],
  },
  {
    // TF-0321 : preuve dédiée de la SECONDE branche de R10 — le bloc de révocation
    // existe (un grep le trouve, et c'est exactement ce que check_maquette C4 faisait
    // en avertissement) mais il ne neutralise aucun mouvement. Une révocation non
    // câblée n'existe pas (loi n° 1).
    oracle: 'oracle-motion.mjs',
    regles: ['R10'],
    verte: [fx('motion-verte.html')],
    rouge: [fx('motion-revocation-rouge.html')],
  },
  {
    // TF-2708 (constat du 15/11/2026, factory-digit-ai-fr) — R9 refusait tout token de durée > 300 ms, quel que
    // soit son usage, alors que R4 ne borne que les transitions d'interface et que le brief du run autorisait
    // --duration-reveal jusqu'à 640 ms. La verte porte deux tokens de 640 et 560 ms que seule une `animation`
    // consomme (direct, et relayé par une autre custom property) et doit PASSER ; la rouge garde un token de
    // 560 ms consommé par une transition et un token de 700 ms qu'aucune déclaration ne consomme, et reste refusée.
    oracle: 'oracle-motion.mjs',
    regles: ['R4', 'R9'],
    verte: [fx('motion-reveal-verte.html')],
    rouge: [fx('motion-reveal-rouge.html')],
  },
  {
    // TF-1035 (constat en passant, lot marque Digit-AI, 11/09/2026) — D3 compare le dérivé à
    // l'octet près, EN-TÊTE COMPRIS : dtcg-verte.tokens.json ne vit pas au chemin par défaut
    // historique (« corpus/tokens-digit-ai.tokens.json »), donc cette fixture retombe en FAIL si
    // l'en-tête du CSS dérivé redevient un chemin figé au lieu de la source réellement lue.
    oracle: 'oracle-dtcg.mjs',
    regles: ['D1', 'D2', 'D3'],
    verte: [fx('dtcg-verte.tokens.json'), fx('dtcg-verte.css')],
    rouge: [fx('dtcg-rouge.tokens.json'), fx('dtcg-rouge.css')],
  },
  {
    // TF-1034 (constat en passant, lot marque Digit-AI, 11/09/2026) — D4 : une source qui
    // DÉCLARE $fraicheur (empreinte datée d'un bloc externe qu'elle reprend telle quelle,
    // ex. un socle de rendu) est mise en échec si ce bloc a changé depuis. Les deux fixtures
    // ne diffèrent QUE par l'empreinte enregistrée : la verte est à jour, la rouge est
    // volontairement périmée face au même bouchon de socle (dtcg-fraicheur-socle.html).
    oracle: 'oracle-dtcg.mjs',
    regles: ['D4'],
    verte: [fx('dtcg-fraicheur-verte.tokens.json'), fx('dtcg-fraicheur-verte.css')],
    rouge: [fx('dtcg-fraicheur-rouge.tokens.json'), fx('dtcg-fraicheur-rouge.css')],
  },
  {
    // TF-0863 (lot L6, 07/09/2026) — un rapport Power BI « personnalisé » livré au thème par
    // défaut est un défaut de loi n° 6. La verte est la régénération exacte du corpus de tokens
    // (scripts/generer-theme-powerbi.mjs) ; la rouge est le thème par défaut du produit : palette
    // d'usine (TP3) et, forcément, désynchronisée de toute source DTCG (TP2).
    oracle: 'oracle-theme-powerbi.mjs',
    regles: ['TP2', 'TP3'],
    verte: [path.join(ici, '..', 'corpus', 'tokens-digit-ai.tokens.json'), fx('theme-powerbi-verte.json')],
    rouge: [path.join(ici, '..', 'corpus', 'tokens-digit-ai.tokens.json'), fx('theme-powerbi-rouge.json')],
  },
  {
    // TF-0133 (aval R-30) : bouton présent mais aucun écouteur de clic attaché —
    // bascule morte (loi n° 1). Seule B-T2 est délibérément cassée dans cette
    // fixture ; B-T1, B-T3, B-T4 y restent verts (voir le commentaire en tête de
    // bascule-rouge.html — c'est la fixture demandée par le mandat TF-0133).
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2'],
    verte: [fx('bascule-verte.html')],
    rouge: [fx('bascule-rouge.html')],
  },
  {
    // Preuve dédiée B-T1 (loi du gabarit : une règle sans fixture rouge n'est pas
    // prouvée) : bouton de bascule absent du DOM, tout le reste conforme.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T1'],
    verte: [fx('bascule-verte.html')],
    rouge: [fx('bascule-rouge-bt1.html')],
  },
  {
    // Preuve dédiée B-T3 : câblage et palette conformes, aucune trace de
    // localStorage nulle part — persistance jamais déclarée.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T3'],
    verte: [fx('bascule-verte.html')],
    rouge: [fx('bascule-rouge-bt3.html')],
  },
  {
    // Preuve dédiée B-T4 : bouton câblé et persisté, mais aucun bloc
    // [data-theme="dark"] — la bascule ne change jamais rien visuellement.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T4'],
    verte: [fx('bascule-verte.html')],
    rouge: [fx('bascule-rouge-bt4.html')],
  },
  {
    // TF-0800 (lot pilot du 05/09) : LE MOTIF DÉLÉGUÉ, dans les deux sens. B-T2 et B-T3 ne
    // voyaient que le câblage écrit à un seul endroit — écouteur attaché après sélection du
    // bouton, clé localStorage en littéral. Un produit dont la bascule fonctionnait depuis sa
    // v0.1.0, câblée par délégation (closest) avec sa clé en constante, a été jugé « bascule
    // morte » ; la session du 01/09 a réécrit son app.js pour obtenir le PASS. Les deux
    // fixtures ne diffèrent QUE par le sélecteur du closest() : la verte vise le bouton de
    // bascule, la rouge vise un autre déclencheur, et aucun clic n'atteint jamais le
    // gestionnaire. Reconnaître la délégation n'est pas faire confiance à toute délégation.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2'],
    verte: [fx('bascule-deleguee-verte.html')],
    rouge: [fx('bascule-deleguee-morte-rouge.html')],
  },
  {
    // TF-2790 (retour du 16/11/2026, factory-digit-ai-fr) — LA BOUCLE, TROISIÈME CÂBLAGE LU. Une bascule câblée
    // par une boucle forEach sur les boutons, au comportement identique à celui du site servi, était jugée
    // « bascule morte » : 1 cycle de correction de la maquette. Les deux fixtures ne diffèrent QUE par ce que
    // fait la boucle : la verte y pose un écouteur de clic, la rouge n'y change que aria-pressed et laisse
    // un écouteur voisin (sur le titre) à portée de lecture. Les autres formes sont jouées par un bloc dédié.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2'],
    verte: [fx('bascule-boucle-verte.html')],
    rouge: [fx('bascule-boucle-morte-rouge.html')],
  },
  {
    // TF-1906 (retour Produit-79 du 18/10/2026) : CHAQUE DÉCLARATEUR D'UN VAR MULTIPLE. Le cas
    // réel — `var racine = document.documentElement, bouton = document.getElementById('theme')`
    // puis `bouton.addEventListener('click', …)` — rendait B-T2 bloquant alors que la bascule
    // marchait (Chromium 13/13) : seul le premier déclarateur d'une déclaration était lu. La verte
    // est ce cas (alias du bouton en 2e position, clé de thème en 2e position d'une autre
    // déclaration) ; la rouge ne diffère que par l'alias câblé, qui vise un autre élément.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2'],
    verte: [fx('bascule-declaration-multiple-verte.html')],
    rouge: [fx('bascule-declaration-multiple-rouge.html')],
  },
  {
    // TF-2383 (retour du 24/09/2026, RV-203) — LA FORME LITTÉRALE DU RETOUR. « var racine =
    // document.documentElement, bouton = document.querySelector('.bascule'); » puis
    // bouton.addEventListener('click', …) : B-T2 déclarait « bascule morte » parce que l'alias n'était reconnu
    // qu'immédiatement après var/let/const. Le défaut est corrigé depuis le 21/10 (TF-1906, ed747c1) : le retour
    // lui est antérieur, et la fixture de TF-1906 ne jouait que le sélecteur par identifiant. Celle-ci joue la
    // forme du retour — sélecteur de CLASSE, second déclarateur, const multi-lignes ; la rouge ne diffère que
    // par l'alias câblé, qui vise un autre élément.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2'],
    verte: [fx('bascule-declaration-groupee-classe-verte.html')],
    rouge: [fx('bascule-declaration-groupee-classe-rouge.html')],
  },
  {
    // TF-1661 (retour du 13/10/2026) : LE RENDU FIGÉ. Une page claire seule, sans bouton ni
    // palette sombre ni script de thème, sortait B-T1, B-T3 et B-T4 en bloquant alors que
    // oracle-tokens T4 la déclare conforme et que check_html.py G1 n'en fait qu'un avertissement.
    // Les deux fixtures ne diffèrent QUE par le bloc :root[data-theme="dark"] : la verte, figée,
    // passe avec B-T1 en avertissement (vérifié à part en fin de recette) ; la rouge déclare une
    // palette sombre que le lecteur ne peut ni choisir ni retrouver — B-T1 et B-T3 restent durs.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T1', 'B-T3'],
    verte: [fx('bascule-figee-verte.html')],
    rouge: [fx('bascule-figee-rouge.html')],
  },
  {
    // TF-3079 (rapport du lot fd3, 05/12/2026) — un script externe NON LU suspend B-T2 et B-T3, il ne les fait pas échouer. La verte est la
    // fixture bascule-verte dont les scripts en ligne sont remplacés par UN <script src> introuvable : PASS, B-T2 et B-T3 dites non jugées
    // (le bloc « oracle-bascule (TF-3079) » le vérifie). La rouge est la même page SANS aucun script (la capture de TF-3075, jouée sans
    // --capture) : rien n'y cache un câblage, B-T2 et B-T3 restent accusées.
    oracle: 'oracle-bascule.mjs',
    regles: ['B-T2', 'B-T3'],
    verte: [fx('bascule-script-externe-introuvable.html')],
    rouge: [fx('bascule-capture-sans-scripts.html')],
  },
  {
    // TF-1980 (29/10/2026) — deux `content` CSS d'une page livrée portaient 0x15 et 0x00 (« \25F7 » lu
    // en octal par un script Python), et les contrôles de livraison rendaient PASS. La rouge porte ces
    // deux octets dans la feuille de style locale liée ; la verte, la même feuille avec l'échappement
    // CSS intact.
    // Œil critique du pilot, 29/10/2026 : la même feuille liée par un href racine (« /…css ») doit être
    // jugée ; un href au « % » mal formé ne doit pas faire planter l'oracle.
    oracle: 'oracle-caracteres-controle.mjs',
    regles: ['CC-P1'],
    verte: [fx('caracteres-controle-verte.html'), fx('caracteres-controle-href-malforme-verte.html')],
    rouge: [fx('caracteres-controle-rouge.html'), fx('caracteres-controle-racine-rouge.html')],
  },
  {
    // TF-2043 (02/11/2026) — un produit affichait « v1.06 » sous l'étiquette « v1.8.0 » : aucun oracle ne
    // comparait une valeur affichée à sa source, tous jugent la page isolément. Le produit déclare ses
    // valeurs dérivées (version, environnement, date) et la commande qui donne chacune ; l'oracle relit la
    // page et rejoue la commande. La verte déclare 3 valeurs (sélecteur à 2 occurrences, motif sur le texte,
    // comparaison « contient » avec une commande en tableau) qui égalent leur source. La rouge réunit les 4
    // refus : une occurrence « v1.06 » face à 1.8.0 (VA1), un motif sans correspondance (VA2), une commande
    // qui échoue (VA3), une entrée sans commande (VA4). Le SKIP sans déclaration est joué dans le bloc
    // dédié en fin de recette.
    oracle: 'oracle-valeur-affichee.mjs',
    regles: ['VA1', 'VA2', 'VA3', 'VA4'],
    verte: [fx('valeur-affichee/verte.html'), '--declaration', fx('valeur-affichee/verte.json')],
    rouge: [fx('valeur-affichee/rouge.html'), '--declaration', fx('valeur-affichee/rouge.json')],
  },
  {
    // TF-0235 (campagne pilot du 15/08) : restitution lisible — une page déclarée
    // data-restitution porte verdict, KPIs complets, questions de graphiques,
    // chemins de lecteurs et manifeste d'écarts. RL-2/5/6/7/8 déclarées non jugées
    // (socle L7, composant filtres G1-G6, rendu, revue D8, iso-contenu de campagne).
    oracle: 'oracle-restitution.mjs',
    regles: ['RL-1', 'RL-3', 'RL-4', 'RL-9', 'RL-10'],
    verte: [fx('restitution-verte.html')],
    rouge: [fx('restitution-rouge.html')],
  },
  {
    // TF-0199 : règles extraites du skill tiers taste-skill (MIT, consulté le
    // 14/08/2026) — seules celles qui sont mécaniquement vérifiables. Les deux
    // prescriptions de rendu (hero dans la fenêtre, nav sur une ligne) restent
    // des points de revue de lecture, jamais des contrôles qui mentiraient.
    oracle: 'oracle-taste.mjs',
    regles: ['TA1', 'TA2', 'TA3', 'TA4'],
    verte: [fx('taste-verte.html')],
    rouge: [fx('taste-rouge.html')],
  },
  {
    // TF-0275 : le scan de balisage de check_maquette lisait le JS inline. Une
    // bibliothèque minifiée vendorée (Motion) porte « e<a||void 0!==l&&e> », lu
    // comme une ancre ouvrante qui avale le document — C15 se déclenchait et C2
    // voyait des routes fantômes sur une page saine. La fixture verte embarque
    // cette source minifiée ET un gabarit JS écrit à la main (qui, lui, reste
    // jugé) ; la rouge porte la même source et deux vrais CTA sans cible plus
    // une route orpheline — la règle sait toujours refuser.
    python: true,
    oracle: 'check_maquette.py',
    script: skill('check_maquette.py'),
    regles: ['C2', 'C15'],
    cleRegle: 'critere',
    contrat: CONTRAT_PY,
    verte: [fx('maquette-vendor-verte.html')],
    rouge: [fx('maquette-cta-rouge.html')],
  },
  {
    // TF-0736 + TF-0739 (lots Produit-12, 31/08 et 01/09) : DEUX retours utilisateur en deux
    // jours sur LE MÊME composant d'un écran livré ET audité — la campagne v0.4.0 le mesurait
    // câblé (interface 233/235), et il l'était : le défaut n'était mesurable par AUCUN
    // référentiel. Il manquait la VALEUR (deux champs date rendus vides alors que le système
    // connaissait la dernière position de lecture), la BORNE (« Jusqu'au » acceptait une date
    // future), la PROMESSE (« la période part de la … » jamais câblée) et la CIBLE DE GESTE
    // (seule l'icône de vingt pixels ouvrait le sélecteur : « personne ne pense à cliquer tout
    // à droite »). Les deux fixtures sont le MÊME écran, avant et après le correctif produit.
    // La verte garde volontairement un avertissement SA3 (borne d'un seul côté) : il prouve que
    // le palier non bloquant existe sans faire rougir une page saine.
    oracle: 'oracle-saisie.mjs',
    regles: ['SA1', 'SA2', 'SA3', 'SA4', 'SA5', 'SA6'],
    verte: [fx('saisie-verte.html')],
    rouge: [fx('saisie-rouge.html')],
  },
  {
    // Verrou du faux négatif que ce dépôt a DÉJÀ payé une fois (slop-runtime-rouge) : le
    // contrat technique impose un rendu dynamique, donc le formulaire d'une maquette vit
    // dans un gabarit JS, pas dans le DOM statique. Un oracle aveugle au runtime rendrait
    // PASS sur l'écran même qu'il doit juger. Le DOM statique de la rouge est vide de tout
    // champ : SA1, SA2 et SA3 ne peuvent se déclencher que dans le gabarit.
    oracle: 'oracle-saisie.mjs',
    regles: ['SA1', 'SA2', 'SA3'],
    verte: [fx('saisie-verte.html')],
    rouge: [fx('saisie-runtime-rouge.html')],
  },
  {
    // TF-3049 (Produit-82, RT-126, 05/12/2026) : « à partir de notes », l'exemple d'aide d'un champ de texte libre sans date, rendait FAIL à SA4
    // (borne basse non câblée). La borne basse ne se cherche plus que sur un champ de date, d'heure ou de nombre, ou quand l'aide cite une date ou
    // un nombre. La verte porte un texte libre, une zone de texte et une date dont la borne basse citée est câblée (min) : PASS, où le code d'avant
    // rendait 2 SA4 ; la rouge est la même page sans le min de la date et avec « au minimum 3 caractères » : les deux promesses restent refusées.
    oracle: 'oracle-saisie.mjs',
    regles: ['SA4'],
    verte: [fx('saisie-sa4-verte.html')],
    rouge: [fx('saisie-sa4-rouge.html')],
  },
  {
    // TF-3063 (Produit-82, RT-128, 05/12/2026) : SA6 accusait un keydown sans lien avec le champ jugé : le motif associait, sur 300 caractères, le
    // keydown d'un autre composant (Échap d'une visite guidée, champ de conversation) au preventDefault d'un clic voisin. L'accusation exige maintenant
    // le preventDefault DANS l'appel de l'écouteur, et un écouteur dont la cible atteint un champ de date. La verte reproduit la page Journal (visite
    // guidée, clic voisin, champ de conversation, écouteur du document filtré sur sa cible) ; la rouge y ajoute un keydown qui confisque la frappe de
    // chaque champ de date par une boucle forEach sur querySelectorAll : le vrai positif reste refusé.
    oracle: 'oracle-saisie.mjs',
    regles: ['SA6'],
    verte: [fx('saisie-sa6-verte.html')],
    rouge: [fx('saisie-sa6-rouge.html')],
  },
  {
    // TF-1343, mesuré le 23/09/2026 sur un champ « Suffixe du coffre » : le motif
    // [A-Za-z0-9]+(\-[A-Za-z0-9]+)* échappe un tiret HORS d'une classe de caractères — refusé
    // par new RegExp(p, 'v') (SyntaxError). Rejoué dans Chromium 148 : « --!!-- » et « a b »
    // rendent validity.valid vrai et patternMismatch faux ; oracle-saisie rendait PASS avant
    // SA7 — la contrainte déclarée n'existait pas pour aucun référentiel. Les deux fixtures ne
    // diffèrent QUE par le tiret : échappé (rouge, ne compile pas) ou nu (verte, compile).
    oracle: 'oracle-saisie.mjs',
    regles: ['SA7'],
    verte: [fx('saisie-sa7-verte.html')],
    rouge: [fx('saisie-sa7-rouge.html')],
  },
  {
    // RT-123 (Produit-02, D-55 (a) du 03/10) : faux positif SA1 sur un champ de recherche plein
    // texte (type=search, name=q-t-resa) dont le placeholder « ex. mobile, réservation » cite
    // l'appareil des visiteurs. Le placeholder n'est qu'un exemple de contenu : il ne suffit
    // plus seul à inférer un format (indices forts : name, id, libellé, autocomplete). La rouge
    // garde le vrai positif : name="telephone" rendu en type=text.
    oracle: 'oracle-saisie.mjs',
    regles: ['SA1'],
    verte: [fx('saisie-placeholder-verte.html')],
    rouge: [fx('saisie-placeholder-rouge.html')],
  },
  {
    // TF-0707 + TF-0708 (lot Produit-12, 16/08, inspection utilisateur en production) : un écran
    // affichait SIMULTANÉMENT les champs des deux modes d'un même flux, derrière un encart replié
    // toujours présent sous la liste qu'il alimentait. L'utilisateur en a déduit une alternative
    // INEXISTANTE entre deux moitiés du même flux, et la même clé lui était demandée deux fois.
    // TF-0708 en tire la seconde moitié : le formulaire replié reste bon pour une création simple,
    // et devient nuisible sur une tâche à branches — d'où DEUX motifs légitimes, pas un imposé
    // partout. La verte porte les deux motifs côte à côte, chacun à sa place ; la rouge porte
    // l'écran tel qu'il a été livré, plus un second panneau dont le sélecteur arrive après les
    // champs qu'il commande (PA2) et dont la route n'est pointée par rien (PA6).
    oracle: 'oracle-panneau-tache.mjs',
    regles: ['PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6'],
    verte: [fx('panneau-tache-verte.html')],
    rouge: [fx('panneau-tache-rouge.html')],
  },
  {
    // Même verrou côté panneau : la liste ET l'encart replié à deux branches sont produits
    // par render(). Le DOM statique ne porte aucun panneau — PA1, PA3 et PA5 ne peuvent se
    // déclencher que si l'oracle lit les gabarits JS autant que le DOM.
    oracle: 'oracle-panneau-tache.mjs',
    regles: ['PA1', 'PA3', 'PA5'],
    verte: [fx('panneau-tache-verte.html')],
    rouge: [fx('panneau-tache-runtime-rouge.html')],
  },
  {
    // TF-0925 (08/09) : le TROISIÈME motif de création. Le pan interface de forge-tests admet
    // depuis le 08/09 la PAGE DÉDIÉE — la page EST le formulaire, rien à replier, rien à
    // adresser. Tant que cet oracle-ci n'admettait que deux motifs, un produit à page dédiée
    // était refusé par l'une ou par l'autre des deux forges quoi qu'il fasse, et l'action
    // restait insoldable chez le développeur : l'impasse se refermait de l'autre côté.
    // La verte EST une page dédiée : l'affordance qui annonce la création (« Creer mon
    // compte ») soumet le formulaire de la page. La rouge est le piège exact qui empêche la
    // règle d'être vide — une page de LISTE qui porte bien un <form>, mais c'est la barre de
    // recherche, et le « Nouveau lot » est DEHORS : il n'envoie rien, l'écran n'a donc aucun
    // des trois motifs. Sans ce sens rouge, admettre la page dédiée reviendrait à admettre
    // tout écran de liste portant un formulaire quelconque.
    oracle: 'oracle-panneau-tache.mjs',
    regles: ['PA7'],
    verte: [fx('panneau-tache-page-dediee-verte.html')],
    rouge: [fx('panneau-tache-page-dediee-rouge.html')],
  },
  {
    // TF-0797 (lot pilot du 05/09, faits des 31/08 et 01/09) : le point d'entrée UNIQUE d'une
    // fenêtre d'arborescence était un bouton fantôme, lu comme un lien ou comme du texte.
    // Premier retour : « je ne vois pas de changement » — la fonctionnalité était pourtant
    // livrée. Second, le lendemain : « mets-le sous forme de bouton, pas de lien — le lien a
    // une signification particulière, tout comme le bouton a la sienne ». Deux tours de retour
    // pour un bouton. Les deux fixtures sont la même page, avant et après : la rouge porte une
    // action sur un lien (DE1), une navigation sur un bouton (DE2) et deux fonctionnalités dont
    // l'unique accès n'a pas la forme de ce qu'il fait (DE3) — dont une produite par un gabarit
    // JS. La verte garde le bouton fantôme, mais en SECOND accès : la règle ne condamne pas le
    // fantôme, elle refuse qu'il soit seul.
    oracle: 'oracle-declencheurs.mjs',
    regles: ['DE1', 'DE2', 'DE3'],
    verte: [fx('declencheurs-verte.html')],
    rouge: [fx('declencheurs-rouge.html')],
  },
  {
    // TF-0796 (lot pilot du 05/09, fait du 01/09) : une fenêtre `dialog` de choix de dossier,
    // stylée aux jetons et VERTE à sa campagne (api 483/483, suite 989/989), s'est affichée en
    // boîte sombre aux boutons natifs sur le poste de l'utilisateur — mode sombre OS, rendu en
    // top-layer, `color-scheme` absent. Aucun référentiel ne pouvait le voir : tous jugent ce
    // que la PAGE dessine, aucun ne jugeait ce que le NAVIGATEUR dessine à sa place. Les deux
    // fixtures sont la même page, avant et après habillage ; la rouge porte en plus le piège
    // nommé par le message de SC4 — un <meta name="color-scheme"> qui annonce sans jamais
    // suivre la bascule — et fait vivre le composant dans un GABARIT JS, comme le contrat
    // technique de la forge l'impose.
    oracle: 'oracle-surcouche.mjs',
    regles: ['SC1', 'SC2', 'SC3', 'SC4'],
    verte: [fx('surcouche-verte.html')],
    rouge: [fx('surcouche-rouge.html')],
  },
  {
    // TF-2384 (retour du 28/09/2026, RV-204) — SC4 NE DÉPEND PAS DE LA SUR-COUCHE. Une page de consultation sans
    // <dialog> ni [popover] mais dotée d'un thème sombre sans `color-scheme: dark` gardait ses barres de
    // défilement blanches en sombre (16 au 28/09/2026, 12 jours sans que personne le voie) : l'oracle sortait en
    // SKIP avant SC4 en affichant « SC1–SC5 sans écart », et le lanceur ne l'appelait pas. Les deux fixtures sont
    // la même page ; la verte porte le `color-scheme: dark` que le message de SC4 prescrit.
    oracle: 'oracle-surcouche.mjs',
    regles: ['SC4'],
    verte: [fx('surcouche-sc4-sans-composant-verte.html')],
    rouge: [fx('surcouche-sc4-sans-composant-rouge.html')],
  },
  {
    // TF-1219 — loi n°1 du pilot (« toute affordance est câblée ou n'existe pas ») sans aucun
    // contrôle de PERCEPTIBILITÉ : un bouton « Panier » câblé (une ancre fonctionnelle), sans
    // contraste ni taille ni position suffisants, a été déclaré « inactif » par un humain. Les
    // deux fixtures portent la MÊME action nommée par une exigence (data-exigence="EX-PANIER-42"
    // — convention posée par ce chantier faute d'existant côté EXIGENCES.json/fiche de cadrage) ;
    // la rouge la pose hors-flux (position absolute, -9999px), à 2x2px, sans contraste ni retour
    // visuel ; la verte la pose en flux normal, à 180x44px, contraste blanc sur bleu nuit, et un
    // double retour visuel (anneau de focus clavier + mutation de classe câblée au clic).
    oracle: 'oracle-perceptibilite.mjs',
    regles: ['PC1', 'PC2', 'PC3', 'PC4'],
    verte: [fx('perceptibilite-verte.html')],
    rouge: [fx('perceptibilite-rouge.html')],
  },
  {
    // TF-0830 (lot Produit-12, 06/09) : TROIS pages neuves et conformes — check_html PASS sur
    // 36 règles, render_page PASS aux quatre largeurs — sortaient de l'agrégateur en FAIL avec
    // 19 à 20 écarts durs CHACUNE. Les vingt étaient portés par le seul `table-filters.css` du
    // socle, embarqué scellé dans la page et NON MODIFIABLE localement (parité d'asset) : le
    // juge refusait ce que l'auteur n'avait pas le droit de changer. Les deux fixtures sont la
    // même page et le même bloc du socle ; elles ne diffèrent QUE par un caractère du sceau.
    // La verte, sceau juste, sort à PASS avec ses 20 constats rendus dans `socle_exempte` ;
    // la rouge, sceau faux, les reprend tous à son compte — deux commentaires n'exemptent rien.
    // RECTIFICATION du 22/09/2026 (TF-1241) : depuis le 15/09 (51a783f), la verte embarque le
    // composant NETTOYÉ du socle réel — elle passe avec ZÉRO constat au compte du socle et ne
    // différencie plus rien ; la rouge garde l'ancien composant. Ce cas prouve donc encore qu'un
    // sceau faux n'exempte de rien, mais PLUS que la passe exempte un sceau juste : c'est le bloc
    // « socle d'essai » en fin de recette qui le prouve désormais, sur un composant sale scellé juste.
    socle: 'digit-ai-page-html/assets/table-filters.css',
    oracle: 'run-oracles-design.mjs',
    regles: ['T1', 'T3', 'T8', 'S4'],
    contrat: CONTRAT_AGREGATEUR,
    findingsDe: j => (j.oracles || []).flatMap(o => o.findings || []),
    verte: [fx('socle-embarque-verte.html')],
    rouge: [fx('socle-embarque-rouge.html')],
  },
  {
    // TF-0278 : l'agrégateur perdait les issues[] de render_page. Sa table de
    // sévérités ignorait l2_width et l2_gouttiere, pourtant comptés dans le
    // « blocking » de render_page.py — un FAIL sur « L2 accroche bridée 0.47 »
    // remontait avec un findings[] VIDE, et le détail n'était visible qu'en
    // relançant render_page.py à la main. Les deux fixtures ne diffèrent que par
    // un max-width : la rouge bride le corps à 260px sur 1856px disponibles.
    // Dépend de l'outillage de rendu externe — saut motivé s'il manque.
    rendu: true,
    oracle: 'run-oracles-design.mjs',
    regles: ['L2'],
    contrat: CONTRAT_AGREGATEUR,
    findingsDe: j => (j.oracles || []).flatMap(o => o.findings || []),
    verte: [fx('rendu-l2-verte.html'), '--rendu'],
    rouge: [fx('rendu-l2-rouge.html'), '--rendu'],
  },
  {
    // TF-0286 : le geste « avant / après » d'un correctif ad hoc. Les deux
    // fixtures ne diffèrent que par la taille du titre du bandeau (24 → 34px) :
    // à 390px il repasse à la ligne et le rendu s'allonge de 174px. Sens
    // « avant → après » : RC-1 refuse. Sens inverse : PASS — ce qui est réparé
    // ne pèse jamais au débit, sinon l'outil punirait les corrections.
    // TF-0857 (constat du 04/09, arbitré le 08/09) : S3 bannissait « DM Sans » que la charte du
    // socle digit-ai EXIGE en police de corps et que le propre contrôle du socle vérifie. Un
    // oracle qui refuse ce que le socle qu'il juge prescrit rend « Refondre » par construction :
    // le verdict cesse d'être un défaut du produit pour devenir un désaccord entre juges, et il
    // n'est corrigible par personne. L'exemption se MÉRITE à une déclaration de la page (les deux
    // jetons --head → Roboto et --sans → DM Sans), et la rouge prouve qu'elle n'est pas une porte
    // de sortie : la MÊME déclaration, mais « Inter » en plus, et l'écart tombe.
    oracle: 'oracle-slop.mjs',
    regles: ['S3'],
    verte: [fx('socle-charte-verte.html')],
    rouge: [fx('socle-charte-rouge.html')],
  },
  {
    // TF-0857, seconde moitié : M4 lisait « colonnes masquées » sur le thead masqué par le REPLI
    // EN CARTES prescrit par le socle (composants.md §6) — alors que rien n'est amputé, l'en-tête
    // change de place (td::before { content: attr(data-label) }). Règle AMENDÉE, pas exemptée :
    // ce qui rend le repli légitime est la RESTITUTION des étiquettes, pas la provenance du
    // gabarit. La rouge porte le repli ET une vraie amputation (une colonne entière masquée sans
    // restitution) : l'amendement ne se laisse pas acheter par la seule présence du repli.
    oracle: 'oracle-mobile.mjs',
    regles: ['M4'],
    verte: [fx('socle-charte-verte.html')],
    rouge: [fx('socle-charte-rouge.html')],
  },
  {
    // TF-1129 (mesuré le 13/09/2026 sur Produit-64) — M4 cherchait un reflow sous un
    // max-width ≤ 768, alors que le sens correct est ≥ 768 : un `@media (max-width: Npx)`
    // couvre la largeur 768 dès que N ≥ 768, jamais le contraire. Le seuil réel du
    // boilerplate du socle (900px, TF-0900) échouait le test, ET un seuil manifestement
    // insuffisant (600px, mobile-rouge.html) l'aurait satisfait. La verte porte le seuil du
    // socle tel quel (900px) — plus de bloquant, et le même message « info » de restitution
    // que l'oracle rendait déjà dans la même exécution (la contradiction avec le bloquant a
    // disparu). La rouge (mobile-rouge.html, 600px, table sans repli à 768px) reste un vrai
    // défaut mobile, confirmé par ailleurs par render_page.py (débordement V1) — elle n'est
    // pas dupliquée ici.
    oracle: 'oracle-mobile.mjs',
    regles: ['M4'],
    verte: [fx('mobile-repli-socle-verte.html')],
    rouge: [fx('mobile-rouge.html')],
  },
  {
    // TF-1064 (lot pilot du 12/09/2026) — LE TEXTE QUE LE PLUS DE MONDE LIT N'AVAIT PAS DE JUGE.
    // Le plancher d'écriture du pilot (references\ECRITURE.md) porte en E-12 la règle des textes
    // d'application (type T4) : « un libellé nomme ce que la personne contrôle ; une erreur dit ce
    // qui s'est passé puis comment réparer ; un état vide invite à agir ». L'oracle d'écriture du
    // pilot juge le Markdown et déclare T4 en non_juge — les chaînes d'application vivent dans des
    // fichiers de ressources qu'il ne lit pas. Aucun oracle du parc ne voyait donc « Une erreur est
    // survenue » ni « Aucune donnée ». Les deux fixtures sont le MÊME écran de ressources, avant et
    // après le passage au plancher. La rouge porte les quatre règles ; la verte garde volontairement
    // une erreur qui dit sa cause ET sa réparation, pour prouver que le vert n'est pas un silence
    // de l'oracle mais un texte qui tient. Rule ids en T4-* (et non TA-*) : TA1–TA4 sont déjà pris
    // par oracle-taste dans cette forge, et deux sens pour un identifiant est un défaut.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-1', 'T4-2', 'T4-3', 'T4-4'],
    verte: [fx('textes-application-verte.json')],
    rouge: [fx('textes-application-rouge.json')],
  },
  {
    // TF-1910 (retour Produit-79 du 18/10/2026, récidive de TF-1773) : L'INFOBULLE DE DÉFINITION D'UN
    // EN-TÊTE. Les <th> « Code » et « Résultat » d'un tableau portaient leur définition en `title`
    // (convention du socle : dictionnaire de colonnes, G9) ; elle disait « refus » parce que les
    // décisions peuvent en être, et T4-1 la prenait pour un message d'erreur — 11 constats durs sur
    // une page sans une erreur. La verte est ce tableau (th à data-definition + title, th à title
    // seul, span à data-definition) ; la rouge garde le même texte en title d'une cellule de donnée
    // et d'un bouton : là, le mot d'erreur annonce bien un incident, T4-1 reste bloquant.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-1'],
    verte: [fx('textes-application-definition-verte.html')],
    rouge: [fx('textes-application-definition-rouge.html')],
  },
  {
    // TF-2102 (retour Produit-86 du 03/11/2026) : UN LEXIQUE FERMÉ NE FAIT PAS AUTORITÉ SUR LA LANGUE. Sur un
    // portail francophone, « périmé », « absente », « Rechargez », « Ouvrez », « Revenez » manquaient aux listes
    // de l'oracle : 3 bloquants faux sur 4. La verte est ce portail, textes corrects ; la rouge garde les vrais
    // défauts qu'une règle trop large (tout mot en « -ez » vaudrait réparation) ferait passer — « chez » et
    // « avez » ne sont pas des impératifs, un constat nu reste un constat nu.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-1', 'T4-2'],
    verte: [fx('textes-application-lexique-verte.json')],
    rouge: [fx('textes-application-lexique-rouge.json')],
  },
  {
    // TF-2102 : un libellé <option> est un CHOIX, pas un état vide. « Aucun » et « Aucune sélection » y sont des
    // valeurs à choisir. La rouge garde, dans la même page, un vrai état vide (div.empty) : il reste refusé.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-2'],
    verte: [fx('textes-application-option-verte.html')],
    rouge: [fx('textes-application-option-rouge.html')],
  },
  {
    // TF-2162 (retour Produit-86 du 04/11/2026, rattaché à TF-1762) : une CARTE DE CHOIX n'est pas un état vide.
    // « Aucun système réel n'est touché », description d'une carte « Simulation », se lisait comme un état vide
    // sans invitation (2 constats bloquants). La verte porte trois cartes en négation (label, bouton, rôle radio)
    // et un état vide qui invite à agir ; la rouge garde les mêmes cartes et un vrai état vide « Aucune donnée » :
    // l'exemption ne désarme pas la règle.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-2'],
    verte: [fx('textes-application-carte-choix-verte.html')],
    rouge: [fx('textes-application-carte-choix-rouge.html')],
  },
  {
    // TF-2276 (retour Produit-86 du 06/11/2026, RP-49, rattaché à TF-1910) : le GLOSSAIRE EN INFOBULLE n'est pas un
    // message d'erreur. La fiche de mission servie déclarait son lexique (X9 d'oracle-exploitabilite) et posait la
    // définition de chaque terme en title, avec une aide en role="tooltip" : ces définitions disent « refus », « échec »,
    // « invalide », et T4-1 en rendait 12 constats (1 bloquant) sur une page sans erreur. La verte est ce glossaire dans
    // la forme que la forge recommande ; la rouge garde le même glossaire et y ajoute les vrais messages (alerte, .error,
    // title d'une cellule de donnée et d'un bouton qui ne sont pas des termes) : l'exemption ne désarme pas T4-1.
    oracle: 'oracle-textes-application.mjs',
    regles: ['T4-1'],
    verte: [fx('textes-application-glossaire-verte.html')],
    rouge: [fx('textes-application-glossaire-rouge.html')],
  },
  {
    rendu: true,
    oracle: 'rendu-comparatif.mjs',
    regles: ['RC-1'],
    contrat: ['outil', 'avant', 'apres', 'zone', 'verdict', 'findings', 'non_juge'],
    verte: ['--avant', fx('comparatif-apres.html'), '--apres', fx('comparatif-avant.html')],
    rouge: ['--avant', fx('comparatif-avant.html'), '--apres', fx('comparatif-apres.html')],
  },
  {
    // TF-1654 (retour du 12/10/2026) — les écrans d'une application avaient passé critique,
    // render_page et 3 000 tests sur le jeu de démonstration ; alimentés, la fiche mesurait 5 220 px
    // en colonnes déséquilibrées et des énumérations s'affichaient brutes. Les deux fixtures sont le
    // MÊME écran : la verte à faible volume et aux libellés traduits, la rouge au volume réel, qui
    // porte les cinq défauts mesurés. Dépend de l'outillage de rendu — saut motivé s'il manque.
    rendu: true,
    oracle: 'oracle-exploitabilite.mjs',
    regles: ['X1', 'X2', 'X3', 'X4', 'X5'],
    verte: [fx('exploitabilite-verte.html')],
    rouge: [fx('exploitabilite-rouge.html')],
  },
  {
    // TF-1916 (retour Produit-02 du 18/10/2026) — cinq onglets de gîte sous le bandeau, au-dessus d'un
    // calendrier, étaient de simples liens vers cinq pages : chaque clic rechargeait et ramenait en haut.
    // Les 13 oracles de la forge et render_page avaient passé, aucun ne cliquait un onglet après avoir
    // défilé. Les deux fixtures sont la MÊME page (bandeau de plus d'un écran, onglets sous lui, calendrier
    // en dessous) : la verte intercepte les liens, échange le contenu sur place et met l'adresse à jour par
    // history.pushState ; la rouge garde de simples liens vers une page sœur. Mesure : défilement avant /
    // après le clic, tolérance 2 px. Dépend de l'outillage de rendu — saut motivé s'il manque.
    rendu: true,
    oracle: 'oracle-exploitabilite.mjs',
    regles: ['X6'],
    verte: [fx('onglets-milieu-verte.html')],
    rouge: [fx('onglets-milieu-rouge.html')],
  },
  {
    // TF-2158 (retour Produit-86 du 04/11/2026) — « ni visite guidée ni infobulle de terme », vus d'emblée par le porteur
    // après une critique PASS et des filtres PASS. X8 : l'application offre une visite guidée CÂBLÉE. La verte est l'écran
    // d'exploitabilité de TF-1654 muni d'un bouton « Visite guidée » qui ouvre une étape ; la rouge est le même écran sans
    // l'entrée, les autres règles restant tenues. Dépend de l'outillage de rendu (un clic est joué).
    rendu: true,
    oracle: 'oracle-exploitabilite.mjs',
    regles: ['X8'],
    verte: [fx('exploitabilite-verte.html')],
    rouge: [fx('exploitabilite-visite-rouge.html')],
  },
  {
    // TF-2158 — X9 : chaque terme du lexique déclaré porte son infobulle là où l'écran l'affiche. La rouge est la verte dont
    // les deux termes (« registre », « lot ») s'affichent sans infobulle ; la visite guidée y reste câblée.
    rendu: true,
    oracle: 'oracle-exploitabilite.mjs',
    regles: ['X9'],
    verte: [fx('exploitabilite-verte.html')],
    rouge: [fx('exploitabilite-lexique-rouge.html')],
  },
  {
    // TF-2172 (demande du porteur, lot Produit-86 du 05/11/2026) — une saisie refusée s'affichait en bandeau en tête de page,
    // loin du formulaire, avec un code technique en titre (« Refusé : CIBLE_INVALIDE »), sans champ désigné, seulement à
    // l'envoi. Aucun des 15 juges de run-oracles-design n'envoie une valeur fausse ni ne regarde où tombe l'erreur. La verte
    // est le formulaire bâti avec le composant corpus/composants/saisie-erreurs.js (erreur sous le champ, aria-invalid,
    // aria-describedby, résumé à liens, envoi retenu) ; la rouge est le défaut du porteur : le bandeau en tête de page.
    // Dépend de l'outillage de rendu (une valeur est saisie, un envoi est tenté).
    rendu: true,
    oracle: 'oracle-erreurs-formulaire.mjs',
    regles: ['EF1'],
    contrat: [...CONTRAT_MJS, 'champs_eprouves', 'mesures'],
    verte: [fx('erreurs-formulaire-verte.html')],
    rouge: [fx('erreurs-formulaire-rouge.html')],
  },
  {
    // TF-2074 (essai logo-design-skill du 03/11/2026) — un audit tiers avait rendu 100/100 à trois SVG qui se
    // réduisaient à des points à 16 px. La rouge est la verte dessinée en FILET de 3 unités sur 256 (0,19 px à 16 px) :
    // aussi propre qu'un SVG peut l'être, invisible dans un onglet. Elle déclenche LP1 (trait plus fin qu'un pixel)
    // et LP4 (rien à 16 px) ; LP2 se déclenche par contrecoup, la topologie disparaissant avec l'encre. La verte est
    // faite de gros traits (48 et 32 unités) et de séparations de 2 px. Dépend de l'outillage de rendu.
    rendu: true,
    oracle: 'oracle-logo-petit.mjs',
    regles: ['LP1', 'LP4'],
    contrat: [...CONTRAT_MJS, 'mesures'],
    verte: [fx('logo-petit-verte.svg')],
    rouge: [fx('logo-petit-rouge-trait-fin.svg')],
  },
  {
    // TF-2074 — des formes épaisses, mais deux barres séparées de 0,25 px et un trou de 0,5 px à 16 px : ils existent
    // à 128 px et fusionnent à 16 px. LP2 seule (LP1 se tait : rien n'est fin), dans un bloc dédié plus bas.
    rendu: true,
    oracle: 'oracle-logo-petit.mjs',
    regles: ['LP2'],
    contrat: [...CONTRAT_MJS, 'mesures'],
    verte: [fx('logo-petit-verte.svg')],
    rouge: [fx('logo-petit-rouge-fusion.svg')],
  },
  {
    // TF-2074 — la même géométrie que la verte, en gris très clair (#E8E8E8) : sur fond blanc, 1,2:1. La verte (#14202B)
    // passe sur le même fond. LP3 ne se joue que sur un fond déclaré (--fond).
    rendu: true,
    oracle: 'oracle-logo-petit.mjs',
    regles: ['LP3'],
    contrat: [...CONTRAT_MJS, 'mesures'],
    verte: [fx('logo-petit-verte.svg'), '--fond', '#FFFFFF'],
    rouge: [fx('logo-petit-rouge-contraste.svg'), '--fond', '#FFFFFF'],
  },
  {
    // TF-2386 (retour du 29/09/2026, RV-206) — LES SUPPORTS SANS CSS. oracle-slop, oracle-tokens, oracle-images et
    // render_page.py ne lisent que du HTML : sur le deck d'une propale, 8 oracles « non exécutés, entrée HTML
    // seulement », et le relecteur a mesuré à la main le motif S1 (une forme --blue de moins de 0,1 po accolée à un
    // bloc) et écrit ses scripts de contraste et de débordement. Les deux fixtures sont le même deck (fabriqué par
    // fixtures/document-imprime/generer.py) : la verte sépare la barre de 0,15 po du bloc, pose un texte clair sur le
    // bandeau sombre et garde l'annexe dans la diapositive ; la rouge accole la barre (0,06 po de large), pose
    // #3B4A63 sur #0B1F3A (1.85:1) et sort l'annexe de 160 pt par la droite.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP1', 'DP2', 'DP3'],
    verte: [fx('document-imprime/deck-verte.pptx')],
    rouge: [fx('document-imprime/deck-rouge.pptx')],
  },
  {
    // TF-2386 — la même page, imprimée en PDF : les trois règles se jouent sur la géométrie d'un PDF (PyMuPDF), pas
    // seulement sur celle d'un PPTX. La rouge ajoute la ligne qui sort de la page et le texte qui déborde de son bloc.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP1', 'DP2', 'DP3'],
    verte: [fx('document-imprime/livret-verte.pdf')],
    rouge: [fx('document-imprime/livret-rouge.pdf')],
  },
  {
    // TF-3166 (retour RP-248 du 08/12/2026) — L'APLAT TRANSLUCIDE D'UN PPTX. DP2 lisait la couleur nue d'un bandeau sans son `<a:alpha>` : 1,00:1
    // mesuré sur un PPTX quand le PDF du même deck montrait 4,24:1. La verte : bandeau #6B7C93 à 20 % de transparence sur le fond #0B1F3A de la
    // diapositive, texte blanc de 14 pt (5,60:1 sur l'aplat composé #586981, 4,26:1 sur la couleur nue que l'ancien lecteur mesurait) ; la rouge :
    // le même bandeau sous un texte #9FB0C6 réellement illisible (2,53:1 composé). Fabrique : fixtures/document-imprime/generer.py.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP2'],
    verte: [fx('document-imprime/aplat-alpha-verte.pptx')],
    rouge: [fx('document-imprime/aplat-alpha-rouge.pptx')],
  },
  {
    // TF-2803 (23/11/2026) — DES PASTILLES DE LISTE DÉCALÉES SOUS LEUR TEXTE, QU'AUCUN ORACLE NE MESURAIT. Le porteur a relevé 56 puces posées
    // 4 pt sous la première ligne sur 7 diapositives, quatre indices jugés conformes ; le produit a écrit son propre juge. La fixture verte est
    // une liste de 5 items dont chaque pastille est centrée sur la première ligne de son texte ; la rouge est la même diapositive, pastilles
    // 4 pt plus bas (fabrique : fixtures/document-imprime/generer-puces.py). Sur un PPTX la ligne est estimée ; DP6 refuse un écart de 4 pt sur
    // du 14 pt, et la verte reste PASS.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP6'],
    verte: [fx('document-imprime/puces-verte.pptx')],
    rouge: [fx('document-imprime/puces-rouge.pptx')],
  },
  {
    // TF-2803 — la même liste en PDF : la ligne n'est plus estimée, elle est lue (boîte de chaque ligne de texte par PyMuPDF).
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP6'],
    verte: [fx('document-imprime/puces-verte.pdf')],
    rouge: [fx('document-imprime/puces-rouge.pdf')],
  },
  {
    // TF-3188 (décision R-58 du 14/12/2026, classe oracle-faux-positif) — UN APLAT SE JUGE PAR SON TRACÉ, PAS PAR SON RECTANGLE. Sur une diapositive, un
    // anneau en 3 arcs pleins a fait lire « IA » à 1,00:1 sur l'arc sombre (dont le rectangle couvre le trou) et « 3 à 4 » comme débordant de l'arc.
    // La verte (fabrique : fixtures/document-imprime/generer-formes.py) pose « 42 % » en #0B1F3A SUR l'arc clair #DCE9FB (le sombre, peint après lui,
    // le recouvre par sa boîte), « IA » dans le trou et « 3 à 4 » dans le coin vide de la boîte de l'arc sombre : l'ancien code rendait 4 écarts
    // (3 DP2 à 1,00:1 et 1,07:1, 1 DP3) ; elle PASSE. La rouge éclaircit « 42 % » à #C5D6EF : 1,20:1 réels sur l'arc clair, que l'ancien code
    // lisait sur l'arc sombre et laissait passer. Les deux constats sont rejoués plus bas, avec la couleur du fond lue.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP2'],
    verte: [fx('document-imprime/anneau-verte.pdf')],
    rouge: [fx('document-imprime/anneau-rouge.pdf')],
  },
  {
    // TF-3188 — des étiquettes « Étape n » à cheval sur le bord d'un disque (leur centre est à 48 pt du centre du disque de 34 pt de rayon, la boîte du
    // disque en recouvre un tiers) étaient dites déborder du bloc qui les porte : 3 DP3 avant. La verte PASSE. La rouge ajoute un disque de 30 pt qui
    // porte une étiquette de 140 pt, centrée dedans : DP3 reste refusé, pour elle seule.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP3'],
    verte: [fx('document-imprime/disques-verte.pdf')],
    rouge: [fx('document-imprime/disques-rouge.pdf')],
  },
  {
    // TF-3188 — un point d'attache de lien (pastille de 8 pt d'où part un trait) à 4,3 pt sous la ligne de son texte était jugé comme une puce décalée :
    // 3 DP6 avant. La verte (3 points d'attache) PASSE ; la rouge détache la 3e pastille de son trait : une vraie puce décalée de 4,3 pt, DP6 reste refusé.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP6'],
    verte: [fx('document-imprime/lien-pastille-verte.pdf')],
    rouge: [fx('document-imprime/lien-pastille-rouge.pdf')],
  },
  {
    // TF-2385 (retour du 28/09/2026, RV-205) — L'ÉQUILIBRE DES COLONNES SE LIT SUR LE PDF IMPRIMÉ. La page 1 d'un
    // dossier de compétences laissait 19,8 mm de vide sous les cartes (5,3 mm sur la version du 25/09), vu par la seule
    // sonde de la critique d'implémentation ; l'émulation d'impression de Playwright place les cartes 2,2 mm plus haut
    // que l'impression Chrome. Les deux fixtures sont un dossier de 3 pages en deux colonnes de cartes. La verte tient
    // des pieds égaux et 4,9 mm sous la page la plus pleine ; la rouge porte les deux défauts : DP4 (page 1, colonne de
    // droite 70,6 mm plus courte) et DP5 (page 2, 19,8 mm de vide, la mesure du retour).
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4', 'DP5'],
    verte: [fx('document-imprime/colonnes-verte.pdf')],
    rouge: [fx('document-imprime/colonnes-rouge.pdf')],
  },
  {
    // TF-2892 (retour RD-16 du 25/11/2026) — DP4 NE JUGE QUE DES COLONNES DE PAGE. Deux PDF de programmes de formation exportés
    // par Word, à UNE colonne de texte qui porte des tableaux de 2 et 3 colonnes, rendaient « colonnes déséquilibrées » (85,4 et
    // 151,2 mm) : les cellules d'une même colonne de tableau finissent à des hauteurs très différentes et se lisaient comme des
    // colonnes de page. La verte est ce motif construit à l'identique (une colonne, deux tableaux de 9 lignes, la dernière ligne
    // haute dans une seule colonne) : l'ancien code y rendait 100,9 mm d'écart. La rouge garde le vrai positif de DP4 ET porte un
    // tableau : écarter le tableau de la lecture ne doit pas masquer les deux vraies colonnes de cartes inégales.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4'],
    verte: [fx('document-imprime/programme-une-colonne-verte.pdf')],
    rouge: [fx('document-imprime/colonnes-tableau-rouge.pdf')],
  },
  {
    // TF-2892, 2e passe — LE TABLEAU SANS TRAIT. Le vrai programme Word du retour (pages 5 et 6, tableau « Objectif / Évaluation associée »)
    // n'a ni trait ni aplat de cellule : `find_tables` y rend 0 tableau et DP4 rendait 51,0 et 86,1 mm d'écart. Un tableau sans trait se
    // reconnaît à ses lignes : au moins 3 textes de deux colonnes commencent à la même ordonnée (0,3 mm). La verte est ce motif construit
    // sans trait ni aplat (la forme, pas le contenu du programme) : 60,0 mm d'écart rendus par le code d'avant. La rouge garde le vrai
    // positif en TEXTE : deux colonnes sans aucun aplat dont les blocs ne commencent pas aux mêmes ordonnées restent refusées.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4'],
    verte: [fx('document-imprime/programme-sans-trait-verte.pdf')],
    rouge: [fx('document-imprime/colonnes-texte-rouge.pdf')],
  },
  {
    // TF-2892, 3e passe — LES LIGNES FUSIONNÉES. Sur la page 4 d'un 2e programme Word réel (144,8 mm d'écart au retour), PyMuPDF fusionne la
    // plupart des lignes du tableau sans trait en blocs qui couvrent les deux colonnes : 2 blocs seulement de la colonne de droite restent
    // séparés, et ils ne s'alignent que sur 2 blocs de gauche, sous le seuil de 3. Un bloc dont des segments commencent dans les deux
    // colonnes est une ligne du tableau. La verte reproduit la forme (3 blocs fusionnés, 2 blocs de droite séparés ; 84,0 mm rendus par le
    // code d'avant) ; la rouge est le vrai positif en texte, qu'aucun bloc ne traverse.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4'],
    verte: [fx('document-imprime/programme-lignes-fusionnees-verte.pdf')],
    rouge: [fx('document-imprime/colonnes-texte-rouge.pdf')],
  },
  {
    // TF-3052 (retour du 05/12/2026, récidive de TF-1056 à TF-1061) — UNE CARTE DE PLEINE LARGEUR N'EST LA COLONNE D'AUCUNE. Deux fiches du même format
    // (24/11 et 05/12/2026) rendaient DP4 à 42,8 et 25,0 mm sans vide réel : un panneau latéral, deux colonnes de cartes et, en bas, une carte de la
    // largeur de la zone principale (moins de 60 % de la page, le panneau la resserrant). L'ancien code la rangeait dans la colonne de gauche, qui
    // absorbait celle de droite et finissait sous le panneau. La verte reproduit la forme (pieds égaux, 25,4 mm rendus par le code d'avant) ; la rouge
    // garde le vrai positif : une carte de moins à droite, 32,5 mm d'écart réel entre les deux colonnes, la carte de pleine largeur toujours là.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4'],
    verte: [fx('document-imprime/colonnes-pleine-largeur-verte.pdf')],
    rouge: [fx('document-imprime/colonnes-pleine-largeur-rouge.pdf')],
  },
  {
    // TF-2978 (décision R-58 du 01/12/2026) — UNE BORDURE EN TIRETS N'EST PAS UN APLAT. Sur une carte à fond #EFFDFB, bord de 2 px en tirets #0C7369
    // et texte #0C7369, Chromium dessine la bordure en centaines de polygones remplis (4 tracés de 622 segments sur le rectangle de la carte) :
    // DP2 lisait le texte sur #0C7369 (1,00:1). La verte porte deux cartes (coins arrondis, coins droits) et PASSE ; la rouge éclaircit le
    // texte à #8FD0C7 (1,67:1 sur l'aplat de la carte) et reste refusée en DP2, pour le contraste réel et non pour la bordure.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP2'],
    verte: [fx('document-imprime/cartes-pointillees-verte.pdf')],
    rouge: [fx('document-imprime/cartes-pointillees-rouge.pdf')],
  },
  {
    // TF-2979 (décision R-58 du 01/12/2026) — UN PDF DE PRÉSENTATION N'EST PAS UNE PAGE IMPRIMÉE : DP4. Le PDF exporté d'un deck PowerPoint
    // rendait 3 écarts de colonnes (24,7 à 56,4 mm) sur les encadrés d'un schéma de flux, alors que le même oracle sur le PPTX rendait PASS.
    // La verte est une diapositive de 3 colonnes d'encadrés de hauteurs différentes, aux métadonnées d'un export PowerPoint : DP4 n'est pas
    // jouée et la sortie le dit. La rouge est la MÊME page sans ces métadonnées : un PDF quelconque, DP4 la refuse (3 écarts).
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP4'],
    verte: [fx('document-imprime/deck-colonnes-verte.pdf')],
    rouge: [fx('document-imprime/deck-colonnes-rouge.pdf')],
  },
  {
    // TF-2982 (décision R-58 du 01/12/2026) — UN PDF DE PRÉSENTATION N'EST PAS UNE PAGE IMPRIMÉE : DP5. Le vide sous le dernier bloc d'une
    // diapositive était mesuré contre la diapositive la plus pleine (15 écarts, dont 3 intercalaires). La verte est un deck de 3
    // diapositives dont un intercalaire, aux métadonnées d'un export PowerPoint : DP5 n'est pas jouée. La rouge est la même sans elles :
    // la page 2 s'arrête 50,2 mm plus haut que la plus pleine, DP5 la refuse.
    document: true,
    oracle: 'oracle-document-imprime.mjs',
    regles: ['DP5'],
    verte: [fx('document-imprime/deck-intercalaire-verte.pdf')],
    rouge: [fx('document-imprime/deck-intercalaire-rouge.pdf')],
  },
  {
    // TF-2405 (D-203 (a), 10/11/2026) — LE CLIP DE PRÉSENTATION, JUGÉ COMME UN LIVRABLE. Le pipeline versé dans le skill
    // clip-de-presentation a rendu 28 clips avec, pour seuls contrôles, ffprobe lancé à la main et la lecture des planches ;
    // ses 6 défauts connus et ses étiquettes de 17 à 19 px ont été trouvés par les agents, pas par un oracle. La verte est un
    // clip court tiré du gabarit, avec la bibliothèque du SKILL : si le défaut de M.puce redescendait sous 24 px, elle
    // rougirait. La rouge porte un défaut par règle, du MP4 hors format au hasard dans le rendu. Les MP4 et les planches
    // sont synthétiques, fabriqués par fixtures/clip/generer.py. CL1 lit le MP4 par ffprobe : sans lui, le cas saute en le
    // disant, et le bloc « oracle-clip au détail » prouve plus bas que le verdict n'est alors jamais PASS.
    video: true,
    oracle: 'oracle-clip.mjs',
    regles: ['CL1', 'CL2', 'CL3', 'CL4', 'CL5', 'CL6', 'CL7'],
    verte: [fx('clip/verte')],
    rouge: [fx('clip/rouge')],
  },
  {
    // TF-2901 (lot Produit-82 du 27/11/2026) — LES 9 ÉCRANS QUE PERSONNE N'AVAIT NOMMÉS. Une nouvelle composition jugée sur 6 écrans refaits
    // (12 pages, tout PASS) laissait 9 autres écrans servis dans l'ancienne composition (capitales, plaques, cadres de 2 px, boutons en
    // pilule). oracle-composition lit UNE page contre la feuille de la composition et nomme les composants qu'elle ne dessine pas ; le mode
    // --site de run-oracles-design l'applique à toutes les pages que la navigation sert (bloc « run-oracles-design --site » plus bas).
    // La verte est une page de la nouvelle composition ; la rouge est la page « journal » de la fixture, qui emploie encore les classes de
    // l'ancienne (.contenu, .titre-capitales, .plaque, .plaque-titre, .btn-pilule : CO1 ×5) et une classe sans règle (CO2). CO3 et la
    // porte d'appel CO0 se jouent au bloc dédié : CO3 sort avant CO1, ils ne peuvent pas partager la rouge.
    oracle: 'oracle-composition.mjs',
    regles: ['CO1', 'CO2'],
    verte: [fx('site-servi/index.html'), '--composition', fx('site-servi/actifs/composition.css')],
    rouge: [fx('site-servi/journal.html'), '--composition', fx('site-servi/actifs/composition.css')],
  },
  {
    // TF-2910 (lot Produit-82 du 27/11/2026) — LES MAQUETTES SUIVENT LA CHARTE DE L'APPLICATION EXISTANTE. Consigne du porteur, mot pour mot :
    // « les maquettes doivent suivre la charte graphique de l'application existante, sinon il est difficile de se projeter sur le résultat
    // final une fois implémenté. » 18 maquettes à charte libre ont dû être refaites. La verte reprend les jetons de la charte (une couleur
    // écrite en rgb() et une en hex pour un hsl() de la charte : les formes ne comptent pas, la valeur oui ; une pile dont le repli diffère
    // passe). La rouge porte une couleur (--accent) et une police (--police-texte) absentes de la charte : CH1 et CH2 ; CH3 est joué par
    // une dispense au motif trop court (« court »), qui n'en est pas une et laisse les deux écarts bloquants. Les dispenses valables, la
    // porte d'appel CH0 et le branchement à run-oracles-design se jouent au bloc dédié plus bas.
    oracle: 'oracle-charte-application.mjs',
    regles: ['CH1', 'CH2', 'CH3'],
    verte: [fx('charte-application/maquette-verte.html'), '--charte', fx('charte-application/app.css')],
    rouge: [fx('charte-application/maquette-rouge.html'), '--charte', fx('charte-application/app.css'), '--dispense', 'court'],
  },
  {
    // TF-2890 (lot Produit-82 du 26/11/2026, RT-60) — UNE PAGE PORTÉE D'UNE MAQUETTE SE JUGE CONTRE ELLE. Une page déclarée portée de sa maquette
    // a passé render_page, la critique d'implémentation et la relecture d'intention sans la structure ni les composants de la maquette ; le
    // porteur l'a vu sur deux captures côte à côte. La verte reprend régions, composants et squelette avec un AUTRE balisage (flex au lieu de
    // grid, article au lieu de div, autres classes, autres chiffres). La rouge est la page d'une colonne sans panneau, sans recherche, sans
    // tuiles, la table devenue une liste : FM1, FM2, FM4, FM5 ; FM6 est joué par une admission au motif trop court (« court »), qui n'en est
    // pas une. FM3, les admissions valables, l'écran choisi par l'ancre, la planche et la porte FM0 se jouent au bloc dédié plus bas.
    rendu: true,
    oracle: 'oracle-fidelite-maquette.mjs',
    regles: ['FM1', 'FM2', 'FM4', 'FM5', 'FM6'],
    verte: [fx('fidelite-maquette/page-fidele.html'), '--maquette', fx('fidelite-maquette/maquette.html')],
    rouge: [fx('fidelite-maquette/page-infidele.html'), '--maquette', fx('fidelite-maquette/maquette.html'), '--admettre', 'liste=court'],
  },
  {
    // TF-2956 (décision R-58 du 01/12/2026) — LA COULEUR D'UNE SÉRIE SE DISTINGUE DE SON FOND. 31 couleurs de séries de deux tableaux de bord,
    // sous 3:1 contre la surface des panneaux, passaient toutes les critiques le 28/11/2026 : aucun oracle ne lisait la couleur d'un graphique.
    // Les deux fixtures sont le même tableau de bord (trois barres SVG, trois pastilles de légende déclarées, trois jetons --series-N, deux
    // thèmes). La verte tient 3:1 au moins en clair (de 5,0:1 à 6,7:1) et en sombre (de 7,0:1 à 10,6:1) ; la rouge porte des pastels sur la
    // surface claire (1,4:1 à 1,7:1) et des teintes sombres sur la surface sombre (1,7:1 à 2,0:1) : CS1 (marques) et CS2 (jetons), les deux thèmes.
    rendu: true,
    oracle: 'oracle-contraste-series.mjs',
    regles: ['CS1', 'CS2'],
    verte: [fx('contraste-series-verte.html')],
    rouge: [fx('contraste-series-rouge.html')],
  },
  {
    // TF-3017 (02/12/2026, retour de Produit-82) — DEUX CONTRÔLES D'UNE MÊME LIGNE NE MÈNENT PAS AU MÊME EFFET. Une correction a ajouté un sélecteur
    // de rôle sur chaque ligne d'une page de gestion des identités, alors que le bouton « Accorder Opérateur » de la même ligne changeait déjà le
    // rôle ; 3 parcours e2e, 2 tests ciblés et la critique d'implémentation étaient au vert, le porteur l'a vu à la première capture. C15 juge qu'un
    // même libellé mène à la même cible ; la réciproque n'était jugée nulle part. Les deux fixtures sont la même page : la rouge porte, sur chaque
    // ligne, le sélecteur de rôle (dont l'option « Opérateur » poste vers /identites/role avec le même identifiant) ET le bouton « Accorder Opérateur » ;
    // la verte n'a que le sélecteur. Le lien « Détail » et le bouton « Révoquer » de chaque ligne mènent ailleurs et ne sont pas en cause.
    rendu: true,
    oracle: 'oracle-effets-controles.mjs',
    regles: ['EC1'],
    verte: [fx('effets-controles-verte.html')],
    rouge: [fx('effets-controles-rouge.html')],
  },
  {
    // TF-3043 (03/12/2026, retour de Produit-82, RT-123) — LA NAVIGATION SERVIE NE PORTE QUE DES LIENS VERS DES PAGES, ET LA LISTE DE LA MAQUETTE. Un badge
    // d'état inerte, « Mise en service 0/3 », a vécu 7 jours comme entrée du volet de navigation d'une page reprise d'une maquette, entre deux liens ; la
    // maquette le plaçait dans l'inspecteur. render_page, oracle-exploitabilite et la comparaison des 6 écrans à la maquette étaient au vert : aucun juge ne
    // lisait la liste des entrées d'une navigation. La verte est la page fidèle (les quatre pages de la maquette en liens, le badge dans l'inspecteur, un
    // compteur à côté d'un lien, un titre de groupe, la page courante, un fil d'Ariane écarté) ; la rouge est le cas réel (le badge en paragraphe entre
    // deux liens, un lien à href « # », une page que la maquette n'a pas, une page de la maquette absente) : NS1, NS3, NS4 ; NS5 est joué par une
    // admission au motif trop court (« court »), qui n'en est pas une. NS2, les admissions valables, l'écran choisi par l'ancre et les portes se jouent au
    // bloc dédié plus bas.
    rendu: true,
    oracle: 'oracle-navigation-servie.mjs',
    regles: ['NS1', 'NS3', 'NS4', 'NS5'],
    verte: [fx('navigation-servie-verte.html'), '--maquette', fx('navigation-servie-maquette.html')],
    rouge: [fx('navigation-servie-rouge.html'), '--maquette', fx('navigation-servie-maquette.html'), '--admettre-entree', 'Statistiques=court'],
  },
  {
    // TF-3152 (07/12/2026, retour de Produit-82, RT-171) — UN EN-TÊTE SE JUGE À TOUTES LES LARGEURS DE 1024 À 1600 px, PAS SEULEMENT À CELLES DE LA GRILLE. Un en-tête
    // débordait de 1208 à 1320 px sur 9 rôles alors que la critique, à sa grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390), le jugeait PASS ; au-dessus, il se
    // comprimait sans qu'aucun juge le relève. La verte est un en-tête qui se replie avant de manquer de place, avec une sous-navigation à défilement voulu, un sous-menu
    // caché et un lien d'évitement hors écran (rien de cela n'est un défaut) ; la rouge casse en trois plages que la grille ne pose pas : EB1 de 1208 à 1320 px, EB3 de 1321
    // à 1440 px, EB2 de 1481 à 1560 px. Les seuils, les deux pas, les portes et le point d'entrée se jouent au bloc dédié plus bas.
    rendu: true,
    oracle: 'oracle-entete-balayage.mjs',
    regles: ['EB1', 'EB2', 'EB3'],
    verte: [fx('entete-balayage-verte.html')],
    rouge: [fx('entete-balayage-rouge.html')],
  },
];

const OUTILLAGE_RENDU = detecterOutillageRendu();
// TF-2386 : oracle-document-imprime lit les PPTX et les PDF par PyMuPDF et python-pptx. Sans eux il rend SKIP motivé
// (exit 2) ; la recette fait de même — un poste qui ne peut pas jouer ces cas ne casse pas ce que rien de son ressort n'a cassé.
const OUTILLAGE_DOCUMENT = (() => {
  for (const candidat of ['python', 'python3']) {
    const r = spawnSync(candidat, ['-c', 'import pymupdf, pptx'], { encoding: 'utf8' });
    if (!r.error && r.status === 0) return { ok: true, python: candidat };
  }
  return { ok: false, manque: 'aucun interpréteur Python (python / python3) n\'importe pymupdf et pptx' };
})();
// TF-2405 : oracle-clip lit le MP4 par ffprobe, trouvé par la même résolution que l'oracle (lib/ffprobe.mjs : PATH, puis
// python et static_ffmpeg). Sans lui, la règle CL1 rend SKIP motivé et la recette saute le cas qui en dépend, en le disant.
const OUTILLAGE_VIDEO = trouverFfprobe();

function lancer(cas, argv) {
  const bin = cas.python ? PYTHON : process.execPath;
  const script = cas.script || path.join(ici, cas.oracle);
  const r = spawnSync(bin, [script, ...argv, '--json-only'], {
    encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' },
  });
  let json = null;
  try { json = JSON.parse(r.stdout.trim()); } catch { /* sortie illisible */ }
  return { code: r.status, json, brut: r.stdout };
}

let echecs = 0;
const ligne = (ok, txt) => { console.log(`${ok ? '  ok  ' : ' ÉCHEC'} ${txt}`); if (!ok) echecs++; };
// La valeur fausse que les fixtures erreurs-formulaire-verte.html et erreurs-formulaire-verifier-verte.html déclarent (data-valeur-fausse) est
// le nom d'un produit. Les assertions qui lisent le message de ces fixtures doivent la porter telle quelle ; le hameçon de commit remplace un
// nom écrit en clair dans un fichier indexé, jamais dans les fixtures : le même texte ne peut donc pas être écrit dans les deux. Assemblé ici,
// il n'est pas écrit dans ce fichier (les formulaires jetables du banc, eux, sont cohérents d'un bout à l'autre et ne dépendent pas de ce nom).
const NOM_FIXTURE = 'suivibudget';

// TF-2562 — deux écritures d'une même racine ne se comparent pas par égalité de chaînes : `path.resolve` ne normalise ni la lettre
// de lecteur ni la casse (« c:/dev/x » contre « C:\dev\x »), et le dossier temporaire du poste peut s'écrire en 8.3. On compare les
// chemins réels (fs.realpathSync.native rend la forme canonique du disque), sans casse sous Windows.
const cheminReel = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const memeChemin = (a, b) => {
  if (!a || !b) return false;
  const [x, y] = [cheminReel(a), cheminReel(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

const sautes = [];

for (const cas of CAS) {
  console.log(`\n${cas.oracle}`);

  if (cas.rendu && !OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push(cas.oracle);
    continue;
  }

  if (cas.document && !OUTILLAGE_DOCUMENT.ok) {
    console.log(`  SKIP  outillage de lecture des documents indisponible : ${OUTILLAGE_DOCUMENT.manque}`);
    sautes.push(cas.oracle);
    continue;
  }

  if (cas.video && !OUTILLAGE_VIDEO.ok) {
    console.log(`  SKIP  ${OUTILLAGE_VIDEO.manque}`);
    sautes.push(cas.oracle);
    continue;
  }

  // TF-0830 : le sceau d'un composant embarqué se vérifie CONTRE LA SOURCE du socle. Sans
  // le socle installé, la vérification ne peut pas avoir lieu — et un poste qui ne peut pas
  // la faire ne doit pas non plus faire échouer une garantie que rien de son ressort n'a
  // cassé. Le saut se dit, comme pour l'outillage de rendu et pour Python.
  if (cas.socle && !fs.existsSync(path.join(os.homedir(), '.claude', 'skills', ...cas.socle.split('/')))) {
    console.log(`  SKIP  source du socle absente : ~/.claude/skills/${cas.socle}`);
    sautes.push(cas.oracle);
    continue;
  }

  if (cas.python && !PYTHON) {
    // Même doctrine que self-test-baseline : un poste sans Python ne fait pas
    // échouer une garantie que rien de son ressort n'a cassé — mais le saut se dit.
    console.log('  SKIP  interpréteur python introuvable dans le PATH (python / python3)');
    sautes.push(cas.oracle);
    continue;
  }

  const v = lancer(cas, cas.verte);
  ligne(v.code === 0, `verte · exit 0 (obtenu ${v.code})`);
  ligne(v.json?.verdict === 'PASS', `verte · verdict PASS (obtenu ${v.json?.verdict})`);

  const r = lancer(cas, cas.rouge);
  ligne(r.code === 1, `rouge · exit 1 (obtenu ${r.code})`);
  ligne(r.json?.verdict === 'FAIL', `rouge · verdict FAIL (obtenu ${r.json?.verdict})`);

  const cleRegle = cas.cleRegle || 'regle';
  const findings = cas.findingsDe ? cas.findingsDe(r.json || {}) : (r.json?.findings || []);
  const vues = new Set(findings.map(f => f[cleRegle]));
  const manquantes = cas.regles.filter(x => !vues.has(x));
  ligne(manquantes.length === 0, `rouge · ${cas.regles.length} règles déclenchées${manquantes.length ? ' — manquantes : ' + manquantes.join(', ') : ''}`);

  const contrat = cas.contrat || CONTRAT_MJS;
  const absents = contrat.filter(k => !(k in (r.json || {})));
  ligne(absents.length === 0, `contrat JSON complet${absents.length ? ' — champs absents : ' + absents.join(', ') : ''}`);
  ligne(Array.isArray(r.json?.non_juge) && r.json.non_juge.length > 0, 'non_juge déclaré et non vide');
}

// TF-3188 — un aplat se juge par son tracé : les fixtures ci-dessus disent PASS et FAIL, ce bloc dit POURQUOI. Une rouge qui échoue pour une autre
// raison que la bonne ne prouverait rien (une règle sans fixture rouge n'est pas prouvée) : le constat de l'anneau cite la couleur de l'arc clair,
// celui des disques le seul texte de 140 pt, celui des pastilles la seule puce détachée. Les fixtures de rectangles pleins gardent leur comportement
// par les cas des règles DP1 à DP6 ci-dessus (deck, livret, colonnes, puces : aucun n'a de tracé).
if (OUTILLAGE_DOCUMENT.ok) {
  console.log(String.fromCharCode(10) + 'oracle-document-imprime.mjs (TF-3188) — le tracé réel d\'un aplat, pas son rectangle englobant');
  const doc = f => lancer({ oracle: 'oracle-document-imprime.mjs' }, [fx('document-imprime/' + f)]);
  const dp = (r, regle) => (r.json?.findings || []).filter(f => f.regle === regle);
  const nj = (r, motif) => (r.json?.non_juge || []).some(m => m.includes(motif));

  const anneauRouge = doc('anneau-rouge.pdf');
  ligne(dp(anneauRouge, 'DP2').length === 1 && /#C5D6EF sur #DCE9FB/.test(dp(anneauRouge, 'DP2')[0]?.msg || '') && /42 %/.test(dp(anneauRouge, 'DP2')[0]?.msg || ''),
    `anneau rouge · « 42 % » lu sur l'arc CLAIR #DCE9FB (1,20:1), le seul constat : ni l'arc sombre ni le trou ne sont lus (obtenu ${dp(anneauRouge, 'DP2').map(f => f.msg.slice(0, 70)).join(' | ') || 'aucun'})`);
  const anneauVerte = doc('anneau-verte.pdf');
  ligne(dp(anneauVerte, 'DP2').length === 0 && dp(anneauVerte, 'DP3').length === 0,
    `anneau verte · « 42 % », « IA » et « 3 à 4 » ne rendent ni DP2 ni DP3 (obtenu ${dp(anneauVerte, 'DP2').length} DP2, ${dp(anneauVerte, 'DP3').length} DP3)`);
  ligne(nj(anneauVerte, 'lu(s) par leur TRACÉ'), 'anneau verte · les 3 arcs lus par leur tracé sont comptés au non_juge, jamais en silence');

  const disquesRouge = doc('disques-rouge.pdf');
  ligne(dp(disquesRouge, 'DP3').length === 1 && /Validation finale/.test(dp(disquesRouge, 'DP3')[0]?.msg || ''),
    `disques rouge · seule l'étiquette de 140 pt centrée dans un disque de 60 pt déborde ; les 3 étiquettes à cheval ne sont pas dites déborder (obtenu ${dp(disquesRouge, 'DP3').length} DP3)`);

  const pastillesRouge = doc('lien-pastille-rouge.pdf');
  ligne(dp(pastillesRouge, 'DP6').length === 1 && /Restitution/.test(dp(pastillesRouge, 'DP6')[0]?.msg || '') && nj(pastillesRouge, '2 pastille(s) reliée(s) à un trait'),
    `pastilles rouge · seule la pastille détachée de son trait est jugée (puce décalée de 4,3 pt) ; les 2 points d'attache sont comptés au non_juge (obtenu ${dp(pastillesRouge, 'DP6').length} DP6)`);
  const pastillesVerte = doc('lien-pastille-verte.pdf');
  ligne(dp(pastillesVerte, 'DP6').length === 0 && nj(pastillesVerte, '3 pastille(s) reliée(s) à un trait'),
    `pastilles verte · les 3 points d'attache ne rendent aucun DP6 et sont comptés au non_juge (obtenu ${dp(pastillesVerte, 'DP6').length} DP6)`);
}

// TF-0921 — la bibliothèque de sélecteurs, aux DEUX sens et à l'unité. Elle est partagée par
// `oracle-declencheurs` et `oracle-surcouche` : la juger seulement à travers eux laisserait sa
// branche décisive invisible. Le fait : le 05/09, l'appariement par jeton lisait toute une page
// en boutons fantômes ; le 08/09, la même mécanique dormait intacte dans l'oracle de sur-couche,
// où un élément héritait d'une bordure d'un sélecteur COMPOSÉ dont il ne portait qu'un jeton —
// et le contrôle passait POUR LA MAUVAISE RAISON, le seul verdict qui ne se signale pas.
{
  console.log(String.fromCharCode(10) + 'lib/selecteurs.mjs (TF-0921) — appariement au dernier compound, deux sens');
  const { declarationsPour, correspond } = await import('./lib/selecteurs.mjs');
  const regles = [{ selector: '.choix-dossier.compacte', body: 'border: 1px solid var(--trait); background: var(--fond-eleve)', atRules: [] },
                  { selector: '.choix-dossier', body: 'padding: 24px', atRules: [] }];
  const unSeulJeton = { tag: 'dialog', attrs: { class: 'choix-dossier' } };
  const lesDeux = { tag: 'dialog', attrs: { class: 'choix-dossier compacte' } };
  // Sens ROUGE — celui qui a coûté : un jeton ne suffit pas.
  ligne(!declarationsPour(unSeulJeton, regles).has('border'),
    'sens rouge · un élément ne portant qu\'UN jeton d\'un sélecteur composé n\'hérite pas de ses déclarations');
  // Sens VERT — et la règle s'applique bel et bien quand toutes ses conditions sont tenues :
  // un appariement qui ne trouverait plus rien serait l'excès inverse, tout aussi faux.
  ligne(declarationsPour(lesDeux, regles).get('border') === '1px solid var(--trait)',
    'sens vert · l\'élément qui porte TOUTES les conditions du compound hérite bien de la règle');
  ligne(declarationsPour(unSeulJeton, regles).get('padding') === '24px',
    'sens vert · la règle simple qui le désigne s\'applique toujours — la correction resserre, elle n\'aveugle pas');
  // L'ancêtre n'est pas remonté : c'est l'approximation LARGE déclarée au non_juge des deux
  // oracles. Elle est verrouillée ici pour qu'un durcissement futur soit un choix, pas une dérive.
  ligne(correspond({ tag: 'button', attrs: { class: 'cd-btn' } }, '.modale .cd-btn'),
    'approximation déclarée · l\'ancêtre d\'un sélecteur descendant n\'est pas remonté (non_juge des deux oracles)');
  // Les attributs sont des conditions de compound comme les autres — c'est ce qui a permis de
  // supprimer la liste de jetons `popover` / `role` de l'oracle de sur-couche sans rien perdre.
  ligne(correspond({ tag: 'div', attrs: { role: 'dialog' } }, '[role="dialog"]')
     && !correspond({ tag: 'div', attrs: { role: 'alertdialog' } }, '[role="dialog"]'),
    'attributs · [role="dialog"] est une condition du compound, jugée par la règle générale');
}

// TF-1074 — I7 mesure-t-elle l'INVARIANT, ou seulement une grandeur qui lui est corrélée ?
// La question n'est pas « la règle se déclenche-t-elle », mais « se déclenche-t-elle là où
// l'empreinte se tait, et se tait-elle là où l'empreinte crierait ». Les deux cas vivent
// dans les fixtures ; ce bloc les nomme un par un, sinon le compte de règles déclenchées
// laisserait passer une I7 qui ne saurait faire que de l'empreinte.
{
  console.log(String.fromCharCode(10) + 'oracle-images I7 (TF-1074) — la corrélation rompue, aux deux sens');
  const lire = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-images.mjs'), fx(f), '--json-only'], { encoding: 'utf8' });
    return { code: r.status, json: JSON.parse(r.stdout.trim()) };
  };
  const rouge = lire('images-variantes-rouge.html');
  const i7 = rouge.json.findings.filter(f => f.regle === 'I7');
  // Sens 1 — le cas littéral du 25/08 : deux variantes, un seul fichier.
  ligne(i7.some(f => f.sev === 'bloquant' && /octet pour octet/.test(f.msg)),
    'sens 1 · empreintes identiques entre deux variantes déclarées — refusé');
  // Sens 2 — CELUI QUI COMPTE : les empreintes diffèrent, un contrôle d'empreinte
  // rendrait PASS, et les deux variantes posent pourtant la même encre.
  ligne(i7.some(f => f.sev === 'bloquant' && /empreintes DIFFÉRENTES et posent la même encre/.test(f.msg)),
    'sens 2 · empreintes DIFFÉRENTES et encre identique — refusé là où l\'empreinte se tait');
  // Sens 3 — la fixture verte rompt la corrélation dans l'autre sens : onze octets
  // d'écart sur 235, même longueur, mêmes identifiants, même géométrie. Une règle qui
  // jugerait la DISTANCE entre les deux fichiers refuserait une variante légitime.
  const verte = lire('images-variantes-verte.html');
  ligne(verte.code === 0 && !verte.json.findings.some(f => f.regle === 'I7' && f.sev !== 'info'),
    'sens 3 · variante légitime à onze octets d\'écart (mêmes ids, même géométrie, seules les couleurs changent) — acceptée');
  // Et la limite se dit : une paire matricielle n'est jugée que sur son empreinte.
  ligne(verte.json.non_juge.some(n => /variantes matricielles/.test(n)),
    'limite déclarée · l\'encre d\'une paire matricielle est portée au non_juge, jamais devinée');
}

// TF-1066 — LA GRILLE EST UNE DONNÉE, ET ELLE NE DOIT PLUS DÉRIVER. Le 12/09/2026, la
// largeur de conception est passée à 1920 px et la grille de vérification au 4K dans
// run-oracles-design.mjs et oracle-baseline.mjs ; rendu-comparatif.mjs, dans le même
// dossier, est resté à `1920,1440,1024,768,390`. Quatre jours durant, un correctif comparé
// avant/après ne voyait rien de ce qui se passe à 2560 et à 3840 — et rien ne le disait.
// La grille vit désormais dans corpus/grille-viewports.json, datée et sourcée. Ce bloc
// verrouille les trois choses qui peuvent la faire mentir : un consommateur qui la recopie,
// une donnée absente que l'on devine, une donnée incohérente que l'on moyenne.
{
  console.log(String.fromCharCode(10) + 'lib/grille.mjs (TF-1066) — la grille de largeurs, lue au corpus et jamais devinée');
  const { lireGrille, FICHIER_GRILLE } = await import('./lib/grille.mjs');

  // Sens VERT — la donnée du corpus arrive telle quelle, triée du plus large au plus étroit.
  const g = lireGrille();
  const corpus = JSON.parse(fs.readFileSync(FICHIER_GRILLE, 'utf8'));
  ligne(g.rendus === [...corpus.rendu].sort((a, b) => b - a).join(',')
     && g.baselines === [...corpus.baseline].sort((a, b) => b - a).join(',')
     && g.largeurConception === corpus.largeur_conception,
    `sens vert · les grilles viennent du corpus — conception ${g.largeurConception} px, rendu ${g.rendus}, baseline ${g.baselines}`);
  ligne(Boolean(g.source) && Boolean(g.date),
    `donnée datée et sourcée · date ${g.date}, source déclarée (${(g.source || '').slice(0, 48)}…)`);

  // Sens ROUGE 1 — donnée absente : on LÈVE. Un repli silencieux rendrait un verdict vrai
  // sur une grille que personne n'a choisie, et c'est le seul verdict qui ne se signale pas.
  const leve = f => { try { lireGrille(fx(f)); return null; } catch (e) { return e.message; } };
  const sansRendu = leve('grille-viewports-rouge-sans-rendu.json');
  ligne(Boolean(sansRendu) && /rendu/.test(sansRendu),
    'sens rouge · grille sans liste de rendu — lève, aucun repli sur une grille devinée');

  // Sens ROUGE 2 — donnée incohérente : vérifier partout SAUF à la largeur où l'écran a été
  // dessiné est exactement le défaut que TF-1066 corrige. Il se refuse, il ne s'arbitre pas.
  const horsGrille = leve('grille-viewports-rouge-conception-hors-grille.json');
  ligne(Boolean(horsGrille) && /largeur de conception/.test(horsGrille),
    'sens rouge · largeur de conception absente de la grille de rendu — lève');

  // ANTI-DÉRIVE — aucun des trois consommateurs ne garde sa propre copie de la grille.
  // C'est le verrou qui manquait le 12/09 : la règle avait été écrite, pas propagée.
  for (const consommateur of ['run-oracles-design.mjs', 'oracle-baseline.mjs', 'rendu-comparatif.mjs']) {
    const code = fs.readFileSync(path.join(ici, consommateur), 'utf8');
    const listesEnDur = code.split(String.fromCharCode(10))
      .filter(l => !l.trim().startsWith('//'))
      .filter(l => /['"`]\s*\d{3,4}(?:\s*,\s*\d{3,4}){2,}\s*['"`]/.test(l));
    ligne(listesEnDur.length === 0 && /lib\/grille\.mjs/.test(code),
      `anti-dérive · ${consommateur} lit la grille au corpus et n'en garde aucune copie${listesEnDur.length ? ' — copie trouvée : ' + listesEnDur[0].trim().slice(0, 70) : ''}`);
  }

  // CONCORDANCE DE LA PROSE — les documents qui ÉNONCENT la grille aux producteurs disent
  // la même chose que la donnée. Un contrat qui prescrit 1440 pendant que l'oracle rend à
  // 3840 fait travailler le concepteur contre son juge.
  const MEMES = [
    'skills/ameliore-le-design/references/contrat-technique.md',
    'skills/ameliore-le-design/references/criteres-sortie.md',
    'skills/ameliore-le-design/SKILL.md',
    'skills/critique-le-design/references/grille.md',
  ];
  for (const doc of MEMES) {
    const texte = fs.readFileSync(path.join(ici, '..', doc), 'utf8');
    const suites = [...texte.matchAll(/\b\d{3,4}\b(?:\s*[,/]\s*\d{3,4}\b)+/g)]
      .map(m => m[0].split(/[,/]/).map(s => Number(s.trim())).join(','));
    ligne(suites.includes(g.rendus),
      `concordance · ${doc} énonce la grille du corpus (${g.rendus})`);
  }
}

// TF-0335 — le générateur de DESIGN.md n'est pas un oracle (il ne rend pas de verdict), mais
// c'est un exécutable de ce dépôt, et le seul qui n'avait aucun verrou. Sa régression ne se
// serait vue qu'en AVAL, chez forge-development, sur un produit réel. Il est donc joué ici :
// un contrôle que rien ne lance n'est pas un garde-fou.
{
  console.log(String.fromCharCode(10) + 'skills/systeme-de-marque/scripts/generer-design-md.mjs');
  const r = spawnSync(process.execPath,
    [path.join(ici, '..', 'skills', 'systeme-de-marque', 'scripts', 'self-test.mjs')],
    { encoding: 'utf8' });
  const derniere = ((r.stdout || '').trim().split(String.fromCharCode(10)).pop() || '').trim();
  ligne(r.status === 0, `self-test du générateur · exit 0 (obtenu ${r.status}) — ${derniere}`);
}

// TF-1241 (22/09/2026) — LA PASSE D'IMPUTATION AU SOCLE, PROUVÉE SUR UN SOCLE D'ESSAI.
//
// POURQUOI UN SOCLE D'ESSAI. Depuis le 15/09 (51a783f), la fixture verte de TF-0830 embarque le
// composant NETTOYÉ du socle réel : elle passe sans la moindre imputation, et elle ne prouve plus
// rien de ce que son commentaire annonce (« ses 20 constats rendus dans socle_exempte » — il y en a
// zéro). Tant que le socle réel est propre, AUCUNE fixture ne peut porter à la fois un sceau vérifié
// et des constats : la passe n'était plus exercée par personne. D'où un socle posé pour la recette
// (FORGE_SKILLS_INSTALLES, que lib/socle.mjs honore désormais), dont le composant est volontairement
// SALE et scellé JUSTE.
//
// CE QUI EST PROUVÉ, DANS CET ORDRE : (1) l'oracle DIRECT échoue sur la page — c'est ce que le lanceur
// général de quality-oracles jouait avant TF-1241 ; (2) le point d'entrée en mode `--oracle <juge>
// --contrat-runner` passe, rend la forme d'entrée du lanceur, et met les constats au compte du socle
// sans les effacer ; (3) le même bloc au sceau altéré d'un caractère échoue — deux commentaires
// n'exemptent de rien.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design.mjs --oracle <juge> --contrat-runner (TF-1241, socle d\'essai)');
  const { createHash } = await import('node:crypto');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'socle-essai-'));
  try {
    const dossierSocle = path.join(racineEssai, 'digit-ai-page-html', 'assets');
    fs.mkdirSync(dossierSocle, { recursive: true });
    const sale = '.tf-btn.tf-on { background: #2563EB; color: #fff; padding: 7px 13px; }\n'
      + '.tf-opts label:hover { background: #f6f8fc; }\n';
    fs.writeFileSync(path.join(dossierSocle, 'table-filters.css'), sale, 'utf8');
    const sceau = createHash('sha256').update(sale, 'utf8').digest('hex');
    const bloc = (empreinte) => '<!-- COMPOSANT-EMBARQUE:DEBUT table-filters.css socle=digit-ai-page-html/assets -->\n'
      + `<style data-composant="table-filters.css" data-empreinte="sha256:${empreinte}">\n${sale.replace(/\n+$/, '')}\n</style>\n`
      + '<!-- COMPOSANT-EMBARQUE:FIN table-filters.css -->';
    // La page hôte est la fixture verte de TF-0830, dont SEUL le bloc embarqué est remplacé : tout
    // le reste de la page est donc déjà jugé propre par les cas ci-dessus.
    const hote = fs.readFileSync(fx('socle-embarque-verte.html'), 'utf8');
    const motif = /<!--\s*COMPOSANT-EMBARQUE:DEBUT table-filters\.css[\s\S]*?<!--\s*COMPOSANT-EMBARQUE:FIN table-filters\.css\s*-->/;
    const juste = path.join(racineEssai, 'page-sceau-juste.html');
    const altere = path.join(racineEssai, 'page-sceau-altere.html');
    fs.writeFileSync(juste, hote.replace(motif, bloc(sceau)), 'utf8');
    fs.writeFileSync(altere, hote.replace(motif, bloc((sceau[0] === 'a' ? 'b' : 'a') + sceau.slice(1))), 'utf8');
    const env = { ...process.env, FORGE_SKILLS_INSTALLES: racineEssai };
    const jouer = (args) => {
      const r = spawnSync(process.execPath, args, { encoding: 'utf8', env });
      let json = null; try { json = JSON.parse((r.stdout || '').trim()); } catch { /* sortie illisible, jugée ci-dessous */ }
      return { code: r.status, json };
    };
    for (const juge of ['tokens', 'slop']) {
      const direct = jouer([path.join(ici, `oracle-${juge}.mjs`), juste, '--json-only']);
      ligne(direct.json?.verdict === 'FAIL', `${juge} · direct sur le composant sale scellé juste : FAIL (obtenu ${direct.json?.verdict}) — ce que le lanceur général jouait`);
      const runner = jouer([path.join(ici, 'run-oracles-design.mjs'), juste, '--oracle', juge, '--contrat-runner', '--json-only']);
      const cles = ['oracle', 'domaine', 'artefact', 'verdict', 'findings', 'non_juge'].filter(k => !(k in (runner.json || {})));
      ligne(runner.code === 0 && runner.json?.verdict === 'PASS', `${juge} · mode lanceur, sceau juste : PASS exit 0 (obtenu ${runner.json?.verdict}, exit ${runner.code})`);
      ligne((runner.json?.socle_exempte?.findings || []).length > 0, `${juge} · les constats du socle sont RENDUS dans socle_exempte, pas effacés (${(runner.json?.socle_exempte?.findings || []).length})`);
      ligne(cles.length === 0, `${juge} · forme d'entrée du lanceur complète${cles.length ? ' — absents : ' + cles.join(', ') : ''}`);
      const faux = jouer([path.join(ici, 'run-oracles-design.mjs'), altere, '--oracle', juge, '--contrat-runner', '--json-only']);
      ligne(faux.code === 1 && faux.json?.verdict === 'FAIL', `${juge} · mode lanceur, sceau altéré d'un caractère : FAIL exit 1 (obtenu ${faux.json?.verdict}, exit ${faux.code})`);
    }
    // LE SENS QUI MANQUAIT : UNE FAUTE DE L'AUTEUR, PLACÉE APRÈS UN BLOC DU SOCLE, RESTE À L'AUTEUR
    // (22/09/2026, trouvé en jugeant une page d'étude du pilot). Le neutraliseur vide le bloc du socle
    // en gardant les lignes du HTML, mais la balise <style> disparaît avec lui : les lignes du CSS,
    // que l'oracle des jetons cite dans chaque constat (« ligne ~N du CSS »), se DÉCALENT pour tout ce
    // qui suit. Le même constat changeait alors d'identité entre les deux passes, et une couleur en
    // dur écrite par l'auteur passait au compte du socle — effacée du verdict. Une passe
    // d'imputation qui efface une faute de l'auteur est pire que pas de passe du tout.
    const fauteAuteur = hote.replace(motif, bloc(sceau)).replace('</head>', '<style>.faute-auteur{color:#123456}</style></head>');
    const pageFaute = path.join(racineEssai, 'page-faute-auteur.html');
    fs.writeFileSync(pageFaute, fauteAuteur, 'utf8');
    const fa = jouer([path.join(ici, 'run-oracles-design.mjs'), pageFaute, '--oracle', 'tokens', '--contrat-runner', '--json-only']);
    const aLAuteur = (fa.json?.findings || []).some(f => f.regle === 'T1' && /123456/i.test(f.msg || ''));
    const auSocle = (fa.json?.socle_exempte?.findings || []).some(f => /123456/i.test(f.msg || ''));
    ligne(fa.json?.verdict === 'FAIL' && aLAuteur && !auSocle,
      `tokens · une couleur en dur de l'AUTEUR placée après le bloc du socle reste à l'auteur : FAIL, T1 sur « .faute-auteur », rien au compte du socle (obtenu ${fa.json?.verdict}, à l'auteur ${aLAuteur}, au socle ${auSocle})`);
  } finally {
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1876 (lot Produit-84 du 16/10/2026, option (a) par R-58 le 19/10) — LA FEUILLE DU GABARIT POSÉE PAR
// LE POSEUR EST UNE FEUILLE DU SOCLE. `embarquer-composants.mjs --poser … --composants boilerplate.css`
// scelle la feuille du gabarit, source SYNTHÉTIQUE extraite du premier <style> de boilerplate.html ;
// lib/socle.mjs cherchait un fichier boilerplate.css, ne le trouvait pas et jugeait la feuille comme
// celle de l'auteur (mesuré sur une page minimale : FAIL, 2 écarts durs bascule, 13 avertissements). Même
// socle d'essai que TF-1241, dont le gabarit porte une feuille volontairement SALE, scellée JUSTE. Les sens
// rouges bornent l'exemption : sceau altéré, copie éditée sur place, gabarit absent, et la même feuille
// écrite par l'auteur hors du bloc restent jugés.
{
  console.log(String.fromCharCode(10) + 'lib/socle.mjs (TF-1876) — la feuille boilerplate.css posée par le poseur est reconnue comme feuille du socle');
  const { createHash } = await import('node:crypto');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'socle-feuille-'));
  try {
    const dossierSocle = path.join(racineEssai, 'digit-ai-page-html', 'assets');
    fs.mkdirSync(dossierSocle, { recursive: true });
    const sale = '.tf-btn.tf-on { background: #2563EB; color: #fff; padding: 7px 13px; }\n'
      + '.tf-opts label:hover { background: #f6f8fc; }';
    // Un second <style> au gabarit : seul le PREMIER est la feuille, comme chez le poseur.
    fs.writeFileSync(path.join(dossierSocle, 'boilerplate.html'),
      `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>g</title><style>\n${sale}\n</style><style>.autre{color:#654321}</style></head><body></body></html>`, 'utf8');
    const sceau = createHash('sha256').update(sale, 'utf8').digest('hex');
    const bloc = (empreinte, corps = sale) => '<!-- COMPOSANT-EMBARQUE:DEBUT boilerplate.css — copie du socle digit-ai-page-html/assets/boilerplate.css -->\n'
      + `<style data-composant="boilerplate.css" data-empreinte="sha256:${empreinte}">\n${corps}\n</style>\n`
      + '<!-- COMPOSANT-EMBARQUE:FIN boilerplate.css -->';
    const hote = fs.readFileSync(fx('socle-embarque-verte.html'), 'utf8');
    const motif = /<!--\s*COMPOSANT-EMBARQUE:DEBUT table-filters\.css[\s\S]*?<!--\s*COMPOSANT-EMBARQUE:FIN table-filters\.css\s*-->/;
    const ecrire = (nom, contenu) => { const f = path.join(racineEssai, nom); fs.writeFileSync(f, contenu, 'utf8'); return f; };
    const juste = ecrire('feuille-juste.html', hote.replace(motif, bloc(sceau)));
    const altere = ecrire('feuille-sceau-altere.html', hote.replace(motif, bloc((sceau[0] === 'a' ? 'b' : 'a') + sceau.slice(1))));
    const editee = ecrire('feuille-editee.html', hote.replace(motif, bloc(sceau, sale + '\n.ajout-auteur { color: #123456; }')));
    const auteur = ecrire('feuille-auteur.html', hote.replace(motif, `<style>\n${sale}\n</style>`));
    const jouer = (args, racine = racineEssai) => {
      const r = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, FORGE_SKILLS_INSTALLES: racine } });
      let json = null; try { json = JSON.parse((r.stdout || '').trim()); } catch { /* sortie illisible, jugée ci-dessous */ }
      return { code: r.status, json };
    };
    const runner = (f, racine) => jouer([path.join(ici, 'run-oracles-design.mjs'), f, '--oracle', 'tokens', '--contrat-runner', '--json-only'], racine);
    const direct = jouer([path.join(ici, 'oracle-tokens.mjs'), juste, '--json-only']);
    ligne(direct.json?.verdict === 'FAIL', `sens témoin · direct sur la feuille sale : FAIL (obtenu ${direct.json?.verdict}) — ce que la critique imputait à l'auteur`);
    const v = runner(juste);
    const exemptee = v.json?.socle_exempte;
    ligne(v.code === 0 && v.json?.verdict === 'PASS' && (exemptee?.verifies || []).some(b => b.nom === 'boilerplate.css') && (exemptee?.declares || []).length === 0,
      `sens vert · feuille boilerplate.css scellée juste : reconnue vérifiée, aucun bloc déclaré non vérifiable, PASS exit 0 (obtenu ${v.json?.verdict}, exit ${v.code}, vérifiés ${(exemptee?.verifies || []).length}, déclarés ${(exemptee?.declares || []).length})`);
    ligne((exemptee?.findings || []).length > 0, `sens vert · ses constats sont RENDUS dans socle_exempte, pas effacés (${(exemptee?.findings || []).length})`);
    const a = runner(altere);
    ligne(a.code === 1 && a.json?.verdict === 'FAIL' && (a.json?.socle_exempte?.declares || []).some(b => b.nom === 'boilerplate.css' && /empreinte déclarée ≠/.test(b.raison)),
      `sens rouge · sceau altéré d'un caractère : FAIL exit 1, bloc déclaré non vérifiable pour « empreinte ≠ source » (obtenu ${a.json?.verdict}, exit ${a.code})`);
    const e = runner(editee);
    ligne(e.code === 1 && e.json?.verdict === 'FAIL' && (e.json?.socle_exempte?.declares || []).some(b => b.nom === 'boilerplate.css' && /copie éditée sur place/.test(b.raison)),
      `sens rouge · feuille éditée sur place sous un sceau juste : FAIL exit 1, « copie éditée sur place » (obtenu ${e.json?.verdict}, exit ${e.code})`);
    const au = runner(auteur);
    ligne(au.code === 1 && au.json?.verdict === 'FAIL' && (au.json?.socle_exempte?.verifies || []).length === 0,
      `sens rouge · la même feuille écrite par l'auteur, hors de tout bloc : FAIL exit 1, rien d'exempté (obtenu ${au.json?.verdict}, exit ${au.code})`);
    const sg = runner(juste, path.join(racineEssai, 'vide'));
    ligne(sg.code === 1 && sg.json?.verdict === 'FAIL' && (sg.json?.socle_exempte?.declares || []).some(b => b.nom === 'boilerplate.css' && /source du socle introuvable/.test(b.raison)),
      `sens rouge · gabarit absent du socle installé : le sceau ne se confronte à rien, FAIL, « source du socle introuvable » (obtenu ${sg.json?.verdict}, exit ${sg.code})`);
  } finally {
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1322 (D-13 (a) du 23/09/2026) — UNE PORTÉE, DEUX JUGES. Le lanceur général de quality-oracles
// jouait oracle-mobile sur toute page HTML, là où ce point d'entrée le réserve aux cibles mobiles :
// une page conforme du socle y échouait par les barres collées du gabarit lui-même. La règle vit
// désormais dans lib/cible-mobile.mjs ; oracle-mobile la consulte sous `--si-cible-mobile`, l'option
// que le registre de quality-oracles lui passe. Les sens tenus, chacun sur une page écrite ici :
{
  console.log(String.fromCharCode(10) + 'lib/cible-mobile.mjs (TF-1322) — le contrat tactile ne juge que les cibles mobiles, aux deux lanceurs');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'cible-mobile-'));
  try {
    const page = (tete) => `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">${tete}<title>t</title>`
      + '<style>header.colle{position:sticky;top:0}</style></head><body><header class="colle">en-tete</header>'
      + '<main><p>corps</p></main></body></html>';
    const bureau = path.join(dossier, 'bureau.html');
    const mobile = path.join(dossier, 'mobile.html');
    fs.writeFileSync(bureau, page('<meta name="viewport" content="width=device-width, initial-scale=1.0">'), 'utf8');
    fs.writeFileSync(mobile, page('<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">'), 'utf8');
    const jouerMobile = (...a) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-mobile.mjs'), ...a, '--json-only'], { encoding: 'utf8' });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json };
    };
    const a = jouerMobile(bureau, '--si-cible-mobile');
    ligne(a.code === 2 && a.json?.verdict === 'SKIP' && (a.json?.findings || []).some(f => /SANS OBJET/.test(f.msg || '')),
      `sens rouge · page de bureau sous --si-cible-mobile : SKIP exit 2, motif « sans objet » écrit (obtenu ${a.json?.verdict}, exit ${a.code})`);
    const b = jouerMobile(bureau);
    ligne(b.json && b.json.verdict !== 'SKIP',
      `sens vert · la même page SANS l'option est jugée comme avant — le point d'entrée a déjà décidé pour l'oracle (obtenu ${b.json?.verdict})`);
    const c = jouerMobile(mobile, '--si-cible-mobile');
    ligne(c.json && c.json.verdict !== 'SKIP',
      `sens vert · page qui déclare son encoche (viewport-fit=cover) sous --si-cible-mobile : jugée (obtenu ${c.json?.verdict})`);
    const d = jouerMobile(bureau, '--si-cible-mobile', '--mobile');
    ligne(d.json && d.json.verdict !== 'SKIP',
      `sens vert · --mobile force la cible, comme au point d'entrée (obtenu ${d.json?.verdict})`);
    // ANTI-DÉRIVE — le motif n'a qu'un domicile. Un lanceur qui garderait sa copie dériverait au
    // premier marqueur ajouté, en silence (la leçon de TF-1207).
    for (const consommateur of ['run-oracles-design.mjs', 'oracle-mobile.mjs']) {
      const code = fs.readFileSync(path.join(ici, consommateur), 'utf8');
      ligne(/from '\.\/lib\/cible-mobile\.mjs'/.test(code) && !/viewport-fit\\s\*=\\s\*cover\|safe-area-inset/.test(code),
        `anti-dérive · ${consommateur} importe lib/cible-mobile.mjs et ne recopie pas le motif`);
    }
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1023 (D-11 (a) du 23/09/2026) — LA PAIRE DE POLICES DE LA CHARTE SE LIT DANS LE SOCLE INSTALLÉ.
// oracle-slop exemptait de S3 une paire écrite en dur (Roboto, DM Sans) ; le socle a pris les polices
// de la charte des présentations. Chaque sens est joué contre un socle D'ESSAI posé ici et désigné par
// FORGE_SKILLS_INSTALLES — le socle réel du poste n'entre pas dans la preuve.
{
  console.log(String.fromCharCode(10) + 'oracle-slop S3 (TF-1023) — la charte de police est celle du socle installé, plus la paire antérieure datée');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'charte-socle-'));
  try {
    const assets = path.join(racineEssai, 'digit-ai-page-html', 'assets');
    fs.mkdirSync(assets, { recursive: true });
    fs.writeFileSync(path.join(assets, 'boilerplate.html'), '<style>:root{--head: "Montserrat", "Roboto", system-ui, sans-serif;\n'
      + '--sans: "Inter", "DM Sans", system-ui, sans-serif;}</style>', 'utf8');
    // S3 lit les déclarations `font-family` LITTÉRALES : sur une page réelle, ce sont les replis écrits
    // par les composants du socle (`var(--sans, "…", system-ui)`, infobulle.css) qui la déclenchent.
    // La page d'essai en porte donc un, construit sur la même pile que ses jetons.
    const page = (head, sans) => `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>t</title><style>:root{--head: ${head};--sans: ${sans};}`
      + `h1{font-family:var(--head)}body{font-family:var(--sans)}.bulle{font-family:var(--sans, ${sans})}</style></head>`
      + '<body><main><h1>Titre</h1><p class="bulle">corps</p></main></body></html>';
    const juger = (nom, contenu, racine) => {
      const f = path.join(racineEssai, nom);
      fs.writeFileSync(f, contenu, 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-slop.mjs'), f, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, FORGE_SKILLS_INSTALLES: racine } });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible */ }
      return (json?.findings || []).filter((x) => x.regle === 'S3');
    };
    const courante = juger('courante.html', page('"Montserrat", "Roboto", system-ui, sans-serif', '"Inter", "DM Sans", system-ui, sans-serif'), racineEssai);
    ligne(courante.length > 0 && courante.every((x) => x.sev === 'info'),
      `sens vert · page à la charte du socle installé (Montserrat / Inter) : S3 rendu en info seulement (${courante.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    const hors = juger('hors-charte.html', page('"Poppins", system-ui, sans-serif', '"Inter", system-ui, sans-serif'), racineEssai);
    ligne(hors.some((x) => x.sev === 'majeur' && /inter/i.test(x.msg)),
      `sens rouge · Inter employé SANS déclarer la paire du socle : S3 majeur (${hors.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    const anterieure = juger('anterieure.html', page('"Roboto", system-ui, sans-serif', '"DM Sans", system-ui, sans-serif'), racineEssai);
    ligne(anterieure.length > 0 && anterieure.every((x) => x.sev === 'info'),
      `sens vert · page livrée à la charte antérieure (Roboto / DM Sans) : toujours exemptée (${anterieure.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    const sansSocle = juger('sans-socle.html', page('"Montserrat", "Roboto", system-ui, sans-serif', '"Inter", "DM Sans", system-ui, sans-serif'), path.join(racineEssai, 'vide'));
    ligne(sansSocle.some((x) => x.sev === 'majeur'),
      `limite déclarée · sans socle installé, la charte courante n'est pas reconnue et S3 juge la page (${sansSocle.map((x) => x.sev).join(', ') || 'aucun constat'})`);
  } finally {
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1629 (retour Produit-79 du 07/10, décidé le 13/10/2026) — LA POLICE DE MARQUE SE DÉCLARE.
// S3 jugeait « réflexe » une police de titre prescrite par la charte de marque d'un produit, sans voie
// de déclaration. La page la déclare par data-police-de-marque ; l'exemption ne couvre que les familles
// listées. Pages inline, socle d'essai vide : le socle réel du poste n'entre pas dans la preuve.
{
  console.log(String.fromCharCode(10) + 'oracle-slop S3 (TF-1629) — la police de marque se déclare sur la page, et seulement elle');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'marque-s3-'));
  try {
    const page = (attr, extra) => `<!DOCTYPE html><html lang="fr"${attr}><head><meta charset="UTF-8"><title>t</title><style>`
      + 'h1{font-family:"Cormorant Garamond", Georgia, serif}body{font-family:Georgia, serif}' + extra
      + '</style></head><body><main><h1>Titre</h1><p class="a">corps</p></main></body></html>';
    const juger = (nom, contenu) => {
      const f = path.join(racineEssai, nom);
      fs.writeFileSync(f, contenu, 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-slop.mjs'), f, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, FORGE_SKILLS_INSTALLES: path.join(racineEssai, 'vide') } });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible */ }
      return (json?.findings || []).filter((x) => x.regle === 'S3');
    };
    const declaree = juger('declaree.html', page(' data-police-de-marque="Cormorant Garamond"', ''));
    ligne(declaree.length > 0 && declaree.every((x) => x.sev === 'info'),
      `sens vert · police de titre déclarée par data-police-de-marque : S3 rendu en info seulement (${declaree.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    const muette = juger('muette.html', page('', ''));
    ligne(muette.some((x) => x.sev === 'majeur' && /cormorant/i.test(x.msg)),
      `sens rouge · même police SANS déclaration : S3 majeur (${muette.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    const debord = juger('debord.html', page(' data-police-de-marque="Cormorant Garamond"', '.a{font-family:Inter, sans-serif}'));
    ligne(debord.some((x) => x.sev === 'majeur' && /inter/i.test(x.msg)) && debord.some((x) => x.sev === 'info' && /cormorant/i.test(x.msg)),
      `sens rouge · la déclaration ne couvre pas une autre famille réflexe (Inter reste majeur, Cormorant en info) : ${debord.map((x) => x.sev).join(', ') || 'aucun constat'}`);
  } finally {
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1860 (retour Produit-79 RD-2, décidé le 18/10/2026) — LE REFUS NOMME LA VOIE. L'exemption de
// TF-1629 existait ; le FAIL ne la nommait pas, et le produit a conclu qu'il n'y en avait aucune. Trois
// preuves : le message dit l'attribut, où le poser et un exemple ; la sortie de run-oracles-design le
// transmet (JSON et lecture humaine) ; le remède COPIÉ du message, joué sur la page, la fait passer
// (TF-1013). Deux sens rouges : une police non déclarée reste majeure, et un tokens.css qui porte la
// famille n'exempte rien (seconde voie du produit refusée, motif au non_juge).
{
  console.log(String.fromCharCode(10) + 'oracle-slop S3 (TF-1860) — le refus nomme la déclaration, le remède joué passe, la police non déclarée reste rouge');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'voie-s3-'));
  try {
    const env = { ...process.env, FORGE_SKILLS_INSTALLES: path.join(racineEssai, 'vide') };
    const page = (attr, extra = '') => `<!DOCTYPE html><html lang="fr"${attr}><head><meta charset="UTF-8"><title>t</title><style>`
      + 'h1{font-family:"Cormorant Garamond", Georgia, serif}body{font-family:Georgia, serif}' + extra
      + '</style></head><body><main><h1>Titre</h1><p class="a">corps</p></main></body></html>';
    const ecrire = (nom, contenu) => { const f = path.join(racineEssai, nom); fs.writeFileSync(f, contenu, 'utf8'); return f; };
    const slop = (f) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-slop.mjs'), f, '--json-only'], { encoding: 'utf8', env });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible */ }
      return { findings: (j?.findings || []).filter((x) => x.regle === 'S3'), non_juge: j?.non_juge || [] };
    };
    const muette = slop(ecrire('muette.html', page('')));
    const refus = muette.findings.find((x) => x.sev === 'majeur' && /cormorant/i.test(x.msg));
    ligne(Boolean(refus) && /data-police-de-marque="Cormorant Garamond"/.test(refus.msg) && /<html[^>]*data-police-de-marque/.test(refus.msg) && /sur <html>/.test(refus.msg),
      'sens vert · le refus de S3 nomme l\'attribut data-police-de-marque, où le poser (<html>) et un exemple à la famille refusée');
    ligne(Boolean(refus?.voie) && refus.msg.includes(refus.voie),
      'sens vert · le constat porte la voie en champ structuré (`voie`), identique à celle du message');
    // Le remède se joue : l'exemple lu DANS le message est posé sur la page, et S3 passe en info.
    const exemple = refus ? /data-police-de-marque="[^"]+"/.exec(refus.voie)?.[0] : null;
    const appliquee = exemple ? slop(ecrire('remede.html', page(' ' + exemple))) : { findings: [] };
    ligne(Boolean(exemple) && appliquee.findings.length > 0 && appliquee.findings.every((x) => x.sev === 'info'),
      `sens vert · le remède copié du message, posé sur la page : S3 en info seulement (${appliquee.findings.map((x) => x.sev).join(', ') || 'aucun constat'})`);
    ligne(muette.findings.some((x) => x.sev === 'majeur'),
      'sens rouge · la même police SANS déclaration reste majeure (le message qui nomme la voie ne l\'exempte pas)');
    const autre = slop(ecrire('autre.html', page(' data-police-de-marque="Fraunces"')));
    ligne(autre.findings.some((x) => x.sev === 'majeur' && /cormorant/i.test(x.msg)),
      'sens rouge · déclarer une AUTRE famille (Fraunces) n\'exempte pas Cormorant Garamond');
    // Seconde voie du produit (tokens.css / dossier de marque) : refusée, et la limite est dite.
    const tokens = ecrire('tokens.css', ':root{--font-titre: "Cormorant Garamond", Georgia, serif;}');
    const cible = ecrire('avec-tokens.html', page(''));
    const run = (args) => spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, '--tokens', tokens, ...args], { encoding: 'utf8', env });
    const j = (() => { try { return JSON.parse(run(['--json-only']).stdout.trim()); } catch { return null; } })();
    const sl = (j?.oracles || []).find((o) => o.oracle === 'oracle-slop');
    const s3 = (sl?.findings || []).filter((x) => x.regle === 'S3');
    ligne(s3.some((x) => x.sev === 'majeur' && /cormorant/i.test(x.msg)),
      'sens rouge · la famille portée par le tokens.css du produit n\'exempte rien : S3 reste majeur (seconde voie refusée)');
    ligne((j?.non_juge || []).some((n) => /ni le tokens\.css du produit ni son dossier de marque/.test(n)),
      'limite déclarée · le non_juge dit que ni tokens.css ni MARQUE.md ne sont lus, et pourquoi');
    // La sortie de run-oracles-design TRANSMET la voie : champ JSON conservé, et lecture humaine (stderr).
    ligne(s3.some((x) => x.voie && /data-police-de-marque="Cormorant Garamond"/.test(x.voie) && x.msg.includes(x.voie)),
      'sens vert · run-oracles-design transmet le constat avec sa voie (JSON : message et champ `voie`)');
    const humaine = run([]).stderr;
    ligne(/↳ S3 : si « Cormorant Garamond » est la police de MARQUE[^\n]*data-police-de-marque="Cormorant Garamond"/.test(humaine),
      'sens vert · la lecture humaine de run-oracles-design affiche la voie sous l\'oracle en échec');
    const ok = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), ecrire('declaree-run.html', page(' data-police-de-marque="Cormorant Garamond"'))],
      { encoding: 'utf8', env });
    ligne(!/↳ S3/.test(ok.stderr),
      'sens vert · page déclarée : aucune voie affichée (le remède n\'est rappelé qu\'au refus)');
  } finally {
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1661 (retour du 13/10/2026) — LE VERT DU RENDU FIGÉ N'EST PAS UN SILENCE. Le cas du harnais
// prouve PASS sur la verte ; ce bloc prouve qu'elle passe POUR LA BONNE RAISON : l'absence de
// bascule y est dite en avertissement, et les trois règles non jugées le sont au non_juge.
{
  console.log(String.fromCharCode(10) + 'oracle-bascule (TF-1661) — rendu figé : avertissement dit, règles non jugées déclarées');
  const r = spawnSync(process.execPath, [path.join(ici, 'oracle-bascule.mjs'), fx('bascule-figee-verte.html'), '--json-only'], { encoding: 'utf8' });
  let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : les lignes le diront */ }
  ligne((j?.findings || []).some(f => f.regle === 'B-T1' && f.sev === 'avertissement'),
    'sens vert · page figée : B-T1 rendu en avertissement, comme check_html.py G1');
  ligne((j?.non_juge || []).some(n => /B-T2, B-T3, B-T4 non jugées : rendu figé/.test(n)),
    'limite déclarée · B-T2 à B-T4 portées au non_juge, jamais approuvées en silence');
}

// TF-1674 (retour du 12/10/2026), reprise par TF-2461 (12/11/2026) — LE PYTHON D'UN ENVIRONNEMENT uv SE DÉSIGNE, IL NE SE DEVINE PAS.
// TF-1674 ouvrait `--rendu` aux produits dont playwright vit dans un environnement uv en demandant `uv run python` au dossier
// COURANT : le même fichier et la même commande se rendaient avec un autre interpréteur, ou en SKIP, selon le dossier de
// lancement. L'interpréteur vient maintenant de $FORGE_DESIGN_PYTHON, du PATH ou de .venv sous la racine de la forge, et le
// non_juge nomme celui qui a joué. La décision est jouée sur sondes injectées : la preuve ne dépend pas de ce que le poste a installé.
{
  console.log(String.fromCharCode(10) + 'lib/rendu.mjs choisirInterpreteur (TF-2461) — variable, PATH, racine de la forge, jamais le dossier courant');
  const { choisirInterpreteur, direInterpreteur, interpreteursSousRacine } = await import('./lib/rendu.mjs');
  const sansPlaywright = () => ({ present: true, playwright: false });
  const avecPlaywright = (c) => ({ present: true, playwright: true, executable: `C:/reel/${c}.exe` });
  const racine = ['C:/forge/.venv/Scripts/python.exe'];
  let sondes = [];
  const espion = (f) => (c) => { sondes.push(c); return f(c); };
  const a = choisirInterpreteur({ python: espion(avecPlaywright) }, { variable: null, racine });
  ligne(a.python === 'python' && a.via === 'PATH' && a.executable === 'C:/reel/python.exe' && a.manques.length === 0 && sondes.join() === 'python',
    `sens vert · Python du PATH avec playwright : retenu, l'interpréteur réel nommé, rien d'autre sondé (obtenu ${a.python} via ${a.via}, sondes ${sondes.join()})`);
  const b = choisirInterpreteur({ python: (c) => (c === racine[0] ? avecPlaywright('forge') : { present: false, playwright: false }) }, { variable: null, racine });
  ligne(b.python === racine[0] && b.via === 'racine' && b.manques.length === 0,
    `sens vert · playwright seulement sous la racine de la forge (.venv) : cet interpréteur est retenu (obtenu ${b.python} via ${b.via})`);
  sondes = [];
  const c = choisirInterpreteur({ python: espion(avecPlaywright) }, { variable: 'C:/produit/.venv/Scripts/python.exe', racine });
  ligne(c.python === 'C:/produit/.venv/Scripts/python.exe' && c.via === 'variable' && c.manques.length === 0 && sondes.join() === 'C:/produit/.venv/Scripts/python.exe',
    `sens vert · le remède du message (poser $FORGE_DESIGN_PYTHON sur l'interpréteur du produit) : retenu avant le PATH, le PATH n'est pas sondé (obtenu ${c.python} via ${c.via})`);
  const d = choisirInterpreteur({ python: (x) => (x === 'python' ? avecPlaywright('python') : sansPlaywright()) }, { variable: 'C:/produit/.venv/Scripts/python.exe', racine });
  ligne(d.python === null && d.manques.length === 1 && /FORGE_DESIGN_PYTHON désigne C:\/produit.*n'importe pas playwright/.test(d.manques[0]) && /aucun autre interpréteur/.test(d.manques[0]),
    'sens rouge · la variable désigne un interpréteur sans playwright alors que le PATH en a un : manque motivé, jamais un autre interpréteur à sa place');
  const e = choisirInterpreteur({ python: () => ({ present: false, playwright: false }) }, { variable: 'C:/introuvable/python.exe', racine });
  ligne(e.python === null && /interpréteur introuvable/.test(e.manques[0]),
    'sens rouge · la variable désigne un chemin qui n\'existe pas : manque motivé, nommé');
  const f = choisirInterpreteur({ python: sansPlaywright }, { variable: null, racine, racineForge: 'C:/forge' });
  ligne(f.python === 'python' && f.manques.length === 1 && /playwright non importable/.test(f.manques[0]) && /FORGE_DESIGN_PYTHON/.test(f.manques[0]) && /plus cherché dans le dossier courant/.test(f.manques[0]),
    `sens rouge · ni la variable, ni le PATH, ni la racine ne portent playwright : manque motivé, remède et fin du repli par le dossier courant dits (${f.manques[0]?.slice(0, 60)}…)`);
  const g = choisirInterpreteur({ python: () => ({ present: false, playwright: false }) }, { variable: null, racine: [] });
  ligne(g.python === null && /introuvable/.test(g.manques[0]),
    'sens rouge · aucun Python : SKIP motivé, jamais un interpréteur deviné');
  ligne(/^rendu joué par l'interpréteur C:\/reel\/python\.exe \(trouvé dans le PATH\)$/.test(direInterpreteur({ python: 'python', executable: 'C:/reel/python.exe', via: 'PATH' }))
    && /\(désigné par \$FORGE_DESIGN_PYTHON\)/.test(direInterpreteur({ python: 'X', executable: 'X', via: 'variable' }))
    && /\(trouvé sous la racine de la forge/.test(direInterpreteur({ python: 'X', executable: 'X', via: 'racine' }))
    && direInterpreteur({ python: null }) === null,
    'le non_juge nomme l\'interpréteur qui a joué et d\'où il vient (PATH, variable, racine) ; rien à dire quand aucun n\'a joué');
  ligne(interpreteursSousRacine('R', 'win32')[0] === path.join('R', '.venv', 'Scripts', 'python.exe') && interpreteursSousRacine('R', 'linux')[0] === path.join('R', '.venv', 'bin', 'python'),
    'la racine de la forge désigne .venv/Scripts/python.exe sous Windows, .venv/bin/python ailleurs');
  const source = fs.readFileSync(path.join(ici, 'lib', 'rendu.mjs'), 'utf8').split(/\r?\n/).filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  ligne(!/process\.cwd\(\)/.test(source) && !/spawnSync\(\s*'uv'/.test(source),
    'verrou · lib/rendu.mjs ne lit plus le dossier courant et ne lance plus `uv` (aucun process.cwd(), aucun spawnSync(\'uv\'))');
}

// TF-2461, de bout en bout : la détection RÉELLE joue la même depuis deux dossiers, et le rapport nomme l'interpréteur qui a joué.
// Le PATH est vidé pour que la variable soit la seule voie ; le dossier « hostile » porte un faux environnement uv qui, avant
// TF-2461, aurait été interrogé. Sans playwright sur le poste, la recette le dit et saute ce bloc.
{
  console.log(String.fromCharCode(10) + 'lib/rendu.mjs detecterOutillageRendu (TF-2461) — même détection depuis deux dossiers, interpréteur nommé');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'rendu-interpreteur-'));
    try {
      const vide = path.join(dossier, 'vide'); const hostile = path.join(dossier, 'hostile'); const neutre = path.join(dossier, 'neutre');
      for (const d of [vide, hostile, neutre]) fs.mkdirSync(d);
      fs.mkdirSync(path.join(hostile, '.venv', 'Scripts'), { recursive: true });
      fs.writeFileSync(path.join(hostile, 'pyproject.toml'), '[project]\nname = "produit-fictif"\nversion = "0"\n', 'utf8');
      const lire = (cwd, env) => {
        const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)));
        const r = spawnSync(process.execPath, ['--input-type=module', '-e',
          `import { detecterOutillageRendu } from ${JSON.stringify(new URL('./lib/rendu.mjs', import.meta.url).href)};`
          + 'const o = detecterOutillageRendu({ racine: process.argv[1] }); console.log(JSON.stringify({ ok: o.ok, python: o.python, via: o.via, executable: o.executable, manques: o.manques }));',
          vide], { cwd, encoding: 'utf8', env: { ...base, PATH: vide, ...env } });
        try { return JSON.parse(r.stdout.trim()); } catch { return { illisible: (r.stderr || '').slice(0, 200) }; }
      };
      const sansVariable = { neutre: lire(neutre, { FORGE_DESIGN_PYTHON: '' }), hostile: lire(hostile, { FORGE_DESIGN_PYTHON: '' }) };
      ligne(sansVariable.neutre.ok === false && sansVariable.neutre.python === null && JSON.stringify(sansVariable.neutre) === JSON.stringify(sansVariable.hostile),
        `sens rouge · sans variable, PATH vide, racine sans .venv : la même détection depuis un dossier neutre et depuis un dossier au faux environnement uv, SKIP motivé (obtenu ok=${sansVariable.neutre.ok}, python=${sansVariable.neutre.python})`);
      const exe = OUTILLAGE_RENDU.executable;
      const avecVariable = { neutre: lire(neutre, { FORGE_DESIGN_PYTHON: exe }), hostile: lire(hostile, { FORGE_DESIGN_PYTHON: exe }) };
      ligne(avecVariable.neutre.ok === true && avecVariable.neutre.via === 'variable' && path.resolve(avecVariable.neutre.executable) === path.resolve(exe)
        && JSON.stringify(avecVariable.neutre) === JSON.stringify(avecVariable.hostile),
        `sens vert · $FORGE_DESIGN_PYTHON posée sur l'interpréteur du poste : retenue depuis les deux dossiers, interpréteur nommé (obtenu via ${avecVariable.neutre.via}, ${avecVariable.neutre.executable})`);
      const mauvaise = lire(neutre, { FORGE_DESIGN_PYTHON: path.join(dossier, 'absent', 'python.exe') });
      ligne(mauvaise.ok === false && /FORGE_DESIGN_PYTHON désigne/.test(mauvaise.manques?.[0] || ''),
        'sens rouge · $FORGE_DESIGN_PYTHON posée sur un chemin absent : outillage indisponible, manque motivé');
      const rendre = (cwd, env) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), '--rendu', '--json-only'],
          { cwd, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1', ...env } });
        try { return JSON.parse(r.stdout.trim()); } catch { return null; }
      };
      const nomme = rendre(neutre, { FORGE_DESIGN_PYTHON: exe });
      const lignesNj = (nomme?.non_juge || []).filter(n => /^rendu joué par l'interpréteur /.test(n));
      ligne(lignesNj.length === 1 && lignesNj[0].includes(exe) && /désigné par \$FORGE_DESIGN_PYTHON/.test(lignesNj[0]),
        `--rendu · le non_juge du rapport nomme l'interpréteur qui a joué, une seule fois (obtenu ${lignesNj.length} ligne : ${lignesNj[0] || '—'})`);
      const sauté = rendre(neutre, { FORGE_DESIGN_PYTHON: path.join(dossier, 'absent', 'python.exe') });
      const sk = (sauté?.oracles || []).find(o => /^rendu/.test(o.oracle));
      ligne(sk?.verdict === 'SKIP' && /FORGE_DESIGN_PYTHON désigne/.test(sk?.raison || ''),
        `--rendu · variable posée sur un chemin absent : SKIP motivé sur cette seule entrée, jamais un autre interpréteur (obtenu ${sk?.verdict})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-3149 (campagne du 07/12/2026, décision R-58) — run-oracles-design JUGE LE render_page.py DU DÉPÔT EN COURS QUAND IL EXISTE, LA COPIE
// INSTALLÉE SINON, ET LE RAPPORT DIT LAQUELLE. Le chemin était fixé sur ~/.claude/skills/… : une branche qui change render_page.py n'était
// pas jugée par la critique de rendu avant propagation. Sens rouge : un render_page.py sous la racine jugée ou sous $FORGE_ROOT gagne sur la
// copie installée (l'ancien code rendait toujours la copie installée) ; sens vert : sans copie dans un dépôt, la copie installée sert, comme avant.
// De bout en bout, la copie installée est un faux qui manque la capture de 390 px : seul le render_page.py du dépôt, sain, rend PASS.
{
  console.log(String.fromCharCode(10) + 'lib/rendu.mjs choisirRenderPage (TF-3149) — le render_page.py du dépôt en cours, la copie installée sinon, le rapport le dit');
  const { choisirRenderPage, direInterpreteur } = await import('./lib/rendu.mjs');
  const sous = b => path.join(b, '.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py');
  const home = path.join(os.tmpdir(), 'faux-home-3149');
  const depot = path.join(os.tmpdir(), 'faux-depot-3149');
  const parc = path.join(os.tmpdir(), 'faux-parc-3149');
  const existent = (...bases) => p => bases.some(b => p === sous(b));
  const r1 = choisirRenderPage({ racine: depot, forgeRoot: parc, home, existe: existent(depot, parc, home) });
  ligne(r1.via === 'depot' && r1.chemin === sous(depot) && r1.lieu === 'racine jugée',
    `sens rouge · un render_page.py sous la racine jugée, sous $FORGE_ROOT et installé : celui de la racine jugée gagne (obtenu ${r1.via}, ${r1.chemin})`);
  const r2 = choisirRenderPage({ racine: depot, forgeRoot: parc, home, existe: existent(parc, home) });
  ligne(r2.via === 'depot' && r2.chemin === sous(parc) && r2.lieu === '$FORGE_ROOT',
    `sens rouge · pas de render_page.py sous la racine jugée mais un sous $FORGE_ROOT : celui-là gagne sur la copie installée (obtenu ${r2.via}, ${r2.chemin})`);
  const r3 = choisirRenderPage({ racine: depot, forgeRoot: parc, home, existe: existent(home) });
  ligne(r3.via === 'installee' && r3.chemin === sous(home) && r3.lieu === 'copie installée',
    `sens vert · aucun render_page.py dans un dépôt : la copie installée sert, comme avant (obtenu ${r3.via}, ${r3.chemin})`);
  const r4 = choisirRenderPage({ racine: depot, forgeRoot: null, home, existe: existent(depot) });
  ligne(r4.via === 'depot' && r4.chemin === sous(depot) && choisirRenderPage({ racine: null, forgeRoot: null, home, existe: () => false }).via === 'installee',
    '$FORGE_ROOT non posée : la racine jugée suffit ; ni racine ni $FORGE_ROOT : la copie installée, sans erreur');
  const dit = direInterpreteur({ python: 'python', executable: 'C:/reel/python.exe', via: 'PATH', renderPage: sous(depot), renderPageVia: 'depot', renderPageLieu: 'racine jugée' });
  const ditInstalle = direInterpreteur({ python: 'python', executable: 'C:/reel/python.exe', via: 'PATH', renderPage: sous(home), renderPageVia: 'installee', renderPageLieu: 'copie installée' });
  ligne(/render_page\.py du dépôt en cours \(racine jugée\)/.test(dit) && dit.includes(sous(depot)) && /render_page\.py de la copie installée/.test(ditInstalle) && ditInstalle.includes(sous(home)),
    'le non_juge dit quel render_page.py a joué (dépôt en cours ou copie installée) et son chemin, sur la ligne qui nomme déjà l\'interpréteur');

  const maison = fs.mkdtempSync(path.join(os.tmpdir(), 'render-page-depot-'));
  try {
    const poser = (base, source, cible, transformer = t => t) => {
      const dest = path.join(base, ...cible);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, transformer(fs.readFileSync(fx(source), 'utf8')), 'utf8');
    };
    const dossierHome = path.join(maison, 'home'); const dossierDepot = path.join(maison, 'depot'); const dossierVide = path.join(maison, 'vide');
    fs.mkdirSync(dossierVide);
    const CIBLE_RP = ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py'];
    // La copie INSTALLÉE est périmée : elle manque la capture de 390 px (le faux lit FAUX_RENDU_MANQUE, ici forcé à 390). Celle du dépôt est saine.
    poser(dossierHome, 'faux-render-page.py', CIBLE_RP, t => t.replace('manque = largeurs_de("FAUX_RENDU_MANQUE")', 'manque = largeurs_de("FAUX_RENDU_MANQUE") | {390}'));
    poser(dossierHome, 'faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']);
    poser(dossierDepot, 'faux-render-page.py', CIBLE_RP);
    const jouer = forgeRoot => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('rendu-l2-verte.html'), '--rendu', '--json-only'], {
        encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, USERPROFILE: dossierHome, HOME: dossierHome, PYTHONUTF8: '1', FORGE_ROOT: forgeRoot, FORGE_DESIGN_ROOT: '', FAUX_RENDU_MANQUE: '' },
      });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json };
    };
    const rendus = j => (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
    const installe = jouer(dossierVide);
    if (rendus(installe.json).some(o => o.verdict === 'SKIP')) {
      console.log(`  SKIP  outillage de rendu (Python avec playwright) indisponible : ${rendus(installe.json)[0]?.raison || ''}`);
      sautes.push('render_page.py du dépôt en cours, de bout en bout');
    } else {
      const lignesNj = j => (j?.non_juge || []).filter(n => /^rendu joué par l'interpréteur /.test(n));
      ligne(installe.code === 1 && installe.json?.verdict === 'FAIL' && lignesNj(installe.json).length === 1
          && /render_page\.py de la copie installée/.test(lignesNj(installe.json)[0]) && lignesNj(installe.json)[0].includes(sous(dossierHome)),
        `sens vert · aucun render_page.py sous $FORGE_ROOT : la copie installée (périmée) joue, comme avant, et le rapport le dit (obtenu ${installe.json?.verdict}, exit ${installe.code}, ${lignesNj(installe.json)[0]?.replace(/^.*render_page\.py/, 'render_page.py') || '—'})`);
      const enDepot = jouer(dossierDepot);
      ligne(enDepot.code === 0 && enDepot.json?.verdict === 'PASS' && lignesNj(enDepot.json).length === 1
          && /render_page\.py du dépôt en cours \(\$FORGE_ROOT\)/.test(lignesNj(enDepot.json)[0]) && lignesNj(enDepot.json)[0].includes(sous(dossierDepot)),
        `sens rouge · un render_page.py sous $FORGE_ROOT : il juge à la place de la copie installée périmée, PASS exit 0, et le rapport nomme le dépôt — l'ancien code rendait FAIL (obtenu ${enDepot.json?.verdict}, exit ${enDepot.code})`);
    }
  } finally {
    fs.rmSync(maison, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-3152 (campagne du 07/12/2026, décision R-58) — LE BALAYAGE FIN DES EN-TÊTES, À L'UNITÉ PUIS DE BOUT EN BOUT. Le 07/12/2026, un en-tête débordait de 1208 à 1320 px
// sur 9 rôles alors que la critique, à sa grille de rendu (3840 à 390 px), le jugeait PASS ; au-dessus, il se comprimait (666 px de haut, logo à 40 px) sans juge pour le
// relever. Ce bloc joue lib/entete-balayage.mjs sur des mesures écrites à la main (le pas, les intervalles, les seuils d'EB1, EB2 et EB3, aux deux sens, sans navigateur),
// puis oracle-entete-balayage sur la fixture rouge — celle que la grille de rendu juge PASS, mesuré ici même — et jusque dans run-oracles-design.
{
  console.log(String.fromCharCode(10) + 'lib/entete-balayage.mjs (TF-3152) — le balayage fin des en-têtes, les seuils d\'EB1, EB2 et EB3, aux deux sens');
  const { largeursDuBalayage, intervalles, direIntervalles, jugerBalayage, SEUILS } = await import('./lib/entete-balayage.mjs');
  const g16 = largeursDuBalayage(16); const g8 = largeursDuBalayage(8);
  ligne(g16.length === 37 && g16[0] === 1024 && g16[36] === 1600 && g8.length === 73 && g8[0] === 1024 && g8[72] === 1600
      && [5, 7, 17, 0, 1.5, NaN, '16'].every(p => largeursDuBalayage(p) === null) && largeursDuBalayage(8)[1] === 1032 && largeursDuBalayage(12).at(-1) === 1600,
    `le balayage va de 1024 à 1600 px par pas de 16 (37 largeurs) ou de 8 (73) ; un pas hors de 8 à 16 est refusé, jamais corrigé en silence (obtenu ${g16.length} et ${g8.length} largeurs)`);
  const suites = intervalles([1216, 1232, 1248, 1280, 1600, 1216], g16);
  ligne(JSON.stringify(suites) === '[[1216,1232,1248],[1280],[1600]]' && direIntervalles(suites) === 'de 1216 à 1248 px, 1280 px, 1600 px',
    `les largeurs consécutives de la grille forment un intervalle, une largeur isolée reste seule (obtenu ${direIntervalles(suites)})`);

  const REF = 1920;
  // Un en-tête (i 0) qui porte une navigation (i 1) et un logo ; `f(largeur)` écrit ce que le navigateur mesurerait à cette largeur.
  const mesure = (grille, f, avecRef = true) => [...grille, ...(avecRef ? [REF] : [])].map(largeur => ({ largeur, mesures: { vw: largeur, elements: f(largeur) } }));
  const sain = l => [
    { i: 0, nom: 'header.entete', anc: -1, h: 66, l, debord: 0, defile: false, logo: { nom: 'Atelier', l: 200, h: 40 } },
    { i: 1, nom: 'nav.principale', anc: 0, h: 37, l: 800, debord: 0, defile: false, logo: null },
  ];
  const juger = (grille, f, pas, avecRef) => jugerBalayage(mesure(grille, f, avecRef), { grille, reference: REF, pas });
  const regles = r => r.constats.map(c => `${c.regle}:${c.sev}`).join(' ');
  const vert = juger(g16, sain, 16);
  ligne(vert.constats.length === 0 && vert.compte.elements === 2 && vert.compte.largeurs_mesurees === 37,
    `sens vert · un en-tête sain à toutes les largeurs (66 px, logo de 200 px, aucun dépassement) : aucun constat (obtenu ${regles(vert) || 'aucun'})`);

  // EB1 — le cas du 07/12/2026 : l'en-tête et sa navigation débordent de 1208 à 1320 px.
  const debordeDe1208a1320 = l => sain(l).map(e => (l >= 1208 && l <= 1320 ? { ...e, debord: e.i === 0 ? 207 : 40 } : e));
  const eb8 = juger(g8, debordeDe1208a1320, 8);
  ligne(regles(eb8) === 'EB1:bloquant' && JSON.stringify(eb8.constats[0].extra.intervalles) === '[[1208,1320]]' && eb8.constats[0].largeurs.length === 15
      && /header\.entete \(dont : nav\.principale\) DÉBORDE à 15 largeur\(s\) sur 73 du balayage \(pas 8 px\) : de 1208 à 1320 px, jusqu'à 207 px/.test(eb8.constats[0].msg),
    `sens rouge · EB1 · un débordement de 1208 à 1320 px est relevé par intervalle EXACT au pas de 8, une seule fois pour l'en-tête et sa navigation (obtenu ${regles(eb8)}, ${eb8.constats[0]?.msg.slice(0, 140)})`);
  const eb16 = juger(g16, debordeDe1208a1320, 16);
  ligne(regles(eb16) === 'EB1:bloquant' && JSON.stringify(eb16.constats[0].extra.intervalles) === '[[1216,1312]]',
    `sens rouge · EB1 · au pas de 16 le même débordement est relevé de 1216 à 1312 px : le pas borne la précision, et le rapport dit le pas (obtenu ${JSON.stringify(eb16.constats[0]?.extra.intervalles)})`);
  const grilleDeRendu = [3840, 2560, 1920, 1440, 1024, 768, 390];
  const surLaGrille = jugerBalayage(mesure(grilleDeRendu, debordeDe1208a1320), { grille: [1440, 1024], reference: REF, pas: 16 });
  ligne(surLaGrille.constats.length === 0,
    'sens vert · le même défaut, jugé aux seules largeurs de la grille de rendu (1440 et 1024 px) : aucun constat — c\'est le trou que le balayage ferme');
  const sousSeuil = juger(g16, l => sain(l).map(e => ({ ...e, debord: l >= 1216 && l <= 1312 ? SEUILS.debord_px : e.debord })), 16);
  const auSeuil = juger(g16, l => sain(l).map(e => ({ ...e, debord: l >= 1216 && l <= 1312 ? SEUILS.debord_px + 1 : e.debord })), 16);
  ligne(sousSeuil.constats.length === 0 && regles(auSeuil) === 'EB1:bloquant',
    `sens vert puis rouge · EB1 · un dépassement d'${SEUILS.debord_px} px (sous-pixel, arrondi) se tait, un de ${SEUILS.debord_px + 1} px se dit`);
  const defile = juger(g16, l => sain(l).map(e => ({ ...e, debord: l >= 1216 && l <= 1312 ? 500 : 0, defile: l >= 1216 && l <= 1312 })), 16);
  ligne(defile.constats.length === 0 && defile.compte.defilent > 0,
    `sens vert · EB1 · un défilement horizontal voulu (overflow-x: auto) n'est pas un débordement, et il est compté (obtenu ${defile.compte.defilent} mesures)`);
  const navSeule = juger(g16, l => sain(l).map(e => ({ ...e, debord: e.i === 1 && l >= 1216 && l <= 1232 ? 50 : 0 })), 16);
  ligne(regles(navSeule) === 'EB1:bloquant' && navSeule.constats[0].element === 'nav.principale',
    'sens rouge · EB1 · la navigation déborde à des largeurs où son en-tête ne déborde pas : elle est nommée seule (le conteneur ne la masque pas)');

  // EB2 — l'en-tête qui s'empile, contre sa hauteur de référence (66 px).
  const hautA = h => l => sain(l).map(e => (e.i === 0 && l >= 1488 && l <= 1552 ? { ...e, h } : e));
  ligne(regles(juger(g16, hautA(129), 16)) === '' && regles(juger(g16, hautA(132), 16)) === 'EB2:avertissement' && regles(juger(g16, hautA(197), 16)) === 'EB2:avertissement'
      && regles(juger(g16, hautA(198), 16)) === 'EB2:bloquant' && regles(juger(g16, hautA(522), 16)) === 'EB2:bloquant',
    `EB2 · contre 66 px : 129 px (×1,95) se tait, 132 px (×2) est un avertissement, 198 px (×3, 132 px de plus) est bloquant, 522 px l'est aussi (obtenu ${[129, 132, 197, 198, 522].map(h => regles(juger(g16, hautA(h), 16)) || 'rien').join(' | ')})`);
  const barreFine = juger(g16, l => [{ i: 0, nom: 'div.toolbar', anc: -1, h: l >= 1488 && l <= 1552 ? 45 : 20, l, debord: 0, defile: false, logo: null }], 16);
  ligne(barreFine.constats.length === 0,
    'sens vert · EB2 · une barre fine (20 px) qui passe à 45 px (×2,25, mais 25 px de plus) se tait : le double ne suffit pas, il faut aussi 64 px de plus');
  const plusBasse = juger(g16, l => sain(l).map(e => (e.i === 0 ? { ...e, h: l >= 1488 && l <= 1552 ? 30 : 66 } : e)), 16);
  ligne(plusBasse.constats.length === 0, 'sens vert · EB2 · un en-tête plus BAS que sa référence (il se replie en menu) n\'est pas jugé');

  // EB3 — le logo comprimé, contre sa largeur de référence (200 px).
  const logoA = lg => l => sain(l).map(e => (e.i === 0 && l >= 1328 && l <= 1376 ? { ...e, logo: { nom: 'Atelier', l: lg, h: 40 * lg / 200 } } : e));
  ligne(regles(juger(g16, logoA(160), 16)) === '' && regles(juger(g16, logoA(149), 16)) === 'EB3:avertissement' && regles(juger(g16, logoA(101), 16)) === 'EB3:avertissement'
      && regles(juger(g16, logoA(99), 16)) === 'EB3:bloquant' && regles(juger(g16, logoA(40), 16)) === 'EB3:bloquant',
    `EB3 · contre 200 px : 160 px (80 %) se tait, 149 px (74,5 %) est un avertissement, 99 px (49,5 %) est bloquant, 40 px l'est aussi (le cas du 07/12/2026) (obtenu ${[160, 149, 101, 99, 40].map(w => regles(juger(g16, logoA(w), 16)) || 'rien').join(' | ')})`);
  const sansLogo = juger(g16, l => sain(l).map(e => (e.i === 0 && l >= 1328 && l <= 1376 ? { ...e, logo: null } : e)), 16);
  ligne(sansLogo.constats.length === 0, 'sens vert · EB3 · un logo non mesuré à une largeur (masqué, absent) n\'est pas jugé à cette largeur');

  // Sans référence : un élément absent à la largeur de conception n'a rien contre quoi se juger.
  const sansRef = juger(g16, l => sain(l).map(e => (e.i === 0 && l >= 1488 && l <= 1552 ? { ...e, h: 522 } : e)), 16, false);
  ligne(sansRef.constats.length === 0 && sansRef.compte.sans_reference > 0,
    `sens vert · EB2 et EB3 · sans mesure à ${REF} px, ni la hauteur ni le logo ne sont jugés, et le compte des mesures sans référence le dit (obtenu ${sansRef.compte.sans_reference})`);
}

// TF-3152, de bout en bout : un navigateur redimensionné de 1024 à 1600 px sur la fixture rouge, que la grille de rendu juge PASS (mesuré ici), puis le point d'entrée.
{
  console.log(String.fromCharCode(10) + 'oracle-entete-balayage (TF-3152) — la fixture que la grille de rendu juge PASS, le balayage et le point d\'entrée');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('oracle-entete-balayage (détail)');
  } else {
    const dossierEB = fs.mkdtempSync(path.join(os.tmpdir(), 'entete-balayage-'));
    try {
      const lancerEB = (page, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-entete-balayage.mjs'), page, ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* sortie illisible : la ligne le dira */ }
        return { code: r.status, json };
      };
      const f = (j, regle) => (j?.findings || []).filter(x => x.regle === regle);
      const rouge = lancerEB(fx('entete-balayage-rouge.html'), '--pas', '8');
      const eb1 = f(rouge.json, 'EB1'); const eb2 = f(rouge.json, 'EB2'); const eb3 = f(rouge.json, 'EB3');
      ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && eb1.length === 1 && JSON.stringify(eb1[0].intervalles) === '[[1208,1320]]' && eb1[0].sev === 'bloquant',
        `sens rouge · EB1 · au pas de 8, le débordement de la fixture est relevé de 1208 à 1320 px EXACTEMENT — le cas du 07/12/2026 (obtenu exit ${rouge.code}, ${JSON.stringify(eb1[0]?.intervalles)})`);
      ligne(eb3.length === 1 && eb3[0].sev === 'bloquant' && eb3[0].intervalles?.[0]?.[0] >= 1321 && eb3[0].intervalles?.[0]?.[1] <= 1440 && eb3[0].logo_min_px < 100 && eb3[0].logo_reference_px === 200,
        `sens rouge · EB3 · le logo qui tombe de 200 px à ${eb3[0]?.logo_min_px} px entre 1321 et 1440 px est relevé (obtenu ${JSON.stringify(eb3[0]?.intervalles)})`);
      ligne(eb2.length === 1 && eb2[0].sev === 'bloquant' && eb2[0].intervalles?.[0]?.[0] >= 1481 && eb2[0].intervalles?.[0]?.[1] <= 1560 && eb2[0].hauteur_max_px > 400,
        `sens rouge · EB2 · l'en-tête qui s'empile jusqu'à ${eb2[0]?.hauteur_max_px} px de haut entre 1481 et 1560 px est relevé (obtenu ${JSON.stringify(eb2[0]?.intervalles)})`);
      ligne((rouge.json?.non_juge || []).some(n => /^mesuré : \d+ en-tête.*à 73 largeur\(s\) de 1024 à 1600 px \(pas 8 px\).*ms navigateur compris/.test(n)) && typeof rouge.json?.mesures?.duree_ms === 'number',
        `le rapport dit ce qui a été mesuré, au pas choisi, et la durée de la mesure (${rouge.json?.mesures?.duree_ms} ms)`);

      const vert = lancerEB(fx('entete-balayage-verte.html'));
      ligne(vert.code === 0 && vert.json?.verdict === 'PASS' && (vert.json?.findings || []).every(x => x.sev === 'info') && vert.json?.mesures?.defilent > 0
          && (vert.json?.findings || []).some(x => /^EB1–EB3 sans écart$/.test(x.msg)),
        `sens vert · l'en-tête qui se replie à temps passe, avec sa sous-navigation à défilement voulu, son sous-menu caché et son lien hors écran (obtenu ${vert.json?.verdict}, ${vert.json?.mesures?.defilent} mesures de défilement voulu)`);

      const pas5 = lancerEB(fx('entete-balayage-rouge.html'), '--pas', '5');
      ligne(pas5.code === 2 && pas5.json?.verdict === 'SKIP' && /--pas 5 refusé : le pas du balayage est un entier de 8 à 16 px/.test((pas5.json?.non_juge || [])[0] || ''),
        `sens rouge · un pas de 5 px est refusé, motivé, exit 2 — jamais corrigé en silence (obtenu exit ${pas5.code})`);
      const minimale = path.join(dossierEB, 'minimale.html');
      fs.writeFileSync(minimale, '<!DOCTYPE html>\n<html lang="fr"><head><meta charset="utf-8"><title>Page</title></head><body><main><h1>Titre</h1><p>Texte.</p></main></body></html>\n');
      const sansEntete = lancerEB(minimale);
      ligne(sansEntete.code === 2 && sansEntete.json?.verdict === 'SKIP' && /^aucun en-tête à juger/.test((sansEntete.json?.non_juge || [])[0] || '') && !(sansEntete.json?.findings || []).some(x => /sans écart/.test(x.msg)),
        `sens rouge · une page sans en-tête ni barre de navigation : SKIP motivé, exit 2, jamais un PASS ni « sans écart » (obtenu exit ${sansEntete.code})`);

      // Ce que la grille de rendu en dit : render_page, aux sept largeurs de corpus/grille-viewports.json, rend PASS sur la fixture rouge.
      const brut = spawnSync(OUTILLAGE_RENDU.python, [OUTILLAGE_RENDU.renderPage, fx('entete-balayage-rouge.html'), '--widths', '3840,2560,1920,1440,1024,768,390', '--output', 'json', '--out', dossierEB],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
      let grille = null; try { grille = JSON.parse(brut.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const bloquants = grille ? Object.values(grille.breakpoints || {}).reduce((s, b) => s + (b.blocking || 0), 0) : null;
      ligne(grille?.verdict === 'PASS' && bloquants === 0,
        `avant · la grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390) juge PASS la fixture que le balayage refuse : c'est le défaut du 07/12/2026 (obtenu ${grille?.verdict}, ${bloquants} bloquant)`);

      // Le point d'entrée : seul, avec le pas passé à travers, puis sans rendu (SANS OBJET dit à voix haute).
      const agreger = (...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* sortie illisible */ }
        return { code: r.status, json, o: (json?.oracles || []).find(x => x.oracle === 'oracle-entete-balayage') };
      };
      const seul = agreger(fx('entete-balayage-rouge.html'), '--oracle', 'entete-balayage', '--pas-balayage', '8');
      ligne(seul.code === 1 && seul.json?.verdict === 'FAIL' && seul.o?.verdict === 'FAIL' && (seul.json?.oracles || []).length === 1
          && (seul.o?.findings || []).some(x => x.regle === 'EB1' && JSON.stringify(x.intervalles) === '[[1208,1320]]'),
        `critique · --oracle entete-balayage --pas-balayage 8 : FAIL exit 1, le pas passe à travers jusqu'au juge, EB1 de 1208 à 1320 px, aucun autre juge joué (obtenu ${seul.json?.verdict}, ${(seul.json?.oracles || []).length} juge)`);
      const sansRendu = agreger(fx('entete-balayage-rouge.html'));
      ligne(!sansRendu.o && (sansRendu.json?.non_juge || []).some(n => /^oracle-entete-balayage : SANS OBJET — ni --rendu ni --instance/.test(n)),
        'critique · sans --rendu ni --instance : le balayage n\'a pas lieu et le rapport le dit à voix haute (SANS OBJET), il ne se tait pas');
      const instance = agreger(fx('entete-balayage-verte.html'), '--instance', fx('entete-balayage-rouge.html'), '--oracle', 'entete-balayage');
      ligne(instance.code === 1 && instance.o?.verdict === 'FAIL' && (instance.o?.findings || []).some(x => x.regle === 'EB1'),
        `critique · --instance : l'écran servi (la rouge) est balayé, pas le fichier (la verte) (obtenu ${instance.o?.verdict}, exit ${instance.code})`);
    } finally {
      fs.rmSync(dossierEB, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2473 (relevé du 12/11/2026 après TF-2461) — UNE CONSIGNE NE CITE PAS LE REPLI uv RETIRÉ, ET LE SKIP DIT LA COMMANDE QUI LE RÉPARE.
// Un produit dont playwright vit dans son seul environnement uv rend SKIP au rendu tant qu'il ne pose pas $FORGE_DESIGN_PYTHON : le
// message du manque nomme la variable ET la commande qui la pose, et aucune consigne de la forge ne renvoie plus au repli de TF-1674
// (`uv run python` interrogé dans le dossier courant). Le détecteur lit une ligne : elle cite le repli quand elle parle d'uv, de
// l'interpréteur ou du rendu et d'un repli, sans dire qu'il est retiré (TF-2461, jamais, plus cherché) ni nommer la variable qui le
// remplace. La preuve est à double sens : deux consignes rouges refusées, trois vertes admises, puis le verrou sur les .md de la forge.
{
  console.log(String.fromCharCode(10) + 'consignes de la forge (TF-2473) — le repli uv retiré n\'est cité nulle part, le SKIP nomme la variable et la commande');
  const { choisirInterpreteur } = await import('./lib/rendu.mjs');
  const citeLeRepliUv = (l) => /\buv\b/.test(l)
    && /(dossier courant|repli|retombe|bascule|secours|interroge|uv run python)/i.test(l)
    && /(interpr|--rendu|rendu|playwright)/i.test(l)
    && !/(\bavait\b|\bretir(?:ée?s?|e)(?![\p{L}])|TF-2461|FORGE_DESIGN_PYTHON|\bjamais\b|n'est plus|plus (?:cherch|lu|lanc|devin|interrog)|ne (?:le |se )?(?:devine|cherche|lance))/iu.test(l);
  const rouges = [
    'Si le Python du PATH n\'a pas playwright, `--rendu` retombe sur l\'interpréteur de l\'environnement uv du dossier courant.',
    'Pour trouver l\'interpréteur du rendu, la forge lance `uv run python` dans le dossier du produit (repli de TF-1674).',
  ];
  for (const r of rouges) ligne(citeLeRepliUv(r), `sens rouge · une consigne qui cite le repli uv retiré est refusée (« ${r.slice(0, 58)}… »)`);
  const vertes = [
    'Un produit dont playwright vit dans un environnement `uv` pose `$FORGE_DESIGN_PYTHON` sur son interpréteur.',
    '`.venv` sous la racine de la forge, jamais l\'environnement `uv` du dossier courant : le rendu ne le cherche plus (TF-2461).',
    'Tests du produit : `uv run python -m forge_tests <racine> --json`.',
  ];
  for (const v of vertes) ligne(!citeLeRepliUv(v), `sens vert · une consigne qui désigne la variable, dit le repli retiré ou ne parle pas du rendu est admise (« ${v.slice(0, 58)}… »)`);

  // Le verrou : les .md de la forge (README, skills, registre des entrées, fiches), hors fixtures et livrables.
  const racineForge = path.resolve(ici, '..');
  const dossiersIgnores = new Set(['.git', 'node_modules', 'output', 'input', 'corpus', 'fixtures', 'dist']);
  const mds = [];
  const marcher = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!dossiersIgnores.has(e.name)) marcher(path.join(d, e.name)); } else if (/\.md$/i.test(e.name)) mds.push(path.join(d, e.name));
  } };
  marcher(racineForge);
  const citations = [];
  for (const f of mds) fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => { if (citeLeRepliUv(l)) citations.push(`${path.relative(racineForge, f)}:${i + 1}`); });
  ligne(mds.length > 10 && citations.length === 0,
    `verrou · aucune des ${mds.length} consignes .md de la forge ne cite le repli uv retiré (obtenu ${citations.length}${citations.length ? ' : ' + citations.slice(0, 5).join(', ') : ''})`);

  // Le message du manque : la variable, la commande qui donne le chemin, celles qui la posent (PowerShell et sh).
  const sansPlaywright = () => ({ present: true, playwright: false });
  const manque = choisirInterpreteur({ python: sansPlaywright }, { variable: null, racine: [], racineForge: 'C:/forge' }).manques[0] || '';
  ligne(/\$FORGE_DESIGN_PYTHON/.test(manque) && /`uv run python -c "import sys; print\(sys\.executable\)"`/.test(manque)
    && /`\$env:FORGE_DESIGN_PYTHON = '<chemin>'` \(PowerShell\)/.test(manque) && /`export FORGE_DESIGN_PYTHON=<chemin>` \(sh\)/.test(manque),
    `sens vert · le SKIP du rendu nomme la variable, la commande qui donne l'interpréteur du produit et celles qui la posent (PowerShell, sh) (obtenu « …${manque.slice(-150)} »)`);
  ligne(!citeLeRepliUv(manque), 'le message du SKIP ne cite pas le repli retiré : il le dit retiré et nomme la variable');

  // Jouer le remède qu'on recommande : le code Python de la commande du message donne le chemin d'un interpréteur, et poser ce
  // chemin dans la variable est retenu (sondes injectées sur le chemin réel : la preuve ne dépend pas de ce que le poste a installé).
  const code = (manque.match(/`uv run python -c "([^"]+)"`/) || [])[1];
  if (!code || !OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  remède non rejoué : ${!code ? 'code Python introuvable dans le message' : 'aucun interpréteur du poste à lui confier (' + OUTILLAGE_RENDU.manques.join(' ; ') + ')'}`);
  } else {
    const r = spawnSync(OUTILLAGE_RENDU.executable, ['-c', code], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    const chemin = (r.stdout || '').trim();
    const apres = choisirInterpreteur({ python: (c) => ({ present: true, playwright: c === chemin, executable: c }) }, { variable: chemin, racine: [] });
    ligne(r.status === 0 && path.resolve(chemin) === path.resolve(OUTILLAGE_RENDU.executable) && apres.via === 'variable' && apres.python === chemin && apres.manques.length === 0,
      `remède joué · la commande du message rend le chemin de l'interpréteur, et le poser dans $FORGE_DESIGN_PYTHON le fait retenir (obtenu via ${apres.via}, ${chemin})`);
  }
}

// TF-2497 (relevé du 13/11/2026 par l'agent du lot dg, après TF-2473) — DEUX DOCUMENTS DÉCRIVENT L'OUTILLAGE DE --rendu SANS NOMMER LA VARIABLE.
// `criteres-sortie.md` (ameliore-le-design) et `baseline/README.md` disaient « Python, playwright, les scripts aux chemins canoniques » :
// ils ne citaient pas le repli retiré (TF-2473 ne les voyait donc pas), mais ne disaient pas non plus comment un produit dont playwright
// vit dans un environnement uv rend le rendu jouable. Le verrou : chacun nomme $FORGE_DESIGN_PYTHON, la commande qui donne le chemin de
// l'interpréteur du produit et celles qui le posent (PowerShell, sh), comme le message du SKIP. Double sens : le texte d'avant, refusé.
{
  console.log(String.fromCharCode(10) + 'documents de l\'outillage de --rendu (TF-2497) — la variable et la commande qui la pose sont nommées');
  const nommeLaVariable = (texte) => /\$FORGE_DESIGN_PYTHON|`FORGE_DESIGN_PYTHON`/.test(texte)
    && /`uv run python -c "import sys; print\(sys\.executable\)"`/.test(texte)
    && /`\$env:FORGE_DESIGN_PYTHON = '<chemin>'` \(PowerShell\)/.test(texte) && /`export FORGE_DESIGN_PYTHON=<chemin>` \(sh\)/.test(texte);
  const avant = [
    'Avec `--rendu` : si l\'outillage est détecté (Python, module `playwright`, les deux scripts aux chemins canoniques), l\'orchestrateur les lance lui-même.',
    'Nécessite le même outillage que `--rendu` de `run-oracles-design.mjs` : Python, `playwright` (`pip install playwright && playwright install chromium`) et `render_page.py`.',
  ];
  for (const a of avant) ligne(!nommeLaVariable(a), `sens rouge · le texte d'avant, qui décrit l'outillage sans nommer la variable, est refusé (« ${a.slice(0, 58)}… »)`);
  const racineDocs = path.resolve(ici, '..');
  for (const doc of ['skills/ameliore-le-design/references/criteres-sortie.md', 'baseline/README.md']) {
    const texte = fs.readFileSync(path.join(racineDocs, doc), 'utf8').replace(/\r?\n/g, ' ');
    ligne(nommeLaVariable(texte), `sens vert · ${doc} nomme $FORGE_DESIGN_PYTHON, la commande qui donne l'interpréteur du produit et celles qui la posent`);
  }
}

// TF-2431 (lot Produit-82 du 10/11/2026) — LE VERDICT DU POINT D'ENTRÉE NE DÉPEND PAS DU DOSSIER D'OÙ IL EST LANCÉ. La racine de
// forge se cherchait aussi dans le `.env` du dossier COURANT : lancé depuis un dossier dont le `.env` nomme un autre
// FORGE_DESIGN_ROOT, le même fichier, la même commande rendaient SKIP exit 2 au lieu de PASS exit 0. Mesuré le 12/11/2026 sur
// motion-verte.html : exit 2 depuis un dossier portant ce `.env`, exit 0 depuis un dossier neutre. Les entrées admises sont
// --racine, $FORGE_DESIGN_ROOT, le `.env` de la forge elle-même (celui du dossier parent du script, lieu fixe de l'installation)
// et le dossier parent du script. Le `.env` d'essai ne porte aucune valeur secrète : une seule ligne FORGE_DESIGN_ROOT.
// TF-2562 (14/11/2026) — LA RECETTE NE DÉPEND NI DE LA CASSE DU CHEMIN NI DU .env LOCAL DU CLONE. Le clone de C:\dev porte un .env
// ignoré par git qui nomme FORGE_DESIGN_ROOT (« c:/dev/… ») : les deux cas témoin et sens rouge, qui jouaient le script du clone,
// lisaient CE fichier (3e entrée) et comparaient `path.resolve(racine) === forge` — ÉCHEC dans le clone, vert dans une copie propre.
// Le point d'entrée se joue maintenant dans une copie de la forge SANS .env (le fichier du clone n'entre plus dans le verdict) et
// les racines se comparent par chemin réel, sans casse sous Windows (memeChemin).
{
  console.log(String.fromCharCode(10) + 'run-oracles-design · racine de forge (TF-2431, TF-2562) — le .env du dossier courant n\'est plus lu ; ni casse ni .env du clone n\'entrent dans le verdict');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'racine-env-'));
  try {
    const hostile = path.join(dossier, 'hostile');
    const neutre = path.join(dossier, 'neutre');
    const ailleurs = path.join(dossier, 'ailleurs');
    for (const d of [hostile, neutre, ailleurs]) fs.mkdirSync(d);
    fs.writeFileSync(path.join(hostile, '.env'), `FORGE_DESIGN_ROOT=${ailleurs}\n`, 'utf8');
    // La copie de la forge : ce que le point d'entrée lit (oracles, corpus, scripts, skills), jamais un .env, ni les fixtures.
    const forge = path.join(dossier, 'forge');
    const racineReelle = path.resolve(ici, '..');
    for (const d of ['oracles', 'corpus', 'scripts', 'skills']) {
      fs.cpSync(path.join(racineReelle, d), path.join(forge, d), {
        recursive: true,
        filter: s => path.basename(s) !== '.env' && s !== path.join(racineReelle, 'oracles', 'fixtures'),
      });
    }
    const scriptCopie = path.join(forge, 'oracles', 'run-oracles-design.mjs');
    const jouer = (cwd, args = [], env = {}, script = scriptCopie) => {
      const e = { ...process.env, ...env }; if (!('FORGE_DESIGN_ROOT' in env)) delete e.FORGE_DESIGN_ROOT;
      const r = spawnSync(process.execPath, [script, fx('motion-verte.html'), ...args, '--json-only'], { cwd, encoding: 'utf8', env: e });
      let json = null; try { json = JSON.parse((r.stdout || '').trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json };
    };
    const depuisNeutre = jouer(neutre);
    const depuisHostile = jouer(hostile);
    ligne(depuisNeutre.code === 0 && depuisNeutre.json?.verdict === 'PASS' && memeChemin(depuisNeutre.json?.racine, forge),
      `témoin · depuis un dossier neutre : PASS exit 0, racine = la forge, sans .env (obtenu ${depuisNeutre.json?.verdict}, exit ${depuisNeutre.code})`);
    ligne(depuisHostile.code === depuisNeutre.code && depuisHostile.json?.verdict === depuisNeutre.json?.verdict && memeChemin(depuisHostile.json?.racine, forge),
      `sens rouge · depuis un dossier dont le .env nomme une autre racine : le même verdict, la même racine, exit identique — le .env du dossier courant n'est pas lu (obtenu ${depuisHostile.json?.verdict}, exit ${depuisHostile.code}, racine ${depuisHostile.json?.racine})`);
    const parOption = jouer(hostile, ['--racine', ailleurs]);
    ligne(parOption.code === 2 && parOption.json?.verdict === 'SKIP' && (parOption.json?.non_juge || []).some(n => /racine de forge non résolue/.test(n)),
      `sens vert · --racine nomme la racine, depuis n'importe quel dossier : SKIP exit 2 quand elle n'a pas d'oracles, jamais un PASS (obtenu ${parOption.json?.verdict}, exit ${parOption.code})`);
    const parVariable = jouer(neutre, [], { FORGE_DESIGN_ROOT: ailleurs });
    ligne(parVariable.code === 2 && parVariable.json?.verdict === 'SKIP' && memeChemin(parVariable.json?.racine, ailleurs),
      `sens vert · $FORGE_DESIGN_ROOT de l'environnement reste honorée : racine nommée, SKIP exit 2 faute d'oracles (obtenu ${parVariable.json?.verdict}, exit ${parVariable.code})`);
    // TF-2562 — le .env de la FORGE (3e entrée) reste honoré, et son écriture de la racine ne change pas le verdict. Le .env d'essai
    // est posé dans la copie : c'est lui, et non celui du clone, que la recette fait lire.
    const envForge = path.join(forge, '.env');
    fs.writeFileSync(envForge, `FORGE_DESIGN_ROOT=${ailleurs}\n`, 'utf8');
    const parEnvForge = jouer(neutre);
    ligne(parEnvForge.code === 2 && parEnvForge.json?.verdict === 'SKIP' && memeChemin(parEnvForge.json?.racine, ailleurs),
      `sens vert · le .env de la forge nomme la racine (3e entrée) : SKIP exit 2 faute d'oracles chez la racine nommée (obtenu ${parEnvForge.json?.verdict}, exit ${parEnvForge.code})`);
    // La même racine écrite comme le .env du clone l'écrit (minuscules, barres obliques) : sous Windows elle désigne le même dossier,
    // le verdict est celui de la forge, et la comparaison d'avant (`path.resolve(...) === forge`) disait ÉCHEC à tort — le cas rouge.
    const variante = forge.toLowerCase().replace(/\\/g, '/');
    fs.writeFileSync(envForge, `FORGE_DESIGN_ROOT=${variante}\n`, 'utf8');
    const parVariante = jouer(neutre);
    if (process.platform !== 'win32') {
      console.log('  SKIP  casse du chemin : sous ce système la casse distingue deux dossiers, le cas ne vaut que sous Windows');
    } else {
      const ancienne = path.resolve(parVariante.json?.racine || '') === forge;
      ligne(parVariante.code === 0 && parVariante.json?.verdict === 'PASS' && ancienne === false && memeChemin(parVariante.json?.racine, forge),
        `sens rouge · racine écrite « ${variante} » : le même dossier (PASS exit 0, memeChemin vrai) là où l'égalité de chaînes d'avant se trompait (path.resolve === forge : ${ancienne}) (obtenu ${parVariante.json?.verdict}, exit ${parVariante.code})`);
    }
    ligne(!memeChemin(forge, ailleurs) && !memeChemin(forge, path.join(forge, 'inexistant')),
      'sens rouge · memeChemin ne confond pas deux dossiers différents, ni un dossier et un chemin qui n\'existe pas');
    fs.rmSync(envForge, { force: true });
    const source = fs.readFileSync(path.join(ici, 'run-oracles-design.mjs'), 'utf8');
    ligne(!/process\.cwd\(\)/.test(source), 'verrou · run-oracles-design.mjs ne lit plus le dossier courant (aucun process.cwd())');
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1674 + TF-1654 — UNE APPLICATION SERVIE DERRIÈRE UNE CONNEXION. Une instance d'essai est
// servie ici : l'écran au volume réel (la fixture rouge) n'est rendu qu'à une session ouverte, toute
// autre visite est redirigée vers une page de connexion. Sans état de connexion, l'oracle mesure la
// page de connexion — la redirection doit être DITE, sinon son PASS se lirait « écran exploitable ».
// Avec l'état (storageState Playwright), c'est l'écran lui-même qui est jugé, et il échoue.
{
  console.log(String.fromCharCode(10) + 'oracle-exploitabilite (TF-1674) — instance servie derrière une connexion, deux sens');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'instance-connectee-'));
    const code = `const http=require('http');const fs=require('fs');const ecran=fs.readFileSync(${JSON.stringify(fx('exploitabilite-rouge.html'))},'utf8');`
      + `const s=http.createServer((q,r)=>{if(q.url==='/connexion'){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});`
      + `return r.end('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Connexion</title></head><body><main><h1>Connexion</h1><button>Se connecter</button></main></body></html>');}`
      + `if(/session=ouverte/.test(q.headers.cookie||'')){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end(ecran);}`
      + `r.writeHead(302,{Location:'/connexion'});r.end();});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`;
    const serveur = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const port = await new Promise((ok, ko) => {
        serveur.stdout.once('data', d => ok(Number(String(d).trim())));
        serveur.once('exit', () => ko(new Error('serveur d\'essai arrêté')));
      });
      const etat = path.join(dossier, 'etat.json');
      fs.writeFileSync(etat, JSON.stringify({ cookies: [{ name: 'session', value: 'ouverte', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [] }), 'utf8');
      const jouer = (...a) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), `http://127.0.0.1:${port}/ecran`, ...a, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return { code: r.status, json };
      };
      const sans = jouer();
      ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && (sans.json?.findings || []).some(f => f.regle === 'X0' && /redirigé vers .*\/connexion/.test(f.msg)),
        `sens rouge · sans état de connexion, la redirection est dite (X0) et l'écran non jugé : SKIP exit 2, jamais un PASS sur la page de connexion (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
      const avec = jouer('--etat-connexion', etat);
      const regles = new Set((avec.json?.findings || []).map(f => f.regle));
      ligne(avec.code === 1 && !regles.has('X0') && ['X1', 'X2', 'X3', 'X4', 'X5'].every(x => regles.has(x)),
        `sens vert · avec l'état de connexion, l'écran servi est jugé lui-même : X1 à X5, aucune redirection (obtenu ${avec.json?.verdict}, ${[...regles].join(' ')})`);
      const sombre = jouer('--etat-connexion', etat, '--theme', 'dark');
      ligne(sombre.json?.theme === 'dark' && sombre.code === 1 && (sombre.json?.non_juge || []).some(n => /thème sombre forcé/.test(n)),
        `--theme dark · mesuré sur l'instance elle-même, limite dite au non_juge (obtenu ${sombre.json?.verdict}, thème ${sombre.json?.theme})`);
      const perime = jouer('--etat-connexion', path.join(dossier, 'absent.json'));
      ligne(perime.code === 2 && perime.json?.verdict === 'SKIP',
        `sens rouge · état de connexion introuvable : SKIP exit 2, jamais un jugement de la page de connexion (obtenu ${perime.json?.verdict}, exit ${perime.code})`);
    } finally {
      serveur.kill();
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2781 (22/11/2026) — L'ÉTAT DE CONNEXION SE FABRIQUE, IL NE SE RÉCLAME PAS. Chez Produit-12, deux passages de critique
// ont été perdus en SKIP X0 faute d'un état Playwright que rien ne fabriquait. `scripts/fabriquer-etat-connexion.mjs` se
// connecte à une application d'essai servie derrière un vrai formulaire (POST, cookie de session posé par le serveur) avec des
// valeurs lues de VARIABLES D'ENVIRONNEMENT, écrit l'état, et cet état fait juger l'écran lui-même par oracle-exploitabilite.
// Sens rouges : secret refusé (exit 1, aucun fichier), variable absente (exit 2, la variable est NOMMÉE, jamais sa valeur),
// chemin de sortie sous un dépôt git (exit 2, rien écrit) ; et aucune sortie ne porte l'identifiant ni le secret.
{
  console.log(String.fromCharCode(10) + 'fabriquer-etat-connexion (TF-2781) — connexion réelle, état jugé, trois refus, secret jamais affiché');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'fabrique-etat-'));
    const identifiant = 'essai@exemple.test';
    const secret = 'mdp-' + Math.random().toString(36).slice(2, 12);
    const code = `const http=require('http');const fs=require('fs');const ecran=fs.readFileSync(${JSON.stringify(fx('exploitabilite-rouge.html'))},'utf8');`
      + `const ID=${JSON.stringify(identifiant)},SECRET=${JSON.stringify(secret)};`
      + `const page=(m)=>'<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Connexion</title></head><body><main><h1>Connexion</h1>'+m`
      + `+'<form method="post" action="/connexion"><input type="email" name="email" aria-label="Adresse"><input type="password" name="mot" aria-label="Mot de passe"><button type="submit">Se connecter</button></form></main></body></html>';`
      + `const s=http.createServer((q,r)=>{if(q.url==='/connexion'&&q.method==='POST'){let c='';q.on('data',d=>c+=d);q.on('end',()=>{const p=new URLSearchParams(c);`
      + `if(p.get('email')===ID&&p.get('mot')===SECRET){r.writeHead(302,{'Set-Cookie':'session=ouverte; Path=/','Location':'/ecran'});return r.end();}`
      + `r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(page('<p>Refusé</p>'));});return;}`
      + `if(q.url==='/connexion'){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end(page(''));}`
      + `if(/session=ouverte/.test(q.headers.cookie||'')){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end(ecran);}`
      + `r.writeHead(302,{Location:'/connexion'});r.end();});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`;
    const serveur = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const port = await new Promise((ok, ko) => {
        serveur.stdout.once('data', d => ok(Number(String(d).trim())));
        serveur.once('exit', () => ko(new Error('serveur d\'essai arrêté')));
      });
      const script = path.join(ici, '..', 'scripts', 'fabriquer-etat-connexion.mjs');
      const etat = path.join(dossier, 'etat.json');
      const fabriquer = (env, ...a) => {
        const r = spawnSync(process.execPath, [script, '--url', `http://127.0.0.1:${port}/connexion`, '--identifiant-env', 'FORGE_ESSAI_ID', '--secret-env', 'FORGE_ESSAI_MDP', ...a],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1', ...env } });
        let json = null; try { json = JSON.parse((r.stdout || '').trim().split(/\r?\n/).pop()); } catch { /* illisible : la ligne le dira */ }
        return { code: r.status, json, sortie: (r.stdout || '') + (r.stderr || '') };
      };
      const bon = { FORGE_ESSAI_ID: identifiant, FORGE_ESSAI_MDP: secret };
      const ok = fabriquer(bon, '--sortie', etat);
      const ecrit = fs.existsSync(etat) ? JSON.parse(fs.readFileSync(etat, 'utf8')) : null;
      ligne(ok.code === 0 && ok.json?.ok === true && (ecrit?.cookies || []).some(c => c.name === 'session' && c.value === 'ouverte'),
        `sens vert · la connexion réelle écrit l'état, avec le cookie de session posé par le serveur (obtenu exit ${ok.code}, cookies ${ok.json?.cookies})`);
      ligne(!ok.sortie.includes(secret) && !ok.sortie.includes(identifiant),
        'sens vert · la sortie ne porte ni l\'identifiant ni le secret');
      const jugee = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), `http://127.0.0.1:${port}/ecran`, '--etat-connexion', etat, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      let jj = null; try { jj = JSON.parse(jugee.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const regles = new Set((jj?.findings || []).map(f => f.regle));
      ligne(jugee.status === 1 && !regles.has('X0') && ['X1', 'X2', 'X3', 'X4', 'X5'].every(x => regles.has(x)),
        `sens vert · l'état fabriqué fait juger l'écran lui-même (X1 à X5, aucun X0) : le SKIP de redirection est levé (obtenu ${jj?.verdict}, ${[...regles].join(' ')})`);
      const sansEtat = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), `http://127.0.0.1:${port}/ecran`, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      let js = null; try { js = JSON.parse(sansEtat.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const x0 = (js?.findings || []).find(f => f.regle === 'X0');
      ligne(sansEtat.status === 2 && /fabriquer-etat-connexion\.mjs/.test(x0?.msg || ''),
        `sens rouge · sans état, X0 dit SKIP exit 2 ET nomme le script qui fabrique l'état (obtenu ${js?.verdict}, exit ${sansEtat.status})`);

      const refuse = path.join(dossier, 'refuse.json');
      const faux = fabriquer({ ...bon, FORGE_ESSAI_MDP: 'mauvais-' + secret }, '--sortie', refuse);
      ligne(faux.code === 1 && faux.json?.ok === false && !fs.existsSync(refuse) && !faux.sortie.includes(secret),
        `sens rouge · secret refusé par l'application : exit 1, aucun état écrit, secret non affiché (obtenu exit ${faux.code})`);
      const sans = fabriquer({ ...bon, FORGE_ESSAI_MDP: '' }, '--sortie', path.join(dossier, 'sans.json'));
      ligne(sans.code === 2 && /FORGE_ESSAI_MDP/.test(sans.json?.message || '') && !fs.existsSync(path.join(dossier, 'sans.json')),
        `sens rouge · variable du secret absente : exit 2, la variable est NOMMÉE, rien écrit (obtenu exit ${sans.code})`);
      const dansDepot = path.join(ici, 'etat-fabrique-refuse.json');
      const depot = fabriquer(bon, '--sortie', dansDepot);
      ligne(depot.code === 2 && !fs.existsSync(dansDepot) && /dépôt git/.test(depot.json?.message || ''),
        `sens rouge · sortie sous un dépôt git : exit 2, rien écrit, l'état d'une session est un secret (obtenu exit ${depot.code})`);
      const valeurEnArgument = fabriquer(bon, '--sortie', path.join(dossier, 'v.json'), '--secret', secret);
      ligne(valeurEnArgument.code === 2 && /option inconnue/.test(valeurEnArgument.json?.message || '') && !valeurEnArgument.sortie.includes(secret),
        `sens rouge · une valeur passée en argument est refusée (option inconnue), jamais acceptée ni répétée (obtenu exit ${valeurEnArgument.code})`);
    } finally {
      serveur.kill();
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2917 (retour de Produit-82 du 27/11/2026) — LE BOUTON D'ENVOI N'EST PAS « LE PREMIER BOUTON DU FORMULAIRE ». Le fabricant prenait par
// défaut `button[type=submit], input[type=submit], form button` : dans l'application du retour, la bascule « Afficher le mot de passe »
// précède le bouton d'envoi, c'est elle qui était cliquée, le champ du secret changeait de type (il n'était plus `input[type=password]`, donc plus
// « encore affiché »), l'adresse restait /connexion avec les seuls cookies de pré-session, et le fabricant rendait ok : dix critiques ont ensuite
// rendu SKIP X0. L'application d'essai (fixtures/connexion-serveur-essai.cjs) pose la bascule avant le bouton d'envoi et un cookie de
// pré-session à chaque ouverture de la page de connexion. Sens verts : le bouton d'envoi du formulaire du champ du secret est cliqué (type=submit,
// puis bouton sans type), à défaut Entrée, et l'état porte la session. Sens rouges : un fabricant forcé sur la bascule (--bouton) rend exit 1, aucun
// état, avec l'adresse finale et le bouton cliqué dits ; une adresse finale qui est encore la page de connexion ne rend jamais ok.
{
  console.log(String.fromCharCode(10) + 'fabriquer-etat-connexion (TF-2917) — le bouton d\'envoi du formulaire, jamais la bascule d\'affichage du secret');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'fabrique-bouton-'));
    const identifiant = 'essai@exemple.test';
    const secret = 'mdp-' + Math.random().toString(36).slice(2, 12);
    const serveur = spawn(process.execPath, [fx('connexion-serveur-essai.cjs')], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ESSAI_ID: identifiant, ESSAI_SECRET: secret } });
    try {
      const port = await new Promise((ok, ko) => {
        serveur.stdout.once('data', d => ok(Number(String(d).trim())));
        serveur.once('exit', () => ko(new Error('serveur d\'essai arrêté')));
      });
      const script = path.join(ici, '..', 'scripts', 'fabriquer-etat-connexion.mjs');
      const fabriquer = (page, nom, env, ...a) => {
        const sortie = path.join(dossier, nom + '.json');
        const r = spawnSync(process.execPath, [script, '--url', `http://127.0.0.1:${port}${page}`, '--identifiant-env', 'FORGE_ESSAI_ID', '--secret-env', 'FORGE_ESSAI_MDP', '--sortie', sortie, '--attente', '4000', ...a],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1', FORGE_ESSAI_ID: identifiant, FORGE_ESSAI_MDP: secret, ...env } });
        let json = null; try { json = JSON.parse((r.stdout || '').trim().split(/\r?\n/).pop()); } catch { /* illisible : la ligne le dira */ }
        const etat = fs.existsSync(sortie) ? JSON.parse(fs.readFileSync(sortie, 'utf8')) : null;
        return { code: r.status, json, etat, sortie: (r.stdout || '') + (r.stderr || '') };
      };
      const session = (e) => (e?.cookies || []).some(c => c.name === 'session' && c.value === 'ouverte');
      const noms = (e) => (e?.cookies || []).map(c => c.name).join('+') || 'aucun';
      for (const [page, nom, attendu, motif] of [
        ['/connexion', 'submit', /type=submit/, 'bascule puis bouton type=submit'],
        ['/connexion-sans-type', 'sans-type', /« Se connecter »/, 'bascule puis bouton sans type'],
        ['/connexion-sans-bouton', 'entree', /Entrée/, 'aucun bouton d\'envoi'],
      ]) {
        const r = fabriquer(page, nom, {});
        ligne(r.code === 0 && r.json?.ok === true && session(r.etat) && attendu.test(r.json?.bouton || '') && !/Afficher/.test(r.json?.bouton || '')
          && /\/ecran$/.test(r.json?.url_finale || '') && !r.sortie.includes(secret),
          `sens vert · ${motif} : le bon geste d'envoi, l'état porte la session, adresse finale /ecran (obtenu exit ${r.code}, bouton ${r.json?.bouton}, cookies ${noms(r.etat)})`);
      }
      const bascule = fabriquer('/connexion', 'bascule', {}, '--bouton', 'button[type=button]');
      ligne(bascule.code === 1 && bascule.json?.ok === false && bascule.etat === null && /l'adresse finale \(\/connexion\) est encore celle de la page de connexion/.test(bascule.json?.message || '')
        && /bouton cliqué : <button type=button> « Afficher le mot de passe »/.test(bascule.json?.message || '') && !bascule.sortie.includes(secret),
        `sens rouge · le fabricant forcé sur la bascule d'affichage : exit 1, aucun état (la pré-session ne vaut pas connexion), l'adresse finale et le bouton cliqué sont dits (obtenu exit ${bascule.code}, ${(bascule.json?.message || '').slice(0, 120)})`);
      const refuse = fabriquer('/connexion', 'refuse', { FORGE_ESSAI_MDP: 'mauvais-' + secret });
      ligne(refuse.code === 1 && refuse.etat === null && /adresse finale/.test(refuse.json?.message || '') && !refuse.sortie.includes(secret),
        `sens rouge · secret refusé, la page de connexion rendue à nouveau : exit 1, aucun état, l'adresse finale est dite (obtenu exit ${refuse.code})`);
      const source = fs.readFileSync(script, 'utf8');
      ligne(!/form button/.test(source.replace(/\/\/.*$/gm, '')), 'verrou · le script ne retombe plus sur le sélecteur « form button » (le premier bouton du formulaire) comme bouton par défaut');
    } finally {
      serveur.kill();
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-1687 — UN ORACLE QUI N'EST SUR AUCUN CHEMIN N'EST JAMAIS JOUÉ. oracle-exploitabilite est
// enrôlé dans le point d'entrée en OPT-IN : il ne juge que l'instance alimentée qu'on lui fournit
// (--instance). La même page, toute verte par ailleurs (motion-verte.html), sert aux trois sens :
// sans instance, l'oracle est dit SANS OBJET et le verdict reste PASS ; avec l'écran au volume réel
// (la fixture rouge), c'est lui SEUL qui fait tomber le verdict ; avec l'écran léger, il passe.
// L'état de connexion est transmis tel quel : un état introuvable rend SKIP, jamais PASS.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --instance (TF-1687) — exploitabilité en opt-in, deux sens');
  const jouer = (...a) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), ...a, '--json-only'],
      { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, json, explo: (json?.oracles || []).find(o => o.oracle === 'oracle-exploitabilite') };
  };
  const sans = jouer();
  ligne(sans.code === 0 && sans.json?.verdict === 'PASS' && !sans.explo
    && (sans.json?.non_juge || []).some(n => /^oracle-exploitabilite : SANS OBJET — aucune instance alimentée/.test(n)),
    `sans instance · oracle-exploitabilite SANS OBJET dit au non_juge, non lancé, verdict PASS exit 0 — jamais un FAIL sur un projet sans instance (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
  const perime = jouer('--instance', fx('exploitabilite-verte.html'), '--etat-connexion', path.join(os.tmpdir(), 'etat-absent-tf1687.json'));
  ligne(perime.code === 2 && perime.json?.verdict === 'SKIP' && perime.explo?.verdict === 'SKIP',
    `--etat-connexion transmis · état introuvable : l'oracle rend SKIP et le point d'entrée INDÉTERMINÉ exit 2, jamais PASS (obtenu ${perime.json?.verdict}, exit ${perime.code})`);
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  instance jugée : outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const rouge = jouer('--instance', fx('exploitabilite-rouge.html'));
    const regles = new Set((rouge.explo?.findings || []).map(f => f.regle));
    const autresEnEchec = (rouge.json?.oracles || []).filter(o => o.verdict === 'FAIL' && o.oracle !== 'oracle-exploitabilite');
    ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && rouge.explo?.verdict === 'FAIL' && autresEnEchec.length === 0
      && ['X1', 'X2', 'X3', 'X4', 'X5'].every(x => regles.has(x)),
      `sens rouge · instance au volume réel : oracle-exploitabilite FAIL (X1 à X5), seul en échec, verdict FAIL exit 1 (obtenu ${rouge.json?.verdict}, exit ${rouge.code}, ${[...regles].join(' ')})`);
    const verte = jouer('--instance', fx('exploitabilite-verte.html'));
    ligne(verte.code === 0 && verte.json?.verdict === 'PASS' && verte.explo?.verdict === 'PASS',
      `sens vert · instance légère : oracle-exploitabilite lancé et PASS, verdict PASS exit 0 (obtenu ${verte.json?.verdict}, exit ${verte.code})`);
  }
}

// TF-2432 (lot Produit-82 du 10/11/2026) — UN ÉCRAN D'ÉTAT VOULU SE JUGE QUAND SON CODE EST CELUI QU'ON ANNONCE. L'écran « Page
// introuvable » d'une application, servi avec son 404, rendait SKIP exit 2 (X0 : réponse HTTP 404, écran non jugé) : aucune
// critique d'implémentation ne jugeait les écrans d'état. `--statut-attendu <code>` dit au point d'entrée que l'instance est un
// écran d'état : servie avec CE code, elle est jugée comme un écran, par les quatre juges qui la lisent (exploitabilité, erreurs
// de formulaire, faits commerciaux, valeur affichée) ; servie avec un autre code, y compris 200, elle reste refusée. Sans l'option,
// toute réponse en 400 ou plus reste refusée comme avant. Une valeur qui n'est pas un code HTTP est refusée, jamais ignorée.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --statut-attendu (TF-2432) — un écran d\'état voulu est jugé, un autre code reste refusé');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const page = (corps) => '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="forge-type-page" content="editoriale">'
      + `<title>Page introuvable</title></head><body><main><h1>Page introuvable</h1>${corps}<a href="/">Retour à l\'accueil</a></main></body></html>`;
    const routes = {
      '/ok': [200, page('<p>Cette page existe.</p>')],
      '/introuvable': [404, page('<p>La page demandée n\'existe pas ou a été déplacée.</p>')],
      // Un écran d'état qui porte un vrai défaut (une valeur machine affichée brute, X3) : annoncé, il doit être jugé et échouer.
      '/introuvable-defaut': [404, page('<p>Erreur : <span>etat_inconnu_du_job</span></p>')],
    };
    const code = `const http=require('http');const r=${JSON.stringify(routes)};`
      + `const s=http.createServer((q,p)=>{const e=r[q.url.split('?')[0]];if(!e){p.writeHead(500);return p.end();}`
      + `p.writeHead(e[0],{'Content-Type':'text/html; charset=utf-8'});p.end(e[1]);});`
      + `s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`;
    const serveur = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const port = await new Promise((ok, ko) => {
        serveur.stdout.once('data', d => ok(Number(String(d).trim())));
        serveur.once('exit', () => ko(new Error('serveur d\'essai arrêté')));
      });
      const url = c => `http://127.0.0.1:${port}${c}`;
      const jouer = (...a) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), ...a, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const explo = (json?.oracles || []).find(o => o.oracle === 'oracle-exploitabilite');
        return { code: r.status, json, explo, skips: (json?.oracles || []).filter(o => o.verdict === 'SKIP').map(o => o.oracle) };
      };
      const x0 = (res, motif) => (res.explo?.findings || []).some(f => f.regle === 'X0' && motif.test(f.msg));
      const sans = jouer('--instance', url('/introuvable'));
      ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && x0(sans, /réponse HTTP 404 : écran non jugé/),
        `témoin · l'écran 404 sans l'option : X0, écran non jugé, SKIP exit 2 — l'état d'avant (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
      const annonce = jouer('--instance', url('/introuvable'), '--statut-attendu', '404');
      ligne(annonce.code === 0 && annonce.json?.verdict === 'PASS' && annonce.explo?.verdict === 'PASS' && !x0(annonce, /./) && annonce.skips.length === 0,
        `sens vert · le même écran avec --statut-attendu 404 : jugé comme un écran, PASS exit 0, aucun juge de l'instance en SKIP (obtenu ${annonce.json?.verdict}, exit ${annonce.code}, SKIP ${annonce.skips.join(',') || 'aucun'})`);
      ligne((annonce.json?.non_juge || []).some(n => /HTTP 404 annoncée/.test(n)),
        'sens vert · le non_juge dit que l\'écran a été jugé avec la réponse annoncée, pas comme une page ordinaire');
      const defaut = jouer('--instance', url('/introuvable-defaut'), '--statut-attendu', '404');
      ligne(defaut.code === 1 && defaut.json?.verdict === 'FAIL' && (defaut.explo?.findings || []).some(f => f.regle === 'X3'),
        `sens rouge · un écran 404 annoncé qui porte une valeur machine brute : jugé, X3, FAIL exit 1 (obtenu ${defaut.json?.verdict}, exit ${defaut.code})`);
      const autreCode = jouer('--instance', url('/ok'), '--statut-attendu', '404');
      ligne(autreCode.code === 2 && autreCode.json?.verdict === 'SKIP' && x0(autreCode, /réponse HTTP 200 au lieu du 404 annoncé/),
        `sens rouge · l'écran servi en 200 alors qu'on annonce 404 : refusé (X0), SKIP exit 2 (obtenu ${autreCode.json?.verdict}, exit ${autreCode.code})`);
      const autreErreur = jouer('--instance', url('/introuvable'), '--statut-attendu', '410');
      ligne(autreErreur.code === 2 && autreErreur.json?.verdict === 'SKIP' && x0(autreErreur, /réponse HTTP 404 au lieu du 410 annoncé/),
        `sens rouge · l'écran servi en 404 alors qu'on annonce 410 : refusé (X0), SKIP exit 2 (obtenu ${autreErreur.json?.verdict}, exit ${autreErreur.code})`);
      const illisible = jouer('--instance', url('/introuvable'), '--statut-attendu', '4o4');
      ligne(illisible.code === 2 && illisible.json?.verdict === 'SKIP' && (illisible.json?.non_juge || []).some(n => /--statut-attendu « 4o4 » illisible/.test(n)),
        `sens rouge · une valeur qui n'est pas un code HTTP : refusée à voix haute, SKIP exit 2, rien n'est jugé (obtenu ${illisible.json?.verdict}, exit ${illisible.code})`);
      const sansInstance = jouer('--statut-attendu', '404');
      ligne(sansInstance.code === 0 && (sansInstance.json?.non_juge || []).some(n => /--statut-attendu 404 sans effet : aucune --instance/.test(n)),
        `sens vert · l'option sans --instance n'est pas muette : le non_juge dit qu'elle est sans effet (obtenu exit ${sansInstance.code})`);
    } finally {
      serveur.kill();
    }
  }
}

// TF-2466 (relevé du 12/11/2026, TF-2452) — TROIS ORACLES PUBLIÉS N'AVAIENT AUCUN APPELANT : oracle-barre-externe (étape 0 de
// systeme-de-marque), oracle-liste-demande (la revue de critique-le-design) et oracle-textes-application (C14 de ameliore-le-design,
// D7 de critique-le-design). Chacun était prescrit par un skill et jamais appelé par un fichier exécutable : `relever-appelants` du
// pilot ne leur trouvait aucun appelant, et le point d'entrée jugeait un .md comme une page. Leur appelant est ce point d'entrée, et la
// recette le rejoue aux deux sens : un document conforme PASS exit 0, le même défaut que la recette de l'oracle FAIL exit 1.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --barre-externe, --liste-demande et textes-application (TF-2466) — les trois appelants, deux sens');
  const jouerRun = (...a) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), ...a, '--json-only'], { encoding: 'utf8' });
    let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    const juge = (nom) => (json?.oracles || []).find(o => o.oracle === nom);
    const regles = (o) => [...new Set((o?.findings || []).filter(f => f.sev !== 'info').map(f => f.regle))].sort().join(',');
    return { code: r.status, json, juge, regles };
  };
  // Le document : seul l'oracle de son domaine est joué, aucun juge de page.
  for (const [option, oracle, verte, rouge, reglesRouge] of [
    ['--barre-externe', 'oracle-barre-externe', 'barre-externe-verte.md', 'barre-externe-rouge.md', 'B2,B3,B4'],
    ['--liste-demande', 'oracle-liste-demande', 'liste-demande-verte.md', 'liste-demande-rouge.md', 'D1,D2,D3'],
    ['--liste-demande', 'oracle-liste-demande', 'liste-demande-modele-verte.md', 'liste-demande-modele-rouge.md', 'D4,D5'],
  ]) {
    const v = jouerRun(option, fx(verte));
    ligne(v.code === 0 && v.json?.verdict === 'PASS' && v.json?.oracles?.length === 1 && v.juge(oracle)?.verdict === 'PASS',
      `sens vert · ${option} ${verte} : ${oracle} seul joué, PASS exit 0 (obtenu ${v.json?.verdict}, exit ${v.code}, ${(v.json?.oracles || []).length} juge(s))`);
    const r = jouerRun(option, fx(rouge));
    ligne(r.code === 1 && r.json?.verdict === 'FAIL' && r.regles(r.juge(oracle)) === reglesRouge,
      `sens rouge · ${option} ${rouge} : FAIL exit 1, règles ${reglesRouge} (obtenu ${r.json?.verdict}, exit ${r.code}, ${r.regles(r.juge(oracle)) || '—'})`);
  }
  const mini = jouerRun('--barre-externe', fx('barre-externe-verte.md'), '--minimum', '50');
  ligne(mini.code === 1 && mini.regles(mini.juge('oracle-barre-externe')) === 'B2',
    `sens rouge · --minimum est transmis à l'oracle : le relevé vert, exigé à 50 références, tombe en B2 (obtenu exit ${mini.code}, ${mini.regles(mini.juge('oracle-barre-externe')) || '—'})`);
  const sansObjet = jouerRun('--liste-demande', fx('barre-externe-verte.md'));
  ligne(sansObjet.code === 2 && sansObjet.json?.verdict === 'SKIP' && (sansObjet.json?.non_juge || []).some(n => /rien n'a été jugé/.test(n)),
    `sens rouge · un document sans section « Liste de contrôle de la demande » : SKIP exit 2 et le dit, jamais PASS (obtenu ${sansObjet.json?.verdict}, exit ${sansObjet.code})`);
  const sansFichier = jouerRun('--barre-externe');
  ligne(sansFichier.code === 2 && sansFichier.json?.verdict === 'SKIP' && (sansFichier.json?.non_juge || []).some(n => /--barre-externe sans fichier/.test(n)),
    `sens rouge · --barre-externe sans fichier : refusé à voix haute, SKIP exit 2 (obtenu ${sansFichier.json?.verdict}, exit ${sansFichier.code})`);

  // La page : T4 entre dans la passe d'une page d'APPLICATION seulement, la même fixture rouge, classée de deux façons.
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'textes-passe-'));
  try {
    const classee = (fixture, type) => {
      const f = path.join(dossier, `${type}-${fixture}`);
      fs.writeFileSync(f, fs.readFileSync(fx(fixture), 'utf8').replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta name="forge-type-page" content="${type}">`), 'utf8');
      return f;
    };
    const T4 = 'oracle-textes-application';
    const appRouge = jouerRun(classee('textes-application-carte-choix-rouge.html', 'application'), '--maquette');
    ligne(appRouge.juge(T4)?.verdict === 'FAIL' && appRouge.regles(appRouge.juge(T4)) === 'T4-2' && appRouge.code === 1,
      `sens rouge · page d'application dont l'état vide constate sans inviter : T4-2 par le point d'entrée, FAIL exit 1 (obtenu ${appRouge.juge(T4)?.verdict} ${appRouge.regles(appRouge.juge(T4)) || '—'}, exit ${appRouge.code})`);
    const appVerte = jouerRun(classee('textes-application-carte-choix-verte.html', 'application'), '--maquette');
    ligne(appVerte.juge(T4)?.verdict === 'PASS' && appVerte.regles(appVerte.juge(T4)) === '',
      `sens vert · la même page sans l'état vide fautif : T4 joué et PASS, aucun constat (obtenu ${appVerte.juge(T4)?.verdict} ${appVerte.regles(appVerte.juge(T4)) || '—'})`);
    const editoRouge = jouerRun(classee('textes-application-carte-choix-rouge.html', 'editoriale'), '--maquette');
    ligne(!editoRouge.juge(T4) && (editoRouge.json?.non_juge || []).some(n => /^oracle-textes-application : SANS OBJET — page non classée application \(déclarée éditoriale/.test(n)),
      `sens vert · la même page déclarée éditoriale : T4 non joué et dit SANS OBJET au non_juge, avec le remède (obtenu ${editoRouge.juge(T4) ? 'joué' : 'non joué'})`);
    const muette = path.join(dossier, 'muette.html');
    fs.writeFileSync(muette, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="forge-type-page" content="application"><title>x</title></head><body><main><div id="app"></div></main></body></html>', 'utf8');
    const appMuette = jouerRun(muette, '--maquette');
    ligne(!appMuette.juge(T4) && !(appMuette.json?.oracles || []).some(o => o.verdict === 'SKIP') && (appMuette.json?.non_juge || []).some(n => /^oracle-textes-application : SANS OBJET — aucune chaîne extraite/.test(n)),
      `sens vert · une page d'application sans chaîne extractible : SANS OBJET dit, aucun juge en SKIP (obtenu ${appMuette.juge(T4) ? 'joué' : 'non joué'}, SKIP ${(appMuette.json?.oracles || []).filter(o => o.verdict === 'SKIP').map(o => o.oracle).join(',') || 'aucun'})`);
    const surAppel = jouerRun(fx('textes-application-carte-choix-rouge.html'), '--type-page', 'application', '--maquette');
    ligne(surAppel.juge(T4)?.verdict === 'FAIL', `sens rouge · la classe vient aussi de l'appel (--type-page application) : T4 joué, FAIL (obtenu ${surAppel.juge(T4)?.verdict})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2491 (relevé du 13/11/2026, lot dh de la campagne du matin) — LES SKILLS PRESCRIVENT LE LANCEUR, PAS LA COMMANDE DIRECTE.
// Depuis TF-2466, run-oracles-design.mjs appelle oracle-barre-externe (--barre-externe), oracle-liste-demande (--liste-demande) et
// oracle-textes-application (--oracle textes-application, ou la passe d'une page d'application). Les skills continuaient d'écrire
// `node oracles/oracle-….mjs` : deux voies coexistaient, et seule la directe, sans le classement de la page ni le contrat de sortie
// du point d'entrée, était dite à celui qui exécute. Le verrou lit les .md des skills : aucun ne nomme plus le fichier d'un de ces
// trois oracles, et chaque skill touché prescrit le lanceur avec son mode. Une mention par le seul nom de la règle (« juge
// oracle-textes-application T4-3 ») n'est pas une commande et reste permise.
{
  console.log(String.fromCharCode(10) + 'les skills prescrivent run-oracles-design et son mode, pas la commande directe de trois oracles (TF-2491) — deux sens');
  const FICHIER_DIRECT = /oracle-(barre-externe|liste-demande|textes-application)\.mjs/;
  const lire = f => fs.readFileSync(path.join(ici, '..', f), 'utf8');
  const mdDe = d => fs.readdirSync(path.join(ici, '..', d), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? mdDe(`${d}/${e.name}`) : e.name.endsWith('.md') ? [`${d}/${e.name}`] : []);
  const directes = texte => texte.split(String.fromCharCode(10)).filter(l => FICHIER_DIRECT.test(l));

  // Sens rouge : le défaut tel que les skills l'écrivaient, dans les trois formes de chemin du dépôt.
  for (const cmd of [
    'node oracles\\oracle-barre-externe.mjs BARRE-EXTERNE.md [--minimum 5]',
    'node oracles/oracle-liste-demande.mjs <REVUE.md>',
    'node "$FORGE_DESIGN_ROOT/oracles/oracle-textes-application.mjs" <fichier.html>   # C14, AVANT C15',
  ]) ligne(directes(`Contrôle :\n${cmd}\n`).length === 1, `sens rouge · la commande directe est repérée : ${cmd.slice(0, 60)}`);
  // Sens vert : le lanceur et son mode, et la mention par le nom de la règle, ne sont pas des commandes directes.
  for (const cmd of [
    'node oracles\\run-oracles-design.mjs --barre-externe BARRE-EXTERNE.md [--minimum 5]',
    'node oracles/run-oracles-design.mjs --liste-demande <REVUE.md>',
    'node "$FORGE_DESIGN_ROOT/oracles/run-oracles-design.mjs" <fichier.html> --oracle textes-application   # C14, AVANT C15',
    'un libellé nomme ce que la personne contrôle — juge `oracle-textes-application` T4-3',
  ]) ligne(directes(`Contrôle :\n${cmd}\n`).length === 0, `sens vert · le lanceur ou la mention par le nom n'est pas repéré : ${cmd.slice(0, 60)}`);

  // Les skills : aucune ligne ne prescrit plus la commande directe.
  const tous = mdDe('skills');
  const restes = tous.flatMap(f => directes(lire(f)).map(l => `${f} : ${l.trim().slice(0, 70)}`));
  ligne(tous.length > 0 && restes.length === 0,
    `skills · ${tous.length} fichiers .md lus, aucune commande directe d'oracle-barre-externe, oracle-liste-demande ou oracle-textes-application${restes.length ? ' — restent : ' + restes.join(' | ') : ''}`);

  // Chaque skill touché prescrit le lanceur ET son mode : l'affordance n'est pas retirée, elle est redirigée (loi n° 1).
  for (const [doc, motif, nom] of [
    ['skills/systeme-de-marque/SKILL.md', /run-oracles-design\.mjs\s+--barre-externe\s+BARRE-EXTERNE\.md/, 'étape 0 de systeme-de-marque'],
    ['skills/critique-le-design/SKILL.md', /run-oracles-design\.mjs\s+--liste-demande\s+<REVUE\.md>/, 'liste de contrôle de la demande de critique-le-design'],
    ['skills/ameliore-le-design/references/criteres-sortie.md', /run-oracles-design\.mjs"?\s+<[^>]+>\s+--oracle textes-application/, 'C14 de ameliore-le-design'],
  ]) ligne(motif.test(lire(doc)), `prescrit · ${doc} : le lanceur et son mode pour ${nom}`);

  // Le remède prescrit se joue : la commande de C14 donne le verdict de l'oracle direct, aux deux sens.
  const jouerT4 = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx(f), '--oracle', 'textes-application', '--json-only'], { encoding: 'utf8' });
    let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, json };
  };
  const t4Vert = jouerT4('textes-application-carte-choix-verte.html');
  ligne(t4Vert.code === 0 && t4Vert.json?.verdict === 'PASS' && t4Vert.json?.oracles?.length === 1 && t4Vert.json?.oracles[0].oracle === 'oracle-textes-application',
    `remède joué · <page> --oracle textes-application sur la page conforme : oracle-textes-application seul, PASS exit 0 (obtenu ${t4Vert.json?.verdict}, exit ${t4Vert.code})`);
  const t4Rouge = jouerT4('textes-application-carte-choix-rouge.html');
  ligne(t4Rouge.code === 1 && t4Rouge.json?.verdict === 'FAIL' && (t4Rouge.json?.oracles?.[0]?.findings || []).some(f => f.regle === 'T4-2'),
    `remède joué · la même commande sur l'état vide qui constate sans inviter : FAIL exit 1, T4-2 (obtenu ${t4Rouge.json?.verdict}, exit ${t4Rouge.code})`);
  // Le fichier de chaînes extraites, que C14 dit aussi lire, passe par la même commande.
  const t4JsonVert = jouerT4('textes-application-verte.json');
  ligne(t4JsonVert.code === 0 && t4JsonVert.json?.verdict === 'PASS',
    `remède joué · la même commande sur un fichier de chaînes conforme (.json) : PASS exit 0 (obtenu ${t4JsonVert.json?.verdict}, exit ${t4JsonVert.code})`);
  const t4JsonRouge = jouerT4('textes-application-rouge.json');
  ligne(t4JsonRouge.code === 1 && t4JsonRouge.json?.verdict === 'FAIL' && ['T4-1', 'T4-2'].every(r => (t4JsonRouge.json?.oracles?.[0]?.findings || []).some(f => f.regle === r)),
    `remède joué · la même commande sur le fichier de chaînes fautif (.json) : FAIL exit 1, T4-1 et T4-2 (obtenu ${t4JsonRouge.json?.verdict}, exit ${t4JsonRouge.code})`);
}
// FIN TF-2491

// TF-2121 (lot Produit-86 du 03/11/2026) — UNE PAGE D'APPLICATION SANS INSTANCE SERVIE N'EST PAS UN PASS. Dix pages
// d'application avaient passé la critique : le point d'entrée disait « SANS OBJET » au non_juge et rendait PASS,
// pendant que l'instance, jouée ensuite, donnait deux défauts. La page de base (motion-verte.html) est verte pour
// tous les juges ; seule la déclaration « application » la distingue de la page éditoriale. Trois remèdes que le
// message prescrit sont JOUÉS et doivent passer : l'instance, la déclaration de maquette, la déclaration éditoriale.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design · page d\'application sans instance (TF-2121) — FAIL X7, trois remèdes joués');
  const { typerPage } = await import('./lib/type-page.mjs');
  const base = fs.readFileSync(fx('motion-verte.html'), 'utf8');
  const meta = '<meta name="forge-type-page" content="application">';
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'type-page-'));
  try {
    const appli = path.join(dossier, 'application.html');
    fs.writeFileSync(appli, base.replace('</head>', `${meta}\n</head>`), 'utf8');
    const jouer = (...a) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), ...a, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, explo: (json?.oracles || []).find(o => o.oracle === 'oracle-exploitabilite') };
    };
    const editoriale = jouer(fx('motion-verte.html'));
    ligne(editoriale.code === 0 && editoriale.json?.verdict === 'PASS' && !editoriale.explo,
      `témoin · la même page SANS déclaration reste éditoriale : SANS OBJET, PASS exit 0 (obtenu ${editoriale.json?.verdict}, exit ${editoriale.code})`);
    const rouge = jouer(appli);
    const autres = (rouge.json?.oracles || []).filter(o => o.verdict === 'FAIL' && o.oracle !== 'oracle-exploitabilite');
    ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && rouge.explo?.verdict === 'FAIL' && autres.length === 0
      && (rouge.explo?.findings || []).some(f => f.regle === 'X7' && f.sev === 'bloquant' && /sans instance servie/.test(f.msg) && /--instance/.test(f.voie) && /--maquette/.test(f.voie)),
      `sens rouge · page déclarée application, sans instance : X7 bloquant, oracle-exploitabilite seul en échec, FAIL exit 1, remèdes dits (obtenu ${rouge.json?.verdict}, exit ${rouge.code}, autres en échec ${autres.length})`);
    ligne(!(rouge.json?.non_juge || []).some(n => /^oracle-exploitabilite : SANS OBJET/.test(n)),
      'sens rouge · le FAIL remplace la ligne « SANS OBJET » : le même contrôle n\'est pas dit à la fois échoué et sans objet');
    // TF-3006 (RT-110 du 01/12/2026) — le remède se dit AVANT la passe (stderr hors --json-only), nommé, et seulement quand X7 va échouer.
    const stderrDe = (...a) => spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } }).stderr;
    const prevenu = stderrDe(appli);
    ligne(/ATTENTION — page d'application \(.+\) jouée sans --instance/.test(prevenu) && /--instance <url/.test(prevenu) && /--maquette/.test(prevenu) && /--type-page editoriale/.test(prevenu)
      && prevenu.indexOf('ATTENTION') >= 0 && prevenu.indexOf('ATTENTION') < prevenu.lastIndexOf('FAIL —'),
      'TF-3006 · sens rouge : une page d\'application sans --instance reçoit, AVANT la passe, l\'avis qui nomme --instance, --maquette et --type-page editoriale');
    ligne(!/ATTENTION — page d'application/.test(stderrDe(appli, '--maquette')) && !/ATTENTION — page d'application/.test(stderrDe(appli, '--type-page', 'editoriale'))
      && !/ATTENTION — page d'application/.test(stderrDe(fx('motion-verte.html'))),
      'TF-3006 · sens vert : aucun avis avec --maquette, avec --type-page editoriale, ni sur une page non classée application');
    const maquette = jouer(appli, '--maquette');
    ligne(maquette.code === 0 && maquette.json?.verdict === 'PASS' && !maquette.explo
      && (maquette.json?.non_juge || []).some(n => /^oracle-exploitabilite : SANS OBJET — page d'application déclarée MAQUETTE/.test(n) && /Ce n'est pas un PASS de l'exploitabilité/.test(n)),
      `sens vert · remède --maquette : PASS exit 0, l'exemption est écrite au non_juge et dit que ce n'est pas un PASS de l'exploitabilité (obtenu ${maquette.json?.verdict}, exit ${maquette.code})`);
    const edito = jouer(appli, '--type-page', 'editoriale');
    ligne(edito.code === 0 && edito.json?.verdict === 'PASS' && !edito.explo
      && (edito.json?.non_juge || []).some(n => /^oracle-exploitabilite : SANS OBJET.*déclarée éditoriale \(appel/.test(n)),
      `sens vert · remède --type-page editoriale : l'appel l'emporte sur la déclaration de la page, PASS exit 0 (obtenu ${edito.json?.verdict}, exit ${edito.code})`);
    const inconnu = jouer(appli, '--type-page', 'brochure');
    ligne(inconnu.code === 2 && inconnu.json?.verdict === 'SKIP' && (inconnu.json?.non_juge || []).some(n => /« brochure » inconnu/.test(n)),
      `sens rouge · --type-page inconnu : SKIP exit 2, jamais ignoré en silence (obtenu ${inconnu.json?.verdict}, exit ${inconnu.code})`);
    const seul = jouer(appli, '--oracle', 'slop');
    ligne(seul.code === 0 && seul.json?.verdict === 'PASS' && !seul.explo,
      `--oracle slop · un juge seul ne porte pas X7, il n'a pas été demandé (obtenu ${seul.json?.verdict}, exit ${seul.code})`);
    if (!OUTILLAGE_RENDU.ok) {
      console.log(`  SKIP  remède --instance : outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    } else {
      const instance = jouer(appli, '--instance', fx('exploitabilite-verte.html'));
      ligne(instance.code === 0 && instance.json?.verdict === 'PASS' && instance.explo?.verdict === 'PASS'
        && !(instance.explo?.findings || []).some(f => f.regle === 'X7'),
        `sens vert · remède --instance : oracle-exploitabilite joué et PASS, aucun X7, exit 0 (obtenu ${instance.json?.verdict}, exit ${instance.code})`);
      const instanceRouge = jouer(appli, '--instance', fx('exploitabilite-rouge.html'));
      ligne(instanceRouge.code === 1 && instanceRouge.explo?.verdict === 'FAIL' && !(instanceRouge.explo?.findings || []).some(f => f.regle === 'X7'),
        `sens rouge · instance au volume réel : l'échec vient de X1 à X5, pas de X7 (obtenu ${instanceRouge.explo?.verdict})`);
    }
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
  // La classification, source par source : l'appel, la déclaration, la structure, puis l'absence de tout cela.
  const cas = (html, args = []) => typerPage(html, args);
  ligne(cas('<html><head>' + meta + '</head></html>').type === 'application' && cas('<html><head>' + meta + '</head></html>').source === 'déclaration de la page',
    'classement · <meta name="forge-type-page" content="application"> classe application');
  ligne(cas('<body data-type-page="application"></body>').type === 'application', 'classement · data-type-page="application" sur un élément classe application');
  ligne(cas('<body data-type-page="editoriale" data-exigence="X"></body>').type === 'editoriale',
    'classement · la déclaration éditoriale de la page l\'emporte sur un marqueur de structure');
  ligne(cas('<body data-type-page="editoriale"></body>', ['--type-page', 'application']).type === 'application',
    'classement · l\'appel l\'emporte sur la déclaration de la page');
  for (const marqueur of ['data-panneau-tache', 'data-branche="a"', 'data-exigence="EX-1"']) {
    ligne(cas(`<main><section ${marqueur}></section></main>`).type === 'application' && /structure/.test(cas(`<main><section ${marqueur}></section></main>`).source),
      `classement · le marqueur de structure « ${marqueur} » classe application`);
  }
  ligne(cas('<!-- <meta name="forge-type-page" content="application"> data-exigence="X" --><main></main>').type === 'non_classee',
    'classement · un marqueur cité dans un commentaire HTML ne classe rien');
  const filtrable = '<main><input type="search"><table data-filterable><tr><td>a</td></tr></table></main>';
  ligne(cas(filtrable).type === 'non_classee' && !cas(filtrable).probable,
    'classement · un tableau filtrable et une recherche (page d\'étude du pilot) ne classent PAS application, et ne sont pas « probables »');
  ligne(cas('<main><input type="text"><table><tr><td>a</td></tr></table></main>').probable === true,
    'classement · un champ de saisie ET un tableau, sans déclaration : « application probable », dite au non_juge, jamais échouée');
  ligne(cas('<html></html>', ['--type-page', 'x']).valeur_inconnue === 'x', 'classement · une valeur de --type-page inconnue est rapportée');
}

// TF-2122 (lot Produit-86 du 03/11/2026) — UNE INSTANCE LOCALE EN TLS AUTO-SIGNÉ. Le même commit servi en HTTP local
// passait ; en https avec le certificat du serveur de développement, rien n'était jugé. L'option
// --accepter-certificat-local accepte le certificat POUR LES HÔTES DE BOUCLE LOCALE SEULEMENT. Un vrai serveur https
// à certificat auto-signé est monté ici (certificat jetable, hors dépôt) : sans l'option l'oracle échoue et le dit,
// avec elle il juge l'écran, un hôte distant est refusé avant toute connexion, et une redirection vers un hôte
// distant est bloquée.
{
  console.log(String.fromCharCode(10) + 'oracle-exploitabilite · certificat auto-signé d\'une instance locale (TF-2122) — hôte local accepté, hôte distant refusé');
  const jouerOracle = (...a) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), ...a, '--json-only'],
      { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, json };
  };
  // Hôte distant : refusé avant toute connexion, donc sans réseau ni navigateur.
  for (const [cible, pourquoi] of [
    ['https://exemple.invalid/ecran', 'un hôte distant'],
    ['https://127.0.0.1.exemple.invalid/ecran', 'un nom qui COMMENCE par une adresse locale'],
    ['https://localhost.exemple.invalid/ecran', 'un sous-domaine de localhost'],
    ['https://127.0.0.1@exemple.invalid/ecran', 'une adresse locale placée en identifiant de l\'URL'],
  ]) {
    const ref = jouerOracle(cible, '--accepter-certificat-local');
    ligne(ref.code === 2 && ref.json?.verdict === 'SKIP' && (ref.json?.non_juge || []).some(n => /--accepter-certificat-local REFUSÉ pour .*bornée aux hôtes de boucle locale/.test(n)),
      `sens rouge · ${pourquoi} avec l'option : refusé, SKIP exit 2, rien jugé (obtenu ${ref.json?.verdict}, exit ${ref.code})`);
  }
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  instance https locale jugée : outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-local-'));
    const cle = path.join(dossier, 'cle.pem'); const cert = path.join(dossier, 'cert.pem');
    const gen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', cle, '-out', cert, '-days', '2',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1'], { encoding: 'utf8' });
    if (gen.error || gen.status !== 0 || !fs.existsSync(cert)) {
      console.log(`  SKIP  instance https locale jugée : openssl indisponible pour fabriquer le certificat jetable (${gen.error?.message || (gen.stderr || '').trim().split(/\r?\n/).pop()})`);
    } else {
      const code = `const https=require('https');const fs=require('fs');const ecran=fs.readFileSync(${JSON.stringify(fx('exploitabilite-verte.html'))},'utf8');`
        + `const s=https.createServer({key:fs.readFileSync(${JSON.stringify(cle)}),cert:fs.readFileSync(${JSON.stringify(cert)})},(q,r)=>{`
        + `if(q.url==='/sortie'){r.writeHead(302,{Location:'https://exemple.invalid/x'});return r.end();}`
        + `if(q.url==='/vers-ecran'){r.writeHead(302,{Location:'/ecran'});return r.end();}`
        + `r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(ecran);});`
        + `s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`;
      const serveur = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
      try {
        const port = await new Promise((ok, ko) => {
          serveur.stdout.once('data', d => ok(Number(String(d).trim())));
          serveur.once('exit', () => ko(new Error('serveur https d\'essai arrêté')));
        });
        const base = `https://127.0.0.1:${port}`;
        const sans = jouerOracle(`${base}/ecran`);
        ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && (sans.json?.non_juge || []).some(n => /ERR_CERT/.test(n) && /--accepter-certificat-local/.test(n)),
          `sens rouge · sans l'option, le certificat auto-signé échoue et le remède est nommé : SKIP exit 2, jamais PASS (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
        const avec = jouerOracle(`${base}/ecran`, '--accepter-certificat-local');
        ligne(avec.code === 0 && avec.json?.verdict === 'PASS' && !(avec.json?.non_juge || []).includes('aucun écran jugé')
          && (avec.json?.non_juge || []).some(n => /^certificat auto-signé accepté pour les hôtes de boucle locale seulement/.test(n)),
          `sens vert · avec l'option, l'écran servi en https local est jugé, la limite est dite au non_juge : PASS exit 0 (obtenu ${avec.json?.verdict}, exit ${avec.code})`);
        const localeRedirigee = jouerOracle(`${base}/vers-ecran`, '--accepter-certificat-local');
        ligne(localeRedirigee.code === 2 && (localeRedirigee.json?.findings || []).some(f => f.regle === 'X0' && /redirigé vers https:\/\/127\.0\.0\.1:\d+\/ecran/.test(f.msg))
          && !(localeRedirigee.json?.non_juge || []).some(n => /BLOQUÉE/.test(n)),
          `sens vert · une redirection vers une autre page LOCALE reste suivie, puis dite par X0 comme avant (écran non jugé), jamais bloquée (obtenu ${localeRedirigee.json?.verdict}, exit ${localeRedirigee.code})`);
        const sortie = jouerOracle(`${base}/sortie`, '--accepter-certificat-local');
        ligne(sortie.code === 2 && sortie.json?.verdict === 'SKIP' && (sortie.json?.non_juge || []).some(n => /BLOQUÉE\(S\).*exemple\.invalid/.test(n)),
          `sens rouge · une redirection vers un hôte distant est bloquée et nommée, rien n'est jugé : SKIP exit 2 (obtenu ${sortie.json?.verdict}, exit ${sortie.code})`);
        // Le point d'entrée transmet l'option à l'oracle.
        const agregat = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), '--instance', `${base}/ecran`, '--accepter-certificat-local', '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let jAgregat = null; try { jAgregat = JSON.parse(agregat.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const exploAgregat = (jAgregat?.oracles || []).find(o => o.oracle === 'oracle-exploitabilite');
        ligne(exploAgregat?.verdict === 'PASS' && (exploAgregat?.non_juge || []).some(n => /^certificat auto-signé accepté/.test(n)),
          `run-oracles-design · --accepter-certificat-local transmis à oracle-exploitabilite : joué et PASS (obtenu ${exploAgregat?.verdict})`);
        // Les deux autres juges qui LISENT l'instance par le réseau reçoivent l'option, sinon l'agrégat tombait en INDÉTERMINÉ.
        const lusParInstance = (jAgregat?.oracles || []).filter(o => o.oracle === 'oracle-faits-commerciaux');
        ligne(agregat.status === 0 && jAgregat?.verdict === 'PASS' && lusParInstance.length === 2 && lusParInstance.every(o => o.verdict === 'PASS'),
          `run-oracles-design · l'instance https locale est LUE par oracle-faits-commerciaux aussi : l'agrégat est PASS exit 0, pas INDÉTERMINÉ (obtenu ${jAgregat?.verdict}, exit ${agregat.status}, ${lusParInstance.map(o => o.verdict).join('/')})`);
        const sansOption = spawnSync(process.execPath, [path.join(ici, 'oracle-faits-commerciaux.mjs'), `${base}/ecran`, '--json-only'], { encoding: 'utf8' });
        let jSans = null; try { jSans = JSON.parse(sansOption.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        ligne(sansOption.status === 2 && jSans?.verdict === 'SKIP', `sens rouge · oracle-faits-commerciaux sans l'option : le certificat auto-signé reste refusé, SKIP exit 2 (obtenu ${jSans?.verdict})`);
        const distant = spawnSync(process.execPath, [path.join(ici, 'oracle-faits-commerciaux.mjs'), 'https://exemple.invalid/ecran', '--accepter-certificat-local', '--json-only'], { encoding: 'utf8' });
        let jDistant = null; try { jDistant = JSON.parse(distant.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        ligne(distant.status === 2 && jDistant?.verdict === 'SKIP' && JSON.stringify(jDistant).includes('CERTIFICAT_LOCAL_HOTE_NON_LOCAL'),
          `sens rouge · oracle-faits-commerciaux, hôte distant avec l'option : refusé (CERTIFICAT_LOCAL_HOTE_NON_LOCAL), SKIP exit 2 (obtenu ${jDistant?.verdict})`);
      } finally {
        serveur.kill();
        fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
}

// TF-2111 (03/11/2026, calendrier du fournisseur croisé par TF-2109) — LA LISTE DES MODÈLES D'IMAGE EST UNE DONNÉE.
// scripts/generer-images.mjs portait un modèle déprécié en tête et deux modèles de repli ARRÊTÉS depuis le 25/06/2026.
// La liste se compose maintenant depuis references/MODELES-TIERS.json du pilot (loi n° 4), avec une liste en dur datée
// pour le cas où il est injoignable. Aucun appel à l'API n'est joué ici : `--lister-modeles` s'arrête avant la clé.
{
  console.log(String.fromCharCode(10) + 'scripts/generer-images.mjs (TF-2111) — modèles d\'image lus au calendrier, arrêtés refusés, aucun appel');
  const { composerListe, lireReferentiel, cheminReferentiel, PREFERES, REPLI } = await import('../scripts/lib/modeles-image.mjs');
  const referentielFx = fx('modeles-tiers-image.json');
  const ref = lireReferentiel(referentielFx);
  const ARRETES_FX = ['gemini-3.1-flash-image-preview', 'gemini-3-pro-image-preview'];
  const liste = composerListe({ referentiel: ref, aujourdhui: '2026-11-04' });
  ligne(ref.ok && JSON.stringify(liste.modeles) === JSON.stringify(['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image']) && liste.avertissements.length === 0,
    `sens vert · référentiel lu : les seuls modèles d'image « courants », le remplaçant courant d'abord (obtenu ${liste.modeles.join(', ')})`);
  ligne(!liste.modeles.some(m => ARRETES_FX.includes(m)) && !liste.modeles.includes('gemini-3.1-flash-image') && !liste.modeles.includes('gemini-2.5-flash-image') && !liste.modeles.includes('gemini-3.8-flash'),
    'sens vert · ni arrêté, ni déprécié, ni modèle de texte dans la liste');
  const refuse = composerListe({ explicite: 'gemini-3.1-flash-image-preview', referentiel: ref, aujourdhui: '2026-11-04' });
  ligne(/ARRÊTÉ depuis le 2026-06-25/.test(refuse.refus || '') && /gemini-nano-banana-2\.1/.test(refuse.refus || '') && /aucun appel/.test(refuse.refus || ''),
    'sens rouge · --modele arrêté : refusé avec sa date d\'arrêt et son remplaçant, avant tout appel');
  const deprecie = composerListe({ explicite: 'gemini-3.1-flash-image', referentiel: ref, aujourdhui: '2026-11-04' });
  ligne(!deprecie.refus && deprecie.modeles[0] === 'gemini-3.1-flash-image' && deprecie.avertissements.some(a => /déprécié.*remplaçant « gemini-nano-banana-2\.1 »/.test(a)),
    'sens vert · --modele déprécié : admis, premier de la liste, avertissement avec son remplaçant');
  const inconnu = composerListe({ explicite: 'gemini-futur-image', referentiel: ref, aujourdhui: '2026-11-04' });
  ligne(!inconnu.refus && inconnu.avertissements.some(a => /absent du calendrier lu/.test(a)), 'sens vert · --modele absent du calendrier : admis, avertissement « non vérifié »');
  const absent = composerListe({ referentiel: lireReferentiel(path.join(os.tmpdir(), 'modeles-tiers-absent-tf2111.json')), aujourdhui: '2026-11-04' });
  ligne(JSON.stringify(absent.modeles) === JSON.stringify(REPLI.modeles) && /liste en dur du 2026-11-03/.test(absent.source) && absent.avertissements.some(a => /introuvable.*liste en dur datée du 2026-11-03/.test(a)),
    'sens vert · référentiel injoignable : liste en dur datée et sourcée, et le repli est dit');
  ligne(REPLI.source.includes('deprecations.md.txt') && /^\d{4}-\d{2}-\d{2}$/.test(REPLI.lu_le), 'sens vert · la liste en dur porte sa date et sa source');
  const perimee = composerListe({ referentiel: ref, aujourdhui: '2026-12-10' });
  ligne(perimee.avertissements.some(a => /la liste date du 2026-11-03 \(37 jours\)/.test(a)), 'sens rouge · une liste de plus de 30 jours est dite périmée (même seuil que MT4 du pilot)');
  const sansImage = composerListe({ referentiel: { ok: true, date: '2026-11-03', chemin: 'x', modeles: [{ id: 'gemini-3.8-flash', famille: 'texte', etat: 'courant' }] }, aujourdhui: '2026-11-04' });
  ligne(JSON.stringify(sansImage.modeles) === JSON.stringify(REPLI.modeles) && sansImage.avertissements.some(a => /aucun modèle d'image/.test(a)),
    'sens vert · un référentiel sans modèle d\'image courant ne vide pas la liste : repli dit');
  // Le script de bout en bout, SANS clé dans l'environnement : la liste s'imprime, aucun appel n'est possible.
  const envSansCle = { ...process.env, GEMINI_API_KEY: '' };
  const cli = (...a) => spawnSync(process.execPath, [path.join(ici, '..', 'scripts', 'generer-images.mjs'), ...a], { encoding: 'utf8', env: envSansCle });
  const dry = cli('--lister-modeles', '--referentiel', referentielFx);
  let jDry = null; try { jDry = JSON.parse(dry.stdout); } catch { /* illisible : la ligne le dira */ }
  ligne(dry.status === 0 && jDry?.modeles?.[0] === 'gemini-nano-banana-2.1' && jDry.modeles.length === 3,
    `script · --lister-modeles : liste imprimée exit 0 sans clé ni page, donc sans appel possible (obtenu exit ${dry.status}, ${jDry?.modeles?.length} modèles)`);
  const refCli = cli('--lister-modeles', '--modele', 'gemini-3-pro-image-preview', '--referentiel', referentielFx);
  ligne(refCli.status === 2 && /refus : le modèle « gemini-3-pro-image-preview » est ARRÊTÉ/.test(refCli.stderr), `script · --modele arrêté : exit 2 et motif, rien n'est appelé (obtenu exit ${refCli.status})`);
  const horsLigne = cli('--lister-modeles', '--referentiel', path.join(os.tmpdir(), 'modeles-tiers-absent-tf2111.json'));
  ligne(horsLigne.status === 0 && /liste en dur du 2026-11-03/.test(horsLigne.stdout) && /introuvable/.test(horsLigne.stderr), 'script · référentiel absent : liste en dur imprimée exit 0, repli dit sur stderr');
  // Le garde-fou : aucun identifiant arrêté ou déprécié dans le code, le modèle d'exemple ou la liste en dur — contre le VRAI calendrier du pilot.
  const sourcesModeles = ['scripts/generer-images.mjs', 'scripts/lib/modeles-image.mjs', '.env.example'];
  const arretesDe = (referentiel, texte) => referentiel.modeles.filter(m => m.famille === 'image' && (m.etat === 'arrete') && texte.includes(m.id)).map(m => m.id);
  const rouge = arretesDe(ref, 'const MODELES = ["gemini-3.1-flash-image", "gemini-3.1-flash-image-preview", "gemini-3-pro-image-preview"];');
  ligne(rouge.length === 2 && ARRETES_FX.every(m => rouge.includes(m)), 'sens rouge · l\'ancienne liste en dur est reconnue : ses deux modèles arrêtés sont dénoncés par le garde-fou');
  const vrai = lireReferentiel(cheminReferentiel());
  if (!vrai.ok) {
    console.log(`  SKIP  garde-fou contre le calendrier du pilot : ${vrai.raison}`);
  } else {
    for (const f of sourcesModeles) {
      const trouves = arretesDe(vrai, fs.readFileSync(path.join(ici, '..', f), 'utf8'));
      ligne(trouves.length === 0, `sens vert · ${f} ne cite aucun modèle d'image arrêté au calendrier du pilot (${vrai.date}) (obtenu ${trouves.join(', ') || 'aucun'})`);
    }
    const mauvais = PREFERES.concat(REPLI.modeles).filter(id => { const m = vrai.modeles.find(x => x.id === id); return m && m.etat !== 'courant'; });
    ligne(mauvais.length === 0, `sens vert · les modèles préférés et la liste en dur sont « courants » au calendrier du pilot (${vrai.date}) (obtenu hors courant : ${mauvais.join(', ') || 'aucun'})`);
  }
}

// TF-2074 — CHAQUE RÈGLE DE LISIBILITÉ À 16 PX SE DÉCLENCHE POUR SA RAISON, ET LE REMÈDE QU'ELLE PRESCRIT PASSE. Le banc
// des CAS exige que toutes les règles d'une rouge se déclenchent ; il ne dit pas qu'une rouge ne déclenche QUE la sienne.
// Ici : la fusion ne déclenche pas LP1 (rien n'est fin), le contraste ne déclenche ni LP1 ni LP2 ; le remède de LP3 (un fond
// sur lequel le gris clair contraste) et celui de LP1 (épaissir le filet) sont joués et passent ; LP4 « marge » et LP5 sont
// des avertissements, jamais un échec.
{
  console.log(String.fromCharCode(10) + 'oracle-logo-petit (TF-2074) — une règle par raison, remèdes joués');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const jouer = (fichier, ...a) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-logo-petit.mjs'), fichier, ...a, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, regles: new Set((json?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur').map(f => f.regle)) };
    };
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-petit-'));
    try {
      const verte = fs.readFileSync(fx('logo-petit-verte.svg'), 'utf8');
      const fusion = jouer(fx('logo-petit-rouge-fusion.svg'));
      ligne(fusion.code === 1 && fusion.regles.has('LP2') && !fusion.regles.has('LP1') && !fusion.regles.has('LP4'),
        `fusion · LP2 seule en dur : deux barres soudées et un trou rebouché, rien n'est fin, rien ne disparaît (obtenu ${[...fusion.regles].join(' ')})`);
      const contraste = jouer(fx('logo-petit-rouge-contraste.svg'), '--fond', '#FFFFFF');
      ligne(contraste.code === 1 && contraste.regles.has('LP3') && !contraste.regles.has('LP1') && !contraste.regles.has('LP2'),
        `contraste · LP3 seule en dur : la géométrie est celle de la verte (obtenu ${[...contraste.regles].join(' ')})`);
      const remedeFond = jouer(fx('logo-petit-rouge-contraste.svg'), '--fond', '#0B0F14');
      ligne(remedeFond.code === 0 && remedeFond.json?.verdict === 'PASS',
        `remède LP3 · le même gris clair sur un fond sombre (#0B0F14) : PASS exit 0 (obtenu ${remedeFond.json?.verdict}, exit ${remedeFond.code})`);
      const sansFond = jouer(fx('logo-petit-rouge-contraste.svg'));
      ligne(sansFond.code === 0 && (sansFond.json?.non_juge || []).some(n => /^LP3 .* non jouée : aucun --fond fourni/.test(n)),
        'sans --fond · LP3 n\'est pas jouée et le non_juge le dit, jamais un PASS de contraste muet');
      // Remède de LP1 : le même tracé en filet de 3 unités (0,19 px à 16 px) est refusé, épaissi à 40 unités (2,5 px) il passe.
      const trace = ep => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="M40 224 L128 40 L216 224" fill="none" stroke="#14202B" stroke-width="${ep}" stroke-linejoin="miter" stroke-linecap="butt"/></svg>`;
      const fin = path.join(dossier, 'fin.svg'); const epais = path.join(dossier, 'epais.svg');
      fs.writeFileSync(fin, trace(3), 'utf8'); fs.writeFileSync(epais, trace(40), 'utf8');
      const avantRemede = jouer(fin);
      ligne(avantRemede.code === 1 && avantRemede.regles.has('LP1'), `remède LP1 · avant : le tracé en filet de 3 unités est refusé (obtenu ${avantRemede.json?.verdict}, ${[...avantRemede.regles].join(' ')})`);
      const remedeTrait = jouer(epais);
      ligne(remedeTrait.code === 0 && remedeTrait.json?.verdict === 'PASS' && !remedeTrait.regles.has('LP1') && !remedeTrait.regles.has('LP4'),
        `remède LP1 · après : le même tracé épaissi à 40 unités (2,5 px à 16 px) passe (obtenu ${remedeTrait.json?.verdict}, ${[...remedeTrait.regles].join(' ') || 'aucune dure'})`);
      // LP5 : du texte vivant se dit, sans faire échouer.
      const texte = path.join(dossier, 'texte.svg');
      fs.writeFileSync(texte, verte.replace('</svg>', '<text x="0" y="0" font-size="1">.</text></svg>'), 'utf8');
      const t = jouer(texte);
      ligne(t.code === 0 && (t.json?.findings || []).some(f => f.regle === 'LP5' && f.sev === 'avertissement'),
        `LP5 · un <text> est un avertissement, le verdict reste PASS (obtenu ${t.json?.verdict})`);
      // LP4 marge : le même logo dans un viewBox cinq fois plus grand ne tient que sur ~3 px.
      const marge = path.join(dossier, 'marge.svg');
      fs.writeFileSync(marge, verte.replace('viewBox="0 0 256 256"', 'viewBox="-512 -512 1280 1280"'), 'utf8');
      const m = jouer(marge);
      ligne((m.json?.findings || []).some(f => f.regle === 'LP4' && f.sev === 'avertissement' && /marge excessive/.test(f.msg)),
        'LP4 · un logo noyé dans la marge de son viewBox est signalé (avertissement)');
      // LP2 limite : un trou d'un seul pixel à 16 px survit, mais à la limite — avertissement, jamais un échec (cas du concept B de l'essai).
      const limite = path.join(dossier, 'limite.svg');
      fs.writeFileSync(limite, verte.replace('M112 112 V144 H144 V112 Z', 'M112 112 V128 H128 V112 Z'), 'utf8');
      const l = jouer(limite);
      ligne(l.code === 0 && (l.json?.findings || []).some(f => f.regle === 'LP2' && f.sev === 'avertissement' && /un trou ne survit que sur 1 pixel/.test(f.msg)),
        `LP2 limite · un trou de 1 px à 16 px est signalé en avertissement, le verdict reste PASS (obtenu ${l.json?.verdict})`);
      ligne(!(jouer(fx('logo-petit-verte.svg')).json?.findings || []).some(f => f.regle === 'LP2'), 'LP2 limite · la verte (trou de 2 px) ne porte aucun avertissement de trou');
      // Entrées refusées : pas de .svg, fichier absent, fond illisible — SKIP exit 2, jamais PASS.
      const html = jouer(fx('motion-verte.html'));
      ligne(html.code === 2 && html.json?.verdict === 'SKIP', `entrée · un fichier qui n'est pas un .svg : SKIP exit 2 (obtenu ${html.json?.verdict}, exit ${html.code})`);
      const fondIllisible = jouer(fx('logo-petit-verte.svg'), '--fond', 'rouge-ish');
      ligne(fondIllisible.code === 2 && fondIllisible.json?.verdict === 'SKIP', `entrée · --fond illisible : SKIP exit 2 (obtenu ${fondIllisible.json?.verdict}, exit ${fondIllisible.code})`);
      // --sortie écrit les PNG que l'œil regardera.
      const sortieDossier = path.join(dossier, 'png');
      const avecSortie = jouer(fx('logo-petit-verte.svg'), '--sortie', sortieDossier);
      ligne(avecSortie.code === 0 && fs.existsSync(path.join(sortieDossier, 'logo-petit-verte-16.png')) && fs.existsSync(path.join(sortieDossier, 'logo-petit-verte-32.png')),
        '--sortie · les rendus à 16 et 32 px sont écrits en PNG pour être regardés');
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2073 (décision D-156 (a) du 03/11/2026, essai) — RIEN NE GUIDAIT UN PRODUIT QUI N'A PAS ENCORE DE LOGO. La branche « produit
// sans logo » de systeme-de-marque reprend la MÉTHODE de logo-design-skill (MIT), sans sa bibliothèque de 1 432 logos d'autrui.
// C'est de la doctrine écrite, pas une règle d'oracle : sans verrou, le prochain remaniement l'efface sans que rien ne rougisse.
// Chaque point est lu dans les deux sens — le texte réel le porte, le même texte amputé du point est refusé.
{
  console.log(String.fromCharCode(10) + 'skill systeme-de-marque (TF-2073) — branche « produit sans logo », méthode reprise, bibliothèque non installée');
  const plat = t => t.replace(/\s+/g, ' ');
  const dossierSkill = path.join(ici, '..', 'skills', 'systeme-de-marque');
  const branche = plat(fs.readFileSync(path.join(dossierSkill, 'references', 'produit-sans-logo.md'), 'utf8'));
  const skill = plat(fs.readFileSync(path.join(dossierSkill, 'SKILL.md'), 'utf8'));
  const POINTS = {
    cliches: /liste des clichés de la catégorie/i,
    troisConcepts: /trois concepts d'idées différentes[\s\S]{0,400}ne\s+peuvent pas se décrire par la même phrase/i,
    familiarite: /test de familiarité, avant de dessiner[\s\S]{0,700}est remplacé, pas retouché/i,
    etagere: /épreuve de l'étagère[\s\S]{0,500}se fond dans l'étagère est écarté/i,
    revueHumaine: /arrêt pour revue humaine[\s\S]{0,300}arbitre des \*{0,2}images/i,
    lectureEnPetit: /oracle-logo-petit\.mjs[\s\S]{0,300}Regarder les PNG/i,
    attributionMit: /logo-design-skill[^.]{0,120}licence MIT[^.]{0,120}version 1\.4\.5/i,
    bibliothequeNonInstallee: /ne s'installe pas[\s\S]{0,200}bibliothèque de 1 432 logos[\s\S]{0,400}TRADEMARKS\.md/i,
  };
  const AMPUTE = {
    cliches: t => t.replace(/clichés de la catégorie/gi, 'habitudes'),
    troisConcepts: t => t.replace(/ne peuvent pas se décrire par la même phrase/gi, 'peuvent se ressembler'),
    familiarite: t => t.replace(/est remplacé, pas retouché/gi, 'est retouché'),
    etagere: t => t.replace(/se fond dans l'étagère est écarté/gi, 'se fond dans l\'étagère est gardé'),
    revueHumaine: t => t.replace(/arbitre des \*{0,2}images\*{0,2}/gi, 'lit la description'),
    lectureEnPetit: t => t.replace(/Regarder les PNG/gi, 'Lire le verdict'),
    attributionMit: t => t.replace(/licence MIT/gi, 'licence libre'),
    bibliothequeNonInstallee: t => t.replace(/ne s'installe pas/gi, 's\'installe'),
  };
  for (const [nom, motif] of Object.entries(POINTS)) {
    ligne(motif.test(branche), `sens vert · references/produit-sans-logo.md écrit le point « ${nom} »`);
    ligne(!motif.test(AMPUTE[nom](branche)), `sens rouge · references/produit-sans-logo.md amputé du point « ${nom} » est refusé`);
  }
  // Le SKILL.md aiguille vers la branche, et le fichier existe : une affordance câblée ou inexistante (loi n° 1).
  const renvoi = t => /produit-sans-logo\.md/.test(t) && /Sans logo/i.test(t);
  ligne(renvoi(skill), 'sens vert · SKILL.md aiguille vers references/produit-sans-logo.md (quick start et table des références)');
  ligne(!renvoi(skill.replace(/produit-sans-logo\.md/g, 'autre.md')), 'sens rouge · SKILL.md dont le renvoi pointe ailleurs est refusé');
  const frontmatter = /^---\s*([\s\S]*?)---/.exec(fs.readFileSync(path.join(dossierSkill, 'SKILL.md'), 'utf8'))?.[1] || '';
  const description = /^description:\s*(.*)$/m.exec(frontmatter)?.[1] || '';
  ligne(description.length > 0 && description.length <= 1024 && /sans logo/i.test(description),
    `sens vert · la description du skill (${description.length} caractères, limite 1 024) annonce le cas « sans logo »`);
}

// TF-1662 — L'ÉCART PAR STRUCTURE SE PERD DÈS QUE LE SOUS-ARBRE EST RÉACTIVÉ. Une infobulle en
// pointer-events: none dont un descendant repasse en pointer-events: auto peut porter un lien
// focalisable : ses surfaces redeviennent des fonds d'anneau. Page écrite ici, dérivée de la verte.
{
  console.log(String.fromCharCode(10) + 'oracle-tokens T8 (TF-1662) — un sous-arbre inerte réactivé redevient jugé');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 't8-reactive-'));
  try {
    const page = path.join(dossier, 'reactive.html');
    fs.writeFileSync(page, fs.readFileSync(fx('tokens-t8-infobulle-verte.html'), 'utf8')
      .replace('</style>', '  .infobulle code a { pointer-events: auto; }\n</style>'), 'utf8');
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-tokens.mjs'), page, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    ligne(r.status === 1 && (j?.findings || []).some(f => f.regle === 'T8' && f.sev === 'majeur' && /--tt-code-bg/.test(f.msg)),
      `sens rouge · descendant réactivé (pointer-events: auto) : --tt-code-bg de nouveau confronté à l'anneau, T8 majeur (obtenu ${j?.verdict}, exit ${r.status})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1772 (lot Produit-83 du 15/10) — UN COMMENTAIRE N'EST PAS UN COMPOSANT. Le mot « ::backdrop »
// cité dans un commentaire de tokens.css faisait lancer oracle-surcouche sur une page sans aucune
// sur-couche : SKIP, et le verdict agrégé tombait en SKIP exit 2. Deux sens : le commentaire ne
// déclenche rien, la règle CSS réelle déclenche toujours.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design.mjs (TF-1772) — la détection de sur-couche ignore les commentaires');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'surcouche-commentaire-'));
  try {
    // TF-2384 : une page à thème sombre lance désormais oracle-surcouche pour SC4, sans composant. Cette recette éprouve la
    // détection d'un COMPOSANT (un commentaire n'en est pas un) : la page de base est donc claire seule, sans thème sombre.
    const base = fs.readFileSync(fx('tokens-verte.html'), 'utf8').replace(/\n\s*(?::root)?\[data-theme="dark"\]\s*\{[^}]*\}/g, '');
    const commente = path.join(dossier, 'commente.html');
    const reel = path.join(dossier, 'reel.html');
    fs.writeFileSync(commente, base.replace('</style>', '  /* le voile ::backdrop des dialogues hérite de --fond ; <dialog> à venir */\n</style>'), 'utf8');
    fs.writeFileSync(reel, base.replace('</style>', '  dialog::backdrop { background: rgba(0, 0, 0, .5); }\n</style>'), 'utf8');
    const jouer = page => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return (j?.oracles || []).map(o => o.oracle);
    };
    const c = jouer(commente);
    ligne(c.length > 0 && !c.includes('oracle-surcouche'), `sens vert · ::backdrop cité en commentaire : oracle-surcouche non lancé (lancés : ${c.join(' ')})`);
    const r = jouer(reel);
    ligne(r.includes('oracle-surcouche'), `sens rouge · règle dialog::backdrop réelle : oracle-surcouche lancé (lancés : ${r.join(' ')})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2092 (lot Produit-86 du 03/11) — UN SCRIPT QUI CITE « DIALOG » N'EST PAS UNE SUR-COUCHE. Récidive de
// TF-1772 par une autre voie : le lanceur cherchait `showModal(`, `role="dialog"`, `<dialog` dans le TEXTE
// de la page, script compris. Une mire de connexion ou une 404 anonyme sans aucun <dialog>, dont le script
// cite ces mots dans une chaîne ou un test de capacité, lançait oracle-surcouche : SKIP (rien à juger), et
// l'agrégat tombait en SKIP exit 2. La sur-couche se décide sur l'ARBRE : élément <dialog>, attribut
// popover, role="dialog" ou "alertdialog", y compris dans un gabarit de script (que l'oracle juge), ou
// règle ::backdrop d'une feuille de style. Deux sens : le texte d'un script ne lance rien, l'arbre lance toujours.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design.mjs (TF-2092) — la sur-couche se décide sur l\'arbre DOM, pas sur le texte d\'un script');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'surcouche-script-'));
  try {
    // TF-2384 : base claire seule (voir TF-1772 plus haut) — un thème sombre lance oracle-surcouche pour SC4, ce que cette
    // recette, qui éprouve la détection d'un COMPOSANT, ne cherche pas à mesurer.
    const base = fs.readFileSync(fx('tokens-verte.html'), 'utf8').replace(/\n\s*(?::root)?\[data-theme="dark"\]\s*\{[^}]*\}/g, '');
    const avecScript = js => base.replace('</body>', `<script>${js}</script></body>`);
    const avecCorps = (corps, js = '') => base.replace('</body>', `${corps}${js ? `<script>${js}</script>` : ''}</body>`);
    const jouer = (nom, contenu) => {
      const page = path.join(dossier, nom + '.html');
      fs.writeFileSync(page, contenu, 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const sc = (j?.oracles || []).find(o => o.oracle === 'oracle-surcouche');
      return { lances: (j?.oracles || []).map(o => o.oracle), surcouche: sc?.verdict, verdict: j?.verdict, code: r.status };
    };
    const sansSurcouche = {
      'chaîne role="dialog" dans un script': avecScript('const sel = \'[role="dialog"]\'; document.querySelector(sel);'),
      'appel showModal( dans un script': avecScript('function ouvrir(d) { d.showModal(); }'),
      'chaîne <dialog> dans un script': avecScript('const html = \'<dialog open>x</dialog>\';'),
      'chaîne dialog::backdrop dans un script': avecScript('const regle = "dialog::backdrop { background: red }";'),
      'mot popover> dans un script': avecScript('const t = "un popover> ici";'),
      'balise <dialog> dans un commentaire HTML': avecCorps('<!-- <dialog>à venir</dialog> -->'),
    };
    for (const [nom, page] of Object.entries(sansSurcouche)) {
      const r = jouer('sans-' + Object.keys(sansSurcouche).indexOf(nom), page);
      ligne(!r.lances.includes('oracle-surcouche') && r.surcouche !== 'SKIP',
        `sens vert · ${nom}, aucun élément de sur-couche : oracle-surcouche non lancé, pas de SKIP (lancés : ${r.lances.join(' ')})`);
    }
    const avecSurcouche = {
      '<dialog> dans le DOM, script qui le cite': avecCorps('<dialog id="d">x</dialog>', 'document.getElementById("d").showModal();'),
      '[popover] dans le DOM': avecCorps('<div popover id="p">x</div>'),
      'role="dialog" dans le DOM': avecCorps('<div role="dialog" aria-label="x">x</div>'),
      'role="alertdialog" dans le DOM': avecCorps('<div role="alertdialog" aria-label="x">x</div>'),
      '<dialog> dans un gabarit de script': avecScript('const vue = () => `<dialog id="d"><p>x</p></dialog>`;'),
    };
    for (const [nom, page] of Object.entries(avecSurcouche)) {
      const r = jouer('avec-' + Object.keys(avecSurcouche).indexOf(nom), page);
      ligne(r.lances.includes('oracle-surcouche'), `sens rouge · ${nom} : oracle-surcouche lancé (lancés : ${r.lances.join(' ')})`);
    }
    // La mire de connexion du retour : page sans sur-couche, script qui cite le mot, aucun autre échec.
    // Base : une page dont tous les autres juges passent, pour que l'agrégat ne puisse tomber QUE sur ce SKIP.
    // TF-2384 : la base devient tokens-verte en thème clair seul. declencheurs-verte porte un thème sombre et sa bascule : un
    // thème sombre lance désormais oracle-surcouche pour SC4 (sans composant), et sans lui la bascule tombe en B-T4 — la page
    // ne serait plus « propre » pour les AUTRES juges. Ce que le cas protège est inchangé : aucun SKIP sur une page sans composant.
    const propre = fs.readFileSync(fx('tokens-verte.html'), 'utf8').replace(/\n\s*(?::root)?\[data-theme="dark"\]\s*\{[^}]*\}/g, '');
    const mire = jouer('mire', propre.replace('</body>', '<script>if (typeof HTMLDialogElement === "undefined") { document.body.dataset.dialog = "absent"; }\n'
      + 'const roleDialog = \'role="dialog"\'; window.fermer = d => d.showModal();</script></body>'));
    ligne(mire.verdict === 'PASS' && mire.code === 0 && !mire.lances.includes('oracle-surcouche'),
      `sens vert · mire de connexion (script qui cite dialog, aucun <dialog>) : agrégat PASS exit 0, sans SKIP (obtenu ${mire.verdict}, exit ${mire.code})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2102 — LES CAS PROPRES DE L'ORACLE DE TEXTES NE PROTÈGENT RIEN TANT QU'ILS NE SONT PAS JOUÉS. oracle-textes-application porte ses
// propres cas (`--self-test` : 52 dont les bornes de TF-1762, TF-1773, TF-1910 et TF-2102), que cette recette
// ne rejouait pas : un cas pouvait passer au rouge sans que rien ne le dise. Elle les rejoue maintenant.
{
  console.log(String.fromCharCode(10) + 'oracle-textes-application.mjs — ses cas propres (--self-test) sont rejoués par la recette');
  const r = spawnSync(process.execPath, [path.join(ici, 'oracle-textes-application.mjs'), '--self-test'], { encoding: 'utf8' });
  const m = /: (\d+) PASS, (\d+) FAIL/.exec(r.stdout || '');
  ligne(r.status === 0 && m && Number(m[2]) === 0 && Number(m[1]) >= 52,
    `cas propres de l'oracle : ${m ? m[1] + ' PASS, ' + m[2] + ' FAIL' : 'sortie illisible'} (exit ${r.status})`);
}

// RECETTE ROUGE DEPUIS oracles/ (constat du 29/10/2026, cause trouvée le 02/11/2026) — l'en-tête du
// dérivé se comparait au chemin vu du dossier courant et le socle de D4 s'y cherchait : 5 faux
// échecs, dont un D4 non jugé. Trois dossiers de lancement, un seul verdict ; et la correction
// n'ouvre pas la porte que TF-1035 a fermée : un en-tête figé sur un autre fichier reste refusé.
{
  console.log(String.fromCharCode(10) + 'oracle-dtcg.mjs — le verdict ne dépend pas du dossier de lancement');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'dtcg-dossier-'));
  try {
    const jouer = (source, derive, cwd) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-dtcg.mjs'), source, derive, '--json-only'], { encoding: 'utf8', cwd });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { verdict: j?.verdict, regles: (j?.findings || []).map(f => f.regle) };
    };
    const paire = f => [fx(f + '.tokens.json'), fx(f + '.css')];
    for (const [nom, cwd] of [['la racine de la forge', path.dirname(ici)], ['oracles/', ici], ['hors du dépôt', dossier]]) {
      ligne(jouer(...paire('dtcg-verte'), cwd).verdict === 'PASS', `depuis ${nom} · dérivé à jour : PASS`);
      ligne(jouer(...paire('dtcg-fraicheur-verte'), cwd).verdict === 'PASS', `depuis ${nom} · socle inchangé : PASS`);
      ligne(jouer(...paire('dtcg-fraicheur-rouge'), cwd).regles.includes('D4'), `depuis ${nom} · socle changé : D4 jugé et déclenché`);
    }
    const sous = path.join(dossier, 'corpus');
    fs.mkdirSync(sous);
    fs.copyFileSync(fx('dtcg-verte.tokens.json'), path.join(sous, 'x.tokens.json'));
    spawnSync(process.execPath, [path.join(ici, '..', 'scripts', 'generer-tokens-css.mjs'), 'corpus/x.tokens.json', '--sortie', 'corpus/x.css'], { encoding: 'utf8', cwd: dossier });
    const [source, derive] = [path.join(sous, 'x.tokens.json'), path.join(sous, 'x.css')];
    ligne(jouer(source, derive, ici).verdict === 'PASS', 'dérivé régénéré ailleurs, juste : PASS');
    fs.writeFileSync(derive, fs.readFileSync(derive, 'utf8').replaceAll('corpus/x.tokens.json', 'corpus/tokens-digit-ai.tokens.json'), 'utf8');
    const fige = jouer(source, derive, dossier);
    ligne(fige.verdict === 'FAIL' && fige.regles.includes('D3'), `sens rouge · en-tête figé sur un autre fichier : D3 (obtenu ${fige.verdict})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1774 (lot Produit-83 du 15/10) — LA CASCADE DÉCIDE, PAS L'ORDRE DU FICHIER. PC3 et PC2 lisaient
// la couleur d'un `a.btn` hors du pied de page dans la règle `.pied a` (ancêtre non vérifié, ordre
// source seul) : 1,22:1 à tort. Les pages sont écrites ici ; trois sens : ancêtre absent, règle moins
// spécifique placée après, et la vraie faute (`.pied a.btn` sur un bouton DANS le pied) qui échoue.
{
  console.log(String.fromCharCode(10) + 'oracle-perceptibilite PC2/PC3 (TF-1774) — ancêtres et spécificité appliqués');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'perceptibilite-cascade-'));
  try {
    const page = (css, corps) => '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>cascade</title><style>'
      + 'body { background: #ffffff; color: #111111; }\n'
      + 'a.btn { color: #ffffff; background: #1d4ed8; min-width: 44px; min-height: 44px; }\n'
      + 'a.btn:hover { background: #1e40af; }\n' + css + '</style></head><body>' + corps + '</body></html>';
    const bouton = '<a class="btn" href="#commande" data-exigence="E-001">Commander</a>';
    const cas = {
      ancetre: page('.pied { background: #1e293b; }\n.pied a { color: #26303f; min-height: 16px; }\n',
        `<main>${bouton}</main><footer class="pied"><a href="#mentions">Mentions</a></footer>`),
      specificite: page('a { color: #1e3a8a; }\n', `<main>${bouton}</main>`),
      faute: page('.pied a.btn { color: #26303f; }\n', `<footer class="pied">${bouton}</footer>`),
    };
    const jouer = nom => {
      const f = path.join(dossier, nom + '.html');
      fs.writeFileSync(f, cas[nom], 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-perceptibilite.mjs'), f, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, regles: (j?.findings || []).filter(x => x.sev === 'bloquant').map(x => x.regle) };
    };
    const a = jouer('ancetre');
    ligne(a.code === 0 && !a.regles.includes('PC3') && !a.regles.includes('PC2'),
      `sens vert · .pied a ne s'applique pas à un a.btn hors du pied : ni PC3 ni PC2 (exit ${a.code}, ${a.regles.join(' ') || 'aucun'})`);
    const s = jouer('specificite');
    ligne(s.code === 0 && !s.regles.includes('PC3'),
      `sens vert · « a » placé après « a.btn » perd à la spécificité : pas de PC3 (exit ${s.code}, ${s.regles.join(' ') || 'aucun'})`);
    const f = jouer('faute');
    ligne(f.code === 1 && f.regles.includes('PC3'),
      `sens rouge · .pied a.btn sur un bouton DANS le pied : PC3 bloquant (exit ${f.code}, ${f.regles.join(' ') || 'aucun'})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1771 (lot Produit-83 du 15/10) — DEUX RÈGLES DU SOCLE INCONCILIABLES. generer-tokens-css.mjs
// émettait `@media (prefers-color-scheme: dark)`, que check_html G1 refuse en bloquant au nom de
// R-30 (clair par défaut STRICT, amendement TF-0158 du 13/08) : tout tokens.css généré par la forge
// faisait échouer la page qui l'embarque. C'est le générateur qui cède, la règle est décidée. Deux
// sens : le dérivé ne pilote plus le thème par l'OS (et G1 ne le refuse plus, si le socle est là),
// et la bascule manuelle garde sa palette sombre.
{
  console.log(String.fromCharCode(10) + 'scripts/generer-tokens-css.mjs (TF-1771) — clair strict, sombre par la bascule seule');
  const { genererCss } = await import('../scripts/generer-tokens-css.mjs');
  const source = fx('dtcg-verte.tokens.json');
  const derive = genererCss(JSON.parse(fs.readFileSync(source, 'utf8')), source, fx('dtcg-verte.css'));
  const actif = derive.replace(/\/\*[\s\S]*?\*\//g, ' ');
  ligne(!/prefers-color-scheme/i.test(actif), 'sens vert · le dérivé ne contient aucun prefers-color-scheme actif (R-30, TF-0158)');
  ligne(/:root\[data-theme="dark"\]\s*\{[^}]*color-scheme:\s*dark/.test(actif), 'sens rouge gardé · la palette sombre vit sous :root[data-theme="dark"], color-scheme: dark compris');
  const checkHtml = path.join(os.homedir(), '.claude', 'skills', 'digit-ai-page-html', 'scripts', 'check_html.py');
  if (!PYTHON || !fs.existsSync(checkHtml)) {
    console.log('  SKIP  check_html.py G1 : socle digit-ai-page-html ou python absent');
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'tokens-g1-'));
    try {
      const page = path.join(dossier, 'page.html');
      fs.writeFileSync(page, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Jetons</title><style>\n'
        + derive + '\n</style></head><body><main><h1>Jetons</h1><p>Texte.</p></main></body></html>', 'utf8');
      const r = spawnSync(PYTHON, [checkHtml, page, '--output', 'json', '--regles', 'charte'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      const auto = /G1 auto-sombre/.test(r.stdout || '');
      ligne(!auto, `sens vert · check_html G1 ne refuse plus la page qui embarque le dérivé (auto-sombre ${auto ? 'refusé' : 'absent'})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-1776 (lot Produit-83 du 15/10) — UNE MAQUETTE D'APPLICATION JUGÉE COMME UNE PAGE. check_html
// refusait en bloquant (L25, h1 unique) une maquette multi-écrans écrite au contrat de cette forge,
// qui ne disait pas l'issue que le socle prévoit (barre d'onglets role="tablist", TF-1626). C16 de
// check_maquette l'annonce en avertissement, avant le socle. Deux sens, sur la même page hôte.
{
  console.log(String.fromCharCode(10) + 'check_maquette.py C16 (TF-1776) — structure multi-écrans au socle');
  if (!PYTHON) {
    console.log('  SKIP  interpréteur python introuvable dans le PATH (python / python3)');
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'maquette-c16-'));
    try {
      const hote = fs.readFileSync(fx('maquette-vendor-verte.html'), 'utf8');
      const ecrans = ['tableau', 'dossiers', 'factures', 'clients'];
      const sections = h => ecrans.map(e => `<section id="ecran-${e}" role="tabpanel"><${h}>Écran ${e}</${h}></section>`).join('');
      const menu = ecrans.map(e => `<a href="#ecran-${e}" data-action="ouvrir">${e}</a>`).join('');
      const onglets = ecrans.map(e => `<a role="tab" href="#ecran-${e}" aria-controls="ecran-${e}" aria-label="Ouvrir l'écran ${e}">${e}</a>`).join('');
      const pages = {
        rouge: hote.replace('</body>', `<nav aria-label="Menu">${menu}</nav>${sections('h1')}</body>`),
        verte: hote.replace('</body>', `<nav role="tablist" aria-label="Écrans">${onglets}</nav>${sections('h2')}</body>`),
      };
      const c16 = nom => {
        const f = path.join(dossier, nom + '.html');
        fs.writeFileSync(f, pages[nom], 'utf8');
        const r = spawnSync(PYTHON, [skill('check_maquette.py'), f, '--json-only'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return (j?.findings || []).filter(x => x.critere === 'C16');
      };
      const r = c16('rouge');
      ligne(r.length === 2 && r.every(x => x.gravite === 'avertissement'),
        `sens rouge · menu de liens et un h1 par écran : C16 ×2 en avertissement (obtenu ×${r.length})`);
      const v = c16('verte');
      ligne(v.length === 0, `sens vert · barre d'onglets role="tablist" et h2 par écran : C16 muet (obtenu ×${v.length})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-1775 (lot Produit-83 du 15/10) — LE THÈME SOMBRE DEMANDÉ ÉTAIT NEUTRALISÉ PAR LA PAGE. La copie
// « sombre » des passes de rendu posait data-theme="dark" sur <html> ; le script d'initialisation
// d'une page au pattern S-G1 (R-30 : clair par défaut, choix lu en localStorage) le réécrivait en
// "light" au chargement, et la passe dite sombre mesurait le clair. Oracle : render_page.py lui-même,
// qui publie « THEME DEMANDE NON RENDU » quand la page a réécrit le thème (TF-1718). Deux sens.
{
  console.log(String.fromCharCode(10) + 'lib/rendu.mjs injecterThemeSombre (TF-1775) — le sombre tient face au script de la page');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const { injecterThemeSombre } = await import('./lib/rendu.mjs');
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-force-'));
    try {
      const page = '<!doctype html><html lang="fr" data-theme="light"><head><meta charset="utf-8"><title>Thème</title>'
        + '<script>document.documentElement.setAttribute("data-theme", localStorage.getItem("theme-x") || "light");</script>'
        + '<style>:root{--fond:#ffffff;--texte:#111111}:root[data-theme="dark"]{--fond:#0b1220;--texte:#eef2f8}'
        + 'body{background:var(--fond);color:var(--texte)}</style></head><body><main><h1>Thème</h1><p>Texte.</p></main></body></html>';
      const jouer = (nom, html) => {
        const f = path.join(dossier, nom + '.html');
        fs.writeFileSync(f, html, 'utf8');
        const r = spawnSync(OUTILLAGE_RENDU.python, [OUTILLAGE_RENDU.renderPage, f, '--widths', '600', '--output', 'json', '--theme', 'sombre', '--out', dossier],
          { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return (j?.non_juge || []).some(l => /THEME TENU CONTRE LA PAGE/.test(l));
      };
      // TF-1862 (rouge depuis le 18/10/2026). Depuis le socle 1.31.0 (forge-agents 4e77ee8, TF-1775),
      // render_page contre lui-même la réécriture : sous --theme sombre il remet data-theme à chaque fois et publie
      // « THEME TENU CONTRE LA PAGE » au lieu de « THEME DEMANDE NON RENDU » (réservé au thème qu'il n'a pas pu tenir).
      // Le message ne distingue plus la copie de la forge de la page brute (les deux le portent, mesuré le 19/10) :
      // la garde de injecterThemeSombre se prouve donc sur le fait, le data-theme que la page porte une fois ses
      // scripts joués, sans --theme (qui tiendrait le thème à sa place).
      const themeFinal = (nom, html) => {
        const f = path.join(dossier, nom + '.html');
        fs.writeFileSync(f, html, 'utf8');
        const code = 'import sys,pathlib\nfrom playwright.sync_api import sync_playwright\n'
          + 'with sync_playwright() as p:\n b=p.chromium.launch()\n pg=b.new_context(color_scheme="dark").new_page()\n'
          + ' pg.goto(pathlib.Path(sys.argv[1]).resolve().as_uri())\n pg.wait_for_timeout(300)\n'
          + ' print(pg.evaluate("() => document.documentElement.getAttribute(\'data-theme\')"))\n b.close()\n';
        const r = spawnSync(OUTILLAGE_RENDU.python, ['-c', code, f], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        return (r.stdout || '').trim();
      };
      ligne(jouer('brute', page), 'sens rouge · page brute : son script réécrit le thème, render_page le signale et le tient (témoin de la mesure)');
      const brut = themeFinal('brut-final', page);
      ligne(brut === 'light', `sens rouge · page brute : sans garde, le thème final est le clair que son script pose (obtenu « ${brut} »)`);
      const garde = themeFinal('copie-finale', injecterThemeSombre(page));
      ligne(garde === 'dark', `sens vert · copie sombre de la forge : le thème sombre tient après le script de la page (obtenu « ${garde} »)`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2199 (lot Produit-86 du 05/11/2026) — LA VISITE GUIDÉE N'EST PAS JUGÉE PAR LE RENDU STATIQUE. Une application qui ouvre sa
// visite au premier affichage montre sa bulle dans la copie rendue : elle recouvre la page et fabrique des écarts (V1…) que le
// produit n'a pas. `lancerRendu` masque `[data-visite-etape]` dans ses copies (neutraliserVisite), et le dit au non_juge.
// La page est l'écran vert de TF-0278 plus une bulle fixe de 360 px, qui déborde d'un viewport de 390 px.
{
  console.log(String.fromCharCode(10) + 'lib/rendu.mjs neutraliserVisite (TF-2199) — la bulle de la visite guidée ne fabrique pas d\'écarts au rendu statique');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'visite-statique-'));
    try {
      const base = fs.readFileSync(fx('rendu-l2-verte.html'), 'utf8');
      const bulle = marqueur => '<div ' + marqueur + ' role="dialog" aria-label="Visite guidée" style="position:fixed;top:40px;left:40px;width:360px;padding:16px;'
        + 'background:#fff;color:#000;border:1px solid #000;z-index:99"><p>Étape 1 sur 5 : voici le tableau des demandes. Cliquez sur Suivant pour continuer la visite guidée.</p>'
        + '<button type="button">Suivant</button></div>';
      const poser = (nom, html) => { const f = path.join(dossier, nom + '.html'); fs.writeFileSync(f, html, 'utf8'); return f; };
      const rendu = f => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), f, '--rendu', '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const rp = (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
        return { rp, tous: rp.length === 2 && rp.every(o => o.verdict === 'PASS'), dit: rp.length > 0 && rp.every(o => (o.non_juge || []).some(n => /visite guidée masquée/.test(n))) };
      };
      const avecMarqueur = poser('bulle-marquee', base.replace('</body>', bulle('data-visite-etape') + '</body>'));
      const sansMarqueur = poser('bulle-nue', base.replace('</body>', bulle('data-sans-convention') + '</body>'));
      // Témoin : la page brute, rendue sans la neutralisation, est refusée (la bulle déborde à 390 px).
      const brut = spawnSync(OUTILLAGE_RENDU.python, [OUTILLAGE_RENDU.renderPage, avecMarqueur, '--widths', '390', '--output', 'json', '--out', dossier], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      let jb = null; try { jb = JSON.parse(brut.stdout.trim()); } catch { /* illisible */ }
      ligne(jb?.verdict === 'FAIL', `sens rouge · page brute avec sa bulle rendue par render_page.py sans neutralisation : FAIL (témoin ; obtenu ${jb?.verdict})`);
      const marquee = rendu(avecMarqueur);
      ligne(marquee.tous, `sens vert · --rendu : la bulle [data-visite-etape] est masquée dans les copies claire et sombre, render_page(clair) et (sombre) PASS (obtenu ${marquee.rp.map(o => o.verdict).join('/')})`);
      ligne(marquee.dit, 'sens vert · --rendu : le masquage est DIT au non_juge de chaque passe de rendu');
      const nue = rendu(sansMarqueur);
      ligne(!nue.tous, `sens rouge · une bulle qui ne porte pas [data-visite-etape] n'est pas masquée : la convention fait la règle (obtenu ${nue.rp.map(o => o.verdict).join('/')})`);
      const sans = rendu(fx('rendu-l2-verte.html'));
      ligne(sans.tous && !sans.dit, 'sens vert · une page sans visite guidée : rendu inchangé et aucune ligne de masquage au non_juge');
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2678 (retour du 15/11/2026) — UNE PAGE À VISIBILITÉ PILOTÉE PAR DES DONNÉES SE RENDS DANS SES DEUX ÉTATS EXTRÊMES. Les rendus et la critique d'une page de
// clips avaient été joués clips forcés visibles ; l'état servi, chaque clip masqué jusqu'à sa date, n'a jamais été rendu. `--rendu --etats-visibilite`
// rend deux jeux (aucun élément piloté visible, puis tous), chacun en clair et en sombre. La fixture rouge porte un bandeau de 2 400 px dans le bloc
// piloté : il déborde (V1) quand le bloc est visible, jamais dans l'état servi. Sens vert : sans écart dans les deux états, une page sans marqueur
// n'est rendue qu'une fois et le dit. Sens rouge : l'état « tous » refuse, l'état « aucun » passe, et l'état servi seul ne voit rien (le témoin).
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --rendu --etats-visibilite (TF-2678) — deux jeux de rendus pour une page à visibilité pilotée');
  const { forcerVisibilite } = await import('./lib/rendu.mjs');
  const page = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>t</title></head><body><section data-visibilite-pilotee hidden>x</section></body></html>';
  const aucun = forcerVisibilite(page, 'aucun'), tous = forcerVisibilite(page, 'tous');
  ligne(/<style data-forge-visibilite="aucun">\[data-visibilite-pilotee\]\{display:none !important\}<\/style>/.test(aucun) && !/<script data-forge-visibilite/.test(aucun)
    && /<script data-forge-visibilite="tous">/.test(tous) && /removeAttribute\("hidden"\)/.test(tous) && tous.includes('<section data-visibilite-pilotee hidden>'),
    'forcerVisibilite · « aucun » pose un style qui masque, « tous » un script qui retire hidden ; la page d\'origine n\'est pas modifiée');
  let refus = null; try { forcerVisibilite(page, 'moitie'); } catch (e) { refus = e.message; }
  ligne(/état de visibilité inconnu/.test(refus || ''), `forcerVisibilite · un état autre que aucun | tous est refusé, jamais deviné (obtenu « ${refus} »)`);
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('run-oracles-design --etats-visibilite (rendu)');
  } else {
    const rendu = (f, ...plus) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), f, '--rendu', ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const rp = (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
      const etat = e => rp.filter(o => o.oracle.includes(`visibilité ${e}`));
      const dit = re => rp.length > 0 && rp.every(o => (o.non_juge || []).some(n => re.test(n)));
      return { code: r.status, verdict: j?.verdict, rp, aucun: etat('aucun'), tous: etat('tous'), dit };
    };
    const pasV1 = o => !o.findings.some(x => x.regle === 'V1');
    const vert = rendu(fx('visibilite-pilotee-verte.html'), '--etats-visibilite');
    ligne(vert.rp.length === 4 && vert.aucun.length === 2 && vert.tous.length === 2 && vert.rp.every(o => o.verdict === 'PASS') && vert.code === 0 && vert.dit(/deux jeux de rendus/),
      `sens vert · bloc piloté propre : deux jeux de rendus (aucun, tous) × clair et sombre, 4 passes PASS, exit 0, le non_juge le dit (obtenu ${vert.rp.length} passes, ${vert.rp.map(o => o.verdict).join('/')}, exit ${vert.code})`);
    const rouge = rendu(fx('visibilite-pilotee-rouge.html'), '--etats-visibilite');
    ligne(rouge.rp.length === 4 && rouge.aucun.length === 2 && rouge.tous.length === 2 && rouge.code === 1 && rouge.verdict === 'FAIL'
      && rouge.aucun.every(o => o.verdict === 'PASS' && pasV1(o)) && rouge.tous.every(o => o.verdict === 'FAIL' && o.findings.some(x => x.regle === 'V1')),
      `sens rouge · bandeau de 2 400 px dans le bloc piloté : l'état « tous » refuse en V1 (clair et sombre), l'état « aucun » passe, verdict FAIL exit 1 (obtenu aucun ${rouge.aucun.map(o => o.verdict).join('/')}, tous ${rouge.tous.map(o => o.verdict).join('/')}, exit ${rouge.code})`);
    const servi = rendu(fx('visibilite-pilotee-rouge.html'));
    ligne(servi.rp.length === 2 && servi.rp.every(o => o.verdict === 'PASS') && servi.code === 0 && servi.dit(/seul l'état SERVI a été rendu/) && servi.rp.every(o => !/visibilité (aucun|tous)/.test(o.oracle)),
      `témoin · la même page sans l'option : état servi seul, 2 passes PASS, le défaut n'y est pas vu et le non_juge dit que seul l'état servi a été rendu (obtenu ${servi.rp.length} passes, ${servi.rp.map(o => o.verdict).join('/')})`);
    const sans = rendu(fx('rendu-l2-verte.html'), '--etats-visibilite');
    ligne(sans.rp.length === 2 && sans.rp.every(o => o.verdict === 'PASS') && sans.dit(/aucun élément \[data-visibilite-pilotee\].*SANS OBJET/),
      `sens vert · une page sans marqueur : une seule passe (clair, sombre), dite SANS OBJET au non_juge, jamais deux jeux inventés (obtenu ${sans.rp.length} passes)`);
  }
}

// TF-2918 (retour de Produit-82 du 27/11/2026) — `--rendu` JUGE AUSSI LES ÉTATS OUVERTS. Le point d'entrée ne passait pas `--etats-ouverts` à render_page.py : les
// états d'un inspecteur ou d'un panneau ouvert ne se jugeaient qu'en appelant render_page à part (168 états mesurés ainsi par l'agent du produit). Une page
// qui porte des éléments repliés, au sens de render_page (details, lignes de détail data-detail, déclencheur .tf-btn/.dd-btn, champ de recherche), est rendue
// aussi ouverte, en clair et en sombre, à côté de l'état fermé qui reste rendu comme avant. La fixture rouge cache un bloc de 1 600 px derrière un details
// (display: none tant qu'il est fermé) : l'état fermé passe, l'état ouvert déborde (V1). Sans élément replié, ni passe ni durée en plus.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --rendu et les états ouverts (TF-2918) — une page à éléments repliés est aussi rendue ouverte');
  const { elementsRepliables } = await import('./lib/etats-ouverts.mjs');
  const lire = (f) => fs.readFileSync(fx(f), 'utf8');
  const e1 = elementsRepliables('<details><summary>a</summary></details><details></details>');
  const e2 = elementsRepliables('<table><tr data-detail id="d1"></tr></table><button class="x tf-btn" aria-expanded="false"></button><input type="search"><!-- <details> -->');
  const e3 = elementsRepliables('<dialog></dialog><button aria-expanded="false" aria-controls="menu">m</button><div class="tf-btn-fake"></div>');
  ligne(e1.total === 2 && e1.details === 2 && e2.total === 3 && e2.lignes === 1 && e2.declencheurs === 1 && e2.recherche === 1 && e2.details === 0,
    `détection · la même que render_page --etats-ouverts : details, lignes de détail, déclencheur .tf-btn, recherche ; un commentaire ne compte pas (obtenu ${e1.total}, ${e2.total} : ${e2.dit})`);
  ligne(e3.total === 0 && e3.non_ouverts === 2,
    `détection · un dialog et un aria-expanded="false" que render_page n'ouvre pas ne déclenchent PAS l'option (total ${e3.total}) mais se comptent à part (${e3.non_ouverts}), pour que le rapport le dise ; « tf-btn-fake » n'est pas le déclencheur « tf-btn »`);
  ligne(elementsRepliables(lire('rendu-l2-verte.html')).total === 0 && elementsRepliables(lire('visibilite-pilotee-verte.html')).total === 0 && elementsRepliables(lire('etats-ouverts-verte.html')).total === 1,
    'détection · les pages sans élément replié n\'en détectent aucun (aucune passe en plus) ; la fixture à details en détecte un');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('run-oracles-design --rendu états ouverts (rendu)');
  } else {
    const rendu = (f, ...plus) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), f, '--rendu', ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const rp = (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
      return { code: r.status, verdict: j?.verdict, rp, ouverts: rp.filter(o => /états ouverts/.test(o.oracle)), fermes: rp.filter(o => !/états ouverts/.test(o.oracle)),
        autresEnEchec: (j?.oracles || []).filter(o => o.verdict === 'FAIL' && !/^render_page/.test(o.oracle)),
        dit: re => rp.length > 0 && rp.every(o => (o.non_juge || []).some(n => re.test(n))) };
    };
    const vert = rendu(fx('etats-ouverts-verte.html'));
    ligne(vert.rp.length === 4 && vert.ouverts.length === 2 && vert.fermes.length === 2 && vert.rp.every(o => o.verdict === 'PASS') && vert.code === 0 && vert.dit(/états ouverts joués .*1 details/),
      `sens vert · panneau propre une fois ouvert : l'état fermé et l'état ouvert, en clair et en sombre, 4 passes PASS, exit 0, le non_juge dit les états ouverts joués (obtenu ${vert.rp.length} passes, ${vert.rp.map(o => o.verdict).join('/')}, exit ${vert.code})`);
    const rouge = rendu(fx('etats-ouverts-rouge.html'));
    ligne(rouge.rp.length === 4 && rouge.fermes.every(o => o.verdict === 'PASS' && !o.findings.some(x => x.regle === 'V1'))
      && rouge.ouverts.length === 2 && rouge.ouverts.every(o => o.verdict === 'FAIL' && o.findings.some(x => x.regle === 'V1')) && rouge.verdict === 'FAIL' && rouge.code === 1 && rouge.autresEnEchec.length === 0,
      `sens rouge · bloc de 1 600 px derrière un details : l'état fermé passe, l'état ouvert refuse en V1 (clair et sombre), verdict FAIL exit 1 par le seul rendu (obtenu fermés ${rouge.fermes.map(o => o.verdict).join('/')}, ouverts ${rouge.ouverts.map(o => o.verdict).join('/')}, exit ${rouge.code})`);
  }
}

// TF-2219, TF-2199 — le verrou dédié d'oracle-exploitabilite (X2 volume minimal, X9 lexique) est rejoué par la recette d'ensemble.
// Il a son propre fichier (comme self-test-baseline et self-test-decouverte) ; sans outillage de rendu il sort 0 avec un SKIP motivé.
{
  console.log(String.fromCharCode(10) + 'self-test-exploitabilite.mjs (TF-2219, TF-2199) — X2 et X9 de oracle-exploitabilite, deux sens');
  const r = spawnSync(process.execPath, [path.join(ici, 'self-test-exploitabilite.mjs')], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const dernier = (r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  ligne(r.status === 0, `verrou dédié · exit 0 (obtenu ${r.status}) — ${dernier.slice(0, 120)}`);
}

// TF-2287 — le verrou dédié des plages de règles citées à la sortie des oracles est rejoué par la recette d'ensemble.
// Il a son propre fichier (comme self-test-exploitabilite) ; il ne demande aucun outillage de rendu.
{
  console.log(String.fromCharCode(10) + 'self-test-regles-jouees.mjs (TF-2287) — la plage citée par un oracle dérive de sa liste jouée, deux sens');
  const r = spawnSync(process.execPath, [path.join(ici, 'self-test-regles-jouees.mjs')], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const dernier = (r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  ligne(r.status === 0, `verrou dédié · exit 0 (obtenu ${r.status}) — ${dernier.slice(0, 120)}`);
}

// TF-3000 — le verrou dédié des contrôles d'écran incrémentaux (verdict repris) est rejoué par la recette d'ensemble. Il a son propre fichier,
// son propre dossier de cache et ses propres pages ; il ne demande aucun outillage de rendu. Il rend la main à environ 4 minutes.
{
  console.log(String.fromCharCode(10) + 'self-test-verdict-repris.mjs (TF-3000) — un PASS dont l\'empreinte n\'a pas bougé est repris, un FAIL jamais, deux sens');
  const r = spawnSync(process.execPath, [path.join(ici, 'self-test-verdict-repris.mjs')], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 900000, env: { ...process.env, FORGE_DESIGN_CACHE: '' } });
  const dernier = (r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  ligne(r.status === 0, `verrou dédié · exit 0 (obtenu ${r.status}) — ${dernier.slice(0, 120)}`);
}

// TF-1797 (lot Produit-83 du 15/10) — UNE INSTANCE SERVIE SE JUGE AUSSI. oracle-taste ne lisait qu'un
// fichier : sur une URL, « fichier introuvable », SKIP. Il lit désormais une URL LOCALE telle que le
// serveur la sert, et refuse une origine distante en nommant le geste. Trois sens sur les fixtures.
{
  console.log(String.fromCharCode(10) + 'oracle-taste.mjs (TF-1797) — une URL locale servie est lue');
  const { spawn } = await import('node:child_process');
  const port = 19000 + Math.floor(Math.random() * 900);
  const code = 'const h=require("http"),f=require("fs"),p=require("path");'
    + 'h.createServer((q,r)=>{const c=p.join(process.argv[1],p.basename(decodeURIComponent(q.url)));'
    + 'f.readFile(c,(e,d)=>{if(e){r.writeHead(404);r.end();return;}r.writeHead(200,{"content-type":"text/html; charset=utf-8"});r.end(d);});})'
    + '.listen(Number(process.argv[2]),"127.0.0.1");';
  const serveur = spawn(process.execPath, ['-e', code, path.join(ici, 'fixtures'), String(port)], { stdio: 'ignore' });
  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i++) {
      const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/taste-verte.html`]);
      pret = s.status === 0;
    }
    const jouer = cible => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-taste.mjs'), cible, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, verdict: j?.verdict, findings: j?.findings || [] };
    };
    if (!pret) {
      ligne(false, 'serveur local de recette indisponible');
    } else {
      const v = jouer(`http://127.0.0.1:${port}/taste-verte.html`);
      ligne(v.code === 0 && v.verdict === 'PASS', `sens vert · URL locale de la fixture verte : PASS (obtenu ${v.verdict}, exit ${v.code})`);
      const r = jouer(`http://127.0.0.1:${port}/taste-rouge.html`);
      ligne(r.code === 1 && r.verdict === 'FAIL', `sens rouge · URL locale de la fixture rouge : FAIL (obtenu ${r.verdict}, exit ${r.code})`);
    }
    const d = jouer('https://exemple.invalid/page.html');
    ligne(d.code === 2 && d.findings.some(f => /non locale/.test(f.msg || '')), `origine distante · SKIP qui nomme le geste (exit ${d.code})`);
  } finally {
    serveur.kill();
  }
}

// Seconde vague du 15/10 (suite de TF-1771) — check_maquette C1 acceptait un thème sombre porté par
// le seul @media (prefers-color-scheme: dark), que R-30 retire et que check_html G1 refuse. Le sombre
// se déclare sous :root[data-theme="dark"] ; l'auto-sombre est en plus signalé. Deux sens.
{
  console.log(String.fromCharCode(10) + 'check_maquette.py C1 — le sombre se déclare par data-theme, jamais par l\'OS (R-30)');
  if (!PYTHON) {
    console.log('  SKIP  interpréteur python introuvable dans le PATH (python / python3)');
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'maquette-c1-'));
    try {
      const hote = fs.readFileSync(fx('maquette-vendor-verte.html'), 'utf8');
      const bloc = '[data-theme="dark"] { --fond: #101010; --texte: #f2f2f2; }';
      const c1 = html => {
        const f = path.join(dossier, 'p.html');
        fs.writeFileSync(f, html, 'utf8');
        const r = spawnSync(PYTHON, [skill('check_maquette.py'), f, '--json-only'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return (j?.findings || []).filter(x => x.critere === 'C1' && x.ou === 'themes');
      };
      ligne(hote.includes(bloc) && c1(hote).length === 0, 'sens vert · palette sombre sous [data-theme="dark"] : C1 thèmes muet');
      const r = c1(hote.replace(bloc, '@media (prefers-color-scheme: dark) { :root { --fond: #101010; --texte: #f2f2f2; } }'));
      ligne(r.some(x => x.gravite === 'bloquant') && r.some(x => /prefers-color-scheme/.test(x.constat)),
        `sens rouge · sombre porté par prefers-color-scheme seul : C1 bloquant et auto-sombre signalé (obtenu ${r.map(x => x.gravite).join(' ') || 'rien'})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// Troisième vague du 15/10 (suite de TF-1771) — oracle-tokens, oracle-bascule et oracle-surcouche
// lisaient un bloc @media (prefers-color-scheme: dark) comme le thème sombre, contre R-30 (clair par
// défaut strict) que check_html G1 joue. Le sombre se déclare sous [data-theme="dark"] ; la forme
// auto-sombre ne compte plus comme thème et se signale en AVERTISSEMENT. Pages écrites ici, deux sens.
{
  console.log(String.fromCharCode(10) + 'oracle-tokens / oracle-bascule / oracle-surcouche — le sombre par data-theme seul (R-30)');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-sombre-'));
  try {
    const SOMBRE = ':root[data-theme="dark"] { color-scheme: dark; --bg: #0b1220; --ink: #eef2f8; }';
    const AUTO = '@media (prefers-color-scheme: dark) { :root { color-scheme: dark; --bg: #0b1220; --ink: #eef2f8; } }';
    const page = (bloc, { dialogue = false, init = "s || 'light'" } = {}) => '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Thème</title>'
      + `<script>(function(){var s=localStorage.getItem('digitai-theme');document.documentElement.setAttribute('data-theme', ${init});})();</script>`
      + '<style>:root { color-scheme: light; --bg: #ffffff; --ink: #111111; }\n' + bloc + '\nbody { background: var(--bg); color: var(--ink); }</style></head><body>'
      + '<header><button class="theme-toggle" id="bascule" type="button" aria-label="Basculer le thème">Thème</button></header>'
      + (dialogue ? '<dialog id="d"><p>Dialogue</p></dialog>' : '') + '<main><h1>Thème</h1><p>Texte.</p></main>'
      + '<script>document.getElementById("bascule").addEventListener("click", function () { var d = document.documentElement;'
      + ' var n = d.getAttribute("data-theme") === "dark" ? "light" : "dark"; d.setAttribute("data-theme", n); localStorage.setItem("digitai-theme", n); });</script></body></html>';
    const jouer = (oracle, nom, html) => {
      const f = path.join(dossier, nom + '.html');
      fs.writeFileSync(f, html, 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, oracle), f, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const fs_ = j?.findings || [];
      return { code: r.status, auto: fs_.filter(x => x.sev === 'avertissement' && /prefers-color-scheme/.test(x.msg || '')), durs: fs_.filter(x => x.sev === 'bloquant' || x.sev === 'majeur') };
    };
    const tv = jouer('oracle-tokens.mjs', 'tokens-vert', page(SOMBRE));
    const tr = jouer('oracle-tokens.mjs', 'tokens-rouge', page(AUTO));
    ligne(tv.auto.length === 0 && tr.auto.some(x => x.regle === 'T4'),
      `oracle-tokens · data-theme muet, auto-sombre signalé en T4 avertissement (vert ×${tv.auto.length}, rouge ×${tr.auto.length})`);
    const bv = jouer('oracle-bascule.mjs', 'bascule-vert', page(SOMBRE));
    const br = jouer('oracle-bascule.mjs', 'bascule-rouge', page(AUTO));
    const bj = jouer('oracle-bascule.mjs', 'bascule-js', page(SOMBRE, { init: "s || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')" }));
    ligne(bv.code === 0 && bv.auto.length === 0, `oracle-bascule · sens vert : palette sous data-theme, PASS sans avertissement (exit ${bv.code})`);
    ligne(br.durs.some(x => x.regle === 'B-T4') && br.auto.length > 0,
      `oracle-bascule · sens rouge : palette sous @media seul, B-T4 dur et auto-sombre signalé (exit ${br.code})`);
    ligne(bj.code === 0 && bj.auto.length > 0, `oracle-bascule · init par matchMedia : avertissement auto-sombre, sans bloquer (exit ${bj.code})`);
    const sv = jouer('oracle-surcouche.mjs', 'surcouche-vert', page(SOMBRE, { dialogue: true }));
    const sr = jouer('oracle-surcouche.mjs', 'surcouche-rouge', page(AUTO, { dialogue: true }));
    ligne(sv.auto.length === 0 && !sv.durs.some(x => x.regle === 'SC4') && sr.auto.some(x => x.regle === 'SC4'),
      `oracle-surcouche · SC4 : data-theme muet, auto-sombre signalé (vert ×${sv.auto.length}, rouge ×${sr.auto.length})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2955 (décision R-58 du 01/12/2026) — T4 au détail : un bloc `:root[data-theme="light"]:not([data-theme=dark])` est le thème CLAIR.
// Verte : parité complète, aucun écart T4 ; rouge : le seul écart T4 est le jeton clair absent du sombre, jamais « défini en sombre seulement ».
{
  console.log(String.fromCharCode(10) + 'oracle-tokens T4 (TF-2955) — la négation du thème sombre est un bloc clair');
  const jouerT4 = nom => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-tokens.mjs'), fx(nom), '--json-only'], { encoding: 'utf8' });
    const j = JSON.parse(r.stdout.trim());
    return { code: r.status, j, t4: j.findings.filter(x => x.regle === 'T4' && x.sev !== 'info') };
  };
  const nv = jouerT4('tokens-t4-negation-verte.html');
  ligne(nv.code === 0 && nv.j.verdict === 'PASS' && nv.t4.length === 0,
    `T4 sens vert · le clair écrit en négation du sombre, parité complète : aucun écart T4, PASS exit 0 (obtenu ${nv.j.verdict}, exit ${nv.code}, T4 ×${nv.t4.length})`);
  const nr = jouerT4('tokens-t4-negation-rouge.html');
  ligne(nr.code === 1 && nr.t4.length === 1 && nr.t4[0].sev === 'bloquant' && /« --signal » défini en clair mais absent du thème sombre/.test(nr.t4[0].msg),
    `T4 sens rouge · un jeton du bloc en négation absent du sombre : un seul T4 bloquant, sur --signal (obtenu ${nr.t4.map(x => x.sev + ' ' + x.msg.slice(0, 60)).join(' | ') || '—'})`);
  ligne(!nr.t4.some(x => /défini en sombre seulement/.test(x.msg)),
    'T4 · aucun jeton du bloc en négation n\'est plus déclaré « défini en sombre seulement »');
}

// TF-1906 — variantes d'écriture d'une déclaration multiple (en plus de la paire de fixtures) : racine
// et bouton déclarés en 2e et 3e position sur plusieurs lignes, virgules et apostrophes dans une chaîne
// et un commentaire, instructions sans point-virgule. Pages écrites ici ; un alias vers un autre
// élément reste refusé en B-T2.
{
  console.log(String.fromCharCode(10) + 'oracle-bascule (TF-1906) — déclarations multiples, variantes d\'écriture');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'bascule-multiple-'));
  try {
    const page = js => '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Thème</title><style>'
      + ':root { color-scheme: light; --bg: #ffffff; --ink: #111111; }\n:root[data-theme="dark"] { color-scheme: dark; --bg: #0b1220; --ink: #eef2f8; }\n'
      + 'body { background: var(--bg); color: var(--ink); }</style></head><body><header><button class="theme-toggle" id="theme" type="button">Thème</button></header>'
      + '<aside id="autre">Autre</aside><main><h1>Thème</h1></main><script>' + js + '</script></body></html>';
    const jouer = (nom, js) => {
      const f = path.join(dossier, nom + '.html');
      fs.writeFileSync(f, page(js), 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-bascule.mjs'), f, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, durs: (j?.findings || []).filter(x => x.sev === 'bloquant' || x.sev === 'majeur') };
    };
    const ECOUTE = "bouton.addEventListener('click', function () { racine.setAttribute('data-theme', 'dark'); localStorage.setItem(CLE, 'dark'); }); localStorage.getItem(CLE);";
    const multiLignes = jouer('multi-lignes',
      "var n = f(1, 2),\n  racine = document.documentElement,\n  bouton = document.getElementById('theme'),\n  CLE = 'produit.theme';\n" + ECOUTE);
    const sansPointVirgule = jouer('sans-point-virgule',
      "// l'écouteur, ici\nlet etat = { a: 1, b: [1, 2] }, texte = \"x,y\", bouton = document.querySelector('#theme')\nconst racine = document.documentElement\nconst CLE = 'theme'\n" + ECOUTE);
    const autreElement = jouer('autre-element',
      "var racine = document.documentElement, bouton = document.getElementById('autre'), CLE = 'produit.theme';\n" + ECOUTE);
    ligne(multiLignes.code === 0 && multiLignes.durs.length === 0, `var multiple sur plusieurs lignes, racine et bouton en 2e/3e position : PASS (exit ${multiLignes.code}, ${multiLignes.durs.length} écart dur)`);
    ligne(sansPointVirgule.code === 0 && sansPointVirgule.durs.length === 0, `déclarations sans point-virgule, virgules et apostrophes en chaîne et commentaire : PASS (exit ${sansPointVirgule.code}, ${sansPointVirgule.durs.length} écart dur)`);
    ligne(autreElement.code === 1 && autreElement.durs.some(x => x.regle === 'B-T2'), `alias d'un var multiple vers un autre élément : B-T2 dur (exit ${autreElement.code})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1916 — X6 hors des deux fixtures : le vert doit avoir été JOUÉ (un vert sans clic n'est pas un vert),
// le repli par ancre (rechargement qui retombe sur le groupe d'onglets) est un avertissement qui ne rougit
// pas, et un écran sans groupe d'onglets sous le premier écran dit que X6 n'a pas été joué.
{
  console.log(String.fromCharCode(10) + 'oracle-exploitabilite X6 (TF-1916) — onglets sous le premier écran, repli par ancre et contrôle joué');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'onglets-x6-'));
    try {
      const jouer = f => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), f, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return { code: r.status, json: j, x6: (j?.findings || []).filter(x => x.regle === 'X6') };
      };
      const verte = jouer(fx('onglets-milieu-verte.html'));
      ligne(verte.code === 0 && verte.json?.onglets_joues === 1 && verte.x6.length === 0,
        `sens vert · échange sur place : le clic a été joué (onglets_joues ${verte.json?.onglets_joues}) et X6 se tait, PASS exit 0 (obtenu ${verte.json?.verdict}, exit ${verte.code})`);
      const rouge = jouer(fx('onglets-milieu-rouge.html'));
      ligne(rouge.code === 1 && rouge.x6.length === 1 && rouge.x6[0].sev === 'majeur' && /page rechargée/.test(rouge.x6[0].msg),
        `sens rouge · simples liens vers une page sœur : X6 majeur, page rechargée, FAIL exit 1 (obtenu ${rouge.json?.verdict}, exit ${rouge.code}, ×${rouge.x6.length})`);
      // Repli par ancre : la page sœur recharge, mais retombe sur le groupe (id="onglets") : position conservée.
      const page = (courant, autre) => '<!doctype html><html lang="fr" data-sans-visite-guidee="page de la règle X6 (repli par ancre)" data-sans-lexique="page de la règle X6 (repli par ancre)"><head><meta charset="utf-8"><title>Gîte ' + courant + '</title>'
        + '<style>body { margin: 0; } .bandeau { height: 1400px; } .onglets { display: flex; gap: 8px; padding: 12px 32px; } .calendrier { min-height: 1600px; }</style></head><body>'
        + '<header class="bandeau"><h1>Réservation</h1></header>'
        + '<nav class="onglets" id="onglets" role="tablist"><a role="tab" href="gite-' + courant + '.html#onglets" aria-selected="true">Gîte ' + courant + '</a>'
        + '<a role="tab" href="gite-' + autre + '.html#onglets" aria-selected="false">Gîte ' + autre + '</a></nav>'
        + '<main class="calendrier"><h2>Calendrier du gîte ' + courant + '</h2></main></body></html>';
      fs.writeFileSync(path.join(dossier, 'gite-a.html'), page('a', 'b'), 'utf8');
      fs.writeFileSync(path.join(dossier, 'gite-b.html'), page('b', 'a'), 'utf8');
      const ancre = jouer(path.join(dossier, 'gite-a.html'));
      ligne(ancre.code === 0 && ancre.x6.length === 1 && ancre.x6[0].sev === 'avertissement' && /position conservée par ancre/.test(ancre.x6[0].msg),
        `repli par ancre · rechargement qui retombe sur le groupe : X6 en avertissement, PASS exit 0 (obtenu ${ancre.json?.verdict}, exit ${ancre.code}, ${ancre.x6.map(x => x.sev).join(',')})`);
      // Sans groupe d'onglets sous le premier écran : dit au non_juge, jamais un silence.
      const sans = jouer(fx('exploitabilite-verte.html'));
      ligne(sans.json?.onglets_joues === 0 && (sans.json?.non_juge || []).some(n => /^X6 non joué : aucun groupe/.test(n)),
        `écran sans onglets sous le premier écran · X6 dit non joué au non_juge (onglets_joues ${sans.json?.onglets_joues})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2158 — X8 et X9 hors des fixtures de la matrice : le câblage de la visite (un clic sans étape est refusé), une entrée
// reconnue à son NOM seul, l'absence de lexique, un terme sans définition, l'écart motivé (admis) et l'écart sans motif
// (refusé), la page déclarée éditoriale (non due, et dite). Chaque variante est l'écran vert modifié d'UNE seule chose.
{
  console.log(String.fromCharCode(10) + "oracle-exploitabilite X8 et X9 (TF-2158) — visite guidée et lexique, variantes de l'écran vert");
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'visite-x8-'));
    try {
      const base = fs.readFileSync(fx('exploitabilite-verte.html'), 'utf8');
      const SANS_LEXIQUE = /<dl data-lexique>[\s\S]*?<\/dl>/;
      const SANS_VISITE = /  <p><button type="button" id="visite"[\s\S]*?<\/dialog>/;
      const variante = (nom, transformer) => {
        const brut = transformer(base);
        if (brut === base) throw new Error('variante ' + nom + " : la transformation n'a rien changé");
        const f = path.join(dossier, nom + '.html');
        fs.writeFileSync(f, brut, 'utf8');
        return f;
      };
      const jouer = f => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-exploitabilite.mjs'), f, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const f8 = (j?.findings || []).filter(x => x.regle === 'X8');
        const f9 = (j?.findings || []).filter(x => x.regle === 'X9');
        return { code: r.status, json: j, f8, f9, nj: j?.non_juge || [] };
      };
      // La verte elle-même : le clic a été joué (un vert sans clic n'est pas un vert).
      const verte = jouer(fx('exploitabilite-verte.html'));
      ligne(verte.code === 0 && verte.f8.length === 0 && verte.f9.length === 0 && verte.nj.some(n => /^X9 : 2 terme\(s\) du lexique retrouvé\(s\) à l'écran sur 2/.test(n)),
        `sens vert · visite câblée et lexique tenu : X8 et X9 se taisent, deux termes retrouvés à l'écran, PASS exit 0 (obtenu ${verte.json?.verdict}, exit ${verte.code})`);
      // Rouge de câblage : le bouton existe, il ne fait rien.
      const mort = jouer(variante('visite-morte', b => b.replace(/<script>[\s\S]*?<\/script>/, '')));
      ligne(mort.code === 1 && mort.f8.length === 1 && mort.f8[0].sev === 'majeur' && /aucune étape ne s'affiche/.test(mort.f8[0].msg) && mort.f9.length === 0,
        `sens rouge · bouton « Visite guidée » sans étape : X8 majeur « aucune étape », X9 se tait, FAIL exit 1 (obtenu ${mort.json?.verdict}, exit ${mort.code}, ×${mort.f8.length})`);
      // Entrée reconnue à son nom seul (sans data-visite-guidee) : le remède joué.
      const parNom = jouer(variante('visite-par-nom', b => b.replace(' data-visite-guidee>', '>')));
      ligne(parNom.code === 0 && parNom.f8.length === 0,
        `remède · entrée reconnue à son nom (« Visite guidée », sans data-visite-guidee) : X8 se tait, PASS exit 0 (obtenu ${parNom.json?.verdict}, exit ${parNom.code})`);
      // Aucun lexique déclaré.
      const sansLexique = jouer(variante('sans-lexique', b => b.replace(SANS_LEXIQUE, '')));
      ligne(sansLexique.code === 1 && sansLexique.f9.length === 1 && /aucun lexique déclaré/.test(sansLexique.f9[0].msg) && sansLexique.f8.length === 0,
        `sens rouge · aucun lexique déclaré : X9 majeur, X8 se tait, FAIL exit 1 (obtenu ${sansLexique.json?.verdict}, exit ${sansLexique.code})`);
      // Un terme sans définition.
      const sansDef = jouer(variante('terme-sans-definition', b => b.replace('<dd>Groupe de demandes traitées ensemble.</dd>', '<dd></dd>')));
      ligne(sansDef.code === 1 && sansDef.f9.some(x => /« lot » du lexique n'a pas de définition/.test(x.msg)),
        `sens rouge · terme « lot » sans définition au lexique : X9 majeur, FAIL exit 1 (obtenu ${sansDef.json?.verdict}, exit ${sansDef.code})`);
      // Écart motivé (admis, dit au non_juge) et écart sans motif (refusé).
      const ecart = jouer(variante('ecart-motive', b => b
        .replace('<html lang="fr">', '<html lang="fr" data-sans-visite-guidee="écran de connexion, sans visite" data-sans-lexique="aucun terme métier à ce stade">')
        .replace(SANS_LEXIQUE, '').replace(SANS_VISITE, '')));
      ligne(ecart.code === 0 && ecart.f8.length === 0 && ecart.f9.length === 0
        && ecart.nj.some(n => /visite guidée écartée, motif déclaré « écran de connexion, sans visite »/.test(n))
        && ecart.nj.some(n => /lexique écarté, motif déclaré « aucun terme métier à ce stade »/.test(n)),
        `remède · écarts explicites MOTIVÉS : X8 et X9 se taisent et le motif est dit au non_juge, PASS exit 0 (obtenu ${ecart.json?.verdict}, exit ${ecart.code})`);
      const sansMotif = jouer(variante('ecart-sans-motif', b => b
        .replace('<html lang="fr">', '<html lang="fr" data-sans-visite-guidee data-sans-lexique>')
        .replace(SANS_LEXIQUE, '').replace(SANS_VISITE, '')));
      ligne(sansMotif.code === 1 && sansMotif.f8.length === 1 && sansMotif.f9.length === 1 && /sans motif/.test(sansMotif.f8[0].msg) && /sans motif/.test(sansMotif.f9[0].msg),
        `sens rouge · écarts posés SANS motif : X8 et X9 majeurs « sans motif », FAIL exit 1 (obtenu ${sansMotif.json?.verdict}, exit ${sansMotif.code})`);
      // Page déclarée éditoriale : le contrôle n'est pas dû, et le dit.
      const edito = jouer(variante('editoriale', b => b
        .replace('<html lang="fr">', '<html lang="fr" data-type-page="editoriale">')
        .replace(SANS_LEXIQUE, '').replace(SANS_VISITE, '')));
      ligne(edito.code === 0 && edito.f8.length === 0 && edito.f9.length === 0 && edito.nj.some(n => /^X8 et X9 non dues : écran déclaré éditorial/.test(n)),
        `page déclarée éditoriale · X8 et X9 non dues, dites au non_juge, PASS exit 0 (obtenu ${edito.json?.verdict}, exit ${edito.code})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2172 — oracle-erreurs-formulaire hors de la paire de la matrice : chaque règle a sa rouge, dans un formulaire
// jetable à UN champ dont le script ne se trompe que d'UNE chose (où le message tombe, ce qu'il dit, si l'envoi part,
// quand il apparaît). Le composant, lui, est prouvé par la verte : erreur à la sortie du champ, résumé à liens qui vise
// le champ, aucune requête d'écriture partie. Les requêtes d'écriture sont interceptées par l'oracle : rien n'est créé.
{
  console.log(String.fromCharCode(10) + 'oracle-erreurs-formulaire (TF-2172) — le composant et une rouge par règle');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'erreurs-ef-'));
    try {
      // Un formulaire à un champ (domaine, valeur fausse « Produit-88 »). `o` règle le seul écart voulu.
      const BON = '« Produit-88 » n\'est pas un domaine complet. Forme attendue : Produit-88.client.fr.';
      const page = o => {
        const message = o.message ?? BON;
        const zone = '<p id="e" class="e" hidden></p>';
        return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Formulaire jetable</title>'
          + '<style>body{margin:0;font:16px/24px sans-serif}main{padding:24px;max-width:640px}.espace{height:480px}'
          + 'input{box-sizing:border-box;width:100%;padding:8px;font:inherit}.e{color:#b00020;margin:4px 0 0}</style></head><body><main>'
          + (o.loin ? zone + '<div class="espace"></div>' : '')
          + '<form id="f" action="http://127.0.0.1:9/clients" method="post" novalidate>'
          + '<label for="d">Domaine du client</label>'
          + '<input id="d" name="domaine" type="text" required pattern="[a-z0-9]+(\\.[a-z0-9]+)+" data-valeur-fausse="Produit-88" aria-describedby="e">'
          + (o.loin ? '' : zone)
          + '<button type="submit">Enregistrer</button></form></main>'
          + '<script>(function(){var f=document.getElementById("f"),d=document.getElementById("d"),e=document.getElementById("e");'
          + 'function dire(){e.textContent=' + JSON.stringify(message) + ';e.hidden=false;' + (o.invalideOmis ? '' : 'd.setAttribute("aria-invalid","true");') + '}'
          + (o.tardif ? '' : 'd.addEventListener("blur",dire);')
          + 'f.addEventListener("submit",function(ev){ev.preventDefault();'
          + (o.envoiPart ? 'fetch("http://127.0.0.1:9/clients",{method:"POST"}).catch(function(){});' : '') + 'dire();});'
          + '})();</script></body></html>';
      };
      const ecrire = (nom, o) => { const f = path.join(dossier, nom + '.html'); fs.writeFileSync(f, page(o), 'utf8'); return f; };
      const jouer = f => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-erreurs-formulaire.mjs'), f, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const par = rg => (j?.findings || []).filter(x => x.regle === rg);
        return { code: r.status, json: j, par, regles: new Set((j?.findings || []).map(x => x.regle)) };
      };
      const seule = (x, rg) => x.regles.has(rg) && [...x.regles].filter(y => y !== rg).length === 0;

      // Le composant : la verte, jouée en détail.
      const verte = jouer(fx('erreurs-formulaire-verte.html'));
      const mv = verte.json?.mesures || [];
      ligne(verte.code === 0 && verte.json?.champs_eprouves === 2 && mv.length === 2 && mv.every(m => m.apres_sortie && m.invalide && m.requetes_ecriture === 0 && !m.navigation),
        `sens vert · composant saisie-erreurs : 2 champs éprouvés, l'erreur paraît dès la SORTIE du champ, le champ est invalide, aucune requête d'écriture ne part, PASS exit 0 (obtenu ${verte.json?.verdict}, exit ${verte.code})`);
      ligne(mv.length === 2 && mv.every(m => m.resume_liens >= 1 && m.resume_vise_le_champ),
        `sens vert · résumé d'erreurs à liens : posé à l'envoi fautif, ses liens visent le champ (liens ${mv.map(m => m.resume_liens).join('/')})`);
      ligne(mv.length === 2 && new RegExp(`« ${NOM_FIXTURE} »`).test(mv[0].message || '') && new RegExp(`${NOM_FIXTURE}\\.client\\.fr`).test(mv[0].message || '') && mv[0].distance_px <= 40,
        `sens vert · le message reprend la saisie « ${NOM_FIXTURE} », donne la forme « ${NOM_FIXTURE}.client.fr » et tombe à ${mv[0]?.distance_px} px du champ`);

      // Le défaut du porteur : le bandeau en tête de page (fixture rouge de la matrice) — le texte du bandeau est cité.
      const bandeau = jouer(fx('erreurs-formulaire-rouge.html'));
      ligne(bandeau.code === 1 && bandeau.par('EF1').length === 2 && bandeau.par('EF1').every(x => x.sev === 'bloquant' && /Refusé : CIBLE_INVALIDE/.test(x.msg) && /ailleurs/.test(x.msg)),
        `sens rouge · bandeau « Refusé : CIBLE_INVALIDE » en tête de page : EF1 bloquant sur chaque champ, le bandeau cité, FAIL exit 1 (obtenu ${bandeau.json?.verdict}, ×${bandeau.par('EF1').length})`);

      // Une rouge par règle, sur un formulaire jetable ; le témoin (message correct, près, à la sortie, envoi retenu) passe.
      const temoin = jouer(ecrire('temoin', {}));
      ligne(temoin.code === 0 && temoin.json?.champs_eprouves === 1 && [...temoin.regles].join() === '—',
        `témoin · formulaire jetable au message correct, près du champ, à la sortie, envoi retenu : aucun constat, PASS exit 0 (obtenu ${temoin.json?.verdict}, ${[...temoin.regles].join(',')})`);
      const loin = jouer(ecrire('loin', { loin: true }));
      ligne(loin.code === 1 && seule(loin, 'EF2') && loin.par('EF2')[0].sev === 'majeur',
        `sens rouge · message relié mais à plus de 120 px du champ : EF2 majeur seul, FAIL exit 1 (obtenu ${loin.json?.verdict}, ${[...loin.regles].join(',')})`);
      const generique = jouer(ecrire('generique', { message: 'Valeur invalide' }));
      ligne(generique.code === 1 && seule(generique, 'EF3') && generique.par('EF3')[0].sev === 'majeur',
        `sens rouge · message « Valeur invalide » (ni la saisie ni la forme) : EF3 majeur seul, FAIL exit 1 (obtenu ${generique.json?.verdict}, ${[...generique.regles].join(',')})`);
      const sansInvalide = jouer(ecrire('sans-invalide', { invalideOmis: true }));
      ligne(sansInvalide.code === 1 && seule(sansInvalide, 'EF1') && sansInvalide.par('EF1')[0].sev === 'majeur' && /aria-invalid/.test(sansInvalide.par('EF1')[0].msg),
        `sens rouge · message relié mais champ sans aria-invalid : EF1 majeur seul, FAIL exit 1 (obtenu ${sansInvalide.json?.verdict}, ${[...sansInvalide.regles].join(',')})`);
      const part = jouer(ecrire('part', { envoiPart: true }));
      ligne(part.code === 1 && seule(part, 'EF4') && part.par('EF4')[0].sev === 'bloquant',
        `sens rouge · l'envoi part malgré la valeur fausse : EF4 bloquant seul (requête interceptée), FAIL exit 1 (obtenu ${part.json?.verdict}, ${[...part.regles].join(',')})`);
      const tardif = jouer(ecrire('tardif', { tardif: true }));
      ligne(tardif.code === 0 && seule(tardif, 'EF5') && tardif.par('EF5')[0].sev === 'avertissement',
        `sens rouge · le message n'apparaît qu'à l'envoi : EF5 en avertissement, qui ne rougit pas, PASS exit 0 (obtenu ${tardif.json?.verdict}, ${[...tardif.regles].join(',')})`);
      // Sans champ éprouvable : SKIP dit, jamais PASS (un vert sans objet n'est pas un vert).
      const vide = path.join(dossier, 'sans-champ.html');
      fs.writeFileSync(vide, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Sans formulaire</title></head><body><main><h1>Rien à saisir</h1></main></body></html>', 'utf8');
      const sans = jouer(vide);
      ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && (sans.json?.findings || []).some(x => x.regle === 'EF0' && x.sans_objet),
        `sans champ éprouvable · SKIP exit 2 marqué sans_objet, jamais PASS (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
      // Sur le chemin de run-oracles-design --instance (un oracle qui n'est sur aucun chemin n'est jamais joué, TF-1687).
      const agreger = (...a) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), ...a, '--json-only'],
          { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return { code: r.status, json, ef: (json?.oracles || []).find(o => o.oracle === 'oracle-erreurs-formulaire') };
      };
      const aRouge = agreger('--instance', fx('erreurs-formulaire-rouge.html'));
      ligne(aRouge.ef?.verdict === 'FAIL' && aRouge.ef.findings.some(x => x.regle === 'EF1') && aRouge.json?.verdict === 'FAIL' && aRouge.code === 1,
        `run-oracles-design --instance · le bandeau en tête de page est vu : oracle-erreurs-formulaire FAIL EF1, verdict FAIL exit 1 (obtenu ${aRouge.ef?.verdict}, ${aRouge.json?.verdict}, exit ${aRouge.code})`);
      const aVerte = agreger('--instance', fx('erreurs-formulaire-verte.html'));
      ligne(aVerte.ef?.verdict === 'PASS' && aVerte.ef.ecarts_durs === 0,
        `run-oracles-design --instance · le formulaire du composant est joué et passe : oracle-erreurs-formulaire PASS (obtenu ${aVerte.ef?.verdict})`);
      const aSans = agreger('--instance', fx('exploitabilite-verte.html'));
      ligne(!aSans.ef && aSans.json?.verdict === 'PASS' && aSans.code === 0 && (aSans.json?.non_juge || []).some(n => /^oracle-erreurs-formulaire : SANS OBJET — aucun champ éprouvable/.test(n)),
        `run-oracles-design --instance · écran sans champ éprouvable : SANS OBJET dit au non_juge, jamais un SKIP qui rend l'agrégat INDÉTERMINÉ (obtenu ${aSans.json?.verdict}, exit ${aSans.code})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2307 (lot Produit-81 du 09/11/2026) — LA VÉRIFICATION AU CHAMP SE LAISSE PASSER, LE RESTE RESTE INTERCEPTÉ. Toute
// requête POST était refusée pendant l'épreuve, dont la vérification qu'un formulaire demande au serveur à la sortie du
// champ et qui n'écrit rien : le champ ne recevait jamais la réponse, et un formulaire conforme rendait EF1 et EF4.
// La recette sert les pages depuis 127.0.0.1 (lib/serveur-recette-verification.mjs) et relit son JOURNAL de POST : c'est
// la preuve qu'une écriture interceptée n'arrive jamais jusqu'au serveur, et qu'une vérification déclarée y arrive.
// Sens vert : la fixture qui déclare data-verifier, et la convention du dernier segment /verifier sans déclaration.
// Sens rouge, chacun avec un journal VIDE : une écriture non déclarée, une déclaration qui ne couvre pas le chemin
// appelé, un envoi natif du formulaire dont l'action est en /verifier, un envoi par fetch vers cette action, une
// vérification vers une autre origine.
{
  console.log(String.fromCharCode(10) + 'oracle-erreurs-formulaire (TF-2307) — la vérification au champ déclarée passe, le reste reste intercepté');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
  } else {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'erreurs-ver-'));
    const journal = path.join(dossier, 'journal.txt');
    const port = 19400 + Math.floor(Math.random() * 500);
    const BON = '« Produit-88 » n\'est pas un domaine complet. Forme attendue : Produit-88.client.fr.';
    // Un formulaire à un champ. `o.verifie` : adresse que la sortie du champ interroge en POST (sinon le message est local) ;
    // `o.declare` : valeur de data-verifier ; `o.action` : action du formulaire ; `o.natif` : aucun script d'envoi, le
    // navigateur envoie ; `o.envoiFetch` : l'envoi se fait par fetch vers form.action, valeur fausse ou non.
    const page = o => '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Vérification jetable</title>'
      + '<style>body{margin:0;font:16px/24px sans-serif}main{padding:24px;max-width:640px}input{box-sizing:border-box;width:100%;padding:8px;font:inherit}.e{color:#b00020;margin:4px 0 0}</style></head><body><main>'
      + '<form id="f" action="' + (o.action ?? '/mandat') + '" method="post"' + (o.declare ? ' data-verifier="' + o.declare + '"' : '') + ' novalidate>'
      + '<label for="d">Domaine du client</label>'
      + '<input id="d" name="domaine" type="text" required pattern="[a-z0-9]+([.][a-z0-9]+)+" data-valeur-fausse="Produit-88" aria-describedby="e">'
      + '<p id="e" class="e" hidden></p><button type="submit">Ouvrir</button></form></main>'
      + '<script>(function(){var f=document.getElementById("f"),d=document.getElementById("d"),e=document.getElementById("e");'
      + 'function dire(t){e.textContent=t;e.hidden=false;d.setAttribute("aria-invalid","true");}'
      + (o.verifie
        ? 'd.addEventListener("blur",function(){fetch(' + JSON.stringify(o.verifie) + ',{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({valeur:d.value})})'
          + '.then(function(r){return r.json();}).then(function(j){if(!j.ok)dire(j.message);}).catch(function(){});});'
        : 'd.addEventListener("blur",function(){dire(' + JSON.stringify(BON) + ');});')
      + (o.natif ? '' : 'f.addEventListener("submit",function(ev){ev.preventDefault();'
        + (o.envoiFetch ? 'fetch(f.action,{method:"POST"}).catch(function(){});'
          : 'if(d.getAttribute("aria-invalid")==="true")return;fetch("/mandat",{method:"POST"}).catch(function(){});') + '});')
      + '})();</script></body></html>';
    const serveur = spawn(process.execPath, [path.join(ici, 'lib', 'serveur-recette-verification.mjs'), dossier, String(port), journal], { stdio: 'ignore' });
    try {
      fs.copyFileSync(fx('erreurs-formulaire-verifier-verte.html'), path.join(dossier, 'erreurs-formulaire-verifier-verte.html'));
      let pret = false;
      for (let i = 0; i < 40 && !pret; i++) {
        const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/erreurs-formulaire-verifier-verte.html`]);
        pret = s.status === 0;
      }
      if (!pret) {
        ligne(false, 'serveur local de recette indisponible');
      } else {
        const jouerHttp = nom => {
          fs.writeFileSync(journal, '');
          const r = spawnSync(process.execPath, [path.join(ici, 'oracle-erreurs-formulaire.mjs'), `http://127.0.0.1:${port}/${nom}`, '--json-only'],
            { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
          let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
          const regles = new Set((j?.findings || []).map(x => x.regle));
          const posts = fs.readFileSync(journal, 'utf8').split(/\r?\n/).filter(Boolean);
          return { code: r.status, json: j, regles, posts, m: (j?.mesures || [])[0] || {} };
        };
        const ecrire = (nom, o) => { fs.writeFileSync(path.join(dossier, nom + '.html'), page(o), 'utf8'); return nom + '.html'; };
        const seule = (x, rg) => x.regles.has(rg) && [...x.regles].filter(y => y !== rg).length === 0;

        // Sens vert : la déclaration data-verifier (fixture), puis la convention du dernier segment sans déclaration.
        const verte = jouerHttp('erreurs-formulaire-verifier-verte.html');
        ligne(verte.code === 0 && verte.json?.champs_eprouves === 1 && verte.m.invalide && verte.m.apres_sortie && verte.m.requetes_ecriture === 0 && verte.m.verifications_passees === 1,
          `sens vert · data-verifier : la réponse du serveur est dite sous le champ à la sortie, aria-invalid, 1 vérification passée, 0 écriture interceptée, PASS exit 0 (obtenu ${verte.json?.verdict}, exit ${verte.code}, passées ${verte.m.verifications_passees}, écritures ${verte.m.requetes_ecriture})`);
        ligne(verte.posts.join() === 'POST /mandat/verifier' && new RegExp(`« ${NOM_FIXTURE} » n'est pas un domaine connu`).test(verte.m.message || ''),
          `sens vert · le serveur a reçu la seule vérification déclarée (journal « ${verte.posts.join(' ; ')} ») et le message reprend la saisie`);
        ligne((verte.json?.non_juge || []).some(n => /^1 requête\(s\) de vérification au champ DÉCLARÉE\(S\) sans effet/.test(n)),
          'sens vert · l\'absence d\'effet n\'est pas prouvée : la promesse du produit et le compte des requêtes passées sont dits au non_juge');
        const conv = jouerHttp(ecrire('convention', { verifie: '/clients/verifier' }));
        ligne(conv.code === 0 && conv.m.verifications_passees === 1 && conv.posts.join() === 'POST /clients/verifier',
          `sens vert · dernier segment /verifier sans data-verifier : la vérification passe (journal « ${conv.posts.join(' ; ')} »), PASS exit 0 (obtenu ${conv.json?.verdict}, exit ${conv.code})`);

        // Sens rouge : le journal du serveur reste VIDE, preuve que rien d'autre n'arrive jusqu'à lui.
        const nonDeclare = jouerHttp(ecrire('non-declare', { verifie: '/mandat/enregistrer' }));
        ligne(nonDeclare.code === 1 && nonDeclare.regles.has('EF4') && nonDeclare.m.verifications_passees === 0 && nonDeclare.posts.length === 0,
          `sens rouge · écriture non déclarée (POST /mandat/enregistrer à la sortie du champ) : interceptée, EF4, journal vide (obtenu ${nonDeclare.json?.verdict}, journal « ${nonDeclare.posts.join(' ; ')} »)`);
        const autreChemin = jouerHttp(ecrire('autre-chemin', { declare: '/mandat/verifier', verifie: '/mandat/creer' }));
        ligne(autreChemin.code === 1 && autreChemin.regles.has('EF4') && autreChemin.m.verifications_passees === 0 && autreChemin.posts.length === 0,
          `sens rouge · data-verifier ne couvre que son chemin (POST /mandat/creer appelé) : interceptée, EF4, journal vide (obtenu ${autreChemin.json?.verdict}, journal « ${autreChemin.posts.join(' ; ')} »)`);
        const natif = jouerHttp(ecrire('envoi-natif', { action: '/mandat/verifier', declare: '/mandat/verifier', natif: true }));
        ligne(natif.code === 1 && seule(natif, 'EF4') && natif.m.verifications_passees === 0 && natif.posts.length === 0,
          `sens rouge · l'envoi natif du formulaire dont l'action est /mandat/verifier reste intercepté : EF4 seul, journal vide (obtenu ${natif.json?.verdict}, ${[...natif.regles].join(',')}, journal « ${natif.posts.join(' ; ')} »)`);
        const parFetch = jouerHttp(ecrire('envoi-fetch', { action: '/mandat/verifier', declare: '/mandat/verifier', envoiFetch: true }));
        ligne(parFetch.code === 1 && seule(parFetch, 'EF4') && parFetch.m.verifications_passees === 0 && parFetch.posts.length === 0,
          `sens rouge · l'envoi par fetch vers l'action en /verifier reste intercepté : EF4 seul, journal vide (obtenu ${parFetch.json?.verdict}, ${[...parFetch.regles].join(',')}, journal « ${parFetch.posts.join(' ; ')} »)`);
        const autreOrigine = `http://localhost:${port}/mandat/verifier`;
        const ailleurs = jouerHttp(ecrire('autre-origine', { declare: autreOrigine, verifie: autreOrigine }));
        ligne(ailleurs.code === 1 && ailleurs.regles.has('EF4') && ailleurs.m.verifications_passees === 0 && ailleurs.posts.length === 0,
          `sens rouge · vérification déclarée vers une autre origine que la page : interceptée, EF4, journal vide (obtenu ${ailleurs.json?.verdict}, journal « ${ailleurs.posts.join(' ; ')} »)`);
      }
    } finally {
      serveur.kill();
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-2309 (lot Produit-81 du 09/11/2026) — UNE PAGE CAPTURÉE D'UNE INSTANCE SERVIE SE REND AUTONOME AVANT LES ORACLES.
// Ses feuilles de style et ses scripts restaient des ressources externes (/assets/app.css), introuvables à côté du fichier :
// les oracles statiques jugeaient une page sans CSS (oracle-tokens FAIL sur une page conforme) et render_page.py une copie aux
// liens cassés (un débordement factice à 390 px). run-oracles-design --origine lit ces ressources à l'origine servie, de la
// boucle locale seulement, et les intègre à une copie temporaire. Deux étages : la lib sans réseau (lecture injectée, la
// borne du tiers se prouve par ce que la lecture N'A PAS reçu), puis de bout en bout contre le serveur de recette.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --origine (TF-2309) — une page capturée est rendue autonome avant les oracles');
  const { rendreAutonome } = await import('./lib/rendre-autonome.mjs');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'autonome-'));
  try {
    const O = 'http://127.0.0.1:1';
    const espion = (reponse = () => 'p { color: #111; }') => { const appels = []; return { appels, lire: async u => { appels.push(u); return reponse(u); } }; };
    const entete = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Capture</title>';
    const fin = '</head><body><main><h1>Capture</h1></main></body></html>';

    // Lib — le sens vert : la feuille et le script liés à l'origine sont intégrés, le script ne ferme pas sa balise.
    const e1 = espion(u => (u.endsWith('.js') ? 'var f = "</script>";' : 'a { background: url(img/x.png); }'));
    const r1 = await rendreAutonome(entete + '<link rel="stylesheet" href="/assets/app.css" media="print">'
      + '<script type="module" src="/assets/app.js" integrity="sha384-x" crossorigin="anonymous"></script>' + fin, { dossier, origine: O, lire: e1.lire });
    ligne(r1.declenche && r1.integrees.length === 2 && e1.appels.join() === `${O}/assets/app.css,${O}/assets/app.js`
      && /<style data-origine="\/assets\/app\.css" media="print">/.test(r1.html) && !/<link rel="stylesheet"/.test(r1.html),
      `lib · sens vert : une feuille liée à l'origine est intégrée en <style data-origine> (media gardé), lue à ${e1.appels[0]} (obtenu ${r1.integrees.length} intégrées)`);
    ligne(/<script data-origine="\/assets\/app\.js" type="module">/.test(r1.html) && !/integrity|crossorigin|src=/.test(r1.html.split('<script')[1] || '') && r1.html.includes('var f = "<\\/script>";') && (r1.html.match(/<\/script>/g) || []).length === 1,
      'lib · sens vert : le script lié est intégré (type gardé, src, integrity et crossorigin retirés) et la balise fermante citée dans son texte est protégée');
    ligne(r1.html.includes(`url(${O}/assets/img/x.png)`),
      'lib · sens vert : un url() relatif de la feuille devient absolu contre la feuille (la police ou l\'image la suit hors de son dossier)');

    // Lib — la borne : rien n'est lu chez un tiers, et ce qui reste lié est dit.
    const e2 = espion();
    const r2 = await rendreAutonome(entete + '<link rel="stylesheet" href="/assets/app.css"><link rel="stylesheet" href="http://exemple.invalid/tiers.css">'
      + '<script src="https://cdn.exemple.invalid/x.js"></script>' + fin, { dossier, origine: O, lire: e2.lire });
    ligne(e2.appels.length === 1 && e2.appels[0] === `${O}/assets/app.css` && r2.non_integrees.length === 2 && r2.non_integrees.every(x => /tiers/.test(x.raison))
      && r2.html.includes('href="http://exemple.invalid/tiers.css"') && r2.html.includes('src="https://cdn.exemple.invalid/x.js"'),
      `lib · sens rouge : une ressource d'un hôte tiers n'est JAMAIS lue (la lecture a reçu ${e2.appels.length} adresse : ${e2.appels.join(' ')}), elle reste liée et est listée non intégrée`);

    // Lib — sans origine à lire, la page repart octet pour octet (comportement d'avant), et ce qui manque est dit avec son remède.
    const autonome = entete + '<style>p{color:#111}</style>' + fin;
    const e3 = espion();
    const r3 = await rendreAutonome(autonome, { dossier, origine: O, lire: e3.lire });
    ligne(!r3.declenche && r3.html === autonome && e3.appels.length === 0 && r3.non_integrees.length === 0,
      'lib · page déjà autonome : repart octet pour octet, aucune lecture');
    fs.writeFileSync(path.join(dossier, 'voisine.css'), 'p { color: #222; }');
    const relatif = entete + '<link rel="stylesheet" href="voisine.css">' + fin;
    const r4 = await rendreAutonome(relatif, { dossier, origine: O, lire: e3.lire });
    ligne(!r4.declenche && r4.html === relatif && e3.appels.length === 0,
      'lib · lien relatif qui se résout à côté de la page : rien à aller chercher, la page repart telle quelle, aucune lecture');
    const r5 = await rendreAutonome(entete + '<link rel="stylesheet" href="/assets/app.css">' + fin, { dossier });
    ligne(!r5.declenche && r5.non_integrees.length === 1 && /--origine/.test(r5.non_integrees[0].raison),
      'lib · sens rouge : ressource introuvable et aucune origine : rien de lu, dite non intégrée avec le remède (--origine)');

    // Lib — l'origine fait foi pour une adresse « racine du site », une ressource illisible n'arrête rien, un commentaire n'agit pas.
    fs.mkdirSync(path.join(dossier, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dossier, 'assets', 'app.css'), '.local { color: red; }');
    const e6 = espion(() => '.servi { color: blue; }');
    const r6 = await rendreAutonome(entete + '<link rel="stylesheet" href="/assets/app.css">' + fin, { dossier, origine: O, lire: e6.lire });
    ligne(r6.html.includes('.servi') && !r6.html.includes('.local'),
      'lib · /assets/app.css avec une origine : le servi fait foi, pas un fichier de même chemin trouvé en remontant l\'arborescence');
    const e7 = { appels: [] };
    const r7 = await rendreAutonome(entete + '<!-- <link rel="stylesheet" href="/assets/mort.css"> --><link rel="stylesheet" href="/assets/ok.css"><link rel="stylesheet" href="/assets/absent.css">' + fin,
      { dossier, origine: O, lire: async u => { e7.appels.push(u); if (/absent/.test(u)) throw new Error('HTTP 404'); return 'b{color:#000}'; } });
    ligne(e7.appels.length === 2 && !e7.appels.some(u => /mort/.test(u)) && r7.integrees.length === 1 && r7.non_integrees.length === 1 && /HTTP 404/.test(r7.non_integrees[0].raison) && r7.html.includes('href="/assets/absent.css"'),
      'lib · une ressource en HTTP 404 reste liée et dite, les autres sont intégrées ; une balise en commentaire n\'est pas lue');
    const e8 = espion();
    const r8 = await rendreAutonome(entete + `<link rel="stylesheet" href="${O}/a.css">` + fin, { dossier, lire: e8.lire });
    ligne(r8.declenche && e8.appels.join() === `${O}/a.css`,
      'lib · adresse absolue de la boucle locale dans la capture : lue sans --origine');

    // De bout en bout — la capture seule dans un dossier, ses ressources servies par la recette. Le faux « /assets » des
    // essais de lib est retiré : une adresse racine se cherche aussi en remontant, et la capture doit être SEULE.
    fs.rmSync(path.join(dossier, 'assets'), { recursive: true, force: true });
    const journal = path.join(dossier, 'journal.txt');
    const port = 19900 + Math.floor(Math.random() * 90);
    const capt = path.join(dossier, 'capture');
    fs.mkdirSync(capt);
    fs.copyFileSync(fx('capture-externe/capture.html'), path.join(capt, 'capture.html'));
    fs.copyFileSync(fx('capture-externe/capture-rendu.html'), path.join(capt, 'capture-rendu.html'));
    const serveur = spawn(process.execPath, [path.join(ici, 'lib', 'serveur-recette-verification.mjs'), fx('capture-externe'), String(port), journal], { stdio: 'ignore' });
    try {
      let pret = false;
      for (let i = 0; i < 40 && !pret; i++) {
        const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/assets/app.css`]);
        pret = s.status === 0;
      }
      if (!pret) {
        ligne(false, 'serveur local de recette indisponible');
      } else {
        const lancer = (cible, ...a) => {
          const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...a, '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
          let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
          const verdicts = Object.fromEntries((j?.oracles || []).map(o => [o.oracle, o.verdict]));
          return { code: r.status, json: j, verdicts, nj: j?.non_juge || [] };
        };
        const origine = `http://127.0.0.1:${port}`;
        const reference = lancer(fx('motion-verte.html'));
        const sans = lancer(path.join(capt, 'capture.html'));
        // TF-2888 : la page jugée sans sa feuille ne rend plus un FAIL d'oracle-tokens sans cause ; un constat unique nomme la ressource, le non_juge garde son remède.
        ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && sans.verdicts['ressources-non-integrees'] === 'SKIP' && sans.verdicts['oracle-tokens'] === undefined
          && sans.nj.some(n => /NON intégrée\(s\)/.test(n) && /\/assets\/app\.css/.test(n) && /--origine/.test(n)),
          `capture · sans --origine : la page n'est pas jugée sans CSS, un constat unique nomme /assets/app.css (SKIP exit 2), oracle-tokens n'est pas joué et le non_juge garde le remède --origine (obtenu ${sans.verdicts['ressources-non-integrees']}, tokens ${sans.verdicts['oracle-tokens']}, exit ${sans.code})`);
        const avec = lancer(path.join(capt, 'capture.html'), '--origine', origine);
        ligne(avec.code === 0 && avec.json?.verdict === 'PASS' && JSON.stringify(avec.verdicts) === JSON.stringify(reference.verdicts) && reference.code === 0,
          `capture · avec --origine : rendue autonome, PASS exit 0 et le même verdict par oracle que la page autonome d'origine (obtenu ${avec.json?.verdict}, exit ${avec.code} ; référence ${reference.json?.verdict})`);
        ligne(avec.nj.some(n => /rendue AUTONOME avant les oracles \(TF-2309\) : 1 feuille\(s\) de style et 1 script\(s\) intégrés/.test(n)) && (avec.json?.page_rendue_autonome?.integrees || []).length === 2,
          'capture · avec --origine : le non_juge dit ce qui a été intégré (1 feuille, 1 script) et le JSON porte page_rendue_autonome.integrees');
        ligne(!JSON.stringify(avec.json).includes('forge-design-autonome') && fs.readdirSync(capt).sort().join() === 'capture-rendu.html,capture.html',
          'capture · les constats citent la capture, jamais la copie temporaire, et rien n\'est écrit à côté de la cible');
        const tiers = lancer(path.join(capt, 'capture.html'), '--origine', 'https://exemple.invalid');
        ligne(tiers.code === 2 && tiers.json?.verdict === 'SKIP' && tiers.nj.some(n => /^--origine REFUSÉ pour https:\/\/exemple\.invalid/.test(n)),
          `capture · sens rouge · --origine d'un hôte tiers : REFUSÉ, SKIP exit 2, rien n'est jugé (obtenu ${tiers.json?.verdict}, exit ${tiers.code})`);
        if (!OUTILLAGE_RENDU.ok) {
          console.log(`  SKIP  rendu des captures : outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
        } else {
          // Le symptôme du lot : sans la feuille, un tableau déborde à 390 px (551 px) ; avec elle lue à l'origine, aucun débordement.
          const rendus = j => (j.json?.oracles || []).filter(o => /^render_page/.test(o.oracle));
          const rs = lancer(path.join(capt, 'capture-rendu.html'), '--rendu');
          // TF-2888 : le débordement factice (V1) n'est plus rendu ; render_page n'est pas joué sur un document sans sa feuille, le constat unique le dit, oracle-a11y (structurel) reste joué.
          ligne(rendus(rs).length === 0 && rs.verdicts['ressources-non-integrees'] === 'SKIP' && rs.verdicts['oracle-a11y'] !== undefined && rs.code === 2
            && rs.nj.some(n => /render_page\.py \(V1–V7\) de même/.test(n)),
            `rendu · sans --origine : render_page n'est pas joué sur le document sans feuille (plus de V1 factice), le constat unique le dit, oracle-a11y reste joué (obtenu ${rendus(rs).length} render_page, constat ${rs.verdicts['ressources-non-integrees']}, a11y ${rs.verdicts['oracle-a11y']}, exit ${rs.code})`);
          const ra = lancer(path.join(capt, 'capture-rendu.html'), '--origine', origine, '--rendu');
          ligne(rendus(ra).length === 2 && rendus(ra).every(o => o.verdict === 'PASS' && o.ecarts_durs === 0),
            `rendu · avec --origine : la feuille intégrée met la page en forme, render_page PASS en clair et en sombre, 0 écart dur (obtenu ${rendus(ra).map(o => `${o.verdict}/${o.ecarts_durs}`).join(' ')})`);
        }
      }
    } finally {
      serveur.kill();
    }
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2888 (lot Produit-82 du 26/11/2026) — UNE PAGE AUX ACTIFS RELATIFS À LA RACINE DU SITE NE REND PLUS UNE CASCADE DE FAIL SANS CAUSE.
// Une page enregistrée dont les feuilles sont en `/actifs/…` rendait, jugée avec --instance, oracle-tokens T0, oracle-bascule B-T2 à
// B-T4, oracle-surcouche SC1 et SC2, render_page V1 — sans dire qu'une ressource n'avait pas été chargée ; avec des chemins absolus,
// PASS. La rouge est la page `capture-actifs/page-actifs.html` copiée SEULE (la cascade d'avant : mesurée sur le code du 26/11, exit 1,
// FAIL tokens T0, bascule B-T2/B-T3/B-T4, surcouche SC1 à SC4) ; la verte est la même page avec --instance (l'origine de l'instance
// résout les chemins relatifs : PASS exit 0). Sens rouge de la borne : une ressource d'un hôte tiers ne suspend aucun juge, et une
// instance qui est un fichier ne donne aucune origine.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design — ressources relatives à la racine du site (TF-2888) : un constat unique, ou l\'origine de l\'instance');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'actifs-'));
  const journal = path.join(dossier, 'journal.txt');
  const port = 19800 + Math.floor(Math.random() * 90);
  const serveur = spawn(process.execPath, [path.join(ici, 'lib', 'serveur-recette-verification.mjs'), fx('capture-actifs'), String(port), journal], { stdio: 'ignore' });
  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i++) {
      const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/actifs/app.css`]);
      pret = s.status === 0;
    }
    if (!pret) {
      ligne(false, 'serveur local de recette indisponible');
    } else {
      // La page jugée est copiée SEULE : une adresse « racine du site » se cherche aussi en remontant l'arborescence, elle ne doit rien y trouver.
      const seule = path.join(dossier, 'page.html');
      const source = fs.readFileSync(fx('capture-actifs/page-actifs.html'), 'utf8');
      fs.writeFileSync(seule, source, 'utf8');
      const avecTiers = path.join(dossier, 'page-tiers.html');
      fs.writeFileSync(avecTiers, source.replace('<link rel="stylesheet" href="/actifs/app.css">',
        '<link rel="stylesheet" href="/actifs/app.css"><link rel="stylesheet" href="https://exemple.invalid/police.css">'), 'utf8');
      const lancer = (cible, ...a) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...a, '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const verdicts = Object.fromEntries((j?.oracles || []).map(o => [o.oracle, o.verdict]));
        return { code: r.status, json: j, verdicts, nj: j?.non_juge || [], constat: (j?.oracles || []).find(o => o.oracle === 'ressources-non-integrees') };
      };
      const instance = `http://127.0.0.1:${port}/page-actifs.html`;
      const sansFail = r => !Object.values(r.verdicts).includes('FAIL');

      const seul = lancer(seule);
      ligne(seul.code === 2 && seul.json?.verdict === 'SKIP' && sansFail(seul) && seul.constat?.verdict === 'SKIP'
        && seul.constat.raison === 'ressources non intégrées : /actifs/app.css, /actifs/app.js',
        `sens rouge · la page aux actifs relatifs jugée seule : UN constat nommé « ressources non intégrées : /actifs/app.css, /actifs/app.js », SKIP exit 2, aucun FAIL (obtenu ${seul.json?.verdict}, exit ${seul.code}, constat « ${seul.constat?.raison} »)`);
      ligne(['oracle-tokens', 'oracle-bascule', 'oracle-surcouche'].every(o => seul.verdicts[o] === undefined)
        && seul.nj.some(n => /oracle-bascule.*oracle-surcouche.*oracle-tokens.* : NON JOUÉS/.test(n) && /\/actifs\/app\.css/.test(n)),
        `sens rouge · la cascade d'avant (tokens T0, bascule B-T2 à B-T4, surcouche SC1 à SC4) n'est plus rendue : ces juges ne sont pas joués et le non_juge les nomme avec la ressource absente (obtenu ${['oracle-tokens', 'oracle-bascule', 'oracle-surcouche'].map(o => seul.verdicts[o] || 'absent').join('/')})`);
      ligne(seul.constat?.findings?.length === 1 && seul.constat.findings[0].regle === 'RN1' && /--instance/.test(seul.constat.findings[0].voie || '') && /--origine/.test(seul.constat.findings[0].voie || ''),
        'sens rouge · le constat porte son remède : l\'instance servie (--instance) ou son origine (--origine)');
      ligne(seul.verdicts['oracle-caracteres-controle'] === 'PASS',
        `sens rouge · les juges qui ne lisent pas la ressource absente restent joués (oracle-caracteres-controle ${seul.verdicts['oracle-caracteres-controle']})`);

      const avec = lancer(seule, '--instance', instance);
      ligne(avec.code === 0 && avec.json?.verdict === 'PASS' && !avec.constat && ['oracle-tokens', 'oracle-bascule', 'oracle-surcouche'].every(o => avec.verdicts[o] === 'PASS'),
        `sens vert · la même page avec --instance : les chemins relatifs se résolvent contre l'origine de l'instance, PASS exit 0, tokens, bascule et surcouche jugés PASS (obtenu ${avec.json?.verdict}, exit ${avec.code})`);
      ligne((avec.json?.page_rendue_autonome?.integrees || []).length === 2 && (avec.json?.page_rendue_autonome?.non_integrees || []).length === 0
        && avec.nj.some(n => /à l'origine http:\/\/127\.0\.0\.1:\d+ \(celle de --instance, TF-2888\)/.test(n)),
        'sens vert · le non_juge dit que l\'origine est celle de --instance et le JSON porte la feuille et le script intégrés');

      // La borne : un hôte tiers n'est jamais lu et ne suspend rien ; une instance qui est un fichier ne donne aucune origine.
      const tiers = lancer(avecTiers, '--instance', instance);
      ligne(tiers.code === 0 && tiers.json?.verdict === 'PASS' && !tiers.constat && tiers.nj.some(n => /NON intégrée\(s\)/.test(n) && /exemple\.invalid\/police\.css/.test(n)),
        `sens vert · une feuille d'un hôte tiers reste liée, dite au non_juge, et ne suspend aucun juge : PASS exit 0, aucun constat (obtenu ${tiers.json?.verdict}, exit ${tiers.code})`);
      const fichier = lancer(seule, '--instance', path.join(dossier, 'page.html'));
      ligne(fichier.constat?.verdict === 'SKIP' && fichier.constat.raison === 'ressources non intégrées : /actifs/app.css, /actifs/app.js',
        `sens rouge · une --instance qui est un FICHIER ne donne aucune origine : le constat unique reste (obtenu ${fichier.constat?.verdict})`);
    }
  } finally {
    serveur.kill();
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-3089 (RT-149 de Produit-82, 05/12/2026) — LA COPIE QUE LE RENDU MESURE EMBARQUE LES POLICES DE LA PAGE, OU LE VERDICT DIT QU'ELLE MESURE EN POLICE DE REPLI.
// run-oracles-design --instance --origine rendait une copie file:// dont la police servie n'avait pas suivi (le navigateur refuse un @font-face http depuis un
// document file://, la face passe en erreur) : l'en-tête mesurait 667 px dans la copie, 649 px sur la page servie. La police d'essai de la fixture donne à
// chaque lettre la chasse d'un em : l'en-tête déborde à 390 px (scrollWidth 480 px) en police de marque, et ne déborde pas en police de repli. Deux étages :
// la lib sans réseau (lecture injectée : la borne du tiers se prouve par ce que la lecture N'A PAS reçu), puis de bout en bout contre le serveur de recette.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --origine --rendu (TF-3089) — la copie rendue embarque les polices de la page, ou dit sa police de repli');
  const { rendreAutonome } = await import('./lib/rendre-autonome.mjs');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'polices-'));
  const serveur = { process: null };
  try {
    const O = 'http://127.0.0.1:1';
    const entete = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Capture</title>';
    const fin = '</head><body><main><h1>Capture</h1></main></body></html>';
    const octetsPolice = Buffer.from([0, 1, 0, 0, 0, 9, 8, 7]);
    const espion = (reponse = u => (/\.(?:ttf|woff2?)$/.test(u) ? octetsPolice : 'p { color: #111; }')) => {
      const appels = [];
      return { appels, lire: async (u, o) => { appels.push({ u, binaire: !!(o && o.binaire) }); return reponse(u); } };
    };
    const donnee = (mime = 'font/ttf') => `data:${mime};base64,${octetsPolice.toString('base64')}`;

    // Lib — sens vert : la police d'une feuille liée à l'origine est lue en OCTETS et posée en data: dans la copie de rendu seulement.
    const e1 = espion(u => (u.endsWith('.css') ? '@font-face { font-family: M; src: url(fonts/m.ttf) format("truetype"), url("fonts/m.woff2") format("woff2"); }' : octetsPolice));
    const r1 = await rendreAutonome(entete + '<link rel="stylesheet" href="/assets/app.css">' + fin, { dossier, origine: O, lire: e1.lire, polices: true });
    ligne(r1.polices.integrees.length === 2 && r1.polices.non_integrees.length === 0
      && e1.appels.filter(a => /\/fonts\//.test(a.u)).every(a => a.binaire) && e1.appels.filter(a => /\/fonts\//.test(a.u)).length === 2
      && r1.htmlRendu.includes(`url(${donnee()})`) && r1.htmlRendu.includes(`url("${donnee('font/woff2')}")`) && !/url\(\s*["']?http/.test(r1.htmlRendu),
      `lib · sens vert : les deux polices d'un @font-face d'une feuille servie sont lues en octets et posées en data: dans htmlRendu, quote gardée (obtenu ${r1.polices.integrees.length} intégrées, ${e1.appels.filter(a => /\/fonts\//.test(a.u)).length} lectures de police)`);
    ligne(r1.html.includes(`url(${O}/assets/fonts/m.ttf)`) && !r1.html.includes('data:font') && r1.declenche,
      'lib · sens vert : html, que lisent les oracles statiques, reste sans blob (l\'adresse absolue de la police suit la feuille, comme avant)');

    // Lib — une page sans feuille liée : le <style> de la page, adresse « racine du site » ou absolue de la boucle locale, est lu à l'origine.
    const e2 = espion();
    const enLigne = entete + '<style>@font-face { font-family: M; src: url(/assets/fonts/m.woff2); } body { font-family: M; }</style>' + fin;
    const r2 = await rendreAutonome(enLigne, { dossier, origine: O, lire: e2.lire, polices: true });
    ligne(!r2.declenche && r2.html === enLigne && r2.polices.integrees.length === 1 && r2.htmlRendu.includes(`url(${donnee('font/woff2')})`)
      && e2.appels.length === 1 && e2.appels[0].u === `${O}/assets/fonts/m.woff2`,
      'lib · sens vert : la police d\'un <style> de la page (adresse racine du site) est lue à l\'origine ; html repart octet pour octet, seul htmlRendu la porte');

    // Lib — la borne : une police d'un hôte tiers n'est JAMAIS lue ; une police illisible ou trop lourde reste liée ; chacune est DITE.
    const e3 = espion(u => { if (/absente/.test(u)) throw new Error('HTTP 404'); if (/lourde/.test(u)) return Buffer.alloc(3_000_001); return octetsPolice; });
    const r3 = await rendreAutonome(entete + '<style>@font-face { font-family: T; src: url(https://fonts.exemple.invalid/t.woff2); }'
      + ' @font-face { font-family: A; src: url(/assets/absente.woff2); } @font-face { font-family: L; src: url(/assets/lourde.woff2); }'
      + ' @font-face { font-family: F; src: url(file:///c:/x/f.ttf); }</style>' + fin, { dossier, origine: O, lire: e3.lire, polices: true });
    ligne(!e3.appels.some(a => /exemple\.invalid/.test(a.u)) && r3.polices.integrees.length === 0 && r3.polices.non_integrees.length === 4
      && r3.polices.non_integrees.some(x => /exemple\.invalid/.test(x.ref) && /tiers/.test(x.raison))
      && r3.polices.non_integrees.some(x => /absente/.test(x.ref) && /HTTP 404/.test(x.raison))
      && r3.polices.non_integrees.some(x => /lourde/.test(x.ref) && /au-delà de 3000000/.test(x.raison))
      && r3.polices.non_integrees.some(x => /^file:/.test(x.ref) && /fichier local/.test(x.raison))
      && r3.htmlRendu === r3.html && !r3.htmlRendu.includes('data:font'),
      `lib · sens rouge : une police d'un hôte tiers n'est JAMAIS lue (la lecture a reçu ${e3.appels.filter(a => /exemple\.invalid/.test(a.u)).length} adresse tierce), l'illisible, la trop lourde et la police d'un fichier local restent liées et sont listées (obtenu ${r3.polices.non_integrees.length} non intégrées)`);

    // Lib — sans `polices`, les juges statiques (oracle-bascule, feuilles liées) ne lisent aucune police : htmlRendu égal à html, aucune lecture de police.
    const e3b = espion();
    const r3b = await rendreAutonome(enLigne, { dossier, origine: O, lire: e3b.lire });
    ligne(r3b.htmlRendu === r3b.html && e3b.appels.length === 0 && r3b.polices.integrees.length === 0,
      'lib · sans l\'option polices : aucune police lue ni intégrée, htmlRendu égal à html (les juges statiques ne paient rien)');

    // Lib — ce qui n'est pas une police ne bouge pas : page sans @font-face, data: déjà posé, commentaire, adresse relative qui se résout sur le disque.
    const e4 = espion();
    const autonome = entete + '<style>p{color:#111}</style><!-- <style>@font-face { src: url(/assets/mort.woff2); }</style> -->' + fin;
    const r4 = await rendreAutonome(autonome, { dossier, origine: O, lire: e4.lire, polices: true });
    ligne(r4.htmlRendu === autonome && r4.html === autonome && e4.appels.length === 0 && r4.polices.integrees.length === 0 && r4.polices.non_integrees.length === 0,
      'lib · page sans police à intégrer (un @font-face en commentaire n\'agit pas) : htmlRendu égal à html octet pour octet, aucune lecture');
    const dejaPose = entete + `<style>@font-face { font-family: M; src: url(${donnee()}); }</style>` + fin;
    const r5 = await rendreAutonome(dejaPose, { dossier, origine: O, lire: e4.lire, polices: true });
    ligne(r5.htmlRendu === dejaPose && e4.appels.length === 0, 'lib · une police déjà posée en data: n\'est pas relue ni retouchée');
    fs.mkdirSync(path.join(dossier, 'fonts'), { recursive: true });
    fs.writeFileSync(path.join(dossier, 'fonts', 'voisine.ttf'), octetsPolice);
    const voisine = entete + '<style>@font-face { font-family: M; src: url(fonts/voisine.ttf); }</style>' + fin;
    const r6 = await rendreAutonome(voisine, { dossier, origine: O, lire: e4.lire, polices: true });
    ligne(r6.htmlRendu === voisine && e4.appels.length === 0 && r6.polices.integrees.length === 0,
      'lib · une police relative qui se résout à côté de la page reste sur le disque : ni lue à l\'origine, ni intégrée (hors du correctif)');
    const r7 = await rendreAutonome(enLigne, { dossier, lire: e4.lire, polices: true });
    ligne(r7.htmlRendu === enLigne && e4.appels.length === 0 && r7.polices.non_integrees.length === 0,
      'lib · sans origine, une adresse racine du site n\'est pas résoluble : rien n\'est lu, la page repart telle quelle');

    // Lib — la lecture en octets d'une instance https à certificat auto-signé (boucle locale) : les octets arrivent intacts, sans passer par du texte.
    {
      const { lireRessourceLocale } = await import('./lib/rendre-autonome.mjs');
      const cle = path.join(dossier, 'cle.pem'); const cert = path.join(dossier, 'cert.pem');
      const gen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', cle, '-out', cert, '-days', '2',
        '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1'], { encoding: 'utf8' });
      if (gen.error || gen.status !== 0 || !fs.existsSync(cert)) {
        console.log(`  SKIP  lecture d'une police en https auto-signé : openssl indisponible pour le certificat jetable (${gen.error?.message || (gen.stderr || '').trim().split(/\r?\n/).pop()})`);
      } else {
        const https = await import('node:https');
        const octetsNonUtf8 = Buffer.from([0, 1, 0, 0, 0xff, 0xfe, 0x80, 0xc3, 0x28, 0x77, 0x4f, 0x46, 0x32]);
        const srv = https.createServer({ key: fs.readFileSync(cle), cert: fs.readFileSync(cert) }, (q, r) => { r.writeHead(200, { 'content-type': 'font/woff2', connection: 'close' }); r.end(octetsNonUtf8); });
        await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
        try {
          const lu = await lireRessourceLocale(`https://127.0.0.1:${srv.address().port}/p.woff2`, { certificatLocal: true, binaire: true });
          ligne(Buffer.isBuffer(lu) && lu.equals(octetsNonUtf8),
            `lib · sens vert : une police servie en https auto-signé de la boucle locale est lue octet pour octet (${octetsNonUtf8.length} octets dont des séquences non UTF-8 ; obtenu ${Buffer.isBuffer(lu) ? lu.length : typeof lu})`);
        } finally { srv.closeAllConnections?.(); srv.close(); }
      }
    }

    // De bout en bout — la capture seule, ses ressources et sa police servies par la recette.
    const journal = path.join(dossier, 'journal.txt');
    const port = 19700 + Math.floor(Math.random() * 90);
    const capt = path.join(dossier, 'capture');
    fs.mkdirSync(capt);
    fs.copyFileSync(fx('capture-polices/page-polices.html'), path.join(capt, 'page-polices.html'));
    fs.writeFileSync(path.join(capt, 'page-absente.html'), fs.readFileSync(fx('capture-polices/page-polices.html'), 'utf8')
      .replace('<link rel="stylesheet" href="/assets/polices.css">',
        '<style>@font-face { font-family: "Marque Essai"; src: url(/assets/fonts/absente.ttf) format("truetype"); } body { margin: 0; font-family: "Marque Essai", serif; font-size: 16px; line-height: 24px; color: #1a1a1a; background: #ffffff; } header, main { padding: 16px; } .entete { margin: 0; white-space: nowrap; } h1 { font-size: 24px; line-height: 32px; margin: 0 0 16px; }</style>'), 'utf8');
    serveur.process = spawn(process.execPath, [path.join(ici, 'lib', 'serveur-recette-verification.mjs'), fx('capture-polices'), String(port), journal], { stdio: 'ignore' });
    let pret = false;
    for (let i = 0; i < 40 && !pret; i++) {
      const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/assets/polices.css`]);
      pret = s.status === 0;
    }
    if (!pret) {
      ligne(false, 'serveur local de recette indisponible');
    } else if (!OUTILLAGE_RENDU.ok) {
      console.log(`  SKIP  rendu des captures : outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    } else {
      const origine = `http://127.0.0.1:${port}`;
      const lancer = (cible, ...a) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...a, '--json-only'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        return { code: r.status, json: j, nj: j?.non_juge || [], rendus: (j?.oracles || []).filter(o => /^render_page/.test(o.oracle)) };
      };
      const debord = o => ((o?.findings || []).find(f => f.regle === 'V1' && /390px/.test(f.msg)) || {}).msg;
      // Le témoin : la page SERVIE, rendue par render_page.py à son adresse, déborde à 390 px (police de marque chargée).
      const brut = spawnSync(OUTILLAGE_RENDU.python, [OUTILLAGE_RENDU.renderPage, `${origine}/page-polices.html`, '--widths', '390', '--output', 'json', '--out', dossier], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
      let jb = null; try { jb = JSON.parse(brut.stdout.trim()); } catch { /* illisible */ }
      const servi = jb?.breakpoints?.['390']?.issues?.v1_overflow?.[0]?.detail;
      ligne(jb?.verdict === 'FAIL' && /scrollWidth \d+px > viewport 390px/.test(servi || ''),
        `témoin · la page servie, police de marque chargée, déborde à 390 px : render_page.py rend FAIL « ${servi} » (obtenu ${jb?.verdict})`);

      const avec = lancer(path.join(capt, 'page-polices.html'), '--origine', origine, '--rendu');
      ligne(avec.rendus.length === 2 && avec.rendus.every(o => o.verdict === 'FAIL') && avec.rendus.every(o => debord(o) === `390px — document — ${servi}`),
        `sens vert · --origine --rendu : la copie rendue mesure la page comme la page servie, le même débordement à 390 px en clair et en sombre (servie « ${servi} » ; copie ${avec.rendus.map(o => (debord(o) || 'aucun').replace(/^390px — document — /, '')).join(' / ')})`);
      ligne(avec.rendus.every(o => !(o.findings || []).some(f => /render_page:unmeasured/.test(f.regle || '') && /polices/.test(f.msg || ''))),
        'sens vert · aucune face en erreur : render_page ne range plus la police en « non mesurable » (la face est chargée dans la copie)');
      ligne(avec.nj.some(n => /1 fichier\(s\) de police déclaré\(s\) par la page, lus à la boucle locale et posés en data: dans la copie que le RENDU mesure \(TF-3089 ; \/assets\/fonts\/marque-essai\.ttf \d+ o\)/.test(n))
        && (avec.json?.page_rendue_autonome?.polices?.integrees || []).length === 1 && (avec.json?.page_rendue_autonome?.polices?.non_integrees || []).length === 0
        && !avec.nj.some(n => /POLICE DE REPLI/.test(n)),
        'sens vert · le non_juge dit la police intégrée à la copie de rendu, le JSON porte page_rendue_autonome.polices, aucun repli n\'est annoncé');
      ligne(!JSON.stringify(avec.json).includes('forge-design-autonome') && fs.readdirSync(capt).sort().join() === 'page-absente.html,page-polices.html',
        'sens vert · les constats citent la capture, jamais une copie temporaire, et rien n\'est écrit à côté de la cible');

      // Sens rouge — la police déclarée n'a pas pu être lue (404) : la copie la mesure en police de repli, et le verdict le DIT au lieu de se taire.
      const absente = lancer(path.join(capt, 'page-absente.html'), '--origine', origine, '--rendu');
      ligne(absente.rendus.length === 2 && absente.rendus.every(o => o.verdict === 'PASS' && !debord(o)) && (absente.json?.page_rendue_autonome?.polices?.non_integrees || []).length === 1,
        `sens rouge · une police illisible reste liée : la copie mesure en police de repli (render_page PASS, aucun débordement : obtenu ${absente.rendus.map(o => o.verdict).join('/')}) et le JSON liste la police non intégrée`);
      ligne(absente.nj.some(n => /1 fichier\(s\) de police déclaré\(s\) par la page NON intégré\(s\) à la copie \(http:\/\/127\.0\.0\.1:\d+\/assets\/fonts\/absente\.ttf : lecture impossible \(HTTP 404\)\)/.test(n) && /POLICE DE REPLI/.test(n)),
        'sens rouge · le non_juge nomme la police non intégrée, la raison, et dit que la copie rendue peut la mesurer avec une POLICE DE REPLI');
    }
  } finally {
    if (serveur.process) serveur.process.kill();
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2430 (lot Produit-82 du 10/11/2026) — UN COMPOSANT DU SOCLE SERVI EST IMPUTÉ AU SOCLE, COMME LE BLOC SCELLÉ. Sur une page
// d'application servie, run-oracles-design disait « fantômes » 7 boutons que le composant table-filters.css du socle habille
// (`.tf-actions button { background: none; border: none }` s'apparie à tout bouton, l'appariement ne remontant pas les ancêtres) ;
// la contre-épreuve sans cette feuille rendait PASS. La même page, la feuille posée en bloc COMPOSANT-EMBARQUE scellé, passait :
// l'imputation au socle (TF-0830) ne reconnaissait que le bloc scellé. Une feuille servie n'a pas de sceau : elle est reconnue à son
// CONTENU, identique à la source du socle installée, et jamais à son nom (un homonyme édité reste à l'auteur). Cinq sens, sur une
// page capturée de l'instance servie (--origine) et un socle d'essai (FORGE_SKILLS_INSTALLES) dont la feuille porte la règle fantôme.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design --origine (TF-2430) — un composant du socle servi est imputé au socle, comme le bloc scellé');
  const racineEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'socle-servi-'));
  let serveur = null;
  try {
    const dossierSocle = path.join(racineEssai, 'digit-ai-page-html', 'assets');
    fs.mkdirSync(dossierSocle, { recursive: true });
    const feuille = '.tf-actions button { font: inherit; background: none; border: none; cursor: pointer; }\n';
    const script = 'document.title = document.title;\n';
    fs.writeFileSync(path.join(dossierSocle, 'table-filters.css'), feuille, 'utf8');
    fs.writeFileSync(path.join(dossierSocle, 'table-filters.js'), script, 'utf8');
    // L'instance servie : la feuille et le script du socle tels quels, les mêmes ÉDITÉS (autre chemin, même nom), et une feuille
    // de l'auteur qui porte la même règle sous un autre nom.
    const routes = {
      '/assets/table-filters.css': feuille, '/assets/table-filters.js': script,
      '/edite/assets/table-filters.css': feuille + '.ajout-auteur { color: #123456; }\n', '/edite/assets/table-filters.js': script + 'var ajout = 1;\n',
      '/auteur/assets/feuille-auteur.css': feuille,
    };
    const code = `const http=require('http');const r=${JSON.stringify(routes)};`
      + `const s=http.createServer((q,p)=>{const c=r[q.url.split('?')[0]];if(c===undefined){p.writeHead(404);return p.end();}`
      + `p.writeHead(200,{'Content-Type':q.url.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});p.end(c);});`
      + `s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`;
    serveur = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
    const port = await new Promise((ok, ko) => {
      serveur.stdout.once('data', d => ok(Number(String(d).trim())));
      serveur.once('exit', () => ko(new Error('serveur d\'essai arrêté')));
    });
    const origine = `http://127.0.0.1:${port}`;
    const hote = fs.readFileSync(fx('capture-socle/capture.html'), 'utf8');
    const ecrire = (nom, contenu) => { const f = path.join(racineEssai, nom); fs.writeFileSync(f, contenu, 'utf8'); return f; };
    const juste = ecrire('juste.html', hote);
    const edite = ecrire('edite.html', hote.replace('/assets/table-filters.css', '/edite/assets/table-filters.css').replace('/assets/table-filters.js', '/edite/assets/table-filters.js'));
    const auteur = ecrire('auteur.html', hote.replace('/assets/table-filters.css', '/auteur/assets/feuille-auteur.css').replace(/<script src="[^"]*"><\/script>\n?/, ''));
    const faute = ecrire('faute.html', hote.replace('</head>', '<style>.mien { background: transparent; border: 0; }</style></head>').replace('<button type="button"', '<button type="button" class="mien"'));
    const jouer = (f, racine = racineEssai) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), f, '--oracle', 'declencheurs', '--contrat-runner', '--origine', origine, '--json-only'],
        { encoding: 'utf8', env: { ...process.env, FORGE_SKILLS_INSTALLES: racine } });
      let json = null; try { json = JSON.parse((r.stdout || '').trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, verifies: (json?.socle_exempte?.verifies || []).map(b => b.nom), declares: json?.socle_exempte?.declares || [] };
    };
    const de3 = liste => (liste || []).some(f => f.regle === 'DE3');
    const sansSocle = jouer(juste, path.join(racineEssai, 'vide'));
    ligne(sansSocle.code === 1 && sansSocle.json?.verdict === 'FAIL' && de3(sansSocle.json?.findings) && sansSocle.verifies.length === 0,
      `témoin · socle introuvable sur le poste : le composant servi n'est reconnu de personne, DE3 reste à l'auteur, FAIL exit 1 — l'état d'avant (obtenu ${sansSocle.json?.verdict}, exit ${sansSocle.code}, reconnus ${sansSocle.verifies.length})`);
    const v = jouer(juste);
    ligne(v.code === 0 && v.json?.verdict === 'PASS' && !de3(v.json?.findings) && v.declares.length === 0,
      `sens vert · feuille et script du socle servis tels quels : PASS exit 0, plus de fantôme à l'auteur (obtenu ${v.json?.verdict}, exit ${v.code}, DE3 à l'auteur ${de3(v.json?.findings)})`);
    ligne(v.verifies.includes('table-filters.css') && v.verifies.includes('table-filters.js') && de3(v.json?.socle_exempte?.findings),
      `sens vert · les deux composants sont reconnus à leur contenu et le constat est RENDU dans socle_exempte, pas effacé (reconnus ${v.verifies.join(', ')})`);
    ligne((v.json?.non_juge || []).some(n => /reconnus à leur CONTENU/.test(n)),
      'sens vert · le non_juge dit que la reconnaissance se fait au contenu et non au sceau');
    const e = jouer(edite);
    ligne(e.code === 1 && e.json?.verdict === 'FAIL' && de3(e.json?.findings) && e.verifies.length === 0
      && e.declares.some(b => b.nom === 'table-filters.css' && /différent de la source/.test(b.raison)) && e.declares.some(b => b.nom === 'table-filters.js' && /différent de la source/.test(b.raison)),
      `sens rouge · feuille et script du socle servis ÉDITÉS sous le même nom : rien d'exempté, FAIL exit 1, les deux déclarés « différent de la source » (obtenu ${e.json?.verdict}, exit ${e.code}, reconnus ${e.verifies.length}, déclarés ${e.declares.length})`);
    const a = jouer(auteur);
    ligne(a.code === 1 && a.json?.verdict === 'FAIL' && de3(a.json?.findings) && a.verifies.length === 0 && a.declares.length === 0,
      `sens rouge · la même règle dans une feuille de l'auteur, sous un autre nom : jugée comme le CSS de l'auteur, FAIL exit 1 (obtenu ${a.json?.verdict}, exit ${a.code}, reconnus ${a.verifies.length})`);
    const f = jouer(faute);
    ligne(f.code === 1 && f.json?.verdict === 'FAIL' && de3(f.json?.findings) && f.verifies.includes('table-filters.css'),
      `sens rouge · un bouton fantôme de l'AUTEUR sur une page dont le composant est reconnu : reste à l'auteur, FAIL exit 1 (obtenu ${f.json?.verdict}, exit ${f.code}, composant reconnu ${f.verifies.includes('table-filters.css')})`);
  } finally {
    if (serveur) serveur.kill();
    fs.rmSync(racineEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2627 (lot Produit-82 du 10/11/2026, récidive de TF-2430) — DE3 NE PREND PLUS UNE RÈGLE À SÉLECTEUR DESCENDANT POUR UNE RÈGLE DE TOUTE LA PAGE.
// `.tf-actions button { background: none; border: none }` s'appariait à chaque bouton de la page (seul le dernier compound était confronté) :
// DE3 refusait sept écrans d'un portail pour des boutons posés hors de `.tf-actions`, PASS sans la feuille du composant, FAIL avec. L'oracle
// juge maintenant sur la cascade du sélecteur ENTIER (declarationsEnCascade). Sens vert : le bouton hors du conteneur reste un bouton natif,
// avec la règle écrite dans la page, avec la feuille passée par --tokens, et sans elle ; sens rouge : le même bouton posé DANS le conteneur
// est un fantôme, la règle seule le rend tel, et l'unique accès fantôme reste refusé.
{
  console.log(String.fromCharCode(10) + 'oracle-declencheurs DE3 (TF-2627) — la règle à sélecteur descendant ne vaut que dans son conteneur');
  const atelier = fs.mkdtempSync(path.join(os.tmpdir(), 'declencheurs-de3-'));
  try {
    const REGLE = '  .tf-actions button { font: inherit; background: none; border: none; cursor: pointer; }\n';
    const feuille = path.join(atelier, 'table-filters.css');
    fs.writeFileSync(feuille, REGLE.trim() + '\n', 'utf8');
    const lire = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    const verte = fx('declencheurs-de3-descendant-verte.html'), rouge = fx('declencheurs-de3-descendant-rouge.html');
    const sansRegle = (src, nom) => {
      if (!src.includes(REGLE)) throw new Error(`la règle du composant est introuvable dans ${nom}`);
      const f = path.join(atelier, nom); fs.writeFileSync(f, src.replace(REGLE, ''), 'utf8'); return f;
    };
    const jouerDe = (f, ...plus) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-declencheurs.mjs'), f, ...plus, '--json-only'], { encoding: 'utf8' });
      let json = null; try { json = JSON.parse((r.stdout || '').trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, natures: (json?.registre || []).map(x => x.nature), de3: (json?.findings || []).some(x => x.regle === 'DE3') };
    };
    const vInline = jouerDe(verte);
    ligne(vInline.code === 0 && vInline.json?.verdict === 'PASS' && !vInline.de3 && vInline.natures.includes('bouton-natif') && !vInline.natures.includes('bouton-fantome'),
      `sens vert · règle \`.tf-actions button\` écrite dans la page, bouton HORS de .tf-actions : bouton natif, PASS exit 0, pas de DE3 (obtenu ${vInline.json?.verdict}, exit ${vInline.code}, natures ${vInline.natures.join(', ')})`);
    const vSans = jouerDe(sansRegle(lire(verte), 'verte-sans-feuille.html'));
    const vFeuille = jouerDe(path.join(atelier, 'verte-sans-feuille.html'), '--tokens', feuille);
    ligne(vSans.code === 0 && vFeuille.code === 0 && !vSans.de3 && !vFeuille.de3 && vSans.json?.verdict === 'PASS' && vFeuille.json?.verdict === 'PASS',
      `sens vert · le même écran sans la feuille du composant, puis avec elle (--tokens) : PASS aux deux, comme sur le portail (obtenu ${vSans.json?.verdict}/${vFeuille.json?.verdict}, exit ${vSans.code}/${vFeuille.code})`);
    const rInline = jouerDe(rouge);
    ligne(rInline.code === 1 && rInline.json?.verdict === 'FAIL' && rInline.de3 && rInline.natures.join() === 'bouton-fantome',
      `sens rouge · le même bouton posé DANS .tf-actions est un fantôme, unique accès : FAIL exit 1, DE3 (obtenu ${rInline.json?.verdict}, exit ${rInline.code}, natures ${rInline.natures.join(', ')})`);
    const rSans = jouerDe(sansRegle(lire(rouge), 'rouge-sans-regle.html'));
    const rFeuille = jouerDe(path.join(atelier, 'rouge-sans-regle.html'), '--tokens', feuille);
    ligne(rSans.code === 0 && rSans.json?.verdict === 'PASS' && !rSans.de3 && rFeuille.code === 1 && rFeuille.de3,
      `sens rouge · la règle est bien ce qui rend le bouton fantôme : sans elle PASS, avec la feuille passée par --tokens FAIL DE3 (obtenu ${rSans.json?.verdict}/${rFeuille.json?.verdict})`);
    ligne((vInline.json?.non_juge || []).some(n => /cascade du navigateur, reproduite et non exécutée/.test(n)),
      'sens vert · le non_juge dit que la cascade est reproduite, non exécutée, et ce qui reste hors champ');
  } finally {
    fs.rmSync(atelier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1904 (étude 20261019i, mesuré le 19/10/2026) — une page jetable de 9 lignes portant une
// boucle infinie de 40 s, une animation JavaScript de 1,2 s et une révocation reduced-motion qui
// ne couvre qu'un des deux éléments animés rendait PASS, exit 0, sans une alerte. R11, R12 et
// R13 sont des AVERTISSEMENTS : elles ne rougissent aucun livrable existant. Les trois paires de
// fixtures ne passent donc pas par CAS (la rouge y doit FAIL, exit 1) : ici la rouge doit rester
// PASS, exit 0, avec UN avertissement de SA règle et aucune des deux autres.
{
  console.log(String.fromCharCode(10) + 'oracle-motion R11–R13 (TF-1904) — avertissements, deux sens, aucun livrable rougi');
  const NEUVES = ['R11', 'R12', 'R13'];
  const jouer = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-motion.mjs'), f, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: j?.findings || [] };
  };
  const paires = [
    ['R11', 'motion-boucle-verte.html', 'motion-boucle-rouge.html'],
    ['R12', 'motion-js-verte.html', 'motion-js-rouge.html'],
    ['R13', 'motion-couverture-verte.html', 'motion-couverture-rouge.html'],
  ];
  for (const [regle, verte, rouge] of paires) {
    const v = jouer(fx(verte)), r = jouer(fx(rouge));
    ligne(v.code === 0 && v.verdict === 'PASS' && !v.f.some(x => NEUVES.includes(x.regle)),
      `${regle} · sens vert : ${verte} sans aucun avertissement R11–R13 (exit ${v.code}, ${v.verdict})`);
    const siennes = r.f.filter(x => x.regle === regle);
    ligne(r.code === 0 && r.verdict === 'PASS' && siennes.length > 0 && siennes.every(x => x.sev === 'avertissement'),
      `${regle} · sens rouge : ${rouge} lève ${regle} en avertissement SANS rougir la page (exit ${r.code}, ${r.verdict}, ×${siennes.length})`);
    const autres = r.f.filter(x => NEUVES.includes(x.regle) && x.regle !== regle);
    ligne(autres.length === 0, `${regle} · sens rouge : pour la bonne raison, aucune des deux autres règles neuves (obtenu ×${autres.length})`);
  }
  // Le cas mesuré par l'étude, tel quel : les trois défauts sur UNE page, aucun refus, trois avertissements.
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-r11-r13-'));
  try {
    const page = path.join(dossier, 'mesure-etude.html');
    fs.writeFileSync(page, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Mesure</title><style>'
      + '@keyframes t { to { transform: rotate(360deg); } } @keyframes d { to { transform: translateX(-9px); } }'
      + '.tourniquet { animation: t 2s linear infinite; } .derive { animation: d 40s linear infinite; }'
      + '@media (prefers-reduced-motion: reduce) { .tourniquet { animation: none; } }'
      + '</style></head><body><h1>Mesure</h1><div class="tourniquet">a</div><div class="derive">b</div>'
      + '<script>Motion.animate(".derive", { opacity: [0, 1] }, { duration: 1.2 });</script></body></html>', 'utf8');
    const m = jouer(page);
    const vues = new Set(m.f.filter(x => x.sev === 'avertissement').map(x => x.regle));
    ligne(m.code === 0 && m.verdict === 'PASS' && NEUVES.every(x => vues.has(x)),
      `mesure de l'étude 20261019i · boucle de 40 s + animate(1,2 s) + révocation partielle : PASS exit 0, R11 R12 R13 signalées (exit ${m.code}, ${[...vues].filter(x => NEUVES.includes(x)).join(' ')})`);
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-1911 (étude 20261019e, mesuré le 19/10/2026) — sur une page témoin à 14 défauts tirés de cinq
// skills de design tiers, 12 passaient tous les oracles de la forge sans alerte. Sept règles
// statiques en sont extraites (voie taste-skill : attribution `regles-importees-vercel-emil.md`),
// en AVERTISSEMENT, chacune dans l'oracle qui juge déjà son domaine. Comme R11–R13, elles ne
// passent pas par CAS (la rouge y doit FAIL) : la verte doit rester sans la règle, la rouge doit
// rester PASS, exit 0, avec un avertissement de SA règle et aucune des autres règles neuves du
// même oracle (la bonne raison).
{
  console.log(String.fromCharCode(10) + 'sept règles extraites de skills tiers (TF-1911) — avertissements, deux sens, aucun livrable rougi');
  const NEUVES_PAR_ORACLE = {
    'oracle-declencheurs.mjs': ['DE4'], 'oracle-saisie.mjs': ['SA8'], 'oracle-mobile.mjs': ['M10', 'M11'],
    'oracle-surcouche.mjs': ['SC5'], 'oracle-images.mjs': ['I8'], 'oracle-motion.mjs': ['R11', 'R12', 'R13', 'R14'],
  };
  const jouer = (oracle, f) => {
    const r = spawnSync(process.execPath, [path.join(ici, oracle), f, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: j?.findings || [] };
  };
  const regles = [
    ['DE4', 'oracle-declencheurs.mjs', 'declencheurs-de4'],
    ['SA8', 'oracle-saisie.mjs', 'saisie-sa8'],
    ['M10', 'oracle-mobile.mjs', 'mobile-m10'],
    ['M11', 'oracle-mobile.mjs', 'mobile-m11'],
    ['SC5', 'oracle-surcouche.mjs', 'surcouche-sc5'],
    ['I8', 'oracle-images.mjs', 'images-i8'],
    ['R14', 'oracle-motion.mjs', 'motion-appui'],
  ];
  for (const [regle, oracle, base] of regles) {
    const neuves = NEUVES_PAR_ORACLE[oracle];
    const v = jouer(oracle, fx(`${base}-verte.html`)), r = jouer(oracle, fx(`${base}-rouge.html`));
    ligne(v.code === 0 && v.verdict === 'PASS' && !v.f.some(x => neuves.includes(x.regle)),
      `${regle} · sens vert : ${base}-verte.html sans aucun avertissement de ${neuves.join('/')} (exit ${v.code}, ${v.verdict})`);
    const siennes = r.f.filter(x => x.regle === regle);
    ligne(r.code === 0 && r.verdict === 'PASS' && siennes.length > 0 && siennes.every(x => x.sev === 'avertissement'),
      `${regle} · sens rouge : ${base}-rouge.html lève ${regle} en avertissement SANS rougir la page (exit ${r.code}, ${r.verdict}, ×${siennes.length})`);
    const autres = r.f.filter(x => neuves.includes(x.regle) && x.regle !== regle);
    ligne(autres.length === 0, `${regle} · sens rouge : pour la bonne raison, aucune autre règle neuve de ${oracle} (obtenu ×${autres.length})`);
  }
}

// Essai unslop du 09/11/2026 — deux signes de « unslop » (Damir Sokolovsky, CC BY 4.0, attribution
// `regles-importees-unslop.md`) entrent dans oracle-slop en AVERTISSEMENT : S11 halo coloré, S12 forme
// floue. Même contrat que le bloc TF-1911 : la verte reste sans S11 ni S12, la rouge reste PASS, exit 0,
// avec un avertissement de SA règle seulement.
{
  console.log(String.fromCharCode(10) + 'oracle-slop S11 et S12 (essai unslop du 09/11/2026) — avertissements, deux sens, aucun livrable rougi');
  const NEUVES = ['S11', 'S12'];
  const jouer = (f) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-slop.mjs'), f, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: j?.findings || [] };
  };
  for (const [regle, base, attendus] of [['S11', 'slop-s11', 4], ['S12', 'slop-s12', 2]]) {
    const v = jouer(fx(`${base}-verte.html`)), r = jouer(fx(`${base}-rouge.html`));
    ligne(v.code === 0 && v.verdict === 'PASS' && !v.f.some(x => NEUVES.includes(x.regle)),
      `${regle} · sens vert : ${base}-verte.html sans S11 ni S12 (ombre décalée, anneau de focus, inset, gris, variable ; backdrop-filter, flou léger) (exit ${v.code}, ${v.verdict})`);
    const siennes = r.f.filter(x => x.regle === regle);
    ligne(r.code === 0 && r.verdict === 'PASS' && siennes.length === attendus && siennes.every(x => x.sev === 'avertissement'),
      `${regle} · sens rouge : ${base}-rouge.html lève ${attendus} ${regle} en avertissement SANS rougir la page (exit ${r.code}, ${r.verdict}, ×${siennes.length})`);
    const autres = r.f.filter(x => NEUVES.includes(x.regle) && x.regle !== regle);
    ligne(autres.length === 0, `${regle} · sens rouge : pour la bonne raison, aucune autre règle neuve (obtenu ×${autres.length})`);
  }
}

// TF-2701 (22/11/2026) — S6 refuse les bons signes, pas toute la plage. La table ci-dessus joue la verte et la rouge ;
// ce bloc dit QUELS signes la rouge fait refuser : « ↔ » suivi de U+FE0F, « ➡ » suivi de U+FE0F, « ™ » suivi de U+FE0F
// et 🚀, jamais la flèche « ← » nue de la même page. Une exemption qui s'étendrait à la page entière passerait la verte
// et la rouge d'en haut sans que rien ne le dise.
{
  console.log(String.fromCharCode(10) + 'oracle-slop S6 (TF-2701) — flèche typographique nue admise, emoji explicite refusé');
  const r = spawnSync(process.execPath, [path.join(ici, 'oracle-slop.mjs'), fx('slop-s6-rouge.html'), '--json-only'], { encoding: 'utf8' });
  let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
  const refuses = (j?.findings || []).filter(x => x.regle === 'S6').map(x => /« (.+) »/.exec(x.msg)?.[1]).sort();
  const attendus = ['↔', '➡', '™', '\u{1F680}'].sort();
  ligne(JSON.stringify(refuses) === JSON.stringify(attendus),
    `S6 · rouge : refuse exactement ↔ ➡ ™ 🚀 (obtenu ${refuses.join(' ')}), jamais la flèche « ← » nue`);
}

// TF-2708 (22/11/2026) — R9 refuse les bons tokens, pas tous. La table ci-dessus joue la verte et la rouge ; ce bloc dit
// QUELS tokens la rouge fait refuser : --duration-tampon (consommé par une transition) et --duration-orphelin (consommé
// par rien), jamais --duration-reveal (consommé par une animation), que la verte exempte avec un constat d'information.
{
  console.log(String.fromCharCode(10) + 'oracle-motion R9 (TF-2708) — token d\'animation exempté, token de transition ou orphelin refusé');
  const jouer = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-motion.mjs'), f, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return j?.findings || [];
  };
  const nom = x => /token --([\w-]+)/.exec(x.msg)?.[1];
  const refuses = jouer(fx('motion-reveal-rouge.html')).filter(x => x.regle === 'R9' && x.sev === 'majeur').map(nom).sort();
  ligne(JSON.stringify(refuses) === JSON.stringify(['duration-orphelin', 'duration-tampon']),
    `R9 · rouge : refuse duration-tampon et duration-orphelin, jamais duration-reveal (obtenu ${refuses.join(' ')})`);
  const exemptes = jouer(fx('motion-reveal-verte.html')).filter(x => x.regle === 'R9' && x.sev === 'info').map(nom).sort();
  ligne(JSON.stringify(exemptes) === JSON.stringify(['duration-reveal', 'duration-tampon']),
    `R9 · verte : exempte duration-reveal et duration-tampon avec un constat d'information (obtenu ${exemptes.join(' ')})`);
}

// TF-2790 (22/11/2026) — LA BOUCLE EST UN CÂBLAGE, EN CINQ FORMES, ET AUCUNE BOUCLE N'EST CRUE SUR PAROLE.
// La table ci-dessus joue la forme forEach (verte) et une boucle sans écouteur (rouge). Ce bloc joue les autres formes
// par réécriture de la boucle de la verte : Array.from, for…of sur la sélection, alias + forEach avec onclick, alias
// spread + for…of à accolades — toutes PASS ; puis deux boucles qui ne câblent rien (sélecteur d'un autre bouton,
// boucle sans écouteur suivie d'un écouteur voisin hors de son corps) — toutes FAIL par B-T2.
{
  console.log(String.fromCharCode(10) + 'oracle-bascule B-T2 (TF-2790) — bascule câblée par boucle : cinq formes reconnues, deux refus conservés');
  const verte = fs.readFileSync(fx('bascule-boucle-verte.html'), 'utf8').replace(/\r\n/g, '\n');
  const debut = verte.indexOf('    // Un ecouteur par bouton');
  const fin = verte.indexOf('  </script>');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'bascule-boucle-'));
  const pose = "    function basculer() { appliquer(racine.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'); }\n";
  const variantes = [
    ['Array.from + forEach', true, "Array.from(document.querySelectorAll('.theme-toggle')).forEach((b) => b.addEventListener('click', basculer));\n"],
    ['for…of sur la sélection', true, "for (const b of document.querySelectorAll('[data-theme-toggle]')) b.addEventListener('click', basculer);\n"],
    ['alias + forEach + onclick', true, "const boutons = document.querySelectorAll('.theme-toggle');\n    boutons.forEach((b) => { b.onclick = basculer; });\n"],
    ['alias spread + for…of à accolades', true, "const boutons = [...document.querySelectorAll('[data-theme-toggle]')];\n    for (const b of boutons) { b.addEventListener('click', basculer); }\n"],
    ['sélecteur d\'un autre bouton', false, "document.querySelectorAll('.panneau-toggle').forEach((b) => b.addEventListener('click', basculer));\n"],
    ['boucle sans écouteur, écouteur voisin hors de son corps', false, "for (const b of document.querySelectorAll('[data-theme-toggle]')) b.setAttribute('aria-pressed', 'false');\n    document.querySelector('.accroche').addEventListener('click', basculer);\n"],
  ];
  try {
    for (const [nom, attendue, code] of variantes) {
      const page = path.join(dossier, 'v.html');
      fs.writeFileSync(page, verte.slice(0, debut) + pose + '    ' + code + verte.slice(fin), 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-bascule.mjs'), page, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      const bt2 = (j?.findings || []).some(x => x.regle === 'B-T2');
      ligne(attendue ? (r.status === 0 && j?.verdict === 'PASS') : (r.status === 1 && j?.verdict === 'FAIL' && bt2),
        `B-T2 · ${nom} : ${attendue ? 'PASS' : 'FAIL par B-T2'} (obtenu ${j?.verdict}, exit ${r.status}${bt2 ? ', B-T2' : ''})`);
    }
  } finally {
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2810, TF-2811 (constats du 14/11/2026, factory-digit-ai-fr) — oracle-motion ET oracle-bascule SUIVENT LES FEUILLES LOCALES LIÉES.
// Une page qui charge son mouvement ou sa palette sombre par <link> rendait un verdict vide (motion : SKIP « aucun mouvement ») ou faux
// (bascule : B-T4 « palette sombre absente »). Sens vert : la page liée à une feuille saine PASSE, les feuilles lues sont dites. Sens rouge :
// le défaut qui vit dans la feuille liée est vu (FAIL pour la bonne raison), comme sur la feuille seule. Sens indéterminé : une feuille locale
// introuvable rend NON_MESURE (SKIP exit 2), jamais un PASS ni un bloquant. Une durée de cycle portée par une propriété personnalisée se résout ;
// celle qu'aucune déclaration ne résout est NON_MESURE en avertissement, jamais « sans écart ».
{
  console.log(String.fromCharCode(10) + 'oracle-motion et oracle-bascule — feuilles locales liées suivies, NON_MESURE dit (TF-2810, TF-2811)');
  const jouer = (oracle, f, ...a) => {
    const r = spawnSync(process.execPath, [path.join(ici, oracle), f, ...a, '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: j?.findings || [], nj: j?.non_juge || [] };
  };
  const regles = (r, sev) => [...new Set(r.f.filter(x => x.sev === sev).map(x => x.regle))].sort().join(' ');
  // oracle-motion
  const mv = jouer('oracle-motion.mjs', fx('motion-feuille-liee-verte.html'));
  ligne(mv.code === 0 && mv.verdict === 'PASS' && !regles(mv, 'majeur') && mv.f.some(x => x.regle === 'R0' && x.sev === 'info' && /motion-feuille-liee-verte\.css/.test(x.msg))
    && !mv.nj.some(n => /^R9 SANS OBJET/.test(n)),
    `motion · sens vert : la page liée à sa feuille PASSE, la feuille lue est dite (R0) et ses tokens sont lus, R9 n'est pas « sans objet » (obtenu ${mv.verdict}, exit ${mv.code})`);
  const mr = jouer('oracle-motion.mjs', fx('motion-feuille-liee-rouge.html'));
  const seule = jouer('oracle-motion.mjs', fx('motion-feuille-liee-rouge.css'));
  ligne(mr.code === 1 && mr.verdict === 'FAIL' && regles(mr, 'majeur') === 'R1 R10 R4',
    `motion · sens rouge : le mouvement hors bornes de la feuille liée est vu, R1 R4 R10 en majeur, pour la bonne raison (obtenu ${mr.verdict}, exit ${mr.code}, ${regles(mr, 'majeur')})`);
  ligne(seule.code === 1 && regles(seule, 'majeur') === regles(mr, 'majeur'),
    `motion · la page liée rend les mêmes refus que la feuille jugée seule (feuille seule : ${regles(seule, 'majeur')})`);
  const mi = jouer('oracle-motion.mjs', fx('motion-feuille-introuvable.html'));
  ligne(mi.code === 2 && mi.verdict === 'SKIP' && mi.f.some(x => x.regle === 'R0' && x.sev === 'avertissement' && /NON_MESURE/.test(x.msg)) && /^NON_MESURE/.test(mi.nj[0] || ''),
    `motion · sens indéterminé : une feuille locale liée introuvable rend SKIP exit 2 NON_MESURE, jamais « aucun mouvement » (obtenu ${mi.verdict}, exit ${mi.code})`);
  const pr = jouer('oracle-motion.mjs', fx('motion-boucle-propriete-rouge.html'));
  const pv = jouer('oracle-motion.mjs', fx('motion-boucle-propriete-verte.html'));
  ligne(pr.code === 0 && pr.verdict === 'PASS' && pr.f.some(x => x.regle === 'R11' && x.sev === 'avertissement' && /40 s/.test(x.msg) && !/NON_MESURE/.test(x.msg)),
    `motion · R11 sens rouge : un cycle de 40 s porté par --cycle-phase est résolu et signalé (obtenu ${regles(pr, 'avertissement') || 'rien'})`);
  ligne(pv.code === 0 && pv.verdict === 'PASS' && !pv.f.some(x => x.regle === 'R11'),
    `motion · R11 sens vert : le même montage à 3 s ne lève rien (obtenu ${regles(pv, 'avertissement') || 'rien'})`);
  const pi = jouer('oracle-motion.mjs', fx('motion-boucle-inconnue.html'));
  ligne(pi.code === 0 && pi.f.some(x => x.regle === 'R11' && x.sev === 'avertissement' && /NON_MESURE/.test(x.msg)) && pi.nj.some(n => /^R11 NON_MESURE/.test(n))
    && !pi.f.some(x => /sans écart/.test(x.msg)),
    `motion · R11 indéterminé : une durée qu'aucune propriété ne résout est NON_MESURE en avertissement et au non_juge, jamais « sans écart » (obtenu ${regles(pi, 'avertissement') || 'rien'})`);
  // oracle-bascule
  const bv = jouer('oracle-bascule.mjs', fx('bascule-feuille-liee-verte.html'));
  ligne(bv.code === 0 && bv.verdict === 'PASS' && bv.f.some(x => /feuilles liées lues : bascule-feuille-liee-jetons\.css/.test(x.msg)),
    `bascule · sens vert : la palette sombre d'une feuille liée est lue, B-T4 PASSE et la feuille est dite (obtenu ${bv.verdict}, exit ${bv.code})`);
  const br = jouer('oracle-bascule.mjs', fx('bascule-feuille-liee-rouge.html'));
  ligne(br.code === 1 && br.verdict === 'FAIL' && br.f.some(x => x.regle === 'B-T4' && x.sev === 'bloquant' && /--green-line/.test(x.msg) && /absent du thème sombre/.test(x.msg)),
    `bascule · sens rouge : un jeton clair sans contrepartie sombre dans la feuille liée est refusé par B-T4, pas « palette absente » (obtenu ${br.verdict}, exit ${br.code})`);
  const bi = jouer('oracle-bascule.mjs', fx('bascule-feuille-introuvable.html'));
  ligne(bi.code === 2 && bi.verdict === 'SKIP' && bi.f.some(x => x.regle === 'B-T4' && x.sev === 'avertissement' && /NON_MESURE/.test(x.msg)) && !bi.f.some(x => x.sev === 'bloquant'),
    `bascule · sens indéterminé : une feuille de jetons locale introuvable rend B-T4 NON_MESURE (SKIP exit 2), jamais un bloquant (obtenu ${bi.verdict}, exit ${bi.code})`);
  const sans = jouer('oracle-bascule.mjs', fx('bascule-jetons-externes.html'));
  const avec = jouer('oracle-bascule.mjs', fx('bascule-jetons-externes.html'), '--tokens', fx('bascule-feuille-liee-jetons.css'));
  ligne(sans.code === 1 && sans.f.some(x => x.regle === 'B-T4' && x.sev === 'bloquant') && avec.code === 0 && avec.verdict === 'PASS',
    `bascule · --tokens : la palette sombre du fichier de jetons est lue (sans : ${sans.verdict}, avec : ${avec.verdict})`);
  // le point d'entrée : --tokens et le dossier de la page sont transmis aux deux juges (le cas du constat : banc.html + --tokens tokens-b.css)
  const entree = (page, ...a) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, ...a, '--contrat-runner', '--json-only'], { encoding: 'utf8' });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: j?.findings || [] };
  };
  const eSans = entree(fx('bascule-jetons-externes.html'), '--oracle', 'bascule');
  const eAvec = entree(fx('bascule-jetons-externes.html'), '--oracle', 'bascule', '--tokens', fx('bascule-feuille-liee-jetons.css'));
  ligne(eSans.code === 1 && eAvec.code === 0 && eAvec.verdict === 'PASS',
    `run-oracles-design · --tokens atteint oracle-bascule : B-T4 bloquant sans le fichier, PASS avec (sans : exit ${eSans.code}, avec : exit ${eAvec.code})`);
  const eLiee = entree(fx('bascule-feuille-liee-verte.html'), '--oracle', 'bascule');
  const eMotion = entree(fx('motion-feuille-liee-rouge.html'), '--oracle', 'motion');
  ligne(eLiee.code === 0 && eMotion.code === 1,
    `run-oracles-design · le point d'entrée rend les mêmes verdicts que les oracles directs sur une feuille liée (bascule exit ${eLiee.code}, motion exit ${eMotion.code})`);
  const agrege = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-feuille-liee-verte.html'), '--json-only'], { encoding: 'utf8' });
  let ja = null; try { ja = JSON.parse(agrege.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
  ligne((ja?.non_juge || []).some(n => /feuille\(s\) liée\(s\) locale\(s\) lue\(s\).*SEULEMENT.*NON MESURÉ pour ces juges/.test(n)),
    'run-oracles-design · les juges de feuille qui ne suivent pas les liens sont dits NON MESURÉS au non_juge de l\'agrégat');
}

// TF-3075 (RT-139 de Produit-82, 05/12/2026) — oracle-bascule NE JUGE PAS UNE CAPTURE SANS SCRIPTS SUR SON CÂBLAGE, ET SE JOUE SUR LA PAGE SERVIE.
// Une capture dont les scripts avaient été ôtés rendait B-T2 et B-T3 en bloquant, pour une bascule qui marche une fois servie. Sens vert : la
// capture sans aucun script, jouée avec --capture, rend PASS avec B-T2 et B-T3 dites NON JUGÉES (jamais « sans écart »), et la page servie
// dont la bascule est câblée (scripts inline, ou script externe de la même origine) rend PASS. Sens rouge, le vrai positif conservé : la même
// capture jouée SANS l'option reste FAIL (B-T2, B-T3), une page qui porte des scripts sans écouteur reste FAIL même avec --capture, et la
// page SERVIE sans écouteur reste FAIL en B-T2, jugée seule comme par le lanceur (--instance). Une instance illisible ou hors de la boucle
// locale rend SKIP motivé exit 2, jamais un PASS. Les lectures de la page servie sortent à 0 : le plantage libuv de deux `fetch` suivis d'un
// `process.exit` (exit 127) est écarté par `Connection: close`.
{
  console.log(String.fromCharCode(10) + 'oracle-bascule (TF-3075) — capture sans scripts non jugée, page servie jouée, vrai positif conservé');
  const http = await import('node:http');
  const brut = argv => new Promise(resolve => {
    const p = spawn(process.execPath, argv, { env: process.env });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => { let json = null; try { json = JSON.parse(out.trim()); } catch { /* illisible : la ligne le dira */ } resolve({ code, json, err }); });
  });
  const jouer = (script, ...a) => brut([path.join(ici, script), ...a, '--json-only']);
  const durs = j => (j?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur').map(f => f.regle).sort().join(' ');
  const avert = (j, r) => (j?.findings || []).some(f => f.sev === 'avertissement' && f.regle === r);
  const capture = fx('bascule-capture-sans-scripts.html');
  // la page verte, servie telle quelle, puis avec ses scripts sortis dans /app.js ; la rouge telle quelle
  const verte = fs.readFileSync(fx('bascule-verte.html'), 'utf8');
  const blocs = [...verte.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(b => b[1]);
  const externe = verte.replace(/<script>[\s\S]*?<\/script>\r?\n?/g, '').replace('</body>', '<script src="/app.js"></script></body>');
  const pages = { '/verte': verte, '/rouge': fs.readFileSync(fx('bascule-rouge.html'), 'utf8'), '/externe': externe };
  const serveur = http.createServer((q, r) => {
    if (pages[q.url]) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(pages[q.url]); }
    else if (q.url === '/etat-404') { r.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }); r.end(verte); }
    else if (q.url === '/app.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(blocs.join('\n')); }
    else { r.writeHead(404); r.end('absent'); }
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${serveur.address().port}`;
  try {
    // ── la capture, dans les deux sens ──
    const cV = await jouer('oracle-bascule.mjs', capture, '--capture');
    ligne(cV.code === 0 && cV.json?.verdict === 'PASS' && durs(cV.json) === '' && avert(cV.json, 'B-T2') && avert(cV.json, 'B-T3')
      && (cV.json?.non_juge || []).some(n => /^B-T2 non jugée : capture sans aucun script/.test(n)) && (cV.json?.non_juge || []).some(n => /^B-T3 non jugée/.test(n))
      && !(cV.json?.findings || []).some(f => /sans écart/.test(f.msg)),
      `capture · sens vert : sans aucun script, avec --capture, PASS exit 0, B-T2 et B-T3 dites non jugées en avertissement et au non_juge, jamais « sans écart » (obtenu ${cV.json?.verdict}, exit ${cV.code})`);
    const cR = await jouer('oracle-bascule.mjs', capture);
    ligne(cR.code === 1 && cR.json?.verdict === 'FAIL' && durs(cR.json) === 'B-T2 B-T3',
      `capture · sens rouge : la MÊME page sans l'option reste FAIL exit 1 par B-T2 et B-T3 (obtenu ${cR.json?.verdict}, exit ${cR.code}, ${durs(cR.json)})`);
    const cS = await jouer('oracle-bascule.mjs', fx('bascule-rouge.html'), '--capture');
    ligne(cS.code === 1 && cS.json?.verdict === 'FAIL' && durs(cS.json) === 'B-T2' && (cS.json?.non_juge || []).some(n => /^--capture sans effet/.test(n)),
      `capture · vrai positif conservé : une page qui porte des scripts sans écouteur reste FAIL par B-T2 avec --capture, et le dit (obtenu ${cS.json?.verdict}, ${durs(cS.json)})`);
    // B-T1 et B-T4 restent jugées : la capture d'une page sans palette sombre (ses scripts ôtés) reste FAIL par B-T4 seule
    const dossierCapture = fs.mkdtempSync(path.join(os.tmpdir(), 'bascule-capture-'));
    try {
      const sansPalette = path.join(dossierCapture, 'capture-sans-palette.html');
      fs.writeFileSync(sansPalette, fs.readFileSync(fx('bascule-rouge-bt4.html'), 'utf8').replace(/<script>[\s\S]*?<\/script>/g, ''), 'utf8');
      const cB = await jouer('oracle-bascule.mjs', sansPalette, '--capture');
      ligne(cB.code === 1 && durs(cB.json) === 'B-T4' && avert(cB.json, 'B-T2'),
        `capture · B-T4 reste jugée : la capture sans script d'une page sans palette sombre est FAIL par B-T4 seule, B-T2 non jugée (obtenu ${durs(cB.json)})`);
    } finally {
      fs.rmSync(dossierCapture, { recursive: true, force: true, maxRetries: 5 });
    }

    // ── la page servie ──
    const sV = await jouer('oracle-bascule.mjs', `${base}/verte`);
    ligne(sV.code === 0 && sV.json?.verdict === 'PASS' && durs(sV.json) === '',
      `servie · sens vert : la page servie câblée (scripts inline) rend PASS exit 0 (obtenu ${sV.json?.verdict}, exit ${sV.code})`);
    const sX = await jouer('oracle-bascule.mjs', `${base}/externe`);
    ligne(sX.code === 0 && sX.json?.verdict === 'PASS' && (sX.json?.non_juge || []).some(n => /ses scripts et feuilles de la même origine intégrés \(1\)/.test(n)),
      `servie · sens vert : le script externe de la même origine est intégré (1) et la page rend PASS, exit 0 sans plantage de lecture (obtenu ${sX.json?.verdict}, exit ${sX.code}, ${sX.err.trim().slice(0, 60)})`);
    const sR = await jouer('oracle-bascule.mjs', `${base}/rouge`);
    ligne(sR.code === 1 && sR.json?.verdict === 'FAIL' && durs(sR.json) === 'B-T2',
      `servie · sens rouge : la bascule sans écouteur sur la page SERVIE reste FAIL exit 1 par B-T2 (obtenu ${sR.json?.verdict}, exit ${sR.code}, ${durs(sR.json)})`);
    const s404 = await jouer('oracle-bascule.mjs', `${base}/absente`);
    ligne(s404.code === 2 && s404.json?.verdict === 'SKIP' && (s404.json?.non_juge || [])[0]?.startsWith('page servie non jugée') && /répond 404/.test((s404.json?.non_juge || [])[0] || ''),
      `servie · indéterminé : une page qui répond 404 rend SKIP exit 2, motif dit (obtenu ${s404.json?.verdict}, exit ${s404.code})`);
    const sE = await jouer('oracle-bascule.mjs', `${base}/etat-404`, '--statut-attendu', '404');
    const sE0 = await jouer('oracle-bascule.mjs', `${base}/etat-404`);
    const sE2 = await jouer('oracle-bascule.mjs', `${base}/etat-404`, '--statut-attendu', '410');
    ligne(sE.code === 0 && sE.json?.verdict === 'PASS' && sE0.code === 2 && sE0.json?.verdict === 'SKIP' && sE2.code === 2 && sE2.json?.verdict === 'SKIP',
      `servie · --statut-attendu (TF-2432) : un écran 404 annoncé est jugé (PASS), sans l'option ou avec un autre code il reste refusé (SKIP exit 2) (obtenu ${sE.json?.verdict}, ${sE0.json?.verdict}, ${sE2.json?.verdict})`);
    const sT = await jouer('oracle-bascule.mjs', 'http://exemple.invalid/page');
    ligne(sT.code === 2 && sT.json?.verdict === 'SKIP' && /n'est pas une adresse de la boucle locale/.test((sT.json?.non_juge || [])[0] || ''),
      `servie · borne : une adresse hors de la boucle locale rend SKIP exit 2 sans aucun accès réseau (obtenu ${sT.json?.verdict}, exit ${sT.code})`);

    // ── le lanceur : la capture + l'instance servie ──
    const entree = (...a) => brut([path.join(ici, 'run-oracles-design.mjs'), ...a, '--oracle', 'bascule', '--json-only']);
    const dit = r => (r.json?.oracles || []).filter(o => o.oracle === 'oracle-bascule').map(o => `${o.verdict}`).join('+');
    const lV = await entree(capture, '--instance', `${base}/verte`);
    ligne(lV.code === 0 && lV.json?.verdict === 'PASS' && dit(lV) === 'PASS+PASS',
      `lanceur · sens vert : la capture sans scripts et l'instance servie câblée rendent PASS exit 0, la capture jugée puis la page servie (obtenu ${lV.json?.verdict}, exit ${lV.code}, ${dit(lV)})`);
    const lR = await entree(capture, '--instance', `${base}/rouge`);
    ligne(lR.code === 1 && lR.json?.verdict === 'FAIL' && dit(lR) === 'PASS+FAIL',
      `lanceur · sens rouge : l'instance servie sans écouteur refuse (FAIL exit 1) alors que la capture n'est plus accusée (obtenu ${lR.json?.verdict}, exit ${lR.code}, ${dit(lR)})`);
    const lN = await entree(capture);
    ligne(lN.code === 1 && lN.json?.verdict === 'FAIL' && dit(lN) === 'FAIL',
      `lanceur · sans instance rien ne change : la capture sans scripts reste FAIL exit 1 (obtenu ${lN.json?.verdict}, exit ${lN.code}, ${dit(lN)})`);
    const lI = await entree(capture, '--instance', `${base}/absente`);
    ligne(lI.code === 2 && lI.json?.verdict !== 'PASS' && dit(lI) === 'PASS+SKIP',
      `lanceur · indéterminé : une instance illisible n'est jamais un PASS, la bascule reste non jugée (obtenu ${lI.json?.verdict}, exit ${lI.code}, ${dit(lI)})`);
  } finally {
    await new Promise(r => serveur.close(r));
  }
}

// TF-3079 (rapport de l'agent du lot fd3, 05/12/2026) — UN SCRIPT EXTERNE NON LU SUSPEND B-T2 ET B-T3 DANS oracle-bascule, IL NE LES FAIT PAS ÉCHOUER.
// Une page dont le seul script était un <script src> introuvable rendait B-T2 et B-T3 en bloquant, alors que le non_juge disait ce script non lu.
// Sens vert : la page dont le seul script est un <script src> introuvable rend PASS exit 0, B-T2 et B-T3 dites non jugées en avertissement et au
// non_juge (jamais « sans écart »), avec ou sans --capture ; la même chose sur la page SERVIE dont le script répond 404. Sens rouge, le vrai positif
// conservé : une page SANS aucun script reste FAIL (B-T2, B-T3), une page dont les scripts sont lus sans écouteur reste FAIL (B-T2), et B-T4 reste
// jugée quand un script n'est pas lu. Une preuve positive n'est pas perdue : une bascule câblée dont un script externe s'ajoute n'affiche aucune
// règle non jugée.
{
  console.log(String.fromCharCode(10) + 'oracle-bascule (TF-3079) — script externe non lu : B-T2 et B-T3 non jugées, jamais un FAIL ; vrai positif conservé');
  const http = await import('node:http');
  const brut = argv => new Promise(resolve => {
    const p = spawn(process.execPath, argv, { env: process.env });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => { let json = null; try { json = JSON.parse(out.trim()); } catch { /* illisible : la ligne le dira */ } resolve({ code, json, err }); });
  });
  const jouer = (...a) => brut([path.join(ici, 'oracle-bascule.mjs'), ...a, '--json-only']);
  const durs = j => (j?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur').map(f => f.regle).sort().join(' ');
  const avert = (j, r) => (j?.findings || []).some(f => f.sev === 'avertissement' && f.regle === r);
  const nj = (j, re) => (j?.non_juge || []).some(n => re.test(n));
  const lire = nom => fs.readFileSync(fx(nom), 'utf8');
  const externeAjoute = html => html.replace(/(\r?\n)(\s*)<\/body>/, (m, nl, sp) => `${nl}${sp}<script src="/autre-introuvable.js"></script>${nl}${sp}</body>`);
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'bascule-externe-'));
  const verte = lire('bascule-verte.html');
  const pageServie = { '/introuvable': lire('bascule-script-externe-introuvable.html') };    // son script, app-introuvable.js, répond 404 à l'origine servie
  const serveur = http.createServer((q, r) => {
    if (pageServie[q.url]) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(pageServie[q.url]); }
    else { r.writeHead(404); r.end('absent'); }
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${serveur.address().port}`;
  try {
    // ── sens vert : le script externe introuvable ──
    const externe = fx('bascule-script-externe-introuvable.html');
    const eV = await jouer(externe);
    ligne(eV.code === 0 && eV.json?.verdict === 'PASS' && durs(eV.json) === '' && avert(eV.json, 'B-T2') && avert(eV.json, 'B-T3')
      && nj(eV.json, /^B-T2 non jugée : script externe non lu/) && nj(eV.json, /^B-T3 non jugée : script externe non lu/)
      && !(eV.json?.findings || []).some(f => /sans écart/.test(f.msg)),
      `script externe · sens vert : le seul script est un <script src> introuvable, PASS exit 0, B-T2 et B-T3 dites non jugées en avertissement et au non_juge, jamais « sans écart » (obtenu ${eV.json?.verdict}, exit ${eV.code}, ${durs(eV.json) || 'aucune dure'})`);
    const eM = await brut([path.join(ici, 'oracle-bascule.mjs'), externe]);    // sans --json-only : le message de verdict sort sur stderr
    ligne(/B-T1, B-T4 sans écart ; B-T2 et B-T3 non jugées \(script externe non lu, TF-3079\)/.test(eM.err),
      `script externe · le message de PASS cite B-T1 et B-T4 seules comme « sans écart » et dit B-T2 et B-T3 non jugées (obtenu ${eM.err.trim().slice(0, 120)})`);
    const eC = await jouer(externe, '--capture');
    ligne(eC.code === 0 && eC.json?.verdict === 'PASS' && durs(eC.json) === '' && avert(eC.json, 'B-T2') && !nj(eC.json, /^--capture sans effet/),
      `script externe · avec --capture : même verdict, et l'option ne prétend pas que le câblage est « jugé en entier » (obtenu ${eC.json?.verdict}, exit ${eC.code})`);

    // ── la page servie dont le script répond 404 ──
    const sV = await jouer(`${base}/introuvable`);
    ligne(sV.code === 0 && sV.json?.verdict === 'PASS' && durs(sV.json) === '' && avert(sV.json, 'B-T2') && avert(sV.json, 'B-T3') && nj(sV.json, /ressource liée de la page servie non intégrée : app-introuvable\.js/),
      `script externe · page servie : le script répond 404, il reste lié et non intégré, PASS exit 0, B-T2 et B-T3 non jugées (obtenu ${sV.json?.verdict}, exit ${sV.code}, ${durs(sV.json) || 'aucune dure'})`);

    // ── sens rouge : le vrai positif conservé ──
    const sans = await jouer(fx('bascule-capture-sans-scripts.html'));
    ligne(sans.code === 1 && sans.json?.verdict === 'FAIL' && durs(sans.json) === 'B-T2 B-T3',
      `script externe · sens rouge : une page SANS aucun script reste FAIL exit 1 par B-T2 et B-T3 (obtenu ${sans.json?.verdict}, exit ${sans.code}, ${durs(sans.json)})`);
    const lus = await jouer(fx('bascule-rouge.html'));
    ligne(lus.code === 1 && lus.json?.verdict === 'FAIL' && durs(lus.json) === 'B-T2' && !avert(lus.json, 'B-T3'),
      `script externe · sens rouge : une page dont les scripts sont lus sans écouteur reste FAIL exit 1 par B-T2 (obtenu ${lus.json?.verdict}, exit ${lus.code}, ${durs(lus.json)})`);
    const lusMaisExterne = path.join(dossier, 'rouge-avec-externe.html');
    fs.writeFileSync(lusMaisExterne, externeAjoute(lire('bascule-rouge.html')), 'utf8');
    const lE = await jouer(lusMaisExterne);
    ligne(lE.code === 0 && lE.json?.verdict === 'PASS' && avert(lE.json, 'B-T2'),
      `script externe · une page sans écouteur en ligne à laquelle s'ajoute un script externe non lu : l'absence ne se prouve plus, B-T2 non jugée (obtenu ${lE.json?.verdict}, exit ${lE.code}, ${durs(lE.json) || 'aucune dure'})`);
    const sansPalette = path.join(dossier, 'externe-sans-palette.html');
    fs.writeFileSync(sansPalette, externeAjoute(lire('bascule-rouge-bt4.html').replace(/<script>[\s\S]*?<\/script>\r?\n?/g, '')), 'utf8');
    const bT4 = await jouer(sansPalette);
    ligne(bT4.code === 1 && durs(bT4.json) === 'B-T4' && avert(bT4.json, 'B-T2'),
      `script externe · B-T4 reste jugée : sans palette sombre la page est FAIL par B-T4 seule, B-T2 non jugée (obtenu ${durs(bT4.json)})`);
    const sansBouton = path.join(dossier, 'externe-sans-bouton.html');
    fs.writeFileSync(sansBouton, externeAjoute(lire('bascule-rouge-bt1.html').replace(/<script>[\s\S]*?<\/script>\r?\n?/g, '')), 'utf8');
    const bT1 = await jouer(sansBouton);
    ligne(bT1.code === 1 && durs(bT1.json) === 'B-T1',
      `script externe · B-T1 reste jugée : une palette sombre sans bouton reste FAIL par B-T1 quand un script externe n'est pas lu (obtenu ${durs(bT1.json)})`);

    // ── une preuve positive n'est pas perdue ──
    const cablee = path.join(dossier, 'verte-avec-externe.html');
    fs.writeFileSync(cablee, externeAjoute(verte), 'utf8');
    const cB = await jouer(cablee);
    ligne(cB.code === 0 && cB.json?.verdict === 'PASS' && !avert(cB.json, 'B-T2') && !avert(cB.json, 'B-T3') && /sans écart/.test(JSON.stringify(cB.json?.findings)),
      `script externe · une bascule câblée et persistée en ligne, à laquelle s'ajoute un script externe, reste PASS sans règle non jugée (obtenu ${cB.json?.verdict}, ${(cB.json?.findings || []).map(f => f.sev + ' ' + f.regle).join(' ')})`);
  } finally {
    await new Promise(r => serveur.close(r));
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2818 (constat du 14/11/2026, factory-digit-ai-fr) — UN VERDICT DIT QUELS ORACLES L'ONT RENDU, ET SE COMPARE AU PRÉCÉDENT.
// Les oracles ont changé en pleine batterie (commit 903d524, 18:40) : oracle-saisie est passé de PASS à SANS OBJET sur la même page, et rien
// dans les deux verdicts ne le disait. Sens vert : le verdict porte le sha des oracles (celui du dépôt, jamais inventé hors dépôt) ; deux
// verdicts joués avec les mêmes oracles se disent identiques. Sens rouge : des oracles changés se disent, avec le juge dont le verdict a bougé
// (PASS → SANS OBJET) et les commits d'oracles qui séparent les deux ; un verdict sans sha n'est pas déclaré comparable.
{
  console.log(String.fromCharCode(10) + 'run-oracles-design — version des oracles dans le verdict, comparaison au précédent (TF-2818)');
  const { versionDesOracles, comparerVerdicts } = await import('./lib/version-oracles.mjs');
  const git = (cwd, ...a) => spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8' });
  const depot = fs.mkdtempSync(path.join(os.tmpdir(), 'version-oracles-'));
  const horsDepot = fs.mkdtempSync(path.join(os.tmpdir(), 'version-oracles-sans-git-'));
  try {
    git(depot, 'init', '-q');
    fs.mkdirSync(path.join(depot, 'oracles'));
    const commiter = (contenu, msg) => {
      fs.writeFileSync(path.join(depot, 'oracles', 'un.mjs'), contenu, 'utf8');
      git(depot, 'add', '.');
      return git(depot, '-c', 'user.name=essai', '-c', 'user.email=essai@example.invalid', 'commit', '-q', '-m', msg);
    };
    commiter('// un\n', 'premier état des oracles');
    const sha1 = git(depot, 'rev-parse', '--short=10', 'HEAD').stdout.trim();
    const v1 = versionDesOracles(depot);
    ligne(/^[0-9a-f]{10}$/.test(sha1) && v1.sha === sha1 && v1.modifie === false,
      `version · sens vert : le sha lu est celui du dépôt et les oracles ne sont pas modifiés (lu ${v1.sha}, attendu ${sha1}, modifie ${v1.modifie})`);
    fs.writeFileSync(path.join(depot, 'oracles', 'un.mjs'), '// un, édité sans commit\n', 'utf8');
    ligne(versionDesOracles(depot).modifie === true && versionDesOracles(depot).sha === sha1,
      'version · sens rouge : un oracle édité sans commit est dit « modifié » (le sha seul ne reproduirait pas le verdict)');
    ligne(versionDesOracles(horsDepot).sha === null && /hors dépôt git/.test(versionDesOracles(horsDepot).source),
      'version · hors dépôt git : le sha est null et la source le dit, jamais un sha inventé');
    ligne(versionDesOracles(path.join(depot, 'oracles')).sha === null,
      'version · un sous-dossier du dépôt n\'est pas la racine de la forge : sha null, jamais celui d\'un dépôt voisin');
    commiter('// un, deuxième état\n', 'deuxième état des oracles');
    const sha2 = git(depot, 'rev-parse', '--short=10', 'HEAD').stdout.trim();
    const avant = { verdict: 'PASS', version_oracles: { sha: sha1, modifie: false }, oracles: [{ oracle: 'oracle-saisie', verdict: 'PASS' }, { oracle: 'oracle-slop', verdict: 'PASS' }], non_juge: [] };
    const apres = { verdict: 'PASS', version_oracles: { sha: sha2, modifie: false }, oracles: [{ oracle: 'oracle-slop', verdict: 'PASS' }], non_juge: ['oracle-saisie : SANS OBJET — aucun champ de saisie dans le document'] };
    const c = comparerVerdicts(avant, apres, depot);
    ligne(c.comparable === true && c.oracles_identiques === false && c.changements.length === 1
      && c.changements[0].oracle === 'oracle-saisie' && c.changements[0].avant === 'PASS' && c.changements[0].apres === 'SANS OBJET'
      && c.commits_oracles_total === 1 && c.commits_oracles.length === 1 && /les oracles ont changé/.test(c.lecture),
      `comparaison · sens rouge : le cas du 14/11, oracle-saisie PASS → SANS OBJET avec des oracles changés (${c.changements.map(x => `${x.oracle} ${x.avant} → ${x.apres}`).join(' ; ')} ; ${c.commits_oracles_total} commit d'oracles)`);
    const m = comparerVerdicts(avant, JSON.parse(JSON.stringify(avant)), depot);
    ligne(m.comparable === true && m.oracles_identiques === true && m.changements.length === 0 && /mêmes oracles/.test(m.lecture),
      'comparaison · sens vert : deux verdicts des mêmes oracles se disent identiques, aucun juge n\'a bougé');
    const memeSha = comparerVerdicts(avant, { ...apres, version_oracles: { sha: sha1, modifie: false } }, depot);
    ligne(memeSha.oracles_identiques === true && memeSha.changements.length === 1 && /vient de la page/.test(memeSha.lecture),
      'comparaison · mêmes oracles, juge bougé : l\'écart est lu contre la page, pas contre les oracles');
    const modif = comparerVerdicts(avant, { ...apres, version_oracles: { sha: sha1, modifie: true } }, depot);
    ligne(modif.oracles_identiques === false && /MODIFIÉS/.test(modif.lecture),
      'comparaison · même commit mais oracles modifiés à l\'un des deux verdicts : dit, jamais « mêmes oracles »');
    const sansSha = comparerVerdicts({ verdict: 'PASS', oracles: [], non_juge: [] }, apres, depot);
    ligne(sansSha.comparable === false && /ne porte pas de sha/.test(sansSha.lecture),
      'comparaison · un verdict précédent sans sha n\'est pas déclaré comparable (antérieur à TF-2818)');
  } finally {
    fs.rmSync(depot, { recursive: true, force: true, maxRetries: 5 });
    fs.rmSync(horsDepot, { recursive: true, force: true, maxRetries: 5 });
  }
  // Le point d'entrée : la clé est au verdict (page jouée), et --comparer-a joint la comparaison au verdict précédent écrit en fichier.
  const dossierSortie = fs.mkdtempSync(path.join(os.tmpdir(), 'version-verdict-'));
  try {
    const jouerPage = (...a) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('motion-verte.html'), '--json-only', ...a], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json: j, brut: r.stdout };
    };
    const premier = jouerPage();
    const vo = premier.json?.version_oracles;
    ligne(!!vo && (vo.sha === null ? /hors dépôt git|sans commit|lecture impossible/.test(vo.source) : /^[0-9a-f]{10}$/.test(vo.sha)) && typeof vo.source === 'string',
      `verdict · version_oracles est au verdict : ${vo?.sha ? `sha ${vo.sha}${vo.modifie ? ' (modifiés)' : ''}` : `sha null — ${vo?.source}`}`);
    const fichierPrecedent = path.join(dossierSortie, 'precedent.json');
    fs.writeFileSync(fichierPrecedent, premier.brut, 'utf8');
    const second = jouerPage('--comparer-a', fichierPrecedent);
    const cmp = second.json?.comparaison;
    // Sur un arbre dont les oracles sont édités et non commités (l'état normal d'une recette avant commit), « mêmes oracles » ne se dit pas :
    // le sha seul ne prouve pas qu'ils n'ont pas bougé entre les deux passes. La comparaison le dit (MODIFIÉS) au lieu d'affirmer.
    const attendu = !vo?.sha ? 'non comparable' : vo.modifie ? 'modifiés' : 'identiques';
    ligne(!!cmp && cmp.changements.length === 0 && (attendu === 'identiques' ? (cmp.comparable === true && cmp.oracles_identiques === true)
      : attendu === 'modifiés' ? (cmp.comparable === true && cmp.oracles_identiques === false && /MODIFIÉS/.test(cmp.lecture))
        : (cmp.comparable === false && /sha/.test(cmp.lecture))),
      `verdict · --comparer-a : deux passes sur la même page, aucun juge n'a bougé, lecture « ${attendu} » (obtenu ${cmp?.lecture})`);
    const illisible = jouerPage('--comparer-a', path.join(dossierSortie, 'absent.json'));
    ligne(illisible.json?.comparaison?.comparable === false && /illisible/.test(illisible.json?.comparaison?.lecture || ''),
      'verdict · --comparer-a vers un fichier absent : dit illisible, le verdict de la page reste rendu');
  } finally {
    fs.rmSync(dossierSortie, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2889 (RT-58 du 26/11/2026, Produit-82) — LES POLICES DU DOSSIER DE MARQUE SE COMPARENT AUX RÈGLES C1-C2 DU SOCLE.
// Une direction Digit-AI a été construite sur le tokens.css du dossier de marque (11/09/2026, Roboto et DM Sans) alors que le socle dit
// Montserrat et Inter depuis le 23/09/2026 (D-5 (a)) ; la critique rendait PASS sur la charte périmée. La comparaison jeton à jeton
// (lib/polices-marque.mjs) a ses deux sens sur fixtures. La comparaison au dossier de marque RÉEL se joue aussi, en lecture seule : son
// écart est DIT, sans faire échouer la recette, parce que la correction vit chez le produit digit-ai-marketing (aucun mandat d'écriture,
// D-246 en attente du porteur) — un écart déclaré, jamais une assertion assouplie.
{
  console.log(String.fromCharCode(10) + 'polices du dossier de marque contre C1-C2 du socle (TF-2889)');
  const { comparerPolicesDeMarque, cssDe } = await import('./lib/polices-marque.mjs');
  const lire = f => fs.readFileSync(f, 'utf8');
  const socle = lire(fx('polices-socle.css'));
  const vert = comparerPolicesDeMarque(lire(fx('polices-marque-verte.css')), socle);
  ligne(vert.ecarts.length === 0 && vert.comparees.length === 4,
    `sens vert · Montserrat et Inter en premières familles, Roboto et DM Sans en replis : aucun écart sur 4 jetons (obtenu ${vert.ecarts.length} écart(s), ${vert.comparees.length} comparé(s))`);
  const rouge = comparerPolicesDeMarque(lire(fx('polices-marque-rouge.css')), socle);
  const lus = rouge.ecarts.map(e => `${e.jeton}:${e.dossier}→${e.socle}`).sort().join(' ');
  ligne(lus === '--head:Roboto→Montserrat --police-corps:DM Sans→Inter --police-titre:Roboto→Montserrat --sans:DM Sans→Inter' && rouge.comparees.length === 0,
    `sens rouge · le dossier du 11/09 (Roboto, DM Sans en premières familles) : 4 écarts, un par jeton, pour la bonne raison (obtenu ${lus})`);
  const sansJetons = comparerPolicesDeMarque(':root { --accent: #2563EB; }', socle);
  ligne(sansJetons.ecarts.length === 0 && sansJetons.comparees.length === 0 && sansJetons.non_comparables.length === 2,
    'sens indéterminé · un dossier sans jeton de police n\'est ni conforme ni en écart : 2 rôles dits non comparables, jamais « vert »');
  ligne(cssDe('<html><head><style>:root { --head: "Montserrat"; }</style></head></html>').includes('Montserrat') && cssDe(':root { --head: "Inter"; }').includes('Inter'),
    'lecture · le CSS d\'une page se lit dans ses blocs <style>, celui d\'une feuille telle quelle');
  const racine = process.env.FORGE_ROOT || path.resolve(ici, '..', '..');
  const dossierMarque = path.join(racine, 'digit-ai-marketing', 'donnees', 'marque', 'tokens.css');
  const boilerplate = path.join(racine, 'digit-ai-forge-agents', '.claude', 'skills', 'digit-ai-page-html', 'assets', 'boilerplate.html');
  const absents = [dossierMarque, boilerplate].filter(f => !fs.existsSync(f));
  if (absents.length) {
    ligne(true, `réel · NON_MESURE : ${absents.length} fichier(s) du parc absent(s) de ce poste (${absents.map(f => path.basename(f)).join(', ')}) — la comparaison au dossier de marque réel n'a pas eu lieu`);
  } else {
    const reel = comparerPolicesDeMarque(lire(dossierMarque), cssDe(lire(boilerplate)));
    ligne(reel.ecarts.length + reel.comparees.length > 0,
      `réel · le tokens.css du dossier de marque contre le boilerplate du socle : ${reel.comparees.length} jeton(s) conforme(s), ${reel.ecarts.length} écart(s)`
      + (reel.ecarts.length ? ` (${reel.ecarts.map(e => `${e.jeton} ${e.dossier} ≠ ${e.socle}`).join(' ; ')}) — ÉCART DÉCLARÉ, non bloquant ici : la correction vit chez digit-ai-marketing, D-246 en attente du porteur` : ''));
  }
}

// TF-2803 (RT du 23/11/2026, Produit-81) — DP6 REFUSE LA BONNE PASTILLE, DIT CE QU'IL NE PEUT PAS MESURER, ET SE TAIT SANS PASTILLE.
// La table CAS joue la verte et la rouge. Ce bloc dit : combien de pastilles la rouge fait refuser (5 sur 5, de 4 pt, sous la ligne), que la
// verte n'en refuse aucune alors qu'elle en porte 5, qu'une pastille dont la première ligne ne s'estime pas (texte ancré au milieu sur plusieurs
// paragraphes) est NON JUGÉE et dite telle — jamais lue comme alignée —, et que la plage citée ne compte pas DP6 quand le document n'a aucune pastille.
{
  console.log(String.fromCharCode(10) + 'oracle-document-imprime DP6 (TF-2803) — pastille de liste centrée sur la première ligne de son texte');
  const jouer = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-document-imprime.mjs'), fx(`document-imprime/${f}`), '--json-only'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
    let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, verdict: j?.verdict, f: (j?.findings || []).filter(x => x.regle === 'DP6'), tout: j?.findings || [], nj: j?.non_juge || [] };
  };
  const rp = jouer('puces-rouge.pptx'), vp = jouer('puces-verte.pptx'), rd = jouer('puces-rouge.pdf'), vd = jouer('puces-verte.pdf');
  ligne(rp.f.length === 5 && rp.f.every(x => x.sev === 'majeur' && /4\.0 pt SOUS/.test(x.msg)) && rp.code === 1,
    `DP6 · PPTX rouge : les 5 pastilles posées 4 pt sous la ligne sont refusées en majeur, chacune pour 4,0 pt (obtenu ${rp.f.length}, exit ${rp.code})`);
  ligne(vp.f.length === 0 && vp.code === 0 && vp.nj.some(n => /^DP6 : 5 pastille\(s\) de liste vue\(s\), 5 appariée\(s\)/.test(n)),
    `DP6 · PPTX vert : les 5 pastilles sont vues, appariées et acceptées, la sortie le dit (obtenu ${vp.f.length} constat(s), exit ${vp.code})`);
  ligne(rd.f.length === 5 && rd.f.every(x => x.sev === 'majeur' && /ligne mesurée/.test(x.msg)) && vd.f.length === 0 && vd.code === 0,
    `DP6 · PDF : la ligne est mesurée, la rouge refuse 5 pastilles sur 5, la verte aucune (rouge ${rd.f.length}, verte ${vd.f.length})`);
  ligne(rp.f.every(x => /ligne estimée/.test(x.msg)) && vp.nj.some(n => /ESTIME la première ligne/.test(n)),
    'DP6 · PPTX : la première ligne est dite ESTIMÉE au constat et au non_juge, jamais présentée comme mesurée');
  const milieu = jouer('puces-milieu.pptx');
  ligne(milieu.f.length === 0 && milieu.code === 0 && milieu.nj.some(n => /^DP6 : 1 pastille\(s\).*0 appariée\(s\).*1 sans ligne appariée.*NON JUGÉE/.test(n)),
    `DP6 · texte ancré au milieu sur plusieurs paragraphes : la première ligne ne s'estime pas, la pastille est NON JUGÉE et dite telle, jamais lue comme alignée (obtenu ${milieu.nj.find(n => /^DP6/.test(n)) || 'rien'})`);
  const sansPastille = jouer('deck-verte.pptx');
  ligne(sansPastille.nj.some(n => /^DP6 SANS OBJET/.test(n)) && sansPastille.tout.every(x => !/DP1–DP6/.test(x.msg)),
    'DP6 · un deck sans pastille dit DP6 sans objet au non_juge, et sa ligne de synthèse ne cite pas DP6');
}

// TF-2043 (02/11/2026) — LA VALEUR AFFICHÉE ÉGALE SA SOURCE, ET SANS DÉCLARATION L'ORACLE SE TAIT EN LE DISANT.
// Le cas de la table ci-dessus joue la verte et la rouge. Ce bloc joue ce que la table ne sait pas dire :
// la déclaration absente ou vide rend SKIP exit 2 (jamais PASS), la déclaration voisine de la page est
// trouvée sans option, la page SERVIE par http est relue (verte PASS, rouge FAIL), une page injoignable ou
// en 404 est SKIP, la source qui change sans que la page suive est refusée (l'oracle rejoue la commande, il
// ne lit pas le code de la page), et le point d'entrée enrôle l'oracle sur la déclaration seulement.
{
  console.log('\noracle-valeur-affichee (TF-2043) — déclaration absente, page servie, source qui change, point d\'entrée');
  const http = await import('node:http');
  const dossierFx = fx('valeur-affichee');
  const jouer = argv => new Promise(resolve => {
    const p = spawn(process.execPath, [...argv, '--json-only'], { env: process.env });
    let sortie = '';
    p.stdout.on('data', d => { sortie += d; });
    p.on('close', code => { let json = null; try { json = JSON.parse(sortie.trim()); } catch { /* illisible : la ligne le dira */ } resolve({ code, json }); });
  });
  const oracle = path.join(ici, 'oracle-valeur-affichee.mjs');
  const agregat = path.join(ici, 'run-oracles-design.mjs');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'va-'));
  const prepare = (nom, page, declaration) => {
    const d = path.join(dossier, nom);
    fs.mkdirSync(d);
    for (const f of ['package.json', 'environnement.txt', 'date.txt']) fs.copyFileSync(path.join(dossierFx, f), path.join(d, f));
    fs.writeFileSync(path.join(d, 'page.html'), page, 'utf8');
    if (declaration !== null) fs.writeFileSync(path.join(d, 'valeurs-derivees.json'), declaration, 'utf8');
    return d;
  };
  const verteHtml = fs.readFileSync(path.join(dossierFx, 'verte.html'), 'utf8');
  const verteJson = fs.readFileSync(path.join(dossierFx, 'verte.json'), 'utf8');
  const rougeJson = fs.readFileSync(path.join(dossierFx, 'rouge.json'), 'utf8');
  const serveur = http.createServer((req, res) => {
    const fichier = { '/verte': 'verte.html', '/rouge': 'rouge.html' }[req.url];
    if (!fichier) { res.writeHead(404); res.end('absent'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(dossierFx, fichier)));
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  const port = serveur.address().port;
  try {
    const sans = await jouer([oracle, path.join(prepare('sans', verteHtml, null), 'page.html')]);
    ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && (sans.json?.findings || []).some(f => f.regle === 'VA0'),
      `déclaration absente · SKIP exit 2, dit par VA0, jamais PASS (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
    const vide = await jouer([oracle, path.join(prepare('vide', verteHtml, '{"schema":"digit-ai/valeurs-derivees@1","valeurs":[]}'), 'page.html')]);
    ligne(vide.code === 2 && vide.json?.verdict === 'SKIP',
      `déclaration sans valeur · SKIP exit 2, rien à comparer n'est pas une page conforme (obtenu ${vide.json?.verdict}, exit ${vide.code})`);
    const illisible = await jouer([oracle, path.join(prepare('illisible', verteHtml, '{ pas du json'), 'page.html')]);
    ligne(illisible.code === 1 && (illisible.json?.findings || []).some(f => f.regle === 'VA4' && f.sev === 'bloquant'),
      `déclaration illisible · FAIL VA4 : un fichier présent et cassé n'est pas une déclaration absente (obtenu ${illisible.json?.verdict}, exit ${illisible.code})`);

    const voisine = prepare('voisine', verteHtml, verteJson);
    const trouvee = await jouer([oracle, path.join(voisine, 'page.html')]);
    ligne(trouvee.code === 0 && trouvee.json?.verdict === 'PASS' && trouvee.json?.valeurs_comparees === 3,
      `déclaration voisine de la page · trouvée sans option, 3 valeurs comparées, PASS (obtenu ${trouvee.json?.verdict}, ×${trouvee.json?.valeurs_comparees})`);

    // La source change, la page non : l'oracle rejoue la commande, il ne lit pas le code qui écrit la page.
    fs.writeFileSync(path.join(voisine, 'package.json'), '{ "version": "1.8.1" }\n', 'utf8');
    const derive = await jouer([oracle, path.join(voisine, 'page.html')]);
    ligne(derive.code === 1 && (derive.json?.findings || []).some(f => f.regle === 'VA1' && f.sev === 'bloquant' && /1\.8\.1/.test(f.msg)),
      `source qui change · la page garde v1.8.0, la commande rend 1.8.1 : FAIL VA1 (obtenu ${derive.json?.verdict}, exit ${derive.code})`);

    const servieVerte = await jouer([oracle, `http://127.0.0.1:${port}/verte`, '--declaration', path.join(dossierFx, 'verte.json')]);
    ligne(servieVerte.code === 0 && servieVerte.json?.verdict === 'PASS',
      `page servie par http · verte relue sur le réseau : PASS (obtenu ${servieVerte.json?.verdict}, exit ${servieVerte.code})`);
    const servieRouge = await jouer([oracle, `http://127.0.0.1:${port}/rouge`, '--declaration', path.join(dossierFx, 'rouge.json')]);
    ligne(servieRouge.code === 1 && (servieRouge.json?.findings || []).some(f => f.regle === 'VA1' && /v1\.06/.test(f.msg)),
      `page servie par http · rouge relue sur le réseau : FAIL VA1 sur « v1.06 » (obtenu ${servieRouge.json?.verdict}, exit ${servieRouge.code})`);
    const absente = await jouer([oracle, `http://127.0.0.1:${port}/absente`, '--declaration', path.join(dossierFx, 'verte.json')]);
    ligne(absente.code === 2 && absente.json?.verdict === 'SKIP',
      `page en 404 · SKIP exit 2, une page non servie ne se juge pas (obtenu ${absente.json?.verdict}, exit ${absente.code})`);

    // Le point d'entrée : la même page verte par ailleurs (motion-verte) reçoit un pied qui affiche les valeurs.
    const piedAffiche = fs.readFileSync(fx('motion-verte.html'), 'utf8').replace('</body>',
      '  <footer><span class="version">v1.8.0</span> · <span>Environnement : recette</span> · <time class="maj">Mis à jour le 02/11/2026</time></footer>\n</body>');
    const juste = prepare('agregat-juste', piedAffiche, verteJson);
    const faux = prepare('agregat-faux', piedAffiche, rougeJson);
    const sansDecl = prepare('agregat-sans', piedAffiche, null);
    const trouve = r => (r.json?.oracles || []).find(o => o.oracle === 'oracle-valeur-affichee');
    const aJuste = await jouer([agregat, path.join(juste, 'page.html')]);
    ligne(aJuste.code === 0 && aJuste.json?.verdict === 'PASS' && trouve(aJuste)?.verdict === 'PASS',
      `point d'entrée · déclaration voisine : oracle-valeur-affichee lancé et PASS, verdict PASS exit 0 (obtenu ${aJuste.json?.verdict}, exit ${aJuste.code})`);
    const aFaux = await jouer([agregat, path.join(faux, 'page.html')]);
    const autres = (aFaux.json?.oracles || []).filter(o => o.verdict === 'FAIL' && o.oracle !== 'oracle-valeur-affichee');
    ligne(aFaux.code === 1 && aFaux.json?.verdict === 'FAIL' && trouve(aFaux)?.verdict === 'FAIL' && autres.length === 0,
      `point d'entrée · déclaration rouge : oracle-valeur-affichee seul en échec, verdict FAIL exit 1 (obtenu ${aFaux.json?.verdict}, exit ${aFaux.code}, autres en échec ×${autres.length})`);
    const aSans = await jouer([agregat, path.join(sansDecl, 'page.html')]);
    ligne(aSans.code === 0 && aSans.json?.verdict === 'PASS' && !trouve(aSans)
      && (aSans.json?.non_juge || []).some(n => /^oracle-valeur-affichee : SANS OBJET — aucune déclaration de valeurs dérivées/.test(n)),
      `point d'entrée · sans déclaration : SANS OBJET dit au non_juge, non lancé, l'agrégat ne tombe pas en INDÉTERMINÉ (obtenu ${aSans.json?.verdict}, exit ${aSans.code})`);
    const aSeul = await jouer([agregat, path.join(faux, 'page.html'), '--oracle', 'valeur-affichee', '--contrat-runner']);
    ligne(aSeul.code === 1 && aSeul.json?.oracle === 'oracle-valeur-affichee' && aSeul.json?.verdict === 'FAIL',
      `point d'entrée · --oracle valeur-affichee --contrat-runner : verdict FAIL exit 1 hors passe du socle (obtenu ${aSeul.json?.verdict}, exit ${aSeul.code})`);
  } finally {
    await new Promise(r => serveur.close(r));
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2050 (02/11/2026, décision D-132 (a)) — LES FAITS COMMERCIAUX SONT LISTÉS, JAMAIS REFUSÉS, ET LA LISTE REMONTE.
// L'oracle ne passe pas par CAS : sa rouge doit rester PASS, exit 0, avec des avertissements « à faire
// confirmer ». Ce bloc joue les deux sens (rouge pleine de formes, verte sans aucune), la verte piégeuse qui
// mesure le faux positif, l'échec réservé à l'anomalie de l'oracle (table de motifs défaillante, FC9) avec le
// remède joué, le SKIP d'une page non lue, la table comme DONNÉE (un motif ajouté se trouve), la page servie
// par http, et surtout la REMONTÉE : l'avertissement doit arriver intact au rapport du lanceur.
{
  console.log('\noracle-faits-commerciaux (TF-2050) — avertissant jamais bloquant, faux positif mesuré, remontée au lanceur');
  const http = await import('node:http');
  const dossierFx = fx('faits-commerciaux');
  const oracle = path.join(ici, 'oracle-faits-commerciaux.mjs');
  const agregat = path.join(ici, 'run-oracles-design.mjs');
  const jouerBrut = argv => new Promise(resolve => {
    const p = spawn(process.execPath, argv, { env: process.env });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => { let json = null; try { json = JSON.parse(out.trim()); } catch { /* illisible : la ligne le dira */ } resolve({ code, json, err }); });
  });
  const jouer = argv => jouerBrut([...argv, '--json-only']);
  const avert = j => (j?.findings || []).filter(f => f.sev === 'avertissement');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  const tableReelle = fs.readFileSync(path.join(ici, '..', 'corpus', 'faits-commerciaux.json'), 'utf8');
  const ecrire = (nom, contenu) => { const f = path.join(dossier, nom); fs.writeFileSync(f, contenu, 'utf8'); return f; };
  const serveur = http.createServer((req, res) => {
    const fichier = { '/rouge': 'rouge.html', '/verte': 'verte.html' }[req.url];
    if (!fichier) { res.writeHead(404); res.end('absent'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(dossierFx, fichier)));
  });
  await new Promise(r => serveur.listen(0, '127.0.0.1', r));
  const port = serveur.address().port;
  try {
    // ── sens rouge : sept familles, en avertissement seulement ──
    const rouge = await jouer([oracle, path.join(dossierFx, 'rouge.html')]);
    const av = avert(rouge.json);
    const parFamille = f => av.filter(x => x.regle === f).length;
    ligne(rouge.code === 0 && rouge.json?.verdict === 'PASS' && !(rouge.json?.findings || []).some(f => f.sev === 'bloquant' || f.sev === 'majeur'),
      `sens rouge · la page pleine de formes reste PASS exit 0 : un fait trouvé n'échoue jamais (obtenu ${rouge.json?.verdict}, exit ${rouge.code})`);
    ligne(['FC1', 'FC2', 'FC3', 'FC4', 'FC5', 'FC6', 'FC7'].every(f => parFamille(f) > 0),
      `sens rouge · les sept familles FC1 à FC7 sont signalées (FC1 ×${parFamille('FC1')}, FC2 ×${parFamille('FC2')}, FC3 ×${parFamille('FC3')}, FC4 ×${parFamille('FC4')}, FC5 ×${parFamille('FC5')}, FC6 ×${parFamille('FC6')}, FC7 ×${parFamille('FC7')})`);
    ligne(av.length > 0 && av.every(f => /à faire confirmer/.test(f.msg) && f.a_confirmer === true && Number.isInteger(f.ligne) && f.ligne > 0 && typeof f.texte === 'string' && f.texte.length > 0 && /^ligne \d+/.test(f.where)),
      `sens rouge · chaque constat porte sa ligne, son texte exact, « à faire confirmer » et a_confirmer (${av.length} constats)`);
    ligne(rouge.json?.a_faire_confirmer === av.length && (rouge.json?.findings || [])[0]?.regle === 'FC0' && /à faire confirmer/.test(rouge.json.findings[0].msg),
      `sens rouge · le premier constat (FC0, info) résume le compte et le champ a_faire_confirmer le redit (${rouge.json?.a_faire_confirmer})`);
    ligne(parFamille('FC4') >= 5 && ['<s>', '<del>', 'style en ligne', 'règle CSS', 'ancien prix annoncé'].every(m => av.some(f => f.regle === 'FC4' && f.msg.includes(m))),
      `sens rouge · FC4 : les cinq techniques d'un prix barré sont vues (<s>, <del>, style en ligne, règle CSS d'une classe, « au lieu de ») — ×${parFamille('FC4')}`);
    ligne(parFamille('FC1') >= 3 && av.some(f => f.regle === 'FC1' && /JSON-LD/.test(f.msg)) && av.some(f => f.regle === 'FC1' && /microdonnées/.test(f.msg)),
      `sens rouge · FC1 : JSON-LD (aggregateRating, Review) et microdonnées lus (×${parFamille('FC1')})`);
    ligne(['4,8/5', '1 240 avis', 'Plus de 10 000 clients nous font confiance'].every(t => av.some(f => f.texte === t)),
      'sens rouge · le texte exact est celui de la page (« 4,8/5 », « 1 240 avis », « Plus de 10 000 clients nous font confiance »)');
    ligne(av.some(f => f.regle === 'FC7' && /cliniquement prouvé/i.test(f.texte)) && av.some(f => f.regle === 'FC7' && /clinically proven/i.test(f.texte)),
      'sens rouge · FC7 : une allégation en français et une en anglais, lues dans la table');

    // ── sens vert, et la verte piégeuse qui mesure le faux positif ──
    const verte = await jouer([oracle, path.join(dossierFx, 'verte.html')]);
    ligne(verte.code === 0 && verte.json?.verdict === 'PASS' && avert(verte.json).length === 0 && verte.json?.a_faire_confirmer === 0,
      `sens vert · une page sans aucun fait commercial : PASS, 0 constat (obtenu ${verte.json?.verdict}, ×${avert(verte.json).length})`);
    const piegeuse = await jouer([oracle, path.join(dossierFx, 'piegeuse.html')]);
    ligne(piegeuse.code === 0 && piegeuse.json?.verdict === 'PASS' && avert(piegeuse.json).length === 0,
      `verte piégeuse · prix non barré, « avis » en phrase ordinaire, « étape 3/5 », citation sans attribution, <del> sans montant, « expire le » d'un jeton, « déjà » sans vente : 0 faux positif sur ${piegeuse.json?.lu?.segments} segments de texte lus (obtenu ×${avert(piegeuse.json).length}${avert(piegeuse.json).length ? ' : ' + avert(piegeuse.json).map(f => f.texte).join(' | ') : ''})`);

    // ── l'échec est réservé à l'anomalie de l'oracle : la table de motifs ──
    const casse = JSON.parse(tableReelle);
    casse.motifs[0].exemple = 'rien à voir avec le motif';
    const fCasse = ecrire('table-casse.json', JSON.stringify(casse));
    const rCasse = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', fCasse]);
    ligne(rCasse.code === 1 && rCasse.json?.verdict === 'FAIL' && (rCasse.json?.findings || []).some(f => f.regle === 'FC9' && f.sev === 'bloquant' && f.msg.includes(casse.motifs[0].id)),
      `anomalie de l'oracle · un motif qui ne reconnaît pas son exemple : FAIL exit 1, FC9 nomme le motif ${casse.motifs[0].id} (obtenu ${rCasse.json?.verdict}, exit ${rCasse.code})`);
    const corrige = JSON.parse(tableReelle);
    const rCorrige = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', ecrire('table-corrigee.json', JSON.stringify(corrige))]);
    ligne(rCorrige.code === 0 && rCorrige.json?.verdict === 'PASS',
      `anomalie de l'oracle · le remède joué (l'exemple rétabli) : PASS exit 0 (obtenu ${rCorrige.json?.verdict}, exit ${rCorrige.code})`);
    const invalide = JSON.parse(tableReelle);
    invalide.motifs[1].motif = '(';
    const rInvalide = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', ecrire('table-invalide.json', JSON.stringify(invalide))]);
    ligne(rInvalide.code === 1 && (rInvalide.json?.findings || []).some(f => f.regle === 'FC9' && /expression invalide/.test(f.msg)),
      `anomalie de l'oracle · une expression invalide : FAIL exit 1, FC9 (obtenu ${rInvalide.json?.verdict}, exit ${rInvalide.code})`);
    const rIllisible = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', ecrire('table-illisible.json', '{ pas du json')]);
    ligne(rIllisible.code === 1 && (rIllisible.json?.findings || []).some(f => f.regle === 'FC9' && /illisible/.test(f.msg)),
      `anomalie de l'oracle · une table illisible : FAIL exit 1, FC9 (obtenu ${rIllisible.json?.verdict}, exit ${rIllisible.code})`);
    const rAbsente = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', path.join(dossier, 'inexistante.json')]);
    ligne(rAbsente.code === 1 && (rAbsente.json?.findings || []).some(f => f.regle === 'FC9' && /introuvable/.test(f.msg)),
      `anomalie de l'oracle · une table absente : FAIL exit 1, jamais un repli sur une liste devinée (obtenu ${rAbsente.json?.verdict}, exit ${rAbsente.code})`);
    const contre = JSON.parse(tableReelle);
    contre.motifs[0].contre_exemple = contre.motifs[0].exemple;
    const rContre = await jouer([oracle, path.join(dossierFx, 'verte.html'), '--motifs', ecrire('table-contre.json', JSON.stringify(contre))]);
    ligne(rContre.code === 1 && (rContre.json?.findings || []).some(f => f.regle === 'FC9' && /contre-exemple/.test(f.msg)),
      `anomalie de l'oracle · un motif qui reconnaît son contre-exemple : FAIL exit 1, FC9 (obtenu ${rContre.json?.verdict}, exit ${rContre.code})`);

    // ── la table est une DONNÉE : un motif ajouté se trouve, sans toucher au code ──
    const etendue = JSON.parse(tableReelle);
    etendue.motifs.push({ id: 'FC6-test', famille: 'FC6', langue: 'fr', libelle: 'motif ajouté pour la recette', motif: 'zorglub certifié', exemple: 'zorglub certifié' });
    const fEtendue = ecrire('table-etendue.json', JSON.stringify(etendue));
    const fPage = ecrire('zorglub.html', '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Zorglub</title></head><body><main><p>Un atelier zorglub certifié depuis longtemps.</p></main></body></html>');
    const sansMotif = await jouer([oracle, fPage]);
    const avecMotif = await jouer([oracle, fPage, '--motifs', fEtendue]);
    ligne(avert(sansMotif.json).length === 0 && avert(avecMotif.json).some(f => f.regle === 'FC6' && f.texte === 'zorglub certifié'),
      `donnée éditable · le motif ajouté à la table est trouvé (×${avert(avecMotif.json).length}), absent de la table réelle (×${avert(sansMotif.json).length}) : aucun code touché`);

    // ── SKIP : une page qu'on n'a pas lue n'est pas une page sans fait commercial ──
    const sans = await jouer([oracle]);
    ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && (sans.json?.findings || []).some(f => f.regle === 'FC0'),
      `SKIP · aucune page fournie : exit 2 dit par FC0, jamais PASS (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
    const introuvable = await jouer([oracle, path.join(dossier, 'absente.html')]);
    ligne(introuvable.code === 2 && introuvable.json?.verdict === 'SKIP', `SKIP · fichier introuvable : exit 2 (obtenu ${introuvable.json?.verdict}, exit ${introuvable.code})`);
    const texte = await jouer([oracle, ecrire('texte.txt', 'bonjour, ceci est un texte sans balise')]);
    ligne(texte.code === 2 && texte.json?.verdict === 'SKIP', `SKIP · contenu qui ne se lit pas comme du HTML : exit 2 (obtenu ${texte.json?.verdict}, exit ${texte.code})`);
    const absente404 = await jouer([oracle, `http://127.0.0.1:${port}/absente`]);
    ligne(absente404.code === 2 && absente404.json?.verdict === 'SKIP', `SKIP · page en 404 : exit 2 (obtenu ${absente404.json?.verdict}, exit ${absente404.code})`);
    const portFerme = await new Promise(resolve => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
    const injoignable = await jouer([oracle, `http://127.0.0.1:${portFerme}/page`]);
    ligne(injoignable.code === 2 && injoignable.json?.verdict === 'SKIP', `SKIP · page injoignable : exit 2 (obtenu ${injoignable.json?.verdict}, exit ${injoignable.code})`);

    // ── la page SERVIE, relue sur le réseau ──
    const servieRouge = await jouer([oracle, `http://127.0.0.1:${port}/rouge`]);
    ligne(servieRouge.code === 0 && servieRouge.json?.verdict === 'PASS' && avert(servieRouge.json).length === av.length,
      `page servie par http · la rouge relue sur le réseau : mêmes ${av.length} constats que le fichier (obtenu ×${avert(servieRouge.json).length})`);
    const servieVerte = await jouer([oracle, `http://127.0.0.1:${port}/verte`]);
    ligne(servieVerte.code === 0 && avert(servieVerte.json).length === 0, `page servie par http · la verte relue sur le réseau : 0 constat (obtenu ×${avert(servieVerte.json).length})`);

    // ── LA REMONTÉE AU RAPPORT DU LANCEUR : c'est tout l'objet ──
    const injectee = fs.readFileSync(fx('motion-verte.html'), 'utf8').replace('</body>',
      '  <section><p>Noté 4,8/5 sur 1 240 avis.</p><p><s>129 €</s> 79 €</p></section>\n</body>');
    const pageLanceur = ecrire('lanceur.html', injectee);
    const lanceur = await jouerBrut([agregat, pageLanceur]);
    const entree = (lanceur.json?.oracles || []).find(o => o.oracle === 'oracle-faits-commerciaux');
    const autresEnEchec = (lanceur.json?.oracles || []).filter(o => o.verdict === 'FAIL' && o.oracle !== 'oracle-faits-commerciaux');
    ligne(lanceur.code === 0 && lanceur.json?.verdict === 'PASS' && entree?.verdict === 'PASS' && autresEnEchec.length === 0,
      `lanceur · une page à faits commerciaux reste PASS exit 0, l'oracle y est lancé sans déclaration (obtenu ${lanceur.json?.verdict}, exit ${lanceur.code}, autres en échec ×${autresEnEchec.length})`);
    ligne(entree && entree.avertissements >= 3 && entree.a_confirmer === entree.avertissements && (entree.findings || []).filter(f => f.a_confirmer && /^ligne \d+/.test(f.where) && f.texte).length === entree.a_confirmer,
      `lanceur · les avertissements ARRIVENT dans oracles[].findings avec ligne et texte exact (×${entree?.a_confirmer}), rien n'est perdu au passage`);
    ligne(lanceur.json?.a_faire_confirmer === entree?.a_confirmer && entree?.a_confirmer > 0,
      `lanceur · l'agrégat porte le total a_faire_confirmer (${lanceur.json?.a_faire_confirmer})`);
    ligne(/\? FC2 · ligne \d+/.test(lanceur.err) && /\? FC4 · ligne \d+/.test(lanceur.err) && /fait\(s\) commercial\(aux\) à FAIRE CONFIRMER/.test(lanceur.err),
      'lanceur · le rapport lisible (stderr) écrit les lignes « ? FC2 · ligne N… » et le total à confirmer, sous un PASS');
    const contrat = await jouer([agregat, path.join(dossierFx, 'rouge.html'), '--oracle', 'faits-commerciaux', '--contrat-runner']);
    ligne(contrat.code === 0 && contrat.json?.oracle === 'oracle-faits-commerciaux' && contrat.json?.verdict === 'PASS' && avert(contrat.json).length === av.length,
      `lanceur · --oracle faits-commerciaux --contrat-runner (forme d'entrée du lanceur général) : PASS exit 0 et les ${av.length} avertissements rendus (obtenu ×${avert(contrat.json).length})`);
    const instance = await jouer([agregat, path.join(dossierFx, 'verte.html'), '--oracle', 'faits-commerciaux', '--instance', `http://127.0.0.1:${port}/rouge`]);
    const parInstance = (instance.json?.oracles || []).filter(o => o.oracle === 'oracle-faits-commerciaux');
    ligne(instance.code === 0 && parInstance.length === 2 && parInstance[0].a_confirmer === 0 && parInstance[1].a_confirmer === av.length,
      `lanceur · --instance : la page servie est lue en plus de la cible (cible ×${parInstance[0]?.a_confirmer}, instance ×${parInstance[1]?.a_confirmer}), verdict PASS exit ${instance.code}`);
    const instanceMorte = await jouer([agregat, path.join(dossierFx, 'verte.html'), '--oracle', 'faits-commerciaux', '--instance', `http://127.0.0.1:${port}/absente`]);
    ligne(instanceMorte.code === 2 && (instanceMorte.json?.oracles || []).some(o => o.oracle === 'oracle-faits-commerciaux' && o.verdict === 'SKIP'),
      `lanceur · une instance injoignable est dite SKIP, l'agrégat devient INDÉTERMINÉ exit 2 (obtenu ${instanceMorte.json?.verdict}, exit ${instanceMorte.code})`);
  } finally {
    await new Promise(r => serveur.close(r));
    fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2051 (02/11/2026, décision D-133 (a)) — « RIEN À CHANGER » EST UNE SORTIE VALIDE, UNE PASSE DE PLUS SE COMPARE
// À LA PRÉCÉDENTE, ET LA LOI N° 3 RESTE ENTIÈRE. Ces trois points sont de la doctrine écrite dans les deux skills
// de la forge, pas une règle d'oracle : sans verrou, le prochain remaniement les efface sans qu'aucun contrôle
// ne rougisse. Chaque document est lu dans les deux sens — le texte réel porte les trois points, le même texte
// amputé de l'un d'eux est refusé.
{
  console.log(String.fromCharCode(10) + 'skills ameliore-le-design et critique-le-design (TF-2051) — rien à changer, comparaison de deux passes, loi n° 3');
  const plat = t => t.replace(/\s+/g, ' ');
  const POINTS = {
    'skills/ameliore-le-design/references/criteres-sortie.md': {
      rien: /rien à changer » est une sortie valide[\s\S]{0,400}porte sa preuve/i,
      compare: /compar\w+ la version précédente et la candidate, et écrivent ce que l'ajout apporte/i,
      loi3: /loi n° 3 du pilot[^.]*surface implicite[^.]*une fois[^.]*jamais par omission[\s\S]{0,80}n'est pas re-proposée/i,
    },
    'skills/ameliore-le-design/SKILL.md': {
      rien: /« rien à changer » est une sortie valide[\s\S]{0,400}avec sa preuve/i,
      compare: /compare la version précédente et la candidate, et dit ce que l'ajout apporte/i,
      loi3: /loi n° 3 reste entière[^.]*se propose une fois, jamais par omission/i,
    },
    'skills/critique-le-design/references/grille.md': {
      rien: /« rien à changer » est une sortie valide[\s\S]*« Rien à changer » et porte sa preuve/i,
      compare: /la passe suivante lit l'écart entre l'ancienne version et la nouvelle[^.]*écrit ce que le changement apporte/i,
      loi3: /loi n° 3 du pilot reste entière[\s\S]*se propose une fois[^.]*jamais par omission[^.]*n'est pas re-proposé/i,
    },
    'skills/critique-le-design/references/restitution.md': {
      rien: /dit « Rien à changer » et porte sa preuve/i,
      compare: /Écart avec la passe précédente[\s\S]*Ce que l'ajout apporte/i,
      loi3: /loi n° 3 du pilot s'applique encore[^.]*surface implicite absente se propose une fois/i,
    },
  };
  // L'amputation qui doit rougir : on retire le point lui-même, pas sa ponctuation.
  const AMPUTE = {
    rien: t => t.replace(/rien à changer/gi, 'tout va bien'),
    compare: t => t.replace(/version précédente|passe précédente|ancienne version/gi, 'version'),
    loi3: t => t.replace(/loi n° 3/gi, 'loi'),
  };
  for (const [doc, points] of Object.entries(POINTS)) {
    const texte = plat(fs.readFileSync(path.join(ici, '..', doc), 'utf8'));
    for (const [nom, motif] of Object.entries(points)) {
      ligne(motif.test(texte), `sens vert · ${doc} écrit le point « ${nom} »`);
      ligne(!motif.test(AMPUTE[nom](texte)), `sens rouge · ${doc} amputé du point « ${nom} » est refusé`);
    }
  }
}

// TF-2180 (05/11/2026) — LES BLOCS JSON DU REGISTRE D'ENTRÉES SE LISENT, ET LA CRITIQUE D'IMPLÉMENTATION NE COMPTE PAS
// LES RÈGLES D'UN ORACLE EN DUR. Aucun oracle ne lisait `oracles/registre-entrees.md` : un bloc ```json y est resté
// invalide (« references\ECRITURE.md », un \E que JSON refuse) sur 13 blocs, sans qu'aucun contrôle ne rougisse.
// Et `critique-implementation.md` citait « X0–X6 » quand `oracle-exploitabilite` porte aussi X7, X8 et X9. Chaque
// contrôle est joué dans les deux sens : le texte réel passe, le même défaut posé à la main est refusé.
{
  console.log(String.fromCharCode(10) + 'registre-entrees.md et critique-implementation.md (TF-2180) — blocs JSON lisibles, règles non comptées en dur');
  const FENCE = String.fromCharCode(96).repeat(3);
  const blocsJson = t => [...t.replace(/\r\n/g, '\n').matchAll(new RegExp(FENCE + 'json\\n([\\s\\S]*?)\\n' + FENCE, 'g'))].map(m => m[1]);
  const invalides = t => blocsJson(t).map((b, i) => { try { JSON.parse(b); return null; } catch (e) { return `bloc ${i + 1} : ${e.message}`; } }).filter(Boolean);
  const registre = fs.readFileSync(path.join(ici, 'registre-entrees.md'), 'utf8');
  const blocs = blocsJson(registre).length;
  ligne(blocs > 0 && invalides(registre).length === 0,
    `sens vert · les ${blocs} blocs JSON de registre-entrees.md se lisent${invalides(registre).length ? ' — ' + invalides(registre).join(' ; ') : ''}`);
  // Le défaut réel du 12/09 : un antislash de chemin Windows non échappé dans une chaîne JSON.
  const BS = String.fromCharCode(92);
  const bloc = chemin => FENCE + 'json\n[\n  { "amont": "plancher (' + chemin + ', 12/09/2026)" }\n]\n' + FENCE + '\n';
  const rouge = bloc('references' + BS + 'ECRITURE.md');
  ligne(blocsJson(rouge).length === 1 && invalides(rouge).length === 1,
    'sens rouge · un bloc au chemin « references\\ECRITURE.md » non échappé est refusé (le défaut du 12/09)');
  // Le remède que le message prescrit (antislash doublé) se joue lui aussi : il doit PASSER.
  const remede = bloc('references' + BS + BS + 'ECRITURE.md');
  ligne(blocsJson(remede).length === 1 && invalides(remede).length === 0 && JSON.parse(blocsJson(remede)[0])[0].amont.includes('references' + BS + 'ECRITURE.md'),
    'sens vert · le même chemin à l\'antislash doublé se lit et redonne le chemin d\'origine');
  ligne(blocsJson('aucun bloc ici').length === 0, 'sens rouge · un texte sans bloc JSON n\'en compte aucun (le contrôle réel exige au moins un bloc)');

  const critique = fs.readFileSync(path.join(ici, '..', 'skills', 'critique-le-design', 'references', 'critique-implementation.md'), 'utf8').replace(/\s+/g, ' ');
  const citePlage = t => /X0\s*[–-]\s*X\d/.test(t);
  const renvoie = t => /oracle-exploitabilite[^.]{0,200}README/.test(t);
  ligne(!citePlage(critique) && renvoie(critique),
    'sens vert · critique-implementation.md ne cite plus de plage « X0–Xn » et renvoie au README pour les règles d\'oracle-exploitabilite');
  ligne(citePlage('Oracle : `oracle-exploitabilite` (X0–X6 : hauteur, densité)') && !renvoie('Oracle : `oracle-exploitabilite` (X0–X6 : hauteur, densité)'),
    'sens rouge · l\'ancienne phrase « (X0–X6 : hauteur… » est refusée (plage en dur, aucun renvoi)');
  // TF-2183 (06/11/2026) : le même compte en dur restait dans l'agrégat, dont un message affiché à l'utilisateur.
  const agregat = fs.readFileSync(path.join(ici, 'run-oracles-design.mjs'), 'utf8');
  ligne(!citePlage(agregat), 'sens vert · run-oracles-design.mjs ne cite plus de plage « X0–Xn » (TF-2183)');
  ligne(citePlage('l\'exploitabilité au volume réel (X0–X6) n\'a pas été jouée'), 'sens rouge · l\'ancien message « (X0–X6) n\'a pas été jouée » est refusé (TF-2183)');
}

// TF-2380 et TF-2381 (campagne du 10/11/2026) — T5 AU DÉTAIL, aux deux sens. Les deux CAS ci-dessus disent
// « PASS » et « FAIL » ; ce bloc dit POURQUOI, sinon une rouge qui échouerait pour une autre raison passerait.
{
  console.log(String.fromCharCode(10) + 'oracle-tokens T5 (TF-2380, TF-2381) — cascade du thème sombre et paire déclarée, aux deux sens');
  const dossierT5 = fs.mkdtempSync(path.join(os.tmpdir(), 'tokens-t5-'));
  try {
    const jouerT5 = (nom, contenu) => {
      const chemin = path.join(dossierT5, nom);
      fs.writeFileSync(chemin, contenu, 'utf8');
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-tokens.mjs'), chemin, '--json-only'], { encoding: 'utf8' });
      return JSON.parse(r.stdout.trim());
    };
    const t5 = j => j.findings.filter(f => f.regle === 'T5' && f.sev !== 'info');
    const texteDe = f => fs.readFileSync(fx(f), 'utf8');

    // TF-2380
    const cascadeVerte = jouerT5('cascade-verte.html', texteDe('tokens-t5-sombre-cascade-verte.html'));
    ligne(cascadeVerte.verdict === 'PASS' && t5(cascadeVerte).length === 0,
      'TF-2380 sens vert · la pose de base remplacée en sombre n\'est plus jugée contre les jetons sombres (aucun constat T5)');
    const cascadeRouge = jouerT5('cascade-rouge.html', texteDe('tokens-t5-sombre-cascade-rouge.html'));
    ligne(t5(cascadeRouge).length === 1 && /--passer-encre.*sur --passer-fond.*thème sombre/.test(t5(cascadeRouge)[0].msg),
      'TF-2380 sens rouge · la paire réellement posée par la règle sombre reste jugée, et elle seule (un constat, thème sombre)');
    // La cascade ne vaut QUE pour le thème sombre : un défaut de la base claire reste refusé.
    const baseClaireFautive = texteDe('tokens-t5-sombre-cascade-verte.html').replace('--blue: #1D4ED8;', '--blue: #93C5FD;');
    const claireRouge = jouerT5('cascade-claire-rouge.html', baseClaireFautive);
    ligne(claireRouge.verdict === 'FAIL' && t5(claireRouge).some(f => /--solid-ink.*sur --blue.*thème clair/.test(f.msg)) && !t5(claireRouge).some(f => /thème sombre/.test(f.msg)),
      'TF-2380 sens rouge · la base claire fautive reste refusée en thème clair, la règle sombre ne la couvre pas');
    // Sans règle sombre pour la remplacer, la paire de base reste jugée contre le thème sombre.
    const sansRemplacement = texteDe('tokens-t5-sombre-cascade-verte.html').replace(/\n\s*:root\[data-theme="dark"\] \.passer \{[^}]*\}/, '');
    const nue = jouerT5('cascade-sans-remplacement.html', sansRemplacement);
    ligne(sansRemplacement !== texteDe('tokens-t5-sombre-cascade-verte.html') && nue.verdict === 'FAIL' && t5(nue).some(f => /--solid-ink.*sur --blue.*thème sombre/.test(f.msg)),
      'TF-2380 sens rouge · sans règle sombre qui la remplace, la paire de base reste jugée en thème sombre (la correction resserre, elle n\'aveugle pas)');

    // TF-2381
    const declareeVerte = jouerT5('declaree-verte.html', texteDe('tokens-t5-declaree-verte.html'));
    ligne(t5(declareeVerte).length === 0 && declareeVerte.non_juge.some(n => /PRÉSUMÉE\(S\) retirée\(s\)/.test(n) && /--texte-clair/.test(n)),
      'TF-2381 sens vert · la paire déclarée lève les paires présumées de son texte, et le non_juge dit lesquelles');
    const sansDeclaration = jouerT5('declaree-absente.html', texteDe('tokens-t5-declaree-verte.html')
      .replace(/\n\s*--paires-contraste:[^\n]*/, ''));
    ligne(t5(sansDeclaration).filter(f => f.sev === 'avertissement' && /PRÉSUMÉE/.test(f.msg)).length >= 2,
      'TF-2381 sens rouge · la même page SANS déclaration garde ses avertissements présumés (c\'est la déclaration qui les lève)');
    const declareeRouge = jouerT5('declaree-rouge.html', texteDe('tokens-t5-declaree-rouge.html'));
    ligne(t5(declareeRouge).some(f => f.sev === 'majeur' && /--texte-doux.*sur --bande.*déclarée par --paires-contraste/.test(f.msg)),
      'TF-2381 sens rouge · la paire DÉCLARÉE reste jugée en majeur quand elle est illisible');
    ligne(t5(declareeRouge).some(f => f.sev === 'avertissement' && /--texte-pale.*sur --fond.*PRÉSUMÉE/.test(f.msg)),
      'TF-2381 sens rouge · un texte que la déclaration ne couvre pas garde sa paire présumée en avertissement');
    // Une paire déclarée identique à une paire présumée devient la paire déclarée : jugée en majeur.
    const memePaire = jouerT5('declaree-meme-paire.html', texteDe('tokens-t5-declaree-verte.html')
      .replace('--texte-clair sur --bande,', '--texte-clair sur --bande, --texte-clair sur --fond,'));
    ligne(t5(memePaire).some(f => f.sev === 'majeur' && /--texte-clair.*sur --fond.*déclarée par --paires-contraste/.test(f.msg)),
      'TF-2381 sens rouge · la paire déclarée qui coïncide avec une présumée est jugée comme déclarée (majeur), pas comme présumée');
  } finally { fs.rmSync(dossierT5, { recursive: true, force: true }); }
}

// TF-2382 (campagne du 10/11/2026) — I7 AU DÉTAIL : la répétition retire les paires fabriquées, pas la paire réelle.
{
  console.log(String.fromCharCode(10) + 'oracle-images I7 (TF-2382) — une répétition n\'est pas une paire de variantes, aux deux sens');
  const lireI7 = f => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-images.mjs'), fx(f), '--json-only', '--env', path.join(os.tmpdir(), 'env-inexistant')], { encoding: 'utf8' });
    return JSON.parse(r.stdout.trim());
  };
  const verte = lireI7('images-repetition-verte.html');
  ligne(verte.verdict === 'PASS' && !verte.findings.some(f => f.regle === 'I7' && f.sev !== 'info'),
    'sens vert · neuf occurrences de trois variantes distinctes, répétées sur trois feuilles — aucun bloquant I7');
  ligne(verte.non_juge.some(n => /6 occurrence\(s\) répétée\(s\)/.test(n)),
    'sens vert · le non_juge dit combien d\'occurrences répétées ont été comptées une fois (6 sur 9), jamais un silence');
  const rouge = lireI7('images-repetition-rouge.html');
  const i7 = rouge.findings.filter(f => f.regle === 'I7' && f.sev === 'bloquant');
  ligne(i7.length === 1 && /« logo-white » et « logo »/.test(i7[0].msg) && /octet pour octet/.test(i7[0].msg),
    'sens rouge · la variante vide cachée derrière la répétition reste refusée : UN bloquant, sur la paire réelle « logo-white » / « logo »');
  ligne(!rouge.findings.some(f => /« (\S+) » et « \1 »/.test(f.msg || '')),
    'sens rouge · aucune paire d\'un actif avec lui-même n\'est plus fabriquée');
}

// TF-2384 (campagne du 10/11/2026) — SC4 AU DÉTAIL : évaluée sans composant dès qu'un thème sombre existe, et seulement alors.
{
  console.log(String.fromCharCode(10) + 'oracle-surcouche SC4 (TF-2384) — évaluée avec ou sans sur-couche dès qu\'un thème sombre existe, aux deux sens');
  const dossierSC = fs.mkdtempSync(path.join(os.tmpdir(), 'surcouche-sc4-'));
  try {
    const ecrire = (nom, contenu) => { const c = path.join(dossierSC, nom); fs.writeFileSync(c, contenu, 'utf8'); return c; };
    const jouerSC = (cible, ...plus) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-surcouche.mjs'), cible, ...plus, '--json-only'], { encoding: 'utf8' });
      return { code: r.status, json: JSON.parse(r.stdout.trim()) };
    };
    const durs = j => j.findings.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
    const texteDe = f => fs.readFileSync(fx(f), 'utf8');

    const verte = jouerSC(fx('surcouche-sc4-sans-composant-verte.html'));
    ligne(verte.code === 0 && verte.json.verdict === 'PASS' && verte.json.findings.every(f => f.msg === 'SC4 sans écart' || f.sev !== 'info'),
      'sens vert · sans composant, thème sombre déclaré jusqu\'au navigateur : PASS, et la ligne dit « SC4 sans écart », pas « SC1–SC5 »');
    ligne(verte.json.non_juge.some(n => /SC1–SC3, SC5 sans objet/.test(n) && /SC4 évaluée seule/.test(n)),
      'sens vert · le non_juge dit que SC1–SC3, SC5 sont sans objet et que SC4 est évaluée seule');
    const rouge = jouerSC(fx('surcouche-sc4-sans-composant-rouge.html'));
    ligne(rouge.code === 1 && rouge.json.verdict === 'FAIL' && durs(rouge.json).length === 1 && durs(rouge.json)[0].regle === 'SC4' && /color-scheme: dark/.test(durs(rouge.json)[0].msg),
      'sens rouge · sans composant, thème sombre sans color-scheme: dark : UN bloquant SC4, FAIL exit 1 (le défaut du format des dossiers)');
    // Le remède que le message prescrit se joue : ajouter color-scheme: dark au bloc sombre doit PASSER.
    const remede = ecrire('remede.html', texteDe('surcouche-sc4-sans-composant-rouge.html').replace(':root[data-theme="dark"] {', ':root[data-theme="dark"] {\n    color-scheme: dark;'));
    ligne(jouerSC(remede).code === 0, 'sens vert · le remède prescrit par le message (color-scheme: dark au bloc sombre) fait passer la même page');
    // Sans thème sombre ni composant, il n'y a rien à juger : la porte reste fermée, et le motif le dit.
    const sansTheme = ecrire('sans-theme.html', texteDe('surcouche-sc4-sans-composant-rouge.html').replace(/:root\[data-theme="dark"\] \{[^}]*\}/, ''));
    const clair = jouerSC(sansTheme);
    ligne(sansTheme !== texteDe('surcouche-sc4-sans-composant-rouge.html') && clair.code === 2 && clair.json.verdict === 'SKIP' && clair.json.non_juge.some(n => /aucun thème sombre déclaré/.test(n)),
      'sens rouge · ni composant ni thème sombre : SKIP exit 2, le motif nomme les deux absences (la correction n\'invente pas un jugement)');
    // Une règle prefers-color-scheme suffit à évaluer SC4 (avertissement R-30, sans composant non plus).
    const auto = ecrire('auto-sombre.html', texteDe('surcouche-sc4-sans-composant-rouge.html').replace(/:root\[data-theme="dark"\] \{[^}]*\}/,
      '@media (prefers-color-scheme: dark) { :root { --fond: #0B1220; --texte: #E5E7EB; } }'));
    const a = jouerSC(auto);
    ligne(a.json.verdict !== 'SKIP' && a.json.findings.some(f => f.regle === 'SC4' && /prefers-color-scheme/.test(f.msg)),
      'sens rouge · une règle prefers-color-scheme: dark seule déclenche l\'évaluation de SC4 (avertissement R-30), plus un SKIP muet');
    // Le thème sombre porté par le fichier --tokens compte comme celui du document.
    const pageSansCss = ecrire('page-sans-css.html', '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Page</title></head><body><main><h1>Titre</h1></main></body></html>');
    const jetons = ecrire('jetons.css', ':root { color-scheme: light; --fond: #FFF; }\n:root[data-theme="dark"] { --fond: #0B1220; }\n');
    const t = jouerSC(pageSansCss, '--tokens', jetons);
    ligne(t.code === 1 && durs(t.json).length === 1 && durs(t.json)[0].regle === 'SC4',
      'sens rouge · le thème sombre déclaré dans le fichier --tokens est jugé comme celui du document');

    // Le lanceur appelle l'oracle dès qu'un thème sombre existe, et dit SANS OBJET sinon.
    const lancer = cible => JSON.parse(spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, '--json-only'], { encoding: 'utf8' }).stdout.trim());
    const surLanceur = lancer(fx('surcouche-sc4-sans-composant-rouge.html'));
    ligne((surLanceur.oracles || []).some(o => o.oracle === 'oracle-surcouche' && o.verdict === 'FAIL'),
      'lanceur · sens rouge · une page à thème sombre sans composant lance oracle-surcouche, qui y rend le FAIL de SC4');
    const surClair = lancer(sansTheme);
    ligne(!(surClair.oracles || []).some(o => o.oracle === 'oracle-surcouche') && (surClair.non_juge || []).some(n => /oracle-surcouche : SANS OBJET/.test(n) && /ni thème sombre/.test(n)),
      'lanceur · sens vert · sans composant ni thème sombre : SANS OBJET dit, oracle-surcouche non lancé');
  } finally { fs.rmSync(dossierSC, { recursive: true, force: true }); }
}

// TF-2336 (campagne du 10/11/2026) — LA CRITIQUE D'IMPLÉMENTATION DÉCLARE LES FORMATS QU'ELLE NE COUVRE PAS. Sur un deck PPTX,
// le relecteur a appliqué la grille à la main et l'a déclaré (02/10/2026) ; le skill, lui, ne disait nulle part que ses oracles ne
// lisent que du HTML. Le texte de la section « Formats couverts » de SKILL.md est joué aux deux sens : il nomme PPTX et PDF, la
// phrase « entrée HTML seulement » que rendent les oracles, et le non_juge ; amputé d'un de ces points, il est refusé.
{
  console.log(String.fromCharCode(10) + 'skills/critique-le-design (TF-2336) — les formats non couverts sont déclarés, aux deux sens');
  const skillMd = fs.readFileSync(path.join(ici, '..', 'skills', 'critique-le-design', 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  const ci = fs.readFileSync(path.join(ici, '..', 'skills', 'critique-le-design', 'references', 'critique-implementation.md'), 'utf8').replace(/\r\n/g, '\n');
  const section = t => { const i = t.indexOf('## Formats couverts'); return i < 0 ? '' : t.slice(i, t.indexOf('\n## ', i + 5) < 0 ? undefined : t.indexOf('\n## ', i + 5)).replace(/\s+/g, ' '); };
  const POINTS = {
    pptx: /deck PPTX/, pdf: /\bPDF\b/, phrase: /non exécuté, entrée HTML seulement/, nonJuge: /`non_juge`/, main: /appliqu\w+ encore une partie de la grille à la main|applique la grille à la main|grille appliquée à la main/,
  };
  const AMPUTE = {
    pptx: t => t.replace(/deck PPTX/g, 'deck'), pdf: t => t.replace(/\bPDF\b/g, 'fichier'), phrase: t => t.replace(/entrée HTML\s+seulement/g, 'entrée'),
    nonJuge: t => t.replace(/`non_juge`/g, 'signalés'), main: t => t.replace(/appliqu\w+ (encore une partie de )?la grille à la main|grille appliquée à la main/g, 'revue'),
  };
  const s = section(skillMd);
  ligne(s.length > 100, 'sens vert · SKILL.md porte la section « Formats couverts, et formats qui ne le sont pas »');
  for (const [nom, motif] of Object.entries(POINTS)) {
    ligne(motif.test(s), `sens vert · la section écrit le point « ${nom} »`);
    ligne(!motif.test(AMPUTE[nom](s)), `sens rouge · la section amputée du point « ${nom} » est refusée`);
  }
  ligne(/Les supports sans CSS, \*\*deck PPTX et PDF\*\*/.test(ci), 'sens vert · critique-implementation.md déclare les supports sans CSS dans « Ce que ce mode ne juge pas »');
  ligne(!/Les supports sans CSS, \*\*deck PPTX et PDF\*\*/.test(ci.replace(/deck PPTX et PDF/g, 'supports')), 'sens rouge · la déclaration amputée de ses formats est refusée');
}

// TF-2386 et TF-2385 (campagne du 10/11/2026) — oracle-document-imprime AU DÉTAIL : chaque règle pour la bonne raison.
if (!OUTILLAGE_DOCUMENT.ok) {
  console.log(String.fromCharCode(10) + 'oracle-document-imprime (TF-2386, TF-2385)');
  console.log(`  SKIP  outillage de lecture des documents indisponible : ${OUTILLAGE_DOCUMENT.manque}`);
  sautes.push('oracle-document-imprime (détail)');
} else {
  console.log(String.fromCharCode(10) + 'oracle-document-imprime (TF-2386, TF-2385) — chaque règle pour la bonne raison, aux deux sens');
  const dossierDP = fs.mkdtempSync(path.join(os.tmpdir(), 'document-imprime-'));
  try {
    const jouerDP = (f, ...plus) => {
      const cible = path.isAbsolute(f) ? f : fx(f);
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-document-imprime.mjs'), cible, ...plus, '--json-only'], { encoding: 'utf8' });
      return { code: r.status, json: JSON.parse(r.stdout.trim()) };
    };
    const de = (j, regle) => j.findings.filter(f => f.regle === regle && f.sev !== 'info');

    // DP1 — la barre accolée, pas la barre séparée
    const deck = jouerDP('document-imprime/deck-rouge.pptx');
    ligne(de(deck.json, 'DP1').length === 1 && /accolée au bord gauche/.test(de(deck.json, 'DP1')[0].msg) && /S1/.test(de(deck.json, 'DP1')[0].msg),
      'DP1 sens rouge · PPTX : la forme de 0,06 po accolée au bord gauche du bloc est refusée, une fois, avec le motif S1 nommé');
    const deckV = jouerDP('document-imprime/deck-verte.pptx');
    ligne(deckV.code === 0 && de(deckV.json, 'DP1').length === 0,
      'DP1 sens vert · PPTX : la même forme séparée de 0,15 po du bloc passe (le remède prescrit par le message)');
    const livret = jouerDP('document-imprime/livret-rouge.pdf');
    ligne(de(livret.json, 'DP1').length === 1 && de(livret.json, 'DP1')[0].sev === 'bloquant',
      'DP1 sens rouge · PDF : la barre de 4 pt accolée au bloc est refusée en bloquant, comme S1 en HTML');
    ligne(de(jouerDP('document-imprime/filet-verte.pdf').json, 'DP1').length === 0,
      'DP1 sens vert · un filet de 1 pt accolé à un bloc n\'est pas un bandeau (le seuil est 2 px, la largeur de la règle S1)');
    // DP2 — le contraste, au seuil du grand texte pour le deck (20 pt) et du texte courant pour le PDF (14 pt)
    ligne(de(deck.json, 'DP2').length === 1 && /1\.85:1 < 3:1/.test(de(deck.json, 'DP2')[0].msg) && /grand texte/.test(de(deck.json, 'DP2')[0].msg),
      'DP2 sens rouge · PPTX : 1.85:1 contre le seuil du GRAND texte (3:1, texte de 20 pt), dit comme tel');
    ligne(de(livret.json, 'DP2').length === 1 && /1\.85:1 < 4\.5:1/.test(de(livret.json, 'DP2')[0].msg),
      'DP2 sens rouge · PDF : le même couple en 14 pt est jugé contre 4.5:1');
    ligne(de(jouerDP('document-imprime/livret-verte.pdf').json, 'DP2').length === 0, 'DP2 sens vert · le texte clair sur le bandeau sombre passe');
    // DP3 — la sortie de page
    ligne(de(deck.json, 'DP3').length === 1 && /160 pt à droite/.test(de(deck.json, 'DP3')[0].msg),
      'DP3 sens rouge · PPTX : le texte de 820 pt de départ et 300 pt de large sort de 160 pt à droite d\'une diapositive de 960 pt');
    ligne(de(livret.json, 'DP3').length === 1 && /sort de la page/.test(de(livret.json, 'DP3')[0].msg),
      'DP3 sens rouge · PDF : la ligne qui sort de la page par la droite est lue (même quand MuPDF écarte ses derniers glyphes) et refusée');
    ligne(de(deckV.json, 'DP3').length === 0, 'DP3 sens vert · le même texte placé dans la diapositive passe');

    // DP4 et DP5 — les mesures du retour : 19,8 mm refusés, 4,9 mm acceptés, au seuil de 10 mm
    const col = jouerDP('document-imprime/colonnes-rouge.pdf');
    const dp5 = de(col.json, 'DP5'), dp4 = de(col.json, 'DP4');
    ligne(dp5.length === 1 && /^19\.8 mm de vide/.test(dp5[0].msg) && dp5[0].where === 'page 2',
      'DP5 sens rouge · la page 2 laisse 19,8 mm sous le contenu (la mesure du retour), et elle seule : ni la page la plus pleine, ni la dernière page');
    ligne(dp4.length === 1 && dp4[0].where === 'page 1' && /70\.6 mm d'écart/.test(dp4[0].msg),
      'DP4 sens rouge · les deux colonnes de la page 1 finissent à 70,6 mm l\'une de l\'autre, et cette page seule est refusée');
    const colV = jouerDP('document-imprime/colonnes-verte.pdf');
    ligne(colV.code === 0 && de(colV.json, 'DP4').length === 0 && de(colV.json, 'DP5').length === 0,
      'DP4 / DP5 sens vert · pieds égaux, 4,9 mm sous la page la plus pleine (la mesure acceptée du retour) : PASS');
    ligne(de(jouerDP('document-imprime/colonnes-verte.pdf', '--seuil-mm', '4').json, 'DP5').length === 1,
      'DP5 · le seuil est celui de --seuil-mm : à 4 mm, les 4,9 mm de la verte sont refusés');
    ligne(de(jouerDP('document-imprime/colonnes-rouge.pdf', '--seuil-mm', '25').json, 'DP5').length === 0 && de(jouerDP('document-imprime/colonnes-rouge.pdf', '--seuil-mm', '25').json, 'DP4').length === 1,
      'DP5 · à 25 mm, les 19,8 mm passent mais les 70,6 mm de DP4 restent refusés');
    // L'exemption est la déclaration, jamais la forme de la page
    const libre2 = jouerDP('document-imprime/colonnes-rouge.pdf', '--pages-libres', '2');
    ligne(de(libre2.json, 'DP5').length === 0 && de(libre2.json, 'DP4').length === 1,
      'DP5 · --pages-libres 2 exempte la page 2 déclarée, et elle seule : DP4 de la page 1 reste refusé');
    ligne(jouerDP('document-imprime/colonnes-rouge.pdf', '--pages-libres', '1,2').code === 0,
      'DP4 / DP5 · --pages-libres 1,2 : les deux pages déclarées exemptées, PASS');
    // Un PPTX n'est pas paginé par le moteur d'impression : dit, jamais vert muet
    ligne(deckV.json.non_juge.some(n => /DP4 et DP5 non jouées/.test(n) && /PDF IMPRIMÉ/.test(n)),
      'DP4 / DP5 · sur un PPTX, le non_juge dit que l\'équilibre des colonnes se lit sur le PDF imprimé');
    ligne(colV.json.non_juge.some(n => /seuil unique de 10 mm/.test(n)) && colV.json.non_juge.some(n => /ordre de peinture/.test(n)),
      'non_juge · le seuil de 10 mm et l\'ordre de peinture texte/aplat d\'un PDF sont déclarés à chaque sortie');
    // TF-2892 — DP4 ne juge que des colonnes de page : le texte d'un tableau n'est pas une colonne
    const prog = jouerDP('document-imprime/programme-une-colonne-verte.pdf');
    ligne(prog.code === 0 && de(prog.json, 'DP4').length === 0 && de(prog.json, 'DP5').length === 0,
      'DP4 sens vert (TF-2892) · un document à UNE colonne de texte et deux tableaux de 9 lignes (3 colonnes, 2 colonnes) dont les cellules finissent à des hauteurs très différentes : PASS, aucune colonne de page (l\'ancien code rendait 100,9 mm d\'écart sur ce motif)');
    ligne(prog.json.non_juge.some(n => /DP4 écarte de ses colonnes le texte et les aplats des TABLEAUX/.test(n) && /un tableau SANS trait ni aplat de cellule se reconnaît à ses lignes/.test(n)),
      'DP4 · le non_juge dit que les tableaux sont écartés à leurs traits, et qu\'un tableau sans trait ni aplat de cellule se reconnaît à ses lignes');
    const colT = jouerDP('document-imprime/colonnes-tableau-rouge.pdf');
    ligne(colT.code === 1 && de(colT.json, 'DP4').length === 1 && /x=14\.1 mm.*x=109\.4 mm.*76\.2 mm d'écart/.test(de(colT.json, 'DP4')[0].msg),
      'DP4 sens rouge (TF-2892) · une page qui porte un tableau ET deux vraies colonnes de cartes inégales (6 et 3 cartes) reste refusée, sur les cartes seules, à 76,2 mm : écarter le tableau ne masque pas les colonnes de page');
    // TF-2892, 2e passe — le tableau sans trait se reconnaît à ses lignes alignées
    const sansTrait = jouerDP('document-imprime/programme-sans-trait-verte.pdf');
    ligne(sansTrait.code === 0 && de(sansTrait.json, 'DP4').length === 0,
      'DP4 sens vert (TF-2892, 2e passe) · un tableau « Objectif / Évaluation associée » SANS trait ni aplat de cellule (8 lignes, colonne de droite 60 mm plus courte que la suite du texte à gauche) : PASS ; le code d\'avant y rendait 60,0 mm d\'écart');
    const colTexte = jouerDP('document-imprime/colonnes-texte-rouge.pdf');
    ligne(colTexte.code === 1 && de(colTexte.json, 'DP4').length === 1 && /x=14\.1 mm.*x=109\.4 mm.*92\.8 mm d'écart/.test(de(colTexte.json, 'DP4')[0].msg),
      'DP4 sens rouge (TF-2892, 2e passe) · deux colonnes de TEXTE sans aplat, dont les blocs ne commencent pas aux mêmes ordonnées, restent refusées (92,8 mm) : l\'alignement ligne à ligne ne les prend pas pour un tableau');
    ligne(de(jouerDP('document-imprime/colonnes-rouge.pdf').json, 'DP4').length === 1,
      'DP4 sens rouge (TF-2892, 2e passe) · des cartes de deux colonnes posées à la même hauteur ne sont pas des cellules : seuls les TEXTES comptent pour l\'alignement, colonnes-rouge.pdf reste refusé à 70,6 mm');
    ligne(prog.json.non_juge.some(n => /au moins 3 textes de deux colonnes qui commencent à la même ordonnée/.test(n)),
      'DP4 · le non_juge dit qu\'un tableau sans trait se reconnaît à 3 lignes alignées, et que deux colonnes de texte alignées sur 3 lignes seraient lues comme un tableau');
    // TF-2892, 3e passe — les blocs qui traversent la gouttière sont des lignes de tableau
    const fusion = jouerDP('document-imprime/programme-lignes-fusionnees-verte.pdf');
    ligne(fusion.code === 0 && de(fusion.json, 'DP4').length === 0,
      'DP4 sens vert (TF-2892, 3e passe) · un tableau sans trait dont PyMuPDF fusionne 3 lignes en blocs qui traversent la gouttière (2 blocs de droite seulement séparés, alignés sur 2 blocs de gauche) : PASS ; le code d\'avant y rendait 84,0 mm d\'écart');
    ligne(fusion.json.non_juge.some(n => /bloc de texte qui traverse la gouttière/.test(n)),
      'DP4 · le non_juge dit qu\'un bloc qui traverse la gouttière compte comme une ligne de tableau, et la limite qui en découle');
    ligne(de(jouerDP('document-imprime/colonnes-texte-rouge.pdf').json, 'DP4').length === 1 && de(jouerDP('document-imprime/colonnes-tableau-rouge.pdf').json, 'DP4').length === 1,
      'DP4 sens rouge (TF-2892, 3e passe) · les vrais positifs en texte et en cartes+tableau restent refusés : aucun de leurs blocs ne traverse la gouttière');

    // TF-3052 — un bloc à cheval sur deux colonnes n'est la colonne d'aucune : écarté du calcul, et dit au non_juge
    const pleine = jouerDP('document-imprime/colonnes-pleine-largeur-verte.pdf');
    ligne(pleine.code === 0 && de(pleine.json, 'DP4').length === 0 && pleine.json.non_juge.some(n => /^DP4 : 1 bloc\(s\) à cheval sur deux colonnes .* écarté\(s\) du calcul des pieds de colonnes, jamais en silence/.test(n)),
      `DP4 sens vert (TF-3052) · panneau latéral, deux colonnes de cartes aux pieds égaux et une carte de pleine largeur en bas : PASS, la carte à cheval est écartée et le non_juge le compte (obtenu ${pleine.json.verdict}, DP4 ×${de(pleine.json, 'DP4').length}) ; le code d'avant y rendait 25,4 mm`);
    const pleineR = jouerDP('document-imprime/colonnes-pleine-largeur-rouge.pdf');
    ligne(pleineR.code === 1 && de(pleineR.json, 'DP4').length === 2 && de(pleineR.json, 'DP4').every(f => /32\.5 mm d'écart/.test(f.msg)),
      `DP4 sens rouge (TF-3052) · la même page avec une carte de moins à droite reste refusée à 32,5 mm, le pied du panneau et celui de la colonne de gauche face à la colonne de droite : la carte de pleine largeur ne masque pas un vrai écart (obtenu DP4 ×${de(pleineR.json, 'DP4').length} : ${de(pleineR.json, 'DP4').map(f => f.msg.slice(-24)).join(' | ')})`);
    ligne(pleine.json.non_juge.some(n => /DP4 écarte de ses colonnes le bloc à cheval sur deux colonnes/.test(n) && /un vrai déséquilibre porté par un seul bloc à cheval ne serait pas vu/.test(n)),
      'DP4 · le non_juge dit qu\'un bloc à cheval est écarté, et la limite qui en découle');

    // TF-2978 (décision R-58 du 01/12/2026) — une bordure en tirets est un contour, pas un aplat. Chromium la dessine en centaines de
    // petits polygones remplis, réunis en un tracé par côté dont la boîte, sur une carte à coins arrondis, est celle de la carte : DP2 lisait
    // le texte #0C7369 sur sa propre bordure #0C7369 (1,00:1), et DP1 lisait les côtés étroits d'une carte à coins droits comme des bandeaux.
    const pointillee = jouerDP('document-imprime/cartes-pointillees-verte.pdf');
    ligne(pointillee.code === 0 && pointillee.json.verdict === 'PASS' && de(pointillee.json, 'DP2').length === 0 && de(pointillee.json, 'DP1').length === 0,
      `DP2 sens vert (TF-2978) · cartes à fond #EFFDFB, bord de 2 px en tirets #0C7369, texte #0C7369 (5,5:1), l'une à coins arrondis et l'autre à coins droits : PASS exit 0, ni DP2 (le code d'avant : 1,00:1) ni DP1 (obtenu ${pointillee.json.verdict}, exit ${pointillee.code}, ${pointillee.json.findings.filter(f => f.sev !== 'info').map(f => f.regle).join(' ') || 'aucun écart'})`);
    ligne(pointillee.json.non_juge.some(n => /^\d+ tracé\(s\) rempli\(s\) fait\(s\) d'au moins 4 sous-tracés disjoints \(bordure en tirets ou en points\) écarté\(s\)/.test(n)),
      'DP2 · le non_juge dit combien de tracés en tirets ont été écartés de la lecture des aplats, jamais en silence');
    const pointilleeR = jouerDP('document-imprime/cartes-pointillees-rouge.pdf');
    ligne(pointilleeR.code === 1 && de(pointilleeR.json, 'DP2').length === 1 && de(pointilleeR.json, 'DP1').length === 0
      && /1\.67:1.*#8FD0C7 sur #EFFDFB/.test(de(pointilleeR.json, 'DP2')[0].msg) && !/sur #0C7369/.test(de(pointilleeR.json, 'DP2')[0].msg),
      `DP2 sens rouge (TF-2978) · le même texte éclairci à #8FD0C7 reste refusé, à 1,67:1 sur l'aplat de la carte et non sur sa bordure : l'écart des tirets ne masque pas un vrai défaut (obtenu ${pointilleeR.json.verdict}, ${de(pointilleeR.json, 'DP2').map(f => f.msg.slice(0, 70)).join(' | ') || 'aucun DP2'})`);

    // TF-3166 (retour RP-248 du 08/12/2026) — un aplat PPTX translucide (`<a:alpha>`) se compose sur le fond effectif de la diapositive avant le
    // calcul du contraste. Fond #0B1F3A, bandeau #6B7C93 à 20 % de transparence (alpha 80000) : l'aplat composé vaut #586981.
    const alphaV = jouerDP('document-imprime/aplat-alpha-verte.pptx');
    ligne(alphaV.code === 0 && alphaV.json.verdict === 'PASS' && de(alphaV.json, 'DP2').length === 0,
      `DP2 sens vert (TF-3166) · texte #FFFFFF de 14 pt sur un bandeau #6B7C93 à 20 % de transparence, fond de diapositive #0B1F3A : PASS exit 0 à 5,60:1 sur l'aplat composé (le code d'avant le lisait nu : 4,26:1, refusé) (obtenu ${alphaV.json.verdict}, exit ${alphaV.code}, ${de(alphaV.json, 'DP2').map(f => f.msg.slice(0, 60)).join(' | ') || 'aucun DP2'})`);
    const alphaM = jouerDP('document-imprime/aplat-alpha-fond-masque-verte.pptx');
    ligne(alphaM.code === 0 && alphaM.json.verdict === 'PASS' && de(alphaM.json, 'DP2').length === 0,
      `DP2 sens vert (TF-3166) · la même diapositive dont le fond est posé sur le MASQUE (ni la diapositive ni sa disposition n'en déclarent) : le fond effectif est cherché diapositive, disposition, masque, et l'aplat est composé dessus (obtenu ${alphaM.json.verdict}, exit ${alphaM.code})`);
    const alphaR = jouerDP('document-imprime/aplat-alpha-rouge.pptx');
    const alphaJ = jouerDP('document-imprime/aplat-alpha-rouge-composee.pptx');
    const ratioDP2 = r => { const m = /contraste (\d+\.\d+):1/.exec(de(r.json, 'DP2')[0]?.msg || ''); return m ? Number(m[1]) : NaN; };
    ligne(alphaR.code === 1 && de(alphaR.json, 'DP2').length === 1 && /2\.53:1/.test(de(alphaR.json, 'DP2')[0].msg) && /sur #586981/.test(de(alphaR.json, 'DP2')[0].msg),
      `DP2 sens rouge (TF-3166) · un texte #9FB0C6 réellement illisible sur le bandeau translucide reste refusé, mesuré sur l'aplat composé #586981 (2,53:1) et non sur la couleur nue #6B7C93 (1,93:1) (obtenu ${alphaR.json.verdict}, ${de(alphaR.json, 'DP2').map(f => f.msg.slice(0, 80)).join(' | ') || 'aucun DP2'})`);
    ligne(alphaJ.code === 1 && Math.abs(ratioDP2(alphaR) - ratioDP2(alphaJ)) <= 0.1,
      `DP2 (TF-3166) · le bandeau translucide donne le contraste de sa jumelle OPAQUE de la couleur composée, à 0,1 près (translucide ${ratioDP2(alphaR)}:1, jumelle ${ratioDP2(alphaJ)}:1)`);
    const alphaSansFond = jouerDP('document-imprime/aplat-alpha-sans-fond-verte.pptx');
    const diteSupposee = r => r.json.non_juge.filter(n => /à aplat translucide sans fond posé par la diapositive, sa disposition ni son masque.*blanc à défaut/.test(n)).length;
    ligne(alphaSansFond.code === 0 && alphaSansFond.json.verdict === 'PASS' && diteSupposee(alphaSansFond) === 1 && diteSupposee(alphaV) === 0 && diteSupposee(alphaM) === 0,
      `DP2 (TF-3166) · un aplat translucide sur une diapositive sans fond posé est composé sur le blanc du thème et le non_juge le DIT une fois ; une diapositive au fond posé (diapositive ou masque) ne le dit pas (obtenu : sans fond ×${diteSupposee(alphaSansFond)}, verte ×${diteSupposee(alphaV)}, masque ×${diteSupposee(alphaM)})`);

    // TF-2979 et TF-2982 (décision R-58 du 01/12/2026) — DP4 et DP5 sont des règles de PAGE : un PDF exporté d'une présentation ne les joue pas,
    // et le DIT (non_juge, plage de la ligne de synthèse), jamais un PASS silencieux. Détection : le créateur et le producteur du PDF.
    const dispensees = (nom) => {
      const r = jouerDP('document-imprime/' + nom);
      const pasJouees = r.json.non_juge.filter(n => /^DP4–DP5 non jouées : ce PDF est issu d'une présentation/.test(n));
      return { ...r, pasJouees };
    };
    const dc = dispensees('deck-colonnes-verte.pdf');
    ligne(dc.code === 0 && dc.json.verdict === 'PASS' && de(dc.json, 'DP4').length === 0 && dc.pasJouees.length === 1,
      `DP4 sens vert (TF-2979) · une diapositive de 3 colonnes d'encadrés de hauteurs différentes, PDF exporté de PowerPoint : PASS exit 0, DP4 dite non jouée (obtenu ${dc.json.verdict}, exit ${dc.code}, DP4 ×${de(dc.json, 'DP4').length}, non jouée ×${dc.pasJouees.length})`);
    ligne(dc.json.findings.length === 1 && dc.json.findings[0].msg === 'DP1–DP3 sans écart' && /Microsoft® PowerPoint®/.test(dc.pasJouees[0] || ''),
      `DP4 · la ligne de synthèse ne cite que les règles jouées (« DP1–DP3 sans écart », jamais « DP1–DP5 ») et le motif nomme le créateur du PDF (obtenu « ${dc.json.findings[0]?.msg} »)`);
    const dcR = jouerDP('document-imprime/deck-colonnes-rouge.pdf');
    ligne(dcR.code === 1 && de(dcR.json, 'DP4').length === 3 && !dcR.json.non_juge.some(n => /non jouées : ce PDF est issu d'une présentation/.test(n)),
      `DP4 sens rouge (TF-2979) · la même page sans les métadonnées de PowerPoint est jugée comme une page : DP4 ×3, FAIL exit 1, aucune dispense (obtenu DP4 ×${de(dcR.json, 'DP4').length}, exit ${dcR.code})`);
    const di = dispensees('deck-intercalaire-verte.pdf');
    ligne(di.code === 0 && di.json.verdict === 'PASS' && de(di.json, 'DP5').length === 0 && di.pasJouees.length === 1 && di.json.findings[0]?.msg === 'DP1–DP3 sans écart',
      `DP5 sens vert (TF-2982) · un deck de 3 diapositives dont un intercalaire, PDF exporté de PowerPoint : PASS exit 0, DP5 dite non jouée (obtenu ${di.json.verdict}, exit ${di.code}, DP5 ×${de(di.json, 'DP5').length}, non jouée ×${di.pasJouees.length})`);
    const diR = jouerDP('document-imprime/deck-intercalaire-rouge.pdf');
    ligne(diR.code === 1 && de(diR.json, 'DP5').length === 1 && /50\.2 mm de vide/.test(de(diR.json, 'DP5')[0].msg) && de(diR.json, 'DP5')[0].where === 'page 2',
      `DP5 sens rouge (TF-2982) · le même deck sans les métadonnées de PowerPoint : l'intercalaire (page 2) est refusé à 50,2 mm de vide, FAIL exit 1 (obtenu DP5 ×${de(diR.json, 'DP5').length}, exit ${diR.code})`);
    // La détection lit le créateur ET le producteur : LibreOffice Impress se reconnaît, Word et une page quelconque non.
    const rebaptise = (source, createur, producteur, nom) => {
      const dest = path.join(dossierDP, nom);
      const s = spawnSync(OUTILLAGE_DOCUMENT.python, ['-c', 'import sys, pymupdf\nd = pymupdf.open(sys.argv[1])\nd.set_metadata({"creator": sys.argv[3], "producer": sys.argv[4]})\nd.save(sys.argv[2])', fx('document-imprime/' + source), dest, createur, producteur], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      return s.status === 0 ? dest : null;
    };
    const impress = rebaptise('deck-colonnes-rouge.pdf', 'Impress', 'LibreOffice 7.6', 'impress.pdf');
    const word = rebaptise('deck-colonnes-rouge.pdf', 'Microsoft® Word pour Microsoft 365', 'Microsoft® Word pour Microsoft 365', 'word.pdf');
    if (!impress || !word) {
      console.log('  SKIP  métadonnées d\'un PDF non réécrites sur ce poste : la détection par créateur et producteur n\'est pas rejouée sur Impress et Word');
    } else {
      const ri = jouerDP(impress);
      ligne(ri.code === 0 && de(ri.json, 'DP4').length === 0 && ri.json.non_juge.some(n => /^DP4–DP5 non jouées : ce PDF est issu d'une présentation \(créateur « Impress »/.test(n)),
        `DP4 · un PDF de créateur « Impress » (LibreOffice) est reconnu comme une présentation : DP4 non jouée, PASS (obtenu ${ri.json.verdict}, DP4 ×${de(ri.json, 'DP4').length})`);
      const rw = jouerDP(word);
      ligne(rw.code === 1 && de(rw.json, 'DP4').length === 3,
        `DP4 · un PDF de créateur « Word » n'est pas une présentation : jugé comme une page, DP4 ×3 (obtenu DP4 ×${de(rw.json, 'DP4').length}, exit ${rw.code})`);
    }
    // Le point d'entrée unique transmet la dispense : le non_juge de l'oracle remonte à l'agrégat.
    const viaDeck = JSON.parse(spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('document-imprime/deck-colonnes-verte.pdf'), '--json-only'], { encoding: 'utf8' }).stdout.trim());
    ligne(viaDeck.verdict === 'PASS' && viaDeck.oracles[0].oracle === 'oracle-document-imprime' && viaDeck.oracles[0].non_juge.some(n => /^DP4–DP5 non jouées : ce PDF est issu d'une présentation/.test(n)),
      `lanceur · un PDF de présentation passé au point d'entrée unique : PASS, et le non_juge de l'oracle dit DP4–DP5 non jouées (obtenu ${viaDeck.verdict})`);

    // Le point d'entrée unique route un PPTX ou un PDF vers sa variante, et dit les juges HTML SANS OBJET (il rendait PASS sur du bruit)
    const lancerUnique = (cible, ...plus) => JSON.parse(spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...plus, '--json-only'], { encoding: 'utf8' }).stdout.trim());
    const viaLanceur = lancerUnique(fx('document-imprime/deck-rouge.pptx'));
    ligne(viaLanceur.verdict === 'FAIL' && viaLanceur.oracles.length === 1 && viaLanceur.oracles[0].oracle === 'oracle-document-imprime'
      && viaLanceur.non_juge.some(n => /oracle-slop, oracle-tokens.*SANS OBJET — entrée HTML seulement/.test(n)),
      'lanceur · un PPTX part à oracle-document-imprime seul, et les juges HTML sont dits SANS OBJET à voix haute');
    const viaLanceurPdf = lancerUnique(fx('document-imprime/colonnes-rouge.pdf'), '--seuil-mm', '25', '--pages-libres', '2');
    ligne(viaLanceurPdf.oracles[0].findings.filter(f => f.sev !== 'info').map(f => f.regle).join() === 'DP4',
      'lanceur · --seuil-mm et --pages-libres traversent le point d\'entrée (25 mm et page 2 libre : DP4 seul reste)');

    // Portes : fichier illisible, format inconnu, seuil absurde
    const faux = path.join(dossierDP, 'faux.pdf');
    fs.writeFileSync(faux, 'ceci n\'est pas un PDF', 'utf8');
    const f = jouerDP(faux);
    ligne(f.code === 2 && f.json.verdict === 'SKIP' && f.json.non_juge.some(n => /fichier illisible/.test(n)),
      'porte · un fichier .pdf illisible rend SKIP exit 2 avec son motif, jamais PASS');
    const txt = path.join(dossierDP, 'note.txt');
    fs.writeFileSync(txt, 'x', 'utf8');
    ligne(jouerDP(txt).code === 2, 'porte · un format non pris en charge rend SKIP exit 2');
    ligne(jouerDP('document-imprime/colonnes-verte.pdf', '--seuil-mm', '-3').code === 2, 'porte · un seuil négatif rend SKIP exit 2, il ne désactive pas la règle');

    // Une page HTML est imprimée en PDF par Chromium puis jugée (TF-2385) — si l'impression est possible sur ce poste
    const pageHtml = path.join(dossierDP, 'colonnes.html');
    const cartes = (p, n) => Array.from({ length: n }, (_, i) => `<div class="carte">${p}${i + 1}</div>`).join('');
    fs.writeFileSync(pageHtml, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Colonnes</title><style>'
      + '@page{size:A4;margin:12mm}body{font-family:sans-serif;margin:0}.g{display:flex;gap:8mm}.c{flex:1}'
      + '.carte{background:#F1F5F9;color:#111827;padding:4mm;margin-bottom:4mm;height:20mm}</style></head><body>'
      + `<h1>Dossier</h1><div class="g"><div class="c">${cartes('A', 6)}</div><div class="c">${cartes('B', 2)}</div></div></body></html>`, 'utf8');
    const h = jouerDP(pageHtml);
    if (h.code === 2) {
      console.log(`  SKIP  impression HTML → PDF indisponible sur ce poste : ${(h.json.non_juge.find(n => /impression|outillage/.test(n)) || '').slice(0, 140)}`);
    } else {
      ligne(h.code === 1 && de(h.json, 'DP4').length === 1 && h.json.non_juge.some(n => /2,2 mm/.test(n)),
        'HTML · une page imprimée en PDF par Chromium est jugée sur ce PDF : colonnes inégales refusées, et l\'écart d\'impression de 2,2 mm déclaré au non_juge');
    }
  } finally { fs.rmSync(dossierDP, { recursive: true, force: true }); }
}

// TF-2380, suite (campagne du 10/11/2026) — l'approximation de la cascade est DITE : T5 rapproche une règle sombre de sa règle de
// base par l'égalité du sélecteur, pas par la cascade CSS complète (spécificité, ordre) ; le non_juge de CHAQUE sortie le déclare.
{
  console.log(String.fromCharCode(10) + 'oracle-tokens T5 (TF-2380) — l\'approximation de la cascade est déclarée au non_juge');
  for (const f of ['tokens-t5-sombre-cascade-verte.html', 'tokens-t5-sombre-cascade-rouge.html', 'tokens-verte.html']) {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-tokens.mjs'), fx(f), '--json-only'], { encoding: 'utf8' });
    const j = JSON.parse(r.stdout.trim());
    ligne(j.non_juge.some(n => /cascade du thème sombre est approchée par l'ÉGALITÉ du sélecteur/.test(n)),
      `${f} · le non_juge dit que la cascade du thème sombre est approchée par l'égalité du sélecteur`);
  }
}

// TF-2405 (campagne du 10/11/2026) — oracle-clip AU DÉTAIL : chaque règle pour la bonne raison, les portes, le SKIP de CL1
// sans ffprobe (jamais un PASS), et les remèdes que ses messages prescrivent, joués. Les cas partent d'une copie de la
// verte SANS son MP4, posée dans un dossier temporaire à côté d'une copie de la marque : ils ne dépendent d'aucun outil,
// sauf les deux cas de durée, qui sautent en le disant quand ffprobe manque.
{
  console.log(String.fromCharCode(10) + 'oracle-clip (TF-2405) — chaque règle pour la bonne raison, portes, SKIP sans ffprobe, remèdes joués');
  const RACINE_CLIP = fx('clip');
  const MOTION_SKILL = path.join(ici, '..', 'skills', 'clip-de-presentation', 'scripts', 'motion.js').replace(/\\/g, '/');
  const atelier = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-clip-'));
  try {
    fs.cpSync(path.join(RACINE_CLIP, 'marque'), path.join(atelier, 'marque'), { recursive: true });
    let rang = 0;
    const remplacer = (s, a, b) => { if (!s.includes(a)) throw new Error(`texte de départ introuvable : ${a.slice(0, 60)}`); return s.replace(a, b); };
    const copie = ({ html = s => s, storyboard = s => s, sans = [], garderMp4 = false, motion = MOTION_SKILL } = {}) => {
      const d = path.join(atelier, `cas-${++rang}`);
      fs.cpSync(path.join(RACINE_CLIP, 'verte'), d, { recursive: true });
      for (const f of [...(garderMp4 ? [] : ['clip.mp4']), ...sans]) fs.rmSync(path.join(d, f), { force: true });
      const h = fs.readFileSync(path.join(d, 'clip.html'), 'utf8').replace(/\r\n/g, '\n');
      fs.writeFileSync(path.join(d, 'clip.html'), html(remplacer(h, '../../../../skills/clip-de-presentation/scripts/motion.js', motion)), 'utf8');
      const sb = path.join(d, 'STORYBOARD.md');
      if (fs.existsSync(sb)) fs.writeFileSync(sb, storyboard(fs.readFileSync(sb, 'utf8').replace(/\r\n/g, '\n')), 'utf8');
      return d;
    };
    const jouerClip = (d, ...plus) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'oracle-clip.mjs'), d, ...plus, '--json-only'], { encoding: 'utf8' });
      let j = null; try { j = JSON.parse(r.stdout.trim()); } catch { /* illisible : les lignes le diront */ }
      const f = j?.findings || [];
      return { code: r.status, verdict: j?.verdict, f, durs: f.filter(x => x.sev === 'majeur' || x.sev === 'bloquant'), non_juge: j?.non_juge || [], mesures: j?.mesures || {} };
    };
    const pourSeule = (r, regle) => r.code === 1 && r.durs.length > 0 && r.durs.every(x => x.regle === regle);
    const cas = (titre, f) => { try { f(); } catch (e) { ligne(false, `${titre} — ${e.message}`); } };
    const ABSENT = path.join(atelier, 'nulle-part', 'ffprobe.exe');

    // Portes
    const sansDossier = jouerClip(path.join(atelier, 'inexistant'));
    ligne(sansDossier.code === 2 && sansDossier.verdict === 'SKIP', `porte · un dossier introuvable rend SKIP exit 2 (obtenu ${sansDossier.verdict}, exit ${sansDossier.code})`);
    fs.mkdirSync(path.join(atelier, 'vide'));
    const vide = jouerClip(path.join(atelier, 'vide'));
    ligne(vide.code === 2 && vide.verdict === 'SKIP', `porte · un dossier sans clip.html rend SKIP exit 2, rien n'est jugé (obtenu ${vide.verdict}, exit ${vide.code})`);

    // CL1 : SKIP motivé sans ffprobe, jamais un PASS ; non jouée sans MP4
    const sansOutil = jouerClip(fx('clip/verte'), '--ffprobe', ABSENT);
    ligne(sansOutil.code === 2 && sansOutil.verdict === 'SKIP' && sansOutil.f.some(x => x.regle === 'CL1' && x.sev === 'info' && /^SKIP/.test(x.msg)),
      `CL1 · sans ffprobe, la verte rend SKIP exit 2 avec la règle CL1 dite SKIP, jamais PASS (obtenu ${sansOutil.verdict}, exit ${sansOutil.code})`);
    const rougeSansOutil = jouerClip(fx('clip/rouge'), '--ffprobe', ABSENT);
    ligne(rougeSansOutil.code === 1 && ['CL2', 'CL3', 'CL4', 'CL5', 'CL6', 'CL7'].every(r => rougeSansOutil.durs.some(x => x.regle === r)),
      `CL1 · sans ffprobe, la rouge reste FAIL exit 1 sur CL2 à CL7 : l'outil manquant ne suspend que CL1 (obtenu ${rougeSansOutil.verdict}, exit ${rougeSansOutil.code})`);
    const sansMp4 = jouerClip(copie());
    const lignePass = sansMp4.f.find(x => x.regle === '—');
    ligne(sansMp4.code === 0 && sansMp4.verdict === 'PASS' && sansMp4.non_juge.some(n => /^CL1 non jouée/.test(n)) && lignePass && /CL2–CL7 sans écart ; CL1 non jouée/.test(lignePass.msg),
      `CL1 · sans MP4, PASS exit 0 sur CL2 à CL7, et la ligne rendue le dit : « ${lignePass ? lignePass.msg : '?'} »`);

    // CL2 : storyboard et planches
    cas('CL2', () => {
      ligne(pourSeule(jouerClip(copie({ sans: ['planche-1.jpg', 'planche-2.jpg', 'planche-3.jpg'] })), 'CL2'), 'CL2 sens rouge · sans aucune planche : FAIL pour CL2 seule');
      const une = jouerClip(copie({ sans: ['planche-2.jpg', 'planche-3.jpg'] }));
      ligne(une.code === 0 && une.f.some(x => x.regle === 'CL2' && x.sev === 'avertissement'), 'CL2 · une seule planche : avertissement, pas de refus (3 au moins sont dues)');
      ligne(pourSeule(jouerClip(copie({ sans: ['STORYBOARD.md'] })), 'CL2'), 'CL2 sens rouge · sans STORYBOARD.md : FAIL pour CL2 seule');
      const d = copie(); fs.writeFileSync(path.join(d, 'planche-1.jpg'), 'pas une image', 'utf8');
      const fausse = jouerClip(d);
      ligne(fausse.code === 1 && fausse.durs.every(x => x.regle === 'CL2') && fausse.durs.some(x => /illisible/.test(x.msg)), 'CL2 sens rouge · une planche qui n\'est ni JPEG ni PNG est refusée');
    });

    // CL3 : budgets, bornes comprises
    cas('CL3', () => {
      const legende = 'Votre équipe reçoit une demande floue.';
      const de = (n) => `${legende} ${'x'.repeat(n - legende.length - 1)}`;
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, `'${legende}'`, `'${de(62)}'`) })), 'CL3'), 'CL3 sens rouge · une légende de 62 caractères : FAIL pour CL3 seule');
      ligne(jouerClip(copie({ html: s => remplacer(s, `'${legende}'`, `'${de(61)}'`) })).code === 0, 'CL3 sens vert · une légende de 61 caractères, le budget exact, passe');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, "'Relecture', 'Envoi']", "'Relecture', 'Envoi', 'Archivage', 'Relance', 'Bilan']") })), 'CL3'),
        'CL3 sens rouge · 7 étapes d\'introduction : FAIL pour CL3 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, "'relus par vos équipes.']", "'relus par vos équipes.', 'et une troisième ligne.']") })), 'CL3'),
        'CL3 sens rouge · un titre de fin sur 3 lignes : FAIL pour CL3 seule');
      // Les formats de la série d'origine : tableau [a, b, texte, [accent]], intro par Object.assign, constante TITRE_FIN
      const serie = jouerClip(copie({ html: s => remplacer(remplacer(s, "M.introduire({ ctx, rendre: window.rendre, duree: window.DUREE,\n    intro: { duree: 6, titre: 'Vos devis, prêts en une heure',",
        "const LEGENDES_SERIE = [\n    [0.5, 5.7, 'Une légende de la série, au format des données, bien trop longue pour son budget.', [1]]\n  ];\n"
        + "  const TITRE_FIN_SERIE = ['Une ligne de titre de fin bien trop longue pour sa place', 'seconde ligne.'], SOUS_FIN = 'Sous-titre.';\n"
        + "  M.introduire({ ctx, rendre: window.rendre, duree: window.DUREE,\n    intro: Object.assign({ duree: 6 }, { \"titre\": \"Un titre de la série bien trop long\" }), autre: { titre: 'Vos devis, prêts en une heure',"),
        "graine: 11 } });", "graine: 11 } });") }));
      const vus = serie.durs.filter(x => x.regle === 'CL3').map(x => x.msg);
      ligne(serie.code === 1 && vus.length === 3 && vus.some(m => /^légende de \d+ caractères.*au format des données/.test(m))
        && vus.some(m => /^ligne du titre de fin de \d+ caractères.*bien trop longue pour sa place/.test(m)) && vus.some(m => /^titre de l'introduction de \d+ caractères.*Un titre de la série/.test(m)),
        `CL3 · les formats de la série d'origine sont lus : légende en [a, b, texte], TITRE_FIN_…, intro par Object.assign (obtenu ${vus.length} refus)`);
    });

    // CL4 : étiquettes, et le défaut de la bibliothèque chargée
    cas('CL4', () => {
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, '{ taille: 28 }', '{ taille: 23 }') })), 'CL4'), 'CL4 sens rouge · une étiquette M.puce de 23 px : FAIL pour CL4 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, 'F.mono(26)', 'F.mono(22)') })), 'CL4'), 'CL4 sens rouge · F.mono(22) : FAIL pour CL4 seule');
      const motion20 = path.join(atelier, 'motion-20.js');
      fs.writeFileSync(motion20, remplacer(fs.readFileSync(MOTION_SKILL, 'utf8').replace(/\r\n/g, '\n'), 'const taille = o.taille ?? M.PLANCHER_ETIQUETTE;', 'const taille = o.taille || 20;'), 'utf8');
      const ancienne = jouerClip(copie({ motion: motion20.replace(/\\/g, '/') }));
      ligne(pourSeule(ancienne, 'CL4') && ancienne.durs.length === 2 && ancienne.durs.every(x => /la dessine à 20 px/.test(x.msg)) && ancienne.mesures.defaut_puce_px === 20,
        `CL4 sens rouge · une bibliothèque qui dessine M.puce à 20 px par défaut : les 2 appels sans taille sont refusés, la bibliothèque citée (obtenu ×${ancienne.durs.length})`);
      const petit = jouerClip(copie({ html: s => remplacer(s, "{ taille: 72, lueur: 18 }", "{ taille: 20, lueur: 18 }") }));
      ligne(petit.code === 0 && petit.f.some(x => x.regle === 'CL4' && x.sev === 'avertissement'), 'CL4 · un texte de 20 px d\'une autre police : avertissement, pas de refus');
    });

    // CL5 : le chiffre de décor, et les deux remèdes que le message prescrit
    cas('CL5', () => {
      const sansEtiquette = (s) => remplacer(s, "M.puce(ctx, 'exemple', 960, 740, { couleur: C.faible });", '');
      const nu = jouerClip(copie({ html: sansEtiquette }));
      ligne(pourSeule(nu, 'CL5') && /42 devis/.test(nu.durs[0]?.msg || ''), 'CL5 sens rouge · « 42 devis » sans l\'étiquette « exemple » : FAIL pour CL5 seule');
      const atteste = jouerClip(copie({ html: sansEtiquette, storyboard: s => s + '\n| P-02 | 42 devis relus en octobre | `crm/export.csv:1` | attestée | `wc -l crm/export.csv`, 10/11/2026 |\n' }));
      ligne(atteste.code === 1 && pourSeule(atteste, 'CL5') === true, 'CL5 · une ligne de preuves ajoutée APRÈS la table ne l\'atteste pas (la table s\'arrête à la ligne vide)');
      const dansTable = jouerClip(copie({ html: sansEtiquette, storyboard: s => remplacer(s, '| P-01 | un devis rédigé par un agent est relu avant l\'envoi | `exemple/devis.md:12` | attestée | — |',
        '| P-01 | un devis rédigé par un agent est relu avant l\'envoi | `exemple/devis.md:12` | attestée | — |\n| P-02 | 42 devis relus en octobre | `crm/export.csv:1` | attestée | `wc -l crm/export.csv`, 10/11/2026 |') }));
      ligne(dansTable.code === 0, 'CL5 sens vert · remède joué : le même chiffre, mesuré et attesté par une ligne datée de la table de preuves, passe sans étiquette');
      const nonDatee = jouerClip(copie({ html: sansEtiquette, storyboard: s => remplacer(s, '| attestée | — |', '| attestée | — |\n| P-02 | 42 devis relus | `crm/export.csv:1` | attestée | — |') }));
      ligne(pourSeule(nonDatee, 'CL5'), 'CL5 sens rouge · une ligne de preuves SANS date n\'atteste rien');
      const absente = jouerClip(copie({ html: sansEtiquette, storyboard: s => remplacer(s, '| attestée | — |', '| attestée | — |\n| P-02 | 42 devis relus | `crm/export.csv:1` | absente | 10/11/2026 |') }));
      ligne(pourSeule(absente, 'CL5'), 'CL5 sens rouge · une capacité « absente », même datée, n\'atteste rien');
      const ordinaux = jouerClip(copie({ html: s => remplacer(sansEtiquette(s), "'42 devis'", "'Étape 2 sur la date du 10/11/2026'") }));
      ligne(ordinaux.code === 0, 'CL5 sens vert · un numéro d\'ordre (« Étape 2 ») et une date ne sont pas des chiffres de décor');
    });

    // CL6 : la marque en paramètre
    cas('CL6', () => {
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, 'const LEGENDES = [', "const LOGO = new Image(); LOGO.src = '../marque/logo-sombre.svg';\n  const LEGENDES = [") })), 'CL6'),
        'CL6 sens rouge · le logo déclaré, rechargé en dur dans le script : FAIL pour CL6 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, "'relu', 1540", "'atelier-ferrand.example', 1540") })), 'CL6'), 'CL6 sens rouge · le lien écrit en dur dans une étiquette : FAIL pour CL6 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, "'relu', 1540", "'Atelier Ferrand', 1540") })), 'CL6'), 'CL6 sens rouge · le nom de la marque déclarée écrit en dur : FAIL pour CL6 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, '"lien": "atelier-ferrand.example" }', '"lien": "atelier-ferrand.example", }') })), 'CL6'), 'CL6 sens rouge · une déclaration de marque illisible : FAIL pour CL6 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, '"logo": "../marque/logo-sombre.svg"', '"logo": "../marque/logo-absent.svg"') })), 'CL6'), 'CL6 sens rouge · un logo déclaré introuvable : FAIL pour CL6 seule');
      const sansDecl = jouerClip(copie({ html: s => s.replace(/<script type="application\/json" id="marque">[\s\S]*?<\/script>\n/, '') }));
      ligne(sansDecl.code === 0 && sansDecl.f.some(x => x.regle === 'CL6' && x.sev === 'avertissement'), 'CL6 · sans déclaration de marque : avertissement, pas de refus');
      const commentaires = jouerClip(copie({ html: s => remplacer(s, 'const LEGENDES = [', "// ancien : LOGO.src = 'logo-sombre.png' ; lien 'atelier-ferrand.example'\n  const motifLogo = /logo-sombre\\.png/;\n  const LEGENDES = [") }));
      ligne(commentaires.code === 0, 'CL6 sens vert · un logo cité en commentaire ou dans une expression régulière n\'est pas un logo codé en dur');
      // TF-2602 : motion.js lit les jetons un nom après l'autre (systeme-de-marque, puis socle HTML) ; une feuille qui n'en déclare aucun rend
      // le clip entier aux couleurs neutres de repli, sans bruit. Sens rouge : une feuille aux noms étrangers. Sens vert, les deux remèdes que le
      // message prescrit : la feuille de la marque (noms de systeme-de-marque, la verte), et une feuille aux seuls noms du socle HTML.
      fs.writeFileSync(path.join(atelier, 'marque', 'tokens-etrangers.css'), ':root { --couleur-fond: #101317; --couleur-texte: #F1F3F6; --police-titre: system-ui; }\n', 'utf8');
      fs.writeFileSync(path.join(atelier, 'marque', 'tokens-socle.css'), ':root { --bg: #FAFBFF; --ink: #0F172A; --blue: #2563EB; }\n:root[data-theme="dark"] { --bg: #0B1220; --ink: #EEF2F8; --blue: #7DA2F5; }\n', 'utf8');
      const etrangers = jouerClip(copie({ html: s => remplacer(s, '../marque/tokens.css', '../marque/tokens-etrangers.css') }));
      ligne(pourSeule(etrangers, 'CL6') && etrangers.durs.length === 1 && /aucun jeton de couleur lu/.test(etrangers.durs[0].msg) && etrangers.mesures.jetons_couleur?.declares_et_lus === 0,
        `CL6 sens rouge · TF-2602 · une feuille de jetons dont aucun nom n'est lu par la bibliothèque : FAIL pour CL6 seule (obtenu ${etrangers.verdict}, ${JSON.stringify(etrangers.mesures.jetons_couleur)})`);
      const socle = jouerClip(copie({ html: s => remplacer(s, '../marque/tokens.css', '../marque/tokens-socle.css') }));
      ligne(socle.code === 0 && socle.mesures.jetons_couleur?.declares_et_lus === 3,
        `CL6 sens vert · TF-2602 · une feuille aux seuls noms du socle HTML (--bg, --ink, --blue) est lue, 3 noms (obtenu ${socle.verdict}, ${JSON.stringify(socle.mesures.jetons_couleur)})`);
      const marqueOk = jouerClip(copie());
      ligne(marqueOk.code === 0 && marqueOk.mesures.jetons_couleur?.declares_et_lus >= 1,
        `CL6 sens vert · TF-2602 · la feuille de la marque (noms de systeme-de-marque) est lue (obtenu ${marqueOk.verdict}, ${JSON.stringify(marqueOk.mesures.jetons_couleur)})`);
      const enLigne = jouerClip(copie({ html: s => remplacer(s, '<link rel="stylesheet" href="../marque/tokens.css">', '<style>:root { --fond: #101317; }</style>') }));
      ligne(enLigne.code === 0 && enLigne.mesures.jetons_couleur?.declares_et_lus === 1,
        `CL6 sens vert · TF-2602 · un bloc <style> de la page qui déclare --fond compte comme une feuille (obtenu ${enLigne.verdict}, ${JSON.stringify(enLigne.mesures.jetons_couleur)})`);
    });

    // CL7 : l'horloge et le hasard
    cas('CL7', () => {
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, 'const FIN = window.DUREE - 4.5;', 'const FIN = window.DUREE - 4.5, debut = Date.now();') })), 'CL7'), 'CL7 sens rouge · Date.now dans le script : FAIL pour CL7 seule');
      ligne(pourSeule(jouerClip(copie({ html: s => remplacer(s, 'M.fond(ctx, t);', 'M.fond(ctx, t + performance.now() / 1000);') })), 'CL7'), 'CL7 sens rouge · performance.now dans le rendu : FAIL pour CL7 seule');
      ligne(jouerClip(copie({ html: s => remplacer(s, 'const FIN', "// Math.random() est interdit ici ; l'aléa passe par M.alea\n  const note = 'pas de Math.random';\n  const FIN") })).code === 0,
        'CL7 sens vert · Math.random cité en commentaire ou dans une chaîne n\'est pas un appel');
    });

    // CL1 : la durée, qui suit window.DUREE et l'introduction déclarée (ffprobe requis)
    if (!OUTILLAGE_VIDEO.ok) {
      console.log(`  SKIP  CL1 durée attendue : ${OUTILLAGE_VIDEO.manque}`);
      sautes.push('oracle-clip CL1 (durée)');
    } else {
      cas('CL1', () => {
        const long = jouerClip(copie({ garderMp4: true, html: s => remplacer(s, 'window.DUREE = 6;', 'window.DUREE = 7;') }));
        ligne(pourSeule(long, 'CL1') && /12\.00 s pour 13 s annoncées/.test(long.durs[0]?.msg || ''), `CL1 sens rouge · window.DUREE porté à 7 : le MP4 de 12 s ne fait plus les 13 s annoncées (obtenu « ${long.durs[0]?.msg || long.verdict} »)`);
        const intro = jouerClip(copie({ garderMp4: true, html: s => remplacer(s, 'window.DUREE = 6;', 'window.DUREE = 7;').replace('intro: { duree: 6,', 'intro: { duree: 5,') }));
        ligne(intro.code === 0, 'CL1 sens vert · window.DUREE 7 et une introduction déclarée de 5 s : les 12 s du MP4 sont celles annoncées');
      });
    }
  } finally {
    fs.rmSync(atelier, { recursive: true, force: true, maxRetries: 5 });
  }
}

// D-108 (b) (29/10/2026), volet 2 — UNE CAPTURE MANQUANTE À UNE LARGEUR EXIGÉE EST UN ÉCHEC, JAMAIS UN
// SILENCE. Le fait : une capture à 390 px exigée n'a pas pu être faite, et le rendu a quand même été jugé
// PASS. render_page.py déclare la capture manquée (`captures_manquees`, `capture.faite: false`, `png: null`)
// et rend son verdict sur le DOM ; run-oracles-design.mjs et rendu-comparatif.mjs ne lisaient pas ce champ.
// Mesuré avant correctif, sur le faux rendu de ce bloc (390 px sans capture) : run-oracles-design PASS,
// rendu-comparatif PASS dans les trois cas (manque des deux côtés, après seul, avant seul), zéro mot sur 390.
// Ce bloc joue la bibliothèque à l'unité, puis les deux consommateurs de bout en bout avec un faux
// render_page.py (fixtures/faux-render-page.py) installé dans un faux dossier personnel — sans navigateur.
{
  console.log('\nlib/captures.mjs (D-108 (b)) — une capture manquante à une largeur exigée est nommée, jamais tue');
  const { capturesManquantes } = await import('./lib/captures.mjs');
  const lire = f => JSON.parse(fs.readFileSync(fx(f), 'utf8'));
  const toutExiste = { fichierExiste: () => true };
  const GRILLE_TEST = [3840, 1920, 768, 390];

  ligne(capturesManquantes(lire('render-page-complet.json'), GRILLE_TEST, toutExiste).length === 0,
    'sens vert · quatre largeurs capturées, PNG présents : aucune capture manquante');

  const rouge = capturesManquantes(lire('render-page-390-manquant.json'), GRILLE_TEST, toutExiste);
  ligne(rouge.length === 1 && rouge[0].largeur === 390 && /capture impossible a 390 px/.test(rouge[0].motif),
    `sens rouge · render_page déclare la capture de 390 px non faite : 390 nommée, motif de render_page repris (obtenu ${JSON.stringify(rouge.map(m => m.largeur))})`);

  const absente = lire('render-page-complet.json'); delete absente.breakpoints['390'];
  const a = capturesManquantes(absente, GRILLE_TEST, toutExiste);
  ligne(a.length === 1 && a[0].largeur === 390 && /aucun rendu de cette largeur/.test(a[0].motif),
    'sens rouge · largeur exigée absente de la sortie de render_page : nommée — l\'ancien code ne parcourait que les largeurs présentes');

  const sansPng = lire('render-page-complet.json'); sansPng.breakpoints['768'].png = null; delete sansPng.breakpoints['768'].capture;
  const b = capturesManquantes(sansPng, GRILLE_TEST, toutExiste);
  ligne(b.length === 1 && b[0].largeur === 768 && /aucun PNG/.test(b[0].motif),
    'sens rouge · png null sans déclaration de capture : 768 nommée');

  const c = capturesManquantes(lire('render-page-complet.json'), GRILLE_TEST, { fichierExiste: p => !/w1920/.test(p) });
  ligne(c.length === 1 && c[0].largeur === 1920 && /absent du disque/.test(c[0].motif),
    'sens rouge · PNG annoncé mais disparu du disque : 1920 nommée');

  const deux = lire('render-page-390-manquant.json'); deux.breakpoints['768'].png = null; deux.breakpoints['768'].capture = { faite: false, motif: 'page trop haute' };
  const d = capturesManquantes(deux, GRILLE_TEST, toutExiste);
  ligne(d.map(m => m.largeur).join(',') === '768,390' && d[0].motif === 'page trop haute',
    `sens rouge · deux largeurs manquantes : les deux sont nommées, dans l'ordre de la grille (obtenu ${d.map(m => m.largeur).join(',')})`);

  // ── Les deux consommateurs, de bout en bout, avec un faux render_page.py ──
  console.log('\nCapture manquante, de bout en bout (D-108 (b)) — run-oracles-design --rendu et rendu-comparatif, faux render_page.py');
  const maison = fs.mkdtempSync(path.join(os.tmpdir(), 'cap-manquante-'));
  try {
    for (const [source, cible] of [
      ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
      ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
    ]) {
      const dest = path.join(maison, ...cible);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(fx(source), dest);
    }
    const jouer = (script, argv, env = {}) => {
      const r = spawnSync(process.execPath, [path.join(ici, script), ...argv, '--json-only'], {
        encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1', FAUX_RENDU_MANQUE: '', FAUX_RENDU_MANQUE_AVANT: '', FAUX_RENDU_MANQUE_APRES: '', ...env },
      });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json };
    };
    // Le faux dossier personnel n'a de sens que si un Python avec playwright existe (détection de l'outillage).
    const sonde = jouer('run-oracles-design.mjs', [fx('rendu-l2-verte.html'), '--rendu']);
    const rendus = j => (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
    if (rendus(sonde.json).some(o => o.verdict === 'SKIP')) {
      console.log(`  SKIP  outillage de rendu (Python avec playwright) indisponible : ${rendus(sonde.json)[0]?.raison || ''}`);
      sautes.push('capture manquante de bout en bout');
    } else {
      // run-oracles-design --rendu
      ligne(sonde.code === 0 && sonde.json?.verdict === 'PASS' && rendus(sonde.json).length === 2,
        `run-oracles-design · sens vert : sept largeurs capturées, rendu clair et sombre PASS, exit 0 (obtenu ${sonde.json?.verdict}, exit ${sonde.code})`);
      const m = jouer('run-oracles-design.mjs', [fx('rendu-l2-verte.html'), '--rendu'], { FAUX_RENDU_MANQUE: '390' });
      const cap = (m.json?.oracles || []).flatMap(o => (o.findings || []).filter(f => f.regle === 'CAP-1').map(f => ({ oracle: o.oracle, ...f })));
      ligne(m.code === 1 && m.json?.verdict === 'FAIL' && rendus(m.json).every(o => o.verdict === 'FAIL' && o.exit === 1),
        `run-oracles-design · sens rouge : capture de 390 px manquante ⇒ rendu clair ET sombre FAIL, exit 1 — l'ancien code rendait PASS (obtenu ${m.json?.verdict}, exit ${m.code})`);
      ligne(cap.length === 2 && cap.every(f => f.sev === 'bloquant' && /^390px — capture MANQUANTE/.test(f.msg) && /capture impossible a 390 px/.test(f.msg)),
        `run-oracles-design · sens rouge : un constat bloquant CAP-1 par thème qui nomme 390 px et reprend le motif de render_page (obtenu ×${cap.length})`);
      // TF-3293 (décision R-58 du 18/12/2026) — LE REMÈDE DE CAP-1 NE CONTREDIT PAS LA RÈGLE D11. Le 17/12/2026, une page de 81 425 px à 390 px a été refusée
      // avec « la découper » : suivi à la lettre, le conseil a donné 4 fichiers HTML reliés, contraires à D11 (un document long se découpe en VUES d'un
      // fichier unique, pas en fichiers). Le message nomme désormais le composant d'onglets du socle (tabs.js) et la règle (D11), et interdit les fichiers séparés.
      ligne(cap.length === 2 && cap.every(f => /tabs\.js/.test(f.msg) && /D11/.test(f.msg) && /jamais en fichiers séparés/.test(f.msg) && !/la découper/.test(f.msg)),
        `run-oracles-design · sens rouge : le remède de CAP-1 renvoie au composant d'onglets (tabs.js, D11) et dit « jamais en fichiers séparés », sans conseil nu de découper (obtenu ×${cap.length} : ${JSON.stringify(cap.map(f => ({ tabs: /tabs\.js/.test(f.msg), d11: /D11/.test(f.msg), sep: /jamais en fichiers séparés/.test(f.msg), nu: /la découper/.test(f.msg) })))})`);
      const autres = (m.json?.oracles || []).filter(o => o.verdict === 'FAIL' && !/^render_page/.test(o.oracle));
      const bloquantsAutres = rendus(m.json).flatMap(o => o.findings.filter(f => f.sev === 'bloquant' && f.regle !== 'CAP-1'));
      ligne(autres.length === 0 && bloquantsAutres.length === 0,
        'run-oracles-design · sens rouge : pour la bonne raison, aucun autre oracle ni aucun autre constat bloquant ne rougit');
      const deux = jouer('run-oracles-design.mjs', [fx('rendu-l2-verte.html'), '--rendu'], { FAUX_RENDU_MANQUE: '768,390' });
      const nommees = new Set((deux.json?.oracles || []).flatMap(o => (o.findings || []).filter(f => f.regle === 'CAP-1').map(f => f.msg.split('px')[0])));
      ligne(deux.code === 1 && nommees.has('390') && nommees.has('768') && nommees.size === 2,
        `run-oracles-design · sens rouge : deux largeurs manquantes (768 et 390) sont nommées l'une et l'autre (obtenu ${[...nommees].join(',')})`);

      // rendu-comparatif
      const cmp = ['--avant', fx('comparatif-avant.html'), '--apres', fx('comparatif-avant.html')];
      const v = jouer('rendu-comparatif.mjs', cmp);
      ligne(v.code === 0 && v.json?.verdict === 'PASS' && !(v.json?.findings || []).some(f => f.regle === 'RC-3'),
        `rendu-comparatif · sens vert : toutes les largeurs capturées des deux côtés, PASS, exit 0 (obtenu ${v.json?.verdict}, exit ${v.code})`);
      for (const [env, cotes] of [
        [{ FAUX_RENDU_MANQUE: '390' }, ['avant', 'après']],
        [{ FAUX_RENDU_MANQUE_APRES: '390' }, ['après']],
        [{ FAUX_RENDU_MANQUE_AVANT: '390' }, ['avant']],
      ]) {
        const r = jouer('rendu-comparatif.mjs', cmp, env);
        const rc3 = (r.json?.findings || []).filter(f => f.regle === 'RC-3');
        const vus = new Set(rc3.map(f => /côté « (avant|après) »/.exec(f.msg)?.[1]));
        ligne(r.code === 1 && r.json?.verdict === 'FAIL' && rc3.length === 2 * cotes.length
            && rc3.every(f => f.sev === 'bloquant' && /à 390px/.test(f.msg) && /^390px, thème (clair|sombre)$/.test(f.ou))
            && cotes.every(c => vus.has(c)) && vus.size === cotes.length,
          `rendu-comparatif · sens rouge · capture de 390 px manquante ${cotes.length === 2 ? 'des deux côtés' : `côté « ${cotes[0]} » seulement`} : RC-3 bloquant, 390 nommée, thèmes clair et sombre, FAIL exit 1 — l'ancien code rendait PASS (obtenu ${r.json?.verdict}, ×${rc3.length})`);
      }
    }
  } finally {
    fs.rmSync(maison, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2957 (décision R-58 du 01/12/2026) — UN ENFANT DU LANCEUR EST BORNÉ, ET LA MAIN SE REND DÈS QUE SON VERDICT EST ÉCRIT. Le 30/11/2026,
// 3 critiques sur 8 jouées par `run-oracles-design --rendu` sur un poste chargé se sont arrêtées après 300 s sans calcul (2 avec un rendu en
// SKIP) : render_page.py, oracle-a11y.py et les oracles, parents d'un navigateur, étaient attendus sans délai, et un enfant qui ne rend pas
// la main suspendait le lanceur pour toujours, verdict écrit ou non. Ce bloc joue la bibliothèque à l'unité (un enfant qui rend la main, un
// enfant dont le verdict est écrit mais qui reste vivant, un enfant muet), puis le point d'entrée de bout en bout avec un faux render_page.py
// (fixtures/faux-render-page.py) qui écrit son verdict et ne s'arrête pas, ou n'écrit rien. Chaque descendant « navigateur » est vérifié ARRÊTÉ.
{
  console.log('\nlib/lancer-borne.mjs (TF-2957) — un enfant est borné, la main est rendue dès que son verdict est écrit');
  const { lancerBorne } = await import('./lib/lancer-borne.mjs');
  const vivant = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const dossierBorne = fs.mkdtempSync(path.join(os.tmpdir(), 'lancer-borne-'));
  const pidsDe = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map(Number) : []);
  // Filet de la recette : un descendant resté vivant (le code d'avant, ou une régression) est arrêté PAR SON PID, jamais par un motif de nom.
  const arreterRestes = f => { for (const pid of pidsDe(f)) { try { process.kill(pid, 'SIGKILL'); } catch { /* déjà arrêté */ } } };
  try {
    const enfant = fx('enfant-reste-vivant.cjs');
    const normal = lancerBorne(process.execPath, ['-e', 'console.log(JSON.stringify({ ok: 1 }))'], { delaiS: 60, graceS: 5 });
    ligne(normal.arret === null && normal.status === 0 && JSON.parse(normal.stdout).ok === 1,
      `sens vert · un enfant qui rend la main de lui-même : sa sortie et son code sont rendus tels quels, aucun arrêt (obtenu arret ${normal.arret}, exit ${normal.status})`);

    const pidsVerdict = path.join(dossierBorne, 'verdict.pids');
    const t0 = Date.now();
    const v = lancerBorne(process.execPath, [enfant, 'verdict', pidsVerdict], { delaiS: 120, graceS: 2 });
    const dureeV = (Date.now() - t0) / 1000;
    let jv = null; try { jv = JSON.parse(v.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    ligne(v.arret === 'apres_verdict' && jv?.verdict === 'PASS' && dureeV < 60,
      `sens rouge, corrigé · verdict complet écrit puis enfant qui reste vivant : la main est rendue ${dureeV.toFixed(1)} s plus tard avec le verdict lu tel qu'écrit, arrêt « apres_verdict » (obtenu ${v.arret}, ${jv?.verdict})`);
    ligne(pidsDe(pidsVerdict).length === 1 && pidsDe(pidsVerdict).every(p => !vivant(p)) && jv?.descendant === pidsDe(pidsVerdict)[0],
      'sens rouge, corrigé · le descendant « navigateur » de cet enfant est arrêté avec lui, par le PID de l\'enfant et son arbre (aucun processus ne reste)');
    arreterRestes(pidsVerdict);

    const pidsSilence = path.join(dossierBorne, 'silence.pids');
    const t1 = Date.now();
    const m = lancerBorne(process.execPath, [enfant, 'silence', pidsSilence], { delaiS: 4, graceS: 2 });
    const dureeM = (Date.now() - t1) / 1000;
    ligne(m.arret === 'delai' && m.stdout === '' && dureeM < 60 && pidsDe(pidsSilence).every(p => !vivant(p)) && pidsDe(pidsSilence).length === 1,
      `sens rouge, corrigé · aucun verdict dans le délai : arrêt « delai » après ${dureeM.toFixed(1)} s, sortie vide, descendant arrêté (obtenu ${m.arret}, ${pidsDe(pidsSilence).length} descendant)`);
    arreterRestes(pidsSilence);

    const absent = lancerBorne('programme-qui-n-existe-pas-2957', [], { delaiS: 10, graceS: 2 });
    ligne(absent.error && /exécution impossible/.test(absent.error.message) && absent.arret === null,
      'porte · un exécutable absent rend une erreur motivée, jamais un verdict (obtenu ' + (absent.error?.message || 'aucune erreur') + ')');

    // De bout en bout : run-oracles-design --rendu avec un faux render_page.py qui écrit son verdict puis ne rend pas la main.
    const maison = path.join(dossierBorne, 'maison');
    for (const [source, cible] of [
      ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
      ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
    ]) {
      const dest = path.join(maison, ...cible);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(fx(source), dest);
    }
    const lancerRendu = (env, delaiMax) => {
      const debut = Date.now();
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx('rendu-l2-verte.html'), '--rendu', '--json-only'], {
        encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: delaiMax * 1000,
        env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1', FAUX_RENDU_MANQUE: '', FAUX_RENDU_MANQUE_AVANT: '', FAUX_RENDU_MANQUE_APRES: '', ...env },
      });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, rendu_la_main: !r.error, duree: (Date.now() - debut) / 1000 };
    };
    const rendusDe = j => (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
    const sonde = lancerRendu({}, 120);
    if (rendusDe(sonde.json).some(o => o.verdict === 'SKIP')) {
      console.log(`  SKIP  outillage de rendu (Python avec playwright) indisponible : ${rendusDe(sonde.json)[0]?.raison || ''}`);
      sautes.push('lanceur borné de bout en bout');
    } else {
      const pidsRendu = path.join(dossierBorne, 'rendu.pids');
      const vivantRendu = lancerRendu({ FAUX_RENDU_RESTE_VIVANT: '1', FAUX_RENDU_PID_FICHIER: pidsRendu, FORGE_DESIGN_GRACE_S: '2', FORGE_DESIGN_DELAI_S: '60' }, 150);
      const arretsDits = rendusDe(vivantRendu.json).flatMap(o => o.non_juge).filter(n => /verdict complet écrit mais processus encore vivant 2 s plus tard/.test(n));
      ligne(vivantRendu.rendu_la_main && vivantRendu.code === 0 && vivantRendu.json?.verdict === 'PASS' && rendusDe(vivantRendu.json).length === 2 && rendusDe(vivantRendu.json).every(o => o.verdict === 'PASS'),
        `run-oracles-design --rendu · render_page.py qui écrit son verdict puis ne rend pas la main : le lanceur rend la sienne en ${vivantRendu.duree.toFixed(0)} s, rendu clair ET sombre PASS lus tels qu'écrits, exit 0 (obtenu ${vivantRendu.json?.verdict ?? 'aucun verdict, lanceur resté pris'}, exit ${vivantRendu.code})`);
      ligne(arretsDits.length === 2,
        `run-oracles-design --rendu · l'arrêt est DIT, un non_juge par rendu (clair, sombre) : « verdict complet écrit mais processus encore vivant » (obtenu ×${arretsDits.length})`);
      ligne(pidsDe(pidsRendu).length === 2 && pidsDe(pidsRendu).every(p => !vivant(p)),
        `run-oracles-design --rendu · les ${pidsDe(pidsRendu).length} navigateurs que render_page.py avait ouverts sont fermés (aucun processus ne reste)`);
      arreterRestes(pidsRendu);

      const pidsMuet = path.join(dossierBorne, 'muet.pids');
      const muet = lancerRendu({ FAUX_RENDU_SANS_VERDICT: '1', FAUX_RENDU_PID_FICHIER: pidsMuet, FORGE_DESIGN_DELAI_S: '4', FORGE_DESIGN_GRACE_S: '2' }, 150);
      const skips = rendusDe(muet.json).filter(o => o.verdict === 'SKIP' && /aucun verdict après 4 s/.test(o.raison || ''));
      ligne(muet.rendu_la_main && muet.code === 2 && muet.json?.verdict === 'SKIP' && skips.length === 2,
        `run-oracles-design --rendu · render_page.py muet : SKIP motivé « aucun verdict après 4 s » pour chaque rendu, verdict d'ensemble SKIP exit 2 — jamais PASS (obtenu ${muet.json?.verdict ?? 'aucun verdict, lanceur resté pris'}, exit ${muet.code}, ${muet.duree.toFixed(0)} s)`);
      ligne(pidsDe(pidsMuet).length === 2 && pidsDe(pidsMuet).every(p => !vivant(p)),
        `run-oracles-design --rendu · les ${pidsDe(pidsMuet).length} navigateurs du render_page.py muet sont fermés`);
      arreterRestes(pidsMuet);
    }
  } finally {
    fs.rmSync(dossierBorne, { recursive: true, force: true, maxRetries: 5 });
  }
}

// TF-2956 (décision R-58 du 01/12/2026) — oracle-contraste-series AU DÉTAIL, puis dans la critique (run-oracles-design). L'agrégat est joué
// avec un faux render_page.py (fixtures/faux-render-page.py) dans un faux dossier personnel : le rendu de la page par l'oracle est réel
// (Playwright), celui de render_page.py ne l'est pas, ce qui est jugé ici est l'entrée de l'oracle dans le point d'entrée unique.
{
  console.log('\noracle-contraste-series (TF-2956) — la couleur d\'une série contre son fond, aux deux sens, puis dans la critique');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('oracle-contraste-series (détail)');
  } else {
    const dossierCS = fs.mkdtempSync(path.join(os.tmpdir(), 'contraste-series-'));
    try {
      const lancerCS = (page, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-contraste-series.mjs'), page, ...plus, '--json-only'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const durs = (json?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
        return { code: r.status, json, durs, regles: [...new Set(durs.map(f => f.regle))].sort().join(' ') };
      };
      const cs = nom => fx(nom);

      const vert = lancerCS(cs('contraste-series-verte.html'));
      ligne(vert.code === 0 && vert.json?.verdict === 'PASS' && vert.durs.length === 0 && vert.json?.findings?.[0]?.msg === 'CS1–CS2 sans écart'
        && vert.json.non_juge.some(n => /^mesuré : 6 marque\(s\) de série et 3 jeton\(s\) de série sur 1 page\(s\)/.test(n)),
        `sens vert · trois séries à 3:1 au moins en clair et en sombre : PASS exit 0, « CS1–CS2 sans écart », et le non_juge dit ce qui a été mesuré (6 marques, 3 jetons) (obtenu ${vert.json?.verdict}, exit ${vert.code})`);

      const rouge = lancerCS(cs('contraste-series-rouge.html'));
      const cs1 = rouge.durs.filter(f => f.regle === 'CS1'), cs2 = rouge.durs.filter(f => f.regle === 'CS2');
      ligne(rouge.code === 1 && cs1.length === 6 && cs2.length === 6,
        `sens rouge · pastels sur le clair, teintes sombres sur le sombre : FAIL exit 1, CS1 ×6 (3 couleurs × 2 thèmes, marques groupées) et CS2 ×6 (3 jetons × 2 thèmes) (obtenu CS1 ×${cs1.length}, CS2 ×${cs2.length}, exit ${rouge.code})`);
      ligne(cs1.some(f => /#F6D6A8 sur #FFFFFF, contraste 1\.39:1 < 3:1.*thème clair/.test(f.msg)) && cs1.some(f => /#1E3A8A sur #111827, contraste 1\.71:1 < 3:1.*thème sombre/.test(f.msg))
        && cs2.some(f => /--series-1 : couleur #F6D6A8 sur #FFFFFF \(--surface\), contraste 1\.39:1/.test(f.msg)),
        'sens rouge · la couleur CALCULÉE, le fond effectif, le rapport et le thème sont dits (#F6D6A8 sur #FFFFFF à 1,39:1 en clair ; #1E3A8A sur #111827 à 1,71:1 en sombre ; jeton --series-1 contre --surface)');
      ligne(cs1.every(f => /série .*\[data-serie=|série (rect|path)/.test(f.msg)) && !rouge.json.findings.some(f => /grille/.test(f.msg)),
        'sens rouge · les séries sont nommées (data-serie, forme du graphique) et les lignes de grille du graphique, nommées « grille », ne sont pas jugées comme des séries');

      // TF-3156 (décision R-58 du 07/12/2026) — une boîte de nœud (<rect> reconnu, peint par son remplissage, qui porte du texte) n'est pas une
      // marque de série. Avant : l'exemple de référence de digit-ai-schemas rendait 7 constats CS1 sur ses boîtes (1,05:1 à 1,15:1 sur #F7F8FA).
      // Deux fixtures jumelles : la verte (trois boîtes pastel + une vraie barre à 6,1:1) FAILait avant, passe ; la rouge garde ses vraies séries accusées.
      const noeudsVert = lancerCS(cs('contraste-series-noeuds-verte.html'));
      ligne(noeudsVert.code === 0 && noeudsVert.json?.verdict === 'PASS' && noeudsVert.durs.length === 0
        && noeudsVert.json.non_juge.some(n => /^3 boîte\(s\) de nœud \(<rect> reconnu, peint par son remplissage, qui porte du texte\) non jugée\(s\) comme série/.test(n))
        && noeudsVert.json.non_juge.some(n => /^mesuré : 1 marque\(s\) de série et 0 jeton\(s\)/.test(n)),
        `boîtes de nœud, sens vert · trois boîtes pastel à texte (1,05:1 à 1,15:1) ne sont plus accusées, la vraie barre (#1D4ED8) est mesurée : PASS exit 0, « 3 boîte(s) de nœud » au non_juge (obtenu ${noeudsVert.json?.verdict}, exit ${noeudsVert.code}, ${noeudsVert.durs.length} écart(s))`);
      const noeudsRouge = lancerCS(cs('contraste-series-noeuds-rouge.html'));
      const nr = noeudsRouge.durs.filter(f => f.regle === 'CS1');
      ligne(noeudsRouge.code === 1 && nr.length === 3
        && [['#F6D6A8', 'b-dessus'], ['#A5C8FF', 'b-nue'], ['#A7E3CC', 'b-declaree\\[data-serie="Registre"\\]']].every(([c, n]) => nr.some(f => new RegExp(`série rect\\.${n} : couleur ${c} sur #F7F8FA, contraste [0-9.]+:1 < 3:1`).test(f.msg)))
        && !nr.some(f => /#FEF3C7|#FCA5A5/.test(f.msg))
        && noeudsRouge.json.non_juge.some(n => /^2 boîte\(s\) de nœud /.test(n)),
        `boîtes de nœud, sens rouge · les vraies séries restent accusées (barre à valeur au-dessus #F6D6A8, barre nue #A5C8FF, barre DÉCLARÉE à texte et trait #A7E3CC) : FAIL exit 1, CS1 ×3, sans #FEF3C7 (boîte) ni #FCA5A5 (barre étiquetée non déclarée : limite dite, 2 boîtes comptées) (obtenu CS1 ×${nr.length}, exit ${noeudsRouge.code})`);
      // Le rect peint par son seul trait (cadre de voie, fill none) ne tombe pas dans l'exception : il reste jugé comme avant.
      const cadre = path.join(dossierCS, 'cadre-trait.html');
      fs.writeFileSync(cadre, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cadre</title></head><body style="background:#F7F8FA"><figure>'
        + '<svg role="img" aria-label="Un cadre à trait pâle" width="300" height="150" viewBox="0 0 300 150"><rect x="10" y="10" width="200" height="100" fill="none" stroke="#CBD5E1" stroke-width="2"/>'
        + '<text x="110" y="65" text-anchor="middle" font-size="12">Voie</text><rect x="230" y="30" width="50" height="100" fill="#1D4ED8"/></svg></figure></body></html>', 'utf8');
      const cadreR = lancerCS(cadre);
      ligne(cadreR.code === 1 && cadreR.durs.length === 1 && /couleur #CBD5E1 sur #F7F8FA, contraste 1\.\d+:1 < 3:1/.test(cadreR.durs[0].msg) && !cadreR.json.non_juge.some(n => /boîte\(s\) de nœud/.test(n)),
        `boîtes de nœud, périmètre · un rect peint par son seul trait (fill none), même avec du texte dedans, reste jugé comme série : FAIL exit 1, CS1 ×1 (#CBD5E1), aucune boîte comptée (obtenu ${cadreR.json?.verdict}, ${cadreR.durs.length} écart(s))`);

      // Pas de série déclarée ni reconnue : SKIP motivé que l'agrégat dit SANS OBJET, jamais un PASS.
      const sans = lancerCS(cs('tokens-verte.html'));
      ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && /^aucune série à juger dans le document/.test(sans.json?.non_juge?.[0] || ''),
        `sens SANS OBJET · une page sans série déclarée ni reconnue : SKIP exit 2, « aucune série à juger » en tête du non_juge — jamais un PASS (obtenu ${sans.json?.verdict}, exit ${sans.code})`);

      // Un dégradé n'a pas de couleur unique : compté, dit, non mesuré (et la page, sans autre série, reste SANS OBJET).
      const degrade = path.join(dossierCS, 'degrade.html');
      fs.writeFileSync(degrade, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Dégradé</title></head><body style="background:#fff"><figure>'
        + '<svg role="img" aria-label="Série en dégradé" width="300" height="150" viewBox="0 0 300 150"><defs><linearGradient id="g"><stop offset="0" stop-color="#ddd"/><stop offset="1" stop-color="#eee"/></linearGradient></defs>'
        + '<rect x="10" y="10" width="100" height="100" fill="url(#g)"/><rect x="150" y="30" width="100" height="100" fill="#1D4ED8"/></svg></figure></body></html>', 'utf8');
      const d = lancerCS(degrade);
      ligne(d.code === 0 && d.json?.verdict === 'PASS' && d.json.non_juge.some(n => /^1 série\(s\) peinte\(s\) par un dégradé, un motif ou une image : couleur non mesurée/.test(n)),
        `non jugé dit · une série en dégradé n'est pas mesurée et le dit au non_juge, l'autre (#1D4ED8 sur blanc) est jugée : PASS exit 0 (obtenu ${d.json?.verdict}, exit ${d.code})`);

      // Les portes : cible absente, certificat hors boucle locale.
      const absente = lancerCS(path.join(dossierCS, 'absente.html'));
      ligne(absente.code === 2 && absente.json?.verdict === 'SKIP' && /cible introuvable/.test(absente.json?.non_juge?.[0] || ''), 'porte · une cible introuvable rend SKIP exit 2 avec son motif, jamais PASS');
      const tiers = lancerCS('https://exemple.invalid/page', '--accepter-certificat-local');
      ligne(tiers.code === 2 && tiers.json?.verdict === 'SKIP' && /REFUSÉ/.test(tiers.json?.non_juge?.[0] || ''), 'porte · --accepter-certificat-local refusé pour un hôte hors boucle locale : SKIP exit 2, rien n\'est jugé');

      // Dans la critique : run-oracles-design, avec un faux dossier personnel (render_page.py et oracle-a11y.py factices).
      const maison = path.join(dossierCS, 'maison');
      for (const [source, cible] of [
        ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
        ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
      ]) {
        const dest = path.join(maison, ...cible);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(fx(source), dest);
      }
      const agreger = (page, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, ...plus, '--json-only'], {
          encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1' },
        });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const o = (json?.oracles || []).find(x => x.oracle === 'oracle-contraste-series');
        return { code: r.status, json, o, sansObjet: (json?.non_juge || []).filter(n => /^oracle-contraste-series : SANS OBJET/.test(n)) };
      };
      const sonde = agreger(cs('contraste-series-verte.html'), '--rendu');
      if ((sonde.json?.oracles || []).some(x => /^render_page/.test(x.oracle) && x.verdict === 'SKIP')) {
        console.log('  SKIP  critique de bout en bout : outillage de rendu (Python avec playwright) indisponible pour render_page.py factice');
        sautes.push('oracle-contraste-series (critique)');
      } else {
        ligne(sonde.o?.verdict === 'PASS' && sonde.sansObjet.length === 0,
          `critique · --rendu sur la page verte : oracle-contraste-series est joué et PASS (obtenu ${sonde.o?.verdict ?? 'absent'})`);
        const r = agreger(cs('contraste-series-rouge.html'), '--rendu');
        ligne(r.o?.verdict === 'FAIL' && r.o.findings.some(f => f.regle === 'CS1') && r.o.findings.some(f => f.regle === 'CS2') && r.o.ecarts_durs === 12,
          `critique · --rendu sur la page rouge : oracle-contraste-series FAIL (CS1 ×6, CS2 ×6) dans l'agrégat — des couleurs de séries sous 3:1 ne passent plus la critique (obtenu ${r.o?.verdict ?? 'absent'}, ${r.o?.ecarts_durs} écarts durs)`);
        const statique = agreger(cs('contraste-series-rouge.html'));
        ligne(statique.o === undefined && statique.sansObjet.length === 1 && /ni --rendu ni --instance/.test(statique.sansObjet[0]),
          'critique · sans --rendu ni --instance : le juge n\'est pas lancé et le dit SANS OBJET à voix haute, jamais un PASS muet');
        const instance = agreger(cs('contraste-series-verte.html'), '--instance', cs('contraste-series-rouge.html'));
        ligne(instance.o?.verdict === 'FAIL' && instance.o.findings.some(f => f.regle === 'CS1'),
          `critique · --instance : l'écran servi est jugé lui-même, la page rouge servie rend FAIL même si la page de conception est verte (obtenu ${instance.o?.verdict ?? 'absent'})`);
        const seul = agreger(cs('contraste-series-rouge.html'), '--oracle', 'contraste-series');
        ligne(seul.json?.oracles?.length === 1 && seul.o?.verdict === 'FAIL' && seul.code === 1,
          `critique · --oracle contraste-series joue ce seul juge sur la page rendue (obtenu ${seul.json?.oracles?.length} oracle, ${seul.o?.verdict}, exit ${seul.code})`);
        const sansSerie = agreger(cs('tokens-verte.html'), '--rendu');
        ligne(sansSerie.o === undefined && sansSerie.sansObjet.length === 1 && /aucune série à juger/.test(sansSerie.sansObjet[0]),
          'critique · une page sans série : SANS OBJET dit, l\'agrégat ne tombe pas en INDÉTERMINÉ pour autant');
      }
    } finally {
      fs.rmSync(dossierCS, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-3017 (02/12/2026, retour de Produit-82) — oracle-effets-controles AU DÉTAIL, puis dans la critique (run-oracles-design). Les pages d'essai sont
// écrites dans un dossier jetable : chacune porte UN cas (même libellé, lien et lien, bouton à script, contrôle caché, menu replié, méthode forcée,
// formulaire GET, lignes bâties par script, carte, absence de ligne). L'agrégat est joué avec un faux render_page.py dans un faux dossier personnel,
// comme pour oracle-contraste-series : ce qui est jugé ici est l'entrée de l'oracle dans le point d'entrée unique.
{
  console.log('\noracle-effets-controles (TF-3017) — deux contrôles d\'une ligne, un seul effet : aux deux sens, puis dans la critique');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('oracle-effets-controles (détail)');
  } else {
    const dossierEC = fs.mkdtempSync(path.join(os.tmpdir(), 'effets-controles-'));
    try {
      const lancerEC = (page, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-effets-controles.mjs'), page, ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const durs = (json?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
        const ec1 = (json?.findings || []).filter(f => f.regle === 'EC1'), ec2 = (json?.findings || []).filter(f => f.regle === 'EC2');
        return { code: r.status, json, durs, ec1, ec2 };
      };
      // une page d'essai : un tableau dont chaque ligne est donnée en HTML brut (cellules), sous un en-tête
      const page = (nom, corps, { avant = '', apres = '' } = {}) => {
        const f = path.join(dossierEC, nom);
        fs.writeFileSync(f, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${nom}</title><style>body{font-family:sans-serif}td,th{padding:6px}form{display:inline-block;margin:0}</style></head><body>${avant}${corps}${apres}</body></html>`, 'utf8');
        return f;
      };
      const tableau = lignes => `<table><thead><tr><th>Nom</th><th>Actions</th></tr></thead><tbody>${lignes.map(l => `<tr><td>${l[0]}</td><td>${l[1]}</td></tr>`).join('')}</tbody></table>`;
      const envoi = (action, champs, libelle, extra = '') => `<form method="post" action="${action}">${Object.entries(champs).map(([n, v]) => `<input type="hidden" name="${n}" value="${v}">`).join('')}<button type="submit"${extra}>${libelle}</button></form>`;

      // ── Les deux sens, sur les fixtures de la table CAS ──
      const vert = lancerEC(fx('effets-controles-verte.html'));
      ligne(vert.code === 0 && vert.json?.verdict === 'PASS' && vert.durs.length === 0 && vert.json?.findings?.[0]?.msg === 'EC1–EC2 sans écart'
        && vert.json.non_juge.some(n => /^mesuré : 6 contrôle\(s\) sur 2 ligne\(s\) ou carte\(s\), dont 2 à deux contrôles ou plus comparée\(s\)/.test(n)),
        `sens vert · la ligne sans le bouton « Accorder Opérateur » : PASS exit 0, « EC1–EC2 sans écart », le non_juge dit ce qui a été comparé (6 contrôles, 2 lignes) (obtenu ${vert.json?.verdict}, exit ${vert.code})`);
      const rouge = lancerEC(fx('effets-controles-rouge.html'));
      const e = rouge.ec1[0];
      ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && rouge.ec1.length === 1 && rouge.ec2.length === 0 && e?.sev === 'bloquant' && e?.nb_lignes === 2,
        `sens rouge · le sélecteur de rôle ET le bouton « Accorder Opérateur » sur chaque ligne : FAIL exit 1, UN constat EC1 bloquant qui groupe les 2 lignes (obtenu ${rouge.ec1.length} EC1, ${e?.nb_lignes} ligne(s), exit ${rouge.code})`);
      ligne(/« Appliquer » \(bouton d'envoi d'un formulaire à choix, le sélecteur « Rôle » sur « Opérateur »\)/.test(e?.msg || '') && /« Accorder Opérateur » \(bouton d'envoi\)/.test(e?.msg || '')
        && /POST \/identites\/role \(id=1, role=operateur\)/.test(e?.msg || '') && /Alice Martin/.test(e?.msg || ''),
        'sens rouge · le constat nomme la ligne, les deux contrôles, la valeur du sélecteur qui coïncide (« Opérateur ») et l\'effet (POST /identites/role, id=1, role=operateur)');
      const reg0 = rouge.json?.registre?.[0];
      ligne(reg0?.controles?.length === 4 && /^POST \/identites\/role \(id=1, role=lecteur\)$/.test(reg0.controles.find(c => c.libelle === 'Appliquer')?.effet || '')
        && reg0.controles.find(c => c.libelle === 'Appliquer')?.variantes === 3 && /^GET \/identites\/1$/.test(reg0.controles.find(c => c.libelle === 'Détail')?.effet || ''),
        'relevé · le registre rend, par ligne, l\'effet de chaque contrôle : la VALEUR CHOISIE du sélecteur (role=lecteur) avec ses 3 variantes, le lien (GET /identites/1), le bouton (POST…/revoquer)');
      ligne(!(rouge.json?.findings || []).some(f => /tok-/.test(f.msg)), 'sens rouge · les jetons anti-falsification, différents d\'un formulaire à l\'autre, ne comptent pas dans l\'effet (la collision est vue malgré eux)');

      // ── Cas par page d'essai ──
      const memeLibelle = lancerEC(page('meme-libelle.html', tableau([['A', envoi('/x/supprimer', { id: 1 }, 'Supprimer') + envoi('/x/supprimer', { id: 1 }, 'Supprimer')], ['B', envoi('/x/supprimer', { id: 2 }, 'Supprimer') + '<a href="/x/2">Voir</a>']])));
      ligne(memeLibelle.code === 0 && memeLibelle.durs.length === 0 && memeLibelle.ec2.length === 0,
        `même libellé · deux boutons « Supprimer » vers le même effet ne sont pas signalés (« même libellé, même cible » est la règle C15, admise) (obtenu ${memeLibelle.json?.verdict}, ${memeLibelle.ec1.length} EC1)`);
      const autreObjet = lancerEC(page('autre-objet.html', tableau([['A', `<form method="post" action="/x/role"><input type="hidden" name="id" value="1"><select name="role"><option value="lecteur" selected>Lecteur</option><option value="operateur">Opérateur</option></select><button>Appliquer</button></form>${envoi('/x/role', { id: 2, role: 'operateur' }, 'Accorder Opérateur')}`], ['B', '<a href="/x/b">Voir</a><a href="/x/b/edit">Éditer</a>']])));
      ligne(autreObjet.code === 0 && autreObjet.ec1.length === 0,
        `autre objet · le bouton accorde le rôle à l'identité 2 sur la ligne de l'identité 1 : ce n'est pas le même effet, aucun constat (obtenu ${autreObjet.json?.verdict}, ${autreObjet.ec1.length} EC1)`);
      const radios = lancerEC(page('radios.html', tableau([['A', `<form method="post" action="/x/role"><input type="hidden" name="id" value="1"><label><input type="radio" name="role" value="lecteur" checked>Lecteur</label><label><input type="radio" name="role" value="operateur">Opérateur</label><button>Enregistrer</button></form>${envoi('/x/role', { id: 1, role: 'operateur' }, 'Promouvoir')}`], ['B', '<a href="/x/b">Voir</a>']])));
      ligne(radios.code === 1 && radios.ec1.length === 1 && /boutons? radio|sélecteur « role » sur « Opérateur »|sélecteur « [^»]+ » sur « Opérateur »/.test(radios.ec1[0]?.msg || ''),
        `boutons radio · un groupe de boutons radio dont l'option « Opérateur » coïncide avec le bouton « Promouvoir » : FAIL, la valeur choisie est nommée (obtenu ${radios.json?.verdict}, ${radios.ec1.length} EC1)`);
      const script = lancerEC(page('script.html', tableau([['Ligne A', '<button type="button" data-action="accorder-operateur" data-id="3">Accorder</button><button type="button" data-action="accorder-operateur" data-id="3" aria-label="Promouvoir"><svg width="12" height="12"></svg></button>'], ['Ligne B', '<button type="button" data-action="accorder-operateur" data-id="4">Accorder</button><button type="button" data-action="accorder-operateur" data-id="5">Promouvoir</button>']])));
      ligne(script.code === 1 && script.ec1.length === 1 && script.ec1[0].nb_lignes === 1 && /« Promouvoir » \(bouton à script\)/.test(script.ec1[0].msg) && /Ligne A — ligne n° 1/.test(script.ec1[0].msg),
        `bouton à script · deux boutons au même data-action et au même data-id (l'un nommé par aria-label) : FAIL sur la ligne 1 seule ; sur la ligne 2, data-id différents, rien (obtenu ${script.json?.verdict}, ${script.ec1.length} EC1)`);
      const sansAttribut = lancerEC(page('sans-attribut.html', tableau([['A', '<button type="button" onclick="x()">Accorder</button><button type="button" onclick="x()">Promouvoir</button>'], ['B', '<a href="/x/b">Voir</a><button type="button" onclick="y()">Plus</button>']])));
      ligne(sansAttribut.code === 2 && sansAttribut.json?.verdict === 'SKIP' && /^aucune ligne ni carte à juger/.test(sansAttribut.json?.non_juge?.[0] || '') && sansAttribut.json.non_juge.some(n => /^3 bouton\(s\) à script sans attribut déclaratif : effet non lisible, non comparé/.test(n)),
        `bouton sans attribut · un bouton à script qui ne déclare rien n'est ni deviné ni comparé, et le non_juge le compte : SKIP exit 2, jamais un PASS (obtenu ${sansAttribut.json?.verdict}, exit ${sansAttribut.code})`);
      const cache = lancerEC(page('cache.html', tableau([['A', envoi('/x/role', { id: 1, role: 'operateur' }, 'Accorder Opérateur') + '<span style="display:none">' + envoi('/x/role', { id: 1, role: 'operateur' }, 'Promouvoir') + '</span><a href="/x/1">Voir</a>']])));
      ligne(cache.code === 0 && cache.ec1.length === 0 && cache.json?.non_juge?.some(n => /^1 contrôle\(s\) non rendu\(s\)/.test(n)),
        `contrôle caché · un doublon masqué par la mise en page (display: none) n'est pas un contrôle de la ligne, et le non_juge le compte (obtenu ${cache.json?.verdict}, ${cache.ec1.length} EC1)`);
      const menu = lancerEC(page('menu.html', tableau([['A', envoi('/x/role', { id: 1, role: 'operateur' }, 'Accorder Opérateur') + '<details><summary>Plus</summary>' + envoi('/x/role', { id: 1, role: 'operateur' }, 'Promouvoir') + '</details>']])));
      ligne(menu.code === 1 && menu.ec1.length === 1 && /« Promouvoir »/.test(menu.ec1[0].msg),
        `menu de ligne · le même effet porté par un bouton du menu replié (<details> fermé) est un contrôle de la ligne : FAIL (obtenu ${menu.json?.verdict}, ${menu.ec1.length} EC1)`);
      const methode = lancerEC(page('methode.html', tableau([['A', '<form method="post" action="/x/1"><input type="hidden" name="_method" value="delete"><button>Retirer</button></form><button type="button" hx-delete="/x/1">Supprimer</button>']])));
      ligne(methode.code === 1 && methode.ec1.length === 1 && /DELETE \/x\/1/.test(methode.ec1[0].msg),
        `méthode forcée · un formulaire POST dont le champ _method vaut delete et un bouton hx-delete vers la même adresse sont le même effet DELETE : FAIL (obtenu ${methode.json?.verdict}, ${methode.ec1.length} EC1)`);
      const formGet = lancerEC(page('formulaire-get.html', tableau([['A', '<form method="get" action="/liste"><input type="hidden" name="q" value="a"><button>Filtrer</button></form><a href="/liste?q=a#haut">Voir a</a>'], ['B', '<a href="/b">Voir</a>']])));
      ligne(formGet.code === 0 && formGet.json?.verdict === 'PASS' && formGet.ec1.length === 0 && formGet.ec2.length === 1 && formGet.ec2[0].sev === 'avertissement',
        `formulaire GET · un formulaire GET et un lien qui mènent à /liste?q=a (l'ancre est retirée) : EC2 en AVERTISSEMENT, PASS exit 0 — une navigation en double n'est pas un échec (obtenu ${formGet.json?.verdict}, ${formGet.ec2.length} EC2)`);
      const cartes = lancerEC(page('cartes.html', `<section class="grille"><article class="carte"><h3>Dossier 1</h3><a href="/d/1">Ouvrir</a><a href="/d/1">Voir le détail</a></article><article class="carte"><h3>Dossier 2</h3><a href="/d/2">Ouvrir</a><a href="/d/2">Voir le détail</a></article></section>`));
      ligne(cartes.code === 0 && cartes.ec2.length === 1 && cartes.ec2[0].nb_lignes === 2 && /carte n° 1/.test(cartes.ec2[0].msg) && cartes.json.mesures.lignes === 2,
        `carte · une carte répétée (classe carte) est une unité comme une ligne : « Ouvrir » et « Voir le détail » vers le même lien, EC2 sur 2 cartes en un constat (obtenu ${cartes.json?.verdict}, ${cartes.ec2.length} EC2, ${cartes.json?.mesures?.lignes} unités)`);
      const panneau = lancerEC(page('panneau.html', `<div class="card"><a href="/export">Exporter</a><a href="/export">Télécharger</a>${tableau([['A', '<a href="/a">Voir</a>'], ['B', '<a href="/b">Voir</a>']])}</div>`));
      ligne(panneau.code === 2 && panneau.json?.verdict === 'SKIP' && panneau.json.mesures.lignes === 2,
        `panneau · un panneau « card » qui contient le tableau n'est pas une unité (seule la ligne feuille l'est), et sa barre d'outils n'est pas comparée : SKIP, aucune ligne à deux contrôles (obtenu ${panneau.json?.verdict}, ${panneau.json?.mesures?.lignes} unités)`);
      const parScript = lancerEC(page('par-script.html', '<table><thead><tr><th>Nom</th><th>Actions</th></tr></thead><tbody id="t"></tbody></table>',
        { apres: `<script>document.getElementById('t').innerHTML = '<tr><td>Rendue</td><td><form method="post" action="/x/role"><input type="hidden" name="id" value="9"><button>Accorder</button></form><form method="post" action="/x/role"><input type="hidden" name="id" value="9"><button>Promouvoir</button></form></td></tr>';</script>` }));
      ligne(parScript.code === 1 && parScript.ec1.length === 1 && /Rendue/.test(parScript.ec1[0].msg),
        `page rendue · des lignes bâties par script après le chargement sont lues dans la page RENDUE, pas dans le fichier : FAIL (obtenu ${parScript.json?.verdict}, ${parScript.ec1.length} EC1)`);
      const sansLigne = lancerEC(page('sans-ligne.html', '<p>Aucun tableau.</p><a href="/a">Un</a><a href="/a">Deux</a>'));
      ligne(sansLigne.code === 2 && sansLigne.json?.verdict === 'SKIP' && /^aucune ligne ni carte à juger sur 1 écran\(s\) : ni ligne de table, ni carte reconnue/.test(sansLigne.json?.non_juge?.[0] || ''),
        `sans objet · une page sans ligne ni carte : SKIP exit 2, « aucune ligne ni carte à juger » en tête du non_juge — jamais un PASS (obtenu ${sansLigne.json?.verdict}, exit ${sansLigne.code})`);
      const unSeul = lancerEC(page('un-seul.html', tableau([['A', '<a href="/a">Voir</a>'], ['B', '<a href="/b">Voir</a>']])));
      ligne(unSeul.code === 2 && /2 ligne\(s\) ou carte\(s\) relevée\(s\), aucune ne porte deux contrôles/.test(unSeul.json?.non_juge?.[0] || ''),
        `sans objet · des lignes à un seul contrôle : SKIP exit 2, le non_juge dit que 2 lignes ont été relevées sans rien à comparer (obtenu ${unSeul.json?.verdict}, exit ${unSeul.code})`);

      // ── Les portes ──
      const absente = lancerEC(path.join(dossierEC, 'absente.html'));
      ligne(absente.code === 2 && absente.json?.verdict === 'SKIP' && /cible introuvable/.test(absente.json?.non_juge?.[0] || ''), 'porte · une cible introuvable rend SKIP exit 2 avec son motif, jamais PASS');
      const tiers = lancerEC('https://exemple.invalid/page', '--accepter-certificat-local');
      ligne(tiers.code === 2 && tiers.json?.verdict === 'SKIP' && /REFUSÉ/.test(tiers.json?.non_juge?.[0] || ''), 'porte · --accepter-certificat-local refusé pour un hôte hors boucle locale : SKIP exit 2, rien n\'est jugé');
      const statut = lancerEC(fx('effets-controles-rouge.html'), '--statut-attendu', '4o4');
      ligne(statut.code === 2 && statut.json?.verdict === 'SKIP' && /illisible/.test(statut.json?.non_juge?.[0] || ''), 'porte · --statut-attendu qui n\'est pas un code HTTP est refusé à voix haute (SKIP exit 2), jamais ignoré');

      // ── Dans la critique : run-oracles-design, avec un faux dossier personnel (render_page.py et oracle-a11y.py factices) ──
      const maison = path.join(dossierEC, 'maison');
      for (const [source, cible] of [
        ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
        ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
      ]) {
        const dest = path.join(maison, ...cible);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(fx(source), dest);
      }
      const agreger = (cible, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...plus, '--json-only'], {
          encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1' },
        });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const o = (json?.oracles || []).find(x => x.oracle === 'oracle-effets-controles');
        return { code: r.status, json, o, sansObjet: (json?.non_juge || []).filter(n => /^oracle-effets-controles : SANS OBJET/.test(n)) };
      };
      const statique = agreger(fx('effets-controles-rouge.html'));
      ligne(statique.o === undefined && statique.sansObjet.length === 1 && /ni --rendu ni --instance/.test(statique.sansObjet[0]),
        'critique · sans --rendu ni --instance : le juge n\'est pas lancé et le dit SANS OBJET à voix haute, jamais un PASS muet');
      const instance = agreger(fx('effets-controles-verte.html'), '--instance', fx('effets-controles-rouge.html'));
      ligne(instance.o?.verdict === 'FAIL' && instance.o.findings.some(f => f.regle === 'EC1') && instance.o.ecarts_durs === 1,
        `critique · --instance : l'écran servi est jugé lui-même, la page rouge servie rend FAIL (EC1) même si la page de conception est verte (obtenu ${instance.o?.verdict ?? 'absent'})`);
      const instanceVerte = agreger(fx('effets-controles-rouge.html'), '--instance', fx('effets-controles-verte.html'));
      ligne(instanceVerte.o?.verdict === 'PASS' && instanceVerte.sansObjet.length === 0,
        `critique · --instance : l'écran servi sans le doublon rend PASS même si la page de conception porte le doublon (obtenu ${instanceVerte.o?.verdict ?? 'absent'})`);
      const seul = agreger(fx('effets-controles-rouge.html'), '--oracle', 'effets-controles');
      ligne(seul.json?.oracles?.length === 1 && seul.o?.verdict === 'FAIL' && seul.code === 1,
        `critique · --oracle effets-controles joue ce seul juge sur la page rendue (obtenu ${seul.json?.oracles?.length} oracle, ${seul.o?.verdict}, exit ${seul.code})`);
      const seulSansLigne = agreger(path.join(dossierEC, 'sans-ligne.html'), '--oracle', 'effets-controles');
      ligne(seulSansLigne.o?.verdict === 'SKIP' && /aucune ligne ni carte à juger/.test(seulSansLigne.o?.raison || '') && seulSansLigne.code === 2,
        `critique · --oracle seul sur une page sans ligne : SKIP exit 2 avec son motif (obtenu ${seulSansLigne.o?.verdict}, exit ${seulSansLigne.code})`);
      const sonde = agreger(fx('effets-controles-verte.html'), '--rendu');
      if ((sonde.json?.oracles || []).some(x => /^render_page/.test(x.oracle) && x.verdict === 'SKIP')) {
        console.log('  SKIP  critique de bout en bout sous --rendu : outillage de rendu (Python avec playwright) indisponible pour render_page.py factice');
        sautes.push('oracle-effets-controles (critique --rendu)');
      } else {
        ligne(sonde.o?.verdict === 'PASS' && sonde.sansObjet.length === 0,
          `critique · --rendu sur la page verte : oracle-effets-controles est joué et PASS (obtenu ${sonde.o?.verdict ?? 'absent'})`);
        const r = agreger(fx('effets-controles-rouge.html'), '--rendu');
        ligne(r.o?.verdict === 'FAIL' && r.o.findings.some(f => f.regle === 'EC1') && r.o.ecarts_durs === 1,
          `critique · --rendu sur la page rouge : oracle-effets-controles FAIL (EC1) dans l'agrégat — un sélecteur et un bouton qui font la même chose ne passent plus la critique (obtenu ${r.o?.verdict ?? 'absent'}, ${r.o?.ecarts_durs} écart dur)`);
        const sansLigneRendu = agreger(fx('tokens-verte.html'), '--rendu');
        ligne(sansLigneRendu.o === undefined && sansLigneRendu.sansObjet.length === 1 && /aucune ligne ni carte à juger/.test(sansLigneRendu.sansObjet[0]),
          'critique · une page sans ligne ni carte : SANS OBJET dit, l\'agrégat ne tombe pas en INDÉTERMINÉ pour autant');
      }
    } finally {
      fs.rmSync(dossierEC, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// TF-3043 (03/12/2026, retour de Produit-82, RT-123) — oracle-navigation-servie AU DÉTAIL, puis dans la critique (run-oracles-design). Un badge d'état inerte
// (« Mise en service 0/3 ») a vécu 7 jours comme entrée du volet de navigation d'une page reprise d'une maquette qui le plaçait dans l'inspecteur ; render_page,
// oracle-exploitabilite et la comparaison des 6 écrans à la maquette étaient au vert. Les pages d'essai sont écrites dans un dossier jetable : chacune porte UN
// cas (le badge en paragraphe, en liste, les quatre liens sans page, le fragment, la page courante, le compteur, le titre de groupe, la bascule, l'action,
// le fil d'Ariane, l'aside, le contenu caché, le menu replié, la navigation bâtie par script, la maquette à deux écrans, les admissions, les portes). L'agrégat
// est joué avec un faux render_page.py dans un faux dossier personnel, comme pour oracle-effets-controles : ce qui est jugé ici est l'entrée de l'oracle dans le
// point d'entrée unique.
{
  console.log('\noracle-navigation-servie (TF-3043) — la navigation servie ne porte que des liens vers des pages, et la liste de la maquette : aux deux sens, puis dans la critique');
  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
    sautes.push('oracle-navigation-servie (détail)');
  } else {
    const dossierNS = fs.mkdtempSync(path.join(os.tmpdir(), 'navigation-servie-'));
    try {
      const maquetteNS = fx('navigation-servie-maquette.html');
      const lancerNS = (page, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'oracle-navigation-servie.mjs'), page, ...plus, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const de = regle => (json?.findings || []).filter(f => f.regle === regle);
        const durs = (json?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
        return { code: r.status, json, durs, ns0: de('NS0'), ns1: de('NS1'), ns2: de('NS2'), ns3: de('NS3'), ns4: de('NS4'), ns5: de('NS5'), nj: json?.non_juge || [] };
      };
      // une page d'essai : le corps est donné en HTML brut
      const page = (nom, corps, { apres = '' } = {}) => {
        const f = path.join(dossierNS, nom);
        fs.writeFileSync(f, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${nom}</title><style>body{font-family:sans-serif}nav a,nav p,nav li,nav span,nav div{display:block;padding:4px 8px}</style></head><body>${corps}${apres}</body></html>`, 'utf8');
        return f;
      };
      const liens = ['Tableau de bord', 'Identités', 'Journal', 'Paramètres'].map(l => `<a href="/${l.slice(0, 3).toLowerCase()}">${l}</a>`);

      // ── Les deux sens, sur les fixtures de la table CAS ──
      const vert = lancerNS(fx('navigation-servie-verte.html'), '--maquette', maquetteNS);
      ligne(vert.code === 0 && vert.json?.verdict === 'PASS' && vert.durs.length === 0 && vert.json?.findings?.[0]?.msg === 'NS1–NS5 sans écart'
        && vert.json.mesures.entrees === 4 && vert.json.mesures.entrees_liens === 4 && vert.json.mesures.entrees_maquette === 4 && vert.json.mesures.navigations_ecartees === 1 && vert.json.mesures.titres_de_groupe === 1,
        `sens vert · la page servie fidèle (4 liens, badge dans l'inspecteur, compteur à côté d'un lien, titre de groupe, page courante, fil d'Ariane écarté) : PASS exit 0, « NS1–NS5 sans écart », 4 entrées servies contre 4 de la maquette (obtenu ${vert.json?.verdict}, exit ${vert.code}, ${vert.json?.mesures?.entrees} entrées)`);
      ligne(JSON.stringify(vert.json?.registre?.[0]?.entrees?.map(e => e.libelle)) === JSON.stringify(['TABLEAU DE BORD', 'Identites', 'Journal', 'Paramètres']) && vert.json?.registre?.[0]?.entrees?.[2]?.cible === '/journal',
        'sens vert · le registre rend la liste des entrées lues avec leur nature et leur cible : le compteur « 3 » à côté de « Journal » n\'est pas une entrée, les libellés (autres accents, autres majuscules) sont rendus tels que la page les écrit');
      const rouge = lancerNS(fx('navigation-servie-rouge.html'), '--maquette', maquetteNS, '--admettre-entree', 'Statistiques=court');
      ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && rouge.ns1.length === 2 && rouge.ns3.length === 2 && rouge.ns4.length === 1 && rouge.ns5.length === 1 && rouge.ns1.every(f => f.sev === 'bloquant') && rouge.ns3.every(f => f.sev === 'bloquant') && rouge.ns4[0].sev === 'avertissement',
        `sens rouge · le cas réel : FAIL exit 1, NS1 ×2 (le badge, le lien « # »), NS3 ×2 (le badge, « Statistiques »), NS4 ×1 en avertissement (« Paramètres »), NS5 ×1 (admission au motif trop court) (obtenu NS1 ${rouge.ns1.length}, NS3 ${rouge.ns3.length}, NS4 ${rouge.ns4.length}, NS5 ${rouge.ns5.length}, exit ${rouge.code})`);
      const badge = rouge.ns1.find(f => f.entree === 'Mise en service 0/3');
      ligne(/« Mise en service 0\/3 » est un texte sans lien dans la navigation « nav\.volet \[Navigation principale\] » : ce n'est pas un lien vers une page\. Une navigation mène à des pages/.test(badge?.msg || '')
        && /« Journal » est un lien à href « # »/.test(rouge.ns1.find(f => f.entree === 'Journal')?.msg || '') && /« Paramètres »/.test(rouge.ns4[0]?.msg || '') && /ABSENTE de la navigation de la maquette/.test(rouge.ns3.find(f => f.entree === 'Statistiques')?.msg || ''),
        'sens rouge · le constat nomme l\'entrée, sa nature (un texte sans lien, un lien à href « # »), la navigation qui la porte, et dit le remède ; NS4 nomme la page de la maquette absente');
      ligne(rouge.json?.registre?.[0]?.entrees?.length === 5 && rouge.json.registre[0].entrees[1].nature === 'texte' && rouge.json.registre[0].entrees[3].nature === 'lien à href #',
        'sens rouge · le registre rend les 5 entrées dans l\'ordre de la page, le badge en nature « texte » entre deux liens');
      // LE CAS RÉEL, avant : la comparaison à la maquette qui existait rendait PASS sur cette page. Elle compte une navigation, pas ses entrées.
      const fidelite = spawnSync(process.execPath, [path.join(ici, 'oracle-fidelite-maquette.mjs'), fx('navigation-servie-rouge.html'), '--maquette', maquetteNS, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } });
      let fideliteJson = null; try { fideliteJson = JSON.parse(fidelite.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      ligne(fidelite.status === 0 && fideliteJson?.verdict === 'PASS',
        `cas réel · avant : oracle-fidelite-maquette rend PASS (exit 0) sur la page où le badge est une entrée du volet — elle a les régions, composants et colonnes de la maquette ; c'est la liste des entrées qu'aucun juge ne lisait (obtenu ${fideliteJson?.verdict}, exit ${fidelite.status})`);

      // ── Sans maquette ──
      const sansMaquette = lancerNS(fx('navigation-servie-rouge.html'));
      ligne(sansMaquette.code === 1 && sansMaquette.ns1.length === 2 && sansMaquette.ns3.length === 0 && sansMaquette.ns4.length === 0 && sansMaquette.nj.some(n => /^aucune maquette fournie \(--maquette, ou --fidele-a au point d'entrée\)/.test(n) && /Ce n'est pas un PASS de la fidélité de la navigation/.test(n)),
        `sans maquette · NS1 est jugé seul (FAIL, 2 entrées) et le non_juge dit que la liste n'a pas été comparée à celle de la maquette (obtenu NS1 ${sansMaquette.ns1.length}, NS3 ${sansMaquette.ns3.length}, exit ${sansMaquette.code})`);
      const paragraphe = lancerNS(page('badge-paragraphe.html', `<nav aria-label="Navigation">${liens[0]}<p class="badge">Mise en service 0/3</p>${liens[1]}</nav>`));
      ligne(paragraphe.code === 1 && paragraphe.ns1.length === 1 && paragraphe.ns1[0].nature === 'texte' && paragraphe.ns1[0].entree === 'Mise en service 0/3',
        `cas réel · un paragraphe posé entre deux liens du <nav> : NS1 sur « Mise en service 0/3 », sans maquette (obtenu ${paragraphe.json?.verdict}, ${paragraphe.ns1.length} NS1)`);
      const enListe = lancerNS(page('badge-liste.html', `<nav aria-label="Navigation"><ul><li><a href="/a">Accueil</a></li><li><span class="badge">Mise en service <b>0</b>/3</span></li><li><a href="/b">Identités</a></li></ul></nav>`));
      ligne(enListe.code === 1 && enListe.ns1.length === 1 && enListe.ns1[0].entree === 'Mise en service 0/3',
        `en liste · le badge dans un <li> sans lien est la même entrée inerte : NS1 (obtenu ${enListe.json?.verdict}, ${enListe.ns1.length} NS1, libellé « ${enListe.ns1[0]?.entree} »)`);
      const premierItem = lancerNS(page('premier-item.html', `<nav aria-label="Navigation"><ul><li><span class="badge">Mise en service 0/3</span></li><li><a href="/a">Accueil</a></li><li><a href="/b">Identités</a></li></ul></nav>`));
      ligne(premierItem.code === 1 && premierItem.ns1.length === 1,
        `premier item · le premier <li> d'une liste n'est pas un titre de groupe : un badge placé en tête de liste est une entrée, NS1 (obtenu ${premierItem.json?.verdict}, ${premierItem.ns1.length} NS1)`);
      const quatre = lancerNS(page('quatre-liens.html', `<nav aria-label="Navigation"><a href="/ok">Accueil</a><a>Sans adresse</a><a href="">Adresse vide</a><a href="#">Dièse</a><a href="javascript:void(0)">Script</a></nav>`));
      ligne(quatre.code === 1 && quatre.ns1.length === 4 && ['lien sans href', 'lien à href vide', 'lien à href #', 'lien à href javascript'].every(n => quatre.ns1.some(f => f.nature === n)) && quatre.json.mesures.entrees_liens === 1,
        `liens sans page · pas de href, href vide, « # » et javascript: : quatre NS1 de quatre natures, le lien qui a une adresse est le seul compté lien (obtenu ${quatre.ns1.length} NS1, ${quatre.json?.mesures?.entrees_liens} lien)`);

      // ── Ce qui n'est pas une entrée, ou n'est pas un défaut ──
      const admis = lancerNS(page('admis.html', `<nav aria-label="Navigation"><h2>Pilotage</h2><a href="#tableau">Tableau</a><a href="/id" aria-current="page">Identités</a><span aria-current="page">Journal</span><div class="groupe"><p class="titre">Réglages</p><a href="/r1">Profil</a><a href="/r2">Droits</a></div><ul><li>Gestion<ul><li><a href="/g1">Équipes</a></li><li><a href="/g2">Rôles</a></li></ul></li></ul><div><a href="/m">Messages</a><span class="n">3</span></div><button type="button" aria-expanded="false" aria-controls="s">Plus</button><form role="search"><input type="search" aria-label="Rechercher"></form><span style="position:absolute;width:1px;height:1px;padding:0;overflow:hidden">Menu</span></nav>`));
      ligne(admis.code === 0 && admis.json?.verdict === 'PASS' && admis.durs.length === 0 && admis.ns2.length === 0 && admis.json?.findings?.[0]?.msg === 'NS1–NS5 sans écart' && admis.json.mesures.entrees === 8 && admis.json.mesures.bascules_de_groupe === 1,
        `ce qui n'est pas un défaut · un fragment (#tableau), une page courante en lien ou en texte (aria-current), un titre h2, un titre de groupe (premier élément d'un groupe de liens), le texte d'un <li> qui porte une sous-liste, un compteur à côté d'un lien, la bascule d'un groupe, un champ de recherche et un texte réservé aux lecteurs d'écran : PASS sans écart, 8 entrées (obtenu ${admis.json?.verdict}, ${admis.json?.mesures?.entrees} entrées, ${admis.json?.mesures?.bascules_de_groupe} bascule)`);
      const action = lancerNS(page('action.html', `<nav aria-label="Navigation">${liens[0]}${liens[1]}<form method="post" action="/deconnexion"><button type="submit">Se déconnecter</button></form></nav>`));
      ligne(action.code === 0 && action.json?.verdict === 'PASS' && action.ns2.length === 1 && action.ns2[0].sev === 'avertissement' && /« Se déconnecter » est une ACTION/.test(action.ns2[0].msg) && action.ns1.length === 0,
        `action · un bouton de déconnexion dans la navigation est un avertissement NS2, jamais un échec : PASS exit 0 (obtenu ${action.json?.verdict}, ${action.ns2.length} NS2, ${action.ns1.length} NS1)`);
      const ariane = lancerNS(page('ariane.html', `<nav aria-label="Fil d'Ariane"><a href="/">Accueil</a> <span>›</span> <span>Identités</span></nav><nav class="pagination" aria-label="Pagination"><a href="/p1">1</a> <span>2</span> <span>…</span></nav><p>Corps.</p>`));
      ligne(ariane.code === 2 && ariane.json?.verdict === 'SKIP' && /^aucune navigation à juger sur 1 écran\(s\) : ni <nav>, ni \[role="navigation"\], ni aside de navigation reconnu — NS1–NS5 sans objet\. Ce n'est pas un PASS/.test(ariane.nj[0] || '') && ariane.json.mesures.navigations_ecartees === 2,
        `fil d'Ariane et pagination · leur page courante et leurs séparateurs en texte ne sont pas des entrées : les deux <nav> sont écartées et comptées, rien à juger = SKIP exit 2, jamais un PASS (obtenu ${ariane.json?.verdict}, exit ${ariane.code}, ${ariane.json?.mesures?.navigations_ecartees} écartée(s))`);

      // ── Les navigations reconnues ──
      const aside = lancerNS(page('aside.html', `<aside class="volet-lateral"><a href="/a">Accueil</a><p>Mise en service 0/3</p><a href="/b">Identités</a></aside><aside class="inspecteur"><p>Détail</p><p>Version 2</p><a href="/x">Voir</a></aside>`));
      ligne(aside.code === 1 && aside.ns1.length === 1 && aside.ns1[0].entree === 'Mise en service 0/3' && aside.json.mesures.navigations === 1,
        `aside · l'aside dont la classe dit un volet est une navigation (NS1 sur son badge) ; l'aside d'inspecteur, dont le nom ne dit pas une navigation, n'est pas lu : une seule navigation (obtenu ${aside.ns1.length} NS1, ${aside.json?.mesures?.navigations} navigation(s))`);
      const asideNav = lancerNS(page('aside-nav.html', `<aside class="sidebar"><nav aria-label="Principale"><a href="/a">Accueil</a><a href="/b">Identités</a></nav><p>Mise en service 0/3</p></aside>`));
      ligne(asideNav.code === 0 && asideNav.json?.verdict === 'PASS' && asideNav.json.mesures.navigations === 1 && asideNav.json.mesures.entrees === 2 && asideNav.nj.some(n => /un élément posé dans l'aside hors de ce <nav> n'est pas lu/.test(n)),
        `aside et nav · un aside de navigation qui contient un <nav> est lu par ce <nav> seul : le badge posé dans l'aside hors du <nav> n'est pas lu, et le non_juge le dit (limite connue) (obtenu ${asideNav.json?.verdict}, ${asideNav.json?.mesures?.navigations} navigation, ${asideNav.json?.mesures?.entrees} entrées)`);
      const roleNav = lancerNS(page('role-navigation.html', `<div role="navigation" aria-label="Menu"><a href="/a">Accueil</a><span>Bientôt</span></div>`));
      ligne(roleNav.code === 1 && roleNav.ns1.length === 1 && roleNav.ns1[0].entree === 'Bientôt',
        `rôle · un élément [role="navigation"] est une navigation : le texte « Bientôt » qui n'est pas un lien est NS1 (obtenu ${roleNav.json?.verdict}, ${roleNav.ns1.length} NS1)`);
      const cache = lancerNS(page('cache.html', `<nav class="tiroir" aria-label="Menu mobile" style="display:none"><a href="/a">Accueil</a><p>Mise en service 0/3</p></nav><nav aria-label="Principale">${liens[0]}${liens[1]}</nav>`));
      ligne(cache.code === 0 && cache.ns1.length === 0 && cache.json.mesures.entrees === 2 && cache.json.mesures.entrees_non_rendues >= 1 && cache.nj.some(n => /entrée\(s\) non rendue\(s\)/.test(n)),
        `contenu caché · un tiroir mobile masqué par la mise en page n'est pas lu, et le non_juge compte ce qui ne l'a pas été (obtenu ${cache.json?.verdict}, ${cache.json?.mesures?.entrees} entrées, ${cache.json?.mesures?.entrees_non_rendues} non rendue(s))`);
      const replie = lancerNS(page('replie.html', `<nav aria-label="Principale">${liens[0]}<details><summary>Plus</summary><p>Version 2</p></details></nav>`));
      ligne(replie.code === 1 && replie.ns1.length === 1 && replie.ns1[0].entree === 'Version 2' && replie.json.mesures.bascules_de_groupe === 1,
        `menu replié · le contenu d'un <details> fermé de la navigation est lu (la bascule <summary> n'est pas une entrée, son contenu oui) : NS1 sur « Version 2 » (obtenu ${replie.json?.verdict}, ${replie.ns1.length} NS1)`);
      const parScript = lancerNS(page('par-script.html', '<nav id="n" aria-label="Principale"></nav>',
        { apres: `<script>document.getElementById('n').innerHTML = '<a href="/a">Accueil</a><p>Mise en service 0/3</p><a href="/b">Identités</a>';</script>` }));
      ligne(parScript.code === 1 && parScript.ns1.length === 1 && parScript.ns1[0].entree === 'Mise en service 0/3',
        `page rendue · une navigation bâtie par script après le chargement est lue dans la page RENDUE, pas dans le fichier : NS1 (obtenu ${parScript.json?.verdict}, ${parScript.ns1.length} NS1)`);

      // ── La comparaison à la maquette ──
      const renomme = lancerNS(page('renomme.html', `<nav aria-label="Principale"><a href="/t">Tableau de bord</a><a href="/u">Utilisateurs</a><a href="/j">Journal</a><a href="/p">Paramètres</a></nav>`), '--maquette', maquetteNS);
      ligne(renomme.code === 1 && renomme.ns3.length === 1 && renomme.ns3[0].entree === 'Utilisateurs' && renomme.ns4.length === 1 && renomme.ns4[0].entrees?.join() === 'Identités' && renomme.ns1.length === 0,
        `entrée renommée · « Utilisateurs » pour « Identités » : une entrée servie absente (NS3, bloquant, même si c'est un lien) et une entrée de la maquette absente (NS4, avertissement) (obtenu NS3 ${renomme.ns3.length}, NS4 ${renomme.ns4.length}, NS1 ${renomme.ns1.length})`);
      const enPlus = lancerNS(page('en-plus-chiffres.html', `<nav aria-label="Principale"><a href="/t">Tableau de bord</a><a href="/i">IDENTITES 12</a><a href="/j">Journal (4)</a><a href="/p">Paramètres</a></nav>`), '--maquette', maquetteNS);
      ligne(enPlus.code === 1 && enPlus.ns3.length === 2,
        `normalisation · les chiffres sont lus « # » mais pas effacés : « IDENTITES 12 » (« identites # ») et « Journal (4) » (« journal # ») ne sont ni « Identités » ni « Journal » de la maquette : deux NS3 (obtenu ${enPlus.ns3.length} NS3)`);
      const deuxEcrans = path.join(dossierNS, 'maquette-deux-ecrans.html');
      fs.writeFileSync(deuxEcrans, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Deux écrans</title></head><body><nav id="n" aria-label="Principale"></nav><script>const e = { a: ['Accueil', 'Aide'], b: ['Tableau', 'Journal'] }; const h = (location.hash || '#a').slice(1); document.getElementById('n').innerHTML = e[h].map(x => '<a href="#' + x + '">' + x + '</a>').join('');</script></body></html>`, 'utf8');
      const pageB = page('page-b.html', `<nav aria-label="Principale"><a href="/t">Tableau</a><a href="/j">Journal</a></nav>`);
      const ecranB = lancerNS(pageB, '--maquette', deuxEcrans + '#b');
      const ecranA = lancerNS(pageB, '--maquette', deuxEcrans + '#a');
      ligne(ecranB.code === 0 && ecranB.json?.verdict === 'PASS' && ecranA.code === 1 && ecranA.ns3.length === 2 && ecranA.ns4.length === 1,
        `écran choisi par l'ancre · la page est la navigation de l'écran « b » de la maquette à deux écrans : PASS contre #b, NS3 ×2 et NS4 contre #a (obtenu ${ecranB.json?.verdict} / ${ecranA.json?.verdict}, ${ecranA.ns3.length} NS3)`);
      const sansNavigationServie = lancerNS(page('sans-navigation.html', '<main><h1>Identités</h1><p>Aucune navigation.</p></main>'), '--maquette', maquetteNS);
      ligne(sansNavigationServie.code === 0 && sansNavigationServie.json?.verdict === 'PASS' && sansNavigationServie.ns4.length === 1 && /4 entrée\(s\) de la navigation de la maquette absente\(s\)/.test(sansNavigationServie.ns4[0].msg)
        && sansNavigationServie.nj.some(n => /^la page servie ne porte aucune entrée de navigation rendue/.test(n)),
        `page sans navigation · la maquette en porte une : NS4 sur ses 4 entrées en avertissement, et le non_juge dit que NS1 n'avait rien à lire (obtenu ${sansNavigationServie.json?.verdict}, ${sansNavigationServie.ns4.length} NS4)`);
      const maquetteSans = page('maquette-sans-navigation.html', '<main><h1>Maquette</h1></main>');
      const contreSans = lancerNS(fx('navigation-servie-verte.html'), '--maquette', maquetteSans);
      ligne(contreSans.code === 0 && contreSans.ns0.length === 1 && /ne porte aucune navigation reconnue/.test(contreSans.ns0[0].msg) && contreSans.ns3.length === 0,
        `maquette sans navigation · aucune comparaison, dite en avertissement NS0 (pas 4 NS3 en cascade) ; NS1 reste jugé : PASS (obtenu ${contreSans.json?.verdict}, ${contreSans.ns0.length} NS0, ${contreSans.ns3.length} NS3)`);

      // ── Les admissions ──
      const valable = lancerNS(fx('navigation-servie-rouge.html'), '--maquette', maquetteNS, '--admettre-entree', 'mise en service 0/3=badge d\'état voulu par le porteur', '--admettre-entree', 'Statistiques=page neuve voulue par le porteur', '--admettre-entree', 'Journal=lien en attente de sa page, voulu');
      ligne(valable.code === 0 && valable.json?.verdict === 'PASS' && valable.durs.length === 0 && valable.ns4.length === 1
        && ['NS1', 'NS3'].every(r => (valable.json?.findings || []).some(f => f.regle === r && f.sev === 'info' && / — ADMIS \(--admettre-entree\) : /.test(f.msg))),
        `admission valable · trois écarts voulus (motif de 12 caractères au moins) : PASS exit 0, chaque écart reste écrit en information avec son motif, NS4 reste en avertissement (obtenu ${valable.json?.verdict}, exit ${valable.code}, ${(valable.json?.findings || []).filter(f => f.sev === 'info').length} information(s))`);
      const sansObjetNS = lancerNS(fx('navigation-servie-verte.html'), '--maquette', maquetteNS, '--admettre-entree', 'Inexistante=une admission qui ne correspond à rien');
      ligne(sansObjetNS.code === 0 && sansObjetNS.ns5.length === 1 && sansObjetNS.ns5[0].sev === 'avertissement' && /admission sans objet/.test(sansObjetNS.ns5[0].msg),
        `admission sans objet · une admission qui ne correspond à aucune entrée est un avertissement NS5 (obtenu ${sansObjetNS.ns5.length} NS5, exit ${sansObjetNS.code})`);

      // ── Le remède prescrit se joue : un lien vers la page qu'il annonce ──
      const remede = lancerNS(page('remede.html', `<nav aria-label="Navigation">${liens[0]}<a href="/mise-en-service">Mise en service 0/3</a>${liens[1]}${liens[2]}</nav>`));
      ligne(remede.code === 0 && remede.json?.verdict === 'PASS' && remede.json?.findings?.[0]?.msg === 'NS1–NS5 sans écart',
        `remède · le badge devenu un lien vers la page qu'il annonce : PASS sans écart (le message de NS1 propose ce geste, le sens vert le joue) (obtenu ${remede.json?.verdict})`);

      // ── Les portes ──
      const absente = lancerNS(path.join(dossierNS, 'absente.html'));
      ligne(absente.code === 2 && absente.json?.verdict === 'SKIP' && /cible introuvable/.test(absente.nj[0] || ''), 'porte · une cible introuvable rend SKIP exit 2 avec son motif, jamais PASS');
      const maquetteAbsente = lancerNS(fx('navigation-servie-verte.html'), '--maquette', path.join(dossierNS, 'maquette-absente.html'));
      ligne(maquetteAbsente.code === 2 && maquetteAbsente.json?.verdict === 'SKIP' && /^maquette introuvable/.test(maquetteAbsente.nj[0] || ''), 'porte · une maquette introuvable rend SKIP exit 2 : la comparaison demandée n\'a pas eu lieu, jamais PASS');
      const maquetteTierce = lancerNS(fx('navigation-servie-verte.html'), '--maquette', 'https://exemple.invalid/maquette');
      ligne(maquetteTierce.code === 2 && /hôte non local/.test(maquetteTierce.nj[0] || ''), 'porte · une maquette servie par un hôte tiers est refusée (SKIP exit 2) : aucun accès réseau vers un tiers');
      const tiers = lancerNS('https://exemple.invalid/page', '--accepter-certificat-local');
      ligne(tiers.code === 2 && tiers.json?.verdict === 'SKIP' && /REFUSÉ/.test(tiers.nj[0] || ''), 'porte · --accepter-certificat-local refusé pour un hôte hors boucle locale : SKIP exit 2, rien n\'est jugé');
      const statut = lancerNS(fx('navigation-servie-verte.html'), '--statut-attendu', '4o4');
      ligne(statut.code === 2 && statut.json?.verdict === 'SKIP' && /illisible/.test(statut.nj[0] || ''), 'porte · --statut-attendu qui n\'est pas un code HTTP est refusé à voix haute (SKIP exit 2), jamais ignoré');

      // ── Dans la critique : run-oracles-design, avec un faux dossier personnel (render_page.py et oracle-a11y.py factices) ──
      const maison = path.join(dossierNS, 'maison');
      for (const [source, cible] of [
        ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
        ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
      ]) {
        const dest = path.join(maison, ...cible);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(fx(source), dest);
      }
      const agreger = (cible, ...plus) => {
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), cible, ...plus, '--json-only'], {
          encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1' },
        });
        let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
        const o = (json?.oracles || []).find(x => x.oracle === 'oracle-navigation-servie');
        return { code: r.status, json, o, fidelite: (json?.oracles || []).find(x => x.oracle === 'oracle-fidelite-maquette'), sansObjet: (json?.non_juge || []).filter(n => /^oracle-navigation-servie : SANS OBJET/.test(n)) };
      };
      const statique = agreger(fx('navigation-servie-rouge.html'));
      ligne(statique.o === undefined && statique.sansObjet.length === 1 && /ni --rendu, ni --instance, ni --fidele-a/.test(statique.sansObjet[0]),
        'critique · sans --rendu, --instance ni --fidele-a : le juge n\'est pas lancé et le dit SANS OBJET à voix haute, jamais un PASS muet');
      const avecMaquette = agreger(fx('navigation-servie-rouge.html'), '--fidele-a', maquetteNS);
      ligne(avecMaquette.fidelite?.verdict === 'PASS' && avecMaquette.o?.verdict === 'FAIL' && avecMaquette.o.ecarts_durs === 4 && avecMaquette.o.avertissements === 1,
        `critique · le cas réel dans le point d'entrée : --fidele-a rend PASS pour oracle-fidelite-maquette et FAIL pour oracle-navigation-servie (NS1 ×2, NS3 ×2 : 4 écarts durs, NS4 en avertissement) (obtenu fidélité ${avecMaquette.fidelite?.verdict}, navigation ${avecMaquette.o?.verdict}, ${avecMaquette.o?.ecarts_durs} dur(s))`);
      const fideleVerte = agreger(fx('navigation-servie-verte.html'), '--fidele-a', maquetteNS);
      ligne(fideleVerte.o?.verdict === 'PASS' && fideleVerte.fidelite?.verdict === 'PASS' && fideleVerte.sansObjet.length === 0,
        `critique · --fidele-a sur la page fidèle : oracle-navigation-servie PASS aux côtés d'oracle-fidelite-maquette (obtenu ${fideleVerte.o?.verdict ?? 'absent'})`);
      const admise = agreger(fx('navigation-servie-rouge.html'), '--fidele-a', maquetteNS, '--admettre-entree', 'Mise en service 0/3=badge d\'état voulu par le porteur', '--admettre-entree', 'Statistiques=page neuve voulue par le porteur', '--admettre-entree', 'Journal=lien en attente de sa page, voulu');
      ligne(admise.o?.verdict === 'PASS' && (admise.o?.findings || []).some(f => f.sev === 'info' && /ADMIS \(--admettre-entree\)/.test(f.msg)),
        `critique · --admettre-entree traverse le point d'entrée (répétable) : les écarts voulus sont levés et restent écrits (obtenu ${admise.o?.verdict ?? 'absent'})`);
      const instance = agreger(fx('navigation-servie-verte.html'), '--instance', fx('navigation-servie-rouge.html'));
      ligne(instance.o?.verdict === 'FAIL' && instance.o.findings.some(f => f.regle === 'NS1') && instance.o.ecarts_durs === 2,
        `critique · --instance : l'écran servi est jugé lui-même, la page rouge servie rend FAIL (NS1 ×2) même si la page de conception est verte (obtenu ${instance.o?.verdict ?? 'absent'})`);
      const instanceVerte = agreger(fx('navigation-servie-rouge.html'), '--instance', fx('navigation-servie-verte.html'));
      ligne(instanceVerte.o?.verdict === 'PASS' && instanceVerte.sansObjet.length === 0,
        `critique · --instance : l'écran servi sans le badge rend PASS même si la page de conception le porte (obtenu ${instanceVerte.o?.verdict ?? 'absent'})`);
      const seul = agreger(fx('navigation-servie-rouge.html'), '--oracle', 'navigation-servie', '--fidele-a', maquetteNS);
      ligne(seul.json?.oracles?.length === 1 && seul.o?.verdict === 'FAIL' && seul.code === 1 && seul.o.findings.some(f => f.regle === 'NS3'),
        `critique · --oracle navigation-servie joue ce seul juge sur la page rendue, avec la maquette de --fidele-a (obtenu ${seul.json?.oracles?.length} oracle, ${seul.o?.verdict}, exit ${seul.code})`);
      const seulSans = agreger(path.join(dossierNS, 'sans-navigation.html'), '--oracle', 'navigation-servie');
      ligne(seulSans.o?.verdict === 'SKIP' && /aucune navigation à juger/.test(seulSans.o?.raison || '') && seulSans.code === 2,
        `critique · --oracle seul sur une page sans navigation : SKIP exit 2 avec son motif (obtenu ${seulSans.o?.verdict}, exit ${seulSans.code})`);
      const sonde = agreger(fx('navigation-servie-verte.html'), '--rendu');
      if ((sonde.json?.oracles || []).some(x => /^render_page/.test(x.oracle) && x.verdict === 'SKIP')) {
        console.log('  SKIP  critique de bout en bout sous --rendu : outillage de rendu (Python avec playwright) indisponible pour render_page.py factice');
        sautes.push('oracle-navigation-servie (critique --rendu)');
      } else {
        ligne(sonde.o?.verdict === 'PASS' && sonde.sansObjet.length === 0,
          `critique · --rendu sur la page verte : oracle-navigation-servie est joué et PASS (obtenu ${sonde.o?.verdict ?? 'absent'})`);
        const r = agreger(fx('navigation-servie-rouge.html'), '--rendu');
        ligne(r.o?.verdict === 'FAIL' && r.o.findings.some(f => f.regle === 'NS1') && r.o.ecarts_durs === 2,
          `critique · --rendu sur la page rouge : oracle-navigation-servie FAIL (NS1 ×2) dans l'agrégat — un badge posé entre deux liens de la navigation ne passe plus la critique (obtenu ${r.o?.verdict ?? 'absent'}, ${r.o?.ecarts_durs} écart dur)`);
        const sansNav = agreger(fx('tokens-verte.html'), '--rendu');
        ligne(sansNav.o === undefined && sansNav.sansObjet.length === 1 && /aucune navigation à juger/.test(sansNav.sansObjet[0]),
          'critique · une page sans navigation : SANS OBJET dit, l\'agrégat ne tombe pas en INDÉTERMINÉ pour autant');
      }
    } finally {
      fs.rmSync(dossierNS, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// D-108 (b) (29/10/2026), volet 1 — LA FLUIDITÉ SE MESURE DE BOUT EN BOUT, OU ELLE N'EST PAS RENDUE.
// Le fait : le 27/10, un oracle de fluidité a rendu PASS à « 60 images par seconde » ; la mesure réelle du
// 28/10 donnait 3,3. Il comptait les rappels de requestAnimationFrame sans attendre le travail du
// processeur graphique. Mesuré à l'écriture de cet oracle, sur la fixture rouge (moteur par défaut) : 241 rappels en 4 s
// (60 i/s) pour 27 images réellement terminées (6,5 i/s) — le compte de rappels voit la boucle de la page,
// jamais la carte. Ce bloc joue d'abord le JUGEMENT sur des mesures brutes écrites à la main (sans
// navigateur : chaque branche, dont toutes celles qui rendent SKIP), puis l'oracle dans Chromium sur la
// paire de fixtures, puis son enrôlement dans le point d'entrée.
{
  console.log('\nlib/fluidite.mjs (D-108 (b)) — le jugement de fluidité, branche par branche, sans navigateur');
  const { jugerFluidite, SEUILS } = await import('./lib/fluidite.mjs');
  // Une mesure brute de bout en bout : `periode` ms entre deux débuts d'image, n images, travail = periode.
  const brute = (periode, n = 200, surcharge = {}) => ({
    mode: 'bout_en_bout', contextes: 1, contexte_perdu: false, erreurs_sync: 0, rendu_gl: 'ANGLE (NVIDIA GeForce RTX 4070)',
    images: Array.from({ length: n }, (_, k) => [k * periode, k * periode + periode * 0.9, 1]), ...surcharge,
  });
  const regles = j => j.findings.map(f => f.regle);

  const v60 = jugerFluidite(brute(1000 / 60, 241));
  ligne(v60.verdict === 'PASS' && Math.abs(v60.mesures.fps - 60) < 0.2 && v60.findings.every(f => f.sev === 'info'),
    `sens vert · 241 images synchronisées à 16,7 ms : PASS, ${v60.mesures.fps} i/s, aucun avertissement`);

  const v33 = jugerFluidite(brute(300, 14));
  ligne(v33.verdict === 'FAIL' && regles(v33).includes('F1') && Math.abs(v33.mesures.fps - 3.3) < 0.1
      && /3\.3 i\/s/.test(v33.findings.find(f => f.regle === 'F1').msg),
    `sens rouge · le cas du 28/10 (une image terminée toutes les 300 ms) : FAIL F1, ${v33.mesures.fps} i/s cités au message — l'ancien oracle disait PASS à 60`);

  // L'ancienne mesure, telle quelle : 240 rappels en 4 s, aucune attente de la carte. Elle ne fonde JAMAIS un PASS.
  const naive = jugerFluidite(brute(1000 / 60, 240, { mode: 'naif', images: Array.from({ length: 240 }, (_, k) => [k * 16.67, k * 16.67 + 0.1, 0]) }));
  ligne(naive.verdict === 'SKIP' && /ancienne mesure/.test(naive.motif),
    `sens rouge · l'ancienne mesure (compte de rappels, 60 i/s) : SKIP motivé « ancienne mesure », JAMAIS PASS (obtenu ${naive.verdict})`);

  const sansSync = jugerFluidite(brute(1000 / 60, 100, { images: Array.from({ length: 100 }, (_, k) => [k * 16.67, k * 16.67 + 1, k % 10 === 0 ? 0 : 1]) }));
  ligne(sansSync.verdict === 'SKIP' && /10 image\(s\) sur 100 sans synchronisation/.test(sansSync.motif),
    `sens rouge · dix images sur cent sans lecture synchronisante : SKIP, la durée ne serait pas de bout en bout (obtenu ${sansSync.verdict})`);

  const cas = [
    ['aucun contexte WebGL', brute(16.7, 100, { contextes: 0 }), /aucun contexte WebGL/],
    ['contexte perdu pendant la mesure', brute(16.7, 100, { contexte_perdu: true }), /contexte WebGL perdu/],
    ['aucune image animée', brute(16.7, 0), /aucune image animée/],
    ['une seule image', brute(16.7, 1), /une seule image/],
    ['fenêtre de mesure trop courte (500 ms)', brute(10, 51), /fenêtre de mesure de 500 ms/],
    ['pilote en erreur', { erreur: 'navigateur indisponible : Executable doesn\'t exist' }, /mesure impossible : navigateur indisponible/],
    ['aucune mesure reçue', null, /aucune mesure reçue/],
  ];
  for (const [nom, entree, motif] of cas) {
    const j = jugerFluidite(entree);
    ligne(j.verdict === 'SKIP' && motif.test(j.motif) && j.findings.length === 1 && j.findings[0].regle === 'F0',
      `sens rouge · ${nom} : SKIP motivé, jamais PASS (obtenu ${j.verdict})`);
  }

  // Les bornes du plancher : le seuil est lu, pas deviné.
  const limite = jugerFluidite(brute(1000 / (SEUILS.fpsMin - 0.5), 200));
  const juste = jugerFluidite(brute(1000 / (SEUILS.fpsMin + 0.5), 200));
  ligne(limite.verdict === 'FAIL' && juste.verdict === 'PASS' && regles(juste).includes('F3'),
    `bornes · ${SEUILS.fpsMin - 0.5} i/s FAIL, ${SEUILS.fpsMin + 0.5} i/s PASS avec F3 (sous la cadence d'écran) en avertissement`);

  const saccades = jugerFluidite({ ...brute(16.7, 0), images: Array.from({ length: 200 }, (_, k) => { const t = k * 16.7 + Math.floor(k / 10) * 90 + (k % 10 === 9 ? 0 : 0); return [t, t + 1, 1]; }) });
  ligne(saccades.verdict === 'PASS' && regles(saccades).includes('F2') && saccades.findings.find(f => f.regle === 'F2').sev === 'avertissement',
    `sens vert · saccades (un à-coup de 107 ms toutes les dix images, moyenne ${saccades.mesures.fps} i/s) : PASS avec F2 en avertissement`);

  const logiciel = jugerFluidite(brute(300, 14, { rendu_gl: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' }));
  ligne(logiciel.verdict === 'FAIL' && logiciel.mesures.rendu_logiciel === true
      && /rendu LOGICIEL/.test(logiciel.findings.find(f => f.regle === 'F1').msg) && /SwiftShader/.test(logiciel.findings.find(f => f.regle === 'F1').msg),
    'limite déclarée · rendu logiciel : FAIL gardé, mais le message nomme le moteur et dit que la durée majore celle d\'une vraie carte');

  // ── L'oracle dans Chromium, sur la paire de fixtures ──
  console.log('\noracle-fluidite (D-108 (b)) — la paire de fixtures dans Chromium : verte fluide, rouge à shader coûteux');
  const jouerFluidite = (f, ...extra) => {
    const r = spawnSync(process.execPath, [path.join(ici, 'oracle-fluidite.mjs'), fx(f), ...extra, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
    return { code: r.status, json };
  };
  const verte = jouerFluidite('fluidite-verte.html');
  const POSTE_SANS_RENDU = /outillage de rendu indisponible|navigateur indisponible|aucun contexte WebGL/;
  if (verte.json?.verdict === 'SKIP' && POSTE_SANS_RENDU.test(verte.json.non_juge?.[0] || '')) {
    console.log(`  SKIP  ce poste ne peut pas mesurer (${verte.json.non_juge[0].slice(0, 110)}…) — le jugement est verrouillé ci-dessus sans navigateur`);
    sautes.push('oracle-fluidite dans Chromium');
  } else {
    ligne(verte.code === 0 && verte.json?.verdict === 'PASS' && verte.json.mesures?.fps >= SEUILS.fpsMin,
      `verte · exit 0, PASS, ${verte.json?.mesures?.fps} i/s de bout en bout sur ${verte.json?.mesures?.images} images (obtenu ${verte.json?.verdict}, exit ${verte.code})`);
    const rouge = jouerFluidite('fluidite-rouge.html', '--temoin-naif');
    const durs = (rouge.json?.findings || []).filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
    ligne(rouge.code === 1 && rouge.json?.verdict === 'FAIL' && durs.length === 1 && durs[0].regle === 'F1' && rouge.json.mesures?.fps < SEUILS.fpsMin,
      `rouge · exit 1, FAIL pour la bonne raison (F1 seul), ${rouge.json?.mesures?.fps} i/s de bout en bout pour ${SEUILS.fpsMin} au plancher (obtenu ${rouge.json?.verdict}, exit ${rouge.code})`);
    // LA FIXTURE REPRODUIT LE CAS DU 27/10 : l'ancienne mesure, sur cette même page, aurait annoncé une page fluide.
    // LE TÉMOIN DE L'ANCIENNE MESURE N'EST PAS DÉTERMINISTE, et la recette ne le prétend pas. Que le navigateur
    // rappelle l'animation à 60 Hz pendant que la carte est en retard dépend du moteur de rendu ET de l'état du
    // poste : mesuré le 29/10/2026, le compteur de rappels annonçait 60 i/s (241 rappels en 4 s) à cinq reprises
    // en début de séance, puis 4,7 à 6,6 i/s à quatre reprises plus tard — avec le moteur logiciel forcé comme
    // avec le moteur par défaut, le poste étant sous forte charge mémoire (cause non établie). Quand le témoin
    // trompe, la ligne le prouve (« l'ancienne mesure aurait dit fluide ») ; quand il ne trompe pas, la recette
    // le DIT en saut motivé. Ce qui est exigé partout, lui, est ci-dessus (FAIL de la rouge) et dans le bloc
    // sans navigateur (l'ancienne mesure rend SKIP, jamais PASS, même à 60 i/s).
    const naif = rouge.json?.mesures?.ancienne_mesure;
    if (naif && naif.fps >= SEUILS.fpsCible) {
      ligne(rouge.json.mesures.fps < SEUILS.fpsMin,
        `rouge · la fixture reproduit le cas du 27/10 : l'ancienne mesure (compte de rappels) annonce ${naif.fps} i/s, donc « fluide » ; la mesure de bout en bout donne ${rouge.json.mesures.fps} i/s`);
    } else {
      console.log(`  SKIP  témoin de l'ancienne mesure : non reproduit sur ce passage (moteur « ${naif?.strategie} », le compteur de rappels annonce ${naif?.fps} i/s contre ${rouge.json?.mesures?.fps} i/s de bout en bout)`);
      sautes.push('témoin de l\'ancienne mesure');
    }
    ligne(Boolean(rouge.json?.mesures?.rendu_gl) && (rouge.json?.non_juge || []).length > 0 && ['oracle', 'domaine', 'artefact', 'verdict', 'findings', 'non_juge'].every(k => k in rouge.json),
      'contrat JSON complet · moteur de rendu rendu avec la mesure, non_juge déclaré et non vide');

    // ── L'enrôlement dans le point d'entrée ──
    console.log('\nrun-oracles-design (D-108 (b)) — la fluidité enrôlée : détectée par le contenu, sans objet sinon, forçable');
    const entree = (f, ...extra) => {
      const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), fx(f), ...extra, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      let json = null; try { json = JSON.parse(r.stdout.trim()); } catch { /* illisible : la ligne le dira */ }
      return { code: r.status, json, flu: (json?.oracles || []).find(o => o.oracle === 'oracle-fluidite') };
    };
    const eRouge = entree('fluidite-rouge.html');
    ligne(eRouge.flu?.verdict === 'FAIL' && eRouge.json?.verdict === 'FAIL' && eRouge.code === 1,
      `point d'entrée · page WebGL animée lente : oracle-fluidite lancé tout seul, FAIL, verdict agrégé FAIL exit 1 (obtenu ${eRouge.flu?.verdict}, ${eRouge.json?.verdict}, exit ${eRouge.code})`);
    const eVerte = entree('fluidite-verte.html');
    ligne(eVerte.flu?.verdict === 'PASS',
      `point d'entrée · page WebGL animée fluide : oracle-fluidite lancé tout seul et PASS (obtenu ${eVerte.flu?.verdict})`);
    const eSans = entree('mobile-verte.html');
    ligne(!eSans.flu && (eSans.json?.non_juge || []).some(n => /^oracle-fluidite : SANS OBJET — aucun canevas WebGL animé/.test(n)),
      'point d\'entrée · page sans canevas WebGL : SANS OBJET dit au non_juge, non lancé — jamais un PASS ni un SKIP par défaut');
    const eForce = entree('mobile-verte.html', '--fluidite');
    ligne(eForce.flu?.verdict === 'SKIP' && /aucun contexte WebGL/.test(eForce.flu.non_juge?.[0] || '') && eForce.json?.verdict === 'SKIP',
      `point d'entrée · --fluidite sur une page sans canevas WebGL : SKIP motivé, point d'entrée indéterminé, jamais PASS (obtenu ${eForce.flu?.verdict}, ${eForce.json?.verdict})`);
  }
}

// TF-2546 (14/11/2026) — LES RÉFÉRENCES DU STUDIO DE DIRECTION SE JUGENT PAR M7. rubrique.md ouvrait « ## Les six critères » par un tableau
// nu : le hook d'écriture refusait chaque copie faite sur son modèle (M7, « chapitre sans ouverture »), et la référence elle-même n'était
// jugée par aucune recette. La règle est celle de check_markdown.py (skill digit-ai-page-html, installé sous ~/.claude/skills), jamais
// réimplémentée ici : seuls ses verdicts M7 et M18 sont lus (M18 depuis TF-2595), M10 et M14 relèvent de leur propre porte. Le sens rouge est l'ancien texte de
// rubrique.md, reconstitué en retirant la phrase de lecture que la correction a posée.
{
  console.log(String.fromCharCode(10) + 'skills · chaque chapitre de chaque fichier Markdown s\'ouvre par une phrase et aucun identifiant n\'est muet (M7 et M18, TF-2546, TF-2576, TF-2595)');
  const verificateur = path.join(os.homedir(), '.claude', 'skills', 'digit-ai-page-html', 'scripts', 'check_markdown.py');
  if (!PYTHON || !fs.existsSync(verificateur)) {
    console.log(`  SKIP  ${!PYTHON ? 'Python indisponible' : `check_markdown.py introuvable (${verificateur})`} : les fichiers Markdown des skills ne sont pas jugés par M7 sur ce poste`);
  } else {
    // TF-2595 : M18 (identifiant muet) se joue avec M7 sur les mêmes fichiers ; M10 et M14 relèvent encore de leur propre porte.
    const refusRegle = (chemin, regle) => {
      const r = spawnSync(PYTHON, [verificateur, chemin, '--output', 'json'], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
      let json = null; try { json = JSON.parse(r.stdout); } catch { /* illisible : la ligne le dira */ }
      return json ? (json.fails || []).filter(f => f.startsWith(`${regle} `)) : null;
    };
    const refusM7 = chemin => refusRegle(chemin, 'M7');
    const refusM18 = chemin => refusRegle(chemin, 'M18');
    // TF-2576 : la recette ne juge plus les seules références du studio, mais TOUT fichier Markdown de TOUS les skills de la forge (SKILL.md,
    // références, gabarits) : douze refus M7 dans dix fichiers hors studio passaient inaperçus, et le hook d'écriture refusait chaque copie.
    const references = path.join(ici, '..', 'skills', 'studio-de-direction', 'references');
    const racineSkills = path.join(ici, '..', 'skills');
    const marcherMd = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? marcherMd(path.join(d, e.name)) : /\.md$/.test(e.name) ? [path.join(d, e.name)] : []);
    // TF-3260 (17/12/2026) : un skill REPRIS d'un dépôt amont (impeccable, Apache 2.0) déclare sa source dans PROVENANCE.md. Son texte
    // n'est pas écrit par la forge : le réécrire pour M7 le ferait diverger de l'amont à chaque mise à jour. Il est écarté de ce
    // contrôle, et la ligne suivante le DIT, jamais en silence.
    const repris = fs.readdirSync(racineSkills).filter(n => fs.existsSync(path.join(racineSkills, n, 'PROVENANCE.md')));
    console.log(`  info  skill(s) repris d'un dépôt amont, non jugés par M7 et M18 (PROVENANCE.md) : ${repris.join(', ') || 'aucun'}`);
    const fichiers = marcherMd(racineSkills).filter(f => !repris.includes(path.relative(racineSkills, f).split(path.sep)[0])).sort();
    ligne(fichiers.length >= 28, `les skills de la forge portent au moins 28 fichiers Markdown à juger (obtenu ${fichiers.length})`);
    ligne(fs.readdirSync(references).filter(f => /\.md$/.test(f)).length >= 3, 'le studio porte toujours au moins 3 références à juger');
    for (const f of fichiers) {
      const refus = refusM7(f), muets = refusM18(f);
      ligne(refus !== null && refus.length === 0 && muets !== null && muets.length === 0,
        `sens vert · ${path.relative(racineSkills, f).split(path.sep).join('/')} : aucun chapitre sans ouverture ni identifiant muet (obtenu ${refus === null || muets === null ? 'sortie illisible' : `${refus.length} refus M7, ${muets.length} refus M18`})`);
    }
    const reel = fs.readFileSync(path.join(references, 'rubrique.md'), 'utf8');
    const ancien = reel.replace(/(^## Les six critères\r?\n\r?\n)[^|\r\n][^\r\n]*\r?\n\r?\n/m, '$1');
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'rubrique-m7-'));
    try {
      const fichierAncien = path.join(dossier, 'rubrique-ancienne.md');
      fs.writeFileSync(fichierAncien, ancien, 'utf8');
      const refus = refusM7(fichierAncien);
      ligne(ancien !== reel && refus !== null && refus.length === 1 && /Les six critères/.test(refus[0]),
        `sens rouge · l'ancien texte de rubrique.md (tableau nu sous « Les six critères ») est refusé par M7 (obtenu ${refus === null ? 'sortie illisible' : `${refus.length} refus : ${refus.map(m => m.slice(0, 60)).join(' | ')}`})`);
      // TF-2595 : M18 a refusé RD-7 sur un Markdown de skill sans que la recette le sache. Même page, deux sens : « RD-7 » employé nu est
      // refusé par M18 seul (M7 se tait, la page s'ouvre bien) ; le même renvoi glosé en ligne passe.
      const entete = '# Titre\n\nUn paragraphe d\'ouverture qui dit quelque chose de concret sur le sujet traité.\n\n## Section\n\n';
      const fichierMuet = path.join(dossier, 'renvoi-muet.md'), fichierGlose = path.join(dossier, 'renvoi-glose.md');
      fs.writeFileSync(fichierMuet, `${entete}La règle RD-7 s'applique ici sans autre explication.\n`, 'utf8');
      fs.writeFileSync(fichierGlose, `${entete}La règle RD-7 (renvoi de design 7 : le contraste se mesure) s'applique ici.\n`, 'utf8');
      const muet = refusM18(fichierMuet), glose = refusM18(fichierGlose);
      ligne(muet !== null && muet.length === 1 && /RD-7/.test(muet[0]) && (refusM7(fichierMuet) || []).length === 0,
        `sens rouge · TF-2595 · « RD-7 » employé sans son sens est refusé par M18 seul (obtenu ${muet === null ? 'sortie illisible' : `${muet.length} refus : ${muet.map(m => m.slice(0, 60)).join(' | ')}`})`);
      ligne(glose !== null && glose.length === 0 && (refusM7(fichierGlose) || []).length === 0,
        `sens vert · TF-2595 · le même renvoi glosé en ligne passe M7 et M18 (obtenu ${glose === null ? 'sortie illisible' : `${glose.length} refus M18`})`);
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// Lot Produit-82 du 27/11/2026 — les gestes nés du retour du produit (TF-2901, TF-2909, TF-2910), joués au détail.
// Un petit serveur local sert la fixture « site servi » (3 pages, dont 1 dans l'ancienne composition) ; les recettes qui lisent une page
// servie ou ses feuilles passent par lui, jamais par le réseau.
const demarrerServeur = async (dossier) => {
  const journalServeur = path.join(os.tmpdir(), `serveur-fixture-${process.pid}-${Math.random().toString(36).slice(2, 7)}.txt`);
  const port = 19900 + Math.floor(Math.random() * 90);
  const processus = spawn(process.execPath, [path.join(ici, 'lib', 'serveur-recette-verification.mjs'), dossier, String(port), journalServeur], { stdio: 'ignore' });
  let pret = false;
  for (let i = 0; i < 40 && !pret; i++) {
    const s = spawnSync(process.execPath, ['-e', 'fetch(process.argv[1]).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))', `http://127.0.0.1:${port}/index.html`]);
    pret = s.status === 0;
  }
  return { port, pret, arreter: () => { processus.kill(); try { fs.unlinkSync(journalServeur); } catch { /* best-effort */ } } };
};
const lireJson = r => { try { return JSON.parse(r.stdout.trim()); } catch { return null; } };
const jouerNode = (script, argv, options = {}) => {
  const r = spawnSync(process.execPath, [path.join(ici, script), ...argv, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1', ...(options.env || {}) } });
  return { code: r.status, json: lireJson(r), stderr: r.stderr };
};

// ── TF-2901 · lib/site-servi.mjs : la navigation d'une page, relevée sans réseau ──
{
  console.log(String.fromCharCode(10) + 'lib/site-servi.mjs (TF-2901) — la navigation d\'une page se relève, sans réseau et sans sortir de l\'origine');
  const { liensDeNavigation, releverSite, departAcceptable } = await import('./lib/site-servi.mjs');
  const page = '<header><nav><a href="/a">A</a><a href="/b#x">B</a></nav></header><main><a href="/corps">Corps</a></main>'
    + '<div role="menu"><a href="/m">M</a><span role="menuitem" href="/mi">MI</span></div>'
    + '<nav><a href="https://autre.exemple/x">E</a><a href="/doc.pdf">D</a><a href="#haut">H</a><a href="/t" download>T</a></nav>';
  const liens = liensDeNavigation(page).map(l => l.href);
  ligne(['/a', '/b#x', '/m', '/mi', 'https://autre.exemple/x', '/doc.pdf'].every(h => liens.includes(h)),
    `sens vert · les liens d'un <nav>, d'un <header> et d'un rôle menu / menuitem sont relevés (obtenu ${liens.join(' ')})`);
  ligne(!liens.includes('/corps') && !liens.includes('#haut') && !liens.includes('/t'),
    'sens rouge · un lien du corps de page, une ancre et un lien de téléchargement ne sont pas des liens de navigation');
  const site = {
    'http://h.test/': { nav: ['/a', '/b', 'http://autre.test/x', '/f.pdf'] }, 'http://h.test/a': { nav: ['/c', '/'] },
    'http://h.test/b': { status: 404 }, 'http://h.test/c': { type: 'application/json' },
  };
  const lire = async url => {
    const e = site[url];
    if (!e) return { ok: false, status: 404, text: async () => '', headers: new Headers() };
    const corps = e.nav ? `<nav>${e.nav.map(h => `<a href="${h}">x</a>`).join('')}</nav>` : '<p>page</p>';
    return { ok: (e.status || 200) < 400, status: e.status || 200, text: async () => corps, headers: new Headers({ 'content-type': e.type || 'text/html; charset=utf-8' }), url };
  };
  const r = await releverSite('http://h.test/', { lire });
  ligne(r.pages.map(p => new URL(p.url).pathname).join(',') === '/,/a,/b,/c' && r.pages.length === 4,
    `sens vert · quatre pages relevées de page en page, sans doublon du retour vers « / » (obtenu ${r.pages.map(p => new URL(p.url).pathname).join(',')})`);
  ligne(r.pages[2].raison === 'HTTP 404' && r.pages[2].html === null && /pas une page HTML/.test(r.pages[3].raison || ''),
    `sens rouge · un écran relevé et illisible garde sa raison, il ne disparaît pas (obtenu « ${r.pages[2].raison} », « ${r.pages[3].raison} »)`);
  ligne(r.hors_origine.join() === 'http://autre.test/x' && r.hors_page.join() === 'http://h.test/f.pdf',
    'sens rouge · un lien d\'une autre origine n\'est pas suivi mais compté, un fichier qui n\'est pas une page de même');
  const court = await releverSite('http://h.test/', { lire, pagesMax: 2 });
  ligne(court.pages.length === 2 && court.au_dela_du_plafond.map(u => new URL(u).pathname).join() === '/b,/c',
    `sens rouge · au-delà du plafond, les pages relevées sont NOMMÉES, pas silencieusement abandonnées (obtenu ${court.au_dela_du_plafond.join(' ')})`);
  ligne(departAcceptable('http://exemple.com/') !== null && /non local/.test(departAcceptable('http://exemple.com/'))
    && departAcceptable('ftp://127.0.0.1/') !== null && departAcceptable('http://127.0.0.1:1/') === null && departAcceptable('pas une url') !== null,
    'borne · seule une adresse http(s) de la boucle locale est un départ acceptable');
}

// ── TF-2901 · oracle-composition au détail, et run-oracles-design --site sur la fixture servie ──
{
  console.log(String.fromCharCode(10) + 'oracle-composition et run-oracles-design --site (TF-2901) — toutes les pages que la navigation sert, une par une');
  const composition = fx('site-servi/actifs/composition.css');
  const dossierEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'composition-'));
  try {
    const vide = path.join(dossierEssai, 'vide.css');
    fs.writeFileSync(vide, '/* aucune règle */\n', 'utf8');
    const sansComposition = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html')]);
    ligne(sansComposition.code === 2 && sansComposition.json?.verdict === 'SKIP' && sansComposition.json.findings.some(f => f.regle === 'CO0'),
      `porte · aucune --composition : SKIP exit 2 et CO0 le dit, jamais un PASS (obtenu ${sansComposition.json?.verdict}, exit ${sansComposition.code})`);
    const co3 = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html'), '--composition', vide]);
    ligne(co3.code === 1 && co3.json?.findings.some(f => f.regle === 'CO3' && f.sev === 'bloquant') && !co3.json.findings.some(f => f.regle === 'CO1'),
      `sens rouge · une feuille sans aucun sélecteur de classe n'est pas une composition : CO3 bloquant seul, aucune page n'est comparée à elle (obtenu exit ${co3.code})`);
    const introuvable = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html'), '--composition', path.join(dossierEssai, 'absente.css')]);
    ligne(introuvable.code === 2 && introuvable.json?.verdict === 'SKIP' && introuvable.json.findings.some(f => f.regle === 'CO0' && /composition illisible/.test(f.msg)),
      `porte · une composition introuvable : SKIP exit 2, jamais un PASS ni un FAIL (obtenu ${introuvable.json?.verdict}, exit ${introuvable.code})`);
    const libres = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html'), '--composition', composition, '--classes-libres', 'contenu,titre-capitales,plaque*,btn-pilule,accroche-script']);
    ligne(libres.code === 0 && libres.json?.verdict === 'PASS' && libres.json.findings.some(f => f.sev === 'info' && /dispensée\(s\) par --classes-libres/.test(f.msg)) && !libres.json.findings.some(f => f.sev === 'bloquant'),
      `dispense · --classes-libres déclare les classes propres à la page (jeton exact et préfixe « plaque* ») : PASS, et la dispense est DITE (obtenu ${libres.json?.verdict}, exit ${libres.code})`);
    const partielle = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html'), '--composition', composition, '--classes-libres', 'contenu,titre-capitales']);
    ligne(partielle.code === 1 && partielle.json?.findings.filter(f => f.regle === 'CO1').length === 3,
      `sens rouge · une dispense partielle ne lève que ce qu'elle nomme : 3 composants restent refusés (obtenu ${partielle.json?.findings.filter(f => f.regle === 'CO1').length})`);
    const parPage = jouerNode('oracle-composition.mjs', [fx('site-servi/index.html'), '--composition', fx('site-servi/equipes.html')]);
    ligne(parPage.code === 0 && parPage.json?.verdict === 'PASS',
      `sens vert · la composition se donne aussi par une PAGE dont la feuille liée est lue (obtenu ${parPage.json?.verdict}, exit ${parPage.code})`);
    const co1 = (r) => (r.json?.findings || []).filter(f => f.regle === 'CO1').map(f => f.where).sort().join(' ');
    const rouge = jouerNode('oracle-composition.mjs', [fx('site-servi/journal.html'), '--composition', composition]);
    ligne(co1(rouge) === '.btn-pilule .contenu .plaque .plaque-titre .titre-capitales' && (rouge.json?.findings || []).some(f => f.regle === 'CO2' && f.where === '.accroche-script' && f.sev === 'avertissement'),
      `sens rouge · les cinq composants de l'ancienne composition sont NOMMÉS (CO1), la classe sans règle l'est en avertissement (CO2) (obtenu ${co1(rouge)})`);
  } finally {
    fs.rmSync(dossierEssai, { recursive: true, force: true, maxRetries: 5 });
  }

  if (!OUTILLAGE_RENDU.ok) {
    console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')} — le mode --site (qui joue l'exploitabilité de chaque page servie) n'est pas joué sur ce poste`);
    sautes.push('run-oracles-design --site');
  } else {
    const copie = fs.mkdtempSync(path.join(os.tmpdir(), 'site-servi-'));
    const serveurs = [];
    try {
      const servir = async (dossier) => { const s = await demarrerServeur(dossier); serveurs.push(s); return s; };
      const racine = fx('site-servi');
      const compo = port => `http://127.0.0.1:${port}/actifs/composition.css`;
      const pagesDe = j => Object.fromEntries((j?.site?.pages || []).map(p => [new URL(p.url).pathname, p]));
      const rouge = await servir(racine);
      if (!rouge.pret) {
        ligne(false, 'serveur local de recette indisponible');
      } else {
        // SENS ROUGE — le cas du 26/11 : 3 pages servies, 1 dans l'ancienne composition. FAIL sur CETTE page seulement.
        const r = jouerNode('run-oracles-design.mjs', ['--site', `http://127.0.0.1:${rouge.port}/index.html`, '--composition', compo(rouge.port)]);
        const p = pagesDe(r.json);
        ligne(r.code === 1 && r.json?.verdict === 'FAIL' && r.json?.site?.pages_relevees === 3 && r.json?.site?.pages_jugees === 3,
          `sens rouge · le site de 3 pages est relevé par sa navigation et jugé en entier : FAIL exit 1 (obtenu ${r.json?.verdict}, exit ${r.code}, ${r.json?.site?.pages_relevees} relevée(s), ${r.json?.site?.pages_jugees} jugée(s))`);
        ligne(p['/index.html']?.verdict === 'PASS' && p['/equipes.html']?.verdict === 'PASS' && p['/journal.html']?.verdict === 'FAIL',
          `sens rouge · le verdict est rendu page par page, FAIL sur la seule page de l'ancienne composition (obtenu ${Object.entries(p).map(([u, x]) => `${u} ${x.verdict}`).join(', ')})`);
        ligne(JSON.stringify(p['/journal.html']?.oracles_en_echec) === '["oracle-composition"]' && (p['/journal.html']?.echecs || []).length === 5
          && p['/journal.html'].echecs.every(e => e.regle === 'CO1' && !/forge-design-site/.test(e.msg)),
          `sens rouge · elle échoue pour la bonne raison : oracle-composition seul, 5 composants (CO1), aucun autre juge ne rougit (obtenu ${JSON.stringify(p['/journal.html']?.oracles_en_echec)}, ${(p['/journal.html']?.echecs || []).length} écart(s))`);
        ligne(!Object.keys(p).some(u => /orphelin/.test(u)) && (r.json?.non_juge || []).some(n => /AUTRE origine/.test(n) && /exemple\.invalid\/aide/.test(n)),
          'bornes · le lien du corps de page (/orphelin.html) n\'est pas relevé ; le lien de navigation d\'un autre hôte n\'est ni suivi ni caché (dit au non_juge)');
        ligne((p['/journal.html']?.oracles_joues || 0) >= 8 && (r.json?.non_juge || []).some(n => /la navigation est lue dans le HTML SERVI/.test(n)),
          'le jugement de chaque page est l\'agrégat complet (pas le seul oracle-composition), et la limite de la lecture de la navigation est dite');
        // SENS ROUGE — sans la feuille de la composition, la page restée dans l'ancienne composition passe : c'est la raison de l'option.
        const sans = jouerNode('run-oracles-design.mjs', ['--site', `http://127.0.0.1:${rouge.port}/index.html`, '--sans-instance']);
        ligne(sans.code === 0 && sans.json?.verdict === 'PASS' && (sans.json?.non_juge || []).some(n => /comparaison à la feuille de la composition NON JOUÉE/.test(n))
          && (sans.json?.non_juge || []).some(n => /--sans-instance/.test(n)),
          `sens rouge · sans --composition les 3 pages passent (le défaut du 26/11 en une ligne) et le non_juge dit que la comparaison n'a PAS eu lieu (obtenu ${sans.json?.verdict}, exit ${sans.code})`);
        // BORNE DU RELEVÉ — un plafond qui coupe le relevé rend INDÉTERMINÉ et nomme l'écran non jugé.
        const plafond = jouerNode('run-oracles-design.mjs', ['--site', `http://127.0.0.1:${rouge.port}/index.html`, '--composition', compo(rouge.port), '--sans-instance', '--pages-max', '2']);
        ligne(plafond.code === 2 && plafond.json?.verdict === 'SKIP' && (plafond.json?.non_juge || []).some(n => /au-delà du plafond --pages-max 2, NON jugée\(s\)/.test(n) && /journal\.html/.test(n)),
          `sens rouge · --pages-max 2 : l'écran relevé au-delà du plafond est NOMMÉ non jugé, verdict INDÉTERMINÉ exit 2, jamais PASS (obtenu ${plafond.json?.verdict}, exit ${plafond.code})`);
      }

      // SENS VERT — le remède : la page est refaite dans la nouvelle composition (copie de la fixture, journal.html remplacé).
      fs.cpSync(racine, copie, { recursive: true });
      fs.copyFileSync(fx('site-servi/journal-refait.html'), path.join(copie, 'journal.html'));
      const verte = await servir(copie);
      if (!verte.pret) {
        ligne(false, 'serveur local de recette indisponible (site refait)');
      } else {
        const r = jouerNode('run-oracles-design.mjs', ['--site', `http://127.0.0.1:${verte.port}/index.html`, '--composition', compo(verte.port)]);
        const p = pagesDe(r.json);
        ligne(r.code === 0 && r.json?.verdict === 'PASS' && Object.values(p).length === 3 && Object.values(p).every(x => x.verdict === 'PASS'),
          `sens vert · le remède joué (la page refaite dans la composition) : les 3 pages PASS, exit 0 (obtenu ${r.json?.verdict}, exit ${r.code}, ${Object.entries(p).map(([u, x]) => `${u} ${x.verdict}`).join(', ')})`);
        // UN ÉCRAN RELEVÉ ET ILLISIBLE SE DIT : un lien de navigation ajouté vers une page qui n'existe pas.
        const index = path.join(copie, 'index.html');
        fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace('<a href="/journal.html">Journal</a>', '<a href="/journal.html">Journal</a>\n    <a href="/disparue.html">Archives</a>'), 'utf8');
        const mort = jouerNode('run-oracles-design.mjs', ['--site', `http://127.0.0.1:${verte.port}/index.html`, '--composition', compo(verte.port), '--sans-instance']);
        const pm = pagesDe(mort.json);
        ligne(mort.code === 2 && mort.json?.verdict === 'SKIP' && pm['/disparue.html']?.verdict === 'NON_JUGEE' && pm['/disparue.html']?.raison === 'HTTP 404'
          && pm['/index.html']?.verdict === 'PASS' && (mort.json?.non_juge || []).some(n => /NON JUGÉ\(S\)/.test(n) && /disparue\.html \(HTTP 404\)/.test(n)),
          `sens rouge · un écran de la navigation introuvable (404) est dit NON JUGÉ avec sa raison, les autres pages restent jugées : INDÉTERMINÉ exit 2 (obtenu ${mort.json?.verdict}, exit ${mort.code}, ${pm['/disparue.html']?.verdict})`);
      }
    } finally {
      for (const s of serveurs) s.arreter();
      fs.rmSync(copie, { recursive: true, force: true, maxRetries: 5 });
    }
    // Les refus : une adresse qui n'est pas de la boucle locale ou qui manque ne juge rien, et le dit.
    const tiers = jouerNode('run-oracles-design.mjs', ['--site', 'http://exemple.invalid/']);
    ligne(tiers.code === 2 && tiers.json?.verdict === 'SKIP' && (tiers.json?.non_juge || []).some(n => /non local/.test(n) && /rien n'a été jugé/.test(n)),
      `refus · --site vers un hôte tiers : SKIP exit 2, aucun accès réseau (obtenu ${tiers.json?.verdict}, exit ${tiers.code})`);
    const sansAdresse = jouerNode('run-oracles-design.mjs', ['--site']);
    ligne(sansAdresse.code === 2 && (sansAdresse.json?.non_juge || []).some(n => /--site sans adresse/.test(n)),
      `refus · --site sans adresse : SKIP exit 2 et le motif est dit (obtenu exit ${sansAdresse.code})`);
  }
}

// ── TF-2909 · planche-mosaique.mjs : la planche mosaïque d'une comparaison ──
{
  console.log(String.fromCharCode(10) + 'planche-mosaique (TF-2909) — captures à 1920 px en rangées, une par concepteur, le nom de chaque maquette');
  if (!OUTILLAGE_RENDU.python) {
    console.log(`  SKIP  navigateur Python indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')} — la planche n'est pas jouée sur ce poste`);
    sautes.push('planche-mosaique');
  } else {
    const { decoderPng } = await import('./lib/png.mjs');
    const dossierEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'planche-'));
    try {
      const entete = f => { const b = fs.readFileSync(f); return b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? { largeur: b.readUInt32BE(16), hauteur: b.readUInt32BE(20) } : null; };
      const cf = fx('planche');
      const manifeste = path.join(dossierEssai, 'planche.json');
      fs.writeFileSync(manifeste, JSON.stringify({
        titre: 'Comparaison des écrans « Commandes »',
        rangees: [
          { nom: 'Concepteur Alpha', maquettes: [{ nom: 'Fond crème', source: path.join(cf, 'accueil-sobre.html') }, { nom: 'Rose vif', source: path.join(cf, 'accueil-vif.html') }] },
          { nom: 'Concepteur Bêta', maquettes: [{ nom: 'Fond sombre', source: path.join(cf, 'accueil-sombre.html') }, { nom: 'Page nue & « sobre »', source: path.join(cf, 'accueil-sobre.html') }] },
        ],
      }), 'utf8');
      const sortie = path.join(dossierEssai, 'sortie');
      const r = jouerNode('planche-mosaique.mjs', ['--sortie', sortie, '--manifeste', manifeste]);
      ligne(r.code === 0 && r.json?.verdict === 'PASS' && r.json?.findings.length === 0, `sens vert · une planche de 2 rangées de 2 maquettes : PASS exit 0, aucun constat (obtenu ${r.json?.verdict}, exit ${r.code})`);
      const png = fs.existsSync(path.join(sortie, 'planche.png')) ? entete(path.join(sortie, 'planche.png')) : null;
      ligne(png !== null && png.largeur === 32 * 2 + 960 * 2 + 24 && png.hauteur > 1000,
        `sens vert · planche.png est un PNG de la largeur attendue (2 vignettes de 960 px, marges de 32, écart de 24 : 2008 px) (obtenu ${png ? `${png.largeur}×${png.hauteur}` : 'absent'})`);
      const captures = fs.existsSync(path.join(sortie, 'captures')) ? fs.readdirSync(path.join(sortie, 'captures')).filter(f => /\.png$/.test(f)).sort() : [];
      ligne(captures.length === 4 && captures.every(f => { const e = entete(path.join(sortie, 'captures', f)); return e && e.largeur === 1920 && e.hauteur === 1080; }),
        `sens vert · les 4 captures pleines sont à 1920 px de large (le premier écran, 1920×1080), rangées par concepteur dans captures/ (obtenu ${captures.join(', ')})`);
      const html = fs.existsSync(path.join(sortie, 'planche.html')) ? fs.readFileSync(path.join(sortie, 'planche.html'), 'utf8') : '';
      ligne(['Concepteur Alpha', 'Concepteur Bêta', 'Fond crème', 'Rose vif', 'Fond sombre', 'Page nue &amp; « sobre »', 'Comparaison des écrans « Commandes »'].every(n => html.includes(n))
        && (html.match(/<section class="rangee">/g) || []).length === 2 && (html.match(/<figcaption>/g) || []).length === 4,
        'sens vert · la planche porte le nom de chaque rangée (concepteur), le nom de chaque maquette sous sa vignette et son titre ; 2 rangées, 4 vignettes');
      const px = png ? decoderPng(fs.readFileSync(path.join(sortie, 'planche.png'))) : null;
      const couleurs = new Set(); if (px) for (let i = 0; i < px.width * px.height; i += 997) couleurs.add(px.pixels.slice(i * px.canaux, i * px.canaux + 3).join(','));
      ligne(px !== null && couleurs.size >= 4, `sens vert · la planche n'est pas vide : les pixels portent au moins 4 couleurs distinctes (obtenu ${couleurs.size})`);
      ligne(!fs.existsSync(path.join(sortie, '.travail')), 'aucun fichier de travail ne reste dans le dossier de sortie');

      // SENS ROUGE — une capture qui échoue n'est jamais omise : sa vignette le dit, exit 1.
      const sortie2 = path.join(dossierEssai, 'sortie-manquante');
      const m = jouerNode('planche-mosaique.mjs', ['--sortie', sortie2, '--rangee', 'Concepteur Alpha', `Fond crème=${path.join(cf, 'accueil-sobre.html')}`, `Absente=${path.join(cf, 'nexiste-pas.html')}`]);
      const pm = fs.existsSync(path.join(sortie2, 'planche.png')) ? decoderPng(fs.readFileSync(path.join(sortie2, 'planche.png'))) : null;
      let rouges = 0; if (pm) for (let i = 0; i < pm.width * pm.height; i += 7) { const [r0, g0, b0] = [pm.pixels[i * pm.canaux], pm.pixels[i * pm.canaux + 1], pm.pixels[i * pm.canaux + 2]]; if (r0 > 150 && g0 < 70 && b0 < 70) rouges++; }
      ligne(m.code === 1 && m.json?.verdict === 'FAIL' && m.json?.findings.some(f => f.regle === 'PM1' && /« Absente »/.test(f.msg) && /fichier introuvable/.test(f.msg)),
        `sens rouge · une maquette introuvable : constat PM1 qui la nomme, exit 1 (obtenu ${m.json?.verdict}, exit ${m.code})`);
      ligne(pm !== null && rouges > 100 && /CAPTURE MANQUANTE/.test(fs.readFileSync(path.join(sortie2, 'planche.html'), 'utf8')) && m.json?.rangees[0].maquettes[1].capture === null,
        `sens rouge · la planche existe et sa vignette dit « CAPTURE MANQUANTE » (liseré rouge, ${rouges} pixels échantillonnés), la maquette n'est pas montrée`);
      const pleine = jouerNode('planche-mosaique.mjs', ['--sortie', path.join(dossierEssai, 'sortie-pleine'), '--rangee', 'Concepteur Alpha', path.join(cf, 'accueil-sobre.html'), '--pleine-page', '--hauteur-max', '1500']);
      ligne(pleine.code === 0 && pleine.json?.rangees[0].maquettes[0].nom === 'accueil-sobre', `option · --pleine-page rend la planche, le nom par défaut est celui du fichier (obtenu exit ${pleine.code}, « ${pleine.json?.rangees[0].maquettes[0].nom} »)`);
      // Les portes : appel incomplet, navigateur absent, hôte tiers — SKIP motivé, jamais une planche vide.
      const incomplet = jouerNode('planche-mosaique.mjs', ['--rangee', 'Concepteur Alpha', path.join(cf, 'accueil-sobre.html')]);
      ligne(incomplet.code === 2 && incomplet.json?.verdict === 'SKIP' && incomplet.json.findings.some(f => f.regle === 'PM0' && /--sortie/.test(f.msg)), `porte · sans --sortie : SKIP exit 2, rien n'est écrit (obtenu exit ${incomplet.code})`);
      const sansNavigateur = jouerNode('planche-mosaique.mjs', ['--sortie', path.join(dossierEssai, 'sortie-sans'), '--rangee', 'A', path.join(cf, 'accueil-sobre.html')], { env: { FORGE_DESIGN_PYTHON: path.join(dossierEssai, 'python-inexistant.exe') } });
      ligne(sansNavigateur.code === 2 && sansNavigateur.json?.verdict === 'SKIP' && !fs.existsSync(path.join(dossierEssai, 'sortie-sans', 'planche.png')),
        `porte · navigateur introuvable : SKIP exit 2 et aucune planche n'est écrite — jamais une planche vide (obtenu exit ${sansNavigateur.code})`);
      const tiers = jouerNode('planche-mosaique.mjs', ['--sortie', path.join(dossierEssai, 'sortie-tiers'), '--rangee', 'A', path.join(cf, 'accueil-sobre.html'), 'http://exemple.invalid/maquette.html']);
      ligne(tiers.code === 1 && tiers.json?.findings.some(f => f.regle === 'PM1' && /hôte non local/.test(f.msg)),
        `borne · une maquette servie par un hôte tiers n'est pas capturée : vignette « manquante » et exit 1, aucun accès réseau (obtenu exit ${tiers.code})`);
    } finally {
      fs.rmSync(dossierEssai, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

// ── TF-2910 · oracle-charte-application au détail, et son branchement à run-oracles-design ──
{
  console.log(String.fromCharCode(10) + 'oracle-charte-application (TF-2910) — les jetons d\'une maquette contre la charte de l\'application servie');
  const charte = fx('charte-application/app.css');
  const rouge = fx('charte-application/maquette-rouge.html');
  const verte = fx('charte-application/maquette-verte.html');
  const dossierEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'charte-'));
  try {
    const chartes = (r) => (r.json?.findings || []).map(f => `${f.sev}:${f.regle}`).join(' ');
    const refait = path.join(dossierEssai, 'maquette-refaite.html');
    fs.writeFileSync(refait, fs.readFileSync(rouge, 'utf8').replace('#d6336c', '#0b6e4f').replace('"Playfair Display", Georgia, serif', 'Georgia, serif'), 'utf8');
    const remede = jouerNode('oracle-charte-application.mjs', [refait, '--charte', charte]);
    ligne(remede.code === 0 && remede.json?.verdict === 'PASS' && chartes(remede) === 'info:—',
      `remède · le message de CH1 et CH2 dit « reprendre la valeur de la charte » : la même maquette ainsi corrigée PASSE, sans écart (obtenu ${remede.json?.verdict}, ${chartes(remede)})`);
    const rougeSeule = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', charte]);
    ligne(rougeSeule.code === 1 && chartes(rougeSeule) === 'bloquant:CH1 bloquant:CH2' && /la plus proche : --alerte/.test(rougeSeule.json.findings[0].msg) && /Playfair Display/.test(rougeSeule.json.findings[1].msg),
      `sens rouge · sans dispense : la couleur et la police absentes de la charte sont NOMMÉES, avec la couleur la plus proche (obtenu ${chartes(rougeSeule)})`);
    // La dispense : déclarée, motivée, et jamais effacée.
    const totale = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', charte, '--dispense', 'refonte voulue de la charte par le porteur']);
    ligne(totale.code === 0 && totale.json?.verdict === 'PASS' && chartes(totale) === 'info:CH1 info:CH2 info:CH3' && /refonte voulue de la charte par le porteur/.test(totale.json.findings[2].msg)
      && !totale.json.findings.some(f => /sans écart/.test(f.msg)),
      `dispense · --dispense motivée : PASS, mais CH1 et CH2 restent écrits (information) avec le motif, et « sans écart » n'est pas dit (obtenu ${chartes(totale)})`);
    const meta = jouerNode('oracle-charte-application.mjs', [fx('charte-application/maquette-dispensee.html'), '--charte', charte]);
    ligne(meta.code === 0 && chartes(meta) === 'info:CH1 info:CH2 info:CH3' && /meta name="forge-charte-dispense"/.test(meta.json.findings[2].msg),
      `dispense · la dispense portée par la maquette (<meta name="forge-charte-dispense">) vaut celle de l'appel (obtenu ${chartes(meta)})`);
    const courte = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', charte, '--dispense', 'court']);
    ligne(courte.code === 1 && chartes(courte) === 'bloquant:CH3 bloquant:CH1 bloquant:CH2',
      `sens rouge · un motif de moins de 12 caractères n'est pas une dispense : CH3 bloquant, CH1 et CH2 restent refusés (obtenu ${chartes(courte)})`);
    const nommees = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', charte, '--dispenser', '--accent=couleur d\'une campagne ponctuelle validée', '--dispenser', 'Playfair Display=police de titre du lancement']);
    ligne(nommees.code === 0 && chartes(nommees) === 'info:CH1 info:CH2' && /DISPENSÉ \(--dispenser\)/.test(nommees.json.findings[0].msg),
      `dispense · --dispenser lève l'écart nommé (jeton, famille), un par un (obtenu ${chartes(nommees)})`);
    const unSeul = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', charte, '--dispenser', '--accent=couleur d\'une campagne ponctuelle validée']);
    ligne(unSeul.code === 1 && chartes(unSeul) === 'info:CH1 bloquant:CH2',
      `sens rouge · une dispense nommée ne lève QUE son écart : la police reste refusée (obtenu ${chartes(unSeul)})`);
    const inconnue = jouerNode('oracle-charte-application.mjs', [verte, '--charte', charte, '--dispenser', 'inconnu=un motif assez long pour passer']);
    ligne(inconnue.code === 0 && chartes(inconnue) === 'avertissement:CH3',
      `dispense sans objet · une dispense qui ne correspond à aucun écart est signalée en avertissement (obtenu ${chartes(inconnue)})`);
    // La porte d'appel : un contrôle qui n'a rien comparé ne se lit pas « vert ».
    const sansCharte = jouerNode('oracle-charte-application.mjs', [rouge]);
    ligne(sansCharte.code === 2 && sansCharte.json?.verdict === 'SKIP' && sansCharte.json.findings.some(f => f.regle === 'CH0'), `porte · aucune --charte : SKIP exit 2, CH0 le dit (obtenu ${sansCharte.json?.verdict}, exit ${sansCharte.code})`);
    const vide = path.join(dossierEssai, 'vide.css'); fs.writeFileSync(vide, '/* rien */\n', 'utf8');
    const charteVide = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', vide]);
    ligne(charteVide.code === 2 && charteVide.json?.findings.some(f => f.regle === 'CH0' && /aucune couleur ni aucune famille/.test(f.msg)), `porte · une charte sans couleur ni police : SKIP exit 2, jamais un PASS (obtenu exit ${charteVide.code})`);
    const nue = path.join(dossierEssai, 'nue.html'); fs.writeFileSync(nue, '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Nue</title><style>body { margin: 0; }</style></head><body><p>Sans jeton.</p></body></html>', 'utf8');
    const sansJeton = jouerNode('oracle-charte-application.mjs', [nue, '--charte', charte]);
    ligne(sansJeton.code === 2 && sansJeton.json?.findings.some(f => f.regle === 'CH0' && /ne déclare aucun jeton/.test(f.msg)), `porte · une maquette sans jeton de couleur ni police : SKIP exit 2, rien n'a été comparé (obtenu exit ${sansJeton.code})`);
    const charteAbsente = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', path.join(dossierEssai, 'absente.css')]);
    ligne(charteAbsente.code === 2 && charteAbsente.json?.findings.some(f => f.regle === 'CH0' && /charte illisible/.test(f.msg)), `porte · une charte introuvable : SKIP exit 2 (obtenu exit ${charteAbsente.code})`);
    const tiers = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', 'http://exemple.invalid/app.css']);
    ligne(tiers.code === 2 && tiers.json?.findings.some(f => f.regle === 'CH0' && /hôte non local/.test(f.msg)), `borne · une charte servie par un hôte tiers n'est pas lue : SKIP exit 2, aucun accès réseau (obtenu exit ${tiers.code})`);

    // La charte d'une application SERVIE : une page dont la feuille liée est lue à l'origine.
    const serveur = await demarrerServeur(fx('charte-application'));
    try {
      if (!serveur.pret) ligne(false, 'serveur local de recette indisponible');
      else {
        const servie = jouerNode('oracle-charte-application.mjs', [verte, '--charte', `http://127.0.0.1:${serveur.port}/app.css`]);
        const rougeServie = jouerNode('oracle-charte-application.mjs', [rouge, '--charte', `http://127.0.0.1:${serveur.port}/app.css`]);
        ligne(servie.code === 0 && rougeServie.code === 1 && chartes(rougeServie) === 'bloquant:CH1 bloquant:CH2',
          `sens vert et rouge · la charte lue depuis l'application SERVIE (URL de la boucle locale) donne les mêmes verdicts que le fichier (obtenu ${servie.json?.verdict} / ${rougeServie.json?.verdict})`);
      }
    } finally { serveur.arreter(); }

    // Le branchement à run-oracles-design : --charte, --dispense-charte, et le SANS OBJET dit quand aucune charte n'est donnée.
    const agg = (page, ...a) => jouerNode('run-oracles-design.mjs', [page, '--maquette', ...a]);
    const aVerte = agg(verte, '--charte', charte);
    const aRouge = agg(rouge, '--charte', charte);
    const verdictDe = (r, nom) => (r.json?.oracles || []).find(o => o.oracle === nom)?.verdict;
    ligne(aVerte.code === 0 && verdictDe(aVerte, 'oracle-charte-application') === 'PASS' && aRouge.code === 1 && verdictDe(aRouge, 'oracle-charte-application') === 'FAIL'
      && (aRouge.json?.oracles || []).filter(o => o.verdict === 'FAIL').length === 1,
      `agrégat · --charte entre dans le point d'entrée unique : maquette verte PASS exit 0, rouge FAIL exit 1 par le seul oracle-charte-application (obtenu ${aVerte.code} / ${aRouge.code})`);
    const aDispense = agg(rouge, '--charte', charte, '--dispense-charte', 'refonte voulue de la charte par le porteur');
    ligne(aDispense.code === 0 && verdictDe(aDispense, 'oracle-charte-application') === 'PASS',
      `agrégat · --dispense-charte traverse le point d'entrée : la maquette rouge dispensée PASSE (obtenu exit ${aDispense.code})`);
    const aSans = agg(verte);
    ligne(aSans.code === 0 && verdictDe(aSans, 'oracle-charte-application') === undefined && (aSans.json?.non_juge || []).some(n => /oracle-charte-application : SANS OBJET — aucune charte d'application fournie/.test(n) && /ce n'est pas un PASS/.test(n)),
      `agrégat · sans --charte, la comparaison est dite SANS OBJET à voix haute (« ce n'est pas un PASS »), pas silencieuse (obtenu exit ${aSans.code})`);
    ligne((aSans.json?.non_juge || []).some(n => /oracle-composition : SANS OBJET — aucune feuille de composition fournie/.test(n)),
      'agrégat · sans --composition, la comparaison des composants est dite SANS OBJET de même');
    const aSeul = jouerNode('run-oracles-design.mjs', [rouge, '--oracle', 'charte-application', '--charte', charte, '--contrat-runner']);
    ligne(aSeul.code === 1 && aSeul.json?.oracle === 'oracle-charte-application' && aSeul.json?.verdict === 'FAIL',
      `agrégat · --oracle charte-application joue ce seul juge avec ses options (obtenu ${aSeul.json?.oracle} ${aSeul.json?.verdict}, exit ${aSeul.code})`);
  } finally {
    fs.rmSync(dossierEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ── TF-3049 · SA4 : la borne basse ne se cherche pas dans l'exemple d'aide d'un texte libre ; TF-3063 · SA6 : le keydown se relie au champ jugé ──
{
  console.log(String.fromCharCode(10) + 'oracle-saisie SA4 (TF-3049) et SA6 (TF-3063) — une promesse se lit sur son champ, un keydown sur sa cible');
  const dossierEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'saisie-sa-essai-'));
  try {
    const regles = (r) => (r.json?.findings || []).filter(f => f.regle !== '—').map(f => `${f.sev}:${f.regle}`).join(' ');
    // une page minimale : un champ de date proposé, borné, avec son geste global ; `corps` ajoute des champs, `script` du JS
    const jouerPage = (nom, corps, script) => {
      const f = path.join(dossierEssai, nom);
      fs.writeFileSync(f, `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>essai</title></head><body><main>`
        + `<label for="depuis">Depuis le</label><input type="date" id="depuis" name="depuis" value="2026-11-05" min="2026-01-01" max="2026-12-05">${corps}</main>`
        + `<script>document.addEventListener('click', function (ev) { var champ = ev.target.closest ? ev.target.closest('input[type="date"]') : null; if (!champ) return; if (champ.disabled || champ.readOnly) return; try { champ.showPicker(); } catch (e) { } });${script}</script></body></html>`, 'utf8');
      return jouerNode('oracle-saisie.mjs', [f]);
    };
    const sa = (r, regle) => (r.json?.findings || []).filter(f => f.regle === regle && f.sev !== 'info');

    // SA4 — la borne basse suit le type du champ ou la citation d'une date ou d'un nombre
    const libre = jouerPage('sa4-libre.html', '<label for="n">Note</label><input type="text" id="n" name="note" autocomplete="off" aria-describedby="a"><small id="a">Un résumé à partir de notes.</small>', '');
    ligne(libre.code === 0 && sa(libre, 'SA4').length === 0,
      `SA4 sens vert (TF-3049) · « à partir de notes » dans l'aide d'un texte libre : aucune borne basse promise (obtenu ${libre.json?.verdict}, ${regles(libre) || 'aucun écart'})`);
    const nombre = jouerPage('sa4-nombre.html', '<label for="q">Quantité</label><input type="number" id="q" name="quantite" min="1" max="9" autocomplete="off" aria-describedby="a"><small id="a">Au minimum 3 lots.</small>', '');
    ligne(nombre.code === 0 && sa(nombre, 'SA4').length === 0,
      `SA4 sens vert · un champ de nombre dont l'aide promet un minimum et qui porte son min : tenu, PASS (obtenu ${nombre.json?.verdict})`);
    const nombreR = jouerPage('sa4-nombre-rouge.html', '<label for="q">Quantité</label><input type="number" id="q" name="quantite" max="9" autocomplete="off" aria-describedby="a"><small id="a">Au minimum 3 lots.</small>', '');
    ligne(nombreR.code === 1 && sa(nombreR, 'SA4').length === 1 && /borne basse/.test(sa(nombreR, 'SA4')[0].msg),
      `SA4 sens rouge (TF-3049) · le même champ de nombre sans min : la borne basse promise n'est pas câblée, FAIL (obtenu ${nombreR.json?.verdict}, ${regles(nombreR)})`);
    const texteChiffre = jouerPage('sa4-texte-chiffre.html', '<label for="n">Note</label><input type="text" id="n" name="note" autocomplete="off" aria-describedby="a"><small id="a">Au minimum 12 caractères.</small>', '');
    ligne(texteChiffre.code === 1 && sa(texteChiffre, 'SA4').length === 1,
      `SA4 sens rouge · un texte libre dont l'aide cite un nombre dans la suite de l'expression (« au minimum 12 caractères ») reste jugé : un nombre est une borne (obtenu ${texteChiffre.json?.verdict})`);
    const mois = jouerPage('sa4-mois.html', '<label for="n">Note</label><input type="text" id="n" name="note" autocomplete="off" aria-describedby="a"><small id="a">Notes reçues à partir de janvier.</small>', '');
    ligne(mois.code === 1 && sa(mois, 'SA4').length === 1,
      `SA4 sens rouge · une aide qui cite un mois (« à partir de janvier ») cite une date : jugée (obtenu ${mois.json?.verdict})`);
    const phrase = jouerPage('sa4-phrase.html', '<label for="n">Note</label><input type="text" id="n" name="note" autocomplete="off" aria-describedby="a"><small id="a">Rédigé à partir de notes. Longueur maximale : 120 caractères.</small>', '');
    ligne(phrase.code === 0 && sa(phrase, 'SA4').length === 0,
      `SA4 sens vert · un nombre dans la PHRASE SUIVANTE de l'aide n'est pas la suite de l'expression : « à partir de notes. » reste sans borne (obtenu ${phrase.json?.verdict})`);

    // SA6 — le preventDefault doit être dans l'écouteur keydown, et l'écouteur doit atteindre le champ de date
    const clicVoisin = jouerPage('sa6-clic-voisin.html', '<a id="aide" href="#">Aide</a>',
      `document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') { fermer(); } });\ndocument.getElementById('aide').addEventListener('click', function (ev) { ev.preventDefault(); ouvrir(); });`);
    ligne(clicVoisin.code === 0 && sa(clicVoisin, 'SA6').length === 0,
      `SA6 sens vert (TF-3063) · un keydown sans preventDefault suivi d'un clic dont le preventDefault tombe dans les 300 caractères : plus d'accusation (obtenu ${clicVoisin.json?.verdict}, ${regles(clicVoisin)})`);
    const autreChamp = jouerPage('sa6-autre-champ.html', '<input type="text" id="chat" name="chat" autocomplete="off">',
      `document.getElementById('chat').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') ev.preventDefault(); });`);
    ligne(autreChamp.code === 0 && sa(autreChamp, 'SA6').length === 0,
      `SA6 sens vert · le keydown du champ de conversation retient Entrée sur SON champ : le champ de date n'est pas visé (obtenu ${autreChamp.json?.verdict})`);
    const alias = jouerPage('sa6-alias.html', '<input type="text" id="chat" name="chat" autocomplete="off">',
      `var zone = document.querySelector('#chat');\nzone.addEventListener('keydown', function (ev) { ev.preventDefault(); });`);
    ligne(alias.code === 0 && sa(alias, 'SA6').length === 0,
      `SA6 sens vert · la cible passe par une variable (« var zone = document.querySelector('#chat') ») : elle est suivie jusqu'au champ de conversation (obtenu ${alias.json?.verdict})`);
    const globalFiltre = jouerPage('sa6-global-filtre.html', '<input type="text" id="chat" name="chat" autocomplete="off">',
      `document.addEventListener('keydown', function (ev) { if (!ev.target.closest('#chat')) return; ev.preventDefault(); });`);
    ligne(globalFiltre.code === 0 && sa(globalFiltre, 'SA6').length === 0,
      `SA6 sens vert · un écouteur du document filtré sur la cible de l'événement (le champ de conversation) ne vise pas le champ de date (obtenu ${globalFiltre.json?.verdict})`);
    const globalNu = jouerPage('sa6-global-nu.html', '',
      `document.addEventListener('keydown', function (ev) { ev.preventDefault(); });`);
    ligne(globalNu.code === 1 && sa(globalNu, 'SA6').length === 1 && /sur « document »/.test(sa(globalNu, 'SA6')[0].msg),
      `SA6 sens rouge · un écouteur du document sans filtre sur la cible confisque la frappe du champ de date : refusé (obtenu ${globalNu.json?.verdict}, ${regles(globalNu)})`);
    const globalSurDate = jouerPage('sa6-global-date.html', '',
      `document.addEventListener('keydown', function (ev) { if (ev.target.matches('input[type="date"]')) ev.preventDefault(); });`);
    ligne(globalSurDate.code === 1 && sa(globalSurDate, 'SA6').length === 1,
      `SA6 sens rouge · un écouteur du document filtré SUR le champ de date reste refusé : le filtre nomme le champ jugé (obtenu ${globalSurDate.json?.verdict})`);
    const parId = jouerPage('sa6-par-id.html', '',
      `document.getElementById('depuis').addEventListener('keydown', (ev) => { ev.preventDefault(); });`);
    ligne(parId.code === 1 && sa(parId, 'SA6').length === 1 && /sur « document\.getElementById\('depuis'\) »/.test(sa(parId, 'SA6')[0].msg),
      `SA6 sens rouge · le keydown posé par getElementById sur le champ de date lui-même : refusé, la cible est nommée (obtenu ${parId.json?.verdict})`);
    const parForme = jouerPage('sa6-par-ancetre.html', '',
      `var f = document.querySelector('main');\nf.addEventListener('keydown', function (ev) { ev.preventDefault(); });`);
    ligne(parForme.code === 1 && sa(parForme, 'SA6').length === 1,
      `SA6 sens rouge · le keydown d'un conteneur du champ de date, sans filtre sur la cible : refusé, la frappe remonte jusqu'à lui (obtenu ${parForme.json?.verdict})`);
    const inconnue = jouerPage('sa6-inconnue.html', '',
      `function brancher(el) { el.addEventListener('keydown', function (ev) { ev.preventDefault(); }); }`);
    ligne(inconnue.code === 0 && sa(inconnue, 'SA6').length === 1 && sa(inconnue, 'SA6')[0].sev === 'avertissement' && /ne se détermine pas/.test(sa(inconnue, 'SA6')[0].msg),
      `SA6 · une cible qu'aucune lecture du fichier ne détermine (paramètre d'une fonction) est un AVERTISSEMENT, jamais un FAIL ni un silence (obtenu ${inconnue.json?.verdict}, ${regles(inconnue)})`);
  } finally {
    fs.rmSync(dossierEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ── TF-3064 · la file des lanceurs ; TF-3068 · un plantage n'est pas un délai ; TF-3070 · la session du lanceur atteint les oracles de la version servie ──
// Le 05/12/2026 (RT-129, RT-133, RT-137 de Produit-82) : 35 écrans d'un lot non critiqués quand 3 autres lots tournaient (6,5 à 10 minutes par écran, render_page en
// SKIP au-delà de 2 lanceurs), un état d'écran non jugé parce que render_page avait planté sur la copie de rendu alors que la page servie rendait PASS, et un écran
// connecté qui ne pouvait pas obtenir de PASS parce qu'un oracle lisait sa page publique. Le bloc joue la file à l'unité (deux sens, avec et sans file), le lanceur
// de bout en bout avec un faux render_page.py (plantage, plantage de la copie seule, plantage unique, délai, largeur unique) et la session sur un serveur local.
{
  console.log(String.fromCharCode(10) + 'lib/file-lanceurs.mjs (TF-3064) — les lanceurs de navigateur se sérialisent au lieu de se couper');
  const { prendrePlace, direFile, placesDeLaFile } = await import('./lib/file-lanceurs.mjs');
  const dossierB = fs.mkdtempSync(path.join(os.tmpdir(), 'file-lanceurs-'));
  const dossierFile = path.join(dossierB, 'file');
  const envFile = (places, plus = {}) => ({ FORGE_DESIGN_LANCEURS: String(places), FORGE_DESIGN_FILE_DIR: dossierFile, ...plus });
  const attendreFin = (cmd, argv, env) => new Promise(ok => { const p = spawn(cmd, argv, { env: { ...process.env, ...env }, stdio: 'ignore' }); p.on('close', c => ok(c)); p.on('error', () => ok(-1)); });
  try {
    ligne(placesDeLaFile({}) === 2 && placesDeLaFile({ FORGE_DESIGN_LANCEURS: '0' }) === 0 && placesDeLaFile({ FORGE_DESIGN_LANCEURS: '5' }) === 5 && placesDeLaFile({ FORGE_DESIGN_LANCEURS: 'deux' }) === 2 && placesDeLaFile({ FORGE_DESIGN_LANCEURS: '-1' }) === 2,
      'places · 2 par défaut (la mesure du 05/12 : au-delà de 2 lanceurs, render_page rend SKIP), FORGE_DESIGN_LANCEURS la règle, 0 supprime la file, une valeur illisible garde le défaut');
    const a = prendrePlace({ env: envFile(2) });
    const b = prendrePlace({ env: envFile(2) });
    ligne(a.place === 0 && b.place === 1 && a.attenteS === 0 && fs.readdirSync(dossierFile).length === 2,
      `prise · deux lanceurs, deux places distinctes, sans attente (obtenu ${a.place} et ${b.place}, ${fs.readdirSync(dossierFile).length} fichier(s))`);
    const t0 = Date.now();
    const c = prendrePlace({ env: envFile(2, { FORGE_DESIGN_ATTENTE_FILE_S: '1' }) });
    ligne(c.sansPlace && c.place === null && Date.now() - t0 >= 900 && /SATURÉE/.test(direFile(c) || '') && fs.readdirSync(dossierFile).length === 2,
      `file pleine · un troisième lanceur attend son tour, puis démarre SANS place au bout de l'attente maximale et le dit (${Math.round((Date.now() - t0) / 100) / 10} s ; « ${(direFile(c) || '').slice(0, 70)}… »)`);
    a.relacher();
    const d = prendrePlace({ env: envFile(2) });
    ligne(d.place === 0 && !d.sansPlace, `file pleine · la place rendue est reprise par le lanceur suivant (obtenu place ${d.place})`);
    b.relacher(); d.relacher(); d.relacher();
    ligne(fs.readdirSync(dossierFile).length === 0, 'relâchement · toutes les places rendues, le dossier de la file est vide ; relâcher deux fois ne retire rien d\'un autre');
    // une place dont le propriétaire a disparu est reprise (une session tuée ne bloque personne)
    const mort = spawnSync(process.execPath, ['--version'], { encoding: 'utf8' });
    fs.writeFileSync(path.join(dossierFile, 'place-0.json'), JSON.stringify({ pid: mort.pid, debut_ms: Date.now() }));
    const e = prendrePlace({ env: envFile(1) });
    ligne(e.place === 0 && e.reprises.includes(0) && /reprise/.test(direFile(e) || ''), `reprise · une place dont le PID n'existe plus est reprise et la reprise est dite (obtenu place ${e.place}, reprises ${e.reprises.join(',') || 'aucune'})`);
    e.relacher();
    fs.writeFileSync(path.join(dossierFile, 'place-0.json'), JSON.stringify({ pid: process.pid, debut_ms: Date.now() - 7200 * 1000 }));
    const f = prendrePlace({ env: envFile(1), ageMaxS: 900 });
    ligne(f.place === 0 && f.reprises.includes(0), `reprise · une place prise depuis 2 h par un PID encore vivant (PID réutilisé, session figée) est reprise au-delà de l'âge maximal (obtenu place ${f.place})`);
    f.relacher();
    const nue = prendrePlace({ env: envFile(0) });
    ligne(nue.place === null && !nue.sansPlace && direFile(nue) === null && fs.readdirSync(dossierFile).length === 0, 'sans file · FORGE_DESIGN_LANCEURS=0 : aucune place, aucun fichier, rien à dire');

    // Deux sens, entre PROCESSUS : 4 lanceurs de 700 ms à 1 place ne se recouvrent jamais ; sans file, ils se recouvrent (le comportement d'avant)
    const enfant = fx('file-lanceurs-enfant.mjs');
    const intervalles = async (places) => {
      const journal = path.join(dossierB, `journal-${places}.jsonl`);
      await Promise.all([1, 2, 3, 4].map(() => attendreFin(process.execPath, [enfant, journal, '700'], envFile(places))));
      return fs.readFileSync(journal, 'utf8').trim().split('\n').map(l => JSON.parse(l)).sort((x, y) => x.debut - y.debut);
    };
    const avecFile = await intervalles(1);
    const sansFile = await intervalles(0);
    const seRecouvrent = l => l.some((x, i) => i > 0 && x.debut < l[i - 1].fin);
    ligne(avecFile.length === 4 && !seRecouvrent(avecFile) && avecFile.at(-1).fin - avecFile[0].debut >= 4 * 700 - 50,
      `sens vert · 4 lanceurs simultanés à 1 place : AUCUN recouvrement, ils s'enchaînent (${avecFile.length} intervalles, durée totale ${avecFile.at(-1).fin - avecFile[0].debut} ms pour 4 × 700 ms)`);
    ligne(sansFile.length === 4 && seRecouvrent(sansFile),
      `sens rouge · les mêmes 4 lanceurs sans file se recouvrent (le comportement d'avant, qui coupait les lanceurs à plus de 2) : ${sansFile.filter((x, i) => i > 0 && x.debut < sansFile[i - 1].fin).length} recouvrement(s)`);

    // Le lanceur de bout en bout, avec un faux render_page.py et un faux oracle-a11y.py dans un faux dossier personnel
    if (!OUTILLAGE_RENDU.ok) {
      console.log(`  SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
      sautes.push('lanceur sous charge de bout en bout');
    } else {
      const maison = path.join(dossierB, 'maison');
      for (const [source, cible] of [
        ['faux-render-page.py', ['.claude', 'skills', 'digit-ai-page-html', 'scripts', 'render_page.py']],
        ['faux-oracle-a11y.py', ['.claude', 'skills', 'quality-oracles', 'scripts', 'oracle-a11y.py']],
      ]) {
        const dest = path.join(maison, ...cible);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(fx(source), dest);
      }
      // la page jugée est une COPIE : le faux render_page.py écrit ses captures à côté de la page qu'on lui passe, dont celle du rejeu sur la page servie
      const page = path.join(dossierB, 'rendu-l2-verte.html');
      fs.copyFileSync(fx('rendu-l2-verte.html'), page);
      let numero = 0;
      const jouerRendu = (env, plus = [], delaiMax = 240) => {
        const trace = path.join(dossierB, `trace-${++numero}.jsonl`);
        const r = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, '--rendu', ...plus, '--json-only'], {
          encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: delaiMax * 1000,
          env: { ...process.env, USERPROFILE: maison, HOME: maison, PYTHONUTF8: '1', FORGE_DESIGN_LANCEURS: '0', FAUX_RENDU_MANQUE: '', FAUX_RENDU_MANQUE_AVANT: '', FAUX_RENDU_MANQUE_APRES: '', FAUX_RENDU_TRACE: trace, ...env },
        });
        const lancements = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
        return { code: r.status, json: lireJson(r), lancements };
      };
      const rendusDe = j => (j?.oracles || []).filter(o => /^render_page/.test(o.oracle));
      const surCopie = l => l.filter(x => /forge-design-rendu-/.test(x.page)).length;

      // TF-3068 — plantage sur la COPIE seulement : rejoué sur la copie, puis sur la page servie, qui rend PASS
      const copie = jouerRendu({ FAUX_RENDU_PLANTE_COPIE: '1' });
      const rc = rendusDe(copie.json);
      ligne(copie.code === 0 && rc.length === 2 && rc.every(o => o.verdict === 'PASS') && surCopie(copie.lancements) === 4 && copie.lancements.length - surCopie(copie.lancements) === 2,
        `TF-3068 sens vert · render_page plante sur la copie de rendu, la page servie passe : chaque rendu est rejoué (2 essais sur la copie) puis rendu sur la page servie, PASS au lieu de SKIP, exit 0 (obtenu ${rc.map(o => o.verdict).join('/')}, ${surCopie(copie.lancements)} lancements sur la copie, ${copie.lancements.length - surCopie(copie.lancements)} sur la page servie, exit ${copie.code})`);
      ligne(rc.every(o => (o.non_juge || []).some(n => /a planté sur la copie de rendu \(exit 1, 2 essai\(s\)/.test(n) && /le verdict ci-dessous est celui de la PAGE SERVIE/.test(n))),
        'TF-3068 · le non_juge de chaque rendu dit le plantage, le nombre d\'essais, et que le verdict est celui de la page servie, sans les neutralisations de la copie');

      // TF-3068 — plantage partout : SKIP motivé, le motif est un PLANTAGE et non un délai, après tous les rejeux
      const partout = jouerRendu({ FAUX_RENDU_PLANTE: '1' });
      const rp = rendusDe(partout.json);
      ligne(partout.code === 2 && partout.json?.verdict === 'SKIP' && rp.length === 2 && rp.every(o => o.verdict === 'SKIP' && /^plantage de render_page\.py \(exit 1, 2 essai\(s\), rejoué sur la page servie\)/.test(o.raison) && !/délai/.test(o.raison))
        && partout.lancements.length === 8,
        `TF-3068 sens rouge · render_page plante partout : SKIP motivé « plantage de render_page.py », jamais « délai », après 2 essais sur la copie et 2 sur la page servie par rendu (8 lancements), exit 2 (obtenu ${rp.map(o => o.verdict).join('/')}, ${partout.lancements.length} lancements, exit ${partout.code})`);
      ligne(rp.every(o => /PlaywrightContextManager/.test(o.raison)), 'TF-3068 · la raison du SKIP porte la dernière ligne d\'erreur de render_page.py : la cause se lit sans rejouer');

      // TF-3068 — plantage unique : le rejeu suffit
      const unique = jouerRendu({ FAUX_RENDU_PLANTE_UNE_FOIS: '1', FAUX_RENDU_COMPTEUR: path.join(dossierB, 'compteur.txt') });
      const ru = rendusDe(unique.json);
      ligne(unique.code === 0 && ru.length === 2 && ru.every(o => o.verdict === 'PASS') && unique.lancements.length === 3
        && ru.some(o => (o.non_juge || []).some(n => /a planté 1 fois sur 2 essai\(s\), puis rendu son verdict au rejeu/.test(n))),
        `TF-3068 sens vert · un plantage unique se rejoue : le rendu planté une fois rend son verdict au deuxième essai, le non_juge le dit (obtenu ${ru.map(o => o.verdict).join('/')}, ${unique.lancements.length} lancements)`);

      // TF-3068 — le dépassement de délai reste un autre motif, et ne se rejoue pas
      const pidsMuet = path.join(dossierB, 'muet.pids');
      const muet = jouerRendu({ FAUX_RENDU_SANS_VERDICT: '1', FAUX_RENDU_PID_FICHIER: pidsMuet, FORGE_DESIGN_DELAI_S: '4', FORGE_DESIGN_GRACE_S: '2' }, [], 150);
      const rm = rendusDe(muet.json);
      ligne(muet.code === 2 && rm.length === 2 && rm.every(o => o.verdict === 'SKIP' && /^dépassement de délai — render_page\.py : aucun verdict après 4 s/.test(o.raison) && !/plantage/.test(o.raison)),
        `TF-3068 · un render_page muet rend « dépassement de délai », jamais « plantage » (obtenu ${rm.map(o => (o.raison || '').slice(0, 40)).join(' | ')})`);
      for (const pid of (fs.existsSync(pidsMuet) ? fs.readFileSync(pidsMuet, 'utf8').split(/\r?\n/).filter(Boolean).map(Number) : [])) { try { process.kill(pid, 'SIGKILL'); } catch { /* déjà arrêté */ } }

      // TF-3064 — une seule largeur
      const unL = jouerRendu({}, ['--largeur-unique', '1440']);
      const largeursPassees = unL.lancements.map(x => x.options[x.options.indexOf('--widths') + 1]);
      ligne(unL.code === 0 && largeursPassees.length === 2 && largeursPassees.every(w => w === '1440') && unL.json?.grille_rendu?.reduite === true
        && JSON.stringify(unL.json?.grille_rendu?.largeurs) === '[1440]' && unL.json.grille_rendu.non_rendues.length > 0 && !unL.json.grille_rendu.non_rendues.includes(1440)
        && (unL.json?.non_juge || []).some(n => /^grille de rendu RÉDUITE à 1440 px \(--largeur-unique, TF-3064\) : les largeurs .* px ne sont PAS rendues/.test(n) && /n'est pas un PASS de la grille entière/.test(n)),
        `TF-3064 sens vert · --largeur-unique 1440 : render_page n'est lancé qu'à 1440 px (${largeursPassees.join(', ')}), la grille réduite et les largeurs non rendues sont DITES au verdict et au non_juge (non rendues : ${(unL.json?.grille_rendu?.non_rendues || []).join(',')})`);
      const pleine = jouerRendu({});
      ligne(pleine.code === 0 && pleine.lancements.every(x => x.options[x.options.indexOf('--widths') + 1].split(',').length > 1) && !pleine.json?.grille_rendu?.reduite,
        'TF-3064 sens rouge · sans l\'option, la grille entière est rendue et le verdict ne se dit pas réduit (rien n\'a changé pour qui ne la demande pas)');
      const refusLargeur = spawnSync(process.execPath, [path.join(ici, 'run-oracles-design.mjs'), page, '--largeur-unique', '12', '--json-only'], { encoding: 'utf8', env: { ...process.env, FORGE_DESIGN_LANCEURS: '0' } });
      const jr = lireJson(refusLargeur);
      ligne(refusLargeur.status === 2 && jr?.verdict === 'SKIP' && (jr.non_juge || []).some(n => /--largeur-unique « 12 » refusé/.test(n)),
        `TF-3064 · une largeur absurde (12 px) est refusée, SKIP exit 2, rien n'est jugé (obtenu exit ${refusLargeur.status}, ${jr?.verdict})`);
    }

    // TF-3070 — la session du lanceur atteint faits-commerciaux ; les sources lues par adresse se déclarent hors session
    console.log(String.fromCharCode(10) + 'lib/lire-page-servie.mjs (TF-3070) — l\'état de connexion du lanceur atteint les oracles de la version servie');
    const http = await import('node:http');
    const publique = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Connexion</title></head><body><main><h1>Connexion requise</h1></main></body></html>';
    const privee = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Ecran</title></head><body><main><h1>Mon espace</h1><p>Note moyenne : 4,8/5 sur 127 avis clients</p><p>Plus que 3 en stock</p></main></body></html>';
    const serveur = http.createServer((req, rep) => {
      const connecte = /(?:^|;\s*)session=ok(?:;|$)/.test(req.headers.cookie || '');
      if (req.url === '/ecran') { rep.writeHead(connecte ? 200 : 401, { 'content-type': 'text/html; charset=utf-8' }); rep.end(connecte ? privee : publique); return; }
      if (req.url === '/valeur') { rep.writeHead(connecte ? 200 : 401, { 'content-type': 'text/html; charset=utf-8' }); rep.end(connecte ? fs.readFileSync(fx('valeur-affichee/verte.html'), 'utf8') : publique); return; }
      if (req.url === '/composition.css') { rep.writeHead(200, { 'content-type': 'text/css' }); rep.end('.carte { color: #111 }'); return; }
      rep.writeHead(404); rep.end();
    });
    await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
    try {
      const adresse = `http://127.0.0.1:${serveur.address().port}`;
      const ecrireEtat = (nom, cookies) => { const f = path.join(dossierB, nom); fs.writeFileSync(f, JSON.stringify({ cookies, origins: [] }), 'utf8'); return f; };
      const cookieOk = { name: 'session', value: 'ok', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' };
      const etat = ecrireEtat('etat-ok.json', [cookieOk]);
      const etatAutreHote = ecrireEtat('etat-autre.json', [{ ...cookieOk, domain: 'autre.exemple' }]);
      const etatPerime = ecrireEtat('etat-perime.json', [{ ...cookieOk, expires: 1000 }]);
      const asynchrone = (script, argv, env = {}) => new Promise(ok => {
        const p = spawn(process.execPath, [path.join(ici, script), ...argv, '--json-only'], { env: { ...process.env, FORGE_DESIGN_LANCEURS: '0', ...env } });
        let sortie = ''; p.stdout.on('data', d => { sortie += d; }); p.on('close', code => { let json = null; try { json = JSON.parse(sortie.trim()); } catch { /* illisible */ } ok({ code, json }); });
      });
      const fc = args => asynchrone('oracle-faits-commerciaux.mjs', [`${adresse}/ecran`, ...args]);
      const sans = await fc([]);
      ligne(sans.code === 2 && sans.json?.verdict === 'SKIP' && /page non servie.* répond 401/.test(sans.json?.motif || ''),
        `TF-3070 sens rouge · sans session, l'écran réservé répond 401 : SKIP, la page publique n'est pas jugée (obtenu ${sans.json?.verdict}, « ${(sans.json?.motif || '').slice(0, 60)} »)`);
      const avec = await fc(['--etat-connexion', etat]);
      ligne(avec.code === 0 && avec.json?.verdict === 'PASS' && (avec.json.findings || []).filter(f => f.a_confirmer).length >= 2
        && (avec.json.non_juge || []).some(n => /^session relayée \(TF-3070\)/.test(n) && /localStorage/.test(n)),
        `TF-3070 sens vert · avec l'état de connexion, l'écran réservé est LU : PASS et ses faits commerciaux à confirmer sont relevés (${(avec.json?.findings || []).filter(f => f.a_confirmer).length}), la limite des cookies est dite (obtenu ${avec.json?.verdict}, exit ${avec.code})`);
      const autreHote = await fc(['--etat-connexion', etatAutreHote]);
      const perime = await fc(['--etat-connexion', etatPerime]);
      ligne(autreHote.code === 2 && autreHote.json?.verdict === 'SKIP' && perime.code === 2 && perime.json?.verdict === 'SKIP',
        `TF-3070 sens rouge · un cookie d'un autre hôte, ou périmé, n'ouvre pas l'écran : SKIP (obtenu ${autreHote.json?.verdict} / ${perime.json?.verdict})`);
      const illisible = await fc(['--etat-connexion', path.join(dossierB, 'absent.json')]);
      ligne(illisible.code === 2 && illisible.json?.verdict === 'SKIP' && /état de connexion illisible/.test(illisible.json?.motif || ''),
        `TF-3070 porte · un état introuvable est un SKIP motivé, jamais une lecture sans session (obtenu « ${(illisible.json?.motif || '').slice(0, 100)} »)`);

      // oracle-valeur-affichee lit lui aussi la page servie : même session, même refus sans elle
      const declaration = fx('valeur-affichee/verte.json');
      const vaSans = await asynchrone('oracle-valeur-affichee.mjs', [`${adresse}/valeur`, '--declaration', declaration]);
      const vaAvec = await asynchrone('oracle-valeur-affichee.mjs', [`${adresse}/valeur`, '--declaration', declaration, '--etat-connexion', etat]);
      ligne(vaSans.code === 2 && vaSans.json?.verdict === 'SKIP' && (vaSans.json.findings || []).some(f => f.regle === 'VA0' && /répond 401/.test(f.msg))
        && vaAvec.code === 0 && vaAvec.json?.verdict === 'PASS' && (vaAvec.json.non_juge || []).some(n => /^session relayée \(TF-3070\)/.test(n)),
        `TF-3070 · oracle-valeur-affichee : sans session l'écran réservé répond 401 et rend SKIP, avec l'état de connexion il est LU et PASS (obtenu ${vaSans.json?.verdict} / ${vaAvec.json?.verdict}${vaAvec.json?.verdict === 'PASS' ? '' : ` « ${((vaAvec.json?.findings || [])[0]?.msg || '').slice(0, 80)} »`})`);

      // à travers le lanceur : --instance + --etat-connexion
      const cibleFichier = fx('saisie-verte.html');
      const viaLanceur = (plus) => asynchrone('run-oracles-design.mjs', [cibleFichier, '--oracle', 'faits-commerciaux', '--instance', `${adresse}/ecran`, ...plus]);
      const lSans = await viaLanceur([]);
      const lAvec = await viaLanceur(['--etat-connexion', etat]);
      const instanceDe = j => (j?.oracles || []).filter(o => o.oracle === 'oracle-faits-commerciaux').at(-1);
      ligne(lSans.json?.verdict === 'SKIP' && lSans.code === 2 && instanceDe(lSans.json)?.verdict === 'SKIP'
        && lAvec.json?.verdict === 'PASS' && lAvec.code === 0 && instanceDe(lAvec.json)?.verdict === 'PASS' && instanceDe(lAvec.json)?.a_confirmer >= 2,
        `TF-3070 · run-oracles-design --instance … --etat-connexion … : faits-commerciaux reçoit la session (PASS exit 0, ${instanceDe(lAvec.json)?.a_confirmer} fait(s) à confirmer) ; sans elle, le même écran est SKIP exit 2 (obtenu ${lSans.json?.verdict} / ${lAvec.json?.verdict})`);

      // les sources lues par adresse (composition, charte, maquette) ne reçoivent pas l'état : elles se déclarent HORS SESSION
      const hors = await asynchrone('run-oracles-design.mjs', [cibleFichier, '--oracle', 'composition', '--composition', `${adresse}/composition.css`, '--etat-connexion', etat]);
      ligne((hors.json?.non_juge || []).some(n => /^oracle-composition : HORS SESSION — la source http:\/\/127\.0\.0\.1:\d+\/composition\.css est lue SANS l'état de connexion/.test(n)),
        'TF-3070 · une composition lue par adresse ne reçoit pas l\'état de connexion : l\'oracle se déclare HORS SESSION au non_juge, à voix haute');
      const horsFichier = await asynchrone('run-oracles-design.mjs', [cibleFichier, '--oracle', 'composition', '--composition', fx('saisie-verte.html'), '--etat-connexion', etat]);
      ligne(!(horsFichier.json?.non_juge || []).some(n => /HORS SESSION/.test(n)),
        'TF-3070 sens vert · une composition donnée par un fichier n\'a pas de session à relayer : aucune déclaration HORS SESSION en trop');
    } finally {
      serveur.close();
      serveur.closeAllConnections?.();
    }
  } finally {
    fs.rmSync(dossierB, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ── TF-2890 · oracle-fidelite-maquette au détail, et son branchement à run-oracles-design ──
if (!OUTILLAGE_RENDU.ok) {
  console.log(String.fromCharCode(10) + `oracle-fidelite-maquette (TF-2890) — SKIP  outillage de rendu indisponible : ${OUTILLAGE_RENDU.manques.join(' ; ')}`);
} else {
  console.log(String.fromCharCode(10) + 'oracle-fidelite-maquette (TF-2890) — une page portée contre la maquette dont elle se réclame');
  const maquette = fx('fidelite-maquette/maquette.html');
  const fidele = fx('fidelite-maquette/page-fidele.html');
  const infidele = fx('fidelite-maquette/page-infidele.html');
  const dossierEssai = fs.mkdtempSync(path.join(os.tmpdir(), 'fidelite-essai-'));
  try {
    const regles = (r) => (r.json?.findings || []).filter(f => f.regle !== '—').map(f => `${f.sev}:${f.regle}`).join(' ');
    const sortie = path.join(dossierEssai, 'planche-verte');
    const verte = jouerNode('oracle-fidelite-maquette.mjs', [fidele, '--maquette', maquette, '--sortie', sortie]);
    ligne(verte.code === 0 && regles(verte) === '' && fs.existsSync(path.join(sortie, 'planche.html')) && fs.existsSync(path.join(sortie, 'planche.png'))
      && verte.json?.planche?.png && (verte.json.findings || []).some(f => /planche côte à côte/.test(f.msg)),
      `sens vert · même structure, autre balisage : PASS sans écart, et la planche côte à côte est ÉCRITE (planche.html et planche.png) et nommée au rapport (obtenu ${verte.json?.verdict}, ${regles(verte) || 'aucun écart'})`);
    const rouge = jouerNode('oracle-fidelite-maquette.mjs', [infidele, '--maquette', maquette, '--sortie', path.join(dossierEssai, 'planche-rouge')]);
    const msgs = (rouge.json?.findings || []).map(f => f.msg).join(' | ');
    ligne(rouge.code === 1 && /région absente : « panneau latéral »/.test(msgs) && /composant absent : « tableau »/.test(msgs) && /squelette différent : la maquette pose 2/.test(msgs)
      && fs.existsSync(path.join(dossierEssai, 'planche-rouge', 'planche.png')),
      `sens rouge · le panneau, la table et la colonne perdus sont NOMMÉS, et la planche est écrite aussi quand le verdict est FAIL (obtenu ${rouge.json?.verdict})`);
    // FM3 : un composant présent en nombre très inférieur n'est qu'un avertissement.
    const moins = path.join(dossierEssai, 'page-moins-de-boutons.html');
    fs.writeFileSync(moins, fs.readFileSync(fidele, 'utf8').replace('<div><button type="button">Exporter la liste</button> <button type="button">Imprimer</button></div>', ''), 'utf8');
    const fm3 = jouerNode('oracle-fidelite-maquette.mjs', [moins, '--maquette', maquette, '--sortie', path.join(dossierEssai, 'p3')]);
    ligne(fm3.code === 0 && regles(fm3) === 'avertissement:FM3' && /« bouton » — la maquette en montre 3, la page 1/.test(fm3.json.findings[0].msg),
      `avertissement · 1 bouton sur 3 : FM3 le nomme sans faire échouer la page (obtenu ${fm3.json?.verdict}, ${regles(fm3)})`);
    // L'écran d'une maquette à plusieurs écrans se choisit par son ancre : l'écran Réglages n'a ni table ni tuiles.
    const ancre = jouerNode('oracle-fidelite-maquette.mjs', [infidele, '--maquette', `${maquette}#reglages`, '--sortie', path.join(dossierEssai, 'pa')]);
    const msgsAncre = (ancre.json?.findings || []).map(f => f.msg).join(' | ');
    ligne(ancre.code === 1 && !/« tableau »/.test(msgsAncre) && !/« série de cartes »/.test(msgsAncre) && /« panneau latéral »/.test(msgsAncre),
      `écran · maquette.html#reglages compare l'écran Réglages : la table et les tuiles de l'écran caché ne comptent pas, le panneau visible oui (obtenu ${regles(ancre)})`);
    // L'admission : déclarée, motivée, jamais effacée.
    const admis = jouerNode('oracle-fidelite-maquette.mjs', [infidele, '--maquette', maquette, '--sortie', path.join(dossierEssai, 'pb'), '--admettre', 'panneau latéral=écran étroit voulu par le porteur']);
    ligne(admis.code === 1 && (admis.json?.findings || []).some(f => f.sev === 'info' && f.regle === 'FM1' && /ADMIS \(--admettre\) : écran étroit voulu par le porteur/.test(f.msg))
      && !(admis.json?.findings || []).some(f => f.sev === 'bloquant' && /panneau latéral/.test(f.msg)),
      `admission · --admettre « panneau latéral=… » lève CE seul écart, écrit en information avec son motif ; les autres restent bloquants (obtenu ${admis.json?.verdict})`);
    const sansObjet = jouerNode('oracle-fidelite-maquette.mjs', [fidele, '--maquette', maquette, '--sortie', path.join(dossierEssai, 'pc'), '--admettre', 'onglets=un motif assez long pour passer']);
    ligne(sansObjet.code === 0 && regles(sansObjet) === 'avertissement:FM6', `admission sans objet · une admission qui ne correspond à aucun écart est signalée en avertissement (obtenu ${regles(sansObjet)})`);
    // Plusieurs paires en un appel.
    const paires = jouerNode('oracle-fidelite-maquette.mjs', ['--paire', `${maquette}::${fidele}`, '--paire', `${maquette}::${infidele}`, '--sortie', path.join(dossierEssai, 'pd')]);
    ligne(paires.code === 1 && (paires.json?.findings || []).every(f => f.sev !== 'bloquant' || f.msg.includes('page-infidele.html')),
      `paires · deux paires jugées en un appel : seuls les écarts de la page infidèle sont bloquants (obtenu ${paires.json?.verdict})`);
    // La porte d'appel : un contrôle qui n'a rien comparé ne se lit pas « vert ».
    const porte = (argv, motif, txt) => {
      const r = jouerNode('oracle-fidelite-maquette.mjs', argv);
      ligne(r.code === 2 && r.json?.verdict === 'SKIP' && (r.json.findings || []).some(f => f.regle === 'FM0' && motif.test(f.msg)), `porte · ${txt} : SKIP exit 2, FM0 le dit (obtenu ${r.json?.verdict}, exit ${r.code})`);
    };
    porte([fidele], /rien à comparer/, 'aucune maquette');
    porte([fidele, '--maquette', path.join(dossierEssai, 'absente.html')], /fichier introuvable/, 'une maquette introuvable');
    porte([fidele, '--maquette', 'http://exemple.invalid/maquette.html'], /hôte non local/, 'une maquette servie par un hôte tiers (aucun accès réseau)');
    porte(['--paire', `${maquette}:${fidele}`], /paire illisible/, 'une paire sans séparateur ::');

    // Le branchement à run-oracles-design : --fidele-a, --admettre-ecart, et le SANS OBJET dit quand aucune maquette n'est donnée.
    const verdictDe = (r, nom) => (r.json?.oracles || []).find(o => o.oracle === nom)?.verdict;
    const aVerte = jouerNode('run-oracles-design.mjs', [fidele, '--fidele-a', maquette]);
    const aRouge = jouerNode('run-oracles-design.mjs', [infidele, '--fidele-a', maquette]);
    ligne(aVerte.code === 0 && verdictDe(aVerte, 'oracle-fidelite-maquette') === 'PASS' && aRouge.code === 1 && verdictDe(aRouge, 'oracle-fidelite-maquette') === 'FAIL'
      && (aRouge.json?.oracles || []).filter(o => o.verdict === 'FAIL').length === 1,
      `agrégat · --fidele-a entre dans le point d'entrée unique : page fidèle PASS exit 0, page infidèle FAIL exit 1 par le seul oracle-fidelite-maquette (obtenu ${aVerte.code} / ${aRouge.code})`);
    const aSans = jouerNode('run-oracles-design.mjs', [infidele]);
    ligne(aSans.code === 0 && verdictDe(aSans, 'oracle-fidelite-maquette') === undefined
      && (aSans.json?.non_juge || []).some(n => /oracle-fidelite-maquette : SANS OBJET — aucune maquette fournie/.test(n) && /ce n'est pas un PASS/.test(n)),
      `agrégat · sans --fidele-a, la page infidèle passe l'agrégat (ce qui a coûté le 26/11) et la comparaison est dite SANS OBJET à voix haute (obtenu exit ${aSans.code})`);
    const aSeul = jouerNode('run-oracles-design.mjs', [infidele, '--oracle', 'fidelite-maquette', '--fidele-a', maquette, '--admettre-ecart', 'tableau=liste voulue par le porteur du produit', '--contrat-runner']);
    ligne(aSeul.code === 1 && aSeul.json?.oracle === 'oracle-fidelite-maquette' && (aSeul.json?.findings || []).some(f => f.sev === 'info' && /« tableau ».*ADMIS/.test(f.msg)),
      `agrégat · --oracle fidelite-maquette joue ce seul juge, et --admettre-ecart traverse le point d'entrée (obtenu ${aSeul.json?.oracle} ${aSeul.json?.verdict}, exit ${aSeul.code})`);
  } finally {
    fs.rmSync(dossierEssai, { recursive: true, force: true, maxRetries: 5 });
  }
}

const joues = CAS.filter(c => !(c.python && !PYTHON) && !(c.rendu && !OUTILLAGE_RENDU.ok) && !(c.document && !OUTILLAGE_DOCUMENT.ok) && !(c.video && !OUTILLAGE_VIDEO.ok));
console.log(echecs === 0
  ? `\nTout vert — ${joues.length} oracles, ${joues.reduce((n, c) => n + c.regles.length, 0)} règles verrouillées.`
    + (sautes.length ? ` ${sautes.length} saut(s) motivé(s) : ${sautes.join(', ')}.` : '')
  : `\n${echecs} vérification(s) en échec.`);
process.exit(echecs === 0 ? 0 : 1);
