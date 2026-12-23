# -*- coding: utf-8 -*-
"""Quel Air : archive horaire de la carte horAIR d'Airparif en des points fixes (stations et profils en travers des grands axes).

Lancé chaque heure par la tâche GitHub « Points horAIR (Airparif) » (.github/workflows/airparif_points.yml).
API REST d'Airparif (https://api.airparif.fr, clé dans l'en-tête X-Api-Key, secret AIRPARIF_CLE), service /horair/itineraire :
valeurs de la carte horAIR (résolution native) en une liste de points, pour une heure donnée. Diagnostic du 23/12/2026 :
heures en heure de Paris (dates rendues avec « +01:00 »), environ dix heures en arrière seulement, 2 200 points au plus par
itinéraire. Chaque passage reprend les heures terminées des neuf dernières heures qui ne sont pas encore archivées.

Points (points/points.json, construit au premier passage puis gardé tel quel pour que les numéros restent stables) :
  - les stations de mesure où horAIR rend une valeur (coordonnées STATIONS_REF de index.html) ;
  - 150 sites sur les autoroutes et routes nationales d'Île-de-France (sections du TMJA, trafic/tmja.json de la branche
    analyses) où horAIR rend une valeur, 30 par quintile de trafic, distants d'au moins 3 km ; en chaque site, un profil
    de 11 points en travers de l'axe : 0, ±15, ±30, ±60, ±100 et ±200 m.
  Construction 2 (23/12/2026) : la première liste (construction 1) prenait les points de l'emprise rectangulaire, dont
  un cinquième hors d'Île-de-France, sans valeur ; elle est rangée avec ses heures dans points/anciennes/<version>/.
Sortie (branche « airparif », sous ODbL) : points/AAAA-MM-JJ/HH.bin.gz (heure TU) : une ligne d'en-tête JSON puis, pour
chaque polluant, les valeurs des points en entiers sur 16 bits (dixièmes de µg/m³ ; 65535 = sans valeur) ; points/etat.json.
La clé n'est jamais écrite (masquer() et contrôle avant écriture).
Variables facultatives : AIRPARIF_REST, AIRPARIF_TMJA (adresse ou fichier de tmja.json), AIRPARIF_INDEX (index.html),
AIRPARIF_RECUL (heures reprises, 9), AIRPARIF_POINTS_REFAIRE=1 (reconstruire la liste des points).
"""
import datetime as dt
import gzip
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

import numpy as np

REST = os.environ.get("AIRPARIF_REST", "https://api.airparif.fr").rstrip("/")
CLE = (os.environ.get("AIRPARIF_CLE") or "").strip()
REPO = os.environ.get("GITHUB_REPOSITORY", "julienrude-glitch/IATMO")
TMJA = os.environ.get("AIRPARIF_TMJA", f"https://raw.githubusercontent.com/{REPO}/analyses/trafic/tmja.json")
INDEX = os.environ.get("AIRPARIF_INDEX", "index.html")
RECUL = int(os.environ.get("AIRPARIF_RECUL", "9"))
PARIS_TZ = ZoneInfo("Europe/Paris")
EMPRISE = (1.45, 48.12, 3.56, 49.23)           # lon min, lat min, lon max, lat max (carte horAIR)
POLLUANTS = ["no2", "o3", "pm10", "pm25", "indice"]
DECALAGES = [-200, -100, -60, -30, -15, 0, 15, 30, 60, 100, 200]
SITES_PAR_QUINTILE, ECART_SITES_M = 30, 3000.0
MAX_POINTS = 2000                               # par requête (plafond annoncé par le serveur : 2 200)
SOURCE = "Données AIRPARIF – horAIR (API REST /horair/itineraire) – Licence ODbL"
CONSTRUCTION = 2                                # 2 (23/12) : stations et sites gardés seulement si horAIR y a une valeur
JOURNAL = []


def masquer(t):
    if t is None:
        return None
    t = str(t)
    if CLE:
        for v in {CLE, urllib.parse.quote(CLE, safe=""), urllib.parse.quote_plus(CLE)}:
            if v:
                t = t.replace(v, "***")
    return re.sub(r"(?i)(authkey(?:=|%3D))[^&\"'<>\s]*", r"\1***", t)


