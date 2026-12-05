// lib/feuilles-liees.mjs — SUIVRE LES FEUILLES LOCALES LIÉES PAR <link rel="stylesheet"> (TF-2810, TF-2811, lot du 05/12/2026).
//
// LE FAIT. Le 14/11/2026, au banc d'un run d'animation, `oracle-motion` n'a pas jugé l'animation d'une page qui charge sa feuille par
// `<link href="clip-05.css">` (il a fallu le rejouer sur la feuille seule), et `oracle-bascule` a déclaré B-T4 « palette sombre absente »
// alors que le bloc `[data-theme=dark]` vivait dans la feuille de jetons liée : un faux bloquant qui pousse à recopier les jetons dans
// chaque page. `css(html, racine)` (lib/html.mjs) ne lit que les blocs <style> et les attributs style : une feuille liée lui échappe.
//
// CE QUE FAIT CETTE LIB. Elle lit, à côté de la page (ou à la racine du site, cherchée en remontant l'arborescence), chaque feuille
// liée locale que la page n'a pas déjà intégrée en `<style data-origine>` (lib/rendre-autonome.mjs), et rend son texte. Une feuille
// qu'elle ne peut pas lire (adresse distante, fichier introuvable) est RENDUE dans `non_lues` avec sa raison : l'appelant la dit au
// non_juge, jamais une feuille qu'on n'a pas lue ne se compte comme une feuille vide. Aucun accès réseau, jamais.
//
// Les `@import` d'une feuille liée ne sont pas suivis : ils sont comptés dans `imports` pour que l'appelant le dise.

import fs from 'node:fs';
import { elements } from './html.mjs';
import { fichierDeFeuille } from './feuilles.mjs';

/**
 * @param {string} html     la page (texte brut)
 * @param {object} racine   son arbre (lib/html.mjs parse)
 * @param {{dossier:string}} o  dossier de la page : relatif au fichier jugé, ou à son original quand le fichier jugé est une copie
 * @returns {{css:string, lues:{ref:string,fichier:string}[], non_lues:{ref:string,raison:string}[], imports:string[]}}
 */
export function feuillesLiees(html, racine, { dossier }) {
  const lues = []; const non_lues = []; const imports = [];
  let css = '';
  const integrees = new Set([...String(html).matchAll(/<style\b[^>]*\bdata-origine\s*=\s*["']([^"']+)["']/gi)].map(m => m[1].replace(/&quot;/g, '"')));
  const vues = new Set();
  for (const el of elements(racine, 'link')) {
    if (!/\bstylesheet\b/i.test(el.attrs.rel || '') || !el.attrs.href) continue;
    const ref = String(el.attrs.href).trim();
    if (!ref || ref.startsWith('#') || /^data:/i.test(ref) || integrees.has(ref) || vues.has(ref)) continue;
    vues.add(ref);
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) { non_lues.push({ ref, raison: 'adresse distante ou à schéma : aucun accès réseau, feuille non lue' }); continue; }
    const f = fichierDeFeuille(ref, dossier);
    if (!f) { non_lues.push({ ref, raison: 'introuvable à côté de la page' }); continue; }
    let texte;
    try { texte = fs.readFileSync(f, 'utf8'); } catch (e) { non_lues.push({ ref, raison: `illisible (${String(e.message || e).split('\n')[0]})` }); continue; }
    if (/@import\b/i.test(texte.replace(/\/\*[\s\S]*?\*\//g, ' '))) imports.push(ref);
    css += '\n' + texte;
    lues.push({ ref, fichier: f });
  }
  return { css, lues, non_lues, imports };
}
