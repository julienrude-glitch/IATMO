# -*- coding: utf-8 -*-
"""Quel Air : diagnostic des cartes d'AtmoSud (annuelles, journalières et horaires « AZUR Heure »).

Lancé à la main par la tâche GitHub « Diagnostic AtmoSud » (.github/workflows/atmosud_diag.yml).
Les cartes d'AtmoSud sont servies en OGC par le GeoServer https://geoservices.atmosud.org (licence ODbL d'après la
documentation de l'API « Prévisions de qualité de l'air ») ; l'API https://api.atmosud.org/prevision (jeton obligatoire, en-tête
Authorization ou paramètre token) donne les adresses des serveurs (/cartes/annuelles/url, /cartes/horaires/url,
/cartes/journalieres/url), la liste des cartes horaires (/cartes/horaires/liste) et les valeurs du modèle AZUR Heure en un point
(/cartes/horaires/point).

1. GeoServer, sans jeton : GetCapabilities WCS 1.0.0 et WMS 1.3.0 (racine /geoserver/ows, sinon /ows) ; couvertures du NO2
   en moyenne annuelle ; couches horaires (dimension temps : nombre d'heures, première et dernière, heures passées) ;
   DescribeCoverage et petit extrait (statistiques) d'une carte annuelle récente près de l'A7 à Marseille ; GetFeatureInfo d'une
   couche horaire à la première et à la dernière heure annoncées.
2. API, seulement si le secret ATMOSUD_CLE existe : les cinq routes « cartes » (réponses abrégées, jeton retiré).
Sortie (branche « analyses ») : atmosud/diagnostic.json et atmosud/LISEZMOI.txt (métadonnées et statistiques seulement).
"""
import datetime as dt
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

GEO = os.environ.get("ATMOSUD_GEO", "https://geoservices.atmosud.org")
API = os.environ.get("ATMOSUD_API", "https://api.atmosud.org/prevision")
CLE = (os.environ.get("ATMOSUD_CLE") or "").strip()
A7 = (5.3905, 43.3330)                         # A7 au nord de Marseille (lon, lat), point d'essai
MARSEILLE = (5.3728, 43.3049)
JOURNAL, NREQ, MAX_REQ = [], 0, 60


def masquer(t):
    t = "" if t is None else str(t)
    if CLE:
        for v in {CLE, urllib.parse.quote(CLE, safe="")}:
            t = t.replace(v, "***")
    return re.sub(r"(?i)(token=)[^&\"'<>\s]*", r"\1***", t)


def get(url, entetes=None, maxo=80_000_000):
    global NREQ
    if NREQ >= MAX_REQ:
        return 0, b"", "limite de requêtes"
    NREQ += 1
    t0 = time.time()
    st, data, msg = 0, b"", ""
    try:
        h = {"User-Agent": "QuelAir-diagnostic"}
        h.update(entetes or {})
        with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=90) as r:
            st, data = r.status, r.read(maxo)
    except urllib.error.HTTPError as e:
        st = e.code
        try:
            data = e.read(20000)
        except Exception:
            data = b""
    except Exception as e:
        msg = f"{type(e).__name__}: {e}"
    JOURNAL.append({"url": masquer(url)[:260], "statut": st, "octets": len(data), "duree_s": round(time.time() - t0, 2),
                    "message": masquer(msg)[:200]})
    return st, data, masquer(msg)


def loc(e):
    return e.tag.rsplit("}", 1)[-1] if isinstance(e.tag, str) else ""


