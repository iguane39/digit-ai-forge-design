// lib/file-lanceurs.mjs — UNE FILE QUI SÉRIALISE LES LANCEURS DE NAVIGATEUR, au lieu de les laisser se disputer le poste (TF-3064).
//
// LE FAIT. Le 05/12/2026, pendant que 3 autres lots tournaient, `run-oracles-design --rendu` a pris de 6,5 à 10 minutes par écran, et
// render_page a rendu SKIP au-delà de 2 lanceurs simultanés : 19 écrans rendus sur 54 listés, 35 écrans d'un lot non critiqués, 3 passes
// rejouées à la main. Chaque lanceur démarrait ses navigateurs sans savoir que d'autres en démarraient, et le délai de 240 s
// (lib/lancer-borne.mjs) comptait aussi le temps passé à ramer contre eux.
//
// CE QUE FAIT CE MODULE. `prendrePlace()` ne rend la main que lorsqu'une des N places est libre (N = 2 par défaut, `FORGE_DESIGN_LANCEURS` le
// règle ; 0 supprime la file). Une place est un fichier `place-<i>.json` du dossier de la file (`FORGE_DESIGN_FILE_DIR`, sinon un dossier du
// dossier temporaire du poste), créé en exclusivité (`wx`) avec le PID du lanceur et l'heure de prise : deux processus ne gagnent jamais la même
// place. L'attente est faite AVANT le démarrage de l'enfant, donc hors de son délai : un enfant n'est plus coupé pour avoir attendu son tour.
// Une place dont le propriétaire n'est plus dans la liste des processus, ou dont la prise date de plus de `ageMaxS` secondes, est reprise : une
// session tuée ne bloque personne. Passé `attenteMaxS` (1800 s par défaut, `FORGE_DESIGN_ATTENTE_FILE_S`), le lanceur démarre SANS place et
// le dit : la file borne l'attente, elle ne la rend pas infinie.
//
// CE QUE CE MODULE NE FAIT PAS. Il ne sérialise pas les enfants d'un MÊME lanceur (déjà séquentiels), et il ne voit que les lanceurs qui
// l'emploient : un navigateur lancé à la main ou par un autre outil n'y compte pas.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PLACES_PAR_DEFAUT = 2;
export const ATTENTE_MAX_PAR_DEFAUT_S = 1800;

/** Les oracles de la forge qui démarrent un navigateur : ceux que la file garde (render_page.py et oracle-a11y.py sont gardés à part). */
export const ORACLES_NAVIGATEUR = new Set([
  'oracle-contraste-series.mjs', 'oracle-effets-controles.mjs', 'oracle-erreurs-formulaire.mjs', 'oracle-exploitabilite.mjs',
  'oracle-fidelite-maquette.mjs', 'oracle-fluidite.mjs', 'oracle-navigation-servie.mjs', 'oracle-entete-balayage.mjs',
]);

const entier = (v, defaut) => { const t = String(v ?? '').trim(); if (t === '') return defaut; const n = Number(t); return Number.isInteger(n) && n >= 0 ? n : defaut; };
const positif = (v, defaut) => { const n = Number(String(v ?? '').trim()); return Number.isFinite(n) && n > 0 ? n : defaut; };

/** Nombre de places de la file : `FORGE_DESIGN_LANCEURS` (entier ≥ 0, 0 = pas de file), sinon 2. */
export function placesDeLaFile(env = process.env) { return entier(env.FORGE_DESIGN_LANCEURS, PLACES_PAR_DEFAUT); }

/** Dossier de la file : `FORGE_DESIGN_FILE_DIR`, sinon `forge-design-file` dans le dossier temporaire du poste. */
export function dossierDeLaFile(env = process.env) { return (env.FORGE_DESIGN_FILE_DIR || '').trim() || path.join(os.tmpdir(), 'forge-design-file'); }

