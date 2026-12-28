/* src/js/comparaison_legende.js */
/* Classe d'un point, calculée en concentration.
   Base : concentration représentative du sous-indice de la commune (C). Fond : C × m(u), m ≤ 1 hors règle « libre ».
   Trafic : × (1 + (R − 1) · T̂), R = rapport proximité trafic / fond urbain du bilan 2024 (NO₂ 1,9 ; PM10 et PM2,5 1,3), T̂ = min(1, T).
   Règle « p90 » : m = 1 sur 10 % de la surface, donc au moins 10 % des points sont à la classe de la commune.
   Règle « max » : identique, mais la concentration est plafonnée à C. « libre » : m centré sur 1, sans plafond. */
function bilin(a,nx,ny,gx,gy){
  var i=Math.floor(gx), j=Math.floor(gy), u=gx-i, v=gy-j;
  var i0=i<0?0:i>nx-1?nx-1:i, i1=i+1<0?0:i+1>nx-1?nx-1:i+1, j0=j<0?0:j>ny-1?ny-1:j, j1=j+1<0?0:j+1>ny-1?ny-1:j+1;
  return (a[j0*nx+i0]*(1-u)+a[j0*nx+i1]*u)*(1-v)+(a[j1*nx+i0]*(1-u)+a[j1*nx+i1]*u)*v;
}
var canvas = document.createElement("canvas");
function setStatus(kind,title,txt){
  var el = document.getElementById("status");
  el.className = "status"+(kind==="ok"?" ok":kind==="sim"?" sim":"");
  el.querySelector("b").textContent = title;
  var tx = document.getElementById("statusTxt"); tx.innerHTML = txt||""; tx.style.display = txt ? "" : "none";
  var ms = document.getElementById("mstatus"); ms.textContent = title; ms.className = kind==="ok"?"ok":kind==="sim"?"sim":"";
}
var COURTS = {1:"Bon",2:"Moyen",3:"Dégradé",4:"Mauvais",5:"Très mauv.",6:"Extr. mauv."};
function buildLegend(){
  document.getElementById("mleg").innerHTML = Object.keys(CLASSES).map(function(k){
    return '<div data-q="'+k+'" role="button" tabindex="0" aria-pressed="false"><i style="background:'+CLASSES[k].col+'"></i>'+COURTS[k]+'</div>'; }).join("");
  var p = state.pol==="idx" ? -1 : +state.pol, aee = state.g25, g = p>=0 ? (aee ? GRILLE_AEE : GRILLE_2020)[p] : null;
  var stat = jourActif() ? "maximum horaire de la journée" : "valeur horaire";
  var fr = function(v){ return v.toLocaleString("fr-FR"); };
  var seuil = function(k){ k = +k; return k===1 ? "≤ "+fr(g[0]) : k===6 ? "> "+fr(g[4]) : fr(g[k-2])+" – "+fr(g[k-1]); };
  document.getElementById("legend").innerHTML = (g ? "<li class='leg-t'>"+POL[p][1]+" en µg/m³ · "+(aee ? "grille européenne 2025" : "grille 2020")+", "+stat+"</li>" : "")+
    Object.keys(CLASSES).map(function(k){
      return '<li data-q="'+k+'" role="button" tabindex="0" aria-pressed="false" title="Ne montrer que cette classe sur la carte (clic de nouveau : tout réafficher)"><span class="sw" style="background:'+CLASSES[k].col+'"></span>'+CLASSES[k].lib+(g ? "<small>"+seuil(k)+"</small>" : "")+'</li>'; }).join("");
  legMaj();
}
/* ---------- Deux heures côte à côte (depuis le 22/12/2026) ----------
   Bouton ⇆ à côté de l'animation (ordinateur, vue horaire) : un rideau vertical partage la carte ; à gauche, l'heure du curseur, à droite
   une autre heure de la journée affichée (aujourd'hui, demain ou journée rejouée), choisie sous le curseur. La seconde heure est calculée
   exactement comme la carte (fils de calcul, ou dans la page), rangée dans la réserve de l'animation, peinte dans geoCanvasB avec les
   facteurs de son heure, puis les deux images sont assemblées colonne par colonne dans le canevas « geoA » (celui de l'animation, libre
   pendant la comparaison) : déplacer le rideau ne recalcule rien. L'animation, la vue journée et « Après-demain » arrêtent la comparaison. */
