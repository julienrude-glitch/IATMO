"""Quel Air – AROME 0,025° : hauteur de couche limite et rayonnement solaire, heure par heure, aujourd'hui et demain (métropole).

Lancé par la tâche de copie (étape « AROME 0,025° », depuis le 09/12/2026) dans le dossier out/ de la branche donnees ; écrit :
- arome/cl-AAAA-MM-JJ.bin : 24 heures de Paris × (couche limite, rayonnement) sur la grille de 0,1° de la métropole de arome/meteo.json
  (155 × 105 carrés, rangées du nord au sud) ; couche limite en uint8 par pas de 20 m, rayonnement solaire descendant moyen de l'heure
  écoulée en uint8 par pas de 5 W/m², 255 = absent ; 7 jours gardés ;
- arome/cl.json : grille, format et calcul AROME utilisé pour chaque heure ;
- arome/cl_etat.json : diagnostic (clés GRIB2 reconnues, heures extraites, échecs) ;
- arome/cl_stations/AAAA-MM-JJ.json.gz : une fois par jour, valeurs de la veille aux stations (stations_ref.json de la branche
  principale), 400 jours gardés, pour un apprentissage ultérieur avec la météo AROME 0,025° réellement émise.
Source : paquets AROME 0,025° de Météo-France (Licence Ouverte), stockage public meteofrance-pnt : H_COULIM (paquet SP2, instantané)
et FLSOLAIRE_D (paquet SP1, cumul depuis le début du calcul, en J/m² : le flux moyen de l'heure est la différence de deux échéances).
Les fichiers regroupent 6 ou 7 échéances (00H06H, 07H12H…) : les en-têtes des messages GRIB2 sont lus un à un (1 Ko chacun) et seuls
les champs utiles sont téléchargés (requêtes partielles). Le premier passage reconnaît les deux champs (eccodes) et garde leur clé GRIB2.
Jour même : renouvelé à chaque nouveau calcul pour les heures à venir ; lendemain : quand un calcul plus récent d'au moins 6 h existe.
Usage : python3 arome025.py [budget en secondes, 150 par défaut]. Numpy et eccodes. AROME_BASE peut désigner un dossier local (essais).
"""
import json, os, sys, time, gzip, glob, re, datetime as dt, urllib.request, urllib.error
from zoneinfo import ZoneInfo
import numpy as np
import eccodes

PARIS = ZoneInfo("Europe/Paris"); UTC = dt.timezone.utc
BASE = os.environ.get("AROME_BASE", "https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net").rstrip("/")
REPO = os.environ.get("REPO", "")
BUDGET = float(sys.argv[1]) if len(sys.argv) > 1 else 150.0
LAT0, LON0, PAS, NI, NJ = 51.5, -5.5, 0.1, 155, 105            # grille de la métropole de arome/meteo.json
N = NI * NJ
GROUPES = [(0, 6), (7, 12), (13, 18), (19, 24), (25, 30), (31, 36), (37, 42), (43, 48), (49, 51)]
ECH_MAX = 51
ECHELLE = {"cl": 20.0, "ray": 5.0}
CIBLES = {"cl": "SP2", "ray": "SP1"}
PRIORITE = {"cl": [(0, 3, 18), (0, 19, 3), (0, 3, 196)], "ray": [(0, 4, 7), (0, 4, 192)]}
DEBUT = time.monotonic()

def reconnu(voulu, sn, nom):
    sn, nom = (sn or "").lower(), (nom or "").lower()
    if voulu == "cl": return sn in ("blh", "hpbl") or "boundary layer" in nom
    return sn in ("ssrd", "sdswrf", "dswrf") or (("solar" in nom or "short-wave" in nom or "short wave" in nom) and "down" in nom)

def requete(u, debut=None, fin=None, tete=False, delai=120):
    if not u.startswith("http"):                                            # essais hors ligne : fichiers locaux
        if not os.path.exists(u): raise urllib.error.HTTPError(u, 404, "absent", None, None)
        if tete: return b""
        taille = os.path.getsize(u)
        with open(u, "rb") as f:
            if debut is None: return f.read()
            if debut >= taille: raise urllib.error.HTTPError(u, 416, "hors du fichier", None, None)
            f.seek(debut); return f.read(fin - debut + 1)
    req = urllib.request.Request(u, method="HEAD" if tete else "GET", headers={"User-Agent": "IATMO"})
    if debut is not None: req.add_header("Range", "bytes=%d-%d" % (debut, fin))
    with urllib.request.urlopen(req, timeout=delai) as r: return b"" if tete else r.read()

