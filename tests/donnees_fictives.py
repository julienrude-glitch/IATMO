# Quel Air : données fictives des tests. Elles imitent la branche « donnees » (mesures du LCSQA et prévision) pour une heure choisie :
# les tests ne dépendent donc ni du réseau, ni de l'heure réelle, ni de l'état des sources.
import datetime as dt, json, math, pathlib
from zoneinfo import ZoneInfo

RACINE = pathlib.Path(__file__).resolve().parent.parent
PARIS, UTC = ZoneInfo("Europe/Paris"), dt.timezone.utc
TETE = "Date de début;Organisme;code site;nom site;type d'implantation;Polluant;type d'influence;valeur;validité"
# Outre-mer : organisme (nom reconnu par la page) et décalage de l'heure locale, dans laquelle le LCSQA donne ses mesures
DROM = {"972": ("MADININAIR", -4), "971": ("GWAD'AIR", -4), "973": ("ATMO GUYANE", -3), "974": ("ATMO REUNION", 4), "976": ("HAWA MAYOTTE", 3)}
BOITES = {"972": (-61.25, 14.37, -60.78, 14.9), "971": (-61.85, 15.8, -60.95, 16.55), "974": (55.2, -21.42, 55.85, -20.85),
          "973": (-54.7, 2.1, -51.5, 5.8), "976": (44.98, -13.03, 45.32, -12.62)}


def paris(texte):
    """« 2026-12-26 00:30 », heure de Paris, en instant."""
    return dt.datetime.fromisoformat(texte).replace(tzinfo=PARIS)


def territoire(lon, lat):
    for d, b in BOITES.items():
        if b[0] <= lon <= b[2] and b[1] <= lat <= b[3]: return d
    return "metro" if -5.5 < lon < 9.8 and 41 < lat < 51.5 else None


def stations(n=240):
    """n stations de métropole réparties sur le territoire, et trois au plus par territoire d'outre-mer (vraies coordonnées)."""
    ref = json.loads((RACINE / "stations_ref.json").read_text(encoding="utf-8")); par = {}
    for code, (lon, lat) in sorted(ref.items()): par.setdefault(territoire(lon, lat), []).append((code, lon, lat))
    M = par["metro"]; pas = max(1, len(M) / n)
    out = [(*M[int(i * pas)], "metro") for i in range(min(n, len(M)))]
    for d in DROM: out += [(*s, d) for s in par.get(d, [])[:3]]
    return out


def valeurs(lon, lat, t):
    """Concentrations plausibles et régulières (NO2, O3, PM10, PM2,5) : aucun hasard, donc les mêmes à chaque essai."""
    h = t.astimezone(PARIS).hour; a = math.sin(lon * 1.3) + math.cos(lat * 1.7); j = math.cos((h - 8) / 24 * 2 * math.pi)
    return [round(18 + 5 * a + 6 * j, 1), round(55 - 6 * a - 10 * j, 1), round(17 + 3 * a + 2 * j, 1), round(10 + 2 * a + j, 1)]


def fichier_lcsqa(jour, derniere, st, dom_seul=None):
    """Fichier du LCSQA daté « jour » : heures TU en métropole, heures locales outre-mer ; mesures jusqu'à l'instant « derniere » compris."""
    L = [TETE]
    for code, lon, lat, d in st:
        if dom_seul and d not in dom_seul: continue
        org, dec = ("ATMO TEST", 0) if d == "metro" else DROM[d]
        for h in range(24):
            loc = dt.datetime.combine(jour, dt.time(h)); t = (loc - dt.timedelta(hours=dec)).replace(tzinfo=UTC)
            if t > derniere: break
            for pol, v in zip(("NO2", "O3", "PM10", "PM2.5"), valeurs(lon, lat, t)):
                L.append("%s;%s;%s;Station %s;Urbaine;%s;Fond;%s;1" % (loc.strftime("%Y/%m/%d %H:%M:%S"), org, code, code, pol, v))
    return "\n".join(L) + "\n" if len(L) > 1 else None


def heures_paris(jour, debut=0):
    t = dt.datetime.combine(jour, dt.time(debut), PARIS).astimezone(UTC); out = []
    while t.astimezone(PARIS).date() == jour: out.append(t); t += dt.timedelta(hours=1)
    return out


def bloc(heures, st):
    return {"heures": [t.astimezone(PARIS).strftime("%Y/%m/%d %H") for t in heures],
            "stations": {c: [valeurs(lo, la, t) for t in heures] for c, lo, la, d in st if d == "metro"}}


def prevision(jour, derniere, emis, st):
    """derniere.json de la tâche de copie : heures restantes du jour, « lendemain » et « apres » (après-demain)."""
    J1, J2 = jour + dt.timedelta(days=1), jour + dt.timedelta(days=2)
    cle = derniere.astimezone(PARIS).strftime("%Y/%m/%d %H")
    return {"emis": emis.isoformat(), "jour": jour.isoformat(), "base": {p: cle for p in ("NO2", "O3", "PM10", "PM25")},
            **bloc([t for t in heures_paris(jour) if t > derniere], st), "lendemain": {"jour": J1.isoformat(), **bloc(heures_paris(J1), st)},
            "apres": {"jour": J2.isoformat(), "stations": {c: valeurs(lo, la, heures_paris(J2)[12]) for c, lo, la, d in st if d == "metro"}}}


def outremer(jour, st, niveau=30.0, territoires=("971", "972", "973")):
    """Clé « outremer » de derniere.json : moyenne journalière prévue des PM10, demain et après-demain (niveau + 10 à chaque territoire suivant)."""
    v = {c: round(niveau + 10 * territoires.index(d), 1) for c, lo, la, d in st if d in territoires}
    return {"polluant": "PM10", "cams": "2026-12-25-00", "jours": {(jour + dt.timedelta(days=k)).isoformat(): v for k in (1, 2)},
            "erreur": {**{d: [3, 4, 6, 8, 11, 13, 17, 30] for d in territoires}, "bornes": [10, 15, 20, 25, 30, 40, 50]}}


def branche_donnees(maintenant, retard=2, jour_prevision=None, avec_prevision=True, st=None):
    """Fichiers de la branche « donnees » à l'instant « maintenant » (chemin → contenu).
    retard : heures entre la dernière mesure et maintenant ; jour_prevision : jour des prévisions émises (par défaut, le jour courant à Paris)."""
    st = st or stations(); J = maintenant.astimezone(PARIS).date(); V = J - dt.timedelta(days=1)
    der = maintenant.astimezone(UTC).replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=retard)
    F, etat = {}, {"maj": maintenant.astimezone(PARIS).isoformat(), "fichiers": {}, "compacts": {}}
    for d in (V, J):
        txt = fichier_lcsqa(d, der, st)
        if txt: nom = "FR_E2_%s.csv" % d; F["lcsqa/compact/" + nom] = txt; etat["compacts"][d.isoformat()] = "compact/" + nom
    F["lcsqa/etat.json"] = json.dumps(etat)
    if avec_prevision: F["prevision/derniere.json"] = json.dumps(prevision(jour_prevision or J, der, maintenant, st))
    return F
