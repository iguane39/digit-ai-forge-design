// lib/lire-page-servie.mjs — LIRE UNE PAGE SERVIE, AVEC UN CERTIFICAT AUTO-SIGNÉ ACCEPTÉ POUR LA BOUCLE LOCALE SEULE
// (TF-2122, 04/11/2026).
//
// LE FAIT. Une instance locale servie en https avec le certificat auto-signé du serveur de développement n'était
// pas jugeable : oracle-exploitabilite échouait au chargement (corrigé chez lui, option
// `--accepter-certificat-local`), et les deux oracles qui LISENT la page servie par `fetch` — faits-commerciaux et
// valeur-affichee — rendaient SKIP (« DEPTH_ZERO_SELF_SIGNED_CERT »), donc l'agrégat tombait en INDÉTERMINÉ même
// quand le seul oracle d'exploitabilité passait. Cette lecture est écrite une fois, ici.
//
// LA BORNE. Le certificat n'est accepté que pour un hôte de boucle locale (localhost, 127.0.0.1, ::1). Avec
// l'option, une cible sur un autre hôte est REFUSÉE (erreur de code CERTIFICAT_LOCAL_HOTE_NON_LOCAL), et une
// redirection qui mène hors de la boucle locale l'est aussi. Sans l'option, c'est `fetch`, strictement comme avant.

// TF-3070 (RT-137 du 05/12/2026) — LA SESSION DU LANCEUR. Sur un écran réservé à une personne connectée, l'oracle faits-commerciaux lisait
// l'adresse servie sans la session passée au lanceur par --etat-connexion : il recevait la page publique (ou un refus) et rendait SKIP, alors que
// tous les rendus et l'accessibilité de l'écran étaient PASS. `etatConnexion` est le chemin d'un état Playwright (storageState) ; ses COOKIES qui
// valent pour l'adresse lue partent dans l'en-tête `Cookie`. Ce que cette lecture ne porte pas : le stockage local (localStorage) d'un état, qu'une
// requête HTTP ne sait pas envoyer ; une application dont la session n'est pas un cookie reste lue en page publique, et l'oracle le dit.

import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';

/** Les hôtes dont un certificat auto-signé peut être accepté (hostname d'une URL : l'IPv6 s'écrit [::1]). */
export const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Vrai si l'URL vise un hôte de la boucle locale. Une URL illisible n'est pas locale. */
export function estHoteLocal(url) {
  try { return HOTES_LOCAUX.has(new URL(url).hostname.toLowerCase()); } catch { return false; }
}

const refus = (message, code) => Object.assign(new Error(message), { cause: { code } });

/**
 * Lit un état de connexion Playwright (storageState). Un fichier absent, illisible ou sans liste de cookies est un REFUS motivé (code
 * ETAT_CONNEXION_ILLISIBLE) : une session demandée et non lue ne se remplace jamais par une page publique.
 * @returns {{cookies: object[], origines: number}}
 */
export function lireEtatConnexion(chemin) {
  let brut;
  try { brut = fs.readFileSync(chemin, 'utf8'); } catch (e) { throw refus(`état de connexion illisible : ${chemin} (${e.code || e.message})`, 'ETAT_CONNEXION_ILLISIBLE'); }
  let json;
  try { json = JSON.parse(brut.trim()); } catch { throw refus(`état de connexion illisible : ${chemin} (JSON invalide)`, 'ETAT_CONNEXION_ILLISIBLE'); }
  if (!json || !Array.isArray(json.cookies)) throw refus(`état de connexion illisible : ${chemin} (pas de liste « cookies » : un état Playwright, storageState, est attendu)`, 'ETAT_CONNEXION_ILLISIBLE');
  return { cookies: json.cookies, origines: Array.isArray(json.origins) ? json.origins.length : 0 };
}

/** Les cookies d'un état qui valent pour cette adresse : domaine, chemin, cookie sécurisé (https ou boucle locale), expiration. */
export function cookiesPour(url, etat, maintenantS = Date.now() / 1000) {
  let u;
  try { u = new URL(url); } catch { return []; }
  const hote = u.hostname.toLowerCase();
  const securise = u.protocol === 'https:' || HOTES_LOCAUX.has(hote) || HOTES_LOCAUX.has(`[${hote}]`);
  return etat.cookies.filter(c => {
    const domaine = String(c.domain || '').toLowerCase();
    const domaineOk = domaine.startsWith('.') ? hote === domaine.slice(1) || hote.endsWith(domaine) : hote === domaine;
    const chemin = String(c.path || '/');
    const cheminOk = u.pathname === chemin || u.pathname.startsWith(chemin.endsWith('/') ? chemin : `${chemin}/`);
    const expire = c.expires === undefined || c.expires === null || c.expires === -1 || Number(c.expires) > maintenantS;
    return c.name && domaineOk && cheminOk && expire && (!c.secure || securise);
  });
}

