# Quel Air : PM₁₀ de Demain et d'Après-demain en métropole avec les prévisions CAMS Europe (prevision.py).
import datetime as dt, gzip, json
import numpy as np
import pytest
import donnees_fictives as DF
import prevision as P

J0 = dt.date(2026, 12, 26)
T0 = dt.datetime(2026, 12, 25, 0, tzinfo=dt.timezone.utc)


def cache(d, monkeypatch, calculs):
    """calculs : {jour : (PM10, poussières)}, 96 heures constantes à la station A."""
    monkeypatch.chdir(d); monkeypatch.setenv("IATMO_SANS_RESEAU", "1"); (d / "prevision").mkdir()
    C = {j + "-00": {"pm10": {"A": [p] * 96}, "poussiere": {"A": [q] * 96}} for j, (p, q) in calculs.items()}
    with gzip.open(d / "prevision/cams_metropole.json.gz", "wt", encoding="utf-8") as f: json.dump({"calculs": C}, f)


def test_le_calcul_le_plus_recent_l_emporte(tmp_path, monkeypatch):
    """Heures en temps universel : le calcul du 25 vaut jusqu'à 23 h le 25, celui du 26 ensuite ; station absente : aucune valeur."""
    cache(tmp_path, monkeypatch, {"2026-12-25": (10, 1), "2026-12-26": (30, 5)})
    p, q, calcul = P.cams_metropole(["A", "B"], J0, T0, 130)
    assert calcul == "2026-12-26-00" and set(p[0, :24]) == {10} and set(p[0, 24:120]) == {30} and set(q[0, 24:120]) == {5}
    assert np.isnan(p[0, 120:]).all() and np.isnan(p[1]).all()


@pytest.mark.parametrize("jour, utilise", [("2026-12-26", True), ("2026-12-25", True), ("2026-12-24", False)])
def test_calcul_trop_ancien(tmp_path, monkeypatch, jour, utilise):
    """Le calcul de l'avant-veille ne couvre plus tout après-demain."""
    cache(tmp_path, monkeypatch, {jour: (10, 1)}); assert (P.cams_metropole(["A"], J0, T0, 130) is not None) == utilise


def test_copie_cams_injoignable(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path); monkeypatch.delenv("IATMO_SANS_RESEAU", raising=False); monkeypatch.setenv("IATMO_CAMS_URL", "http://127.0.0.1:9/")
    assert P.cams_metropole(["A"], J0, T0, 130) is None


def test_entrees_de_demain():
    """PM₁₀ à l'heure visée, moyenne de 12 h avant à 11 h après, poussières, PM₁₀ à l'heure de base, moyenne des 24 heures qui y mènent."""
    h = np.arange(100, dtype=np.float32)[None]; s, t, k = np.array([0]), np.array([30]), np.array([20])
    assert P.entrees_cams_h(s, t, k, h, h * 2)[0].tolist() == [50, 49.5, 100, 30, 18.5]


def test_moyenne_incomplete():
    a = np.ones((1, 48), np.float32); a[0, :7] = np.nan
    m = P.moyenne_glissante(a, -23, 0)
    assert np.isnan(m[0, 23]) and m[0, 24] == 1                               # 17 heures sur 24 : trop peu ; 18 : assez


@pytest.fixture(scope="module")
def modeles(): return np.load(DF.RACINE / "prevision_modeles.npz")


def test_apres_demain_seuls_les_pm10_changent(monkeypatch, modeles):
    """Un épisode annoncé par CAMS fait monter les PM₁₀ d'après-demain, et eux seuls ; sans CAMS, la prévision reste donnée."""
    t0 = dt.datetime(2026, 11, 23, 23, tzinfo=dt.timezone.utc); N = 34 * 24
    loc, HL, TY, DOY, KEY = P.calendrier(t0, N); X = {}
    tous = sorted({str(c) for p in P.POLS for c in modeles[p + "_codes"]}); ix = {c: i for i, c in enumerate(tous)}
    for p in P.POLS:
        X[p] = np.full((len(tous), N), np.nan, np.float32); X[p][[ix[str(c)] for c in modeles[p + "_codes"]]] = modeles[p + "_clim"][:, KEY]
    n = len(modeles["j2_pts_lon"]); jour = [6.0, 9.0, 3.0, 2.5, 4.0, 0.0, 80.0, 0.5, 0.5]
    monkeypatch.setattr(P, "arpege", lambda z, j: ({(j + dt.timedelta(days=k)).isoformat(): np.array([jour] * n) for k in range(-1, 3)}, ""))
    def prevoir(cams): return P.prevoir_j2(modeles, J0, loc, HL, KEY, X, ix, None, cams)
    def champs(v): S = len(modeles["PM10_codes"]); return np.full((S, N + 48), v, np.float32), np.full((S, N + 48), v / 2, np.float32), "2026-12-26-00"
    sans, bas, haut = prevoir(None), prevoir(champs(8.0)), prevoir(champs(70.0))
    assert "cams" not in sans and bas["cams"]["calcul"] == "2026-12-26-00" and bas["cams"]["stations"] == bas["stations_par_polluant"]["PM10"] > 100
    for i in (0, 1, 3): assert [v[i] for v in sans["stations"].values()] == [v[i] for v in haut["stations"].values()]
    m = [np.mean([v[2] for v in r["stations"].values() if v[2] is not None]) for r in (sans, bas, haut)]
    assert m[2] > m[1] + 10 and m[0] > 0


# ---------- page ----------
@pytest.mark.parametrize("avec", [True, False])
def test_sources_calcul_cams_utilise(ouvrir, avec):
    """Onglet Sources : le calcul CAMS dont se servent les PM₁₀ de métropole, ou « non utilisé » quand les modèles sans CAMS ont pris le relais."""
    t = DF.paris("2026-12-26 15:20"); F = DF.branche_donnees(t, retard=3)
    if avec:
        j = json.loads(F["prevision/derniere.json"]); j["lendemain"]["cams"] = {"calcul": "2026-12-26-00"}; F["prevision/derniere.json"] = json.dumps(j)
    p = ouvrir(t, F); assert p.attendre("PREVH")
    x = p.js("SRC_LISTE.filter(function(s){ return s.d.indexOf('CAMS') > 0; }).map(function(s){ return s.e(); })")
    assert len(x) == 1 and x[0]["t"].startswith("métropole : calcul du 26/12" if avec else "métropole : non utilisé") and p.erreurs == []
