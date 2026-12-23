# -*- coding: utf-8 -*-
"""Quel Air : diagnostic de l'API « cartes temps réel » d'Airparif (horAIR PREVI, GeoServer namek.airparif.fr).

Lancé par la tâche GitHub « Diagnostic de l'API Airparif » (.github/workflows/airparif_diag.yml), à la main.
La clé est lue dans la variable d'environnement AIRPARIF_CLE (secret GitHub du dépôt, saisi par Julien) ; elle n'est jamais
écrite : chaque texte enregistré ou affiché passe par masquer(), qui retire la clé et tout « authkey=… », et le script
s'arrête sans rien écrire si la clé figure encore dans un fichier à publier.

Ce qu'il fait (une trentaine de requêtes en tout) :
  1. GetCapabilities WMS 1.3.0 et WCS 1.0.0 : couches, emprises, systèmes de coordonnées, formats, dimension temps.
  2. DescribeCoverage de chaque couverture : grille native (taille, résolution), valeurs manquantes, formats, temps.
  3. Profondeur temporelle : premières et dernières heures annoncées, pas de temps, heures passées et futures par rapport
     à l'heure du lancement ; essais de lecture à H−1, H−24, H−72, première et dernière heure annoncées (GetFeatureInfo
     en JSON au centre de Paris : on note seulement si une valeur revient, pas la valeur).
  4. Petit extrait GetCoverage (environ 1 km × 1 km au centre de Paris, résolution native) pour chaque couche, à l'heure
     la plus proche du lancement : format reçu, taille de la grille, statistiques (minimum, médiane, maximum).
  5. API REST (api.airparif.fr, clé dans l'en-tête X-Api-Key ; ajout du 23/12) : droits de la clé (/key-info), historique
     horaire de 24 h au centre de Paris (/horair/historique), fuseau horaire de « datemax » (comparaison avec
     GetFeatureInfo, heures TU explicites), itinéraire de 100, 1 000 et 5 000 points au début de la fenêtre du WMS, de
     100 points 3 h avant et 1 h après (/horair/itineraire) : statuts, nombres de valeurs, messages et statistiques.

Sortie (dossier passé en argument, branche « analyses ») : airparif/diagnostic.json et airparif/LISEZMOI.txt.
Seules des métadonnées et des statistiques dérivées sont publiées, tant que les conditions d'utilisation d'Airparif ne
sont pas connues : aucune grille, aucune valeur ponctuelle, aucun document brut du serveur.
Variables facultatives : AIRPARIF_BASE (adresse du serveur, pour les essais), AIRPARIF_ESPACE (prev_horair).
"""
import datetime as dt
import io
import json
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

BASE = os.environ.get("AIRPARIF_BASE", "https://namek.airparif.fr/geoserver").rstrip("/")
ESPACE = os.environ.get("AIRPARIF_ESPACE", "prev_horair")
CLE = (os.environ.get("AIRPARIF_CLE") or "").strip()
REST = os.environ.get("AIRPARIF_REST", "https://api.airparif.fr").rstrip("/")
PARIS = (2.3470, 48.8590)          # Châtelet, centre de l'extrait
DEMI_COTE = 500.0                  # demi-côté de l'extrait, en mètres
MAX_REQ = 50                       # garde-fou sur le nombre de requêtes
JOURNAL = []                       # une ligne par requête (adresse masquée, statut, durée, taille)
NREQ = 0

NS = {"wms": "http://www.opengis.net/wms", "wcs": "http://www.opengis.net/wcs", "gml": "http://www.opengis.net/gml",
      "xlink": "http://www.w3.org/1999/xlink", "ows": "http://www.opengis.net/ows"}


def masquer(t):
    """Retire la clé et tout paramètre authkey d'un texte (aussi sous forme encodée)."""
    if t is None:
        return None
    t = str(t)
    if CLE:
        for v in {CLE, urllib.parse.quote(CLE, safe=""), urllib.parse.quote_plus(CLE)}:
            if v:
                t = t.replace(v, "***")
    return re.sub(r"(?i)(authkey(?:=|%3D))[^&\"'<>\s]*", r"\1***", t)


