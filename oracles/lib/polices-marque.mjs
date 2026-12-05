// lib/polices-marque.mjs — LES POLICES DU DOSSIER DE MARQUE CONTRE LES RÈGLES C1-C2 DU SOCLE (TF-2889, lot du 05/12/2026).
//
// LE FAIT. Une direction Digit-AI a d'abord été construite sur le `tokens.css` du support HTML du dossier de marque (écrit le 11/09/2026,
// Roboto en titres et DM Sans en corps), alors que le socle `digit-ai-page-html` dit Montserrat et Inter depuis le 23/09/2026 (décision
// D-5 (a), règles C1 et C2 de `charte-et-tokens.md`). La critique d'implémentation rendait PASS sur la charte périmée : aucun contrôle ne
// comparait les deux sources. Celui-ci les compare, en recette, jeton à jeton.
//
// LA RÈGLE COMPARÉE. C1 : les titres sont en Montserrat (Roboto en premier repli). C2 : le corps est en Inter (DM Sans en premier repli).
// Le socle pose ces familles en PREMIÈRE de pile de `--head` et de `--sans` (boilerplate.html). Un dossier de marque qui nomme Roboto ou
// DM Sans en première famille dit une charte que le socle a retirée : Roboto et DM Sans restent des REPLIS licites, jamais des premières.
// Les jetons propres au dossier de marque (`--police-titre`, `--police-corps`) sont lus comme les rôles qu'ils portent (titre, corps).
//
// CE QUE CETTE LIB NE FAIT PAS. Elle ne corrige rien : le `tokens.css` du dossier de marque vit chez le produit `digit-ai-marketing`, où cette forge
// n'a aucun mandat d'écriture (D-246 en attente du porteur). Elle ne juge pas `--mono` (JetBrains Mono n'est ni C1 ni C2).

import { jetonsDe, nomDeFamille } from './feuilles.mjs';

/** Les jetons de police comparés, par rôle : celui du socle, et ses alias du dossier de marque. */
export const ROLES = [
  { role: 'titres (C1)', socle: '--head', alias: ['--police-titre'] },
  { role: 'corps (C2)', socle: '--sans', alias: ['--police-corps'] },
];

/** Le CSS d'une page : ses blocs <style>, ou le texte tel quel quand ce n'est pas une page. */
export function cssDe(texte) {
  const blocs = [...String(texte).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]);
  return blocs.length ? blocs.join('\n') : String(texte);
}

/** La première famille de chaque jeton de police d'un CSS : Map jeton → nom (casse conservée). */
export function premieresFamilles(css) {
  const out = new Map();
  for (const f of jetonsDe(css).familles) if (f.jeton && f.premier && !out.has(f.jeton)) out.set(f.jeton, f.nom);
  return out;
}

/**
 * @param {string} cssDossier  le CSS du dossier de marque
 * @param {string} cssSocle    le CSS du socle (boilerplate de digit-ai-page-html)
 * @returns {{ecarts:{jeton:string, role:string, dossier:string, socle:string}[], comparees:{jeton:string, role:string, famille:string}[], non_comparables:string[]}}
 */
export function comparerPolicesDeMarque(cssDossier, cssSocle) {
  const dossier = premieresFamilles(cssDossier), socle = premieresFamilles(cssSocle);
  const ecarts = [], comparees = [], non_comparables = [];
  for (const { role, socle: jetonSocle, alias } of ROLES) {
    const attendue = socle.get(jetonSocle);
    if (!attendue) { non_comparables.push(`${jetonSocle} (${role}) : le socle n'en déclare pas la première famille`); continue; }
    const portes = [jetonSocle, ...alias].filter(j => dossier.has(j));
    if (!portes.length) { non_comparables.push(`${jetonSocle} (${role}) : le dossier de marque ne déclare ni ${jetonSocle}${alias.length ? ` ni ${alias.join(', ')}` : ''}`); continue; }
    for (const jeton of portes) {
      const lue = dossier.get(jeton);
      if (nomDeFamille(lue) === nomDeFamille(attendue)) comparees.push({ jeton, role, famille: lue });
      else ecarts.push({ jeton, role, dossier: lue, socle: attendue });
    }
  }
  return { ecarts, comparees, non_comparables };
}
