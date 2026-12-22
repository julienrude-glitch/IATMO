#!/usr/bin/env python3
"""Quel Air : relief de la métropole sur des grilles régulières, pour tester puis appliquer une dérive d'altitude au krigeage de l'ozone.

Source : Copernicus DEM GLO-90 (modèle numérique de surface à 90 m), dalles COG de 1° × 1° du jeu ouvert « copernicus-dem-90m »
(AWS Open Data). Accès libre et gratuit ; mention obligatoire : « produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and
© Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA ».
Secours, si moins de la moitié des dalles se lisent : API d'altitude d'Open-Meteo (même modèle, une valeur par point, sans clé,
usage non commercial), sur la grille de 0,025° seulement.

Grilles (bord ouest −5,5°, bord nord 51,5°, jusqu'à 10° E et 41° N), entiers de 16 bits signés, petit-boutistes, ligne par ligne du
nord au sud et d'ouest en est, compressés gzip ; −32768 = sans donnée :
  relief_001.bin.gz   altitude moyenne (m) des pixels de 90 m de chaque maille de 0,01° (1 550 × 1 050)
  relief_0025.bin.gz  idem, mailles de 0,025° (620 × 420)
  relief_005.bin.gz   idem, mailles de 0,05° (310 × 210), pour la page
  relief_0025_ecart.bin.gz  écart-type (m) des pixels dans chaque maille de 0,025° (rugosité du relief)
Stations (relief_stations.json) : pour chaque station de stations_ref.json (racine de la branche principale), altitude du pixel
de 90 m le plus proche, moyennes des mailles de 0,01°, 0,025° et 0,05° qui la contiennent.
État (relief_etat.json) : source, date, dalles lues, couverture, contrôles sur des points connus. LISEZMOI.txt : mode d'emploi.

Usage : python relief.py DOSSIER [--stations stations_ref.json]
  DOSSIER : racine de la branche analyses ; écrit DOSSIER/relief/.
Variables d'environnement (essais) : RELIEF_BASE (adresse des dalles), RELIEF_OPENMETEO (adresse de l'API d'altitude),
RELIEF_LAT, RELIEF_LON (« min:max » des dalles à essayer).
Dépendances : numpy, rasterio.
"""
import sys, os, io, json, gzip, time, math, datetime as dt, urllib.request, urllib.error, concurrent.futures as cf
import numpy as np

BASE = os.environ.get("RELIEF_BASE", "https://copernicus-dem-90m.s3.eu-central-1.amazonaws.com").rstrip("/")
OPENMETEO = os.environ.get("RELIEF_OPENMETEO", "https://api.open-meteo.com/v1/elevation")
LON0, LAT0, LON1, LAT1 = -5.5, 51.5, 10.0, 41.0            # bords ouest, nord, est, sud
GRILLES = {"001": 0.01, "0025": 0.025, "005": 0.05}
VIDE = -32768
PAUSE = float(os.environ.get("RELIEF_PAUSE", "1"))
UA = {"User-Agent": "QuelAir-relief/1.0 (GitHub Actions)"}
# Points de contrôle : altitude connue (m) et tolérance sur le pixel de 90 m (sommets : surface du modèle, à quelques mètres près)
CONTROLES = [
    ("Paris, parvis de Notre-Dame", 2.3488, 48.8530, 35, 15),
    ("Lyon, place Bellecour", 4.8320, 45.7578, 170, 20),
    ("Clermont-Ferrand, place de Jaude", 3.0819, 45.7772, 400, 30),
    ("Chamonix, centre", 6.8694, 45.9237, 1035, 40),
    ("Puy de Dôme, sommet", 2.9640, 45.7724, 1465, 40),
    ("Mont Ventoux, sommet", 5.2786, 44.1739, 1909, 60),
    ("Pic du Midi de Bigorre, observatoire", 0.1422, 42.9364, 2877, 80),
]


def nom_dalle(lat, lon):
    return "Copernicus_DSM_COG_30_%s%02d_00_%s%03d_00_DEM" % ("N" if lat >= 0 else "S", abs(lat), "E" if lon >= 0 else "W", abs(lon))


def lire(url, essais=3, delai=4, accepter_404=True):
    for k in range(essais):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404) and accepter_404:
                return None                                         # dalle absente (mer) : S3 répond 403 ou 404
            err = e
        except Exception as e:
            err = e
        time.sleep(delai * (k + 1))
    raise RuntimeError(f"{url} : {err}")


def plage(nom, defaut):
    v = os.environ.get(nom)
    if not v:
        return defaut
    a, b = v.split(":")
    return range(int(a), int(b) + 1)


