// lib/rendre-autonome.mjs — RENDRE AUTONOME UNE PAGE CAPTURÉE D'UNE INSTANCE SERVIE (TF-2309, lot Produit-81 du 09/11/2026).
//
// LE FAIT. Une page capturée d'une instance servie garde ses feuilles de style et ses scripts en ressources externes
// (`<link rel="stylesheet" href="/assets/app.css">`, `<script src="/assets/app.js">`). Posée en fichier, elle ne les retrouve
// plus : les oracles statiques lisent une page sans CSS ni script (oracle-tokens rend FAIL sur une page conforme) et
// render_page.py rend une copie aux liens cassés (un débordement factice de 737 px à 390 px). Le produit contournait par un
// script d'intégration écrit chez lui, avant chaque passe.
//
// CE QUE FAIT CETTE LIB. Elle remplace chaque feuille de style liée par un `<style data-origine="…">` et chaque script lié par
// un `<script data-origine="…">`, avec le contenu lu SOIT dans le fichier voisin de la page (quand il existe), SOIT à
// l'origine servie, quand l'appelant en donne une (`--origine`, ou un `<base href>` absolu, ou une adresse absolue de boucle
// locale dans la page). Elle ne touche à rien quand aucune ressource n'est à aller chercher : une page déjà autonome, ou dont
// les liens se résolvent sur le disque, repart octet pour octet.
//
// LA BORNE. Aucun accès réseau vers un tiers : seules les adresses de la boucle locale (localhost, 127.0.0.1, ::1) sont lues,
// une redirection n'est pas suivie, et une ressource d'un autre hôte est listée « non intégrée », jamais lue. Les images, les
// `@import` et les imports relatifs d'un module ne sont pas intégrés : dits au non_juge par l'appelant.
//
// TF-3089 (RT-149 de Produit-82, 05/12/2026) — LES POLICES DÉCLARÉES PAR LA PAGE SUIVENT LA COPIE. Une copie posée en fichier ne
// recharge pas une police servie : le navigateur refuse `@font-face` d'une origine http depuis un document `file://` (face en
// erreur), et la mesure se fait en police de repli. Mesuré le 06/12/2026 sur une page d'essai : un en-tête de 240 px sur la page
// servie, 102,8 px dans la copie. Ici, chaque `url()` d'un `@font-face` (feuille intégrée ou `<style>` de la page) qui se résout
// à la boucle locale est lu en octets et posé en `data:` — dans `htmlRendu`, la copie que le RENDU mesure ; `html`, que lisent les
// oracles statiques, reste sans ces blobs. Une police d'un hôte tiers, illisible ou trop lourde reste liée et est listée dans
// `polices.non_integrees` : l'appelant dit alors que la mesure est faite en police de repli.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { estHoteLocal, lirePageServie } from './lire-page-servie.mjs';

const TAILLE_MAX = 5_000_000;
// TF-3089 : une police se lit en octets ; une face au-delà de 3 Mo, ou un total au-delà de 12 Mo de polices, n'est pas intégré (dit, jamais tu).
const TAILLE_POLICE_MAX = 3_000_000;
const TAILLE_POLICES_TOTAL = 12_000_000;
const MIME_POLICE = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };

