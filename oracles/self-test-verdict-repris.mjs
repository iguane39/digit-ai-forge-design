#!/usr/bin/env node
// self-test-verdict-repris — verrou de non-régression des contrôles d'écran INCRÉMENTAUX (TF-3000, 06/12/2026).
//
// Le fait (rapporté par Produit-82, non rejoué) : les contrôles d'écran rejouaient 18 écrans à chaque passe de correction, même ceux qu'aucune
// correction n'avait touchés. `run-oracles-design.mjs` reprend maintenant le PASS d'une page dont l'EMPREINTE n'a pas bougé (lib/verdict-repris.mjs).
// Ce verrou joue les deux sens, et lit la reprise à une SENTINELLE posée dans le cache : une reprise qui rejugeait en silence ne la porterait pas.
//   sens vert  : page inchangée → reprise ; --rejuger → rejugée, et le PASS neuf se reprend ensuite ;
//   sens rouge : page changée, feuille liée changée, version d'oracle changée, option changée → rejugée, avec la cause dite ;
//   un FAIL ne se reprend jamais, et un PASS qui suit un FAIL n'est pas repris sur l'ancien PASS (le « dernier verdict » est le FAIL) ;
//   un SKIP efface la reprise (lib) ; une instance illisible ÉCARTE le cache ; FORGE_DESIGN_CACHE=off le coupe ;
//   mode --site : le rapport dit, page par page, « verdict repris du <date> (empreinte inchangée) ».
//
// Usage : node oracles/self-test-verdict-repris.mjs   ·   exit 0 = vert, 1 = régression.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ecrireEntree, lireEntree, identiteDePage } from './lib/verdict-repris.mjs';