def url(run, paquet, ech):
    a, b = next(g for g in GROUPES if g[0] <= ech <= g[1])
    return f"{BASE}/pnt/{run}/arome/0025/{paquet}/arome__0025__{paquet}__{a:02d}H{b:02d}H__{run}.grib2"

def date_run(run): return dt.datetime.strptime(run, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)

def section4(b):
    """(clé GRIB2 (discipline, catégorie, numéro, modèle de produit), échéance en heures, fin de l'intervalle de cumul ou None)."""
    disc, p = b[6], 16
    while p + 5 <= len(b):
        ls, ns = int.from_bytes(b[p:p + 4], "big"), b[p + 4]
        if ls < 5: break
        if ns == 4:
            s = b[p:p + ls]
            if len(s) < 22: break
            tpl = int.from_bytes(s[7:9], "big"); unite = s[17]; ft = int.from_bytes(s[18:22], "big")
            h = {0: ft / 60, 1: ft, 2: ft * 24}.get(unite)
            fin = None
            if tpl == 8:                                                    # cumul : échéance = début + durée de l'intervalle (comme stepRange)
                if len(s) >= 53:
                    du = {0: 1 / 60, 1: 1, 2: 24}.get(s[48])
                    if h is not None and du is not None: h = h + int.from_bytes(s[49:53], "big") * du
                    else: h = None
                if h is None and len(s) >= 41:
                    try: fin = dt.datetime(int.from_bytes(s[34:36], "big"), s[36], s[37], s[38], s[39], s[40], tzinfo=UTC)
                    except ValueError: fin = None
            return (disc, s[9], s[10], tpl), h, fin
        p += ls
    return None, None, None

LISTES = {}
def entetes(u):
    """Messages du fichier : [(décalage, longueur, clé, échéance, fin de cumul)], lus une fois par passage."""
    if u in LISTES: return LISTES[u]
    out, o = [], 0
    while len(out) < 400:
        try: b = requete(u, o, o + 1023)
        except urllib.error.HTTPError as e:
            if e.code == 416: break
            raise
        if len(b) < 16 or b[:4] != b"GRIB": break
        L = int.from_bytes(b[8:16], "big")
        if L < 16: break
        out.append((o, L) + section4(b)); o += L
    LISTES[u] = out
    return out

def echeance(m, run):
    o, L, cle, h, fin = m
    if cle is None: return None
    if h is not None: return round(h)
    return round((fin - date_run(run)).total_seconds() / 3600) if fin is not None else None

def decoder(octets):
    gid = eccodes.codes_new_from_message(octets)
    try:
        g = lambda k: eccodes.codes_get(gid, k)
        la1, lo1, ni, nj = g("latitudeOfFirstGridPointInDegrees"), g("longitudeOfFirstGridPointInDegrees"), g("Ni"), g("Nj")
        dx, dy = g("iDirectionIncrementInDegrees"), g("jDirectionIncrementInDegrees")
        v = eccodes.codes_get_values(gid).reshape(nj, ni).astype(np.float32)
        if g("bitmapPresent"): v[v == g("missingValue")] = np.nan
        if g("jScansPositively") == 1: v = v[::-1]; la1 = la1 + (nj - 1) * dy
        if lo1 > 180: lo1 -= 360
        return v, la1, lo1, dx, dy, g("shortName"), g("name")
    finally: eccodes.codes_release(gid)

def bloc(v, la1, lo1, dx, dy):
    """Moyenne du champ sur les carrés de 0,1° de la métropole (NaN hors de la grille du modèle)."""
    k = int(round(PAS / dx)); j0 = int(round((la1 - LAT0) / dy)); i0 = int(round((LON0 - lo1) / dx))
    sub = np.full((NJ * k, NI * k), np.nan, np.float32)
    js, je, is_, ie = max(0, j0), min(v.shape[0], j0 + NJ * k), max(0, i0), min(v.shape[1], i0 + NI * k)
    if je > js and ie > is_: sub[js - j0:je - j0, is_ - i0:ie - i0] = v[js:je, is_:ie]
    with np.errstate(all="ignore"):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning); return np.nanmean(sub.reshape(NJ, k, NI, k), axis=(1, 3))

