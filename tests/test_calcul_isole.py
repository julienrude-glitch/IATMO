# Quel Air : tests des calculs isolés (src/js/calcul/ : indice, classes, dates, valeurs atypiques, krigeage, dérives), sans ouvrir la page.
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


# ---------------------------------------------------------------- krigeage
HAS = random.Random(1)
XS = [round(HAS.uniform(-300, 300), 1) for _ in range(40)]; YS = [round(HAS.uniform(-300, 300), 1) for _ in range(40)]
ZS = [round(40 + 12 * math.sin(x / 90) + 8 * math.cos(y / 70) + HAS.gauss(0, 3), 2) for x, y in zip(XS, YS)]
VG = {"nug": 9, "sill": 90, "range": 100, "v": 100}


def modele(xs, ys, zs, opt="{}"): return "krigeModel0(%s,%s,%s,%s)" % (xs, ys, zs, opt)
def vg(**o): return str({**VG, **o})


def krigeage_reference(xs, ys, zs, x, y, v, zc=None, z=0, pep=None):
    """Krigeage ordinaire recalculé en Python, par le système direct (poids des stations) : (estimation, variance).
    zc, z : troisième coordonnée des stations et du point ; pep : pépite propre à chaque station."""
    import numpy as np
    P = np.column_stack([xs, ys, zc or [0] * len(xs)]); n = len(xs); C = lambda d: v["sill"] * np.exp(-3 * d / v["range"])
    A = np.ones((n + 1, n + 1)); A[n, n] = 0; A[:n, :n] = C(np.linalg.norm(P[:, None] - P, axis=2)) + np.diag(v["nug"] + np.array(pep or [0] * n))
    b = np.append(C(np.linalg.norm(P - [x, y, z], axis=1)), 1.0); w = np.linalg.solve(A, b)
    assert w[:n].sum() == pytest.approx(1)
    return float(w[:n] @ np.array(zs)), float(v["sill"] + v["nug"] - w @ b)


def test_krigeage_identique_au_calcul_direct(calcul):
    for x, y in ((0, 0), (120, -80), (XS[3], YS[3]), (900, 900)):
        z, s2 = krigeage_reference(XS, YS, ZS, x, y, VG)
        for opt in ("{vg:%s}" % vg(), "{vg:%s,valider:true}" % vg()):
            assert calcul.js("krigePredict(%s,%s,%s)" % (modele(XS, YS, ZS, opt), x, y)) == pytest.approx(z, abs=1e-6)
        assert calcul.js("krigeSigma(%s,%s,%s)" % (modele(XS, YS, ZS, "{vg:%s,valider:true}" % vg()), x, y)) == pytest.approx(math.sqrt(s2), abs=1e-6)


def test_station_retiree(calcul):
    """La validation croisée rapide donne les mêmes erreurs qu'un krigeage refait sans chaque station."""
    r = calcul.js("(function(){ var m = %s; return {e:Array.from(m.e), rmse:m.cv.rmse}; })()" % modele(XS, YS, ZS, "{vg:%s,valider:true}" % vg()))
    sans = lambda L, i: L[:i] + L[i + 1:]
    att = [ZS[i] - krigeage_reference(sans(XS, i), sans(YS, i), sans(ZS, i), XS[i], YS[i], VG)[0] for i in range(len(ZS))]
    assert r["e"] == pytest.approx(att, abs=1e-6) and r["rmse"] == pytest.approx(math.sqrt(sum(e * e for e in att) / len(att)), abs=1e-6)


def test_krigeage_passe_par_les_stations_sans_pepite(calcul):
    v = calcul.js("(function(){ var X=%s, Y=%s, m = %s; return X.map(function(x,i){ return krigePredict(m,x,Y[i]); }); })()" % (XS, YS, modele(XS, YS, ZS, "{vg:%s}" % vg(nug=0))))
    assert v == pytest.approx(ZS, abs=1e-6)


def test_krigeage_cas_limites(calcul):
    K = lambda xs, ys, zs, x=10, y=10: calcul.js("krigePredict(%s,%s,%s)" % (modele(xs, ys, zs, "{valider:true}"), x, y))
    assert calcul.js(modele([], [], [])) is None and calcul.js("krigePredict(null,0,0)") is None        # aucune station : pas de valeur, et non zéro
    assert K([0], [0], [17]) == pytest.approx(17) and 10 <= K([0, 50], [0, 0], [10, 20]) <= 20               # une ou deux stations
    assert K(XS, YS, [25] * 40) == pytest.approx(25)                                                         # même valeur partout
    assert K([0, 0, 50, 90, 10], [0, 0, 10, 40, 80], [10, 12, 14, 9, 11]) is not None                        # deux stations au même endroit


