/* src/js/animation.js */
/* Animation des heures lues et prévues, avec pause ; une heure toutes les 0,9 s.
   Les grilles des heures à venir sont calculées d'avance pour la vue affichée (par tranches courtes, la
   carte reste utilisable). La lecture suit l'horloge de l'écran (requestAnimationFrame) : à chaque image, la position dans
   l'heure fixe l'interpolation linéaire des concentrations entre deux heures pleines, et l'image est dessinée dans un canevas
   lu directement par la carte (source « canvas » de MapLibre, sans passage par une image PNG). Les limites de classes glissent
   au lieu de sauter ; l'heure affichée, les fiches et la pause restent calées sur les heures pleines. */
var ANIM = {t:null, raf:0, lecture:false, prep:null, cache:null, i:0, i0:0, f:0, pos:0, vit:1, last:0, peint:0, tmp:null, canvas:false, cout:0, insVis:false, msNoeud:0}, ANIM_V = 900;   // ms par heure ; msNoeud : durée réelle de calcul par nœud de grille pendant une lecture, retenue pour la suivante
/* Cadence des images : 30 par seconde (20 sur smartphone) tant que des heures restent à calculer, pour laisser le processeur au
   calcul ; une fois toutes les heures prêtes, 60 par seconde sur ordinateur (30 sur smartphone) si une image coûte peu.
   La position dans l'heure suit l'horloge : une image lente ne décale pas la suite (depuis le 5 décembre). */
function animDT(){
  var libre = !ANIM.prep, dt = MOBILE ? (libre && ANIM.cout<8 ? 33 : 50) : (libre && ANIM.cout<6 ? 16 : 33);
  return ANIM.vit<0.2 ? Math.max(dt,120) : ANIM.vit<0.6 ? Math.max(dt,66) : dt;      // lecture ralentie : moins d'images, plus de temps pour le calcul
}
function animActif(){ return !!(ANIM.t || ANIM.raf || ANIM.prep || ANIM.lecture); }
/* Frise des heures posée sur la carte (0 à 23 h) : apparaît au lancement de l'animation et suit sa lecture ;
   un clic ou un glissement choisit l'heure, ▶ / ⏸ lance ou suspend l'animation, ✕ la masque (depuis le 4 décembre) */
var FRISE = {on:false, el:null, h:-1};
function friseHeures(){                                    // heures de la frise : clés « AAAA/MM/JJ HH » des heures mesurées et prévues
  return GEO.hoursUse || [];
}
function friseH(hk){ return hk ? +hk.slice(11,13) : null; }
function friseConstruire(){
  if(FRISE.el) return FRISE.el;
  var d = document.createElement("div"); d.id = "frise"; d.className = "panel"; d.hidden = true;
  var cases = "", grad = "";
  for(var h=0;h<24;h++){ cases += "<i data-h='"+h+"'></i>"; grad += "<span"+(h%3===0 ? " class='m3'" : "")+">"+h+"</span>"; }
  d.innerHTML = "<button type='button' class='mini frPlay' title='Animer les heures'>▶</button>"+
    "<div class='frPiste' role='slider' tabindex='0' aria-label='Heure affichée' aria-valuemin='0' aria-valuemax='23'><div class='frCases'>"+cases+"</div>"+
    "<div class='frCur'><b></b></div><div class='frGrad'>"+grad+"</div></div>"+
    "<div class='frLeg'><span><i class='mes'></i>mesures</span><span><i class='prv'></i>prévision</span></div>"+
    "<button type='button' class='frX' title='Masquer la frise des heures' aria-label='Masquer la frise des heures'>✕</button>";
  document.getElementById("insets").insertAdjacentElement("afterend",d);
  d.querySelector(".frPlay").addEventListener("click",function(){ document.getElementById("geoAnim").click(); });
  d.querySelector(".frX").addEventListener("click",function(){ friseVoir(false); });
  var piste = d.querySelector(".frPiste"), glisse = false;
  function choisir(ev){
    var r = piste.querySelector(".frCases").getBoundingClientRect(), x = (ev.touches ? ev.touches[0].clientX : ev.clientX)-r.left;
    friseAller(Math.max(0,Math.min(23,Math.floor(24*x/r.width))));
  }
  piste.addEventListener("pointerdown",function(ev){ glisse = true; try{ piste.setPointerCapture(ev.pointerId); }catch(e){} choisir(ev); });
  piste.addEventListener("pointermove",function(ev){ if(glisse) choisir(ev); });
  piste.addEventListener("pointerup",function(){ glisse = false; });
  piste.addEventListener("pointercancel",function(){ glisse = false; });
  piste.addEventListener("keydown",function(ev){
    var hs = friseHeures(), i = animCur(), k = ev.key;
    if(k!=="ArrowLeft" && k!=="ArrowRight" && k!=="Home" && k!=="End") return;
    ev.preventDefault(); var j = k==="Home" ? 0 : k==="End" ? hs.length-1 : i+(k==="ArrowRight" ? 1 : -1);
    if(hs[j]) friseAller(friseH(hs[j]));
  });
  FRISE.el = d; return d;
}
function friseAller(h){                                     // heure choisie sur la frise : la plus proche des heures disponibles
  var hs = friseHeures(), best = -1, bd = 99;
  hs.forEach(function(hk,i){ var dd = Math.abs(friseH(hk)-h); if(dd<bd){ bd = dd; best = i; } });
  if(best<0 || jourActif()) return;
  if(animActif()) animStop(true);
  if(best===animCur()) return;
  if(popup){ popup.remove(); popup = null; } state.geoI = best; updateScale(); clearTimeout(curDeb); curDeb = setTimeout(function(){ updateGeo(true); majAdresse(); },120);
}
function friseVoir(on){
  on = !!on && !GEO.prevApres;                                                   // après-demain : un seul indice journalier, pas de frise
  if(!on && !GEO.prevApres) FRISE.apres = false;                                 // fermée à la main : ne pas la rétablir
  var d = friseConstruire(); FRISE.on = on; d.hidden = !on; document.body.classList.toggle("frOn",on);
  if(on){ FRISE.h = -1; friseMaj(); frisePlace(); }
}
map.on("moveend",function(){ if(FRISE.on) frisePlace(); });
window.addEventListener("resize",function(){ if(FRISE.on) frisePlace(); });
/* Place de la frise en vue nationale (zoom < 7, ordinateur) : à égale distance du bas de l'écran et de la frontière sud de la
   métropole (point le plus au sud des Pyrénées-Orientales, 42,33° N) ; au plus près du bord (6 px) si la bande libre est trop étroite.
   Si elle recouvrirait la Corse, la frise s'arrête avant sa côte ouest. Ailleurs, position de la feuille de style. */
