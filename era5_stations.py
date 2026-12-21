# Météo horaire ERA5 aux stations de fond (API d'archive d'Open-Meteo, réanalyses ERA5 ou ERA5-Land, licence CC BY 4.0),
# pour le projet ozone-température (Gilles Foret, Matthias Beekmann). Lancé par .github/workflows/era5_stations.yml dans le
# dossier de la branche « era5 » du dépôt. Variables d'environnement (toutes facultatives) :
#   MODE      essai (3 stations, saison la plus récente) ou complet (défaut)
#   MODELE    era5 (défaut, 0,25°, 10 variables) ou era5_land (0,1°, 6 variables de surface)
#   PAYS      FR (défaut) ; autre code : stations de fond de l'AEE dont les coordonnées sont connues (branche aee)
#   ANNEES    2013-2026 ; MOIS 4-9 (avril à septembre, comme les mesures de l'AEE)
#   BUDGET    appels décomptés par Open-Meteo par jour (UTC), toutes relances comprises (8000 ; limite gratuite : 10 000)
#   SEC_APPEL écart minimal par appel décompté, toutes requêtes confondues (0,8 s : moins de 4 500 par heure) ; PARALLELE requêtes
#             simultanées (6) ; BUDGET_MIN durée maximale d'un passage (320 min)
#   REFAIRE   true : retélécharger les fichiers existants ; PUBLIER 0 : pas de git (essais locaux)
#   REF_JSON, LCSQA_CSV, AEE_DIR : stations_ref.json (main), archive/lcsqa/stations.csv (donnees), dossier horaire/ (aee)
#   GEODAIR_JSON : geodair_presence.json (main) : années de mesure d'O3, de NO2 ou de NO dans Geod'air et stations à ajouter (France)
# Saisons demandées (depuis le 21/12/2026) : stations actuelles du LCSQA (France) : toutes les années, Geod'air restant la référence pour
# la France (l'AEE n'a pas les mesures d'O3, de NO2 ni de NO de 81 des 351 stations de fond de Geod'air en 2023-2025) ; autres stations
# (fermées en France, autres pays) : seulement les années où elles ont mesuré l'O3, le NO2 ou le NO selon les fichiers de l'AEE
# (AEE_DIR/PAYS/ANNEE_POLLUANT.parquet) ; fichiers de l'AEE absents : toutes les années, comme avant.
# France, depuis le 21/12/2026 au soir (exports Geod'air de Julien Rude, GEODAIR_JSON) : pour les années couvertes par les exports
# (2013-2026 depuis les exports 2018-2022, reçus le 21/12/2026 à 21 h), seulement les années où Geod'air a des mesures d'O3, de NO2 ou
# de NO de la station, quelle que soit sa source ; pour une année hors des exports (période ANNEES élargie), une station du LCSQA ou
# ajoutée d'après Geod'air est demandée si aucune année couverte n'est vide entre sa mesure Geod'air la plus proche et l'année et si le
# site était en service pendant la saison (dates de l'export des stations de Geod'air, quand elles sont connues), une station fermée de
# l'AEE selon les années de l'AEE ; stations de fond selon Geod'air absentes des listes du LCSQA et de l'AEE : ajoutées (source
# « geodair »), avec les coordonnées de l'export des stations de Geod'air ou des métadonnées de l'AEE. Fichier absent : règles précédentes.
# Sortie : MODELE/PAYS/ANNEE/STATION.parquet (heure en temps universel, une colonne par variable), points/PAYS.csv, journal.json.
import os, re, csv, json, math, time, threading, subprocess, unicodedata, urllib.request, urllib.parse, urllib.error, datetime as dt
from concurrent.futures import ThreadPoolExecutor, FIRST_COMPLETED, wait
import pyarrow as pa, pyarrow.parquet as pq

