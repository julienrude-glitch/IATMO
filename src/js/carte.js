/* src/js/carte.js */
/* ================= Carte principale ================= */
var SOURCES = {
  sat:{type:"raster",tileSize:256,maxzoom:19,
    tiles:["https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}"]},
  admin:{type:"vector",minzoom:2,maxzoom:16,promoteId:{commune:"code_insee"},
    tiles:["https://data.geopf.fr/tms/1.0.0/ADMIN_EXPRESS/{z}/{x}/{y}.pbf"]}
};
var VIDE = (function(){ var c = document.createElement("canvas"); c.width = c.height = 1; return c.toDataURL("image/png"); })();
var map = new maplibregl.Map({
  container:"map", bounds:[[-5.4,41.2],[9.8,51.3]], fitBoundsOptions:{padding:PAD},
  pixelRatio:MOBILE ? Math.min(2,window.devicePixelRatio||1) : (window.devicePixelRatio||1),   // téléphone : moins de mémoire graphique
  minZoom:2, maxZoom:17.5, attributionControl:false,
  cooperativeGestures:INTEGRE && !FIXE,                                          // intégrée dans une page : Ctrl + molette, ou deux doigts, pour la carte
  locale:{"CooperativeGesturesHandler.WindowsHelpText":"Ctrl + molette pour zoomer sur la carte","CooperativeGesturesHandler.MacHelpText":"⌘ + molette pour zoomer sur la carte",
    "CooperativeGesturesHandler.MobileHelpText":"Deux doigts pour déplacer la carte"},
  style:{version:8,
    glyphs:"https://data.geopf.fr/annexes/ressources/vectorTiles/fonts/{fontstack}/{range}.pbf",
    sources:{sat:SOURCES.sat, admin:SOURCES.admin,
      plan:{type:"vector",minzoom:3,maxzoom:18,tiles:["https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf"]} },
    layers:[{id:"fond",type:"background",paint:{"background-color":"#0d1b24"}},
      {id:"sat",type:"raster",source:"sat",paint:{"raster-saturation":-0.25,"raster-brightness-max":0.92}}]}
});
var maps = [map], insets = {};
window.__iatmo = {kw:function(){ return {ok:KW.ok, nb:KW.nb, file:KW.file.length, occupes:KW.fils.filter(function(f){ return !f.libre; }).length, cache:KM.cache.size}; },gp:function(){ return GP_MS; },setF:function(f){ GP_FT = f; },gpBanc:function(n){ var g = GEO.grid, c = document.createElement("canvas"), pc = GEO.cadre ? GEO.cadre.pieces : []; if(!g) return null; for(var i=0;i<n;i++) geoPeindre(c,g,pc,geoF(g)); return {F:geoF(g),W:c.width,H:c.height,nx:g.nx,ny:g.ny,s:g.s,zoom:map.getZoom()}; },relire:function(){ GEO_RELU = 0; geoRelire(); },p5:function(){ return {actif:p5Actif(),par:p5Par(),txt:p5Txt(),dynHeure:dynHeure,routier:routier,incTxt:incTxt,effetTxt:effetTxt,dynRe:function(){ DYN = dyn(); return DYN; }}; },perft:function(){return PERFT;},map:map,state:state,calh:function(){return CALH;},calf:function(){return CALF;},perf:function(){return PERF;},bati:function(){return BATI;},arome:function(){return AROME;},aromeAt:function(a,b,c,d,e){return aromeAt(a,b,c,d,e);},traf:function(){return TRAF;},trafPres:function(a,b){return trafPres(a,b);},bati:function(){return BATI;},meteo:function(){return METEO;},dyn:function(){return DYN;},prevc:function(){return PREVC;},prev:function(){return PREV;},paris:function(){return PARIS;},cal:function(){return CAL;},km:function(a,b,c,d){return krigeModel(a,b,c,d);},kp:function(m,x,y){return krigePredict(m,x,y);},cal:function(){return CAL;},routier:function(fv,th){return routier(fv,th,null);},cvtest:function(p){var hk=geoHour();var gm=geoModel(p,hk,'metro');return gm&&{cv:gm.cv,vg:gm.mod.vg,ness:gm.mod.nessais,m1cv:gm.m1&&gm.m1.cv,m1vg:gm.m1&&gm.m1.vg};},probc:function(p,q,v,sg){return probClasse(p,q,v,sg);},sigma:function(p,lon,lat){var gm=geoModel(p,geoHour(),'metro');return gm&&gm.m1?krigeSigma(gm.m1,kmX('metro',lon),kmY('metro',lat)):null;},geo:function(){return GEO;},geoPoint:function(a,b,c){return geoPoint(a,b,c);},laea:function(a,b){return laea(a,b);},insets:insets,classeAEE:classeAEE,pointFin:function(a,b){return pointFin(a,b);}};
var NAV = new maplibregl.NavigationControl({showCompass:false}); if(!FIXE) map.addControl(NAV,"top-right");
if(FIXE) ["dragPan","scrollZoom","boxZoom","dragRotate","keyboard","doubleClickZoom","touchZoomRotate","touchPitch"].forEach(function(h){ if(map[h]) map[h].disable(); });   // le clic ouvre toujours la fiche
// Ni échelle ni bouton « i » : les sources et leurs licences sont dans l'onglet Sources.
map.on("error",function(e){ if(window.console) console.warn("carte :",e && e.error && e.error.message); });