const attendre = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const vivant = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function lirePlace(fichier) {
  try { return JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch { return null; }
}

/**
 * Prend une place de la file, en attendant son tour. Synchrone, comme `lancerBorne`.
 * @param {{env?: object, ageMaxS?: number, pid?: number, maintenant?: () => number}} options
 *   `ageMaxS` : âge au-delà duquel une place est reprise même si son propriétaire vit encore (PID réutilisé, session figée) ; 900 s par défaut,
 *   et jamais moins que le délai d'un enfant plus sa grâce, que l'appelant passe.
 * @returns {{place: number|null, attenteS: number, places: number, sansPlace: boolean, reprises: number[], relacher: () => void}}
 *   `place` null : file supprimée (0 place) ou attente maximale dépassée (`sansPlace` le dit).
 */
export function prendrePlace({ env = process.env, ageMaxS = 900, pid = process.pid, maintenant = Date.now } = {}) {
  const places = placesDeLaFile(env);
  const rien = { place: null, attenteS: 0, places, sansPlace: false, reprises: [], relacher: () => {} };
  if (places === 0) return rien;
  const dossier = dossierDeLaFile(env);
  fs.mkdirSync(dossier, { recursive: true });
  const attenteMaxS = positif(env.FORGE_DESIGN_ATTENTE_FILE_S, ATTENTE_MAX_PAR_DEFAUT_S);
  const debut = maintenant();
  const reprises = [];
  for (;;) {
    for (let i = 0; i < places; i++) {
      const fichier = path.join(dossier, `place-${i}.json`);
      try {
        const fd = fs.openSync(fichier, 'wx');
        fs.writeSync(fd, JSON.stringify({ pid, debut: new Date(maintenant()).toISOString(), debut_ms: maintenant() }));
        fs.closeSync(fd);
        let rendue = false;
        const relacher = () => {
          if (rendue) return;
          rendue = true;
          const lu = lirePlace(fichier);
          if (lu && lu.pid === pid) { try { fs.unlinkSync(fichier); } catch { /* déjà reprise ou retirée */ } }
        };
        return { place: i, attenteS: Math.round((maintenant() - debut) / 1000), places, sansPlace: false, reprises, relacher };
      } catch (e) {
        if (e.code !== 'EEXIST') continue;   // dossier ou fichier illisible : cette place ne sert pas, on passe à la suivante
      }
      // La place est prise : son propriétaire vit-il, et depuis quand ?
      const lu = lirePlace(fichier);
      if (!lu) {
        // Le fichier existe mais n'est pas encore lisible : son propriétaire l'a créé (`wx`) et n'a pas fini de l'écrire. Une place qui vient de naître
        // n'est pas une place abandonnée ; au-delà de 5 s sans contenu lisible, elle l'est.
        let ageFichier = Infinity;
        try { ageFichier = (Date.now() - fs.statSync(fichier).mtimeMs) / 1000; } catch { continue; }
        if (ageFichier <= 5) continue;
      }
      const age = lu && Number.isFinite(lu.debut_ms) ? (maintenant() - lu.debut_ms) / 1000 : Infinity;
      if (!lu || !Number.isInteger(lu.pid) || !vivant(lu.pid) || age > ageMaxS) {
        try { fs.unlinkSync(fichier); reprises.push(i); } catch { /* reprise par un autre lanceur au même instant */ }
      }
    }
    if ((maintenant() - debut) / 1000 >= attenteMaxS) {
      return { ...rien, attenteS: Math.round((maintenant() - debut) / 1000), sansPlace: true, reprises };
    }
    attendre(500);
  }
}

/** La ligne du non_juge qui dit la file : vide quand l'attente est négligeable et la file en règle. */
export function direFile(prise) {
  if (!prise || prise.places === 0) return null;
  const morceaux = [];
  if (prise.sansPlace) morceaux.push(`file des lanceurs de navigateur SATURÉE : démarré sans place après ${prise.attenteS} s d'attente (FORGE_DESIGN_ATTENTE_FILE_S) — le poste était plus chargé que les ${prise.places} places`);
  else if (prise.attenteS >= 2) morceaux.push(`file des lanceurs de navigateur : ${prise.attenteS} s d'attente avant de démarrer (${prise.places} place(s), FORGE_DESIGN_LANCEURS) — hors du délai de l'enfant`);
  if (prise.reprises.length) morceaux.push(`${prise.reprises.length} place(s) de la file reprise(s) à un lanceur disparu`);
  return morceaux.length ? `${morceaux.join(' ; ')} (TF-3064)` : null;
}