def lire(adresse):
    if re.match(r"https?://", adresse):
        with urllib.request.urlopen(urllib.request.Request(adresse, headers={"User-Agent": "QuelAir"}), timeout=120) as r:
            return r.read()
    with open(adresse, "rb") as f:
        return f.read()


def itineraire(points, date_locale, essais=3):
    """Une requête /horair/itineraire : rend (dict polluant -> liste de valeurs, date rendue, messages) ou lève."""
    corps = {"polluants": POLLUANTS, "itineraires": [{"date": date_locale.strftime("%Y-%m-%dT%H:%M:%S"),
                                                     "longlats": [[p["lon"], p["lat"]] for p in points]}]}
    data = json.dumps(corps).encode("utf-8")
    dernier = ""
    for k in range(essais):
        t0 = time.time()
        try:
            req = urllib.request.Request(REST + "/horair/itineraire", data=data, method="POST",
                                         headers={"X-Api-Key": CLE, "Content-Type": "application/json",
                                                  "Accept": "application/json", "User-Agent": "QuelAir-points (GitHub Actions)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                j = json.loads(r.read().decode("utf-8"))
            JOURNAL.append(f"itineraire {corps['itineraires'][0]['date']} {len(points)} points 200 {time.time() - t0:.1f} s")
            its = j.get("itineraires") or []
            msgs = list(j.get("messages") or [])
            if not its:
                return {}, None, msgs
            it = its[0]
            msgs += list(it.get("messages") or [])
            out, date_rendue = {}, None
            for r_ in it.get("resultats") or []:
                v = r_.get("valeurs")
                if r_.get("message"):
                    msgs.append(f"{r_.get('polluant')} : {r_.get('message')}")
                if isinstance(v, list) and len(v) == len(points):
                    out[(r_.get("polluant") or "").lower()] = v
                    date_rendue = date_rendue or r_.get("date")
            return out, date_rendue, msgs
        except urllib.error.HTTPError as e:
            dernier = f"HTTP {e.code}"
            JOURNAL.append(f"itineraire {corps['itineraires'][0]['date']} {len(points)} points {e.code}")
            if e.code in (401, 403, 422):
                break
        except Exception as e:
            dernier = f"{type(e).__name__}: {e}"
        time.sleep(5 * (k + 1))
    raise RuntimeError(masquer(dernier))


# ---------- Points ----------
def stations_ref(html):
    m = re.search(r"var STATIONS_REF\s*=\s*(\{.*?\});", html, re.S)
    if not m:
        raise RuntimeError("STATIONS_REF introuvable dans index.html")
    ref = json.loads(m.group(1))
    out = []
    for code, (lon, lat) in sorted(ref.items()):
        if EMPRISE[0] <= lon <= EMPRISE[2] and EMPRISE[1] <= lat <= EMPRISE[3]:
            out.append({"type": "station", "code": code, "lon": round(lon, 6), "lat": round(lat, 6)})
    return out


def sections_idf(tm):
    """Points des sections du TMJA dans l'emprise, avec la direction locale de l'axe (degrés, depuis l'est)."""
    ech = float(tm.get("echelle", 10000.0))
    cand = []
    for s, sec in enumerate(tm.get("sections") or []):
        route, tmja, pl, annee, conc, enc = sec[:6]
        if not tmja or not enc or len(enc) < 4:
            continue
        lon, lat = enc[0], enc[1]
        pts = [(lon, lat)]
        for k in range(2, len(enc) - 1, 2):
            lon += enc[k]
            lat += enc[k + 1]
            pts.append((lon, lat))
        pts = [(x / ech, y / ech) for x, y in pts]
        if len(pts) < 2:
            continue
        for k, (x, y) in enumerate(pts):
            if not (EMPRISE[0] <= x <= EMPRISE[2] and EMPRISE[1] <= y <= EMPRISE[3]):
                continue
            a, b = pts[max(0, k - 1)], pts[min(len(pts) - 1, k + 1)]
            dx = (b[0] - a[0]) * math.cos(math.radians(y)) * 111320.0
            dy = (b[1] - a[1]) * 110540.0
            if math.hypot(dx, dy) < 1:
                continue
            cand.append({"route": route, "tmja": int(tmja), "concession": conc, "annee": annee, "lon": x, "lat": y,
                         "axe_deg": round(math.degrees(math.atan2(dy, dx)), 1), "section": s})
    return cand


def dist_m(a, b):
    dx = (a["lon"] - b["lon"]) * math.cos(math.radians((a["lat"] + b["lat"]) / 2)) * 111320.0
    dy = (a["lat"] - b["lat"]) * 110540.0
    return math.hypot(dx, dy)


def choisir_sites(cand):
    if not cand:
        return []
    q = np.quantile([c["tmja"] for c in cand], [0.2, 0.4, 0.6, 0.8])
    ordre = lambda c: hashlib.sha1(f"{c['lon']:.5f},{c['lat']:.5f}".encode()).hexdigest()   # ordre fixe, réparti
    sites = []
    for iq in range(5):
        bas = q[iq - 1] if iq > 0 else -1
        haut = q[iq] if iq < 4 else float("inf")
        grp = sorted((c for c in cand if bas < c["tmja"] <= haut), key=ordre)
        n = 0
        for c in grp:
            if all(dist_m(c, s) >= ECART_SITES_M for s in sites):
                c = dict(c, quintile=iq + 1)
                sites.append(c)
                n += 1
                if n >= SITES_PAR_QUINTILE:
                    break
    return sites


def profils(sites):
    out = []
    for i, s in enumerate(sites):
        th = math.radians(s["axe_deg"] + 90.0)                          # perpendiculaire à l'axe
        for d in DECALAGES:
            dx, dy = d * math.cos(th), d * math.sin(th)
            out.append({"type": "profil", "site": i + 1, "route": s["route"], "tmja": s["tmja"],
                        "concession": s["concession"], "quintile": s["quintile"], "decalage_m": d,
                        "axe_deg": s["axe_deg"],
                        "lon": round(s["lon"] + dx / (111320.0 * math.cos(math.radians(s["lat"]))), 6),
                        "lat": round(s["lat"] + dy / 110540.0, 6)})
    return out


def couverts(points, date_locale):
    """Garde les points où horAIR rend une valeur de NO2 (dans l'Île-de-France)."""
    out = []
    for i in range(0, len(points), MAX_POINTS):
        lot = points[i:i + MAX_POINTS]
        vals, _, _ = itineraire(lot, date_locale)
        v = vals.get("no2") or []
        out += [p for p, x in zip(lot, v) if isinstance(x, (int, float))]
    return out


def construire_points(chemin):
    html = lire(INDEX).decode("utf-8", "replace")
    tm = json.loads(lire(TMJA).decode("utf-8"))
    h = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=2)
    loc = h.astimezone(PARIS_TZ).replace(tzinfo=None)
    st0 = stations_ref(html)
    st = couverts(st0, loc)
    cand0 = sections_idf(tm)
    cand = couverts(cand0, loc)
    if not st or len(cand) < 50:
        raise RuntimeError(f"contrôle de couverture impossible ({len(st)} stations, {len(cand)} points d'axe couverts)")
    sites = choisir_sites(cand)
    pts = st + profils(sites)
    for k, p in enumerate(pts):
        p["id"] = k
    doc = {"version": hashlib.sha1(json.dumps(pts, sort_keys=True).encode()).hexdigest()[:12],
           "construction": CONSTRUCTION,
           "construit_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "stations": len(st), "sites": len(sites), "decalages_m": DECALAGES, "n_points": len(pts),
           "couverture": {"heure_paris": loc.strftime("%Y-%m-%dT%H:00"), "stations_emprise": len(st0),
                          "stations_couvertes": len(st), "points_axes_emprise": len(cand0), "points_axes_couverts": len(cand)},
           "sources": {"stations": "STATIONS_REF de index.html (Quel Air)", "axes": tm.get("jeu"),
                       "licence_axes": tm.get("licence")},
           "note": "Décalage positif : à gauche de l'axe dans le sens de numérisation de la section (axe_deg + 90°).",
           "points": pts}
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    return doc


# ---------- Passage ----------
def main():
    if len(sys.argv) < 2:
        print("usage : python airparif_points.py DOSSIER_BRANCHE_AIRPARIF")
        return 2
    if not CLE:
        print("::error::Secret AIRPARIF_CLE absent ou vide.")
        return 1
    racine = os.path.join(sys.argv[1], "points")
    os.makedirs(racine, exist_ok=True)
    f_pts = os.path.join(racine, "points.json")
    doc = json.load(open(f_pts, encoding="utf-8")) if os.path.exists(f_pts) else None
    if doc is None or doc.get("construction", 1) < CONSTRUCTION or os.environ.get("AIRPARIF_POINTS_REFAIRE") == "1":
        if doc is not None:                              # ancienne liste : rangée avec ses heures, rien n'est perdu
            dest = os.path.join(racine, "anciennes", doc["version"])
            os.makedirs(dest, exist_ok=True)
            for n in sorted(os.listdir(racine)):
                if n == "points.json" or re.fullmatch(r"\d{4}-\d{2}-\d{2}", n):
                    os.replace(os.path.join(racine, n), os.path.join(dest, n))
        doc = construire_points(f_pts)
    pts = doc["points"]
    maintenant = dt.datetime.now(dt.timezone.utc)
    h_now = maintenant.replace(minute=0, second=0, microsecond=0)
    passage = {"lancement_utc": maintenant.strftime("%Y-%m-%dT%H:%M:%SZ"), "points": len(pts),
               "version_points": doc["version"], "heures": []}
    code = 0
    for r in range(RECUL, 0, -1):                       # heures terminées, de la plus ancienne à la plus récente
        t = h_now - dt.timedelta(hours=r)
        rel = os.path.join(t.strftime("%Y-%m-%d"), t.strftime("%H") + ".bin.gz")
        chemin = os.path.join(racine, rel)
        if os.path.exists(chemin):
            continue
        loc = t.astimezone(PARIS_TZ).replace(tzinfo=None)
        e = {"heure_utc": t.strftime("%Y-%m-%dT%H:00Z"), "heure_paris": loc.strftime("%Y-%m-%dT%H:00")}
        try:
            vals, dates, msgs = {p: [] for p in POLLUANTS}, set(), []
            for i in range(0, len(pts), MAX_POINTS):
                lot = pts[i:i + MAX_POINTS]
                out, date_rendue, m = itineraire(lot, loc)
                msgs += m
                if date_rendue:
                    dates.add(date_rendue)
                for p in POLLUANTS:
                    vals[p] += out.get(p) or [None] * len(lot)
            presents = {p: sum(1 for x in v if isinstance(x, (int, float))) for p, v in vals.items()}
            e["valeurs"] = presents
            e["dates_rendues"] = sorted(dates)
            if msgs:
                e["messages"] = sorted(set(masquer(x) for x in msgs))[:8]
            # Contrôle de l'heure : la date rendue doit être l'heure demandée, à l'heure de Paris
            attendu = t.astimezone(PARIS_TZ).isoformat()[:19]
            if dates and not any(d[:19] == attendu for d in dates):
                raise RuntimeError(f"date rendue {sorted(dates)} au lieu de {attendu}")
            if not any(presents.values()):
                e["resultat"] = "pas de données"
                passage["heures"].append(e)
                continue
            tab = np.full((len(POLLUANTS), len(pts)), 65535, dtype=np.uint16)
            for ip, p in enumerate(POLLUANTS):
                v = np.array([x if isinstance(x, (int, float)) else np.nan for x in vals[p]], dtype=float)
                ok = np.isfinite(v)
                tab[ip, ok] = np.clip(np.rint(v[ok] * 10), 0, 65534).astype(np.uint16)
            tete = {"format": "quelair-horair-points-v1", "heure_utc": t.strftime("%Y-%m-%dT%H:00:00Z"),
                    "heure_paris": loc.strftime("%Y-%m-%dT%H:00:00"), "lu_utc": maintenant.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "recul_h": r, "version_points": doc["version"], "n_points": len(pts), "polluants": POLLUANTS,
                    "type": "uint16", "echelle": 10, "unite": "µg/m³ (indice : échelle d'Airparif)",
                    "sans_valeur": 65535, "source": SOURCE, "licence": "ODbL 1.0"}
            corps = json.dumps(tete, ensure_ascii=False).encode("utf-8") + b"\n" + tab.tobytes()
            os.makedirs(os.path.dirname(chemin), exist_ok=True)
            with open(chemin, "wb") as f:
                f.write(gzip.compress(corps, 9, mtime=0))
            e["resultat"] = "archivée"
            e["octets"] = os.path.getsize(chemin)
            no2 = tab[0][tab[0] < 65535] / 10.0
            if no2.size:
                e["no2_min_mediane_max"] = [round(float(x), 1) for x in np.percentile(no2, [0, 50, 100])]
        except Exception as ex:
            e["resultat"] = "échec"
            e["erreur"] = masquer(f"{type(ex).__name__}: {ex}")[:300]
            code = 1
        passage["heures"].append(e)
    passage["requetes"] = [masquer(j) for j in JOURNAL]

    f_etat = os.path.join(racine, "etat.json")
    try:
        etat = json.load(open(f_etat, encoding="utf-8"))
    except Exception:
        etat = {}
    heures = sorted(f"{j}T{f[:2]}" for j in os.listdir(racine) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", j)
                    for f in os.listdir(os.path.join(racine, j)) if f.endswith(".bin.gz"))
    etat = {"source": SOURCE, "licence": "ODbL 1.0", "points": len(pts), "version_points": doc["version"],
            "dernier_passage": passage, "passages": (etat.get("passages") or [])[-55:] + [passage],
            "heures_archivees": len(heures), "premiere_heure": heures[0] if heures else None,
            "derniere_heure": heures[-1] if heures else None}
    texte = masquer(json.dumps(etat, ensure_ascii=False, indent=1))
    if CLE and CLE in texte:
        print("::error::La clé figure dans un texte à publier : rien n'est écrit.")
        return 1
    with open(f_etat, "w", encoding="utf-8") as f:
        f.write(texte)
    with open(os.path.join(racine, "LISEZMOI.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(lisezmoi(doc))
    for e in passage["heures"]:
        print(masquer(f"{e['heure_paris']} (Paris) : {e.get('resultat')} {e.get('valeurs', '')} {e.get('erreur', '')}"))
    print(f"{len(pts)} points ; {etat['heures_archivees']} heures archivées en tout")
    return code


def lisezmoi(doc):
    return f"""Quel Air – archive horaire de la carte horAIR d'Airparif en des points fixes

Source : {SOURCE}. Licence : base de données dérivée, diffusée sous Open Database License (ODbL) 1.0
(https://opendatacommons.org/licenses/odbl/1-0/) ; citer « Airparif », réutilisation sous ODbL.

Points (points.json, version {doc['version']}) : {doc['stations']} stations de mesure où horAIR rend une valeur et
{doc['sites']} sites sur les autoroutes et routes nationales d'Île-de-France (sections du TMJA du ministère de la
Transition écologique), 30 par quintile de trafic, à 3 km au moins les uns des autres ; en chaque site, 11 points en
travers de l'axe : {", ".join(str(d) for d in DECALAGES)} m (décalage positif à gauche dans le sens de numérisation).
Total : {doc['n_points']} points. Chaque point a un numéro (id) qui ne change pas. Une ancienne liste et ses heures
sont rangées dans anciennes/<version>/ (première liste du 23/12/2026, dont un cinquième des points hors d'Île-de-France).

Valeurs : service /horair/itineraire de l'API REST d'Airparif (carte à résolution native), heure demandée à l'heure de
Paris, reprise après la fin de l'heure (recul_h dans l'en-tête : heures écoulées au moment de la lecture). Le serveur ne
garde qu'une dizaine d'heures : la tâche passe chaque heure et reprend les heures manquantes des neuf dernières heures.

Fichiers : AAAA-MM-JJ/HH.bin.gz (HH = heure TU). Après décompression : une ligne d'en-tête JSON, puis
{len(POLLUANTS)} × {doc['n_points']} entiers sur 16 bits (petit-boutiste), polluant par polluant ({", ".join(POLLUANTS)}),
dans l'ordre des id ; valeur = dixièmes de µg/m³ (indice : échelle d'Airparif, à confirmer) ; 65535 = sans valeur.

Lecture en Python :
  import gzip, json, numpy as np
  b = gzip.open("2026-12-23/10.bin.gz").read(); i = b.index(b"\\n"); tete = json.loads(b[:i])
  v = np.frombuffer(b[i + 1:], "<u2").reshape(len(tete["polluants"]), tete["n_points"]).astype(float)
  v[v == 65535] = np.nan; v /= 10
  pts = json.load(open("points.json"))["points"]
"""


if __name__ == "__main__":
    sys.exit(main())