def test_jamais_de_concentration_negative(calcul):
    """À côté d'une station basse et d'une station haute, l'estimation brute passe sous zéro : le calcul doit rendre 0."""
    m = modele([0, 10, 80, -90, 5], [0, 0, 60, 40, -90], [0, 300, 0, 0, 0], "{vg:%s}" % vg(nug=0, range=300)); X = list(range(-60, 0, 3))
    brut, rendu = calcul.js("(function(){ var m = %s, X = %s; return [true,false].map(function(b){ return X.map(function(x){ return krigePredict(m,x,0,0,b); }); }); })()" % (m, X))
    assert min(brut) < -0.1 and rendu == [max(0, v) for v in brut]


def test_portee_plafonnee(calcul):
    """Portée du variogramme : 120 km au plus, même pour un champ très étendu."""
    zs = [round(30 + x / 20, 2) for x in XS]
    assert 0 < calcul.js("variogramme(%s,%s,%s).range" % (XS, YS, zs)) <= 120


def test_racine_carree_aller_retour(calcul):
    for v in (0, 0.3, 12, 250): assert calcul.js("racInv(racT(%s),0)" % v) == pytest.approx(v, abs=1e-9)
    assert calcul.js("racInv(-1,0)") == 0


def test_altitude_et_pepite_propre(calcul):
    """Troisième coordonnée (altitude, ozone et PM₁₀) et pépite propre à une station (trafic, particules), avec et sans validation croisée."""
    a = random.Random(2); zc = [round(a.uniform(0, 80), 1) for _ in XS]; pep = [100 if i % 7 == 0 else 0 for i in range(len(XS))]
    for x, y, z in ((0, 0, 0), (50, -120, 60), (XS[7], YS[7], zc[7])):
        att, s2 = krigeage_reference(XS, YS, ZS, x, y, VG, zc, z, pep)
        for valider in ("false", "true"):
            m = modele(XS, YS, ZS, "{vg:%s,zc:%s,pep:%s,valider:%s}" % (vg(), zc, pep, valider))
            assert calcul.js("krigePredict(%s,%s,%s,%s)" % (m, x, y, z)) == pytest.approx(att, abs=1e-6)


def test_variance_pour_la_racine_carree(calcul):
    """racSig2 : variance de krigeage avec les 12 stations les plus proches, comparée au calcul direct sur ces mêmes stations."""
    for x, y in ((0, 0), (120, -80), (250, 250)):
        pr = sorted(range(len(XS)), key=lambda i: math.hypot(XS[i] - x, YS[i] - y))[:12]; p = lambda L: [L[i] for i in pr]
        s2 = krigeage_reference(p(XS), p(YS), p(ZS), x, y, VG)[1]
        assert calcul.js("racSig2(%s,null,%s,%s,0)" % (modele(XS, YS, ZS, "{vg:%s}" % vg()), x, y)) == pytest.approx(s2, abs=1e-3)      # covariances gardées en réels simples
    for v in (0, 3, 40): assert calcul.js("racD2(%s)" % v) == pytest.approx(((math.sqrt(v + 0.5005) - math.sqrt(v + 0.4995)) / 0.001) ** 2, rel=1e-3)


def test_variogramme_retrouve(calcul):
    """Champ simulé à portée et pépite connues (moyenne de 30 tirages) : le palier est retrouvé, et la pépite reste minoritaire."""
    import numpy as np
    g = np.random.default_rng(5); r = []
    for _ in range(30):
        X, Y = g.uniform(-300, 300, (2, 150)); C = 90 * np.exp(-3 * np.hypot(X[:, None] - X, Y[:, None] - Y) / 80) + 10 * np.eye(150)
        r.append(calcul.js("(function(){ var v = variogramme(%s,%s,%s); return [v.nug,v.sill,v.range]; })()" % (X.tolist(), Y.tolist(), (np.linalg.cholesky(C) @ g.normal(size=150)).tolist())))
    nug, sill, portee = np.mean(r, axis=0); assert nug + sill == pytest.approx(100, rel=0.15) and nug < 30 and 50 < portee < 110


