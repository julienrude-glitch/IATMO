/* src/js/lieux_trajet_grille.js */
/* ---------- Mes lieux (depuis le 22/12/2026) ----------
   Jusqu'à 10 lieux gardés dans ce navigateur (stockage local « qa_lieux », sans cookie, rien n'est envoyé) : ajoutés depuis la fiche d'un
   point ou d'une station (« ☆ Mes lieux »), renommés, retirés. Pour chacun : classe du fond krigé à l'heure affichée (indice ou polluant
   choisi ; sans l'effet routier, qui dépend du zoom) et bande de la journée affichée, heure par heure (heures prévues hachurées), calculée
   en arrière-plan comme la courbe de la fiche. Un clic sur le nom centre la carte sur le lieu et ouvre sa fiche. */
var LIEUX = {l:[], t:0, cle:"", bande:{}, tok:0}, LIEUX_MAX = 10;
(function(){ try{ var a = JSON.parse(localStorage.getItem("qa_lieux")||"[]"); LIEUX.l = (Array.isArray(a) ? a : []).filter(function(l){ return l && isFinite(l.lon) && isFinite(l.lat) && l.nom; }).slice(0,LIEUX_MAX); }catch(e){} })();
function lieuxEcrire(){ try{ localStorage.setItem("qa_lieux",JSON.stringify(LIEUX.l.map(function(l){ return {nom:l.nom, lon:+l.lon.toFixed(5), lat:+l.lat.toFixed(5)}; }))); }catch(e){} }
function lieuIndex(lon,lat){ for(var i=0;i<LIEUX.l.length;i++) if(Math.abs(LIEUX.l[i].lon-lon)<2e-4 && Math.abs(LIEUX.l[i].lat-lat)<2e-4) return i; return -1; }
function lieuBouton(b,ll,nom){
  var maj = function(){ var i = lieuIndex(ll.lng,ll.lat); b.textContent = i>=0 ? "★ Dans mes lieux" : "☆ Mes lieux";
    b.title = i>=0 ? "Retirer ce lieu de « Mes lieux »" : LIEUX.l.length>=LIEUX_MAX ? "« Mes lieux » est plein ("+LIEUX_MAX+" lieux) : retirez-en un d'abord" : "Enregistrer ce lieu dans « Mes lieux » (dans ce navigateur)";
    b.setAttribute("aria-pressed",i>=0 ? "true" : "false"); };
  maj();
  b.addEventListener("click",function(){
    var i = lieuIndex(ll.lng,ll.lat);
    if(i>=0) LIEUX.l.splice(i,1);
    else if(LIEUX.l.length<LIEUX_MAX) LIEUX.l.push({nom:String(nom||"Lieu").trim().slice(0,40)||"Lieu", lon:ll.lng, lat:ll.lat});
    else { b.textContent = "Mes lieux : 10 au plus"; setTimeout(maj,1800); return; }
    lieuxEcrire(); maj(); LIEUX.cle = ""; lieuxMaj(true);
    annoncer(i>=0 ? "Lieu retiré de Mes lieux." : "Lieu ajouté à Mes lieux.",true);
  });
}
function lieuEval(l,hk){                                       // classe et valeur du fond krigé au lieu, à l'heure hk (indice ou polluant choisi)
  var dom = domaine(l.lon,l.lat); if(!dom || !hk) return null;
  var x = kmX(dom,l.lon), y = kmY(dom,l.lat), subs = [0,0,0,0,0], val = [null,null,null,null,null], q = 0, domp = -1, p;
  for(p=0;p<5;p++){ if(state.pol!=="idx" && p!==+state.pol) continue; var gm = geoModel(p,hk,dom); if(!gm) continue; val[p] = geoVal(gm,p,x,y,l.lon,l.lat); subs[p] = classeG(p,val[p]); }
  var pire = state.pol==="idx" ? indicePire(subs) : {q:subs[+state.pol], domp:+state.pol}; q = pire.q; domp = pire.domp;
  return {q:q, domp:domp, v:domp>=0 ? val[domp] : null, dom:dom};
}
function lieuxMaj(vite){ if(!LIEUX_TRAJET) return; clearTimeout(LIEUX.t); LIEUX.t = setTimeout(lieuxRendre,vite ? 0 : 250); }
function lieuxRendre(){
  var box = document.getElementById("lieuxBox"), ul = document.getElementById("lieuxListe"), info = document.getElementById("lieuxInfo"); if(!ul) return;
  if(INTEGRE || !LIEUX_TRAJET){ box.hidden = true; return; }
  if(!LIEUX.l.length){ ul.innerHTML = ""; info.innerHTML = "Aucun lieu enregistré. Ouvrez la fiche d'un point (clic sur la carte, recherche ou « Ma position ») et cliquez sur <b>☆ Mes lieux</b>. Les lieux restent dans ce navigateur."; return; }
  info.textContent = "Classe du fond krigé, sans l'effet routier ; bande : la journée affichée, heure par heure (hachures : heures prévues). Clic sur un nom : la carte s'y place et ouvre la fiche.";
  var hk = geoHour(), HS = GEO.hoursUse || [], vj = jourActif(), cle = [GEO.version,state.pol,state.g25?25:20,HS.join(),LIEUX.l.map(function(l){ return l.lon+","+l.lat; }).join(";")].join("|");
  ul.innerHTML = LIEUX.l.map(function(l,i){
    var r = GEO.stations && !vj ? lieuEval(l,hk) : null, B = LIEUX.cle===cle ? LIEUX.bande[i] : null, q = r ? r.q : 0, t;
    if(vj && B){ q = 0; B.forEach(function(x){ if(x && x.q>q) q = x.q; }); }                                // vue journée : pire classe de la journée
    t = q ? CLASSES[q].lib+(r && r.v!=null && state.pol!=="idx" ? ", "+fr0(r.v)+" µg/m³" : "")+(vj ? " (pire heure de la journée)" : " à "+(hk ? +hk.slice(11,13)+" h" : "")) : "pas de valeur";
    var bande = B ? '<span class="lieuBande" role="img" aria-label="'+esc(classesBandeTxt(B))+'">'+B.map(function(x,k){ var hh = HS[k];
      return '<i class="'+(x && x.prev ? "prev" : "")+(hh===hk && !vj ? " cur" : "")+'" style="background:'+(x && x.q ? CLASSES[x.q].col : "rgba(255,255,255,.08)")+'" title="'+(+hh.slice(11,13))+" h : "+(x && x.q ? CLASSES[x.q].lib : "—")+(x && x.prev ? " (prévision)" : "")+'"></i>'; }).join("")+"</span>" : '<span class="lieuBande"></span>';
    return '<li data-i="'+i+'"><button type="button" class="lieuNom" title="Aller à ce lieu et ouvrir sa fiche">'+esc(l.nom)+'</button>'+
      '<span class="lieuCl" style="background:'+(q ? CLASSES[q].col : "#667")+';color:'+(q>=1 && q<=4 ? "#111" : "#fff")+'" title="'+esc(t)+'">'+(q ? COURTS[q] : "—")+'</span>'+
      '<button type="button" class="lieuMini lieuRen" title="Renommer" aria-label="Renommer '+esc(l.nom)+'">✎</button><button type="button" class="lieuMini lieuSup" title="Retirer de mes lieux" aria-label="Retirer '+esc(l.nom)+'">✕</button>'+bande+'</li>';
  }).join("");
  if(LIEUX.cle!==cle && GEO.stations && HS.length) lieuxBandes(cle);
}
function classesBandeTxt(B){                                   // résumé en texte de la bande, pour les lecteurs d'écran
  var HS = GEO.hoursUse || [], out = [], d = 0;
  for(var k=1;k<=B.length;k++){ var a = B[d], b = B[k]; if(k<B.length && b && a && b.q===a.q && b.prev===a.prev) continue;
    if(a && a.q) out.push(CLASSES[a.q].lib+" de "+(+HS[d].slice(11,13))+" h à "+(+HS[k-1].slice(11,13))+" h"+(a.prev ? " (prévision)" : "")); d = k; }
  return out.join(", ") || "pas de valeur";
}
// Bande de la journée : modèles préparés en arrière-plan (fils de calcul), puis valeurs au lieu par tranches de 12 ms
function lieuxBandes(cle){
  var tok = ++LIEUX.tok, HS = (GEO.hoursUse||[]).slice(), pols = state.pol==="idx" ? [0,1,2,3,4] : [+state.pol], l = [], doms = {};
  LIEUX.l.forEach(function(x){ var d = domaine(x.lon,x.lat); if(d) doms[d] = 1; });
  HS.forEach(function(hk){ Object.keys(doms).forEach(function(d){ pols.forEach(function(p){ l.push([p,d==="metro" ? hk : (domHour(d,hk)||hk),d]); }); }); });
  kwAvant(l,3,"lieux",function(){
    if(tok!==LIEUX.tok) return;
    var B = LIEUX.l.map(function(){ return []; }), i = 0, N = HS.length*LIEUX.l.length, ver = GEO.version;
    (function pas(){
      if(tok!==LIEUX.tok || GEO.version!==ver) return;
      var t0 = performance.now();
      while(i<N && performance.now()-t0<12){ var li = Math.floor(i/HS.length), k = i%HS.length, hk = HS[k], r = lieuEval(LIEUX.l[li],hk); B[li][k] = r ? {q:r.q, prev:estPrevD(r.dom,hk)} : null; i++; }
      if(i<N){ setTimeout(pas,0); return; }
      LIEUX.bande = B; LIEUX.cle = cle; lieuxRendre();
    })();
  });
}
(function(){
  var ul = document.getElementById("lieuxListe"); if(!ul) return;
  ul.addEventListener("click",function(e){
    var li = e.target.closest("li[data-i]"); if(!li) return; var i = +li.getAttribute("data-i"), l = LIEUX.l[i]; if(!l) return;
    if(e.target.closest(".lieuSup")){ LIEUX.l.splice(i,1); lieuxEcrire(); LIEUX.cle = ""; lieuxRendre(); annoncer("Lieu retiré : "+l.nom+".",true); return; }
    if(e.target.closest(".lieuRen")){
      var b = li.querySelector(".lieuNom"), inp = document.createElement("input"); inp.className = "lieuEd"; inp.value = l.nom; inp.maxLength = 40; inp.setAttribute("aria-label","Nouveau nom du lieu");
      b.replaceWith(inp); inp.focus(); inp.select();
      var fin = function(ok){ if(ok){ var v = inp.value.trim(); if(v) l.nom = v.slice(0,40); lieuxEcrire(); } lieuxRendre(); };
      inp.addEventListener("keydown",function(ev){ if(ev.key==="Enter"){ ev.preventDefault(); fin(true); } else if(ev.key==="Escape"){ ev.preventDefault(); fin(false); } });
      inp.addEventListener("blur",function(){ fin(true); });
      return;
    }
    if(e.target.closest(".lieuNom")){
      if(MOBILE && typeof tiroir==="function") tiroir(false);
      if(popup){ popup.remove(); popup = null; }
      map.flyTo({center:[l.lon,l.lat], zoom:Math.max(map.getZoom(),11), duration:900});
      ADR_FICHE = {ll:{lng:l.lon,lat:l.lat}}; adresseSuite();
    }
  });
  setTimeout(lieuxRendre,0);                                                   // après le chargement du script (GEO, classes)
})();
/* ================= Mon trajet (depuis le 22 décembre 2026) =================
   Trajet tracé sur la carte (clics successifs ; double-clic, « Terminer » ou Échap pour finir), découpé en tronçons d'environ 50 m
   (240 au plus). Pour chaque heure de la journée affichée, concentrations au milieu de chaque tronçon comme dans la fiche (geoPoint :
   fond krigé, plus l'effet routier là où la vue affichée est au zoom de quartier et couvre le tronçon, avec le trafic et la météo de
   l'heure). Départ (ou arrivée) à la minute choisie, par défaut l'heure du curseur, à vitesse constante : chaque tronçon prend l'heure
   où on le parcourt. Moyenne sur le trajet (pondérée par la durée), pic, temps passé dans chaque classe ; heures de départ (ou
   d'arrivée) de la journée comparées par l'exposition moyenne (position dans la grille de l'indice, ou concentration du polluant
   affiché). Depuis le soir du 22/12 : plusieurs trajets nommés (5 au plus), trajet retour, heure à la minute, départ ou arrivée.
   Trajets gardés par le navigateur (« qa_trajets » ; l'ancien « qa_trajet » est repris). */
