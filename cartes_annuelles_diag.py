# -*- coding: utf-8 -*-
"""Quel Air : diagnostic des cartes annuelles modélisées publiées par des AASQA (où lire des valeurs, pas seulement des couleurs).

Lancé à la main par la tâche GitHub « Diagnostic des cartes annuelles (AASQA) » (.github/workflows/cartes_annuelles_diag.yml).
But : préparer la comparaison des profils annuels de NO2 en travers des grands axes (0 à ±200 m) avec l'incrément routier
annuel de Quel Air, hors d'Île-de-France (Toulouse, Montpellier, Nîmes, Perpignan, Lyon, Marseille, Nice).
Aucune clé. Publie seulement des métadonnées (types de services, capacités, champs, légendes, emprises) et, quand un service
rend des valeurs, quelques statistiques de contrôle en un point (pas de grille).

1. Atmo Occitanie (organisation ArcGIS 7Sr9Ek9c1QTKmbwr, licence CC BY-SA d'après l'élément ArcGIS) :
   - répertoires des services publics : tuiles (tiles.arcgis.com), entités (services9.arcgis.com), images tuilées
     (tiledimageservices9.arcgis.com) ; services dont le nom contient « mod_ » ;
   - application « Historique des Modélisations Urbaines » (élément 5b8e7f946d6c46da818e4ed16ef48124) : cartes web
     référencées, puis couches de deux cartes web (Toulouse NO2 2024 et 2025) ;
   - pour un service de chaque type trouvé : description (?f=json), légende des tuiles, champs des entités, type de pixel
     des images, et essai de lecture d'une valeur près du périphérique de Toulouse.
2. Atmo Auvergne-Rhône-Alpes : GeoServer sig.atmo-auvergnerhonealpes.fr (WMS et WCS GetCapabilities ; couches « mod_ »
   de 2022 à 2025 avec NO2) ; application « Cartes annuelles 2023 » (élément 99a32efdf20c451f85d03d0573eb3e7b).
3. data.gouv.fr (API publique) : ressources (adresse, format) des jeux « Cartes annuelles 2023 » (Atmo AURA),
   « Modélisation annuelle de dioxyde d'azote (NO₂) en 2024 - Moyenne annuelle » (AtmoSud) et « Historique des
   Modélisations Urbaines » (Atmo Occitanie).
Sortie (dossier passé en argument, branche « analyses ») : cartes_annuelles/diagnostic.json et cartes_annuelles/LISEZMOI.txt.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

ORG = "7Sr9Ek9c1QTKmbwr"
APP_OCC = "5b8e7f946d6c46da818e4ed16ef48124"
APP_AURA = "99a32efdf20c451f85d03d0573eb3e7b"
TOULOUSE_PERIPH = (1.4675, 43.6265)          # périphérique sud de Toulouse (lon, lat), point d'essai
LYON_PERIPH = (4.8920, 45.7930)              # boulevard périphérique nord de Lyon, point d'essai
GEOSERVER_AURA = "https://sig.atmo-auvergnerhonealpes.fr/geoserver"
DATAGOUV = ["cartes-annuelles-2023", "modelisation-annuelle-de-dioxyde-dazote-no2-en-2024-moyenne-annuelle",
            "historique-des-modelisations-urbaines-sur-les-agglomerations-de-toulouse-et-montpellier"]
JOURNAL, NREQ, MAX_REQ = [], 0, 90


def get(url, attendu="json", maxo=30_000_000):
    """Requête GET ; rend (statut, objet JSON ou octets, message) sans lever d'exception."""
    global NREQ
    if NREQ >= MAX_REQ:
        return 0, None, "limite de requêtes"
    NREQ += 1
    t0 = time.time()
    st, data, msg = 0, b"", ""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "QuelAir-diagnostic"}), timeout=60) as r:
            st, data = r.status, r.read(maxo)
    except urllib.error.HTTPError as e:
        st = e.code
        try:
            data = e.read(20000)
        except Exception:
            data = b""
    except Exception as e:
        msg = f"{type(e).__name__}: {e}"
    JOURNAL.append({"url": url[:300], "statut": st, "octets": len(data), "duree_s": round(time.time() - t0, 2),
                    "message": msg[:200]})
    if attendu == "json" and data:
        try:
            j = json.loads(data.decode("utf-8", "replace"))
            if isinstance(j, dict) and "error" in j:
                return st, j, json.dumps(j["error"], ensure_ascii=False)[:300]
            return st, j, msg
        except Exception:
            return st, None, (msg + " réponse non JSON : " + data[:200].decode("utf-8", "replace")).strip()
    return st, data, msg


