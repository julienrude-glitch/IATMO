# Quel Air : tests des calculs isolés (src/js/calcul/ : indice, classes, dates), sans ouvrir la page.
# Résultats attendus écrits ici ou recalculés autrement en Python : ne pas les recopier depuis la page.
import datetime as dt, math, re
import pytest
import donnees_fictives as DF

BORNES = [40, 90, 120, 230, 340]
FUSEAUX = {"971": -4, "972": -4, "973": -3, "974": 4, "976": 3}


def test_calculs_independants_de_la_page(calcul):
    """Un calcul isolé ne lit ni l'écran, ni le réseau, ni l'état de la page, ni l'heure qu'il est."""
    for nom, texte in calcul.textes.items():
        code = re.sub(r"/\*.*?\*/", "", texte, flags=re.S); code = re.sub(r"\s//.*", "", code)
        assert not re.search(r"\b(document|window|location|localStorage|navigator|fetch|map|GEO|state|PREV|PREVH|RELIEF|REGLAGES|Date\.now)\b|new Date\(\)", code), nom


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
