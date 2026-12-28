"""Quel Air : journal des passages de la tâche de copie, lu par l'onglet Évaluation.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml) à la fin du passage. Dossier de travail : out/. Complète suivi/journal.json
(3 jours de passages). Tout arrive par des variables d'environnement : DEBUT, REPRISE, ESSAIS, MESURES (secondes), EVT, LCSQA, TRAFIC, AROME, HIST,
PARIS_T et PREV (résultat de chaque partie).
"""
import json, os, time, datetime as dt
from zoneinfo import ZoneInfo



def main():
    f = "suivi/journal.json"
    try: j = json.load(open(f, encoding="utf-8"))
    except Exception: j = []
    deb = int(os.environ.get("DEBUT") or time.time()); P = ZoneInfo("Europe/Paris")
    j.append({"t": dt.datetime.fromtimestamp(deb, P).isoformat(timespec="seconds"), "duree": int(time.time()) - deb, "evt": os.environ["EVT"],
              "lcsqa": os.environ["LCSQA"], "trafic": os.environ["TRAFIC"], "arome": os.environ["AROME"], "historique": os.environ.get("HIST", ""), "paris": os.environ.get("PARIS_T", ""), "prevision": os.environ.get("PREV", ""),
              "reprise": int(os.environ.get("REPRISE") or 0), "essais": int(os.environ.get("ESSAIS") or 0),
              "mesures": int(os.environ.get("MESURES") or 0)})   # secondes entre le début du passage et la première publication (0 : pas faite)
    json.dump(j[-432:], open(f, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("journal :", len(j[-432:]), "passages")


if __name__ == "__main__":
    main()