def repertoire(base):
    """Services publics d'un répertoire ArcGIS (nom, type), dossiers compris."""
    st, j, msg = get(base + "?f=json")
    out = {"statut": st, "message": msg}
    if isinstance(j, dict):
        svc = [{"nom": s.get("name"), "type": s.get("type"), "url": s.get("url")} for s in j.get("services") or []]
        for d in (j.get("folders") or [])[:10]:
            st2, j2, _ = get(f"{base}/{d}?f=json")
            if isinstance(j2, dict):
                svc += [{"nom": s.get("name"), "type": s.get("type"), "url": s.get("url")} for s in j2.get("services") or []]
        out["total"] = len(svc)
        out["mod"] = [s for s in svc if s["nom"] and "mod" in s["nom"].lower()]
        out["autres_exemples"] = [s["nom"] for s in svc if s not in out["mod"]][:40]
    return out


def resume_service(url, typ):
    st, j, msg = get(url + "?f=json")
    r = {"url": url, "type": typ, "statut": st, "message": msg}
    if not isinstance(j, dict):
        return r
    for k in ("serviceDescription", "description", "copyrightText", "capabilities", "singleFusedMapCache",
              "tileInfo", "pixelType", "bandCount", "minValues", "maxValues", "geometryType", "maxRecordCount",
              "supportedQueryFormats", "currentVersion", "spatialReference", "fullExtent", "extent", "pixelSizeX",
              "pixelSizeY", "units", "layers"):
        if k in j:
            v = j[k]
            if k == "tileInfo" and isinstance(v, dict):
                v = {"rows": v.get("rows"), "format": v.get("format"),
                     "lods": [(l.get("level"), round(l.get("resolution", 0), 3)) for l in (v.get("lods") or [])][-6:]}
            if k == "layers" and isinstance(v, list):
                v = [{"id": l.get("id"), "name": l.get("name")} for l in v[:10]]
            if isinstance(v, str):
                v = re.sub(r"<[^>]+>", " ", v)[:400]
            r[k] = v
    return r


