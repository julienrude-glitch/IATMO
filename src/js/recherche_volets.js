/* src/js/recherche_volets.js */
/* Fiche au clic, en trois niveaux : la classe et le polluant responsable, les sous-indices, puis un volet replié
   « Détails du calcul ». Le volet reste ouvert d'un clic à l'autre si l'utilisateur l'a ouvert. */
var FICHE_DETAILS = false;
function badge(q,txt){ return '<div class="badge" style="background:'+(CLASSES[q]?CLASSES[q].col:"#667")+";color:"+(q>=1 && q<=4 ? "#111" : "#fff")+'">'+txt+"</div>"; }
function details(lignes){
  lignes = lignes.filter(function(l){ return l; });
  return lignes.length ? "<details"+(FICHE_DETAILS ? " open" : "")+"><summary>Détails du calcul</summary>"+lignes.map(function(l){ return "<p>"+l+"</p>"; }).join("")+"</details>" : "";
}
function ficheMontrer(lngLat,h,larg){
  if(popup) popup.remove();
  popup = new maplibregl.Popup({maxWidth:MOBILE?"290px":larg}).setLngLat(lngLat).setHTML(h).addTo(map);
  if(INTEGRE){ var pp0 = popup; document.body.classList.add("fiche"); pp0.on("close",function(){ if(popup===pp0 || !popup || !popup.isOpen()) document.body.classList.remove("fiche"); }); }
  var d = popup.getElement() && popup.getElement().querySelector("details");
  if(d) d.addEventListener("toggle",function(){ FICHE_DETAILS = d.open; ficheVisible(); });
  var pc = popup.getElement() && popup.getElement().querySelector(".maplibregl-popup-content");
  if(pc){ var t3 = pc.querySelector("h3"); pc.setAttribute("role","dialog"); pc.setAttribute("aria-label","Fiche"+(t3 ? " : "+t3.textContent : "")); annoncer(ficheResume(pc),true); }
  if(!MOBILE) ficheRedim();
  ficheVisible();
}
/* Accessibilité (16/12/2026) : annonces aux lecteurs d'écran par la zone invisible #annonce (role « status ») : la vue (polluant, heure,
   état, sans l'heure de la copie relue toutes les 10 minutes), hors lecture de l'animation, et le résumé de chaque fiche ouverte */