def appel(service, params, attendu="xml"):
    """Une requête au serveur ; rend (statut, type, octets, message) sans jamais lever d'exception."""
    global NREQ
    if NREQ >= MAX_REQ:
        return 0, "", b"", "limite de requêtes atteinte"
    NREQ += 1
    q = dict(params)
    q["authkey"] = CLE
    url = f"{BASE}/{ESPACE}/{service}?" + urllib.parse.urlencode(q)
    t0 = time.time()
    st, typ, data, msg = 0, "", b"", ""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "QuelAir-diagnostic (GitHub Actions)"})
        with urllib.request.urlopen(req, timeout=90) as r:
            st, typ, data = r.status, r.headers.get("Content-Type", ""), r.read(60_000_000)
    except urllib.error.HTTPError as e:
        st, typ = e.code, e.headers.get("Content-Type", "") if e.headers else ""
        try:
            data = e.read(200_000)
        except Exception:
            data = b""
    except Exception as e:  # réseau, délai
        msg = f"{type(e).__name__}: {e}"
    if data and (b"ServiceException" in data[:4000] or b"ExceptionReport" in data[:4000] or st >= 400):
        msg = (msg + " " + exception_texte(data)).strip()
    JOURNAL.append({"requete": masquer(f"{service} {params.get('request', '')} " +
                                       " ".join(f"{k}={v}" for k, v in params.items() if k not in ("service", "request"))),
                    "statut": st, "type": typ, "octets": len(data), "duree_s": round(time.time() - t0, 2),
                    "message": masquer(msg)[:400] if msg else ""})
    return st, typ, data, masquer(msg)


def exception_texte(data):
    try:
        s = data[:20000].decode("utf-8", "replace")
    except Exception:
        return ""
    m = re.findall(r"<(?:\w+:)?(?:ServiceException|ExceptionText)(?:\s[^>]*)?>(.*?)</", s, re.S)
    txt = " | ".join(x.strip() for x in m if x.strip()) if m else re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", txt).strip()[:400]


def xml(data):
    try:
        return ET.fromstring(data)
    except Exception:
        return None


def loc(e):
    return e.tag.rsplit("}", 1)[-1] if isinstance(e.tag, str) else ""


def enfants(e, nom):
    return [c for c in e.iter() if loc(c) == nom]


def texte(e, nom):
    for c in e:
        if loc(c) == nom:
            return (c.text or "").strip()
    return ""


def iso(t):
    t = t.strip().replace("Z", "+00:00")
    try:
        d = dt.datetime.fromisoformat(t)
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def duree_iso(p):
    """PT1H, P1D… en secondes (forme simple)."""
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", p.strip())
    if not m:
        return None
    j, h, mi, s = (int(x or 0) for x in m.groups())
    return ((j * 24 + h) * 60 + mi) * 60 + s or None


def temps_liste(txt):
    """Valeurs de la dimension temps : liste « t1,t2,… » ou intervalles « début/fin/pas »."""
    out = []
    for morceau in (txt or "").replace("\n", ",").split(","):
        morceau = morceau.strip()
        if not morceau:
            continue
        if "/" in morceau:
            a, b, *p = morceau.split("/")
            d0, d1, pas = iso(a), iso(b), duree_iso(p[0]) if p else None
            if d0 and d1 and pas:
                d = d0
                while d <= d1 and len(out) < 20000:
                    out.append(d)
                    d += dt.timedelta(seconds=pas)
            else:
                out += [x for x in (d0, d1) if x]
        else:
            d = iso(morceau)
            if d:
                out.append(d)
    return sorted(set(out))


def resume_temps(ts, maintenant):
    if not ts:
        return {"nombre": 0}
    pas = [int((b - a).total_seconds()) for a, b in zip(ts, ts[1:])]
    passees = [t for t in ts if t <= maintenant]
    futures = [t for t in ts if t > maintenant]
    f = lambda d: d.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    return {"nombre": len(ts), "premiere": f(ts[0]), "derniere": f(ts[-1]),
            "pas_s_median": int(statistics.median(pas)) if pas else None,
            "pas_s_min_max": [min(pas), max(pas)] if pas else None,
            "heures_passees": len(passees), "heures_futures": len(futures),
            "recul_h": round((maintenant - ts[0]).total_seconds() / 3600, 1),
            "horizon_h": round((ts[-1] - maintenant).total_seconds() / 3600, 1)}


