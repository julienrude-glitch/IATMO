# Quel Air : archive quotidienne des prévisions CAMS (Copernicus) de poussières désertiques et de PM₁₀ aux stations.
# Lancé par la tâche GitHub « Archive CAMS » (.github/workflows/cams_archive.yml) ; rien n'est affiché sur la carte.
# But : juger l'apport de CAMS à la prévision des PM₁₀ (demain, après-demain) avec les prévisions telles qu'émises, échéance par échéance.
# Source : fichiers ouverts d'Open-Meteo (https://openmeteo.s3.amazonaws.com, dossier data_run/, sans clé), un fichier par calcul :
#   cams_europe  0,1°, pas de 1 h, échéances 0 à 96 h, calcul de 0 h TU          -> stations de métropole
#   cams_global  0,4°, pas de 3 h (poussières) ou 1 h (PM₁₀), échéances 0 à 120 h, calculs de 0 h et 12 h TU -> stations d'outre-mer
# Licence : CC BY 4.0 (Open-Meteo) ; données CAMS : « Contient des informations modifiées du service Copernicus Atmosphere Monitoring ».
# Sortie, sur la branche « cams » (un seul état) :
#   cams/europe/AAAA-MM-JJ-00.json.gz, cams/monde/AAAA-MM-JJ-HH.json.gz, cams/stations.json, cams/etat.json, cams/LISEZMOI.txt
# Les calculs restent environ trois mois à la source : chaque passage reprend tous ceux qui manquent, donc un passage sauté ne perd rien.
# Usage : python cams_archive.py DOSSIER    (variables : CAMS_DEBUT=AAAA-MM-JJ, premier jour voulu ; CAMS_MINUTES, durée maximale)
import datetime as dt, gzip, json, math, os, sys, tempfile, time, urllib.error, urllib.parse, urllib.request
import numpy as np, omfiles

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
D = os.path.join(OUT, "cams")
S3 = "https://openmeteo.s3.amazonaws.com/"
STATIONS = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/analyses/relief/relief_stations.json"
VARS = {"poussiere": "dust", "pm10": "pm10"}
DOM = {"europe": {"om": "cams_europe", "heures": (0,), "pas": {"poussiere": 1, "pm10": 1}, "n": {"poussiere": 97, "pm10": 97}, "forme": (420, 700)},
       "monde": {"om": "cams_global", "heures": (0, 12), "pas": {"poussiere": 3, "pm10": 1}, "n": {"poussiere": 41, "pm10": 121}, "forme": (451, 900)}}
GARDE = 1100                                         # jours gardés (trois printemps)
RETARD = 3                                           # jours sans nouveau calcul au-delà desquels la tâche échoue (courriel de GitHub)
UTC = dt.timezone.utc


def lire(url, essais=4):
    """Contenu d'une adresse ; None si le fichier n'existe pas."""
    for k in range(essais):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "archive-cams/1.0"}), timeout=180) as r: return r.read()
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            err = e
        except Exception as e: err = e
        print("  essai", k + 1, ":", str(err)[:150]); time.sleep(5 * (k + 1))
    raise OSError("lecture impossible : " + url)


def stations():
    """{code: (lat, lon)} : liste du dépôt (branche analyses), à défaut la dernière copie gardée dans l'archive."""
    f = os.path.join(D, "stations.json")
    try:
        S = {c: [round(float(v["lat"]), 5), round(float(v["lon"]), 5)] for c, v in json.loads(lire(STATIONS) or b"{}").items()}
        if len(S) < 300: raise ValueError("%d stations seulement" % len(S))
        ecrire(f, json.dumps(dict(sorted(S.items())), separators=(",", ":")).encode())
    except (OSError, ValueError, KeyError, TypeError) as e:
        print("Liste des stations non relue (%s) : copie de l'archive" % str(e)[:150])
        if not os.path.exists(f): raise SystemExit("Aucune liste de stations")
        with open(f, encoding="utf-8") as fi: S = json.load(fi)
    return S


