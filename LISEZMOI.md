# Météo horaire ERA5 aux stations de fond (projet ozone-température)

Source : Open-Meteo, API d'archive (licence CC BY 4.0), réanalyse ERA5 du CEPMMT / Copernicus (0,25°, modèle « era5 » seul, sans
mélange avec IFS) ou ERA5-Land (0,1°, dossier era5_land/). Température ramenée par Open-Meteo à l'altitude du point (modèle numérique
de terrain de 90 m) ; vent en m/s ; heures en temps universel (l'heure des mesures de l'AEE est TU + 1 h).
Tâche : .github/workflows/era5_stations.yml ; script : era5_stations.py (branche principale).

- era5/PAYS/ANNEE/STATION.parquet : une saison (avril à septembre par défaut), colonne t (heure TU) puis une colonne par variable :
  temperature_2m (°C), relative_humidity_2m (%), precipitation (mm), wind_speed_10m et wind_speed_100m (m/s), wind_direction_10m et
  wind_direction_100m (°), shortwave_radiation (W/m², moyenne de l'heure écoulée), cloud_cover (%), boundary_layer_height (m).
  Métadonnées du fichier : station, coordonnées, maille et altitude retenues par Open-Meteo, unités.
- points/PAYS.csv : stations retenues (France : stations de fond urbaines, périurbaines et rurales de métropole du LCSQA,
  plus les stations de fond de l'AEE fermées depuis, quand leurs coordonnées sont connues), coordonnées et leur source,
  altitude de l'AEE, maille ERA5 et altitude retenues par Open-Meteo.
- journal.json : appels décomptés par jour (budget gratuit d'Open-Meteo : 10 000 par jour ; une saison de 183 jours compte 14 appels)
  et bilan de chaque passage.