/** L'en-tête `Cookie` d'une adresse, vide quand aucun cookie de l'état ne vaut pour elle. */
export function enteteCookie(url, etat) {
  return cookiesPour(url, etat).map(c => `${c.name}=${c.value}`).join('; ');
}

function lireLocal(url, restant, delai, etat) {
  return new Promise((ok, ko) => {
    if (!estHoteLocal(url)) return ko(refus(`hôte non local : ${url}`, 'CERTIFICAT_LOCAL_HOTE_NON_LOCAL'));
    const module = /^https:/i.test(url) ? https : http;
    const cookie = etat ? enteteCookie(url, etat) : '';
    const requete = module.get(url, { rejectUnauthorized: false, timeout: delai, ...(cookie ? { headers: { Cookie: cookie } } : {}) }, reponse => {
      const statut = reponse.statusCode || 0;
      if (statut >= 300 && statut < 400 && reponse.headers.location) {
        reponse.resume();
        if (restant <= 0) return ko(refus('trop de redirections', 'TOO_MANY_REDIRECTS'));
        let suite;
        try { suite = new URL(reponse.headers.location, url).href; } catch { return ko(refus('redirection illisible', 'REDIRECTION_ILLISIBLE')); }
        return lireLocal(suite, restant - 1, delai, etat).then(ok, ko);
      }
      const morceaux = [];
      reponse.on('data', m => morceaux.push(m));
      reponse.on('end', () => {
        const brut = Buffer.concat(morceaux);
        const texte = brut.toString('utf8');
        // TF-3089 : `arrayBuffer` rend les octets tels quels (une police ne se lit pas en texte), comme le `fetch` de la lecture sans certificat.
        ok({ ok: statut >= 200 && statut < 300, status: statut, text: async () => texte,
          arrayBuffer: async () => brut.buffer.slice(brut.byteOffset, brut.byteOffset + brut.length) });
      });
      reponse.on('error', ko);
    });
    requete.on('timeout', () => requete.destroy(refus('délai dépassé', 'ETIMEDOUT')));
    requete.on('error', e => ko(e.code ? refus(e.message, e.code) : e));
  });
}

/**
 * Lit une page servie. Rend un objet de la forme de `fetch` : { ok, status, text() }. Les erreurs portent `cause.code`.
 * `certificatLocal` : accepte un certificat auto-signé pour la boucle locale seulement (voir l'en-tête).
 * `etatConnexion` (TF-3070) : chemin d'un état Playwright ; ses cookies qui valent pour l'adresse sont envoyés. Un état illisible lève un refus
 * (ETAT_CONNEXION_ILLISIBLE), jamais une lecture sans session.
 * `fermer` (TF-3075) : `Connection: close`. Un processus Node qui enchaîne deux `fetch` puis s'arrête par `process.exit` plante sous Windows
 * (« Assertion failed: !(handle->flags & UV_HANDLE_CLOSING) », exit 127, 7 fois sur 8 mesurées le 05/12/2026, Node 24.16) ; sans connexion
 * gardée ouverte, 8 sur 8 sortent à 0. Un oracle qui lit une page puis ses ressources avant de conclure par `process.exit` le demande.
 */
export async function lirePageServie(url, { certificatLocal = false, delai = 15000, etatConnexion = null, fermer = false } = {}) {
  const etat = etatConnexion ? lireEtatConnexion(etatConnexion) : null;
  if (certificatLocal && /^https:/i.test(url)) return lireLocal(url, 5, delai, etat);
  const cookie = etat ? enteteCookie(url, etat) : '';
  const entetes = { ...(cookie ? { Cookie: cookie } : {}), ...(fermer ? { Connection: 'close' } : {}) };
  return fetch(url, { signal: AbortSignal.timeout(delai), redirect: 'follow', ...(Object.keys(entetes).length ? { headers: entetes } : {}) });
}
