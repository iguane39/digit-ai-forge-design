#!/usr/bin/env node
// oracle-saisie — Domaine « Champs de saisie : TYPÉ, PROPOSÉ, BORNÉ, ATTEIGNABLE » (déterministe).
//
// TF-0736 + TF-0739 (lots Produit-12 des 31/08 et 01/09, retours utilisateur captures à
// l'appui). Deux retours en deux jours sur LE MÊME composant d'un écran livré ET audité :
// la campagne de tests le mesurait « câblé » (interface 233/235) et il l'était — l'affordance
// existait. Ce qui manquait n'était mesuré par aucun référentiel :
//   1. la VALEUR : deux <input type="date"> rendus vides alors que le système connaissait la
//      dernière position de lecture, affichée en texte à trois lignes des champs ;
//   2. la BORNE : « Jusqu'au » acceptait une date future ;
//   3. la PROMESSE : le texte d'aide annonçait « la période part de la … » — jamais câblé ;
//   4. la CIBLE DE GESTE : sur un input date natif, seul le clic sur l'icône de vingt pixels
//      au bord droit ouvre le sélecteur ; le corps du champ — la quasi-totalité de sa surface
//      — place un curseur de saisie. « Vu la taille du composant, personne ne pense à cliquer
//      tout à droite. »
// Le même dépôt portait le bon motif ailleurs (trois écrans de stats préremplissaient leurs
// dates) mais sans borne max : deux conventions dans un produit, aucun référentiel pour
// trancher. Cet oracle tranche, et se mesure — attributs et câblage, pas jugement.
//
// Sept règles, décidables sur le fichier seul :
//   SA1  TYPÉ       — un champ dont le sens désigne un format connu (date, e-mail, téléphone,
//                     URL, nombre, mot de passe, heure, couleur) est rendu avec le type d'entrée
//                     natif correspondant, jamais en type=text. Échappatoire déclarée :
//                     data-type-motive="<raison>".
//   SA2  PROPOSÉ    — tout champ temporel (date, datetime-local, month, week, time) porte la
//                     meilleure hypothèse du système : attribut value, data-defaut, ou une
//                     valeur posée sur CE champ par le JS inline. Le vide qui a un sens se
//                     déclare : data-vide-motive="<raison>".
//   SA3  BORNÉ      — tout champ temporel ou numérique porte au moins une borne (min/max) posée
//                     par le sens ; aucune borne est bloquant, une seule borne est un
//                     avertissement levé par data-borne-motive="<raison>".
//   SA4  PROMESSE   — une promesse de valeur ou de borne écrite dans l'aide du champ (label,
//                     aria-describedby, encart d'aide voisin) est CÂBLÉE dans le champ.
//                     Une promesse non câblée n'existe pas (loi transverse n° 1).
//   SA5  ATTEIGNABLE (surface) — la cible de geste couvre TOUT le composant : un geste global
//                     appelle showPicker() depuis un écouteur de clic sur les champs temporels.
//                     Sans lui, la surface utile du composant se réduit à l'icône native.
//   SA6  ATTEIGNABLE (clavier) — le mode de saisie alternatif reste ouvert : pas de readonly
//                     posé sur un champ temporel pour forcer le sélecteur, pas de preventDefault
//                     dans un écouteur keydown qui confisquerait la frappe.
//   SA7  COMPILABLE  — tout attribut pattern compile sous le drapeau v
//                     (`new RegExp('^(?:' + p + ')$', 'v')`) : un motif qui ne compile pas est
//                     ignoré par le navigateur — le champ accepte tout, silencieusement, et la
//                     contrainte déclarée n'existe pas (TF-1343). Aucune échappatoire : un motif
//                     qui ne compile pas n'est jamais un choix délibéré.
//
// Une règle d'AVERTISSEMENT, extraite de textes tiers (TF-1911, voie taste-skill ; attribution :
// `regles-importees-vercel-emil.md`) :
//   SA8  CLAVIER ET REMPLISSAGE — un champ textuel (text, email, tel, url, number, password)
//                     sans autocomplete NI inputmode : ni remplissage automatique, ni clavier
//                     adapté (Vercel Web Interface Guidelines l.39-40 ; Emil Kowalski,
//                     mobile-native §4 ; UI/UX Pro Max n° 58 et n° 63).
//
// Ce que cet oracle NE juge PAS (déclaré en non_juge, jamais supposé) :
//   - la JUSTESSE de la valeur proposée (fin de période = aujourd'hui, début = dernière position
//     connue sinon profondeur métier 1/3/6 mois) : la présence est décidable, la pertinence non ;
//   - la surface de geste RÉELLE en pixels : mesurable au rendu seulement (render_page.py) ;
//   - la garde serveur symétrique des bornes : hors périmètre d'un fichier HTML ;
//   - les champs rendus par un script externe (src=…) ou un framework ;
//   - le support navigateur effectif de showPicker() et son refus hors geste utilisateur ;
//   - la PERTINENCE métier du motif une fois compilé sous v (est-ce la bonne contrainte) :
//     la compilation est décidable, la justesse de ce qu'il matche non (même logique que la
//     valeur proposée, SA2) ;
//   - un pattern posé par le JS inline sur la propriété .pattern plutôt que par l'attribut HTML
//     statique : non tracé, comme le reste de l'oracle ne trace que value/valueAsDate/
//     valueAsNumber/defaultValue posés par le JS ;
//   - SA7 elle-même, sur un Node antérieur au drapeau v (< 20) : déclarée, jamais devinée.
//
// Contrat : JSON {oracle,domaine,artefact,verdict,findings[],non_juge[]} · exit 0/1/2.
// Usage : node oracle-saisie.mjs <fichier.html> [--json-only]

