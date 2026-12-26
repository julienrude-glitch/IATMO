# Quel Air : tests unitaires des calculs sensibles de la page (index.html) : indice, dates et heures, données manquantes, krigeage.
# Les fonctions sont appelées dans la page elle-même. Les résultats attendus sont écrits ici, ou recalculés autrement en Python :
# ne pas les recopier depuis la page.
import datetime as dt, json, math, random
import pytest
import donnees_fictives as DF

NO2, O3, PM10, PM25, SO2 = range(5)
# Bornes hautes des classes 1 à 5 (µg/m³) : indice européen de l'AEE, grille d'origine (affichée par défaut) et grille révisée de 2025
GRILLES = {False: [[40, 90, 120, 230, 340], [50, 100, 130, 240, 380], [20, 40, 50, 100, 150], [10, 20, 25, 50, 75], [100, 200, 350, 500, 750]],
           True: [[10, 25, 60, 100, 150], [60, 100, 120, 160, 180], [15, 45, 120, 195, 270], [5, 15, 50, 90, 140], [20, 40, 125, 190, 275]]}


# ---------------------------------------------------------------- indice
@pytest.mark.parametrize("g2025", [False, True])
def test_classes_aux_bornes(calculs, g2025):
    """Une valeur égale à la borne reste dans la classe basse ; juste au-dessus, elle passe dans la suivante."""
    calculs.js("state.g25 = %s" % str(g2025).lower())
    try:
        for p, bornes in enumerate(GRILLES[g2025]):
            assert calculs.js("classeG(%d,0)" % p) == 1
            for i, b in enumerate(bornes):
                assert calculs.js("[classeG(%d,%s), classeG(%d,%s)]" % (p, b, p, b + 0.01)) == [i + 1, i + 2], "polluant %d, borne %s" % (p, b)
            assert calculs.js("classeG(%d,1e5)" % p) == 6
    finally: calculs.js("state.g25 = false")


def test_indice_du_pire_polluant(calculs):
    """L'indice au point est la classe la plus élevée des polluants, et le polluant déterminant est bien celui-là."""
    for lon, lat in ((2.35, 48.86), (5.37, 43.3), (-1.55, 47.22), (-61.07, 14.61)):
        r = calculs.js("(function(){ var r = geoPoint(%s,%s,0,null); return r && {val:r.val, subs:r.subs, q:r.q, domp:r.domp}; })()" % (lon, lat))
        assert r, "pas de valeur au point"
        att = [0 if v is None else 1 + sum(v > b for b in GRILLES[False][p]) for p, v in enumerate(r["val"])]
        assert r["subs"] == att and r["q"] == max(att) and att[r["domp"]] == r["q"]


def test_probabilites_des_classes(calculs):
    """Les probabilités des six classes font 1, et la classe de l'estimation est la plus probable loin des bornes."""
    for loi in ("L", "G"):
        for p, v, sg in ((NO2, 65, 8), (O3, 75, 10), (PM10, 30, 4), (PM25, 5, 2)):
            P = calculs.js("[1,2,3,4,5,6].map(function(q){ return probClasse(%d,q,%s,%s,'%s'); })" % (p, v, sg, loi))
            assert sum(P) == pytest.approx(1, abs=1e-6) and min(P) >= -1e-9
            assert P.index(max(P)) + 1 == calculs.js("classeG(%d,%s)" % (p, v))


# ---------------------------------------------------------------- dates et heures
def test_heure_du_fichier_en_heure_de_paris(calculs):
    """Toutes les heures de deux ans, changements d'heure compris : TU en métropole, heure locale outre-mer."""
    for dec, pas in ((0, 1), (-4, 7), (-3, 7), (4, 7), (3, 7)):
        t0 = dt.datetime(2026, 1, 1); loc = [t0 + dt.timedelta(hours=k) for k in range(0, 2 * 8760, pas)]
        att = [(t - dt.timedelta(hours=dec)).replace(tzinfo=DF.UTC).astimezone(DF.PARIS).strftime("%Y/%m/%d %H") for t in loc]
        lu = calculs.js("%s.map(function(d){ return cleParis(d,%d); })" % ([t.strftime("%Y/%m/%d %H:00:00") for t in loc], dec))
        assert lu == att


@pytest.mark.parametrize("org, dec", [("ATMO GRAND EST", 0), ("AIRPARIF", 0), ("MADININAIR", -4), ("GWAD'AIR", -4), ("ATMO GUYANE", -3),
                                      ("ATMO RÉUNION", 4), ("ATMO REUNION", 4), ("HAWA MAYOTTE", 3), ("", 0)])
def test_decalage_des_territoires(calculs, org, dec): assert calculs.js('decalageOrg("%s")' % org) == dec


