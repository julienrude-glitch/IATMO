"""Quel Air : prévisions Prev'air (Ineris) lues aux stations, une fois par jour après 9 h.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml). Demande numpy et h5py.
Dossier de travail : celui qui contient out/. Écrit out/prevair/AAAA-MM-JJ.json.gz (400 jours).
Variables d'environnement : REPO (dépôt GitHub, pour stations_ref.json), FORCE (true : refaire le jour).
"""
import json, os, re, io, gzip, glob, datetime as dt, urllib.request
from zoneinfo import ZoneInfo
import numpy as np, h5py



def main():
    # Prévisions Prev'air (Ineris, data.gouv.fr, NetCDF 4) du jour (j0) à J+3 (j3), émises le jour même : maximum horaire (O3, NO2) ou
    # moyenne (PM10, PM2,5), lues aux stations (stations_ref.json), pour comparer la prévision d'IATMO à celle de Prev'air sur l'historique.
    # Fichier prevair/AAAA-MM-JJ.json.gz : {"emis", "fichiers", "valeurs": {station: {"O3_max_j0": …}}} ; 400 jours gardés.
    PARIS = ZoneInfo("Europe/Paris"); now = dt.datetime.now(PARIS); J = now.strftime("%Y-%m-%d")
    os.makedirs("out/prevair", exist_ok=True); fo = f"out/prevair/{J}.json.gz"
    def lire(u, delai=60): return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "IATMO"}), timeout=delai).read()
    if os.path.exists(fo) and os.environ.get("FORCE") != "true": print("Prev'air déjà archivé aujourd'hui"); raise SystemExit(0)
    if now.hour < 9: print("Avant 9 h : prévisions du jour pas encore attendues"); raise SystemExit(0)
    jeu = json.loads(lire("https://www.data.gouv.fr/api/1/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france/"))
    motif = re.compile(r"prevision\.(\d{8})\.(moy|max)j(\d)\.(o3|no2|pm10|pm25)\.", re.I); choix = {}
    for r in jeu.get("resources", []):
        m = motif.search(r.get("title") or "") or motif.search(r.get("url") or "")
        if not m or f"{m[1][:4]}-{m[1][4:6]}-{m[1][6:]}" != J: continue
        pol, stat, ech = m[4].upper(), m[2].lower(), int(m[3])
        if ech <= 3 and stat == ("max" if pol in ("O3", "NO2") else "moy"): choix[(pol, stat, ech)] = r["url"]
    if not choix: print("Prev'air : aucune prévision émise aujourd'hui pour l'instant"); raise SystemExit(0)
    ref = json.loads(lire("https://raw.githubusercontent.com/" + os.environ.get("REPO", "") + "/main/stations_ref.json", 30))
    co = {c: ((r["lon"], r["lat"]) if isinstance(r, dict) else (r[0], r[1])) for c, r in ref.items()}
    valeurs, fichiers = {}, {}
    for (pol, stat, ech), url in sorted(choix.items()):
        try:
            with h5py.File(io.BytesIO(lire(url, 120)), "r") as h:
                var = [k for k in h.keys() if k not in ("lat", "lon", "time") and getattr(h[k], "ndim", 0) == 3][0]
                la, lo, V = h["lat"][:], h["lon"][:], h[var][0]
        except Exception as e: print("lecture impossible :", url, str(e)[:100]); continue
        cle = f"{pol}_{stat}_j{ech}"; fichiers[cle] = url.rsplit("/", 1)[-1]; dla, dlo = abs(la[1] - la[0]), abs(lo[1] - lo[0])
        for c, (x, y) in co.items():
            if not (la.min() - dla <= y <= la.max() + dla and lo.min() - dlo <= x <= lo.max() + dlo): continue
            v = float(V[int(np.argmin(abs(la - y))), int(np.argmin(abs(lo - x)))])
            if np.isfinite(v) and 0 <= v < 1e4: valeurs.setdefault(c, {})[cle] = round(v, 1)
    if not valeurs: raise SystemExit("Prev'air : aucun champ lu")
    with gzip.open(fo, "wt", encoding="utf-8") as g:
        json.dump({"emis": J, "fichiers": fichiers, "valeurs": valeurs}, g, ensure_ascii=False, separators=(",", ":"))
    lim = (now - dt.timedelta(days=400)).strftime("%Y-%m-%d")
    for f in glob.glob("out/prevair/*.json.gz"):
        if os.path.basename(f)[:10] < lim: os.remove(f)
    print("Prev'air archivé :", fo, len(valeurs), "stations,", sorted(fichiers))


if __name__ == "__main__":
    main()
