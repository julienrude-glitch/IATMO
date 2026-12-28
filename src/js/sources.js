/* src/js/sources.js */
/* ================= Onglet Sources =================
   Producteur, licence, branchement et fréquence d'actualisation de chaque source ; état de lecture depuis l'ouverture de la page
   (temps de chargement notés par chronoP, mêmes noms que dans l'onglet Évaluation). */
function srcEvt(nom){ for(var i=PERFT.evts.length-1;i>=0;i--) if(PERFT.evts[i].nom===nom) return PERFT.evts[i]; return null; }
function srcHeure(iso){ var d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(" "," à ") : null; }
function srcLu(nom,detail){ var e = srcEvt(nom); if(!e) return {t:"non lu dans cette session",c:"neutre"};
  return e.ok ? {t:"lu en "+pfr((e.t1-e.t0)/1000,1)+" s"+(detail ? " ; "+detail : ""),c:"bon"} : {t:"échec de la lecture",c:"mauvais"}; }
var SRC_LISTE = [
  {d:"Mesures horaires aux stations", l:[["fichiers temps réel (data.gouv.fr)", "https://www.data.gouv.fr/datasets/5b98b648634f415309d52a50"], ["Geod'air", "https://www.geodair.fr/"]], p:"AASQA, LCSQA (Geod'air) ; Licence Ouverte ; mesures non validées",
   b:"Fichiers « temps réel » de <code>files.data.gouv.fr</code> copiés par la tâche GitHub (<code>lcsqa/</code>), qui en tire une version allégée lue en premier (<code>lcsqa/compact/</code> : colonnes utiles, mesures valides, environ huit fois moins lourde) ; secours : lecture directe, fichiers exportés chargés à la main. Veille et avant-veille d'une station : archive quotidienne de la tâche (<code>archive/lcsqa/</code>, un fichier compressé par jour, gardé 180 jours)",
   a:"Source : chaque heure, délai variable selon l'AASQA (onglet Évaluation)<br>Copie : toutes les 10 minutes<br>Page : à l'ouverture, relue à chaque ouverture ; archive lue à la demande (boutons « 24 h » et « 48 h » de la fiche d'une station)",
   e:function(){ return srcLu("Mesures du LCSQA (copie GitHub)",GEO.copieMaj ? "copie du "+srcHeure(GEO.copieMaj) : null); }},
  {d:"Prévisions à 2 km (dérive du krigeage)", l:[["jeu de données (data.gouv.fr)", "https://www.data.gouv.fr/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france"], ["Prev'air", "https://www.prevair.org/"]], p:"Ineris, plateforme Prev'air ; Licence Ouverte 2.0, mention « Données issues de la plateforme nationale de prévision de la qualité de l'air www.prevair.org »",
   b:"Grilles réduites par la tâche GitHub (<code>prevair/grilles/</code> : quatre polluants au dixième de µg/m³, environ 0,4 Mo par jour de prévision), lues en premier ; grille valable chaque jour gardée 60 jours (<code>prevair/grilles/archive/</code>) pour le calcul quotidien de l'historique ; à défaut, fichiers NetCDF de data.gouv.fr (environ 13 Mo par jour), trouvés par l'API du jeu de données et lus par le navigateur",
   a:"Source : une fois par jour, vers 9 h<br>Copie : vérifiée toutes les 10 minutes, toutes les 20 minutes une fois les prévisions du jour complètes<br>Page : à l'ouverture (J0) ; J+1 quand la carte montre demain ; J+2 quand elle montre après-demain",
   e:function(){ var f = function(P){ var ks = Object.keys(P), n = ks.length; return n+" polluant"+(n>1?"s":"")+", "+prevEchTxt(P)+(n ? (P[ks[0]].copie ? ", copie GitHub" : ", data.gouv.fr") : ""); }, n0 = Object.keys(PREVJ[0]).length, n1 = Object.keys(PREVJ[1]).length, n2 = Object.keys(PREVJ[2]).length;
     return srcLu("Prévisions Prev'air",n0 ? "aujourd'hui : "+f(PREVJ[0])+" ; demain : "+(n1 ? f(PREVJ[1]) : "lu dès que la carte montre demain")+(n2 ? " ; après-demain : "+f(PREVJ[2]) : "")+" ; en usage : "+(PREV===PREVJ[2] ? "après-demain" : PREV===PREVJ[1] ? "demain" : "aujourd'hui") : null); }},
  {d:"Vent, pluie et température AROME (effet routier, dérive de l'ozone et des particules)", l:[["AROME 0,01°", "https://www.data.gouv.fr/datasets/paquets-arome-resolution-0-01deg"], ["Antilles", "https://www.data.gouv.fr/datasets/paquets-arome-outre-mer-antilles-resolution-0-025deg"], ["Guyane", "https://www.data.gouv.fr/datasets/paquets-arome-outre-mer-guyane-resolution-0-025deg-1"], ["Réunion-Mayotte", "https://www.data.gouv.fr/datasets/paquets-arome-outre-mer-reunion-mayotte-resolution-0-025deg"]], p:"Météo-France (AROME, AROME Outre-Mer) ; Licence Ouverte",
   b:"Paquets GRIB2 à 0,01° (métropole) et 0,025° (DROM) de data.gouv.fr, décodés par la tâche GitHub (<code>arome/</code> : grilles de 0,1° et 0,05°)",
   a:"Source : un calcul toutes les 3 h (métropole) ou 6 h (outre-mer), publié environ 2 h après<br>Copie : toutes les 10 minutes, pour aujourd'hui et demain<br>Page : à l'ouverture",
   e:function(){ return srcLu("Vent et pluie AROME (copie GitHub)",AROME.maj ? "extraction du "+srcHeure(AROME.maj)+" ; "+Object.keys(AROME.jours||{}).length+" jour(s) en métropole, "+(AROME.om ? Object.keys(AROME.om.jours).length : 0)+" outre-mer" : null); }},
  {d:"Météo d'Open-Meteo : secours de l'effet routier et prévision", l:[["Open-Meteo", "https://open-meteo.com/"]], p:"Open-Meteo (modèles de Météo-France : meteofrance_seamless, AROME HD, AROME France 0,025°, ARPEGE) ; gratuit pour un usage non commercial",
   b:"API <code>api.open-meteo.com</code>, sans clé : lue par le navigateur au centre de la carte et aux stations trafic, en secours d'AROME ; lue par la tâche GitHub aux points de la prévision (AROME HD et AROME France 0,025° toutes les 3 heures, ARPEGE pour après-demain : <code>prevision/arome025.json.gz</code>, <code>prevision/arpege.json</code>)",
   a:"Source : horaire<br>Copie (prévision) : toutes les 3 heures<br>Page : au zoom de la rue, à chaque déplacement d'au moins 0,1°",
   e:function(){ return METEO.err ? {t:"injoignable depuis ce poste",c:"mauvais"} : METEO.ok ? {t:"lu au centre de la carte"+(METEO.arome ? " (complété par AROME)" : ""),c:"bon"} : {t:"non lu (zoom de la rue non atteint)",c:"neutre"}; }},
  {d:"PM₁₀ et poussières désertiques de CAMS (PM₁₀ de demain et d'après-demain)", l:[["CAMS, prévisions européennes et mondiales", "https://atmosphere.copernicus.eu/"], ["Open-Meteo", "https://open-meteo.com/"]], p:"Copernicus Atmosphere Monitoring Service (contient des informations modifiées du service), par Open-Meteo ; CC BY 4.0",
   b:"Métropole : PM₁₀ et poussières au sol du modèle européen ; outre-mer : poussières au sol du modèle mondial. Copiés aux stations par la tâche GitHub <code>cams_archive.yml</code> (branche cams), puis lus par <code>prevision.py</code> (<code>prevision/cams_metropole.json.gz</code> et <code>prevision/cams_outremer.json</code> de la branche donnees)",
   a:"Source : un calcul par jour en Europe (0 h, temps universel), deux pour le monde (0 h et 12 h)<br>Copie : trois fois par jour<br>Page : à l'ouverture, avec la prévision Quel Air",
   e:function(){ var O = PREVH && PREVH.outremer, M = PREVH && ((PREVH.apres && PREVH.apres.cams) || (PREVH.lendemain && PREVH.lendemain.cams)), h = function(c){ return "calcul du "+srcHeure(c.slice(0,10)+"T"+c.slice(11,13)+":00Z"); };
     return {t:"métropole : "+(M && M.calcul ? h(M.calcul) : "non utilisé")+" ; outre-mer : "+(O && O.cams ? h(O.cams) : "pas de prévision disponible"),c:(M && M.calcul) || (O && O.cams) ? "bon" : "neutre"}; }},
  {d:"Trafic des axes nationaux", l:[["jeu de données (data.gouv.fr)", "https://www.data.gouv.fr/datasets/626113a9e7a3010e25422e7f"], ["Bison Futé", "https://www.bison-fute.gouv.fr/donnees-sur-la-circulation-du.html"]], p:"Bison Futé et DIR (transport.data.gouv.fr) ; Licence Ouverte",
   b:"Fichiers DATEX II et référentiel des points de mesure, copiés et convertis par la tâche GitHub (<code>trafic/points.json</code>)",
   a:"Source : toutes les 6 minutes<br>Copie : toutes les 10 minutes (archive horaire de 60 jours)<br>Page : à l'ouverture",
   e:function(){ var n = TRAF.pts.filter(function(p){ return !p.paris; }).length; return srcLu("Trafic Bison Futé (copie GitHub)",n ? n+" sections"+(TRAF.maj ? ", copie du "+srcHeure(TRAF.maj) : "") : null); }},
  {d:"Trafic moyen journalier annuel du réseau national", l:[["jeu de données (data.gouv.fr)", "https://www.data.gouv.fr/datasets/trafic-moyen-journalier-annuel-sur-le-reseau-routier-national/"]], p:"Ministère de la Transition écologique ; Licence Ouverte",
   b:"Shapefiles du TMJA 2024 du réseau concédé et du TMJA 2019 du réseau non concédé, échantillonnés tous les 500 m par la tâche GitHub <code>tmja_rrn.yml</code>, lancée à la main (<code>trafic/tmja.json</code> de la branche analyses)",
   a:"Source : annuelle (réseau concédé : 2024 ; non concédé : 2019, dernier millésime publié)<br>Copie : à la main, à chaque nouveau millésime<br>Page : à l'ouverture",
   e:function(){ return srcLu("TMJA du réseau national (copie GitHub)",TMJA.ok ? TMJA.n+" sections"+(TMJA.maj ? ", calcul du "+srcHeure(TMJA.maj) : "") : null); }},
  {d:"Trafic de Paris", l:[["débits horaires", "https://opendata.paris.fr/explore/dataset/comptages-routiers-permanents/"], ["référentiel géographique", "https://opendata.paris.fr/explore/dataset/referentiel-comptages-routiers/"]], p:"Ville de Paris, capteurs permanents (opendata.paris.fr) ; licence ODbL",
   b:"Export des débits horaires et du référentiel géographique par la tâche GitHub (<code>trafic/paris.json</code> : profil type par jour de la semaine et par heure, médiane des 4 derniers jours de ce type publiés, hors jours fériés et vacances scolaires de la zone C ; archive quotidienne <code>trafic/paris_jours/</code>, 56 jours)",
   a:"Source : une fois par jour, données de la veille<br>Copie : une fois par jour, après 6 h<br>Page : quand la vue est à moins de 45 km de Paris",
   e:function(){ return srcLu("Trafic Ville de Paris (copie GitHub)",PTRAF.ok ? PTRAF.pts.length+" arcs, "+(PTRAF.v2 ? "profil type, archive" : (PTRAF.jours||[]).length+" jour"+((PTRAF.jours||[]).length>1?"s":""))+" jusqu'au "+PTRAF.dernier.slice(8,10)+"/"+PTRAF.dernier.slice(5,7)+(PTRAF.dernier<parisDate(-2) ? " (publication de la Ville arrêtée)" : "") : null); }},
  {d:"Calage sur l'historique, suivi des performances", l:[["branche donnees (GitHub)", "https://github.com/julienrude-glitch/IATMO/tree/donnees"]], p:"Quel Air (script historique.py), à partir des archives du LCSQA et d'AROME",
   b:"Calcul par la tâche GitHub (<code>calage/calage.json</code>, <code>suivi/</code>, dont <code>suivi/calage_jours.json</code> pour la progression du calage et <code>suivi/prevision_jours.json</code> pour la justesse des prévisions émises), lu par la carte et par l'onglet Évaluation",
   a:"Calcul : une fois par jour, après 4 h, sur les 30 derniers jours<br>Page : à l'ouverture",
   e:function(){ return srcLu("Calage sur l'historique (copie GitHub)",CALH ? CALH.nj+" jour(s), calcul du "+srcHeure(CALH.maj) : "pas encore de calage publié"); }},
  {d:"Prévision Quel Air (heures prévues, demain, après-demain)", l:[["prevision.py (GitHub)", "https://github.com/julienrude-glitch/IATMO/blob/main/prevision.py"]], p:"Quel Air (script prevision.py et modèles prevision_modeles.npz), à partir des mesures du LCSQA, de la météo AROME et ARPEGE, de Prev'air et, pour les PM₁₀ de demain et d'après-demain, de CAMS",
   b:"Calcul par la tâche GitHub (<code>prevision/derniere.json</code> de la branche donnees) : valeurs prévues aux stations jusqu'à minuit, pour le lendemain et indice journalier d'après-demain, krigées par la page comme des mesures (§ 5.9 et 5.10)",
   a:"Calcul : à chaque passage de la tâche (toutes les 10 minutes)<br>Page : à l'ouverture",
   e:function(){ return PREVH ? {t:"lu"+(PREVH.emis ? " ; calcul du "+(srcHeure(PREVH.emis)||PREVH.emis) : "")+" ; "+Object.keys(PREVH.stations||{}).length+" stations"+(PREVH.lendemain ? ", lendemain compris" : ""),c:"bon"} : {t:"non lu ou pas encore calculé aujourd'hui",c:"neutre"}; }},
  {d:"Dossiers des stations trafic", l:[["LCSQA", "https://www.lcsqa.org/"]], p:"AASQA, transmis par le LCSQA (fiches descriptives des stations)",
   b:"Intégrés à la page et déposés à la racine du dépôt pour le calage sur l'historique ; leurs distances à la chaussée et largeurs de rue donnent la proximité moyenne des stations à l'axe (T̂<sub>st</sub> = "+String(T_STATIONS).replace(".",",")+", § 4.1)",
   a:"À la réception de nouveaux dossiers",
   e:function(){ var n = FICHES && typeof FICHES==="object" ? Object.keys(FICHES).length : 0; return {t:n+" stations documentées",c:n ? "bon" : "neutre"}; }},
  {d:"Cartes annuelles modélisées du NO₂ (portée de l'effet routier)", l:[["Atmo Auvergne-Rhône-Alpes", "https://www.atmo-auvergnerhonealpes.fr/"], ["AtmoSud", "https://www.atmosud.org/"]], p:"Atmo Auvergne-Rhône-Alpes (moyennes annuelles 2022 à 2025, maille de 10 m) et AtmoSud (2022 à 2025, maille de 25 m) ; licence ODbL",
   b:"Services WCS des GeoServer des deux AASQA, lus une fois par la tâche GitHub <code>profils_annuels.yml</code> (branche analyses, <code>cartes_annuelles/</code> : 1 196 profils en travers de 299 axes) ; seule la portée qui en est tirée entre dans la page (§ 2.5 et 4.1)",
   a:"Source : annuelle<br>Calcul : ponctuel (décembre 2026), à refaire avec les cartes de 2026<br>Page : intégré",
   e:function(){ return {t:"intégré (portée de "+ROUTE_L+" m)",c:"bon"}; }},
  {d:"Cartes horaires horAIR d'Airparif (archive d'évaluation)", l:[["Airparif", "https://www.airparif.fr/"], ["API cartographique", "https://www.airparif.fr/doc_api_carto/"]], p:"Airparif ; « Données AIRPARIF – Licence ODbL »",
   b:"API cartographique d'Airparif (clé personnelle, gardée dans les secrets du dépôt), lue par deux tâches GitHub : grille horaire de 1 km sur l'Île-de-France (NO₂ moyen et maximum, O₃, PM₁₀, PM₂,₅) et valeurs horaires en 1 696 points, aux stations et en travers de 150 axes (branche <code>airparif</code>, § 2.5) ; non lue par la page",
   a:"Source : chaque heure<br>Copie : chaque heure, archive commencée le 23 décembre 2026<br>Page : non lu",
   e:function(){ return {t:"non lu par la page (archive d'évaluation)",c:"neutre"}; }},
  {d:"Microcapteurs Sensor.Community (archive d'évaluation)", l:[["Sensor.Community", "https://sensor.community/fr/"], ["Données ouvertes", "https://data.sensor.community/static/v2/"]], p:"Sensor.Community ; licence ODbL",
   b:"Moyenne horaire des capteurs citoyens extérieurs de France et des DROM (PM₁₀, PM₂,₅, et humidité et température quand un capteur est posé à côté), lue chaque heure par une tâche GitHub (branche <code>capteurs</code>, 60 jours) ; mesures optiques brutes, non corrigées, gardées pour tester leur apport au krigeage des particules ; non lue par la page",
   a:"Source : toutes les 5 minutes (moyenne de la dernière heure)<br>Copie : chaque heure<br>Page : non lu",
   e:function(){ return {t:"non lu par la page (archive d'évaluation)",c:"neutre"}; }},
  {d:"Table des stations", l:[["Geod'air", "https://www.geodair.fr/"]], p:"LCSQA (Geod'air)", b:"Coordonnées et métadonnées intégrées à la page, complétées par les fichiers du LCSQA",
   a:"À chaque nouvelle version de la page",
   e:function(){ var n = STATIONS_REF && typeof STATIONS_REF==="object" ? Object.keys(STATIONS_REF).length : 0; return {t:n.toLocaleString("fr-FR")+" stations",c:n ? "bon" : "neutre"}; }},
  {d:"Photographies aériennes, communes, routes, bâti", l:[["Géoplateforme de l'IGN", "https://geoservices.ign.fr/"], ["ADMIN EXPRESS", "https://data.geopf.fr/tms/1.0.0/ADMIN_EXPRESS/metadata.json"], ["Plan IGN", "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/metadata.json"]], p:"IGN, Géoplateforme (ORTHOPHOTOS, ADMIN EXPRESS, Plan IGN) ; Licence Ouverte",
   b:"Tuiles WMTS et vectorielles de <code>data.geopf.fr</code>, lues par le navigateur",
   a:"Source : mises à jour périodiques de l'IGN<br>Page : à l'affichage",
   e:function(){ return BATI.ok ? {t:"bâti lu ("+(BATI.n||0).toLocaleString("fr-FR")+" bâtiments dans la vue)",c:"bon"} : {t:"fonds lus à l'affichage",c:"neutre"}; }},
  {d:"Population des communes (population exposée)", l:[["populations légales (INSEE)", "https://www.insee.fr/fr/statistiques/8680726"], ["@etalab/decoupage-administratif", "https://github.com/datagouv/decoupage-administratif"], ["france-geojson (contours ADMIN EXPRESS)", "https://github.com/gregoiredavid/france-geojson"]], p:"INSEE, populations légales en vigueur au 1er janvier 2026 (Mayotte : recensement de 2017) ; IGN, ADMIN EXPRESS ; Licence Ouverte",
   b:"Fichier <code>population.json</code> intégré à la page : 6 917 mailles de 0,1° (population et centre de gravité), préparé une fois par <code>outils/population_prep.py</code>",
   a:"Source : populations légales publiées chaque fin d'année<br>Page : intégré, sans lecture réseau",
   e:function(){ return {t:"intégré ("+popTxt(POPU.total)+" habitants)",c:"bon"}; }},
  {d:"Relief (dérive de l'ozone et des particules)", l:[["Copernicus DEM sur AWS Open Data", "https://registry.opendata.aws/copernicus-dem/"]], p:"Copernicus DEM GLO-90 (ESA, programme Copernicus de l'Union européenne) ; accès libre et gratuit ; « produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA »",
   b:"Grilles d'altitude moyenne de 0,01° et 0,05° (<code>relief_001.bin.gz</code>, <code>relief_005.bin.gz</code>, 1,6 Mo), branche <code>analyses</code>, préparées par la tâche <code>relief.yml</code> (§ 2.3)",
   a:"Source : modèle fixe<br>Page : lu à l'ouverture",
   e:function(){ return RELIEF.ok ? {t:"lu (grilles de 0,01° et 0,05°)",c:"bon"} : RELIEF.err ? {t:"non lu ("+esc(String(RELIEF.err))+") : ozone et particules sans relief",c:"mauvais"} : {t:"lecture en cours",c:"neutre"}; }},
  {d:"Recherche d'adresse", l:[["Géoplateforme de l'IGN", "https://geoservices.ign.fr/"]], p:"IGN, Géoplateforme (service de géocodage) ; Licence Ouverte",
   b:"Service <code>data.geopf.fr/geocodage</code> : recherche d'une commune ou d'une adresse",
   a:"Page : à chaque recherche",
   e:function(){ return {t:"à la demande",c:"neutre"}; }}
];
var LICENCES = [[/Licence Ouverte/g,"https://www.etalab.gouv.fr/licence-ouverte-open-licence/"],[/(licence )?ODbL/g,"https://opendatacommons.org/licenses/odbl/"]];
function srcLien(t,u){ return '<a href="'+u+'" target="_blank" rel="noopener">'+t+'</a>'; }
function srcAfficher(){
  var el = document.getElementById("srcTab"); if(!el) return;
  el.innerHTML = '<table><thead><tr><th>Donnée</th><th>Producteur et licence</th><th>Branchement</th><th>Actualisation</th><th>État dans cette session</th></tr></thead><tbody>'+
    SRC_LISTE.map(function(x){ var e = {t:"—",c:"neutre"}; try{ e = x.e(); }catch(err){}
      var p = x.p; LICENCES.forEach(function(L){ p = p.replace(L[0],function(m){ return srcLien(m,L[1]); }); });
      var liens = (x.l||[]).map(function(q){ return srcLien(q[0],q[1]); }).join(" · ");
      return '<tr><td><b>'+x.d+'</b>'+(liens ? '<div class="liens">'+liens+'</div>' : '')+'</td><td>'+p+'</td><td>'+x.b+'</td><td>'+x.a+'</td><td><span class="'+e.c+'">'+e.t+'</span></td></tr>'; }).join("")+'</tbody></table>';
}