var ANN = {t:0, der:"", vue:""};
function annoncer(txt,vite){
  txt = String(txt||"").replace(/\s+/g," ").trim(); if(!txt || txt===ANN.der) return;
  clearTimeout(ANN.t);
  ANN.t = setTimeout(function(){ var el = document.getElementById("annonce"); if(!el) return; ANN.der = txt; el.textContent = txt; },vite ? 80 : 900);
}
function annonceVue(){
  if(typeof ANIM!=="undefined" && ANIM && ANIM.lecture) return;
  var el = document.getElementById("geoStatus"), hk = geoHour(); if(!el || !hk || !GEO.stations) return;
  var etat = el.textContent.replace(/\s*·\s*copie de \d+\s*h\s*\d*/,"").trim();
  var txt = (state.pol==="idx" ? "Indice" : POL[+state.pol][1])+", "+(jourActif() ? "vue journée du "+jourHeures().jour+", pire heure en chaque point" : geoHeureTxt(hk)+(estPrev(hk) && !GEO.prevApres ? ", prévision" : ""))+". "+etat;
  if(txt===ANN.vue) return;                                                       // vue inchangée (déplacement de la carte, fiche ouverte) : rien à redire
  ANN.vue = txt; annoncer(txt);
}
function ficheResume(pc){
  var p = [], t3 = pc.querySelector("h3"), b = pc.querySelector(".badge");
  if(t3) p.push("Fiche ouverte : "+t3.textContent);
  if(b) p.push(b.textContent);
  pc.querySelectorAll("table tr").forEach(function(tr){ if(tr.cells.length<2 || !tr.querySelector("td")) return;      // « NO₂ : 27 µg/m³, Bon »
    var v = tr.cells[1].cloneNode(true), m = v.querySelector(".mini"); v.querySelectorAll(".cl").forEach(function(c){ c.remove(); });
    var x = tr.cells[0].textContent.trim()+" : "+v.textContent.replace(/\s+/g," ").trim()+(m ? ", "+m.getAttribute("aria-label") : ""); p.push(x); });
  return p.slice(0,8).join(". ");
}
document.addEventListener("keydown",function(e){                                  // Échap ferme la fiche, sauf si un volet ou l'assistant a le focus
  if(e.key!=="Escape" || !popup || !popup.isOpen()) return;
  var a = document.activeElement; if(a && a!==document.body && !a.closest(".maplibregl-popup") && !a.closest(".maplibregl-map")) return;
  popup.remove();
});
// Déplace la carte si la fiche, agrandie par les détails, passe sous le bandeau du haut ou sort par le bas
function ficheVisible(){
  var pp = popup; requestAnimationFrame(function(){
    if(!pp || pp!==popup || !pp.getElement() || pp.getElement().classList.contains("libre") || pp.getElement().classList.contains("plein")) return;
    var r = pp.getElement().getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(), haut = m.top+(INTEGRE ? 10 : 78), bas = m.bottom-(INTEGRE ? 8 : 12), dy = 0, dx = 0;
    if(r.top<haut) dy = r.top-haut; else if(r.bottom>bas) dy = Math.min(r.bottom-bas,r.top-haut);
    // fiche sortie à gauche (ou sous le panneau, sur ordinateur) ou à droite, par exemple pour une station près du bord de l'écran
    var sd = !MOBILE && document.getElementById("side"), sr = sd ? sd.getBoundingClientRect() : null;
    var gauche = sr && sr.width>0 && sr.right>m.left ? sr.right+8 : m.left+8, droite = m.right-8;
    if(r.width<droite-gauche){ if(r.left<gauche) dx = r.left-gauche; else if(r.right>droite) dx = r.right-droite; }
    if(Math.abs(dy)>2 || Math.abs(dx)>2) map.panBy([dx,dy],{duration:250});
  });
}
function lib(q){ return CLASSES[q] ? CLASSES[q].lib : "—"; }
function onClick(e){
  if(LIEUX_TRAJET && TRAJ.trace){ trajetPoint(e); return; }                                        // tracé d'un trajet : le clic place un point, sans fiche
  if(staVisible() && map.getLayer("stations")){ var b = 6, f = map.queryRenderedFeatures([[e.point.x-b,e.point.y-b],[e.point.x+b,e.point.y+b]],{layers:["stations"]}); if(f.length && staFiche(f[0].properties.code,e.lngLat)) return; }
  geoPopup(e);
}


/* ---------- Recherche d'une commune ou d'une adresse (géocodage de la Géoplateforme) ---------- */
var marker = null, searchT = null, searchN = 0, lastRes = [];
function showResults(items,msg){
  var ul = document.getElementById("results"); ul.innerHTML = "";
  lastRes = items || [];
  if(msg){ var li = document.createElement("li"); li.className = "msg"; li.textContent = msg; ul.appendChild(li); return; }
  lastRes.forEach(function(f,i){
    var li = document.createElement("li"), p = f.properties || {};
    li.innerHTML = esc(p.label||p.name||"")+(p.context?"<small>"+esc(p.context)+"</small>":"");
    li.addEventListener("click",function(){ pick(i); });
    ul.appendChild(li);
  });
}
/* Ma position (depuis le 5 décembre) : la position est demandée au navigateur au clic seulement, et ne quitte pas la page ;
   la carte s'y place et ouvre la fiche du point (courbe de la journée comprise) */