import fs from 'node:fs';
import { parse as parseHtml, elements, walk, arbres } from './lib/html.mjs';
import { plageDeRegles } from './lib/regles-jouees.mjs';
// TF-2287 — les règles que l'oracle JOUE, déclarées UNE fois ; la plage citée à la sortie en dérive, jamais écrite en dur.
// Une règle neuve s'ajoute ici : self-test-regles-jouees.mjs refuse la liste qui s'écarte des règles émises par ce fichier.
const REGLES_JOUEES = ['SA1', 'SA2', 'SA3', 'SA4', 'SA5', 'SA6', 'SA7', 'SA8'];
const PLAGE_JOUEE = plageDeRegles(REGLES_JOUEES);

const DOM = 'Champs de saisie : typé, proposé, borné, atteignable';
const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const jsonOnly = args.includes('--json-only');

const NON_JUGE = [
  'justesse de la valeur proposée (fin de période = aujourd\'hui, début = dernière position connue sinon profondeur métier justifiée) — la présence est décidable sur le fichier, la pertinence métier non',
  'surface de geste réelle en pixels — mesurable au rendu seulement (render_page.py) ; cet oracle juge le câblage du geste, pas sa géométrie rendue',
  'garde serveur symétrique des bornes min/max — hors périmètre d\'un fichier HTML autonome, à exiger au contrat du produit',
  'champs rendus par un <script src="…"> externe ou un framework (React/Vue/Web Components) — analyse statique limitée au DOM et au JS inline',
  'support navigateur effectif de showPicker() et son refus hors geste utilisateur — comportement runtime, non observable sur le fichier',
  'SA8 : présence de autocomplete ou d\'inputmode seulement — ni la justesse du jeton (email, tel, one-time-code…) ni celle du mode (numeric, decimal…) ; les champs date, couleur, curseur, liste et zone de texte sont hors règle',
  'pertinence métier du motif pattern une fois compilé sous v (est-ce la bonne contrainte, ex. un IBAN vs un simple alphanumérique) — la compilation est décidable sur le fichier, la justesse métier non, même logique que la valeur proposée (SA2)',
  'pattern posé par le JS inline sur la propriété .pattern plutôt que par l\'attribut HTML statique — non tracé, comme le reste de l\'oracle ne trace que value/valueAsDate/valueAsNumber/defaultValue posés par le JS',
  'SA4 borne basse : promise par l\'aide d\'un champ qui n\'est ni une date, ni une heure, ni un nombre, elle ne se juge que si l\'aide cite un chiffre, une date ou un mois dans la suite de l\'expression, jusqu\'à la fin de la phrase (TF-3049) ; « à partir de notes » dans un texte libre n\'annonce aucune borne',
  'SA6 keydown : la cible de l\'écouteur se lit sur le fichier (document, getElementById, querySelector, variable, boucle forEach) ; une cible qu\'aucune lecture ne détermine (paramètre d\'une fonction, élément passé par un autre script) donne un avertissement, et un écouteur du document filtré sur la cible de l\'événement n\'est accusé que si son filtre nomme un champ temporel (TF-3063) ; un attribut onkeydown écrit dans le HTML n\'est pas lu',
];

// SA7 dépend du support du drapeau v par CE Node (ECMAScript 2024, Node ≥ 20). Un Node plus
// ancien lève « Invalid flags » sur TOUT motif, une faute différente d'un motif réellement
// cassé : sans cette mesure, SA7 rendrait un bloquant sur chaque champ `pattern`, valide ou non.
// Mesuré au lancement, jamais supposé (report du 28/09/2026 de la variante du 24/09, TF-1343).
let SUPPORT_V = true;
try { new RegExp('a', 'v'); } catch { SUPPORT_V = false; }
if (!SUPPORT_V) {
  NON_JUGE.push('SA7 (pattern compilable sous le drapeau v) non exécutée : le Node de ce poste ne supporte pas le drapeau v (requiert Node ≥ 20, ECMAScript 2024) — mesuré au lancement, jamais supposé');
}

