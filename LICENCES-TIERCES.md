# Licences des éléments tiers

Le code et les textes propres à Quel Air n'ont pas de licence pour l'instant (voir [README.md](README.md#licences)). La bibliothèque MapLibre et les données ci-dessous gardent la licence de leur producteur, y compris quand elles sont intégrées à `index.html`.

## Données de la branche main

| Élément | Origine | Licence |
|---|---|---|
| `stations_ref.json`, `geodair_presence.json`, `STATIONS_REF` dans la page | Geod'air, LCSQA ; pour le second, aussi les mesures de l'AEE | Citer Geod'air (LCSQA) ; licence du fichier d'origine à vérifier avant réutilisation |
| `fiches_stations.json`, `FICHES` dans la page | Descriptions de stations établies par les AASQA, transmises par le LCSQA | Non précisée : demander l'accord des producteurs avant réutilisation |
| `restauration/lcsqa/` | Mesures des AASQA, LCSQA, Geod'air | Licence Ouverte |
| `restauration/arome/` | Météo-France, par Open-Meteo | CC BY 4.0 (Open-Meteo) ; Licence Ouverte (Météo-France) |
| Grille de population (`POPU` dans la page) | INSEE, populations légales ; IGN, ADMIN EXPRESS | Licence Ouverte |
| `prevision_modeles.npz` | Modèles de Quel Air, appris sur les mesures de Geod'air et la météo d'Open-Meteo | Citer ces deux sources |

## Données des autres branches

| Branche | Source à citer | Licence |
|---|---|---|
| `donnees`, sauf trafic de Paris | AASQA, LCSQA, Geod'air ; Ineris (« Données issues de la plateforme nationale de prévision de la qualité de l'air www.prevair.org ») ; Météo-France ; Bison Futé ; IGN | Licence Ouverte |
| `donnees`, fichiers `trafic/paris*` | Ville de Paris | **ODbL** |
| `donnees`, prévisions lues sur Open-Meteo | Open-Meteo | CC BY 4.0 |
| `analyses/relief` | « produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA » | Accès libre, mention obligatoire |
| `analyses/trafic` | Ministère de la Transition écologique | Licence Ouverte |
| `analyses/stations_fond` | IGN, BD TOPO et orthophotographies | Licence Ouverte |
| `analyses/cartes_annuelles` | Atmo Auvergne-Rhône-Alpes, AtmoSud | **ODbL** |
| `airparif` | « Données AIRPARIF – Licence ODbL » | **ODbL** |
| `capteurs` | « Données Sensor.Community » | **ODbL** |
| `cams` | « Contient des informations modifiées du service Copernicus Atmosphere Monitoring » ; Open-Meteo | CC BY 4.0 |
| `historique`, `era5` | Open-Meteo ; Météo-France ; Copernicus (ERA5) | CC BY 4.0 |
| `aee` | Agence européenne pour l'environnement | Citer l'AEE |

L'**ODbL** demande de citer la source et de garder la même licence pour toute base de données dérivée qu'on publie. Cette obligation vaut quel que soit le statut du code. Textes : [Licence Ouverte](https://www.etalab.gouv.fr/licence-ouverte-open-licence/), [ODbL](https://opendatacommons.org/licenses/odbl/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr).

## MapLibre GL JS 4.7.1

Fichiers `maplibre-gl-4.7.1.js` et `maplibre-gl-4.7.1.css`, repris de la version publiée (seule la ligne de renvoi vers la carte des sources est retirée du premier). Texte de la licence :

```
Copyright (c) 2023, MapLibre contributors

All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright notice,
      this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright notice,
      this list of conditions and the following disclaimer in the documentation
      and/or other materials provided with the distribution.
    * Neither the name of MapLibre GL JS nor the names of its contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


-------------------------------------------------------------------------------

Contains code from mapbox-gl-js v1.13 and earlier

Version v1.13 of mapbox-gl-js and earlier are licensed under a BSD-3-Clause license

Copyright (c) 2020, Mapbox
Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice,
  this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.
* Neither the name of Mapbox GL JS nor the names of its contributors
  may be used to endorse or promote products derived from this software
  without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE,
EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


-------------------------------------------------------------------------------

Contains code from glfx.js

Copyright (C) 2011 by Evan Wallace

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

--------------------------------------------------------------------------------

Contains a portion of d3-color https://github.com/d3/d3-color

Copyright 2010-2016 Mike Bostock
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the author nor the names of contributors may be used to
  endorse or promote products derived from this software without specific prior
  written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
