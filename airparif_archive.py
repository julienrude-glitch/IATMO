# -*- coding: utf-8 -*-
"""Quel Air : archive horaire de la carte horAIR PREVI d'Airparif, agrégée au kilomètre (Île-de-France).

Lancé chaque heure par la tâche GitHub « Archive horAIR (Airparif) » (.github/workflows/airparif_archive.yml).
Le serveur d'Airparif ne garde que l'heure en cours et les six suivantes (diagnostic du 23/12/2026) : une heure qui n'est pas
archivée pendant qu'elle est en cours est perdue.

Pour la première heure annoncée par le serveur (échéance 0 ; au premier passage du 23/12 à 10 h 01 TU, c'était encore
09 h TU), et pour l'heure suivante si elle est déjà commencée (échéance 1, remplacée au passage suivant par l'échéance 0),
quatre requêtes WCS GetCoverage (NO2, O3, PM10, PM2,5)
sur toute l'emprise de la carte, échantillonnée tous les 200 m (plus proche voisin, 25 points par km²), puis agrégation par
maille de 1 km (moyenne ; maximum en plus pour le NO2, qui garde la trace des grands axes). Valeurs arrondies au µg/m³.

Sortie (dossier de la branche « airparif » passé en argument) :
  grille/AAAA-MM-JJ/HH.bin.gz  (heure TU) : une ligne d'en-tête JSON, puis les couches en octets (uint8, ligne 0 au nord,
                                 255 = sans valeur, valeurs plafonnées à 254), le tout compressé en gzip ;
  etat.json                      : dernier passage, heures archivées, erreurs ;
  LISEZMOI.txt                   : source, licence (ODbL, partage à l'identique), format, lecture en Python.
La clé (AIRPARIF_CLE, secret GitHub) n'est jamais écrite : les messages passent par masquer().
Variables facultatives : AIRPARIF_BASE, AIRPARIF_ESPACE, AIRPARIF_PAS (200 m), AIRPARIF_FORCER=1 (refaire l'heure).
"""
import datetime as dt
import gzip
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

import numpy as np

