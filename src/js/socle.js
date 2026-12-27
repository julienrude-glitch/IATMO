<!-- src/js/socle.js -->
<script src="maplibre-gl-4.7.1.js"></script>
<script>
(function(){
"use strict";
if(typeof maplibregl==="undefined"){                                         // bibliothèque cartographique non chargée (fichier absent ou réseau coupé)
  var ch = document.getElementById("chargeur"); if(ch) ch.style.display = "none";
  document.body.insertAdjacentHTML("beforeend","<div style='position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b1420;color:#e8eef5;font:16px/1.5 system-ui,sans-serif;padding:24px;text-align:center;z-index:99'><p>La bibliothèque cartographique n'a pas pu être chargée.<br>Rechargez la page ; si le problème persiste, vérifiez votre connexion.</p></div>");
  return;
}

/* ================= Téléchargements anticipés =================
   Les copies GitHub nécessaires à la première carte sont demandées dès l'ouverture, en même temps que le fond de carte ;
   elles ne sont lues et calculées qu'après le premier affichage, comme avant : les fonctions de lecture reprennent la réponse
   déjà reçue (fetchPre). Fichiers lourds (relief, AROME) en priorité basse ; réponses non reprises oubliées au bout d'une minute. */
var PRE = {};
function preDemander(u,o){ if(PRE[u]) return PRE[u]; var p = fetch(u,o||{}); PRE[u] = p; p.catch(function(){}); return p; }
function fetchPre(u,o){
  var p = PRE[u]; if(!p) return fetch(u,o); delete PRE[u];
  p = p.then(null,function(){ return fetch(u,o); });                             // échec du téléchargement anticipé : nouvelle demande
  var sig = o && o.signal; if(!sig) return p;
  return new Promise(function(res,rej){
    var stop = function(){ rej(new DOMException("Délai dépassé","AbortError")); };
    if(sig.aborted){ stop(); return; } sig.addEventListener("abort",stop); p.then(res,rej); });
}
function prechargement(){
  try{
    var ns = {cache:"no-store"}, bas = {priority:"low"}, nsBas = {cache:"no-store",priority:"low"}, jours = [parisDate(0),parisDate(-1)];
    preDemander(E2_COPIE+"etat.json",ns).then(function(r){ return r.ok ? r.clone().json() : null; }).then(function(j){
      if(j && j.compacts) jours.forEach(function(d){ if(j.compacts[d]) preDemander(E2_COPIE+j.compacts[d],ns); }); }).catch(function(){});
    preDemander(CALH_URL,ns); preDemander(TRAF_URL,ns); preDemander(TMJA_URL);
    preDemander(AROME_URL+"meteo.json",ns).then(function(r){ return r.ok ? r.clone().json() : null; }).then(function(m){
      if(m && m.grille) aromeFichiers(m,[parisDate(0),parisDate(1)]).forEach(function(f){ preDemander(AROME_URL+f,nsBas); }); }).catch(function(){});
    preDemander(RELIEF_URL+"relief_001.bin.gz",bas); preDemander(RELIEF_URL+"relief_005.bin.gz",bas);
    setTimeout(function(){ PRE = {}; },60000);
  }catch(e){}
}

/* ================= Référentiels ================= */
// Six classes de qualité de l'air, de « Bon » à « Extrêmement mauvais » : libellés et couleurs
var CLASSES = {
  1:{lib:"Bon",                 col:"#50F0E6"},
  2:{lib:"Moyen",               col:"#50CCAA"},
  3:{lib:"Dégradé",             col:"#F0E641"},
  4:{lib:"Mauvais",             col:"#FF5050"},
  5:{lib:"Très mauvais",        col:"#960032"},
  6:{lib:"Extrêmement mauvais", col:"#872181"}
};
var POL = [["code_no2","NO₂"],["code_o3","O₃"],["code_pm10","PM₁₀"],["code_pm25","PM₂,₅"],["code_so2","SO₂"]];
// Réglages de la méthode, communs à la page et à historique.py : une seule source, src/donnees/reglages.json (inséré ici par assembler.py)
var REGLAGES = DONNEE("src/donnees/reglages.json");
var REG_POL = ["NO2","O3","PM10","PM25","SO2"];                                  // même ordre que POL
function regListe(o){ return REG_POL.map(function(p){ return o[p]; }); }         // {NO2:…} → liste dans l'ordre de POL
function regNumeros(l){ return l.map(function(p){ return REG_POL.indexOf(p); }); }   // ["O3"] → [1]
function regVrai(l){ var r = {}; regNumeros(l).forEach(function(i){ r[i] = true; }); return r; }   // ["O3"] → {1:true}
// Bornes hautes des classes 1 à 5, en µg/m³ (ordre : NO2, O3, PM10, PM2,5, SO2)
var GRILLE_2020 = regListe(REGLAGES.grille_2020);
// Indice européen de l'AEE, grille révisée en 2025 (valeurs horaires)
var GRILLE_AEE  = regListe(REGLAGES.grille_aee);
// Effet du trafic sur chaque polluant dans la simulation (signe et intensité)
// (les rapports trafic / fond appliqués près des axes sont définis plus bas : RATIO_TRAFIC)


var GEOCODE = "https://data.geopf.fr/geocodage/search";
var IA_ZOOM = 12, R = 6378137;
var MOBILE = document.body.classList.contains("m");
// Carte intégrable dans un autre site (?integre=1, depuis le 14 décembre) ; ?integre=1&fixe=1 : ni déplacement ni zoom
var INTEGRE = document.body.classList.contains("integre"), FIXE = INTEGRE && /[?&]fixe=1(&|$)/.test(location.search);
var LIEUX_TRAJET = false;   // « Mes lieux » et « Mon trajet » masqués et désactivés (24/12/2026) ; le code et les lieux et trajets gardés par le navigateur restent, true les rétablit
var GRILLE_TELE = false;    // « Télécharger la grille » masqué et désactivé (24/12/2026) ; le code reste, true le rétablit
var REJEU_ON = false;       // « Rejouer une journée » masqué et désactivé (24/12/2026), liens r= compris ; le code reste, true le rétablit
var LARG_PAN = (function(){ var w = 480; try{ var v = parseInt(localStorage.getItem("qa_largeur_panneau"),10); if(v>=360 && v<=720) w = v; }catch(e){} return w; })();   // largeur du panneau réglée par l'utilisateur (12/12/2026)
if(!MOBILE) document.documentElement.style.setProperty("--sideW", LARG_PAN+"px");
var PAD = INTEGRE ? {top:12,bottom:70,left:12,right:12} : MOBILE ? {top:160,bottom:110,left:10,right:10} : {top:68,bottom:20,left:LARG_PAN-6,right:170};   // panneau à gauche (480 px par défaut, réglable), vignettes des DROM à droite ; en haut, marge sous le bandeau « Quel Air — fond krigé… » (bas à 47 px sur ordinateur, 149 px sur smartphone), pour que le nord de la métropole ne soit pas masqué (23/12/2026)
var DROM = [["972","Martinique",[-61.25,14.37,-60.78,14.9]],["971","Guadeloupe",[-61.85,15.8,-60.95,16.55]],
  ["974","La Réunion",[55.2,-21.42,55.85,-20.85]],["973","Guyane",[-54.7,2.1,-51.5,5.8]],["976","Mayotte",[44.98,-13.03,45.32,-12.62]]];

var state = {
  mode:"loading", day:0, dates:[],
  g25:false, vj:false, geoI:null, pol:"idx", opacity:.6
};

/* ================= Chronométrage de la page (onglet Évaluation) =================
   Chargements : début et fin depuis l'ouverture de la page ; calculs : nombre, durée totale, moyenne, maximum. */
var PERFT = {evts:[], calc:{}};
function tLoad(nom,t0,ok){ PERFT.evts.push({nom:nom,t0:t0,t1:performance.now(),ok:ok!==false}); }
function tCalc(nom,ms){ var c = PERFT.calc[nom] || (PERFT.calc[nom] = {n:0,tot:0,max:0,last:0}); c.n++; c.tot += ms; c.last = ms; if(ms>c.max) c.max = ms; }
function chronoP(nom,f){ return function(){ var t0 = performance.now(), r = f.apply(this,arguments);
  if(r && r.then) r.then(function(v){ tLoad(nom,t0,v!==false); },function(){ tLoad(nom,t0,false); }); else tLoad(nom,t0,true); return r; }; }
function chronoF(nom,f,si){ return function(){ var t0 = performance.now(), r = f.apply(this,arguments), ms = performance.now()-t0; if(!si || si(ms)) tCalc(nom,ms); return r; }; }
/* ================= Utilitaires ================= */
function parisDate(offset){
  var p = new Intl.DateTimeFormat("fr-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()).split("-");
  return new Date(Date.UTC(+p[0],+p[1]-1,+p[2]+offset)).toISOString().slice(0,10);
}
function frDate(iso){ var a = iso.split("-"); return a[2]+"/"+a[1]+"/"+a[0]; }
function mx(lon){ return R*lon*Math.PI/180; }
function my(lat){ return R*Math.log(Math.tan(Math.PI/4+lat*Math.PI/360)); }
function lonOf(x){ return x/R*180/Math.PI; }
function latOf(y){ return (2*Math.atan(Math.exp(y/R))-Math.PI/2)*180/Math.PI; }
function hash2(i,j){ var h = Math.sin(i*127.1+j*311.7)*43758.5453; return h-Math.floor(h); }
function smooth(t){ return t*t*(3-2*t); }
function noise(x,y){
  var i=Math.floor(x), j=Math.floor(y), u=smooth(x-i), v=smooth(y-j);
  return (hash2(i,j)*(1-u)+hash2(i+1,j)*u)*(1-v)+(hash2(i,j+1)*(1-u)+hash2(i+1,j+1)*u)*v;
}
function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
function gauss(h,m,sd){ var d=Math.abs(h-m); if(d>12) d=24-d; return Math.exp(-d*d/(2*sd*sd)); }
function rgb(hex){ var n=parseInt(hex.slice(1),16); return [(n>>16)&255,(n>>8)&255,n&255]; }

/* ================= Classe affichée d'une commune ================= */
// Sous-indices du jour : ceux du flux, sinon reconstitués à partir de l'indice global
// Profils horaires types des concentrations (stations fictives de démonstration, quand les mesures ne sont pas lues)
function profil(p,h){
  if(p===0) return 0.35+0.65*Math.max(gauss(h,8,2),0.92*gauss(h,19,2.4));
  if(p===1) return 0.4+0.6*gauss(h,15,3.5);
  if(p===4) return 0.85+0.15*gauss(h,11,4);
  return 0.8+0.45*Math.max(gauss(h,8,2.5),gauss(h,20,3));
}
/* Décalage horaire des DROM (heure locale des fiches Geod'air) ; dernière heure bien renseignée des mesures du jour */
var MESFIN = {v:-1, der:null}, DEC_DROM = {"971":-4,"972":-4,"973":-3,"974":4,"976":3};
function mesuresFin(){                         // dernière heure suffisamment renseignée des mesures du jour (clé « AAAA/MM/JJ HH », heure de Paris)
  if(MESFIN.v!==GEO.version){
    MESFIN = {v:GEO.version, der:null};
    var HM = GEO.hoursMes || GEO.hoursUse;                                  // heures mesurées (hors prévision du lendemain)
    if(GEO.stations && !GEO.sim && HM && GEO.countsUse){
      var mx0 = 0, k; for(k in GEO.countsUse) if(GEO.countsUse[k]>mx0) mx0 = GEO.countsUse[k];
      for(var j=HM.length-1;j>=0;j--) if(GEO.countsUse[HM[j]]>=0.4*mx0){ MESFIN.der = HM[j]; break; }
    }
  }
  return MESFIN.der;
}