function cmpBornes(){                                          // zone de la carte hors panneau (coordonnées dans le conteneur de la carte)
  var m = map.getContainer().getBoundingClientRect(), sd = !MOBILE && document.getElementById("side"), sr = sd ? sd.getBoundingClientRect() : null;
  var g = sr && sr.width>0 && sr.right>m.left ? sr.right-m.left : 0; return {g:g, d:m.width, h:m.height};
}
/* Pire heure de la journée dans la zone affichée (depuis le 22/12/2026, heure comparée par défaut) : pour chaque heure de la journée,
   moyenne, sur les stations de fond de la zone affichée (au moins 5, sinon les 10 plus proches du centre), de la position de chaque
   station dans la grille de l'indice (polluant le plus haut, ou polluant affiché ; valeur mesurée, ou prévue pour une heure de
   prévision ; stations écartées du krigeage exclues) ; la plus haute moyenne donne la pire heure (3 stations au moins pour une heure).
   Calcul immédiat, refait quand la carte bouge ou que le polluant change. */
function cmpPos(p,v){ var cq = classeG(p,v), g = grilleIATMO()[p], lo = cq>1 ? g[cq-2] : 0, hi = cq<6 ? g[cq-1] : lo+(g[4]-g[3]); return cq-1+Math.min(1,Math.max(0,(v-lo)/(hi-lo))); }
function cmpPire(){
  var HS = GEO.hoursUse || []; if(!HS.length || !GEO.stations || !map) return null;
  var b = map.getBounds(), c = map.getCenter(), sel = state.pol==="idx" ? -1 : +state.pol, kc = Math.cos(c.lat*Math.PI/180);
  var base = GEO.stations.filter(function(s){ return isFinite(s.lon) && isFinite(s.lat); });
  var dans = base.filter(function(s){ return b.contains([s.lon,s.lat]); }), proches = dans.length<5;
  if(proches){ var d2 = function(s){ var dx = (s.lon-c.lng)*kc, dy = s.lat-c.lat; return dx*dx+dy*dy; }; dans = base.slice().sort(function(a,z){ return d2(a)-d2(z); }).slice(0,10); }
  var codes = {}; dans.forEach(function(s){ codes[s.code] = 1; });
  var best = null;
  HS.forEach(function(hk,i){
    var som = 0, n = 0;
    base.forEach(function(s0){
      if(!codes[s0.code]) return; var hh = s0.dom==="metro" ? hk : domHour(s0.dom,hk), s = hh ? staSource(s0,hh) : null, v = s && s.h[hh]; if(!v) return;
      var u = -1; for(var p=0;p<5;p++){ if((sel>=0 && p!==sel) || v[p]==null || ecarteKrig(s,p)) continue; u = Math.max(u,cmpPos(p,v[p])); }
      if(u>=0){ som += u; n++; }
    });
    if(n>=3 && (!best || som/n>best.u)) best = {i:i, u:som/n, n:n};
  });
  if(best){ best.proches = proches; best.nst = dans.length; }
  return best;
}
function cmpX(){ var B = cmpBornes(); return Math.round(B.g+Math.max(0.04,Math.min(0.96,CMP.f))*(B.d-B.g)); }
function staSource(s,hk){                          // la station, ou sa copie aux valeurs prévues si hk est une heure prévue sur son territoire
  var L = s.dom==="metro" ? (estPrev(hk) ? GEO.prevSt : null) : prevDom(s.dom,hk) ? GEO.domPrev[s.dom].st : null; if(!L) return s;
  if(!L.__ix){ var ix = {}; L.forEach(function(a){ ix[a.code] = a; }); L.__ix = ix; } return L.__ix[s.code] || null;
}
function cmpHeureTxt(hk){ return hk ? (+hk.slice(11,13))+" h"+(estPrev(hk) ? " (prévision)" : "") : "—"; }
function cmpUi(){
  var b = document.getElementById("geoCmp"), row = document.getElementById("cmpRow"), info = document.getElementById("cmpInfo"), s = document.getElementById("cmpHeure"); if(!b) return;
  var HS = GEO.hoursUse || [], dispo = !MOBILE && !INTEGRE && !GEO.prevApres && !jourActif() && HS.length>1;
  b.hidden = !dispo; if(!dispo && CMP.on) cmpFin();
  b.setAttribute("aria-pressed",CMP.on ? "true" : "false"); row.hidden = !CMP.on; info.hidden = !CMP.on;
  if(!CMP.on) return;
  if(CMP.i>=HS.length) CMP.i = HS.length-1;
  var P = CMP.pire, pi = P ? P.i : -1;
  var sig = HS.join()+"|"+Object.keys(GEO.prevSet||{}).length+"|"+pi;
  if(CMP.opts!==sig){ CMP.opts = sig; s.innerHTML = '<option value="auto">'+(P ? "Pire heure du jour : "+esc(cmpHeureTxt(HS[pi])) : "Pire heure du jour")+'</option>'+
    HS.map(function(hk,i){ return '<option value="'+i+'">'+esc(cmpHeureTxt(hk))+(i===pi ? " · pire heure" : "")+'</option>'; }).join(""); }
  s.value = CMP.auto ? "auto" : String(CMP.i);
  var dTxt = CMP.auto && P && CMP.i===pi ? "pire heure du jour" : "comparée";
  if(CMP.i===(state.geoI||0)) dTxt += " (= curseur)";
  info.innerHTML = "À gauche du rideau, l'heure du curseur ; à droite, "+(CMP.auto ? (P ? "la pire heure de la journée dans la zone affichée, <b>"+esc(cmpHeureTxt(HS[pi]))+"</b> : moyenne la plus haute dans la grille de l'indice"+(state.pol==="idx" ? "" : " pour ce polluant")+", sur "+P.n+" stations de fond"+(P.proches ? " (les plus proches du centre)" : " de la zone") : "la pire heure de la journée (pas assez de stations : 0 h)") : "l'heure choisie ici")+". Faites glisser le rideau ; la fiche au clic donne l'heure du curseur.";
  if(CMP.el){ CMP.el.querySelector(".cmpG").innerHTML = "<b>"+esc(cmpHeureTxt(geoHour()))+"</b> · curseur"; CMP.el.querySelector(".cmpD").innerHTML = "<b>"+esc(cmpHeureTxt(HS[CMP.i]))+"</b> · "+esc(dTxt);
    CMP.el.style.left = cmpX()+"px"; CMP.el.querySelector(".cmpPoignee").setAttribute("aria-valuenow",String(Math.round(100*CMP.f))); }
}
function cmpRideau(){                                           // rideau posé sur la carte, déplacé à la souris, au doigt ou au clavier
  if(CMP.el) return CMP.el;
  var el = CMP.el = document.createElement("div"); el.id = "cmpRideau"; el.hidden = true;
  el.innerHTML = '<div class="cmpTrait"></div><div class="cmpPoignee" role="slider" tabindex="0" aria-label="Rideau de comparaison des deux heures" aria-valuemin="0" aria-valuemax="100" title="Glisser pour déplacer le rideau">⇆</div><div class="cmpEt cmpG"></div><div class="cmpEt cmpD"></div>';
  map.getContainer().appendChild(el);
  var poser = function(x){ var B = cmpBornes(); CMP.f = Math.max(0.04,Math.min(0.96,(x-B.g)/Math.max(1,B.d-B.g))); el.style.left = cmpX()+"px"; cmpComposerBientot(); };
  [el.querySelector(".cmpTrait"),el.querySelector(".cmpPoignee")].forEach(function(t){
    t.addEventListener("pointerdown",function(ev){
      if(ev.button!==0) return; ev.preventDefault(); ev.stopPropagation();
      var m = map.getContainer().getBoundingClientRect(); try{ t.setPointerCapture(ev.pointerId); }catch(e){}
      document.body.classList.add("cmpGlisse");
      var mv = function(e){ poser(e.clientX-m.left); }, up = function(){ document.body.classList.remove("cmpGlisse"); t.removeEventListener("pointermove",mv); t.removeEventListener("pointerup",up); t.removeEventListener("pointercancel",up); cmpUi(); };
      t.addEventListener("pointermove",mv); t.addEventListener("pointerup",up); t.addEventListener("pointercancel",up);
    });
  });
  el.querySelector(".cmpPoignee").addEventListener("keydown",function(e){
    var d = e.key==="ArrowLeft" ? -0.02 : e.key==="ArrowRight" ? 0.02 : 0; if(!d) return;
    e.preventDefault(); CMP.f = Math.max(0.04,Math.min(0.96,CMP.f+d)); cmpUi(); cmpComposerBientot();
  });
  return el;
}
function cmpDebut(){
  var HS = GEO.hoursUse || []; if(CMP.on || HS.length<2 || jourActif() || GEO.prevApres) return;
  if(animActif()) animStop(true);
  CMP.auto = true; CMP.pire = cmpPire(); CMP.i = CMP.pire ? CMP.pire.i : 0;       // par défaut : la pire heure du jour dans la zone affichée
  CMP.on = true; CMP.key = CMP.pret = ""; cmpRideau().hidden = false;
  cmpUi(); cmpMaj();
  annoncer("Comparaison : "+cmpHeureTxt(geoHour())+" à gauche du rideau, "+cmpHeureTxt(HS[CMP.i])+(CMP.pire ? ", pire heure du jour," : "")+" à droite.",true);
}
function cmpFin(){
  if(!CMP.on) return;
  CMP.on = false; CMP.key = CMP.pret = ""; clearTimeout(CMP.t); CMP.t = 0; if(CMP.raf) cancelAnimationFrame(CMP.raf); CMP.raf = 0;
  if(kwDispo()) kwAnnuler("cmp");
  if(CMP.el) CMP.el.hidden = true;
  if(CMP.vis){ CMP.vis = false; if(map.getLayer("geoA") && !ANIM.canvas) map.setLayoutProperty("geoA","visibility","none"); if(GEO.grid && map.getLayer("geo")) map.setLayoutProperty("geo","visibility","visible"); }
  cmpUi();
}
function cmpApres(){ if(!CMP.t) CMP.t = setTimeout(cmpMaj,0); }
function cmpComposerBientot(){ if(!CMP.raf) CMP.raf = requestAnimationFrame(function(){ CMP.raf = 0; cmpComposer(); }); }
// Image de la seconde heure : grille de la réserve de l'animation, sinon calculée (fils de calcul, ou dans la page), puis peinte
function cmpMaj(){
  CMP.t = 0;
  var g = GEO.grid, cad = GEO.cadre, HS = GEO.hoursUse; if(!CMP.on || !g || g.jour || !cad || !HS || ANIM.lecture) return;
  if(CMP.auto){ CMP.pire = cmpPire(); if(CMP.pire) CMP.i = CMP.pire.i; }        // pire heure de la zone affichée, refaite à chaque mise à jour
  var i = CMP.i, hk = HS[i]; if(hk==null) return;
  var key = [GEO.cle,hk,legCle(),state.g25 ? 25 : 20,GEO.version].join("#");
  cmpUi();
  if(CMP.pret===key){ cmpComposer(); return; }
  CMP.key = key; cmpComposer();                                                  // en attendant : l'heure du curseur seule
  var c = ANIM.cache; if(!(c && c.cle===GEO.cle && c.cad===cad && c.hs===HS)) c = ANIM.cache = {cle:GEO.cle, cad:cad, hs:HS, g:{}};
  var F = geoCanvas.__mk ? geoCanvas.__mk.F : geoF(g);
  var peindre = function(e){
    if(!CMP.on || CMP.key!==key) return;
    var gB = geoGrille(cad,e.C,e.has,hk), d0 = DYN; DYN = e.dyn;
    try{ geoPeindre(geoCanvasB,gB,cad.pieces,F); } finally{ DYN = d0; }
    CMP.pret = key; cmpComposer();
  };
  var fini = function(C,has){ var e = {C:C,has:has,dyn:animDyn(i)}; if(ANIM.cache===c) c.g[i] = e; peindre(e); };
  var page = function(){ var w = grilleTravail(cad,hk); grilleAvance(w,Infinity); fini(w.C,w.has); };
  if(c.g[i]){ peindre(c.g[i]); return; }
  if(!kwDispo()){ page(); return; }
  kwAnnuler("cmp");
  kwGrille(cad,hk,0,"cmp").then(function(r){ if(CMP.on && CMP.key===key) fini(r.C,r.has); },function(e){ if(e!==KW_ANNULE && CMP.on && CMP.key===key) page(); });
}
// Assemblage : colonnes de l'heure du curseur à gauche du rideau, de l'heure comparée à droite (méridien du rideau au milieu de la carte)
function cmpComposer(){
  var g = GEO.grid, W = geoCanvas.width, H = geoCanvas.height, src = map.getSource("geoA");
  if(!CMP.on || !g || g.jour || W<3 || !src || ANIM.canvas) return;
  var F = geoCanvas.__mk ? geoCanvas.__mk.F : 4, ll = map.unproject([cmpX(),map.getContainer().clientHeight/2]);
  var sx = Math.max(0,Math.min(W,Math.round((mx(ll.lng)/g.s-g.X0)*F))), bOk = CMP.pret===CMP.key && geoCanvasB.width===W && geoCanvasB.height===H;
  if(geoCanvasA.width!==W) geoCanvasA.width = W; if(geoCanvasA.height!==H) geoCanvasA.height = H;
  var c = geoCanvasA.getContext("2d"); c.clearRect(0,0,W,H); c.drawImage(geoCanvas,0,0);
  if(bOk && sx<W){ c.clearRect(sx,0,W-sx,H); c.drawImage(geoCanvasB,sx,0,W-sx,H,sx,0,W-sx,H); }
  var w = lonOf(g.X0*g.s), e2 = lonOf((g.X0+g.nx-1)*g.s), so = latOf(g.Y0*g.s), no = latOf((g.Y0+g.ny-1)*g.s);
  src.setCoordinates([[w,no],[e2,no],[e2,so],[w,so]]);
  if(!CMP.vis){ CMP.vis = true; map.setLayoutProperty("geoA","visibility","visible"); map.setLayoutProperty("geo","visibility","none"); }
  animTexture();
  if(CMP.el){ CMP.el.style.left = cmpX()+"px"; CMP.el.classList.toggle("attente",!bOk); }
}
(function(){
  var b = document.getElementById("geoCmp"), s = document.getElementById("cmpHeure"), f = document.getElementById("cmpFin");
  if(b) b.addEventListener("click",function(){ if(CMP.on) cmpFin(); else cmpDebut(); });
  if(f) f.addEventListener("click",cmpFin);
  if(s) s.addEventListener("change",function(){
    if(this.value==="auto"){ CMP.auto = true; CMP.pire = cmpPire(); CMP.i = CMP.pire ? CMP.pire.i : CMP.i; } else { CMP.auto = false; CMP.i = +this.value; }
    cmpUi(); cmpMaj(); annoncer("Heure comparée : "+cmpHeureTxt((GEO.hoursUse||[])[CMP.i])+(CMP.auto ? ", pire heure du jour" : "")+".",true); });
  map.on("move",function(){ if(CMP.on && CMP.vis) cmpComposerBientot(); });
  window.addEventListener("resize",function(){ if(CMP.on){ cmpUi(); cmpComposerBientot(); } });
})();
/* ---------- Légende cliquable (depuis le 22/12/2026) ----------
   Un clic sur une classe de la légende (panneau, ou bandeau des classes sur smartphone) ne laisse colorées sur la carte que les zones de
   cette classe ; d'autres clics ajoutent ou retirent des classes ; « Tout afficher », ou un clic sur la seule classe choisie, rend la carte
   entière. C'est un simple filtre de la peinture (passe 3, geoCouleurs) : vue horaire, vue journée, animation, vignettes des DROM et
   comparaison de deux heures le suivent ; les calculs, les fiches, la population exposée et les stations ne changent pas. */