const F = [];
const add = (sev, regle, msg, where) => F.push({ sev, regle, msg, where });

// TF-2535 — « sans écart » dit qu'un jugement a eu lieu : un SKIP n'a rien jugé, il ne rend jamais cette ligne.
function sortir(verdict, code) {
  process.stdout.write(JSON.stringify({
    oracle: 'oracle-saisie', domaine: DOM, artefact: file || null,
    verdict, findings: F.length || verdict === 'SKIP' ? F : [{ sev: 'info', regle: '—', msg: `${PLAGE_JOUEE} sans écart`, where: file }],
    non_juge: NON_JUGE,
  }, null, jsonOnly ? 0 : 2));
  process.exit(code);
}

if (!file || !fs.existsSync(file)) sortir('SKIP', 2);
if (!/\.html?$/i.test(file)) sortir('SKIP', 2);

const html = fs.readFileSync(file, 'utf8');
const root = parseHtml(html);

// ── JS inline (les scripts externes sont hors périmètre, et c'est dit) ──────
const scriptsInline = [];
for (const s of elements(root, 'script')) {
  if (s.attrs && Object.prototype.hasOwnProperty.call(s.attrs, 'src')) continue;
  for (const c of s.children) if (c.tag === '#raw') scriptsInline.push(c.text);
}
const JS = scriptsInline.join('\n');
if (elements(root, 'script').some(s => s.attrs && Object.prototype.hasOwnProperty.call(s.attrs, 'src'))) {
  NON_JUGE.push('au moins un <script src="…"> détecté : son contenu n\'est pas analysé (valeur proposée ou geste éventuellement portés par lui)');
}

// ── Outillage de lecture ───────────────────────────────────────────────────
const at = (el, k) => (el.attrs && el.attrs[k] != null ? String(el.attrs[k]) : '');
const aAttr = (el, k) => !!el.attrs && Object.prototype.hasOwnProperty.call(el.attrs, k);
const echapper = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const texteDe = el => {
  let t = '';
  walk(el, n => { if (n.tag === '#text') t += ' ' + n.text; });
  return t.replace(/\s+/g, ' ').trim();
};
const typeDe = el => (at(el, 'type') || (el.tag === 'input' ? 'text' : el.tag)).toLowerCase();
const nomDe = el => at(el, 'name') || at(el, 'id') || at(el, 'placeholder') || '(sans nom)';

const TEMPORELS = new Set(['date', 'datetime-local', 'month', 'week', 'time']);
const NUMERIQUES = new Set(['number', 'range']);

// Le contrat impose un rendu DYNAMIQUE : les formulaires d'une maquette vivent
// dans des gabarits JS autant que dans le DOM statique. Un oracle aveugle au
// runtime se tairait sur le champ qu'il devait justement juger — c'est le faux
// négatif que le dépôt a déjà payé une fois sur oracle-slop (slop-runtime-rouge).
const TOUS_ARBRES = arbres(html, root);
let labelsParFor = new Map();
let parId = new Map();
let arbreCourant = 'DOM statique';

function indexer(tree) {
  labelsParFor = new Map();
  for (const l of elements(tree, 'label')) {
    const f = at(l, 'for');
    if (f) labelsParFor.set(f, texteDe(l));
  }
  parId = new Map();
  for (const el of elements(tree)) { const i = at(el, 'id'); if (i && !parId.has(i)) parId.set(i, el); }
}

function libelleDe(el) {
  const morceaux = [];
  const id = at(el, 'id');
  if (id && labelsParFor.has(id)) morceaux.push(labelsParFor.get(id));
  if (at(el, 'aria-label')) morceaux.push(at(el, 'aria-label'));
  for (const ref of at(el, 'aria-labelledby').split(/\s+/).filter(Boolean)) {
    if (parId.has(ref)) morceaux.push(texteDe(parId.get(ref)));
  }
  let p = el.parent;
  while (p && p.tag !== '#root') { if (p.tag === 'label') { morceaux.push(texteDe(p)); break; } p = p.parent; }
  return morceaux.join(' ');
}

