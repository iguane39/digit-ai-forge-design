# Forge Design

Forge spécialisée dans le design d'applications web, de sites web et d'applications
mobiles. Un corpus, cinq verbes, cinq oracles exécutés.

Elle s'arrête au design : ni spécification fonctionnelle, ni backlog, ni planning,
ni passation développeur. Conception complète : [conception-forge-design.md](conception-forge-design.md).

## Utilisation

Cette forge ne se lance pas seule : la Factory la mobilise quand votre demande en a besoin.
Ouvrez une session Claude Code dans le dossier de votre projet et collez cette phrase, la même
pour tous les cas d'usage :

```
Utilise https://github.com/iguane39/digit-ai-factory pour ce projet
```

La Factory installe ce qui manque, cette forge comprise, puis vous demande ce que vous voulez
obtenir. Détail : [README de la Factory](https://github.com/iguane39/digit-ai-factory#utiliser-la-factory--une-seule-phrase).

## Catalogue de services

> Section proposée par la campagne « catalogues » du pilot (2026-08-13) — générée depuis
> la source unique `catalogues/catalogue.jsonl` du pilot (v1.6.0, challengée état de
> l'art le 12/08/2026). **prouvé** = preuve exécutée ; *déclaré* = méthode documentée seulement.

| Service | Intention (« je veux… ») | Point d'entrée | Statut |
|---|---|---|---|
| **Système de marque** | doter mon produit d'une identité et de tokens exploitables | `skills\systeme-de-marque (méthode, mode degrade)` | prouvé (experimental) |
| **Studio de direction** | explorer et trancher une direction artistique | `skills\studio-de-direction (méthode, mode degrade)` | prouvé (experimental) |
| **Améliorer le design (maquette)** | obtenir une maquette HTML autonome de mon interface | `skills\ameliore-le-design (méthode, mode degrade)` | prouvé (experimental) |
| **Critiquer le design (amont et aval)** | faire critiquer une maquette ou juger le produit rendu contre sa promesse design | `skills\critique-le-design (méthode) ; mode aval : revue graphique d'implémentation (ETAPES-RUN §5 bis)` | déclaré (experimental) |
| **Valider le design (oracles)** | vérifier mécaniquement charte, tokens, mobile, images et corpus | `node oracles\run-oracles-design.mjs <html> [--mobile] [--tokens t.css] [--json-only]` | prouvé (production) |
| **Générer les visuels** | produire les images et visuels réels de mes maquettes | `producteur d'images (Gemini) — spécifié chez design, exercé via le pilot` | prouvé (experimental) |
| **Tokens DTCG (source → dérivé)** | faire des tokens une source W3C interopérable, jamais éditée en CSS | `node scripts\generer-tokens-css.mjs · node oracles\oracle-dtcg.mjs <tokens.json> <css>` | prouvé (experimental) |
| **Baseline de régression visuelle** | détecter toute régression visuelle contre une référence approuvée versionnée | `node oracles\oracle-baseline.mjs <page.html|url> --slug <nom> --racine <produit> [--approuver [--motif "…"]]` | prouvé (experimental) |
| **Rendu comparatif d'un correctif** | voir en une commande ce qu'un correctif ad hoc a changé au rendu, avant/après, et refuser mécaniquement ce qu'il a cassé | `node oracles\rendu-comparatif.mjs --avant <fichier\|url> --apres <fichier\|url> [--zone <sélecteur>]` | prouvé (experimental) |

Le catalogue consolidé des dix forges vit chez le pilot :
[digit-ai-factory/catalogues/CATALOGUES.md](https://github.com/iguane39/digit-ai-factory/blob/main/catalogues/CATALOGUES.md).

## Structure

```
corpus/            matière indexée, recherche BM25 hors ligne ; grille-viewports.json, faits-commerciaux.json
                   porte la largeur de conception et les grilles de rendu (TF-1066)
corpus/composants/ composants de page à poser au socle : saisie-erreurs.js et .css, l'erreur d'une saisie sous son champ (TF-2172)
oracles/           les juges exécutés + leurs fixtures + le self-test
baseline/          captures approuvées de régression visuelle, versionnées (TF-0102)
skills/            les cinq verbes, et deux skills repris d'ailleurs : impeccable et regarde-une-video (TF-3260)
dist/              les skills empaquetés, installables
demo/              run de validation : template, build, maquette, restitution
.env               clé Gemini pour la génération d'images au build
```

`dist/` peut être **en retard** sur `skills/` + `oracles/` : l'empaquetage n'est
pas automatisé (pas de hook de build), donc un correctif appliqué dans `skills/`
ou `oracles/` sans reconstruction manuelle du `.skill` correspondant ne se
propage pas à l'installé. Dette connue, non résolue par ce README.

## Sorties, quand la forge est invoquée par un orchestrateur

Les livrables (`tokens.css`, maquette HTML, `revue.md`, `MARQUE.md`, `DIRECTION.md`…)
vont dans le dossier de travail de l'appelant, **jamais** dans ce dépôt. Ce dépôt
ne contient que la forge elle-même (skills, oracles, corpus) — pas ses productions.

## Les cinq verbes

Voici les cinq points d'entrée de la forge, ce qu'il faut leur donner et ce qu'ils
rendent. Le tableau se lit ligne à ligne : la colonne « Entrée » dit la matière
minimale à fournir, la colonne « Sortie » le fichier produit — rien d'autre n'est
promis, et ce qui n'y figure pas n'est pas du ressort de la forge.

| Skill | Entrée | Sortie |
|---|---|---|
| [systeme-de-marque](skills/systeme-de-marque/) | logo, site, charte PDF, 3 mots de ton | `tokens.css` + `MARQUE.md` |
| [studio-de-direction](skills/studio-de-direction/) | brief + marque | `DIRECTION.md` : 1 retenue, 2 écartées avec leur raison |
| [ameliore-le-design](skills/ameliore-le-design/) | idée, design, spécification, produit existant | maquette navigable, un fichier HTML |
| [critique-le-design](skills/critique-le-design/) | page, maquette, capture, URL | `revue.md` : verdict + top 5 corrections |
| [clip-de-presentation](skills/clip-de-presentation/) | sujet, sources, dossier de marque du produit | `clip.html` + `STORYBOARD.md` + planches + MP4, chez le produit |

Ils sont **indépendants**. On peut critiquer sans marque, maquetter sans studio.
Aucune séquence n'est imposée : c'est ce qui distingue une forge d'un pipeline.

## Les oracles

```bash
node oracles/self-test.mjs                                   # non-régression, toutes fixtures vertes/rouges

node oracles/run-oracles-design.mjs <page.html> \
  [--mobile] [--tokens tokens.css] [--json-only] [--racine <chemin>] \
  [--instance <url|page alimentée>… [--etat-connexion etat.json] [--accepter-certificat-local] [--statut-attendu <code>]] \
  [--maquette | --type-page application|editoriale] \
  [--origine <url de la boucle locale>]                                  # capture d'une instance servie : ressources intégrées (TF-2309) ; point d'entrée unique ;
# --instance : exploitabilité X0–X6 et X8–X9 (TF-1687, onglets TF-1916, visite guidée et lexique TF-2158) ; une instance de la boucle locale joue aussi
# la bascule sombre sur la page SERVIE, et le fichier est alors jugé en capture : sans aucun script, il ne voit plus B-T2 et B-T3 accusées (TF-3075). Sans instance : SANS OBJET dit pour une page
# éditoriale, mais FAIL (X7) pour une page d'APPLICATION (TF-2121) ; --maquette l'exempte à voix haute

node oracles/run-oracles-design.mjs --corpus <dossier-corpus>          # mode corpus (oracle-corpus seul)

node oracles/run-oracles-design.mjs --dtcg <source.tokens.json> <tokens.css>  # sync DTCG → CSS

node oracles/run-oracles-design.mjs --barre-externe <BARRE-EXTERNE.md> [--minimum N]   # B1–B4 : le relevé de barre externe de l'étape 0 de systeme-de-marque (TF-2466)
node oracles/run-oracles-design.mjs --liste-demande <REVUE.md>                          # D1–D5 : la liste de contrôle de la demande de la revue de critique-le-design (TF-2466)

node oracles/oracle-saisie.mjs <page.html>                    # SA1–SA7, SA8 (avertissement) : typé, proposé, borné, atteignable, compilable
node oracles/oracle-panneau-tache.mjs <page.html>             # PA1–PA7 : choix exclusif, branches, coexistence, motif d'un écran de création
node oracles/oracle-surcouche.mjs <page.html> [--tokens t.css] # SC1–SC4, SC5 (avertissement) : dialog, popover, ::backdrop, color-scheme ; SC4 seule dès qu'un thème sombre existe, avec ou sans sur-couche (TF-2384)
node oracles/oracle-declencheurs.mjs <page.html>              # DE1–DE3, DE4 (avertissement) : action = bouton, navigation = lien, fantome jamais seul
node oracles/oracle-exploitabilite.mjs <page.html|url>… \
  [--etat-connexion etat.json] [--theme dark] [--largeur N] \
  [--accepter-certificat-local]                               # X0–X6 : écran rendu au volume réel (TF-1654), onglets sous le premier écran (TF-1916) ; X8 visite guidée câblée, X9 lexique et infobulles (TF-2158) ;
# URL servie derrière une connexion : état Playwright (storageState) du produit (TF-1674) ;
# instance locale en https à certificat auto-signé : --accepter-certificat-local, hôtes de boucle locale seulement (TF-2122)

node oracles/oracle-fluidite.mjs <page.html|url> [--largeur N] [--hauteur N] [--temoin-naif]  # F1–F3 : durée d'image de bout en bout d'un canevas WebGL animé (D-108 (b)) ;
# chaque image attend la fin du travail graphique (readPixels) ; mesure impossible ⇒ SKIP motivé, jamais PASS

node oracles/oracle-baseline.mjs <page.html|url> --slug <nom> --racine <produit> [--approuver [--motif "<écart voulu>"]]  # régression visuelle
node oracles/self-test-baseline.mjs                           # verrou dédié (SKIP motivé si outillage absent)

node oracles/oracle-logo-petit.mjs <logo.svg>… [--fond '#FFFFFF']… [--sortie <dossier>]   # LP1–LP5 : le logo tient-il à 16 et 32 px ? (TF-2074)
node oracles/oracle-erreurs-formulaire.mjs <page.html|url>… [--etat-connexion etat.json] [--proximite px] [--accepter-certificat-local]   # EF0–EF5 : une saisie refusée se dit sous son champ (TF-2172)

node oracles/oracle-document-imprime.mjs <fichier.pptx|.pdf|.html> [--seuil-mm 10] [--pages-libres 1,4]   # DP1–DP6 : les supports sans CSS, deck PPTX et PDF imprimé (TF-2386) ; DP6 : une pastille de liste centrée sur la première ligne de son texte (TF-2803) ; une page HTML est imprimée en PDF par Chromium d'abord ;
# DP4 équilibre des colonnes et DP5 vide sous le contenu se lisent sur le PDF imprimé (TF-2385) ; DP4 ne juge que des colonnes de page, le texte d'un tableau n'en est pas une, qu'il soit reconnu à ses traits ou, sans trait, à 3 lignes de cellules alignées (TF-2892) ; DP4 et DP5 ne se jouent pas sur un PDF issu d'une présentation (créateur ou producteur « PowerPoint » ou « Impress » dans les métadonnées) : une diapositive n'est pas une page, la sortie les dit non jouées (TF-2979, TF-2982) ; une bordure en tirets n'est pas un aplat (TF-2978) ; Python avec pymupdf et python-pptx requis, sinon SKIP motivé

node oracles/oracle-clip.mjs <dossier du clip> [--mp4 <clip.mp4>] [--ffprobe <chemin>]   # CL1–CL7 : un clip du skill clip-de-presentation (TF-2405) — MP4 par ffprobe, planches,
# budgets des textes, étiquettes de 24 px, chiffres de décor étiquetés « exemple », marque en paramètre, rendu déterministe ; sans ffprobe, CL1 rend SKIP et jamais PASS

node scripts/generer-images.mjs <page.html> [--env <fichier>] [--modele <m>] [--referentiel <fichier>]   # producteur d'images (API payante, sur GO)
node scripts/generer-images.mjs --lister-modeles [--modele <m>]    # la liste des modèles retenue, sans clé ni appel (TF-2111)

node scripts/fabriquer-etat-connexion.mjs --url <page de connexion> --sortie <etat.json> --identifiant-env <VARIABLE> --secret-env <VARIABLE>   # fabrique l'état de connexion de --etat-connexion (TF-2781)
# les valeurs viennent de variables d'ENVIRONNEMENT nommées, jamais d'un .env ni d'un argument ; l'état est refusé sous un dépôt git ; exit 1 si la connexion n'est pas établie, 2 si un prérequis manque
# le bouton d'envoi : celui du formulaire qui porte le champ du secret (type=submit, puis un bouton sans type qui n'est pas une bascule « Afficher le mot de passe »), à défaut Entrée dans le champ du secret ; --bouton le nomme (TF-2917)
# ok seulement si l'adresse finale n'est plus la page de connexion (les cookies de pré-session ne sont pas une session) : sinon exit 1, l'adresse finale et le bouton cliqué dits, aucun état écrit ; --attendre-url remplace ce contrôle pour une application à page unique

node oracles/run-oracles-design.mjs --site <url d'une page servie de la boucle locale> [--composition <feuille.css|page|url>…] \
  [--classes-libres a,b,p-*] [--pages-max N] [--sans-instance] [options d'une page]                        # TOUTES les pages que la navigation sert, jugées une par une (TF-2901)
node oracles/oracle-composition.mjs <page.html|url> --composition <feuille.css|page|url>… [--classes-libres a,b,p-*]   # CO1–CO3 : les composants de la page sont-ils dessinés par la feuille de la composition ? (TF-2901)
node oracles/planche-mosaique.mjs --sortie <dossier> (--manifeste planche.json | --rangee "<nom>" <maquette>… …)   # la planche mosaïque d'une comparaison de maquettes ou de directions (TF-2909)
node oracles/oracle-charte-application.mjs <maquette.html> --charte <feuille.css|page|url>… \
  [--dispense "<motif>"] [--dispenser "<jeton|valeur|famille>=<motif>"]…                                 # CH1–CH3 : la maquette suit-elle la charte de l'application servie ? (TF-2910)
node oracles/oracle-fidelite-maquette.mjs <page.html|url> --maquette <maquette.html[#ecran]|url> \
  [--paire <maquette>::<page>]… [--largeurs 1440] [--sortie <dossier>] [--admettre "<genre>=<motif>"]…   # FM1–FM6 : la page portée a-t-elle les régions, composants et colonnes de sa maquette ? planche côte à côte (TF-2890)
node oracles/oracle-contraste-series.mjs <page.html|url>… [--etat-connexion etat.json] [--accepter-certificat-local]   # CS1–CS2 : la couleur d'une série d'un graphique contre son fond, 3:1 (WCAG 1.4.11), thèmes clair et sombre ;
# séries déclarées (data-serie, jetons --series-*) ou tracées dans un <svg> de graphique reconnu ; dans la critique : --rendu ou --instance (TF-2956)
node oracles/oracle-effets-controles.mjs <page.html|url>… [--etat-connexion etat.json] [--accepter-certificat-local] [--statut-attendu <code>]   # EC1–EC2 : pour chaque ligne de table ou carte, l'effet de chaque contrôle (formulaire : méthode, adresse, champs cachés, valeur choisie d'un sélecteur ; lien : adresse ; bouton à script : attribut déclaratif) ; deux contrôles d'une même ligne qui mènent au même effet sur le même objet sont signalés (TF-3017) ;
# dans la critique, sur un écran servi : node oracles/run-oracles-design.mjs <page> --instance <url> [--etat-connexion etat.json] ; sur une page rendue : --rendu ; seul : --oracle effets-controles
node oracles/oracle-navigation-servie.mjs <page.html|url>… [--maquette <maquette.html[#ecran]|url>] [--admettre-entree "<libellé>=<motif>"]… [--etat-connexion etat.json] [--accepter-certificat-local] [--statut-attendu <code>]   # NS1–NS5 : la liste des entrées de chaque navigation de la page rendue (nav, [role="navigation"], aside de navigation) ; une entrée qui n'est pas un lien vers une page (texte, badge, <a> sans href, à href vide ou « # ») est signalée (NS1) ; avec une maquette, la liste des libellés servis est comparée à celle de la maquette (NS3 entrée servie absente, NS4 entrée de la maquette absente) (TF-3043) ;
# dans la critique : node oracles/run-oracles-design.mjs <page> --fidele-a <maquette.html[#ecran]> (la comparaison à la maquette), ou --instance <url> (l'écran servi), ou --rendu ; seul : --oracle navigation-servie
node oracles/oracle-entete-balayage.mjs <page.html|url>… [--pas 8..16] [--etat-connexion etat.json] [--accepter-certificat-local] [--statut-attendu <code>]   # EB1–EB3 : les en-têtes et barres de navigation mesurés à TOUTES les largeurs de 1024 à 1600 px (pas de 16 px par défaut, 8 au plus fin), fenêtre redimensionnée dans un seul navigateur : EB1 débordement horizontal (bloquant), EB2 en-tête qui s'empile (hauteur au double : avertissement, au triple : bloquant, contre sa hauteur à 1920 px), EB3 logo comprimé (sous 75 % : avertissement, sous 50 % : bloquant, contre sa largeur à 1920 px) (TF-3152) ;
# dans la critique : node oracles/run-oracles-design.mjs <page> --rendu (ou --instance <url>) [--pas-balayage 8..16] ; seul : --oracle entete-balayage
node oracles/decouvrir-oracles.mjs [--racine <chemin>]         # TOUS les oracles de la forge, lus sur le disque (TF-1319)
node oracles/self-test-decouverte.mjs                         # verrou dédié de la découverte, deux sens
node oracles/self-test-regles-jouees.mjs                      # verrou dédié des plages citées à la sortie des oracles (« M1–M11 sans écart ») : dérivées de REGLES_JOUEES, jamais en dur (TF-2287), deux sens
node oracles/self-test-exploitabilite.mjs                     # verrou dédié d'oracle-exploitabilite : X2 volume minimal (TF-2199), X9 lexique (TF-2219), plage du message « sans écart » dérivée de la liste jouée (TF-2250), deux sens

node oracles/rendu-comparatif.mjs --avant <fichier|url> --apres <fichier|url> \
  [--zone <sélecteur>] [--largeurs <grille du corpus>] [--sortie <dossier>] \
  [--etats-ouverts] [--json-only]                             # avant/après d'un correctif ad hoc
# états d'échec (TF-0493) : render_page.py <page> --matrice-etats — cinq états mesurés ET
# capturés (dont filtre sans résultat et recherche sans correspondance). Un état vide muet est
# bloquant ; un état sans déclencheur est déclaré NON JOUÉ.
```

### `rendu-comparatif.mjs` — le geste « avant / après » d'un correctif

Un correctif posé hors run se vérifiait à l'œil, page fermée, sur un seul écran.
Cette commande capture les **deux** versions sur N largeurs × 2 thèmes en
réutilisant `render_page.py` (jamais une capture maison : outillage absent ⇒
`SKIP` motivé, exit 2), pose les captures côte à côte dans une page de
comparaison, et signale les constats **nouveaux** — présents après, absents
avant. Ce que le correctif **répare** est compté et affiché, jamais porté au débit.

| Constat | Sévérité | Ce qu'il dit |
|---|---|---|
| `V1` `V4` `V2` `L2` | bloquant | débordement, chevauchement, contraste ou largeur de texte que la version « après » introduit |
| `RC-1` | bloquant (avertissement si `--zone`) | le rendu s'allonge à largeur constante : trace mécanique d'un retour à la ligne nouveau |
| `RC-2` | info | part de pixels qui bougent à hauteur identique — de combien le correctif a débordé de sa zone |
| `RC-3` | bloquant | capture MANQUANTE à une largeur de la grille, côté « avant » ou « après » (D-108 (b)) : la largeur est nommée avec le motif de `render_page.py`, elle n'est pas comparée — jamais un PASS ni un silence |
| `V3` `V7` | avertissement | alignement et espacement nouveaux |

`--zone <sélecteur>` filtre sur l'étiquette produite par `render_page.py` (tag,
`#id` ou **première** classe) : une zone désignée par une classe secondaire n'est
pas reconnue, et c'est dit au `non_juge`. Verdict machine : `0` aucun constat dur
nouveau · `1` régression de rendu · `2` indéterminé.

### Toutes les pages d'un site servi — `--site` et `oracle-composition` (TF-2901)

Le 26/11/2026, une nouvelle composition a été jugée sur 6 écrans refaits (12 pages, tout PASS) ; 9 autres écrans servis sous
la même adresse gardaient l'ancienne composition (titres en capitales, plaques, cadres de 2 px, boutons en pilule), et le
porteur l'a vu à l'œil : aucun oracle ne les avait rendus, faute d'être nommés. La liste des écrans ne se tient plus à la
main, elle se **relève** :

```
node oracles/run-oracles-design.mjs --site http://127.0.0.1:5173/ --composition http://127.0.0.1:5173/actifs/composition.css
```

À partir de la page servie, le mode suit les liens de **même origine** que portent les éléments de navigation (`<nav>`,
`<header>`, rôle ARIA `navigation`, `menu`, `menubar`), de page en page, jusqu'à épuisement ou jusqu'à `--pages-max` (40).
Chaque page lue est jugée par l'agrégat complet, comme une page servie (`--instance`, sauf `--sans-instance`), avec les
options passées (`--rendu`, `--mobile`, `--tokens`, `--type-page`, `--maquette`, `--composition`…). Le rapport rend le verdict
**page par page** (`site.pages[]` : adresse, verdict, juges en échec, écarts durs avec leur règle) ; l'exit est 1 si une
page échoue, 2 si un écran relevé n'a pas pu être jugé, 0 sinon. Un écran relevé et illisible (404, pas une page HTML),
un écran au-delà du plafond, un lien d'une autre origine, une page sans aucun lien de navigation sont **dits** au
`non_juge`, jamais tus. Le site doit être servi par la boucle locale (`localhost`, `127.0.0.1`, `::1`) : aucun accès réseau
vers un tiers.

`oracle-composition` (CO1–CO3) est la comparaison à la **feuille de la composition** : les classes que le balisage de la
page emploie, contre les classes que la feuille dessine (une ou plusieurs `--composition` : feuille, page servie dont les
feuilles liées sont lues, URL de la boucle locale). CO1 (bloquant) nomme chaque composant que la page dessine par sa propre
feuille et que la composition ne dessine pas — le composant d'une autre composition —, CO2 (avertissement) chaque classe
que nulle feuille ne dessine, CO3 refuse une « composition » sans aucune classe. `--classes-libres a,b,prefixe-*` déclare
ce qu'une page emploie hors composition, et la dispense est dite. Sans `--composition`, le mode est jouable mais ne compare
rien : le `non_juge` le dit, et une page restée dans l'ancienne composition ne se distingue alors que par ce que les autres
juges en voient. Ce que le contrôle ne fait pas : il compare des noms de classes, pas des styles ; une règle posée par balise
(`h1 { text-transform: uppercase }`) ou un menu rendu par script après le chargement lui échappe, et une ancienne composition dont les
règles sont restées dans la feuille de la composition passe.
### La planche mosaïque d'une comparaison — `planche-mosaique.mjs` (TF-2909)

Consigne du porteur du 27/11/2026, mot pour mot : « Très bien les mosaïques d'images, à conserver dans les principes de la Factory. »
Toute comparaison de maquettes ou de directions se livre avec sa planche : les captures à **1920 px** assemblées en **rangées**, une
par concepteur ou par direction, le **nom de chaque maquette** sous sa vignette.

```
node oracles/planche-mosaique.mjs --sortie <dossier hors dépôt> --titre "Écran Commandes" \
  --rangee "Claude" "Tableau de bord=claude/tdb.html" "Liste=claude/liste.html" \
  --rangee "Codex"  "Tableau de bord=codex/tdb.html"  "Liste=codex/liste.html"
node oracles/planche-mosaique.mjs --sortie <dossier> --manifeste planche.json   # { "titre": "…", "rangees": [ { "nom": "…", "maquettes": [ { "nom": "…", "source": "chemin|url" } ] } ] }
```

Il écrit `planche.png` (la planche à livrer), `planche.html` (la même, autoportante) et `captures/` (un PNG plein par maquette).
Playwright (Python, celui de `--rendu`) capture le premier écran à 1920×1080, ou la page entière jusqu'à `--hauteur-max` avec
`--pleine-page` ; le mouvement est réduit à sa fin. Une maquette introuvable ou non capturée n'est jamais omise : sa vignette
dit « CAPTURE MANQUANTE » avec le motif, le constat PM1 la nomme, exit 1. Sans navigateur ou sans `--sortie` : SKIP exit 2, jamais une
planche vide. Les livrables vont dans `--sortie`, jamais dans ce dépôt. La planche aide à choisir, elle ne juge rien.
### La charte de l'application existante — `oracle-charte-application` (TF-2910)

Consigne du porteur du 27/11/2026 : les maquettes doivent suivre la charte graphique de l'application existante, sinon il est
difficile de se projeter sur le résultat final une fois implémenté. 18 maquettes à charte libre ont dû être refaites. Pour un produit
**déjà servi**, la maquette part de l'interface servie (balisage, feuilles et polices réels : `skills/ameliore-le-design`), et ce
contrôle compare ses jetons à ceux de la feuille de l'application :

```
node oracles/oracle-charte-application.mjs maquette.html --charte http://127.0.0.1:5173/actifs/app.css
node oracles/run-oracles-design.mjs maquette.html --maquette --charte <feuille|page servie|url>   # dans l'agrégat
```

CH1 (bloquant) : un jeton de **couleur** de la maquette (propriété personnalisée) absent des couleurs de la charte — celles de ses
jetons et de ses règles, comparées à 1/255 près par canal, hex, rgb, hsl et oklch confondus ; le message nomme la couleur de la charte
la plus proche. CH2 (bloquant) : la **première famille** d'une pile de polices de la maquette n'est nommée par aucune pile ni aucun
`@font-face` de la charte (génériques et familles de repli exclus). CH3 : la **dispense** déclarée et motivée — `--dispense "<motif>"`
(`--dispense-charte` dans l'agrégat), `<meta name="forge-charte-dispense" content="<motif>">` dans la maquette, ou `--dispenser
"<jeton|valeur|famille>=<motif>"` pour un seul écart — lève CH1 et CH2, qui restent écrits en information avec le motif ; un motif de
moins de 12 caractères n'est pas une dispense. Une charte ou une maquette sans rien de comparable rend SKIP (CH0), jamais PASS. Sans
`--charte`, l'agrégat dit la comparaison SANS OBJET à voix haute. Ce que le contrôle ne fait pas : il compare des valeurs, pas des
rôles ni des mises en page, et la charte est celle des feuilles lues, pas de leur source.

### La page fidèle à sa maquette — `oracle-fidelite-maquette` (TF-2890)

Le 26/11/2026, une page déclarée portée de sa maquette a passé `render_page`, la critique d'implémentation et la relecture
d'intention sans en avoir ni la structure ni les composants ; le porteur l'a vu sur deux captures côte à côte. Ces juges lisent
la page contre des règles générales, aucun contre la maquette. Ce contrôle rend la maquette et la page à la **même largeur**
(1440 px par défaut), en relève l'inventaire de ce qui est **visible**, et pose les deux captures côte à côte :

```
node oracles/oracle-fidelite-maquette.mjs page.html --maquette maquette.html#tableau [--largeurs 1440,390] [--sortie <dossier>]
node oracles/oracle-fidelite-maquette.mjs --paire maquette.html#tableau::http://127.0.0.1:5173/ --paire maquette.html#reglages::http://127.0.0.1:5173/reglages
node oracles/run-oracles-design.mjs page.html --fidele-a maquette.html#tableau [--admettre-ecart "<genre>=<motif>"]   # dans l'agrégat
```

L'inventaire compte des genres, pas des sélecteurs : la page n'a pas à reprendre le balisage de la maquette. Régions (en-tête,
navigation, contenu principal, panneau latéral, pied de page, recherche), composants (tableau, formulaire, champ de saisie, case
ou bascule, bouton, graphique, image, onglets, liste, série de cartes, dialogue, fil d'Ariane, pagination), squelette (le plus
grand nombre de blocs posés côte à côte dans le premier écran et demi) et intitulés h1 à h3. FM1 (bloquant) : une région de la
maquette absente de la page. FM2 (bloquant) : un composant absent. FM3 (avertissement) : un composant en nombre très inférieur.
FM4 (bloquant) : un squelette de colonnes différent. FM5 (avertissement) : des intitulés de la maquette introuvables. FM6 :
l'admission déclarée, `--admettre "<genre>=<motif>"`, qui lève l'écart de ce genre et le laisse écrit en information ; un motif
de moins de 12 caractères n'en est pas une. L'écran d'une maquette à plusieurs écrans se choisit par son ancre. La planche
(`planche.html`, `planche.png`, avec l'inventaire comparé) est écrite sous `--sortie`, ou dans un dossier temporaire nommé au
rapport, même quand le verdict est PASS. Maquette ou page absente, servie par un hôte tiers, ou navigateur indisponible : SKIP
(FM0), jamais PASS. Sans `--fidele-a`, l'agrégat dit la comparaison SANS OBJET à voix haute. Ce que le contrôle ne fait pas : il
compte, il ne compare pas le dessin (composition et charte ont leurs juges) ; seul l'état initial en thème clair est rendu ; un
ajout de la page absent de la maquette n'est pas jugé.

Options de `run-oracles-design.mjs` :

| Option | Effet |
|---|---|
| `--mobile` | force `oracle-mobile` même sans marqueur de châssis détecté dans le HTML |
| `--tokens <fichier.css>` | fait lire les tokens depuis un `.css` externe en plus de ceux du HTML, passé à `oracle-tokens`, `oracle-declencheurs`, `oracle-surcouche`, `oracle-perceptibilite` et `oracle-bascule` (B-T4 lit la palette sombre du fichier, TF-2811) |
| `--comparer-a <verdict.json>` | joint `comparaison` au verdict (TF-2818) : le verdict précédent, écrit en fichier par `--json-only`, est comparé à celui-ci ; la sortie dit si les oracles ont changé entre les deux (sha des commits, commits d'oracles qui les séparent) et quels juges ont changé de verdict (PASS → SANS OBJET compris). Chaque verdict porte `version_oracles` (sha à 10 caractères du dépôt de la forge, `modifie` si `oracles/` diffère de ce commit ; sha null hors dépôt git, jamais inventé) |
| `--json-only` | sortie JSON compacte sur stdout, sans les lignes de statut sur stderr |
| `--racine <chemin>` | force la racine de forge, prioritaire sur `$FORGE_DESIGN_ROOT` et sur le `.env` |
| `--corpus <dossier>` | bascule en mode corpus : lance uniquement `oracle-corpus` sur le dossier donné |
| `--dtcg <source.tokens.json> <tokens.css>` | bascule en mode pipeline de tokens : lance uniquement `oracle-dtcg`, qui régénère le CSS depuis la source DTCG et le compare au fichier livré |
| `--barre-externe <BARRE-EXTERNE.md> [--minimum N]` | bascule en mode document : lance uniquement `oracle-barre-externe` (B1 daté, B2 au moins N références sourcées et exploitées, 5 par défaut, B3 écarts motivés, B4 arbitrage humain sur captures), l'oracle de l'étape 0 de `systeme-de-marque`. Verdict de cet oracle, exit 0/1 ; il juge la présence du relevé, jamais le beau (TF-2466) |
| `--liste-demande <REVUE.md>` | bascule en mode document : lance uniquement `oracle-liste-demande` (D1–D5), l'oracle de la liste de contrôle de la demande de `critique-le-design`. Une revue sans section « Liste de contrôle de la demande » rend SKIP exit 2 et le dit : un contrôle sans objet ne se lit pas « vert » (TF-2466) |
| `--instance <url\|page>` | enrôle `oracle-exploitabilite` (X0–X6, X8–X9) sur l'instance alimentée, et lit la même instance pour `oracle-faits-commerciaux`, `oracle-valeur-affichee`, `oracle-contraste-series` (la couleur des séries de l'écran servi, TF-2956), `oracle-effets-controles` (deux contrôles d'une même ligne ou carte qui mènent au même effet, TF-3017) et `oracle-navigation-servie` (les entrées de la navigation servie sont des liens vers des pages, TF-3043). Répétable. Sans elle, la page est jugée sans instance : **SANS OBJET** dit au `non_juge` si elle est éditoriale ou non classée, **FAIL** (X7) si elle est d'application (voir `--type-page`) |
| `--origine <url>` | la page jugée est une **capture d'une instance servie** dont les feuilles de style et les scripts sont restés externes (`/assets/app.css`) : avant toute passe, chaque ressource liée qui ne se retrouve pas à côté du fichier est lue à cette origine et intégrée à une copie temporaire (`<style data-origine>`, `<script data-origine>`), puis les oracles statiques et `--rendu` jugent cette copie (TF-2309). L'origine est **de la boucle locale seulement** (`localhost`, `127.0.0.1`, `::1`) : une autre est refusée (SKIP exit 2) et une ressource d'un hôte tiers n'est jamais lue, elle reste liée et est dite au `non_juge`. Sans `--origine`, une `--instance` qui est une URL de la boucle locale en donne l'origine (TF-2888) ; sans l'une ni l'autre, une feuille ou un script introuvable (hors hôte tiers) n'est plus jugé en cascade : UN constat `ressources-non-integrees` (« ressources non intégrées : <liste> », SKIP exit 2) nomme la cause et le remède, les juges qui lisent la ressource absente sont dits non joués au `non_juge` (`render_page.py` de même sous `--rendu`, `oracle-a11y` reste joué). Sous `--rendu`, les polices que déclarent les `@font-face` de la page et que l'origine sert sont lues et posées en `data:` dans la seule copie que le rendu mesure (un document `file://` ne recharge pas une police http et mesurait en police de repli, TF-3089) ; une police tierce, illisible, de plus de 3 Mo ou d'un fichier local reste liée et le `non_juge` dit que la copie la mesure en police de repli (`page_rendue_autonome.polices` du JSON). Images, `@import` et imports relatifs d'un module ne sont pas intégrés |
| `--etat-connexion <etat.json>` | état de connexion Playwright (`storageState`) d'une instance servie derrière une connexion (TF-1674) ; le fichier se fabrique par `node scripts/fabriquer-etat-connexion.mjs` (TF-2781). Il atteint **tous** les oracles de la version servie (TF-3070) : les juges du navigateur par l'état, `oracle-faits-commerciaux` et `oracle-valeur-affichee` par les **cookies** de l'état (le stockage local n'est pas relayé, et le non_juge le dit) ; `oracle-composition`, `oracle-charte-application` et `oracle-fidelite-maquette`, qui lisent leur source par adresse sans cet état, se déclarent **HORS SESSION** au non_juge |
| `--largeur-unique <px>` | rend la page à **une seule largeur** au lieu de la grille entière (TF-3064), pour un écran dont la structure n'a pas changé depuis son dernier rendu complet : la grille est la première cause de durée sous charge. Jamais un défaut : le verdict porte `grille_rendu.reduite` et `non_rendues`, et le non_juge nomme les largeurs non jugées (« ce n'est pas un PASS de la grille entière ») ; une valeur hors de 200 à 4000 px est refusée (SKIP, exit 2) |
| `--rejuger` · `FORGE_DESIGN_CACHE` (variable) | **contrôles d'écran incrémentaux (TF-3000)**. Une page dont l'**empreinte** n'a pas bougé depuis son dernier verdict **PASS** n'est pas rejugée : le rapport reprend ce PASS (`verdict_repris`, ligne `PASS — verdict repris du <date> (empreinte inchangée)`, et au mode `--site` la même phrase page par page dans `site.pages[]`). L'empreinte réunit le contenu de la page, les feuilles et scripts **locaux** qu'elle charge (et les `@import` locaux), la page servie de chaque `--instance` avec ses ressources de même origine, les fichiers que les options désignent (`--tokens`, `--composition`, `--charte`, `--etat-connexion`…), la déclaration `valeurs-derivees.json` voisine, les options de la commande et la **version des oracles** lue au contenu de `oracles/`, `corpus/`, `skills/` et `scripts/` (un arbre modifié non commité change l'empreinte), plus `render_page.py` et `oracle-a11y.py` sous `--rendu`. **Seul un PASS se reprend** : un FAIL ou un SKIP efface la reprise, et une page redevenue identique à un ancien PASS n'est pas reprise si son dernier verdict est un FAIL. Une empreinte qu'on ne peut pas établir (instance illisible, maquette servie par adresse) **écarte** le cache et la page est jugée en entier, la raison au non_juge. `--rejuger` force le rejugement complet (et écrit le verdict neuf) ; il se passe aux pages du mode `--site`. Le cache est un dossier du poste : `FORGE_DESIGN_CACHE=<dossier>`, ou `off` pour le couper, sinon `forge-design-verdicts` sous le dossier temporaire ; jamais le dépôt du produit. **Ce que l'empreinte ne couvre pas** : les données qu'une instance sert par API, l'interpréteur Python et le navigateur du rendu ; après un changement de données ou d'outillage, `--rejuger`. Hors cache : `--oracle` (un juge seul) et `--contrat-runner`. Verrou : `oracles/self-test-verdict-repris.mjs` |
| `FORGE_DESIGN_LANCEURS` (variable), `FORGE_DESIGN_ATTENTE_FILE_S`, `FORGE_DESIGN_FILE_DIR`, `FORGE_DESIGN_REJEUX` | la tenue sous charge (TF-3064, TF-3068). Les enfants qui démarrent un navigateur (`render_page.py`, `oracle-a11y.py`, les juges de l'instance) passent par une **file** : 2 places par défaut, `FORGE_DESIGN_LANCEURS=0` la supprime ; l'attente se fait avant le démarrage, hors du délai de 240 s, et se dit au non_juge ; au bout de `FORGE_DESIGN_ATTENTE_FILE_S` (1800 s) le lanceur démarre sans place et le dit. Un **plantage** (sortie sans verdict, sans dépassement de délai) se rejoue `FORGE_DESIGN_REJEUX` fois (1) avant le SKIP, et un rendu qui plante sur la copie est rejoué sur la page servie ; le SKIP dit « plantage » ou « dépassement de délai », jamais l'un pour l'autre |
| `--accepter-certificat-local` | l'instance est servie en https avec un certificat auto-signé (TF-2122) : le certificat est accepté **pour les hôtes de boucle locale seulement** (`localhost`, `127.0.0.1`, `::1`) par les trois juges qui lisent l'instance. Un autre hôte avec cette option est refusé (SKIP, exit 2, rien n'est jugé), toute requête https de la page vers un hôte non local est bloquée et nommée au `non_juge`, aucun nom hors boucle locale n'est résolu. Sans l'option, un certificat non reconnu échoue comme avant, et le message nomme l'option |
| `--statut-attendu <code>` | l'instance est un **écran d'état voulu** (TF-2432) : « Page introuvable » servie en 404, par exemple. Servie avec CE code, elle est jugée comme un écran par les quatre juges qui lisent l'instance (exploitabilité, erreurs de formulaire, faits commerciaux, valeur affichée) ; servie avec un autre code, y compris 200, elle reste refusée (X0, EF0, SKIP exit 2). Sans l'option, toute réponse en 400 ou plus est refusée. Un code de trois chiffres (100 à 599), une seule valeur par appel ; sans `--instance`, l'option est dite sans effet au `non_juge`. Un écran 404 jugé répond aux mêmes règles qu'un écran d'application : X8 et X9 lui sont dues sauf s'il se déclare éditorial ou pose leur écart motivé |
| `--type-page application\|editoriale` | nature de la page (TF-2121), prioritaire sur la déclaration de la page. Sans lui : `<meta name="forge-type-page" content="application">` ou `data-type-page="application"` sur un élément, puis un marqueur de structure (`data-panneau-tache`, `data-branche`, `data-exigence`). Un tableau filtrable ou une recherche ne classent **pas** (les pages d'étude du pilot en portent). Une page qui porte un champ de saisie et un tableau sans être classée est dite « application probable » au `non_juge`, jamais échouée. Valeur inconnue : SKIP. La classe décide aussi si `oracle-textes-application` (T4-1…T4-4, C14 de `ameliore-le-design`) entre dans la passe : joué sur une page d'application, dit SANS OBJET sur toute autre, et sur une page d'application dont aucune chaîne n'est extractible (TF-2466) |
| `--maquette` | la page d'application est une maquette, sans instance par nature : l'absence d'instance est dite **SANS OBJET** au `non_juge` (« ce n'est pas un PASS de l'exploitabilité ») au lieu d'échouer en X7. À ne pas passer à une critique d'implémentation |
| `--site <url>` | mode **site** (TF-2901) : relève par la navigation les pages d'un site servi par la boucle locale et juge chacune par l'agrégat complet (voir « Toutes les pages d'un site servi ») ; `--pages-max N` (défaut 40) borne le relevé, `--sans-instance` juge les pages comme des fichiers au lieu de l'instance servie |
| `--composition <feuille\|page\|url>` | répétable : la feuille de la composition à laquelle `oracle-composition` compare les classes de la page (TF-2901) ; `--classes-libres a,b,p-*` déclare les classes propres à la page. Sans elle, `oracle-composition` est dit SANS OBJET |
| `--charte <feuille\|page\|url>` | répétable : la charte de l'application servie contre laquelle `oracle-charte-application` compare les couleurs et polices de la maquette (TF-2910) ; `--dispense-charte "<motif>"` et `--dispenser-charte "<clé>=<motif>"` déclarent la dispense. Sans elle, il est dit SANS OBJET |
| `--fidele-a <maquette.html[#ecran]\|url>` | la maquette dont la page se réclame : `oracle-fidelite-maquette` rend les deux à la même largeur et refuse une région, un composant ou un squelette de colonnes de la maquette absent de la page, planche côte à côte jointe (TF-2890) ; `--admettre-ecart "<genre>=<motif>"` (répétable) déclare un écart voulu, `--largeurs-fidelite 1440,390` change les largeurs. Hors du mode `--site`. Sans elle, il est dit SANS OBJET. La même maquette est lue par `oracle-navigation-servie` (TF-3043), qui compare la liste des libellés d'entrées de sa navigation à celle de la page : NS3, une entrée servie absente de la maquette (bloquant), NS4, une entrée de la maquette absente du servi (avertissement) |
| `--admettre-entree "<libellé>=<motif>"` | répétable : déclare qu'une entrée de la navigation servie est voulue là (un texte sans lien, un lien sans adresse, une entrée que la maquette n'a pas) ; lève NS1 et NS3 pour ce libellé (normalisé), l'écart reste écrit avec son motif. Un motif de moins de 12 caractères n'est pas une admission (bloquant), une admission qui ne correspond à aucune entrée est un avertissement (NS5). Vaut aussi en mode `--site` (TF-3043) |
| `--pas-balayage <8 à 16>` | **le pas, en px, du balayage des en-têtes (TF-3152)** : `oracle-entete-balayage` redimensionne la fenêtre de 1024 à 1600 px par ce pas (16 par défaut, soit 37 largeurs ; 8 donne 73 largeurs et un intervalle exact à 8 px près) et mesure chaque en-tête et barre de navigation reconnus. Un pas hors de 8 à 16 est refusé (SKIP motivé), jamais corrigé en silence ; l'oracle se joue sur la page rendue par `--rendu`, sur chaque `--instance`, ou seul (`--oracle entete-balayage`), sinon il est dit SANS OBJET |
| `--fluidite` | force `oracle-fluidite` (durée d'image de bout en bout) sur une page dont le canevas WebGL n'est pas lisible dans le fichier (moteur 3D embarqué ailleurs). Sans l'option, il part tout seul quand le document porte un canevas WebGL ET une boucle d'animation, et est dit `SANS OBJET` sinon ; mesure impossible ⇒ `SKIP` motivé (D-108 (b)) |
| `--rendu` | si l'outillage est détecté (interpréteur désigné par `$FORGE_DESIGN_PYTHON`, sinon `python` ou `python3` du PATH avec `playwright`, sinon `.venv` sous la racine de la forge (TF-2461), `render_page.py` du dépôt en cours quand il existe, sous `<racine jugée>/.claude/skills/digit-ai-page-html/scripts/` puis sous `$FORGE_ROOT/.claude/skills/digit-ai-page-html/scripts/`, sinon la copie installée `~/.claude/skills/...` (TF-3149), et `oracle-a11y.py` au chemin canonique `~/.claude/skills/...`), lance `render_page.py` sur le fichier fourni ET sur une copie générée avec `data-theme="dark"`, puis `oracle-a11y.py`, et agrège leurs verdicts dans `oracles`. Le `non_juge` nomme l'interpréteur qui a joué et d'où il vient, puis le `render_page.py` qui a joué (« du dépôt en cours » ou « de la copie installée », avec son chemin) : une branche qui change `render_page.py` est jugée par SA version avant propagation (TF-3149). Outillage manquant ⇒ `SKIP` motivé sur cette seule entrée, jamais une erreur. Une page qui porte des éléments repliés au sens de `render_page.py --etats-ouverts` (`<details>`, lignes de détail `data-detail`, déclencheur `.tf-btn` ou `.dd-btn`, champ de recherche) est rendue **aussi ouverte** (TF-2918), en thème clair et sombre, à côté de l'état fermé, qui reste rendu comme avant : deux passes de plus (`render_page(clair, états ouverts)`, `render_page(sombre, états ouverts)`), donc une durée de rendu qui double sur ces pages ; sans élément replié, rien ne change. Un `<dialog>` ou un `aria-expanded="false"` que cette option n'ouvre pas se dit au `non_juge`. Sans l'option, comportement inchangé. Avec `--rendu`, `oracle-contraste-series` (CS1–CS2) mesure aussi la couleur des séries de la page rendue (TF-2956), et `oracle-effets-controles` (EC1–EC2) relève l'effet des contrôles de chaque ligne ou carte de la page rendue (TF-3017) et `oracle-navigation-servie` (NS1–NS2) lit les entrées de chaque navigation de la page rendue (TF-3043). **Chaque enfant du lanceur est borné** (TF-2957) : sans verdict complet après 240 s (`FORGE_DESIGN_DELAI_S`), il rend `SKIP` motivé et ses navigateurs sont arrêtés ; un enfant dont le verdict est écrit en entier mais qui ne rend pas la main dans les 10 s (`FORGE_DESIGN_GRACE_S`) est arrêté avec ses navigateurs, son verdict est lu tel qu'écrit et l'arrêt est dit au `non_juge` |
| `--etats-visibilite [--visibilite-selecteur <css>]` | avec `--rendu` : une page dont des éléments (clips, blocs, cartes) ne s'affichent qu'à une date ou sous une condition de données se rend dans ses **deux états extrêmes** (TF-2678), aucun élément piloté visible puis tous visibles, chacun en thème clair et sombre : deux jeux de rendus, jamais le seul état forcé « tout visible ». Les éléments pilotés portent `data-visibilite-pilotee` (ou le sélecteur passé) et la page les masque par `hidden` ou un style en ligne ; une page sans marqueur n'est rendue qu'une fois et le dit. Sans l'option, une page qui porte le marqueur dit au `non_juge` que seul l'état servi a été rendu |

Racine résolue dans l'ordre `--racine` → `$FORGE_DESIGN_ROOT` (env) → `FORGE_DESIGN_ROOT`
du `.env` voisin (celui de la forge, dossier parent du script) → dossier parent du script.
Le `.env` du **dossier courant** n'est plus lu (TF-2431) : le verdict ne dépend pas du dossier
d'où l'on lance. Le choix de l'interpréteur de `--rendu` non plus (TF-2461) : `$FORGE_DESIGN_PYTHON`
(choix explicite : un interpréteur sans playwright est un manque, jamais un repli), puis le PATH, puis
`.venv` sous la racine de la forge, jamais l'environnement `uv` du dossier courant. Un produit dont
playwright vit dans un environnement `uv` pose la variable sur son interpréteur : sans elle, `--rendu`
rend `SKIP` (TF-2473). Depuis le dossier du produit, `uv run python -c "import sys; print(sys.executable)"`
donne le chemin, que `$env:FORGE_DESIGN_PYTHON = '<chemin>'` (PowerShell) ou `export FORGE_DESIGN_PYTHON=<chemin>`
(sh) pose avant de relancer ; le `SKIP` nomme la variable et cette commande. La forge n'écrit rien chez le produit :
la variable se pose dans la session ou dans le profil de celui qui lance la critique.
**Racine non résolue ⇒ exit 2 et verdict `SKIP`** : un contrôle qui ne trouve pas
ses oracles ne se tait jamais.

Contrat de sortie : **exit 0** = `PASS` (tous les oracles applicables verts) ·
**exit 1** = `FAIL` (au moins un oracle en échec) · **exit 2** = indéterminé —
`SKIP` (racine ou cible non résolue) ou un oracle non exécutable. Le JSON sur
stdout porte toujours `verdict`, le détail par oracle, et `non_juge` : ce que
l'orchestrateur ne couvre pas (rendu réel V1–V7 et `oracle-a11y.py` sans `--rendu`,
parcours C13 dans tous les cas
— voir [criteres-sortie.md](skills/ameliore-le-design/references/criteres-sortie.md)).

### Les composants embarqués du socle ne sont pas imputés à l'auteur (TF-0830)

Une page peut embarquer un composant du socle `digit-ai-page-html` — un bloc
`<!-- COMPOSANT-EMBARQUE:DEBUT … -->` scellé par l'empreinte sha256 de sa source, que la
**parité d'asset interdit d'éditer sur place**. Le 06/09/2026, trois pages neuves et
conformes (`check_html` PASS, `render_page` PASS aux quatre largeurs) sortaient de cet
orchestrateur en `FAIL` avec 19 à 20 écarts durs chacune — couleurs en dur, espacements
hors échelle 4pt, anneaux de focus posés — **tous** portés par le seul `table-filters.css`
du socle, et aucun corrigeable par l'auteur.

L'orchestrateur reconnaît donc ces blocs. Un bloc dont le sceau est **vérifié contre la
source du socle installée** (`~/.claude/skills/<socle>/<fichier>`) sort du verdict : ses
constats sont rendus, nommés un par un, dans `socle_exempte.findings`, et leur correction
relève du socle (propagation R-47), pas de la page. Un bloc seulement **déclaré** — socle
absent, empreinte fausse, copie éditée sur place — reste jugé comme le CSS de l'auteur, et
la raison est écrite dans `non_juge` : deux commentaires n'exemptent de rien.

Un composant du socle **servi** (TF-2430) n'a pas de bloc ni de sceau : sur une page capturée
d'une instance, `--origine` intègre la feuille ou le script liés (`/assets/table-filters.css`) en
`<style data-origine="…">`. Il est reconnu à son **contenu** : identique, `url(…)` mis à part, à la
source du socle installée qui porte le même nom de fichier, il sort du verdict comme un bloc scellé
juste (`socle_exempte.verifies[].reconnu_par = "contenu"`, constats rendus). Le nom seul n'exempte
rien : un homonyme édité sur place, ou périmé, est **déclaré** avec sa raison et reste jugé comme le
CSS de l'auteur, et un fichier dont le nom n'est pas celui d'un composant du socle (la feuille du
produit) est jugé sans être déclaré.

Mécanique : la passe complète reste la vérité, une seconde passe est jouée sur une copie
temporaire dont les blocs vérifiés sont vidés (nombre de lignes conservé), et la différence
donne ce qui est au compte du socle. Rien n'est effacé, rien n'est deviné.

| Oracle | Règles | Domaine |
|---|---|---|
| `oracle-slop` | S1–S12 | marqueurs de design généré ; S11 et S12 adaptées d’unslop (CC BY 4.0), voir `oracles/regles-importees-unslop.md` |
| `oracle-tokens` | T1–T8 | traçabilité des tokens, parité des thèmes, contraste, contraste non textuel (T7), focus prescrit et contrasté (T8) |
| `oracle-mobile` | M1–M9, M10–M11 (avertissements) | viewport, cibles tactiles, safe areas, reflow, paysage, transparence réduite, survie de l'état saisi, coquille défilante, bandeau collé en haut d'écran ; délai de tap et `theme-color` en avertissement (TF-1911) |
| `oracle-images` | I1–I7, I8 (avertissement) | alt, plafonds, zéro réseau, manifeste de génération, variantes déclarées qui rendent vraiment différemment ; `width` et `height` posés en avertissement (TF-1911) ; une page sans image ni manifeste rend SKIP motivé (exit 2), jamais PASS (TF-2576) |
| `oracle-motion` | R1–R14 | mouvement d'interface : transitions ciblées, plafond de durée, propriétés de layout, survol protégé, tokens de mouvement, révocation `prefers-reduced-motion`, boucles, `animate()`, retour d'appui ; une page sans mouvement ni contrôle pressable rend SKIP motivé (exit 2), jamais PASS (TF-2576) ; il suit les feuilles locales liées par `<link rel="stylesheet">` (R0, TF-2810) et résout toute durée portée par une propriété personnalisée (R4, R11) ; une feuille locale introuvable ou une durée de cycle illisible est NON_MESURE, dite à voix haute |
| `oracle-corpus` | C1–C7 | colonnes, sources résolues, polices réflexes, monoculture inter-clients |
| `oracle-dtcg` | D1–D4 | pipeline de tokens : forme DTCG minimale, alias résolus, tokens.css synchronisé avec sa source, fraîcheur d'un bloc externe déclaré |
| `oracle-bascule` | B-T1–B-T4 | bascule sombre : bouton en en-tête, câblé (attaché ou délégué), persisté, palette sombre dérivée ; un rendu figé (ni bouton, ni palette sombre, ni script de thème) n'est qu'un avertissement, comme G1 du socle (TF-1661) ; il lit le fichier `--tokens` et les feuilles locales liées avant de juger B-T4 (TF-2811), et une feuille locale introuvable rend B-T4 NON_MESURE (SKIP exit 2), jamais « palette absente » ; il se joue aussi sur l'adresse de la page SERVIE (boucle locale seulement), où une bascule sans écouteur reste refusée, et `--capture` suspend B-T2 et B-T3 sur une page sans aucun script, dites non jugées (TF-3075) ; un `<script src>` que l'oracle n'a pas lu (introuvable, hôte tiers, ou fichier jugé seul) suspend de même B-T2 et B-T3 quand l'absence d'écouteur ou de persistance est la seule charge, jamais un FAIL (TF-3079) |
| `oracle-caracteres-controle` | CC-P1 | aucun octet de contrôle (C0 hors tabulation et fin de ligne, DEL) dans la page ni dans ses feuilles de style locales liées : un échappement CSS lu en octal par un script, invisible à la capture (TF-1980) |
| `oracle-valeur-affichee` | VA1–VA4 (VA0 : SKIP) | une valeur dérivée affichée (version, environnement, date) égale sa source : le produit déclare où la page l'affiche et la commande qui la donne (`valeurs-derivees.json`), l'oracle relit la page servie et rejoue la commande ; sans déclaration, SKIP dit, jamais PASS (TF-2043) |
| `oracle-faits-commerciaux` | FC1–FC7 (avertissements), FC9 (anomalie de l'oracle) | les formes d'un fait commercial sur la page servie (données d'avis JSON-LD et microdonnées, note ou nombre d'avis, citation de client, prix barré, rareté et urgence, volume de ventes ou de clients, allégation de santé) sont listées au rapport « à faire confirmer » : jamais un échec, PASS exit 0, sans déclaration du produit ; la véracité n'est pas jugée ; table de motifs datée en donnée (`corpus/faits-commerciaux.json`) ; page illisible : SKIP (TF-2050) |
| `oracle-logo-petit` | LP1–LP5 | logo SVG rendu à 16 et 32 px (Chromium, fond transparent) contre sa référence à 128 px : LP1 trait plus fin qu'un pixel (plus de 20 % de l'encre), LP2 pièce ou trou fusionné ou perdu, LP3 contraste sous 3:1 sur le fond déclaré (`--fond`), LP4 rien à 16 px ou marge excessive, LP5 texte vivant ; le goût et la lisibilité sémantique ne sont pas jugés (TF-2074) |
| `oracle-erreurs-formulaire` | EF0–EF4, EF5 (avertissement) | une valeur fausse par champ d'un formulaire visible (déclarée par `data-valeur-fausse` ou dérivée de `pattern`, `type`, `min`, `max`, `minlength`, `required`), sortie du champ puis envoi tenté (les écritures sont interceptées) : EF1 le champ est désigné (`aria-invalid` et message relié, un refus affiché ailleurs est cité), EF2 le message est à 120 px au plus du champ et dans la fenêtre, EF3 il reprend la saisie ou donne la forme attendue, EF4 l'envoi est retenu, EF5 le message paraît dès la sortie du champ ; enrôlé sur `--instance` ; seule requête d'écriture laissée passer : la vérification au champ qu'un formulaire déclare sans effet (`data-verifier="/chemin"`, ou dernier segment `/verifier` ; POST en fetch ou XHR, même origine, jamais l'`action` du formulaire ni une navigation), comptée à part et dite au non_juge (TF-2307) ; le composant qui le fait passer : `corpus/composants/saisie-erreurs.js` (TF-2172) |
| `oracle-saisie` | SA1–SA7, SA8 (avertissement) | champs de saisie : typé, proposé, borné, atteignable (surface de geste et clavier), motif `pattern` compilable sous le drapeau v ; `autocomplete` ou `inputmode` posé en avertissement (TF-1911) ; une page sans champ de saisie rend SKIP motivé (exit 2), jamais PASS (TF-2535) |
| `oracle-panneau-tache` | PA1–PA7 | écran de création : choix exclusif avant ses champs, une seule branche rendue, panneau hors de sa liste, motif légitime de la création annoncée ; une page sans panneau de création ni écran qui annonce une création rend SKIP motivé (exit 2), jamais PASS (TF-2576) |
| `oracle-surcouche` | SC1–SC4, SC5 (avertissement) | composant dynamique ou en sur-couche : surface, contrôles et voile habillés depuis les jetons, `color-scheme` par thème ; défilement contenu (`overscroll-behavior`) en avertissement (TF-1911) |
| `oracle-fluidite` | F1 (bloquant), F2–F3 (avertissements) | page animée en WebGL : durée d'image mesurée de bout en bout — chaque image attend la fin du travail graphique (lecture d'un pixel du canevas), jamais un compte de rappels d'animation (D-108 (b)) ; pas de contexte WebGL, pas d'animation, synchronisation impossible ⇒ `SKIP` motivé, jamais `PASS` |
| `oracle-declencheurs` | DE1–DE3, DE4 (avertissement) | nature du point d'entrée : une action se déclenche par un bouton, une navigation se fait par un lien, un fantôme n'est jamais l'unique accès ; un `div` ou `span` cliquable sans rôle ni `tabindex` en avertissement (TF-1911) |
| `oracle-composition` | CO1–CO3 | les composants (classes) d'une page contre la feuille de la composition : CO1 composant d'une autre composition (bloquant), CO2 classe sans règle (avertissement), CO3 composition sans classe ; `--classes-libres` dispense, dite (TF-2901) |
| `oracle-charte-application` | CH1–CH3 | les jetons de couleur et la première famille des piles de polices d'une maquette contre la charte de l'application servie : CH1 couleur hors charte, CH2 police hors charte, CH3 dispense motivée, dite, jamais effacée (TF-2910) |
| `oracle-contraste-series` | CS1–CS2 | la couleur calculée d'une série de graphique contre son fond effectif, 3:1 au moins (WCAG 1.4.11), en thème clair puis sombre : CS1 une marque (élément `data-serie` / `data-series`, forme d'un `<svg>` de graphique reconnu hors axes et grilles), CS2 un jeton de série (`--serie-*`, `--series-*`, `--chart-*`, `--graph-*`, `--viz-*`) contre la surface ; une série non déclarée n'est pas vue, une page sans série est dite `SANS OBJET` ; un `<rect>` reconnu peint par son remplissage qui porte du texte (boîte de nœud) n'est pas mesuré comme série et le `non_juge` le compte, une marque déclarée l'est toujours (TF-2956, TF-3156) |
| `oracle-effets-controles` | EC1–EC2 | pour chaque ligne de table ou carte de la page rendue, l'effet de chaque contrôle : méthode, adresse, champs cachés et valeur choisie d'un sélecteur pour un formulaire (le jeton anti-falsification ne compte pas), adresse d'un lien, attribut déclaratif d'un bouton à script ; EC1 deux contrôles d'une même ligne qui mènent au même effet d'écriture sur le même objet (bloquant), EC2 la même navigation (avertissement) ; deux contrôles de même libellé ne sont pas signalés (C15), un bouton à script sans attribut déclaratif n'est pas deviné, une page sans ligne ni carte à deux contrôles est dite `SANS OBJET` (TF-3017) |
| `oracle-entete-balayage` | EB1–EB3 | les en-têtes et barres de navigation reconnus (`header` de page, `[role="banner"]`, `nav`, `[role="navigation"]`, `[data-navigation]`, `[data-entete]`, classes `topbar`, `navbar`, `appbar`, `toolbar`, `entete`, `masthead`, `menubar`) mesurés à chaque largeur de 1024 à 1600 px (pas de 16 px, ou de 8 par `--pas`), la fenêtre redimensionnée dans UN navigateur, puis à la largeur de conception (1920 px) qui sert de référence : EB1 le contenu visible dépasse la boîte de l'élément ou la fenêtre de plus d'1 px, hors défilement voulu (`overflow-x: auto`) (bloquant) ; EB2 la hauteur atteint le double de celle de la référence et 64 px de plus (avertissement), le triple et 120 px de plus (bloquant) ; EB3 la largeur du logo (reconnu à son nom : logo, brand, marque) tombe sous 75 % de celle de la référence (avertissement), sous 50 % (bloquant). Le constat dit l'intervalle de largeurs (« de 1208 à 1320 px »), jamais une liste de 15 nombres. **Pourquoi** (TF-3152) : un en-tête débordait de 1208 à 1320 px sur 9 rôles alors que la grille de rendu (3840, 2560, 1920, 1440, 1024, 768, 390) le jugeait PASS ; au-dessus, il se comprimait (666 px de haut, logo à 40 px). Ce que le juge ne voit pas : un défaut plus étroit que le pas, hors de 1024 à 1600 px, en thème sombre ou après une interaction ; un logo qui ne porte pas de nom de logo ; une hauteur plus faible que la référence. Une page sans en-tête reconnu est dite `SANS OBJET` |
| `oracle-navigation-servie` | NS1–NS5 | la liste des entrées de chaque navigation de la page rendue (`nav`, `[role="navigation"]`, `[data-navigation]`, `aside` dont le nom dit une navigation) : NS1 une entrée qui n'est pas un lien vers une page (un texte ou un badge sans lien, un `<a>` sans href, à href vide, « # » ou `javascript:`) (bloquant), NS2 une action (bouton) dans la navigation (avertissement) ; avec `--maquette` (`--fidele-a` au point d'entrée), la liste des libellés normalisés servis est comparée à celle de la maquette : NS3 une entrée servie absente de la maquette (bloquant), NS4 une entrée de la maquette absente du servi (avertissement) ; NS5 l'écart voulu (`--admettre-entree`). Un titre, le premier élément d'un groupe de liens, le compteur accolé à un lien, une page courante (`aria-current`), un fil d'Ariane et une pagination ne sont pas des entrées en défaut ; une page sans navigation est dite `SANS OBJET` (TF-3043) |

Ils lisent le DOM statique **et** les gabarits JS : le contrat impose un rendu
dynamique, et un oracle aveugle au runtime se tairait sur les tables, les cartes et
les images qu'il ne voit pas.

### Les modèles d'image du producteur sont une donnée (TF-2111)

`scripts/generer-images.mjs` ne tient plus sa liste de modèles Gemini de mémoire. Il lit le calendrier du
fournisseur dans `references/MODELES-TIERS.json` du pilot (`<racine des forges>/digit-ai-factory/`,
`$FORGE_ROOT` d'abord, ou `--referentiel <fichier>`) : les modèles d'image à l'état « courant », le remplaçant
courant d'abord. Référentiel injoignable : liste en dur datée et sourcée (`scripts/lib/modeles-image.mjs`), et
l'avertissement le dit. Un `--modele` arrêté est refusé avant tout appel (exit 2, remplaçant nommé) ; déprécié ou
absent du calendrier, il passe avec un avertissement. `--lister-modeles` imprime la liste retenue et s'arrête, sans
clé ni appel. Le juge croisé est `oracle-modeles-tiers.mjs` du pilot (MT1 à MT4).

### « L'affordance existe » ne suffit pas — `oracle-saisie` et `oracle-panneau-tache`

Trois retours utilisateur en deux semaines, sur des écrans **livrés et audités**
(lots Produit-12, TF-0707/TF-0708 puis TF-0736/TF-0739). La campagne de tests les
mesurait câblés — interface 233/235 — et ils l'étaient : le bouton existait, le champ
existait, l'icône ouvrait bien le calendrier. Le défaut n'était mesurable par **aucun**
référentiel de la forge, parce que tous jugeaient la **présence** de l'affordance,
jamais sa **valeur**, sa **borne**, sa **surface utile** ni l'**ordre** dans lequel
elle demande de choisir.

- `oracle-saisie` (SA1–SA7, SA8 en avertissement) : un champ au format connu est typé natif, porte la
  meilleure hypothèse du système comme valeur, des bornes posées par son sens, et une
  cible de geste qui couvre **tout** le composant — pas l'icône de vingt pixels au
  bord droit. Toute promesse écrite dans l'aide (« la période part de la dernière
  lecture ») est câblée dans le champ, sinon elle n'existe pas. Un `pattern` qui ne
  compile pas sous le drapeau `v` — celui que le navigateur applique réellement — est
  ignoré en silence : la contrainte déclarée n'existe pas non plus (SA7, TF-1343).
- `oracle-panneau-tache` (PA1–PA7) : un choix exclusif se pose **avant** les champs
  qu'il commande ; un panneau de tâche ne coexiste pas avec la liste qu'il alimente ;
  une seule branche est rendue. Deux motifs de création restent légitimes — formulaire
  replié pour une création simple, panneau adressable pour une tâche à branches — au
  lieu d'un seul imposé partout.

Doctrine complète et balisage attendu :
[patterns-interaction.md](skills/ameliore-le-design/references/patterns-interaction.md).

### Ce que la page ne dessine pas elle-même — `oracle-surcouche`

Quatrième retour du même genre, un cran plus loin (TF-0796, 01/09/2026). Une fenêtre
`dialog` de choix de dossier, stylée aux jetons et **PASS** à sa campagne (api 483/483,
suite 989/989), s'est affichée en boîte sombre aux boutons natifs sur le poste de
l'utilisateur : mode sombre au niveau du système, composant rendu en top-layer,
`color-scheme` absent du socle. « Des trucs moches sortis de nulle part. » Tous les
oracles jugeaient ce que la **page** dessine ; aucun ne jugeait ce que le **navigateur**
dessine à sa place — la boîte d'un `dialog`, son voile `::backdrop`, les contrôles
natifs, les barres de défilement.

`oracle-surcouche` (SC1–SC4, SC5 en avertissement) exige l'habillage complet de tout composant en sur-couche —
surface, contrôles, voile — et `color-scheme` déclaré **par thème** : `light` au bloc de
base, `dark` au bloc sombre. Le socle le porte à la source (`scripts/generer-tokens-css.mjs`,
verrouillé par `oracle-dtcg` D3) ; l'oracle vérifie qu'il est arrivé jusqu'à la page.
Volet de revue correspondant : `critique-implementation.md`, contrôle 7 « livré à l'écran ».

### Deux tours de retour pour un bouton — `oracle-declencheurs`

Le 31/08/2026, sur une fonctionnalité livrée et câblée : « je ne vois pas de changement ».
Le 01/09, une fois le bouton montré du doigt : « mets-le sous forme de bouton, pas de lien —
le lien a une signification particulière, tout comme le bouton a la sienne » (TF-0797). Le
point d'entrée unique d'une fenêtre d'arborescence était un bouton **fantôme** : sans fond ni
bordure, il se lisait comme du texte.

`oracle-declencheurs` (DE1–DE3, DE4 en avertissement) porte le **registre des déclencheurs** : une action se
déclenche par un bouton qui a l'air d'un bouton, une navigation se fait par un lien, et la
variante fantôme est une action secondaire — jamais l'unique accès à une fonctionnalité. Le
critère est mesurable et non discutable : l'oracle rend, dans le champ `registre` de son
JSON, la **liste des points d'entrée de la page avec la nature de chacun**. La couverture par
fonctionnalité se déclare par `data-fonctionnalite="<nom>"` ; sans elle, l'oracle rend le
registre et dit que la couverture n'a pas été jugée, au lieu de deviner un regroupement.

### Reconnaître un câblage au lieu d'exiger une convention — `oracle-bascule`

`oracle-bascule` (B-T1–B-T4) ne lisait que le câblage écrit à un seul endroit : un écouteur
attaché après sélection du bouton, une clé `localStorage` en littéral. Une bascule d'un
produit, fonctionnelle depuis sa v0.1.0 et câblée par **délégation** (`closest`) avec sa clé
en **constante**, était donc déclarée « bascule morte » — et la session du 01/09/2026 a
réécrit son code pour obtenir le vert (TF-0800). Un oracle qui refuse un comportement correct
au nom d'une convention que personne n'a écrite pousse les produits à réécrire ce qui marche,
ou à l'ignorer.

Les deux motifs sont désormais reconnus, parce qu'ils sont statiquement lisibles au même
niveau de preuve que l'attachement direct — celui que cet oracle déclare déjà juger, la
coprésence, jamais un suivi de flux. Ce qui doit tomber tombe toujours : un bouton sans
écouteur, un écouteur délégué dont le sélecteur vise **autre chose** (fixture rouge dédiée),
une clé qu'aucune lecture ne rattache au thème — ce dernier cas en avertissement qui **énonce
la convention** plutôt qu'en refus, parce que refuser à tort et se taire sont deux façons de
mentir.

Node seul, aucune dépendance npm. Contrat commun : JSON sur stdout, exit 0/1/2,
`non_juge` déclaré. **Injectés au registre global** le 04/08/2026 (v2.7.0, 39 oracles),
déclenchés par contenu et non par extension — détail et sauvegardes :
[oracles/registre-entrees.md](oracles/registre-entrees.md).

## Le corpus

144 entrées, toutes sourcées : 24 styles, 9 palettes OKLCH déclinées en deux thèmes
(18 lignes), 20 appariements typographiques hors liste réflexe, 31 patterns,
51 guidelines. Sources : WCAG 2.2, ARIA APG, Material 3, Apple HIG, NN/g,
Google Fonts, Fontshare et `impeccable`. Les valeurs de `apple-design` d'Emil Kowalski
(ressorts, inertie, rubber-banding, tracking optique) n'y figurent pas : ce skill n'est
ni installé ni versé au corpus, qui s'arrête à GL45 (relevé du 19/10/2026).

C'est un corpus d'amorçage, pas un catalogue exhaustif : il grandit par ajout sourcé,
et `oracle-corpus` refuse toute entrée sans source résolue.

```bash
python corpus/recherche.py "spa bien-être réservation" --systeme-de-design
python corpus/recherche.py "dashboard SRE dense" --domaine style --top 3
python corpus/recherche.py "cabinet d'avocats" --systeme-de-design --persist DIRECTION.md
```

Déterministe : même requête, même sortie. Une requête sans résultat se **déclare**
au lieu de produire une entrée inventée.

## Skills tiers installés pour la forge

Un skill est installé à côté de la forge, et le tableau ci-dessous dit à quoi il sert et
sous quelle licence il est repris. Sont exclus de cette liste les outils simplement
consultés : n'y figure que ce qui est effectivement installé et exécuté ou cité par un
oracle.

| Skill | Rôle | Licence |
|---|---|---|
| `digit-ai-page-html` + `render_page.py` | juge de rendu réel V1–V7. **Le script a été installé le 04/08/2026** : le registre le déclarait sans qu'il existe | maison |
| [`impeccable`](skills/impeccable/) 4.0.4 | direction artistique et vocabulaire de design, cité par `ameliore-le-design`, `critique-le-design`, `studio-de-direction` et `systeme-de-marque`. Repris de `pbakaus/impeccable` (commit amont `637e3ad`, relevé le 16/12/2026) avec `LICENSE`, `NOTICE.md` et `PROVENANCE.md` ; **vit ici depuis le 16/12/2026** (TF-3260, décision « A12 »), il n'est plus rangé chez forge-agents | Apache 2.0 |
| [`regarde-une-video`](skills/regarde-une-video/) 1.1.2 | transcription et images d'une vidéo, cité par `clip-de-presentation` (lecture d'une vidéo existante) ; **vit ici depuis le 16/12/2026** (TF-3260) | MIT (déclarée au frontmatter, sans fichier `LICENSE` dans le skill) |

`apple-design` et `review-animations` d'Emil Kowalski (MIT) ne sont **pas** installés :
absents de `~\.claude\skills\` (`~\.claude-b\skills\` en est un lien), et aucun de leurs
fichiers n'est dans l'arbre ni dans l'historique git de la forge (relevé du
19/10/2026). Seule trace de `review-animations` : les règles R1 à R7 de
`oracles/oracle-motion.mjs` (ligne 3) en sont dérivées, et le skill lui-même n'est pas
joué.

## Règle qui traverse tout

**Réseau autorisé au build, interdit au runtime du livrable.** Corpus, génération
d'images Gemini, AI Kit Motion, consultation de références : tout est résolu avant
livraison et embarqué. Le fichier livré s'ouvre en double-clic, hors connexion,
sans CDN.

## Run de validation

```bash
node demo/build.mjs   # inline Motion vendoré, vérifie son empreinte, écrit la maquette
```

```bash
python demo/executer-parcours.py "demo/Digit-AI - Maquette Bailleur - Interventions - 20260804a.html"
```

Une maquette réelle produite depuis un entrant « idée ». Elle a révélé **cinq faux
négatifs** des oracles, tous corrigés et verrouillés par fixture — voir `TODO.md`.
Rendu réel mesuré (`render_page.py` V1–V7, 5 breakpoints × 2 thèmes, 0 bloquant),
accessibilité structurelle PASS, et **les trois parcours sont exécutés dans un
navigateur réel**, pas décrits. Ce qui reste dû est déclaré dans
`demo/NOTE-partis-pris.md`.

## Reste à faire

`TODO.md` — ce qui attend une décision, ce qui attend un environnement, et la dette
assumée.

## Installation

```bash
cp dist/*.skill ~/.claude/skills/      # ou installer via l'interface
```

Les skills appellent les oracles via `$FORGE_DESIGN_ROOT`. Après installation hors
de ce dépôt, poser la variable — dans l'environnement, ou dans le `.env` de la
forge :

```bash
export FORGE_DESIGN_ROOT=c:/dev/digit-ai-forge-design
```

Sans elle, `run-oracles-design.mjs` sort en code 2 avec le verdict `SKIP` et dit ce
qui manque. Il ne rend jamais un PASS sans avoir trouvé ses oracles.