var LEG = {sel:{}};
function legActif(){ for(var k in LEG.sel) if(LEG.sel[k]) return true; return false; }
function legCle(){ return Object.keys(LEG.sel).filter(function(k){ return LEG.sel[k]; }).sort().join(""); }
function legMaj(){
  var on = legActif(), noms = [];
  document.querySelectorAll("#legend li[data-q], #mleg div[data-q]").forEach(function(el){
    var q = el.getAttribute("data-q"), s = !!LEG.sel[q]; el.setAttribute("aria-pressed",s ? "true" : "false"); el.classList.toggle("off",on && !s);
    if(s && el.tagName==="LI") noms.push(CLASSES[q].lib);
  });
  var ul = document.getElementById("legend"), t = ul && ul.querySelector(".legTout"); if(t) t.remove();
  if(on && ul){ var li = document.createElement("li"); li.className = "legTout";
    li.innerHTML = "Carte limitée à : "+esc(noms.join(", "))+".<button type='button'>Tout afficher</button>";
    li.querySelector("button").addEventListener("click",function(e){ e.stopPropagation(); legTout(); }); ul.appendChild(li); }
}
function legBasculer(q){ if(LEG.sel[q]) delete LEG.sel[q]; else LEG.sel[q] = true; legMaj(); legRepeindre(); }
function legTout(){ LEG.sel = {}; legMaj(); legRepeindre(); }
function legRepeindre(){                                      // nouvelle couleur des pixels déjà classés, sans recalcul
  if(GEO.grid && geoCanvas.__q && geoCanvas.__mk && geoCanvas.width>2 && !ANIM.lecture){ geoCouleurs(geoCanvas,geoCanvas.width,geoCanvas.height,geoCanvas.__mk.d); geoPoser(GEO.grid); }
  updateGeoInsets();
  var on = legActif();
  annoncer(on ? "Carte limitée aux classes : "+legCle().split("").map(function(q){ return CLASSES[q].lib; }).join(", ")+"." : "Toutes les classes affichées.",true);
}
["legend","mleg"].forEach(function(id){
  var el = document.getElementById(id); if(!el) return;
  var agir = function(e){ var t = e.target && e.target.closest && e.target.closest("[data-q]"); if(!t || !el.contains(t)) return; e.preventDefault(); legBasculer(t.getAttribute("data-q")); };
  el.addEventListener("click",agir);
  el.addEventListener("keydown",function(e){ if(e.key==="Enter" || e.key===" ") agir(e); });
});
function press(id,v){
  var el = document.getElementById(id); if(!el) return;
  var b = el.children;
  for(var i=0;i<b.length;i++) b[i].setAttribute("aria-pressed",b[i].getAttribute("data-v")===v?"true":"false");
}
function seg(id,cb){
  document.getElementById(id).addEventListener("click",function(e){
    var v = e.target && e.target.getAttribute && e.target.getAttribute("data-v"); if(v==null) return;
    press(id,v); cb(v);
  });
}
function updateScale(){
  staMaj(); expoMaj();
  var z = map.getZoom(), lvl = z<7 ? 0 : z<9.5 ? 1 : z<IA_ZOOM ? 2 : 3;
  var ban = document.getElementById("ia-banner"), msg = [], court = "";
  // Bandeau d'une ligne, à contour vert pour Quel Air ; orange pour les rendus simulés ou fictifs
  var vert = false, NOM = '<b class="nm">Quel <span>Air</span></b>';            // court : version abrégée si la fenêtre est étroite
  var ghp = estPrev(geoHour()) ? geoHour().slice(11,13)+" h" : "", gja = ghp && GEO.prevApres ? frDate(geoHour().slice(0,10).replace(/\//g,"-")).slice(0,5) : "";
  var vj = jourActif(), gjj = vj ? frDate(GEO.hoursUse[0].slice(0,10).replace(/\//g,"-")).slice(0,5) : "";
  var grj = GEO.rejeu ? frDate(GEO.rejeu.jour) : "";                            // journée passée rejouée
  if(vj){ vert = true; msg = [NOM+" — <b class='nm'>vue journée du "+gjj+"</b> : en chaque point, la pire heure de la journée"+(GEO.prevDemain ? ", prévue (prévision expérimentale)" : grj ? " (rejeu : mesures archivées krigées)" : " (mesures temps réel krigées, puis prévision des heures à venir)")+
      (GEO.sim ? " ; <b>stations fictives</b>" : "")+"."];
    court = NOM+" — vue journée du "+gjj+" (pire heure en chaque point)."; }
  else if(gja){ vert = true; msg = [NOM+" — <b class='nm'>prévision expérimentale pour après-demain, "+gja+"</b> : indice journalier krigé à partir des valeurs prévues aux stations de fond (météo ARPEGE)."];
    court = NOM+" — prévision expérimentale, après-demain "+gja+" (journée)."; }
  else if(ghp && GEO.prevDemain){ vert = true; msg = [NOM+" — <b class='nm'>prévision expérimentale pour demain "+ghp+"</b> : fond krigé à partir des valeurs prévues aux stations de fond (météo AROME)."];
    court = NOM+" — prévision expérimentale, demain "+ghp+"."; }
  else if(ghp){ vert = true; msg = [NOM+" — <b class='nm'>prévision pour "+ghp+"</b> : fond krigé à partir des valeurs prévues aux stations de fond (mesures temps réel et météo AROME)."];
    court = NOM+" — prévision pour "+ghp+"."; }
  else{ vert = true; msg = [NOM+" — fond krigé à partir des stations de fond urbaines, périurbaines et rurales ; "+
    (GEO.sim ? "<b>stations fictives</b>, faute de fichiers lus." : grj ? "<b class='nm'>rejeu du "+grj+"</b>, mesures archivées." : "mesures temps réel.")];
    court = NOM+" — fond krigé"+(GEO.sim ? ", <b>stations fictives</b>" : grj ? ", rejeu du "+grj : ", mesures temps réel")+"."; }
  if(MOBILE){ msg = []; vert = true; court = ""; msg.push(NOM+" · "+(GEO.sim ? "<b>stations fictives</b>" : vj ? "journée du "+gjj+", pire heure" : gja ? "après-demain "+gja+", journée (expérimental)" : ghp ? (GEO.prevDemain ? "demain "+ghp+" (expérimental)" : "prévision "+ghp) : grj ? "rejeu du "+grj.slice(0,5) : "mesures temps réel")); }
  ban.innerHTML = msg.join(MOBILE?" · ":"<br>"); ban.classList.toggle("vert",vert); ban.style.display = msg.length ? "block" : "none";
  if(msg.length) bandeauAjuste(ban, msg.length===1 ? court : "");
  document.getElementById("insets").className = z<7 ? "" : "off";
  document.getElementById("geoBox").style.display = "block";
  document.getElementById("segDay").style.display = !(PREVH && PREVH.lendemain) && !apresDispo() ? "none" : "";   // Indice Quel Air : « Demain » = prévision expérimentale du lendemain
  var b2 = document.getElementById("segDay2"); if(b2) b2.hidden = !apresDispo();                  // « Après-demain » : indice journalier prévu, onglet Indice Quel Air
  var b1 = document.querySelector('#segDay [data-v="1"]'); if(b1) b1.hidden = !(PREVH && PREVH.lendemain);
  var pb = document.getElementById("prevBox"), ancre = document.getElementById("prevAncreGeo");
  if(pb && ancre && ancre.nextElementSibling!==pb) ancre.parentNode.insertBefore(pb,ancre.nextSibling);   // Prev'air sous « Lire Geod'air »
  prevInfo();
  var hr = document.getElementById("hour");
  var nh = GEO.hoursUse ? GEO.hoursUse.length : 1; hr.min = 0; hr.max = Math.max(0,nh-1); hr.value = state.geoI||0; hr.disabled = vj;
    document.getElementById("hourLbl").textContent = vj ? (JOUR.job ? document.getElementById("hourLbl").textContent : "Journée") : geoHour() ? geoHour().slice(11,13)+" h"+(estPrev(geoHour()) ? " prév." : "") : "—";
  hr.setAttribute("aria-valuetext",vj ? "vue journée, curseur suspendu" : geoHour() ? geoHeureTxt()+(estPrev(geoHour()) && !GEO.prevApres ? ", prévision" : estPrev(geoHour()) ? "" : ", mesure") : "aucune heure");
  document.getElementById("geoAnim").disabled = vj; var brec = document.getElementById("geoRec"); if(brec) brec.disabled = vj;
  document.getElementById("hourRow").classList.toggle("jour",vj);
  var jr = document.getElementById("jourRow"); if(jr){ jr.classList.toggle("off",!!GEO.prevApres); document.getElementById("jourToggle").disabled = !!GEO.prevApres;
    jr.title = GEO.prevApres ? "Après-demain : l'indice prévu est déjà journalier" : "En chaque point, la classe de la pire heure de la journée affichée (heures mesurées, puis heures prévues) : c'est la logique de l'indice journalier. Le curseur des heures, l'animation et les filets de vent sont alors suspendus."; }
  document.getElementById("hourRow").style.display = !GEO.prevApres ? "flex" : "none";   // après-demain : un seul indice journalier, pas de curseur
  if(FRISE.el){                                                                 // frise des heures : cachée dans Après-demain, rétablie en revenant
    if(GEO.prevApres){ if(animActif()) animStop(); if(FRISE.on){ FRISE.apres = true; friseVoir(false); } }
    else if(FRISE.apres){ FRISE.apres = false; if(!jourActif()) friseVoir(true); }
  }
  document.getElementById("hourRow").classList.toggle("prev",!!(GEO.prevSet && Object.keys(GEO.prevSet).length));
  cmpUi();
  if(MOBILE) document.body.classList.toggle("mh",!GEO.prevApres);   // téléphone : curseur horaire posé sur la carte
  document.getElementById("geoStaRow").style.display = GEO.prevApres ? "none" : "";   // après-demain : ni stations ni filets de vent
  document.getElementById("geoVentRow").style.display = GEO.prevApres || vj ? "none" : "";   // vue journée : pas de filets de vent
  if(STA.on && STA.vu!==staVisible()) staAffichage();
  document.body.classList.toggle("insOn",z<7); friseMaj(); ventMaj();
  document.getElementById("viewHint").textContent = vj ? jourHint() : geoHour() && GEO.prevApres && estPrev(geoHour()) ? "Prévision expérimentale Quel Air de l'indice journalier du "+frDate(geoHour().slice(0,10).replace(/\//g,"-"))+" (maximum horaire pour le NO₂ et l'ozone, moyenne de la journée pour les particules), calculée à "+prevhEmisTxt()+" à partir des mesures et de la météo ARPEGE de Météo-France prévue."+omHint()+(state.g25 ? " Indice calculé avec la grille européenne révisée en 2025 (option)." : " Indice calculé avec la grille européenne de l'AEE de 2020 (celle de l'indice ATMO), appliquée aux valeurs journalières.")
    : geoHour() ? (estPrev(geoHour()) ? "Prévision "+(GEO.prevDemain ? "expérimentale " : "")+"Quel Air pour le "+geoHeureTxt()+" (heure de Paris), calculée à "+prevhEmisTxt()+" à partir des mesures jusqu'à "+(nuitActive() ? "hier " : "")+(GEO.prevFin||"").slice(11,13)+" h et de la météo AROME"+(GEO.prevDemain ? " du lendemain."+omHint() : ".")
    : "Mesures horaires du "+geoHeureTxt()+" (heure de Paris).")+(state.g25 ? " Indice calculé avec la grille européenne révisée en 2025 (option)." : " Indice calculé avec la grille européenne de l'AEE de 2020, appliquée aux valeurs horaires.") : "";
}
/* Le bandeau tient sur une ligne : la police descend par demi-points (jusqu'à 10,5 px) si le texte dépasse la largeur disponible */
function bandeauAjuste(ban,court){
  if(court!==undefined){ ban.__long = ban.innerHTML; ban.__court = court || ""; } else if(ban.__long!=null) ban.innerHTML = ban.__long;
  var f = MOBILE ? 11.5 : 12.5, trop = function(){ return ban.scrollWidth > ban.clientWidth + 1; }; ban.style.fontSize = "";
  while(trop() && f > 10.5){ f -= 0.5; ban.style.fontSize = f+"px"; }
  if(trop() && ban.__court){ ban.innerHTML = ban.__court; f = MOBILE ? 11.5 : 12.5; ban.style.fontSize = "";   // fenêtre étroite : version abrégée
    while(trop() && f > 10.5){ f -= 0.5; ban.style.fontSize = f+"px"; } }
}
window.addEventListener("resize",function(){ var b = document.getElementById("ia-banner"); if(b && b.style.display!=="none") bandeauAjuste(b); });
function sw(q){ var n = q===-1 ? "valeur atypique" : CLASSES[q] ? CLASSES[q].lib : "sans classe"; return '<span class="mini" style="background:'+(CLASSES[q]?CLASSES[q].col:"#667")+'" role="img" aria-label="'+n+'" title="'+n+'"></span>'; }
function swNom(q){ return CLASSES[q] ? '<small class="cl" aria-hidden="true">'+COURTS[q]+'</small>' : ""; }   // nom court visible : la couleur seule ne suffit pas aux daltoniens
