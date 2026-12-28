"""Quel Air : vent, pluie, température et humidité AROME (Météo-France), aujourd'hui et demain, métropole et DROM.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml), après la première publication des mesures. Demande numpy et eccodes.
Dossier de travail : celui qui contient out/. Écrit dans out/arome : AAAA-MM-JJ.bin, ta-, om- et om-ta-, meteo.json, etat.json, previsions/.
Variables d'environnement : AROME_BASE (stockage de Météo-France), REPO (dépôt GitHub), FORCE (true : tout réextraire).
"""
import json, os, time, datetime as dt, urllib.request, urllib.error, re, glob, warnings, gzip
from zoneinfo import ZoneInfo
import numpy as np, eccodes

PARIS = ZoneInfo("Europe/Paris"); UTC = dt.timezone.utc
def requete(url, debut=None, fin=None, tete=False, delai=120):
    req = urllib.request.Request(url, method="HEAD" if tete else "GET", headers={"User-Agent": "IATMO"})
    if debut is not None: req.add_header("Range", "bytes=%d-%d" % (debut, fin))
    with urllib.request.urlopen(req, timeout=delai) as r: return b"" if tete else r.read()
BOITES = {  # nom : (domaine AROME, fuseau, latitude du bord nord, longitude du bord ouest, pas, ni, nj)
    "METRO": ("METRO", "Europe/Paris", 51.5, -5.5, 0.1, 155, 105),
    "GUADELOUPE": ("ANTIL", "America/Guadeloupe", 16.6, -61.9, 0.05, 20, 16),
    "MARTINIQUE": ("ANTIL", "America/Martinique", 15.0, -61.3, 0.05, 12, 14),
    "GUYANE": ("GUYANE", "America/Cayenne", 6.0, -54.8, 0.1, 34, 40),
    "REUNION": ("INDIEN", "Indian/Reunion", -20.8, 55.1, 0.05, 16, 14),
    "MAYOTTE": ("INDIEN", "Indian/Mayotte", -12.6, 44.9, 0.05, 10, 10)}
