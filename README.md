# Quel Air

Carte horaire expérimentale de la qualité de l'air en France (métropole et DROM) : [quelair.fr](https://quelair.fr).

Quel Air lit les mesures des stations, les interpole par krigeage et affiche l'indice et cinq polluants (NO₂, O₃, PM₁₀, PM₂,₅, SO₂) : heures mesurées, heures prévues jusqu'à minuit, demain et après-demain. Tout est calculé dans le navigateur du visiteur. Il n'y a ni serveur ni base de données : des tâches GitHub préparent les données, GitHub Pages sert la page.

Quel Air est un projet personnel, qui n'engage aucune administration ni aucun des organismes dont il utilise les données. En cas d'épisode de pollution, la référence est l'association agréée de surveillance de la qualité de l'air (AASQA) de la région.

Ce guide s'adresse à un développeur qui découvre le dépôt. La méthode scientifique est décrite dans l'onglet Méthodologie de la page et dans `note_methodologique.pdf`. Les nouveautés sont dans [CHANGELOG.md](CHANGELOG.md), et la façon de proposer un changement dans [CONTRIBUTING.md](CONTRIBUTING.md).

**Sommaire** : [Démarrer](#démarrer-en-dix-minutes) · [Fonctionnement](#comment-ça-marche) · [Fichiers](#les-fichiers) · [Tâches GitHub](#les-tâches-github) · [Se repérer dans index.html](#se-repérer-dans-indexhtml) · [Modifier et publier](#modifier-et-publier) · [Réapprendre les modèles](#réapprendre-les-modèles-de-prévision) · [Pannes](#en-cas-de-panne) · [Reprendre le projet ailleurs](#reprendre-le-projet-dans-un-autre-dépôt) · [Ce qui manque](#ce-que-le-dépôt-ne-contient-pas) · [Licences](#licences)

## Démarrer en dix minutes

Il n'y a rien à compiler ni à installer pour ouvrir la page :

```
git clone --depth 1 https://github.com/julienrude-glitch/IATMO.git
cd IATMO
python3 -m http.server 8000
```

Ouvrir ensuite <http://localhost:8000>. La page locale lit les vraies données du moment, publiées par ce dépôt. La mesure d'audience est inactive en local.

Pour lancer la recette (contrôle de la page dans un vrai navigateur, avec les données du jour) :

```
pip install playwright==1.63.0
python3 -m playwright install chromium
python3 recette.py
```

La variable `CHROME=/chemin/vers/chrome` utilise un navigateur déjà installé. La recette compare la page à sa version précédente si l'historique git est présent (clone sans `--depth 1`).

Les tests automatiques sont dans `tests/` ; leur mode d'emploi est dans [tests/LISEZ-MOI.md](tests/LISEZ-MOI.md).

Pour lancer la prévision sur une copie des données (environ 350 Mo sur le disque) :

```
pip install numpy
git clone --depth 1 -b donnees https://github.com/julienrude-glitch/IATMO.git ../donnees
cd ../donnees
python3 ../IATMO/prevision.py ../IATMO/prevision_modeles.npz
```

Le script réécrit `prevision/derniere.json` dans cette copie, sans rien publier.

## Comment ça marche

```
Sources ouvertes (LCSQA / Geod'air, Prev'air, Météo-France, Bison Futé, Ville de Paris…)
        │  toutes les 10 minutes
        ▼
Tâche GitHub « copie_lcsqa.yml »  ──►  branche « donnees » (copies allégées, prévision, calage)
Tâches lancées à la main          ──►  branche « analyses » (relief, trafic moyen annuel)
        │  lecture par raw.githubusercontent.com
        ▼
index.html dans le navigateur : krigeage (Web Workers), effet des routes, affichage MapLibre
        ▲
        └── tuiles de l'IGN et géocodage, lus directement
```

La copie existe pour deux raisons : le serveur des mesures n'autorise pas la lecture depuis une page web (CORS), et les fichiers d'origine sont trop lourds pour un visiteur.

Le nom d'origine du projet, IATMO, reste dans le nom du dépôt, des variables et des commentaires.

### Les branches

| Branche | Contenu | Réécriture |
|---|---|---|
| `main` | La page, les scripts et les tâches | Historique normal |
| `donnees` | Données lues par la page, archives, calage, suivi | À chaque passage, un seul état gardé |
| `analyses` | Relief, trafic moyen annuel, environnement des stations | À la main |
| `historique` | Météo horaire passée, pour l'apprentissage | Chaque jour |
| `airparif` | Archive des cartes horAIR d'Airparif (ODbL) | Chaque heure |
| `capteurs` | Archive des microcapteurs Sensor.Community (ODbL) | Chaque heure, un seul état gardé |
| `cams` | Archive des prévisions CAMS aux stations ; servent à `prevision.py` pour les PM₁₀ de demain et d'après-demain (Europe en métropole, poussières mondiales outre-mer) | Trois fois par jour, un seul état gardé |
| `aee`, `era5` | Mesures européennes et météo ERA5, pour une étude sur l'ozone | À la main et chaque nuit |

La page ne lit que `donnees` et `analyses`. Ne rien modifier à la main sur `donnees` : le passage suivant l'écrase. Un fichier LISEZMOI décrit les formats sur les branches de données.

## Les fichiers

À la racine de `main` :

| Fichier | Rôle |
|---|---|
| `index.html` | Toute l'application : styles, textes, données intégrées et code |
| `maplibre-gl-4.7.1.js`, `.css` | Bibliothèque cartographique, seule dépendance de la page |
| `sw.js` | Cache du navigateur : tuiles, bibliothèque et page hors ligne |
| `CNAME` | Nom de domaine pour GitHub Pages |
| `prevision.py` | Prévision aux stations : jusqu'à minuit, demain, après-demain (PM₁₀ avec CAMS Europe) ; PM₁₀ de demain et d'après-demain en Guadeloupe, Martinique et Guyane (clé `outremer`) |
| `prevision_modeles.npz` | Modèles appris, lus par `prevision.py` |
| `apprentissage.py`, `compacter_geodair.py` | Apprentissage de ces modèles pour la métropole, lancé à la main (voir [Réapprendre les modèles](#réapprendre-les-modèles-de-prévision)) |
| `copie_mesures.py`, `copie_compact.py` | Tâche de copie : archive des mesures du LCSQA, versions allégées pour la carte |
| `copie_trafic.py`, `copie_paris.py` | Tâche de copie : trafic Bison Futé, trafic de la Ville de Paris |
| `copie_arome.py` | Tâche de copie : vent, pluie, température et humidité d'AROME |
| `copie_prevair_grilles.py`, `copie_prevair_stations.py` | Tâche de copie : prévisions Prev'air pour la carte, et aux stations |
| `copie_journal.py` | Tâche de copie : journal des passages |
| `historique.py` | Calage de l'effet des routes et performances quotidiennes |
| `arome025.py` | Hauteur de couche limite et rayonnement d'AROME |
| `morpho_stations.py`, `stations_fond_ign.py` | Bâti et voirie autour des stations |
| `relief.py`, `tmja_rrn.py`, `profils_annuels.py` | Préparation du relief, du trafic moyen et des profils de NO₂ |
| `airparif_archive.py`, `airparif_points.py`, `capteurs.py` | Archives d'évaluation, non lues par la page |
| `cams_archive.py` | Archive des prévisions CAMS, lues par `prevision.py` (PM₁₀ de demain et d'après-demain) |
| `aee_mesures.py`, `era5_stations.py` | Étude sur l'ozone, sans effet sur la page |
| `recette.py`, `surveillance.py`, `tests/` | Contrôles |
| `src/`, `assembler.py` | `index.html` en morceaux, et le script qui passe de l'un à l'autre |
| `src/donnees/` | Réglages de la méthode, population, climatologie des DROM : insérés dans la page, lus aussi par `historique.py` pour les deux premiers |
| `stations_ref.json` | Coordonnées de 512 stations, insérées dans la page (`STATIONS_REF`) |
| `fiches_stations.json` | Description de 77 stations trafic, insérée dans la page (`FICHES`) |
| `geodair_presence.json` | Années de mesure par station, pour `era5_stations.py` |
| `restauration/` | Jours passés remis dans l'archive après une perte |
| `note_methodologique.pdf`, `Quel_Air_note_de_presentation.pdf` | Documents |

L'en-tête de chaque script donne ses entrées, ses sorties et ses variables d'environnement.

## Les tâches GitHub

Elles sont dans `.github/workflows/`.

| Tâche | Quand | Si elle s'arrête |
|---|---|---|
| `copie_lcsqa.yml` | Toutes les 10 minutes | **La carte n'est plus à jour.** C'est la seule tâche vitale |
| `surveillance.yml` | Chaque heure | Plus d'alerte quand une source manque |
| `tests.yml` | À chaque dépôt | Plus de tests automatiques |
| `recette.yml` | À chaque dépôt de `index.html` | Plus de contrôle après dépôt |
| `decoupage.yml` | À chaque dépôt de `index.html` | `src/` et les données communes ne sont plus à jour ; la page n'est pas touchée |
| `meteo_historique.yml` | Chaque matin | L'archive météo prend du retard, sans effet sur la page |
| `airparif_archive.yml`, `airparif_points.yml`, `capteurs.yml` | Chaque heure | Les heures manquées sont perdues, sans effet sur la page |
| `cams_archive.yml` | Trois fois par jour | Rattrapé au passage suivant |
| `era5_stations.yml` | Chaque nuit | Sans effet sur la page |
| `relief.yml`, `tmja_rrn.yml`, `profils_annuels.yml`, `stations_fond_ign.yml`, `aee_mesures.yml` | À la main | Rien |

**Déclencheur externe.** GitHub saute une partie des passages planifiés. Un service gratuit, cron-job.org, appelle donc l'API GitHub à heure fixe (`POST /repos/<dépôt>/actions/workflows/<fichier>/dispatches`, corps `{"ref":"main"}`). Il utilise un jeton à grain fin limité à ce dépôt et à la permission Actions. Ce jeton expire : le renouveler à temps, dans toutes les tâches de cron-job.org. S'il expire, la planification de GitHub prend le relais, moins régulièrement.

**Secret.** Un seul : `AIRPARIF_CLE`, la clé de l'API d'Airparif, dans les secrets du dépôt. Elle ne sert qu'aux archives d'évaluation. Aucune clé ne doit figurer dans le code, la page ou un journal.

**Tâche de copie.** `copie_lcsqa.yml` télécharge les mesures et le trafic, lance les scripts `copie_*.py` dans l'ordre, puis publie, une première fois avant AROME. Elle lit ces scripts dans le même commit qu'elle. `tests/test_copie.py` les essaie sans réseau. Déposer un nouveau script avant la version de la tâche qui s'en sert.

## Se repérer dans index.html

Le fichier compte environ 9 400 lignes : les styles d'abord, puis la page et ses volets, puis un seul script. Les grandes parties du script sont annoncées par des commentaires de la forme `/* ===== Titre ===== */`, faciles à rechercher. Le code est en français, dans une seule fonction englobante, sans module.

Le dossier `src/` contient la même page en 41 morceaux, à lire de préférence : styles, textes, et un fichier par partie du script (`src/js/krigeage.js`, `src/js/rendu.js`…). Dans `index.html`, un repère comme `/* src/js/krigeage.js */` marque le début de chaque morceau. **Ne pas retirer ces repères.** Tous les morceaux du script partagent la même fonction englobante : ce ne sont pas des modules.

Les calculs isolés sont dans `src/js/calcul/` : `indice.js` (classes, pire polluant, probabilités), `dates.js` (jours et heures de Paris, heure des DROM), `atypiques.js` (valeurs atypiques et pics isolés), `krigeage.js` (variogramme, krigeage, validation croisée, racine carrée) et `derives.js` (Prev'air, population, relief et vent, valeur de fond en un point). Ils ne lisent ni l'écran, ni le réseau, ni l'état de la page : tout arrive en paramètre, et `tests/test_calcul_isole.py` les essaie sans ouvrir la page. Un nouveau calcul se range là, si possible.

Le chemin d'une carte :

| Étape | Fonction | Rôle |
|---|---|---|
| 1 | `lcsqaLire` | Lit les mesures du jour et de la veille |
| 2 | `geoPrepare` | Choisit les stations de fond et les heures utilisables |
| 3 | `prevAuto`, `aromeLire`, `calhLire` | Lisent Prev'air, le vent et le calage |
| 4 | `geoModel` | Construit le krigeage d'un polluant, d'une heure et d'un territoire |
| 5 | `geoVal` | Donne la concentration de fond en un point |
| 6 | `routier`, `assimAt` | Effet des routes, au zoom du quartier |
| 7 | `updateGeo`, `geoPeindre` | Calculent la grille et la dessinent |
| 8 | `geoPopup`, `staFiche` | Fiches au clic |

Les états à connaître : `GEO` (mesures, heures, modèles, grille ; lu par plus de 130 fonctions), `state` (polluant, jour, options), `PREV` (Prev'air), `CALH` (calage), `STA` (stations affichées).

Dans la console du navigateur, `__iatmo` donne accès à la carte et à plusieurs de ces états.

Options d'adresse utiles : `?vue=mobile` ou `?vue=ordinateur` force l'affichage ; `?integre=1` donne la carte sans panneau ; `?fils=0` calcule sans Web Workers, ce qui simplifie le débogage.

### Les pièges

- **Les fils de calcul reçoivent le texte des fonctions.** `kwDispo` envoie au Web Worker `js/calcul/krigeage.js` et `js/calcul/derives.js`, en entier. Une fonction ajoutée dans l'un d'eux y arrive toute seule, si elle est rendue à la fin de `calculKrigeage` ou de `calculDerives`. En revanche, si un de ces calculs lit une variable de la page, le calcul en arrière-plan échoue : la page se rabat sur le calcul direct, sans erreur visible. Une nouvelle donnée se passe en paramètre : dans la page par `deriveSources`, dans les fils par `SRC` (`kwFil`).
- **Cinq données de la page viennent de fichiers JSON.** Dans `src/`, elles s'écrivent `DONNEE("stations_ref.json")` ; `assembler.py` les remplace par le contenu du fichier. Dans `index.html`, garder leurs noms (`STATIONS_REF`, `FICHES`, `REGLAGES`, `DROM_CLIM`, `POPU`) et un JSON strict : guillemets autour des noms, pas de virgule finale.
- **Le krigeage est écrit deux fois.** `historique.py` le reproduit en Python. Les réglages sont communs (`src/donnees/reglages.json`), mais une formule changée dans la page doit l'être aussi dans ce script.
- **`historique.py` s'arrête s'il ne peut pas lire `reglages.json`.** Le calage de la veille reste alors en place, et la tâche de copie réessaie dix minutes plus tard.
- **`prevision.py` garde ses propres copies** des valeurs atypiques et des bornes. Un test vérifie qu'elles sont égales à celles de la page.
- **La recette et les tests s'accrochent à `window.__iatmo = {`.** Ce texte doit rester dans la page, une seule fois.
- **Les heures changent de référence selon la source.** Les fichiers du LCSQA sont en temps universel pour la métropole et en heure locale pour les DROM. La page et la prévision travaillent en heure de Paris.
- **Entre minuit et 2 h 30 à 3 h 30, il n'y a pas encore de mesures du jour en métropole.** La page part alors de la soirée de la veille (`GEO.nuit`).
- **Quatre fonctions sont désactivées, pas supprimées** : Mes lieux et Mon trajet (`LIEUX_TRAJET`), le téléchargement de la grille (`GRILLE_TELE`) et le rejeu d'une journée (`REJEU_ON`).

La suite du découpage est décrite dans [PLAN_DECOUPAGE.md](PLAN_DECOUPAGE.md).

## Modifier et publier

La page se modifie de deux façons, au choix, mais pas les deux à la fois :

- **Dans `index.html`** : déposer ce seul fichier. La tâche `decoupage.yml` refait toute seule `src/`, `stations_ref.json` et `fiches_stations.json`, puis les enregistre sur `main`.
- **Dans `src/`, `stations_ref.json` ou `fiches_stations.json`** : lancer `python assembler.py`, qui refait `index.html`, puis déposer la page et les fichiers modifiés ensemble. C'est la façon la plus simple de changer un réglage ou une station. Si la page n'est pas refaite, la tâche s'arrête sans rien changer et GitHub prévient par courriel.

Après un dépôt, récupérer la dernière version (`git pull`) avant de continuer, car ces fichiers ont pu être refaits.

Les étapes d'un changement :

1. Pour un bug, écrire d'abord un test qui échoue, puis corriger. Garder le test.
2. Lancer les tests, puis `recette.py`.
3. Ouvrir la page en local, sur ordinateur et avec `?vue=mobile`.
4. Mettre à jour les textes touchés : Méthodologie, Sources, questions de l'assistant (`BOT_FAQ`).
5. Ajouter une ligne à [CHANGELOG.md](CHANGELOG.md).
6. Déposer sur `main`. Les tests et la recette donnent leur résultat en quelques minutes dans l'onglet Actions.

Pour revenir en arrière, redéposer la version précédente de `index.html` (`git revert`, ou bouton History sur GitHub).

Après un changement de version de MapLibre, renommer les deux fichiers avec le nouveau numéro : `sw.js` les garde en cache d'après leur nom.

## Réapprendre les modèles de prévision

À faire une fois par an environ, ou quand le réseau de stations a beaucoup changé. Compter une demi-heure sur un ordinateur ordinaire (4 cœurs, 6 Go de mémoire libre). Aucune tâche GitHub ne le fait.

1. Exporter de Geod'air les moyennes horaires de NO₂, O₃, PM₁₀ et PM₂,₅, un fichier par polluant et par année, puis les compacter. Garder les années déjà compactées dans le même dossier ; l'année en cours remplace sa version précédente.
2. Copier la branche `historique` (météo), et la branche `donnees` pour la comparaison.
3. Apprendre, puis comparer aux modèles en ligne sur des jours que ni les uns ni les autres n'ont vus.

```
pip install numpy pandas pyarrow scikit-learn omfiles
python3 compacter_geodair.py ../compact ../exports/*.zip
git clone --depth 1 -b historique https://github.com/julienrude-glitch/IATMO.git ../historique
git clone --depth 1 -b donnees https://github.com/julienrude-glitch/IATMO.git ../donnees
python3 apprentissage.py apprendre --mesures ../compact --meteo ../historique --cams ../cams.npz --actuel prevision_modeles.npz --sortie ../nouveaux.npz
python3 apprentissage.py comparer --meteo ../historique --cams ../cams_recent.npz --donnees ../donnees --apres 2026-11-25 --actuel prevision_modeles.npz --nouveau ../nouveaux.npz
```

`--apres` est le premier jour jugé : le lendemain des dernières mesures apprises par les deux fichiers. `comparer` demande que les deux fichiers aient les mêmes stations. `apprentissage.py tester --annee 2026` apprend sur les années précédentes et juge 2026.

Si les nouveaux modèles sont au moins aussi justes, les déposer sous le nom `prevision_modeles.npz`. Les modèles d'outre-mer (clés `om_*`) sont recopiés du fichier en ligne : ce programme ne les réapprend pas.

`cams.npz` et `cams_recent.npz` sont créés par le programme : PM₁₀ et poussières de CAMS Europe aux stations, lus dans l'archive publique d'Open-Meteo (quelques minutes).

La météo `meteo_arome025` de la branche `historique` n'est pas prolongée automatiquement : relancer d'abord la tâche `meteo_historique.yml` avec la source `arome025`.

## En cas de panne

| Ce qu'on voit | Où regarder |
|---|---|
| Carte en retard de plusieurs heures | Onglet Actions, tâche de copie ; puis cron-job.org et la validité du jeton |
| « Stations fictives » | Aucune mesure lue : `lcsqa/etat.json` et `suivi/journal.json` sur la branche `donnees` |
| Pas de Demain ni d'Après-demain | `prevision/derniere.json` sur la branche `donnees`, étape Prévision de la tâche de copie |
| Pas de PM₁₀ outre-mer dans Demain ou Après-demain | Clé `outremer` de `prevision/derniere.json` ; `cams/etat.json` sur la branche `cams` (sans calcul depuis trois jours, pas de prévision) |
| PM₁₀ de métropole prévus sans CAMS | Clé `cams` de `lendemain` et d'`apres` dans `prevision/derniere.json` (absente : les modèles sans CAMS ont pris le relais) ; `cams/etat.json` sur la branche `cams` (il faut le calcul de la veille ou du jour) |
| Ticket « Surveillance : … » ouvert dans le dépôt | La source nommée est en retard ; le ticket se ferme seul à son retour |
| Ozone et particules sans relief | `relief/` sur la branche `analyses` |

La tâche de copie refuse de publier si elle ne peut pas relire la branche `donnees` : ce garde-fou protège l'archive. Ne pas le retirer.

## Reprendre le projet dans un autre dépôt

1. Copier le dépôt, puis supprimer `CNAME` ou y mettre son propre nom de domaine.
2. Remplacer `julienrude-glitch/IATMO` par le nom du nouveau dépôt dans `index.html` et dans les scripts Python (`grep -rn julienrude-glitch .`).
3. Dans l'en-tête de `index.html`, retirer la mesure d'audience ou mettre son propre code GoatCounter : elle s'active aussi sur les adresses `github.io`.
4. Dans Settings, activer les Actions et GitHub Pages.
5. Lancer à la main `copie_lcsqa.yml` (elle crée la branche `donnees`), puis `relief.yml` et `tmja_rrn.yml` (branche `analyses`).
6. Programmer l'appel externe de `copie_lcsqa.yml` toutes les 10 minutes.

Le calage et le suivi ont besoin de plusieurs jours d'archive. Pour ne pas repartir de zéro, copier aussi la branche `donnees`.

Open-Meteo, utilisé en secours et pour la prévision, réserve son accès gratuit aux usages non commerciaux.

## Ce que le dépôt ne contient pas

- **Les exports Geod'air** qui ont servi à apprendre `prevision_modeles.npz` : ils sont à redemander à Geod'air. Le programme, lui, est dans le dépôt (`apprentissage.py`).
- **Le programme d'apprentissage des modèles d'outre-mer** (clés `om_*` de `prevision_modeles.npz`).
- **Le script qui a préparé la grille de population** (`POPU`, population INSEE et contours IGN).
- **Les scripts d'essai** qui ont servi à choisir les réglages. Leurs résultats sont résumés dans la Méthodologie et dans les commentaires.

## Licences

- **Code et textes propres à Quel Air** : aucune licence pour l'instant. Le code est public et peut être lu, mais il faut l'accord de l'auteur pour le réutiliser ailleurs.
- **MapLibre et données** : elles gardent leurs propres licences, décrites dans [LICENCES-TIERCES.md](LICENCES-TIERCES.md). Certaines imposent de citer la source ou de partager à l'identique.
