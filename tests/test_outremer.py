# Quel Air : PM₁₀ de Demain et d'Après-demain en Guadeloupe, en Martinique et en Guyane (prevision.py, puis la page).
import datetime as dt, gzip, json
import numpy as np
import pytest
import donnees_fictives as DF
import prevision as P

J0 = dt.date(2026, 12, 26)


# ---------- prevision.py ----------
def calcul_cams(jour, valeurs, pas=3):
    return {"calcul": jour + "T00:00Z", "pas_h": {"poussiere": pas}, "valeurs": {"poussiere": valeurs}}


def test_poussieres_par_jour_local():
    """Antilles : le jour local commence à 4 h TU ; seuls les jours entièrement couverts comptent."""
    v = [float(i) for i in range(24)]                                        # pas de 3 h : 0, 3, 6 h TU…, trois jours
    r = P.cams_jours(calcul_cams("2026-12-26", {"FRA": v, "FRX": v}), {"FRA": -4})
    # heure TU 3i, heure locale 3i − 4 : le 26 va de i = 2 (2 h) à i = 9 (23 h), le 27 de 10 à 17 ; le 28 est incomplet
    assert r == {"2026-12-26": {"FRA": 5.5}, "2026-12-27": {"FRA": 13.5}}


def test_poussieres_absentes():
    assert P.cams_jours(calcul_cams("2026-12-26", {"FRA": [None] + [1.0] * 23}, 1), {"FRA": 0}) == {}


def archive(d, lignes):
    (d / "archive/lcsqa").mkdir(parents=True, exist_ok=True)
    for j in {l[1][:10] for l in lignes}:
        with gzip.open(d / ("archive/lcsqa/%s.csv.gz" % j), "wt", encoding="utf-8") as f:
            f.write("code;heure;PM10\n" + "".join("%s;%s;%s\n" % l for l in lignes if l[1][:10] == j))


def test_mesures_en_heure_locale_et_jour_incomplet(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path); v = "2026-12-25"
    archive(tmp_path, [("A", "%s %02d" % (v, h), 10 + h) for h in range(24)] + [("B", "%s %02d" % (v, h), 10) for h in range(17)]
            + [("C", "%s %02d" % (v, h), 5000 if h == 0 else 20) for h in range(24)])
    r = P.mesures_outremer(["A", "B", "C"], J0, 2)
    assert r[0, 1] == pytest.approx(21.5) and np.isnan(r[1, 1]) and r[2, 1] == pytest.approx(20) and np.isnan(r[:, 0]).all()


@pytest.fixture(scope="module")
def modeles(): return np.load(DF.RACINE / "prevision_modeles.npz")


def cache(monkeypatch, tmp_path, z, jour, poussiere):
    monkeypatch.chdir(tmp_path); monkeypatch.setenv("IATMO_SANS_RESEAU", "1"); (tmp_path / "prevision").mkdir()
    jours = {(dt.date.fromisoformat(jour) + dt.timedelta(days=k)).isoformat(): {str(c): poussiere for c in z["om_codes"]} for k in range(5)}
    (tmp_path / "prevision/cams_outremer.json").write_text(json.dumps({"calculs": {jour + "-00": jours}}), encoding="utf-8")


def test_poussieres_font_monter_la_prevision(tmp_path, monkeypatch, modeles):
    """Même sans aucune mesure : deux jours prévus, sans La Réunion ni Mayotte, plus élevés quand CAMS annonce des poussières."""
    n = {}
    for i, x in enumerate((1.0, 80.0)):
        d = tmp_path / str(i); d.mkdir(); cache(monkeypatch, d, modeles, "2026-12-25", x); r = P.prevoir_outremer(modeles, J0)
        assert sorted(r["jours"]) == ["2026-12-27", "2026-12-28"]
        assert all(c[:4] in ("FR37", "FR39", "FR40") for v in r["jours"].values() for c in v)
        n[i] = [np.mean(list(v.values())) for v in r["jours"].values()]
    assert min(n[1]) > max(n[0]) + 15


def test_pas_de_prevision_sans_poussieres_recentes(tmp_path, monkeypatch, modeles):
    cache(monkeypatch, tmp_path, modeles, "2026-12-23", 1.0); assert P.prevoir_outremer(modeles, J0) is None


def test_copie_cams_injoignable(tmp_path, monkeypatch, modeles):
    monkeypatch.chdir(tmp_path); monkeypatch.delenv("IATMO_SANS_RESEAU", raising=False); monkeypatch.setenv("IATMO_CAMS_URL", "http://127.0.0.1:9/")
    assert P.prevoir_outremer(modeles, J0) is None