function colorExpr(getter){
  var e = ["case"];
  Object.keys(CLASSES).forEach(function(k){ e.push(["==",getter,+k],CLASSES[k].col); });
  e.push("rgba(0,0,0,0)");
  return e;
}

map.on("load",function(){
  map.addLayer({id:"commune-fill",type:"fill",source:"admin","source-layer":"commune",                    // invisible : sert au nom de la commune dans la fiche
    paint:{"fill-color":"#000","fill-opacity":0.01,"fill-antialias":false}});
  map.addSource("geo",{type:"image",url:VIDE,coordinates:[[0,0.001],[0.001,0.001],[0.001,0],[0,0]]});
  map.addLayer({id:"geo",type:"raster",source:"geo",layout:{visibility:"none"},
    paint:{"raster-opacity":state.opacity,"raster-fade-duration":0,"raster-resampling":"linear"}});
  map.addSource("geoA",{type:"canvas",canvas:geoCanvasA,animate:false,coordinates:[[0,0.001],[0.001,0.001],[0.001,0],[0,0]]});   // animation fluide des heures
  map.addLayer({id:"geoA",type:"raster",source:"geoA",layout:{visibility:"none"},
    paint:{"raster-opacity":state.opacity,"raster-fade-duration":0,"raster-resampling":"linear"}});
  map.addLayer({id:"routes",type:"line",source:"plan","source-layer":"routier_route",minzoom:IA_ZOOM-0.4,
    filter:["any",["in","AUTOROU",["get","symbo"]],["in","BRET",["get","symbo"]],["in","PRINCIPALE",["get","symbo"]],["in","REGIONALE",["get","symbo"]]],
    paint:{"line-color":"#ffffff","line-opacity":0.38,"line-width":["interpolate",["linear"],["zoom"],12,0.6,16,2]}});
  map.addSource("comptages",{type:"geojson",data:{type:"FeatureCollection",features:[]}});
  map.addLayer({id:"comptages",type:"circle",source:"comptages",minzoom:IA_ZOOM-0.4,
    paint:{"circle-radius":["interpolate",["linear"],["zoom"],12,2.5,16,5],"circle-color":["case",["==",["get","paris"],true],"#ffd166","#ffffff"],"circle-opacity":0.85,"circle-stroke-color":"#0d1b24","circle-stroke-width":1}});
  map.addLayer({id:"commune-line",type:"line",source:"admin","source-layer":"commune",minzoom:8.5,
    paint:{"line-color":"#ffffff","line-opacity":["interpolate",["linear"],["zoom"],8.5,0.12,12,0.55],
      "line-width":["interpolate",["linear"],["zoom"],8.5,0.3,13,1.2]}});
  map.addLayer({id:"dep-line",type:"line",source:"admin","source-layer":"departement",
    paint:{"line-color":"#ffffff","line-opacity":0.45,"line-width":["interpolate",["linear"],["zoom"],5,0.4,10,1.4]}});
  map.addLayer({id:"reg-nom",type:"symbol",source:"admin","source-layer":"chef_lieu_de_departement",maxzoom:6.5,   // vue nationale : une ville par territoire d'AASQA (remarque du LCSQA, 2 décembre)
    filter:["any",["in",["get","nom_du_chef_lieu"],["literal",VILLES_AASQA]],["==",["slice",["get","nom_du_chef_lieu"],0,5],"Paris"]],
    layout:{"text-field":["get","nom_du_chef_lieu"],"text-font":["Source Sans Pro Regular"],"text-size":13},
    paint:{"text-color":"#fff","text-halo-color":"rgba(13,27,36,.9)","text-halo-width":1.4}});
  map.addLayer({id:"dep-nom",type:"symbol",source:"admin","source-layer":"chef_lieu_de_departement",minzoom:6.5,maxzoom:9.5,
    layout:{"text-field":["get","nom_du_chef_lieu"],"text-font":["Source Sans Pro Regular"],"text-size":12.5},
    paint:{"text-color":"#fff","text-halo-color":"rgba(13,27,36,.9)","text-halo-width":1.4}});
  map.addLayer({id:"com-nom",type:"symbol",source:"admin","source-layer":"chef_lieu_de_commune",minzoom:9.5,
    layout:{"text-field":["get","nom_du_chef_lieu"],"text-font":["Source Sans Pro Regular"],"text-size":12},
    paint:{"text-color":"#fff","text-halo-color":"rgba(13,27,36,.9)","text-halo-width":1.4}});

  map.on("idle",function(){ if(ANIM.t || ANIM.lecture) return; updateGeo(false); });   // pendant l'animation, chaque image rend la carte « idle »
  map.on("zoom",updateScale);
  map.on("click",onClick);
  map.on("mousemove","commune-fill",function(){ map.getCanvas().style.cursor = TRAJ.trace ? "crosshair" : "pointer"; });
  map.on("mouseleave","commune-fill",function(){ map.getCanvas().style.cursor = TRAJ.trace ? "crosshair" : ""; });
  map.on("dblclick",function(e){ if(TRAJ.trace){ e.preventDefault(); trajetFin(); } });
  trajetDessiner();
  chMaj("carte",1,"fini"); chPrev();
  updateScale(); appliquerAdresse(); selectDay(0);
  if(STA.lien) staActiver(true);
  var suite = false, apres = function(){ if(suite) return; suite = true; buildInsets(); initGeo(); trafLire(); tmjaLire(); aromeLire(); calhLire(); reliefLire(); };   // vignettes des DROM et Geod'air : après le premier affichage
  map.once("idle",apres); setTimeout(apres,4000);
});