// Aide du champ : aria-describedby, title, et tout frère porteur d'une classe d'aide.
function aideDe(el) {
  const morceaux = [];
  for (const ref of at(el, 'aria-describedby').split(/\s+/).filter(Boolean)) {
    if (parId.has(ref)) morceaux.push(texteDe(parId.get(ref)));
  }
  if (at(el, 'title')) morceaux.push(at(el, 'title'));
  const freres = (el.parent && el.parent.children) || [];
  for (const f of freres) {
    if (f === el || f.tag.startsWith('#')) continue;
    const cls = at(f, 'class');
    if (f.tag === 'small' || /aide|hint|help|indice|astuce/i.test(cls)) morceaux.push(texteDe(f));
  }
  return morceaux.join(' ');
}

// ── SA1 · TYPÉ ─────────────────────────────────────────────────────────────
// Table sens → type natif. Motifs ancrés au bord de mot : un oracle qui crie sur
// « candidature » parce qu'elle contient « date » serait désactivé dans la semaine.
const FORMATS = [
  { type: 'date', motif: /(^|[^a-z])(dates?|debut|d[ée]but|fin|naissance|[ée]ch[ée]ance|jusquau|depuis_le|deadline)([^a-z]|$)/i },
  { type: 'email', motif: /(^|[^a-z])(e[-_]?mail|email|courriel|mail)([^a-z]|$)/i },
  { type: 'tel', motif: /(^|[^a-z])(t[ée]l|tel|t[ée]l[ée]phone|telephone|phone|mobile|portable)([^a-z]|$)/i },
  { type: 'url', motif: /(^|[^a-z])(url|lien|site[-_ ]?web|adresse[-_ ]?web|endpoint)([^a-z]|$)/i },
  { type: 'number', motif: /(^|[^a-z])(port|quantit[ée]|quantite|nombre|montant|age|âge|nb|effectif|seuil)([^a-z]|$)/i },
  { type: 'password', motif: /(^|[^a-z])(mot[-_ ]de[-_ ]passe|motdepasse|password|passphrase|secret)([^a-z]|$)/i },
  { type: 'time', motif: /(^|[^a-z])(heure|horaire|time)([^a-z]|$)/i },
  { type: 'color', motif: /(^|[^a-z])(couleur|color|teinte)([^a-z]|$)/i },
];

// ── Valeur proposée : attribut, data-defaut, ou pose par le JS inline ──────
function valeurPoseeParJs(el) {
  const cles = [at(el, 'id'), at(el, 'name')].filter(Boolean).map(echapper);
  for (const cle of cles) {
    const direct = new RegExp(`['"#\\[]\\s*${cle}[^\\n]{0,160}?\\.\\s*(?:value|valueAsDate|valueAsNumber|defaultValue)\\s*=`);
    if (direct.test(JS)) return true;
    const alias = new RegExp(`\\b(?:var|let|const)\\s+([A-Za-z_$][\\w$]*)\\s*=[^\\n;]{0,140}${cle}`);
    const m = alias.exec(JS);
    if (m && new RegExp(`\\b${m[1]}\\b\\s*\\.\\s*(?:value|valueAsDate|valueAsNumber)\\s*=`).test(JS)) return true;
  }
  return false;
}
const aValeur = el => (at(el, 'value').trim() !== '') || (at(el, 'data-defaut').trim() !== '') || valeurPoseeParJs(el);

