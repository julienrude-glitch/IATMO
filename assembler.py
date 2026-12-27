# Quel Air : index.html en morceaux. La page publiée reste un seul fichier, index.html ; ses sources sont les morceaux du dossier src/
# et cinq fichiers de données (liste DONNEES plus bas). Les deux disent toujours la même chose : on modifie l'un, et l'autre s'en déduit.
#
#   python assembler.py                  sources vers index.html (après avoir modifié un morceau ou un fichier de données)
#   python assembler.py --decouper       index.html vers les sources (après avoir modifié la page elle-même)
#   python assembler.py --verifier       dit si les deux correspondent, sans rien écrire
#   python assembler.py --synchroniser   ce que lance .github/workflows/decoupage.yml à chaque dépôt : refait les sources si seule la page a changé
#
# Chaque morceau commence par un repère, qui est aussi dans la page :  <!-- src/page.html -->  ou  /* src/js/krigeage.js */
# selon qu'on se trouve dans le HTML ou dans le script. Le premier morceau, entete.html, n'en a pas : il commence la page.
# L'ordre des morceaux est dans src/ordre.txt. Pour en ajouter un : l'écrire avec son repère, puis ajouter son nom dans ordre.txt.
#
# Données : dans un morceau,  var POPU = DONNEE("src/donnees/population.json");  devient dans la page  var POPU = {…};  avec le contenu
# exact du fichier. Ces fichiers sont aussi lus par des scripts (historique.py, prevision.py et d'autres) : ils sont leur seule source commune.
# Bibliothèque standard seulement. Les fichiers sont traités octet par octet : rien n'est reformaté.
import json, pathlib, re, subprocess, sys

RACINE = pathlib.Path(__file__).resolve().parent
PAGE, SRC, ORDRE, PREMIER = RACINE / "index.html", RACINE / "src", "ordre.txt", "entete.html"
DONNEES = {"STATIONS_REF": "stations_ref.json", "FICHES": "fiches_stations.json", "REGLAGES": "src/donnees/reglages.json",
           "DROM_CLIM": "src/donnees/climatologie_drom.json", "POPU": "src/donnees/population.json"}   # variable de la page : fichier
SOURCES = ["src"] + [f for f in DONNEES.values() if not f.startswith("src/")]       # tout ce que cette page contient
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


def extraire(nom, octets):
    """Morceau de la page vers (morceau avec DONNEE(…) à la place des données, {fichier: octets})."""
    trouvees = {}
    if nom.endswith(".js"):
        for var, fichier in DONNEES.items():
            debut = ("var %s = " % var).encode()
            if debut + b"{" not in octets:
                continue
            a = octets.index(debut + b"{") + len(debut)
            texte = octets[a:].decode()
            try:
                _, n = json.JSONDecoder().raw_decode(texte)
            except ValueError as e:
                arret("dans index.html, %s n'est pas du JSON valide (guillemets autour des noms, pas de virgule finale) : %s" % (var, e))
            donnee = texte[:n].encode()
            trouvees[fichier] = donnee
            octets = octets[:a] + ('DONNEE("%s")' % fichier).encode() + octets[a + len(donnee):]
    return octets, trouvees


def assembler(lire):
    """Sources vers la page. lire(chemin) rend les octets d'un fichier, chemin compté depuis la racine du dépôt."""
    noms = lire("src/" + ORDRE).decode().split()
    page = b"".join(lire("src/" + n) for n in noms)
    if [n for n, _ in decouper(page)] != noms:
        arret("les repères des morceaux ne suivent pas src/ordre.txt : chaque morceau commence par son propre repère et finit par un retour à la ligne.")
    for fichier in DONNEES.values():
        appel = ('DONNEE("%s")' % fichier).encode()
        if page.count(appel) > 1:
            arret(appel.decode() + " est présent plusieurs fois dans src/.")
        if appel in page:
            page = page.replace(appel, lire(fichier).strip())
    return page


def lire_source(chemin):
    try:
        return (RACINE / chemin).read_bytes()
    except FileNotFoundError:
        arret("%s est introuvable." % chemin)


def ecrire_sources(page):
    voulus, morceaux = {}, decouper(page)
    for nom, octets in morceaux:
        voulus["src/" + nom], donnees = extraire(nom, octets)
        voulus.update(donnees)
    voulus["src/" + ORDRE] = "".join(n + "\n" for n, _ in morceaux).encode()
    absentes = [v for v, f in DONNEES.items() if f not in voulus]
    if absentes:                                                     # retour à une version antérieure : les fichiers restent en place
        print("Données absentes de la page, fichiers laissés tels quels :", ", ".join(absentes))
    for f in [f for f in SRC.rglob("*") if f.is_file()]:             # morceau retiré de la page
        if f.suffix in (".html", ".css", ".js") and f.relative_to(RACINE).as_posix() not in voulus:
            f.unlink()
    for chemin, octets in voulus.items():
        f = RACINE / chemin
        f.parent.mkdir(parents=True, exist_ok=True)
        if not f.exists() or (f.read_bytes().strip() if f.suffix == ".json" else f.read_bytes()) != octets:
            f.write_bytes(octets)
    if assembler(lire_source) != page:
        arret("les sources écrites ne redonnent pas la page.")
    return len(morceaux)


def git(*a):
    return subprocess.run(["git", "-C", str(RACINE), *a], check=True, capture_output=True).stdout


def synchroniser():
    page = PAGE.read_bytes()
    if not (SRC / ORDRE).exists():
        return print("src/ créé : %d morceaux." % ecrire_sources(page))
    ancienne = assembler(lire_source)
    if ancienne == page:
        ecrire_sources(page)                                         # sans effet, sauf si une donnée est encore écrite dans un morceau
        return print("Les sources et index.html correspondent.")
    # Ils diffèrent. Refaire les sources n'est permis que si elles avaient déjà été reprises dans une version de la page :
    # sinon, une modification faite dans src/ ou dans un fichier de données serait effacée.
    c = git("log", "-1", "--format=%H", "--", *SOURCES).decode().strip()
    versions = [c] + git("log", "--format=%H", c + "..HEAD", "--", "index.html").decode().split()
    if not any(git("show", v + ":index.html") == ancienne for v in versions):
        arret("src/ ou un fichier de données (" + ", ".join(SOURCES[1:]) + ") a été modifié sans que index.html suive. "
              "Lancer « python assembler.py », puis déposer index.html. Si index.html a lui aussi été modifié entre-temps, "
              "reporter d'abord sa modification dans src/. Rien n'a été changé.")
    print("Sources refaites d'après index.html : %d morceaux." % ecrire_sources(page))


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "":
        page = assembler(lire_source)
        PAGE.write_bytes(page)
        print("index.html assemblé : %d octets." % len(page))
    elif action == "--decouper":
        print("Sources écrites : %d morceaux." % ecrire_sources(PAGE.read_bytes()))
    elif action == "--verifier":
        if assembler(lire_source) != PAGE.read_bytes():
            arret("les sources et index.html ne correspondent pas.")
        print("Les sources et index.html correspondent.")
    elif action == "--synchroniser":
        synchroniser()
    else:
        arret("option inconnue : " + action)
