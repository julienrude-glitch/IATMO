# Quel Air : tests de l'archive des microcapteurs (capteurs.py), sans réseau ni attente réelle.
import gzip, io, json, runpy, sys, time, urllib.request
import pytest
from copie_fictive import RACINE

BON = [{"timestamp": "2026-12-30 17:00:00", "location": {"id": 1, "latitude": "48.85", "longitude": "2.35", "altitude": "35", "country": "FR", "indoor": 0},
        "sensor": {"id": 10, "sensor_type": {"name": "SDS011"}}, "sensordatavalues": [{"value_type": "P1", "value": "12.34"}, {"value_type": "P2", "value": "6"}]}]


def lancer(monkeypatch, dossier, reponses):
    """Lance capteurs.py ; chaque lecture reçoit la réponse suivante, la dernière étant répétée. Rend le nombre de lectures et les attentes."""
    lectures, attentes = [], []
    def urlopen(req, timeout=None):
        r = reponses[min(len(lectures), len(reponses) - 1)]; lectures.append(1)
        if isinstance(r, Exception): raise r
        return io.BytesIO(json.dumps(r).encode())
    monkeypatch.setattr(urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(time, "sleep", attentes.append)
    monkeypatch.setattr(sys, "argv", ["capteurs.py", str(dossier)])
    monkeypatch.delenv("CAPTEURS_FICHIER", raising=False)
    monkeypatch.setenv("CAPTEURS_MAINTENANT", "2026-12-30T17:07")
    try: runpy.run_path(str(RACINE / "capteurs.py"), run_name="__main__")
    finally: lancer.bilan = (len(lectures), sum(attentes))


# Panne du 30/12/2026 : Sensor.Community répondait « null » (code 200), et le script s'arrêtait sans réessayer (TypeError).
@pytest.mark.parametrize("vide", [None, [], {"message": "indisponible"}])
def test_reponse_vide_puis_mesures(tmp_path, monkeypatch, vide):
    lancer(monkeypatch, tmp_path, [vide, vide, BON])
    d = json.loads(gzip.decompress((tmp_path / "capteurs/2026-12-30/16.json.gz").read_bytes()))
    assert d["l"] == [[1, 10, 48.85, 2.35, 35, "SDS011", 12.3, 6.0, None, None, "FR"]]
    assert lancer.bilan[0] == 3


@pytest.mark.parametrize("panne", [None, OSError("délai dépassé")])
def test_panne_qui_dure(tmp_path, monkeypatch, capsys, panne):
    """La tâche échoue avec un message clair, sans rien écrire, et sans dépasser les 15 minutes accordées par capteurs.yml."""
    with pytest.raises(SystemExit) as e: lancer(monkeypatch, tmp_path, [panne])
    assert e.value.code not in (None, 0)
    assert "::error::Sensor.Community" in capsys.readouterr().out
    assert lancer.bilan[0] >= 3 and 240 <= lancer.bilan[1] <= 600
    assert not (tmp_path / "capteurs").exists()