var TRAJ = {pts:[], trace:false, vit:5, V:null, ech:null, HS:null, cle:"", tok:0, t:0, calc:false, L:[], a:-1, sens:"dep", t0:null, nom:""};
var TRAJ_N = 5;
var TRAJ_VIT = [[5,"À pied (5 km/h)","à pied"],[15,"À vélo (15 km/h)","à vélo"],[25,"En voiture ou en bus (25 km/h)","en voiture ou en bus"]], TRAJ_MAX = 240, TRAJ_PTS = 100;
function trajPropre(o,k){                                                          // trajet enregistré, vérifié
  if(!o || !o.pts) return null;
  var pts = o.pts.filter(function(p){ return p && isFinite(p[0]) && isFinite(p[1]); }).slice(0,TRAJ_PTS); if(pts.length<2) return null;
  return {nom:String(o.nom||("Trajet "+(k+1))).slice(0,40), pts:pts, vit:TRAJ_VIT.some(function(v){ return v[0]===o.vit; }) ? o.vit : 5,
          sens:o.sens==="arr" ? "arr" : "dep", t0:(o.t0!=null && o.t0>=0 && o.t0<1440) ? Math.round(o.t0) : null};
}
function trajCharger(k){                                                          // trajet k devient le trajet affiché
  var r = TRAJ.L[k]; TRAJ.a = r ? k : -1;
  TRAJ.pts = r ? r.pts : []; TRAJ.vit = r ? r.vit : TRAJ.vit; TRAJ.sens = r ? r.sens : "dep"; TRAJ.t0 = r ? r.t0 : null; TRAJ.nom = r ? r.nom : "";
  TRAJ.V = null; TRAJ.cle = ""; TRAJ.ech = null; TRAJ.tok++;
}
(function(){ try{
  var L = JSON.parse(localStorage.getItem("qa_trajets")||"null"), a = 0;
  if(L && L.l){ a = +L.a||0; L = L.l; }
  else { var o = JSON.parse(localStorage.getItem("qa_trajet")||"null"); L = o && o.pts && o.pts.length>1 ? [o] : []; var ancien = o!=null; }   // ancien format (un trajet)
  TRAJ.L = (L||[]).map(trajPropre).filter(Boolean).slice(0,TRAJ_N);
  trajCharger(TRAJ.L.length ? Math.min(a,TRAJ.L.length-1) : -1); if(ancien) trajetEcrire(); }catch(e){} })();