/* ================= Vignettes des DROM ================= */
function buildInsets(){
  if(MOBILE || INTEGRE) return;
  var box = document.getElementById("insets");
  DROM.forEach(function(d){
    var card = document.createElement("div"); card.className="panel inset"; card.tabIndex=0; card.setAttribute("role","button");
    card.setAttribute("aria-label","Aller à "+d[1]);
    card.innerHTML = '<div class="mm"><div class="nodata">Pas de donnée</div></div><div class="nm">'+d[1]+'</div>';
    box.appendChild(card);
    function go(){ map.fitBounds([[d[2][0],d[2][1]],[d[2][2],d[2][3]]],{padding:PAD}); }
    card.addEventListener("click",go);
    card.addEventListener("keydown",function(e){ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); go(); } });
    var m;
    try{
      m = new maplibregl.Map({container:card.querySelector(".mm"),interactive:false,attributionControl:false,
        bounds:[[d[2][0],d[2][1]],[d[2][2],d[2][3]]],fitBoundsOptions:{padding:6},
        style:{version:8,sources:{sat:SOURCES.sat,admin:SOURCES.admin},
          layers:[{id:"fond",type:"background",paint:{"background-color":"#0d1b24"}},
            {id:"sat",type:"raster",source:"sat",paint:{"raster-saturation":-0.25}},
            {id:"commune-line",type:"line",source:"admin","source-layer":"commune",paint:{"line-color":"#fff","line-opacity":0.3,"line-width":0.4}}]}});
    }catch(e){ return; }
    m.__card = card;
    m.on("error",function(){});
    m.on("load",function(){ maps.push(m); insets[d[0]] = m; });
  });
}