function frisePlace(){
  var d = FRISE.el; if(!d || !FRISE.on || MOBILE) return;
  d.style.bottom = ""; d.style.left = ""; d.style.width = "";
  if(map.getZoom()>=7) return;
  var r = map.getContainer().getBoundingClientRect(), fh = d.offsetHeight; if(!fh) return;
  var bas = r.bottom-(r.top+map.project([2.53,42.333]).y);                     // bande libre sous la frontière sud
  if(bas<0 || bas>r.height/2) return;
  var b = Math.max(6,Math.round((bas-fh)/2)); d.style.bottom = b+"px";
  var haut = r.bottom-b-fh, fr = d.getBoundingClientRect();
  var cs = map.project([9.22,41.37]), cw = r.left+map.project([8.54,42.0]).x, ce = r.left+map.project([9.56,42.4]).x;
  if(r.top+cs.y>haut && fr.right>cw-12 && fr.left<ce){
    var w = Math.round(cw-12-fr.left);
    if(w>=480){ d.style.left = (fr.left+w/2)+"px"; d.style.width = w+"px"; }
  }
}
function friseMaj(i,f){                                     // position du curseur : heure i (indice) et fraction f vers la suivante, pendant la lecture
  if(typeof FRISE==="undefined" || !FRISE || !FRISE.on || !FRISE.el) return;
  var d = FRISE.el, hs = friseHeures(); if(i==null){ i = animCur(); f = 0; }
  var h0 = friseH(hs[i]); if(h0==null) return;
  var h1 = hs[i+1] ? friseH(hs[i+1]) : h0, pos = h0+(f||0)*(h1>h0 ? h1-h0 : 0), prev = estPrev(hs[i]);
  var cur = d.querySelector(".frCur"); cur.style.left = (100*(pos+0.5)/24)+"%";
  cur.classList.toggle("prv",prev);
  if(FRISE.h!==h0 || FRISE.n!==hs.length || FRISE.k!==hs[0]){                  // cases : disponibles, mesurées ou prévues, déjà passées
    FRISE.h = h0; FRISE.n = hs.length; FRISE.k = hs[0];
    var dispo = {}; hs.forEach(function(hk){ dispo[friseH(hk)] = estPrev(hk) ? "prv" : "mes"; });
    d.querySelectorAll(".frCases i").forEach(function(c){ var h = +c.dataset.h, st = dispo[h];
      c.className = (st || "nd")+(st && h<=h0 ? " passe" : ""); c.title = h+" h : "+(st==="mes" ? "mesures" : st==="prv" ? "prévision" : "non disponible"); });
    cur.querySelector("b").textContent = h0+" h"+(prev ? " prév." : "");
    var piste = d.querySelector(".frPiste"); piste.setAttribute("aria-valuenow",h0); piste.setAttribute("aria-valuetext",h0+" h"+(prev ? ", prévision" : ""));
  }
  var pl = d.querySelector(".frPlay"), act = animActif(); pl.textContent = act ? (ANIM.lecture || ANIM.t ? "⏸" : "…") : "▶"; pl.title = act ? "Mettre en pause" : "Animer les heures";
}

function animBouton(txt,titre,on){ var b = document.getElementById("geoAnim"); b.textContent = txt; b.title = titre; b.setAttribute("aria-pressed",on ? "true" : "false");
  if(FRISE.el){ var pl = FRISE.el.querySelector(".frPlay"); pl.textContent = /%/.test(txt) ? "…" : txt; pl.title = titre; } }
