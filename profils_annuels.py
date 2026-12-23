# -*- coding: utf-8 -*-
"""Quel Air : profils annuels de NO2 en travers des grands axes, tirés des cartes annuelles d'Atmo Auvergne-Rhône-Alpes
(PROFILS_REGION=aura, 10 m) ou d'AtmoSud (PROFILS_REGION=sud, 25 m ; ajout du 23/12/2026, mêmes années 2022 à 2025).

Lancé à la main par la tâche GitHub « Profils annuels en travers des axes (Atmo AURA) » (.github/workflows/profils_annuels.yml).
Diagnostic du 23/12/2026 : le GeoServer d'Atmo AURA (sig.atmo-auvergnerhonealpes.fr) sert en WCS les moyennes annuelles de NO2
modélisées sur toute la région à 10 m (Lambert-93), de 2022 à 2025, sous licence ODbL ; les cartes d'Atmo Occitanie ne sont
publiées qu'en tuiles colorées (pas de valeurs).

Sites : sections du TMJA du réseau routier national (trafic/tmja.json, branche analyses) dans la région, 30 par quintile de
trafic, à 3 km au moins les uns des autres, gardés seulement si la carte 2024 a des valeurs autour du site.
En chaque site et pour chaque année : une fenêtre de 440 m × 440 m à 10 m (WCS GetCoverage, GeoTIFF), puis un profil en travers
de l'axe de −200 à +200 m tous les 10 m (interpolation bilinéaire), moyenne de trois transects distants de 20 m le long de l'axe.
Sortie (branche « analyses », dossier passé en argument) : cartes_annuelles/profils_<région>.json et LISEZMOI_profils_<région>.txt
(base dérivée des données d'Atmo AURA, sous ODbL).
Variables facultatives : PROFILS_TMJA (adresse ou fichier de tmja.json), PROFILS_SITES (30 par quintile), PROFILS_MAX_REQ.
"""
import datetime as dt
import hashlib
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np

REPO = os.environ.get("GITHUB_REPOSITORY", "julienrude-glitch/IATMO")
TMJA = os.environ.get("PROFILS_TMJA", f"https://raw.githubusercontent.com/{REPO}/analyses/trafic/tmja.json")
REGIONS = {
    "aura": {"wcs": "https://sig.atmo-auvergnerhonealpes.fr/geoserver/ows", "pas": 10.0,
             "annees": {2022: "mod_aura_region_2022:no2_moyan_2022", 2023: "mod_aura_region_2023:mod_aura_2023_no2_moyan",
                        2024: "mod_aura_region_2024:mod_aura_2024_no2_moyan", 2025: "mod_aura_region_2025:mod_aura_2025_no2_moyan"},
             "emprise": (2.05, 44.10, 7.20, 46.82),
             "source": "Atmo Auvergne-Rhône-Alpes – cartes annuelles modélisées du NO2 (moyenne annuelle, 10 m) – Licence ODbL",
             "citer": "Atmo Auvergne-Rhône-Alpes", "nom": "Auvergne-Rhône-Alpes"},
    "sud": {"wcs": "https://geoservices.atmosud.org/geoserver/ows", "pas": 25.0,
            "annees": {an: f"mod_sudpaca_{an}:mod_sudpaca_{an}_no2_moyan" for an in (2022, 2023, 2024, 2025)},
            "emprise": (4.20, 42.95, 7.75, 45.15),
            "source": "AtmoSud – cartes annuelles modélisées du NO2 (moyenne annuelle, 25 m) – Licence ODbL",
            "citer": "AtmoSud", "nom": "Provence-Alpes-Côte d'Azur"}}
REGION = os.environ.get("PROFILS_REGION", "aura").strip().lower()
if REGION not in REGIONS:
    raise SystemExit(f"région inconnue : {REGION} (aura ou sud)")
R = REGIONS[REGION]
WCS = os.environ.get("PROFILS_WCS", R["wcs"])
ANNEES = R["annees"]
ANNEE_TEST = 2024
EMPRISE = R["emprise"]                          # lon min, lat min, lon max, lat max
PAR_QUINTILE = int(os.environ.get("PROFILS_SITES", "30"))
ECART_M = 3000.0
DEMI = 220.0                                    # demi-côté de la fenêtre (m)
PAS = R["pas"]                                  # résolution native de la carte (m)
DIST = np.arange(-200, 201, 10)
LONG = (-20.0, 0.0, 20.0)                       # transects le long de l'axe (m)
MAX_REQ = int(os.environ.get("PROFILS_MAX_REQ", "1200"))
SOURCE = R["source"]
NREQ, JOURNAL = 0, []


