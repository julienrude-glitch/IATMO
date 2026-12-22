# Mesures horaires des stations européennes (AEE, service de téléchargement Parquet) : téléchargement, réduction, publication.
# Lancé par .github/workflows/aee_mesures.yml dans le dossier de la branche « aee » ; variables d'environnement : MODE, PAYS, POLLUANTS,
# ANNEES, MOIS, STATIONS, REFAIRE, BUDGET_MIN, PUBLIER (0 pour les essais locaux).
# Depuis le 22/12/2026 : la liste de fichiers rendue par l'API (POST /ParquetFile/urls) est complétée par les adresses directes des
# points déclarés dans les métadonnées (conteneurs airquality-p-e1a pour E1a, airquality-p pour E2a) : la liste de l'API omettait des
# points (Marseille 5 Avenues, FR03043, O3 : fichier présent à l'AEE, signalé par Laurent Letinois) et ne rendait aucun fichier E2a.
import os, io, re, csv, gzip, json, time, subprocess, urllib.request, urllib.error, datetime as dt
from concurrent.futures import ThreadPoolExecutor
import pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc

API = os.environ.get("AEE_API", "https://eeadmz1-downloads-api-appservice.azurewebsites.net")
META_URLS = [u for u in os.environ.get("AEE_META", "").split(",") if u] or [
    "https://discomap.eea.europa.eu/App/AQViewer/download?fqn=Airquality_Dissem.b2g.measurements&f=csv",   # métadonnées du visualiseur de l'AEE
    "https://ereporting.blob.core.windows.net/downloadservice/metadata.csv"]                               # extrait quotidien (secours)
MODE = os.environ.get("MODE", "essai")
ESSAI = MODE == "essai"
PAYS = [p.strip().upper() for p in os.environ.get("PAYS", "").split(",") if p.strip()] or (["FR"] if ESSAI else [])
POLLUANTS = [p.strip() for p in os.environ.get("POLLUANTS", "O3,NO2,NO").split(",") if p.strip()]
a = os.environ.get("ANNEES", "2013-2026").split("-"); AN1, AN2 = int(a[0]), int(a[-1])
m = os.environ.get("MOIS", "4-9").split("-"); MO1, MO2 = int(m[0]), int(m[-1])
STATIONS = os.environ.get("STATIONS", "fond")                     # « fond » ou « toutes »
REFAIRE = os.environ.get("REFAIRE", "false") == "true"
BUDGET = float(os.environ.get("BUDGET_MIN", "300")) * 60
PUBLIER = os.environ.get("PUBLIER", "1") == "1"
JEUX = [(2, "E1a"), (1, "E2a")]
BLOB = os.environ.get("AEE_BLOB", "https://eeadmz1batchservice02.blob.core.windows.net").rstrip("/")
CONTENEURS = {2: "airquality-p-e1a", 1: "airquality-p"}             # E1a validées, E2a provisoires (adresses vérifiées le 22/12/2026)
DIRECTS = os.environ.get("DIRECTS", "1") != "0"                    # adresses directes des points des métadonnées absents de la liste de l'API
EXCLUS = {"traffic", "industrial"}                                 # « fond » : tout point qui n'est pas explicitement trafic ou industriel                                    # validées 2013-…, puis provisoires (depuis 2023) ; E1a prioritaire
CODES = {"SO2": 1, "PM10": 5, "O3": 7, "NO2": 8, "NOX as NO2": 9, "CO": 10, "NO": 38, "PM2.5": 6001}
UNITES = {"ug.m-3": 1.0, "µg/m3": 1.0, "ug/m3": 1.0, "mg.m-3": 1000.0, "mg/m3": 1000.0}
T0 = time.time()
OUT = "essai" if ESSAI else "."
COORD_URLS = [u for u in os.environ.get("AEE_COORD", "").split(",") if u] or [
    "https://air.discomap.eea.europa.eu/arcgis/rest/services/AirQuality/AirQualityDownloadServiceEUMonitoringStations/MapServer/0/query",
    "https://forest.discomap.eea.europa.eu/arcgis/rest/services/AirQuality/AirQualityDownloadServiceEUMonitoringStations/MapServer/0/query"]
PAUSE = float(os.environ.get("AEE_PAUSE", "15"))                   # attente entre deux essais (s), multipliée par le rang de l'essai
UA = {"User-Agent": "Quel Air (recherche ozone-temperature)"}

def requete(url, corps=None, essais=4, delai=600):
    for k in range(essais):
        try:
            data = json.dumps(corps).encode() if corps is not None else None
            h = dict(UA, **({"Content-Type": "application/json"} if corps is not None else {}))
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h, method="POST" if corps is not None else "GET"), timeout=delai) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            txt = e.read()[:500]
            if e.code < 500 and e.code != 429: return e.code, txt
            err = f"HTTP {e.code}"
        except Exception as e:
            err = f"{type(e).__name__}: {str(e)[:200]}"
        time.sleep(PAUSE * (k + 1))
    raise RuntimeError(f"{url} : {err}")

def norm(sp):                                                      # identifiant de point de prélèvement comparable : sans préfixe pays, en minuscules
    return str(sp).strip().split("/")[-1].lower()

def publier(msg):
    if not PUBLIER: print("(non publié)", msg); return
    subprocess.run(["git", "add", "-A"], check=True)
    if subprocess.run(["git", "diff", "--cached", "--quiet"]).returncode == 0: return
    subprocess.run(["git", "commit", "-qm", msg], check=True)
    for k in range(3):
        if subprocess.run(["git", "push", "-q", "origin", "HEAD:refs/heads/aee"]).returncode == 0: print("publié :", msg); return
        time.sleep(15)
    raise SystemExit("échec de la publication")