def ecrire(f, octets):
    os.makedirs(os.path.dirname(f), exist_ok=True)
    with open(f + ".tmp", "wb") as fo: fo.write(octets)
    os.replace(f + ".tmp", f)


def maille(dom, lat, lon):
    """Ligne et colonne de la maille la plus proche (Europe : du nord au sud ; monde : du sud au nord)."""
    if dom == "europe": return round((71.95 - lat) / 0.1), round((lon + 24.95) / 0.1)
    return round((lat + 90) / 0.4), round((lon + 180) / 0.4) % 900


def extraire(octets, dom, S):
    """Valeurs du calcul aux stations, au dixième de µg/m³ ; (nombre d'échéances, {code: [valeurs]})."""
    fd, p = tempfile.mkstemp(suffix=".om")
    try:
        with os.fdopen(fd, "wb") as fo: fo.write(octets)
        g = omfiles.OmFileReader(p)
        if tuple(g.shape[:2]) != DOM[dom]["forme"]: raise SystemExit("Grille CAMS %s changée : %s" % (dom, g.shape))
        vu, r = {}, {}
        for c, (la, lo) in S.items():
            y, x = maille(dom, la, lo)
            if (y, x) not in vu:
                a = np.asarray(g[y:y + 1, x:x + 1, :], dtype=float).ravel()
                vu[y, x] = [None if not math.isfinite(v) else int(v) if v == int(v) else round(float(v), 1) for v in a]
            r[c] = vu[y, x]
        return g.shape[2], r
    finally: os.remove(p)


def jours_source(dom, debut):
    """Calculs présents à la source depuis debut : [datetime]."""
    out = []; m = debut.replace(day=1); auj = dt.datetime.now(UTC).date()
    while m <= auj:
        pre = "data_run/%s/%04d/%02d/" % (DOM[dom]["om"], m.year, m.month)
        x = (lire(S3 + "?list-type=2&delimiter=/&prefix=" + urllib.parse.quote(pre)) or b"").decode()
        for j in range(1, 32):
            if "<Prefix>%s%02d/</Prefix>" % (pre, j) in x:
                d = dt.date(m.year, m.month, j)
                if d >= debut: out += [dt.datetime(d.year, d.month, d.day, h, tzinfo=UTC) for h in DOM[dom]["heures"]]
        m = (m + dt.timedelta(days=32)).replace(day=1)
    return out


def fichier(dom, t): return os.path.join(D, dom, t.strftime("%Y-%m-%d-%H") + ".json.gz")


def archiver(dom, t, S):
    """Archive un calcul ; vrai si le fichier est écrit. Un calcul récent incomplet est laissé au passage suivant."""
    base = S3 + "data_run/%s/%s/" % (DOM[dom]["om"], t.strftime("%Y/%m/%d/%H00Z"))
    meta = lire(base + "meta.json")
    if meta is None: return False
    recent = dt.datetime.now(UTC) - t < dt.timedelta(days=2); V, n = {}, {}
    for nom, om in VARS.items():
        o = lire(base + om + ".om")
        if o is None:
            if recent: return False
            continue
        k, v = extraire(o, dom, S); attendu = DOM[dom]["n"][nom]
        if k > attendu: raise ValueError("%s : %d échéances au lieu de %d, pas de temps changé ?" % (nom, k, attendu))
        V[nom], n[nom] = v, k
        if k < attendu and recent: print("  calcul encore incomplet (%d échéances)" % k); return False
    if not V: return False
    doc = {"domaine": DOM[dom]["om"], "calcul": t.strftime("%Y-%m-%dT%H:%MZ"), "publie": json.loads(meta).get("created_at"), "pas_h": DOM[dom]["pas"],
           "echeances": n, "unite": "µg/m³", "valeurs": V}
    ecrire(fichier(dom, t), gzip.compress(json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))
    return True


