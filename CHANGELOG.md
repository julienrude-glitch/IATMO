# Nouveautés de Quel Air

Les changements importants, du plus récent au plus ancien. Le projet n'a pas de numéros de version : chaque dépôt sur `main` est mis en ligne après les tests, et la date sert de repère.

Le détail de chaque dépôt est dans l'historique git. La méthode en vigueur est décrite dans l'onglet Méthodologie de la page. Les mots utilisés ici :

- **Ajouté** : une nouveauté visible sur la page ou dans les calculs ;
- **Modifié** : un changement de méthode, de réglage ou d'affichage ;
- **Corrigé** : une erreur réparée ;
- **Retiré** : une fonction supprimée ou désactivée ;
- **Interne** : du code, des tests ou des tâches, sans effet sur ce que voit le visiteur.

## 30 décembre 2026

- **Corrigé** : l'onglet Évaluation était vide (« 0 stations ») quand la carte montrait Demain ou Après-demain. Il porte maintenant toujours sur les mesures du jour.
- **Corrigé** : en vue journée, les stations de fond disparaissaient sur Demain et juste après minuit. Elles restent affichées, et leur fiche donne le maximum prévu.
- **Corrigé** : à La Réunion et à Mayotte, la fiche de Demain et d'Après-demain parlait de « mesures » d'un jour à venir. Elle indique maintenant qu'il n'y a pas de prévision.
- **Corrigé** : la fiche d'une station en vue journée ne dépend plus de l'heure laissée sur le curseur.
- **Corrigé** : l'onglet Évaluation explique pourquoi il est vide avant les premières mesures du jour, et se recalcule si le relief, la météo ou le calage arrivent après son ouverture.
- **Modifié** : les vignettes outre-mer sont un peu plus larges, pour que « Guadeloupe · prév. PM₁₀ » tienne sur une ligne.
- **Interne** : l'archive des microcapteurs réessaie pendant quelques minutes quand Sensor.Community renvoie une réponse vide, au lieu de s'arrêter aussitôt.

## 28 décembre 2026

- **Ajouté** : PM₁₀ de Demain et d'Après-demain en Guadeloupe, Martinique et Guyane.
- **Modifié** : en métropole, la prévision des PM₁₀ de Demain et d'Après-demain tient compte des prévisions européennes de CAMS. Sans elles, les modèles précédents prennent le relais.
- **Modifié** : les nouvelles mesures sont publiées avant le téléchargement de la météo AROME, qui pouvait les retarder de plusieurs minutes.
- **Interne** : valeurs atypiques, krigeage et dérives isolés dans `src/js/calcul/` et testés sans ouvrir la page.
- **Interne** : le Python de la tâche de copie est sorti du fichier YAML, dans huit scripts `copie_*.py` testés sans réseau.
- **Interne** : programme d'apprentissage des modèles de prévision de métropole (`apprentissage.py`, `compacter_geodair.py`).
- **Interne** : la mise en ligne fait une pause, puis un second essai si GitHub ne retrouve pas l'archive envoyée.

## 27 décembre 2026

- **Interne** : réglages, population et climatologie séparés du code, dans `src/donnees/`. La page et `historique.py` lisent les mêmes réglages.

## 26 décembre 2026

- **Corrigé** : entre minuit et les premières mesures du jour, la page affichait des stations fictives et perdait Demain et Après-demain. Elle part maintenant des mesures de la veille au soir.
- **Interne** : premiers tests automatiques. Une version qui les fait échouer n'est plus mise en ligne.
- **Interne** : `index.html` peut être lu et modifié en morceaux (`src/`, `assembler.py`).
- **Interne** : README, plan de découpage et licences des composants tiers.

## 25 décembre 2026

- **Interne** : contrôle de la page dans un vrai navigateur après chaque dépôt (`recette.py`), et surveillance horaire des sources (`surveillance.py`).

## 24 décembre 2026

