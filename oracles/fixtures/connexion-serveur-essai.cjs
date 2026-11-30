// connexion-serveur-essai.cjs — application d'essai servie derrière une connexion, pour la recette de
// scripts/fabriquer-etat-connexion.mjs (TF-2917). Écoute sur la boucle locale, un port libre, qu'elle écrit sur la sortie.
// Identifiant et secret : variables d'environnement ESSAI_ID et ESSAI_SECRET.
//
// Trois pages de connexion, qui ne diffèrent que par leurs boutons. Dans les trois, la bascule d'affichage du secret
// (« Afficher le mot de passe », type=button) précède le bouton d'envoi dans le formulaire : c'est l'ordre qui faisait prendre la
// bascule pour le bouton d'envoi par le sélecteur « form button » d'avant. Chaque ouverture d'une page de connexion pose un
// cookie de PRÉ-SESSION (pre=1) : le fabricant ne doit jamais prendre ce cookie pour une connexion.
//   /connexion               bascule, puis un bouton type=submit
//   /connexion-sans-type     bascule, puis un bouton sans attribut type (un submit pour le navigateur)
//   /connexion-sans-bouton   aucun bouton d'envoi : la touche Entrée dans le champ du secret envoie le formulaire (gestionnaire de page ;
//                            sans bouton d'envoi, deux champs de saisie n'envoient pas le formulaire par défaut)
// Un POST aux bons identifiants pose session=ouverte et redirige vers /ecran ; un POST refusé rend la page de connexion (200).
const http = require('http');

const ID = process.env.ESSAI_ID, SECRET = process.env.ESSAI_SECRET;
const BASCULE = `<button type="button" aria-label="Afficher le mot de passe" onclick="var c=document.getElementById('mot');c.type=c.type==='password'?'text':'password'">Afficher</button>`;
const BOUTONS = {
  '/connexion': `${BASCULE}<button type="submit">Se connecter</button>`,
  '/connexion-sans-type': `${BASCULE}<button>Se connecter</button>`,
  '/connexion-sans-bouton': '',
};
const page = (chemin, message) => '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Connexion</title></head><body><main><h1>Connexion</h1>' + message
  + '<form method="post" action="/connexion"><label>Adresse<input type="email" name="email"></label>'
  + '<label>Mot de passe<input type="password" name="mot" id="mot"' + (chemin === '/connexion-sans-bouton' ? ' onkeydown="if(event.key===&quot;Enter&quot;)this.form.submit()"' : '') + '></label>'
  + BOUTONS[chemin] + '</form></main></body></html>';

const s = http.createServer((q, r) => {
  const chemin = q.url.split('?')[0];
  if (chemin === '/connexion' && q.method === 'POST') {
    let c = ''; q.on('data', d => c += d);
    q.on('end', () => {
      const p = new URLSearchParams(c);
      if (p.get('email') === ID && p.get('mot') === SECRET) { r.writeHead(302, { 'Set-Cookie': 'session=ouverte; Path=/', Location: '/ecran' }); return r.end(); }
      r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'pre=1; Path=/' }); r.end(page('/connexion', '<p>Refusé</p>'));
    });
    return;
  }
  if (BOUTONS[chemin] !== undefined) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'pre=1; Path=/' }); return r.end(page(chemin, '')); }
  if (chemin === '/ecran' && /session=ouverte/.test(q.headers.cookie || '')) {
    r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return r.end('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Écran</title></head><body><main><h1>Écran</h1></main></body></html>');
  }
  r.writeHead(302, { Location: '/connexion' }); r.end();
});
s.listen(0, '127.0.0.1', () => console.log(s.address().port));