/** Valeur d'un attribut d'une balise ouvrante, ou null. */
function attribut(balise, nom) {
  const m = new RegExp(`\\s${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(balise);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** Retire un attribut (avec sa valeur) d'une balise ouvrante. */
function sansAttribut(balise, nom) {
  return balise.replace(new RegExp(`\\s${nom}(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?`, 'gi'), '');
}

/** Lecture par défaut d'une ressource de la boucle locale : pas de redirection suivie, taille bornée. */
export async function lireRessourceLocale(url, { certificatLocal = false, fermer = false, binaire = false } = {}) {
  if (!estHoteLocal(url)) throw new Error('hôte non local : aucun accès réseau vers un tiers');
  const rep = (/^https:/i.test(url) && certificatLocal)
    ? await lirePageServie(url, { certificatLocal: true })
    : await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...(fermer ? { headers: { Connection: 'close' } } : {}) });
  if (rep.status >= 300 && rep.status < 400) throw new Error(`redirection non suivie (HTTP ${rep.status})`);
  if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
  if (binaire) {
    const octets = Buffer.from(await rep.arrayBuffer());
    if (octets.length > TAILLE_POLICE_MAX) throw new Error(`ressource de ${octets.length} octets, au-delà de ${TAILLE_POLICE_MAX}`);
    return octets;
  }
  const texte = await rep.text();
  if (texte.length > TAILLE_MAX) throw new Error(`ressource de plus de ${TAILLE_MAX} caractères`);
  return texte;
}

/** Le fichier local d'une référence relative ou « racine du site » ; la racine du site se cherche en remontant. */
function fichierLocal(ref, dossier) {
  const chemin = decodeURIComponent(ref.split(/[?#]/)[0]);
  if (!chemin) return null;
  if (chemin.startsWith('/')) {
    for (let d = path.resolve(dossier); ; d = path.dirname(d)) {
      const f = path.join(d, chemin);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
      if (path.dirname(d) === d) return null;
    }
  }
  const f = path.resolve(dossier, chemin);
  return fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}

/** Les url(…) relatifs d'une feuille deviennent absolus : la feuille quitte son dossier, ses polices et images la suivent. */
function absolutiserUrls(css, base) {
  return css.replace(/url\(\s*(["']?)([^)"']+)\1\s*\)/gi, (tout, q, ref) => {
    if (/^(?:data:|#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref.trim())) return tout;
    try { return `url(${q}${new URL(ref.trim(), base).href}${q})`; } catch { return tout; }
  });
}

/**
 * TF-3089 — pose en `data:` les polices que déclarent les `@font-face` des `<style>` du document (feuilles déjà intégrées comprises).
 * Une adresse relative se résout contre `base` (sans base, elle n'est pas résoluble et reste telle quelle) ; seule la boucle locale est lue.
 * `polices` (entrée-sortie) reçoit `integrees` ({ref, octets}) et `non_integrees` ({ref, raison}).
 * @returns {Promise<string>} le document avec ses polices intégrées, ou le même texte quand rien n'est à intégrer
 */
async function integrerPolices(html, { base, dossier, lire }, polices) {
  const motifUrl = /url\(\s*(["']?)([^)"']+)\1\s*\)/gi;
  const motifFace = /@font-face\s*\{[^}]*\}/gi;
  const blocs = [...html.matchAll(/<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style>/gi)].filter(m => !m[0].startsWith('<!--'));
  const absolues = new Map(); // adresse écrite -> adresse absolue
  for (const b of blocs) {
    for (const face of b[0].matchAll(motifFace)) {
      for (const u of face[0].matchAll(motifUrl)) {
        const ref = u[2].trim();
        if (/^(?:data:|#)/i.test(ref) || absolues.has(ref)) continue;
        // Une adresse relative qui se résout à côté de la page reste sur le disque, comme une feuille liée voisine : hors de ce correctif.
        if (!/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(ref) && fichierLocal(ref, dossier)) continue;
        try { absolues.set(ref, new URL(ref, base || undefined).href); } catch { /* relative sans base : non résoluble, laissée telle quelle */ }
      }
    }
  }
  const donnees = new Map(); // adresse absolue -> data:
  let total = 0;
  for (const url of new Set(absolues.values())) {
    const non = raison => polices.non_integrees.push({ ref: url, raison });
    if (!/^https?:/i.test(url)) { non('police d\'un fichier local, non lue : la copie de rendu n\'est pas posée à côté d\'elle'); continue; }
    if (!estHoteLocal(url)) { non('hôte non local : aucun accès réseau vers un tiers, police laissée liée'); continue; }
    let octets;
    try {
      const lu = await lire(url, { binaire: true });
      octets = Buffer.isBuffer(lu) ? lu : Buffer.from(String(lu));
    } catch (e) { non(`lecture impossible (${String(e.message || e).split('\n')[0]})`); continue; }
    if (octets.length > TAILLE_POLICE_MAX) { non(`police de ${octets.length} octets, au-delà de ${TAILLE_POLICE_MAX}`); continue; }
    if (total + octets.length > TAILLE_POLICES_TOTAL) { non(`volume de polices intégrées déjà de ${total} octets, ${octets.length} de plus dépasseraient ${TAILLE_POLICES_TOTAL}`); continue; }
    total += octets.length;
    const extension = path.extname(new URL(url).pathname).toLowerCase();
    donnees.set(url, `data:${MIME_POLICE[extension] || 'application/octet-stream'};base64,${octets.toString('base64')}`);
    polices.integrees.push({ ref: url, octets: octets.length });
  }
  if (!donnees.size) return html;
  let sortie = html;
  for (const b of [...blocs].reverse()) {
    const neuf = b[0].replace(motifFace, face => face.replace(motifUrl, (tout, q, ref) => {
      const d = donnees.get(absolues.get(ref.trim()));
      return d ? `url(${q}${d}${q})` : tout;
    }));
    if (neuf !== b[0]) sortie = sortie.slice(0, b.index) + neuf + sortie.slice(b.index + b[0].length);
  }
  return sortie;
}

/**
 * @param {string} html            la page capturée
 * @param {{dossier:string, origine?:string|null, lire?:Function, certificatLocal?:boolean, polices?:boolean}} o
 *        dossier : celui de la page (résolution des liens relatifs) ; origine : adresse servie de la boucle locale ;
 *        lire(url) : lecture d'une ressource (injectable, par défaut lireRessourceLocale) ;
 *        polices : lit aussi les polices des @font-face pour en poser la copie `htmlRendu` (TF-3089) ; faux par défaut, les juges statiques n'en ont pas l'usage.
 * @returns {Promise<{html:string, htmlRendu:string, polices:{integrees:object[], non_integrees:object[]}, declenche:boolean, integrees:object[], non_integrees:object[], notes:string[]}>}
 *          `html` : la page autonome que lisent les oracles statiques ; `htmlRendu` : la même, avec les polices lues à la boucle locale posées
 *          en `data:` (TF-3089), la copie que le rendu mesure — le même texte quand aucune police n'est à intégrer.
 */
export async function rendreAutonome(html, { dossier, origine = null, lire = null, certificatLocal = false, polices = false } = {}) {
  const lireRessource = lire || ((u, o) => lireRessourceLocale(u, { certificatLocal, ...o }));
  const resultat = { html, htmlRendu: html, declenche: false, integrees: [], non_integrees: [], notes: [], polices: { integrees: [], non_integrees: [] } };

  // Base de résolution : <base href> (absolu ou relatif à l'origine), sinon l'origine elle-même.
  const baseHtml = (/<base\b[^>]*>/i.exec(html.replace(/<!--[\s\S]*?-->/g, '')) || [])[0];
  const baseHref = baseHtml ? attribut(baseHtml, 'href') : null;
  let base = null;
  try { base = baseHref ? new URL(baseHref, origine || undefined).href : (origine || null); } catch { base = origine || null; }

  // Les ressources liées, hors commentaires.
  const motif = /<!--[\s\S]*?-->|<link\b[^>]*>|<script\b[^>]*>\s*<\/script>/gi;
  const trouvees = [];
  for (const m of html.matchAll(motif)) {
    const balise = m[0];
    if (balise.startsWith('<!--')) continue;
    const feuille = /^<link/i.test(balise);
    if (feuille && !/\bstylesheet\b/i.test(attribut(balise, 'rel') || '')) continue;
    const ref = (attribut(balise, feuille ? 'href' : 'src') || '').trim();
    if (!ref || ref.startsWith('#') || /^(?:data|blob|javascript):/i.test(ref)) continue;
    trouvees.push({ debut: m.index, fin: m.index + balise.length, balise, ref, type: feuille ? 'style' : 'script' });
  }

  // Où chaque ressource se lit : un fichier voisin, l'origine servie, ou nulle part (et pourquoi).
  const aLire = [];
  for (const t of trouvees) {
    const absolue = /^(?:https?:)?\/\//i.test(t.ref);
    if (absolue) {
      const url = t.ref.startsWith('//') ? `http:${t.ref}` : t.ref;
      if (estHoteLocal(url)) t.source = { genre: 'origine', url };
      else t.refus = 'hôte non local : aucun accès réseau vers un tiers, ressource laissée liée';
    } else {
      // Une adresse « racine du site » (/assets/app.css) est celle de l'instance servie : avec une origine, c'est elle qui fait
      // foi, pas un fichier de même chemin trouvé en remontant l'arborescence (la source du produit n'est pas le servi).
      const f = (t.ref.startsWith('/') && base) ? null : fichierLocal(t.ref, dossier);
      if (f) t.source = { genre: 'fichier', fichier: f };
      else if (base) {
        try {
          const url = new URL(t.ref, base).href;
          if (estHoteLocal(url)) t.source = { genre: 'origine', url };
          else t.refus = 'hôte non local : aucun accès réseau vers un tiers, ressource laissée liée';
        } catch { t.refus = 'adresse illisible'; }
      } else t.refus = 'introuvable à côté de la page et aucune origine donnée (--origine <url de la boucle locale>)';
    }
    if (t.source && t.source.genre === 'origine') aLire.push(t);
  }

  // Rien à aller chercher à l'origine : la page repart telle quelle, mais ce qui reste lié sans source est dit.
  if (!aLire.length) {
    for (const t of trouvees) if (t.refus && !/tiers/.test(t.refus)) resultat.non_integrees.push({ type: t.type, ref: t.ref, raison: t.refus });
    if (polices) resultat.htmlRendu = await integrerPolices(html, { base, dossier, lire: lireRessource }, resultat.polices);
    return resultat;
  }

  // Lecture, puis remplacement de la fin vers le début (les positions restent valables).
  resultat.declenche = true;
  for (const t of trouvees) {
    if (!t.source) { resultat.non_integrees.push({ type: t.type, ref: t.ref, raison: t.refus }); continue; }
    let texte; let urlBase;
    try {
      if (t.source.genre === 'fichier') { texte = fs.readFileSync(t.source.fichier, 'utf8'); urlBase = pathToFileURL(t.source.fichier).href; }
      else { texte = await lireRessource(t.source.url); urlBase = t.source.url; }
    } catch (e) {
      resultat.non_integrees.push({ type: t.type, ref: t.ref, raison: `lecture impossible (${String(e.message || e).split('\n')[0]})` });
      continue;
    }
    t.texte = texte; t.urlBase = urlBase;
    resultat.integrees.push({ type: t.type, ref: t.ref, source: t.source.genre === 'fichier' ? 'fichier voisin' : t.source.url, caracteres: texte.length });
    if (t.type === 'style' && /@import\b/i.test(texte)) resultat.notes.push(`${t.ref} : @import non suivi`);
    if (t.type === 'script' && /\bimport\s[^;]*\bfrom\s*['"]\.{0,2}\//.test(texte)) resultat.notes.push(`${t.ref} : import relatif d'un module non suivi`);
  }
  let sortie = html;
  for (const t of [...trouvees].reverse()) {
    if (t.texte === undefined) continue;
    let remplacement;
    if (t.type === 'style') {
      const media = attribut(t.balise, 'media');
      remplacement = `<style data-origine="${t.ref.replace(/"/g, '&quot;')}"${media ? ` media="${media}"` : ''}>\n${absolutiserUrls(t.texte, t.urlBase)}\n</style>`;
    } else {
      let ouvrante = /^<script\b[^>]*>/i.exec(t.balise)[0];
      for (const a of ['src', 'integrity', 'crossorigin']) ouvrante = sansAttribut(ouvrante, a);
      remplacement = ouvrante.replace(/^<script\b/i, `<script data-origine="${t.ref.replace(/"/g, '&quot;')}"`)
        + `\n${t.texte.replace(/<\/script/gi, '<\\/script')}\n</script>`;
    }
    sortie = sortie.slice(0, t.debut) + remplacement + sortie.slice(t.fin);
  }
  resultat.html = sortie;
  if (polices) resultat.htmlRendu = await integrerPolices(sortie, { base, dossier, lire: lireRessource }, resultat.polices);
  return resultat;
}