function animCanevas(on){                                                        // bascule entre l'image fixe (« geo ») et le canevas animé (« geoA »)
  var src = map.getSource("geoA"); if(!src || !map.getLayer("geoA")) return false;
  if(on && CMP.on) cmpFin();                                                     // l'animation remplace la comparaison de deux heures
  if(on){
    var g = GEO.grid; if(!g) return false;
    var w = lonOf(g.X0*g.s), e2 = lonOf((g.X0+g.nx-1)*g.s), so = latOf(g.Y0*g.s), no = latOf((g.Y0+g.ny-1)*g.s);
    geoPeindre(geoCanvasA,g,ANIM.cache.cad.pieces,geoF(g));
    src.setCoordinates([[w,no],[e2,no],[e2,so],[w,so]]);
    map.setLayoutProperty("geoA","visibility","visible"); map.setLayoutProperty("geo","visibility","none");
    animTexture();
    ANIM.canvas = true;
  }
  else if(ANIM.canvas){
    ANIM.canvas = false;
    map.setLayoutProperty("geoA","visibility","none");
    if(GEO.grid) map.setLayoutProperty("geo","visibility","visible");
  }
  return true;
}
// Envoie le canevas à la carte : play() puis pause() recopient la texture une fois et demandent un seul rendu
// (la source reste à l'arrêt entre deux images, sans rendu continu de la carte)
function animTexture(){ var src = map.getSource("geoA"); if(src && src.play && src.pause){ src.play(); src.pause(); } else if(src) map.triggerRepaint(); }
function animStop(caler){
  if(ANIM.t){ clearTimeout(ANIM.t); ANIM.t = null; }
  var lecture = ANIM.lecture; ANIM.lecture = false;
  if(ANIM.raf){ cancelAnimationFrame(ANIM.raf); ANIM.raf = 0; }
  if(ANIM.prep){ clearTimeout(ANIM.prep.t); ANIM.prep = null; if(KW.ok) kwAnnuler("anim"); }
  if(lecture && caler && animCacheOk()) animHeure(ANIM.i);                       // pause ou fin : heure pleine affichée, image fixe à jour
  else if(lecture){ updateGeoInsets(); geoStatus(); majAdresse(); }
  animCanevas(false);
  ANIM.f = 0;
  animBouton("▶","Animer les heures",false);
}
function animMax(){ return GEO.hoursUse ? GEO.hoursUse.length-1 : 0; }
function animCur(){ return state.geoI||0; }
function animSet(v){
  if(popup){ popup.remove(); popup = null; }
  state.geoI = v; updateScale(); updateGeo(true); majAdresse();
}
function animCacheOk(){ var c = ANIM.cache; return !!(c && GEO.cle===c.cle && GEO.cadre===c.cad && GEO.hoursUse===c.hs); }
function animDyn(i){ var sv = state.geoI; state.geoI = i; var d = dyn(); state.geoI = sv; return d; }
function animHeure(i){                                                           // heure pleine, mise à jour complète (pause, fin)
  var c = ANIM.cache, e = c && c.g[i];
  if(popup){ popup.remove(); popup = null; }
  state.geoI = i;
  if(!e){ updateScale(); updateGeo(true); majAdresse(); return; }
  DYN = e.dyn;
  GEO.grid = geoGrille(c.cad,e.C,e.has,c.hs[i]);
  GEO.key = c.cle+"|"+i+"|"+DYN.m.join();
  GEO.hist = geoImage(GEO.grid,c.cad.pieces);
  GEO.vide = c.cad.pieces.length>0 && !Object.keys(GEO.hist).length;
  updateGeoInsets(); geoStatus(); updateScale(); majAdresse();
}
function animInsVis(){ var ins = document.getElementById("insets"); ANIM.insVis = !!(ins && ins.className!=="off" && ins.offsetParent); }
function animPasser(i){                                                          // passage d'heure pendant la lecture : mise à jour légère
  var c = ANIM.cache, e = c.g[i];
  animInsVis();
  state.geoI = i; DYN = e.dyn;
  GEO.grid = geoGrille(c.cad,e.C,e.has,c.hs[i]);
  GEO.key = c.cle+"|"+i+"|"+DYN.m.join();
  updateScale();
  setTimeout(function(){ if(ANIM.lecture) updateGeoInsets(); },0);                   // vignettes des DROM, après l'image
}
function animGrilleEntre(i,f){                                                   // grille interpolée entre les heures i et i+1
  var c = ANIM.cache, a = c.g[i], b = c.g[i+1];
  if(!b || f<=0) return {g:geoGrille(c.cad,a.C,a.has), dyn:a.dyn};
  var N = c.cad.nx*c.cad.ny, C = [], has = [], p, k;
  if(!ANIM.tmp || ANIM.tmp.N!==N) ANIM.tmp = {N:N, C:[0,1,2,3,4].map(function(){ return new Float32Array(N); })};
  for(p=0;p<5;p++){
    if(a.has[p] && b.has[p]){ var x = a.C[p], y = b.C[p], z = ANIM.tmp.C[p]; for(k=0;k<N;k++) z[k] = x[k]+(y[k]-x[k])*f; C[p] = z; has[p] = true; }
    else if(a.has[p] || b.has[p]){ var e = a.has[p] ? a : b; C[p] = e.C[p]; has[p] = true; }
    else{ C[p] = null; has[p] = false; }
  }
  return {g:geoGrille(c.cad,C,has), dyn:animDynEntre(a.dyn,b.dyn,f)};
}
// Facteurs dynamiques (trafic, vent, pluie, température…) interpolés entre deux heures pleines : tous les nombres, et non plus
// une bascule à mi-heure des facteurs autres que m et mx, qui faisait sauter l'effet routier au niveau quartier (depuis le 5 décembre)
function animDynEntre(da,db,f){
  var r = {}, k, x, y;
  for(k in da){ x = da[k]; y = db[k]; r[k] = (typeof x==="number" && typeof y==="number") ? x+(y-x)*f : (f<0.5 || y===undefined ? x : y); }
  for(k in db) if(!(k in da)) r[k] = db[k];
  r.m = da.m.map(function(v,q){ return v+(db.m[q]-v)*f; });
  return r;
}
function animPeindre(i,f){                                                       // image de la position (i, f), dans le canevas animé
  var t0 = performance.now(), r = animGrilleEntre(i,f), d0 = DYN; DYN = r.dyn;
  try{ geoPeindre(geoCanvasA,r.g,ANIM.cache.cad.pieces,geoF(r.g)); } finally{ DYN = d0; }
  animTexture();
  var dt = performance.now()-t0; ANIM.cout = ANIM.cout ? 0.9*ANIM.cout+0.1*dt : dt;
}
/* Préparation de la lecture (depuis le 5 décembre) : d'abord les modèles de krigeage de toutes les heures (l'ajustement des
   variogrammes et la validation croisée sont les seuls calculs qu'on ne peut pas découper finement ; faits avant la lecture,
   ils ne la font plus hoqueter), puis les grilles, par tranches. La lecture démarre quand la réserve d'heures prêtes suffit
   pour que le calcul des suivantes, au rythme mesuré sur les premières, ne la rattrape pas. */
