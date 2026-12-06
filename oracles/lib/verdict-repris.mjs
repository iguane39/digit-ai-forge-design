// lib/verdict-repris.mjs — UN PASS DONT L'EMPREINTE N'A PAS BOUGÉ NE SE REJUGE PAS (TF-3000, lot du 06/12/2026).
//
// LE FAIT (rapporté par Produit-82, non rejoué ici). Les contrôles d'écran rejouaient 18 écrans à chaque passe de correction, même ceux
// qu'aucune correction n'avait touchés : minutes de rendu par écran sous charge, pour retrouver le PASS de la veille.
//
// CE QUE FAIT CETTE LIB. Elle calcule l'EMPREINTE d'un jugement, et garde, par identité de page, le DERNIER verdict rendu avec son empreinte.
// L'empreinte réunit :
//   · le contenu de la page jugée (après intégration de ses ressources, si elle a eu lieu) ;
//   · les feuilles de style et les scripts LOCAUX qu'elle charge (et les @import locaux des feuilles), lus sur disque : une ressource
//     absente est une valeur (« ABSENT »), son apparition change l'empreinte ;
//   · les fichiers que les options de la commande désignent (--tokens, --composition, --charte, …) et la déclaration voisine
//     valeurs-derivees.json, par leur CONTENU ;
//   · pour chaque --instance servie par une adresse : la page servie et ses feuilles et scripts de même origine, lus à la boucle locale ;
//   · la VERSION DES ORACLES, par le contenu du dossier oracles/ (hors fixtures et self-tests) et de corpus/ : un arbre modifié non commité
//     change l'empreinte, ce que le seul sha du commit ne dit pas ; sous --rendu, render_page.py et oracle-a11y.py y entrent aussi ;
//   · les options de la commande.
//
// RÈGLES. Seul un PASS se reprend : un FAIL ou un SKIP efface l'entrée de la page (le dernier verdict n'est plus un PASS) et ne se reprend
// jamais. Une empreinte qu'on ne peut pas établir en entier (instance illisible, maquette servie par adresse) ÉCARTE le cache : le jugement
// est rendu en entier et le dit. Le cache est un dossier du poste (FORGE_DESIGN_CACHE : un dossier, ou `off` pour le couper), jamais le
// dépôt du produit. Ce que l'empreinte ne couvre PAS se dit au non_juge : les données qu'une instance sert par API, l'interpréteur et le
// navigateur du rendu.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { parse, elements } from './html.mjs';
import { fichierDeFeuille } from './feuilles.mjs';
import { lirePageServie, estHoteLocal } from './lire-page-servie.mjs';
import { trouverDeclaration } from './declaration-valeurs.mjs';

const SCHEMA = 'digit-ai/verdict-repris@1';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const REF_LOCALE = ref => ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
const MAX_RESSOURCES_SERVIES = 30;
const JETON_CIBLE = '{{CIBLE-DU-JUGEMENT}}';

/** Le dossier du cache, ou null quand il est coupé (`FORGE_DESIGN_CACHE=off`, `0`, `non`). */
export function dossierDuCache(env = process.env) {
  const v = String(env.FORGE_DESIGN_CACHE ?? '').trim();
  if (/^(?:off|0|non|false)$/i.test(v)) return null;
  return v || path.join(os.tmpdir(), 'forge-design-verdicts');
}

// ── la version des oracles : le contenu, pas le seul commit ─────────────────────────────────────────────────────────────
const IGNORES = new Set(['fixtures', 'node_modules', '__pycache__', '.git']);
const DOSSIERS_DU_CODE = ['oracles', 'corpus', 'skills', 'scripts'];
function lister(dossier, base = dossier) {
  const out = [];
  let entrees = [];
  try { entrees = fs.readdirSync(dossier, { withFileTypes: true }); } catch { return out; }
  for (const e of entrees.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (IGNORES.has(e.name)) continue;
    const p = path.join(dossier, e.name);
    if (e.isDirectory()) out.push(...lister(p, base));
    else if (e.isFile() && !/^self-test.*\.mjs$/.test(e.name) && !/\.pyc$/.test(e.name)) out.push(p);
  }
  return out;
}
const memo = new Map();
/** L'empreinte du code qui rend un verdict : oracles/ (hors fixtures et self-tests), corpus/, skills/ et scripts/ de la forge, plus les fichiers `en_plus`. */
export function empreinteDesOracles(racine, enPlus = []) {
  const cle = `${racine}|${enPlus.join('|')}`;
  if (memo.has(cle)) return memo.get(cle);
  const h = crypto.createHash('sha256');
  let n = 0;
  // oracles/ (les juges et lib/), corpus/ (la grille, les règles lues), skills/ et scripts/ (les oracles les importent : color.mjs, motion.js, generer-tokens-css.mjs)
  for (const f of [...DOSSIERS_DU_CODE.flatMap(d => lister(path.join(racine, d))), ...enPlus.filter(Boolean)]) {
    let contenu;
    try { contenu = fs.readFileSync(f); } catch { contenu = Buffer.from('ABSENT'); }
    h.update(`${path.relative(racine, f).replace(/\\/g, '/')}\0${sha(contenu)}\n`); n++;
  }
  const r = { sha: h.digest('hex'), fichiers: n };
  memo.set(cle, r);
  return r;
}