def test_meme_resultat_dans_un_fil(calcul):
    """Le texte de calculKrigeage suffit à lui seul, comme dans un fil de calcul : aucune fonction ni variable extérieure."""
    code = "%s" % modele(XS, YS, ZS, "{valider:true}")
    seul = calcul.js("""new Promise(function(ok,rej){
      var w = new Worker(URL.createObjectURL(new Blob(['"use strict"; var K = ('+String(calculKrigeage)+')(), krigeModel0 = K.krigeModel0; var m = %s; postMessage([m.cv.rmse,K.krigePredict(m,20,30),K.krigeSigma(m,20,30)]);'])));
      w.onmessage = function(e){ ok(e.data); }; w.onerror = function(e){ rej(new Error(e.message)); }; })""" % code)
    assert seul == calcul.js("(function(){ var m = %s; return [m.cv.rmse,krigePredict(m,20,30),krigeSigma(m,20,30)]; })()" % code)


# ---------------------------------------------------------------- dérives : Prev'air, population, relief, vent
PREVAIR = "{nx:60,ny:60,lon0:0,dlon:0.1,lat0:44,dlat:0.1,data:Float64Array.from({length:3600},function(_,k){ return 10+2*(k%60)+Math.floor(k/60); })}"     # 10 + 20·lon + 10·(lat − 44)
VENT = "{lon0:-1,lat0:51,pas:0.1,ni:80,nj:80,ev:0.25,u:new Int8Array(6400).fill(12),v:Int8Array.from({length:6400},function(_,k){ return k%80; })}"      # u = 3 m/s, v croît vers l'est
RELIEF = "{ok:true,a:Int16Array.from({length:1550*1050},function(_,k){ return k%1550; }),b:new Int16Array(310*210).fill(500)}"                          # altitude croissante vers l'est, moyenne large 500 m
HABITANTS = [v for i in range(400) for v in (round(random.Random(i).uniform(0, 5.9), 2), round(random.Random(1000 + i).uniform(44, 49.9), 2), random.Random(2000 + i).randint(50, 90000))]
SOURCES = "{prev:%s,urb:urbPrepare(%s,5),relief:%s}" % (PREVAIR, HABITANTS, RELIEF)
prevair = lambda lon, lat: 10 + 20 * lon + 10 * (lat - 44)
altitude = lambda lon: (lon + 5.5) / 0.01 - 0.5
vent = lambda lon: math.log(math.hypot(3, ((lon + 1) / 0.1 - 0.5) * 0.25) + 0.5)


def population(lon, lat):
    """Variable de population recalculée en Python : noyau gaussien de 5 km, sans découpage en cases."""
    d2 = lambda o: ((HABITANTS[o] - lon) * 111.32 * math.cos(math.radians(lat))) ** 2 + ((HABITANTS[o + 1] - lat) * 110.57) ** 2
    return math.log10(1 + sum(HABITANTS[o + 2] * math.exp(-d2(o) / 50) for o in range(0, len(HABITANTS), 3)))


def test_prevair_au_point(calcul):
    P = lambda lon, lat, g=PREVAIR: calcul.js("prevairAu(%s,%s,%s)" % (g, lon, lat))
    assert P(2.345, 46.78) == pytest.approx(prevair(2.345, 46.78)) and P(0, 44) == pytest.approx(10)
    assert P(-0.01, 45) is None and P(2, 49.95) is None and P(2, 45, "null") is None                       # hors de la grille, ou pas de Prev'air
    assert P(0.05, 44.05, "Object.assign(%s,{data:new Float64Array(3600).fill(NaN)})" % PREVAIR) is None     # sans donnée : pas de valeur, et non zéro


def test_population_au_point(calcul):
    pts = [(2.35, 48.86), (0.5, 44.5), (HABITANTS[0], HABITANTS[1]), (5.2, 47.13)]
    r = calcul.js("(function(){ var G = urbPrepare(%s,5); return %s.map(function(a){ return [urbAu(G,a[0],a[1]),urbAu(G,a[0],a[1])]; }); })()" % (HABITANTS, [list(a) for a in pts]))
    for (lon, lat), (v, memoire) in zip(pts, r): assert v == memoire == pytest.approx(population(lon, lat), abs=0.02)
    assert calcul.js("urbAu(urbPrepare(%s,5),-4,48)" % HABITANTS) == 0                                       # personne aux alentours


