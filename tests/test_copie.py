# Quel Air : tests de la tâche de copie (scripts copie_*.py), la seule tâche vitale. Sans réseau : données et sites fictifs de copie_fictive.py.
import csv, datetime as dt, gzip, io, json, math, re, struct
import numpy as np
import pytest
import copie_fictive as CF
from copie_fictive import RACINE, ecrire, lancer, lire_gz, lire_json, mesure

YML = (RACINE / ".github/workflows/copie_lcsqa.yml").read_text(encoding="utf-8")
SCRIPTS = sorted(f.name for f in RACINE.glob("copie_*.py"))


# ---------------------------------------------------------------- la tâche elle-même
def test_la_tache_lance_tous_les_scripts():
    """Chaque script est lancé une fois par la tâche, et chaque script lancé existe ; aucun Python n'est écrit dans le YAML."""
    assert sorted(re.findall(r'"\$GITHUB_WORKSPACE/code/(copie_\w+\.py)"', YML)) == SCRIPTS and len(SCRIPTS) == 8
    assert "<<'PY'" not in YML and "python3 - " not in YML


def test_les_mesures_sont_publiees_avant_arome():
    """Rien de lent (Paris, AROME, Prev'air) avant la première publication ; une version allégée en échec n'arrête pas la copie."""
    rang = [YML.index(x) for x in ("path: code", "copie_mesures.py\"", "copie_compact.py\" ||", "copie_trafic.py\"", "id: publication1", "copie_paris.py\"", "copie_arome.py\"", "copie_prevair_grilles.py\"", "copie_journal.py\"")]
    assert rang == sorted(rang)


# ---------------------------------------------------------------- mesures du LCSQA
def archive(out, jour): return {(r["code"], r["heure"]): r for r in csv.DictReader(io.StringIO(lire_gz(out / ("archive/lcsqa/%s.csv.gz" % jour))), delimiter=";")}


def test_archive_des_mesures(tmp_path, monkeypatch):
    out = tmp_path / "out"; J = "2026-12-26"
    CF.lcsqa(out, {J: [mesure("2026/12/26 08", "FR1", "NO2", 21.5), mesure("2026/12/26 08", "FR1", "NOX as NO2", 30), mesure("2026/12/26 08", "FR1", "PM2.5", 7), mesure("2026/12/26 09", "FR1", "NO2", 99, validite=-1),
                       mesure("2026/12/26 09", "FR1", "O3", ""), mesure("2026/12/26 09", "FR1", "Benzène", 3), "ligne;coupée"]})
    vieux = [ecrire(out / ("archive/lcsqa/%s.csv.gz" % j), gzip.compress(b"code;heure\n")) for j in ("2026-06-01", "2026-12-01")]
    assert lancer(monkeypatch, "copie_mesures", tmp_path, "2026-12-26 10:35") is None
    A = archive(out, J); assert list(A) == [("FR1", "2026-12-26 08")]                                     # invalide, vide, autre polluant, ligne coupée : écartés
    r = A["FR1", "2026-12-26 08"]; assert (r["NO2"], r["NOX"], r["PM25"], r["O3"]) == ("21.5", "30", "7", "")
    assert not vieux[0].exists() and vieux[1].exists()                                                   # 180 jours gardés
    assert "FR1;Station;ESSAI;Urbaine;Fond;Zone 1" in (out / "archive/lcsqa/stations.csv").read_text(encoding="utf-8")


def test_suivi_des_heures_de_publication(tmp_path, monkeypatch):
    """La première apparition d'une heure est gardée ; le nombre de stations suit les arrivées."""
    out = tmp_path / "out"; J = "2026-12-26"; L = [mesure("2026/12/26 08", "FR1", "NO2", 1)]
    CF.lcsqa(out, {J: L}); lancer(monkeypatch, "copie_mesures", tmp_path, "2026-12-26 09:35")
    CF.lcsqa(out, {J: L + [mesure("2026/12/26 08", "FR2", "O3", 1, organisme="AUTRE")]}); lancer(monkeypatch, "copie_mesures", tmp_path, "2026-12-26 09:45")
    lancer(monkeypatch, "copie_mesures", tmp_path, "2026-12-26 09:55"); e = lire_json(out / "suivi/lcsqa_arrivees.json")[J]["08"]
    assert e["t"][11:16] == "09:35" and e["tn"][11:16] == "09:45" and e["n"] == 2 and e["org"]["AUTRE"][11:16] == "09:45"