def essais_occitanie(res):
    occ = res["occitanie"] = {}
    occ["tuiles"] = repertoire(f"https://tiles.arcgis.com/tiles/{ORG}/arcgis/rest/services")
    occ["entites"] = repertoire(f"https://services9.arcgis.com/{ORG}/arcgis/rest/services")
    occ["images"] = repertoire(f"https://tiledimageservices9.arcgis.com/{ORG}/arcgis/rest/services")
    # Application et cartes web
    st, j, msg = get(f"https://www.arcgis.com/sharing/rest/content/items/{APP_OCC}/data?f=json")
    cartes = []
    if isinstance(j, dict):
        for k, ds in (j.get("dataSources") or {}).items():
            cartes.append({"libelle": ds.get("label") or ds.get("sourceLabel"), "type": ds.get("type"),
                           "element": ds.get("itemId")})
    occ["application"] = {"statut": st, "message": msg, "cartes_web": len(cartes),
                          "libelles": sorted({c["libelle"] for c in cartes if c["libelle"]})}
    couches = []
    for c in cartes:
        lib = (c["libelle"] or "").lower()
        if c["element"] and "toulouse" in lib and "no2" in lib and ("2024" in lib or "2025" in lib):
            st, w, msg = get(f"https://www.arcgis.com/sharing/rest/content/items/{c['element']}/data?f=json")
            if isinstance(w, dict):
                for ol in w.get("operationalLayers") or []:
                    couches.append({"carte": c["libelle"], "titre": ol.get("title"), "layerType": ol.get("layerType"),
                                    "url": ol.get("url"), "element": ol.get("itemId")})
            st, it, _ = get(f"https://www.arcgis.com/sharing/rest/content/items/{c['element']}?f=json")
            if isinstance(it, dict):
                couches.append({"carte": c["libelle"], "licence_element": re.sub(r"<[^>]+>", " ", it.get("licenseInfo") or "")[:300]})
    occ["couches_toulouse_no2"] = couches
    # Un service de chaque type, en priorité Toulouse NO2 le plus récent
    def choisir(liste):
        L = [s for s in liste if s.get("nom") and "toulouse" in s["nom"].lower() and "no2" in s["nom"].lower()]
        L = sorted(L, key=lambda s: s["nom"])
        return (L or liste)[-1] if (L or liste) else None
    detail = []
    for cle, base, suffixe in (("tuiles", f"https://tiles.arcgis.com/tiles/{ORG}/arcgis/rest/services", "MapServer"),
                               ("entites", f"https://services9.arcgis.com/{ORG}/arcgis/rest/services", "FeatureServer"),
                               ("images", f"https://tiledimageservices9.arcgis.com/{ORG}/arcgis/rest/services", "ImageServer")):
        s = choisir(occ[cle].get("mod") or [])
        if not s:
            continue
        url = s.get("url") or f"{base}/{s['nom']}/{s.get('type') or suffixe}"
        d = resume_service(url, s.get("type"))
        x, y = TOULOUSE_PERIPH
        geom = urllib.parse.quote(json.dumps({"x": x, "y": y, "spatialReference": {"wkid": 4326}}))
        if (s.get("type") or suffixe) == "MapServer":
            st, lg, msg = get(url + "/legend?f=json")
            if isinstance(lg, dict):
                d["legende"] = [{"couche": l.get("layerName"),
                                 "classes": [e.get("label") for e in (l.get("legend") or [])][:30]} for l in lg.get("layers") or []][:3]
            st, idf, msg = get(url + f"/identify?f=json&geometry={geom}&geometryType=esriGeometryPoint&sr=4326"
                                     "&tolerance=1&mapExtent=1.4,43.6,1.5,43.7&imageDisplay=400,400,96&returnGeometry=false")
            d["identify"] = {"statut": st, "message": msg, "resultats": len((idf or {}).get("results") or []) if isinstance(idf, dict) else None,
                             "attributs": sorted(((idf or {}).get("results") or [{}])[0].get("attributes", {}).keys())[:12] if isinstance(idf, dict) and (idf.get("results")) else None}
        if (s.get("type") or suffixe) == "FeatureServer":
            st, ly, msg = get(url + "/0?f=json")
            if isinstance(ly, dict):
                d["couche0"] = {"nom": ly.get("name"), "geometryType": ly.get("geometryType"),
                                "champs": [(f.get("name"), f.get("type")) for f in (ly.get("fields") or [])][:20],
                                "maxRecordCount": ly.get("maxRecordCount")}
            st, q, msg = get(url + f"/0/query?f=json&geometry={geom}&geometryType=esriGeometryPoint&inSR=4326"
                                   "&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=false&resultRecordCount=3")
            if isinstance(q, dict):
                f = q.get("features") or []
                d["requete_point"] = {"statut": st, "objets": len(f), "message": msg,
                                      "attributs": f[0].get("attributes") if f else None}
            st, n, msg = get(url + "/0/query?f=json&where=1%3D1&returnCountOnly=true")
            if isinstance(n, dict):
                d["nombre_objets"] = n.get("count")
        if (s.get("type") or suffixe) == "ImageServer":
            st, idf, msg = get(url + f"/identify?f=json&geometry={geom}&geometryType=esriGeometryPoint&returnGeometry=false"
                                     "&returnCatalogItems=false")
            d["identify"] = {"statut": st, "message": msg, "valeur": (idf or {}).get("value") if isinstance(idf, dict) else None}
        detail.append(d)
    occ["services_detail"] = detail


