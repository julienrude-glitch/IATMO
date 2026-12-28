"""Quel Air : débits et vitesses Bison Futé (réseau national routier non concédé).

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml), après le téléchargement des trois fichiers dans brut/.
Dossier de travail : out/trafic. Écrit dernier.csv, archive/ (une ligne par point et par heure, 60 jours), vus.json, etat.json et
points.json (sections localisées, lues par la carte).
"""
import xml.etree.ElementTree as ET, csv, gzip, json, os, glob, io, collections, datetime as dt
from zoneinfo import ZoneInfo
import math, re, unicodedata

PARIS = ZoneInfo("Europe/Paris"); XSI = "{http://www.w3.org/2001/XMLSchema-instance}type"
def loc(t): return t.rsplit("}", 1)[-1]
def nombre(x):
    try: return float(x.strip().replace(",", "."))
    except Exception: return None
def l93(x, y):                                                     # Lambert-93 vers longitude, latitude (RGF93 ≈ WGS84)
    n, c, xs, ys, e = 0.7256077650, 11754255.426, 700000.0, 12655612.050, 0.0818191910428
    R = math.hypot(x - xs, y - ys); g = math.atan((x - xs) / (ys - y)); lon = 3 + math.degrees(g / n)
    L = -math.log(abs(R / c)) / n; phi = 2 * math.atan(math.exp(L)) - math.pi / 2
    for _ in range(8): phi = 2 * math.atan(((1 + e * math.sin(phi)) / (1 - e * math.sin(phi))) ** (e / 2) * math.exp(L)) - math.pi / 2
    return lon, math.degrees(phi)
def norm(h): return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", h.lower()).encode("ascii", "ignore").decode())
def moy(vals, poids=None):
    v = [(x, (poids[i] if poids else 1)) for i, x in enumerate(vals) if x is not None and (not poids or poids[i] is not None)]
    sw = sum(w for x, w in v)
    return sum(x * w for x, w in v) / sw if v and sw else (sum(x for x, w in v) / len(v) if v else None)