def wms_capacites(res, maintenant):
    st, typ, data, msg = appel("wms", {"service": "WMS", "version": "1.3.0", "request": "GetCapabilities"})
    r = res["wms"] = {"statut": st, "type": typ, "message": msg}
    racine = xml(data) if st == 200 else None
    if racine is None:
        return []
    r["version"] = racine.get("version")
    req = next(iter(enfants(racine, "Request")), None)
    if req is not None:
        for op in ("GetMap", "GetFeatureInfo"):
            o = next((c for c in req if loc(c) == op), None)
            if o is not None:
                r[f"formats_{op}"] = [c.text for c in o if loc(c) == "Format"][:30]
    couches = []
    for lay in enfants(racine, "Layer"):
        nom = texte(lay, "Name")
        if not nom:
            continue
        c = {"nom": nom, "titre": texte(lay, "Title"), "requetable": lay.get("queryable")}
        crs = [x.text for x in lay if loc(x) in ("CRS", "SRS")]
        c["crs"] = crs[:12]
        bb = next((x for x in lay if loc(x) == "EX_GeographicBoundingBox"), None)
        if bb is not None:
            c["emprise_lonlat"] = [texte(bb, k) for k in ("westBoundLongitude", "southBoundLatitude",
                                                           "eastBoundLongitude", "northBoundLatitude")]
        for dim in [x for x in lay if loc(x) in ("Dimension", "Extent")]:
            if (dim.get("name") or "").lower() == "time":
                ts = temps_liste(dim.text)
                c["temps"] = resume_temps(ts, maintenant)
                c["temps"]["defaut"] = dim.get("default")
                c["temps"]["brut_debut"] = masquer((dim.text or "").strip()[:160])
                c["_ts"] = ts
        c["styles"] = [texte(s, "Name") for s in lay if loc(s) == "Style"][:5]
        couches.append(c)
    r["couches"] = [{k: v for k, v in c.items() if not k.startswith("_")} for c in couches]
    return couches


def wcs_capacites(res):
    st, typ, data, msg = appel("wcs", {"service": "WCS", "version": "1.0.0", "request": "GetCapabilities"})
    r = res["wcs"] = {"statut": st, "type": typ, "message": msg}
    racine = xml(data) if st == 200 else None
    if racine is None:
        return []
    noms = []
    for cob in enfants(racine, "CoverageOfferingBrief"):
        nom = texte(cob, "name")
        if nom:
            env = next(iter(enfants(cob, "lonLatEnvelope")), None)
            pos = [p.text for p in env if loc(p) == "pos"] if env is not None else []
            noms.append({"nom": nom, "titre": texte(cob, "label"), "emprise_lonlat": pos})
    r["couvertures"] = noms
    return [n["nom"] for n in noms]


def wcs_decrire(nom, maintenant):
    st, typ, data, msg = appel("wcs", {"service": "WCS", "version": "1.0.0", "request": "DescribeCoverage",
                                       "coverage": nom})
    d = {"statut": st, "message": msg}
    racine = xml(data) if st == 200 else None
    if racine is None:
        return d, []
    grille = next(iter(enfants(racine, "RectifiedGrid")), None)
    if grille is not None:
        d["srs_grille"] = grille.get("srsName")
        lim = next(iter(enfants(grille, "GridEnvelope")), None)
        if lim is not None:
            lo = [int(x) for x in texte(lim, "low").split()]
            hi = [int(x) for x in texte(lim, "high").split()]
            d["taille_px"] = [h - l + 1 for l, h in zip(lo, hi)]
        org = next(iter(enfants(grille, "origin")), None)
        if org is not None:
            d["origine"] = " ".join(p.text for p in org if loc(p) == "pos")
        d["vecteurs"] = [o.text for o in enfants(grille, "offsetVector")]
        try:
            v = [[float(x) for x in o.split()] for o in d["vecteurs"]]
            d["resolution"] = [round(abs(v[0][0]) or abs(v[0][1]), 3), round(abs(v[1][1]) or abs(v[1][0]), 3)]
        except Exception:
            pass
    env = next(iter(enfants(racine, "Envelope") + enfants(racine, "EnvelopeWithTimePeriod")), None)
    if env is not None:
        d["emprise"] = {"srs": env.get("srsName"), "pos": [p.text for p in env if loc(p) == "pos"]}
    ts = []
    for td in enfants(racine, "temporalDomain"):
        for p in td.iter():
            if loc(p) == "timePosition" and p.text:
                t = iso(p.text)
                if t:
                    ts.append(t)
            if loc(p) == "timePeriod":
                a, b, pas = texte(p, "beginPosition"), texte(p, "endPosition"), texte(p, "timeResolution")
                ts += temps_liste(f"{a}/{b}/{pas}" if pas else f"{a},{b}")
    ts = sorted(set(ts))
    d["temps"] = resume_temps(ts, maintenant)
    d["valeurs_manquantes"] = [n.text for n in enfants(racine, "singleValue")][:5]
    d["formats"] = [f.text for f in enfants(racine, "formats")][:20]
    d["crs_requete"] = [c.text for c in enfants(racine, "requestResponseCRSs")][:10] or \
                       [c.text for c in enfants(racine, "requestCRSs")][:10]
    d["crs_natif"] = [c.text for c in enfants(racine, "nativeCRSs")][:5]
    d["interpolations"] = [i.text for i in enfants(racine, "interpolationMethod")][:8]
    return d, ts