T0 = time.time()
API = os.environ.get("METEO_API") or "https://archive-api.open-meteo.com/v1/archive"
MODE = os.environ.get("MODE") or "complet"; ESSAI = MODE == "essai"
MODELE = os.environ.get("MODELE") or "era5"
PAYS = (os.environ.get("PAYS") or "FR").strip().upper()
a = (os.environ.get("ANNEES") or "2013-2026").split("-"); AN1, AN2 = int(a[0]), int(a[-1])
m = (os.environ.get("MOIS") or "4-9").split("-"); MO1, MO2 = int(m[0]), int(m[-1])
BUDGET = int(os.environ.get("BUDGET") or 8000)
SEC = float(os.environ.get("SEC_APPEL") or 0.8)
PARALLELE = max(1, int(os.environ.get("PARALLELE") or 6))            # requêtes simultanées (Open-Meteo répond en 1 à 2 minutes par saison)
DUREE = float(os.environ.get("BUDGET_MIN") or 320) * 60
REFAIRE = os.environ.get("REFAIRE") == "true"
PUBLIER = os.environ.get("PUBLIER", "1") == "1"
BRANCHE = os.environ.get("BRANCHE") or "era5"
REF_JSON = os.environ.get("REF_JSON") or "/tmp/entrees/stations_ref.json"
LCSQA_CSV = os.environ.get("LCSQA_CSV") or "/tmp/entrees/stations.csv"
AEE_DIR = os.environ.get("AEE_DIR") or "/tmp/entrees/aee"
GEODAIR_JSON = os.environ.get("GEODAIR_JSON") or "/tmp/entrees/geodair_presence.json"
DELAI_ERA5 = 6                                                       # jours : ERA5 paraît avec environ 5 jours de retard
if MODELE not in ("era5", "era5_land"): raise SystemExit(f"Modèle inconnu : {MODELE} (era5 ou era5_land)")
VARS = {"era5": ["temperature_2m", "relative_humidity_2m", "precipitation", "wind_speed_10m", "wind_direction_10m", "wind_speed_100m",
                 "wind_direction_100m", "shortwave_radiation", "cloud_cover", "boundary_layer_height"],
        "era5_land": ["temperature_2m", "relative_humidity_2m", "precipitation", "wind_speed_10m", "wind_direction_10m", "shortwave_radiation"]}[MODELE]
DECIMALES = {"temperature_2m": 1, "precipitation": 1, "wind_speed_10m": 1, "wind_speed_100m": 1}   # les autres variables : à l'unité
UA = {"User-Agent": "Quel Air (recherche ozone-temperature)"}

def norm(s): return "".join(c for c in unicodedata.normalize("NFD", str(s or "").lower()) if unicodedata.category(c) != "Mn")
def flt(x):
    try:
        v = float(x); return v if math.isfinite(v) else None
    except (TypeError, ValueError): return None
def lire_json(f, defaut):
    try: return json.load(open(f, encoding="utf-8"))
    except Exception: return defaut
def publier(msg):
    if not PUBLIER: print("(non publié)", msg); return
    subprocess.run(["git", "add", "-A"], check=True)
    if subprocess.run(["git", "diff", "--cached", "--quiet"]).returncode == 0: return
    subprocess.run(["git", "commit", "-qm", msg], check=True)
    for k in range(3):
        if subprocess.run(["git", "push", "-q", "origin", f"HEAD:refs/heads/{BRANCHE}"]).returncode == 0: print("publié :", msg); return
        time.sleep(15)
    raise SystemExit("échec de la publication")

# ---------- Stations
def metro(lon, lat): return -5.5 < lon < 10.0 and 41.0 < lat < 51.5          # France métropolitaine et Corse
def est_fond_lcsqa(r): i, f = norm(r.get("implantation")), norm(r.get("influence")); return ("rural" in i or "urbain" in i) and "fond" in f

def lire_geodair():
    """France : (années de mesure par station, années couvertes, stations à ajouter, dates de service des sites) d'après les exports
    Geod'air ; (None, set(), {}, {}) sinon."""
    j = lire_json(GEODAIR_JSON, None) if PAYS == "FR" else None
    if not j or not j.get("presence"): return None, set(), {}, {}
    pres = {c: set(int(y) for y in v) for c, v in j["presence"].items()}
    sv = {}
    for c, (d, f) in (j.get("service") or {}).items():
        try: sv[c] = (dt.date.fromisoformat(d) if d else None, dt.date.fromisoformat(f) if f else None)
        except ValueError: pass
    return pres, set(int(y) for y in j.get("annees", [])), j.get("ajouts", {}), sv