def main():
    os.makedirs("arome/cl_stations", exist_ok=True); os.chdir("arome")
    maintenant = dt.datetime.now(PARIS)
    if os.environ.get("IATMO_MAINTENANT"): maintenant = dt.datetime.fromisoformat(os.environ["IATMO_MAINTENANT"]).replace(tzinfo=PARIS)
    J0 = maintenant.date().isoformat(); J1 = (maintenant.date() + dt.timedelta(days=1)).isoformat()
    try: etat = json.load(open("cl_etat.json", encoding="utf-8"))
    except Exception: etat = {}
    etat.setdefault("cles", {}); etat.setdefault("noms", {})
    for u, l in (etat.get("listes") or {}).items():                         # en-têtes déjà lus (un fichier publié ne change plus)
        LISTES[u] = [(m[0], m[1], tuple(m[2]) if m[2] else None, m[3], dt.datetime.fromisoformat(m[4]) if m[4] else None) for m in l]
    try: anc = json.load(open("cl.json", encoding="utf-8"))
    except Exception: anc = {}
    index = {}
    for d in (anc, anc.get("lendemain") or {}):
        if d.get("jour") in (J0, J1) and isinstance(d.get("heures"), list) and len(d["heures"]) == 24: index[d["jour"]] = d["heures"]
    bufs = {}
    for j in (J0, J1):
        f = f"cl-{j}.bin"; b = None
        if os.path.exists(f):
            x = np.frombuffer(open(f, "rb").read(), np.uint8).copy()
            if x.size == 24 * 2 * N: b = x
        if b is None: b = np.full(24 * 2 * N, 255, np.uint8); index[j] = [None] * 24
        bufs[j] = b; index.setdefault(j, [None] * 24)
    # calculs présents sur le stockage (les 8 derniers, du plus récent au plus ancien)
    try:
        if not BASE.startswith("http"): raise OSError("dossier local")
        corps = requete(BASE + "/?list-type=2&prefix=pnt/&delimiter=/").decode("utf-8", "replace")
        runs = sorted(set(re.findall(r"<Prefix>pnt/(\d{4}-\d\d-\d\dT\d\d:00:00Z)/</Prefix>", corps)))
    except Exception:
        if BASE.startswith("http"): t = dt.datetime.now(UTC)
        else: t = maintenant.astimezone(UTC)
        t = t.replace(minute=0, second=0, microsecond=0); t = t.replace(hour=t.hour - t.hour % 3)
        runs = [(t - dt.timedelta(hours=3 * k)).strftime("%Y-%m-%dT%H:%M:%SZ") for k in range(8)][::-1]
    recents = runs[-8:][::-1]
    presents = {}
    def present(run, paquet, ech):
        u = url(run, paquet, ech)
        if u not in presents:
            try: requete(u, tete=True); presents[u] = True
            except Exception: presents[u] = False
        return presents[u]
    def cle(voulu, u, liste):
        """Clé GRIB2 du champ voulu, reconnue une fois (eccodes) puis gardée dans cl_etat.json."""
        if etat["cles"].get(voulu): return tuple(etat["cles"][voulu])
        cles = []
        for m in liste:
            if m[2] is not None and m[2] not in cles: cles.append(m[2])
        cles.sort(key=lambda c: 0 if c[:3] in PRIORITE[voulu] else 1)
        for c in cles:
            o, L = next((m[0], m[1]) for m in liste if m[2] == c)
            *_, sn, nom = decoder(requete(u, o, o + L - 1, delai=300))
            etat["noms"][",".join(map(str, c))] = [sn, nom]
            if reconnu(voulu, sn, nom): etat["cles"][voulu] = list(c); return c
        return None
    CHAMPS = {}
    def champ(voulu, run, ech):
        """Champ voulu à l'échéance ech du calcul run, sur la grille de 0,1° (None si absent)."""
        k = (voulu, run, ech)
        if k in CHAMPS: return CHAMPS[k]
        u = url(run, CIBLES[voulu], ech); liste = entetes(u); c = cle(voulu, u, liste); res = None
        if c is not None:
            m = next((m for m in liste if m[2] == c and echeance(m, run) == ech), None)
            if m is not None: res = bloc(*decoder(requete(u, m[0], m[0] + m[1] - 1, delai=300))[:5])
        CHAMPS[k] = res
        return res
    def extraire(run, ech):
        cl = champ("cl", run, ech)
        if cl is None: raise ValueError("couche limite absente")
        r1 = champ("ray", run, ech)
        if r1 is None: raise ValueError("rayonnement absent")
        c = tuple(etat["cles"].get("ray") or ())
        if c and c[3] == 8:                                                 # cumul depuis le début du calcul (J/m²)
            r0 = np.zeros_like(r1) if ech == 1 else champ("ray", run, ech - 1)
            if r0 is None: raise ValueError("rayonnement de l'échéance précédente absent")
            ray = np.maximum(0, (r1 - r0) / 3600.0)
        else: ray = np.maximum(0, r1)
        return cl, ray
    def ecrire(j, h, cl, ray):
        b, base = bufs[j], h * 2 * N
        for i, (x, s) in enumerate(((cl, ECHELLE["cl"]), (ray, ECHELLE["ray"]))):
            b[base + i * N:base + (i + 1) * N] = np.where(np.isnan(x), 255, np.clip(np.round(x / s), 0, 254)).astype(np.uint8).ravel()
    faits, echecs = [], []
    taches = [(J0, h) for h in range(24)] + [(J1, h) for h in range(24)]
    for j, h in taches:
        if time.monotonic() - DEBUT > BUDGET: echecs.append([j, h, None, None, "budget atteint"]); break
        y, mo, d = map(int, j.split("-")); t = dt.datetime(y, mo, d, h, tzinfo=PARIS).astimezone(UTC)
        passe = maintenant - dt.timedelta(hours=2) > dt.datetime(y, mo, d, h, tzinfo=PARIS)
        actuel = index[j][h]; ecart = 0 if j == J0 else 6
        for run in recents:
            ech = int((t - date_run(run)).total_seconds() // 3600)
            if ech < 1 or ech > ECH_MAX: continue
            if actuel == run: break
            if actuel is not None and (passe or (date_run(run) - date_run(actuel)).total_seconds() < max(ecart, 0.5) * 3600): break
            if not (present(run, "SP1", ech) and present(run, "SP2", ech)): echecs.append([j, h, run, ech, "absent"]); continue
            try:
                cl, ray = extraire(run, ech); ecrire(j, h, cl, ray); index[j][h] = run; faits.append([j, h, run, ech]); break
            except Exception as e: echecs.append([j, h, run, ech, str(e)[:160]])
    for j in (J0, J1): open(f"cl-{j}.bin", "wb").write(bufs[j].tobytes())
    def point(j, lat, lon, h):
        jj, ii = int((LAT0 - lat) / PAS), int((lon - LON0) / PAS)
        if j not in bufs or index[j][h] is None or not (0 <= jj < NJ and 0 <= ii < NI): return None
        b, k = bufs[j], h * 2 * N + jj * NI + ii
        return [None if b[k] == 255 else int(b[k] * ECHELLE["cl"]), None if b[k + N] == 255 else int(b[k + N] * ECHELLE["ray"])]
    json.dump({"jour": J0, "maj": maintenant.isoformat(timespec="seconds"), "source": "AROME 0,025° (Météo-France, Licence Ouverte) : H_COULIM et FLSOLAIRE_D",
               "grille": {"lat0": LAT0, "lon0": LON0, "pas": PAS, "ni": NI, "nj": NJ, "echelle_couche_limite": ECHELLE["cl"], "echelle_rayonnement": ECHELLE["ray"],
                          "format": "24 heures de Paris × (couche limite uint8 par pas de 20 m, rayonnement solaire descendant moyen de l'heure écoulée uint8 "
                                    "par pas de 5 W/m²), rangées du nord au sud ; 255 = absent"},
               "heures": index[J0], "lendemain": {"jour": J1, "heures": index[J1]}}, open("cl.json", "w", encoding="utf-8"), ensure_ascii=False)
    # valeurs de la veille aux stations, une fois par jour
    veille = (maintenant.date() - dt.timedelta(days=1)).isoformat(); fv = f"cl_stations/{veille}.json.gz"
    if not os.path.exists(fv) and os.path.exists(f"cl-{veille}.bin") and REPO:
        try:
            ref = json.loads(requete(f"https://raw.githubusercontent.com/{REPO}/main/stations_ref.json", delai=30))
            bv = np.frombuffer(open(f"cl-{veille}.bin", "rb").read(), np.uint8)
            if bv.size == 24 * 2 * N:
                val = {}
                for code, r in ref.items():
                    lon, lat = (r["lon"], r["lat"]) if isinstance(r, dict) else (r[0], r[1])
                    jj, ii = int((LAT0 - lat) / PAS), int((lon - LON0) / PAS)
                    if not (0 <= jj < NJ and 0 <= ii < NI): continue
                    k = jj * NI + ii; s = []
                    for h in range(24):
                        a, c = bv[h * 2 * N + k], bv[h * 2 * N + N + k]
                        s.append([None if a == 255 else int(a * ECHELLE["cl"]), None if c == 255 else int(c * ECHELLE["ray"])])
                    if any(x[0] is not None for x in s): val[code] = s
                with gzip.open(fv, "wt", encoding="utf-8") as g:
                    json.dump({"jour": veille, "colonnes": ["couche_limite_m", "rayonnement_w_m2"], "stations": val}, g, separators=(",", ":"))
                print("valeurs aux stations :", fv, len(val), "stations")
        except Exception as e: print("valeurs aux stations impossibles :", str(e)[:120])
    lim, lim_st = (maintenant - dt.timedelta(days=7)).strftime("%Y-%m-%d"), (maintenant - dt.timedelta(days=400)).strftime("%Y-%m-%d")
    for f in glob.glob("cl-*.bin"):
        if f[3:13] < lim: os.remove(f)
    for f in glob.glob("cl_stations/*.json.gz"):
        if os.path.basename(f)[:10] < lim_st: os.remove(f)
    hp = min(23, maintenant.hour); n0 = sum(1 for x in index[J0] if x); n1 = sum(1 for x in index[J1] if x)
    garder = tuple(f"/pnt/{r}/" for r in recents[:2])
    etat["listes"] = {u: [[m[0], m[1], list(m[2]) if m[2] else None, m[3], m[4].isoformat() if m[4] else None] for m in l]
                      for u, l in LISTES.items() if l and any(g in u for g in garder)}
    etat.update({"maj": maintenant.isoformat(timespec="seconds"), "calculs": runs[-8:], "heures_remplies": {J0: n0, J1: n1},
                 "extraits_ce_passage": faits, "echecs": echecs[-20:], "duree_s": round(time.monotonic() - DEBUT),
                 "Paris_heure_courante": point(J0, 48.857, 2.352, hp), "Lyon_heure_courante": point(J0, 45.760, 4.835, hp)})
    if not faits and not any(index[J0]) and BASE.startswith("http"):           # rien trouvé : chemins réellement présents, pour corriger le motif
        try:
            r = recents[0]; corps = requete(f"{BASE}/?list-type=2&prefix=pnt/{r}/arome/&delimiter=/").decode("utf-8", "replace")
            etat["chemins_vus"] = re.findall(r"<Prefix>([^<]+)</Prefix>", corps)[:20]
            corps = requete(f"{BASE}/?list-type=2&prefix=pnt/{r}/arome/0025/SP1/&max-keys=20").decode("utf-8", "replace")
            etat["fichiers_vus"] = re.findall(r"<Key>([^<]+)</Key>", corps)[:20]
        except Exception as e: etat["chemins_vus"] = ["liste impossible : " + str(e)[:100]]
    json.dump(etat, open("cl_etat.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"AROME 0,025° : {len(faits)} heures extraites ({n0}/24 aujourd'hui, {n1}/24 demain), {len(echecs)} échecs, {etat['duree_s']} s ;",
          "clés", etat["cles"], "; Paris :", etat["Paris_heure_courante"])
    if not any(index[J0]): raise SystemExit("Aucune heure AROME 0,025° extraite pour aujourd'hui (voir arome/cl_etat.json)")

if __name__ == "__main__":
    main()
