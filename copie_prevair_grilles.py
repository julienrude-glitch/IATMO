"""Quel Air : grilles Prev'air réduites pour la carte (jour même à J+2) et leur archive de 60 jours.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml). Demande numpy et h5py.
Dossier de travail : celui qui contient out/. Écrit out/prevair/grilles/.
Variables d'environnement : FORCE (true : tout refaire), PREVAIR_API et QA_MAINTENANT (autre adresse, autre heure : pour les essais).
"""
import json, os, re, io, gzip, glob, struct, time, shutil, datetime as dt, urllib.request
from zoneinfo import ZoneInfo
import numpy as np, h5py

POLS = ("O3", "NO2", "PM10", "PM25")
def jour(d, n=0): return (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()
def lire(u, delai=60): return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "IATMO"}), timeout=delai).read()
def coder(V):
    q = np.where(np.isfinite(V) & (V >= 0) & (V < 5000), np.round(np.nan_to_num(V) * 10), 65535).astype(np.int64)
    d = np.diff(q, axis=1, prepend=0) & 0xFFFF                               # écart à la maille précédente de la ligne (1re maille : valeur)
    s = np.where(d >= 32768, d - 65536, d)
    z = (((s << 1) ^ (s >> 15)) & 0xFFFF).astype(np.uint16).ravel()          # zigzag : petits écarts, petits nombres
    return (z >> 8).astype(np.uint8).tobytes() + (z & 255).astype(np.uint8).tobytes()


