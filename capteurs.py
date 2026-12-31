# Quel Air : archive horaire des microcapteurs Sensor.Community (PM₁₀, PM₂,₅, humidité, température), France et DROM.
# Lancé par la tâche GitHub « Microcapteurs (Sensor.Community) » (.github/workflows/capteurs.yml), une fois par heure.
# Source : https://data.sensor.community/static/v2/data.1h.json, moyenne de la dernière heure de chaque capteur du réseau mondial.
# Licence des données : ODbL (Open Database License), « Données Sensor.Community ».
# Sortie, sur la branche « capteurs » (un seul état, 60 jours gardés) :
#   capteurs/AAAA-MM-JJ/HH.json.gz   heure TU majoritaire dans la fenêtre de la moyenne (lecture à 14 h 20 TU : fenêtre 13 h 20 – 14 h 20, heure 13)
#   capteurs/etat.json               dernier passage, nombre de capteurs par pays et par modèle, heures archivées
#   capteurs/LISEZMOI.txt            format et licence
# Capteurs extérieurs seulement (indoor = 0). Un emplacement (location.id) réunit le capteur de particules et, s'il existe, le capteur
# d'humidité et de température posé à côté (BME280, DHT22…), utile pour corriger l'effet de l'humidité sur les mesures optiques.
# Essai sans réseau : variable CAPTEURS_FICHIER (chemin d'un data.1h.json local) et CAPTEURS_MAINTENANT (AAAA-MM-JJTHH:MM, TU).
import datetime as dt, gzip, json, os, shutil, sys, time, urllib.request

OUT = sys.argv[1] if len(sys.argv) > 1 else "."
D = os.path.join(OUT, "capteurs")
URL = "https://data.sensor.community/static/v2/data.1h.json"
PAYS = {"FR", "RE", "GP", "MQ", "GF", "YT"}          # métropole et DROM
GARDE = 60                                           # jours gardés
PAUSES = [30, 90, 180, 180]                          # secondes entre deux lectures si la source est en panne ou vide (8 minutes en tout)
LIMITE = 600                                         # plus de nouvelle lecture après 10 minutes (la tâche s'arrête à 15)
COLS = ["emplacement", "capteur", "lat", "lon", "alt", "modele", "pm10", "pm25", "hum", "temp", "pays"]


def lire():
    f = os.environ.get("CAPTEURS_FICHIER")
    if f:
        with open(f, "rb") as fi: return json.loads(fi.read())
    fin = time.monotonic() + LIMITE; err = None
    for essai, pause in enumerate(PAUSES + [None], 1):
        try:
            req = urllib.request.Request(URL, headers={"User-Agent": "QuelAir-archive/1.0 (github.com/julienrude-glitch/IATMO)"})
            with urllib.request.urlopen(req, timeout=120) as r: recs = json.loads(r.read())
            if isinstance(recs, list) and recs: return recs
            err = "réponse vide ou inattendue (%s)" % json.dumps(recs)[:80]        # panne du 30/12/2026 : « null » avec le code 200
        except Exception as e: err = str(e)[:200]
        print("essai", essai, ":", err, flush=True)
        if pause is None or time.monotonic() + pause > fin: break
        time.sleep(pause)
    print("::error::Sensor.Community ne fournit pas de mesures : %s. Heure non archivée ; quelair.fr n'est pas concerné." % err)
    raise SystemExit(1)


def nombre(x, lo, hi):
    try: v = float(x)
    except (TypeError, ValueError): return None
    return v if v == v and lo <= v <= hi else None    # NaN et valeurs hors de toute plausibilité écartés