// ── SA4 · promesses à câbler ───────────────────────────────────────────────
const PROMESSES = [
  { quoi: 'valeur par défaut',
    motif: /par d[ée]faut|pr[ée][- ]?rempli|part de la|part du|d[ée]marre (?:à|au|le)|initialis[ée]|derni[èe]re (?:lecture|position)/i,
    tenue: el => aValeur(el) },
  { quoi: 'borne haute',
    motif: /jusqu(?:'|’)(?:à|au) aujourd|au plus tard|jamais dans le futur|aucune date future|pas de date future|au maximum|ne peut d[ée]passer/i,
    tenue: el => at(el, 'max').trim() !== '' },
  // TF-3049 : « à partir de notes » dans l'aide d'un champ de texte libre n'annonce aucune borne. La promesse ne se lit que sur un champ de date,
  // d'heure ou de nombre, ou quand l'aide cite une date ou un nombre dans la suite de l'expression, jusqu'à la fin de la phrase.
  { quoi: 'borne basse',
    motif: /au plus t[ôo]t|à partir (?:de|du) |pas avant|au minimum/i,
    portee: (el, aide, m) => {
      const t = typeDe(el);
      if (TEMPORELS.has(t) || NUMERIQUES.has(t)) return true;
      const suite = m[0] + aide.slice(m.index + m[0].length).split(/[.;!?\n]/)[0];
      return /\d|janvier|f[ée]vrier|mars|avril|\bmai\b|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|aujourd|demain|\bhier\b/i.test(suite);
    },
    tenue: el => at(el, 'min').trim() !== '' },
];

// ── SA1–SA4, SA6/readonly et SA7, arbre par arbre (DOM statique + gabarits JS) ──
const toutesSaisies = [];
const temporels = [];

for (const tree of TOUS_ARBRES) {
  indexer(tree);
  arbreCourant = tree === root ? 'DOM statique' : 'gabarit JS';
  const champs = elements(tree).filter(el => el.tag === 'input' || el.tag === 'textarea' || el.tag === 'select');
  const saisies = champs.filter(el => el.tag !== 'input'
    || !['hidden', 'submit', 'button', 'reset', 'image', 'radio', 'checkbox', 'file'].includes(typeDe(el)));
  toutesSaisies.push(...saisies);
  const ou = el => `${arbreCourant} · input[name=${nomDe(el)}]`;

  // ── SA1 · TYPÉ ───────────────────────────────────────────────────────────
  for (const el of saisies) {
    if (el.tag !== 'input') continue;
    const t = typeDe(el);
    if (t !== 'text' && t !== 'search') continue;
    if (at(el, 'data-type-motive').trim() !== '') continue;
    // Le placeholder n'est qu'un exemple de contenu (« ex. mobile, réservation » dans une recherche
    // plein texte) : il ne suffit jamais seul. Indices forts : name, id, libellé, autocomplete.
    const foin = [at(el, 'name'), at(el, 'id'), libelleDe(el), at(el, 'autocomplete')].join(' | ');
    const trouve = FORMATS.find(f => f.motif.test(foin));
    if (!trouve) continue;
    add('bloquant', 'SA1',
      `champ « ${nomDe(el)} » au format connu (${trouve.type}) rendu en type="${t}" : poser le type d'entrée natif, ou déclarer data-type-motive="<raison>"`,
      ou(el));
  }

  const temporelsIci = saisies.filter(el => el.tag === 'input' && TEMPORELS.has(typeDe(el)));
  temporels.push(...temporelsIci);

  // ── SA2 · PROPOSÉ ────────────────────────────────────────────────────────
  for (const el of temporelsIci) {
    if (at(el, 'data-vide-motive').trim() !== '') continue;
    if (aValeur(el)) continue;
    add('bloquant', 'SA2',
      `champ ${typeDe(el)} « ${nomDe(el)} » rendu vide : aucune valeur proposée (ni value, ni data-defaut, ni pose par le JS inline) alors que le système peut fournir sa meilleure hypothèse — sinon déclarer data-vide-motive="<raison>"`,
      ou(el));
  }

  // ── SA3 · BORNÉ ──────────────────────────────────────────────────────────
  for (const el of saisies) {
    if (el.tag !== 'input') continue;
    const t = typeDe(el);
    if (!TEMPORELS.has(t) && !NUMERIQUES.has(t)) continue;
    const aMin = at(el, 'min').trim() !== '';
    const aMax = at(el, 'max').trim() !== '';
    const motive = at(el, 'data-borne-motive').trim() !== '';
    if (!aMin && !aMax) {
      if (motive) continue;
      add(TEMPORELS.has(t) ? 'bloquant' : 'majeur', 'SA3',
        `champ ${t} « ${nomDe(el)} » sans aucune borne (ni min ni max) : le sens du champ pose ses bornes (une période ne finit pas dans le futur, un port tient dans 1–65535) — sinon déclarer data-borne-motive="<raison>"`,
        ou(el));
    } else if (!(aMin && aMax) && !motive) {
      add('avertissement', 'SA3',
        `champ ${t} « ${nomDe(el)} » borné d'un seul côté (${aMin ? 'min' : 'max'} seul) : vérifier que l'autre borne n'a pas de sens, ou la poser — data-borne-motive="<raison>" lève cet avertissement`,
        ou(el));
    }
  }

  // ── SA4 · PROMESSE CÂBLÉE ────────────────────────────────────────────────
  for (const el of saisies) {
    const aide = [libelleDe(el), aideDe(el)].join(' ');
    if (!aide.trim()) continue;
    for (const p of PROMESSES) {
      const trouve = p.motif.exec(aide);
      if (!trouve) continue;
      if (p.portee && !p.portee(el, aide, trouve)) continue;
      if (p.tenue(el)) continue;
      add('bloquant', 'SA4',
        `champ « ${nomDe(el)} » : l'aide promet une ${p.quoi} qui n'est pas câblée dans le champ — une promesse non câblée n'existe pas (loi transverse n° 1)`,
        ou(el));
    }
  }

  // ── SA6 · ATTEIGNABLE (clavier) — volet porté par l'attribut ─────────────
  for (const el of temporelsIci) {
    if (aAttr(el, 'readonly') || aAttr(el, 'disabled')) {
      add('bloquant', 'SA6',
        `champ ${typeDe(el)} « ${nomDe(el)} » en ${aAttr(el, 'readonly') ? 'readonly' : 'disabled'} : la saisie clavier est confisquée pour forcer le sélecteur — le mode de saisie alternatif reste toujours ouvert`,
        ou(el));
    }
  }

  // ── SA7 · COMPILABLE (TF-1343) ───────────────────────────────────────────
  // Un pattern qui ne compile pas sous le drapeau v est ignoré par le navigateur : le champ
  // accepte tout, silencieusement, et la contrainte déclarée n'existe pas. Aucune échappatoire
  // déclarative — data-*-motive n'a pas de sens ici : un motif qui ne compile pas n'est jamais
  // un choix délibéré, contrairement à un vide ou une borne absente. Sans support du drapeau v
  // par ce Node, la règle ne s'exécute pas : elle est déclarée au non_juge (voir SUPPORT_V).
  if (SUPPORT_V) {
    for (const el of saisies) {
      if (el.tag !== 'input' || !aAttr(el, 'pattern')) continue;
      const p = at(el, 'pattern');
      try {
        new RegExp('^(?:' + p + ')$', 'v');
      } catch (e) {
        add('bloquant', 'SA7',
          `champ « ${nomDe(el)} » : pattern="${p}" ne compile pas sous le drapeau v (${e.message}) — un motif qui ne compile pas est ignoré par le navigateur, le champ accepte tout, la contrainte déclarée n'existe pas`,
          ou(el));
      }
    }
  }
}

// ── SA8 · CLAVIER ET REMPLISSAGE (avertissement, TF-1911) ───────────────────
// Un champ textuel sans autocomplete ni inputmode n'aide ni le navigateur ni le clavier
// mobile. `autocomplete="off"` COMPTE comme posé : l'auteur a tranché. Les champs dont le
// sélecteur est natif (date, couleur, curseur), les listes et les zones de texte sont hors règle.
// SA1 juge le TYPE, SA8 l'attribut qui le complète : deux règles, deux défauts.
const TEXTUELS = new Set(['text', 'email', 'tel', 'url', 'number', 'password']);
for (const tree of TOUS_ARBRES) {
  const dans = tree === root ? 'DOM statique' : 'gabarit JS';
  for (const el of elements(tree)) {
    if (el.tag !== 'input' || !TEXTUELS.has(typeDe(el))) continue;
    if (aAttr(el, 'autocomplete') || aAttr(el, 'inputmode')) continue;
    add('avertissement', 'SA8',
      `champ « ${nomDe(el)} » (type="${typeDe(el)}") sans autocomplete ni inputmode : poser autocomplete (jeton adapté, ou "off" si voulu) et inputmode si le clavier mobile peut être précisé`,
      `${dans} · input[name=${nomDe(el)}]`);
  }
}

// ── SA5 · ATTEIGNABLE (surface de geste) ───────────────────────────────────
const gesteGlobal = /\.\s*showPicker\s*\(/.test(JS)
  && /addEventListener\(\s*['"](?:click|pointerdown|mousedown)['"]/.test(JS);
const temporelsSansMotif = temporels.filter(el => at(el, 'data-geste-motive').trim() === '');
if (temporelsSansMotif.length && !gesteGlobal) {
  add('bloquant', 'SA5',
    `${temporelsSansMotif.length} champ(s) temporel(s) natif(s) sans geste global d'ouverture : aucun appel à showPicker() depuis un écouteur de clic dans le JS inline. Seule l'icône native (~20 px) ouvre alors le sélecteur, alors que le composant en fait dix fois plus — la cible de geste couvre TOUT le composant`,
    'JS inline');
} else if (temporels.length && gesteGlobal) {
  if (!/\b(?:disabled|readOnly)\b/.test(JS)) {
    add('avertissement', 'SA5',
      'geste global d\'ouverture présent, mais aucune garde disabled/readOnly visible : un champ inactif ouvrirait quand même son sélecteur',
      'JS inline');
  }
  if (!/try\s*\{[\s\S]{0,240}showPicker[\s\S]{0,240}\}\s*catch/.test(JS)) {
    add('avertissement', 'SA5',
      'geste global d\'ouverture présent, mais showPicker() n\'est pas protégé par try/catch : un navigateur qui refuse le geste lèverait une erreur au lieu de rester silencieux',
      'JS inline');
  }
}

// ── SA6 · ATTEIGNABLE (clavier) — volet porté par le JS ────────────────────
// TF-3063 : l'ancien motif cherchait un preventDefault dans les 300 caractères qui suivent un keydown, et accusait la touche Échap d'une visite
// guidée ou le champ de conversation d'un autre composant avec le preventDefault d'un clic voisin. L'accusation exige maintenant que le
// preventDefault soit DANS l'appel de l'écouteur keydown (parenthèses appariées) et que la cible de l'écouteur atteigne un champ temporel jugé :
// le champ lui-même, un élément qui le contient, ou le document entier sans filtre sur la cible de l'événement.
const MOTS_GLOBAUX = /^(?:document|window|globalThis|document\.body|document\.documentElement|body)$/;
const TYPES_TEMPORELS = /['"\[=]\s*(?:date|time|month|week|datetime-local)\b/i;

// index de la parenthèse fermante qui apparie celle de `debut`, en sautant chaînes et commentaires ; -1 si introuvable
function finAppel(src, debut) {
  let prof = 0;
  for (let i = debut; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === '\'' || c === '`') { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); if (i < 0) return -1; i++; continue; }
    if (c === '(') prof++;
    else if (c === ')') { prof--; if (prof === 0) return i; }
  }
  return -1;
}

// l'expression qui précède le point d'index `point` : `document.getElementById('x')`, `champ`, `form.querySelector(...)`
function expressionAvant(src, point) {
  let i = point;
  while (i > 0) {
    const c = src[i - 1];
    if (c === ')' || c === ']') {
      const ouv = c === ')' ? '(' : '[';
      let prof = 0, j = i - 1;
      for (; j >= 0; j--) { if (src[j] === c) prof++; else if (src[j] === ouv) { prof--; if (prof === 0) break; } }
      if (j < 0) break;
      i = j;
      continue;
    }
    if (/[\w$.?]/.test(c)) { i--; continue; }
    break;
  }
  return src.slice(i, point).replace(/\s+/g, '');
}

// ce que désigne l'expression : { genre: 'global' | 'id' | 'selecteur' | 'inconnu', valeur }
function viser(expr, prof = 0) {
  if (MOTS_GLOBAUX.test(expr)) return { genre: 'global', valeur: expr };
  let m = /getElementById\(\s*['"`]([^'"`]+)['"`]\s*\)/.exec(expr);
  if (m) return { genre: 'id', valeur: m[1] };
  // le sélecteur peut porter l'autre sorte de guillemet : 'input[type="date"]'
  m = /querySelector(?:All)?\(\s*(['"`])((?:(?!\1)[^\\]|\\.)+)\1\s*\)/.exec(expr);
  if (m) return { genre: 'selecteur', valeur: m[2] };
  m = /getElementsByClassName\(\s*['"`]([^'"`]+)['"`]/.exec(expr);
  if (m) return { genre: 'selecteur', valeur: '.' + m[1] };
  m = /getElementsByName\(\s*['"`]([^'"`]+)['"`]/.exec(expr);
  if (m) return { genre: 'selecteur', valeur: `[name="${m[1]}"]` };
  m = /getElementsByTagName\(\s*['"`]([^'"`]+)['"`]/.exec(expr);
  if (m) return { genre: 'selecteur', valeur: m[1] };
  if (prof < 4 && /^[A-Za-z_$][\w$]*$/.test(expr)) {
    const cle = echapper(expr);
    const al = new RegExp(`\\b(?:var|let|const)\\s+${cle}\\s*=\\s*([^;\\n]+)`).exec(JS);
    if (al) return viser(al[1].replace(/\s+/g, ''), prof + 1);
    // paramètre d'un forEach : `champs.forEach(c => c.addEventListener(...))` ou `forEach(function (c) { ... })`
    const fe = new RegExp(`\\.forEach\\(\\s*(?:function\\s*)?\\(?\\s*${cle}\\b`).exec(JS);
    if (fe) return viser(expressionAvant(JS, fe.index), prof + 1);
  }
  return { genre: 'inconnu', valeur: expr };
}

// 'direct' (la cible EST un champ temporel), 'englobant' (elle en contient un, ou c'est le document), null
function atteint(cible) {
  if (cible.genre === 'global') return 'englobant';
  if (cible.genre === 'inconnu') return null;
  let meilleur = null;
  const jetons = cible.genre === 'selecteur' ? {
    ids: [...cible.valeur.matchAll(/#([\w-]+)/g)].map(m => m[1]),
    classes: [...cible.valeur.matchAll(/\.([\w-]+)/g)].map(m => m[1]),
    noms: [...cible.valeur.matchAll(/\[name\s*[~|^$*]?=\s*['"]?([^\]'"]+)/g)].map(m => m[1]),
    types: [...cible.valeur.matchAll(/\[type\s*=\s*['"]?([\w-]+)/g)].map(m => m[1].toLowerCase()),
    balises: [...cible.valeur.replace(/\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?/g, ' ').matchAll(/(?:^|[\s,>+~])([a-z][a-z0-9-]*|\*)/gi)].map(m => m[1].toLowerCase()),
  } : { ids: [cible.valeur], classes: [], noms: [], types: [], balises: [] };
  for (const el of temporels) {
    const chaine = [];
    for (let p = el; p && p.tag !== '#root'; p = p.parent) chaine.push(p);
    const rang = [];   // 0 = le champ lui-même, > 0 = un ancêtre
    chaine.forEach((n, k) => {
      if (jetons.ids.includes(at(n, 'id'))) rang.push(k);
      if (at(n, 'class').split(/\s+/).some(c => c && jetons.classes.includes(c))) rang.push(k);
      if (k === 0 && jetons.noms.includes(at(n, 'name'))) rang.push(k);
      if (jetons.balises.includes('*') || jetons.balises.includes(n.tag)) {
        // une balise `input` qui précise un type ne vise que ce type
        if (k === 0 && n.tag === 'input' && jetons.types.length && !jetons.types.includes(typeDe(n))) return;
        rang.push(k);
      }
    });
    if (rang.length) { if (rang.includes(0)) return 'direct'; meilleur = 'englobant'; }
  }
  return meilleur;
}

if (temporels.length) {
  const nomsTemporels = temporels.flatMap(el => [at(el, 'id'), at(el, 'name')]).filter(Boolean);
  for (const m of JS.matchAll(/addEventListener\(\s*['"]keydown['"]/g)) {
    const ouvrante = JS.indexOf('(', m.index);
    const fermante = finAppel(JS, ouvrante);
    const appel = JS.slice(ouvrante, fermante < 0 ? ouvrante + 300 : fermante + 1);
    if (!/preventDefault\s*\(/.test(appel)) continue;
    const point = JS.lastIndexOf('.', m.index);
    const expr = expressionAvant(JS, point).replace(/\?$/, '');
    const cible = viser(expr);
    const portee = atteint(cible);
    if (cible.genre === 'inconnu') {
      add('avertissement', 'SA6',
        `un écouteur keydown (sur « ${expr || '?'} ») appelle preventDefault() mais sa cible ne se détermine pas sur le fichier : vérifier à la main qu'il ne vise pas un champ temporel (SA6 n'accuse pas sans relier l'écouteur au champ)`,
        'JS inline');
      continue;
    }
    if (!portee) continue;   // l'écouteur vise un autre composant : un preventDefault qui n'est pas celui d'un champ jugé
    const filtre = /\.target\b/.test(appel) && /(?:matches|closest|contains|tagName|nodeName|\.id\b|\.type\b|\.name\b|classList)/.test(appel);
    const nommeTemporel = TYPES_TEMPORELS.test(appel) || nomsTemporels.some(n => new RegExp(`['"#\\[=]\\s*${echapper(n)}\\b`).test(appel));
    if (portee === 'englobant' && filtre && !nommeTemporel) continue;   // filtré sur la cible de l'événement, et pas sur un champ temporel
    add('bloquant', 'SA6',
      `un écouteur keydown sur « ${expr} »${cible.valeur !== expr ? ` (${cible.valeur})` : ''} appelle preventDefault() alors que le document porte des champs temporels qu'il atteint : la frappe au clavier est confisquée (Tab n'ouvre rien, Échap ferme et le champ reste éditable)`,
      'JS inline');
  }
}

// ── Verdict ────────────────────────────────────────────────────────────────
if (toutesSaisies.length === 0) {
  NON_JUGE.push(`aucun champ de saisie dans le document : ${PLAGE_JOUEE} sans objet ici, jamais PASS par défaut sur un domaine absent`);
  // TF-2535 : « jamais PASS par défaut » se tient : une page sans champ n'a rien à juger, l'oracle rend SKIP exit 2 (aucun constat n'est
  // possible ici : SA1–SA8 naissent tous d'un champ). Le point d'entrée dit ce cas SANS OBJET, jamais un SKIP qui fait tomber l'agrégat.
  if (!jsonOnly) process.stderr.write('SKIP — aucun champ de saisie : rien n\'a été jugé\n');
  sortir('SKIP', 2);
}
const RANG = { bloquant: 0, majeur: 1, avertissement: 2, info: 3 };
F.sort((x, y) => RANG[x.sev] - RANG[y.sev]);
const durs = F.filter(f => f.sev === 'bloquant' || f.sev === 'majeur');
if (!jsonOnly) process.stderr.write(durs.length ? `FAIL — ${durs.length} écart(s) dur(s)\n` : `PASS — ${PLAGE_JOUEE} sans écart\n`);
if (durs.length) sortir('FAIL', 1);
sortir('PASS', 0);
