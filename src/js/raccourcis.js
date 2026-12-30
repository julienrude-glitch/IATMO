/* src/js/raccourcis.js */
/* Légende des points de comptage du trafic : affichée quand des points sont à l'écran (zoom quartier, case « Axes routiers » cochée) */
function legPtsMaj(){
  var el = document.getElementById("legPts"), em = document.getElementById("mpts"); if(!el || !map.getLayer("comptages")) return;
  var vu = map.getZoom()>=IA_ZOOM-0.4 && map.getLayoutProperty("comptages","visibility")!=="none" && TRAF.pts.length>0, nb = 0, np = 0;
  if(vu){ var b = map.getBounds(); TRAF.pts.forEach(function(q){ if(b.contains([q.lon,q.lat])){ if(q.paris) np++; else nb++; } }); }
  var h = (nb||np) ? "<li class='leg-t'>Points de comptage du trafic (pas de mesure de l'air)</li>" : "";
  var st = staVisible();
  if(st) h = "<li class='leg-t'>Stations de fond</li><li><span class='pt' style='background:#c9d6dc;border:1.5px solid #fff'></span>"+(jourActif() && !jourHeures().mes ? "Gris : pas encore de mesure ce jour-là ; clic sur une pastille : maximum horaire prévu" : jourActif() ? "Couleur : pire classe mesurée de la journée ; étiquette (zoom 8 et plus) : maximum horaire mesuré et son heure" : "Couleur : classe mesurée ; étiquette (zoom 8 et plus) : mesure, puis valeur krigée")+"</li>"+
    (state.pol==="idx" && !jourActif() ? "<li class='leg-n'>En mode Indice, chaque station est comparée sur les seuls polluants qu'elle mesure : choisissez un polluant pour comparer directement à la carte.</li>" : "")+h;
  if(nb) h += "<li><span class='pt' style='background:#ffffff'></span>Bison Futé, réseau national</li>";
  if(np) h += "<li><span class='pt' style='background:#ffd166'></span>Capteurs de la Ville de Paris</li>";
  el.innerHTML = h; el.className = "legend"+(h ? " on" : "");
  if(em){ var mt = (nb||np) ? "Trafic :"+(np ? "<span><i style='background:#ffd166'></i>Ville de Paris</span>" : "")+(nb ? "<span><i style='background:#fff'></i>Bison Futé</span>" : "") : "";
    if(st) mt = "<span><i style='background:#c9d6dc;box-shadow:0 0 0 1.5px #fff'></i>Stations : mesure, puis krigé</span>"+(mt ? " · "+mt : "");
    em.innerHTML = mt; em.className = "panel"+(mt ? " on" : ""); }
}
map.on("moveend",legPtsMaj);
map.on("moveend",majAdresse);
map.on("moveend",function(){ updateGeo(false); });          // sans attendre la fin du chargement des tuiles
function addGo(id,list){
  list.forEach(function(g){
    var b = document.createElement("button"); b.type="button"; b.textContent=g[0];
    b.addEventListener("click",function(){
      if(g[1].length===4) map.fitBounds([[g[1][0],g[1][1]],[g[1][2],g[1][3]]],{padding:PAD});
      else map.flyTo({center:[g[1][0],g[1][1]],zoom:g[1][2],speed:1.4});
    });
    document.getElementById(id).appendChild(b);
  });
}
// Une grande agglomération par région métropolitaine
addGo("go",[["Métropole",[-5.4,41.2,9.8,51.3]],["Paris",[2.3488,48.8534,11.3]],["Lyon",[4.835,45.758,11.5]],
  ["Marseille",[5.38,43.3,11.5]],["Toulouse",[1.444,43.604,11.5]],["Lille",[3.057,50.629,11.5]],
  ["Strasbourg",[7.752,48.573,11.5]],["Bordeaux",[-0.579,44.838,11.5]],["Orléans",[1.909,47.902,11.5]],
  ["Nantes",[-1.553,47.218,11.5]],["Rennes",[-1.678,48.117,11.5]],["Rouen",[1.099,49.443,11.5]],
  ["Dijon",[5.041,47.322,11.5]],["Ajaccio",[8.737,41.919,11.5]]]);
addGo("goDrom",DROM.map(function(d){ return [d[1],d[2]]; }));