def essais_aura(res):
    au = res["aura"] = {}
    for svc, ver in (("wcs", "1.0.0"), ("wms", "1.3.0")):
        st, data, msg = get(f"{GEOSERVER_AURA}/ows?service={svc.upper()}&version={ver}&request=GetCapabilities",
                            attendu="xml", maxo=60_000_000)
        noms = []
        if st == 200 and data:
            try:
                racine = ET.fromstring(data)
                for e in racine.iter():
                    tag = e.tag.rsplit("}", 1)[-1]
                    if (svc == "wcs" and tag == "CoverageOfferingBrief") or (svc == "wms" and tag == "Layer"):
                        n = next((c.text for c in e if c.tag.rsplit("}", 1)[-1] in ("name", "Name")), None)
                        if n:
                            noms.append(n)
            except Exception as ex:
                msg = (msg + f" XML illisible : {ex}").strip()
        sel = [n for n in noms if re.search(r"20(2[2-5])", n) and re.search(r"no2", n, re.I)]
        au[svc] = {"statut": st, "message": msg[:300], "couches": len(noms), "no2_2022_2025": sel[:60],
                   "exemples": noms[:25]}
    cov = next((n for n in au["wcs"]["no2_2022_2025"] if "moyan" in n.lower() or "moy" in n.lower()), None) \
        or (au["wcs"]["no2_2022_2025"][-1] if au["wcs"]["no2_2022_2025"] else None)
    if cov:
        st, data, msg = get(f"{GEOSERVER_AURA}/ows?service=WCS&version=1.0.0&request=DescribeCoverage&coverage={urllib.parse.quote(cov)}",
                            attendu="xml")
        d = {"couverture": cov, "statut": st, "message": msg[:200]}
        if st == 200 and data:
            s = data[:200000].decode("utf-8", "replace")
            d["srs"] = re.findall(r'srsName="([^"]+)"', s)[:3]
            d["limites"] = re.findall(r"<gml:high>([^<]+)</gml:high>", s)[:1]
            d["vecteurs"] = re.findall(r"<gml:offsetVector[^>]*>([^<]+)</gml:offsetVector>", s)[:2]
            d["formats"] = re.findall(r"<formats>([^<]+)</formats>", s)[:10]
            d["nulles"] = re.findall(r"<singleValue>([^<]+)</singleValue>", s)[:3]
        au["describe"] = d
        x, y = LYON_PERIPH
        e = 0.0015
        st, data, msg = get(f"{GEOSERVER_AURA}/ows?service=WMS&version=1.1.1&request=GetFeatureInfo&layers={urllib.parse.quote(cov)}"
                            f"&query_layers={urllib.parse.quote(cov)}&styles=&srs=EPSG:4326&bbox={x - e},{y - e},{x + e},{y + e}"
                            "&width=11&height=11&x=5&y=5&info_format=application/json", attendu="json")
        v = None
        if isinstance(data, dict):
            f = data.get("features") or []
            v = f[0].get("properties") if f else None
        au["valeur_lyon_periph"] = {"statut": st, "message": msg[:200], "proprietes": v}
    st, j, msg = get(f"https://www.arcgis.com/sharing/rest/content/items/{APP_AURA}?f=json")
    if isinstance(j, dict):
        au["application"] = {"titre": j.get("title"), "type": j.get("type"), "url": j.get("url"),
                             "licence": re.sub(r"<[^>]+>", " ", j.get("licenseInfo") or "")[:300]}