BASE = os.environ.get("AIRPARIF_BASE", "https://namek.airparif.fr/geoserver").rstrip("/")
ESPACE = os.environ.get("AIRPARIF_ESPACE", "prev_horair")
CLE = (os.environ.get("AIRPARIF_CLE") or "").strip()
PAS = int(os.environ.get("AIRPARIF_PAS", "200"))           # échantillonnage demandé au serveur, en mètres
MAILLE = 1000                                              # maille de l'archive, en mètres
# Emprise de la carte (DescribeCoverage du 23/12/2026, EPSG:27572), arrondie au kilomètre vers l'extérieur
X0, X1 = 534875.0, 690875.0                                # 156 km
Y0, Y1 = 2346725.0, 2471725.0                              # 125 km
NX, NY = int((X1 - X0) // MAILLE), int((Y1 - Y0) // MAILLE)
K = MAILLE // PAS                                          # points par côté de maille
SOURCE = "Données AIRPARIF – horAIR PREVI (cartes temps réel haute définition) – Licence ODbL"
# (nom de la couche dans l'archive, couverture WCS, agrégation)
COUCHES = [("no2_moy", "NO2", "moyenne"), ("no2_max", "NO2", "maximum"), ("o3_moy", "O3", "moyenne"),
           ("pm10_moy", "PM10", "moyenne"), ("pm25_moy", "PM25", "moyenne")]
JOURNAL = []


def masquer(t):
    if t is None:
        return None
    t = str(t)
    if CLE:
        for v in {CLE, urllib.parse.quote(CLE, safe=""), urllib.parse.quote_plus(CLE)}:
            if v:
                t = t.replace(v, "***")
    return re.sub(r"(?i)(authkey(?:=|%3D))[^&\"'<>\s]*", r"\1***", t)


def appel(service, params, essais=3):
    q = dict(params)
    q["authkey"] = CLE
    url = f"{BASE}/{ESPACE}/{service}?" + urllib.parse.urlencode(q)
    dernier = ""
    for k in range(essais):
        t0 = time.time()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "QuelAir-archive (GitHub Actions)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read(80_000_000)
                typ = r.headers.get("Content-Type", "")
            JOURNAL.append(f"{params.get('request')} {params.get('coverage', '')} {r.status} {len(data)} o "
                           f"{time.time() - t0:.1f} s")
            if b"ServiceException" in data[:3000] or b"ExceptionReport" in data[:3000]:
                return None, masquer(texte_exception(data))
            return (data, typ), ""
        except urllib.error.HTTPError as e:
            dernier = f"HTTP {e.code}"
            if e.code in (401, 403, 404):
                break
        except Exception as e:
            dernier = f"{type(e).__name__}: {e}"
        time.sleep(5 * (k + 1))
    return None, masquer(dernier)


def texte_exception(data):
    s = data[:20000].decode("utf-8", "replace")
    m = re.findall(r"<(?:\w+:)?(?:ServiceException|ExceptionText)(?:\s[^>]*)?>(.*?)</", s, re.S)
    return re.sub(r"\s+", " ", " | ".join(m) if m else s)[:300]


def heure_en_cours():
    """Première heure annoncée par le WMS (l'heure en cours), et liste des heures annoncées."""
    r, msg = appel("wms", {"service": "WMS", "version": "1.3.0", "request": "GetCapabilities"})
    if r is None:
        raise RuntimeError("GetCapabilities : " + msg)
    racine = ET.fromstring(r[0])
    for lay in racine.iter():
        if lay.tag.rsplit("}", 1)[-1] != "Layer":
            continue
        nom = next((c.text for c in lay if c.tag.rsplit("}", 1)[-1] == "Name"), "")
        if (nom or "").split(":")[-1].upper() != "NO2":
            continue
        for d in lay:
            if d.tag.rsplit("}", 1)[-1] in ("Dimension", "Extent") and (d.get("name") or "").lower() == "time":
                ts = temps_liste(d.text)
                if ts:
                    return ts[0], ts
    raise RuntimeError("heure en cours introuvable dans GetCapabilities")


def temps_liste(txt):
    """Heures de la dimension temps : liste « t1,t2,… » ou intervalles « début/fin/PT1H »."""
    iso = lambda x: dt.datetime.fromisoformat(x.strip().replace("Z", "+00:00"))
    out = set()
    for m in (txt or "").replace("\n", ",").split(","):
        m = m.strip()
        if not m:
            continue
        try:
            if "/" in m:
                a, b, *p = m.split("/")
                t, fin = iso(a), iso(b)
                pas = dt.timedelta(hours=1)
                if p and re.fullmatch(r"PT(\d+)H", p[0].strip()):
                    pas = dt.timedelta(hours=int(re.fullmatch(r"PT(\d+)H", p[0].strip()).group(1)))
                while t <= fin and len(out) < 1000:
                    out.add(t)
                    t += pas
            else:
                out.add(iso(m))
        except ValueError:
            continue
    return sorted(out)


def grille(couverture, heure):
    """Grille échantillonnée tous les PAS mètres (float, NaN sans valeur), ligne 0 au nord."""
    import tifffile
    w, h = NX * K, NY * K
    p = {"service": "WCS", "version": "1.0.0", "request": "GetCoverage", "coverage": f"{ESPACE}:{couverture}",
         "crs": "EPSG:27572", "bbox": f"{X0:.1f},{Y0:.1f},{X1:.1f},{Y1:.1f}", "width": str(w), "height": str(h),
         "format": "GeoTIFF", "time": heure.strftime("%Y-%m-%dT%H:%M:%S.000Z")}
    r, msg = appel("wcs", p)
    if r is None:
        raise RuntimeError(f"{couverture} : {msg}")
    with tifffile.TiffFile(io.BytesIO(r[0])) as tf:
        pg = tf.pages[0]
        a = pg.asarray().astype("float64")
        if a.ndim == 3:
            a = a[..., 0]
        nd = None
        tag = pg.tags.get(42113)
        if tag is not None:
            try:
                nd = float(str(tag.value).strip("\x00 "))
            except ValueError:
                nd = None
        tp, sc = pg.tags.get(33922), pg.tags.get(33550)
        if tp is not None and sc is not None:                 # contrôle du géoréférencement
            x_or, y_or = float(tp.value[3]), float(tp.value[4])
            sx, sy = float(sc.value[0]), float(sc.value[1])
            if abs(x_or - X0) > PAS or abs(y_or - Y1) > PAS or abs(sx - PAS) > 0.5 or abs(sy - PAS) > 0.5:
                raise RuntimeError(f"{couverture} : géoréférencement inattendu ({x_or:.0f}, {y_or:.0f}, {sx:.1f} m)")
    if a.shape != (h, w):
        raise RuntimeError(f"{couverture} : taille {a.shape} au lieu de {(h, w)}")
    a[~np.isfinite(a)] = np.nan
    a[a <= -999] = np.nan
    if nd is not None:
        a[a == nd] = np.nan
    return a


def agreger(a, mode):
    b = a.reshape(NY, K, NX, K).transpose(0, 2, 1, 3).reshape(NY, NX, K * K)
    n = np.sum(np.isfinite(b), axis=2)
    with np.errstate(all="ignore"):
        v = np.nanmean(b, axis=2) if mode == "moyenne" else np.nanmax(b, axis=2)
    v[n < (K * K + 1) // 2] = np.nan                         # moins de la moitié des points : sans valeur
    o = np.full((NY, NX), 255, dtype=np.uint8)
    ok = np.isfinite(v)
    o[ok] = np.clip(np.rint(v[ok]), 0, 254).astype(np.uint8)
    return o, int(ok.sum())


def lisezmoi():
    return f"""Quel Air – archive horaire de la carte horAIR PREVI d'Airparif, agrégée au kilomètre

Source : {SOURCE}.
Licence : cette archive est une base de données dérivée des données d'Airparif ; elle est diffusée sous la même licence,
Open Database License (ODbL) 1.0 : https://opendatacommons.org/licenses/odbl/1-0/ (traduction française :
https://vvlibri.org/fr/licence/odbl-10/legalcode/unofficial). Toute réutilisation doit citer « Airparif » et rester sous
ODbL. Airparif n'est pas responsable de l'usage fait de ces données ni de leur agrégation par Quel Air.
Les fichiers de Quel Air sous Licence Ouverte 2.0 (grilles téléchargées depuis quelair.fr) ne contiennent pas ces données.

Contenu : pour chaque heure (TU), la carte horAIR lue sur le serveur cartographique d'Airparif (WCS). Le serveur ne
propose que sept heures : la première (échéance 0, la plus récente mise à jour) et les six suivantes ; une heure qui n'a
pas été lue pendant qu'elle y figurait est perdue (voir etat.json). Chaque passage archive la première heure et, si
elle est déjà commencée alors que le serveur n'a pas encore avancé, l'heure suivante (échéance 1), remplacée au passage
suivant par sa version d'échéance 0. L'en-tête de chaque fichier donne l'échéance (echeance_h) et le début de la fenêtre.
Méthode : carte native à 12,5 m (sorties du modèle à 50 m en Île-de-France, 25 m en petite couronne, 12,5 m à Paris),
échantillonnée par le serveur tous les {PAS} m au plus proche voisin ({K * K} points par km²), puis agrégée par maille de
1 km : moyenne des points (maximum en plus pour le NO2) ; maille sans valeur si moins de la moitié des points en ont une.
Arrondi au µg/m³. La moyenne de {K * K} points approche la moyenne de la maille ; le maximum est celui des points, pas
celui de la carte native.

Fichiers : grille/AAAA-MM-JJ/HH.bin.gz (HH = heure TU). Après décompression (gzip) : une ligne d'en-tête JSON terminée
par un saut de ligne, puis les couches l'une après l'autre, chacune de {NY} lignes × {NX} colonnes d'octets (uint8),
ligne 0 au nord, colonne 0 à l'ouest ; 255 = sans valeur ; valeurs en µg/m³, plafonnées à 254.
Couches : {", ".join(c[0] for c in COUCHES)}.
Grille : Lambert II étendu (EPSG:27572), coin nord-ouest x = {X0:.0f} m, y = {Y1:.0f} m, maille de 1 000 m ; le
centre de la maille (i, j) (ligne i, colonne j) est en x = {X0:.0f} + 1000 j + 500, y = {Y1:.0f} − 1000 i − 500.

Lecture en Python :
  import gzip, json, numpy as np
  b = gzip.open("grille/2026-12-23/10.bin.gz").read()
  i = b.index(b"\\n"); tete = json.loads(b[:i]); a = np.frombuffer(b[i + 1:], np.uint8)
  a = a.reshape(len(tete["couches"]), tete["ny"], tete["nx"]).astype(float); a[a == 255] = np.nan

Production : tâche GitHub « Archive horAIR (Airparif) » du dépôt julienrude-glitch/IATMO, chaque heure (script
airparif_archive.py de la branche principale). La clé d'accès d'Airparif reste un secret du dépôt, jamais écrit ici.
"""


def main():
    if len(sys.argv) < 2:
        print("usage : python airparif_archive.py DOSSIER_BRANCHE_AIRPARIF")
        return 2
    if not CLE:
        print("::error::Secret AIRPARIF_CLE absent ou vide.")
        return 1
    if (MAILLE % PAS) != 0:
        print("::error::AIRPARIF_PAS doit diviser 1000.")
        return 1
    racine = sys.argv[1]
    os.makedirs(racine, exist_ok=True)
    f_etat = os.path.join(racine, "etat.json")
    try:
        etat = json.load(open(f_etat, encoding="utf-8"))
    except Exception:
        etat = {}
    maintenant = dt.datetime.now(dt.timezone.utc)
    passage = {"lancement_utc": maintenant.strftime("%Y-%m-%dT%H:%M:%SZ")}
    code = 0
    try:
        h, ts = heure_en_cours()
        passage["heure_utc"] = h.strftime("%Y-%m-%dT%H:00Z")
        passage["fenetre"] = [ts[0].strftime("%Y-%m-%dT%H:00Z"), ts[-1].strftime("%Y-%m-%dT%H:00Z"), len(ts)]
        # Heures déjà commencées : la première heure annoncée (échéance 0) et, si le serveur n'a pas encore avancé sa
        # fenêtre, l'heure en cours (échéance 1), remplacée au passage suivant par sa version d'échéance 0.
        h_now = maintenant.replace(minute=0, second=0, microsecond=0)
        faites = []
        for e, t in enumerate(ts):
            if t > h_now or e > 1:
                break
            rel = os.path.join("grille", t.strftime("%Y-%m-%d"), t.strftime("%H") + ".bin.gz")
            chemin = os.path.join(racine, rel)
            e_avant = echeance_fichier(chemin)
            if e_avant is not None and e_avant <= e and os.environ.get("AIRPARIF_FORCER") != "1":
                faites.append({"heure_utc": t.strftime("%Y-%m-%dT%H:00Z"), "echeance_h": e, "resultat": "déjà archivée"})
                continue
            cache, couches, valides = {}, [], {}
            for nom, cov, mode in COUCHES:
                if cov not in cache:
                    cache[cov] = grille(cov, t)
                o, n = agreger(cache[cov], mode)
                couches.append(o)
                valides[nom] = n
            tete = {"format": "quelair-horair-1km-v1", "heure_utc": t.strftime("%Y-%m-%dT%H:00:00Z"),
                    "echeance_h": e, "debut_fenetre_utc": ts[0].strftime("%Y-%m-%dT%H:00:00Z"),
                    "lu_utc": maintenant.strftime("%Y-%m-%dT%H:%M:%SZ"), "crs": "EPSG:27572",
                    "x_ouest": X0, "y_nord": Y1, "maille_m": MAILLE, "nx": NX, "ny": NY,
                    "couches": [c[0] for c in COUCHES], "unite": "µg/m³", "sans_valeur": 255, "plafond": 254,
                    "echantillonnage_m": PAS, "source": SOURCE, "licence": "ODbL 1.0"}
            corps = json.dumps(tete, ensure_ascii=False).encode("utf-8") + b"\n" + b"".join(c.tobytes() for c in couches)
            os.makedirs(os.path.dirname(chemin), exist_ok=True)
            with open(chemin, "wb") as f:
                f.write(gzip.compress(corps, 9, mtime=0))
            faites.append({"heure_utc": t.strftime("%Y-%m-%dT%H:00Z"), "echeance_h": e,
                           "resultat": "remplacée" if e_avant is not None else "archivée",
                           "fichier": rel.replace(os.sep, "/"), "octets": os.path.getsize(chemin),
                           "mailles_valides": valides,
                           "moyennes": {c[0]: round(float(np.mean(o[o < 255])), 1) if np.any(o < 255) else None
                                        for c, o in zip(COUCHES, couches)}})
        passage["heures"] = faites
        passage["resultat"] = ", ".join(f"{x['heure_utc'][11:13]} h {x['resultat']}" for x in faites) or "rien à archiver"
    except Exception as e:
        passage["resultat"] = "échec"
        passage["erreur"] = masquer(f"{type(e).__name__}: {e}")[:400]
        code = 1
    passage["requetes"] = [masquer(j) for j in JOURNAL]

    # État : derniers passages, heures archivées sur 7 jours, totaux
    hist = (etat.get("passages") or [])[-47:] + [passage]
    heures = []
    d0 = maintenant - dt.timedelta(days=7)
    gr = os.path.join(racine, "grille")
    for jour in sorted(os.listdir(gr)) if os.path.isdir(gr) else []:
        for f in sorted(os.listdir(os.path.join(gr, jour))):
            if f.endswith(".bin.gz"):
                heures.append(f"{jour}T{f[:2]}")
    recentes = [x for x in heures if x >= d0.strftime("%Y-%m-%dT%H")]
    etat = {"source": SOURCE, "licence": "ODbL 1.0", "dernier_passage": passage, "passages": hist,
            "heures_archivees": len(heures), "premiere_heure": heures[0] if heures else None,
            "derniere_heure": heures[-1] if heures else None,
            "heures_7_jours": len(recentes), "attendues_7_jours": 7 * 24,
            "manquantes_7_jours": manquantes(recentes, maintenant)}
    texte = masquer(json.dumps(etat, ensure_ascii=False, indent=1))
    lis = lisezmoi()
    if CLE and (CLE in texte or CLE in lis):
        print("::error::La clé figure dans un texte à publier : rien n'est écrit.")
        return 1
    with open(f_etat, "w", encoding="utf-8") as f:
        f.write(texte)
    with open(os.path.join(racine, "LISEZMOI.txt"), "w", encoding="utf-8", newline="\r\n") as f:
        f.write(lis)
    print(masquer(json.dumps(passage, ensure_ascii=False)))
    return code


def echeance_fichier(chemin):
    """Échéance enregistrée dans un fichier déjà archivé (None s'il n'existe pas ou ne se lit pas)."""
    if not os.path.exists(chemin):
        return None
    try:
        with gzip.open(chemin, "rb") as f:
            return int(json.loads(f.readline().decode("utf-8")).get("echeance_h", 0))
    except Exception:
        return 99


def manquantes(recentes, maintenant):
    """Heures des 7 derniers jours sans fichier, depuis la première heure archivée (au plus 50 listées)."""
    if not recentes:
        return []
    have = set(recentes)
    t = dt.datetime.strptime(recentes[0], "%Y-%m-%dT%H").replace(tzinfo=dt.timezone.utc)
    out = []
    while t < maintenant.replace(minute=0, second=0, microsecond=0):
        k = t.strftime("%Y-%m-%dT%H")
        if k not in have:
            out.append(k)
        t += dt.timedelta(hours=1)
    return out[-50:]


if __name__ == "__main__":
    sys.exit(main())