def test_restauration_sans_ecraser(tmp_path, monkeypatch):
    """Un jour absent de l'archive est repris de restauration/lcsqa/ ; un jour copié du LCSQA n'est jamais remplacé."""
    out = tmp_path / "out"; J = "2026-12-26"; CF.lcsqa(out, {J: [mesure("2026/12/26 08", "FR1", "NO2", 5)]}); b = gzip.compress(b"code;heure;NO2\nFR9;2026-12-20 08;1\n")
    R = CF.Reseau(("lcsqa/liste.json", json.dumps({"version": 1, "jours": ["2026-12-20", J]}).encode()), (r"lcsqa/2026-.*gz", b))
    lancer(monkeypatch, "copie_mesures", tmp_path, "2026-12-26 10:35", R)
    assert ("FR9", "2026-12-20 08") in archive(out, "2026-12-20") and ("FR1", "2026-12-26 08") in archive(out, J)


def test_versions_allegees(tmp_path, monkeypatch):
    out = tmp_path / "out"; V, J = "2026-12-25", "2026-12-26"
    CF.lcsqa(out, {V: [mesure("2026/12/25 16", "FR1", "NO2", 1), mesure("2026/12/25 17", "FR1", "NO2", 2)],
                   J: [mesure("2026/12/26 08", "FR1", "NO2", 3), mesure("2026/12/26 08", "FR1", "NO", 4), mesure("2026/12/26 08", "FR2", "O3", 5, validite=-1, influence="Trafic")]})
    assert lancer(monkeypatch, "copie_compact", tmp_path, "2026-12-26 10:35") is None
    C = lire_json(out / "lcsqa/etat.json")["compacts"]; L = {j: [l.split(";") for l in (out / "lcsqa" / C[j]).read_text(encoding="utf-8").splitlines()[1:]] for j in (V, J)}
    assert [l[7] for l in L[V]] == ["2"]                                                                 # la veille, seulement à partir de 17 h
    assert [(l[2], l[5], l[7]) for l in L[J]] == [("FR1", "NO2", "3"), ("FR2", "O3", "")] and L[J][1][6] == "Trafic"      # station sans mesure valide : une ligne vide


# ---------------------------------------------------------------- Bison Futé
def test_trafic_bison_fute(tmp_path, monkeypatch):
    d = tmp_path / "trafic"; (d / "archive").mkdir(parents=True)
    ref = "code_PME;axe;PR_debut;abscisse_debut;sens_cardinal;x_deb;y_deb;x_fin;y_fin;longueur\n" + "".join("%s;A6;10%s;0;%s;700000;6600000;700000;6600000;500\n" % x for x in (("P1", "D", "N"), ("P2", "G", "S")))
    ecrire(d / "brut/fichier_3.csv", ref)
    def passage(t, q): ecrire(d / "brut/fichier_1.xml", CF.bison_xml({"P1": (t, [q, 200], [80, 100]), "P2": (t, [100], [50])})); return lancer(monkeypatch, "copie_trafic", d, "2026-12-26 10:35")
    assert passage("2026-12-26T09:00:00Z", 400) is None
    passage("2026-12-26T09:00:00Z", 400)                                                                  # même horodatage relu : pas compté deux fois
    passage("2026-12-26T09:06:00Z", 600)
    A = {r["point"]: r for r in csv.DictReader(io.StringIO(lire_gz(d / "archive/2026-12-26.csv.gz")), delimiter=";")}
    assert (A["P1"]["heure"], A["P1"]["somme_debit"], A["P1"]["n_debit"]) == ("10", "1400.0", "2")          # 9 h UTC : 10 h à Paris ; voies additionnées
    P = lire_json(d / "points.json")["points"]; assert len(P) == 1 and P[0]["sens"] == 2 and P[0]["route"] == "A6"    # deux sens d'une section regroupés
    assert (P[0]["lon"], P[0]["lat"]) == pytest.approx((3, 46.5), abs=1e-5) and P[0]["q"] == 450             # moyenne par sens : (800 + 100) / 2
    assert P[0]["v"] == pytest.approx((90 * 800 + 50 * 100) / 900, abs=0.06) and P[0]["qh"][10] == 400


