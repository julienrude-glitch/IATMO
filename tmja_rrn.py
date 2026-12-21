#!/usr/bin/env python3
"""Quel Air : trafic moyen journalier annuel (TMJA) du réseau routier national, pour pondérer l'incrément routier de la carte.

Sources (ministère de la Transition écologique, data.gouv.fr, Licence Ouverte), shapefiles des sections :
  - TMJA 2024 du réseau routier national concédé (autoroutes à péage) ;
  - TMJA 2019 du réseau routier national, dont on garde le réseau non concédé (dernier millésime publié pour ce réseau).
Une section 2019 qui double une section 2024 (à moins de 150 m) est écartée : le millésime 2024 l'emporte.

Chaque section est échantillonnée tous les 500 m le long de son tracé (et à ses deux extrémités). La carte rattache ces points
aux autoroutes et routes principales du Plan IGN, comme les points de comptage de Bison Futé, et pondère l'incrément routier
par (TMJA / 30 000)^a là où ni Bison Futé ni les capteurs de la Ville de Paris ne donnent de trafic (§ 4.7 de la méthodologie).

Usage : python tmja_rrn.py DOSSIER [fichier.zip ...]
  DOSSIER : racine de la branche analyses ; écrit DOSSIER/trafic/tmja.json, tmja_etat.json et LISEZMOI.txt.
  fichier.zip : shapefiles déjà téléchargés (essais) ; l'année se lit dans le nom (2019, 2024...). Sans fichier : téléchargement.
Dépendances : pyshp ; pyproj si possible (sinon conversion Lambert-93 intégrée, vérifiée sur le fichier .prj).
"""
import sys, os, io, re, json, math, zipfile, time, unicodedata, datetime as dt, urllib.request, collections

SOURCES = [
    {"annee": 2024, "reseau": "concédé", "garder": "C",
     "url": "https://static.data.gouv.fr/resources/trafic-moyen-journalier-annuel-sur-le-reseau-routier-national/20250818-100425/tmja-rrnc-2024-shp.zip"},
    {"annee": 2019, "reseau": "national (non concédé gardé)", "garder": "N",
     "url": "https://static.data.gouv.fr/resources/trafic-moyen-journalier-annuel-sur-le-reseau-routier-national/20211222-170254/tmja2019-shp.zip"},
]
JEU = "https://www.data.gouv.fr/datasets/trafic-moyen-journalier-annuel-sur-le-reseau-routier-national/"
PAS = 500.0          # m, pas d'échantillonnage le long des sections
ECH = 1e4            # coordonnées en 1/10 000 de degré (environ 11 m), entières, écarts successifs
DOUBLON = 150.0      # m : une section 2019 à moins de cette distance d'un point 2024 est un doublon


def norm(h):
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(h).lower()).encode("ascii", "ignore").decode())


def l93(x, y):
    """Lambert-93 (RGF93) vers longitude, latitude (RGF93 ≈ WGS84 à mieux qu'un mètre)."""
    n, c, xs, ys, e = 0.7256077650, 11754255.426, 700000.0, 12655612.050, 0.0818191910428
    R = math.hypot(x - xs, y - ys); g = math.atan((x - xs) / (ys - y)); lon = 3 + math.degrees(g / n)
    L = -math.log(abs(R / c)) / n; phi = 2 * math.atan(math.exp(L)) - math.pi / 2
    for _ in range(8):
        phi = 2 * math.atan(((1 + e * math.sin(phi)) / (1 - e * math.sin(phi))) ** (e / 2) * math.exp(L)) - math.pi / 2
    return lon, math.degrees(phi)


def telecharger(url, essais=3):
    for k in range(essais):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "QuelAir-tmja/1.0 (GitHub Actions)"})
            with urllib.request.urlopen(req, timeout=180) as r:
                return r.read()
        except Exception as e:
            print(f"  téléchargement échoué ({e}), essai {k + 1}/{essais}")
            time.sleep(5 * (k + 1))
    raise SystemExit("Téléchargement impossible : " + url)