function trajetEcrire(){
  var r = TRAJ.L[TRAJ.a]; if(r){ r.vit = TRAJ.vit; r.sens = TRAJ.sens; r.t0 = TRAJ.t0; r.nom = TRAJ.nom || r.nom; }
  try{ localStorage.setItem("qa_trajets",JSON.stringify({a:TRAJ.a,l:TRAJ.L})); localStorage.removeItem("qa_trajet"); }catch(e){}
}
function trajHM(m){ m = Math.round(m); m = ((m%1440)+1440)%1440; return Math.floor(m/60)+" h "+String(m%60).padStart(2,"0"); }
function trajRef(){                                                               // minute de départ (ou d'arrivée) : choisie, sinon l'heure du curseur
  var HS = GEO.hoursUse || [], i = Math.min(HS.length-1,Math.max(0,state.geoI||0));
  return TRAJ.t0!=null ? TRAJ.t0 : HS.length ? (+HS[i].slice(11,13))*60 : 0;
}
function trajKm(a,b){ var c = Math.cos((a[1]+b[1])*Math.PI/360), dx = (b[0]-a[0])*111.32*c, dy = (b[1]-a[1])*110.57; return Math.sqrt(dx*dx+dy*dy); }
function trajLong(P){ var L = 0; for(var i=1;i<P.length;i++) L += trajKm(P[i-1],P[i]); return L; }
function trajKmTxt(L){ return L<1 ? Math.round(L*1000/10)*10+" m" : pfr(L,L<10 ? 1 : 0)+" km"; }
function trajMinTxt(m){ m = Math.round(m); return m<60 ? Math.max(1,m)+" min" : Math.floor(m/60)+" h"+(m%60 ? " "+String(m%60).padStart(2,"0") : ""); }
function trajetEchantillons(){                                                   // milieux de N tronçons égaux, avec leur abscisse (km)
  var P = TRAJ.pts, cum = [0], L = 0, i; for(i=1;i<P.length;i++){ L += trajKm(P[i-1],P[i]); cum.push(L); }
  if(P.length<2 || !(L>0)) return null;
  var N = Math.max(4,Math.min(TRAJ_MAX,Math.ceil(L/0.05))), pas = L/N, s = [];
  var pt = function(d){ var k = 1; while(k<P.length-1 && cum[k]<d) k++; var a = P[k-1], b = P[k], f = Math.min(1,Math.max(0,(d-cum[k-1])/Math.max(1e-9,cum[k]-cum[k-1]))); return [a[0]+f*(b[0]-a[0]), a[1]+f*(b[1]-a[1])]; };
  for(var n=0;n<N;n++){ var m = pt((n+0.5)*pas); s.push({lon:m[0], lat:m[1], d:(n+0.5)*pas, d0:n*pas, d1:(n+1)*pas}); }
  return {L:L, pas:pas, s:s, cum:cum, pt:pt};
}
function trajetCouches(){
  try{ if(!map || !map.getStyle()) return false;
    if(!map.getSource("trajet")){
      map.addSource("trajet",{type:"geojson",data:{type:"FeatureCollection",features:[]}});
      map.addLayer({id:"trajet-bord",type:"line",source:"trajet",filter:["==",["geometry-type"],"LineString"],layout:{"line-cap":"round","line-join":"round"},paint:{"line-color":"#0d1b24","line-width":8,"line-opacity":0.85}});
      map.addLayer({id:"trajet-ligne",type:"line",source:"trajet",filter:["==",["geometry-type"],"LineString"],layout:{"line-cap":"round","line-join":"round"},paint:{"line-color":["get","c"],"line-width":4.5}});
      map.addLayer({id:"trajet-pts",type:"circle",source:"trajet",filter:["==",["geometry-type"],"Point"],paint:{"circle-radius":["get","r"],"circle-color":["get","c"],"circle-stroke-color":"#0d1b24","circle-stroke-width":2}});
    }
    return true; }catch(e){ return false; }
}
function trajetDessiner(Q){                                                      // Q : classe de chaque tronçon au départ choisi (sinon trait blanc)
  if(!LIEUX_TRAJET || !trajetCouches()) return;
  var P = TRAJ.pts, F = [], E = TRAJ.ech;
  if(P.length>1 && Q && E && E.s.length===Q.length){
    var k0 = 0;
    for(var k=1;k<=Q.length;k++){ if(k<Q.length && Q[k]===Q[k0]) continue;
      var a = E.s[k0].d0, b = E.s[k-1].d1, co = [E.pt(a)]; for(var v=1;v<P.length-1;v++) if(E.cum[v]>a && E.cum[v]<b) co.push(P[v]); co.push(E.pt(b));
      F.push({type:"Feature",properties:{c:Q[k0] ? CLASSES[Q[k0]].col : "#9aa"},geometry:{type:"LineString",coordinates:co}}); k0 = k; }
  } else if(P.length>1) F.push({type:"Feature",properties:{c:"#ffffff"},geometry:{type:"LineString",coordinates:P}});
  P.forEach(function(p,i){ var bout = i===0 || i===P.length-1; if(!TRAJ.trace && !bout) return;
    F.push({type:"Feature",properties:{c:"#ffffff",r:bout ? 6 : 4},geometry:{type:"Point",coordinates:p}}); });
  map.getSource("trajet").setData({type:"FeatureCollection",features:F});
  ["trajet-bord","trajet-ligne","trajet-pts"].forEach(function(id){ if(map.getLayer(id)) map.moveLayer(id); });   // au-dessus de la carte de l'indice et des autres couches
}
function trajetBarre(){
  var b = document.getElementById("trajBarre"); if(!b) return; b.hidden = !TRAJ.trace; if(!TRAJ.trace) return;
  var n = TRAJ.pts.length; document.getElementById("trajN").textContent = n ? n+" point"+(n>1 ? "s" : "")+(n>1 ? " · "+trajKmTxt(trajLong(TRAJ.pts)) : "") : "Cliquez sur la carte : départ";
  document.getElementById("trajAnnul").disabled = !n;
}
function trajetDebut(){
  if(!LIEUX_TRAJET) return;
  if(TRAJ.trace){ trajetFin(); return; }
  if(popup){ popup.remove(); popup = null; }
  if(TRAJ.L.length>=TRAJ_N){ annoncer("Cinq trajets au plus : effacez-en un avant d'en tracer un autre.",true); document.getElementById("trajInfo").textContent = "Cinq trajets au plus : effacez-en un avant d'en tracer un autre."; return; }
  TRAJ.prec = TRAJ.a; TRAJ.trace = true; TRAJ.pts = []; TRAJ.V = null; TRAJ.cle = ""; TRAJ.tok++;
  if(map.doubleClickZoom) map.doubleClickZoom.disable(); map.getCanvas().style.cursor = "crosshair";
  if(MOBILE && typeof tiroir==="function") tiroir(false);
  trajetDessiner(); trajetBarre(); trajetRendre();
  annoncer("Tracé du trajet : cliquez sur la carte pour placer les points ; double-clic, « Terminer » ou Échap pour finir.",true);
}
function trajetPoint(e){
  var P = TRAJ.pts, l = P[P.length-1];
  if(l){ var q = map.project(l); if(Math.abs(q.x-e.point.x)<5 && Math.abs(q.y-e.point.y)<5) return; }   // double-clic : pas de point en double
  if(P.length>=TRAJ_PTS){ annoncer("Trajet limité à "+TRAJ_PTS+" points.",true); return; }
  if(P.length && !domaine(e.lngLat.lng,e.lngLat.lat)) return;
  P.push([Math.round(e.lngLat.lng*1e5)/1e5, Math.round(e.lngLat.lat*1e5)/1e5]);
  trajetDessiner(); trajetBarre();
}
function trajetFin(){
  if(!TRAJ.trace) return;
  TRAJ.trace = false; if(map.doubleClickZoom && !FIXE) map.doubleClickZoom.enable(); map.getCanvas().style.cursor = "";
  if(TRAJ.pts.length>=2){                                                        // nouveau trajet, nommé « Trajet n »
    var n = 1, noms = TRAJ.L.map(function(r){ return r.nom; }); while(noms.indexOf("Trajet "+n)>=0) n++;
    TRAJ.L.push({nom:"Trajet "+n, pts:TRAJ.pts, vit:TRAJ.vit, sens:"dep", t0:null}); trajCharger(TRAJ.L.length-1);
  } else trajCharger(TRAJ.prec!=null && TRAJ.L[TRAJ.prec] ? TRAJ.prec : TRAJ.L.length-1);   // abandon : retour au trajet précédent
  trajetEcrire(); trajetBarre(); TRAJ.cle = ""; trajetDessiner();
  if(MOBILE && TRAJ.pts.length && typeof tiroir==="function") tiroir(true);
  trajetMaj(true);
  annoncer(TRAJ.a>=0 && TRAJ.a!==TRAJ.prec ? TRAJ.nom+" ("+trajKmTxt(trajLong(TRAJ.pts))+") enregistré." : "Trajet abandonné : il faut au moins deux points.",true);
}
function trajetEffacer(){
  if(TRAJ.trace) trajetFin(); if(TRAJ.a<0) return;
  var nom = TRAJ.nom; TRAJ.L.splice(TRAJ.a,1); trajCharger(TRAJ.L.length ? Math.min(TRAJ.a,TRAJ.L.length-1) : -1);
  trajetEcrire(); trajetDessiner(); trajetMaj(true); trajetRendre(); annoncer(nom+" effacé.",true);
}
function trajetRetour(){                                                          // même trajet en sens inverse, ajouté à la liste
  var r = TRAJ.L[TRAJ.a]; if(!r || TRAJ.trace) return;
  if(TRAJ.L.length>=TRAJ_N){ document.getElementById("trajInfo").textContent = "Cinq trajets au plus : effacez-en un avant d'ajouter le retour."; return; }
  var nom = (/ \(retour\)$/.test(r.nom) ? r.nom.replace(/ \(retour\)$/,"") : r.nom+" (retour)").slice(0,40);
  TRAJ.L.push({nom:nom, pts:r.pts.slice().reverse(), vit:r.vit, sens:"dep", t0:null}); trajCharger(TRAJ.L.length-1);
  trajetEcrire(); trajetDessiner(); trajetMaj(true); trajetRendre(); annoncer(nom+" ajouté.",true);
}
// Proximité routière des tronçons (vue au zoom de quartier qui les couvre), comme la fiche au clic
function trajetRoutes(E){
  var g = GEO.grid, n = 0;
  E.s.forEach(function(s){ s.T = 0; s.geom = null; s.rt = false;
    if(!(g && g.trafic && g.T)) return;
    var gx = mx(s.lon)/g.s-g.X0, gy = my(s.lat)/g.s-g.Y0; if(!(gx>=0 && gy>=0 && gx<=g.nx-1 && gy<=g.ny-1)) return;
    s.rt = true; n++; s.T = bilin(g.T,g.nx,g.ny,gx,gy);
    if(g.G){ var oi = Math.min(g.ny-1,Math.max(0,Math.round(gy)))*g.nx+Math.min(g.nx-1,Math.max(0,Math.round(gx))); s.geom = g.G.subarray(4*oi,4*oi+4); s.geom.tr = g.G.tr ? [g.G.tr[oi]] : null; } });
  return g && g.trafic ? [g.s,g.X0,g.Y0,g.nx,g.ny,n].join(",") : "fond";
}
function trajetMaj(vite){ if(!LIEUX_TRAJET) return; clearTimeout(TRAJ.t); TRAJ.t = setTimeout(trajetLancer,vite ? 0 : 300); }
function trajetLancer(){
  if(TRAJ.trace || INTEGRE) { trajetRendre(); return; }
  var E = TRAJ.pts.length>1 ? trajetEchantillons() : null, HS = GEO.hoursUse || [];
  if(!E || !HS.length || !GEO.stations || GEO.sim){ TRAJ.V = null; TRAJ.ech = E; trajetRendre(); return; }
  var rt = trajetRoutes(E), cle = [GEO.version,HS.join(),JSON.stringify(TRAJ.pts),rt].join("|");
  if(cle===TRAJ.cle && TRAJ.V){ trajetRendre(); return; }
  if(cle===TRAJ.calc) return;                                                    // même calcul déjà en cours
  var tok = ++TRAJ.tok, ver = GEO.version, doms = {}, l = [];
  TRAJ.calc = cle;
  E.s.forEach(function(s){ s.dom = domaine(s.lon,s.lat); if(s.dom) doms[s.dom] = 1; });
  HS.forEach(function(hk){ Object.keys(doms).forEach(function(d){ for(var p=0;p<5;p++) l.push([p,d==="metro" ? hk : (domHour(d,hk)||hk),d]); }); });
  if(!TRAJ.V) trajetRendre();
  kwAvant(l,1,"trajet",function(){
    if(tok!==TRAJ.tok) return;
    var V = HS.map(function(){ return new Array(E.s.length); }), i = 0, k = 0;
    (function pas(){
      if(tok!==TRAJ.tok || GEO.version!==ver){ if(TRAJ.calc===cle) TRAJ.calc = false; return; }
      var t0 = performance.now(), sv = state.geoI, d0 = DYN;
      try{
        while(i<HS.length && performance.now()-t0<12){
          state.geoI = i; DYN = dyn();
          while(k<E.s.length && performance.now()-t0<12){ var s = E.s[k], r = s.dom ? geoPoint(s.lon,s.lat,s.rt ? s.T : 0,s.rt ? s.geom : null) : null;
            V[i][k] = r && domHour(r.dom,HS[i]) ? r.val.slice() : null; k++; }
          if(k>=E.s.length){ k = 0; i++; }
        }
      } finally{ state.geoI = sv; DYN = d0; }
      if(i<HS.length){ setTimeout(pas,0); return; }
      TRAJ.V = V; TRAJ.ech = E; TRAJ.HS = HS; TRAJ.cle = cle; TRAJ.calc = false; trajetRendre();
    })();
  });
}
// Exposition pour une minute de référence m (départ, ou arrivée si TRAJ.sens = arr) : moyenne, pic, classe de chaque tronçon, minutes par classe
function trajetExpo(m){
  var V = TRAJ.V, E = TRAJ.ech, HS = TRAJ.HS, n = E.s.length, sel = state.pol==="idx" ? -1 : +state.pol, gr = grilleIATMO();
  var sum = [0,0,0,0,0], cnt = [0,0,0,0,0], pic = [null,null,null,null,null], Q = new Array(n), min = {}, hors = false, prev = false, vide = 0, mpk = 60/TRAJ.vit;
  var h0 = +HS[0].slice(11,13), dep = TRAJ.sens==="arr" ? m-E.L*mpk : m;
  for(var k=0;k<n;k++){
    var i = Math.floor((dep+E.s[k].d*mpk)/60)-h0; if(i>=HS.length){ i = HS.length-1; hors = true; } if(i<0){ i = 0; hors = true; }
    if(estPrevD(E.s[k].dom,HS[i])) prev = true;
    var v = V[i] && V[i][k], q = 0; if(!v){ Q[k] = 0; vide++; continue; }
    for(var p=0;p<5;p++){ if(v[p]==null) continue; sum[p] += v[p]; cnt[p]++; if(pic[p]==null || v[p]>pic[p]) pic[p] = v[p];
      if(sel<0 || p===sel){ var c = classeG(p,v[p]); if(c>q) q = c; } }
    Q[k] = q; if(q) min[q] = (min[q]||0)+E.pas*mpk;
  }
  var moy = sum.map(function(s,p){ return cnt[p] ? s/cnt[p] : null; }), U = -1, qm = 0, pm = -1;
  for(p=0;p<5;p++){ if(moy[p]==null || (sel>=0 && p!==sel)) continue; var cq = classeG(p,moy[p]), g = gr[p], lo = cq>1 ? g[cq-2] : 0, hi = cq<6 ? g[cq-1] : lo+(g[4]-g[3]);
    var up = cq-1+Math.min(1,Math.max(0,(moy[p]-lo)/(hi-lo))); if(up>U){ U = up; qm = cq; pm = p; } }
  return {moy:moy, pic:pic, Q:Q, min:min, hors:hors, prev:prev, vide:vide, U:U, q:qm, pm:pm, score:sel<0 ? U : moy[sel], dep:dep, arr:dep+E.L*mpk};
}
function trajetRendre(){
  var box = document.getElementById("trajBox"), res = document.getElementById("trajRes"), info = document.getElementById("trajInfo"), bT = document.getElementById("trajTrace"), bE = document.getElementById("trajEff"), row = document.getElementById("trajRow");
  if(!res) return; if(INTEGRE || FIXE || !LIEUX_TRAJET){ box.hidden = true; return; }
  bT.textContent = TRAJ.trace ? "Terminer le tracé" : TRAJ.pts.length ? "Nouveau trajet" : "Tracer un trajet"; bE.hidden = TRAJ.trace || !TRAJ.pts.length; row.hidden = TRAJ.trace || !TRAJ.pts.length;
  document.getElementById("trajRetour").hidden = TRAJ.trace || !TRAJ.pts.length;
  var ch = document.getElementById("trajChoix"), sl = document.getElementById("trajSel"); ch.hidden = TRAJ.trace || !TRAJ.L.length;
  if(!ch.hidden && !ch.querySelector("input.trajNom")){
    sl.innerHTML = TRAJ.L.map(function(r,k){ return '<option value="'+k+'">'+esc(r.nom)+' · '+trajKmTxt(trajLong(r.pts))+'</option>'; }).join(""); sl.value = String(TRAJ.a); }
  var sv = document.getElementById("trajVit"), ss = document.getElementById("trajSens"), hi = document.getElementById("trajH");
  sv.value = String(TRAJ.vit); ss.value = TRAJ.sens;
  if(document.activeElement!==hi){ var mr = trajRef(); hi.value = String(Math.floor(mr/60)).padStart(2,"0")+":"+String(mr%60).padStart(2,"0"); hi.classList.toggle("auto",TRAJ.t0==null); }
  if(TRAJ.trace){ res.innerHTML = ""; info.innerHTML = "Cliquez sur la carte pour placer le départ, puis chaque point de passage ; double-clic, <b>Terminer</b> ou Échap pour finir."; return; }
  if(!TRAJ.pts.length){ res.innerHTML = ""; info.innerHTML = "Tracez un trajet sur la carte : concentrations moyennes et pic le long du trajet, temps passé dans chaque classe, et heures de départ les plus favorables de la journée. Le trajet reste dans ce navigateur."; trajetDessiner(); return; }
  var E = TRAJ.ech || trajetEchantillons(), HS = GEO.hoursUse || [], vit = TRAJ_VIT.filter(function(v){ return v[0]===TRAJ.vit; })[0];
  if(!TRAJ.V || !E || TRAJ.HS!==HS && TRAJ.HS.join()!==HS.join()){ res.innerHTML = '<p>'+(E ? trajKmTxt(E.L)+" "+vit[2]+", "+trajMinTxt(E.L/TRAJ.vit*60)+". " : "")+(GEO.stations ? "Calcul de l'exposition…" : "En attente des mesures…")+'</p>'; info.textContent = ""; trajetDessiner(); return; }
  var mref = trajRef(), X = trajetExpo(mref), dur = E.L/TRAJ.vit*60, sel = state.pol==="idx" ? -1 : +state.pol, arrS = TRAJ.sens==="arr";
  var t = '<p><b>'+esc(TRAJ.nom)+'</b> : '+trajKmTxt(E.L)+' '+vit[2]+', '+trajMinTxt(dur)+' ; '+(arrS ? 'départ vers '+trajHM(X.dep)+', arrivée à '+trajHM(X.arr) : 'départ à '+trajHM(X.dep)+', arrivée vers '+trajHM(X.arr))+(TRAJ.t0==null ? ' (heure du curseur)' : '')+'.</p>';
  var pill = function(q){ return '<span class="trajCl" style="background:'+(q ? CLASSES[q].col : "#667")+';color:'+(q>=1 && q<=4 ? "#111" : "#fff")+'">'+(q ? CLASSES[q].lib : "—")+'</span>'; };
  t += '<p class="trajT">Moyenne sur le trajet</p><ul>'+[0,1,2,3,4].filter(function(p){ return X.moy[p]!=null && (sel<0 || p===sel); }).map(function(p){
    return '<li><span>'+POL[p][1]+'</span><span><b>'+fr0(X.moy[p])+'</b> µg/m³</span><span>'+pill(classeG(p,X.moy[p]))+' <span class="trajPic">pic '+fr0(X.pic[p])+'</span></span></li>'; }).join("")+'</ul>';
  var qs = Object.keys(X.min).map(Number).sort(), tot = qs.reduce(function(s,q){ return s+X.min[q]; },0);
  if(tot>0){
    t += '<p class="trajT">'+(sel<0 ? "Indice" : POL[sel][1])+' le long du trajet</p><div class="trajPart" role="img" aria-label="'+esc(qs.map(function(q){ return trajMinTxt(X.min[q])+" "+CLASSES[q].lib; }).join(", "))+'">'+
      qs.map(function(q){ return '<i style="width:'+(100*X.min[q]/tot)+'%;background:'+CLASSES[q].col+'" title="'+CLASSES[q].lib+' : '+trajMinTxt(X.min[q])+'"></i>'; }).join("")+'</div>'+
      '<p>'+qs.map(function(q){ return trajMinTxt(X.min[q])+" en « "+CLASSES[q].lib+" »"; }).join(", ")+'.</p>';
  }
  if(HS.length>1){
    var mm = ((mref%60)+60)%60, H0 = +HS[0].slice(11,13);
    var D = HS.map(function(hk,i){ var x = trajetExpo((H0+i)*60+mm); return {i:i, hk:hk, x:x}; }), ok = D.filter(function(d){ return !d.x.hors && d.x.score!=null && d.x.score>=0 && d.x.vide<E.s.length; });
    var best = ok.slice().sort(function(a,b){ return a.x.score-b.x.score; }).slice(0,3), bi = best.map(function(d){ return d.i; });
    var DA = arrS ? "Arrivée" : "Départ", hc = Math.floor(mref/60)-H0;
    t += '<p class="trajT">Heure '+(arrS ? "d'arrivée" : "de départ")+(mm ? ' (… h '+String(mm).padStart(2,"0")+')' : '')+'</p><div class="trajBande" role="group" aria-label="Exposition moyenne selon l\'heure '+(arrS ? "d'arrivée" : "de départ")+'">'+D.map(function(d){ var q = d.x.q, hh = trajHM((H0+d.i)*60+mm);
      return '<button type="button" data-i="'+d.i+'" class="'+(estPrev(d.hk) ? "prev" : "")+(d.i===hc ? " cur" : "")+(bi.indexOf(d.i)>=0 ? " best" : "")+'" style="background:'+(q ? CLASSES[q].col : "rgba(255,255,255,.08)")+'" title="'+DA+' à '+hh+' : '+(q ? CLASSES[q].lib : "—")+(sel>=0 && d.x.moy[sel]!=null ? ", "+fr0(d.x.moy[sel])+" µg/m³" : "")+(d.x.hors ? " (trajet hors de la journée affichée)" : estPrev(d.hk) ? " (prévision)" : "")+'" aria-label="'+DA+' à '+hh+' : '+(q ? CLASSES[q].lib : "pas de valeur")+'"></button>'; }).join("")+'</div>'+
      '<div class="trajH"><span>'+(+HS[0].slice(11,13))+' h</span><span>'+(+HS[HS.length-1].slice(11,13))+' h</span></div>';
    if(best.length) t += '<p>'+(arrS ? "Arrivées" : "Départs")+' les plus favorables : <b>'+best.map(function(d){ return trajHM((H0+d.i)*60+mm); }).join(", ")+'</b> (exposition moyenne la plus faible'+(sel<0 ? ", tous polluants" : "")+'). Clic sur une case : '+(arrS ? "arrivée" : "départ")+' à cette heure, et la carte y passe.</p>';
  }
  res.innerHTML = t;
  var nrt = E.s.filter(function(s){ return s.rt; }).length, notes = [];
  notes.push(nrt===E.s.length ? "Effet routier compris sur tout le trajet (vue au zoom de quartier)." : nrt ? "Effet routier compris sur "+Math.round(100*nrt/E.s.length)+" % du trajet (partie couverte par la vue au zoom de quartier) ; ailleurs, fond krigé seul." : "Fond krigé seul : pour compter les grands axes, affichez tout le trajet au zoom de quartier.");
  if(X.prev) notes.push("Heures prévues : prévision.");
  if(X.hors) notes.push("Le trajet sort de la journée affichée : la première ou la dernière heure de la journée est reprise pour ce qui en dépasse.");
  notes.push("Exposition à l'extérieur, à vitesse constante ; l'air à l'intérieur d'un véhicule ou d'un bâtiment n'est pas modélisé.");
  info.textContent = notes.join(" ");
  trajetDessiner(X.Q);
}
(function(){
  var sv = document.getElementById("trajVit"); if(!sv) return;
  sv.innerHTML = TRAJ_VIT.map(function(v){ return '<option value="'+v[0]+'"'+(v[0]===TRAJ.vit ? " selected" : "")+'>'+v[1]+'</option>'; }).join("");
  sv.addEventListener("change",function(){ TRAJ.vit = +sv.value; trajetEcrire(); trajetRendre(); });
  var ss = document.getElementById("trajSens"), hi = document.getElementById("trajH"), sl = document.getElementById("trajSel");
  ss.addEventListener("change",function(){ TRAJ.sens = ss.value==="arr" ? "arr" : "dep"; trajetEcrire(); trajetRendre(); });
  hi.addEventListener("change",function(){                                       // 8:15, 8h15, 8 15, 815, 0815 ou 8 ; vide : heure du curseur
    var v = (hi.value||"").trim().toLowerCase(), m_ = /^(\d{1,2})\s*(?:[:hH.\s]\s*(\d{1,2})?)?$/.exec(v) || /^(\d{1,2})(\d{2})$/.exec(v);
    if(!v) TRAJ.t0 = null;
    else if(m_ && +m_[1]<24 && +(m_[2]||0)<60) TRAJ.t0 = (+m_[1])*60+(+(m_[2]||0));
    trajetEcrire(); hi.blur(); trajetRendre(); });
  hi.addEventListener("keydown",function(e){ if(e.key==="Enter"){ e.preventDefault(); hi.dispatchEvent(new Event("change")); } });
  sl.addEventListener("change",function(){ trajCharger(+sl.value); trajetEcrire(); trajetDessiner(); trajetMaj(true); trajetRendre(); });
  document.getElementById("trajRetour").addEventListener("click",trajetRetour);
  document.getElementById("trajRen").addEventListener("click",function(){                 // renommer : champ à la place de la liste
    var ch = document.getElementById("trajChoix"); if(TRAJ.a<0 || ch.querySelector("input.trajNom")) return;
    var inp = document.createElement("input"); inp.className = "trajNom"; inp.maxLength = 40; inp.value = TRAJ.nom; inp.setAttribute("aria-label","Nom du trajet");
    sl.hidden = true; ch.insertBefore(inp,sl); inp.focus(); inp.select();
    var fait = false, fin = function(ok){ if(fait) return; fait = true; var v = inp.value.trim(); if(ok && v){ TRAJ.nom = v.slice(0,40); TRAJ.L[TRAJ.a].nom = TRAJ.nom; trajetEcrire(); }
      inp.remove(); sl.hidden = false; trajetRendre(); };
    inp.addEventListener("keydown",function(e){ if(e.key==="Enter"){ e.preventDefault(); fin(true); } else if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation(); fin(false); } });
    inp.addEventListener("blur",function(){ fin(true); });
  });
  document.getElementById("trajTrace").addEventListener("click",function(){ if(TRAJ.trace) trajetFin(); else trajetDebut(); });
  document.getElementById("trajEff").addEventListener("click",trajetEffacer);
  document.getElementById("trajFin").addEventListener("click",trajetFin);
  document.getElementById("trajAnnul").addEventListener("click",function(){ TRAJ.pts.pop(); trajetDessiner(); trajetBarre(); });
  document.addEventListener("keydown",function(e){ if(TRAJ.trace && e.key==="Escape"){ e.preventDefault(); trajetFin(); } });
  document.getElementById("trajRes").addEventListener("click",function(e){ var b = e.target.closest(".trajBande button"); if(!b) return;
    var i = +b.getAttribute("data-i"), HS = GEO.hoursUse || [];
    if(TRAJ.t0!=null && HS.length){ TRAJ.t0 = (+HS[0].slice(11,13)+i)*60+(TRAJ.t0%60); trajetEcrire(); }   // heure choisie : même minute, autre heure
    var r = document.getElementById("hour"); r.value = String(i); r.dispatchEvent(new Event("input")); trajetRendre(); });
  setTimeout(trajetRendre,0);
})();
/* ================= Télécharger la grille (depuis le 22 décembre 2026) =================
   Valeurs de fond krigées aux nœuds de la grille de la vue (cadre et pas de la carte affichée, heure du curseur), pour les cinq
   polluants quel que soit le polluant affiché : même calcul que la carte (fils de calcul, sinon dans la page), sans l'effet routier
   des zooms de quartier. Nœuds du territoire seulement (masque des contours au pas de la grille). Classe de chaque polluant, indice
   (classe la plus haute) et polluant déterminant comme sur la carte. Archive ZIP : grille.csv (virgule, point décimal, UTF-8),
   grille.geojson (points WGS84, métadonnées en tête) et LISEZMOI.txt (heure, méthode par polluant, sources, licence).
   Depuis le soir du 22/12 : écart-type du krigeage à chaque nœud et pour chaque polluant (comme la fiche, sans l'erreur de
   l'incrément routier, absent de la grille), calculé dans la page par tranches, et probabilité que le polluant déterminant soit
   dans sa classe. Aux heures prévues, colonnes vides : l'écart-type du krigeage ne dit rien de l'erreur de prévision. */