def test_trafic_sans_aucun_point(tmp_path, monkeypatch):
    ecrire(tmp_path / "brut/fichier_1.xml", "<vide/>"); (tmp_path / "archive").mkdir()
    assert "Aucun point de mesure" in lancer(monkeypatch, "copie_trafic", tmp_path, "2026-12-26 10:35")


# ---------------------------------------------------------------- Ville de Paris
def test_trafic_paris(tmp_path, monkeypatch):
    """Profil type : médiane des quatre derniers jours du même type, hors fériés et vacances ; heure de Paris du début de la période."""
    R = CF.paris(lambda arc, t: t.hour * 10 + (500 if t.date() == dt.date(2026, 11, 24) else 0), "2026-12-01"); d = tmp_path / "out/trafic"
    assert lancer(monkeypatch, "copie_paris", tmp_path, "2026-12-02 05:50", R) is None and not (d / "paris.json").exists() and not R.vues       # avant 6 h
    assert lancer(monkeypatch, "copie_paris", tmp_path, "2026-12-02 07:00", R) is None
    p = lire_json(d / "paris.json"); mardi = p["types"]["2"]
    assert p["dernier"] == "2026-12-01" and mardi["jours"] == ["2026-11-10", "2026-11-17", "2026-11-24", "2026-12-01"] and not mardi["vacances"]
    assert "2026-11-11" not in p["types"]["3"]["jours"] and not any("2026-10-17" <= j <= "2026-11-01" for j in p["jours"])                       # Armistice, vacances de la Toussaint
    assert next(a for a in p["arcs"] if a["id"] == "1")["p"]["2"] == [h * 10 for h in range(24)]                                                    # le jour hors norme ne pèse pas
    n = len(R.vues); lancer(monkeypatch, "copie_paris", tmp_path, "2026-12-02 07:10", R); assert len(R.vues) == n                                   # déjà à jour : aucun appel


def test_paris_injoignable_garde_le_profil(tmp_path, monkeypatch):
    f = ecrire(tmp_path / "out/trafic/paris.json", '{"format":2,"dernier":"2026-11-30"}')
    assert lancer(monkeypatch, "copie_paris", tmp_path, "2026-12-02 07:00", CF.Reseau()) and lire_json(f)["dernier"] == "2026-11-30"


def test_jours_feries():
    import copie_paris as P
    assert P.paques(2026) == dt.date(2026, 4, 5) and P.paques(2027) == dt.date(2027, 3, 28) and P.paques(2028) == dt.date(2028, 4, 16)
    assert {dt.date(2027, 3, 29), dt.date(2027, 5, 6), dt.date(2027, 5, 17), dt.date(2027, 7, 14)} <= P.feries(2027)


# ---------------------------------------------------------------- AROME
C0, C3 = "2026-12-26T00:00:00Z", "2026-12-26T03:00:00Z"


def champ(nom, calcul, ech):
    """Vent 3 m/s vers l'est, plus fort dans le calcul de 3 h ; 0,5 mm de pluie par heure ; 10 °C ; 80 %."""
    return {"10u": 3 if calcul == C0 else 5, "10v": -1, "2t": 283.15, "2r": 80, "tirf": 0.5 * ech, "tsnowp": 0}[nom]