- **Modifié** : krigeage sur la racine carrée des concentrations pour le NO₂, les PM₁₀ et les PM₂,₅.
- **Modifié** : l'altitude compte dans la distance entre deux points, pour l'ozone et les PM₁₀.
- **Modifié** : les stations proches du trafic participent au krigeage des particules, une fois retirée la part de la route.
- **Modifié** : les pics isolés d'une heure sont écartés, et l'incertitude affichée est recalée sur les erreurs observées.
- **Corrigé** : le facteur du vent calé sur l'historique n'était pas appliqué à l'effet des routes pour les particules.
- **Retiré** : Mes lieux, Mon trajet, Télécharger la grille et Rejouer une journée. Ces fonctions du 22 décembre sont désactivées, et leur code est gardé.

## 23 décembre 2026

- **Modifié** : l'effet d'une route porte moins loin, d'après des cartes annuelles du NO₂ de deux associations de surveillance de la qualité de l'air.

## 22 décembre 2026

- **Ajouté** : comparaison de deux heures côte à côte, légende cliquable, fiches déplaçables.
- **Ajouté** : Mes lieux, Mon trajet, Télécharger la grille et Rejouer une journée.
- **Ajouté** : erreur par type de station (urbaine, périurbaine, rurale) dans l'onglet Évaluation.
- **Modifié** : le relief et le vent entrent dans le calcul de l'ozone et des particules en métropole.

## 21 décembre 2026

- **Ajouté** : adresse [quelair.fr](https://quelair.fr).
- **Ajouté** : trafic moyen annuel des routes nationales, là où il n'y a pas de comptage en direct.
- **Modifié** : aux heures mesurées, les stations proches du trafic corrigent l'effet des routes pour le NO₂.
- **Modifié** : l'influence d'une station est limitée à une portée de 120 km.

## 14 au 18 décembre 2026

- **Ajouté** : vue journée, qui montre la pire heure en chaque point (18 décembre).
- **Ajouté** : lecture au clavier et par lecteur d'écran (16 décembre).
- **Ajouté** : carte intégrable dans un autre site, avec `?integre=1` (14 décembre).
- **Modifié** : la densité de population entre dans le calcul du fond, surtout utile à la campagne (17 décembre).
- **Modifié** : page plus légère et plus fluide, avec des données réduites à l'essentiel et un calcul en arrière-plan (14 décembre).
- **Retiré** : vue 3D et relief 3D, déjà masqués depuis le 7 décembre (14 décembre).

## 4 au 13 décembre 2026

- **Ajouté** : dessin plus lisse de la carte (13 décembre) et largeur du panneau réglable (12 décembre).
- **Ajouté** : Après-demain, avec un indice pour la journée (8 décembre).
- **Ajouté** : population exposée, vidéo de l'animation, et suivi de la justesse des prévisions émises (7 décembre).
- **Ajouté** : stations de fond et filets de vent sur la carte, courbe de la journée dans les fiches, Ma position (5 décembre).
- **Ajouté** : frise des heures sous la carte (4 décembre).
- **Modifié** : les mesures trop différentes de celles des stations voisines sont écartées (8 décembre).
- **Modifié** : IATMO devient **Quel Air**. La carte des mesures horaires reste la seule vue, et l'onglet de l'indice ATMO disparaît (5 décembre).

## 24 novembre au 2 décembre 2026

- **Ajouté** : page de présentation, et bornes européennes de 2025 en option (2 décembre).
- **Ajouté** : assistant qui répond aux questions sur la méthode, sans IA générative (27 novembre).
- **Ajouté** : prévision jusqu'à minuit, puis pour Demain, en métropole (26 novembre).
- **Modifié** : classement avec les bornes de 2020 par défaut, et concentrations arrondies à l'entier (2 décembre).
- **Modifié** : le NO₂ près des routes tient compte de sa réaction avec l'ozone (24 novembre).

## 15 au 23 novembre 2026

- **Ajouté** : première version, sous le nom d'IATMO (15 novembre).
- **Ajouté** : krigeage des mesures horaires des stations et animation des heures (17 novembre).
- **Ajouté** : vent et pluie d'AROME, trafic de Bison Futé et de la Ville de Paris, calage quotidien et onglet d'évaluation (18 novembre).
- **Interne** : première tâche de copie des données sur GitHub (17 novembre).