function animModelesAFaire(c,debut,fin){
  var cad = c.cad, l = [], i, p, k;
  if(!cad.doms){ var u = {}; for(k=0;k<cad.dom.length;k++) if(cad.dom[k]) u[cad.dom[k]] = 1; cad.doms = Object.keys(u); }
  for(i=debut;i<=fin;i++){
    if(c.g[i]) continue; var hk = c.hs[i];
    cad.doms.forEach(function(dm){ for(p=0;p<5;p++){ if(cad.sel>=0 && p!==cad.sel) continue; if(GEO.models[hk+"|"+p+"|"+dm]===undefined) l.push([p,hk,dm]); } });
  }
  return l;
}
function animPreparer(debut,fin,pret){
  var lancee = false, une = function(){ if(lancee) return; lancee = true; pret(); };
  if(kwDispo()) animPreparerFils(debut,fin,une); else animPreparerPage(debut,fin,une);
}
/* Avec les fils de calcul (depuis le 14 décembre) : heure par heure, modèles compris, deux heures en cours à la fois pour que les fils
   restent occupés ; la page ne fait que ranger les grilles. Rythme mesuré entre deux heures prêtes. Fil en panne : calcul dans la page. */
function animPreparerFils(debut,fin,pret){
  var c = ANIM.cache, todo = [], cpu = [], lance = false, N = fin-debut, jeton = {t:0, fils:true}, enCours = 0, tDer = performance.now(), i;
  for(i=debut;i<=fin;i++) if(!c.g[i]) todo.push(i);
  function prets(){ var k = 0; while(debut+k<=fin && c.g[debut+k]) k++; return k; }
  function besoin(){
    if(N<1) return 1;
    var t = cpu.length ? 2*cpu.reduce(function(a,b){ return a+b; },0)/cpu.length : 0;
    t = Math.max(t,1.2*ANIM.msNoeud*c.cad.nx*c.cad.ny);
    return Math.min(N+1,Math.max(2,t>ANIM_V ? Math.ceil(2+N*(1-ANIM_V/t)) : 2));
  }
  function point(){
    if(lance) return;
    if(prets()>=besoin()){ lance = true; pret(); return; }
    var b = besoin(); animBouton(Math.min(99,Math.round(100*Math.min(prets(),b)/b))+" %","Préparation de l'animation ; cliquer pour annuler",true);
  }
  if(prets()>=besoin()){ lance = true; pret(); }
  if(!todo.length) return;
  ANIM.prep = jeton;
  function vivant(){ return ANIM.prep===jeton; }
  function suivante(){
    if(!vivant()) return;
    if(!animCacheOk()){ animStop(); return; }
    if(!todo.length){ if(!enCours) ANIM.prep = null; return; }
    var h = todo.shift(), lect = ANIM.lecture; enCours++;
    kwGrille(c.cad,c.hs[h],1,"anim").then(function(r){
      enCours--; if(!vivant()) return;
      if(!animCacheOk()){ animStop(); return; }
      c.g[h] = {C:r.C,has:r.has,dyn:animDyn(h)};
      var t = performance.now(), ms = t-tDer; tDer = t; cpu.push(ms);
      if(lect && ANIM.lecture){ var mn = ms/(c.cad.nx*c.cad.ny); ANIM.msNoeud = ANIM.msNoeud ? 0.7*ANIM.msNoeud+0.3*mn : mn; }
      point(); suivante();
    },function(e){
      enCours--; if(e===KW_ANNULE || !vivant()) return;
      ANIM.prep = null; animPreparerPage(debut,fin,pret);
    });
  }
  suivante(); suivante();
}
function animPreparerPage(debut,fin,pret){
  var c = ANIM.cache, todo = [], lance = false, mods = animModelesAFaire(c,debut,fin), cpu = [];
  for(var i=debut;i<=fin;i++) if(!c.g[i]) todo.push(i);
  var nm0 = mods.length, w = null, N = fin-debut;
  function prets(){ var k = 0; while(debut+k<=fin && c.g[debut+k]) k++; return k; }
  function besoin(){                                                             // heures prêtes (à partir de la première) avant de lancer
    if(N<1) return 1;
    var t = cpu.length ? 2*cpu.reduce(function(a,b){ return a+b; },0)/cpu.length : 0;   // pendant la lecture, le calcul ne dispose que d'une partie du processeur
    t = Math.max(t,1.2*ANIM.msNoeud*c.cad.nx*c.cad.ny);                              // rythme réel observé lors d'une lecture précédente, avec une marge
    return Math.min(N+1,Math.max(2,t>ANIM_V ? Math.ceil(2+N*(1-ANIM_V/t)) : 2));
  }
  function assez(){ return !mods.length && prets()>=besoin(); }
  if(assez()){ lance = true; pret(); }
  if(!todo.length) return;
  ANIM.prep = {t:0};
  (function tranche(){
    if(!ANIM.prep) return;
    ANIM.prep.t = 0;
    if(!animCacheOk()){ animStop(); return; }                                   // vue, polluant ou données changés pendant le calcul
    var t0 = performance.now();
    if(mods.length){                                                             // modèles d'abord (avant la lecture : tranches de 25 ms)
      do{ var m = mods.shift(); geoModel(m[0],m[1],m[2]); } while(mods.length && performance.now()-t0<25);
    }
    else{
      if(!w){ w = grilleTravail(c.cad,c.hs[todo[0]]); w.ms = 0; w.t0 = t0; w.lect = ANIM.lecture; }
      var fini = grilleAvance(w,ANIM.lecture ? 6 : 25); w.ms += performance.now()-t0;            // tranches de 6 ms pendant la lecture
      if(fini){
        c.g[todo[0]] = {C:w.C,has:w.has,dyn:animDyn(todo[0])}; cpu.push(w.ms);
        if(w.lect && ANIM.lecture){ var mn = (performance.now()-w.t0)/(c.cad.nx*c.cad.ny); ANIM.msNoeud = ANIM.msNoeud ? 0.7*ANIM.msNoeud+0.3*mn : mn; }
        todo.shift(); w = null;
      }
    }
    if(!lance){
      if(assez()){ lance = true; pret(); }
      else{
        var b = besoin(), fait = (nm0-mods.length)+Math.min(prets(),b)+(w && !mods.length ? w.j/c.cad.ny : 0);
        animBouton(Math.min(99,Math.round(100*fait/(nm0+b)))+" %","Préparation de l'animation ; cliquer pour annuler",true);
      }
    }
    if(!todo.length){ ANIM.prep = null; return; }
    ANIM.prep.t = setTimeout(tranche,0);
  })();
}
/* Lecture (depuis le 5 décembre) : la position avance avec le temps écoulé depuis l'image précédente. Si le calcul des heures
   suivantes prend du retard, la vitesse diminue progressivement à l'approche de la dernière heure prête, puis reprend, au lieu
   de s'arrêter net sur une heure pleine et de repartir d'un coup. */