class Grille:
    def __init__(self, pas):
        self.pas = pas
        self.ni = int(round((LON1 - LON0) / pas)); self.nj = int(round((LAT0 - LAT1) / pas))
        n = self.ni * self.nj
        self.s = np.zeros(n); self.s2 = np.zeros(n); self.n = np.zeros(n)

    def ajouter(self, lon, lat, z):
        gi = np.floor((lon - LON0) / self.pas).astype(np.int64); gj = np.floor((LAT0 - lat) / self.pas).astype(np.int64)
        ok = (gi >= 0) & (gi < self.ni) & (gj >= 0) & (gj < self.nj)
        if not ok.any():
            return 0
        k = gj[ok] * self.ni + gi[ok]; zz = z[ok]; m = self.ni * self.nj
        self.s += np.bincount(k, zz, m); self.s2 += np.bincount(k, zz * zz, m); self.n += np.bincount(k, None, m)
        return int(ok.sum())

    def moyenne(self):
        with np.errstate(invalid="ignore", divide="ignore"):
            return np.where(self.n > 0, self.s / np.maximum(self.n, 1), np.nan)

    def ecart(self):
        m = self.moyenne()
        with np.errstate(invalid="ignore", divide="ignore"):
            v = np.where(self.n > 1, self.s2 / np.maximum(self.n, 1) - m * m, np.nan)
        return np.sqrt(np.maximum(v, 0))

    def valeur(self, lon, lat, champ):
        i = int(math.floor((lon - LON0) / self.pas)); j = int(math.floor((LAT0 - lat) / self.pas))
        if 0 <= i < self.ni and 0 <= j < self.nj:
            v = champ[j * self.ni + i]
            return None if not np.isfinite(v) else round(float(v), 1)
        return None


def ecrire_grille(chemin, champ, ni, nj):
    a = np.where(np.isfinite(champ), np.clip(np.round(champ), -32767, 32767), VIDE).astype("<i2").reshape(nj, ni)
    with gzip.open(chemin, "wb", compresslevel=9) as f:
        f.write(a.tobytes())
    return os.path.getsize(chemin)