def main():
    sites = {}; types = collections.Counter(); racines = {}; erreurs = []
    for f in sorted(glob.glob("brut/*.xml")):
        nom = os.path.basename(f); n0 = len(sites)
        try:
            for ev, el in ET.iterparse(f, events=("start", "end")):
                if ev == "start":
                    racines.setdefault(nom, loc(el.tag)); continue
                if loc(el.tag) != "siteMeasurements": continue
                sid = t = None; debits = []; vitesses = []
                for c in el.iter():
                    cn = loc(c.tag)
                    if cn == "measurementSiteReference": sid = c.get("id") or (c.text or "").strip() or sid
                    elif cn == "measurementTimeDefault" and t is None: t = (c.text or "").strip()
                    elif cn == "basicData":
                        ty = (c.get(XSI) or "?").split(":")[-1]; types[ty] += 1
                        for d in c.iter():
                            dn = loc(d.tag)
                            if dn == "vehicleFlowRate" and d.text and nombre(d.text) is not None: debits.append(nombre(d.text))
                            elif dn == "speed" and d.text and nombre(d.text) is not None: vitesses.append(nombre(d.text))
                if sid and (debits or vitesses): sites[sid] = (t, debits, vitesses)
                el.clear()
        except ET.ParseError as e:
            erreurs.append(nom + " : " + str(e))
        print(nom, ":", len(sites) - n0, "points de mesure lus")
    # dernier état par point : débit = somme des valeurs (voies), vitesse = moyenne ; nombres de valeurs gardés
    with open("dernier.csv", "w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo, delimiter=";")
        w.writerow(["point", "horodatage", "debit_veh_h", "vitesse_km_h", "n_debits", "n_vitesses"])
        for sid, (t, de, vi) in sorted(sites.items()):
            w.writerow([sid, t or "", round(sum(de)) if de else "", round(sum(vi) / len(vi), 1) if vi else "", len(de), len(vi)])
    # archive horaire : moyennes par point et par heure locale, un fichier compressé par jour
    vus = {}
    if os.path.exists("vus.json"):
        try: vus = json.load(open("vus.json", encoding="utf-8"))
        except Exception: vus = {}
    ajouts = collections.defaultdict(list)
    for sid, (t, de, vi) in sites.items():
        if not t or vus.get(sid) == t: continue
        try: h = dt.datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone(PARIS)
        except Exception: continue
        vus[sid] = t
        ajouts[h.strftime("%Y-%m-%d")].append((sid, h.strftime("%H"), sum(de) if de else None, sum(vi) / len(vi) if vi else None, len(de), len(vi)))
    for jour, lignes in ajouts.items():
        fa = "archive/" + jour + ".csv.gz"; acc = {}
        if os.path.exists(fa):
            with gzip.open(fa, "rt", encoding="utf-8") as fi:
                for r in csv.DictReader(fi, delimiter=";"):
                    acc[(r["point"], r["heure"])] = [float(r["somme_debit"] or 0), int(r["n_debit"]), float(r["somme_vitesse"] or 0), int(r["n_vitesse"]), int(r["valeurs_debit"]), int(r["valeurs_vitesse"])]
        for sid, hh, de, vi, nd, nv in lignes:
            a = acc.setdefault((sid, hh), [0.0, 0, 0.0, 0, nd, nv])
            if de is not None: a[0] += de; a[1] += 1
            if vi is not None: a[2] += vi; a[3] += 1
            a[4] = max(a[4], nd); a[5] = max(a[5], nv)
        buf = io.StringIO(); w = csv.writer(buf, delimiter=";")
        w.writerow(["point", "heure", "somme_debit", "n_debit", "somme_vitesse", "n_vitesse", "valeurs_debit", "valeurs_vitesse"])
        for (sid, hh), a in sorted(acc.items()):
            w.writerow([sid, hh, round(a[0], 1), a[1], round(a[2], 1), a[3], a[4], a[5]])
        with gzip.open(fa, "wt", encoding="utf-8") as fo: fo.write(buf.getvalue())
        print("archive", jour, ":", len(acc), "couples point-heure")
    limite = (dt.datetime.now(PARIS) - dt.timedelta(days=60)).strftime("%Y-%m-%d")
    for fa in glob.glob("archive/*.csv.gz"):
        if os.path.basename(fa)[:10] < limite: os.remove(fa)
    json.dump(vus, open("vus.json", "w", encoding="utf-8"))
    horos = sorted(t for t, de, vi in sites.values() if t)
    etat = {"maj": dt.datetime.now(PARIS).isoformat(timespec="seconds"), "points": len(sites),
            "horodatage_min": horos[0] if horos else None, "horodatage_max": horos[-1] if horos else None,
            "types_de_donnees": dict(types), "racines_xml": racines, "erreurs": erreurs,
            "fichiers": {os.path.basename(f): os.path.getsize(f) for f in sorted(glob.glob("brut/*"))},
            "valeurs_par_point": {f"{a} débits / {b} vitesses": n for (a, b), n in collections.Counter((len(de), len(vi)) for t, de, vi in sites.values()).most_common(8)},
            "archive": sorted(os.path.basename(f) for f in glob.glob("archive/*.csv.gz"))}
    json.dump(etat, open("etat.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({k: etat[k] for k in ("points", "horodatage_max", "types_de_donnees", "valeurs_par_point")}, ensure_ascii=False))
    ref = {}
    for f in sorted(glob.glob("brut/*.xml")):
        try:
            for ev, el in ET.iterparse(f, events=("end",)):
                if loc(el.tag) != "measurementSiteRecord": continue
                sid = el.get("id"); la = lo = None; route = sens = None
                for c in el.iter():
                    cn = loc(c.tag); tx = (c.text or "").strip()
                    if cn == "latitude" and la is None: la = nombre(tx)
                    elif cn == "longitude" and lo is None: lo = nombre(tx)
                    elif cn in ("roadNumber", "roadName") and not route and tx: route = tx
                    elif cn in ("directionBound", "tpegDirection", "directionRelative") and not sens and tx: sens = tx
                if sid and la is not None and lo is not None: ref[sid] = (lo, la, route, sens, None, None)
                el.clear()
        except ET.ParseError: pass
    refsec = {}                                                        # id -> (pr_debut sans côté, abscisse arrondie, axe) pour regrouper les deux sens
    for f in sorted(glob.glob("brut/*.csv")):
        try:
            txt = open(f, encoding="utf-8-sig", errors="replace").read()
            dl = ";" if txt[:2000].count(";") >= txt[:2000].count(",") else ","
            rows = list(csv.reader(io.StringIO(txt), delimiter=dl))
            if len(rows) < 2: continue
            H = [norm(h) for h in rows[0]]
            if "codepme" in H and "xdeb" in H:
                # référentiel Bison Futé : les lignes ont souvent une colonne de moins que l'en-tête ;
                # les colonnes à partir de « axe » s'alignent par la droite
                ja = H.index("axe")
                def val(r, nom):
                    j = H.index(nom)
                    if len(r) == len(H) or j < ja: return r[j] if j < len(r) else ""
                    k = j - (len(H) - len(r)); return r[k] if 0 <= k < len(r) else ""
                for r in rows[1:]:
                    if not r or not r[0].strip(): continue
                    xd, yd, xf, yf = (nombre(val(r, c)) for c in ("xdeb", "ydeb", "xfin", "yfin"))
                    if xd is None or yd is None or not (xd > 1000 and yd > 1000): continue
                    lo1, la1 = l93(xd, yd)
                    lo2, la2 = l93(xf, yf) if (xf and yf and xf > 1000 and yf > 1000) else (lo1, la1)
                    if not (-6 <= lo1 <= 10 and 41 <= la1 <= 52): continue
                    sid = r[0].strip(); axe = val(r, "axe").strip() or None
                    ref[sid] = ((lo1 + lo2) / 2, (la1 + la2) / 2, axe, val(r, "senscardinal").strip() or None, (lo1, la1, lo2, la2), nombre(val(r, "longueur")))
                    prd = re.sub(r"[DG]$", "", val(r, "prdebut").strip()); ab = nombre(val(r, "abscissedebut"))
                    if axe and prd: refsec[sid] = (axe, prd, round((ab or 0) / 100))
                continue
            def col(cands, excl=()):
                for i, h in enumerate(H):
                    if any(h == c or h.startswith(c) for c in cands) and not any(x in h for x in excl): return i
                return None
            ci = col(["identifiant", "idpoint", "id", "code", "point", "site", "station", "mst"])
            cla = col(["latitude", "lat", "y", "ywgs", "coordy"]); clo = col(["longitude", "lon", "lng", "long", "x", "xwgs", "coordx"], ("lat",))
            cro = col(["route", "axe", "voie", "nomroute", "numroute"]); cse = col(["sens", "direction"])
            if ci is None or cla is None or clo is None: continue
            for r in rows[1:]:
                if len(r) <= max(ci, cla, clo): continue
                a, b = nombre(r[clo]), nombre(r[cla])
                if a is None or b is None: continue
                if a > 1000 and b > 1000: a, b = l93(a, b)
                if -6 <= a <= 10 and 41 <= b <= 52:
                    ref.setdefault(r[ci].strip(), (a, b, r[cro].strip() if cro is not None and len(r) > cro else None, r[cse].strip() if cse is not None and len(r) > cse else None, None, None))
        except Exception as e:
            erreurs.append(os.path.basename(f) + " : " + str(e))
    # rapprochement des identifiants (exact, puis sans ponctuation ni casse)
    cle = lambda s: re.sub(r"[^A-Z0-9]", "", s.upper())
    refn = {cle(k): v for k, v in ref.items()}
    jour = dt.datetime.now(PARIS).strftime("%Y-%m-%d"); hor = {}
    fa = "archive/" + jour + ".csv.gz"
    if os.path.exists(fa):
        with gzip.open(fa, "rt", encoding="utf-8") as fi:
            for r in csv.DictReader(fi, delimiter=";"):
                d = hor.setdefault(r["point"], ([None] * 24, [None] * 24)); hh = int(r["heure"])
                if int(r["n_debit"]): d[0][hh] = round(float(r["somme_debit"]) / int(r["n_debit"]))
                if int(r["n_vitesse"]): d[1][hh] = round(float(r["somme_vitesse"]) / int(r["n_vitesse"]), 1)
    # une entrée par section : les deux sens d'une même section (même axe, même PR de début, même abscisse à 100 m près)
    # sont regroupés ; débit = moyenne par sens, vitesse = moyenne pondérée par le débit
    groupes = collections.OrderedDict()
    for sid in sorted(sites):
        g = ref.get(sid) or refn.get(cle(sid))
        if not g: continue
        k = refsec.get(sid) or ("id", sid)
        groupes.setdefault(k, []).append((sid, g))
    pts = []
    for k, membres in groupes.items():
        qs, vs, qhs, vhs = [], [], [], []
        for sid, g in membres:
            t, de, vi = sites[sid]
            qs.append(sum(de) if de else None); vs.append(sum(vi) / len(vi) if vi else None)
            qh, vh = hor.get(sid, ([None] * 24, [None] * 24)); qhs.append(qh); vhs.append(vh)
        g0 = membres[0][1]
        lon = sum(m[1][0] for m in membres) / len(membres); lat = sum(m[1][1] for m in membres) / len(membres)
        q = moy(qs); v = moy(vs, qs)
        qh = [None if moy([a[h] for a in qhs]) is None else round(moy([a[h] for a in qhs])) for h in range(24)]
        vh = [None if moy([a[h] for a in vhs], [b[h] for b in qhs]) is None else round(moy([a[h] for a in vhs], [b[h] for b in qhs]), 1) for h in range(24)]
        e = {"id": "+".join(m[0] for m in membres), "lon": round(lon, 6), "lat": round(lat, 6), "route": g0[2], "sens": len(membres),
             "t": sites[membres[0][0]][0], "q": None if q is None else round(q), "v": None if v is None else round(v, 1), "qh": qh, "vh": vh}
        if g0[4]: e["sec"] = [round(c, 6) for c in g0[4]]
        if g0[5]: e["long"] = round(g0[5])
        pts.append(e)
    json.dump({"maj": dt.datetime.now(PARIS).isoformat(timespec="seconds"), "jour": jour, "points": pts}, open("points.json", "w", encoding="utf-8"), separators=(",", ":"))
    etat["referentiel"] = len(ref); etat["sections_localisees"] = len(pts); etat["erreurs"] = erreurs
    json.dump(etat, open("etat.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("référentiel :", len(ref), "points localisés ;", len(pts), "sections avec mesures et coordonnées (deux sens regroupés)")
    if not sites: raise SystemExit("Aucun point de mesure lu dans les fichiers XML (voir etat.json et le dossier brut)")


if __name__ == "__main__":
    main()
