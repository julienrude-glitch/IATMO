# Données et réseau fictifs pour les scripts copie_*.py : aucun accès à Internet, heure simulée.
import datetime as dt, gzip, importlib.util, io, json, pathlib, re, types, urllib.error, urllib.parse
from zoneinfo import ZoneInfo
import numpy as np

RACINE = pathlib.Path(__file__).resolve().parent.parent
PARIS = ZoneInfo("Europe/Paris")


def horloge(maintenant):
    """Module datetime dont l'heure est arrêtée : maintenant = « 2026-12-26 10:35 », heure de Paris."""
    fixe = dt.datetime.fromisoformat(maintenant).replace(tzinfo=PARIS)

    class Fixe(dt.datetime):
        @classmethod
        def now(cls, tz=None): return cls.fromtimestamp(fixe.timestamp(), tz)
    return types.SimpleNamespace(datetime=Fixe, date=dt.date, timedelta=dt.timedelta, timezone=dt.timezone)


class Reponse(io.BytesIO):
    headers = {}


class Reseau:
    """Remplace urllib.request.urlopen : adresses = [(expression régulière, octets ou fonction(adresse) -> octets)] ; le reste est « introuvable »."""
    def __init__(self, *adresses): self.adresses, self.vues = list(adresses), []

    def __call__(self, req, timeout=None):
        u = req if isinstance(req, str) else req.full_url; self.vues.append(u)
        for motif, r in self.adresses:
            if not re.search(motif, u): continue
            b = r(u) if callable(r) else r
            if b is None: break
            plage = None if isinstance(req, str) else req.get_header("Range")
            if plage:
                a, z = map(int, plage[6:].split("-")); b = b[a:z + 1]
                if not b: raise urllib.error.HTTPError(u, 416, "hors du fichier", {}, None)
            return Reponse(b)
        raise urllib.error.HTTPError(u, 404, "introuvable", {}, None)


def lancer(monkeypatch, nom, dossier, maintenant, reseau=None, **env):
    """Lance un script comme le fait la tâche, dans « dossier » ; rend le message d'arrêt (None : arrivé au bout)."""
    spec = importlib.util.spec_from_file_location(nom, RACINE / (nom + ".py")); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    m.dt = horloge(maintenant); monkeypatch.setattr("urllib.request.urlopen", reseau or Reseau()); monkeypatch.setattr("sys.argv", [nom + ".py"])
    for k in ("FORCE", "PARIS_API", "PREVAIR_API", "QA_MAINTENANT"): monkeypatch.delenv(k, raising=False)
    for k, v in dict({"REPO": "essai/essai"}, **env).items(): monkeypatch.setenv(k, v)
    monkeypatch.chdir(dossier)
    try: m.main()
    except SystemExit as e: return e.code or None
    finally: monkeypatch.chdir(dossier)


def ecrire(f, contenu):
    f = pathlib.Path(f); f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(contenu if isinstance(contenu, bytes) else contenu.encode("utf-8")); return f


def lire_json(f): return json.loads(pathlib.Path(f).read_text(encoding="utf-8"))
def lire_gz(f): return gzip.decompress(pathlib.Path(f).read_bytes()).decode("utf-8")


# ---------------------------------------------------------------- LCSQA
TETE = "Date de début;Date de fin;Organisme;code zas;Zas;code site;nom site;type d'implantation;Polluant;type d'influence;discriminant;Réglementaire;type d'évaluation;procédure de mesure;type de valeur;valeur;valeur brute;unité de mesure;taux de saisie;couverture temporelle;couverture de données;code qualité;validité"


def mesure(heure, code, polluant, valeur, validite=1, nom="Station", implantation="Urbaine", influence="Fond", organisme="ESSAI"):
    return ";".join([heure + ":00:00", heure + ":59:59", organisme, "Z1", "Zone 1", code, nom, implantation, polluant, influence, "", "Oui", "", "", "moyenne horaire validée", str(valeur), str(valeur), "µg-m3", "", "", "", "A", str(validite)])