def essais_datagouv(res):
    out = res["datagouv"] = {}
    for slug in DATAGOUV:
        st, j, msg = get(f"https://www.data.gouv.fr/api/1/datasets/{slug}/")
        if not isinstance(j, dict):
            out[slug] = {"statut": st, "message": msg}
            continue
        out[slug] = {"titre": j.get("title"), "organisation": (j.get("organization") or {}).get("name"),
                     "licence": j.get("license"), "couverture": j.get("temporal_coverage"),
                     "ressources": [{"titre": r.get("title"), "format": r.get("format"), "url": r.get("url")}
                                    for r in (j.get("resources") or [])][:20]}


def lisezmoi(res):
    L = ["Quel Air : diagnostic des cartes annuelles modélisées des AASQA",
         f"Lancement : {res['lancement_utc']} (TU) ; {NREQ} requêtes. Métadonnées seulement.", ""]
    occ = res.get("occitanie", {})
    for cle in ("tuiles", "entites", "images"):
        r = occ.get(cle, {})
        L.append(f"Atmo Occitanie, {cle} : statut {r.get('statut')}, {r.get('total')} services, dont {len(r.get('mod') or [])} « mod » "
                 f"{r.get('message') or ''}".rstrip())
        for s in (r.get("mod") or [])[:60]:
            L.append(f"   {s['nom']} ({s['type']})")
    a = occ.get("application", {})
    L.append(f"Application urbaine : {a.get('cartes_web')} cartes web ; {', '.join(a.get('libelles') or [])[:600]}")
    for c in occ.get("couches_toulouse_no2", []):
        L.append(f"   {json.dumps(c, ensure_ascii=False)[:300]}")
    for d in occ.get("services_detail", []):
        L.append(f"Service {d.get('type')} : {json.dumps(d, ensure_ascii=False)[:1500]}")
    au = res.get("aura", {})
    for svc in ("wcs", "wms"):
        r = au.get(svc, {})
        L.append(f"Atmo AURA {svc.upper()} : statut {r.get('statut')}, {r.get('couches')} couches ; NO2 2022-2025 : "
                 f"{', '.join(r.get('no2_2022_2025') or [])[:800]} {r.get('message') or ''}".rstrip())
    if au.get("describe"):
        L.append(f"   DescribeCoverage : {json.dumps(au['describe'], ensure_ascii=False)[:600]}")
    if au.get("valeur_lyon_periph"):
        L.append(f"   GetFeatureInfo près du périphérique de Lyon : {json.dumps(au['valeur_lyon_periph'], ensure_ascii=False)[:400]}")
    if au.get("application"):
        L.append(f"   Application AURA : {json.dumps(au['application'], ensure_ascii=False)[:400]}")
    for slug, d in res.get("datagouv", {}).items():
        L.append(f"data.gouv.fr {slug} : {d.get('organisation')} ; licence {d.get('licence')} ; {d.get('couverture')}")
        for r in d.get("ressources") or []:
            L.append(f"   {r.get('format')} : {r.get('titre')} → {r.get('url')}")
    return "\n".join(L) + "\n"


def main():
    if len(sys.argv) < 2:
        print("usage : python cartes_annuelles_diag.py DOSSIER_ANALYSES")
        return 2
    dossier = os.path.join(sys.argv[1], "cartes_annuelles")
    os.makedirs(dossier, exist_ok=True)
    res = {"lancement_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    for f in (essais_occitanie, essais_aura, essais_datagouv):
        try:
            f(res)
        except Exception as e:
            res.setdefault("erreurs", []).append(f"{f.__name__} : {type(e).__name__}: {e}"[:300])
    res["requetes"] = JOURNAL
    with open(os.path.join(dossier, "diagnostic.json"), "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    lis = lisezmoi(res)
    with open(os.path.join(dossier, "LISEZMOI.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(lis)
    print(lis)
    som = os.environ.get("GITHUB_STEP_SUMMARY")
    if som:
        with open(som, "a", encoding="utf-8") as f:
            f.write("```\n" + lis[:60000] + "\n```\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