def test_heure_de_paris_en_instant(calculs):
    """Conversion inverse. L'heure qui n'existe pas (mars) est exclue ; l'heure double (octobre) peut donner l'un ou l'autre instant."""
    t0 = dt.datetime(2026, 1, 1, tzinfo=DF.UTC); T = [t0 + dt.timedelta(hours=k) for k in range(2 * 8760)]
    cles = [t.astimezone(DF.PARIS).strftime("%Y/%m/%d %H") for t in T]; bons = {}
    for c, t in zip(cles, T): bons.setdefault(c, []).append(t.timestamp() * 1000)
    for c, r in zip(cles, calculs.js("%s.map(cleTU)" % cles)): assert r in bons[c], c


def test_decalages_de_dates(calculs):
    for d, n, r in (("2026-12-31", 1, "2027-01-01"), ("2027-01-01", -1, "2026-12-31"), ("2028-02-28", 1, "2028-02-29"), ("2026-03-29", 1, "2026-03-30"), ("2026-10-25", -1, "2026-10-24")):
        assert calculs.js('plusJours("%s",%d)' % (d, n)) == r
    assert calculs.js('hkDecale("2026/12/31 23",1)') == "2027/01/01 00" and calculs.js('hkDecale("2027/01/01 00",-1)') == "2026/12/31 23"


@pytest.mark.parametrize("instant, jour", [("2026-12-25T22:59:00Z", "2026-12-25"), ("2026-12-25T23:01:00Z", "2026-12-26"), ("2026-12-31T23:30:00Z", "2027-01-01"),
                                           ("2026-07-14T21:59:00Z", "2026-07-14"), ("2026-07-14T22:01:00Z", "2026-07-15")])
@pytest.mark.parametrize("fuseau", ["Europe/Paris", "America/Martinique", "Pacific/Auckland"])
def test_jour_de_paris_quel_que_soit_le_visiteur(ouvrir, instant, jour, fuseau):
    """Le jour affiché est celui de Paris, même pour un visiteur dont l'ordinateur est à l'heure d'un autre pays."""
    p = ouvrir(dt.datetime.fromisoformat(instant), {}, attendre=False, fuseau=fuseau); d = dt.date.fromisoformat(jour)
    assert p.js("[parisDate(-1), parisDate(0), parisDate(1)]") == [(d + dt.timedelta(days=k)).isoformat() for k in (-1, 0, 1)]


# ---------------------------------------------------------------- données manquantes
def lire(calculs, lignes, tete=DF.TETE):
    """parseE2 sur un petit fichier, sans toucher aux données de la page ouverte."""
    return calculs.js("""(function(){ var S = Object.assign({},GEO), r = {};
      try{ r.n = parseE2(%s,false); r.meas = GEO.meas; r.exclus = Object.keys(GEO.exclus); r.traf = Object.keys(GEO.traf); }catch(e){ r.erreur = e.message; }
      Object.assign(GEO,S); return r; })()""" % json.dumps("\n".join([tete] + lignes)))


def ligne(pol="NO2", valeur="12.5", validite="1", code="FR01011", infl="Fond", impl="Urbaine", heure="10"):
    return "2026/12/25 %s:00:00;ATMO TEST;%s;Station;%s;%s;%s;%s;%s" % (heure, code, impl, pol, infl, valeur, validite)


def test_mesures_invalides_ou_vides_jamais_lues_comme_zero(calculs):
    r = lire(calculs, [ligne("NO2", "12.5"), ligne("O3", ""), ligne("PM10", "30", "0"), ligne("PM2.5", "9", "-1"), ligne("SO2", "abc"), ligne("CO", "4")])
    assert r["n"] == 1 and r["meas"]["FR01011"]["h"] == {"2026/12/25 11": [12.5, None, None, None, None]}


def test_formats_de_valeurs(calculs):
    r = lire(calculs, ['"2026-12-25 10:00:00";"X";"FR01011";"S";"Urbaine";"no2";"Fond";"12,5";"1"\r', ligne("O3", "-0.4"), ligne("PM10", "0"), ""])
    assert r["meas"]["FR01011"]["h"]["2026/12/25 11"] == [12.5, 0, 0, None, None]           # virgule, guillemets, valeur négative ramenée à 0, vrai 0 gardé


def test_stations_hors_fond_ecartees(calculs):
    r = lire(calculs, [ligne(), ligne(code="FR01012", infl="Trafic"), ligne(code="FR01014", infl="Industrielle")])
    assert list(r["meas"]) == ["FR01011"] and sorted(r["exclus"]) == ["FR01012", "FR01014"] and r["traf"] == ["FR01012"]


