# Quel Air : tests des calculs isolés (src/js/calcul/ : indice, classes, dates, valeurs atypiques), sans ouvrir la page.
# Résultats attendus écrits ici ou recalculés autrement en Python : ne pas les recopier depuis la page.
import datetime as dt, json, math, random, re, statistics
import pytest
import donnees_fictives as DF

BORNES = [40, 90, 120, 230, 340]
FUSEAUX = {"971": -4, "972": -4, "973": -3, "974": 4, "976": 3}


def test_calculs_independants_de_la_page(calcul):
    """Un calcul isolé ne lit ni l'écran, ni le réseau, ni l'état de la page, ni l'heure qu'il est."""
    for nom, texte in calcul.textes.items():
        code = re.sub(r"/\*.*?\*/", "", texte, flags=re.S); code = re.sub(r"\s//.*", "", code)
        assert not re.search(r"(?<!\.)\b(document|window|location|localStorage|navigator|fetch|map|GEO|state|PREV|PREVH|RELIEF|REGLAGES|Date\.now)\b|new Date\(\)", code), nom


# ---------------------------------------------------------------- indice
def test_classe_aux_bornes(calcul):
    """Une valeur égale à la borne reste dans la classe basse ; juste au-dessus, elle passe dans la suivante."""
    assert calcul.js("[0, 1e5].map(v => classeSelon(%s, v))" % BORNES) == [1, 6]
    for i, b in enumerate(BORNES): assert calcul.js("[%s, %s].map(v => classeSelon(%s, v))" % (b, b + 0.01, BORNES)) == [i + 1, i + 2]


@pytest.mark.parametrize("classes, q, domp", [([1, 3, 2, 0, 0], 3, 1), ([2, 2, 1, 2, 0], 2, 0), ([0, 0, 0, 0, 4], 4, 4), ([0, 0, 0, 0, 0], 0, -1)])
def test_pire_polluant(calcul, classes, q, domp):
    """L'indice est la pire classe ; à égalité, le premier polluant l'emporte ; sans mesure, ni indice ni polluant."""
    assert calcul.js("indicePire(%s)" % classes) == {"q": q, "domp": domp}


def test_probabilites(calcul):
    """Comparées à la loi normale et à la loi de Laplace calculées en Python ; la somme des six classes fait 1."""
    lois = {"G": lambda x: 0.5 * math.erfc(-x / math.sqrt(2)), "L": lambda x: 0.5 * math.exp(math.sqrt(2) * x) if x < 0 else 1 - 0.5 * math.exp(-math.sqrt(2) * x)}
    for loi, F in lois.items():
        for v, sg in ((65, 8), (40, 5), (115, 30), (400, 20)):
            c = [0] + [F((b - v) / sg) for b in BORNES] + [1]; P = calcul.js("[1,2,3,4,5,6].map(q => probSelon(%s, q, %s, %s, '%s'))" % (BORNES, v, sg, loi))
            assert P == pytest.approx([b - a for a, b in zip(c, c[1:])], abs=1e-6) and sum(P) == pytest.approx(1, abs=1e-6)
    assert calcul.js("probSelon(%s, 2, 65, 0, 'G')" % BORNES) == 1


# ---------------------------------------------------------------- dates et heures
@pytest.mark.parametrize("instant", ["2026-12-25T22:59:00", "2026-12-25T23:01:00", "2026-12-31T23:30:00", "2026-07-14T21:59:00", "2026-07-14T22:01:00", "2026-03-29T00:59:00", "2026-03-29T01:00:00", "2026-10-25T00:30:00", "2026-10-25T01:30:00"])
def test_jour_et_heure_de_paris(calcul, instant):
    t = dt.datetime.fromisoformat(instant).replace(tzinfo=DF.UTC).astimezone(DF.PARIS)
    assert calcul.js("[-1, 0, 1, 2].map(n => jourParis(new Date('%sZ'), n))" % instant) == [(t.date() + dt.timedelta(days=n)).isoformat() for n in (-1, 0, 1, 2)]
    assert calcul.js("heureDeParis(new Date('%sZ'))" % instant) == t.hour


def test_heure_du_fichier_en_heure_de_paris(calcul):
    """Toutes les heures de deux ans, changements d'heure compris : TU en métropole, heure locale outre-mer."""
    for dec, pas in ((0, 1), (-4, 7), (-3, 7), (4, 7), (3, 7)):
        t0 = dt.datetime(2026, 1, 1); loc = [t0 + dt.timedelta(hours=k) for k in range(0, 2 * 8760, pas)]
        att = [(t - dt.timedelta(hours=dec)).replace(tzinfo=DF.UTC).astimezone(DF.PARIS).strftime("%Y/%m/%d %H") for t in loc]
        lu = calcul.js("%s.map(function(d){ return cleParis(d,%d); })" % ([t.strftime("%Y/%m/%d %H:00:00") for t in loc], dec))
        assert lu == att


