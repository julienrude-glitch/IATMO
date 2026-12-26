# Quel Air : index.html en morceaux. La page publiée reste un seul fichier, index.html ; le dossier src/ en contient les morceaux.
# Les deux disent toujours la même chose : on modifie l'un, et l'autre s'en déduit.
#
#   python assembler.py                  src/ vers index.html (après avoir modifié un morceau)
#   python assembler.py --decouper       index.html vers src/ (après avoir modifié la page elle-même)
#   python assembler.py --verifier       dit si les deux correspondent, sans rien écrire
#   python assembler.py --synchroniser   ce que lance .github/workflows/decoupage.yml à chaque dépôt : refait src/ si seule la page a changé
#
# Chaque morceau commence par un repère, qui est aussi dans la page :  <!-- src/page.html -->  ou  /* src/js/krigeage.js */
# selon qu'on se trouve dans le HTML ou dans le script. Le premier morceau, entete.html, n'en a pas : il commence la page.
# L'ordre des morceaux est dans src/ordre.txt. Pour en ajouter un : l'écrire avec son repère, puis ajouter son nom dans ordre.txt.
# Bibliothèque standard seulement. Les fichiers sont traités octet par octet : rien n'est reformaté.
import pathlib, re, subprocess, sys

RACINE = pathlib.Path(__file__).resolve().parent
PAGE, SRC, ORDRE, PREMIER = RACINE / "index.html", RACINE / "src", "ordre.txt", "entete.html"
NOM = rb"(?:[a-z0-9_]+/)*[a-z0-9_]+\.(?:html|css|js)"
REPERE = re.compile(rb"^(?:<!-- src/(" + NOM + rb") -->|/\* src/(" + NOM + rb") \*/)$", re.M)


def arret(message):
    sys.exit("ERREUR : " + message)


def decouper(page):
    """Page (octets) vers la liste ordonnée des morceaux [(nom, octets)]."""
    reperes = list(REPERE.finditer(page))
    if not reperes:
        arret("aucun repère « src/… » dans index.html : c'est une version d'avant le découpage. Repartir de la version en ligne.")
    noms = [PREMIER] + [(m.group(1) or m.group(2)).decode() for m in reperes]
    doubles = sorted({n for n in noms if noms.count(n) > 1})
    if doubles:
        arret("repère présent plusieurs fois dans index.html : " + ", ".join(doubles))
    bornes = [0] + [m.start() for m in reperes] + [len(page)]
    return [(n, page[a:b]) for n, a, b in zip(noms, bornes, bornes[1:])]


def assembler(lire):
    """Morceaux vers la page. lire(nom) rend les octets d'un fichier de src/."""
    noms = lire(ORDRE).decode().split()
    page = b"".join(lire(n) for n in noms)
    if [n for n, _ in decouper(page)] != noms:
        arret("les repères des morceaux ne suivent pas src/ordre.txt : chaque morceau commence par son propre repère et finit par un retour à la ligne.")
    return page


def lire_src(nom):
    try:
        return (SRC / nom).read_bytes()
    except FileNotFoundError:
        arret("src/%s est introuvable (voir src/ordre.txt)." % nom)


def ecrire_src(page):
    morceaux = decouper(page)
    voulus = {ORDRE: "".join(n + "\n" for n, _ in morceaux).encode(), **dict(morceaux)}
    for f in [f for f in SRC.rglob("*") if f.is_file()]:          # morceau retiré de la page
        if f.suffix in (".html", ".css", ".js") and f.relative_to(SRC).as_posix() not in voulus:
            f.unlink()
    for nom, octets in voulus.items():
        f = SRC / nom
        f.parent.mkdir(parents=True, exist_ok=True)
        if not f.exists() or f.read_bytes() != octets:
            f.write_bytes(octets)
    if assembler(lire_src) != page:
        arret("les morceaux écrits ne redonnent pas la page.")
    return len(morceaux)


def git(*a):
    return subprocess.run(["git", "-C", str(RACINE), *a], check=True, capture_output=True).stdout


def synchroniser():
    page = PAGE.read_bytes()
    if not (SRC / ORDRE).exists():
        return print("src/ créé : %d morceaux." % ecrire_src(page))
    ancienne = assembler(lire_src)
    if ancienne == page:
        return print("src/ et index.html correspondent : rien à faire.")
    # Ils diffèrent. Refaire src/ n'est permis que si ses morceaux avaient déjà été repris dans une version de la page :
    # sinon, une modification faite dans src/ serait effacée.
    c = git("log", "-1", "--format=%H", "--", "src").decode().strip()
    versions = [c] + git("log", "--format=%H", c + "..HEAD", "--", "index.html").decode().split()
    if not any(git("show", v + ":index.html") == ancienne for v in versions):
        arret("src/ a été modifié sans que index.html suive. Lancer « python assembler.py », puis déposer index.html. "
              "Si index.html a lui aussi été modifié entre-temps, reporter d'abord sa modification dans src/. Rien n'a été changé.")
    print("src/ refait d'après index.html : %d morceaux." % ecrire_src(page))


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "":
        page = assembler(lire_src)
        PAGE.write_bytes(page)
        print("index.html assemblé : %d octets." % len(page))
    elif action == "--decouper":
        print("src/ écrit : %d morceaux." % ecrire_src(PAGE.read_bytes()))
    elif action == "--verifier":
        if assembler(lire_src) != PAGE.read_bytes():
            arret("src/ et index.html ne correspondent pas.")
        print("src/ et index.html correspondent.")
    elif action == "--synchroniser":
        synchroniser()
    else:
        arret("option inconnue : " + action)
