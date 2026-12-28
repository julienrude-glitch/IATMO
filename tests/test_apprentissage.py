# Quel Air : tests de apprentissage.py (modèles de prévision), sur quelques stations et 80 jours fictifs, écrits au format des vrais fichiers.
import datetime as dt, gzip, json, pathlib
import numpy as np
import pandas as pd
import pytest
import apprentissage as A
import prevision as P

RACINE = pathlib.Path(__file__).resolve().parent.parent
T = pd.date_range("2024-01-01", "2024-03-20 23:00", freq="h")
#            longitude, latitude ; FR1 à FR4 : bonnes stations ; les autres doivent être écartées
STATIONS = {"FR00001": (2.0, 48.0), "FR00002": (2.5, 48.0), "FR00003": (3.0, 47.0), "FR00004": (4.0, 46.0), "FR00005": (5.0, 45.0),
            "FR00006": (2.2, 47.0), "FR00007": (-61.0, 14.6), "FR00008": (3.5, 47.5)}


def meteo(i, n):
    h = np.arange(n); return {"temperature_2m": 8 + i + 5 * np.sin(h * 2 * np.pi / 24), "wind_speed_10m": 3 + np.sin(h / 17 + i), "precipitation": (h % 31 == 0) * 0.5,
                              "relative_humidity_2m": 70 + 10 * np.cos(h / 11), "wind_direction_10m": (h * 7 + 40 * i) % 360}


@pytest.fixture(scope="module")
def dossier(tmp_path_factory):
    d = tmp_path_factory.mktemp("app"); g = d / "geodair"; g.mkdir(); alea = np.random.default_rng(0)
    for x in ("meteo", "meteo_arome025"): (d / x).mkdir()
    for p in P.POLS:
        L, S = [], []
        for i, c in enumerate(STATIONS):
            v = 30 + 5 * i + 10 * np.sin(np.arange(len(T)) / 24) + alea.normal(0, 3, len(T)) + (110 if p == "O3" else 0) * ((T.dayofyear % 9 == 0) & (T.hour == 15))
            k = 300 if c == "FR00006" else len(T)                                    # FR00006 : trop peu d'heures
            L.append(pd.DataFrame({"code": c, "t": T[:k], "valeur": v[:k].astype("float32")})); S.append((c, "Fond"))
        S.append(("FR00005", "Trafic"))                                              # FR00005 : classée « trafic » à un moment
        nom = "PM2.5" if p == "PM25" else p                                          # nom écrit par compacter_geodair.py
        pd.concat(L).to_parquet(g / ("partiel_2024_%s.parquet" % nom)); pd.DataFrame(S, columns=["code", "influence"]).to_csv(g / ("partiel_stations_2024_%s.csv" % nom), index=False)
    pts = [{"id": c, "lon": lo, "lat": la, "drom": False} for c, (lo, la) in STATIONS.items() if c != "FR00008"]     # FR00008 : aucun point météo à moins de 3 km
    (d / "meteo" / "points.json").write_text(json.dumps({"points": pts})); (d / "stations.json").write_text(json.dumps(STATIONS))
    for i, q in enumerate(pts):
        base = {"t0": "2024-01-01T00:00Z"}; M = meteo(i, len(T)); m = {k: [round(float(x), 2) for x in v] for k, v in M.items()}
        with gzip.open(d / "meteo" / (q["id"] + ".json.gz"), "wt") as f: json.dump(dict(base, valeurs=m), f)
        a = {n: [round(float(x) + 0.1 * j, 2) for x in M["temperature_2m"]] for j, n in enumerate(P.OM025_VARS)}
        with gzip.open(d / "meteo_arome025" / (q["id"] + ".json.gz"), "wt") as f: json.dump(dict(base, valeurs=a), f)
    return d


@pytest.fixture(scope="module")
def D(dossier):
    avant = A.HEURES_MIN; A.HEURES_MIN = 1000
    try: return A.Donnees(str(dossier / "geodair"), str(dossier), str(dossier / "stations.json"))
    finally: A.HEURES_MIN = avant


def test_choix_des_stations(D):
    """Fond de métropole seulement, assez d'heures, jamais classée trafic, point météo à moins de 3 km."""
    for p in P.POLS: assert D.codes[p] == ["FR00001", "FR00002", "FR00003", "FR00004"], p


