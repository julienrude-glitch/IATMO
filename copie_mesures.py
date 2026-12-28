"""Quel Air : archive des mesures du LCSQA et suivi des heures de publication.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml), juste après le téléchargement des fichiers du jour et de la veille.
Dossier de travail : celui qui contient out/ (branche « donnees »). Lit out/lcsqa/etat.json et les fichiers qu'il nomme ; écrit
out/archive/lcsqa/ (AAAA-MM-JJ.csv.gz, 180 jours, et stations.csv) et out/suivi/lcsqa_arrivees.json (30 jours).
Variable d'environnement : REPO (dépôt GitHub, pour restauration/lcsqa/).
"""
import csv, gzip, io, os, glob, json, datetime as dt
from zoneinfo import ZoneInfo
import urllib.request

POL = {"NO": "NO", "NO2": "NO2", "NOX as NO2": "NOX", "O3": "O3", "PM10": "PM10", "PM2.5": "PM25", "SO2": "SO2"}
COLS = ["NO", "NO2", "NOX", "O3", "PM10", "PM25", "SO2"]


def main():
    os.makedirs("out/archive/lcsqa", exist_ok=True)
    fst = "out/archive/lcsqa/stations.csv"; stations = {}
    if os.path.exists(fst):
        with open(fst, encoding="utf-8", newline="") as fi:
            for r in csv.DictReader(fi, delimiter=";"): stations[r["code"]] = r
    etat = json.load(open("out/lcsqa/etat.json", encoding="utf-8"))
    for jour, nom in etat["fichiers"].items():
        acc = {}
        with open("out/lcsqa/" + nom, encoding="utf-8-sig", newline="") as fi:
            rd = csv.reader(fi, delimiter=";"); H = next(rd); ix = {h: i for i, h in enumerate(H)}
            for x in rd:
                if len(x) < len(H): continue
                p = POL.get(x[ix["Polluant"]]); val = x[ix["valeur"]]
                if not p or not val: continue
                try:
                    if float(x[ix["validité"]]) <= 0: continue
                except ValueError: continue
                code = x[ix["code site"]]; h = x[ix["Date de début"]].replace("/", "-")[:13]
                acc.setdefault((code, h), {})[p] = val
                stations[code] = {"code": code, "nom": x[ix["nom site"]], "organisme": x[ix["Organisme"]], "implantation": x[ix["type d'implantation"]],
                                  "influence": x[ix["type d'influence"]], "zas": x[ix["Zas"]]}
        buf = io.StringIO(); w = csv.writer(buf, delimiter=";"); w.writerow(["code", "heure"] + COLS)
        for (code, h), d in sorted(acc.items()): w.writerow([code, h] + [d.get(c, "") for c in COLS])
        with gzip.open("out/archive/lcsqa/" + jour + ".csv.gz", "wt", encoding="utf-8") as fo: fo.write(buf.getvalue())
        print("archive LCSQA", jour, ":", len(acc), "couples station-heure")
    RB = "https://raw.githubusercontent.com/" + os.environ.get("REPO", "") + "/main/restauration/lcsqa/"
    try:
        liste = json.loads(urllib.request.urlopen(urllib.request.Request(RB + "liste.json", headers={"User-Agent": "IATMO"}), timeout=30).read())
    except Exception: liste = {}
    # Versions : quand liste.json annonce une version plus récente que celle déjà appliquée (restauration.json), les jours de sa
    # liste « remplacer » (jours venus d'une restauration précédente, jamais des jours copiés du LCSQA) sont téléchargés à nouveau.
    fr = "out/archive/lcsqa/restauration.json"
    try: appl = json.load(open(fr, encoding="utf-8"))
    except Exception: appl = {"version": 1}
    vers = liste.get("version", 1); rempl = set(liste.get("remplacer", [])) if vers > appl.get("version", 1) else set(); tout_ok = True
    for jr in liste.get("jours", []):
        fa = "out/archive/lcsqa/" + jr + ".csv.gz"
        if os.path.exists(fa) and jr not in rempl: continue
        try:
            b = urllib.request.urlopen(urllib.request.Request(RB + jr + ".csv.gz", headers={"User-Agent": "IATMO"}), timeout=60).read()
            gzip.decompress(b); open(fa, "wb").write(b); print("archive LCSQA restaurée :", jr, "(version " + str(vers) + ")")
        except Exception as e: print("restauration impossible :", jr, str(e)[:80]); tout_ok = False
    if liste and tout_ok and vers != appl.get("version"):
        json.dump({"version": vers, "le": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}, open(fr, "w", encoding="utf-8"))
    for c, m in (liste.get("stations") or {}).items():
        if c not in stations: stations[c] = dict(m, code=c)
    with open(fst, "w", encoding="utf-8", newline="") as fo:
        w = csv.DictWriter(fo, fieldnames=["code", "nom", "organisme", "implantation", "influence", "zas"], delimiter=";"); w.writeheader()
        for c in sorted(stations): w.writerow(stations[c])
    # Suivi de la publication : première apparition de chaque heure du fichier du jour, nombre de stations, par organisme (30 jours)
    PARIS = ZoneInfo("Europe/Paris"); maint = dt.datetime.now(PARIS); jour = maint.strftime("%Y-%m-%d")
    os.makedirs("out/suivi", exist_ok=True); fa = "out/suivi/lcsqa_arrivees.json"
    try: arr = json.load(open(fa, encoding="utf-8"))
    except Exception: arr = {}
    nom = etat["fichiers"].get(jour)
    if nom:
        vus = {}
        with open("out/lcsqa/" + nom, encoding="utf-8-sig", newline="") as fi:
            rd = csv.reader(fi, delimiter=";"); H = next(rd); ix = {h: i for i, h in enumerate(H)}
            for x in rd:
                if len(x) < len(H) or not x[ix["valeur"]]: continue
                h = x[ix["Date de début"]][11:13]; d = vus.setdefault(h, {"st": set(), "org": {}})
                d["st"].add(x[ix["code site"]]); o = x[ix["Organisme"]]; d["org"][o] = d["org"].get(o, 0) + 1
        aj = arr.setdefault(jour, {}); t = maint.isoformat(timespec="seconds")
        for h, d in vus.items():
            e = aj.setdefault(h, {"t": t, "n": 0, "tn": t, "org": {}})
            if len(d["st"]) > e["n"]: e["n"] = len(d["st"]); e["tn"] = t
            for o in d["org"]: e["org"].setdefault(o, t)
    # Jours écartés : le 23/11/2026, la branche de données recréée vers 16 h 30 a enregistré à 16 h 33 toutes les heures déjà publiées
    for jx in ("2026-11-23",): arr.pop(jx, None)
    arr = {j: arr[j] for j in sorted(arr)[-30:]}
    json.dump(arr, open(fa, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("suivi LCSQA :", len(arr.get(jour, {})), "heures vues aujourd'hui")
    limite = (dt.datetime.now(ZoneInfo("Europe/Paris")) - dt.timedelta(days=180)).strftime("%Y-%m-%d")
    for fa in glob.glob("out/archive/lcsqa/*.csv.gz"):
        if os.path.basename(fa)[:10] < limite: os.remove(fa)


if __name__ == "__main__":
    main()
