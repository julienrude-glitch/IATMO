# Mesures horaires des stations européennes (AEE)

Source : service de téléchargement de l'Agence européenne pour l'environnement (fichiers Parquet, eeadmz1-downloads-api-appservice.azurewebsites.net),
données validées E1a (prioritaires) et données provisoires E2a ; métadonnées des points de prélèvement : discomap.eea.europa.eu.
Branche alimentée par la tâche .github/workflows/aee_mesures.yml et le script aee_mesures.py de la branche principale.

- horaire/PAYS/ANNEE_POLLUANT.parquet : colonnes sp (point de prélèvement), t (début de l'heure, tel que publié par l'AEE : heure
  fixe du pays, sans heure d'été ; t − decalage_h = TU, decalage_h dans points.csv ; vérifié pour la France le 17/12/2026 :
  UTC+1, séries identiques à Geod'air décalées d'une heure),
  v (µg/m³, arrondi au dixième), val (validité AEE, toujours ≥ 1 : les lignes non valides sont écartées), ver (vérification :
  1 validée, 2 préliminaire, 3 non vérifiée), src (2 = E1a, 1 = E2a). Une heure présente dans E1a n'est jamais reprise de E2a,
  même si E1a la déclare non valide.
- Stations de fond : tout point qui n'est pas explicitement de type traffic ou industrial dans les métadonnées (type vide ou point
  inconnu : gardé ; le type est dans points.csv).
- horaire/PAYS/points.csv : points gardés, avec station (code européen), type, zone, coordonnées, altitude, fuseau et decalage_h.
- stations.csv.gz : tous les points de prélèvement des métadonnées de l'AEE (station, pays, polluant, coordonnées, altitude,
  type : background, traffic, industrial ; zone ; fuseau). Rapprochement : identifiant exact, sinon code de station contenu
  dans le nom du fichier (SPO-FR01001_7 → FR01001).
- Coordonnées : celles des métadonnées si présentes, sinon celles de la couche « AQ Stations » du service cartographique de l'AEE
  (air.discomap.eea.europa.eu), par code de station. Le fuseau des métadonnées valait UTC+01 pour toutes les stations le 17/12/2026.
- Données provisoires E2a : le service n'en rendait aucune le 17/12/2026 (France et Allemagne) ; les données validées E1a vont
  jusqu'à fin septembre 2025.
- journal.json : déroulement des 30 derniers passages ; fait.json : pays terminés et paramètres.
- Mode « stations » de la tâche : relit les métadonnées et les coordonnées de l'AEE et refait stations.csv.gz et les points.csv de
  tous les pays publiés, sans retélécharger les mesures (à lancer quand les services de l'AEE répondent).
- essai/ : sorties du mode essai (France, 15 fichiers par jeu de données, fichiers bruts décrits en clair).