def test_heures_alignees(D):
    """Première heure : minuit à Paris. La valeur lue à une heure TU est bien celle du fichier, pour les mesures et pour la météo."""
    assert D.loc[0].hour == 0 and D.HL[0] == 0; i = int((dt.datetime(2024, 2, 10, 13, tzinfo=P.UTC) - D.t0).total_seconds() // 3600); k = i - int((dt.datetime(2024, 1, 1, tzinfo=P.UTC) - D.t0).total_seconds() // 3600)
    assert D.HL[i] == 14 and T[k] == pd.Timestamp("2024-02-10 13:00")
    m = meteo(1, len(T)); j = D.pt["O3"][1]; a = np.radians(m["wind_direction_10m"][k])
    assert D.pts[j] == "FR00002" and D.M[j, 0, i] == pytest.approx(m["temperature_2m"][k], abs=0.01)
    assert D.M[j, 4:, i] == pytest.approx([-m["wind_speed_10m"][k] * np.sin(a), -m["wind_speed_10m"][k] * np.cos(a)], abs=0.02)


def test_climatologie_et_case_vide():
    X = np.array([[1.0, 3, 10, 12], [5, 7, np.nan, np.nan], [np.nan, 3, 8, 8]]); cle = np.array([0, 0, 1, 1])
    r = A.moyenne_par_cle(X, cle, 2); assert r[[0, 2]].tolist() == [[2, 11], [3, 8]] and r[1, 0] == 6
    assert r[1, 1] == pytest.approx(9.5 + (6 - 11 / 3))                              # moyenne des autres stations + niveau de la station


def test_persistance():
    x = np.zeros((1, 4000)); alea = np.random.default_rng(1)
    for i in range(1, 4000): x[0, i] = 0.8 * x[0, i - 1] + alea.normal()
    x[0, 100:140] = np.nan; a = A.persistance(x, 3); assert a[0] == 0 and a[1:] == pytest.approx([0.8, 0.64, 0.51], abs=0.05)


def test_meteo_du_jour_comme_en_exploitation(D):
    for d in (0, 30, 60):
        a, b = D.start[d], D.stop[d]; M = D.M[2]; sens = (np.degrees(np.arctan2(-M[4], -M[5])) % 360)
        r = P.meteo_jour(M[0, a:b], M[1, a:b], M[2, a:b], M[3, a:b], sens[a:b], D.HL[a:b])
        if r is None: assert np.isnan(D.MJ[2, d]).all()
        else: assert D.MJ[2, d] == pytest.approx(r, abs=0.01)


def test_apres_demain_ne_regarde_pas_l_avenir(D):
    """Entrées du jour visé J : mesures de J − 3 et J − 4, matin de J − 2, météo de J − 3, J et J − 1, comme prevoir_j2 dans prevision.py."""
    z = {"NO2_clim": np.zeros((4, 576), np.float32), "NO2_alpha48": np.zeros(49)}; S = A.Polluant(D, "NO2", z); F, I, C = S.journalier(np.zeros((4, 24), np.float32))
    J = len(D.jours); s, j = 2, 50; f = F[s * J + j]; pt = D.pt["NO2"][s]; matin = D.X["NO2"][s, D.start[j - 2]:D.start[j - 2] + 7]
    assert f[0] == I[s, j - 3] and f[1] == I[s, j - 4] and f[2] == pytest.approx(matin.mean(), rel=1e-5)
    assert f[3] == pytest.approx(np.nanmean(I[s, max(0, j - 32):j - 2]), rel=1e-5)
    assert (f[9:18] == D.MJ[pt, j - 3]).all() and (f[18:27] == D.MJ[pt, j]).all() and (f[27:36] == D.MJ[pt, j - 1]).all()


def test_entrees_cams_d_apres_demain(D, monkeypatch):
    """Poussières du jour visé et de sa veille, PM10 du jour visé, de sa veille et du dernier jour écoulé avant l'émission (J − 3)."""
    jour = np.repeat(np.arange(len(D.jours)), D.stop - D.start).astype(np.float32); monkeypatch.setattr(D, "cams", (np.tile(jour, (4, 1)), np.tile(jour + 100, (4, 1))))
    z = {"PM10_clim": np.zeros((4, 576), np.float32), "PM10_alpha48": np.zeros(49)}; F = A.Polluant(D, "PM10", z).cams_j()
    assert F[2 * len(D.jours) + 50].tolist() == [150, 149, 50, 49, 47]


def test_exemples_dans_la_periode_permise(D):
    z = {"O3_clim": np.zeros((4, 576), np.float32), "O3_alpha48": np.zeros(49)}; S = A.Polluant(D, "O3", z); visee = np.zeros(D.N, bool); visee[600:700] = True
    s, t, k = S.tirer(np.random.default_rng(0), 5000, 48, visee, True)
    assert len(s) == 5000 and visee[t + k].all() and k.min() == 1 and k.max() == 48 and np.isfinite(S.X[s, t]).all()


def test_apprentissage_complet(D, monkeypatch):
    """Toutes les clés que contient le fichier en ligne (outre-mer mis à part), avec les mêmes types ; l'export est contrôlé contre scikit-learn pendant l'apprentissage."""
    monkeypatch.setattr(A, "ARBRES", 4); monkeypatch.setattr(A, "ARBRES_025", dict.fromkeys(P.POLS, 4))
    for n in ("HORAIRE", "JOURNALIER", "CLASSIFIEUR"): monkeypatch.setitem(getattr(A, n), "min_samples_leaf", 10)
    for n in ("JOURNALIER", "CLASSIFIEUR"): monkeypatch.setitem(getattr(A, n), "max_iter", 4)
    h = np.arange(D.N); monkeypatch.setattr(D, "cams", tuple(np.tile(20 + 5 * np.sin(h / q), (4, 1)).astype(np.float32) for q in (30, 50)))
    z = A.apprendre(D, echantillon=3000)
    with np.load(RACINE / "prevision_modeles.npz") as en_ligne:
        attendu = {k for k in en_ligne.files if not k.startswith("om_") and k != "version"}; assert attendu == set(z)
        for k in attendu: assert z[k].ndim == en_ligne[k].ndim and z[k].dtype.kind == en_ligne[k].dtype.kind, k
    L = A.juger({"a": z, "b": z}, D, np.arange(len(D.jours)) > 60); L = [l for l in L if "ecart_median" in l]
    assert len(L) == 16 and all(l["ecart_quadratique"] == 0 and np.isfinite(l["a"]) for l in L)