var OUV = {occupe:false};
var OUV_P = ["no2","o3","pm10","pm25","so2"], OUV_PN = ["NO2","O3","PM10","PM2,5","SO2"];
function ouvInfo(t){ var el = document.getElementById("ouvInfo"); if(el) el.innerHTML = t; }
function ouvIso(hk){                                                             // « AAAA/MM/JJ HH » de Paris → ISO 8601 avec décalage
  var m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2})/.exec(hk||""); if(!m) return hk;
  for(var off=1;off<=2;off++){ var u = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]-off); if(cleParis(new Date(u).toISOString().slice(0,13).replace("T"," "),0)===hk) return m[1]+"-"+m[2]+"-"+m[3]+"T"+m[4]+":00+0"+off+":00"; }
  return m[1]+"-"+m[2]+"-"+m[3]+"T"+m[4]+":00";
}
function ouvMasque(cad){                                                         // nœud dans le territoire : pixel du masque au pas de 2 pixels par maille
  var F = 2, W = Math.max(1,(cad.nx-1)*F), H = Math.max(1,(cad.ny-1)*F), d = masquePixels(cad.pieces,cad,F,W,H), N = cad.nx*cad.ny, r = new Uint8Array(N);
  for(var j=0;j<cad.ny;j++) for(var i=0;i<cad.nx;i++){ var px = Math.min(W-1,i*F), py = Math.min(H-1,Math.max(0,H-j*F)); if(d[(py*W+px)*4+3]>=24) r[j*cad.nx+i] = 1; }
  return r;
}
function ouvNature(hk){
  return GEO.prevApres && estPrev(hk) ? "indice journalier prévu (valeurs journalières aux stations, prévision expérimentale)" : estPrev(hk) ? "prévision horaire"+(GEO.prevDemain ? " expérimentale" : "") : "mesure horaire (données temps réel non validées)"+(GEO.rejeu ? ", rejeu de la journée du "+frDate(GEO.rejeu.jour) : "");
}
function ouvTelecharger(){
  if(!GRILLE_TELE) return;
  if(OUV.occupe) return;
  var cad = GEO.cadre, hk = geoHour(), b = document.getElementById("ouvGo");
  if(!cad || !hk || !GEO.stations || state.mode==="loading"){ ouvInfo("La carte n'est pas encore calculée : réessayez dans un instant."); return; }
  if(GEO.sim){ ouvInfo("Valeurs fictives de démonstration : il n'y a rien à télécharger."); return; }
  if(!cad.pieces || !cad.pieces.length){ ouvInfo("Les contours du territoire ne sont pas encore chargés : réessayez dans un instant."); return; }
  OUV.occupe = true; if(b) b.disabled = true; ouvInfo("Calcul des cinq polluants sur la grille de la vue…");
  var c2 = Object.assign({},cad,{sel:-1,doms:null}), ver = GEO.version, t0 = performance.now(), fini = false;
  var clore = function(t){ OUV.occupe = false; if(b) b.disabled = false; ouvInfo(t); };
  var echec = function(){ clore("Les données ont été relues pendant le calcul : cliquez de nouveau."); };
  var fin = function(r){ if(fini) return; fini = true;
    if(GEO.version!==ver){ echec(); return; }
    ouvSigma(cad,hk,r,ver,function(S){ if(S===false){ echec(); return; } fichiers(r,S); });
  };
  var fichiers = function(r,S){
    try{ var res = ouvFichiers(cad,hk,r,S); telechargerBlob(res.blob,res.nom);
      clore(res.n.toLocaleString("fr-FR")+" nœuds du territoire, "+geoHeureTxt(hk)+" ("+pfr((performance.now()-t0)/1000,1)+" s). Archive <b>"+esc(res.nom)+"</b> : grille.csv, grille.geojson et LISEZMOI.txt ; Licence Ouverte 2.0."); }
    catch(e){ clore("Échec de la préparation des fichiers : "+esc(e.message||String(e))); }
  };
  var page = function(){ var w = grilleTravail(c2,hk);
    (function tic(){ if(GEO.version!==ver){ echec(); return; } if(!grilleAvance(w,25)) setTimeout(tic,0); else fin({C:w.C,has:w.has}); })(); };
  if(kwDispo()) kwGrille(c2,hk,1,"ouv").then(fin,function(e){ if(e===KW_ANNULE) echec(); else page(); });
  else page();
}
// Écart-type du krigeage aux nœuds du territoire (null aux heures prévues) ; rappel cb(S), ou cb(false) si les données ont été relues
function ouvSigma(cad,hk,r,ver,cb){
  if(estPrev(hk)){ cb(null); return; }
  var mk = ouvMasque(cad), N = cad.nx*cad.ny, S = [null,null,null,null,null], o = 0, gms = {}, nb = 0, k;
  for(k=0;k<N;k++) if(cad.dom[k] && mk[k]) nb++;
  var fait = 0, t1 = performance.now();
  (function tic(){
    if(GEO.version!==ver){ cb(false); return; }
    var lim = performance.now()+40;
    for(;o<N && performance.now()<lim;o++){
      var dm = cad.dom[o]; if(!dm || !mk[o]) continue; fait++;
      for(var p=0;p<5;p++){
        if(!r.has[p]) continue;
        var kk = p+dm, gm = gms[kk]; if(gm===undefined){ var g0 = geoModelSig(p,hk,dm); gm = gms[kk] = g0 && g0.m1 && (g0.m1.L || g0.m1.Q) ? g0.m1 : null; } if(!gm) continue;
        if(!S[p]){ S[p] = new Float32Array(N); S[p].fill(NaN); }
        var s = krigeSigma(gm,cad.X[o],cad.Y[o]); if(s!=null) S[p][o] = s;
      }
    }
    if(o<N){ if(performance.now()-t1>300) ouvInfo("Écart-type du krigeage aux nœuds : "+Math.round(100*fait/Math.max(1,nb))+" %…"); setTimeout(tic,0); }
    else cb(S);
  })();
}
function ouvFichiers(cad,hk,r,S){
  var mk = ouvMasque(cad), nx = cad.nx, ny = cad.ny, gr = grilleIATMO(), csv = [], feats = [], n = 0, doms = {}, la0 = 90, la1 = -90, lo0 = 180, lo1 = -180, p, sLat = 0;
  csv.push("lon,lat,"+OUV_P.join(",")+","+OUV_P.map(function(k){ return "classe_"+k; }).join(",")+",indice,indice_libelle,polluant_indice,territoire,"+OUV_P.map(function(k){ return "sigma_"+k; }).join(",")+",probabilite_classe");
  for(var j=ny-1;j>=0;j--) for(var i=0;i<nx;i++){                                // du nord au sud, d'ouest en est
    var o = j*nx+i, dm = cad.dom[o]; if(!dm || !mk[o]) continue;
    var v = [], cl = [], q = 0, u = -1, pq = -1, sg = [];
    for(p=0;p<5;p++){
      var a = r.has[p] && r.C[p] ? r.C[p][o] : null, s_ = S && S[p] ? S[p][o] : NaN;
      if(a==null || !isFinite(a)){ v.push(null); cl.push(null); sg.push(null); continue; }
      if(isFinite(s_) && dm==="metro") s_ = sigCal(p,s_,a);                     // métropole : σ recalé (§ 5.6)
      sg.push(isFinite(s_) ? Math.round(s_*10)/10 : null);
      var cq = classeG(p,a), g = gr[p], lo = cq>1 ? g[cq-2] : 0, hi = cq<6 ? g[cq-1] : lo+(g[4]-g[3]), up = cq-1+Math.min(1,Math.max(0,(a-lo)/(hi-lo)));
      v.push(Math.round(a*10)/10); cl.push(cq); if(cq>q || (cq===q && up>u)){ q = cq; u = up; pq = p; }
    }
    if(!q) continue;
    var pcl = sg[pq]!=null ? Math.round(100*probClasse(pq,q,r.C[pq][o],sg[pq],dm==="metro" ? "L" : "G")) : null;
    var lon = Math.round(cad.LO[o]*1e5)/1e5, lat = Math.round(cad.LA[o]*1e5)/1e5, ter = dm==="metro" ? "metropole" : dm;
    n++; doms[dm] = (doms[dm]||0)+1; sLat += lat; if(lat<la0) la0 = lat; if(lat>la1) la1 = lat; if(lon<lo0) lo0 = lon; if(lon>lo1) lo1 = lon;
    csv.push([lon,lat].concat(v.map(function(x){ return x==null ? "" : x; }),cl.map(function(x){ return x==null ? "" : x; }),[q,lib(q),OUV_P[pq],ter],sg.map(function(x){ return x==null ? "" : x; }),[pcl==null ? "" : pcl]).join(","));
    var pr = {}; OUV_P.forEach(function(k,kk){ pr[k] = v[kk]; }); OUV_P.forEach(function(k,kk){ pr["classe_"+k] = cl[kk]; });
    pr.indice = q; pr.indice_libelle = lib(q); pr.polluant_indice = OUV_P[pq]; pr.territoire = ter;
    OUV_P.forEach(function(k,kk){ pr["sigma_"+k] = sg[kk]; }); pr.probabilite_classe = pcl;
    feats.push({type:"Feature",geometry:{type:"Point",coordinates:[lon,lat]},properties:pr});
  }
  if(!n) throw new Error("aucun nœud du territoire dans la vue");
  var latM = sLat/n, pas = cad.s*Math.cos(latM*Math.PI/180)/1000, iso = ouvIso(hk), now = new Date();
  var prod = now.toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"})+" à "+now.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).replace(":"," h ");
  var nomDom = function(d){ if(d==="metro") return "métropole"; var x = DROM.filter(function(e){ return e[0]===d; })[0]; return x ? x[1] : d; };
  var meth = [], methJ = {};
  OUV_P.forEach(function(k,pp){
    var parts = Object.keys(doms).map(function(dm){ var gm = GEO.models[hk+"|"+pp+"|"+dm];
      if(!gm || !r.has[pp]) return nomDom(dm)+" : pas de modèle (aucune station de fond à cette heure)";
      var t = (gm.drift ? "krigeage avec dérive externe ("+deriveNom(gm.drift)+")" : "krigeage ordinaire")+", "+gm.nmes+" station"+(gm.nmes>1?"s":"")+" de fond"+(gm.nfict ? " et "+gm.nfict+" valeur"+(gm.nfict>1?"s":"")+" déduite"+(gm.nfict>1?"s":"")+" d'une autre fraction ou du krigeage" : "")+
        (gm.drift && gm.drift.ntr ? ", plus "+gm.drift.ntr+" station"+(gm.drift.ntr>1?"s":"")+" trafic (mesure moins l'incrément routier calé, avec une pépite supplémentaire)" : "")+
        (gm.drift && gm.drift.lam ? ", distance allongée par la différence d'altitude (1 000 m comptent comme "+gm.drift.lam+" km)" : "");
      if(gm.hk && gm.hk!==hk) t += ", mesures de "+gm.hk.slice(11,13)+" h (heure de Paris, dernière heure disponible)";
      else if(domJour(dm,hk)) t += ", moyenne de la journée prévue aux stations (mesures des derniers jours et poussières désertiques de CAMS mondial)";
      else if(dm!=="metro" && prevDom(dm,hk)) t += ", valeurs prévues aux stations (climatologie et persistance de l'écart, mesures jusqu'à "+(+GEO.domPrev[dm].fin.slice(11,13))+" h)";
      return (Object.keys(doms).length>1 ? nomDom(dm)+" : " : "")+t; });
    meth.push("- "+OUV_PN[pp]+" : "+parts.join(" ; ")); methJ[k] = parts.join(" ; ");
  });
  var grilleNom = state.g25 ? "grille européenne de l'indice révisée en 2025 (option de la page)" : "grille européenne de l'AEE de 2020, appliquée aux valeurs horaires";
  var terTxt = Object.keys(doms).map(function(d){ return nomDom(d)+" ("+doms[d].toLocaleString("fr-FR")+" nœuds)"; }).join(", ");
  var srcs = [
    "Mesures horaires des stations de fond : AASQA et LCSQA, plateforme Geod'air, fichiers temps réel de data.gouv.fr, Licence Ouverte (données non validées).",
    "Prévisions Prev'air (Ineris), dérive du krigeage : Licence Ouverte 2.0, « Données issues de la plateforme nationale de prévision de la qualité de l'air www.prevair.org ».",
    "Population (dérive d'urbanisation) : INSEE, populations légales ; IGN, ADMIN EXPRESS ; Licence Ouverte.",
    "Relief (dérive) : Copernicus DEM GLO-90, « produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA ».",
    "Vent (dérive) : modèle AROME de Météo-France, Licence Ouverte."];
  var avert = "Les mesures sont des données temps réel non validées ; entre les stations, les valeurs sont interpolées et d'autant plus incertaines que le réseau est lâche (zones rurales, montagne, outre-mer). Valeurs de fond : l'effet routier simulé aux zooms de quartier n'est pas compris.";
  var cols = ["lon, lat : coordonnées du nœud (WGS84, degrés, 5 décimales)",
    "no2, o3, pm10, pm25, so2 : concentration de fond krigée en µg/m³ (une décimale ; vide si le polluant n'a pas de modèle à cette heure)",
    "classe_no2 … classe_so2 : classe de chaque polluant (1 Bon, 2 Moyen, 3 Dégradé, 4 Mauvais, 5 Très mauvais, 6 Extrêmement mauvais)",
    "indice, indice_libelle : classe la plus haute des polluants, comme sur la carte",
    "polluant_indice : polluant déterminant (à classe égale, celui qui est le plus avancé dans sa classe)",
    "territoire : metropole ou code du département d'outre-mer",
    "sigma_no2 … sigma_so2 : écart-type du krigeage en µg/m³ (une décimale ; vide aux heures prévues)",
    "probabilite_classe : probabilité (%) que le polluant déterminant soit dans sa classe (vide aux heures prévues)"];
  var lis = ["Quel Air — grille de la vue","","Produit le "+prod+" (heure de Paris) depuis https://quelair.fr","",
    "Heure : "+geoHeureTxt(hk)+" (heure de Paris ; "+iso+")","Nature : "+ouvNature(hk),
    "Territoire : "+terTxt+" ; "+n.toLocaleString("fr-FR")+" nœuds au total",
    "Emprise des nœuds : longitudes "+pfr(lo0,3)+" à "+pfr(lo1,3)+", latitudes "+pfr(la0,3)+" à "+pfr(la1,3),
    "Pas de la grille : régulier en projection Web Mercator (EPSG:3857), "+Math.round(cad.s).toLocaleString("fr-FR")+" m dans cette projection, soit environ "+pfr(pas,pas<10 ? 1 : 0)+" km au sol à la latitude moyenne des nœuds ; il dépend du zoom de la vue",
    "Classes : "+grilleNom,"",
    "Calcul (concentrations de fond, interpolées entre les stations de fond urbaines, périurbaines et rurales) :"].concat(meth,["",
    (S ? "Incertitude : écart-type de l'erreur à chaque nœud (colonnes sigma_*, en µg/m³), comme dans la fiche au clic de la carte : écart-type du krigeage, recalé en métropole sur l'erreur réelle de la carte, station retirée (méthodologie § 5.6) ; faible près des stations de fond, plus fort loin d'elles. probabilite_classe : probabilité, en %, que la vraie valeur du polluant déterminant soit dans la classe donnée, avec une loi de Laplace d'écart-type sigma en métropole, une loi normale outre-mer."
       : "Incertitude : non fournie, car l'heure est une prévision : l'écart-type du krigeage ne dit rien de l'erreur de prévision (colonnes sigma_* et probabilite_classe vides). L'onglet Évaluation donne l'erreur des prévisions passées."),"",
    "Colonnes (grille.csv, et propriétés de grille.geojson) :"],cols.map(function(c){ return "- "+c; }),["",
    "Sources :"],srcs.map(function(c){ return "- "+c; }),["",
    "Licence : Licence Ouverte 2.0 (Etalab), https://www.etalab.gouv.fr/licence-ouverte-open-licence/ . Mention : « Quel Air (quelair.fr), grille du "+frDate(hk.slice(0,10).replace(/\//g,"-"))+" à "+hk.slice(11,13)+" h », avec les mentions des sources ci-dessus.","",
    "Avertissement : "+avert,"","Méthode complète : onglet Méthodologie de https://quelair.fr et note méthodologique (PDF)."]);
  var meta = {titre:"Quel Air, grille de la vue", source:"https://quelair.fr", produit:now.toISOString(), heure:iso, heure_paris:hk.replace(/\//g,"-")+" h", nature:ouvNature(hk),
    noeuds:n, territoires:doms, pas_web_mercator_m:Math.round(cad.s), pas_sol_km:Math.round(pas*10)/10, classes:grilleNom, unite:"µg/m³", valeurs:"concentrations de fond krigées, sans l'effet routier", incertitude:S ? "écart-type du krigeage par nœud et par polluant (sigma_*, µg/m³), probabilité de la classe du polluant déterminant (probabilite_classe, %)" : "non fournie (heure prévue)",
    methode:methJ, sources:srcs, licence:"Licence Ouverte 2.0 (Etalab)", licence_url:"https://www.etalab.gouv.fr/licence-ouverte-open-licence/", avertissement:avert};
  var nom = "quelair_grille_"+hk.slice(0,10).replace(/\//g,"-")+"_"+hk.slice(11,13)+"h"+(GEO.rejeu ? "_rejeu" : estPrev(hk) ? "_prevision" : "")+".zip";
  var gj = JSON.stringify({type:"FeatureCollection", name:nom.replace(/\.zip$/,""), metadata:meta, features:feats});
  var z = XLSX_ECR.zip([{n:"grille.csv",d:csv.join("\n")+"\n"},{n:"grille.geojson",d:gj},{n:"LISEZMOI.txt",d:lis.join("\r\n")+"\r\n"}]);
  return {blob:new Blob([z],{type:"application/zip"}), nom:nom, n:n};
}
(function(){ var b = document.getElementById("ouvGo"); if(b && GRILLE_TELE) b.addEventListener("click",ouvTelecharger); })();