function maPosition(){
  var b = document.getElementById("maPos");
  if(!navigator.geolocation){ showResults([],"Localisation indisponible dans ce navigateur"); return; }
  b.classList.add("cours"); b.disabled = true;
  navigator.geolocation.getCurrentPosition(function(pos){
    b.classList.remove("cours"); b.disabled = false;
    var c = [pos.coords.longitude,pos.coords.latitude];
    showResults([]); if(MOBILE) tiroir(false);
    if(marker) marker.remove();
    marker = new maplibregl.Marker({color:"#72acdb"}).setLngLat(c).addTo(map);
    var ouvrir = function(){ var pt = map.project(c); onClick({lngLat:{lng:c[0],lat:c[1]},point:pt}); if(!popup) showResults([],"Pas d'indice calculé à votre position (hors du territoire couvert ?)"); };
    map.flyTo({center:c,zoom:Math.max(map.getZoom(),13),speed:1.6});
    map.once("moveend",function(){ var fait = false, go = function(){ if(fait) return; fait = true; ouvrir(); }; map.once("idle",go); setTimeout(go,4000); });
  },function(err){
    b.classList.remove("cours"); b.disabled = false;
    showResults([],err && err.code===1 ? "Localisation refusée : autorisez-la dans le navigateur pour utiliser « Ma position »" : "Position introuvable pour le moment");
  },{enableHighAccuracy:false,timeout:10000,maximumAge:300000});
}
document.getElementById("maPos").addEventListener("click",maPosition);
function pick(i){
  var f = lastRes[i]; if(!f || !f.geometry) return;
  var c = f.geometry.coordinates, t = (f.properties||{}).type;
  var z = t==="housenumber" ? 16 : t==="street" ? 15 : t==="locality" ? 14 : 12.4;
  if(marker) marker.remove();
  marker = new maplibregl.Marker({color:"#ffffff"}).setLngLat(c).addTo(map);
  map.flyTo({center:c,zoom:z,speed:1.5});
  document.getElementById("search").value = (f.properties||{}).label || "";
  showResults([]);
}
function runSearch(q){
  var n = ++searchN;
  fetch(GEOCODE+"?q="+encodeURIComponent(q)+"&limit=6").then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
    .then(function(j){ if(n!==searchN) return; var f = (j && j.features) || []; if(f.length) showResults(f); else showResults([],"Aucun résultat"); })
    .catch(function(){ if(n===searchN) showResults([],"Recherche indisponible depuis ce poste"); });
}
document.getElementById("search").addEventListener("input",function(){
  var q = this.value.trim(); clearTimeout(searchT);
  if(q.length<3){ searchN++; showResults([]); return; }
  searchT = setTimeout(function(){ runSearch(q); },350);
});
document.getElementById("search").addEventListener("keydown",function(e){
  if(e.key==="Enter"){ e.preventDefault(); if(lastRes.length) pick(0); else if(this.value.trim().length>=3){ clearTimeout(searchT); runSearch(this.value.trim()); } }
  if(e.key==="Escape"){ showResults([]); }
});


/* ---------- Volets : méthodologie (cahier des charges et note méthodologique), performances, sources ---------- */
document.querySelectorAll("#methodo .sommaire a").forEach(function(a){ a.addEventListener("click",function(e){ e.preventDefault(); var c = document.getElementById(a.getAttribute("data-cible")); if(c){ document.getElementById("methodo").classList.add("plein"); c.scrollIntoView({behavior:"smooth",block:"start"}); } }); });
[["accueil","accBtn"],["methodo","methBtn"],["perf","perfBtn"],["sources","srcBtn"]].forEach(function(v){
  var box = document.getElementById(v[0]), btn = document.getElementById(v[1]), close = box.querySelector(".sheetClose");
  function show(on){ box.classList.toggle("on",on); if(on){ box.scrollTop = 0; close.focus(); if(v[0]==="perf") perfOuvrir(); if(v[0]==="sources") srcAfficher(); }
    else { if(v[0]==="accueil") try{ localStorage.setItem("iatmo-accueil","vu"); }catch(e){} if(!MOBILE) btn.focus(); } }
  btn.addEventListener("click",function(){ show(true); });
  close.addEventListener("click",function(){ show(false); });
  box.addEventListener("click",function(e){ if(e.target===box) show(false); });
  document.addEventListener("keydown",function(e){ if(e.key==="Escape" && box.classList.contains("on")) show(false); });
});
/* Présentation : ouverte d'elle-même à la première visite (mémoire du navigateur), rouverte par le bouton « Présentation » */
document.getElementById("accGo").addEventListener("click",function(){ document.querySelector("#accueil .sheetClose").click(); });
document.getElementById("accMeth").addEventListener("click",function(){ document.querySelector("#accueil .sheetClose").click(); document.getElementById("methBtn").click(); });
(function(){ var vu = null; try{ vu = localStorage.getItem("iatmo-accueil"); }catch(e){}
  if(!vu && !INTEGRE) document.getElementById("accueil").classList.add("on"); })();
