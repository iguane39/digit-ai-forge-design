// lancer-borne — lancer un processus enfant AVEC UNE BORNE, et rendre la main dès que son verdict est écrit (TF-2957).
//
// LE FAIT. Le 30/11/2026, 3 critiques sur 8 jouées par `run-oracles-design --rendu` sur un poste chargé se sont arrêtées après
// 300 s sans calcul, dont 2 avec un rendu en SKIP (« PlaywrightContextManager » sans « _playwright »). Chaque enfant du lanceur
// (render_page.py, oracle-a11y.py, les oracles .mjs, eux-mêmes parents d'un navigateur) était attendu par `spawnSync` SANS délai :
// un enfant qui ne rend pas la main, ou dont le navigateur ne se ferme pas, suspend le lanceur pour toujours, même quand le
// verdict de cet enfant est déjà écrit en entier sur sa sortie.
//
// CE QUE FAIT CE MODULE. `lancerBorne(commande, argv, options)` rend la forme de `spawnSync` (status, stdout, stderr, error), plus
// `arret` :
//   - `null`            l'enfant a rendu la main de lui-même ;
//   - `'apres_verdict'` sa sortie standard est un document JSON COMPLET et il ne s'est pas arrêté dans `graceS` secondes (10 par
//                       défaut, `FORGE_DESIGN_GRACE_S` le règle) : le verdict est lu tel qu'il est écrit, l'enfant et ses descendants
//                       (le navigateur) sont arrêtés ;
//   - `'delai'`         aucun verdict complet après `delaiS` secondes (240 par défaut, `FORGE_DESIGN_DELAI_S` le règle) :
//                       l'arbre de processus est arrêté, et l'appelant rend SKIP (jamais PASS) avec le motif.
// L'arrêt se fait PAR LE PID de l'enfant, avec ses descendants (`taskkill /PID <n> /T /F` sous Windows, le groupe de processus
// sous POSIX) : jamais par nom d'image ni par motif de ligne de commande.
//
// Le suivi se fait dans un processus intermédiaire (ce même fichier lancé avec `--enfant`) : l'attente reste synchrone pour
// l'appelant, qui n'a pas à devenir asynchrone, et c'est l'intermédiaire, jamais l'appelant, qui peut rester pris.
//
// LIMITE DITE. Un enfant déjà MORT dont un descendant garde la sortie ouverte ne se retrouve plus par son PID : le descendant est
// signalé (`orphelins_possibles`), pas arrêté.

import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ICI = fileURLToPath(import.meta.url);
export const DELAI_PAR_DEFAUT_S = 240;
export const GRACE_PAR_DEFAUT_S = 10;

const nombrePositif = (v, defaut) => { const n = Number(String(v || '').trim()); return Number.isFinite(n) && n > 0 ? n : defaut; };

/** Délai d'un enfant, en secondes : `FORGE_DESIGN_DELAI_S` s'il est un nombre strictement positif, sinon 240. */
export function delaiBorne(env = process.env) {
  return nombrePositif(env.FORGE_DESIGN_DELAI_S, DELAI_PAR_DEFAUT_S);
}

/** Temps laissé à un enfant dont le verdict est écrit pour rendre la main, en secondes : `FORGE_DESIGN_GRACE_S`, sinon 10. */
export function graceBorne(env = process.env) {
  return nombrePositif(env.FORGE_DESIGN_GRACE_S, GRACE_PAR_DEFAUT_S);
}

/**
 * @param {string} commande  l'exécutable
 * @param {string[]} argv    ses arguments
 * @param {{delaiS?: number, graceS?: number, env?: object}} options
 * @returns {{status: number|null, signal: string|null, stdout: string, stderr: string, error?: Error, arret: null|'apres_verdict'|'delai', delaiS: number, graceS: number, orphelins_possibles?: boolean}}
 */
export function lancerBorne(commande, argv, { delaiS = delaiBorne(), graceS = graceBorne(), env = process.env } = {}) {
  const r = spawnSync(process.execPath, [ICI, '--enfant'], {
    input: JSON.stringify({ commande, argv, delaiMs: Math.round(delaiS * 1000), graceMs: Math.round(graceS * 1000) }),
    encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, env, windowsHide: true,
  });
  const vide = { status: null, signal: null, stdout: '', stderr: '', arret: null, delaiS, graceS };
  if (r.error) return { ...vide, error: r.error };
  let e;
  try { e = JSON.parse(r.stdout); } catch { return { ...vide, error: new Error(`suivi du processus illisible (exit ${r.status}) : ${(r.stderr || '').slice(0, 200)}`) }; }
  return {
    status: e.erreur ? null : e.code, signal: e.signal, stdout: e.stdout, stderr: e.stderr, arret: e.arret, delaiS, graceS,
    ...(e.erreur ? { error: new Error(e.erreur) } : {}),
    ...(e.orphelins_possibles ? { orphelins_possibles: true } : {}),
  };
}