// ── les ressources locales d'une page ──────────────────────────────────────────────────────────────────────────────────
function shaFichier(f) { try { return sha(fs.readFileSync(f)); } catch { return 'ILLISIBLE'; } }

/** Feuilles et scripts locaux de la page (et @import locaux des feuilles), { ref: sha | 'ABSENT' }. */
export function ressourcesLocales(html, dossier) {
  const out = {};
  const racine = parse(html);
  const refs = [
    ...elements(racine, 'link').filter(el => /\bstylesheet\b/i.test(el.attrs.rel || '')).map(el => el.attrs.href),
    ...elements(racine, 'script').map(el => el.attrs.src),
  ].map(r => (r ? String(r).trim() : '')).filter(REF_LOCALE);
  const suivre = (ref, dossierDe, profondeur) => {
    const cle = ref;
    if (cle in out) return;
    const f = fichierDeFeuille(ref, dossierDe);
    if (!f) { out[cle] = 'ABSENT'; return; }
    out[cle] = shaFichier(f);
    if (profondeur < 4 && /\.css$/i.test(f)) {
      let texte = ''; try { texte = fs.readFileSync(f, 'utf8'); } catch { return; }
      for (const m of texte.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)) {
        if (REF_LOCALE(m[1])) suivre(path.relative(dossier, path.resolve(path.dirname(f), m[1])).replace(/\\/g, '/'), dossier, profondeur + 1);
      }
    }
  };
  for (const ref of refs) suivre(ref, dossier, 0);
  return out;
}

// ── une instance servie : la page et ses ressources de même origine ────────────────────────────────────────────────────
async function empreinteInstance(url, { certificatLocal, etatConnexion }) {
  const lire = async u => {
    const r = await lirePageServie(u, { certificatLocal, etatConnexion, delai: 15000, fermer: true });
    if (!r.ok) throw new Error(`statut ${r.status}`);
    return r.text();
  };
  const html = await lire(url);
  const parts = { page: sha(html) };
  const racine = parse(html);
  const refs = [...new Set([
    ...elements(racine, 'link').filter(el => /\bstylesheet\b/i.test(el.attrs.rel || '')).map(el => el.attrs.href),
    ...elements(racine, 'script').map(el => el.attrs.src),
  ].map(r => (r ? String(r).trim() : '')).filter(r => r && !/^(?:data|blob|javascript|mailto):/i.test(r) && !r.startsWith('#')))];
  let lues = 0;
  for (const ref of refs) {
    let u; try { u = new URL(ref, url); } catch { continue; }
    if (u.origin !== new URL(url).origin) continue; // un hôte tiers n'est jamais lu
    if (++lues > MAX_RESSOURCES_SERVIES) throw new Error(`plus de ${MAX_RESSOURCES_SERVIES} ressources de même origine`);
    parts[u.pathname + u.search] = sha(await lire(u.href));
  }
  return parts;
}

/**
 * L'empreinte d'un jugement.
 * @returns {Promise<{ecartee:string|null, sha:string|null, composants:object}>} `ecartee` : la raison pour laquelle aucune empreinte n'a pu être établie (le cache ne joue pas).
 */
export async function empreinteDuJugement({ html, cible, dossierPage, args, racine, instances = [], certificatLocal = false, etatConnexion = null, outillageRendu = null, rendu = false }) {
  const composants = {};
  composants.page = sha(html);
  composants.ressources = ressourcesLocales(html, dossierPage);
  composants.oracles = empreinteDesOracles(racine, rendu && outillageRendu ? [outillageRendu.renderPage, outillageRendu.oracleA11y] : []).sha;
  if (/COMPOSANT-EMBARQUE:DEBUT/.test(html)) {
    const skills = process.env.FORGE_SKILLS_INSTALLES || (process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, 'skills') : path.join(os.homedir(), '.claude', 'skills'));
    const sources = new Set(['digit-ai-page-html/assets', ...[...html.matchAll(/COMPOSANT-EMBARQUE:DEBUT\s+[A-Za-z0-9._-]+\s+socle=([A-Za-z0-9._/-]+)/g)].map(m => m[1])]);
    composants.socle = Object.fromEntries([...sources].sort().map(s => [s, sha([...lister(path.join(skills, s)).map(f => `${path.basename(f)}:${shaFichier(f)}`)].join('\n'))]));
  }
  // les options : leur texte (sans la cible, sans les deux options du cache) et le contenu des fichiers qu'elles désignent
  const options = [];
  const fichiers = {};
  const cibleAbs = cible ? path.resolve(cible) : null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json-only' || a === '--rejuger') continue;
    if (a === cible && !a.startsWith('--')) continue;
    options.push(a);
    const sansAncre = a.replace(/#.*$/, '');
    if (!a.startsWith('--') && !/^https?:/i.test(a) && fs.existsSync(sansAncre) && fs.statSync(sansAncre).isFile() && path.resolve(sansAncre) !== cibleAbs) fichiers[a] = shaFichier(sansAncre);
  }
  composants.options = options;
  if (Object.keys(fichiers).length) composants.fichiers_des_options = fichiers;
  const declaration = cible ? trouverDeclaration(cible) : null;
  if (declaration) composants.declaration_valeurs = shaFichier(declaration);
  // ce que l'empreinte ne peut pas établir en entier écarte le cache
  const urlMaquette = args.some((a, i) => args[i - 1] === '--fidele-a' && /^https?:/i.test(a));
  if (urlMaquette) return { ecartee: 'une maquette donnée par adresse (--fidele-a <url>) n\'est pas lue par l\'empreinte', sha: null, composants };
  composants.instances = {};
  for (const inst of instances) {
    if (!/^https?:\/\//i.test(inst)) continue; // un fichier d'instance est déjà dans fichiers_des_options
    if (!estHoteLocal(inst)) return { ecartee: `instance ${inst} d'un hôte non local : jamais lue`, sha: null, composants };
    try { composants.instances[inst] = await empreinteInstance(inst, { certificatLocal, etatConnexion }); } catch (e) {
      return { ecartee: `instance ${inst} illisible pour l'empreinte (${String((e && e.message) || e).split('\n')[0]})`, sha: null, composants };
    }
  }
  return { ecartee: null, sha: sha(JSON.stringify(composants)), composants };
}

