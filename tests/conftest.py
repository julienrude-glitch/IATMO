# Quel Air : préparation des tests (lue automatiquement par pytest). Voir LISEZ-MOI.md.
# La page testée est celle de la racine du dépôt ; QUELAIR_PAGE=/chemin/index.html en teste une autre (par exemple une ancienne version).
import functools, http.server, os, pathlib, shutil, sys, threading
import pytest
from playwright.sync_api import sync_playwright

ICI = pathlib.Path(__file__).resolve().parent; RACINE = ICI.parent
sys.path[:0] = [str(ICI), str(RACINE)]
import donnees_fictives as DF
import assembler

PAGE = pathlib.Path(os.environ.get("QUELAIR_PAGE") or RACINE / "index.html")
CHROME = os.environ.get("CHROME") or None
REPERE = "window.__iatmo = {"                                              # même repère que recette.py
COPIE = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/"
PRET = "(function(){ var G=GEO; return !!(G.stations && G.stations.length && !G.busy && G.lu1 && G.grid && G.cadre); })()"


class Silencieux(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


@pytest.fixture(scope="session")
def site(tmp_path_factory):
    """Page servie en local, avec un accès des tests à ses fonctions internes : window.__t("code") évalue le code dans la page."""
    d = tmp_path_factory.mktemp("site"); html = PAGE.read_text(encoding="utf-8")
    assert html.count(REPERE) == 1, "Repère « %s » introuvable (ou répété) dans index.html : les tests ne peuvent pas lire les fonctions de la page." % REPERE
    (d / "index.html").write_text(html.replace(REPERE, "window.__t = function(code){ return eval(code); };\n" + REPERE), encoding="utf-8")
    for f in RACINE.glob("maplibre-gl-*"): shutil.copy(f, d)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Silencieux, directory=str(d)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield "http://127.0.0.1:%d/index.html" % srv.server_address[1]
    srv.shutdown()


@pytest.fixture(scope="session")
def navigateur():
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        yield br
        br.close()


class PageTest:
    """Page ouverte à une heure choisie, sur des données fictives. js("…") évalue une expression parmi les fonctions de la page."""
    def __init__(self, navigateur, site, maintenant, fichiers, fuseau="Europe/Paris"):
        self.fichiers, self.erreurs = fichiers, []
        self.ctx = navigateur.new_context(viewport={"width": 1400, "height": 900}, timezone_id=fuseau, service_workers="block")
        self.ctx.route("**/*", self._repondre)
        self.pg = self.ctx.new_page(); self.pg.on("pageerror", lambda e: self.erreurs.append(str(e)[:300]))
        self.pg.add_init_script("try{ localStorage.setItem('iatmo-accueil','vu'); }catch(e){}")
        self.pg.clock.set_fixed_time(maintenant)
        self.pg.goto(site, timeout=60000)

    def _repondre(self, route):
        u = route.request.url
        if u.startswith(("http://127.0.0.1:", "data:", "blob:")): return route.continue_()
        if u.startswith(COPIE):                                                    # copie GitHub : fichier fictif, ou « absent »
            c = self.fichiers.get(u[len(COPIE):].split("?")[0])
            return route.fulfill(status=200 if c is not None else 404, body=c or "", headers={"Access-Control-Allow-Origin": "*"})
        route.abort()                                                              # aucun autre accès au réseau (visites comprises)

    def js(self, code): return self.pg.evaluate("function(c){ return window.__t(c); }", code)

    def attendre(self, code, secondes=60):
        for _ in range(int(secondes * 4)):
            self.pg.wait_for_timeout(250)
            if self.js("(function(){ try{ map.triggerRepaint(); return !!(%s); }catch(e){ return false; } })()" % code): return True
        return False

    def avancer(self, maintenant, fichiers):
        """Le temps passe, la page restant ouverte : nouvelle heure, nouvelles données, puis relecture automatique de la page."""
        self.fichiers = fichiers; self.pg.clock.set_fixed_time(maintenant); self.js("(function(){ GEO_RELU = 0; geoRelire(); })()")
        assert self.attendre("!GEO.busy && !GEO.relecture && GEO.grid"), "relecture non terminée"


@pytest.fixture
def ouvrir(navigateur, site):
    ouvertes = []
    def f(maintenant, fichiers, attendre=True, **o):
        p = PageTest(navigateur, site, maintenant, fichiers, **o); ouvertes.append(p)
        if attendre: assert p.attendre(PRET), "carte non calculée après 60 s : " + str(p.erreurs)
        return p
    yield f
    for p in ouvertes: p.ctx.close()


@pytest.fixture(scope="session")
def calculs(navigateur, site):
    """Page ouverte une fois, en milieu de journée, pour les tests des fonctions de calcul."""
    t = DF.paris("2026-12-25 15:20"); p = PageTest(navigateur, site, t, DF.branche_donnees(t))
    assert p.attendre(PRET), "carte non calculée après 60 s : " + str(p.erreurs)
    yield p
    p.ctx.close()


@pytest.fixture(scope="session")
def calcul(navigateur):
    """Calculs isolés (morceaux src/js/calcul/), sans ouvrir la page : ils sont exécutés seuls, dans un onglet vide.
    Ils sont pris dans index.html, qui les contient, et non dans src/, que GitHub ne refait qu'après le dépôt de la page."""
    morceaux = {n: o.decode() for n, o in assembler.decouper(PAGE.read_bytes()) if n.startswith("js/calcul/")}
    assert morceaux, "Aucun morceau js/calcul/ dans index.html : page d'avant le 27 décembre 2026 ?"
    ctx = navigateur.new_context(timezone_id="Pacific/Auckland"); pg = ctx.new_page()   # fuseau étranger : le résultat ne doit pas en dépendre
    pg.add_script_tag(content='"use strict";\n' + "".join(morceaux.values()))
    pg.evaluate("Object.assign(globalThis, calculKrigeage()); Object.assign(globalThis, calculDerives(globalThis))")   # solve, krigePredict… puis fondAu, ajusterDerive…
    class Calcul:
        textes = morceaux
        @staticmethod
        def js(code): return pg.evaluate(code)
    yield Calcul
    ctx.close()