def lire_points(ajouts=None):
    ajouts = ajouts or {}
    aee = {}
    f = os.path.join(AEE_DIR, PAYS, "points.csv")
    if os.path.exists(f):
        for r in csv.DictReader(open(f, encoding="utf-8")):
            s = (r.get("station") or "").strip()
            if not s: continue
            e = aee.setdefault(s, {"types": set(), "zones": set(), "lon": None, "lat": None, "alt": None})
            e["types"].add((r.get("type") or "").strip()); e["zones"].add((r.get("zone") or "").strip())
            lo, la = flt(r.get("lon")), flt(r.get("lat"))
            if lo is not None and la is not None and e["lon"] is None: e["lon"], e["lat"] = lo, la
            if e["alt"] is None: e["alt"] = flt(r.get("alt"))
    print(f"Stations de l'AEE ({PAYS}) : {len(aee)}" + ("" if aee else " (fichier points.csv absent)"))
    def fond_aee(e): return not (e["types"] & {"traffic", "industrial"})     # même définition que le téléchargement de l'AEE : type vide gardé (Belgique)
    pts = []
    if PAYS == "FR":
        ref = lire_json(REF_JSON, {}); lcsqa = {}
        if os.path.exists(LCSQA_CSV):
            for r in csv.DictReader(open(LCSQA_CSV, encoding="utf-8"), delimiter=";"): lcsqa[r["code"]] = r
        print(f"Stations du LCSQA : {len(lcsqa)} ; coordonnées de Quel Air : {len(ref)}")
        if not lcsqa or not ref: raise SystemExit("Liste des stations du LCSQA ou coordonnées de Quel Air illisibles : arrêt")
        for code in sorted(set(lcsqa) | set(aee) | set(ajouts)):
            r, e, g = lcsqa.get(code), aee.get(code), ajouts.get(code)
            if r is not None:                                                  # classement actuel du LCSQA prioritaire
                if not est_fond_lcsqa(r): continue
                impl, src = r.get("implantation", ""), "lcsqa"
            elif e is not None and fond_aee(e): impl, src = "/".join(sorted(z for z in e["zones"] if z)), "aee"
            elif g is not None: impl, src = g.get("implantation") or "", "geodair"   # station de fond selon Geod'air, absente des deux listes
            else: continue
            if e and e["lon"] is not None: lon, lat, cs = e["lon"], e["lat"], "aee"
            elif code in ref: lon, lat, cs = ref[code][0], ref[code][1], "quel_air"
            elif g is not None and g.get("lon") is not None: lon, lat, cs = g["lon"], g["lat"], g.get("coord") or "aee_metadonnees"
            else: continue                                                     # station fermée sans coordonnées : à reprendre avec les métadonnées de l'AEE
            if not metro(lon, lat): continue
            pts.append({"station": code, "lon": round(lon, 5), "lat": round(lat, 5), "alt": e["alt"] if e else (g.get("alt") if g else None), "implantation": impl, "source": src, "coord": cs})
        nsans = sum(1 for c, e in aee.items() if fond_aee(e) and c not in lcsqa and e["lon"] is None and c not in ref)
        if nsans: print(f"Stations de fond de l'AEE sans coordonnées (fermées depuis) : {nsans}, à ajouter quand les métadonnées de l'AEE seront lisibles")
    else:
        for code, e in sorted(aee.items()):
            if fond_aee(e) and e["lon"] is not None:
                pts.append({"station": code, "lon": round(e["lon"], 5), "lat": round(e["lat"], 5), "alt": e["alt"], "implantation": "/".join(sorted(z for z in e["zones"] if z)), "source": "aee", "coord": "aee"})
    return pts

