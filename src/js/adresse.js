/* src/js/adresse.js */
/* Vue inscrite dans l'adresse de la page (après #), pour envoyer un lien qui rouvre la même vue */
function lireAdresse(){ var o = {}; location.hash.replace(/^#/,"").split("&").forEach(function(kv){ var i = kv.indexOf("="); if(i>0) o[kv.slice(0,i)] = decodeURIComponent(kv.slice(i+1)); }); return o; }
var ADR = lireAdresse(), ADR_GEOH = null, ADR_JOUR = null, ADR_FICHE = null, ADR_REJEU = null, adrT = 0;
// Téléphone (depuis le 21 décembre) : hors lien partagé vers une fiche, la page s'ouvre toujours sur la métropole entière et sans option cochée ;
// la vue (c=, z=) et les options (g=25, vj=1, st=1) gardées dans l'adresse ne sont reprises que sur ordinateur ou dans la carte intégrée
var TEL_DEFAUT = MOBILE && !INTEGRE && !ADR.f && !ADR.s;
function adresseParams(c,z,sansHeure){
  var o = ["p="+state.pol,"z="+z.toFixed(2),"c="+c.lng.toFixed(4)+","+c.lat.toFixed(4)];
  if(geoHour() && !sansHeure && !INTEGRE) o.push("h="+(+geoHour().slice(11,13)), "j="+geoHour().slice(0,10).replace(/\//g,"-"));
  if(state.day && !sansHeure && !INTEGRE) o.push("jr="+state.day);              // demain ou après-demain (la carte intégrée suit toujours l'heure du moment)
  if(GEO.rejeu && !INTEGRE) o.push("r="+GEO.rejeu.jour);                          // journée passée rejouée
  if(state.g25) o.push("g=25");
  if(state.vj) o.push("vj=1");                                                   // vue journée
  if(STA.on) o.push("st=1");
  return o;
}
function majAdresse(){
  clearTimeout(adrT);
  adrT = setTimeout(function(){
    if(typeof map==="undefined" || !map.loaded) return;
    try{ history.replaceState(null,"",location.pathname+location.search+"#"+adresseParams(map.getCenter(),map.getZoom()).join("&")); }catch(e){}
    integrerCode();
  },300);
}
function appliquerAdresse(){
  var a = ADR, nav = null; try{ nav = performance.getEntriesByType("navigation")[0]; }catch(e){}
  var recharge = !!(nav && nav.type==="reload");
  if(a.p==="idx" || /^[0-4]$/.test(a.p||"")){ state.pol = a.p; press("segPol",a.p); }
  if(/^\d{1,2}$/.test(a.h||"")){
    // Geod'air : l'heure d'un lien n'est reprise que s'il porte aussi la date (j=) et qu'il ne s'agit pas d'un simple rechargement de la page,
    // sinon la carte s'ouvre sur la dernière heure bien renseignée (une heure gardée dans l'adresse masquait les heures publiées depuis)
    if(/^\d{4}-\d{2}-\d{2}$/.test(a.j||"") && !recharge && !INTEGRE) ADR_GEOH = {h:+a.h,j:a.j.replace(/-/g,"/")}; }
  if(/^[12]$/.test(a.jr||"") && !recharge && !INTEGRE) ADR_JOUR = +a.jr;                     // lien vers demain ou après-demain
  if(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(a.f||"")){ var ff = a.f.split(",").map(Number); ADR_FICHE = {ll:{lng:ff[0],lat:ff[1]}}; }   // lien partagé depuis une fiche
  else if(/^[A-Za-z0-9_-]{3,16}$/.test(a.s||"")) ADR_FICHE = {s:a.s};
  if(/^\d{4}-\d{2}-\d{2}$/.test(a.r||"") && !INTEGRE && REJEU_ON){ ADR_REJEU = a.r; rejeuAttendre(); }   // lien vers une journée rejouée (l'heure j=, h= suit)
  if(ADR_JOUR || ADR_FICHE) adresseSuite();
  if(a.g==="25" && !TEL_DEFAUT){ state.g25 = true; document.getElementById("g25Toggle").checked = true; }
  if(a.vj==="1" && !TEL_DEFAUT){ state.vj = true; document.getElementById("jourToggle").checked = true; }
  if(a.st==="1" && !TEL_DEFAUT){ document.getElementById("geoSta").checked = true; STA.lien = true; }
  if(a.c && a.z && !TEL_DEFAUT){ var cc = a.c.split(",").map(Number), zz = +a.z; if(isFinite(cc[0]) && isFinite(cc[1]) && isFinite(zz)) map.jumpTo({center:cc,zoom:zz}); }
}
/* Suite d'un lien partagé (depuis le 14 décembre) : passage à demain ou après-demain dès que la prévision est lue, puis ouverture de la
   fiche du point (f=lon,lat) ou de la station (s=code) une fois la grille de l'heure affichée. Abandon après 45 s, ou si une fiche est
   déjà ouverte. */
function adresseSuite(){
  var t0 = Date.now(), iv = setInterval(function(){
    if(Date.now()-t0>45000){ clearInterval(iv); if(ADR_JOUR){ ADR_JOUR = null; ADR_GEOH = null; } ADR_FICHE = null; return; }
    if(ADR_REJEU || REJEU.busy) return;                                         // journée rejouée : fiche ouverte une fois l'archive lue
    if(!GEO.stations || GEO.sim) return;
    if(ADR_JOUR){
      if(!(ADR_JOUR===1 ? !!(PREVH && PREVH.lendemain) : apresDispo())) return;
      var jr = ADR_JOUR; ADR_JOUR = null; if(state.day!==jr) selectDay(jr);
      return;
    }
    if(!ADR_FICHE || popup){ ADR_FICHE = null; clearInterval(iv); return; }
    if(!GEO.grid || GEO.grid.hk!==geoHour() || !map.loaded() || map.isMoving() || !map.areTilesLoaded()) return;
    var F = ADR_FICHE;
    if(F.s){
      var st = (GEO.stations||[]).filter(function(x){ return x.code===F.s; })[0];
      ADR_FICHE = null; clearInterval(iv); if(st) staFiche(st.code,{lng:st.lon,lat:st.lat}); return;
    }
    var ll = new maplibregl.LngLat(F.ll.lng,F.ll.lat), pt = map.project(ll);
    if(!map.queryRenderedFeatures(pt,{layers:["commune-fill"]}).length) return;     // communes pas encore affichées
    ADR_FICHE = null; clearInterval(iv); geoPopup({lngLat:ll, point:pt});
  },500);
}
/* Bouton « Partager » des fiches : partage du téléphone, sinon lien copié ; le lien rouvre la fiche, à la même heure et au même jour */
function lienPartage(ll,o){
  var ps = adresseParams(ll,Math.max(map.getZoom(),o.s ? 9 : 11));
  if(o.s && ps.indexOf("st=1")<0) ps.push("st=1");
  ps.push(o.s ? "s="+encodeURIComponent(o.s) : "f="+ll.lng.toFixed(5)+","+ll.lat.toFixed(5));
  return location.href.split("#")[0].split("?")[0]+"#"+ps.join("&");
}
function partager(b,lien,texte){
  var dit = function(t){ b.textContent = t; clearTimeout(b.__t); b.__t = setTimeout(function(){ b.textContent = "Partager"; },2500); };
  var montrer = function(){                                                     // copie impossible : lien sélectionné, à copier soi-même
    var z = b.parentNode.querySelector(".ppLien");
    if(!z){ z = document.createElement("input"); z.className = "ppLien"; z.readOnly = true; z.setAttribute("aria-label","Lien à copier"); b.parentNode.appendChild(z); }
    z.value = lien; z.focus(); z.select(); dit("Lien à copier");
  };
  var copier = function(){
    if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(lien).then(function(){ dit("Lien copié ✓"); },montrer);
    else montrer();
  };
  if(MOBILE && navigator.share){ navigator.share({title:"Quel Air", text:texte, url:lien}).catch(function(e){ if(!e || e.name!=="AbortError") copier(); }); return; }
  copier();
}
function ficheBoutonPartage(){
  return '<div class="ppAct">'+(INTEGRE || !LIEUX_TRAJET ? "" : '<button type="button" class="ppLieu" title="Enregistrer ce lieu dans « Mes lieux » (dans ce navigateur)">☆ Mes lieux</button>')+'<button type="button" class="ppPart" title="'+(MOBILE ? "Partager un lien qui rouvre cette fiche, à cette heure" : "Copier un lien qui rouvre cette fiche, à cette heure")+'">Partager</button></div>';
}
function ficheBrancherPartage(ll,o){
  var el = popup && popup.getElement(), b = el && el.querySelector(".ppPart"); if(!b) return;
  b.addEventListener("click",function(){ partager(b,lienPartage(ll,o),o.texte); });
  var bl = el.querySelector(".ppLieu"); if(bl){ var t3 = el.querySelector(".pp>h3"); lieuBouton(bl,ll,t3 ? t3.textContent : "Lieu"); }
}