def test_fichiers_inutilisables(calculs):
    assert "colonnes" in lire(calculs, [ligne()], tete="a;b;c")["erreur"]
    assert "aucune mesure" in lire(calculs, [ligne(validite="0")])["erreur"] and "aucune mesure" in lire(calculs, [])["erreur"]


def test_station_qui_ne_mesure_pas_un_polluant(ouvrir):
    """Une station sur deux sans PM₁₀, et aucun SO₂ : la carte reste calculée, sans valeur inventée ni zéro dans les mesures."""
    t = DF.paris("2026-12-25 15:20"); F = DF.branche_donnees(t); st = {s[0]: i for i, s in enumerate(DF.stations())}
    for k in [k for k in F if k.endswith(".csv")]:
        F[k] = "\n".join(l for l in F[k].split("\n") if not (";PM10;" in l and st[l.split(";")[2]] % 2))
    p = ouvrir(t, F)
    r = p.js("""(function(){ var hk = geoHour(), g = geoModel(2,hk,"metro"), s = geoModel(4,hk,"metro"), S = GEO.stations.filter(function(s){ return s.dom==="metro"; });
      return {act:S.length, nuls:S.filter(function(s){ return s.h[hk][2]===null; }).length, mes:g.nmes, fict:g.nfict, so2:s, paris:geoVal(g,2,kmX("metro",2.35),kmY("metro",48.86),2.35,48.86)}; })()""")
    assert r["nuls"] == r["fict"] and r["mes"] + r["fict"] == r["act"] and r["nuls"] > 80
    assert r["so2"] is None and 8 < r["paris"] < 35 and p.erreurs == []


def test_valeurs_aberrantes(calculs):
    """Test des voisines : écart et rapport doivent tous deux être dépassés ; avec moins de 3 voisines, seul le plafond compte."""
    T = lambda p, v, vois: calculs.js("atypTest(%d,%s,%s)" % (p, v, vois))
    assert T(PM10, 2748, [20, 25, 30]) and not T(PM10, 160, [20, 25, 30]) and not T(PM10, 500, [300, 320, 340])
    assert T(O3, 361, [50, 60]) and not T(O3, 359, [50, 60])
    P = lambda v, av, ap: calculs.js("picTest(2,%s,%s,%s,[18,20,22])" % (v, av, ap))
    assert P(100, 20, 25) and not P(100, 20, 90) and P(100, "null", 25) is None              # une heure voisine manquante : pas de décision


# ---------------------------------------------------------------- krigeage
HAS = random.Random(1)
XS = [round(HAS.uniform(-300, 300), 1) for _ in range(40)]; YS = [round(HAS.uniform(-300, 300), 1) for _ in range(40)]
ZS = [round(40 + 12 * math.sin(x / 90) + 8 * math.cos(y / 70) + HAS.gauss(0, 3), 2) for x, y in zip(XS, YS)]
VG = {"nug": 9, "sill": 90, "range": 100, "v": 100}


def modele(xs, ys, zs, opt="{}"): return "krigeModel0(%s,%s,%s,%s)" % (xs, ys, zs, opt)
def vg(**o): return str({**VG, **o})


def krigeage_reference(xs, ys, zs, x, y, v):
    """Krigeage ordinaire recalculé en Python, par le système direct (poids des stations) : (estimation, variance)."""
    import numpy as np
    X, Y = np.array(xs), np.array(ys); n = len(xs); C = lambda d: v["sill"] * np.exp(-3 * d / v["range"])
    A = np.ones((n + 1, n + 1)); A[n, n] = 0; A[:n, :n] = C(np.hypot(X[:, None] - X, Y[:, None] - Y)) + v["nug"] * np.eye(n)
    b = np.append(C(np.hypot(X - x, Y - y)), 1.0); w = np.linalg.solve(A, b)
    assert w[:n].sum() == pytest.approx(1)
    return float(w[:n] @ np.array(zs)), float(v["sill"] + v["nug"] - w @ b)


def test_krigeage_identique_au_calcul_direct(calculs):
    for x, y in ((0, 0), (120, -80), (XS[3], YS[3]), (900, 900)):
        z, s2 = krigeage_reference(XS, YS, ZS, x, y, VG)
        for opt in ("{vg:%s}" % vg(), "{vg:%s,valider:true}" % vg()):
            assert calculs.js("krigePredict(%s,%s,%s)" % (modele(XS, YS, ZS, opt), x, y)) == pytest.approx(z, abs=1e-6)
        assert calculs.js("krigeSigma(%s,%s,%s)" % (modele(XS, YS, ZS, "{vg:%s,valider:true}" % vg()), x, y)) == pytest.approx(math.sqrt(s2), abs=1e-6)