def lancer_arome(tmp_path, monkeypatch, heure, calculs, **k):
    (tmp_path / "out/arome").mkdir(parents=True, exist_ok=True); R = CF.arome(calculs, champ, **k)
    return lancer(monkeypatch, "copie_arome", tmp_path, "2026-12-26 " + heure, R, AROME_BASE="https://essai.fr"), R


def heure_metro(f, h, champs=3):
    b = np.frombuffer((f).read_bytes(), np.uint8).reshape(24, champs, 105, 155); return b[h]


def test_arome(tmp_path, monkeypatch):
    A = tmp_path / "out/arome"; r, _ = lancer_arome(tmp_path, monkeypatch, "06:35", [C0]); assert r is None
    m = lire_json(A / "meteo.json"); assert m["heures"] == [None, None] + [C0] * 22 and m["lendemain"]["heures"] == [C0] * 24                    # 0 h et 1 h à Paris : avant la première échéance
    h = heure_metro(A / "2026-12-26.bin", 12); assert (h[0].view(np.int8) == 12).all() and (h[1].view(np.int8) == -4).all() and (h[2] == 5).all()   # 3 et -1 m/s par quarts, 0,5 mm par dixièmes
    assert (heure_metro(A / "2026-12-26.bin", 0)[2] == 255).all()                                                                                  # heure absente : pas de valeur, et non zéro
    t = heure_metro(A / "ta-2026-12-26.bin", 12, 2); assert (t[0].view(np.int8) == 20).all() and (t[1] == 80).all()
    assert m["om"]["jours"]["2026-12-27"]["REUNION"] == [C0] * 24 and m["om"]["jours"]["2026-12-27"]["MARTINIQUE"] == [C0] * 21 + [None] * 3         # heures locales ; 48 échéances au plus
    # nouveau calcul, dont l'échéance de 12 h manque encore : l'ancien est gardé pour cette heure, et pour la suivante (pluie : différence de deux échéances) ; lendemain et heures passées inchangés
    r, _ = lancer_arome(tmp_path, monkeypatch, "08:35", [C0, C3], absents={("METRO", C3, 8)}); m = lire_json(A / "meteo.json")
    assert m["heures"] == [None, None] + [C0] * 5 + [C3] * 5 + [C0] * 2 + [C3] * 10 and m["lendemain"]["heures"] == [C0] * 24
    assert (heure_metro(A / "2026-12-26.bin", 15)[0].view(np.int8) == 20).all()
    # archive des prévisions telles qu'émises : seulement à 8 h, 12 h et 16 h
    assert not (A / "previsions/2026-12-26-06.json.gz").exists()


def test_arome_injoignable(tmp_path, monkeypatch):
    """Panne du stockage : ce qui est déjà copié reste ; sans rien pour le jour même, l'étape le dit."""
    A = tmp_path / "out/arome"; r, _ = lancer_arome(tmp_path, monkeypatch, "06:35", []); assert "Aucune heure AROME" in r
    lancer_arome(tmp_path, monkeypatch, "06:45", [C0]); avant = (A / "2026-12-26.bin").read_bytes()
    r, _ = lancer_arome(tmp_path, monkeypatch, "06:55", []); assert r is None and (A / "2026-12-26.bin").read_bytes() == avant


# ---------------------------------------------------------------- Prev'air
def test_prevair_aux_stations(tmp_path, monkeypatch):
    ref = {"FR1": {"lon": 2.35, "lat": 48.85}, "974": [55.4, -20.9]}; R = CF.prevair(["2026-12-26"], lambda pol, e, n, LA, LO: LA + n, ref)
    f = tmp_path / "out/prevair/2026-12-26.json.gz"; lancer(monkeypatch, "copie_prevair_stations", tmp_path, "2026-12-26 08:50", R); assert not f.exists() and not R.vues     # avant 9 h
    assert lancer(monkeypatch, "copie_prevair_stations", tmp_path, "2026-12-26 09:10", R) is None; v = json.loads(lire_gz(f))["valeurs"]
    assert list(v) == ["FR1"] and len(v["FR1"]) == 16 and v["FR1"]["PM10_moy_j2"] == pytest.approx(v["FR1"]["O3_max_j0"] + 2, abs=0.11) and v["FR1"]["O3_max_j0"] == pytest.approx(48.85, abs=0.15)