def main():
    t0 = time.time(); limite = 60 * float(os.environ.get("CAMS_MINUTES") or 40); maint = dt.datetime.now(UTC)
    premier = maint.date() - dt.timedelta(days=GARDE)
    debut = max(premier, dt.date.fromisoformat(os.environ.get("CAMS_DEBUT") or "2026-09-22"))
    os.makedirs(D, exist_ok=True); S = stations()
    ZONE = {"europe": {c: v for c, v in S.items() if 41 < v[0] < 52 and -6 < v[1] < 10}}
    ZONE["monde"] = {c: v for c, v in S.items() if c not in ZONE["europe"]}
    aire = [(dom, t) for dom in DOM for t in jours_source(dom, debut) if t <= maint and not os.path.exists(fichier(dom, t))]
    # les plus récents d'abord (3 jours), puis les plus anciens, premiers à disparaître de la source
    neuf = [x for x in aire if maint - x[1] < dt.timedelta(days=3)]; reste = [x for x in aire if maint - x[1] >= dt.timedelta(days=3)]
    faits, rates = 0, []
    for dom, t in sorted(neuf, key=lambda x: x[1], reverse=True) + sorted(reste, key=lambda x: x[1]):
        if time.time() - t0 > limite: print("Durée maximale atteinte : suite au prochain passage"); break
        try: ok = archiver(dom, t, ZONE[dom])
        except Exception as e: ok = False; rates.append("%s %s" % (dom, t.strftime("%Y-%m-%d-%H"))); print("  échec :", str(e)[:200])
        faits += ok; print(dom, t.strftime("%Y-%m-%d %H h TU"), "archivé" if ok else "pas encore disponible ou en échec", flush=True)
    etat = {"maj": maint.strftime("%Y-%m-%dT%H:%MZ"), "archives_ce_passage": faits, "echecs": rates}
    vieux = []
    for dom in DOM:
        L = sorted(f for f in (os.listdir(os.path.join(D, dom)) if os.path.isdir(os.path.join(D, dom)) else []) if f.endswith(".json.gz"))
        for f in [f for f in L if f[:10] < premier.isoformat()]: os.remove(os.path.join(D, dom, f)); L.remove(f)
        etat[dom] = {"stations": len(ZONE[dom]), "calculs": len(L), "premier": L[0][:13] if L else None, "dernier": L[-1][:13] if L else None}
        if not L or L[-1][:10] < (maint.date() - dt.timedelta(days=RETARD)).isoformat(): vieux.append(dom)
    ecrire(os.path.join(D, "etat.json"), json.dumps(etat, ensure_ascii=False, indent=1).encode())
    ecrire(os.path.join(D, "LISEZMOI.txt"), LISEZMOI.encode())
    print(json.dumps(etat, ensure_ascii=False))
    with open(os.path.join(OUT, ".retard"), "w") as fo: fo.write(" ".join(vieux))       # lu par la tâche, après la publication


LISEZMOI = """Quel Air : archive des prévisions CAMS telles qu'émises, aux stations de mesure (poussières désertiques et PM10 au sol).
Source : CAMS (Copernicus Atmosphere Monitoring Service), par les fichiers ouverts d'Open-Meteo (CC BY 4.0).
Contient des informations modifiées du service Copernicus Atmosphere Monitoring ; ni la Commission européenne ni l'ECMWF ne sont responsables de l'usage qui en est fait.

europe/AAAA-MM-JJ-00.json.gz : ensemble européen, 0,1°, stations de métropole, pas de 1 h, échéances 0 à 96 h.
monde/AAAA-MM-JJ-HH.json.gz : modèle mondial, 0,4°, stations d'outre-mer, pas de 3 h (poussières) ou de 1 h (PM10), échéances 0 à 120 h.
Champs : calcul (heure TU de départ), publie (mise à disposition), pas_h et echeances (par variable), valeurs[poussiere | pm10][code station] = liste en µg/m³.
La valeur de rang k vaut pour calcul + k × pas_h[variable] heures (TU). Maille la plus proche de la station, sans correction.
stations.json : code -> [latitude, longitude]. etat.json : dernier passage. Rétention : %d jours.
""" % GARDE

if __name__ == "__main__":
    main()