def test_station_retiree(calculs):
    """La validation croisée rapide de la page donne les mêmes erreurs qu'un krigeage refait sans chaque station."""
    r = calculs.js("(function(){ var m = %s; return {e:Array.from(m.e), rmse:m.cv.rmse}; })()" % modele(XS, YS, ZS, "{vg:%s,valider:true}" % vg()))
    sans = lambda L, i: L[:i] + L[i + 1:]
    att = [ZS[i] - krigeage_reference(sans(XS, i), sans(YS, i), sans(ZS, i), XS[i], YS[i], VG)[0] for i in range(len(ZS))]
    assert r["e"] == pytest.approx(att, abs=1e-6) and r["rmse"] == pytest.approx(math.sqrt(sum(e * e for e in att) / len(att)), abs=1e-6)


def test_krigeage_passe_par_les_stations_sans_pepite(calculs):
    v = calculs.js("(function(){ var X=%s, Y=%s, m = %s; return X.map(function(x,i){ return krigePredict(m,x,Y[i]); }); })()" % (XS, YS, modele(XS, YS, ZS, "{vg:%s}" % vg(nug=0))))
    assert v == pytest.approx(ZS, abs=1e-6)


def test_krigeage_cas_limites(calculs):
    K = lambda xs, ys, zs, x=10, y=10: calculs.js("krigePredict(%s,%s,%s)" % (modele(xs, ys, zs, "{valider:true}"), x, y))
    assert calculs.js(modele([], [], [])) is None and calculs.js("krigePredict(null,0,0)") is None        # aucune station : pas de valeur, et non zéro
    assert K([0], [0], [17]) == pytest.approx(17) and 10 <= K([0, 50], [0, 0], [10, 20]) <= 20               # une ou deux stations
    assert K(XS, YS, [25] * 40) == pytest.approx(25)                                                         # même valeur partout
    assert K([0, 0, 50, 90, 10], [0, 0, 10, 40, 80], [10, 12, 14, 9, 11]) is not None                        # deux stations au même endroit


def test_jamais_de_concentration_negative(calculs):
    """À côté d'une station basse et d'une station haute, l'estimation brute passe sous zéro : la page doit rendre 0."""
    m = modele([0, 10, 80, -90, 5], [0, 0, 60, 40, -90], [0, 300, 0, 0, 0], "{vg:%s}" % vg(nug=0, range=300)); X = list(range(-60, 0, 3))
    brut, rendu = calculs.js("(function(){ var m = %s, X = %s; return [true,false].map(function(b){ return X.map(function(x){ return krigePredict(m,x,0,0,b); }); }); })()" % (m, X))
    assert min(brut) < -0.1 and rendu == [max(0, v) for v in brut]


def test_portee_plafonnee(calculs):
    """Portée du variogramme : 120 km au plus, même pour un champ très étendu."""
    zs = [round(30 + x / 20, 2) for x in XS]
    assert 0 < calculs.js("variogramme(%s,%s,%s).range" % (XS, YS, zs)) <= 120


def test_racine_carree_aller_retour(calculs):
    for v in (0, 0.3, 12, 250): assert calculs.js("racInv(racT(%s),0)" % v) == pytest.approx(v, abs=1e-9)
    assert calculs.js("racInv(-1,0)") == 0


def test_carte_plausible_et_fils_identiques_a_la_page(calculs):
    """Toute la grille : valeurs finies, dans l'étendue des mesures à une marge près ; calcul des fils (Web Workers) identique à celui de la page."""
    assert calculs.attendre("!KW.file.length && KW.fils.every(function(f){ return f.libre; })")
    R = calculs.js("""(function(){ var c = GEO.cadre, g = GEO.grid, hk = g.hk||geoHour(); return [0,1,2,3].map(function(p){
      var gm = geoModel(p,hk,"metro"), Z = GEO.stations.filter(function(s){ return s.dom==="metro"; }).map(function(s){ return s.h[hk][p]; }), n = 0, faux = 0, ec = 0;
      var lo = Math.min.apply(null,Z), hi = Math.max.apply(null,Z);
      for(var o=0;o<c.X.length;o+=3){ if(c.dom[o]!=="metro") continue; var v = g.C[p][o]; n++; if(!isFinite(v) || v<0.5*lo || v>1.5*hi) faux++;
        ec = Math.max(ec,Math.abs(v-geoVal(gm,p,c.X[o],c.Y[o],c.LO[o],c.LA[o]))); }
      return {n:n, faux:faux, ec:ec, fils:KW.ok}; }); })()""")
    for p, r in enumerate(R): assert r["n"] > 300 and r["faux"] == 0 and r["ec"] <= 0.01 and r["fils"], "polluant %d : %s" % (p, r)
    assert calculs.erreurs == []