# ---------- Années mesurées (fichiers de l'AEE)
def annees_mesurees():
    """Années où chaque station a au moins une valeur horaire valide d'O3, de NO2 ou de NO dans les fichiers de l'AEE, et années couvertes
    par ces fichiers ; (None, set()) si les fichiers sont absents."""
    rep_ = os.path.join(AEE_DIR, PAYS)
    fics = sorted(f for f in os.listdir(rep_) if f.endswith(".parquet") and f[:4].isdigit()) if os.path.isdir(rep_) else []
    if not fics: return None, set()
    sp2st, f = {}, os.path.join(rep_, "points.csv")
    if os.path.exists(f):
        for r in csv.DictReader(open(f, encoding="utf-8")):
            s_ = (r.get("station") or "").strip()
            if not s_:                                                     # point non rapproché des métadonnées : code lisible dans l'identifiant (FR/SPO-FR02041_7)
                m_ = re.match(r"[A-Z]{2}/SPO-([A-Z]{2}\d{5})_", r.get("sp") or ""); s_ = m_.group(1) if m_ else ""
            if s_: sp2st[r.get("sp")] = s_
    mes, couvertes = {}, set()
    for fic in fics:
        an = int(fic[:4]); couvertes.add(an)
        for sp in pq.read_table(os.path.join(rep_, fic), columns=["sp"]).column("sp").unique().to_pylist():
            s_ = sp2st.get(sp)
            if s_: mes.setdefault(s_, set()).add(an)
    return mes, couvertes

def plausible(ys, couv, an):
    """Année non couverte par les exports Geod'air : la station mesurait-elle peut-être ? Oui si aucune année couverte n'est vide
    entre sa mesure la plus proche (avant ou après) et l'année ; non si elle n'a jamais mesuré."""
    avant = [y for y in ys if y < an]; apres = [y for y in ys if y > an]
    if avant and all(y in ys for y in couv if max(avant) < y < an): return True
    if apres and all(y in ys for y in couv if an < y < min(apres)): return True
    return False

def en_service(sv, an):
    """Le site était-il en service pendant la saison de l'année ? Oui si ses dates sont inconnues (fin « à 00 h » : jour exclu)."""
    if not sv: return True
    d1, d2 = saison(an); debut, fin = sv
    return (debut is None or debut <= d2) and (fin is None or fin > d1)

def a_faire(p, an, mes, couvertes, geo=(None, set(), {})):
    gp, gc, sv = (tuple(geo) + ({},))[:3]
    if gp is not None:                                                # France : exports Geod'air, référence pour la France
        ys = gp.get(p["station"], set())
        if an in gc: return an in ys                                  # année couverte : mesures d'O3, de NO2 ou de NO dans Geod'air
        if p["source"] in ("lcsqa", "geodair"): return plausible(ys, gc, an) and en_service(sv.get(p["station"]), an)
    if p["source"] in ("lcsqa", "geodair"): return True               # sans exports Geod'air : toutes les années
    if mes is None: return True                                       # mesures de l'AEE illisibles : toutes les années
    return an in (mes.get(p["station"]) or ())                         # stations fermées et autres pays : années mesurées selon l'AEE

# ---------- Saisons, poids et budget
def saison(an):
    fin = dt.date(an, MO2, 1) + dt.timedelta(days=32); fin = fin.replace(day=1) - dt.timedelta(days=1)
    return dt.date(an, MO1, 1), fin
def poids(d1, d2, nv): return math.ceil(((d2 - d1).days + 1) / 14) * math.ceil(nv / 10)      # décompte d'Open-Meteo
JOURNAL = lire_json("journal.json", {"jours": {}, "passages": []})
def aujourdhui(): return dt.datetime.now(dt.timezone.utc).date().isoformat()
VERROU = threading.Lock()
def utilises(): return JOURNAL["jours"].get(aujourdhui(), 0)
def compter(n):
    with VERROU: JOURNAL["jours"][aujourdhui()] = utilises() + n
etat = {"prochain": 0.0, "stop": False}
STATS = {"requetes": 0, "secondes": 0.0, "reprises": 0, "max": 0.0, "erreurs": {}}
def noter(cle):                                                       # nature des réponses en erreur (journal.json, « erreurs »)
    with VERROU: STATS["erreurs"][cle] = STATS["erreurs"].get(cle, 0) + 1
def creneau(w):                                                       # cadence commune à toutes les requêtes : SEC secondes par appel décompté
    with VERROU:
        t = max(time.time(), etat["prochain"]); etat["prochain"] = t + SEC * w
    if t > time.time(): time.sleep(t - time.time())