function animBoucle(ts){
  ANIM.raf = 0;
  if(!animCacheOk()){ animStop(); return; }
  var c = ANIM.cache, now = ts || performance.now(), max = animMax();
  if(ANIM.peint && now-ANIM.peint<animDT()-3){ ANIM.raf = requestAnimationFrame(animBoucle); return; }
  var dt = Math.min(200,Math.max(0,now-ANIM.last)); ANIM.last = now;
  var fm = Math.floor(ANIM.pos)+1; while(fm<=max && c.g[fm]) fm++;              // première heure pas encore calculée
  var cible = 1;
  if(fm<=max){ var marge = fm-1-ANIM.pos; cible = marge>=1.5 ? 1 : Math.max(0,marge/1.5); }
  ANIM.vit += (cible-ANIM.vit)*Math.min(1,dt/250);                               // pas de saut de vitesse
  if(cible===0) ANIM.vit = Math.min(ANIM.vit,0.05);
  ANIM.pos = Math.min(fm<=max ? fm-1 : max,ANIM.pos+ANIM.vit*dt/ANIM_V);
  if(ANIM.pos>=max){ ANIM.i = max; animStop(true); return; }                     // dernière heure atteinte : on s'arrête dessus
  var i = Math.floor(ANIM.pos), f = ANIM.pos-i;
  if(!c.g[i]){ ANIM.raf = requestAnimationFrame(animBoucle); return; }
  if(i!==ANIM.i) animPasser(i);
  ANIM.i = i; ANIM.f = f; ANIM.peint = now;
  animPeindre(i,f); friseMaj(i,f);
  if(f>0.15 && f<0.9) insetsAvance(i+1);                                         // vignettes des DROM de l'heure suivante, une par image
  ANIM.raf = requestAnimationFrame(animBoucle);
}
document.getElementById("geoAnim").addEventListener("click",function(){
  if(animActif()){ animStop(true); return; }                                    // pause (ou annulation du calcul) : on reste sur l'heure pleine
  if(animMax()<1 || jourActif()) return;                                         // vue journée : pas d'animation
  friseVoir(true);
  updateGeo(false);                                                              // cadre de la vue à jour
  if(animCur()>=animMax()) animSet(0);                                           // déjà à la fin : on repart du début
  if(!(ANIM.cache && ANIM.cache.cle===GEO.cle && ANIM.cache.cad===GEO.cadre && ANIM.cache.hs===GEO.hoursUse))
    ANIM.cache = {cle:GEO.cle, cad:GEO.cadre, hs:GEO.hoursUse, g:{}};
  var c = ANIM.cache, i0 = animCur();
  if(GEO.grid && !GEO.grid.jour && GEO.grid.T===c.cad.T && GEO.grid.hk===c.hs[i0] && !c.g[i0]){                             // l'heure affichée est déjà calculée
    var C0 = GEO.grid.C.map(function(a,p){ return GEO.grid.has[p] ? a : null; });
    c.g[i0] = {C:C0,has:GEO.grid.has,dyn:animDyn(i0)};
  }
  if(popup){ popup.remove(); popup = null; }
  animBouton("0 %","Préparation de l'animation ; cliquer pour annuler",true);
  animPreparer(i0,animMax(),function(){
    if(!animCacheOk()){ animStop(); return; }
    ANIM.i0 = ANIM.i = i0; ANIM.f = 0; ANIM.pos = i0; ANIM.vit = 1; ANIM.last = performance.now(); ANIM.peint = 0; animInsVis();
    animBouton("⏸","Mettre en pause",true);
    if(!animCanevas(true)){ animStop(); return; }
    ANIM.lecture = true;
    ANIM.raf = requestAnimationFrame(animBoucle);
  });
});
/* ================= Vidéo de l'animation =================
   Le bouton ● de la ligne « Heure » enregistre une lecture complète de l'animation, de la première à la dernière heure, dans une vidéo
   (MP4 si le navigateur sait l'écrire, sinon WebM) : la carte (copiée à chaque rendu WebGL, le tampon n'étant pas conservé), les filets
   de vent, un cartouche (titre, indice ou polluant, date et heure, légende), une barre de progression des heures et les sources.
   Le cadre est la partie visible de la carte, à droite du panneau sur ordinateur. Rien ne quitte le navigateur. */
