// lib/version-oracles.mjs — LE VERDICT DIT QUELS ORACLES L'ONT RENDU, ET SE COMPARE AU PRÉCÉDENT (TF-2818, lot du 05/12/2026).
//
// LE FAIT. Le 14/11/2026, au milieu d'une batterie de rendus, les oracles de la forge ont changé (commit 903d524, 18:40) : oracle-saisie est
// passé de PASS à SANS OBJET sur la MÊME page. Les deux verdicts ne portaient aucune trace de la version des oracles : rien ne disait si
// l'écart venait de la page ou des juges, et les deux ne se comparaient pas.
//
// CE QUE FAIT CETTE LIB. `versionDesOracles(racine)` lit le commit du dépôt de la forge (git, jamais le réseau) et dit si les oracles
// sont modifiés par rapport à lui : le sha seul ne reproduit pas un verdict joué sur un arbre modifié. Hors dépôt git (copie installée),
// le sha est null et la raison est dite : jamais un sha inventé. `comparerVerdicts(precedent, courant)` rend les oracles dont le verdict
// a changé (PASS, FAIL, SKIP, ou SANS OBJET dit au non_juge) et, quand les deux shas se connaissent et diffèrent, les commits d'oracles qui
// les séparent : un écart de verdict se lit alors contre le changement des juges avant de se lire contre la page.

import path from 'node:path';
import { spawnSync } from 'node:child_process';

const git = (racine, ...args) => spawnSync('git', ['-C', racine, ...args], { encoding: 'utf8', timeout: 10000, windowsHide: true });
const memeChemin = (a, b) => path.resolve(a).replace(/\\/g, '/').toLowerCase() === path.resolve(b).replace(/\\/g, '/').toLowerCase();

/**
 * @param {string} racine  la racine de la forge design (le dossier qui porte `oracles/`)
 * @returns {{sha:string|null, modifie:boolean|null, date:string|null, source:string}}
 */
export function versionDesOracles(racine) {
  try {
    const haut = git(racine, 'rev-parse', '--show-toplevel');
    if (haut.error || haut.status !== 0 || !memeChemin(haut.stdout.trim(), racine)) {
      return { sha: null, modifie: null, date: null, source: 'racine de forge hors dépôt git (copie installée) : version des oracles non lisible, jamais inventée' };
    }
    const tete = git(racine, 'rev-parse', '--short=10', 'HEAD');
    if (tete.error || tete.status !== 0) return { sha: null, modifie: null, date: null, source: 'dépôt git sans commit lisible' };
    const etat = git(racine, 'status', '--porcelain', '--', 'oracles');
    const date = git(racine, 'log', '-1', '--format=%cI', 'HEAD');
    return {
      sha: tete.stdout.trim(),
      modifie: etat.status === 0 ? etat.stdout.trim().length > 0 : null,
      date: date.status === 0 ? date.stdout.trim() : null,
      source: 'git rev-parse --short=10 HEAD du dépôt de la forge ; modifie = oracles/ diffère de ce commit',
    };
  } catch (e) {
    return { sha: null, modifie: null, date: null, source: `lecture impossible (${String((e && e.message) || e).split('\n')[0]})` };
  }
}

/** Le verdict de chaque juge d'un verdict de run-oracles-design : celui des `oracles[]`, ou SANS OBJET quand le non_juge le dit. */
export function verdictsParJuge(verdict) {
  const out = new Map();
  for (const o of (verdict && verdict.oracles) || []) if (o && o.oracle) out.set(o.oracle, o.verdict);
  for (const ligne of (verdict && verdict.non_juge) || []) {
    const m = /^(oracle-[\w-]+) : SANS OBJET/.exec(String(ligne));
    if (m && !out.has(m[1])) out.set(m[1], 'SANS OBJET');
  }
  return out;
}

/**
 * @param {object} precedent  un verdict de run-oracles-design lu d'un fichier
 * @param {object} courant    le verdict qui se rend
 * @param {string} [racine]   la racine de la forge, pour lister les commits d'oracles entre deux shas
 */
export function comparerVerdicts(precedent, courant, racine = null) {
  const avantSha = precedent && precedent.version_oracles ? precedent.version_oracles.sha : null;
  const apresSha = courant && courant.version_oracles ? courant.version_oracles.sha : null;
  const avant = verdictsParJuge(precedent), apres = verdictsParJuge(courant);
  const changements = [];
  for (const nom of new Set([...avant.keys(), ...apres.keys()])) {
    const a = avant.get(nom) || 'absent', b = apres.get(nom) || 'absent';
    if (a !== b) changements.push({ oracle: nom, avant: a, apres: b });
  }
  const r = {
    sha_precedent: avantSha || null, sha_courant: apresSha || null,
    verdict_precedent: (precedent && precedent.verdict) || null, verdict_courant: (courant && courant.verdict) || null,
    changements,
  };
  const modifies = [precedent, courant].some(v => v && v.version_oracles && v.version_oracles.modifie);
  if (!avantSha) {
    return { ...r, comparable: false, lecture: 'le verdict précédent ne porte pas de sha des oracles (joué avant TF-2818, ou hors dépôt git) : on ne sait pas si les oracles ont changé entre les deux' };
  }
  if (!apresSha) {
    return { ...r, comparable: false, lecture: 'le verdict courant ne porte pas de sha des oracles (racine hors dépôt git) : on ne sait pas si les oracles ont changé entre les deux' };
  }
  if (avantSha === apresSha && !modifies) {
    return { ...r, comparable: true, oracles_identiques: true, lecture: `mêmes oracles (${avantSha}) : un écart de verdict vient de la page, ou de ce qu'elle lit` };
  }
  let commits = []; let total = null;
  if (racine && avantSha !== apresSha) {
    const liste = git(racine, 'log', '--oneline', '-8', `${avantSha}..${apresSha}`, '--', 'oracles');
    if (liste.status === 0) commits = liste.stdout.split('\n').map(s => s.trim()).filter(Boolean);
    const n = git(racine, 'rev-list', '--count', `${avantSha}..${apresSha}`, '--', 'oracles');
    if (n.status === 0) total = Number(n.stdout.trim());
  }
  return {
    ...r, comparable: true, oracles_identiques: false, commits_oracles: commits, commits_oracles_total: total,
    lecture: avantSha === apresSha
      ? `même commit (${avantSha}) mais des oracles MODIFIÉS à l'un des deux verdicts : l'écart peut venir des juges autant que de la page`
      : `les oracles ont changé entre les deux verdicts (${avantSha} → ${apresSha}${total === null ? '' : `, ${total} commit(s) d'oracles`}) : un écart de verdict se lit d'abord contre ces commits, ensuite contre la page`,
  };
}
