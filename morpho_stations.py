"""IATMO – Morphologie autour des stations trafic, d'après la BD TOPO de l'IGN (Géoplateforme, service WFS).

Descripteurs de la thèse de J. Rude (2008, § III-3.2), calculés dans un carré de 100 m centré sur la station (et de 200 m,
pour contrôle) : parts de bâti, de chaussée et d'espace ouvert (ni bâti ni chaussée : trottoirs, terre-pleins, espaces verts, eau),
hauteur moyenne du bâti ; distance de la station au bord de la chaussée la plus proche ; obstacle (bâtiment) entre la station
et cette chaussée ; distance au bâtiment le plus proche.

Usage (tâche GitHub, branche donnees) : python3 morpho_stations.py <dossier donnees> <dossier contenant stations_ref.json>
Entrées : <donnees>/archive/lcsqa/stations.csv (stations d'influence trafic), stations_ref.json (coordonnées [lon, lat]).
Sortie : <donnees>/stations/morpho.json. Le calcul reprend là où il s'est arrêté (budget de temps par passage) et n'est refait
que si le script change (empreinte « script »). Numpy seulement.
"""
import csv, hashlib, json, math, os, sys, time, urllib.parse, urllib.request
import numpy as np

WFS = "https://data.geopf.fr/wfs/ows"
COUCHE_BATI, COUCHE_ROUTE = "BDTOPO_V3:batiment", "BDTOPO_V3:troncon_de_route"
DEMI = 250            # demi-côté de la zone lue autour de la station (m)
CARRES = (100, 200)   # côtés des carrés d'analyse (m)
PAS = 1.0             # maille de la trame (m)
BUDGET = float(os.environ.get("MORPHO_BUDGET", "300"))   # secondes par passage
NATURES = {"Route à 1 chaussée": 6.0, "Route à 2 chaussées": 12.0, "Type autoroutier": 14.0, "Bretelle": 4.0, "Rond-point": 7.0,
           "Quasi-autoroute": 14.0}                      # largeur par défaut si la BD TOPO n'en donne pas
T0 = time.time()

def empreinte():
    return hashlib.sha1(open(__file__, "rb").read()).hexdigest()[:12]

def wfs(couche, lon, lat, ordre):
    """Objets de la couche dans un carré de ±DEMI m autour du point ; ordre = 'latlon' ou 'lonlat' pour la BBOX en EPSG:4326."""
    dla = DEMI / 110540; dlo = DEMI / (111320 * math.cos(math.radians(lat)))
    bb = (lat - dla, lon - dlo, lat + dla, lon + dlo) if ordre == "latlon" else (lon - dlo, lat - dla, lon + dlo, lat + dla)
    q = {"SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": couche, "OUTPUTFORMAT": "application/json",
         "SRSNAME": "urn:ogc:def:crs:EPSG::4326", "COUNT": "5000",
         "BBOX": ",".join(f"{v:.6f}" for v in bb) + ",urn:ogc:def:crs:EPSG::4326"}
    mock = os.environ.get("MORPHO_MOCK")                 # essais hors ligne : fichiers GeoJSON préparés
    if mock:
        f = os.path.join(mock, f"{couche.split(':')[1]}_{lon:.5f}_{lat:.5f}.json")
        return json.load(open(f)) if os.path.exists(f) else {"type": "FeatureCollection", "features": []}
    url = WFS + "?" + urllib.parse.urlencode(q)
    err = None
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "IATMO (github.com)"}), timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            err = e; time.sleep(2 + 3 * k)
    raise RuntimeError(f"{couche} : {err}")

def anneaux(geom):
    """Anneaux extérieurs et trous d'un Polygon / MultiPolygon (liste de (anneau, est_trou))."""
    t = geom.get("type"); c = geom.get("coordinates") or []
    polys = [c] if t == "Polygon" else c if t == "MultiPolygon" else []
    out = []
    for p in polys:
        for i, r in enumerate(p): out.append((r, i > 0))
    return out

def lignes(geom):
    t = geom.get("type"); c = geom.get("coordinates") or []
    return [c] if t == "LineString" else c if t == "MultiLineString" else []

def xy(coords, lon0, lat0, lonlat):
    a = np.asarray(coords, dtype=float)[:, :2]
    lo, la = (a[:, 0], a[:, 1]) if lonlat else (a[:, 1], a[:, 0])
    return np.c_[(lo - lon0) * 111320 * math.cos(math.radians(lat0)), (la - lat0) * 110540]

def ordre_reponse(fc, lon0, lat0):
    """Ordre des coordonnées des objets renvoyés : celui qui les place près de la station."""
    pts = []
    for f in fc.get("features", [])[:50]:
        g = f.get("geometry") or {}
        r = anneaux(g) or [(l, False) for l in lignes(g)]
        if r: pts.append(r[0][0][0][:2])
    if not pts: return True
    p = np.asarray(pts, dtype=float)
    d1 = np.median(np.hypot((p[:, 0] - lon0) * 70000, (p[:, 1] - lat0) * 110000))
    d2 = np.median(np.hypot((p[:, 1] - lon0) * 70000, (p[:, 0] - lat0) * 110000))
    return d1 <= d2