/** Le motif d'un arrêt, en une phrase pour le rapport ; null si l'enfant a rendu la main de lui-même. */
export function direArret(r, nom) {
  if (r.arret === 'delai') return `${nom} : aucun verdict après ${r.delaiS} s (FORGE_DESIGN_DELAI_S) — processus et navigateurs arrêtés, rien n'est jugé`;
  if (r.arret === 'apres_verdict') return `${nom} : verdict complet écrit mais processus encore vivant ${r.graceS} s plus tard — arrêté avec ses navigateurs, le verdict est lu tel qu'écrit`;
  return null;
}

// ── Processus intermédiaire : ce fichier lancé avec --enfant ─────────────────────────────────────────────────────────────────
async function suivre() {
  const morceaux = [];
  for await (const m of process.stdin) morceaux.push(m);
  const { commande, argv, delaiMs, graceMs } = JSON.parse(Buffer.concat(morceaux).toString('utf8'));
  const sortie = [], erreurs = [];
  let arret = null, termine = false, orphelins = false;
  const posix = process.platform !== 'win32';
  const enfant = spawn(commande, argv, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: posix });
  const rendre = (extra = {}) => {
    if (termine) return;
    termine = true;
    clearTimeout(minuteurDelai); clearTimeout(minuteurGrace);
    const texte = Buffer.concat(sortie).toString('utf8');
    process.stdout.write(JSON.stringify({ code: enfant.exitCode, signal: enfant.signalCode, stdout: texte, stderr: Buffer.concat(erreurs).toString('utf8'), arret, ...extra }), () => process.exit(0));
  };
  const arreter = () => {
    // Par le PID de l'enfant, avec ses descendants. Les erreurs sont tues : un enfant déjà parti n'est pas un échec.
    try {
      if (posix) process.kill(-enfant.pid, 'SIGKILL');
      else spawnSync('taskkill', ['/PID', String(enfant.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } catch { /* déjà arrêté */ }
  };
  const verdictComplet = () => {
    const t = Buffer.concat(sortie).toString('utf8').trim();
    if (!t || !/[}\]]$/.test(t)) return false;
    try { JSON.parse(t); return true; } catch { return false; }
  };
  const vivant = () => enfant.exitCode === null && enfant.signalCode === null;
  // Après l'arrêt, l'écoulement des sorties est attendu 2 s ; au-delà on rend ce qui est lu.
  const apresArret = () => setTimeout(() => rendre({ orphelins_possibles: true }), 2000);
  let minuteurGrace = null;
  const minuteurDelai = setTimeout(() => {
    if (arret || !vivant()) return;
    arret = verdictComplet() ? 'apres_verdict' : 'delai';
    arreter(); apresArret();
  }, delaiMs);
  enfant.on('error', e => {
    if (termine) return;
    termine = true; clearTimeout(minuteurDelai); clearTimeout(minuteurGrace);
    process.stdout.write(JSON.stringify({ code: null, signal: null, stdout: '', stderr: '', arret: null, erreur: `exécution impossible : ${e.message}` }), () => process.exit(0));
  });
  enfant.stdout.on('data', d => {
    sortie.push(d);
    // Le verdict est complet : l'enfant a `graceMs` pour rendre la main, au-delà il est arrêté et le verdict est gardé.
    if (!minuteurGrace && !arret && verdictComplet()) {
      minuteurGrace = setTimeout(() => {
        if (arret || !vivant()) return;
        arret = 'apres_verdict';
        arreter(); apresArret();
      }, graceMs);
    }
  });
  enfant.stderr.on('data', d => erreurs.push(d));
  // « close » : l'enfant est parti ET ses sorties sont fermées. « exit » seul : un descendant garde peut-être la sortie ouverte, on
  // laisse 1,5 s pour l'écoulement, puis on rend ce qui est lu.
  enfant.on('close', () => rendre());
  enfant.on('exit', () => setTimeout(() => rendre({ orphelins_possibles: true }), 1500));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2] === '--enfant') {
  suivre().catch(e => { process.stdout.write(JSON.stringify({ code: null, signal: null, stdout: '', stderr: '', arret: null, erreur: `suivi impossible : ${e.message}` }), () => process.exit(0)); });
}