def main():
    recs = lire()                                    # avant l'heure de lecture : les essais peuvent durer quelques minutes
    m = os.environ.get("CAPTEURS_MAINTENANT")
    now = dt.datetime.strptime(m, "%Y-%m-%dT%H:%M").replace(tzinfo=dt.timezone.utc) if m else dt.datetime.now(dt.timezone.utc)
    locs = {}; ts = []
    for r in recs:
        L = r.get("location") or {}
        pays = str(L.get("country") or "").upper()
        if pays not in PAYS or str(L.get("indoor", 0)).lower() in ("1", "true"): continue
        lat = nombre(L.get("latitude"), -90, 90); lon = nombre(L.get("longitude"), -180, 180)
        if lat is None or lon is None or (lat == 0 and lon == 0): continue
        vals = {v.get("value_type"): v.get("value") for v in (r.get("sensordatavalues") or [])}
        cap = r.get("sensor") or {}; modele = str((cap.get("sensor_type") or {}).get("name") or "")
        e = locs.setdefault(L.get("id"), {"lat": round(lat, 5), "lon": round(lon, 5), "alt": nombre(L.get("altitude"), -500, 5000), "pays": pays})
        if r.get("timestamp"): ts.append(str(r["timestamp"]))
        p10, p25 = nombre(vals.get("P1"), 0, 2000), nombre(vals.get("P2"), 0, 2000)
        if p10 is not None or p25 is not None:
            if "pm" in e and e.get("capteur") != cap.get("id"): continue       # deux capteurs de particules au même emplacement : le premier
            e.update(pm=modele, capteur=cap.get("id"), pm10=p10, pm25=p25)
        h = nombre(vals.get("humidity"), 0, 100); t = nombre(vals.get("temperature"), -50, 60)
        if h is not None: e["hum"] = h
        if t is not None: e["temp"] = t
    lignes = [[k, e.get("capteur"), e["lat"], e["lon"], None if e["alt"] is None else round(e["alt"]), e["pm"],
               None if e.get("pm10") is None else round(e["pm10"], 1), None if e.get("pm25") is None else round(e["pm25"], 1),
               None if e.get("hum") is None else round(e["hum"], 1), None if e.get("temp") is None else round(e["temp"], 1), e["pays"]]
              for k, e in sorted(locs.items(), key=lambda kv: str(kv[0])) if "pm" in e]
    if not lignes: raise SystemExit("Aucun capteur de particules en France dans la réponse : format changé ?")
    h0 = (now - dt.timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)        # heure majoritaire de la fenêtre [lecture − 1 h, lecture]
    jour, hh = h0.strftime("%Y-%m-%d"), h0.strftime("%H")
    os.makedirs(os.path.join(D, jour), exist_ok=True)
    f = os.path.join(D, jour, hh + ".json.gz")
    if os.path.exists(f): print("heure", jour, hh, "déjà archivée : rien à faire")
    else:
        doc = {"lu": now.strftime("%Y-%m-%dT%H:%MZ"), "fenetre": [(now - dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%MZ"), now.strftime("%Y-%m-%dT%H:%MZ")],
               "horodatages": [min(ts), max(ts)] if ts else None, "source": URL, "licence": "ODbL (Données Sensor.Community)", "colonnes": COLS, "l": lignes}
        with gzip.open(f, "wt", encoding="utf-8") as fo: json.dump(doc, fo, ensure_ascii=False, separators=(",", ":"))
        print("archivé", f, ":", len(lignes), "capteurs de particules,", sum(1 for x in lignes if x[8] is not None), "avec humidité")
    limite = (now.date() - dt.timedelta(days=GARDE)).isoformat()                               # rétention
    for d in sorted(os.listdir(D)):
        if len(d) == 10 and d[4] == "-" and d < limite: shutil.rmtree(os.path.join(D, d)); print("retiré", d)
    heures = sorted(j + " " + x[:2] for j in os.listdir(D) if len(j) == 10 and os.path.isdir(os.path.join(D, j)) for x in os.listdir(os.path.join(D, j)) if x.endswith(".json.gz"))
    par_pays, par_modele = {}, {}
    for x in lignes: par_pays[x[10]] = par_pays.get(x[10], 0) + 1; par_modele[x[5]] = par_modele.get(x[5], 0) + 1
    etat = {"maj": now.strftime("%Y-%m-%dT%H:%MZ"), "heure": jour + " " + hh, "capteurs": len(lignes), "avec_humidite": sum(1 for x in lignes if x[8] is not None),
            "par_pays": par_pays, "par_modele": dict(sorted(par_modele.items(), key=lambda kv: -kv[1])), "heures_archivees": len(heures),
            "premiere": heures[0] if heures else None, "derniere": heures[-1] if heures else None}
    with open(os.path.join(D, "etat.json"), "w", encoding="utf-8") as fo: json.dump(etat, fo, ensure_ascii=False, indent=1)
    with open(os.path.join(D, "LISEZMOI.txt"), "w", encoding="utf-8") as fo:
        fo.write("Quel Air : archive horaire des microcapteurs Sensor.Community, France métropolitaine et DROM (capteurs extérieurs).\n"
                 "Source : " + URL + " (moyenne de la dernière heure de chaque capteur).\n"
                 "Licence : ODbL (Open Database License). Mention : « Données Sensor.Community ».\n\n"
                 "Fichiers : AAAA-MM-JJ/HH.json.gz, HH = heure TU majoritaire de la fenêtre de la moyenne (lecture − 1 h, lecture).\n"
                 "Champs : lu (heure de lecture), fenetre, horodatages (premier et dernier horodatage des capteurs), colonnes, l (une ligne par emplacement).\n"
                 "Colonnes : " + ", ".join(COLS) + ".\n"
                 "pm10, pm25 : µg/m³, mesures optiques brutes, non corrigées de l'humidité ; hum : % ; temp : °C ; alt : m.\n"
                 "Ces capteurs ne sont pas des appareils de référence : à corriger et à pondérer avant tout usage cartographique.\n"
                 "Rétention : " + str(GARDE) + " jours. État du dernier passage : etat.json.\n")
    print(json.dumps(etat, ensure_ascii=False)[:600])


if __name__ == "__main__":
    main()