def test_relief_et_vent_au_point(calcul):
    R = lambda lon, lat, g=RELIEF: calcul.js("(function(){ var s = [-1,-1]; return [reliefAu(%s,%s,%s,s),s[0],s[1]]; })()" % (g, lon, lat))
    ok, a, rel = R(3.217, 46); assert ok and a == pytest.approx(altitude(3.217)) and rel == pytest.approx(altitude(3.217) - 500)
    assert R(3, 46, "{ok:false}") == [False, -1, -1] and R(3, 46, "Object.assign(%s,{b:new Int16Array(65100).fill(-32768)})" % RELIEF) == [False, -1, -1]
    assert calcul.js("ventLog(%s,2.5,46)" % VENT) == pytest.approx(vent(2.5))
    assert calcul.js("ventLog(%s,12,46)" % VENT) is None and calcul.js("ventLog(Object.assign(%s,{u:new Int8Array(6400).fill(-128)}),2.5,46)" % VENT) is None


def stations_derive(pente=0.8, n=60):
    a = random.Random(9); L = []
    for i in range(n):
        lon, lat = round(a.uniform(0.2, 5.6), 3), round(a.uniform(44.2, 49.6), 3)
        z = 5 + pente * prevair(lon, lat) + 3 * population(lon, lat) + 0.01 * altitude(lon) + 4 * vent(lon) + a.gauss(0, 3)
        L.append({"x": round(lon * 78, 2), "y": round(lat * 111, 2), "z": round(z, 3), "lon": lon, "lat": lat, "reel": True, "code": "S%d" % i})
    return L


def test_regression_de_la_derive(calcul):
    """Coefficients de la dérive comparés aux moindres carrés de numpy, avec et sans Prev'air."""
    import numpy as np
    L = stations_derive(); z = np.array([s["z"] for s in L]); un = np.ones(len(L))
    P = np.array([prevair(s["lon"], s["lat"]) for s in L]); U = np.array(calcul.js("(function(){ var G = urbPrepare(%s,5); return %s.map(function(s){ return urbAu(G,s.lon,s.lat); }); })()" % (HABITANTS, json.dumps(L))))
    A = np.array([altitude(s["lon"]) for s in L]); W = np.array([vent(s["lon"]) for s in L])
    aj = lambda pts, o, s=SOURCES: calcul.js("(function(){ var d = ajusterDerive(%s,%s,%s); return d && {a:d.a,b:d.b,c:d.c,e:d.e||null,r2:d.r2,n:d.q.length}; })()" % (json.dumps(pts), s, o))
    def compare(d, *cols):
        M = np.column_stack((un,) + cols); co, *_ = np.linalg.lstsq(M, z, rcond=None); r2 = 1 - ((z - M @ co) ** 2).sum() / ((z - z.mean()) ** 2).sum()
        assert d["n"] == len(L) and d["r2"] == pytest.approx(r2, abs=1e-6); return co
    d = aj(L, "{urb:false}"); assert [d["a"], d["b"]] == pytest.approx(list(compare(d, P)), rel=1e-5) and d["c"] == 0                                    # Prev'air seul
    d = aj(L, "{urb:true}"); assert [d["a"], d["b"], d["c"]] == pytest.approx(list(compare(d, P, U)), rel=1e-5)                                         # Prev'air et population
    sans = SOURCES.replace("prev:" + PREVAIR, "prev:null")
    d = aj(L, "{urb:true,sec:true}", sans); assert [d["a"], d["c"]] == pytest.approx(list(compare(d, U)), rel=1e-5) and d["b"] == 0                     # population seule
    assert aj(L, "{urb:true,sec:false}", sans) is None and aj(L[:9], "{urb:true,sec:true}") is None                                                       # pas de secours, ou trop peu de stations
    inverse = stations_derive(-0.8); d = aj(inverse, "{urb:true,sec:true}"); assert d["b"] == 0                                                           # pente négative : Prev'air écarté


def test_regression_avec_relief_et_vent(calcul):
    """Relief et vent ajoutés : R² jamais inférieur ; sans vent de l'heure ou sans relief, la dérive habituelle est gardée."""
    # altitude, relief relatif et vent ne doivent pas être proportionnels ici : grille large variable
    S = SOURCES.replace("b:new Int16Array(310*210).fill(500)", "b:Int16Array.from({length:310*210},function(_,k){ return (k*7919)%900; })"); L = json.dumps(stations_derive())
    r = calcul.js("""(function(){ var S = %s, L = %s, V = %s, f = function(v,s){ var d = ajusterDerive(L,s||S,{urb:true,sec:true,V:v}); return {r2:d.r2,e:d.e||null,b:d.b}; };
      return [f(null),f(V),f(V,Object.assign({},S,{relief:{ok:false}}))]; })()""" % (S, L, VENT))
    assert r[0]["e"] is None and len(r[1]["e"]) == 3 and r[1]["b"] > 0 and r[1]["r2"] >= r[0]["r2"] and r[2] == r[0]