def dans_polygone(X, Y, poly):
    """Points (X, Y) dans le polygone (règle pair-impair), vectorisé."""
    x, y = poly[:, 0], poly[:, 1]; dedans = np.zeros(X.shape, dtype=bool)
    for i in range(len(poly) - 1):
        x1, y1, x2, y2 = x[i], y[i], x[i + 1], y[i + 1]
        if y1 == y2: continue
        c = ((y1 > Y) != (y2 > Y)) & (X < (x2 - x1) * (Y - y1) / (y2 - y1) + x1)
        dedans ^= c
    return dedans

def dist_segments(X, Y, L):
    """Distance de chaque point (X, Y) à la polyligne L (n x 2)."""
    d = np.full(X.shape, np.inf)
    for i in range(len(L) - 1):
        ax, ay = L[i]; bx, by = L[i + 1]; vx, vy = bx - ax, by - ay; n2 = vx * vx + vy * vy
        t = np.clip(((X - ax) * vx + (Y - ay) * vy) / n2, 0, 1) if n2 > 0 else 0
        d = np.minimum(d, np.hypot(X - ax - t * vx, Y - ay - t * vy))
    return d

def largeur(p):
    for k in ("largeur_de_chaussee", "largeur"):
        v = p.get(k)
        try:
            if v is not None and float(v) > 0: return float(v), "BD TOPO"
        except (TypeError, ValueError): pass
    nv = p.get("nombre_de_voies")
    try:
        if nv is not None and int(nv) > 0: return 3.25 * int(nv), "voies"
    except (TypeError, ValueError): pass
    return NATURES.get(p.get("nature"), 6.0), "défaut"

def hauteur(p):
    for k in ("hauteur",):
        try:
            v = p.get(k)
            if v is not None and float(v) > 0: return float(v)
        except (TypeError, ValueError): pass
    try:
        e = p.get("nombre_d_etages")
        if e is not None and int(e) > 0: return 3.0 * int(e) + 1.0
    except (TypeError, ValueError): pass
    return None

