# Quel Air : onglet Évaluation.
# Panne du 30/12/2026 : carte sur Demain ou Après-demain, l'onglet restait vide (« 0 stations · 10 h »). Les heures mesurées du jour étaient
# cherchées parmi les heures affichées par la carte, celles du lendemain. L'onglet doit dire la même chose quel que soit le jour affiché.
import pytest
import donnees_fictives as DF

KPI = "document.getElementById('perfKpi').innerText"
PRET = "PERF.res && !PERF.busy && PERF.key===perfCle()"
RES = "JSON.parse(JSON.stringify(PERF.res.pol.map(function(P){ return {n:P.n, nst:P.nst, rmse:P.rmse, biais:P.biais, mqi:P.mqi90, derives:P.parH.map(function(h){ return h.dnom; })}; })))"
# Grilles Prev'air fictives, différentes selon le jour (0 : aujourd'hui, 1 : demain, 2 : après-demain)
PREVAIR = """(function(){ var nx = 80, ny = 60; [0,1,2].forEach(function(j){ [0,1,2,3].forEach(function(p){ var a = new Float32Array(nx*ny);
    for(var y=0;y<ny;y++) for(var x=0;x<nx;x++){ var lon = -5.5+x*0.2, lat = 41+y*0.18; a[y*nx+x] = 25+(j ? 9*Math.sin(j*3*lat+lon*2) : 5*(Math.sin(lon*1.3)+Math.cos(lat*1.7))); }
    PREVJ[j][p] = {nx:nx, ny:ny, lon0:-5.5, dlon:0.2, lat0:41, dlat:0.18, data:a, date:"2026-12-"+(30+j), nom:"essai", stat:""}; }); });
  GEO.models = {}; GEO.version++; GEO.key = ""; refresh(); })()"""


def evaluer(p, jour):
    """Carte sur le jour choisi (0, 1 ou 2), puis onglet Évaluation ouvert ; renvoie les tuiles et les résultats."""
    p.js("selectDay(%d)" % jour)
    assert p.attendre("(GEO.prevJour||0)===%d && GEO.grid && !GEO.busy" % jour), "la carte n'est pas passée au jour voulu"
    p.js("document.getElementById('perfBtn').click()"); assert p.attendre(PRET, 90), "évaluation non calculée"
    r = p.js(KPI), p.js(RES); p.js("document.getElementById('perf').classList.remove('on')")
    return r


@pytest.mark.parametrize("jour", [1, 2])
@pytest.mark.parametrize("prevair", [False, True])
def test_evaluation_quel_que_soit_le_jour_affiche(ouvrir, jour, prevair):
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, DF.branche_donnees(t))
    if prevair: p.js(PREVAIR)
    tuiles0, res0 = evaluer(p, 0); tuiles, res = evaluer(p, jour)
    assert res0[0]["nst"] > 100 and " 0 stations" not in tuiles, tuiles
    if prevair: assert "Prev'air" in str(res0[0]["derives"]), "le Prev'air fictif doit servir, sinon l'essai ne prouve rien"
    assert res == res0, "résultats différents selon le jour affiché"
    assert tuiles == tuiles0 and "9 h" in tuiles, "fraîcheur des mesures"          # dernière mesure : 9 h (deux heures de retard)
    if prevair: assert p.js("PREV===PREVJ[%d]" % jour), "le Prev'air de la carte ne doit pas changer"
    assert p.erreurs == []


def test_clic_sur_une_heure_depuis_demain(ouvrir):
    """Un point de la courbe heure par heure ramène la carte à cette heure, aujourd'hui."""
    t = DF.paris("2026-12-30 11:43"); p = ouvrir(t, DF.branche_donnees(t)); evaluer(p, 1)
    p.js("document.querySelector('#perfHeuresG [data-hk=\"2026/12/30 05\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))")
    assert p.js("state.day") == 0 and p.js("geoHour()") == "2026/12/30 05" and p.erreurs == []
