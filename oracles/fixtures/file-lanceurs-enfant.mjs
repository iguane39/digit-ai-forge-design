// file-lanceurs-enfant.mjs — un lanceur d'essai de la file (TF-3064) : prend une place, garde un intervalle, le note, rend la place.
// Usage : node file-lanceurs-enfant.mjs <journal.jsonl> <durée en ms> ; l'environnement porte FORGE_DESIGN_LANCEURS et FORGE_DESIGN_FILE_DIR.
import fs from 'node:fs';
import { prendrePlace } from '../lib/file-lanceurs.mjs';

const [journal, ms] = process.argv.slice(2);
const prise = prendrePlace({});
const debut = Date.now();
await new Promise(ok => setTimeout(ok, Number(ms)));
fs.appendFileSync(journal, `${JSON.stringify({ pid: process.pid, debut, fin: Date.now(), place: prise.place, attenteS: prise.attenteS })}\n`);
prise.relacher();