def lcsqa(out, jours):
    """out/lcsqa comme après le téléchargement ; jours = {« 2026-12-26 » : [lignes de mesure()]}."""
    noms = {}
    for j, lignes in jours.items(): noms[j] = "FR_E2_%s.csv" % j; ecrire(out / "lcsqa" / noms[j], "\ufeff" + "\n".join([TETE] + lignes) + "\n")
    ecrire(out / "lcsqa/etat.json", json.dumps({"maj": "x", "source": "y", "fichiers": noms}))


# ---------------------------------------------------------------- Bison Futé
def bison_xml(points):
    """points = {identifiant : (horodatage, [débits par voie], [vitesses par voie])}"""
    v = lambda t, b, x: '<basicData xsi:type="%s"><%s>%s</%s></basicData>' % (t, b, x, b)
    corps = "".join('<siteMeasurements><measurementSiteReference id="%s"/><measurementTimeDefault>%s</measurementTimeDefault>%s</siteMeasurements>' % (
        i, t, "".join(v("TrafficFlow", "vehicleFlowRate", x) for x in q) + "".join(v("TrafficSpeed", "speed", x) for x in s)) for i, (t, q, s) in points.items())
    return '<d2LogicalModel xmlns="http://datex2.eu/schema/2/2_0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">%s</d2LogicalModel>' % corps


# ---------------------------------------------------------------- Ville de Paris
def paris(debit, dernier, arcs=("1", "2")):
    """Faux opendata.paris.fr : debit(arc, début de l'heure à Paris) ; dernier jour complet publié ; 120 arcs au moins, comme le demande le script."""
    tous = list(arcs) + [str(1000 + k) for k in range(120)]; fin = dt.date.fromisoformat(dernier)

    def comptages(u):
        w = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)["where"][0]; a, b = (dt.date.fromisoformat(x) for x in re.findall(r"date'([\d-]+)'", w)); L = ["iu_ac;t_1h;q"]
        while a <= min(b, fin):
            for h in range(24):
                t = dt.datetime(a.year, a.month, a.day, h, tzinfo=PARIS)
                L += ["%s;%s;%s" % (i, (t + dt.timedelta(hours=1)).isoformat(), debit(i, t)) for i in tous]                   # l'horodate marque la fin de l'heure
            a += dt.timedelta(days=1)
        return "\n".join(L).encode()
    ref = [{"iu_ac": i, "libelle": "Rue " + i, "geo_point_2d": {"lon": 2.3 + k / 1000, "lat": 48.85}, "geo_shape": {"type": "LineString", "coordinates": [[2.3, 48.85], [2.31, 48.86]]}} for k, i in enumerate(tous)]
    derniere = dt.datetime(fin.year, fin.month, fin.day, tzinfo=PARIS) + dt.timedelta(days=1)
    return Reseau(("comptages-routiers-permanents/records", json.dumps({"results": [{"m": derniere.isoformat()}]}).encode()), ("comptages-routiers-permanents/exports", comptages),
                  ("referentiel-comptages-routiers/exports", json.dumps(ref).encode()))