// ── le dernier verdict d'une identité de page ──────────────────────────────────────────────────────────────────────────
/** L'identité d'une page : son chemin, sauf la copie temporaire du mode --site (l'adresse servie la porte) ; plus ses instances. */
export function identiteDePage(cible, instances, pageDeSite = '') {
  const copieDeSite = /^forge-design-site-/.test(path.basename(path.dirname(path.resolve(cible))));
  return [copieDeSite ? `site:${pageDeSite}` : path.resolve(cible).replace(/\\/g, '/').toLowerCase(), ...instances].join('|');
}
const fichierDeLentree = (dossier, identite) => path.join(dossier, `${sha(identite).slice(0, 24)}.json`);

export function lireEntree(dossier, identite) {
  try {
    const e = JSON.parse(fs.readFileSync(fichierDeLentree(dossier, identite), 'utf8'));
    return e && e.schema === SCHEMA ? e : null;
  } catch { return null; }
}

/** Ce qui a changé entre deux jeux de composants, nommé (page, feuille, option, oracles…) : de quoi dire POURQUOI une page est rejugée. */
export function composantsChanges(avant, apres) {
  const dit = [];
  if (!avant) return dit;
  if (avant.page !== apres.page) dit.push('contenu de la page');
  for (const k of new Set([...Object.keys(avant.ressources || {}), ...Object.keys(apres.ressources || {})])) {
    if ((avant.ressources || {})[k] !== (apres.ressources || {})[k]) dit.push(`ressource liée ${k}`);
  }
  if (avant.oracles !== apres.oracles) dit.push('version des oracles');
  if (JSON.stringify(avant.options) !== JSON.stringify(apres.options)) dit.push('options de la commande');
  if (JSON.stringify(avant.fichiers_des_options || {}) !== JSON.stringify(apres.fichiers_des_options || {})) dit.push('fichier désigné par une option');
  if (JSON.stringify(avant.instances || {}) !== JSON.stringify(apres.instances || {})) dit.push('page servie par l\'instance ou ses ressources');
  for (const k of ['socle', 'declaration_valeurs']) if (JSON.stringify(avant[k] || null) !== JSON.stringify(apres[k] || null)) dit.push(k === 'socle' ? 'source du socle installé' : 'déclaration valeurs-derivees.json');
  return dit;
}

/** Ecrit le dernier verdict de la page : un PASS garde sa sortie (reprenable), tout autre verdict EFFACE la reprise. Silencieux si le dossier est illisible. */
export function ecrireEntree(dossier, identite, { verdict, empreinte, composants, sortie, cible }) {
  try {
    fs.mkdirSync(dossier, { recursive: true });
    const jeton = s => JSON.stringify(s).slice(1, -1);
    const corps = verdict === 'PASS' && sortie
      ? { sortie: JSON.parse(cible ? JSON.stringify(sortie).split(jeton(cible)).join(JETON_CIBLE) : JSON.stringify(sortie)) }
      : {};
    const f = fichierDeLentree(dossier, identite);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ schema: SCHEMA, identite, date: new Date().toISOString(), verdict, empreinte, composants, ...corps }), 'utf8');
    fs.renameSync(tmp, f);
  } catch { /* un cache qui ne s'écrit pas ne change aucun verdict */ }
}

/** La sortie reprise, avec la cible actuelle à la place du jeton. */
export function sortieReprise(entree, cible) {
  const jeton = s => JSON.stringify(s).slice(1, -1);
  return JSON.parse(JSON.stringify(entree.sortie).split(JETON_CIBLE).join(cible ? jeton(cible) : ''));
}