def convertisseur(prj, exemple):
    """Fonction (x, y) -> (lon, lat) d'après le .prj ; None si les coordonnées sont déjà en degrés."""
    x, y = exemple
    if abs(x) <= 180 and abs(y) <= 90:
        return None, "degrés (aucune conversion)"
    try:
        from pyproj import CRS, Transformer
        crs = CRS.from_wkt(prj) if prj.strip() else CRS.from_epsg(2154)
        t = Transformer.from_crs(crs, CRS.from_epsg(4326), always_xy=True)
        return (lambda a, b: t.transform(a, b)), "pyproj : " + crs.name
    except Exception as e:
        p = norm(prj)
        if prj.strip() and not ("lambert93" in p or "rgf93" in p or "2154" in p):
            raise SystemExit("Projection inconnue et pyproj inutilisable (" + str(e) + ") : " + prj[:200])
        return l93, "Lambert-93 intégré (pyproj inutilisable : " + str(e)[:120] + ")"


def champs(fields):
    noms = [f[0] for f in fields if f[0] != "DeletionFlag"]
    N = {norm(n): n for n in noms}

    def trouve(*cands, exclure=()):
        for c in cands:
            for k, n in N.items():
                if (k == c or k.startswith(c)) and not any(x in k for x in exclure):
                    return n
        return None
    return noms, {
        "tmja": trouve("tmja", exclure=("pl",)),
        "pl": trouve("ratiopl", "ratio", "pctpl", "partpl", "tauxpl", "pl"),
        "route": trouve("route", "axe", "numroute"),
        "annee": trouve("anneemesure", "anneemes", "annee"),
        "concession": trouve("concessionprd", "concessionpr", "concession", "concess"),
        "comptage": trouve("typecomptage", "typecompt", "typecomp"),
    }