def decoder(f):
    """Lecture d'une grille réduite, comme le fait la carte : {polluant: grille en µg/m³}."""
    b = gzip.decompress(f.read_bytes()); assert b[:4] == b"QAPV"; n = struct.unpack("<I", b[4:8])[0]; T = json.loads(b[8:8 + n]); o = 8 + n; G = {}
    for c in T["champs"]:
        k = c["nx"] * c["ny"]; z = np.frombuffer(b, np.uint8, k, o).astype(int) * 256 + np.frombuffer(b, np.uint8, k, o + k); o += 2 * k
        q = np.cumsum(((z >> 1) ^ -(z & 1)).reshape(c["ny"], c["nx"]), axis=1) & 0xFFFF; G[c["pol"]] = np.where(q == 65535, np.nan, q / 10)
    assert o == len(b); return T, G


def test_grilles_prevair(tmp_path, monkeypatch):
    V = lambda pol, e, n, LA, LO: np.where(LO > 9, np.nan, 40 + 30 * np.sin(LO + n) + (LA - 41) * (4 if pol == "o3" else 1)); D = tmp_path / "out/prevair/grilles"
    R = CF.prevair(["2026-12-26"], V); assert lancer(monkeypatch, "copie_prevair_grilles", tmp_path, "2026-12-26 09:10", R) is None
    G = lire_json(D / "index.json")["grilles"]; assert sorted(G) == ["2026-12-26_j0", "2026-12-26_j1", "2026-12-26_j2"]                             # J+3 n'est pas lu par la carte
    T, g = decoder(D / "2026-12-26_j1.bin.gz"); lat, lon = np.linspace(41, 52, 56), np.linspace(-6, 10, 81); LO, LA = np.meshgrid(lon, lat)
    assert T["cible"] == "2026-12-27" and list(g) == ["O3", "NO2", "PM10", "PM25"]; np.testing.assert_allclose(g["O3"], V("o3", "", 1, LA, LO), atol=0.0501)
    n = len(R.vues); lancer(monkeypatch, "copie_prevair_grilles", tmp_path, "2026-12-26 09:20", R); assert len(R.vues) == n                         # complètes : pas de nouvelle lecture avant 20 minutes
    # le lendemain : la grille du jour passé rejoint l'archive, celles émises la veille servent en attendant les nouvelles (J+3 devient J+2)
    lancer(monkeypatch, "copie_prevair_grilles", tmp_path, "2026-12-27 00:10", CF.prevair(["2026-12-26"], V))
    assert lire_json(D / "archive/index.json")["jours"]["2026-12-26"]["ech"] == 0 and decoder(D / "archive/2026-12-26.bin.gz")[0]["cible"] == "2026-12-26"
    assert sorted(f.name for f in D.glob("*.bin.gz")) == ["2026-12-26_j%d.bin.gz" % n for n in (1, 2, 3)]


# ---------------------------------------------------------------- journal
def test_journal_des_passages(tmp_path, monkeypatch):
    f = ecrire(tmp_path / "suivi/journal.json", json.dumps([{"t": str(k)} for k in range(432)])); E = dict(EVT="workflow_dispatch", LCSQA="success", TRAFIC="failure", AROME="success", MESURES="31", ESSAIS="1")
    assert lancer(monkeypatch, "copie_journal", tmp_path, "2026-12-26 10:35", DEBUT="1766741700", **E) is None
    j = lire_json(f); assert len(j) == 432 and j[0]["t"] == "1" and j[-1]["trafic"] == "failure" and j[-1]["mesures"] == 31 and j[-1]["reprise"] == 0
    f.write_text("abîmé", encoding="utf-8"); lancer(monkeypatch, "copie_journal", tmp_path, "2026-12-26 10:35", DEBUT="1766741700", **E); assert len(lire_json(f)) == 1       # fichier illisible : on repart de zéro