OM = ["GUADELOUPE", "MARTINIQUE", "GUYANE", "REUNION", "MAYOTTE"]
def groupe(b): return "METRO" if b == "METRO" else "OM"
def fichier(g, j): return f"{j}.bin" if g == "METRO" else f"om-{j}.bin"
def fichier_ta(g, j): return f"ta-{j}.bin" if g == "METRO" else f"om-ta-{j}.bin"
def date_run(run): return dt.datetime.strptime(run, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
def messages(u):
    """Liste (décalage, longueur) des messages GRIB2 d'un fichier, par lecture des 16 premiers octets de chacun."""
    out, o = [], 0
    while True:
        try: tete = requete(u, o, o + 15)
        except urllib.error.HTTPError as e:
            if e.code == 416: break
            raise
        if len(tete) < 16 or tete[:4] != b"GRIB": break
        L = int.from_bytes(tete[8:16], "big"); out.append((o, L)); o += L
        if len(out) > 60: break
    return out
def bloc(c, b):
    """Moyenne du champ sur les carrés de la boîte b (NaN hors de la grille du modèle)."""
    v, la1, lo1, dx, dy, _ = c; _, _, lat0, lon0, pas, ni, nj = BOITES[b]
    k = int(round(pas / dx)); j0 = int(round((la1 - lat0) / dy)); i0 = int(round((lon0 - lo1) / dx))
    if j0 >= 0 and i0 >= 0 and j0 + nj * k <= v.shape[0] and i0 + ni * k <= v.shape[1]: sub = v[j0:j0 + nj * k, i0:i0 + ni * k]
    else:
        sub = np.full((nj * k, ni * k), np.nan, dtype=np.float32)
        js, je, is_, ie = max(0, j0), min(v.shape[0], j0 + nj * k), max(0, i0), min(v.shape[1], i0 + ni * k)
        if je > js and ie > is_: sub[js - j0:je - j0, is_ - i0:ie - i0] = v[js:je, is_:ie]
    return np.nanmean(sub.reshape(nj, k, ni, k), axis=(1, 3))


def main():
    # Vent à 10 m (10u, 10v, paquet SP1), température et humidité relative à 2 m (2t, 2r, paquet SP1 ; fichiers ta-*.bin, facultatifs)
    # et pluie (tirf, tsnowp, paquet SP2) des calculs AROME de Météo-France, heure par heure,
    # pour le jour même et le lendemain : AROME 0,01° sur la métropole (moyenne sur des carrés de 0,1°) et AROME Outre-Mer 0,025°
    # sur les DROM (carrés de 0,05°, 0,1° en Guyane). Seuls les messages utiles sont téléchargés (requêtes partielles).
    # Métropole : heures de Paris ; DROM : heures locales. Jour même en métropole : renouvelé à chaque nouveau calcul ;
    # lendemain et DROM : renouvelés quand un calcul plus récent d'au moins 6 h est disponible. Budget de 7 minutes par passage.
    warnings.simplefilter("ignore")
    os.chdir("out/arome"); BASE = os.environ["AROME_BASE"]; force = os.environ.get("FORCE") == "true"
    # Restauration (après l'incident du 23/11/2026) : jours passés absents de l'archive repris de restauration/arome/ sur la branche
    # principale (séries Open-Meteo AROME HD aux stations trafic, même format) ; sans effet si le dossier est absent ou les jours présents.
    try:
        RB = "https://raw.githubusercontent.com/" + os.environ.get("REPO", "") + "/main/restauration/arome/"
        lr = json.loads(urllib.request.urlopen(urllib.request.Request(RB + "liste.json", headers={"User-Agent": "IATMO"}), timeout=30).read())
        lim_r = (dt.datetime.now(PARIS) - dt.timedelta(days=30)).strftime("%Y-%m-%d")
        for jr in lr.get("jours", []):
            if jr < lim_r: continue
            for pre, tl in (("", lr["taille"]), ("ta-", lr["taille_ta"])):
                f = pre + jr + ".bin"
                if os.path.exists(f): continue
                b = gzip.decompress(urllib.request.urlopen(urllib.request.Request(RB + f + ".gz", headers={"User-Agent": "IATMO"}), timeout=60).read())
                if len(b) == tl: open(f, "wb").write(b); print("AROME restauré :", f)
    except urllib.error.HTTPError as e:
        if e.code != 404: print("restauration AROME :", e.code)
    except Exception as e: print("restauration AROME :", str(e)[:100])
    def url_om(dom): return lambda run, p, pas: f"{BASE}/pnt/{run}/arome-om/{dom}/0025/{p}/arome-om-{dom}__0025__{p}__{pas:03d}H__{run}.grib2"
    DOMS = {"METRO": lambda run, p, pas: f"{BASE}/pnt/{run}/arome/001/{p}/arome__001__{p}__{pas:02d}H__{run}.grib2",
            "ANTIL": url_om("ANTIL"), "GUYANE": url_om("GUYANE"), "INDIEN": url_om("INDIEN")}
    T = {b: BOITES[b][5] * BOITES[b][6] for b in BOITES}; N = T["METRO"]
    OFF, TOM = {}, 0
    for b in OM: OFF[b] = TOM; TOM += 24 * 3 * T[b]
    OFF_TA, TOM_TA = {}, 0                                                      # température (int8, demi-degrés) et humidité (uint8, %)
    for b in OM: OFF_TA[b] = TOM_TA; TOM_TA += 24 * 2 * T[b]
    maintenant = dt.datetime.now(PARIS); J0 = maintenant.strftime("%Y-%m-%d"); J1 = (maintenant.date() + dt.timedelta(days=1)).isoformat()
    etat = {}
    if os.path.exists("etat.json"):
        try: etat = json.load(open("etat.json", encoding="utf-8"))
        except Exception: etat = {}
    anc = {}
    if os.path.exists("meteo.json"):
        try: anc = json.load(open("meteo.json", encoding="utf-8"))
        except Exception: anc = {}
    index = {}                                                                  # "jour|boîte" -> calcul utilisé pour chacune des 24 heures
    if anc.get("jour"): index[anc["jour"] + "|METRO"] = anc.get("heures")
    if (anc.get("lendemain") or {}).get("jour"): index[anc["lendemain"]["jour"] + "|METRO"] = anc["lendemain"].get("heures")
    for j, d in ((anc.get("om") or {}).get("jours") or {}).items():
        for b, hs in d.items(): index[j + "|" + b] = hs
    def vide_ta(g):
        buf = np.zeros(24 * 2 * N if g == "METRO" else TOM_TA, dtype=np.uint8)
        for b in (["METRO"] if g == "METRO" else OM):
            t, o = T[b], (0 if g == "METRO" else OFF_TA[b])
            for h in range(24): base = o + h * 2 * t; buf[base:base + t] = 128; buf[base + t:base + 2 * t] = 255
        return buf
    def vide(g):
        buf = np.zeros(24 * 3 * N if g == "METRO" else TOM, dtype=np.uint8)
        for b in (["METRO"] if g == "METRO" else OM):
            t, o = T[b], (0 if g == "METRO" else OFF[b])
            for h in range(24): base = o + h * 3 * t; buf[base:base + 2 * t] = 128; buf[base + 2 * t:base + 3 * t] = 255   # int8 -128 et 255 = absent
        return buf
    bufs = {}
    for g in ("METRO", "OM"):
        for j in (J0, J1):
            f, attendu, buf = fichier(g, j), (24 * 3 * N if g == "METRO" else TOM), None
            if os.path.exists(f):
                x = np.frombuffer(open(f, "rb").read(), dtype=np.uint8).copy()
                if x.size == attendu: buf = x
            if buf is None:
                buf = vide(g)
                for b in (["METRO"] if g == "METRO" else OM): index[j + "|" + b] = None
            bufs[(g, j)] = buf
    bufs_ta, ta_neufs = {}, set()                                               # température / humidité : fichier absent -> jour réextrait
    for g in ("METRO", "OM"):
        for j in (J0, J1):
            f, attendu, buf = fichier_ta(g, j), (24 * 2 * N if g == "METRO" else TOM_TA), None
            if os.path.exists(f):
                x = np.frombuffer(open(f, "rb").read(), dtype=np.uint8).copy()
                if x.size == attendu: buf = x
            if buf is None: buf = vide_ta(g); ta_neufs.add((g, j))
            bufs_ta[(g, j)] = buf
    index = {k: (v if isinstance(v, list) and len(v) == 24 else [None] * 24) for k, v in index.items() if k[:10] in (J0, J1)}
    ta_index = {k: v for k, v in ((anc.get("ta") or {}).get("index") or {}).items() if k[:10] in (J0, J1) and isinstance(v, list) and len(v) == 24}
    for b in BOITES:
        for j in (J0, J1):
            if (groupe(b), j) in ta_neufs: ta_index[j + "|" + b] = [None] * 24
            ta_index.setdefault(j + "|" + b, [None] * 24)
    for b in BOITES:
        for j in (J0, J1): index.setdefault(j + "|" + b, [None] * 24)
    # calculs présents sur le stockage
    try:
        corps = requete(BASE + "/?list-type=2&prefix=pnt/&delimiter=/").decode("utf-8", "replace")
        runs = sorted(set(re.findall(r"<Prefix>pnt/(\d{4}-\d\d-\d\dT\d\d:00:00Z)/</Prefix>", corps)))
    except Exception:
        t = dt.datetime.now(UTC).replace(minute=0, second=0, microsecond=0); t = t.replace(hour=t.hour - t.hour % 3)
        runs = [(t - dt.timedelta(hours=3 * k)).strftime("%Y-%m-%dT%H:%M:%SZ") for k in range(8)][::-1]
    runs = runs[-8:]; recents = runs[::-1]
    RANGS = etat.get("rangs") or {}                                             # rang des messages, appris au premier passage
    RANGS.setdefault("METRO", {"SP1": {"10u": 2, "10v": 3}, "SP2": {"tirf": 7, "tsnowp": 8}})
    for d_ in RANGS.values(): d_.setdefault("SP1", {}).setdefault("2t", 0); d_["SP1"].setdefault("2r", 1)   # premiers essais, appris ensuite
    NOMS, CACHE = {}, {}
    def champs(u, voulus, dom, paquet):
        """Champs complets {nom: (valeurs nord→sud, lat nord, lon ouest, dx, dy, stepRange)}, gardés en mémoire pendant le passage."""
        res = {sn: CACHE[(u, sn)] for sn in voulus if (u, sn) in CACHE}
        manquants = [sn for sn in voulus if sn not in res]
        if not manquants: return res
        liste = messages(u); rg = RANGS.setdefault(dom, {}).setdefault(paquet, {}); vus = []
        ordre = [rg[sn] for sn in manquants if rg.get(sn, 99) < len(liste)]
        ordre += [k for k in range(len(liste)) if k not in ordre]               # si un rang a changé, on parcourt les autres messages
        for k in ordre:
            if all(sn in res for sn in voulus): break
            o, L = liste[k]
            gid = eccodes.codes_new_from_message(requete(u, o, o + L - 1, delai=300))
            try:
                sn = eccodes.codes_get(gid, "shortName"); vus.append(sn)
                if sn not in manquants or sn in res: continue
                g = lambda c: eccodes.codes_get(gid, c)
                la1, lo1, ni, nj = g("latitudeOfFirstGridPointInDegrees"), g("longitudeOfFirstGridPointInDegrees"), g("Ni"), g("Nj")
                dx, dy = g("iDirectionIncrementInDegrees"), g("jDirectionIncrementInDegrees")
                v = eccodes.codes_get_values(gid).reshape(nj, ni).astype(np.float32)
                if g("bitmapPresent"): v[v == g("missingValue")] = np.nan
                if g("jScansPositively") == 1: v = v[::-1]; la1 = la1 + (nj - 1) * dy
                if lo1 > 180: lo1 -= 360
                res[sn] = CACHE[(u, sn)] = (v, la1, lo1, dx, dy, str(g("stepRange"))); rg[sn] = k
            finally: eccodes.codes_release(gid)
        while sum(c[0].nbytes for c in CACHE.values()) > 3e8: del CACHE[next(iter(CACHE))]
        if any(sn not in res for sn in voulus): NOMS[dom + " " + paquet] = sorted(set(vus))
        return res
    def extraire(b, run, pas):
        dom = BOITES[b][0]; U = DOMS[dom]
        a = champs(U(run, "SP1", pas), {"10u", "10v"}, dom, "SP1")
        if "10u" not in a or "10v" not in a: raise ValueError("vent absent de SP1")
        voulus = {"tirf", "tsnowp"} if dom == "METRO" else {"tirf"}
        c = champs(U(run, "SP2", pas), voulus, dom, "SP2"); pluie = None
        for sn in sorted(voulus):
            if sn not in c: continue
            val = bloc(c[sn], b); sr = c[sn][5]; d0, d1 = (int(x) for x in sr.split("-")) if "-" in sr else (pas - 1, pas)
            if d1 - d0 > 1:                                                     # cumul depuis le début du calcul : différence avec l'échéance précédente
                prec = champs(U(run, "SP2", pas - 1), {sn}, dom, "SP2").get(sn) if pas > 1 else None
                val = val - bloc(prec, b) if prec else val / max(1, d1 - d0)
            val = np.maximum(val, 0); pluie = val if pluie is None else pluie + val
        t2, rh = extraire_ta(b, run, pas)                                       # facultatifs : leur absence n'empêche pas le vent et la pluie
        return bloc(a["10u"], b), bloc(a["10v"], b), pluie, t2, rh
    def extraire_ta(b, run, pas):
        dom = BOITES[b][0]; t2 = rh = None
        try:
            c2 = champs(DOMS[dom](run, "SP1", pas), {"2t", "2r"}, dom, "SP1")
            if "2t" in c2: t2 = bloc(c2["2t"], b); t2 = t2 - 273.15 if np.nanmean(t2) > 150 else t2   # kelvins -> °C
            if "2r" in c2: rh = bloc(c2["2r"], b)
        except Exception as e: print("température / humidité indisponibles :", b, run, pas, str(e)[:100])
        return t2, rh
    def ecrire_ta(b, j, h, t2, rh):
        t = T[b]; buf = bufs_ta[(groupe(b), j)]; base = (0 if b == "METRO" else OFF_TA[b]) + h * 2 * t
        if t2 is not None: buf[base:base + t] = np.where(np.isnan(t2), -128, np.clip(np.round(t2 * 2), -127, 127)).astype(np.int8).ravel().view(np.uint8)
        if rh is not None: buf[base + t:base + 2 * t] = np.where(np.isnan(rh), 255, np.clip(np.round(rh), 0, 100)).astype(np.uint8).ravel()
    def ecrire(b, j, h, u, v, p):
        t = T[b]; buf = bufs[(groupe(b), j)]; base = (0 if b == "METRO" else OFF[b]) + h * 3 * t
        i8 = lambda x: np.where(np.isnan(x), -128, np.clip(np.round(x * 4), -127, 127)).astype(np.int8).ravel().view(np.uint8)
        buf[base:base + t] = i8(u); buf[base + t:base + 2 * t] = i8(v)
        if p is None: p = np.full(t, np.nan)
        buf[base + 2 * t:base + 3 * t] = np.where(np.isnan(p), 255, np.clip(np.round(p * 10), 0, 254)).astype(np.uint8).ravel()
    # ordre de priorité : métropole aujourd'hui, DROM aujourd'hui, métropole demain, DROM demain (DROM heure par heure, boîtes ensemble)
    taches = [("METRO", J0, h) for h in range(24)] + [(b, J0, h) for h in range(24) for b in OM] + \
             [("METRO", J1, h) for h in range(24)] + [(b, J1, h) for h in range(24) for b in OM]
    faits, essais, absents = [], [], set(); debut = time.monotonic()
    for b, j, h in taches:
        if time.monotonic() - debut > 420: essais.append([b, j, h, None, None, "budget atteint"]); break
        tz = ZoneInfo(BOITES[b][1]); y, m, d = map(int, j.split("-"))
        tl = dt.datetime(y, m, d, h, tzinfo=tz); t = tl.astimezone(UTC); passe = dt.datetime.now(tz) - dt.timedelta(hours=2) > tl
        cle = j + "|" + b; actuel = index[cle][h]; ecart = 0 if (b == "METRO" and j == J0) else 6; extrait = False
        for run in recents:
            r = date_run(run); pas = int((t - r).total_seconds() // 3600)
            if pas < 1 or pas > 48: continue
            if actuel == run: break
            if actuel is not None and not force and (passe or (r - date_run(actuel)).total_seconds() < max(ecart, 0.5) * 3600): break
            dom = BOITES[b][0]
            if (dom, run, pas) in absents: continue
            try: requete(DOMS[dom](run, "SP1", pas), tete=True); requete(DOMS[dom](run, "SP2", pas), tete=True)
            except Exception: absents.add((dom, run, pas)); essais.append([b, j, h, run, pas, "absent"]); continue
            try:
                u, v, p, t2, rh = extraire(b, run, pas); ecrire(b, j, h, u, v, p); ecrire_ta(b, j, h, t2, rh)
                index[cle][h] = run; faits.append([b, j, h, run, pas]); extrait = True
                if t2 is not None: ta_index[cle][h] = run
                break
            except Exception as e:
                essais.append([b, j, h, run, pas, str(e)[:160]])
        run = index[cle][h]
        if not extrait and run and ta_index[cle][h] != run:                    # vent à jour, température / humidité manquantes : elles seules
            pas = int((t - date_run(run)).total_seconds() // 3600)
            if 1 <= pas <= 48:
                t2, rh = extraire_ta(b, run, pas)
                if t2 is not None: ecrire_ta(b, j, h, t2, rh); ta_index[cle][h] = run; faits.append([b, j, h, run, pas, "température"])
    for (g, j), buf in bufs.items(): open(fichier(g, j), "wb").write(buf.tobytes())
    for (g, j), buf in bufs_ta.items(): open(fichier_ta(g, j), "wb").write(buf.tobytes())
    def point(b, j, lat, lon, h):
        _, _, lat0, lon0, pas, ni, nj = BOITES[b]; jj = int((lat0 - lat) / pas); ii = int((lon - lon0) / pas)
        if index[j + "|" + b][h] is None or not (0 <= jj < nj and 0 <= ii < ni): return None
        t = T[b]; buf = bufs[(groupe(b), j)]; base = (0 if b == "METRO" else OFF[b]) + h * 3 * t; k = jj * ni + ii
        u = buf[base + k:base + k + 1].view(np.int8)[0] / 4; v = buf[base + t + k:base + t + k + 1].view(np.int8)[0] / 4; p = int(buf[base + 2 * t + k])
        bt = bufs_ta[(groupe(b), j)]; bta = (0 if b == "METRO" else OFF_TA[b]) + h * 2 * t; tt = int(bt[bta + k:bta + k + 1].view(np.int8)[0]); hr = int(bt[bta + t + k])
        return {"vitesse": round(float(np.hypot(u, v)), 2), "direction": round(float((np.degrees(np.arctan2(-u, -v)) + 360) % 360)), "pluie": None if p == 255 else p / 10,
                "temperature": None if tt == -128 else tt / 2, "humidite": None if hr == 255 else hr}
    def boite_json(b):
        _, tz, lat0, lon0, pas, ni, nj = BOITES[b]
        return {"fuseau": tz, "lat0": lat0, "lon0": lon0, "pas": pas, "ni": ni, "nj": nj, "decalage": OFF.get(b, 0), "echelle_vent": 0.25, "echelle_pluie": 0.1}
    meteo = {"jour": J0, "maj": maintenant.isoformat(timespec="seconds"), "calculs": runs,
             "grille": dict(boite_json("METRO"), format="24 heures × (u int8, v int8, pluie uint8), rangées du nord au sud ; -128 et 255 = absent"),
             "heures": index[J0 + "|METRO"], "lendemain": {"jour": J1, "heures": index[J1 + "|METRO"]},
             "om": {"fichier": "om-AAAA-MM-JJ.bin", "format": "boîtes à la suite (décalage en octets), chacune 24 heures locales × (u, v, pluie)",
                    "boites": {b: boite_json(b) for b in OM}, "jours": {j: {b: index[j + "|" + b] for b in OM} for j in (J0, J1)}},
             "ta": {"fichier": "ta-AAAA-MM-JJ.bin", "om_fichier": "om-ta-AAAA-MM-JJ.bin", "echelle_temperature": 0.5,
                    "format": "24 heures × (température int8 en demi-degrés Celsius, humidité relative uint8 en %), mêmes grilles ; -128 et 255 = absent",
                    "decalages_om": {b: OFF_TA[b] for b in OM},
                    "heures": ta_index.get(J0 + "|METRO"), "lendemain": ta_index.get(J1 + "|METRO"),
                    "om_jours": {j: {b: ta_index[j + "|" + b] for b in OM} for j in (J0, J1)}, "index": ta_index}}
    json.dump(meteo, open("meteo.json", "w", encoding="utf-8"), ensure_ascii=False)
    hp = min(23, maintenant.hour); rempli = lambda k: sum(1 for x in index[k] if x)
    etat = {"maj": meteo["maj"], "calculs": runs, "heures_remplies": rempli(J0 + "|METRO"),
            "heures_remplies_par_boite": {k: rempli(k) for k in sorted(index)}, "extraits_ce_passage": faits, "echecs": essais[-20:],
            "rangs": RANGS, "noms_vus_si_champ_absent": NOMS,
            "Paris_heure_courante": point("METRO", J0, 48.857, 2.352, hp), "Lyon_heure_courante": point("METRO", J0, 45.760, 4.835, hp),
            "Fort-de-France_12h_locale": point("MARTINIQUE", J0, 14.61, -61.07, 12), "Saint-Denis_12h_locale": point("REUNION", J0, -20.88, 55.45, 12),
            "Cayenne_12h_locale": point("GUYANE", J0, 4.94, -52.33, 12)}
    json.dump(etat, open("etat.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    lim, lim_om = (maintenant - dt.timedelta(days=30)).strftime("%Y-%m-%d"), (maintenant - dt.timedelta(days=3)).strftime("%Y-%m-%d")
    for f in glob.glob("*.bin"):                                                # archive : 30 jours en métropole, 3 jours outre-mer
        mm = re.match(r"(om-)?(?:ta-)?(\d{4}-\d\d-\d\d)\.bin$", f)
        if mm and mm.group(2) < (lim_om if mm.group(1) else lim): os.remove(f)
    # Prévisions telles qu'émises, pour évaluer honnêtement la prévision horaire de la qualité de l'air : à 8 h, 12 h et 16 h (Paris),
    # au premier passage de l'heure, valeurs AROME aux stations (stations_ref.json de la branche principale) pour les heures locales
    # de h − 2 à 23 h du jour (h) et de 0 à 23 h du lendemain (h1, depuis le 26/11/2026) ; dossier previsions/, 60 jours gardés.
    # Par station : [vitesse m/s, direction °, pluie mm/h, T °C, HR %] par heure.
    try:
        if maintenant.hour in (8, 12, 16):
            os.makedirs("previsions", exist_ok=True); fp = f"previsions/{J0}-{maintenant.hour:02d}.json.gz"
            if not os.path.exists(fp):
                ref = json.loads(requete("https://raw.githubusercontent.com/" + os.environ.get("REPO", "") + "/main/stations_ref.json", delai=30))
                val, calc = {}, {}
                for code, r in ref.items():
                    lon, lat = (r["lon"], r["lat"]) if isinstance(r, dict) else (r[0], r[1])
                    for b in BOITES:
                        _, tz, lat0, lon0, pb, ni, nj = BOITES[b]
                        if not (0 <= int((lat0 - lat) / pb) < nj and 0 <= int((lon - lon0) / pb) < ni): continue
                        hl = dt.datetime.now(ZoneInfo(tz)).hour; lignes, lendemain = [], []
                        for h in range(max(0, hl - 2), 24):
                            q = point(b, J0, lat, lon, h)
                            lignes.append(None if q is None else [q["vitesse"], q["direction"], q["pluie"], q["temperature"], q["humidite"]])
                        for h in range(24):                                                # lendemain (depuis le 26/11/2026), pour évaluer la prévision de J+1
                            q = point(b, J1, lat, lon, h)
                            lendemain.append(None if q is None else [q["vitesse"], q["direction"], q["pluie"], q["temperature"], q["humidite"]])
                        val[code] = {"boite": b, "de": max(0, hl - 2), "h": lignes, "h1": lendemain}; calc[b] = index[J0 + "|" + b]; calc[b + "|J1"] = index[J1 + "|" + b]; break
                with gzip.open(fp, "wt", encoding="utf-8") as g:
                    json.dump({"jour": J0, "lendemain": J1, "heure": maintenant.hour, "emis": maintenant.isoformat(timespec="seconds"), "calculs": calc,
                               "colonnes": ["vitesse", "direction", "pluie", "temperature", "humidite"], "stations": val}, g, ensure_ascii=False, separators=(",", ":"))
                print("prévisions archivées :", fp, len(val), "stations")
        lp = (maintenant - dt.timedelta(days=60)).strftime("%Y-%m-%d")
        for f in glob.glob("previsions/*.json.gz"):
            if os.path.basename(f)[:10] < lp: os.remove(f)
    except Exception as e: print("archive des prévisions impossible :", str(e)[:120])
    print(json.dumps({k: etat[k] for k in ("heures_remplies", "Paris_heure_courante", "Fort-de-France_12h_locale", "Saint-Denis_12h_locale")}, ensure_ascii=False), "|", len(faits), "heures extraites")
    if not any(index[J0 + "|METRO"]): raise SystemExit("Aucune heure AROME extraite pour la métropole (voir arome/etat.json)")


if __name__ == "__main__":
    main()