def obtenir(p, d1, d2, variables):                                    # rend (json, None) ou (None, (code, message))
    q = {"latitude": p["lat"], "longitude": p["lon"], "start_date": d1.isoformat(), "end_date": d2.isoformat(),
         "hourly": ",".join(variables), "models": MODELE, "timezone": "GMT", "wind_speed_unit": "ms"}
    essais = 0
    while True:
        if etat["stop"]: return None, (429, "arrêt demandé")
        w = poids(d1, d2, len(variables)); creneau(w); t1 = time.time()
        if essais:
            with VERROU: STATS["reprises"] += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(API + "?" + urllib.parse.urlencode(q), headers=UA), timeout=300) as r:
                brut = r.read(); dur = time.time() - t1; compter(w)
                with VERROU: STATS["requetes"] += 1; STATS["secondes"] += dur; STATS["max"] = max(STATS["max"], dur)
                return json.loads(brut), None
        except urllib.error.HTTPError as e:
            corps = e.read().decode("utf-8", "replace")[:300]
            try: raison = json.loads(corps).get("reason", "")
            except Exception: raison = corps
            noter(f"HTTP {e.code} : {str(raison)[:80]}")
            if e.code == 429:                                                 # quota du jour : arrêt ; quota de la minute ou de l'heure : pause
                if "daily" not in corps.lower() and essais < 2: essais += 1; print(p["station"], ": quota atteint, pause de 10 minutes (", corps, ")"); time.sleep(float(os.environ.get("PAUSE429", 600))); continue
                print(p["station"], ": quota atteint (", corps, ")"); etat["stop"] = True; return None, (429, corps)
            if e.code < 500: compter(w)                                    # erreurs du serveur : non décomptées par Open-Meteo
            if e.code >= 500 and essais < 4: essais += 1; print(p["station"], f": erreur du serveur (HTTP {e.code}), nouvel essai dans {60 * essais} s"); time.sleep(float(os.environ.get("PAUSE_ERR", 60)) * essais); continue
            return None, (e.code, corps)
        except Exception as e:
            noter(f"{type(e).__name__} : {str(e)[:80]}")
            if essais < 4: essais += 1; print(p["station"], ": erreur", str(e)[:120], f", nouvel essai dans {60 * essais} s"); time.sleep(float(os.environ.get("PAUSE_ERR", 60)) * essais); continue
            return None, (None, str(e)[:200])

def ecrire(f, p, an, j, variables):
    d1, d2 = saison(an); h = j.get("hourly", {}); t = h.get("time", [])
    attendu = ((d2 - d1).days + 1) * 24
    if len(t) != attendu or not t or t[0] != f"{d1.isoformat()}T00:00": return f"réponse inattendue : {len(t)} heures au lieu de {attendu}, début {t[0] if t else '—'}"
    t0 = dt.datetime.fromisoformat(t[0]).replace(tzinfo=dt.timezone.utc)
    cols = {"t": pa.array([t0 + dt.timedelta(hours=k) for k in range(len(t))], pa.timestamp("s", tz="UTC"))}
    for v in variables:
        x = h.get(v) or [None] * len(t); nd = DECIMALES.get(v, 0)
        cols[v] = pa.array([None if y is None else round(float(y), nd) for y in x], pa.float32())
    meta = {"station": p["station"], "lon": str(p["lon"]), "lat": str(p["lat"]), "modele": MODELE, "source": "Open-Meteo, API d'archive (CC BY 4.0)",
            "grille": json.dumps([j.get("longitude"), j.get("latitude"), j.get("elevation")]), "unites": json.dumps(j.get("hourly_units", {}), ensure_ascii=False),
            "heure": "temps universel (heure de l'AEE = TU + 1 h)"}
    os.makedirs(os.path.dirname(f), exist_ok=True)
    pq.write_table(pa.table(cols).replace_schema_metadata(meta), f + ".tmp", compression="zstd"); os.replace(f + ".tmp", f)
    return None