def temps(txt):
    out = []
    for m in (txt or "").replace("\n", ",").split(","):
        m = m.strip()
        if not m:
            continue
        if "/" in m:
            a, b, *p = m.split("/")
            out += [a, b]
        else:
            out.append(m)
    def iso(x):
        try:
            d = dt.datetime.fromisoformat(x.strip().replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
        except ValueError:
            return None
    return sorted({d for d in map(iso, out) if d})


def geoserver(res):
    g = res["geoserver"] = {}
    base = None
    for chemin in ("/geoserver/ows", "/ows", "/geoserver/wms"):
        st, data, msg = get(f"{GEO}{chemin}?service=WMS&version=1.3.0&request=GetCapabilities")
        if st == 200 and b"Capabilities" in data[:5000]:
            base = GEO + chemin
            break
        g.setdefault("essais", []).append({"chemin": chemin, "statut": st, "message": msg[:200],
                                           "debut": masquer(data[:200].decode("utf-8", "replace"))})
    if not base:
        return
    g["base"] = base
    now = dt.datetime.now(dt.timezone.utc)
    couches, horaires = [], []
    try:
        racine = ET.fromstring(data)
        for lay in racine.iter():
            if loc(lay) != "Layer":
                continue
            nom = next((c.text for c in lay if loc(c) == "Name"), None)
            if not nom:
                continue
            couches.append(nom)
            for d in lay:
                if loc(d) == "Dimension" and (d.get("name") or "").lower() == "time":
                    ts = temps(d.text)
                    if ts:
                        horaires.append({"nom": nom, "heures": len(ts), "premiere": ts[0].strftime("%Y-%m-%dT%H:%M:%SZ"),
                                         "derniere": ts[-1].strftime("%Y-%m-%dT%H:%M:%SZ"),
                                         "passees": sum(1 for t in ts if t <= now), "defaut": d.get("default"),
                                         "brut": (d.text or "").strip()[:120]})
    except Exception as e:
        g["erreur_wms"] = f"{type(e).__name__}: {e}"
    g["wms_couches"] = len(couches)
    espaces = sorted({c.split(":")[0] for c in couches if ":" in c})
    g["espaces"] = espaces[:80]
    g["no2_annuel"] = [c for c in couches if re.search(r"no2", c, re.I) and re.search(r"moy|an|20\d\d", c, re.I)][:80]
    g["couches_avec_temps"] = horaires[:40]
    g["exemples"] = couches[:40]
    # WCS
    st, data, msg = get(f"{base}?service=WCS&version=1.0.0&request=GetCapabilities")
    cov = []
    if st == 200:
        try:
            cov = [next((c.text for c in e if loc(c) in ("name", "Name")), None)
                   for e in ET.fromstring(data).iter() if loc(e) == "CoverageOfferingBrief"]
            cov = [c for c in cov if c]
        except Exception as e:
            msg = f"XML : {e}"
    g["wcs"] = {"statut": st, "message": msg[:200], "couvertures": len(cov),
                "no2": [c for c in cov if re.search(r"no2", c, re.I)][:80]}
    # Carte annuelle récente : DescribeCoverage + extrait
    cand = sorted([c for c in cov if re.search(r"no2", c, re.I) and re.search(r"moy", c, re.I)],
                  key=lambda c: (re.findall(r"20\d\d", c) or ["0"])[-1])
    if cand:
        c = cand[-1]
        st, data, msg = get(f"{base}?service=WCS&version=1.0.0&request=DescribeCoverage&coverage={urllib.parse.quote(c)}")
        s = data[:300000].decode("utf-8", "replace")
        d = {"couverture": c, "statut": st, "srs": re.findall(r'srsName="([^"]+)"', s)[:3],
             "taille": re.findall(r"<gml:high>([^<]+)</gml:high>", s)[:1],
             "vecteurs": re.findall(r"<gml:offsetVector[^>]*>([^<]+)</gml:offsetVector>", s)[:2],
             "formats": re.findall(r"<(?:wcs:)?formats>([^<]+)</", s)[:10],
             "nulles": re.findall(r"<(?:wcs:)?singleValue>([^<]+)</", s)[:3],
             "temps": len(re.findall(r"timePosition", s))}
        try:
            from pyproj import Transformer
            import numpy as np
            import tifffile
            x, y = Transformer.from_crs("EPSG:4326", "EPSG:2154", always_xy=True).transform(*A7)
            p = {"service": "WCS", "version": "1.0.0", "request": "GetCoverage", "coverage": c, "crs": "EPSG:2154",
                 "bbox": f"{x - 220:.0f},{y - 220:.0f},{x + 220:.0f},{y + 220:.0f}", "width": "44", "height": "44",
                 "format": "GeoTIFF"}
            st, data, msg = get(f"{base}?" + urllib.parse.urlencode(p))
            d["extrait"] = {"statut": st, "octets": len(data), "message": msg[:200]}
            if st == 200 and data[:2] in (b"II", b"MM"):
                a = tifffile.imread(io.BytesIO(data)).astype(float)
                a = a[np.isfinite(a) & (a > -1) & (a < 1000)]
                d["extrait"]["min_mediane_max"] = [round(float(v), 1) for v in np.percentile(a, [0, 50, 100])] if a.size else None
            elif data:
                d["extrait"]["debut"] = data[:300].decode("utf-8", "replace")
        except Exception as e:
            d["extrait_erreur"] = f"{type(e).__name__}: {e}"[:200]
        g["annuelle"] = d
    # Couche horaire : GetFeatureInfo à la première et à la dernière heure
    h = next((x for x in horaires if re.search(r"no2", x["nom"], re.I)), horaires[0] if horaires else None)
    if h:
        out = {"couche": h["nom"]}
        for k in ("premiere", "derniere"):
            lon, lat = MARSEILLE
            e = 0.0005
            p = {"service": "WMS", "version": "1.3.0", "request": "GetFeatureInfo", "layers": h["nom"], "query_layers": h["nom"],
                 "styles": "", "crs": "EPSG:4326", "bbox": f"{lat - e},{lon - e},{lat + e},{lon + e}", "width": "11", "height": "11",
                 "i": "5", "j": "5", "info_format": "application/json", "time": h[k]}
            st, data, msg = get(f"{base}?" + urllib.parse.urlencode(p))
            v = None
            try:
                f = json.loads(data.decode("utf-8")).get("features") or []
                v = sorted((f[0].get("properties") or {}).keys()) if f else []
            except Exception:
                v = data[:200].decode("utf-8", "replace")
            out[k] = {"heure": h[k], "statut": st, "champs": v, "message": msg[:150]}
        g["horaire_point"] = out


def api(res):
    a = res["api"] = {"jeton": bool(CLE)}
    if not CLE:
        a["note"] = "Secret ATMOSUD_CLE absent : routes de l'API non essayées."
        return
    h = {"Authorization": CLE}
    now = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0)
    essais = [("annuelles_url", "/cartes/annuelles/url", {}), ("horaires_url", "/cartes/horaires/url", {}),
              ("journalieres_url", "/cartes/journalieres/url", {}),
              ("horaires_liste", "/cartes/horaires/liste", {"horaire_layers": now.strftime("%Y-%m-%dT%H:%M:%SZ")}),
              ("point_H-1_liste", "/cartes/horaires/point", {"x": MARSEILLE[0], "y": MARSEILLE[1], "polluant": "no2", "with_list": "true",
                                                              "datetime_echeance": (now - dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")}),
              ("point_H-30", "/cartes/horaires/point", {"x": MARSEILLE[0], "y": MARSEILLE[1], "polluant": "no2",
                                                        "datetime_echeance": (now - dt.timedelta(hours=30)).strftime("%Y-%m-%dT%H:%M:%SZ")}),
              ("point_H-30_jeton_en_parametre", "/cartes/horaires/point", {"x": MARSEILLE[0], "y": MARSEILLE[1], "polluant": "no2",
                                                        "datetime_echeance": (now - dt.timedelta(hours=30)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                                                        "token": CLE})]
    for nom, route, q in essais:
        url = API + route + ("?" + urllib.parse.urlencode(q) if q else "")
        st, data, msg = get(url, entetes=None if "token" in q else h)
        a[nom] = {"statut": st, "message": msg[:200], "reponse": masquer(data[:3000].decode("utf-8", "replace"))[:1500]}


def main():
    if len(sys.argv) < 2:
        print("usage : python atmosud_diag.py DOSSIER_ANALYSES")
        return 2
    res = {"lancement_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    for f in (geoserver, api):
        try:
            f(res)
        except Exception as e:
            res.setdefault("erreurs", []).append(masquer(f"{f.__name__} : {type(e).__name__}: {e}")[:300])
    res["requetes"] = JOURNAL
    texte = masquer(json.dumps(res, ensure_ascii=False, indent=1))
    if CLE and CLE in texte:
        print("::error::Le jeton figure encore dans un texte à publier : rien n'est écrit.")
        return 1
    d = os.path.join(sys.argv[1], "atmosud")
    os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "diagnostic.json"), "w", encoding="utf-8").write(texte)
    g = res.get("geoserver", {})
    L = ["Quel Air : diagnostic des cartes d'AtmoSud", f"Lancement : {res['lancement_utc']} (TU) ; {NREQ} requêtes.", "",
         f"GeoServer : base {g.get('base')} ; {g.get('wms_couches')} couches WMS ; espaces : {', '.join(g.get('espaces') or [])[:600]}",
         f"  essais : {json.dumps(g.get('essais'), ensure_ascii=False)[:600]}" if g.get("essais") else "",
         f"  NO2 annuel (WMS) : {', '.join(g.get('no2_annuel') or [])[:1500]}",
         f"  WCS : {json.dumps(g.get('wcs'), ensure_ascii=False)[:1800]}",
         f"  carte annuelle : {json.dumps(g.get('annuelle'), ensure_ascii=False)[:900]}",
         "  couches avec dimension temps :"] + \
        [f"    {h['nom']} : {h['heures']} heures, {h['premiere']} → {h['derniere']}, {h['passees']} passées, défaut {h['defaut']}"
         for h in g.get("couches_avec_temps") or []] + \
        [f"  point horaire : {json.dumps(g.get('horaire_point'), ensure_ascii=False)[:800]}",
         "", f"API : {json.dumps(res.get('api'), ensure_ascii=False)[:5000]}",
         f"Erreurs : {res.get('erreurs')}"]
    lis = "\n".join(x for x in L if x is not None) + "\n"
    open(os.path.join(d, "LISEZMOI.txt"), "w", encoding="utf-8", newline="\r\n").write(lis)
    print(lis)
    return 0


if __name__ == "__main__":
    sys.exit(main())