def lire(adresse):
    if re.match(r"https?://", adresse):
        with urllib.request.urlopen(urllib.request.Request(adresse, headers={"User-Agent": "QuelAir"}), timeout=120) as r:
            return r.read()
    return open(adresse, "rb").read()


def fenetre(couv, x, y):
    """Fenêtre de 2·DEMI de côté à 10 m autour de (x, y) en Lambert-93 : tableau (ligne 0 au nord) ou None."""
    global NREQ
    if NREQ >= MAX_REQ:
        raise RuntimeError("plafond de requêtes atteint")
    import tifffile
    n = int(round(2 * DEMI / PAS))
    p = {"service": "WCS", "version": "1.0.0", "request": "GetCoverage", "coverage": couv, "crs": "EPSG:2154",
         "bbox": f"{x - DEMI:.1f},{y - DEMI:.1f},{x + DEMI:.1f},{y + DEMI:.1f}", "width": str(n), "height": str(n),
         "format": "GeoTIFF"}
    url = WCS + "?" + urllib.parse.urlencode(p)
    for k in range(3):
        NREQ += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "QuelAir-profils"}), timeout=90) as r:
                data = r.read(5_000_000)
            if data[:2] not in (b"II", b"MM"):
                JOURNAL.append(f"{couv} : réponse non TIFF : {data[:160].decode('utf-8', 'replace')}")
                return None
            with tifffile.TiffFile(io.BytesIO(data)) as tf:
                pg = tf.pages[0]
                a = pg.asarray().astype("float64")
                if a.ndim == 3:
                    a = a[..., 0]
                nd = pg.tags.get(42113)
                if nd is not None:
                    try:
                        a[a == float(str(nd.value).strip("\x00 "))] = np.nan
                    except ValueError:
                        pass
            a[(a < -1) | (a > 1000) | ~np.isfinite(a)] = np.nan
            if a.shape != (n, n):
                JOURNAL.append(f"{couv} : taille {a.shape}")
                return None
            return a
        except urllib.error.HTTPError as e:
            JOURNAL.append(f"{couv} : HTTP {e.code}")
            if e.code in (400, 404):
                return None
        except Exception as e:
            JOURNAL.append(f"{couv} : {type(e).__name__}: {e}"[:200])
        time.sleep(3 * (k + 1))
    return None


def bilineaire(a, u, v):
    """a : fenêtre, (u, v) en pixels (colonne, ligne), centres de pixels en entiers."""
    n = a.shape[0]
    if not (0 <= u <= n - 1 and 0 <= v <= n - 1):
        return np.nan
    i0, j0 = int(math.floor(v)), int(math.floor(u))
    i1, j1 = min(i0 + 1, n - 1), min(j0 + 1, n - 1)
    fy, fx = v - i0, u - j0
    q = a[i0, j0] * (1 - fx) * (1 - fy) + a[i0, j1] * fx * (1 - fy) + a[i1, j0] * (1 - fx) * fy + a[i1, j1] * fx * fy
    return q


def profil(a, th):
    """Profil moyen en travers de l'axe (th : direction de l'axe en radians, depuis l'est, en Lambert-93)."""
    n = a.shape[0]
    c = (n - 1) / 2.0
    pix = 2 * DEMI / n                                   # taille d'une maille de la fenêtre (m)
    ux, uy = math.cos(th), math.sin(th)                  # le long de l'axe
    px, py = -uy, ux                                     # perpendiculaire (à gauche)
    out = []
    for d in DIST:
        vals = []
        for s in LONG:
            X = s * ux + d * px
            Y = s * uy + d * py
            v = bilineaire(a, c + X / pix, c - Y / pix)    # ligne 0 au nord
            if np.isfinite(v):
                vals.append(v)
        out.append(round(float(np.mean(vals)), 2) if len(vals) >= 2 else None)
    return out


def candidats(tm, tr):
    ech = float(tm.get("echelle", 10000.0))
    out = []
    for s, sec in enumerate(tm.get("sections") or []):
        route, q, pl, annee, conc, enc = sec[:6]
        if not q or not enc or len(enc) < 4:
            continue
        lon, lat = enc[0], enc[1]
        pts = [(lon, lat)]
        for k in range(2, len(enc) - 1, 2):
            lon += enc[k]
            lat += enc[k + 1]
            pts.append((lon, lat))
        pts = [(x / ech, y / ech) for x, y in pts]
        if len(pts) < 3:
            continue
        L = [tr.transform(x, y) for x, y in pts]
        for k in range(1, len(pts) - 1):
            x, y = pts[k]
            if not (EMPRISE[0] <= x <= EMPRISE[2] and EMPRISE[1] <= y <= EMPRISE[3]):
                continue
            (xa, ya), (xb, yb) = L[k - 1], L[k + 1]
            if math.hypot(xb - xa, yb - ya) < 50:
                continue
            out.append({"route": route, "tmja": int(q), "pl": pl, "annee_tmja": annee, "concession": conc,
                        "lon": round(x, 5), "lat": round(y, 5), "x": round(L[k][0], 1), "y": round(L[k][1], 1),
                        "axe_deg": round(math.degrees(math.atan2(yb - ya, xb - xa)), 1)})
    return out


