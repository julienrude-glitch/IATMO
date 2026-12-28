# Plan de découpage de index.html

**Avancement :** étapes 1 et 2 faites les 26 et 27 décembre 2026. Étape 3 faite le 28 décembre 2026. Les étapes 4 et 5 restent à faire.

`index.html` réunit dans un seul fichier de plus de 9 400 lignes les styles, les textes, les données et le code. Ce plan le découpe en cinq étapes. Chacune laisse la page en état de marche, et on peut s'arrêter après n'importe laquelle.

**Condition de départ :** les tests de `tests/` sont sur `main` et réussissent.

## Le principe : découper les sources, garder une page unique

Les sources sont rangées dans un dossier `src/`. Un petit script, `assembler.py`, les réunit pour produire `index.html`, qui reste le fichier publié. Il fait aussi l'inverse : une tâche GitHub refait `src/` quand `index.html` est déposé seul.

Ce choix évite trois risques : un visiteur qui recevrait une nouvelle page avec d'anciens morceaux gardés en cache, un cache hors ligne à réécrire, et des scripts qui ne retrouvent plus leurs données dans `index.html`. L'adresse, l'hébergement et la façon de déposer ne changent pas.

Passer tout de suite aux modules JavaScript est déconseillé, pour trois raisons mesurées dans le code :

- Le script compte 590 fonctions et 223 variables dans une seule fonction englobante. L'état `GEO` est utilisé directement par 136 fonctions.
- Les grandes parties dépendent les unes des autres dans les deux sens : les données appellent le rendu, qui appelle les données.
- Neuf fonctions sont remplacées après leur définition pour être chronométrées (`krigeModel = chronoF(…)`), et 16 sont recopiées sous forme de texte dans les fils de calcul. Un module importé ne se remplace pas, et un outil d'assemblage peut renommer des fonctions.

## Étape 1 : couper sans rien changer (faite)

`index.html` est coupé en 36 morceaux, dans l'ordre du fichier. Chaque coupe est marquée dans la page par un commentaire, par exemple `/* src/js/krigeage.js */` : c'est ce qui permet de la recouper après n'importe quelle modification. `assembler.py` remet les morceaux bout à bout, octet pour octet, et `decoupage.yml` garde `src/` et `index.html` d'accord à chaque dépôt.

