"""fabriquer_etat_connexion.py — pilote de connexion de scripts/fabriquer-etat-connexion.mjs (TF-2781).

Ouvre la page de connexion d'une application dans Chromium (Playwright), saisit l'identifiant et le secret,
envoie le formulaire, vérifie que la connexion est établie, puis écrit l'état de session (storageState
Playwright) que `--etat-connexion` de run-oracles-design, d'oracle-exploitabilite, d'oracle-erreurs-formulaire
et d'oracle-baseline attend. Ne juge rien et n'imprime jamais ni l'identifiant, ni le secret, ni un cookie.

Entrée (JSON sur stdin — les valeurs ne passent jamais par la ligne de commande) :
  url               : page de connexion (http:// ou https://)
  identifiant, secret : valeurs saisies (lues des variables d'environnement par l'enveloppe Node)
  champ_identifiant, champ_secret : sélecteurs CSS
  bouton            : (optionnel) sélecteur CSS du bouton d'envoi ; absent, le pilote prend le bouton d'envoi du formulaire qui
                      porte le champ du secret (type=submit, puis un bouton sans type qui n'est pas une bascule d'affichage du
                      secret), et à défaut la touche Entrée dans le champ du secret (TF-2917)
  attendre_url      : (optionnel) motif d'expression régulière que l'adresse doit atteindre après l'envoi ; il remplace le
                      contrôle « l'adresse finale n'est plus celle de la page de connexion » (application à page unique)
  attente           : délai maximal en ms pour que la connexion s'établisse
  certificat_local  : true ⇒ un certificat https non reconnu est accepté POUR LES HÔTES DE BOUCLE LOCALE SEULEMENT
  sortie            : chemin du fichier d'état à écrire
Sortie : {"ok": true, "url_finale": "...", "cookies": N, "origines": N}
         ou {"ok": false, "erreur": "...", "code": 1|2} — 1 : connexion refusée ou non établie, 2 : outillage absent.
"""
import json
import re
import sys
from urllib.parse import urlsplit

HOTES_LOCAUX = {"localhost", "127.0.0.1", "::1"}

# TF-2917 — une bascule d'affichage du secret (« Afficher le mot de passe ») est un bouton du formulaire qui n'envoie rien : la
# prendre pour le bouton d'envoi rendait « connexion établie » sur la page de connexion, secret affiché et seule la pré-session posée.
BASCULE_SECRET = re.compile(
    r"(afficher|masquer|montrer|cacher|voir|show|hide|reveal|toggle).{0,40}(mot de passe|password|mdp|secret)"
    r"|(mot de passe|password|mdp|secret).{0,40}(afficher|masquer|montrer|cacher|show|hide|reveal)", re.I)
SELECTEUR_ENVOI = "button[type=submit], input[type=submit], input[type=image]"


def sortir(objet):
    print(json.dumps(objet, ensure_ascii=False))
    return 0


def decrire(element):
    """Nature et libellé d'un bouton, pour le dire dans un message : ni valeur saisie, ni cookie."""
    try:
        d = element.evaluate("e => [e.tagName.toLowerCase(), e.getAttribute('type') || '', "
                             "(e.getAttribute('aria-label') || e.innerText || e.value || e.title || '').trim()]")
        return f"<{d[0]}{' type=' + d[1] if d[1] else ''}> « {' '.join(d[2].split())[:60]} »"
    except Exception:  # pragma: no cover - un bouton disparu avec la page
        return "bouton introuvable"


def choisir_bouton(page, champ_secret):
    """Le bouton d'envoi du formulaire qui porte le champ du secret, ou None (le pilote presse alors Entrée dans ce champ).

    Ordre : un bouton type=submit visible et actif du formulaire du champ du secret (à défaut, de la page), puis un bouton sans type
    — un submit pour le navigateur — qui n'est pas une bascule d'affichage du secret. Jamais « le premier bouton du formulaire ».
    """
    champ = page.locator(champ_secret).first
    formulaire = champ.locator("xpath=ancestor::form[1]")
    portee = formulaire if formulaire.count() else page.locator("body")
    for selecteur in (SELECTEUR_ENVOI, "button:not([type])"):
        for candidat in portee.locator(selecteur).all():
            try:
                if not (candidat.is_visible() and candidat.is_enabled()):
                    continue
                if selecteur != SELECTEUR_ENVOI and (BASCULE_SECRET.search(decrire(candidat)) or candidat.get_attribute("aria-pressed") is not None):
                    continue
                return candidat
            except Exception:  # pragma: no cover - un candidat disparu pendant la lecture
                continue
    return None


