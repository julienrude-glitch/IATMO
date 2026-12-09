"""Quel Air – Environnement des stations de fond d'après l'IGN : bâti et voirie (BD TOPO, service WFS de la Géoplateforme)
et vignettes d'orthophotographie (service WMTS de la Géoplateforme).

Tâche ponctuelle (.github/workflows/stations_fond_ign.yml, lancée à la main depuis l'onglet Actions), pour confronter la classe
de chaque station de fond déduite de ses mesures (rurale, périurbaine, urbaine, trafic) à son environnement réel.

Mêmes descripteurs que pour les stations trafic (morpho_stations.py, importé tel quel : son empreinte ne change pas et la
morphologie des stations trafic n'est pas recalculée) dans des carrés de 100 et 200 m : parts de bâti, de chaussée et d'espace
ouvert, hauteur du bâti, distance à la chaussée, obstacle, distance au bâtiment le plus proche. En plus, dans un carré de
500 m (objets lus à ± 250 m) : part de bâti (emprises dont le centre tombe dans le carré), hauteur moyenne pondérée par
l'emprise, longueur de voies par km², dont voies d'importance 1 à 3.

Usage : python3 stations_fond_ign.py <dossier de sortie> <stations.csv de la branche donnees> <stations_ref.json>
Sorties : <sortie>/morpho_fond.json ; <sortie>/vignettes/<code>.jpg (orthophoto, environ 350 m de côté, croix rouge sur
la station, carrés de 100 m en jaune et de 200 m en blanc, barre d'échelle de 100 m).
Le calcul reprend là où il s'est arrêté (budget IGN_BUDGET, en secondes). Numpy et Pillow.
Titres des vignettes en police DejaVu Sans (accents), depuis le 09/12/2026 : la police intégrée de Pillow n'a pas les lettres
accentuées (« Tr□mouille ») ; au premier passage après ce changement, le bandeau des vignettes déjà faites est redessiné sans
relire les tuiles (repère vignettes/.titres_v2).
"""
import csv, io, json, math, os, sys, time, unicodedata, urllib.request
import numpy as np
import morpho_stations as M
from PIL import Image, ImageDraw, ImageFont

BUDGET = float(os.environ.get("IGN_BUDGET", "4800"))
WMTS = ("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal"
        "&TILEMATRIXSET=PM&TILEMATRIX={z}&TILECOL={x}&TILEROW={y}&FORMAT=image/jpeg")
Z, COTE = 17, 420     # niveau des tuiles (environ 0,85 m par pixel à 45° de latitude) ; côté de la vignette en pixels
T0 = time.time()

def police(taille=11):
    """Police TrueType avec les lettres accentuées ; à défaut, police intégrée et titres sans accents."""
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans.ttf", "DejaVuSans.ttf",
              "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/freefont/FreeSans.ttf"):
        try: return ImageFont.truetype(f, taille), True
        except OSError: pass
    print("police TrueType introuvable : titres des vignettes sans accents")
    return ImageFont.load_default(), False
POLICE, ACCENTS = police()

def bandeau(im, titre):
    """Bandeau noir du haut et titre, coupé à la largeur de la vignette."""
    d = ImageDraw.Draw(im); d.rectangle((0, 0, COTE, 16), fill=(0, 0, 0))
    t = titre if ACCENTS else "".join(c for c in unicodedata.normalize("NFD", titre) if unicodedata.category(c) != "Mn")
    fin = "…" if ACCENTS else "..."
    if d.textlength(t, font=POLICE) > COTE - 8:
        while t and d.textlength(t + fin, font=POLICE) > COTE - 8: t = t[:-1]
        t = t.rstrip() + fin
    d.text((4, 1), t, fill=(255, 255, 255), font=POLICE)

# Réponses WFS gardées pour le carré de 500 m, sans relire le service
_CACHE = {}
_wfs0 = M.wfs
def _wfs(couche, lon, lat, ordre):
    r = _wfs0(couche, lon, lat, ordre); _CACHE[couche] = r; return r
M.wfs = _wfs

def carre500(lon0, lat0):
    out = {}
    fb, fr = _CACHE.get(M.COUCHE_BATI) or {}, _CACHE.get(M.COUCHE_ROUTE) or {}
    llb, llr = M.ordre_reponse(fb, lon0, lat0), M.ordre_reponse(fr, lon0, lat0)
    aire = 0.0; ah = 0.0; aa = 0.0
    for f in fb.get("features", []):
        h = M.hauteur(f.get("properties") or {})
        for r, trou in M.anneaux(f.get("geometry") or {}):
            P = M.xy(r, lon0, lat0, llb)
            if len(P) < 3: continue
            c = P.mean(0)
            if abs(c[0]) > 250 or abs(c[1]) > 250: continue
            a = 0.5 * abs(float(np.dot(P[:-1, 0], P[1:, 1]) - np.dot(P[1:, 0], P[:-1, 1])))
            a = -a if trou else a
            aire += a
            if h is not None and not trou: ah += a * h; aa += a
    lt = 0.0; lp = 0.0
    for f in fr.get("features", []):
        p = f.get("properties") or {}
        if str(p.get("position_par_rapport_au_sol", "0")).startswith("-"): continue
        for l in M.lignes(f.get("geometry") or {}):
            L = M.xy(l, lon0, lat0, llr)
            for i in range(len(L) - 1):
                m = (L[i] + L[i + 1]) / 2
                if abs(m[0]) > 250 or abs(m[1]) > 250: continue
                d = float(np.hypot(*(L[i + 1] - L[i]))); lt += d
                if str(p.get("importance", "")) in ("1", "2", "3"): lp += d
    out["bati"] = round(100 * max(0.0, aire) / 250000, 1)
    out["hmoy"] = round(ah / aa, 1) if aa > 0 else None
    out["voies_km_km2"] = round(lt / 1000 / 0.25, 1)
    out["voies_principales_km_km2"] = round(lp / 1000 / 0.25, 1)
    return out