def nombre(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    try:
        return float(str(v).strip().replace("\u202f", "").replace(" ", "").replace(",", "."))
    except ValueError:
        return None


def echantillonner(pts):
    """Points tous les PAS mètres le long d'une ligne (coordonnées projetées en mètres), extrémités comprises."""
    if len(pts) < 2:
        return list(pts)
    out = [pts[0]]; reste = PAS
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        l = math.hypot(x1 - x0, y1 - y0); s = 0.0
        while l - s >= reste:
            s += reste; f = s / l; out.append((x0 + f * (x1 - x0), y0 + f * (y1 - y0))); reste = PAS
        reste -= (l - s)
    if math.hypot(out[-1][0] - pts[-1][0], out[-1][1] - pts[-1][1]) > 1:
        out.append(pts[-1])
    return out


def lire_zip(octets, src, etat):
    import shapefile
    z = zipfile.ZipFile(io.BytesIO(octets))
    noms = z.namelist()
    shp = [n for n in noms if n.lower().endswith(".shp")]
    if not shp:
        raise SystemExit("Aucun .shp dans l'archive de " + str(src["annee"]) + " : " + ", ".join(noms[:20]))
    base = shp[0][:-4]
    get = lambda ext: next((z.read(n) for n in noms if n.lower() == (base + ext).lower()), None)
    prj = (get(".prj") or b"").decode("latin-1")
    cpg = (get(".cpg") or b"").decode("latin-1").strip().lower()
    enc = "utf-8" if "utf" in cpg else ("latin-1" if cpg else "utf-8")
    r = shapefile.Reader(shp=io.BytesIO(get(".shp")), shx=io.BytesIO(get(".shx")) if get(".shx") else None,
                         dbf=io.BytesIO(get(".dbf")), encoding=enc, encodingErrors="replace")
    noms_champs, C = champs(r.fields)
    e = {"fichiers": noms, "shp": shp[0], "projection_prj": prj[:300], "encodage": enc, "champs": noms_champs, "champs_retenus": C,
         "type_geometrie": r.shapeTypeName, "enregistrements": len(r)}
    print(f"{src['annee']} : {len(r)} enregistrements, géométrie {r.shapeTypeName}, champs {noms_champs}")
    print("  champs retenus :", C)
    if not C["tmja"]:
        raise SystemExit(f"Champ TMJA introuvable dans le fichier {src['annee']} : {noms_champs}")
    sections = []; exemple = None; ecartes = collections.Counter(); valeurs_conc = collections.Counter(); annees = collections.Counter()
    for sr in r.iterShapeRecords():
        g = sr.shape; a = sr.record.as_dict()
        if not g.points:
            ecartes["sans géométrie"] += 1; continue
        q = nombre(a.get(C["tmja"]))
        if q is None or q <= 0:
            ecartes["TMJA absent ou nul"] += 1; continue
        conc = str(a.get(C["concession"]) or "").strip().upper()[:1] if C["concession"] else ""
        valeurs_conc[conc or "?"] += 1
        if src["garder"] == "N" and conc == "C":
            ecartes["concédé (pris dans le fichier 2024)"] += 1; continue
        pl = nombre(a.get(C["pl"])) if C["pl"] else None
        if pl is not None and not (0 <= pl <= 100):
            pl = None
        an =nombre(a.get(C["annee"])) if C["annee"] else None
        an = int(an) if an and 1990 < an < 2100 else src["annee"]; annees[an] += 1
        route = str(a.get(C["route"]) or "").strip() if C["route"] else ""
        parts = list(getattr(g, "parts", None) or [0]) + [len(g.points)]
        for i in range(len(parts) - 1):
            pts = [tuple(p[:2]) for p in g.points[parts[i]:parts[i + 1]]]
            if not pts:
                continue                                          # un point isolé (géométrie ponctuelle) est gardé tel quel
            exemple = exemple or pts[0]
            sections.append({"route": route, "q": round(q), "pl": pl, "an": an, "c": conc or src["garder"], "pts": pts})
    pls = [s["pl"] for s in sections if s["pl"] is not None]
    if pls and max(pls) <= 1:                                     # part des poids lourds donnée en fraction : passage en %
        for s in sections:
            if s["pl"] is not None:
                s["pl"] *= 100
        e["pl_en_fraction"] = True
    for s in sections:
        if s["pl"] is not None:
            s["pl"] = round(s["pl"], 1)
    conv, nom_conv = convertisseur(prj, exemple)
    e.update({"conversion": nom_conv, "ecartes": dict(ecartes), "concession_valeurs": dict(valeurs_conc), "annees_mesure": dict(sorted(annees.items()))})
    print("  conversion :", nom_conv, "; écartés :", dict(ecartes), "; concession :", dict(valeurs_conc))
    projete = conv is not None
    for s in sections:
        ech = echantillonner(s["pts"]) if projete else echantillonner_deg(s["pts"])
        s["km"] = sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(s["pts"], s["pts"][1:])) / 1000 if projete else longueur_deg(s["pts"]) / 1000
        s["ll"] = [conv(x, y) for x, y in ech] if projete else ech
        del s["pts"]
    etat[str(src["annee"])] = e
    return sections


def longueur_deg(pts):
    return sum(math.hypot((b[0] - a[0]) * 111320 * math.cos(math.radians(a[1])), (b[1] - a[1]) * 110570) for a, b in zip(pts, pts[1:]))