@pytest.mark.parametrize("org, dec", [("ATMO GRAND EST", 0), ("AIRPARIF", 0), ("MADININAIR", -4), ("GWAD'AIR", -4), ("ATMO GUYANE", -3),
                                      ("ATMO RÉUNION", 4), ("ATMO REUNION", 4), ("HAWA MAYOTTE", 3), ("", 0)])
def test_decalage_des_territoires(calcul, org, dec): assert calcul.js('decalageOrg("%s")' % org) == dec


def test_heure_de_paris_en_instant(calcul):
    """Conversion inverse. L'heure qui n'existe pas (mars) est exclue ; l'heure double (octobre) peut donner l'un ou l'autre instant."""
    t0 = dt.datetime(2026, 1, 1, tzinfo=DF.UTC); T = [t0 + dt.timedelta(hours=k) for k in range(2 * 8760)]
    cles = [t.astimezone(DF.PARIS).strftime("%Y/%m/%d %H") for t in T]; bons = {}
    for c, t in zip(cles, T): bons.setdefault(c, []).append(t.timestamp() * 1000)
    for c, r in zip(cles, calcul.js("%s.map(cleTU)" % cles)): assert r in bons[c], c


def test_decalages_de_dates(calcul):
    for d, n, r in (("2026-12-31", 1, "2027-01-01"), ("2027-01-01", -1, "2026-12-31"), ("2028-02-28", 1, "2028-02-29"), ("2026-03-29", 1, "2026-03-30"), ("2026-10-25", -1, "2026-10-24")):
        assert calcul.js('plusJours("%s",%d)' % (d, n)) == r
    assert calcul.js('hkDecale("2026/12/31 23",1)') == "2027/01/01 00" and calcul.js('hkDecale("2027/01/01 00",-1)') == "2026/12/31 23"


def test_heure_locale_des_drom(calcul):
    """Chaque heure de deux ans : heure locale du territoire, avec le jour quand il n'est pas celui de Paris."""
    t0 = dt.datetime(2026, 1, 1, tzinfo=DF.UTC); T = [t0 + dt.timedelta(hours=k) for k in range(0, 2 * 8760, 5)]
    T = [t for t in T if (t + dt.timedelta(hours=1)).astimezone(DF.PARIS).hour != t.astimezone(DF.PARIS).hour != (t - dt.timedelta(hours=1)).astimezone(DF.PARIS).hour]   # heure double d'octobre exclue
    cles = [t.astimezone(DF.PARIS) for t in T]
    for dom, dec in FUSEAUX.items():
        att = []
        for t, p in zip(T, cles):
            l = t + dt.timedelta(hours=dec); att.append("%d h" % l.hour + (l.strftime(" le %d/%m") if l.day != p.day else ""))
        assert calcul.js("%s.map(h => heureLocaleTxt(h, '%s'))" % ([p.strftime("%Y/%m/%d %H") for p in cles], dom)) == att
    assert calcul.js("[heureLocaleTxt('2026/12/27 10', 'metro'), heureLocaleTxt(null, '971')]") == ["", ""]


def test_dates_en_toutes_lettres(calcul):
    assert calcul.js("frDate('2026-12-27')") == "27/12/2026"
    assert calcul.js("jourLong('2026-12-27')") == "dimanche 27 décembre 2026"


# ---------------------------------------------------------------- valeurs atypiques et pics isolés
# Seuils ronds, propres aux tests : ceux de la page (src/donnees/reglages.json) sont vérifiés dans test_calculs.py et test_prevision.py
S = {"R": 100, "K": 4, "NMIN": 3, "C": 5, "D": [50] * 5, "F": [3] * 5, "PLAF": [500] * 5, "PIC": {"T": [30, 30, 30, 30, 0], "F": 3, "FV": 2}}
SJ = json.dumps(S); H = ["2026/12/27 %02d" % h for h in range(24)]