# ---------- Métadonnées des stations (point de prélèvement → station, type, zone, coordonnées)
def metadonnees(journal):
    erreurs = []
    for url in META_URLS:
        try:
            st, brut = requete(url, delai=900)
            if st == 200 and brut.count(b"\n") >= 2: break
            erreurs.append(f"{url} : HTTP {st}")
        except Exception as e: erreurs.append(str(e)[:200])
    else: raise RuntimeError(" ; ".join(erreurs))
    journal["meta_source"] = url; journal["meta_erreurs_avant"] = erreurs
    txt = brut.decode("utf-8-sig", "replace")
    lignes = txt.splitlines()
    sep = max([",", ";", "\t"], key=lambda s: lignes[0].count(s))
    lecteur = csv.DictReader(io.StringIO(txt), delimiter=sep)
    cols = lecteur.fieldnames or []
    journal["meta_colonnes"] = cols
    def col(*mots, exclure=()):
        for c in cols:
            l = c.lower()
            if all(w in l for w in mots) and not any(x in l for x in exclure): return c
    C = {"sp": col("sampling", "point", exclure=("type", "name")), "station": col("eoi") or col("station", "code") or col("station", "id"),
         "pays": col("country"), "polluant": col("pollutant"), "lon": col("longitude"), "lat": col("latitude"), "alt": col("altitude"),
         "type": col("station", "type"), "zone": col("station", "area") or col("area"), "nom": col("station", "name"),
         "debut": col("begin") or col("start"), "fin": col("end", exclure=("legend",)), "fuseau": col("timezone") or col("time", "zone"),
         "nat": col("natcode") or col("national", "code")}
    journal["meta_correspondance"] = C
    if not C["sp"]: raise RuntimeError(f"colonne du point de prélèvement introuvable parmi {cols}")
    meta = {"sp": {}, "st": {}, "nat": {}}                         # par point de prélèvement, par (pays, code européen), par (pays, code national)
    for r in lecteur:
        info = {n: (r.get(c, "") if c else "") for n, c in C.items()}
        k = norm(info["sp"])
        if k and k not in meta["sp"]: meta["sp"][k] = info
        cle = (info["pays"].strip().upper(), info["station"].strip().upper())
        if all(cle) and cle not in meta["st"]: meta["st"][cle] = info
        cn = (info["pays"].strip().upper(), info["nat"].strip().upper())
        if all(cn) and cn not in meta["nat"]: meta["nat"][cn] = info
    journal["meta_points"] = len(meta["sp"]); journal["meta_stations"] = len(meta["st"])
    journal["meta_types"] = dict(_compte(v["type"] for v in meta["sp"].values()))
    journal["meta_zones"] = dict(_compte(v["zone"] for v in meta["sp"].values()))
    journal["meta_fuseaux"] = dict(_compte(v["fuseau"].split("/")[-1] for v in meta["st"].values()))
    return meta, lignes[:200]

def coordonnees(journal):
    """Coordonnées des stations (couche « AQ Stations » du service cartographique de l'AEE), par code européen de station."""
    err = []
    for url in COORD_URLS:
        try: return _coordonnees(url, journal)
        except Exception as e: err.append(str(e)[:200])
    raise RuntimeError(" ; ".join(err))

def _coordonnees(COORD_URL, journal):
    import urllib.parse
    out, off, champs, cle = {}, 0, None, None
    while True:
        q = {"where": "1=1", "outFields": "*", "outSR": "4326", "returnGeometry": "true", "f": "json", "resultOffset": off, "resultRecordCount": 2000}
        st, brut = requete(COORD_URL + "?" + urllib.parse.urlencode(q), delai=300)
        if st != 200: raise RuntimeError(f"coordonnées : HTTP {st} {brut[:200]!r}")
        d = json.loads(brut)
        if "error" in d: raise RuntimeError(f"coordonnées : {str(d['error'])[:300]}")
        feats = d.get("features", [])
        if champs is None:
            champs = [f.get("name") for f in d.get("fields", [])]; journal["coord_champs"] = champs; journal["coord_exemple"] = feats[:2]
            cle = next((c for c in champs if "eoi" in c.lower()), None) or next((c for c in champs if "station" in c.lower() and "code" in c.lower()), None)
            journal["coord_cle"] = cle
            if not cle: raise RuntimeError(f"code de station introuvable parmi {champs}")
        for f in feats:
            a, g = f.get("attributes") or {}, f.get("geometry") or {}
            code = str(a.get(cle) or "").strip().upper()
            if code and g.get("x") is not None and g.get("y") is not None: out.setdefault(code, (round(g["x"], 5), round(g["y"], 5)))
        off += len(feats)
        if not feats or (not d.get("exceededTransferLimit") and len(feats) < 2000) or off > 300000: break
    journal["coord_stations"] = len(out)
    return out

def vide(x):
    try: return x is None or str(x).strip() == "" or float(x) != float(x)
    except Exception: return True