const ici = path.dirname(fileURLToPath(import.meta.url));
const fx = n => path.join(ici, 'fixtures', n);
const lanceur = path.join(ici, 'run-oracles-design.mjs');
let echecs = 0, total = 0;
const ligne = (ok, texte) => { total++; if (!ok) echecs++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${texte}`); };

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-design-repris-'));
const cache = path.join(dossier, 'cache');
const page = path.join(dossier, 'ecran.html');
const VERTE = fs.readFileSync(fx('rendu-l2-verte.html'), 'utf8');
const ROUGE = fs.readFileSync(fx('slop-rouge.html'), 'utf8');
const ENV = { ...process.env, FORGE_DESIGN_CACHE: cache, FORGE_DESIGN_LANCEURS: '0', PYTHONUTF8: '1' };

const lireJson = s => { try { return JSON.parse(String(s).trim()); } catch { return null; } };
function jouer(args, env = {}) {
  const r = spawnSync(process.execPath, [lanceur, ...args, '--json-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 240000, env: { ...ENV, ...env } });
  return { code: r.status, json: lireJson(r.stdout), err: r.stderr };
}
const ecrire = (f, texte) => fs.writeFileSync(f, texte, 'utf8');
const lignesCache = j => (j?.non_juge || []).filter(n => /^cache de verdicts \(TF-3000\)/.test(n)).join(' | ');
const repris = j => Boolean(j?.verdict_repris);
/** Pose une sentinelle dans la sortie gardée au cache de la page : seule une REPRISE la rend. */
function sentinelle(f, args = []) {
  const e = lireEntree(cache, identiteDePage(f, args));
  if (!e || !e.sortie) return false;
  e.sortie.sentinelle_du_test = 'lue-au-cache';
  fs.writeFileSync(path.join(cache, fs.readdirSync(cache).find(n => { try { return JSON.parse(fs.readFileSync(path.join(cache, n), 'utf8')).identite === e.identite; } catch { return false; } })), JSON.stringify(e), 'utf8');
  return true;
}

console.log('verdict repris — une page dont l\'empreinte n\'a pas bougé depuis son PASS ne se rejuge pas (TF-3000)');
try {
  // ── sens vert ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  ecrire(page, VERTE);
  const a = jouer([page]);
  ligne(a.code === 0 && a.json?.verdict === 'PASS' && !repris(a.json) && /aucun verdict précédent/.test(lignesCache(a.json)) && /^[0-9a-f]{64}$/.test(a.json?.empreinte_jugement?.sha || ''),
    `première passe : jugée en entier, PASS exit 0, l'empreinte est écrite au verdict, la ligne de cache dit « aucun verdict précédent » (obtenu ${a.code}/${a.json?.verdict} · ${lignesCache(a.json).slice(0, 90)})`);
  ligne(sentinelle(page), 'le PASS de la première passe est gardé au cache, avec sa sortie (sentinelle posée)');
  const b = jouer([page]);
  ligne(b.code === 0 && b.json?.verdict === 'PASS' && repris(b.json) && /^verdict repris du \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(empreinte inchangée\)$/.test(b.json.verdict_repris.lecture) && b.json.sentinelle_du_test === 'lue-au-cache',
    `TF-3000 sens vert · page inchangée : le PASS est REPRIS, jamais rejugé (la sentinelle du cache revient), « ${b.json?.verdict_repris?.lecture} » (obtenu ${b.code}/${b.json?.verdict})`);
  // sans --json-only, la reprise s'écrit aussi sur la sortie d'erreur, pour qui lit le terminal et non le JSON
  const parlee = spawnSync(process.execPath, [lanceur, page], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 240000, env: ENV });
  ligne(parlee.status === 0 && /^PASS — verdict repris du .* \(empreinte inchangée\) — ecran\.html$/m.test(parlee.stderr) && /la page n'a PAS été rejugée/.test(lignesCache(b.json)) && /--rejuger force le rejugement complet/.test(lignesCache(b.json)),
    `la reprise est dite à voix haute : sur la sortie d'erreur (« PASS — verdict repris du … (empreinte inchangée) »), et au non_juge avec le remède (--rejuger) (obtenu ${(parlee.stderr || '').trim().slice(0, 90)})`);
  const enTete = jouer([page, '--rejuger']);
  ligne(enTete.code === 0 && enTete.json?.verdict === 'PASS' && !repris(enTete.json) && enTete.json.sentinelle_du_test === undefined && /--rejuger : rejugement complet demandé/.test(lignesCache(enTete.json)),
    `--rejuger force le rejugement complet d'une page inchangée : pas de reprise, pas de sentinelle, la cause est dite (obtenu ${lignesCache(enTete.json).slice(0, 100)})`);
  sentinelle(page);
  ligne(repris(jouer([page]).json), 'le PASS d\'un rejugement forcé est gardé : la passe suivante le reprend');

  // ── sens rouge : ce qui change l'empreinte ─────────────────────────────────────────────────────────────────────────
  ecrire(page, VERTE.replace('</body>', '<p>Un paragraphe ajouté après le dernier PASS.</p>\n</body>'));
  const c = jouer([page]);
  ligne(c.code === 0 && !repris(c.json) && c.json?.sentinelle_du_test === undefined && /contenu de la page/.test(lignesCache(c.json)),
    `TF-3000 sens rouge · page CHANGÉE : rejugée, la cause « contenu de la page » est dite (obtenu ${lignesCache(c.json).slice(0, 120)})`);
  ecrire(page, VERTE);

  const feuille = path.join(dossier, 'liee.css');
  const pageLiee = path.join(dossier, 'ecran-feuille.html');
  ecrire(feuille, '.reserve { margin: 0; }\n');
  ecrire(pageLiee, VERTE.replace('</head>', '<link rel="stylesheet" href="liee.css">\n</head>'));
  const d1 = jouer([pageLiee]);
  sentinelle(pageLiee);
  const d2 = jouer([pageLiee]);
  ligne(d1.code === 0 && d2.code === 0 && repris(d2.json) && d2.json.sentinelle_du_test === 'lue-au-cache',
    `page à feuille liée locale, inchangée : reprise (obtenu ${d1.code}/${d2.code}, reprise ${repris(d2.json)})`);
  ecrire(feuille, '.reserve { margin: 0; }\n.autre { padding: 0; }\n');
  const d3 = jouer([pageLiee]);
  ligne(d3.code === 0 && !repris(d3.json) && d3.json?.sentinelle_du_test === undefined && /ressource liée liee\.css/.test(lignesCache(d3.json)),
    `TF-3000 sens rouge · FEUILLE LIÉE changée, page intacte : rejugée, « ressource liée liee.css » dit (obtenu ${lignesCache(d3.json).slice(0, 120)})`);
  fs.unlinkSync(feuille);
  const d4 = jouer([pageLiee]);
  ligne(!repris(d4.json) && /ressource liée liee\.css/.test(lignesCache(d4.json)), 'une feuille liée qui DISPARAÎT change l\'empreinte (ABSENT est une valeur) : rejugée');

  jouer([page]); sentinelle(page);
  const e = jouer([page, '--type-page', 'editoriale']);
  ligne(e.code === 0 && !repris(e.json) && /options de la commande/.test(lignesCache(e.json)),
    `TF-3000 sens rouge · OPTIONS changées (--type-page ajoutée) : rejugée, « options de la commande » dit (obtenu ${lignesCache(e.json).slice(0, 110)})`);

  // ── la version des oracles : le contenu du dossier oracles/, commit ou non ───────────────────────────────────────────
  const copieForge = path.join(dossier, 'forge');
  for (const d of ['corpus', 'skills', 'scripts']) fs.cpSync(path.join(ici, '..', d), path.join(copieForge, d), { recursive: true });
  fs.cpSync(ici, path.join(copieForge, 'oracles'), { recursive: true, filter: s => !/[\\/](fixtures|node_modules|__pycache__)([\\/]|$)/.test(s) && !/self-test[^\\/]*\.mjs$/.test(s) });
  const f1 = jouer([page, '--racine', copieForge]);
  sentinelle(page, []);
  const f2 = jouer([page, '--racine', copieForge]);
  ligne(f1.code === 0 && f2.code === 0 && repris(f2.json) && f2.json.sentinelle_du_test === 'lue-au-cache',
    `une copie de la forge (--racine) : PASS puis reprise, l'oracle n'a pas bougé (obtenu ${f1.code}/${f2.code}, reprise ${repris(f2.json)})`);
  const oracleSlop = path.join(copieForge, 'oracles', 'oracle-slop.mjs');
  fs.appendFileSync(oracleSlop, '\n// version d\'oracle changée par le test (TF-3000)\n', 'utf8');
  const f3 = jouer([page, '--racine', copieForge]);
  ligne(f3.code === 0 && !repris(f3.json) && f3.json?.sentinelle_du_test === undefined && /version des oracles/.test(lignesCache(f3.json)),
    `TF-3000 sens rouge · VERSION D'ORACLE changée (un oracle modifié, non commité) : rejugée, « version des oracles » dit (obtenu ${lignesCache(f3.json).slice(0, 110)})`);

  // ── un FAIL ne se reprend jamais ─────────────────────────────────────────────────────────────────────────────────────
  const pageFail = path.join(dossier, 'ecran-fail.html');
  ecrire(pageFail, VERTE);
  jouer([pageFail]); sentinelle(pageFail);
  ligne(repris(jouer([pageFail]).json), 'avant la panne : la page est au PASS repris');
  ecrire(pageFail, ROUGE);
  const g1 = jouer([pageFail]);
  const g2 = jouer([pageFail]);
  ligne(g1.code === 1 && g2.code === 1 && g1.json?.verdict === 'FAIL' && g2.json?.verdict === 'FAIL' && !repris(g1.json) && !repris(g2.json),
    `TF-3000 · un FAIL n'est JAMAIS repris : deux passes sur la page rouge, FAIL exit 1 deux fois, jugées en entier (obtenu ${g1.code}/${g2.code})`);
  ligne(!lireEntree(cache, identiteDePage(pageFail, []))?.sortie && lireEntree(cache, identiteDePage(pageFail, []))?.verdict === 'FAIL', 'le cache ne garde du FAIL ni sortie ni reprise : l\'entrée de la page dit FAIL');
  ecrire(pageFail, VERTE);
  const g3 = jouer([pageFail]);
  ligne(g3.code === 0 && !repris(g3.json) && g3.json?.sentinelle_du_test === undefined && /le dernier verdict de cette page était FAIL/.test(lignesCache(g3.json)),
    `TF-3000 · la page redevient identique à l'ancien PASS mais son DERNIER verdict est un FAIL : rejugée, pas reprise sur l'ancien PASS (obtenu ${lignesCache(g3.json).slice(0, 120)})`);
  sentinelle(pageFail);
  ligne(repris(jouer([pageFail]).json), 'le PASS neuf, lui, se reprend à la passe suivante');

  // ── un SKIP efface la reprise (lib), et une instance illisible écarte le cache ───────────────────────────────────────
  const entreeLib = { empreinte: 'e1', composants: { page: 'p' }, sortie: { verdict: 'PASS', oracles: [] }, cible: '/x/page.html' };
  ecrireEntree(cache, 'identite-du-test', { verdict: 'PASS', ...entreeLib });
  const avantSkip = lireEntree(cache, 'identite-du-test');
  ecrireEntree(cache, 'identite-du-test', { verdict: 'SKIP', ...entreeLib });
  const apresSkip = lireEntree(cache, 'identite-du-test');
  ligne(avantSkip?.verdict === 'PASS' && Boolean(avantSkip.sortie) && apresSkip?.verdict === 'SKIP' && !apresSkip.sortie,
    'TF-3000 · un SKIP efface la reprise : l\'entrée garde le verdict SKIP et aucune sortie, seul un PASS en garde une');
  const pageInst = path.join(dossier, 'ecran-instance.html');
  ecrire(pageInst, VERTE);
  const court = { FORGE_DESIGN_DELAI_S: '30', FORGE_DESIGN_GRACE_S: '5' };
  const i1 = jouer([pageInst, '--instance', 'http://127.0.0.1:9/ecran.html', '--maquette'], court);
  const i2 = jouer([pageInst, '--instance', 'http://127.0.0.1:9/ecran.html', '--maquette'], court);
  ligne(!repris(i1.json) && !repris(i2.json) && /ÉCARTÉ/.test(lignesCache(i1.json)) && /illisible pour l'empreinte/.test(lignesCache(i2.json)),
    `une instance qu'on ne peut pas lire écarte le cache : jugée en entier deux fois, la raison est dite (obtenu ${lignesCache(i1.json).slice(0, 120)})`);
  const coupe = jouer([page], { FORGE_DESIGN_CACHE: 'off' });
  ligne(coupe.code === 0 && !repris(coupe.json) && lignesCache(coupe.json) === '' && !coupe.json?.empreinte_jugement, 'FORGE_DESIGN_CACHE=off coupe le cache : aucune reprise, aucune ligne de cache, aucune empreinte');

  // ── le mode --site : le rapport dit la reprise page par page ────────────────────────────────────────────────────────
  const CORPS = { '/a.html': '<nav><a href="/b.html">Page B</a></nav>', '/b.html': '<nav><a href="/a.html">Page A</a></nav>' };
  let css = '.reserve { margin: 0; }\n';
  const serveur = http.createServer((q, r) => {
    const p = q.url.split('?')[0];
    if (p === '/s.css') { r.writeHead(200, { 'Content-Type': 'text/css' }); return r.end(css); }
    if (CORPS[p]) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return r.end(VERTE.replace('<body>', `<body>\n${CORPS[p]}`).replace('</head>', '<link rel="stylesheet" href="/s.css">\n</head>')); }
    r.writeHead(404); r.end('');
  });
  await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
  const origine = `http://127.0.0.1:${serveur.address().port}`;
  // un enfant ASYNCHRONE : le serveur de ce processus doit répondre pendant que le lanceur lit ses pages
  const jouerSite = (args, sansJsonSeul = false) => new Promise(ok => {
    const p = spawn(process.execPath, [lanceur, ...args, ...(sansJsonSeul ? [] : ['--json-only'])], { env: ENV });
    let out = ''; let err = '';
    p.stdout.on('data', m => { out += m; }); p.stderr.on('data', m => { err += m; });
    const minuteur = setTimeout(() => p.kill(), 420000);
    p.on('close', code => { clearTimeout(minuteur); ok({ code, json: lireJson(out), err }); });
  });
  const s1 = await jouerSite(['--site', `${origine}/a.html`, '--sans-instance', '--type-page', 'editoriale']);
  const pages1 = s1.json?.site?.pages || [];
  ligne(s1.code === 0 && pages1.length === 2 && pages1.every(p => p.verdict === 'PASS' && !p.verdict_repris),
    `site · première passe : 2 pages relevées, jugées en entier, PASS (obtenu exit ${s1.code}, ${pages1.map(p => `${p.verdict}${p.verdict_repris ? '+repris' : ''}`).join('/')})`);
  const s2 = await jouerSite(['--site', `${origine}/a.html`, '--sans-instance', '--type-page', 'editoriale']);
  const pages2 = s2.json?.site?.pages || [];
  ligne(s2.code === 0 && pages2.length === 2 && pages2.every(p => p.verdict === 'PASS' && /^verdict repris du \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(empreinte inchangée\)$/.test(p.verdict_repris || '') && p.repris_du),
    `TF-3000 sens vert · site inchangé : chaque page dit « verdict repris du <date> (empreinte inchangée) » (obtenu ${pages2.map(p => p.verdict_repris || 'rejugée').join(' / ')})`);
  const s2b = await jouerSite(['--site', `${origine}/a.html`, '--sans-instance', '--type-page', 'editoriale'], true);
  ligne(/^\s*PASS\s+\S+\/a\.html — verdict repris du \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(empreinte inchangée\)/m.test(s2b.err) && (s2.json?.non_juge || []).some(n => /^2 page\(s\) sur 2 au verdict REPRIS, non rejugées/.test(n)),
    'site · la reprise se lit aussi sur la liste affichée (sortie d\'erreur) et en une ligne au non_juge');
  css += '.autre { padding: 0; }\n';
  const s3 = await jouerSite(['--site', `${origine}/a.html`, '--sans-instance', '--type-page', 'editoriale']);
  const pages3 = s3.json?.site?.pages || [];
  ligne(s3.code === 0 && pages3.length === 2 && pages3.every(p => p.verdict === 'PASS' && !p.verdict_repris),
    `TF-3000 sens rouge · la feuille servie à toutes les pages a changé : les deux pages sont rejugées (obtenu ${pages3.map(p => p.verdict_repris || 'rejugée').join(' / ')})`);
  const s4 = await jouerSite(['--site', `${origine}/a.html`, '--sans-instance', '--type-page', 'editoriale', '--rejuger']);
  ligne(s4.code === 0 && (s4.json?.site?.pages || []).every(p => p.verdict === 'PASS' && !p.verdict_repris), 'site · --rejuger est passé aux pages : rien n\'est repris');
  serveur.close();
} finally {
  fs.rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
}

console.log(`\n${total - echecs}/${total} cas verts`);
process.exit(echecs ? 1 : 0);