def tuile(z, x, y):
    url = WMTS.format(z=z, x=x, y=y)
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Quel Air (github.com)"}), timeout=30) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGB")
        except urllib.error.HTTPError as e:
            if e.code in (400, 404): break
            time.sleep(1 + 2 * k)
        except Exception:
            time.sleep(1 + 2 * k)
    return Image.new("RGB", (256, 256), (70, 70, 70))

def vignette(lon, lat, titre, fichier):
    n = 2 ** Z
    px = (lon + 180) / 360 * 256 * n
    py = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * 256 * n
    tx, ty = int(px // 256), int(py // 256)
    im = Image.new("RGB", (768, 768))
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            im.paste(tuile(Z, tx + i, ty + j), ((i + 1) * 256, (j + 1) * 256))
    cx, cy = px - (tx - 1) * 256, py - (ty - 1) * 256
    h = COTE // 2
    im = im.crop((int(cx) - h, int(cy) - h, int(cx) - h + COTE, int(cy) - h + COTE))
    res = 156543.03392 * math.cos(math.radians(lat)) / n          # mètres par pixel
    d = ImageDraw.Draw(im)
    for cote, coul in ((200, (255, 255, 255)), (100, (255, 220, 0))):
        s = cote / 2 / res; d.rectangle((h - s, h - s, h + s, h + s), outline=coul, width=2)
    d.line((h - 9, h, h + 9, h), fill=(255, 40, 40), width=3); d.line((h, h - 9, h, h + 9), fill=(255, 40, 40), width=3)
    b = 100 / res; d.rectangle((10, COTE - 22, 10 + b, COTE - 16), fill=(255, 255, 255)); d.text((14 + b, COTE - 27), "100 m", fill=(255, 255, 255))
    bandeau(im, titre)
    im.save(fichier, "JPEG", quality=80)

def main():
    out_dir, f_st, f_ref = sys.argv[1], sys.argv[2], sys.argv[3]
    REF = json.load(open(f_ref, encoding="utf-8"))
    st = {s["code"]: s for s in csv.DictReader(open(f_st, encoding="utf-8"), delimiter=";")}
    fond = lambda s: "fond" in (s.get("influence") or "").lower() and any(k in (s.get("implantation") or "").lower() for k in ("rural", "urbain"))
    codes = sorted(c for c, s in st.items() if fond(s) and c in REF)
    os.makedirs(os.path.join(out_dir, "vignettes"), exist_ok=True)
    fo = os.path.join(out_dir, "morpho_fond.json")
    try: res = json.load(open(fo, encoding="utf-8")).get("stations", {})
    except Exception: res = {}
    err = {}; echecs = 0
    titre = lambda c: f"{c}  {st[c].get('nom', '')}  ({st[c].get('implantation', '')})"
    rep_v2 = os.path.join(out_dir, "vignettes", ".titres_v2")
    if ACCENTS and not os.path.exists(rep_v2):                               # vignettes faites avant le 09/12/2026 : bandeau redessiné
        n = 0
        for c in codes:
            fv = os.path.join(out_dir, "vignettes", c + ".jpg")
            if not os.path.exists(fv): continue
            try:
                im = Image.open(fv).convert("RGB"); bandeau(im, titre(c)); im.save(fv, "JPEG", quality=85); n += 1
            except Exception as e: print("titre non redessiné :", c, str(e)[:100])
        open(rep_v2, "w").write("titres en DejaVu Sans\n"); print("titres redessinés :", n, "vignettes")
    def ecrire(complet):
        json.dump({"v": 1, "maj": time.strftime("%Y-%m-%dT%H:%M:%S"),
                   "source": "IGN – BD TOPO (WFS) et orthophotographies (WMTS), Géoplateforme, Licence Ouverte",
                   "methode": "carrés de 100 et 200 m (morpho_stations.py, trame de 1 m) et de 500 m (emprises et voies dont le centre tombe dans le carré)",
                   "complet": complet, "n_stations": len(codes), "stations": res, "erreurs": err},
                  open(fo, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    for c in codes:
        if time.time() - T0 > BUDGET: break
        if echecs >= 5 and not res: print("cinq échecs d'affilée sans aucun résultat : services IGN indisponibles ?"); break
        lon, lat = REF[c][0], REF[c][1]; s = st[c]
        try:
            if c not in res:
                _CACHE.clear()
                r = M.station(lon, lat); r["c500"] = carre500(lon, lat)
                r.update({"lon": lon, "lat": lat, "nom": s.get("nom"), "implantation": s.get("implantation"), "organisme": s.get("organisme")})
                res[c] = r; echecs = 0
            fv = os.path.join(out_dir, "vignettes", c + ".jpg")
            if not os.path.exists(fv):
                vignette(lon, lat, titre(c), fv)
        except Exception as e:
            err[c] = str(e)[:300]; echecs += 1
        if len(res) % 20 == 0: ecrire(False)
        time.sleep(0.2)
    complet = all(c in res for c in codes)
    ecrire(complet)
    print(f"stations de fond : {len(res)}/{len(codes)}, {len(err)} erreurs, {'complet' if complet else 'à poursuivre (relancer la tâche)'} ({round(time.time() - T0)} s)")
    for c, e in list(err.items())[:5]: print(" ", c, e)

if __name__ == "__main__":
    main()