def trouver(meta, ident, cc=""):
    """Métadonnées d'un point : identifiant exact, sinon code de station, européen ou national, contenu dans l'identifiant, seul ou en
    joignant deux ou trois morceaux voisins (SPO-FR01001_7 → FR01001 ; SPO.01.0001.1557.8.1 → 010001 ; SP_01022001_7_8 → 01022001)."""
    loc = str(ident).strip()
    if "/" in loc: cc = cc or loc.split("/", 1)[0]; loc = loc.split("/")[-1]
    i = meta["sp"].get(loc.lower())
    if i is not None: return i
    toks = [t for t in re.split(r"[^A-Za-z0-9]+", loc) if t]
    cands = set(toks) | {toks[k] + toks[k + 1] for k in range(len(toks) - 1)} | {toks[k] + toks[k + 1] + toks[k + 2] for k in range(len(toks) - 2)}
    meilleur = None
    for c in cands:
        if len(c) < 4: continue
        for d in ("st", "nat"):
            j = meta.get(d, {}).get((cc.upper(), c.upper()))
            if j is not None and (meilleur is None or len(c) > meilleur[0] or (len(c) == meilleur[0] and d == "st")): meilleur = (len(c), j)
    return meilleur[1] if meilleur else None

def trouver_cle(meta, nom, pays):
    """Station et polluant d'un nom de fichier (pour rapprocher les noms E1a d'un point des candidats E2a) : forme courte
    SPO-<station>_<code> ou identifiant des métadonnées ; à défaut, le nom en minuscules."""
    n = str(nom).split("/")[-1]
    m_ = RE_ID.match(n) or RE_COURT.match(n)
    if m_: return (m_.group(1).upper(), int(m_.group(2)))
    i = meta["sp"].get(n.lower())
    if i is not None: return (i.get("station", "").strip().upper(), code_polluant(i.get("polluant")))
    return n.lower()

def decalage(fuseau):                                              # « …/timezone/UTC+01 » → 1 ; inconnu → None
    m_ = re.search(r"UTC([+-]\d{1,2})?(?::?(\d{2}))?\s*$", str(fuseau))
    if not m_: return None
    return int(m_.group(1) or 0) + (0.5 if m_.group(2) == "30" else 0)

def _compte(it):
    d = {}
    for x in it: d[x] = d.get(x, 0) + 1
    return sorted(d.items(), key=lambda kv: -kv[1])[:30]

def ecrire_stations(meta):
    with gzip.open(f"{OUT}/stations.csv.gz", "wt", encoding="utf-8", newline="") as f:
        w = csv.writer(f); cles = ["sp", "station", "nat", "pays", "polluant", "lon", "lat", "alt", "type", "zone", "nom", "debut", "fin", "fuseau"]
        w.writerow(cles)
        for k in sorted(meta["sp"]): w.writerow([meta["sp"][k][c] for c in cles])

# ---------- Liste des fichiers d'un pays et d'un jeu
def liste(pays, jeu, polluants=None):
    corps = {"countries": [pays], "cities": [], "pollutants": POLLUANTS if polluants is None else polluants, "dataset": jeu,
             "dateTimeStart": f"{AN1}-01-01T00:00:00Z", "dateTimeEnd": f"{AN2}-12-31T23:59:59Z", "aggregationType": "hour", "source": "API"}
    st, brut = requete(API + "/ParquetFile/urls", corps)
    if st != 200: raise RuntimeError(f"liste {pays} jeu {jeu} : HTTP {st} {brut[:300]!r}")
    txt = brut.decode("utf-8", "replace")
    return [l.strip().strip('"') for l in txt.splitlines() if l.strip().strip('"').lower().startswith("http")], txt[:2000]

