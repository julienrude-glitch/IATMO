/* src/js/population.js */
/* ================= Population exposée =================
   Population légale de chaque commune (INSEE, millésime en vigueur au 1er janvier 2026 ; Mayotte : recensement de 2017), rattachée au
   centroïde de la commune et agrégée en mailles de 0,1° par région (src/population.json, préparé par src/outils/population_prep.py).
   Classe de la carte au centre de gravité de la population de chaque maille : fond krigé (avec la dérive Prev'air quand elle est
   chargée), sans l'effet routier ; indice ou polluant affiché, heure affichée, grille choisie. Outre-mer : dernière heure disponible, ou valeurs prévues après la dernière mesure. */
var POPU = DONNEE("src/donnees/population.json"), EXPO = {pts:null, cache:{}, prom:{}, tok:0, tokD:0, ver:-1, zone:""};
var EXPO_ORDRE = ["11","24","27","28","32","44","52","53","75","76","84","93","94","01","02","03","04","06"];   // métropole, puis DROM
function expoPoints(){
  if(EXPO.pts) return EXPO.pts;
  var out = [], hors = 0;
  POPU.m.forEach(function(m){ var lon = m[0]/100, lat = m[1]/100, dom = domaine(lon,lat);
    if(!dom || !DOM0[dom]){ hors += m[2]; return; }
    out.push({lon:lon, lat:lat, pop:m[2], r:m[3], dom:dom, x:kmX(dom,lon), y:kmY(dom,lat)}); });
  EXPO.pts = out; EXPO.hors = hors; return out;
}
function expoDoms(){ var u = {}; expoPoints().forEach(function(q){ u[q.dom] = 1; }); return Object.keys(u); }
function expoCadre(){                                                            // mailles de population, au format d'un cadre de calcul
  if(EXPO.cad) return EXPO.cad;
  var pts = expoPoints(), n = pts.length, c = {X:new Float64Array(n), Y:new Float64Array(n), LO:new Float64Array(n), LA:new Float64Array(n), dom:new Array(n)};
  pts.forEach(function(q,i){ c.X[i] = q.x; c.Y[i] = q.y; c.LO[i] = q.lon; c.LA[i] = q.lat; c.dom[i] = q.dom; });
  return EXPO.cad = c;
}
function expoCle(hk){ return [GEO.version, hk, state.pol, state.g25 ? 1 : 0].join("|"); }
// Une heure, calculée par tranches de 10 ms : population par classe (0 : sans donnée, 1 à 6), par région, et heure utilisée par territoire
function expoHeure(hk){
  if(EXPO.ver!==GEO.version){ EXPO.cache = {}; EXPO.prom = {}; EXPO.ver = GEO.version; }
  var cle = expoCle(hk); if(EXPO.cache[cle]) return Promise.resolve(EXPO.cache[cle]); if(EXPO.prom[cle]) return EXPO.prom[cle];
  var pts = expoPoints(), P = state.pol==="idx" ? -1 : +state.pol, ver = GEO.version;
  var pr = new Promise(function(res,rej){
    var mods = {}, i = 0, cl = [0,0,0,0,0,0,0], reg = POPU.regions.map(function(){ return [0,0,0,0,0,0,0]; }), dh = {}, K = new Uint8Array(pts.length);   // K : classe de chaque maille (vue journée)
    function modDom(dom){
      var c = mods[dom]; if(c) return c; c = mods[dom] = {hd:domHour(dom,hk), gm:[]};
      if(c.hd){ dh[dom] = c.hd; for(var p=0;p<5;p++) if(P<0 || p===P) c.gm[p] = geoModel(p,hk,dom); }
      return c;
    }
    function finir(){ var r = {hk:hk, cl:cl, reg:reg, dh:dh, prev:estPrev(hk), K:K}; EXPO.cache[cle] = r; res(r); }
    if(kwDispo()){                                                               // en arrière-plan : modèles, puis valeurs aux mailles
      var doms = expoDoms(), pl = P<0 ? [0,1,2,3,4] : [P], l = [];
      doms.forEach(function(dm){ if(domHour(dm,hk)) pl.forEach(function(p){ l.push([p,hk,dm]); }); });
      kwModeles(l,2,"expo").then(function(){
        if(GEO.version!==ver) throw KW_ANNULE;
        var sp = {};
        doms.forEach(function(dm){ var c = modDom(dm); if(c.hd) pl.forEach(function(p){ if(c.gm[p]) (sp[p] || (sp[p] = {}))[dm] = kwSpec(c.gm[p]); }); });
        return kwValeurs(expoCadre(),sp,pl,true,2,"expo");
      }).then(function(r){
        if(GEO.version!==ver){ rej(new Error("données rechargées")); return; }
        for(var j=0;j<pts.length;j++){
          var q = pts[j], c = modDom(q.dom), k = 0;
          if(c.hd) for(var p=0;p<5;p++){ if(!c.gm[p] || !r.C[p]) continue; var v = r.C[p][j]; if(isFinite(v)) k = Math.max(k,classeG(p,v)); }
          K[j] = k; cl[k] += q.pop; reg[q.r][k] += q.pop;
        }
        finir();
      },function(e){ if(GEO.version!==ver){ rej(new Error("données rechargées")); return; } pas(); });   // fil en panne : dans la page
      return;
    }
    pas();
    function pas(){
      if(GEO.version!==ver){ rej(new Error("données rechargées")); return; }
      var t0 = performance.now();
      while(i<pts.length && performance.now()-t0<10){
        var q = pts[i++], c = modDom(q.dom), k = 0;
        if(c.hd) for(var p=0;p<5;p++){ var gm = c.gm[p]; if(!gm) continue; var v = geoVal(gm,p,q.x,q.y,q.lon,q.lat); if(v!=null && isFinite(v)) k = Math.max(k,classeG(p,v)); }
        K[i-1] = k; cl[k] += q.pop; reg[q.r][k] += q.pop;
      }
      if(i<pts.length){ setTimeout(pas,0); return; }
      finir();
    }
  });
  EXPO.prom[cle] = pr; pr.then(function(){ delete EXPO.prom[cle]; },function(){ delete EXPO.prom[cle]; });
  return pr;
}
/* Vue journée : en chaque maille, la pire classe des heures de la journée (fond krigé, comme expoHeure) ; deux heures à la fois */
function expoJour(){
  var hs = (GEO.hoursUse||[]).slice(), cle = "J|"+expoCle(hs[0])+"|"+hs.length;
  if(EXPO.ver!==GEO.version){ EXPO.cache = {}; EXPO.prom = {}; EXPO.ver = GEO.version; }
  if(EXPO.cache[cle]) return Promise.resolve(EXPO.cache[cle]); if(EXPO.prom[cle]) return EXPO.prom[cle];
  var pts = expoPoints(), ver = GEO.version, i = 0, Km = new Uint8Array(pts.length), dh = {};
  var pr = new Promise(function(res,rej){
    (function suite(){
      if(GEO.version!==ver){ rej(new Error("données rechargées")); return; }
      if(i>=hs.length){
        var cl = [0,0,0,0,0,0,0], reg = POPU.regions.map(function(){ return [0,0,0,0,0,0,0]; });
        for(var j=0;j<pts.length;j++){ var k = Km[j], q = pts[j]; cl[k] += q.pop; reg[q.r][k] += q.pop; }
        var r = {hk:hs[0], cl:cl, reg:reg, dh:{}, prev:hs.some(estPrev), jour:true, n:hs.length}; EXPO.cache[cle] = r; res(r); return;
      }
      if(KW.ok && hs[i+1]) expoHeure(hs[i+1]).catch(function(){});
      expoHeure(hs[i]).then(function(r){ var K = r.K; for(var j=0;j<K.length;j++) if(K[j]>Km[j]) Km[j] = K[j]; i++; if(EXPO.jcpt) EXPO.jcpt(i,hs.length); setTimeout(suite,0); },rej);
    })();
  });
  EXPO.prom[cle] = pr; pr.then(function(){ delete EXPO.prom[cle]; },function(){ delete EXPO.prom[cle]; });
  return pr;
}
function popTxt(n){                                                              // 4,2 millions ; 350 000 ; 1 200 (trois chiffres significatifs)
  if(n>=995000){ var m = n/1e6; return (m>=10 ? Math.round(m) : Math.round(m*10)/10).toLocaleString("fr-FR")+" million"+(m>=1.95 ? "s" : ""); }
  if(n>=1000){ var e = Math.pow(10,Math.max(0,Math.floor(Math.log10(n))-2)); return (Math.round(n/e)*e).toLocaleString("fr-FR"); }
  return Math.round(n/10)*10>0 ? (Math.round(n/10)*10).toLocaleString("fr-FR") : "0";
}
function habTxt(n){ return / millions?$/.test(popTxt(n)) ? " d'habitants" : " habitants"; }   // 4,2 millions d'habitants, mais 3 670 habitants
function pctTxt0(n,t){ if(!t) return "0 %"; var p = 100*n/t; return (p>0 && p<1 ? "moins de 1" : Math.round(p).toLocaleString("fr-FR"))+" %"; }
var POL_ART = ["le NO₂","l'O₃","les PM₁₀","les PM₂,₅","le SO₂"];
function expoCible(){ return state.pol==="idx" ? "l'indice" : POL_ART[+state.pol]; }
function expoBarre(cl,tot){
  return '<div class="expoBar" role="img" aria-label="Répartition de la population par classe : '+[1,2,3,4,5,6,0].filter(function(k){ return tot && cl[k]/tot>=0.0005; }).map(function(k){ return (k ? lib(k) : "sans donnée")+" "+pctTxt0(cl[k],tot); }).join(", ")+'">'+[1,2,3,4,5,6,0].map(function(k){ var w = tot ? 100*cl[k]/tot : 0; if(w<0.05) return "";
    return '<i style="width:'+w.toFixed(2)+'%;background:'+(k ? CLASSES[k].col : "rgba(255,255,255,.12)")+'" title="'+(k ? lib(k) : "Sans donnée")+" : "+popTxt(cl[k])+" ("+pctTxt0(cl[k],tot)+')"></i>'; }).join("")+'</div>';
}
function expoApres(r){ return !!(r && r.prev && GEO.prevApres); }                  // après-demain : indice journalier prévu, sans heure
function expoPhrase(r,court){
  var cl = r.cl, tot = POPU.total, n3 = cl[3]+cl[4]+cl[5]+cl[6], h = expoApres(r) ? "" : +r.hk.slice(11,13)+" h"+(r.prev ? " (prévision)" : "");
  var quand = r.jour ? "au moins une heure le "+frDate(r.hk.slice(0,10).replace(/\//g,"-")).slice(0,5) : expoApres(r) ? "après-demain ("+frDate(r.hk.slice(0,10).replace(/\//g,"-")).slice(0,5)+", indice journalier prévu)" : "à "+h;
  if(n3>=50) return "En France, <b>"+popTxt(n3)+"</b>"+habTxt(n3)+" ("+pctTxt0(n3,tot)+") en air dégradé ou pire "+quand+(state.pol==="idx" ? "" : " pour "+POL_ART[+state.pol])+".";
  if(r.jour) quand = "le "+frDate(r.hk.slice(0,10).replace(/\//g,"-")).slice(0,5)+", à aucune heure";
  return "En France, aucun habitant en air dégradé ou pire "+quand+(state.pol==="idx" ? "" : " pour "+POL_ART[+state.pol])+(cl[2]>=50 ? " ; <b>"+popTxt(cl[2])+"</b> ("+pctTxt0(cl[2],tot)+") en air moyen." : ".");
}
function expoPanneau(r){
  var tot = POPU.total;
  document.getElementById("expoBar").innerHTML = expoBarre(r.cl,tot);
  document.getElementById("expoTxt").innerHTML = expoPhrase(r)+' <button type="button" class="lienBtn" id="expoBtn">Détail</button>';
  document.getElementById("expoBtn").addEventListener("click",expoOuvrir);
}
function expoMaj(){
  if(INTEGRE || typeof EXPO==="undefined" || !EXPO || typeof POPU!=="object") return;
  var box = document.getElementById("expoBox"); if(!box) return;
  var hk = GEO.stations && !GEO.sim ? geoHour() : null; box.hidden = !hk; if(!hk) return;
  var tok = ++EXPO.tok;
  if(jourActif()){                                                               // vue journée : pire heure de chaque maille
    var cj = EXPO.ver===GEO.version && EXPO.cache["J|"+expoCle(GEO.hoursUse[0])+"|"+GEO.hoursUse.length];
    if(cj){ expoPanneau(cj); return; }
    document.getElementById("expoTxt").textContent = "Calcul des heures de la journée…";
    EXPO.jcpt = function(i,n){ if(tok===EXPO.tok && jourActif()) document.getElementById("expoTxt").textContent = "Calcul des heures de la journée… "+i+"/"+n; };
    clearTimeout(EXPO.t); EXPO.t = setTimeout(function(){ expoJour().then(function(r){ if(tok===EXPO.tok && jourActif()) expoPanneau(r); },function(){}); },60);
    return;
  }
  var c = EXPO.cache[expoCle(hk)];
  if(c && EXPO.ver===GEO.version){ expoPanneau(c); return; }
  clearTimeout(EXPO.t); EXPO.t = setTimeout(function(){ expoHeure(hk).then(function(r){ if(tok===EXPO.tok) expoPanneau(r); if(expoVu()) expoDetail(); },function(){}); }, animActif() ? 700 : 60);
}
/* Volet « Population exposée » : heure affichée, heure par heure sur la journée, par région ; export Excel */
function expoVu(){ var b = document.getElementById("expo"); return b && b.classList.contains("on"); }
function expoOuvrir(){ var b = document.getElementById("expo"); b.classList.add("on"); b.scrollTop = 0; b.querySelector(".sheetClose").focus(); expoDetail(); }
function expoDetail(){
  var hs = (GEO.hoursUse||[]).slice(), hk = geoHour(), tok = ++EXPO.tokD, res = [], i = 0;
  if(!hk || !GEO.stations){ return; }
  var jour = frDate(hk.slice(0,10).replace(/\//g,"-")), g = state.g25 ? "grille européenne révisée en 2025" : "grille européenne de 2020";
  var vj = jourActif(), base = function(){ return vj ? expoJour() : expoHeure(hk); };   // vue journée : pire heure de chaque maille
  document.getElementById("expoSous").textContent = "Habitants par classe de "+expoCible()+" ("+g+"), le "+jour+". Fond krigé de la carte, sans l'effet routier près des axes."+(vj ? " Vue journée : chiffres et tableau à la pire heure de chaque maille ; graphique heure par heure." : "");
  var el = document.getElementById("expoHeures"), ht = document.getElementById("expoHeuresT");
  if(GEO.prevApres && estPrev(hk)){                                               // après-demain : un seul indice journalier
    if(ht) ht.hidden = true; el.innerHTML = ""; EXPO.jour = [];
    expoHeure(hk).then(function(r){ if(tok!==EXPO.tokD) return; expoKpi(r); expoRegions(r,[]); }); return;
  }
  if(ht) ht.hidden = false;
  el.innerHTML = '<p class="muted">Calcul des heures de la journée… <b class="expoCpt">0/'+hs.length+'</b></p>';
  base().then(function(r){ if(tok!==EXPO.tokD) return; expoKpi(r); expoRegions(r,null); },function(){});
  (function suite(){
    if(tok!==EXPO.tokD || !expoVu()) return;
    if(i>=hs.length){ EXPO.jour = res; el.innerHTML = expoGraphe(res,vj ? null : hk); expoCourbesInit(res,vj ? null : hk); expoKpiPic(res); base().then(function(r){ if(tok===EXPO.tokD) expoRegions(r,res); },function(){}); return; }
    if(KW.ok) for(var a=1;a<=2;a++) if(hs[i+a]) expoHeure(hs[i+a]).catch(function(){});    // fils de calcul : les heures suivantes en même temps
    expoHeure(hs[i]).then(function(r){ res.push(r); i++; var cpt = el.querySelector(".expoCpt"); if(cpt) cpt.textContent = i+"/"+hs.length; setTimeout(suite,0); },function(){});
  })();
}
function expoKpi(r){
  var tot = POPU.total, cl = r.cl, n3 = cl[3]+cl[4]+cl[5]+cl[6], ap = expoApres(r), h = +r.hk.slice(11,13)+" h"+(r.prev ? ", prévision" : ""), a_ = r.jour ? "pire heure" : ap ? "après-demain" : "à "+h;
  var tuile = function(lab,v,s,cls){ return '<div class="kpi"><div class="kl">'+lab+'</div><div class="kv'+(cls ? " "+cls : "")+'">'+v+'</div><div class="ks">'+s+'</div></div>'; };
  var dh = Object.keys(r.dh).filter(function(d){ return d!=="metro" && r.dh[d]!==r.hk; }), dq = Object.keys(r.dh).filter(function(d){ return d!=="metro" && prevDom(d,r.hk) && !domJour(d,r.hk); });
  var dm = DROM.filter(function(x){ return domJour(x[0],r.hk); }).map(function(x){ return x[1]; });
  var nomD = function(d){ var n = DROM.filter(function(x){ return x[0]===d; })[0]; return n ? n[1] : d; };
  document.getElementById("expoKpi").innerHTML = '<div class="kpis">'+
    tuile("Dégradé ou pire, "+a_, popTxt(n3), pctTxt0(n3,tot)+" des "+popTxt(tot)+habTxt(tot), n3>=50 ? "mauvais" : "bon")+
    tuile("Air moyen, "+a_, popTxt(cl[2]), pctTxt0(cl[2],tot)+" des habitants")+
    tuile("Air bon, "+a_, popTxt(cl[1]), pctTxt0(cl[1],tot)+" des habitants", "bon")+
    (ap ? '<div class="kpi"><div class="kl">Après-demain</div><div class="kv">'+frDate(r.hk.slice(0,10).replace(/\//g,"-")).slice(0,5)+'</div><div class="ks">indice journalier prévu, expérimental</div></div>' :
    '<div class="kpi" id="expoPic"><div class="kl">Au plus fort de la journée</div><div class="kv">…</div><div class="ks">calcul des 24 heures</div></div>')+'</div>'+
    expoBarre(cl,tot)+expoLegende(cl,tot)+
    (dh.length ? '<p class="muted">Outre-mer, dernière heure disponible : '+dh.map(function(d){ return nomD(d)+" "+(+r.dh[d].slice(11,13))+" h"; }).join(", ")+".</p>" : "")+
    (dq.length ? '<p class="muted">Outre-mer, valeurs prévues à partir des dernières mesures : '+dq.map(function(d){ return nomD(d)+" (mesures jusqu'à "+(+GEO.domPrev[d].fin.slice(11,13))+" h)"; }).join(", ")+".</p>" : "")+
    (dm.length ? '<p class="muted">Outre-mer, PM₁₀ seuls, moyenne prévue de la journée : '+dm.join(", ")+".</p>" : "");
}
// Légende sous la barre : toutes les classes sur une même ligne (une colonne chacune : libellé, puis effectif et part)
var EXPO_COURT = {1:"Bon",2:"Moyen",3:"Dégradé",4:"Mauvais",5:"Très mauv.",6:"Extr. mauv."};
function popCourt(n){ return n>=995000 ? popTxt(n).replace(/ millions?$/," M") : popTxt(n); }
function expoLegende(cl,tot){
  var ks = [1,2,3,4,5,6].concat(cl[0]>=50 ? [0] : []);
  return '<div class="expoLeg" style="grid-template-columns:repeat('+ks.length+',minmax(0,1fr))">'+ks.map(function(k){
    var c = k ? CLASSES[k].col : "rgba(255,255,255,.12)", l = k ? lib(k) : "Sans donnée", lc = k ? EXPO_COURT[k] : "Sans donnée";
    return '<span title="'+l+" : "+popTxt(cl[k])+" ("+pctTxt0(cl[k],tot)+')"><span class="t"><i style="background:'+c+'"></i><span class="ll">'+l+'</span><span class="lc">'+lc+'</span></span>'+
      '<span class="v"><span class="nl">'+popTxt(cl[k])+" ("+pctTxt0(cl[k],tot)+')</span><span class="nc">'+pctTxt0(cl[k],tot)+"<br>"+popCourt(cl[k])+"</span></span></span>"; }).join("")+'</div>';
}
function expoKpiPic(res){
  var best = null, bn = -1; res.forEach(function(r){ var n = r.cl[3]+r.cl[4]+r.cl[5]+r.cl[6]; if(n>bn){ bn = n; best = r; } });
  var el = document.getElementById("expoPic"); if(!el || !best) return;
  el.querySelector(".kv").textContent = popTxt(bn); el.querySelector(".kv").className = "kv"+(bn>=50 ? " mauvais" : " bon");
  el.querySelector(".ks").textContent = bn>=50 ? "en air dégradé ou pire ("+pctTxt0(bn,POPU.total)+") à "+(+best.hk.slice(11,13))+" h"+(best.prev ? ", prévision" : "") : "aucun habitant en air dégradé ou pire dans la journée";
}
/* Heure par heure : courbes empilées de la part des habitants par classe, France entière ou région choisie dans la liste.
   Le bouton ▶ trace la journée de 0 h à 23 h (environ 10 s ; 7 s jusqu'au 14/12/2026), curseur et relevé de l'heure atteinte ; survol ou toucher : relevé
   de l'heure pointée. Heures prévues hachurées, trait blanc : heure affichée sur la carte. */
var EXPO_ANIM = {raf:0, p:1, on:false, t:0, dur:10000};
function expoZoneVals(r){
  if(!EXPO.zone) return r.cl;
  var i = POPU.regions.findIndex(function(x){ return x[0]===EXPO.zone; }); return i>=0 && r.reg[i] ? r.reg[i] : r.cl;
}
function expoGraphe(res,hkAff){
  var opts = EXPO_ORDRE.map(function(c){ return POPU.regions.filter(function(y){ return y[0]===c; })[0]; }).filter(Boolean)   // régions par ordre alphabétique, DROM compris
    .sort(function(a,b){ return a[1].localeCompare(b[1],"fr",{sensitivity:"base"}); })
    .map(function(x){ return '<option value="'+x[0]+'"'+(EXPO.zone===x[0] ? " selected" : "")+">"+esc(x[1])+"</option>"; }).join("");
  if(EXPO.zone && opts.indexOf('value="'+EXPO.zone+'"')<0) EXPO.zone = "";
  return '<div class="expoCtl"><button type="button" id="expoJouer" class="mini" title="Tracer la journée de 0 h à 23 h" aria-label="Tracer la journée de 0 h à 23 h">▶</button>'+
    '<select id="expoZone" aria-label="Territoire du graphique"><option value="">France entière (métropole et DROM)</option>'+opts+'</select></div>'+
    '<div id="expoLu" class="expoLu"></div><div id="expoSvg"></div>'+
    '<p class="axleg">Part des habitants dans chaque classe de '+expoCible()+', heure par heure (courbes empilées) ; heures prévues hachurées ; trait blanc : heure affichée sur la carte. ▶ trace la journée de 0 h à 23 h ; survolez ou touchez le graphique pour lire une heure.</p>';
}
function expoCourbesInit(res,hkAff){
  var sel = document.getElementById("expoZone"), bt = document.getElementById("expoJouer"); if(!sel || !bt) return;
  EXPO.res = res; EXPO.hkAff = hkAff; expoAnimStop(); EXPO_ANIM.p = 1;
  sel.addEventListener("change",function(){ EXPO.zone = this.value; expoAnimStop(); EXPO_ANIM.p = 1; expoCourbes(); });
  bt.addEventListener("click",function(){
    if(EXPO_ANIM.on){ expoAnimStop(); return; }                                   // pause
    if(EXPO_ANIM.p>=1) EXPO_ANIM.p = 0;                                            // relance depuis 0 h
    EXPO_ANIM.on = true; EXPO_ANIM.t = 0; bt.textContent = "❚❚"; bt.title = "Pause"; bt.setAttribute("aria-label","Pause");
    EXPO_ANIM.raf = requestAnimationFrame(expoAnimPas);
  });
  expoCourbes();
}
function expoAnimStop(){
  if(EXPO_ANIM.raf) cancelAnimationFrame(EXPO_ANIM.raf); EXPO_ANIM.raf = 0; EXPO_ANIM.on = false;
  var bt = document.getElementById("expoJouer");
  if(bt){ var fin = EXPO_ANIM.p>=1; bt.textContent = fin ? "▶" : "▶"; bt.title = fin ? "Tracer la journée de 0 h à 23 h" : "Reprendre"; bt.setAttribute("aria-label",bt.title); }
}
function expoAnimPas(ts){
  if(!EXPO_ANIM.on) return;
  if(!document.getElementById("expoSvg") || !expoVu()){ expoAnimStop(); return; }
  if(EXPO_ANIM.t) EXPO_ANIM.p = Math.min(1,EXPO_ANIM.p+(ts-EXPO_ANIM.t)/EXPO_ANIM.dur);
  EXPO_ANIM.t = ts; expoRevele(EXPO_ANIM.p);
  if(EXPO_ANIM.p>=1){ expoAnimStop(); expoLire(null); return; }
  EXPO_ANIM.raf = requestAnimationFrame(expoAnimPas);
}
function expoCourbes(){
  var res = EXPO.res||[], hkAff = EXPO.hkAff, box = document.getElementById("expoSvg"); if(!box) return;
  var W = Math.max(300,Math.min(1040,Math.round(box.clientWidth || 760))), H = Math.round(Math.max(190,Math.min(280,W*0.33)));
  var x0 = 40, x1 = W-10, yT = 10, yB = H-28, n = res.length, o = [];
  var X = function(i){ return n>1 ? x0+i*(x1-x0)/(n-1) : (x0+x1)/2; }, Y = function(f){ return yB-f*(yB-yT); };
  EXPO.geo = {x0:x0, x1:x1, yT:yT, yB:yB, n:n, W:W, H:H, X:X};
  var vals = res.map(function(r){ var v = expoZoneVals(r), s = 0; for(var k=0;k<7;k++) s += v[k]; return {v:v, s:s||1}; });
  o.push('<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" style="max-width:100%;height:auto;touch-action:pan-y" role="img" aria-label="Part des habitants par classe, heure par heure, '+esc(expoZoneNom())+'">'+
    '<defs><clipPath id="expoClip"><rect id="expoClipR" x="'+(x0-1)+'" y="0" width="'+(x1-x0+2)+'" height="'+H+'"/></clipPath>'+
    '<pattern id="expoH" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="2.5" height="6" fill="rgba(13,27,36,.45)"/></pattern></defs>');
  [0,0.25,0.5,0.75,1].forEach(function(f){ o.push('<path d="M'+x0+' '+Y(f).toFixed(1)+'H'+x1+'" stroke="rgba(255,255,255,'+(f ? .08 : .25)+')"/><text x="'+(x0-6)+'" y="'+(Y(f)+4).toFixed(1)+'" class="ax" text-anchor="end">'+Math.round(f*100)+' %</text>'); });
  o.push('<g clip-path="url(#expoClip)">');
  if(n>1){
    var bas = res.map(function(){ return 0; });
    [1,2,3,4,5,6,0].forEach(function(k){
      var haut = bas.map(function(b,i){ return b+vals[i].v[k]/vals[i].s; });
      if(haut.every(function(h,i){ return h-bas[i]<=1e-9; })){ bas = haut; return; }
      var d = "M"+X(0).toFixed(1)+" "+Y(haut[0]).toFixed(1);
      for(var i=1;i<n;i++) d += "L"+X(i).toFixed(1)+" "+Y(haut[i]).toFixed(1);
      for(i=n-1;i>=0;i--) d += "L"+X(i).toFixed(1)+" "+Y(bas[i]).toFixed(1);
      o.push('<path d="'+d+'Z" fill="'+(k ? CLASSES[k].col : "rgba(255,255,255,.12)")+'" stroke="rgba(13,27,36,.55)" stroke-width="0.8" stroke-linejoin="round"/>');
      bas = haut;
    });
    var ip = res.findIndex(function(r){ return r.prev; });
    if(ip>=0){ var xp = ip>0 ? (X(ip-1)+X(ip))/2 : x0; o.push('<rect x="'+xp.toFixed(1)+'" y="'+yT+'" width="'+(x1-xp).toFixed(1)+'" height="'+(yB-yT)+'" fill="url(#expoH)" pointer-events="none"/>'); }
    var ia = res.findIndex(function(r){ return r.hk===hkAff; });
    if(ia>=0) o.push('<path d="M'+X(ia).toFixed(1)+' '+(yT-2)+'V'+(yB+2)+'" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 3" pointer-events="none"/>');
  }
  o.push('</g>');
  var pasH = (x1-x0)/Math.max(1,n-1)*3>=26 ? 3 : 6;
  res.forEach(function(r,i){ var h = +r.hk.slice(11,13); if(h%pasH===0 || n<=12) o.push('<text x="'+X(i).toFixed(1)+'" y="'+(yB+17)+'" class="ax" text-anchor="middle">'+h+' h</text>'); });
  o.push('<g id="expoCur" style="display:none" pointer-events="none"><path d="M0 '+(yT-4)+'V'+(yB+4)+'" stroke="#fff" stroke-width="1.4"/></g>');
  o.push('<rect x="'+x0+'" y="'+yT+'" width="'+(x1-x0)+'" height="'+(yB-yT)+'" fill="transparent" id="expoZoneSurv"/></svg>');
  box.innerHTML = o.join("");
  var sv = document.getElementById("expoZoneSurv"), svg = box.querySelector("svg");
  var pointe = function(e){ if(EXPO_ANIM.on) return; var r = svg.getBoundingClientRect(), x = (e.clientX-r.left)*W/r.width, i = Math.round((x-x0)/((x1-x0)/Math.max(1,n-1)));
    i = Math.max(0,Math.min(n-1,i)); expoCurseur(X(i)); expoLire(i); };
  sv.addEventListener("pointermove",pointe); sv.addEventListener("pointerdown",pointe);
  sv.addEventListener("pointerleave",function(e){ if(EXPO_ANIM.on || e.pointerType==="touch") return; expoCurseur(null); expoLire(null); });   // au doigt, le relevé reste jusqu'au toucher suivant
  expoRevele(EXPO_ANIM.p); expoLire(null);
}
function expoZoneNom(){ if(!EXPO.zone) return "France entière"; var x = POPU.regions.filter(function(y){ return y[0]===EXPO.zone; })[0]; return x ? x[1] : "France entière"; }
function expoCurseur(x){ var c = document.getElementById("expoCur"); if(!c) return; if(x==null){ c.style.display = "none"; return; } c.style.display = ""; c.setAttribute("transform","translate("+x.toFixed(1)+",0)"); }
function expoRevele(p){                                                            // part tracée de la journée (0 à 1), curseur et relevé de l'heure atteinte
  var g = EXPO.geo, r = document.getElementById("expoClipR"); if(!g || !r) return;
  var xc = g.x0+p*(g.x1-g.x0); r.setAttribute("width",Math.max(0,xc-g.x0+1).toFixed(1));
  if(p<1){ expoCurseur(xc); expoLire(Math.max(0,Math.min(g.n-1,Math.floor(p*(g.n-1)+1e-6)))); } else if(!EXPO_ANIM.on) expoCurseur(null);
}
function expoLire(i){                                                              // relevé : une heure (i), ou l'heure affichée sur la carte (null)
  var el = document.getElementById("expoLu"), res = EXPO.res||[]; if(!el || !res.length) return;
  if(i==null){ i = res.findIndex(function(r){ return r.hk===EXPO.hkAff; }); if(i<0) i = res.length-1; }
  var r = res[i], v = expoZoneVals(r), s = 0, k; for(k=0;k<7;k++) s += v[k];
  var n3 = v[3]+v[4]+v[5]+v[6];
  el.innerHTML = '<b>'+esc(expoZoneNom())+', '+(+r.hk.slice(11,13))+' h</b>'+(r.prev ? " (prévision)" : "")+' · '+
    [1,2,3,4,5,6,0].filter(function(q){ return v[q]>=50; }).map(function(q){ return '<span title="'+(q ? lib(q) : "Sans donnée")+" : "+popTxt(v[q])+'"><i style="background:'+(q ? CLASSES[q].col : "rgba(255,255,255,.12)")+'"></i>'+(q ? (MOBILE ? EXPO_COURT[q] : lib(q)) : "Sans donnée")+" "+pctTxt0(v[q],s)+"</span>"; }).join(" ")+
    ' · <span class="n3">dégradé ou pire : '+(n3>=50 ? popTxt(n3)+" ("+pctTxt0(n3,s)+")" : "aucun habitant")+"</span>";
}
function expoRegions(r,jour){
  var noms = {}; POPU.regions.forEach(function(x,i){ noms[x[0]] = i; });
  var lignes = EXPO_ORDRE.filter(function(c){ return noms[c]!=null; }).map(function(c){
    var i = noms[c], v = r.reg[i], t = v.reduce(function(a,b){ return a+b; },0), n3 = v[3]+v[4]+v[5]+v[6], pic = null, pn = -1;
    (jour||[]).forEach(function(q){ var w = q.reg[i], m = w[3]+w[4]+w[5]+w[6]; if(m>pn){ pn = m; pic = q; } });
    return {c:c, nom:POPU.regions[i][1], t:t, n3:n3, v:v, pic:pic, pn:pn};
  });
  var h = r.jour ? "(pire heure de la journée)" : expoApres(r) ? "après-demain" : "à "+(+r.hk.slice(11,13))+" h";
  var html = '<table class="expoT"><thead><tr><th>Région</th><th>Habitants</th><th>Dégradé ou pire '+h+'</th><th>Au plus fort de la journée</th><th>Répartition '+h+'</th></tr></thead><tbody>'+
    lignes.map(function(L){ return "<tr><td>"+esc(L.nom)+"</td><td>"+popTxt(L.t)+"</td><td>"+(L.n3>=50 ? popTxt(L.n3)+" ("+pctTxt0(L.n3,L.t)+")" : "—")+"</td><td>"+
      (jour ? (L.pn>=50 ? popTxt(L.pn)+" ("+pctTxt0(L.pn,L.t)+") à "+(+L.pic.hk.slice(11,13))+" h" : "—") : "…")+"</td><td>"+expoBarre(L.v,L.t)+"</td></tr>"; }).join("")+"</tbody>";
  // Total : somme des régions ; au plus fort de la journée, pic national (les pics régionaux ne tombent pas à la même heure)
  var T = expoTotal(lignes,jour);
  html += '<tfoot><tr class="tot"><td>Total</td><td>'+popTxt(T.t)+"</td><td>"+(T.n3>=50 ? popTxt(T.n3)+" ("+pctTxt0(T.n3,T.t)+")" : "—")+"</td><td>"+
    (jour ? (T.pn>=50 ? popTxt(T.pn)+" ("+pctTxt0(T.pn,T.t)+") à "+(+T.pic.hk.slice(11,13))+" h" : "—") : "…")+"</td><td>"+expoBarre(T.v,T.t)+"</td></tr></tfoot></table>";
  document.getElementById("expoReg").innerHTML = html; EXPO.lignes = lignes; EXPO.r = r;
}
function expoTotal(lignes,jour){
  var v = [0,0,0,0,0,0,0], t = 0; lignes.forEach(function(L){ t += L.t; for(var k=0;k<7;k++) v[k] += L.v[k]; });
  var pic = null, pn = -1; (jour||[]).forEach(function(q){ var m = 0; lignes.forEach(function(L){ var i = POPU.regions.findIndex(function(x){ return x[0]===L.c; }), w = q.reg[i]; m += w[3]+w[4]+w[5]+w[6]; }); if(m>pn){ pn = m; pic = q; } });
  return {t:t, v:v, n3:v[3]+v[4]+v[5]+v[6], pic:pic, pn:pn};
}
function expoExcel(btn){
  var r = EXPO.r, jour = EXPO.jour; if(!r){ return; }
  var t0 = btn.textContent, ent = function(v){ return v==null ? null : {v:Math.round(v), s:4}; }, Hd = function(t){ return {v:t, s:1}; }, tot = POPU.total;
  try{
    var H = [[Hd("Heure"),Hd("Statut")].concat([1,2,3,4,5,6].map(function(k){ return Hd(lib(k)+" (habitants)"); }),[Hd("Sans donnée (habitants)"),Hd("Dégradé ou pire (habitants)"),Hd("Dégradé ou pire (%)")])];
    (jour||[r]).forEach(function(q){ var n3 = q.cl[3]+q.cl[4]+q.cl[5]+q.cl[6];
      H.push([expoApres(q) ? "journée" : q.hk.slice(11,13)+" h", expoApres(q) ? "indice journalier prévu" : q.prev ? "prévision" : "mesures"].concat([1,2,3,4,5,6].map(function(k){ return ent(q.cl[k]); }),[ent(q.cl[0]), ent(n3), {v:Math.round(1000*n3/tot)/10, s:2}])); });
    var Rg = [[Hd("Région"),Hd("Habitants")].concat([1,2,3,4,5,6].map(function(k){ return Hd(lib(k)+(r.jour ? " (pire heure de la journée)" : expoApres(r) ? " (journée)" : " à "+(+r.hk.slice(11,13))+" h")); }),[Hd("Sans donnée"),Hd("Pic de la journée, dégradé ou pire (habitants)"),Hd("Heure du pic")])];
    (EXPO.lignes||[]).forEach(function(L){ Rg.push([L.nom, ent(L.t)].concat([1,2,3,4,5,6].map(function(k){ return ent(L.v[k]); }),[ent(L.v[0]), L.pic && L.pn>=50 ? ent(L.pn) : null, L.pic && L.pn>=50 ? (+L.pic.hk.slice(11,13))+" h" : ""])); });
    if(EXPO.lignes && EXPO.lignes.length){                                           // Total : sommes des colonnes (formules), pic national calculé
      var n = EXPO.lignes.length, T = expoTotal(EXPO.lignes,jour), somme = function(c,ix){ var s = 0; EXPO.lignes.forEach(function(L){ s += Math.round(ix==null ? L.t : L.v[ix]); }); return {f:"SUM("+c+"2:"+c+(n+1)+")", v:s, s:8}; };
      Rg.push([{v:"Total", s:7}, somme("B")].concat([1,2,3,4,5,6].map(function(k,i){ return somme("CDEFGH"[i],k); }),[somme("I",0), T.pn>=50 ? {v:Math.round(T.pn), s:8} : null, T.pic && T.pn>=50 ? {v:(+T.pic.hk.slice(11,13))+" h", s:7} : ""]));
    }
    var I = [[{v:"Quel Air – population exposée", s:5}],[],[{v:"Classe",s:7}, "Classe de "+expoCible()+", "+(state.g25 ? "grille européenne révisée en 2025" : "grille européenne de 2020")],
      [{v:"Jour",s:7}, frDate(r.hk.slice(0,10).replace(/\//g,"-"))+(expoApres(r) ? " : indice journalier prévu par Quel Air (expérimental ; maximum horaire pour le NO₂ et l'ozone, moyenne pour les particules), métropole ; Guadeloupe, Martinique et Guyane : PM₁₀ seuls" : GEO.prevDemain ? " (heures de Paris ; Guadeloupe, Martinique et Guyane : moyenne prévue des PM₁₀ sur la journée)" : " (heures de Paris ; outre-mer : dernière heure disponible, ou valeurs prévues après la dernière mesure)")],
      [{v:"Population",s:7}, POPU.source+" ; "+popTxt(tot)+" habitants (métropole et DROM)."],
      [{v:"Méthode",s:7}, "Population de chaque commune rattachée à son centroïde, agrégée en mailles de 0,1° par région ; classe de la carte Quel Air (fond krigé, dérive Prev'air quand elle est chargée, sans l'effet routier près des axes) au centre de gravité de la population de chaque maille. Heures prévues : prévision Quel Air."],
      [{v:"Limites",s:7}, "Exposition au fond, à l'adresse de résidence, sans les déplacements ni la proximité des grands axes ; les communes étendues (Guyane notamment) sont réduites à un point."],
      [{v:"Total",s:7}, "Feuille Régions : dernière ligne, sommes des régions ; le pic de la journée y est le pic national, les pics régionaux ne tombant pas à la même heure."]];
    var gs = jour && jour.length>1 ? [{type:"line", titre:"Habitants en air dégradé ou pire, heure par heure", r0:0, r1:1, r2:H.length-1, cat:0, series:[{col:9, couleur:"D1495B"}], ty:"habitants", pos:[11,1,22,20]}] : [];
    var nomF = "Quel_Air_population_exposee_"+r.hk.slice(0,10).replace(/\//g,"-")+"_"+(state.pol==="idx" ? "indice" : ["NO2","O3","PM10","PM2.5","SO2"][+state.pol])+".xlsx";
    telechargerBlob(XLSX_ECR.classeur([{nom:"Heures", lignes:H, larg:[8,11,12,12,12,12,13,14,13,14,12], fige:0, graphiques:gs, premiere:true},{nom:"Régions", lignes:Rg, larg:[28,12,12,12,12,12,13,14,12,18,10], fige:0},{nom:"Informations", lignes:I, larg:[14,110]}],"Quel Air – population exposée"),nomF);
    btn.textContent = "Fichier enregistré"; setTimeout(function(){ btn.textContent = t0; },2500);
  }catch(e){ btn.textContent = "Échec de l'export"; setTimeout(function(){ btn.textContent = t0; },3000); if(window.console) console.error(e); }
}
(function(){
  var box = document.getElementById("expo"); if(!box) return;
  var close = box.querySelector(".sheetClose");
  function fermer(){ box.classList.remove("on"); var b = document.getElementById("expoBtn"); if(b && !MOBILE) b.focus(); }
  close.addEventListener("click",fermer);
  box.addEventListener("click",function(e){ if(e.target===box) fermer(); });
  document.addEventListener("keydown",function(e){ if(e.key==="Escape" && box.classList.contains("on")) fermer(); });
  document.getElementById("expoXlsx").addEventListener("click",function(){ expoExcel(this); });
})();
