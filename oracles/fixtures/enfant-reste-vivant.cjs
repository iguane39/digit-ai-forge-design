// enfant-reste-vivant — banc de lib/lancer-borne.mjs (TF-2957), sans navigateur.
//
// Joue un enfant qui ne rend pas la main et qui garde un descendant vivant (le « navigateur »). Le PID du descendant est écrit,
// une ligne par lancement, dans le fichier que donne le deuxième argument : la recette vérifie qu'il a été arrêté avec son parent.
//   node enfant-reste-vivant.cjs verdict <fichier-pid>   écrit un document JSON COMPLET sur la sortie, puis reste vivant
//   node enfant-reste-vivant.cjs silence <fichier-pid>   n'écrit rien et reste vivant
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const [mode, fichierPid] = process.argv.slice(2);
const descendant = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'inherit' });
if (fichierPid) fs.appendFileSync(fichierPid, descendant.pid + '\n');
if (mode === 'verdict') process.stdout.write(JSON.stringify({ verdict: 'PASS', descendant: descendant.pid }) + '\n');
setTimeout(() => {}, 600000);