def test_valeur_de_fond_au_point(calcul):
    """fondAu : dérive + résidu krigé, retour de la racine carrée, bornes du relief et du vent, krigeage ordinaire hors de Prev'air."""
    F = lambda d, lon=2.5, lat=46.5, mod="{constant:true,moy:33}": calcul.js("fondAu({drift:%s,mod:%s},0,0,%s,%s,%s)" % (d, mod, lon, lat, SOURCES))
    K = "mod:{constant:true,moy:2}"; P = prevair(2.5, 46.5)                                                 # résidu krigé : 2 partout
    assert F("null") == 33 and F("{a:1,b:0.5,c:0,%s}" % K, lon=8) == 33                                      # sans dérive, ou hors de Prev'air : krigeage ordinaire
    assert F("{a:1,b:0.5,c:0,%s}" % K) == pytest.approx(1 + 0.5 * P + 2)
    assert F("{a:1,b:0,c:3,um:0,uM:1.5,%s}" % K, lon=2.35, lat=48.86) == pytest.approx(1 + 3 * min(1.5, population(2.35, 48.86)) + 2, abs=0.1)     # population bornée aux stations
    assert F("{a:-500,b:0.5,c:0,%s}" % K) == 0                                                               # jamais négatif
    assert F("{a:1,b:0.5,c:0,rac:1,pep:null,%s}" % K) == pytest.approx((1 + 0.5 * math.sqrt(P + 0.5) + 2) ** 2 - 0.5)
    e = "e:[0.01,0,0],V:%s,am:0,aM:600,am0:300,rm:-9,rM:9,rm0:0,wm:0,wM:3,wm0:1,xm:0,xM:6,xb:3" % VENT       # altitude au point : 799,5 m, bornée à 600 m, donc terme 6
    assert F("{a:1,b:0.5,c:0,dm:0,dM:900,zM:900,%s,%s}" % (e, K)) == pytest.approx(1 + 0.5 * P + 6 + 2)
    assert F("{a:1,b:0.5,c:0,dm:0,dM:900,zM:5,%s,%s}" % (e, K)) == pytest.approx(1 + 0.5 * P + 3 + 2)         # au-dessus de la station la plus haute : terme moyen des stations
    assert F("{a:1,b:0.5,c:0,dm:0,dM:10,zM:900,%s,%s}" % (e, K)) == pytest.approx(12)                         # dérive bornée à celle des stations


def test_derives_dans_un_fil(calcul):
    """Les textes de calculKrigeage et de calculDerives suffisent à eux seuls, comme dans un fil de calcul."""
    code = """var S = %s, V = %s, d = ajusterDerive(%s,S,{urb:true,sec:true,V:V}), m = krigeModel0(d.q.map(function(a){ return a.x; }),d.q.map(function(a){ return a.y; }),d.q.map(function(a){ return a.z; }),{valider:true});
      return [[1.5,46],[3.3,48.2],[9,46]].map(function(a){ return fondAu({drift:{a:d.a,b:d.b,c:d.c,um:0,uM:5,mod:m},mod:m},a[0]*78,a[1]*111,a[0],a[1],S); });""" % (SOURCES, VENT, json.dumps(stations_derive()))
    noms = "var krigeModel0 = K.krigeModel0, urbPrepare = D.urbPrepare, ajusterDerive = D.ajusterDerive, fondAu = D.fondAu;"
    seul = calcul.js("""new Promise(function(ok,rej){
      var w = new Worker(URL.createObjectURL(new Blob(['"use strict"; var K = ('+String(calculKrigeage)+')(), D = ('+String(calculDerives)+')(K); '+%s+' postMessage((function(){ '+%s+' })());'])));
      w.onmessage = function(e){ ok(e.data); }; w.onerror = function(e){ rej(new Error(e.message)); }; })""" % (json.dumps(noms), json.dumps(code)))
    assert seul == calcul.js("(function(){ %s })()" % code) and all(v is not None and v > 0 for v in seul)