# ---------- Lecture et réduction d'un fichier Parquet
def reduire(contenu, stats):
    t = pq.read_table(io.BytesIO(contenu))
    noms = {c.lower(): c for c in t.column_names}
    def c(n): return t.column(noms[n.lower()]) if n.lower() in noms else None
    if not stats.get("schema"): stats["schema"] = str(t.schema)
    n0 = t.num_rows; stats["lignes_lues"] = stats.get("lignes_lues", 0) + n0
    agg, val, ver, uni = c("AggType"), c("Validity"), c("Verification"), c("Unit")
    start, valeur, sp, pol = c("Start"), c("Value"), c("Samplingpoint"), c("Pollutant")
    if start is None or valeur is None or sp is None: raise RuntimeError(f"colonnes inattendues : {t.column_names}")
    if not pa.types.is_timestamp(start.type):
        start = pc.strptime(pc.cast(start, pa.string()), format="%Y-%m-%d %H:%M:%S", unit="s", error_is_null=True)
    start = pc.cast(start, pa.timestamp("s"))
    for nom, col in (("agg", agg), ("validite", val), ("verification", ver), ("unite", uni)):
        if col is not None:
            d = stats.setdefault(nom, {})
            for x in pc.value_counts(col).to_pylist(): d[str(x["values"])] = d.get(str(x["values"]), 0) + x["counts"]
    masque = pc.is_valid(start)                                    # la validité est appliquée après le choix E1a / E2a (voir traiter_pays)
    if agg is not None: masque = pc.and_(masque, pc.equal(pc.cast(agg, pa.string()), "hour"))
    an, mo = pc.year(start), pc.month(start)
    masque = pc.and_(masque, pc.and_(pc.and_(pc.greater_equal(an, AN1), pc.less_equal(an, AN2)), pc.and_(pc.greater_equal(mo, MO1), pc.less_equal(mo, MO2))))
    fac = pa.array([1.0] * n0, pa.float64())
    if uni is not None and n0:                                     # µg/m³ ; mg/m³ converti ; autre unité écartée (comptée dans « unite »)
        u = pc.cast(uni, pa.string()); uq = pc.unique(u)
        fac = pc.take(pa.array([UNITES.get(x, float("nan")) if x is not None else 1.0 for x in uq.to_pylist()], pa.float64()), pc.index_in(u, value_set=uq))
        masque = pc.and_(masque, pc.invert(pc.is_nan(fac)))
    if pol is not None and pa.types.is_integer(pol.type): pid = pc.cast(pol, pa.int16())
    elif pol is not None and n0:                                   # identifiant sous forme d'adresse (…/pollutant/7) : numéro final
        u = pc.cast(pol, pa.string()); uq = pc.unique(u)
        def num(x):
            f = re.findall(r"(\d+)\s*$", str(x)) if x is not None else []
            return int(f[-1]) if f else CODES.get(str(x), -1)
        pid = pc.take(pa.array([num(x) for x in uq.to_pylist()], pa.int16()), pc.index_in(u, value_set=uq))
    else: pid = pa.array([-1] * n0, pa.int16())
    voulus = pa.array(sorted({CODES[p] for p in POLLUANTS if p in CODES}), pa.int16())
    if len(voulus): masque = pc.and_(masque, pc.is_in(pid, value_set=voulus))
    r = pa.table({"sp": pc.cast(sp, pa.string()), "pol": pid, "t": start,
                  "v": pc.cast(pc.round(pc.multiply(pc.cast(valeur, pa.float64()), fac), 1), pa.float32()),
                  "val": pc.cast(pc.fill_null(val, -1), pa.int8()) if val is not None else pa.array([1] * n0, pa.int8()),
                  "ver": pc.cast(ver, pa.int8()) if ver is not None else pa.array([0] * n0, pa.int8())}).filter(masque)
    stats["lignes_gardees"] = stats.get("lignes_gardees", 0) + r.num_rows
    if r.num_rows:
        tmin, tmax = pc.min(r["t"]).as_py(), pc.max(r["t"]).as_py()
        stats["t_min"] = min(filter(None, [stats.get("t_min"), str(tmin)])); stats["t_max"] = max(filter(None, [stats.get("t_max"), str(tmax)]))
    return r

def telecharger(url):
    st, brut = requete(url, delai=600)
    if st != 200: raise RuntimeError(f"HTTP {st}")
    return brut

def code_polluant(uri):                                            # « …/pollutant/7 » → 7 ; notation → code ; inconnu → None
    f = re.findall(r"(\d+)\s*$", str(uri or ""))
    return int(f[-1]) if f else CODES.get(str(uri or "").strip())

RE_ID = re.compile(r"^SPO-(.+)_(\d{5})_\d+$")                      # identifiant des métadonnées : SPO-FR03043_00007_100
RE_COURT = re.compile(r"^SPO-([^_]+)_(\d+)$")                       # forme courte des fichiers français : SPO-FR03043_7

def style_noms(urls):
    """Forme des noms de fichier d'un pays dans la liste de l'API : « court » (France), « id » (identifiant des métadonnées : Pays-Bas,
    Suède, Belgique), « propre » (forme propre au pays : Allemagne, Espagne, Italie, Pologne, Autriche…), « inconnu » (liste vide)."""
    noms = [u.rsplit("/", 1)[-1].rsplit(".", 1)[0] for u in urls]
    if not noms: return "inconnu"
    ide = sum(1 for n in noms if RE_ID.match(n)); court = sum(1 for n in noms if RE_COURT.match(n))
    return "court" if court >= 0.5 * len(noms) else "id" if ide >= 0.5 * len(noms) else "propre"

def noms_candidats(info, style):
    """Noms de fichier possibles d'un point des métadonnées, dans l'ordre d'essai selon la forme du pays : forme courte
    « SPO-<station>_<code> » (France : SPO-FR03043_7) et identifiant des métadonnées (SPO-NL00003_00007_100) ; aucun si le pays
    nomme ses fichiers autrement (pas de nom devinable, et risque de compter deux fois un même point sous deux noms)."""
    if style == "propre": return []
    sp = str(info.get("sp", "")).strip().split("/")[-1]
    m_ = RE_ID.match(sp); court = f"SPO-{m_.group(1)}_{int(m_.group(2))}" if m_ else None
    out = [court, sp] if style in ("court", "inconnu") else [sp, court]
    return [n for k, n in enumerate(out) if n and n not in out[:k]]

def points_directs(meta, pays, deja, style):
    """Points des métadonnées du pays (polluants voulus, stations de fond si STATIONS = fond) dont aucun nom candidat n'est déjà
    connu (deja : noms de fichier normalisés) : liste de listes de noms à essayer."""
    if style == "propre": return []
    voulus = {CODES[p] for p in POLLUANTS if p in CODES}
    out, vus = [], set()
    for info in meta["sp"].values():
        if info.get("pays", "").strip().upper() != pays: continue
        if voulus and code_polluant(info.get("polluant")) not in voulus: continue
        if STATIONS == "fond" and info.get("type", "").strip().lower() in EXCLUS: continue
        noms = noms_candidats(info, style)
        if not noms or any(n.lower() in deja for n in noms): continue
        cle = noms[0].lower()
        if cle in vus: continue
        vus.add(cle); out.append(noms)
    return out

def _premier(jeu, pays, noms):
    """Premier nom qui existe dans le conteneur du jeu : (url, contenu) ; None si tous répondent 404 ; exception sinon."""
    err = None
    for n in noms:
        u = f"{BLOB}/{CONTENEURS[jeu]}/{pays}/{n}.parquet"
        try:
            st, brut = requete(u, delai=600)
            if st == 200: return u, brut
            if st not in (404, 400): err = RuntimeError(f"{n} : HTTP {st}")
        except Exception as e: err = e
    return err