def test_valeur_atypique(calcul):
    T = lambda v, vois: calcul.js("valeurAtypique(%s,2,%s,%s)" % (SJ, v, vois))
    assert T(80, [30, 10, 20]) == {"v": 80, "med": 20, "n": 3}                              # écart 60 et rapport 85/25 : les deux seuils sont dépassés
    assert T(70, [10, 20, 30]) is None                                                    # écart de 50 tout juste
    assert T(300, [200, 210, 220]) is None                                                # écart suffisant, rapport trop faible
    assert T(500, [1, 1]) is None and T(501, [1, 1]) == {"v": 501, "med": None, "n": 2}   # moins de trois voisines : seul le plafond compte
    assert T(80, [10, 20, 20, 30]) == {"v": 80, "med": 20, "n": 4}


def test_pic_isole(calcul):
    P = lambda v, av, ap, p=2, vois="[18,20,22]": calcul.js("picIsole(%s,%d,%s,%s,%s,%s)" % (SJ, p, v, av, ap, vois))
    assert P(70, 20, 15) == {"v": 70, "med": 20, "n": 3, "pic": 20}
    assert P(70, 20, 60) is None and P(60, 20, 15) is None                                # l'heure suivante reste haute ; trois fois tout juste
    assert P(70, "null", 15) is None and P(70, 20, "null") is None                        # une heure voisine manquante : pas de décision
    assert P(70, 20, 15, vois="[18,20]") is None and P(70, 20, 15, vois="[40,41,42]") is None   # trop peu de voisines ; voisines hautes elles aussi
    assert P(70, 20, 15, p=4) is None                                                     # SO₂ : pas testé


def test_voisines(calcul):
    """Même territoire, 100 km au plus, les quatre plus proches, sans la station elle-même."""
    L = [("A", 0, "metro"), ("B", 10, "metro"), ("C", 100, "metro"), ("D", 101, "metro"), ("E", 5, "971"), ("F", -20, "metro"), ("G", 30, "metro"), ("H", 40, "metro")]
    lst = json.dumps([{"code": c, "x": x, "y": 0, "dom": d} for c, x, d in L])
    assert calcul.js("(function(){ var L = %s; return voisines(%s,L,L[0]).map(function(i){ return L[i].code; }); })()" % (lst, SJ)) == ["B", "F", "G", "H"]


def reference(st):
    """Le même test refait en Python, station par station : {(station, heure, polluant): valeur écartée}."""
    out = {}
    for i, s in enumerate(st):
        d = sorted((math.dist((s["x"], s["y"]), (t["x"], t["y"])), j) for j, t in enumerate(st) if j != i and t["dom"] == s["dom"])
        vo = [j for e, j in d if e <= S["R"]][:S["K"]]
        for k, hk in enumerate(H):
            for p in range(5):
                val = lambda j, q: st[j]["h"].get(H[q], [None] * 5)[p] if 0 <= q < 24 else None
                v = val(i, k)
                if v is None: continue
                x = [val(j, k) for j in vo if val(j, k) is not None]; av, ap = val(i, k - 1), val(i, k + 1)
                if len(x) < 3: ote = v > 500
                else:
                    m = statistics.median(x); ote = v - m > 50 and (v + 5) / (m + 5) > 3
                    if not ote and s["dom"] == "metro" and p < 4 and av is not None and ap is not None:
                        b = max(av, ap); ote = v - b > 30 and v > 3 * b and v - m > 30 and v > 2 * m
                if ote: out[(i, hk, p)] = v
    return out


def test_marquage_d_une_journee(calcul):
    """Journée tirée au hasard, avec des trous et des valeurs folles : mêmes valeurs écartées qu'en Python, retirées des mesures et gardées à part."""
    a = random.Random(3); st = []
    for i in range(40):
        h = {hk: [None if a.random() < 0.1 else round(a.uniform(5, 30) * (a.choice([2.5, 4, 30]) if a.random() < 0.04 else 1), 1) for _ in range(5)] for hk in H if a.random() > 0.05}
        st.append({"code": "S%d" % i, "x": a.uniform(-90, 90), "y": a.uniform(-90, 90), "dom": "metro" if i < 30 else "974", "h": h})
    att = reference(st)
    n, apres = calcul.js("(function(){ var L = %s, n = marquerAtypiques(%s,L,%s); return [n,L]; })()" % (json.dumps(st), SJ, H))
    lu = {(i, hk, p): x["v"] for i, s in enumerate(apres) for hk, l in s.get("at", {}).items() for p, x in enumerate(l) if x}
    assert lu == att and n == len(att) > 30 and any("pic" in x for s in apres for l in s.get("at", {}).values() for x in l if x)
    for i, s in enumerate(st):
        for hk, l in s["h"].items(): assert apres[i]["h"][hk] == [None if (i, hk, p) in att else v for p, v in enumerate(l)]