# ---------- Programme
def main():
    gp, gc, ajouts, sv = lire_geodair()
    if PAYS == "FR": print(f"Exports Geod'air : " + (f"{len(gp)} stations, années {', '.join(str(y) for y in sorted(gc))} ; {len(ajouts)} stations de fond à ajouter ; dates de service de {len(sv)} sites" if gp is not None else "absents (règles précédentes)"))
    pts = lire_points(ajouts)
    print(f"Points retenus ({PAYS}) : {len(pts)}" + (f", dont {sum(1 for p in pts if p['source'] == 'geodair')} ajoutés d'après Geod'air" if ajouts else ""))
    if not pts: raise SystemExit("Aucun point avec coordonnées : rien à télécharger")
    limite = dt.datetime.now(dt.timezone.utc).date() - dt.timedelta(days=DELAI_ERA5)
    annees = [an for an in range(AN2, AN1 - 1, -1) if saison(an)[1] <= limite]          # années récentes d'abord ; saisons complètes seulement
    if not annees: raise SystemExit("Aucune saison complète dans la période demandée")
    variables = list(VARS)
    infos = {r["station"]: r for r in (csv.DictReader(open(f"points/{PAYS}.csv", encoding="utf-8")) if os.path.exists(f"points/{PAYS}.csv") else [])}
    mes, couvertes = annees_mesurees()
    if mes is None: print(f"Mesures de l'AEE ({PAYS}) absentes : toutes les années demandées pour toutes les stations")
    else: print(f"Mesures de l'AEE ({PAYS}) : {len(mes)} stations avec O3, NO2 ou NO, années {min(couvertes)}-{max(couvertes)}")
    toutes = [(an, p) for an in annees for p in pts]
    taches = [(an, p) for an, p in toutes if a_faire(p, an, mes, couvertes, (gp, gc, sv))]
    if ESSAI and taches: taches = [t for t in taches if t[0] == taches[0][0]][:3]
    gardees = set(p["station"] for an, p in taches)
    if not ESSAI: pts = [p for p in pts if p["station"] in gardees]           # stations sans aucune saison mesurée : écartées
    print(f"Saisons retenues : {len(taches)} sur {len(toutes)} (années sans mesure de la station écartées) ; stations : {len(gardees)}")
    faire = [(an, p) for an, p in taches if REFAIRE or not os.path.exists(f"{MODELE}/{PAYS}/{an}/{p['station']}.parquet")]
    if not taches: raise SystemExit("Aucune saison mesurée dans la période demandée")
    w1 = poids(*saison(annees[0]), len(variables))
    print(f"Fichiers : {len(taches)} au total, {len(faire)} à télécharger ({len(faire) * w1} appels décomptés) ; budget du jour : {BUDGET}, déjà utilisés : {utilises()}")
    if not faire:                                                              # tout est là : rien à écrire, pas de publication
        if set(p["station"] for p in pts) - set(infos): fin_passage(pts, infos, taches, 0, [], None, variables, publier_msg=f"{MODELE} {PAYS} : liste des points mise à jour")
        print("::notice::Rien à télécharger : toutes les saisons demandées sont présentes."); return
    if utilises() + w1 + 1 > BUDGET: print(f"::notice::Budget du jour déjà atteint ({utilises()} appels décomptés) : le prochain passage reprendra."); return
    # Essai court : quelles variables le modèle fournit-il ?
    d0 = saison(annees[0])[0]; j0, err = obtenir(pts[0], d0, d0 + dt.timedelta(days=1), variables)
    if err and err[0] == 429: print("::notice::Quota d'Open-Meteo épuisé dès l'essai : le prochain passage reprendra."); fin_passage(pts, infos, taches, 0, [], "quota d'Open-Meteo épuisé", variables, publier_msg=f"{MODELE} {PAYS} : quota épuisé"); return
    if err: raise SystemExit(f"Essai refusé par Open-Meteo (HTTP {err[0]}) : {err[1]}")
    h0 = j0.get("hourly", {}); vides = [v for v in variables if not any(x is not None for x in h0.get(v, []))]
    print("Essai :", len(h0.get("time", [])), "heures ; variables sans valeur :", vides or "aucune", "; unités :", j0.get("hourly_units"), "; maille :", j0.get("longitude"), j0.get("latitude"), j0.get("elevation"))
    variables = [v for v in variables if v not in vides]
    if not variables: raise SystemExit(f"{MODELE} : aucune des variables demandées")
    if vides: print("::warning::Variables sans valeur, non téléchargées : " + ", ".join(vides))
    faits, echecs, arret, reserve = 0, [], None, 0
    def travail(an, p):                                               # dans un fil : téléchargement et écriture d'une saison
        d1, d2 = saison(an); j, err = obtenir(p, d1, d2, variables)
        if err: return an, p, None, err, None
        return an, p, j, None, ecrire(f"{MODELE}/{PAYS}/{an}/{p['station']}.parquet", p, an, j, variables)
    file = list(faire); encours = {}
    print(f"Requêtes simultanées : {PARALLELE} ; écart minimal : {SEC} s par appel décompté")
    with ThreadPoolExecutor(PARALLELE) as ex:
        while file or encours:
            while file and len(encours) < PARALLELE and not arret:            # nouvelles requêtes tant que le budget, la durée et le quota le permettent
                if time.time() - T0 > DUREE - 600: arret = "durée maximale du passage atteinte"; break
                an, p = file[0]; w = poids(*saison(an), len(variables))
                if utilises() + reserve + w > BUDGET: arret = f"budget du jour atteint ({utilises() + reserve} appels décomptés)"; break
                file.pop(0); reserve += w; encours[ex.submit(travail, an, p)] = w
            if not encours: break
            faits_, _ = wait(list(encours), return_when=FIRST_COMPLETED)
            for fu in faits_:
                reserve -= encours.pop(fu)
                an, p, j, err, pb = fu.result()
                if err:
                    if err[0] == 429:
                        if not arret: arret = "quota d'Open-Meteo épuisé"
                        if err[1] != "arrêt demandé": file.insert(0, (an, p))
                        continue
                    echecs.append(f"{p['station']} {an}"); print(p["station"], an, ": abandonné pour ce passage (HTTP", err[0], ")", err[1][:150]); continue
                if pb: echecs.append(f"{p['station']} {an}"); print(p["station"], an, ":", pb); continue
                faits += 1
                i = infos.setdefault(p["station"], {})
                i.update({k: ("" if v is None else v) for k, v in p.items()}); i.update({"grille_lon": j.get("longitude"), "grille_lat": j.get("latitude"), "alt_open_meteo": j.get("elevation")})
                if faits % 25 == 0 or faits == 1:
                    print(f"{faits}/{len(faire)} : {p['station']} {an} ; appels décomptés aujourd'hui : {utilises()} ; durée moyenne d'une requête : {STATS['secondes'] / max(1, STATS['requetes']):.0f} s")
                if faits % 100 == 0: fin_passage(pts, infos, taches, faits, echecs, None, variables, publier_msg=f"ERA5 {PAYS} : {faits} fichiers de plus")
    fin_passage(pts, infos, taches, faits, echecs, arret, variables, publier_msg=f"{MODELE} {PAYS} : {faits} fichiers" + (f" (arrêt : {arret})" if arret else ""), final=True)
    restants = sum(1 for an, p in taches if not os.path.exists(f"{MODELE}/{PAYS}/{an}/{p['station']}.parquet"))
    print(f"Fichiers téléchargés : {faits} ; échecs : {len(echecs)} ; restants : {restants}" + (f" (≈ {restants * w1} appels, ≈ {math.ceil(restants * w1 / BUDGET)} jour(s) de budget)" if restants else ""))
    if arret: print(f"::notice::{arret} : le prochain passage reprendra là où celui-ci s'est arrêté ({restants} fichiers restants).")
    if echecs: print("::warning::Fichiers à reprendre : " + ", ".join(echecs[:30]) + (" …" if len(echecs) > 30 else ""))
    if echecs and not faits: raise SystemExit("Aucun fichier téléchargé : voir les messages ci-dessus")