# ---------- Un pays
def traiter_pays(pays, meta, journal):
    J = {"pays": pays, "debut": dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds"), "jeux": {}}
    par_an, prio = {}, {}
    noms_e1a = []                                                  # noms des fichiers E1a obtenus (API et adresses directes), essayés ensuite en E2a
    style = "inconnu"                                              # forme des noms de fichier du pays, lue dans la liste E1a de l'API
    for jeu, nomjeu in JEUX:
        S = {}; J["jeux"][nomjeu] = S
        try:
            urls, brut = liste(pays, jeu)
            if not urls:                                           # liste vide : nouvel essai sans filtre de polluant, tri par le nom de fichier
                urls, brut = liste(pays, jeu, []); S["repli_sans_polluant"] = len(urls)
        except Exception as e:
            S["erreur"] = str(e)[:300]; print(pays, nomjeu, "liste impossible :", e)
            if not (DIRECTS and meta["sp"]): continue
            urls, brut = [], ""                                    # liste de l'API indisponible : adresses directes seules
        S["fichiers_liste"] = len(urls)
        # Tri avant téléchargement : le nom de fichier est le point de prélèvement (SPO-FR01001_7), terminé par le code du polluant
        def utile(u):                                              # (le polluant n'est pas lu dans le nom : format propre à chaque pays)
            b = u.rsplit("/", 1)[-1].rsplit(".", 1)[0]
            info = trouver(meta, b, pays)
            if STATIONS == "fond" and info is not None and info["type"].strip().lower() in EXCLUS: return "type"
            return "" if info is not None or not meta["sp"] else "inconnu"
        liste_api_tous = list(urls)
        tri = [utile(u) for u in urls]
        S["ecartes_polluant"] = tri.count("polluant"); S["ecartes_type"] = tri.count("type"); S["inconnus_meta"] = tri.count("inconnu")
        urls = [u for u, k in zip(urls, tri) if k in ("", "inconnu")]
        S["fichiers"] = len(urls); S["exemples"] = urls[:5]; S["hote"] = sorted({u.split("/")[2] for u in urls})
        # Adresses directes (22/12/2026) : points des métadonnées absents de la liste de l'API (ni par son nom, ni par la liste E1a pour E2a)
        groupes = []
        if DIRECTS and meta["sp"]:
            deja = {u.rsplit("/", 1)[-1].rsplit(".", 1)[0].lower() for u in liste_api_tous}   # noms déjà listés par l'API pour ce jeu
            if jeu == 2: style = style_noms(liste_api_tous)
            S["style_noms"] = style
            groupes = points_directs(meta, pays, deja, style)
            if jeu == 1:                                           # E2a : nom du fichier E1a quand il est connu, puis les formes candidates
                connus = {}
                for n in noms_e1a: connus.setdefault(trouver_cle(meta, n, pays), []).append(n)
                groupes = [connus.get(trouver_cle(meta, g[0], pays), []) + [x for x in g if x not in connus.get(trouver_cle(meta, g[0], pays), [])] for g in groupes]
                deja_g = {x.lower() for g in groupes for x in g} | deja
                groupes += [[n] for n in noms_e1a if n.lower() not in deja_g]
            if ESSAI: groupes = sorted(groupes, key=lambda g: 0 if any("FR03043" in x for x in g) else 1)[:15]   # essai : Marseille 5 Avenues d'abord (cas signalé)
        S["directs_essayes"] = len(groupes)
        if ESSAI:
            with open(f"essai/urls_{pays}_{nomjeu}.txt", "w") as f: f.write(brut + ("\n…" if len(brut) >= 2000 else ""))
            urls = urls[:15]
        ok = err = 0; t1 = time.time(); trouves = absents = derr = 0
        def taches():                                              # (url, contenu ou exception) : fichiers de l'API, puis adresses directes
            with ThreadPoolExecutor(8) as ex:
                for u, res in zip(urls, ex.map(lambda u: _essayer(u), urls)): yield u, res, False
                for g, res in zip(groupes, ex.map(lambda g: _premier(jeu, pays, g), groupes)):
                    if res is None: yield None, None, True
                    elif isinstance(res, Exception): yield f"{CONTENEURS[jeu]}/{pays}/{g[0]}", res, True
                    else: yield res[0], res[1], True
        for u, res, direct in taches():
                if direct and u is None: absents += 1; continue
                if isinstance(res, Exception):
                    err += 1; derr += direct; S.setdefault("echecs", []).append(f"{u.split('/')[-1]} : {str(res)[:120]}"); continue
                if direct:
                    trouves += 1
                    if len(S.setdefault("directs_exemples", [])) < 10: S["directs_exemples"].append(u)
                if jeu == 2: noms_e1a.append(u.rsplit("/", 1)[-1].rsplit(".", 1)[0])
                ok += 1; S["octets"] = S.get("octets", 0) + len(res)
                try: r = reduire(res, S)
                except Exception as e: err += 1; S.setdefault("echecs", []).append(f"{u.split('/')[-1]} : lecture {str(e)[:120]}"); continue
                if ESSAI and ok <= 2:                              # deux fichiers bruts décrits en clair, pour vérifier le format
                    tb = pq.read_table(io.BytesIO(res))
                    with open(f"essai/brut_{pays}_{nomjeu}_{ok}.txt", "w") as f:
                        f.write(u + "\n\n" + str(tb.schema) + "\n\n" + "\n".join(json.dumps(x, default=str) for x in tb.slice(0, 40).to_pylist()))
                if r.num_rows == 0: continue
                r = r.append_column("src", pa.array([jeu] * r.num_rows, pa.int8()))
                ans = pc.year(r["t"])
                for an in pc.unique(ans).to_pylist(): par_an.setdefault(an, []).append(r.filter(pc.equal(ans, an)))
        S.update(telecharges=ok, erreurs=err, minutes=round((time.time() - t1) / 60, 1), directs_trouves=trouves, directs_absents=absents, directs_erreurs=derr)
        if "echecs" in S: S["echecs"] = S["echecs"][:20]
        print(pays, nomjeu, f"{ok} fichiers (dont {trouves} par adresse directe, {absents} adresses sans fichier), {err} erreurs, {S.get('lignes_gardees', 0)} lignes gardées")
    # Jointure aux métadonnées, choix des stations, doublons E1a/E2a, écriture par année et par polluant
    vus, joints, garde_sp, infos = set(), set(), {}, {}
    total = 0; fichiers = []
    for an in sorted(par_an):
        t = pa.concat_tables(par_an[an])
        for s in t["sp"].unique().to_pylist():
            vus.add(s)
            if s not in infos: infos[s] = trouver(meta, s, pays)
            info = infos[s]
            if info is not None: joints.add(s)
            garde_sp[s] = STATIONS == "toutes" or info is None or info["type"].strip().lower() not in EXCLUS
        par_an[an] = t
    J["points"] = len(vus); J["points_joints"] = len(joints)
    taux = len(joints) / len(vus) if vus else 0.0
    J["taux_jointure"] = round(taux, 3)
    if vus and taux < 0.5: J["alerte"] = "moins de la moitié des points retrouvés dans les métadonnées (points inconnus gardés)"
    J["types_gardes"] = dict(_compte((infos.get(s) or {}).get("type", "inconnu") or "vide" for s, g in garde_sp.items() if g))
    garde = pa.array([s for s, g in garde_sp.items() if g], pa.string())
    J["points_gardes"] = len(garde)
    os.makedirs(f"{OUT}/horaire/{pays}", exist_ok=True)
    J["decalages"] = ecrire_points(f"{OUT}/horaire/{pays}/points.csv", garde.to_pylist(), infos)
    for an in sorted(par_an):
        t = par_an[an]
        t = t.filter(pc.is_in(t["sp"], value_set=garde))
        if t.num_rows == 0: continue
        t = t.sort_by([("pol", "ascending"), ("sp", "ascending"), ("t", "ascending"), ("src", "descending")])   # E1a (2) avant E2a (1)
        # doublons (même point, même polluant, même heure) : la première ligne (E1a) est gardée
        t = t.combine_chunks()
        cle = pc.binary_join_element_wise(t["sp"], pc.cast(t["pol"], pa.string()), pc.cast(pc.cast(t["t"], pa.int64()), pa.string()), "|").combine_chunks()
        t = t.filter(pc.not_equal(cle, pa.concat_arrays([pa.array([""]), cle[:-1]])))
        # Validité, après le choix E1a / E2a : une heure déclarée non valide dans les données validées n'est pas remplacée par la donnée provisoire
        ok = pc.and_(pc.greater_equal(t["val"], 1), pc.is_valid(t["v"]))
        J["lignes_non_valides"] = J.get("lignes_non_valides", 0) + t.num_rows - pc.sum(pc.cast(ok, pa.int64())).as_py()
        t = t.filter(ok)
        for pid in pc.unique(t["pol"]).to_pylist():
            sub = t.filter(pc.equal(t["pol"], pid))
            nom = {v: k for k, v in CODES.items()}.get(pid, str(pid)).replace(" as NO2", "").replace(".", "")
            chemin = f"{OUT}/horaire/{pays}/{an}_{nom}.parquet"
            sub = sub.select(["sp", "t", "v", "val", "ver", "src"]).cast(pa.schema([("sp", pa.dictionary(pa.int32(), pa.string())), ("t", pa.timestamp("s")), ("v", pa.float32()),
                                                     ("val", pa.int8()), ("ver", pa.int8()), ("src", pa.int8())]))
            pq.write_table(sub, chemin, compression="zstd", compression_level=9)
            total += sub.num_rows; fichiers.append([chemin, sub.num_rows, os.path.getsize(chemin)])
    J["lignes_ecrites"] = total; J["fichiers_ecrits"] = len(fichiers); J["octets_ecrits"] = sum(f[2] for f in fichiers)
    J["fin"] = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds")
    trop = [f for f in fichiers if f[2] > 95e6]
    if trop: J["alerte_taille"] = trop
    return J

def ecrire_points(chemin, sps, infos):
    """Table des points : station, type, zone, coordonnées, fuseau des heures publiées (t + decalage_h = heure locale fixe ; t − decalage_h = TU)."""
    dec = {}
    with open(chemin, "w", newline="") as f:
        w = csv.writer(f); w.writerow(["sp", "station", "type", "zone", "lon", "lat", "alt", "fuseau", "decalage_h"])
        for s in sorted(sps):
            i = infos.get(s) or {}
            d = decalage(i.get("fuseau", "")) if i else None; dec[str(d)] = dec.get(str(d), 0) + 1
            w.writerow([s, i.get("station", ""), i.get("type", ""), i.get("zone", ""), i.get("lon", ""), i.get("lat", ""), i.get("alt", ""), i.get("fuseau", "").split("/")[-1], "" if d is None else d])
    return dec

def mode_stations(meta, journal):
    """Mode « stations » : refait points.csv de chaque pays déjà publié avec les métadonnées et coordonnées du jour, sans retélécharger."""
    for pays in sorted(os.listdir("horaire")) if os.path.isdir("horaire") else []:
        rep = f"horaire/{pays}"
        fic = sorted(f for f in os.listdir(rep) if f.endswith(".parquet"))
        if not fic: continue
        sps = set()
        for f in fic: sps.update(pq.read_table(f"{rep}/{f}", columns=["sp"]).column("sp").unique().to_pylist())
        infos = {s: trouver(meta, s, pays) for s in sps}
        joints = [s for s in sps if infos[s] is not None]
        coords = [s for s in joints if not (vide(infos[s]["lon"]) or vide(infos[s]["lat"]))]
        dec = ecrire_points(f"{rep}/points.csv", sorted(sps), infos)
        journal["pays"][pays] = {"pays": pays, "points": len(sps), "points_joints": len(joints), "taux_jointure": round(len(joints) / len(sps), 3),
                                 "avec_coordonnees": len(coords), "decalages": dec,
                                 "types": dict(_compte((infos[s] or {}).get("type", "inconnu") or "vide" for s in sps))}
        print(pays, f"{len(sps)} points, {len(joints)} rapprochés, {len(coords)} avec coordonnées")

def _essayer(u):
    try: return telecharger(u)
    except Exception as e: return e

def pays_disponibles():
    st, brut = requete(API + "/Country")
    if st != 200: raise RuntimeError(f"liste des pays : HTTP {st}")
    d = json.loads(brut)
    out = []
    for x in d:
        code = x.get("countryCode") or x.get("code") or x.get("CountryCode") if isinstance(x, dict) else x
        if code: out.append(str(code).upper())
    return out, d

LISEZMOI = """# Mesures horaires des stations européennes (AEE)

Source : service de téléchargement de l'Agence européenne pour l'environnement (fichiers Parquet, eeadmz1-downloads-api-appservice.azurewebsites.net),
données validées E1a (prioritaires) et données provisoires E2a ; métadonnées des points de prélèvement : discomap.eea.europa.eu.
Branche alimentée par la tâche .github/workflows/aee_mesures.yml et le script aee_mesures.py de la branche principale.

- horaire/PAYS/ANNEE_POLLUANT.parquet : colonnes sp (point de prélèvement), t (début de l'heure, tel que publié par l'AEE : heure
  fixe du pays, sans heure d'été ; t − decalage_h = TU, decalage_h dans points.csv ; vérifié pour la France le 17/12/2026 :
  UTC+1, séries identiques à Geod'air décalées d'une heure),
  v (µg/m³, arrondi au dixième), val (validité AEE, toujours ≥ 1 : les lignes non valides sont écartées), ver (vérification :
  1 validée, 2 préliminaire, 3 non vérifiée), src (2 = E1a, 1 = E2a). Une heure présente dans E1a n'est jamais reprise de E2a,
  même si E1a la déclare non valide.
- Stations de fond : tout point qui n'est pas explicitement de type traffic ou industrial dans les métadonnées (type vide ou point
  inconnu : gardé ; le type est dans points.csv).
- horaire/PAYS/points.csv : points gardés, avec station (code européen), type, zone, coordonnées, altitude, fuseau et decalage_h.
- stations.csv.gz : tous les points de prélèvement des métadonnées de l'AEE (station, pays, polluant, coordonnées, altitude,
  type : background, traffic, industrial ; zone ; fuseau). Rapprochement : identifiant exact, sinon code de station contenu
  dans le nom du fichier (SPO-FR01001_7 → FR01001).
- Coordonnées : celles des métadonnées si présentes, sinon celles de la couche « AQ Stations » du service cartographique de l'AEE
  (air.discomap.eea.europa.eu), par code de station. Le fuseau des métadonnées valait UTC+01 pour toutes les stations le 17/12/2026.
- Fichiers : liste rendue par l'API du service (POST /ParquetFile/urls), complétée depuis le 22/12/2026 par les adresses directes
  des points déclarés dans les métadonnées : https://eeadmz1batchservice02.blob.core.windows.net/airquality-p-e1a/PAYS/NOM.parquet
  (E1a) et …/airquality-p/PAYS/NOM.parquet (E2a), NOM étant la forme courte SPO-<station>_<code polluant> (France) ou l'identifiant
  des métadonnées (Pays-Bas, Suède, Belgique…). La liste de l'API omettait des points (ex. FR03043 Marseille 5 Avenues, O3) et ne
  rendait aucun fichier E2a le 17/12/2026. Pays aux noms de fichier propres (Allemagne, Espagne, Italie, Pologne, Autriche…) : seuls
  les fichiers de la liste de l'API, et en E2a les mêmes noms que leurs fichiers E1a. journal.json : directs_essayes, directs_trouves,
  directs_absents (adresses sans fichier), directs_exemples.
- journal.json : déroulement des 30 derniers passages ; fait.json : pays terminés et paramètres.
- Mode « stations » de la tâche : relit les métadonnées et les coordonnées de l'AEE et refait stations.csv.gz et les points.csv de
  tous les pays publiés, sans retélécharger les mesures (à lancer quand les services de l'AEE répondent).
- essai/ : sorties du mode essai (France, 15 fichiers par jeu de données, fichiers bruts décrits en clair).
"""

def main():
    os.makedirs("essai" if ESSAI else "horaire", exist_ok=True)
    with open("LISEZMOI.md", "w") as f: f.write(LISEZMOI)
    journal = {"mode": MODE, "lance": dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds"), "polluants": POLLUANTS, "annees": [AN1, AN2],
               "mois": [MO1, MO2], "stations": STATIONS, "pays": {}}
    meta, extrait = {"sp": {}, "st": {}, "nat": {}}, []
    try:
        meta, extrait = metadonnees(journal)
        try:                                                       # coordonnées absentes de l'extrait quotidien : complétées par code de station
            co = coordonnees(journal); n = 0
            for info in list(meta["sp"].values()) + list(meta["st"].values()):
                if (vide(info["lon"]) or vide(info["lat"])) and info["station"].strip().upper() in co:
                    info["lon"], info["lat"] = co[info["station"].strip().upper()]; n += 1
            journal["coord_completees"] = n
        except Exception as e: journal["coord_erreur"] = str(e)[:400]; print("coordonnées :", e)
        journal["coord_manquantes"] = sum(1 for v in meta["st"].values() if vide(v["lon"]) or vide(v["lat"]))
        ecrire_stations(meta)
    except Exception as e:
        journal["meta_erreur"] = str(e)[:500]; print("métadonnées :", e)
        if not ESSAI and STATIONS == "fond": _ecrire_journal(journal); publier("AEE : métadonnées indisponibles"); raise SystemExit("métadonnées indisponibles : arrêt (stations de fond impossibles à choisir)")
    if MODE == "stations":
        if not meta["sp"]: _ecrire_journal(journal); publier("AEE stations : métadonnées indisponibles"); raise SystemExit("métadonnées indisponibles : rien n'est changé")
        mode_stations(meta, journal)
        journal["fin"] = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds"); journal["minutes"] = round((time.time() - T0) / 60, 1)
        _ecrire_journal(journal); publier("AEE stations : métadonnées, coordonnées et tables des points"); return
    if ESSAI:
        with open("essai/metadonnees_extrait.csv", "w") as f: f.write("\n".join(extrait))
        try: journal["pays_api"] = pays_disponibles()[1]                # format de la liste des pays, pour le mode complet sans pays choisi
        except Exception as e: journal["pays_api_erreur"] = str(e)[:300]
        diag = {}                                                      # données provisoires (E2a) : quelles requêtes rendent des fichiers ?
        for nom, pays_, jeu, pols in (("FR_E2a_notations", "FR", 1, POLLUANTS), ("FR_E2a_sans_polluant", "FR", 1, []),
                                      ("FR_E2a_adresses", "FR", 1, [f"http://dd.eionet.europa.eu/vocabulary/aq/pollutant/{CODES[p]}" for p in POLLUANTS if p in CODES]),
                                      ("DE_E2a_notations", "DE", 1, POLLUANTS), ("FR_E1a_sans_polluant", "FR", 2, [])):
            try: u, b = liste(pays_, jeu, pols); diag[nom] = {"fichiers": len(u), "exemples": u[:3], "debut_reponse": b[:300]}
            except Exception as e: diag[nom] = {"erreur": str(e)[:300]}
        journal["diag_e2a"] = diag
    pays = PAYS
    if not pays:
        try: pays, brut = pays_disponibles(); journal["pays_api"] = brut if ESSAI else len(pays)
        except Exception as e: raise SystemExit(f"liste des pays impossible : {e}")
    fait = json.load(open("fait.json")) if os.path.exists("fait.json") else {}
    params = {"polluants": POLLUANTS, "annees": [AN1, AN2], "mois": [MO1, MO2], "stations": STATIONS, "liste": "api+directe" if DIRECTS else "api"}
    for p in pays:
        if not ESSAI and not REFAIRE and fait.get(p, {}).get("params") == params: print(p, ": déjà fait"); continue
        if time.time() - T0 > BUDGET: journal["arret"] = f"budget de temps atteint avant {p} : relancer pour continuer"; print(journal["arret"]); break
        try: J = traiter_pays(p, meta, journal)
        except Exception as e: J = {"pays": p, "erreur": str(e)[:500]}; print(p, "erreur :", e)
        journal["pays"][p] = J
        if not ESSAI and "erreur" not in J and J.get("lignes_ecrites", 0) > 0:
            fait[p] = {"params": params, "date": J["fin"], "lignes": J["lignes_ecrites"]}
            json.dump(fait, open("fait.json", "w"), indent=1)
        _ecrire_journal(journal)
        publier(f"AEE {MODE} : {p}")
    journal["fin"] = dt.datetime.now(dt.timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds"); journal["minutes"] = round((time.time() - T0) / 60, 1)
    _ecrire_journal(journal); publier(f"AEE {MODE} : journal")

def _ecrire_journal(journal):
    if ESSAI: json.dump(journal, open("essai/journal.json", "w"), indent=1, ensure_ascii=False, default=str); return
    tous = json.load(open("journal.json")) if os.path.exists("journal.json") else []
    if tous and tous[-1].get("lance") == journal["lance"]: tous[-1] = journal
    else: tous.append(journal)
    json.dump(tous[-30:], open("journal.json", "w"), indent=1, ensure_ascii=False, default=str)

if __name__ == "__main__":
    main()