def meme_page(a, b):
    """Deux adresses désignent la même page de connexion : même origine et même chemin, requête et ancre ignorées."""
    def cle(u):
        s = urlsplit(u)
        return (s.scheme, s.netloc.lower(), s.path.rstrip("/") or "/")
    return cle(a) == cle(b)


def main():
    entree = json.loads(sys.stdin.read())
    try:
        from playwright.sync_api import sync_playwright
    except Exception as e:  # pragma: no cover - dépend du poste
        return sortir({"ok": False, "code": 2, "erreur": f"playwright non importable : {e}"})

    hote = (urlsplit(entree["url"]).hostname or "").lower()
    if entree.get("certificat_local") and hote not in HOTES_LOCAUX:
        return sortir({"ok": False, "code": 2, "erreur": f"--accepter-certificat-local refusé : l'hôte « {hote[:80]} » n'est pas de la boucle locale"})

    delai = int(entree.get("attente", 15000))
    with sync_playwright() as p:
        try:
            navigateur = p.chromium.launch()
        except Exception as e:
            return sortir({"ok": False, "code": 2, "erreur": f"navigateur indisponible : {e}"})
        try:
            contexte = navigateur.new_context(ignore_https_errors=bool(entree.get("certificat_local")))
            page = contexte.new_page()
            page.set_default_timeout(delai)
            reponse = page.goto(entree["url"], wait_until="load")
            if reponse is not None and reponse.status >= 400:
                return sortir({"ok": False, "code": 1, "erreur": f"la page de connexion répond {reponse.status}"})
            try:
                page.locator(entree["champ_identifiant"]).first.fill(entree["identifiant"])
                page.locator(entree["champ_secret"]).first.fill(entree["secret"])
            except Exception as e:
                return sortir({"ok": False, "code": 1, "erreur": "champ de saisie introuvable sur la page de connexion : "
                               + str(e).splitlines()[0][:160] + " — nommer les champs avec --champ-identifiant et --champ-secret"})
            url_connexion = page.url
            if entree.get("bouton"):
                bouton = page.locator(entree["bouton"]).first
                cliquee = decrire(bouton) if bouton.count() else "aucun bouton ne correspond à " + entree["bouton"][:60]
            else:
                bouton = choisir_bouton(page, entree["champ_secret"])
                cliquee = decrire(bouton) if bouton is not None else "touche Entrée dans le champ du secret (aucun bouton d'envoi trouvé)"
            try:
                with page.expect_navigation(wait_until="load", timeout=delai):
                    if bouton is not None:
                        bouton.click()
                    else:
                        page.locator(entree["champ_secret"]).first.press("Enter")
            except Exception:
                # Une application à page unique ne navigue pas : le contrôle ci-dessous tranche.
                page.wait_for_timeout(1000)

            url_finale = page.url
            if entree.get("attendre_url"):
                try:
                    page.wait_for_url(re.compile(entree["attendre_url"]), timeout=delai)
                except Exception:
                    return sortir({"ok": False, "code": 1, "erreur": f"l'adresse {urlsplit(page.url).path[:80]} n'atteint pas le motif attendu après l'envoi : connexion non établie ; bouton cliqué : {cliquee}"})
                url_finale = page.url
            elif meme_page(url_finale, url_connexion):
                # TF-2917 : une adresse finale qui est encore la page de connexion ne prouve aucune session ; les cookies de
                # pré-session que la page pose à son ouverture ne sont pas une connexion.
                return sortir({"ok": False, "code": 1, "erreur": f"connexion non établie : l'adresse finale ({urlsplit(url_finale).path[:80] or '/'}) est encore celle de la page de connexion ; "
                               f"bouton cliqué : {cliquee} ; aucun état écrit — nommer le bouton d'envoi avec --bouton, ou l'adresse attendue avec --attendre-url"})
            elif page.locator(entree["champ_secret"]).first.is_visible():
                # Le champ du secret est encore là : le formulaire a été refusé ou rendu à nouveau.
                return sortir({"ok": False, "code": 1, "erreur": f"le champ du secret est encore affiché après l'envoi (adresse finale {urlsplit(url_finale).path[:80] or '/'}) : identifiant ou secret refusé, aucun état écrit ; bouton cliqué : {cliquee}"})

            etat = contexte.storage_state(path=entree["sortie"])
            return sortir({"ok": True, "url_finale": url_finale, "bouton": cliquee, "cookies": len(etat.get("cookies", [])), "origines": len(etat.get("origins", []))})
        finally:
            navigateur.close()


if __name__ == "__main__":
    sys.exit(main())