def station(lon0, lat0):
    info = {}
    # 1. Lecture : ordre de la BBOX (lat, lon selon la norme WFS 2.0 en EPSG:4326 ; lon, lat sinon), vérifié sur les objets renvoyés
    fb = fr = None
    for ordre in ("latlon", "lonlat"):
        fb = wfs(COUCHE_BATI, lon0, lat0, ordre); fr = wfs(COUCHE_ROUTE, lon0, lat0, ordre)
        if fb.get("features") or fr.get("features"): info["bbox"] = ordre; break
    nb, nr = len(fb.get("features", [])), len(fr.get("features", []))
    info.update({"n_bati": nb, "n_route": nr})
    if nb >= 5000 or nr >= 5000: info["tronque"] = True
    ll_b, ll_r = ordre_reponse(fb, lon0, lat0), ordre_reponse(fr, lon0, lat0)
    # 2. Trame de ±100 m au pas de 1 m
    n = int(round(2 * max(CARRES) / 2 / PAS)); g = (np.arange(-n, n + 1) * PAS)
    X, Y = np.meshgrid(g, g)
    H = np.full(X.shape, np.nan)                     # hauteur du bâti par maille (NaN : pas de bâti)
    for f in fb.get("features", []):
        p = f.get("properties") or {}; h = hauteur(p)
        for r, trou in anneaux(f.get("geometry") or {}):
            P = xy(r, lon0, lat0, ll_b)
            if len(P) < 3: continue
            x0, y0 = P.min(0); x1, y1 = P.max(0)
            if x1 < -n or x0 > n or y1 < -n or y0 > n: continue
            i0, i1 = max(0, int((y0 + n) // PAS)), min(len(g) - 1, int((y1 + n) // PAS) + 1)
            j0, j1 = max(0, int((x0 + n) // PAS)), min(len(g) - 1, int((x1 + n) // PAS) + 1)
            sub = dans_polygone(X[i0:i1 + 1, j0:j1 + 1], Y[i0:i1 + 1, j0:j1 + 1], P)
            blk = H[i0:i1 + 1, j0:j1 + 1]
            if trou: blk[sub] = np.nan
            else: blk[sub] = np.where(np.isnan(blk[sub]), h if h is not None else 0.0, np.fmax(blk[sub], h if h is not None else 0.0))
    R = np.zeros(X.shape, dtype=bool)                 # chaussée
    proche = None                                     # (distance au bord, largeur, nature, importance, source, point le plus proche)
    for f in fr.get("features", []):
        p = f.get("properties") or {}
        if p.get("nature") not in NATURES: continue
        pos = str(p.get("position_par_rapport_au_sol", "0"))
        if pos.startswith("-"): continue              # tunnel ou tranchée couverte : pas en surface
        w, src = largeur(p)
        for l in lignes(f.get("geometry") or {}):
            L = xy(l, lon0, lat0, ll_r)
            if len(L) < 2: continue
            lx0, ly0 = L.min(0); lx1, ly1 = L.max(0)
            if not (lx1 < -n - w or lx0 > n + w or ly1 < -n - w or ly0 > n + w):
                R |= dist_segments(X, Y, L) <= w / 2
            d0 = float(dist_segments(np.array([0.0]), np.array([0.0]), L)[0])
            if proche is None or d0 - w / 2 < proche[0]:
                # point de l'axe le plus proche de la station
                best = None
                for i in range(len(L) - 1):
                    a, b = L[i], L[i + 1]; v = b - a; n2 = float(v @ v)
                    t = 0.0 if n2 == 0 else float(np.clip(-(a @ v) / n2, 0, 1)); q = a + t * v; dq = float(np.hypot(*q))
                    if best is None or dq < best[0]: best = (dq, q)
                proche = (max(0.0, d0 - w / 2), w, p.get("nature"), p.get("importance"), src, best[1])
    bati = ~np.isnan(H)
    for S in CARRES:
        m = (np.abs(X) <= S / 2) & (np.abs(Y) <= S / 2); tot = m.sum()
        pb = float((bati & m).sum()) / tot; pr = float((R & ~bati & m).sum()) / tot
        hb = H[bati & m]; hb = hb[hb > 0]
        info[f"c{S}"] = {"bati": round(100 * pb, 1), "rue": round(100 * pr, 1), "ouvert": round(100 * (1 - pb - pr), 1),
                         "hmoy": round(float(hb.mean()), 1) if hb.size else None}
    if proche:
        info["dmin_rue"] = round(proche[0], 1); info["rue_proche"] = {"largeur": proche[1], "nature": proche[2], "importance": proche[3], "largeur_source": proche[4]}
        q = proche[5]; k = max(2, int(math.hypot(*q) / 0.5))
        t = np.linspace(0.02, 0.98, k); px, py = q[0] * t, q[1] * t
        ii = np.clip(np.round((py + n) / PAS).astype(int), 0, len(g) - 1); jj = np.clip(np.round((px + n) / PAS).astype(int), 0, len(g) - 1)
        info["obstacle"] = 1 if bool(bati[ii, jj].any()) else -1
    else:
        info["dmin_rue"] = None; info["obstacle"] = None
    D = np.hypot(X, Y); info["dbat_ign"] = round(float(D[bati].min()), 1) if bati.any() else None
    return info

def main():
    out_dir, ref = sys.argv[1], sys.argv[2]
    REF = json.load(open(os.path.join(ref, "stations_ref.json"), encoding="utf-8"))
    st = list(csv.DictReader(open(os.path.join(out_dir, "archive", "lcsqa", "stations.csv"), encoding="utf-8"), delimiter=";"))
    codes = sorted(s["code"] for s in st if "trafic" in (s.get("influence") or "").lower() and s["code"] in REF)
    fo = os.path.join(out_dir, "stations", "morpho.json"); os.makedirs(os.path.dirname(fo), exist_ok=True)
    sig = empreinte()
    try:
        prec = json.load(open(fo, encoding="utf-8"))
        if prec.get("script") != sig: prec = None
    except Exception: prec = None
    res = (prec or {}).get("stations", {}); err = {}; echecs = 0
    for c in codes:
        if c in res: continue
        if time.time() - T0 > BUDGET: break
        if echecs >= 3 and not res: print("trois échecs d'affilée sans aucun résultat : service IGN indisponible ?"); break
        lon, lat = REF[c][0], REF[c][1]
        try:
            res[c] = station(lon, lat); res[c]["lon"] = lon; res[c]["lat"] = lat; echecs = 0
        except Exception as e:
            err[c] = str(e)[:300]; echecs += 1
        time.sleep(0.3)
    complet = all(c in res for c in codes)
    json.dump({"v": 1, "script": sig, "maj": time.strftime("%Y-%m-%dT%H:%M:%S"), "source": "IGN – BD TOPO (Géoplateforme, WFS), Licence Ouverte",
               "methode": "carrés de 100 et 200 m centrés sur la station, trame de 1 m ; chaussée = axe ± largeur / 2 (tunnels exclus)",
               "complet": complet, "n_stations": len(codes), "stations": res, "erreurs": err},
              open(fo, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"morphologie : {len(res)}/{len(codes)} stations, {len(err)} erreurs, {'complet' if complet else 'à poursuivre'} ({round(time.time() - T0)} s)")
    for c, e in list(err.items())[:5]: print(" ", c, e)

if __name__ == "__main__":
    main()
