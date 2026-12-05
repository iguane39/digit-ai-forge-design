"""faux-render-page.py — banc de la capture manquante (D-108 (b), 29/10/2026).

Joue le rôle de render_page.py (digit-ai-page-html) pour la recette de run-oracles-design.mjs et de
rendu-comparatif.mjs, SANS navigateur : il rend la forme réelle de sa sortie JSON (`breakpoints`,
`captures_manquees`, `capture.faite`, `png`), en faisant manquer à volonté la capture de certaines
largeurs — le cas du 27/10, où une capture à 390 px exigée n'avait pas pu être faite.

  FAUX_RENDU_MANQUE         largeurs sans capture, pour tout rendu            (ex. « 390 »)
  FAUX_RENDU_MANQUE_AVANT   idem, seulement pour le rendu dont le fichier s'appelle avant-*.html
  FAUX_RENDU_MANQUE_APRES   idem, seulement pour le rendu dont le fichier s'appelle apres-*.html
  FAUX_RENDU_RESTE_VIVANT   (TF-2957) écrit son verdict en entier, puis ne rend pas la main et garde un descendant « navigateur » vivant ;
                            FAUX_RENDU_PID_FICHIER reçoit (une ligne par lancement) le PID de ce descendant
  FAUX_RENDU_SANS_VERDICT   (TF-2957) n'écrit aucun verdict et ne rend pas la main, avec le même descendant ; `--familles` répond quand même
  FAUX_RENDU_PLANTE         (TF-3068) plante à chaque lancement : une trace sur stderr, exit 1, aucun verdict
  FAUX_RENDU_PLANTE_COPIE   (TF-3068) plante seulement sur une COPIE de rendu (fichier forge-design-rendu-*) : la page servie rend son verdict
  FAUX_RENDU_PLANTE_UNE_FOIS (TF-3068) plante au premier lancement, puis rend son verdict ; FAUX_RENDU_COMPTEUR est le fichier qui compte les lancements
  FAUX_RENDU_TRACE          (TF-3068, TF-3070) reçoit, une ligne par lancement, la page passée et les options (--etat-connexion, --widths)

Il ne juge rien : aucun constat, verdict PASS. Il n'est installé que dans un faux dossier personnel de
recette (la recette y copie ce fichier sous .claude/skills/digit-ai-page-html/scripts/render_page.py).
"""
import json
import os
import sys
from pathlib import Path


def largeurs_de(nom):
    return {int(x) for x in os.environ.get(nom, "").split(",") if x.strip()}


def main():
    a = sys.argv[1:]
    if "--familles" in a:
        print(json.dumps({"schema": "digit-ai/familles-mesure@1", "familles": {
            "v1_overflow": {"severite": "bloquant", "libelle": "V1 débordement horizontal"}}}))
        return 0
    if os.environ.get("FAUX_RENDU_SANS_VERDICT"):
        # TF-2957 : le rendu ne rend ni verdict ni la main (poste chargé, navigateur qui ne démarre pas) ; un descendant garde la sortie ouverte.
        import subprocess
        import time
        navigateur = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
        pid_fichier = os.environ.get("FAUX_RENDU_PID_FICHIER")
        if pid_fichier:
            with open(pid_fichier, "a", encoding="utf-8") as f:
                f.write(str(navigateur.pid) + "\n")
        time.sleep(600)
        return 0
    page = Path(a[0])
    trace = os.environ.get("FAUX_RENDU_TRACE")
    if trace:
        with open(trace, "a", encoding="utf-8") as f:
            f.write(json.dumps({"page": a[0], "options": a[1:]}) + "\n")
    compteur = os.environ.get("FAUX_RENDU_COMPTEUR")
    if os.environ.get("FAUX_RENDU_PLANTE_UNE_FOIS") and compteur:
        deja = Path(compteur).exists()
        Path(compteur).write_text("1", encoding="utf-8")
        if not deja:
            sys.stderr.write("Traceback (most recent call last):\n  PlaywrightContextManager: _playwright absent\n")
            return 1
    if os.environ.get("FAUX_RENDU_PLANTE") or (os.environ.get("FAUX_RENDU_PLANTE_COPIE") and page.name.startswith("forge-design-rendu-")):
        sys.stderr.write("Traceback (most recent call last):\n  PlaywrightContextManager: _playwright absent\n")
        return 1
    widths = [int(x) for x in a[a.index("--widths") + 1].split(",")]
    sortie = Path(a[a.index("--out") + 1]) if "--out" in a else page.parent
    manque = largeurs_de("FAUX_RENDU_MANQUE")
    if page.stem.startswith("avant"):
        manque |= largeurs_de("FAUX_RENDU_MANQUE_AVANT")
    if page.stem.startswith("apres"):
        manque |= largeurs_de("FAUX_RENDU_MANQUE_APRES")
    rapport = {"verdict": "PASS", "breakpoints": {}, "captures_manquees": [], "non_juge": []}
    for w in widths:
        if w in manque:
            rapport["breakpoints"][str(w)] = {
                "png": None,
                "capture": {"faite": False, "motif": "capture impossible a %d px : TimeoutError — la page n'a pas rendu "
                            "dans le delai" % w},
                "issues": {}, "blocking": 0}
            rapport["captures_manquees"].append(w)
        else:
            png = sortie / ("%s-w%d.png" % (page.stem, w))
            png.write_bytes(b"\x89PNG\r\n\x1a\n")
            rapport["breakpoints"][str(w)] = {"png": str(png), "capture": {"faite": True}, "issues": {}, "blocking": 0}
    print(json.dumps(rapport))
    if os.environ.get("FAUX_RENDU_RESTE_VIVANT"):
        # TF-2957 : le verdict est écrit EN ENTIER, puis le processus ne rend pas la main — comme un render_page.py dont le navigateur ne se
        # ferme pas sur un poste chargé. Un descendant (le « navigateur ») garde la sortie ouverte ; son PID est noté pour que la recette
        # vérifie qu'il a bien été arrêté avec son parent.
        import subprocess
        import time
        sys.stdout.flush()
        navigateur = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
        pid_fichier = os.environ.get("FAUX_RENDU_PID_FICHIER")
        if pid_fichier:
            with open(pid_fichier, "a", encoding="utf-8") as f:
                f.write(str(navigateur.pid) + "\n")
        time.sleep(600)
    return 0


if __name__ == "__main__":
    sys.exit(main())