# ---------- page ----------
def fichiers(t, avec=True, **o):
    F = DF.branche_donnees(t, retard=3)
    if avec:
        j = json.loads(F["prevision/derniere.json"]); j["outremer"] = DF.outremer(t.date(), DF.stations(), **o)
        F["prevision/derniere.json"] = json.dumps(j)
    return F


VIGNETTES = """(function(){ updateGeoInsets(); var r={}; DROM.forEach(function(d){ var m=insets[d[0]], e=document.createElement("canvas");
  e.width=e.height=8; var hk=geoHour(), c=insetCalc({__pieces:[],__canvas:e},d,hk), j=domJour(d[0],hk), g=geoModel(2,hk,d[0]);
  r[d[0]]={jour:j, prevue:c.dprev, carte:c.any, no2:!!geoModel(0,hk,d[0]), pm10:g ? GEO.domPrev[d[0]].st[0].h[hk][2] : null}; }); return r; })()"""
JOURS = [(1, "GEO.prevDemain", "2026/12/27"), (2, "GEO.prevApres", "2026/12/28")]


@pytest.mark.parametrize("n, pret, jour", JOURS)
def test_pm10_prevus_aux_antilles_et_en_guyane(ouvrir, n, pret, jour):
    t = DF.paris("2026-12-26 15:20"); p = ouvrir(t, fichiers(t))
    p.js("selectDay(%d)" % n); assert p.attendre(pret + " && GEO.grid && !GEO.busy")
    r = p.js(VIGNETTES); assert p.js("geoHour()")[:10] == jour
    for d, v in (("971", 30), ("972", 40), ("973", 50)):
        assert r[d] == {"jour": True, "prevue": True, "carte": True, "no2": False, "pm10": v}
    for d in ("974", "976"): assert not r[d]["jour"] and not r[d]["carte"], "ni La Réunion ni Mayotte"
    assert p.js("GEO.hoursUse.every(function(h){ return domJour('972',h); })")
    # erreur selon le niveau prévu, bornes comprises
    assert [p.js("domErrPrev('972',geoHour(),2,%s)" % v) for v in (9.9, 10, 39.9, 40, 80)] == [3, 4, 13, 17, 30]
    assert p.js("domErrPrev('972',geoHour(),0,20)") is None and p.erreurs == []


FICHE = """(function(){ var v=map.queryRenderedFeatures; map.queryRenderedFeatures=function(){ return [{properties:{nom_officiel:"Fort-de-France"}}]; };
  try{ geoPopup({lngLat:new maplibregl.LngLat(-61.07,14.61), point:{x:0,y:0}}); } finally{ map.queryRenderedFeatures=v; }
  return popup.getElement().textContent.replace(/[\\u00a0\\u202f]/g," "); })()"""


@pytest.mark.parametrize("n, pret, jour", JOURS)
def test_fiche_outremer(ouvrir, n, pret, jour):
    """La fiche dit : PM₁₀ seuls, moyenne de la journée, risque de dépassement et limite ; ni heure de Paris, ni courbe."""
    t = DF.paris("2026-12-26 15:20"); p = ouvrir(t, fichiers(t))
    p.js("selectDay(%d)" % n); assert p.attendre(pret + " && GEO.grid && !GEO.busy")
    x = p.js(FICHE); a, m, j = jour.split("/")
    for mot in ("%s/%s/%s" % (j, m, a), "heure locale", "Indice PM₁₀ prévu", "40 µg/m³ ±", "dépasse 40 µg/m³ : 50 %", "officielle de Madininair", "un épisode de poussières sur deux"):
        assert mot in x, mot + " absent de la fiche : " + x[:600]
    for mot in ("NaN", "undefined", " h à Paris", "La journée en ce point", "mesures de "): assert mot not in x, mot
    if n == 1:                                                                    # vue journée : même fiche, pas de « pire heure »
        p.js("state.vj = true"); assert "Indice PM₁₀ prévu" in p.js(FICHE)
    assert p.erreurs == []


def test_sans_prevision_outremer(ouvrir):
    """Clé absente (CAMS non copié) : comme avant, aucune valeur outre-mer pour demain, et la métropole reste affichée."""
    t = DF.paris("2026-12-26 15:20"); p = ouvrir(t, fichiers(t, avec=False))
    p.js("selectDay(1)"); assert p.attendre("GEO.prevDemain && GEO.grid && !GEO.busy")
    assert not any(v["carte"] for v in p.js(VIGNETTES).values()) and p.erreurs == []


def test_aujourdhui_inchange(ouvrir):
    """Aujourd'hui : la prévision horaire simple reste celle de la page, tous polluants."""
    t = DF.paris("2026-12-26 15:20"); p = ouvrir(t, fichiers(t))
    assert p.js("Object.keys(GEO.domPrev).length > 0 && Object.keys(GEO.domPrev).every(function(d){ return !GEO.domPrev[d].jour && !!GEO.domPrev[d].fin; })")