# ---------------------------------------------------------------- AROME
def grib(nom, valeurs, lat0, lon0, pas, echeance):
    """Message GRIB2 sur une grille régulière, rangées du nord au sud ; echeance = 5, ou « 4-5 » pour un cumul."""
    import eccodes
    nj, ni = valeurs.shape; g = eccodes.codes_grib_new_from_samples("regular_ll_sfc_grib2")
    try:
        for k, v in {"Ni": ni, "Nj": nj, "latitudeOfFirstGridPointInDegrees": lat0, "longitudeOfFirstGridPointInDegrees": lon0 % 360, "latitudeOfLastGridPointInDegrees": lat0 - (nj - 1) * pas,
                     "longitudeOfLastGridPointInDegrees": (lon0 + (ni - 1) * pas) % 360, "iDirectionIncrementInDegrees": pas, "jDirectionIncrementInDegrees": pas}.items(): eccodes.codes_set(g, k, v)
        if nom in ("tirf", "tsnowp"):
            eccodes.codes_set(g, "productDefinitionTemplateNumber", 8); eccodes.codes_set(g, "discipline", 0); eccodes.codes_set(g, "parameterCategory", 1)
            eccodes.codes_set(g, "parameterNumber", {"tirf": 65, "tsnowp": 66}[nom]); eccodes.codes_set(g, "typeOfStatisticalProcessing", 1); eccodes.codes_set(g, "stepRange", str(echeance))
        else: eccodes.codes_set(g, "shortName", nom); eccodes.codes_set(g, "stepRange", str(echeance))
        eccodes.codes_set(g, "bitsPerValue", 16); eccodes.codes_set_values(g, np.asarray(valeurs, float).ravel()); return eccodes.codes_get_message(g)
    finally: eccodes.codes_release(g)


DOMAINES = {"METRO": (51.5, -5.5, 0.1, 155, 105), "ANTIL": (17.0, -62.0, 0.05, 40, 60), "GUYANE": (6.0, -54.8, 0.1, 34, 40), "INDIEN": (-12.0, 44.0, 0.05, 240, 190)}


def arome(calculs, champ, absents=()):
    """Faux stockage de Météo-France : champ(nom, calcul, échéance) -> valeur uniforme ; absents : (domaine, calcul, échéance) non publiés."""
    memoire = {}

    def fichier(u):
        m = re.search(r"/pnt/([^/]+)/(?:arome/001|arome-om/(\w+)/0025)/(SP\d)/.*__(\d+)H__", u); calcul, dom, paquet, ech = m[1], m[2] or "METRO", m[3], int(m[4])
        if calcul not in calculs or (dom, calcul, ech) in absents or ech > 48: return None
        cle = (calcul, dom, paquet, ech)
        if cle not in memoire:
            la, lo, pas, ni, nj = DOMAINES[dom]; un = np.ones((nj, ni))
            noms = ["2t", "2r", "10u", "10v"] if paquet == "SP1" else ["tirf"] + (["tsnowp"] if dom == "METRO" else [])
            memoire[cle] = b"".join(grib(n, un * champ(n, calcul, ech), la, lo, pas, "0-%d" % ech if paquet == "SP2" else ech) for n in noms)
        return memoire[cle]
    liste = "".join("<Prefix>pnt/%s/</Prefix>" % c for c in calculs).encode()
    return Reseau((r"list-type=2", liste), (r"/pnt/", fichier))


# ---------------------------------------------------------------- Prev'air
def netcdf(valeurs, lat, lon):
    import h5py
    b = io.BytesIO()
    with h5py.File(b, "w") as h: h["lat"], h["lon"], h["time"], h["conc"] = lat, lon, [0.0], valeurs[None].astype("f4")
    return b.getvalue()


def prevair(emis, valeur, ref=None, echeances=(0, 1, 2, 3)):
    """Faux data.gouv.fr : un fichier par date d'émission, polluant et échéance ; valeur(polluant, émission, échéance, LAT, LON) -> grille."""
    lat, lon = np.linspace(41, 52, 56), np.linspace(-6, 10, 81); LO, LA = np.meshgrid(lon, lat); L = []; F = {}
    for e in emis:
        for pol in ("o3", "no2", "pm10", "pm25"):
            for n in echeances:
                t = "prevair.prevision.%s.%sj%d.%s.nc" % (e.replace("-", ""), "max" if pol in ("o3", "no2") else "moy", n, pol); u = "https://essai.fr/" + t
                L.append({"title": t, "url": u, "checksum": e}); F[u] = lambda x, a=(pol, e, n): netcdf(valeur(*a, LA, LO), lat, lon)
    return Reseau(("data.gouv.fr/api", json.dumps({"resources": L}).encode()), ("stations_ref.json", json.dumps(ref or {}).encode()), ("essai.fr", lambda u: F[u](u)))
