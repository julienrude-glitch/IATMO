# Quel Air : affichages qui dépendaient à tort du jour ou de l'heure de la carte.
# Vérification du 30/12/2026, après la panne de l'onglet Évaluation (test_evaluation.py) : cinq autres cas du même genre.
import pytest
import donnees_fictives as DF
from test_outremer import fichiers

METRO = "GEO.stations.filter(function(s){ return s.dom==='metro' && staPolsMesures(s)[0]; })[3]"
POPUP = "popup.getElement().textContent.replace(/[\\u00a0\\u202f]/g,' ')"
PASTILLES = "staDonnees().map(function(f){ return f.properties; })"
TEXTE = "['perfSynth','perfCible','perfHeuresG','perfTypes'].map(function(i){ return document.getElementById(i).textContent; })"


def aller(p, jour, journee=False):
    p.js("(function(){ state.vj = %s; selectDay(%d); refresh(); })()" % ("true" if journee else "false", jour))
    assert p.attendre("(GEO.prevJour||0)===%d && GEO.grid && !!GEO.grid.jour===%s && !GEO.busy" % (jour, "true" if journee else "false")), "la carte n'est pas passée au jour voulu"


def fiche_station(p): p.js("staFiche(%s.code,{lng:2,lat:47})" % METRO); return p.js(POPUP)


def fiche_commune(p, lon, lat):
    p.js("""(function(){ var v = map.queryRenderedFeatures; map.queryRenderedFeatures = function(){ return [{properties:{nom_officiel:"Commune"}}]; };
      try{ geoPopup({lngLat:new maplibregl.LngLat(%s,%s), point:{x:0,y:0}}); } finally{ map.queryRenderedFeatures = v; } })()""" % (lon, lat))
    return p.js(POPUP)


@pytest.mark.parametrize("heure, retard, jour", [("2026-12-30 11:43", 2, 1), ("2026-12-26 00:55", 3, 0)])
def test_stations_en_vue_journee_sans_mesure(ouvrir, heure, retard, jour):
    """Vue journée d'un jour encore sans mesure (Demain, ou juste après minuit) : les pastilles restent, la fiche donne le maximum prévu."""
    t = DF.paris(heure); p = ouvrir(t, DF.branche_donnees(t, retard=retard)); aller(p, jour)
    metro = "%s.filter(function(f){ return GEO.stations.some(function(s){ return s.code===f.code && s.dom==='metro'; }); })" % PASTILLES
    n = p.js(metro + ".length"); assert n > 100
    aller(p, jour, True); q = p.js(metro)
    assert len(q) == n and all(f["q"] == 0 and f["c"] == "pas encore de mesure" for f in q)
    x = fiche_station(p)
    assert "maximum horaire prévu" in x and "Maximum prévu" in x and "NO₂" in x and "Mesuré" not in x and "mesuré" not in x and "Pas de mesure" not in x, x
    m = p.js("Math.max.apply(null,GEO.hoursUse.map(function(h){ var s = %s; return geoVal(geoModel(0,h,'metro'),0,s.x,s.y,s.lon,s.lat); }))" % METRO)
    assert "NO₂%s" % p.js("fr0(%r)" % m) in x, x
    assert p.erreurs == []


def test_fiche_station_vue_journee_ne_depend_pas_de_l_heure(ouvrir):
    """Vue journée d'aujourd'hui : même fiche, que le curseur soit resté sur une heure mesurée ou sur une heure prévue."""
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, DF.branche_donnees(t)); aller(p, 0, True); textes = []
    for h in (5, 20):
        p.js("state.geoI = %d" % h); textes.append(fiche_station(p).split("La journée en ce point")[0])
    assert textes[0] == textes[1] and "Maximum mesuré" in textes[0] and "Prévu" not in textes[0], textes


@pytest.mark.parametrize("jour, journee, date", [(1, False, "31/12/2026"), (2, False, "01/01/2027"), (1, True, "31/12/2026")])
def test_fiche_territoire_sans_prevision(ouvrir, jour, journee, date):
    """La Réunion, Demain et Après-demain : « pas de prévision », et non des « mesures » d'un jour à venir."""
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, fichiers(t)); aller(p, jour, journee)
    x = fiche_commune(p, 55.5, -21.1)
    assert "Pas de prévision" in x and date in x and p.erreurs == [], x
    for mot in ("Geod'air", "mesures du", "Aucune mesure", "temps réel", "non disponible", "Calcul des heures"): assert mot not in x, x
    assert "PM₁₀" in fiche_commune(p, -61.07, 14.61), "la Martinique garde sa prévision"


def test_evaluation_avant_les_premieres_mesures(ouvrir):
    """Entre minuit et les premières mesures, l'onglet Évaluation dit pourquoi il est vide."""
    t = DF.paris("2026-12-26 00:55"); p = ouvrir(t, DF.branche_donnees(t, retard=3))
    p.js("document.getElementById('perfBtn').click()"); assert p.attendre("PERF.res && !PERF.busy")
    assert all("Pas encore de mesures aujourd'hui" in x for x in p.js(TEXTE)) and p.erreurs == [], p.js(TEXTE)


def test_evaluation_refaite_quand_une_donnee_arrive(ouvrir):
    """Relief, météo ou calage reçus après l'ouverture de l'onglet : les krigeages changent, l'évaluation est refaite."""
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, DF.branche_donnees(t))
    p.js("document.getElementById('perfBtn').click()"); assert p.attendre("PERF.res && !PERF.busy", 90)
    for code in ("AROME.version++", "RELIEF = {ok:true, a:new Int16Array(1550*1050), b:new Int16Array(310*210), err:null, maj:null}", "CALH = CALH ? null : {nj:0}"):
        n = p.js("PERF.tache"); p.js("(function(){ %s; relanceCarte(true); })()" % code)
        assert p.attendre("PERF.tache>%d && PERF.res && !PERF.busy" % n, 60), "évaluation périmée après : " + code
        p.js("(function(){ relanceCarte(true); })()"); p.pg.wait_for_timeout(600); assert p.js("PERF.tache") == n + 1, "recalcul inutile"