def proche(ts, maintenant):
    if not ts:
        return None
    passe = [t for t in ts if t <= maintenant]
    return passe[-1] if passe else ts[0]


def fmt_t(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def essai_point(couche, t):
    """GetFeatureInfo JSON au centre de Paris : rend (statut, valeur présente ?, champs, message)."""
    lon, lat = PARIS
    e = 0.0005
    p = {"service": "WMS", "version": "1.3.0", "request": "GetFeatureInfo", "layers": couche, "query_layers": couche,
         "styles": "", "crs": "EPSG:4326", "bbox": f"{lat - e},{lon - e},{lat + e},{lon + e}", "width": "11",
         "height": "11", "i": "5", "j": "5", "info_format": "application/json", "feature_count": "1"}
    if t is not None:
        p["time"] = fmt_t(t)
    st, typ, data, msg = appel("wms", p)
    champs, present = [], False
    if st == 200:
        try:
            j = json.loads(data.decode("utf-8"))
            f = (j.get("features") or [])
            if f:
                pr = f[0].get("properties") or {}
                champs = sorted(pr)[:10]
                present = any(isinstance(v, (int, float)) for v in pr.values())
        except Exception as ex:
            msg = (msg + f" réponse non JSON ({typ}) : {type(ex).__name__}").strip()
    return {"statut": st, "valeur_presente": present, "champs": champs, "type": typ, "message": msg[:300]}


def valeur_point(couche, t, lon, lat):
    """Valeur GetFeatureInfo en un point à l'heure t (usage interne : seule la comparaison est publiée)."""
    e = 0.0005
    p = {"service": "WMS", "version": "1.3.0", "request": "GetFeatureInfo", "layers": couche, "query_layers": couche,
         "styles": "", "crs": "EPSG:4326", "bbox": f"{lat - e},{lon - e},{lat + e},{lon + e}", "width": "11",
         "height": "11", "i": "5", "j": "5", "info_format": "application/json", "feature_count": "1",
         "time": fmt_t(t)}
    st, typ, data, msg = appel("wms", p)
    if st != 200:
        return None
    try:
        f = json.loads(data.decode("utf-8")).get("features") or []
        v = (f[0].get("properties") or {}).get("GRAY_INDEX") if f else None
        return float(v) if isinstance(v, (int, float)) else None
    except Exception:
        return None


def extrait(nom, desc, t):
    """GetCoverage d'environ 1 km × 1 km au centre de Paris ; rend des statistiques seulement."""
    out = {"heure": fmt_t(t) if t else None}
    try:
        from pyproj import Transformer
    except Exception:
        out["message"] = "pyproj absent"
        return out
    srs = (desc.get("srs_grille") or "EPSG:27572")
    m = re.search(r"(\d{4,5})\s*$", srs)
    code = f"EPSG:{m.group(1)}" if m else "EPSG:27572"
    x, y = Transformer.from_crs("EPSG:4326", code, always_xy=True).transform(*PARIS)
    res = (desc.get("resolution") or [12.5, 12.5])[0] or 12.5
    n = max(4, min(400, int(round(2 * DEMI_COTE / res))))
    formats = desc.get("formats") or []
    fmt = next((f for f in formats if f and f.lower() in ("geotiff", "image/tiff", "tiff", "image/geotiff")), None) \
        or next((f for f in formats if f and "tif" in f.lower()), None) or "GeoTIFF"
    p = {"service": "WCS", "version": "1.0.0", "request": "GetCoverage", "coverage": nom, "crs": code,
         "bbox": f"{x - DEMI_COTE:.1f},{y - DEMI_COTE:.1f},{x + DEMI_COTE:.1f},{y + DEMI_COTE:.1f}",
         "width": str(n), "height": str(n), "format": fmt}
    if t is not None:
        p["time"] = fmt_t(t)
    st, typ, data, msg = appel("wcs", p)
    out.update({"statut": st, "format_demande": fmt, "type": typ, "octets": len(data), "crs": code,
                "message": msg[:300]})
    if st != 200 or not data or b"Exception" in data[:2000]:
        return out
    try:
        import numpy as np
        import tifffile
        with tifffile.TiffFile(io.BytesIO(data)) as tf:
            pg = tf.pages[0]
            a = pg.asarray().astype("float64")
            nd = None
            tag = pg.tags.get("GDAL_NODATA") or pg.tags.get(42113)
            if tag is not None:
                try:
                    nd = float(str(tag.value).strip("\x00 "))
                except ValueError:
                    nd = None
            out["dtype"] = str(pg.dtype)
            out["taille_px"] = list(a.shape)
            out["valeur_manquante_tiff"] = nd
        v = a[np.isfinite(a)]
        if nd is not None:
            v = v[v != nd]
        manq = [float(x) for x in (desc.get("valeurs_manquantes") or []) if re.fullmatch(r"-?[\d.eE+]+", str(x))]
        for mv in manq:
            v = v[v != mv]
        out["mailles_valides"] = int(v.size)
        if v.size:
            q = np.percentile(v, [0, 50, 100])
            out["min_mediane_max"] = [round(float(z), 2) for z in q]
            out["valeurs_distinctes"] = int(np.unique(v).size)
    except Exception as ex:
        out["message"] = (out["message"] + f" lecture impossible : {type(ex).__name__}: {ex}").strip()[:300]
    return out


def appel_rest(chemin, corps=None):
    """API REST d'Airparif (clé dans l'en-tête X-Api-Key) : rend (statut, objet JSON ou None, message)."""
    global NREQ
    if NREQ >= MAX_REQ:
        return 0, None, "limite de requêtes atteinte"
    NREQ += 1
    t0 = time.time()
    st, j, msg, n = 0, None, "", 0
    try:
        data = json.dumps(corps).encode("utf-8") if corps is not None else None
        req = urllib.request.Request(REST + chemin, data=data, method="POST" if data else "GET",
                                     headers={"X-Api-Key": CLE, "Accept": "application/json",
                                              "Content-Type": "application/json",
                                              "User-Agent": "QuelAir-diagnostic (GitHub Actions)"})
        with urllib.request.urlopen(req, timeout=90) as r:
            st, raw = r.status, r.read(20_000_000)
    except urllib.error.HTTPError as e:
        st = e.code
        try:
            raw = e.read(200_000)
        except Exception:
            raw = b""
    except Exception as e:
        raw, msg = b"", f"{type(e).__name__}: {e}"
    n = len(raw)
    if raw:
        try:
            j = json.loads(raw.decode("utf-8"))
        except Exception:
            msg = (msg + " " + re.sub(r"\s+", " ", raw[:300].decode("utf-8", "replace"))).strip()
    if st >= 400 and isinstance(j, dict):
        msg = (msg + " " + json.dumps(j, ensure_ascii=False)[:300]).strip()
    JOURNAL.append({"requete": f"REST {'POST' if corps is not None else 'GET'} {chemin}"
                               + (f" ({len(json.dumps(corps))} o)" if corps is not None else ""),
                    "statut": st, "type": "", "octets": n, "duree_s": round(time.time() - t0, 2),
                    "message": masquer(msg)[:400]})
    return st, j, masquer(msg)


def nombres(x):
    """Toutes les valeurs numériques d'un objet JSON (listes et dictionnaires imbriqués)."""
    if isinstance(x, bool) or x is None:
        return []
    if isinstance(x, (int, float)):
        return [float(x)]
    if isinstance(x, dict):
        return [v for y in x.values() for v in nombres(y)]
    if isinstance(x, list):
        return [v for y in x for v in nombres(y)]
    return []


def stats(v):
    if not v:
        return None
    s = sorted(v)
    return [round(s[0], 2), round(statistics.median(s), 2), round(s[-1], 2)]


def rest_essais(res, maintenant):
    """API REST : droits de la clé, historique horaire en un point, itinéraire (limites). Comptes et statistiques seulement."""
    out = {"serveur": REST}
    st, j, msg = appel_rest("/key-info")
    out["key_info"] = {"statut": st, "message": msg[:300]}
    if isinstance(j, dict):
        out["key_info"].update({"expiration": masquer(j.get("expiration")), "droits": masquer(j.get("droits"))})
    h0 = maintenant.replace(minute=0, second=0, microsecond=0)
    pol = ["indice", "no2", "o3", "pm10", "pm25"]
    for nom, fin in (("historique_24h_tu", h0 - dt.timedelta(hours=1)),
                     ("historique_24h_heure_en_cours", h0)):
        corps = {"polluants": pol, "longitude": PARIS[0], "latitude": PARIS[1],
                 "datemax": fin.strftime("%Y-%m-%dT%H:%M:%S"), "heures": 24}
        st, j, msg = appel_rest("/horair/historique", corps)
        e = {"statut": st, "datemax_envoye": corps["datemax"], "message": msg[:300]}
        if isinstance(j, dict):
            vals = j.get("valeurs") or {}
            e["datemax_rendu"] = j.get("datemax")
            e["heures_rendues"] = j.get("heures")
            e["messages"] = j.get("messages")
            e["valeurs_par_polluant"] = {k: len(v) if isinstance(v, list) else None for k, v in vals.items()} \
                if isinstance(vals, dict) else None
            e["non_nulles_par_polluant"] = {k: sum(1 for x in v if isinstance(x, (int, float))) if isinstance(v, list)
                                            else None for k, v in vals.items()} if isinstance(vals, dict) else None
            e["min_mediane_max_no2"] = stats(nombres(vals.get("no2"))) if isinstance(vals, dict) else None
        out[nom] = e
        if st != 200:
            break
    # Fuseau horaire de datemax : comparaison avec GetFeatureInfo (heures TU explicites) aux deux premières heures
    # de la fenêtre du WMS ; seules les correspondances sont publiées.
    ts = res.get("_ts") or []
    if len(ts) >= 2 and ts[0] <= maintenant:
        t0, t1 = ts[0], ts[1]
        g = [valeur_point("NO2", t, *PARIS) for t in (t0, t1)]
        corps = {"polluants": ["no2"], "longitude": PARIS[0], "latitude": PARIS[1],
                 "datemax": t1.strftime("%Y-%m-%dT%H:%M:%S"), "heures": 4}
        st, j, msg = appel_rest("/horair/historique", corps)
        f = {"statut": st, "datemax_envoye": corps["datemax"], "gfi_trouve": [x is not None for x in g],
             "message": msg[:200]}
        v = (j or {}).get("valeurs", {}).get("no2") if isinstance(j, dict) and isinstance(j.get("valeurs"), dict) else None
        if isinstance(v, list) and all(x is not None for x in g):
            f["valeurs_rendues"] = len(v)
            proches = lambda a, b: a is not None and b is not None and abs(a - b) <= 0.05
            hyp = {}
            for sens, w in (("ordre_chronologique", v), ("ordre_inverse", v[::-1])):
                if len(w) >= 2:
                    # datemax en TU : dernière valeur = GFI(t1), avant-dernière = GFI(t0)
                    hyp[sens + " / datemax en TU"] = proches(w[-1], g[1]) and proches(w[-2], g[0])
                    # datemax à l'heure de Paris (TU + 1 h en hiver) : dernière valeur = GFI(t0)
                    hyp[sens + " / datemax à l'heure de Paris"] = proches(w[-1], g[0])
            f["correspondances"] = hyp
        out["fuseau_datemax"] = f
    # Itinéraire à l'heure de début de la fenêtre et 3 h avant (même journée) ; limites du nombre de points
    def ligne(n):
        return [[round(2.22 + 0.25 * k / max(1, n - 1), 5), 48.8566] for k in range(n)]
    base = ts[0] if ts else h0
    cas = [("itineraire_100pts_debut_fenetre", 100, 0), ("itineraire_1000pts_debut_fenetre", 1000, 0),
           ("itineraire_5000pts_debut_fenetre", 5000, 0), ("itineraire_100pts_moins_3h", 100, 3),
           ("itineraire_100pts_plus_1h", 100, -1)]
    for nom, n, recul in cas:
        t = base - dt.timedelta(hours=recul)
        corps = {"polluants": ["no2", "pm10"], "itineraires": [{"date": t.strftime("%Y-%m-%dT%H:%M:%S"),
                                                                 "longlats": ligne(n)}]}
        st, j, msg = appel_rest("/horair/itineraire", corps)
        e = {"statut": st, "points": n, "date_envoyee": corps["itineraires"][0]["date"], "message": msg[:300]}
        if isinstance(j, dict):
            its = j.get("itineraires") or []
            e["itineraires_rendus"] = len(its)
            if its and isinstance(its[0], dict):
                r0 = its[0]
                e["date_requise_rendue"] = r0.get("dateRequise")
                e["messages"] = r0.get("messages")
                rs = r0.get("resultats") or []
                e["resultats"] = [{"polluant": x.get("polluant"), "date": x.get("date"),
                                   "valeurs": len(x.get("valeurs") or []) if isinstance(x.get("valeurs"), list) else None,
                                   "min_mediane_max": stats(nombres(x.get("valeurs"))), "message": x.get("message")}
                                  for x in rs[:4] if isinstance(x, dict)]
        out[nom] = e
    res["rest"] = out


def main():
    if len(sys.argv) < 2:
        print("usage : python airparif_diag.py DOSSIER_ANALYSES")
        return 2
    if not CLE:
        print("::error::Secret AIRPARIF_CLE absent ou vide : Settings > Secrets and variables > Actions, "
              "New repository secret, nom AIRPARIF_CLE.")
        return 1
    dossier = os.path.join(sys.argv[1], "airparif")
    os.makedirs(dossier, exist_ok=True)
    maintenant = dt.datetime.now(dt.timezone.utc)
    res = {"lancement_utc": maintenant.strftime("%Y-%m-%dT%H:%M:%SZ"), "serveur": BASE, "espace": ESPACE,
           "note": "Métadonnées et statistiques dérivées seulement ; clé retirée de tous les textes."}

    couches = wms_capacites(res, maintenant)
    noms_wcs = wcs_capacites(res)

    res["couvertures"] = {}
    ts_par = {}
    for nom in noms_wcs[:8]:
        d, ts = wcs_decrire(nom, maintenant)
        res["couvertures"][nom] = d
        ts_par[nom] = ts
    # Heures : celles du WCS, sinon celles du WMS
    for c in couches:
        for nom in noms_wcs:
            if nom.split(":")[-1] == c["nom"].split(":")[-1] and not ts_par.get(nom):
                ts_par[nom] = c.get("_ts") or []

    # Profondeur temporelle : essais de lecture ponctuelle sur la couche NO2 (sinon la première)
    ref = next((c for c in couches if c["nom"].split(":")[-1].upper() == "NO2"), couches[0] if couches else None)
    essais = {}
    if ref is not None:
        ts = ref.get("_ts") or next((v for k, v in ts_par.items() if k.split(":")[-1].upper() == "NO2"), [])
        h0 = maintenant.replace(minute=0, second=0, microsecond=0)
        cas = [("sans_temps", None), ("h_moins_1", h0 - dt.timedelta(hours=1)), ("h_moins_24", h0 - dt.timedelta(hours=24)),
               ("h_moins_72", h0 - dt.timedelta(hours=72)), ("h_plus_24", h0 + dt.timedelta(hours=24))]
        if ts:
            cas += [("premiere_annoncee", ts[0]), ("derniere_annoncee", ts[-1])]
        for k, t in cas:
            e = essai_point(ref["nom"], t)
            e["heure"] = fmt_t(t) if t else None
            essais[k] = e
        res["essais_temps_couche"] = ref["nom"]
    res["essais_temps"] = essais

    # Extraits GetCoverage, une couche après l'autre
    res["extraits"] = {}
    for nom, d in res["couvertures"].items():
        if d.get("statut") != 200:
            continue
        t = proche(ts_par.get(nom) or [], maintenant)
        res["extraits"][nom] = extrait(nom, d, t)

    res["_ts"] = (ref.get("_ts") if ref is not None else None) or []
    try:
        rest_essais(res, maintenant)
    except Exception as e:
        res["rest"] = {"erreur": masquer(f"{type(e).__name__}: {e}")[:300]}

    res.pop("_ts", None)
    res["requetes"] = JOURNAL
    res["nombre_requetes"] = NREQ

    texte_json = masquer(json.dumps(res, ensure_ascii=False, indent=1))
    lis = lisezmoi(res)
    for t in (texte_json, lis):
        if CLE and CLE in t:
            print("::error::La clé figure encore dans un texte à publier : rien n'est écrit.")
            return 1
    with open(os.path.join(dossier, "diagnostic.json"), "w", encoding="utf-8") as f:
        f.write(texte_json)
    with open(os.path.join(dossier, "LISEZMOI.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(lis)
    print(lis)
    som = os.environ.get("GITHUB_STEP_SUMMARY")
    if som:
        with open(som, "a", encoding="utf-8") as f:
            f.write("```\n" + lis + "\n```\n")
    ok = res.get("wms", {}).get("statut") == 200 or res.get("wcs", {}).get("statut") == 200
    return 0 if ok else 1


def lisezmoi(res):
    L = ["Quel Air : diagnostic de l'API cartes temps réel d'Airparif (horAIR PREVI)",
         f"Lancement : {res['lancement_utc']} (TU) ; serveur {res['serveur']}/{res['espace']} ; {res.get('nombre_requetes', 0)} requêtes.",
         "Métadonnées et statistiques dérivées seulement ; clé retirée. Détail : diagnostic.json.", ""]
    w, c = res.get("wms", {}), res.get("wcs", {})
    L.append(f"WMS GetCapabilities : statut {w.get('statut')} {w.get('message') or ''}".rstrip())
    for co in w.get("couches", []):
        t = co.get("temps") or {}
        L.append(f"  {co['nom']} : {t.get('nombre', 0)} heures annoncées"
                 + (f", de {t.get('premiere')} à {t.get('derniere')}, pas {t.get('pas_s_median')} s, "
                    f"{t.get('heures_passees')} passées / {t.get('heures_futures')} futures" if t.get("nombre") else ""))
    L.append(f"WCS GetCapabilities : statut {c.get('statut')} {c.get('message') or ''}".rstrip())
    for nom, d in res.get("couvertures", {}).items():
        t = d.get("temps") or {}
        L.append(f"  {nom} : DescribeCoverage {d.get('statut')}, grille {d.get('taille_px')} px, résolution "
                 f"{d.get('resolution')} ({d.get('srs_grille')}), formats {', '.join(f for f in d.get('formats', []) if f)[:120]}, "
                 f"{t.get('nombre', 0)} heures"
                 + (f" ({t.get('premiere')} → {t.get('derniere')})" if t.get("nombre") else ""))
    if res.get("essais_temps"):
        L.append(f"Lecture ponctuelle au centre de Paris ({res.get('essais_temps_couche')}) :")
        for k, e in res["essais_temps"].items():
            L.append(f"  {k} ({e.get('heure') or 'heure par défaut'}) : statut {e['statut']}, valeur "
                     f"{'présente' if e['valeur_presente'] else 'absente'} {e.get('message') or ''}".rstrip())
    if res.get("extraits"):
        L.append("Extraits GetCoverage (environ 1 km × 1 km, centre de Paris) :")
        for nom, x in res["extraits"].items():
            L.append(f"  {nom} à {x.get('heure')} : statut {x.get('statut')}, {x.get('type')}, {x.get('octets')} octets, "
                     f"{x.get('taille_px')} px, min/médiane/max {x.get('min_mediane_max')} {x.get('message') or ''}".rstrip())
    r = res.get("rest") or {}
    if r:
        L.append(f"API REST ({r.get('serveur')}) :")
        for k, e in r.items():
            if isinstance(e, dict):
                det = {x: e[x] for x in ("expiration", "droits", "datemax_rendu", "heures_rendues", "messages",
                                         "non_nulles_par_polluant", "min_mediane_max_no2", "itineraires_rendus",
                                         "date_requise_rendue", "resultats", "gfi_trouve", "valeurs_rendues", "correspondances") if e.get(x) not in (None, [], {})}
                L.append(f"  {k} : statut {e.get('statut')} {e.get('message') or ''} {json.dumps(det, ensure_ascii=False)[:600]}".rstrip())
            elif k == "erreur":
                L.append(f"  erreur : {e}")
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    sys.exit(main())
