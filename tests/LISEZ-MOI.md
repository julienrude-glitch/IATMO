# Tests de Quel Air

Ils vérifient la page (`index.html`) et la prévision (`prevision.py`) sur des données fictives, à une heure simulée : ils donnent le même résultat à toute heure, même si une source est en panne.

| Fichier | Ce qu'il vérifie |
|---|---|
| `test_minuit.py` | Passage de minuit : pas de stations fictives, journée prévue, Demain et Après-demain (panne du 26/12/2026) |
| `test_calcul_isole.py` | Calculs isolés (`src/js/calcul/`), sans ouvrir la page : indice, classes, dates et heures, valeurs atypiques, krigeage, dérives |
| `test_calculs.py` | Dans la page : indice au point, jour affiché, données manquantes, réglages des valeurs aberrantes, carte et fils de calcul |
| `test_evaluation.py` | Onglet Évaluation : mêmes résultats que la carte soit sur Aujourd'hui, Demain ou Après-demain (panne du 30/12/2026) |
| `test_affichage_jour.py` | Stations, fiches et onglet Évaluation quand la carte est sur Demain, en vue journée ou juste après minuit (vérification du 30/12/2026) |
| `test_vignettes.py` | Vignettes outre-mer : nom sur une ligne, sans toucher l'assistant ni la métropole (30/12/2026) |
| `test_prevision.py` | Calendrier et données manquantes de `prevision.py`, mêmes seuils que la page |
| `test_copie.py` | Tâche de copie (`copie_*.py`), avec de faux sites (`copie_fictive.py`) : archive des mesures, versions allégées, trafic, AROME, Prev'air, journal, ordre des étapes |
| `test_capteurs.py` | Archive des microcapteurs (`capteurs.py`) : réponse vide ou site en panne, nouveaux essais, message d'erreur (panne du 30/12/2026) |
| `test_apprentissage.py` | Apprentissage des modèles de prévision : choix des stations, heures, entrées, fichier produit |
| `test_outremer.py` | PM₁₀ de Demain et d'Après-demain outre-mer : calcul, heures locales, affichage et absence de prévision |
| `test_cams_metropole.py` | PM₁₀ de Demain et d'Après-demain en métropole avec CAMS Europe : calcul retenu, entrées, secours sans CAMS |
| `donnees_fictives.py` | Fabrique les mesures et la prévision fictives d'une heure choisie |
| `conftest.py` | Ouvre la page dans Chromium et donne accès à ses fonctions internes |

## Règle : un bug, un test

1. Écrire d'abord un test qui refait le bug, et vérifier qu'il échoue.
2. Corriger, et vérifier que ce test et tous les autres passent.
3. Garder le test, avec la date et la description du bug en commentaire.

## Lancer les tests

Sur GitHub : automatiquement à chaque dépôt sur `main` (onglet Actions, « Tests et mise en ligne »). Sur un ordinateur, depuis la racine du dépôt :

    pip install -r tests/requirements.txt
    python -m playwright install chromium
    python -m pytest tests

`CHROME=/chemin/vers/chrome` utilise un Chrome déjà installé. `QUELAIR_PAGE=/chemin/index.html` teste une autre version de la page, par exemple celle d'avant une correction.

## Écrire un test

`p = ouvrir(heure, fichiers)` ouvre la page à l'heure voulue ; `p.js("classeG(0, 41)")` appelle une fonction de la page. Pour un calcul isolé, `calcul.js("plusJours('2026-12-31', 1)")` suffit, sans page. Écrire le résultat attendu à la main ou le recalculer autrement, sans le recopier depuis la page. Si un changement de méthode est voulu (bornes, seuils, portée), modifier le test dans le même dépôt.

`recette.py` reste complémentaire : elle contrôle la page avec les vraies données du jour, après le dépôt.
