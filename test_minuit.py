# Quel Air : passage de minuit.
# Panne du 26/12/2026 : de minuit aux premières mesures du jour (vers 2 h 30), la page montrait des « Stations fictives », sans animation,
# sans Demain ni Après-demain, car elle ne gardait que les mesures du jour de Paris. Ces tests refont cette nuit-là.
import datetime as dt
import pytest
import donnees_fictives as DF

ETAT = """(function(){ var H=GEO.hoursUse||[]; return {fictives:!!GEO.sim, stations:(GEO.stations||[]).length, heures:H, affichee:geoHour(),
  prevues:H.filter(estPrev).length, nuit:GEO.nuit, titre:document.body.innerText.indexOf("Stations fictives")>=0,
  demain:!!(PREVH && PREVH.lendemain), apres:apresDispo(), carte:!!(GEO.grid && GEO.grid.has.some(Boolean))}; })()"""


def controler(p, heure):
    """Ce qui doit rester vrai toute la nuit ; renvoie l'état de la page."""
    e = p.js(ETAT)
    assert not e["fictives"] and not e["titre"], "la page montre des stations fictives"
    assert e["stations"] >= 200, "stations de fond perdues"
    assert e["carte"], "carte non calculée"
    assert e["affichee"] == heure, "heure affichée inattendue"
    assert len(e["heures"]) > 1, "plus d'animation : une seule heure"
    assert p.erreurs == [], "erreurs JavaScript"
    return e


@pytest.mark.parametrize("heure", ["2026-12-26 00:05", "2026-12-26 00:55", "2026-12-26 01:59",        # nuit de la panne
                                   "2027-01-01 00:30",                                                 # changement d'année
                                   "2026-07-15 00:30",                                                 # heure d'été : 0 h à Paris = 22 h TU
                                   "2026-10-25 00:30", "2027-03-28 00:30"])                            # nuits des changements d'heure
def test_ouverture_apres_minuit(ouvrir, heure):
    """Page ouverte après minuit, sans aucune mesure du jour en métropole : journée en cours, en heures prévues."""
    t = DF.paris(heure); p = ouvrir(t, DF.branche_donnees(t, retard=3)); jour = t.strftime("%Y/%m/%d")
    e = controler(p, t.strftime("%Y/%m/%d %H"))
    assert {h[:10] for h in e["heures"]} == {jour}, "la carte doit montrer la journée qui commence"
    assert e["prevues"] == len(e["heures"]) and e["heures"][0] == jour + " 00" and e["heures"][-1] == jour + " 23"
    assert e["demain"] and e["apres"], "Demain ou Après-demain absent"


def test_prevision_pas_encore_refaite(ouvrir):
    """0 h 05 : la dernière prévision date de la veille ; son « lendemain » sert pour le jour qui commence."""
    t = DF.paris("2026-12-26 00:05"); p = ouvrir(t, DF.branche_donnees(t, retard=2, jour_prevision=dt.date(2026, 12, 25)))
    e = controler(p, "2026/12/26 00"); assert e["prevues"] == 24


def test_nuit_sans_prevision(ouvrir):
    """Ni mesure du jour ni prévision : dernières mesures de la veille, jamais de stations fictives."""
    t = DF.paris("2026-12-26 00:30"); p = ouvrir(t, DF.branche_donnees(t, retard=2, avec_prevision=False))
    e = controler(p, "2026/12/25 22"); assert e["prevues"] == 0


def test_page_ouverte_avant_minuit(ouvrir):
    """Page laissée ouverte de 23 h 50 à 3 h 30 : elle passe au nouveau jour, puis aux premières mesures quand elles arrivent."""
    t = DF.paris("2026-12-25 23:50"); p = ouvrir(t, DF.branche_donnees(t, retard=2))
    e = controler(p, "2026/12/25 21"); assert e["nuit"] is None
    t = DF.paris("2026-12-26 00:15"); p.avancer(t, DF.branche_donnees(t, retard=2))
    e = p.js(ETAT); assert not e["fictives"] and e["nuit"] and e["heures"][0] == "2026/12/26 00" and p.erreurs == []
    t = DF.paris("2026-12-26 03:30"); p.avancer(t, DF.branche_donnees(t, retard=2))
    e = p.js(ETAT); assert not e["fictives"] and e["nuit"] is None and e["prevues"] < len(e["heures"]) and p.erreurs == []
    assert e["heures"][0] == "2026/12/26 00"


def test_demain_et_apres_demain_la_nuit(ouvrir):
    t = DF.paris("2026-12-26 00:30"); p = ouvrir(t, DF.branche_donnees(t, retard=2))
    p.js("selectDay(1)"); assert p.attendre("GEO.prevDemain && GEO.grid && !GEO.busy")
    assert p.js("GEO.hoursUse[0]") == "2026/12/27 00"
    p.js("selectDay(2)"); assert p.attendre("GEO.prevApres && GEO.grid && !GEO.busy")
    assert p.js("GEO.hoursUse") == ["2026/12/28 12"] and p.erreurs == []


def test_copie_illisible(ouvrir):
    """Aucune source lisible : là seulement, les stations fictives, clairement annoncées."""
    p = ouvrir(DF.paris("2026-12-26 12:00"), {}); e = p.js(ETAT)
    assert e["fictives"] and e["titre"]