def echantillonner_deg(pts):
    lat0 = pts[0][1]; kx, ky = 111320 * math.cos(math.radians(lat0)), 110570
    m = echantillonner([(x * kx, y * ky) for x, y in pts])
    return [(x / kx, y / ky) for x, y in m]


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    dossier = os.path.join(sys.argv[1], "trafic"); os.makedirs(dossier, exist_ok=True)
    locaux = sys.argv[2:]
    etat = {"maj": dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds"), "jeu": JEU, "sources": SOURCES}
    toutes = []
    for src in SOURCES:
        f = next((p for p in locaux if str(src["annee"]) in os.path.basename(p)), None)
        print(f"== TMJA {src['annee']} ({src['reseau']}) : {'fichier ' + f if f else src['url']}")
        octets = open(f, "rb").read() if f else telecharger(src["url"])
        secs = lire_zip(octets, src, etat)
        for s in secs:
            s["src"] = src["annee"]
        toutes.append(secs)
    # doublons : section 2019 dont la moitié des points au moins est à moins de DOUBLON m d'un point 2024
    grille = collections.defaultdict(list); cel = 0.01
    for s in toutes[0]:
        for lo, la in s["ll"]:
            grille[(int(lo / cel), int(la / cel))].append((lo, la))
    def pres(lo, la):
        k = (int(lo / cel), int(la / cel)); kx = 111320 * math.cos(math.radians(la))
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, b in grille.get((k[0] + i, k[1] + j), ()):
                    if math.hypot((a - lo) * kx, (b - la) * 110570) < DOUBLON:
                        return True
        return False
    garde19 = []; doublons = 0
    for s in toutes[1]:
        n = sum(pres(lo, la) for lo, la in s["ll"])
        if n * 2 >= len(s["ll"]):
            doublons += 1; continue
        garde19.append(s)
    etat["doublons_2019_ecartes"] = doublons
    sections = [s for s in toutes[0] + garde19 if all(-6 <= lo <= 10 and 41 <= la <= 52 for lo, la in s["ll"][:1])]
    # encodage compact : [route, TMJA, % PL ou null, année de mesure, C/N, [lon0, lat0, dlon1, dlat1, ...]] en 1/10 000 de degré
    S = []
    for s in sections:
        c = []; px = py = 0
        for i, (lo, la) in enumerate(s["ll"]):
            x, y = round(lo * ECH), round(la * ECH)
            if i and x == px and y == py:
                continue
            c += [x, y] if i == 0 else [x - px, y - py]; px, py = x, y
        if len(c) >= 2:
            S.append([s["route"], s["q"], s["pl"], s["an"], s["c"], c])
    out = {"maj": etat["maj"], "jeu": JEU, "licence": "Licence Ouverte (Etalab) – ministère de la Transition écologique",
           "pas_m": PAS, "echelle": ECH, "sources": [{"annee": src["annee"], "reseau": src["reseau"], "url": src["url"]} for src in SOURCES],
           "format": "sections : [route, TMJA (véh/j, deux sens), poids lourds (%), année de mesure, C concédé / N non concédé, [lon0, lat0, dlon, dlat, ...] en 1/10 000 de degré]",
           "sections": S}
    json.dump(out, open(os.path.join(dossier, "tmja.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    # bilan
    q = sorted(s["q"] for s in sections); km = collections.Counter(); n = collections.Counter()
    for s in sections:
        k = ("2024 concédé" if s["src"] == 2024 else "2019 non concédé"); km[k] += s["km"]; n[k] += 1
    idf = [s for s in sections if any(math.hypot((lo - 2.35) * 73.3, (la - 48.86) * 111.2) < 30 for lo, la in s["ll"][::4])]
    etat["bilan"] = {"sections": len(S), "points": sum(len(x[5]) // 2 for x in S), "km": {k: round(v) for k, v in km.items()}, "sections_par_source": dict(n),
                     "tmja_quantiles": {p: q[int(p / 100 * (len(q) - 1))] for p in (5, 25, 50, 75, 95)} if q else {},
                     "avec_pl": sum(s["pl"] is not None for s in sections),
                     "ile_de_france_30km": {"sections": len(idf), "routes": sorted({s["route"] for s in idf})[:60]},
                     "octets": os.path.getsize(os.path.join(dossier, "tmja.json"))}
    json.dump(etat, open(os.path.join(dossier, "tmja_etat.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    with open(os.path.join(dossier, "LISEZMOI.txt"), "w", encoding="utf-8") as f:
        f.write("trafic/tmja.json : trafic moyen journalier annuel (TMJA) du réseau routier national, ministère de la Transition écologique "
                "(data.gouv.fr, Licence Ouverte) : TMJA 2024 du réseau concédé et TMJA 2019 du réseau non concédé, sections échantillonnées "
                "tous les 500 m. Lu par la carte de Quel Air pour pondérer l'incrément routier (§ 4.7). Produit par la tâche "
                ".github/workflows/tmja_rrn.yml (script tmja_rrn.py de la branche principale), lancée à la main ; tmja_etat.json : bilan.\n")
    print(json.dumps(etat["bilan"], ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
