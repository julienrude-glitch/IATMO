# Quel Air : tests unitaires de prevision.py (calendrier, valeurs manquantes, valeurs aberrantes), et accord de ses réglages avec ceux de la page.
import datetime as dt
import numpy as np
import pytest
import donnees_fictives as DF
import prevision as P

nan = np.nan


def test_jours_feries():
    assert [P.paques(a) for a in (2024, 2025, 2026, 2027)] == [dt.date(2024, 3, 31), dt.date(2025, 4, 20), dt.date(2026, 4, 5), dt.date(2027, 3, 28)]
    F = P.feries([2026]); assert len(F) == 11 and {dt.date(2026, 4, 6), dt.date(2026, 5, 14), dt.date(2026, 5, 25)} <= F


@pytest.mark.parametrize("jour, n", [("2026-12-26", 24), ("2027-03-28", 23), ("2026-10-25", 25)])
def test_jours_de_23_24_et_25_heures(jour, n):
    d = dt.date.fromisoformat(jour); t0 = dt.datetime.combine(d - dt.timedelta(days=1), dt.time(0), P.PARIS).astimezone(P.UTC)
    loc, HL, TY, DOY, KEY = P.calendrier(t0, 80); jours, start, stop = P.jours_paris(loc)
    assert jours[1] == d and HL[start[1]] == 0 and stop[1] - start[1] == n


def test_type_de_jour():
    t0 = dt.datetime(2026, 12, 23, 23, tzinfo=P.UTC); _, _, TY, _, _ = P.calendrier(t0, 5 * 24)      # jeudi 24, Noël, samedi, dimanche, lundi
    assert [int(TY[24 * k]) for k in range(5)] == [0, 1, 1, 1, 0]


def test_indice_journalier_et_heures_manquantes():
    """Moins de 18 heures valides : pas d'indice (et non zéro). NO2 et O3 : maximum ; particules : moyenne."""
    X = np.full((3, 24), 10.0); X[0, 5] = 40; X[1, :7] = nan; X[2, :6] = nan; a, b = np.array([0]), np.array([24])
    assert P.indice_jour(X, "NO2", a, b)[[0, 2], 0].tolist() == [40, 10] and np.isnan(P.indice_jour(X, "NO2", a, b)[1, 0])
    assert P.indice_jour(X, "PM10", a, b)[0, 0] == pytest.approx(11.25)


def test_niveau_recent_sans_assez_de_mesures():
    A = np.full((1, 60), nan); A[0, :30] = 2.0; r = P.niveau30(A)
    assert np.isnan(r[0, 22]) and r[0, 23] == 2 and r[0, 59] == 2


def test_valeurs_aberrantes_ecartees():
    lon, lat = [2.3, 2.4, 2.5, 2.6, 9.0], [48.8, 48.9, 48.7, 48.8, 42.5]; vo = P.voisines(lon, lat)
    V = np.array([[2748, 20, nan], [20, 22, nan], [25, 25, nan], [30, 21, nan], [900, 1100, nan]], float)
    assert P.atypiques(V, vo, "PM10").astype(int).tolist() == [[1, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 1, 0]]


def test_correction_sans_suivi(tmp_path):
    assert P.correction_biais(dt.date(2026, 12, 26), str(tmp_path / "absent.json")) == {}


def test_memes_seuils_et_memes_heures_que_la_page(calculs):
    """La carte et la prévision doivent écarter les mêmes valeurs et nommer les heures de la même façon."""
    A = calculs.js("ATYP"); assert (A["R"], A["K"], A["NMIN"], A["C"]) == (P.ATYP_R, P.ATYP_K, P.ATYP_NMIN, P.ATYP_C)
    for i, p in enumerate(P.POLS): assert (A["D"][i], A["F"][i], A["PLAF"][i]) == (P.ATYP_D[p], P.ATYP_F[p], P.ATYP_PLAF[p]), p
    t = DF.paris("2026-10-25 00:00").astimezone(P.UTC)
    for k in range(26):
        u = t + dt.timedelta(hours=k); assert calculs.js('cleParis("%s",0)' % u.strftime("%Y/%m/%d %H")) == P.cle_paris(u)