def fin_passage(pts, infos, taches, faits, echecs, arret, variables, publier_msg, final=False):
    os.makedirs("points", exist_ok=True)
    champs = ["station", "lon", "lat", "alt", "implantation", "source", "coord", "grille_lon", "grille_lat", "alt_open_meteo"]
    for p in pts: infos.setdefault(p["station"], {}).update({k: ("" if v is None else v) for k, v in p.items()})
    with open(f"points/{PAYS}.csv", "w", encoding="utf-8", newline="") as fo:
        w = csv.DictWriter(fo, fieldnames=champs, extrasaction="ignore"); w.writeheader()
        for s in sorted(infos): w.writerow(infos[s])
    if final and (faits or echecs or arret):
        JOURNAL["passages"] = (JOURNAL.get("passages", []) + [{"fin": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "mode": MODE, "modele": MODELE,
            "pays": PAYS, "points": len(pts), "fichiers": faits, "echecs": echecs[:50], "arret": arret, "variables": variables,
            "appels_du_jour": utilises(), "requetes": STATS["requetes"], "duree_moyenne_s": round(STATS["secondes"] / max(1, STATS["requetes"]), 1),
            "duree_max_s": round(STATS["max"], 1), "reprises": STATS["reprises"],
            "erreurs": dict(sorted(STATS["erreurs"].items(), key=lambda kv: -kv[1])[:10]), "parallele": PARALLELE, "duree_passage_min": round((time.time() - T0) / 60, 1), "restants": sum(1 for an, p in taches if not os.path.exists(f"{MODELE}/{PAYS}/{an}/{p['station']}.parquet"))}])[-60:]
    with VERROU:
        JOURNAL["jours"] = dict(sorted(JOURNAL["jours"].items())[-30:])
        json.dump(JOURNAL, open("journal.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open(".gitignore", "w").write("*.tmp\n")                              # fichiers en cours d'écriture par les fils
    open("LISEZMOI.md", "w", encoding="utf-8").write(LISEZMOI)
    publier(publier_msg)

LISEZMOI = """# Météo horaire ERA5 aux stations de fond (projet ozone-température)

Source : Open-Meteo, API d'archive (licence CC BY 4.0), réanalyse ERA5 du CEPMMT / Copernicus (0,25°, modèle « era5 » seul, sans
mélange avec IFS) ou ERA5-Land (0,1°, dossier era5_land/). Température ramenée par Open-Meteo à l'altitude du point (modèle numérique
de terrain de 90 m) ; vent en m/s ; heures en temps universel (l'heure des mesures de l'AEE est TU + 1 h).
Tâche : .github/workflows/era5_stations.yml ; script : era5_stations.py (branche principale).

- era5/PAYS/ANNEE/STATION.parquet : une saison (avril à septembre par défaut), colonne t (heure TU) puis une colonne par variable :
  temperature_2m (°C), relative_humidity_2m (%), precipitation (mm), wind_speed_10m et wind_speed_100m (m/s), wind_direction_10m et
  wind_direction_100m (°), shortwave_radiation (W/m², moyenne de l'heure écoulée), cloud_cover (%), boundary_layer_height (m).
  Métadonnées du fichier : station, coordonnées, maille et altitude retenues par Open-Meteo, unités.
- points/PAYS.csv : stations retenues (France : stations de fond urbaines, périurbaines et rurales de métropole du LCSQA,
  plus les stations de fond de l'AEE fermées depuis, quand leurs coordonnées sont connues), coordonnées et leur source,
  altitude de l'AEE, maille ERA5 et altitude retenues par Open-Meteo.
- Saisons (depuis le 21/12/2026) : France : pour les années couvertes par les exports Geod'air (2013-2026 ; fichier
  geodair_presence.json de la branche principale), seulement les années où Geod'air a des mesures d'O3, de NO2 ou de NO de la station ;
  année hors des exports (période élargie) : stations du LCSQA ou ajoutées d'après Geod'air demandées si aucune année couverte n'est
  vide entre leur mesure la plus proche et l'année et si le site était en service pendant la saison (export des stations de Geod'air),
  stations fermées selon les années de l'AEE. Autres pays : années mesurées selon les fichiers de l'AEE.
  Stations ajoutées d'après Geod'air (source « geodair ») : stations de fond absentes des listes du LCSQA et de l'AEE, coordonnées de
  l'export des stations de Geod'air ou des métadonnées de l'AEE.
  Stations de fond de l'AEE : type « background » ou non renseigné (Belgique), comme pour le téléchargement des mesures.
- journal.json : appels décomptés par jour (budget gratuit d'Open-Meteo : 10 000 par jour ; une saison de 183 jours compte 14 appels)
  et bilan de chaque passage.
"""

if __name__ == "__main__": main()