def main():
    # Grilles Prev'air réduites, lues en premier par la carte (data.gouv.fr reste le secours). Pour chaque prévision émise la veille ou le jour même
    # et valable du jour à J+2 : un fichier prevair/grilles/AAAA-MM-JJ_jN.bin.gz (date d'émission, échéance) avec les quatre polluants (maximum
    # horaire pour O3 et NO2, moyenne pour les particules ; l'autre statistique à défaut). Valeurs au dixième de µg/m³ (entiers de 16 bits,
    # 65535 = sans valeur), codées par écart à la maille précédente de la même ligne (zigzag), octets forts puis octets faibles, le tout compressé
    # en gzip : environ 0,4 Mo par fichier au lieu de 13 Mo de NetCDF. Index : prevair/grilles/index.json. Vérification au plus toutes les
    # 20 minutes une fois les prévisions du jour complètes ; seuls les fichiers nouveaux ou modifiés sur data.gouv.fr sont téléchargés.
    PARIS = ZoneInfo("Europe/Paris")
    API = os.environ.get("PREVAIR_API") or "https://www.data.gouv.fr/api/1/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france/"
    now = dt.datetime.fromisoformat(os.environ["QA_MAINTENANT"]) if os.environ.get("QA_MAINTENANT") else dt.datetime.now(PARIS)
    auj = now.date(); AUJ = auj.isoformat(); T0 = time.time(); FORCE = os.environ.get("FORCE") == "true"
    D = "out/prevair/grilles"; os.makedirs(D, exist_ok=True); FI = D + "/index.json"
    try: idx = json.load(open(FI, encoding="utf-8"))
    except Exception: idx = {}
    # Archive pour le rejeu d'une journée passée (depuis le 22/12/2026) : la grille valable chaque jour, émise le jour même (J0), à défaut la veille
    # (J+1), est gardée GARDE_ARC jours dans prevair/grilles/archive/AAAA-MM-JJ.bin.gz (date de validité), au même format ; index : archive/index.json.
    # Copiée quand la journée est passée, avant le nettoyage ci-dessous ; les J0 passés encore publiés sur data.gouv.fr sont rattrapés plus bas.
    ARC = D + "/archive"; os.makedirs(ARC, exist_ok=True); FA = ARC + "/index.json"; GARDE_ARC = 60
    try: arc = json.load(open(FA, encoding="utf-8")).get("jours") or {}
    except Exception: arc = {}
    def meilleure(g):                                                         # nouvelle grille meilleure que celle déjà archivée pour ce jour ?
        a = arc.get(g["cible"])
        if not a or not os.path.exists(f"{ARC}/{g['cible']}.bin.gz"): return True
        return (g["ech"], -len(g.get("pols", {}))) < (a.get("ech", 9), -len(a.get("pols", {})))
    def arc_ecrire():
        lim = jour(AUJ, -GARDE_ARC)
        for f in glob.glob(ARC + "/*.bin.gz"):
            j = os.path.basename(f)[:10]
            if j < lim or j not in arc: os.remove(f); arc.pop(j, None)
        for j in [j for j in arc if j < lim]: arc.pop(j, None)
        json.dump({"garde": GARDE_ARC, "jours": dict(sorted(arc.items()))}, open(FA, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for k, g in sorted((idx.get("grilles") or {}).items(), key=lambda kg: (kg[1].get("cible", ""), kg[1].get("ech", 9))):   # J0 d'abord
        f = D + "/" + g.get("fichier", "?")
        if g.get("cible", "") < AUJ and g.get("pols") and os.path.exists(f) and meilleure(g):
            shutil.copyfile(f, f"{ARC}/{g['cible']}.bin.gz")
            arc[g["cible"]] = {"emis": g["emis"], "ech": g["ech"], "octets": os.path.getsize(f), "pols": g["pols"]}
            print("archive Prev'air :", g["cible"], f"(émise le {g['emis']}, J{g['ech']})")
    arc_ecrire()
    gr = {k: g for k, g in (idx.get("grilles") or {}).items() if g.get("cible", "") >= AUJ and os.path.exists(D + "/" + g.get("fichier", "?"))}
    for f in glob.glob(D + "/*.bin.gz"):                                        # prévisions passées : retirées
        if os.path.basename(f) not in {g["fichier"] for g in gr.values()}: os.remove(f)
    complet = all(any(g["cible"] == jour(AUJ, n) and g["emis"] == AUJ and len(g.get("pols", {})) == 4 for g in gr.values()) for n in range(3))
    verif = idx.get("verif", "")
    if not FORCE and complet and verif and (now - dt.datetime.fromisoformat(verif)).total_seconds() < 1200:
        print("Grilles Prev'air du jour complètes, vérifiées il y a moins de 20 minutes"); raise SystemExit(0)
    jeu = json.loads(lire(API))
    motif = re.compile(r"prevision\.(\d{8})\.(moy|max)j(\d)\.(o3|no2|pm10|pm25)\.", re.I); voulu = {}; ratt = {}
    for r in jeu.get("resources", []):
        m = motif.search(r.get("title") or "") or motif.search(r.get("url") or "")
        if not m: continue
        emis = f"{m[1][:4]}-{m[1][4:6]}-{m[1][6:]}"; ech = int(m[3]); cible = jour(emis, ech); pol = m[4].upper(); stat = m[2].lower()
        pref = (stat == ("max" if pol in ("O3", "NO2") else "moy"))
        if ech == 0 and jour(AUJ, -GARDE_ARC) <= emis < AUJ and (arc.get(emis) or {}).get("ech") != 0:   # J0 passé, pas encore archivé : rattrapage
            c = ratt.setdefault(emis, {"emis": emis, "ech": 0, "cible": emis, "pols": {}}); anc = c["pols"].get(pol)
            if anc is None or (pref and not anc["pref"]):
                c["pols"][pol] = {"pref": pref, "stat": stat, "url": r["url"], "sig": r["url"], "nom": f"prevair.prevision.{m[1]}.{stat}j0.{pol.lower()}.nc"}
        if emis not in (jour(AUJ, -1), AUJ) or not (AUJ <= cible <= jour(AUJ, 2)): continue
        k = f"{emis}_j{ech}"; c = voulu.setdefault(k, {"emis": emis, "ech": ech, "cible": cible, "pols": {}})
        anc = c["pols"].get(pol)
        if anc is None or (pref and not anc["pref"]):
            c["pols"][pol] = {"pref": pref, "stat": stat, "url": r["url"], "sig": r["url"] + "|" + str(r.get("checksum") or r.get("last_modified") or ""),
                              "nom": f"prevair.prevision.{m[1]}.{stat}j{ech}.{pol.lower()}.nc"}
    def construire(c):                                                        # fichier réduit (en-tête QAPV et blocs) d'une émission et échéance
        champs, blocs = [], []
        for pol in POLS:
            v = c["pols"].get(pol)
            if not v: continue
            try:
                with h5py.File(io.BytesIO(lire(v["url"], 120)), "r") as h:
                    var = [x for x in h.keys() if x not in ("lat", "lon", "time") and getattr(h[x], "ndim", 0) == 3][0]
                    la, lo, V = h["lat"][:].astype(float), h["lon"][:].astype(float), h[var][0].astype(float)
            except Exception as e: print("lecture impossible :", v["url"], str(e)[:100]); continue
            if V.shape == (lo.size, la.size): V = V.T
            if V.shape != (la.size, lo.size) or la.size < 50 or lo.size < 50: print("grille inattendue :", v["nom"], V.shape); continue
            champs.append({"pol": pol, "stat": v["stat"], "nom": v["nom"], "nx": int(lo.size), "ny": int(la.size), "lon0": float(lo[0]), "dlon": float(lo[1] - lo[0]),
                           "lat0": float(la[0]), "dlat": float(la[1] - la[0])})
            blocs.append(coder(V))
        if not champs: return None, []
        tete = json.dumps({"v": 1, "q": 0.1, "emis": c["emis"], "ech": c["ech"], "cible": c["cible"], "champs": champs}, separators=(",", ":")).encode()
        brut = b"QAPV" + struct.pack("<I", len(tete)) + tete + b"".join(blocs)
        return brut, champs
    fait = 0
    for k in sorted(voulu, key=lambda k: (voulu[k]["emis"] != AUJ, voulu[k]["ech"])):   # émission du jour d'abord, J0 d'abord
        c = voulu[k]; sig = {p: v["sig"] for p, v in c["pols"].items()}
        if not FORCE and k in gr and gr[k].get("sources") == sig: continue
        if time.time() - T0 > 150: print("Budget de temps atteint : suite au prochain passage"); break
        brut, champs = construire(c)
        if not champs: continue
        nom = k + ".bin.gz"
        with open(D + "/" + nom, "wb") as fo: fo.write(gzip.compress(brut, 9, mtime=0))
        lus = [x["pol"] for x in champs]
        gr[k] = {"emis": c["emis"], "ech": c["ech"], "cible": c["cible"], "fichier": nom, "octets": os.path.getsize(D + "/" + nom),
                 "pols": {x["pol"]: x["stat"] for x in champs}, "sources": {p: s for p, s in sig.items() if p in lus}}
        fait += 1; print("grille", nom, ":", ", ".join(lus), f"({gr[k]['octets'] // 1024} Ko)")
    # Rattrapage de l'archive : J0 des jours passés encore publiés sur data.gouv.fr, deux par passage, les plus récents d'abord, dans le budget de temps
    nr = 0
    for e in sorted(ratt, reverse=True):
        if nr >= 2 or time.time() - T0 > 120: break
        if len(ratt[e]["pols"]) < 4: continue                                 # quatre polluants publiés, sinon rien à rattraper
        brut, champs = construire(ratt[e])
        if len(champs) < 4: continue
        with open(f"{ARC}/{e}.bin.gz", "wb") as fo: fo.write(gzip.compress(brut, 9, mtime=0))
        arc[e] = {"emis": e, "ech": 0, "octets": os.path.getsize(f"{ARC}/{e}.bin.gz"), "pols": {x["pol"]: x["stat"] for x in champs}}
        nr += 1; print("archive Prev'air rattrapée :", e)
    arc_ecrire()
    for f in glob.glob(D + "/*.bin.gz"):
        if os.path.basename(f) not in {g["fichier"] for g in gr.values()}: os.remove(f)
    json.dump({"maj": idx.get("maj", "") if not fait else now.isoformat(timespec="seconds"), "verif": now.isoformat(timespec="seconds"), "grilles": gr},
              open(FI, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("Grilles Prev'air :", fait, "écrite(s) ;", len(gr), "disponible(s) :", ", ".join(sorted(gr)), "; archive :", len(arc), "jour(s)")


if __name__ == "__main__":
    main()