/* Mémoire du navigateur (IndexedDB) : prévisions Prev'air du jour, relues sans réseau */
function memo(mode,cle,val){
  return new Promise(function(res0){
    var fait = false, res = function(v){ if(!fait){ fait = true; res0(v); } };
    setTimeout(function(){ res(null); },3000);                                 // garde-fou : certains navigateurs mobiles n'appellent jamais onsuccess
    try{
      var rq = indexedDB.open("iatmo",1);
      rq.onupgradeneeded = function(){ rq.result.createObjectStore("kv"); };
      rq.onerror = function(){ res(null); };
      rq.onsuccess = function(){
        try{
          var tx = rq.result.transaction("kv",mode==="get"?"readonly":"readwrite"), os = tx.objectStore("kv");
          if(mode==="get"){ var g = os.get(cle); g.onsuccess = function(){ res(g.result||null); }; g.onerror = function(){ res(null); }; }
          else{ os.put(val,cle); tx.oncomplete = function(){ res(true); }; tx.onerror = function(){ res(null); }; }
        }catch(e){ res(null); }
      };
    }catch(e){ res(null); }
  });
}
function statutVue(){                     // pastille du haut : mesures du jour, ou prévision Quel Air du lendemain ou d'après-demain
  if(INTEGRE) integreMaj();
  if(GEO.rejeu && GEO.stations){                                                 // journée passée rejouée
    var dr = frDate(GEO.rejeu.jour); setStatus("ok","Rejeu du "+dr+" : mesures archivées","");
    document.getElementById("mstatus").textContent = "Rejeu du "+dr.slice(0,5);
    return;
  }
  if(GEO.prevApres && state.day===2 && PREVH && PREVH.apres){
    var da = frDate(PREVH.apres.jour); setStatus("ok","Prévision Quel Air pour le "+da+" : indice journalier (expérimental)","");
    document.getElementById("mstatus").textContent = "Prévision du "+da.slice(0,5)+" (journée)";
    return;
  }
  if(GEO.prevDemain && state.day===1 && PREVH && PREVH.lendemain){
    var dj = frDate(PREVH.lendemain.jour); setStatus("ok","Prévision Quel Air pour le "+dj+" (expérimentale)","");
    document.getElementById("mstatus").textContent = "Prévision Quel Air du "+dj.slice(0,5);              // mobile : une ligne
    return;
  }
  var d = frDate(parisDate(0)), dh = GEO.hoursUse && GEO.hoursUse.length ? GEO.hoursUse.filter(function(h){ return !estPrev(h); }).pop() : null;
  if(nuitActive() && GEO.stations){                                              // premières mesures du jour attendues
    var hv = GEO.nuit.fin, pn = GEO.hoursUse && estPrev(GEO.hoursUse[0]);
    setStatus("ok",pn ? "Prévision du "+d+", en attendant les premières mesures du jour" : "Mesures horaires du "+frDate(hv.slice(0,10).replace(/\//g,"-"))+" jusqu'à "+(+hv.slice(11,13))+" h, en attendant celles du jour","");
    document.getElementById("mstatus").textContent = pn ? "Prévision du "+d.slice(0,5) : "Mesures d'hier, "+(+hv.slice(11,13))+" h";
    return;
  }
  if(GEO.sim) setStatus("sim","Stations fictives","Mesures horaires non lues : la carte montre des valeurs de démonstration.");
  else setStatus(GEO.stations ? "ok" : "loading",GEO.stations ? "Mesures horaires du "+d+(dh ? " jusqu'à "+(+dh.slice(11,13))+" h" : "") : "Lecture des mesures horaires…","");
  if(GEO.stations && !GEO.sim) document.getElementById("mstatus").textContent = "Mesures du "+d.slice(0,5)+(dh ? ", "+(+dh.slice(11,13))+" h" : "");
}
function selectDay(i){                    // aujourd'hui, demain (prévision expérimentale du lendemain) ou après-demain (indice journalier prévu)
  press("segDay",String(i));
  state.day = i; state.mode = "iatmo";
  buildLegend(); refresh(); statutVue();
}



var popup = null;
function refresh(){
  if(popup){ popup.remove(); popup = null; }
  if(state.day===2 && !apresDispo()){ state.day = 0; press("segDay","0"); }       // après-demain : seulement dans l'onglet Indice Quel Air, prévision disponible
  prevChoisir();                                                            // Prev'air du jour affiché (demain : grilles J+1)
  if(GEO.stations && !GEO.sim && (GEO.prevJour||0)!==(state.day||0)) geoPrepare();     // « Aujourd'hui / Demain »
  updateGeo(true); updateScale(); buildLegend(); majAdresse(); statutVue();
}
var CITIES = [[2.35,48.86,1.9,55],[4.84,45.76,1.6,40],[5.38,43.3,1.6,40],[3.06,50.63,1.4,40],[7.75,48.58,1.3,30],
  [1.44,43.6,1.1,30],[-0.58,44.84,1.0,30],[-1.55,47.22,0.9,28],[5.72,45.19,1.4,25],[1.1,49.44,1.1,28],[7.27,43.7,1.2,25],[-1.68,48.11,0.7,25]];
function firstCoord(g){
  if(!g) return null;
  var c = g.type==="Polygon" ? g.coordinates[0] : g.type==="MultiPolygon" ? g.coordinates[0][0] : null;
  if(!c || !c.length) return null;
  var x=0,y=0; for(var i=0;i<c.length;i++){ x+=c[i][0]; y+=c[i][1]; }
  return [x/c.length,y/c.length];
}