def depuis_copernicus(stations, journal):
    import rasterio
    lats, lons = plage("RELIEF_LAT", range(40, 53)), plage("RELIEF_LON", range(-7, 11))
    liste = None
    try:
        t = lire(BASE + "/tileList.txt", accepter_404=True)
        if t:
            liste = set(l.strip() for l in t.decode().splitlines() if l.strip())
    except Exception as e:
        journal.append(f"tileList.txt illisible : {e}")
    cand = [(la, lo) for la in lats for lo in lons]
    if liste is None:                                                # serveur injoignable ? une dalle d'essai avant d'en demander des centaines
        essai = cand[len(cand) // 2]
        try:
            lire(f"{BASE}/{nom_dalle(*essai)}/{nom_dalle(*essai)}.tif", essais=2)
        except Exception as e:
            journal.append(f"Copernicus injoignable : {str(e)[:200]}")
            return None, None, dict(source="Copernicus DEM GLO-90 (injoignable)"), False
    if liste is not None:
        cand = [(la, lo) for la, lo in cand if nom_dalle(la, lo) in liste]
    G = {k: Grille(p) for k, p in GRILLES.items()}
    pts = {}                                                         # station -> altitude du pixel le plus proche
    lues, absentes, erreurs, pixels, bornes = [], [], [], 0, []

    def charger(c):
        nom = nom_dalle(*c)
        return c, nom, lire(f"{BASE}/{nom}/{nom}.tif")

    with cf.ThreadPoolExecutor(6) as ex:
        for fut in cf.as_completed([ex.submit(charger, c) for c in cand]):
            try:
                c, nom, octets = fut.result()
            except Exception as e:
                erreurs.append(str(e)[:200]); continue
            if octets is None:
                absentes.append(nom); continue
            with rasterio.MemoryFile(octets) as mf, mf.open() as src:
                z = src.read(1).astype(np.float64); tr = src.transform; nd = src.nodata
                if nd is not None:
                    z[z == nd] = np.nan
                z[(z < -500) | (z > 9000)] = np.nan
                h, w = z.shape
                lon_c = tr.c + (np.arange(w) + 0.5) * tr.a; lat_c = tr.f + (np.arange(h) + 0.5) * tr.e
                LO, LA = np.meshgrid(lon_c, lat_c); ok = np.isfinite(z)
                for g in G.values():
                    g.ajouter(LO[ok], LA[ok], z[ok])
                pixels += int(ok.sum())
                w0, e0 = tr.c, tr.c + w * tr.a; n0, s0 = tr.f, tr.f + h * tr.e
                bornes.append([nom, round(w0, 4), round(s0, 4), round(e0, 4), round(n0, 4), w, h])
                for code, (lo, la) in stations.items():
                    if w0 <= lo < e0 and s0 < la <= n0:
                        col = int((lo - tr.c) / tr.a); row = int((la - tr.f) / tr.e)
                        if 0 <= row < h and 0 <= col < w and np.isfinite(z[row, col]):
                            pts[code] = round(float(z[row, col]), 1)
                for nomc, lo, la, *_ in CONTROLES:
                    if w0 <= lo < e0 and s0 < la <= n0:
                        col = int((lo - tr.c) / tr.a); row = int((la - tr.f) / tr.e)
                        if np.isfinite(z[row, col]):
                            pts["@" + nomc] = round(float(z[row, col]), 1)
            lues.append(nom)
    journal.append(f"Copernicus : {len(cand)} dalles candidates, {len(lues)} lues, {len(absentes)} absentes, {len(erreurs)} en erreur, {pixels} pixels")
    return G, pts, dict(source="Copernicus DEM GLO-90 (copernicus-dem-90m, AWS Open Data)", dalles_candidates=len(cand), dalles_lues=len(lues),
                        dalles_absentes=len(absentes), dalles_erreur=len(erreurs), erreurs=erreurs[:10], pixels=pixels,
                        bornes_exemple=sorted(bornes)[:3], liste_dalles=liste is not None), (len(lues) >= 0.5 * max(1, len(cand) - len(absentes)) and len(lues) > 0)


def depuis_openmeteo(stations, journal):
    """Secours : une valeur par centre de maille de 0,025° (et par station), 100 points par appel, 8 appels par seconde au plus."""
    g = Grille(GRILLES["0025"]); pas = g.pas
    lon = LON0 + (np.arange(g.ni) + 0.5) * pas; lat = LAT0 - (np.arange(g.nj) + 0.5) * pas
    LO, LA = np.meshgrid(lon, lat); LO = LO.ravel(); LA = LA.ravel()
    extra = list(stations.items()) + [("@" + c[0], (c[1], c[2])) for c in CONTROLES]
    xs = np.concatenate([LO, [p[0] for _, p in extra]]); ys = np.concatenate([LA, [p[1] for _, p in extra]])
    vals = np.full(len(xs), np.nan); t0 = time.time(); n_app = 0
    for a in range(0, len(xs), 100):
        url = OPENMETEO + "?latitude=" + ",".join("%.4f" % v for v in ys[a:a + 100]) + "&longitude=" + ",".join("%.4f" % v for v in xs[a:a + 100])
        try:
            r = json.loads(lire(url, essais=5, delai=10, accepter_404=False))
            e = np.array([np.nan if v is None else v for v in r["elevation"]], float); vals[a:a + len(e)] = e
        except Exception as ex:
            journal.append(f"Open-Meteo : appel {a // 100} en échec ({str(ex)[:120]})")
        n_app += 1
        if n_app % 8 == 0 and PAUSE:
            time.sleep(PAUSE)                                       # quota d'Open-Meteo : 600 appels par minute au plus
    n = len(LO); ok = np.isfinite(vals[:n])
    g.ajouter(LO[ok], LA[ok], vals[:n][ok])
    pts = {c: (None if not np.isfinite(v) else round(float(v), 1)) for (c, _), v in zip(extra, vals[n:])}
    G = {"0025": g}
    g5 = Grille(GRILLES["005"])                                     # 0,05° : moyenne des quatre points de 0,025°
    g5.ajouter(LO[ok], LA[ok], vals[:n][ok]); G["005"] = g5
    journal.append(f"Open-Meteo : {n_app} appels, {int(ok.sum())} points sur {n}")
    return G, {k: v for k, v in pts.items() if v is not None}, dict(source="API d'altitude d'Open-Meteo (Copernicus DEM GLO-90, points)", appels=n_app, points=int(ok.sum()))


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    dossier = os.path.join(sys.argv[1], "relief"); os.makedirs(dossier, exist_ok=True)
    fst = sys.argv[sys.argv.index("--stations") + 1] if "--stations" in sys.argv else "stations_ref.json"
    stations = {}
    if os.path.exists(fst):
        for c, v in json.load(open(fst)).items():
            lo, la = (v[0], v[1]) if isinstance(v, list) else (v.get("lon"), v.get("lat"))
            if lo is not None and la is not None:
                stations[c] = (float(lo), float(la))
    journal = [f"{len(stations)} stations lues dans {fst}"]
    t0 = time.time(); etat = {"date": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    try:
        G, pts, src, ok = depuis_copernicus(stations, journal)
    except Exception as e:
        journal.append(f"Copernicus en échec : {str(e)[:300]}"); ok = False; G = pts = src = None
    if not ok:
        journal.append("Passage au secours Open-Meteo")
        G, pts, src = depuis_openmeteo(stations, journal)
    etat["source"] = src
    champs = {k: g.moyenne() for k, g in G.items()}
    etat["grilles"] = {}
    for k, g in G.items():
        taille = ecrire_grille(os.path.join(dossier, f"relief_{k}.bin.gz"), champs[k], g.ni, g.nj)
        v = champs[k]
        etat["grilles"][k] = dict(fichier=f"relief_{k}.bin.gz", pas=g.pas, lon_ouest=LON0, lat_nord=LAT0, ni=g.ni, nj=g.nj, octets=taille,
                                  mailles_renseignees=int(np.isfinite(v).sum()), min=round(float(np.nanmin(v)), 1) if np.isfinite(v).any() else None,
                                  max=round(float(np.nanmax(v)), 1) if np.isfinite(v).any() else None)
    if "0025" in G and G["0025"].n.max() > 1:
        ecrire_grille(os.path.join(dossier, "relief_0025_ecart.bin.gz"), G["0025"].ecart(), G["0025"].ni, G["0025"].nj)
        etat["grilles"]["0025_ecart"] = dict(fichier="relief_0025_ecart.bin.gz", pas=0.025, contenu="écart-type des pixels de 90 m (m)")
    # stations
    out = {}
    for c, (lo, la) in stations.items():
        rec = {"lon": lo, "lat": la, "pixel": pts.get(c)}
        for k, g in G.items():
            rec["m" + k] = g.valeur(lo, la, champs[k])
        out[c] = rec
    json.dump(out, open(os.path.join(dossier, "relief_stations.json"), "w"), ensure_ascii=False, separators=(",", ":"))
    n_ok = sum(1 for r in out.values() if r.get("pixel") is not None or r.get("m0025") is not None)
    metro = [r for r in out.values() if LON0 <= r["lon"] < LON1 and LAT1 < r["lat"] <= LAT0]
    etat["stations"] = dict(total=len(out), metropole=len(metro), avec_altitude=n_ok,
                            metropole_sans_altitude=[c for c, r in out.items() if LON0 <= r["lon"] < LON1 and LAT1 < r["lat"] <= LAT0
                                                     and r.get("pixel") is None and r.get("m0025") is None][:20])
    # contrôles
    ctl = []
    for nomc, lo, la, ref, tol in CONTROLES:
        v = pts.get("@" + nomc); m = G["0025"].valeur(lo, la, champs["0025"]) if "0025" in G else None
        ctl.append(dict(lieu=nomc, attendu=ref, pixel=v, maille_0025=m, ok=(v is not None and abs(v - ref) <= tol)))
    etat["controles"] = ctl; etat["controles_ok"] = sum(c["ok"] for c in ctl); etat["duree_s"] = round(time.time() - t0, 1); etat["journal"] = journal
    json.dump(etat, open(os.path.join(dossier, "relief_etat.json"), "w"), ensure_ascii=False, indent=1)
    open(os.path.join(dossier, "LISEZMOI.txt"), "w").write(LISEZMOI.format(date=etat["date"], src=src.get("source")))
    for l in journal:
        print(l)
    print("contrôles :", etat["controles_ok"], "sur", len(ctl), "; stations avec altitude :", n_ok, "sur", len(out), "; durée", etat["duree_s"], "s")
    for c in ctl:
        print("  ", c)
    if not any(np.isfinite(v).any() for v in champs.values()):
        raise SystemExit("Aucune altitude lue")


LISEZMOI = """Quel Air – relief de la métropole (tâche « Relief de la métropole », relief.py), {date}
Source : {src}.
Copernicus DEM : produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided
under COPERNICUS by the European Union and ESA.

Grilles relief_*.bin.gz : entiers de 16 bits signés petit-boutistes, gzip ; bord ouest −5,5°, bord nord 51,5° ; ligne par ligne du nord
au sud, d'ouest en est ; −32768 = sans donnée. Pas et dimensions dans relief_etat.json (« grilles »). Valeur = altitude moyenne (m) des
pixels de 90 m de la maille (Copernicus) ou altitude au centre de la maille (secours Open-Meteo).
relief_stations.json : altitude du pixel de 90 m le plus proche de chaque station de stations_ref.json et moyennes des mailles.
Usage prévu : dérive d'altitude (avec le vent AROME de l'heure) pour le krigeage de l'ozone, d'abord testée hors ligne.
"""

if __name__ == "__main__":
    main()