var REC = {on:false, mr:null, cv:null, ctx:null, buf:null, bctx:null, raf:0, parts:[], lu:false, mime:"", fin:0, last:0};
function recMime(){
  if(typeof MediaRecorder==="undefined" || !HTMLCanvasElement.prototype.captureStream) return null;
  var l = ["video/mp4;codecs=avc1.42E01F","video/mp4","video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"];
  for(var i=0;i<l.length;i++){ try{ if(MediaRecorder.isTypeSupported(l[i])) return l[i]; }catch(e){} }
  return null;
}
function recCopie(){ if(!REC.on || !REC.buf) return; var c = map.getCanvas(); if(REC.buf.width!==c.width || REC.buf.height!==c.height){ REC.buf.width = c.width; REC.buf.height = c.height; } REC.bctx.drawImage(c,0,0); }
function recArrondi(c,x,y,w,h,r){ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); }
function recDate(hk){ var d = new Date(Date.UTC(+hk.slice(0,4),+hk.slice(5,7)-1,+hk.slice(8,10),12));
  return d.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}); }
function recBouton(etat){
  var b = document.getElementById("geoRec"); if(!b) return;
  b.classList.toggle("on",etat==="rec" || etat==="prep");
  b.textContent = etat==="rec" ? "■" : etat==="prep" ? "…" : "●";
  b.title = etat==="rec" ? "Arrêter l'enregistrement (la vidéo est enregistrée jusqu'ici)" : etat==="prep" ? "Préparation de l'animation ; cliquer pour annuler" : "Enregistrer une vidéo de l'animation des heures";
  b.setAttribute("aria-pressed",etat ? "true" : "false");
}
function recImage(){                                                             // une image de la vidéo
  var c = REC.ctx, W = REC.cv.width, H = REC.cv.height, S = REC.S, k = REC.k, cw = REC.cw, ch = REC.ch, x0 = REC.x0, ff = REC.ff, hk = geoHour();
  c.fillStyle = "#0d1b24"; c.fillRect(0,0,W,H);
  if(REC.buf.width) c.drawImage(REC.buf,x0*S,0,(cw-x0)*S,ch*S,0,0,W,H);
  if(VENT.cv && ventActif()) c.drawImage(VENT.cv,x0*VENT.dpr,0,(cw-x0)*VENT.dpr,ch*VENT.dpr,0,0,W,H);
  if(!hk) return;
  var P = state.pol==="idx" ? -1 : +state.pol, g = P>=0 ? grilleIATMO()[P] : null, frn = function(v){ return v.toLocaleString("fr-FR"); };
  var seuil = function(q){ return q===1 ? "≤ "+frn(g[0]) : q===6 ? "> "+frn(g[4]) : frn(g[q-2])+" – "+frn(g[q-1]); };
  var prv = estPrev(hk), nature = prv ? (GEO.prevDemain ? "Prévision expérimentale" : "Prévision Quel Air") : "Mesures temps réel krigées";
  var pad = 14*k, lh = 19*k, bw = 300*k, bh = pad+24*k+lh*2+34*k+8*k+(g ? lh : 0)+6*lh+pad;
  c.save(); recArrondi(c,pad,pad,bw,bh,10*k); c.fillStyle = "rgba(8,20,28,0.86)"; c.fill(); c.lineWidth = Math.max(1,k); c.strokeStyle = "rgba(114,172,219,0.55)"; c.stroke(); c.restore();
  var x = pad*2, y = pad*2+16*k; c.textAlign = "left"; c.textBaseline = "alphabetic";
  c.font = "700 "+Math.round(22*k)+"px "+ff; c.fillStyle = "#ffffff"; c.fillText("Quel ",x,y); var wq = c.measureText("Quel ").width; c.fillStyle = "#72acdb"; c.fillText("Air",x+wq,y);
  c.font = "600 "+Math.round(14*k)+"px "+ff; c.fillStyle = "#ffffff"; y += lh+4*k; c.fillText(P>=0 ? POL[P][1]+" — concentration horaire" : "Indice de qualité de l'air, horaire",x,y,bw-2*pad);
  c.font = Math.round(12.5*k)+"px "+ff; c.fillStyle = "#c9d6dc"; y += lh; c.fillText(recDate(hk),x,y,bw-2*pad);
  c.font = "700 "+Math.round(28*k)+"px "+ff; c.fillStyle = prv ? "#ffb469" : "#ffffff"; y += 32*k; c.fillText((+hk.slice(11,13))+" h",x,y);
  var wh = c.measureText((+hk.slice(11,13))+" h  ").width; c.font = Math.round(12.5*k)+"px "+ff; c.fillStyle = prv ? "#ffb469" : "#c9d6dc"; c.fillText(nature+" (heure de Paris)",x+wh,y-2*k,bw-2*pad-wh);
  y += 8*k;
  if(g){ y += lh; c.fillStyle = "#c9d6dc"; c.font = Math.round(12*k)+"px "+ff; c.fillText("µg/m³ · grille européenne de l'AEE de "+(state.g25 ? "2025" : "2020"),x,y,bw-2*pad); }
  Object.keys(CLASSES).forEach(function(kk){ y += lh; var q = +kk;
    c.fillStyle = CLASSES[q].col; recArrondi(c,x,y-12*k,22*k,13*k,3*k); c.fill();
    c.fillStyle = "#ffffff"; c.font = Math.round(13*k)+"px "+ff; c.fillText(CLASSES[q].lib,x+30*k,y);
    if(g){ c.fillStyle = "#c9d6dc"; c.textAlign = "right"; c.fillText(seuil(q),pad+bw-pad,y); c.textAlign = "left"; } });
  // Barre des heures et sources, en bas
  var hs = friseHeures(), n = Math.max(1,hs.length), pos = ANIM.lecture ? ANIM.pos : (state.geoI||0), bx = pad, by = H-pad-34*k, bwid = Math.min(W-2*pad,720*k), cwid = bwid/n;
  c.save(); recArrondi(c,bx-6*k,by-20*k,bwid+12*k,58*k,8*k); c.fillStyle = "rgba(8,20,28,0.8)"; c.fill(); c.restore();
  hs.forEach(function(h,i){ c.fillStyle = estPrev(h) ? (i<=pos ? "#ffb469" : "rgba(255,180,105,.3)") : (i<=pos ? "#72acdb" : "rgba(114,172,219,.3)"); c.fillRect(bx+i*cwid+1,by,Math.max(1,cwid-2),9*k);
    var hh = +h.slice(11,13); if(hh%3===0){ c.fillStyle = "#9db2bc"; c.font = Math.round(10.5*k)+"px "+ff; c.textAlign = "center"; c.fillText(hh+" h",bx+(i+0.5)*cwid,by+22*k); c.textAlign = "left"; } });
  c.fillStyle = "#ffffff"; c.fillRect(bx+(pos+0.5)*cwid-1*k,by-6*k,2*k,21*k);
  c.font = Math.round(11*k)+"px "+ff; c.fillStyle = "#c9d6dc";
  c.fillText("Mesures LCSQA / Geod'air, non validées · Prévision Prev'air"+(VENT.cv && ventActif() ? " · Vent Météo-France AROME" : "")+" · Fond IGN",bx,by-7*k,bwid);
}
function recBoucle(ts){
  REC.raf = 0; if(!REC.on) return;
  REC.raf = requestAnimationFrame(recBoucle);
  var now = ts || performance.now(); if(REC.last && now-REC.last<32) return; REC.last = now;
  if(!REC.mr){                                                                   // préparation de l'animation : l'enregistrement commence avec la lecture
    if(ANIM.lecture){ recImage(); REC.lu = true; recLancer(); recBouton("rec"); }
    else if(!animActif()){ recFin(false); }
    return;
  }
  recImage();
  if(!ANIM.lecture && !REC.fin) REC.fin = now+900;                               // dernière heure atteinte : une seconde d'arrêt sur image
  if(REC.fin && now>=REC.fin) recFin(true);
}
function recLancer(){
  var flux = REC.cv.captureStream(30), opt = {mimeType:REC.mime, videoBitsPerSecond:8000000};
  try{ REC.mr = new MediaRecorder(flux,opt); }catch(e){ REC.mr = new MediaRecorder(flux); }
  REC.parts = [];
  REC.mr.ondataavailable = function(e){ if(e.data && e.data.size) REC.parts.push(e.data); };
  REC.mr.onstop = function(){
    var type = (REC.mr && REC.mr.mimeType) || REC.mime, ext = /mp4/.test(type) ? "mp4" : "webm", hk = (GEO.hoursUse||[])[0] || "";
    if(REC.parts.length){ var blob = new Blob(REC.parts,{type:type.split(";")[0]});
      telechargerBlob(blob,"Quel_Air_animation_"+hk.slice(0,10).replace(/\//g,"-")+"_"+(state.pol==="idx" ? "indice" : ["NO2","O3","PM10","PM2.5","SO2"][+state.pol])+"."+ext); }
    REC.mr = null; REC.parts = [];
  };
  REC.mr.start(1000);
}
function recFin(garder){
  REC.on = false; if(REC.raf){ cancelAnimationFrame(REC.raf); REC.raf = 0; }
  map.off("render",recCopie);
  if(REC.mr){ if(garder || REC.lu) REC.mr.stop(); else REC.mr = null; }
  recBouton("");
  var b = document.getElementById("geoRec"); if(b && REC.lu){ b.textContent = "✓"; b.title = "Vidéo enregistrée"; setTimeout(function(){ if(!REC.on) recBouton(""); },2500); }
}
function recDemarrer(){
  if(REC.on){ if(animActif()) animStop(true); if(REC.mr) recFin(true); else recFin(false); return; }
  REC.mime = recMime(); if(!REC.mime || animMax()<1 || !GEO.stations) return;
  if(animActif()) animStop(true);
  var cont = map.getContainer().getBoundingClientRect(), side = document.getElementById("side"), x0 = 0, mc = map.getCanvas();
  if(!MOBILE && side && !document.body.classList.contains("nopan")){ var rs = side.getBoundingClientRect(); if(rs.width>0 && rs.right<cont.right-300) x0 = Math.max(0,rs.right+6-cont.left); }
  var S = mc.width/cont.width, Wc = (cont.width-x0)*S, Hc = cont.height*S, red = Math.min(1,1920/Wc,1080/Hc);
  REC.cv = REC.cv || document.createElement("canvas"); REC.cv.width = 2*Math.round(Wc*red/2); REC.cv.height = 2*Math.round(Hc*red/2);
  REC.ctx = REC.cv.getContext("2d"); REC.buf = REC.buf || document.createElement("canvas"); REC.bctx = REC.buf.getContext("2d");
  REC.S = S; REC.k = S*red; REC.x0 = x0; REC.cw = cont.width; REC.ch = cont.height; REC.ff = getComputedStyle(document.body).fontFamily || "sans-serif";
  REC.on = true; REC.lu = false; REC.fin = 0; REC.last = 0; REC.mr = null;
  map.on("render",recCopie); map.triggerRepaint();
  recBouton("prep");
  if(state.geoI) animSet(0);                                                     // lecture complète, depuis la première heure
  setTimeout(function(){ if(!REC.on) return; document.getElementById("geoAnim").click(); REC.raf = requestAnimationFrame(recBoucle); },250);
}
(function(){ var b = document.getElementById("geoRec"); if(!b) return; if(!recMime()){ b.hidden = true; return; } b.addEventListener("click",recDemarrer); })();
document.getElementById("hour").addEventListener("input",function(){
  if(animActif()) animStop();
  state.geoI = +this.value; updateScale(); clearTimeout(curDeb); curDeb = setTimeout(function(){ if(popup){ popup.remove(); popup = null; } updateGeo(true); },200);
});
document.getElementById("g25Toggle").addEventListener("change",function(){ state.g25 = this.checked; refresh(); if(perfOuvert()) perfAfficher(); });
document.getElementById("jourToggle").addEventListener("change",function(){
  state.vj = this.checked; if(state.vj && CMP.on) cmpFin();
  if(animActif()) animStop(true);
  if(state.vj && FRISE.on) friseVoir(false);
  refresh(); ventMaj(); legPtsMaj();
  if(expoVu()) expoDetail();
});