def main():
    if len(sys.argv) < 2:
        print("usage : python profils_annuels.py DOSSIER_ANALYSES")
        return 2
    from pyproj import Transformer
    tr = Transformer.from_crs("EPSG:4326", "EPSG:2154", always_xy=True)
    tm = json.loads(lire(TMJA).decode("utf-8"))
    cand = candidats(tm, tr)
    q = np.quantile([c["tmja"] for c in cand], [0.2, 0.4, 0.6, 0.8])
    ordre = lambda c: hashlib.sha1(f"{c['lon']:.5f},{c['lat']:.5f}".encode()).hexdigest()
    sites, refus = [], 0
    t0 = time.time()
    for iq in range(5):
        bas = q[iq - 1] if iq > 0 else -1
        haut = q[iq] if iq < 4 else float("inf")
        n = 0
        for c in sorted((c for c in cand if bas < c["tmja"] <= haut), key=ordre):
            if n >= PAR_QUINTILE or NREQ >= MAX_REQ - 8:
                break
            if any(math.hypot(c["x"] - s["x"], c["y"] - s["y"]) < ECART_M for s in sites):
                continue
            a = fenetre(ANNEES[ANNEE_TEST], c["x"], c["y"])
            if a is None or np.isfinite(a).mean() < 0.8:
                refus += 1
                continue
            th = math.radians(c["axe_deg"])
            site = dict(c, quintile=iq + 1, profils={str(ANNEE_TEST): profil(a, th)})
            for an, couv in ANNEES.items():
                if an == ANNEE_TEST:
                    continue
                b = fenetre(couv, c["x"], c["y"])
                site["profils"][str(an)] = profil(b, th) if b is not None and np.isfinite(b).mean() >= 0.8 else None
                time.sleep(0.1)
            sites.append(site)
            n += 1
            time.sleep(0.1)
        print(f"quintile {iq + 1} : {n} sites ({time.time() - t0:.0f} s, {NREQ} requêtes)")
    res = {"source": SOURCE, "licence": "ODbL 1.0 (base dérivée, partage à l'identique)",
           "construit_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "couvertures": ANNEES, "distances_m": DIST.tolist(), "transects_m": LONG, "fenetre_m": 2 * DEMI, "pas_m": PAS,
           "quintiles_tmja": [round(float(x)) for x in q], "candidats": len(cand), "sites_refuses": refus,
           "requetes": NREQ, "journal": JOURNAL[-40:], "region": REGION,
           "note": "Distance positive : à gauche de l'axe dans le sens de numérisation de la section du TMJA (axe_deg, "
                   "depuis l'est, en Lambert-93). La géométrie du TMJA peut être décalée de quelques dizaines de mètres "
                   "de la chaussée : recentrer chaque profil sur son maximum avant de comparer.",
           "sites": sites}
    d = os.path.join(sys.argv[1], "cartes_annuelles")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, f"profils_{REGION}.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    lis = (f"Quel Air – profils annuels de NO2 en travers des grands axes ({R['nom']})\n\nSource : {SOURCE}.\n"
           f"Licence : base de données dérivée, diffusée sous Open Database License (ODbL) 1.0 ; citer « {R['citer']} ».\n\n"
           f"{len(sites)} sites (30 par quintile de TMJA au plus ; seuils {res['quintiles_tmja']} véh/j), années {sorted(ANNEES)}.\n"
           "Profils de −200 à +200 m tous les 10 m, moyenne de trois transects (−20, 0, +20 m le long de l'axe), "
           f"interpolation bilinéaire de la carte à {PAS:.0f} m. Fichier : profils_{REGION}.json.\n")
    with open(os.path.join(d, f"LISEZMOI_profils_{REGION}.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(lis)
    print(lis)
    print(f"{NREQ} requêtes, {refus} sites refusés (pas de valeurs), {len(JOURNAL)} incidents")
    return 0 if sites else 1


if __name__ == "__main__":
    sys.exit(main())