Seuls ces 35 commentaires ont été ajoutés (le premier morceau n'en a pas besoin), et une réponse de l'assistant corrigée. La carte calculée est la même avant et après, à la même heure et avec les mêmes données.

| Première ligne | Lignes | Morceau | Contenu |
|---:|---:|---|---|
| 1 | 39 | `entete.html` | Métadonnées, mesure d'audience |
| 40 | 43 | `styles/assistant.css` | Styles de l'assistant (balise comprise) |
| 83 | 447 | `styles/page.css` | Autres styles (balise comprise) |
| 530 | 108 | `page.html` | Panneau, présentation |
| 638 | 495 | `textes/methodologie.html` | Méthodologie |
| 1133 | 69 | `textes/volets.html` | Évaluation, population, sources |
| 1202 | 8 | `textes/assistant.html` | Fenêtre de l'assistant |
| 1210 | 125 | `js/socle.js` | Téléchargements, classes, bornes, utilitaires |
| 1335 | 96 | `js/adresse.js` | Liens partagés |
| 1431 | 506 | `js/lieux_trajet_grille.js` | Fonctions désactivées |
| 1937 | 52 | `js/panneau.js` | Rubriques, carte intégrée |
| 1989 | 183 | `js/carte.js` | MapLibre, vignettes des DROM |
| 2172 | 592 | `js/mesures.js` | Lecture des mesures et de la prévision, stations |
| 2764 | 340 | `js/krigeage.js` | Krigeage, incertitude, dérives |
| 3104 | 120 | `js/fils.js` | Web Workers |
| 3224 | 241 | `js/modeles.js` | Modèle par polluant, heure et territoire |
| 3465 | 222 | `js/prevair.js` | Grilles Prev'air |
| 3687 | 38 | `js/chargement.js` | Barre de chargement |
| 3725 | 673 | `js/effet_routier.js` | Bâti, calage, vent, assimilation |
| 4398 | 492 | `js/rendu.js` | Dessin de la carte, vue journée |
| 4890 | 230 | `js/fiches.js` | Fiche au clic, courbe du jour |
| 5120 | 274 | `js/routes_trafic.js` | Trafic réel et moyen annuel |
| 5394 | 291 | `js/comparaison_legende.js` | Classe en un point, deux heures côte à côte, légende |
| 5685 | 147 | `js/recherche_volets.js` | Recherche, accessibilité, volets |
| 5832 | 91 | `js/sources.js` | Onglet Sources |
| 5923 | 1 065 | `js/evaluation.js` | Onglet Évaluation, export Excel |
| 6988 | 74 | `js/commandes.js` | Smartphone, boutons |
| 7062 | 462 | `js/animation.js` | Animation et vidéo |
| 7524 | 179 | `js/stations.js` | Stations affichées et leur fiche |
| 7703 | 288 | `js/rejeu.js` | Fonction désactivée |
| 7991 | 168 | `js/fiche_export.js` | Fiche redimensionnable, export Excel |
| 8159 | 347 | `js/population.js` | Population exposée |
| 8506 | 36 | `js/raccourcis.js` | Légende du trafic, boutons « Aller à » |
| 8542 | 521 | `js/faq.js` | Questions et réponses de l'assistant |
| 9063 | 361 | `js/assistant.js` | Assistant |
| 9424 | 8 | `fin.html` | Démarrage, fermeture de la page |

Les numéros de ligne sont ceux de la page juste avant le découpage. Depuis, se repérer aux commentaires `src/…`.

## Étape 2 : une seule source pour chaque donnée (faite)

Plusieurs données et réglages existaient en deux exemplaires. Chacun n'a plus qu'un fichier, que `assembler.py` insère dans la page :

| Nom dans la page | Fichier | Aussi lu par |
|---|---|---|
| `STATIONS_REF` | `stations_ref.json` | `historique.py`, `airparif_points.py` et d'autres scripts |
| `FICHES` | `fiches_stations.json` | `historique.py` et d'autres scripts |
| `REGLAGES` | `src/donnees/reglages.json` | `historique.py` |
| `POPU` | `src/donnees/population.json` | `historique.py` |
| `DROM_CLIM` | `src/donnees/climatologie_drom.json` | |

`reglages.json` contient les bornes des classes, les seuils des valeurs atypiques, les stations écartées du krigeage et les choix de krigeage par polluant. Dans la page, `GRILLE_2020`, `ATYP`, `ECART_KRIG`, `KRIG_ALT` et les autres gardent leur nom et leur forme, mais s'en déduisent.

`historique.py` et `airparif_points.py` ne lisent plus `index.html`. Les données de la page, la carte, le calage et les performances d'une journée sont identiques avant et après.

Reste en double : les seuils et les bornes recopiés dans `prevision.py`, surveillés par un test. Les y supprimer demande de revoir la copie de ce script par la tâche GitHub.

## Étape 3 : isoler le calcul (faite)

Sortir les calculs qui ne touchent ni à l'écran ni au réseau : indice et classes, dates, valeurs atypiques, krigeage, dérives. Ces fonctions reçoivent leurs données en paramètres au lieu de lire `GEO`, `PREV` ou `RELIEF`.

La page et les fils reçoivent les mêmes fichiers de calcul : `krigeage.js` et `derives.js` tiennent chacun dans une seule fonction, `calculKrigeage` et `calculDerives`, envoyée en entier aux fils. Il n'y a plus de liste de fonctions à tenir.

**C'est fini quand** les tests de calcul tournent sans ouvrir la page, et que la carte est identique avant et après, à la même heure et avec les mêmes données (tableau de comparaison de la recette).

C'est l'étape la plus utile pour un repreneur, et la plus délicate. Avancer fonction par fonction, avec un dépôt pour chaque groupe.

| Groupe | Morceau | État |
|---|---|---|
| Indice, classes, probabilités | `js/calcul/indice.js` | Fait |
| Dates et heures | `js/calcul/dates.js` | Fait |
| Valeurs atypiques et pics isolés | `js/calcul/atypiques.js` | Fait |
| Krigeage et variogramme, avec les fils | `js/calcul/krigeage.js` | Fait |
| Dérives et valeur de fond en un point | `js/calcul/derives.js` | Fait |

Les fonctions d'origine qui lisent l'état de la page (`classeG`, `probClasse`, `parisDate`, `geoVal`…) restent : elles passent cet état au calcul isolé. `geoModel` reste aussi dans la page : il choisit les stations et enchaîne les calculs. Un test refuse tout calcul isolé qui lirait la page.

## Étape 4 : clarifier les états partagés

Décrire en tête de fichier les champs de `GEO` et de `state`. Réserver leur modification à quelques fonctions nommées, puis remettre les dépendances dans un seul sens : données, calcul, rendu, interface.

**C'est fini quand** aucun fichier de données ou de calcul n'appelle le rendu ou l'interface.

## Étape 5 : passer aux modules, si besoin

Remplacer l'assemblage par des modules JavaScript et un outil courant comme esbuild, toujours pour produire une page unique. Elle n'apporte quelque chose que si plusieurs personnes développent le projet. Elle demande d'adapter `tests/conftest.py` et `recette.py`, qui accèdent aujourd'hui aux fonctions par la fonction englobante.

## À part : le Python de la tâche de copie

Le Python de `copie_lcsqa.yml` est dans huit scripts à la racine, `copie_*.py`, testés sans réseau par `tests/test_copie.py`. La tâche ne garde que les téléchargements, l'ordre des étapes et la publication. Elle alimente la carte toutes les 10 minutes : essayer tout changement dans une copie du dépôt.

Reste `meteo_historique.yml`, qui contient environ 480 lignes de Python dans le fichier YAML.

## Règles pour chaque étape

1. Un dépôt par changement, sans modification de méthode dans le même dépôt.
2. Tests et recette réussis avant de passer à la suite.
3. En cas de problème, redéposer la version précédente de `index.html`.
4. Garder `window.__iatmo = {` une seule fois dans la page, tant que les tests et la recette s'en servent.
5. Ne pas supprimer les fonctions désactivées sans décision de l'auteur.
