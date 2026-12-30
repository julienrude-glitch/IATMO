/* src/js/evaluation.js */
/* ================= Onglet Évaluation =================
   Indicateurs calculés dans le navigateur sur les mesures du jour (métropole) :
   validation croisée « station retirée tour à tour » du krigeage, avec et sans la dérive Prev'air ; taux de bonne classe (grille
   européenne) ; indicateur de qualité de modélisation MQI de FAIRMODE et diagramme cible ;
   journal des copies de la tâche GitHub et arrivée des heures du LCSQA. */
/* MQI du guide FAIRMODE, version 4.1 (septembre 2026, tableau 1 inchangé depuis la 4.0 de mai 2026, directive 2024/2881), pour NO₂, O₃, PM₁₀, PM₂,₅ : valeur limite LV, U_r,fix,
   β court terme, plancher U∅ et période d'évaluation (NO₂ horaire, O₃ maximum journalier sur 8 h, particules moyenne journalière).
   MQI = RMSE / √(RMS_U² + RMS_UM²), avec U_M = β·U, soit RMSE / (√(1+β²)·RMS_U). Mise à jour des paramètres annoncée pour fin 2026. */
var FAIRMODE = {lv:[200,120,45,25], ur:[0.15,0.15,0.25,0.25], beta:[3.2,2.2,2.2,2.5], u0:[3,10,4,3], per:["valeurs horaires","maximum journalier sur 8 h","moyenne journalière","moyenne journalière"], version:"4.1 (septembre 2026)"};
function uObs(p,o){ var F = FAIRMODE; return o<=F.lv[p] ? F.u0[p]+(F.ur[p]*F.lv[p]-F.u0[p])*o/F.lv[p] : F.ur[p]*o; }   // U∅ à 0, linéaire jusqu'à U_r·LV, puis proportionnelle
function mqi90(v){ v = v.slice().sort(function(a,b){ return a-b; }); var ns = v.length; if(!ns) return null; var q = 0.9*ns, k = Math.floor(q); return k<1 ? v[0] : k>=ns ? v[ns-1] : v[k-1]+(v[k]-v[k-1])*(q-k); }
var PERF = {key:"", res:null, busy:false, pol:0, tache:0, journal:null, journalErr:null, arrivees:null, insee:null, coh:{}, cohBusy:false, msg:""};
var SUIVI_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/suivi/";
function perfAuj(){ return GEO.rejeu ? "le "+frDate(GEO.rejeu.jour).slice(0,5) : "aujourd'hui"; }   // journée évaluée
function perfOuvert(){ var b = document.getElementById("perf"); return !!(b && b.classList.contains("on")); }
function perfEtat(t){ var el = document.getElementById("perfEtat"); if(el){ el.textContent = t||""; el.style.display = t ? "" : "none"; } }
// Importance par permutation exprimée en % de l'erreur du candidat (même jour, même jeu de test) : les hausses, souvent inférieures à 1 µg/m³, ne s'arrondissent pas à 0
function impPct(imp,e){ var o = {}; Object.keys(imp).forEach(function(c){ o[c] = imp[c]==null ? null : 100*imp[c]/e; }); return o; }
function pctTxt(v){ var r = Math.round(v); return r<1 ? "< 1" : String(r); }
function pfr(v,d){ if(v==null || !isFinite(v)) return "—"; var t = v.toFixed(d==null?1:d); if(/^-0(\.0*)?$/.test(t)) t = t.slice(1); return t.replace(".",",").replace("-","−"); }   // pas de « −0 » une fois arrondi
function hk2h(hk){ return +hk.slice(11,13); }
// Heures de métropole suffisamment renseignées (au moins 40 % des stations de l'heure la plus fournie)
function perfHeures(){
  var hs = (GEO.hoursMes||GEO.hoursUse||[]).filter(function(h){ return !estPrev(h); }), st = (GEO.stations||[]).filter(function(s){ return s.dom==="metro"; }), c = {}, mx = 0;
  hs.forEach(function(h){ var n = 0; st.forEach(function(s){ var v = s.h[h]; if(v && v.some(function(a){ return a!=null; })) n++; }); c[h] = n; if(n>mx) mx = n; });
  return hs.filter(function(h){ return c[h]>=Math.max(20,0.4*mx); });
}
function perfCle(){ return (GEO.hoursKey||"")+"|"+(GEO.stations ? GEO.stations.length : 0)+"|"+[0,1,2,3].map(function(p){ return (GEO.prevDemain || GEO.prevApres ? PREVJ[0] : PREV)[p] ? 1 : 0; }).join("")+"|"+[RELIEF.ok ? 1 : 0,AROME.version,CALH ? CALH.nj : ""].join("|"); }   // relief, météo et calage changent aussi les krigeages
function perfOuvrir(){
  perfSuivi();
  if(!GEO.stations || GEO.sim){ PERF.res = null; perfAfficher(); return; }
  if(PERF.key===perfCle() && PERF.res && !PERF.busy){ perfAfficher(); return; }
  if(PERF.busy && PERF.fond && PERF.cleCalc===perfCle()){ PERF.fond = false; perfAfficher(); return; }   // calcul d'avance en cours : il passe au premier plan
  perfCalculer(false);
}
// Calcul d'avance, onglet fermé : par petites tranches quand le navigateur est inoccupé, pour que l'onglet s'ouvre sans attente
function perfFond(){
  if(INTEGRE) return;                                                            // carte intégrée : pas d'onglet Évaluation
  if(perfOuvert() || PERF.busy || !GEO.stations || GEO.sim || PERF.key===perfCle()) return;
  perfCalculer(true);
}
/* Krigeage de toutes les heures bien renseignées : le polluant affiché d'abord, montré dès qu'il est prêt, puis les trois autres.
   Les modèles des heures qui ne sont pas à l'écran ne gardent pas leur factorisation (plusieurs Mo chacun) : elle est refaite
   à la demande si la carte d'incertitude en a besoin (geoModelSig). */
function perfCalculer(fond){
  var H = perfHeures(), tasks = [], id = ++PERF.tache, i = 0, p0 = PERF.pol, ordre = [p0].concat([0,1,2,3].filter(function(q){ return q!==p0; })), vu = false;
  ordre.forEach(function(p){ H.forEach(function(hk){ tasks.push([hk,p]); }); });
  PERF.busy = true; PERF.fond = !!fond; PERF.cleCalc = perfCle(); PERF.res = null; PERF.coh = {}; if(!fond) perfAfficher();
  var hAff = geoHour(), t0 = performance.now();
  function liberer(gm,hk){
    if(!gm || hk===hAff) return;
    [gm.m1,gm.mod,gm.drift && gm.drift.mod].forEach(function(m){ if(m && (m.L || m.Q)){ m.L = null; m.Q = null; gm.libre = true; } });
  }
  function pas(dl){
    if(id!==PERF.tache) return;
    var lim = performance.now()+(PERF.fond ? 25 : 60);
    while(i<tasks.length && performance.now()<lim && (!PERF.fond || !dl || dl.timeRemaining()>4)){
      var t = tasks[i++]; try{ liberer(geoModel(t[1],t[0],"metro"),t[0]); }catch(e){}
      if(i===H.length && !vu){ vu = true; PERF.res = perfAgreger(H,[p0]); if(!PERF.fond) perfAfficher(); }
    }
    if(!PERF.fond) perfEtat(i<tasks.length ? (vu ? "Indicateurs du "+POL[p0][1]+" prêts ; calcul des autres polluants ("+(i-H.length)+" sur "+(tasks.length-H.length)+")…" : "Calcul des indicateurs : krigeage de "+i+" heures sur "+H.length+"…") : "");
    if(i<tasks.length){ suite(); return; }
    PERF.res = perfAgreger(H); PERF.key = perfCle(); PERF.busy = false; perfEtat("");
    tCalc("Onglet Évaluation : "+tasks.length+" krigeages ("+(PERF.fond ? "d'avance" : "à l'ouverture")+")",performance.now()-t0);
    PERF.fond = false;
    if(perfOuvert()){ perfAfficher(); }
  }
  function suite(){ if(PERF.fond && window.requestIdleCallback) requestIdleCallback(pas,{timeout:2000}); else setTimeout(pas,PERF.fond ? 40 : 0); }
  function lancer(){ if(fond) suite(); else setTimeout(pas,30); }
  if(!kwDispo()){ lancer(); return; }
  // Avec les fils de calcul : modèles du polluant affiché, puis des trois autres, ajustés en arrière-plan ; la boucle ne fait plus que les relire
  if(!fond) perfEtat("Calcul des indicateurs : ajustement des modèles en arrière-plan…");
  var l0 = [], l1 = [];
  tasks.forEach(function(t){ (t[1]===p0 ? l0 : l1).push([t[1],t[0],"metro"]); });
  kwAvant(l0,3,"perf",function(){ if(id!==PERF.tache) return; kwAvant(l1,3,"perf",function(){ if(id===PERF.tache) lancer(); }); });
}
// Modèle avec sa factorisation (carte d'incertitude, fiche au clic) : recalculé si l'onglet Évaluation l'a libérée
function geoModelSig(p,hk,dom){
  var gm = geoModel(p,hk,dom);
  if(gm && gm.libre){ delete GEO.models[hk+"|"+p+"|"+dom]; gm = geoModel(p,hk,dom); }
  return gm;
}
var TYPES_ST = ["urbaine","périurbaine","rurale"];
function typeStation(s){ var t = norm((s && s.type) || ""); return t.indexOf("rural")>=0 ? "rurale" : t.indexOf("periurbain")>=0 ? "périurbaine" : t.indexOf("urbain")>=0 ? "urbaine" : null; }   // implantation du fichier du LCSQA
function centile(a,q){ if(!a.length) return null; var b = a.slice().sort(function(x,y){ return x-y; }), r = q*(b.length-1), k = Math.floor(r); return k+1<b.length ? b[k]+(r-k)*(b[k+1]-b[k]) : b[k]; }
function perfAgreger(H,pols){
  var stOf = {}; (GEO.stations||[]).forEach(function(s){ stOf[s.code] = s; });
  var R = {heures:H, pol:[null,null,null,null], n:H.length};
  (pols||[0,1,2,3]).forEach(function(p){
    var parH = [], series = {}, sm = 0, sb = 0, cm = 0, ok = 0, ok25 = 0, s1 = 0, c1 = 0, TY = {};        // TY : par type de station (urbaine, périurbaine, rurale)
    H.forEach(function(hk){
      var gm = geoModel(p,hk,"metro"); if(!gm || gm.hk!==hk){ parH.push({hk:hk}); return; }
      var a1 = 0, n1 = 0, m1 = gm.m1;
      if(m1 && m1.e) for(var i=0;i<gm.codes1.length;i++){ a1 += m1.e[i]*m1.e[i]; n1++; }
      var paires = [];                                                     // méthode de la carte : dérive Prev'air si elle existe, krigeage ordinaire sinon
      if(gm.drift && gm.drift.mod && gm.drift.mod.e){ var d = gm.drift;
        for(var j=0;j<d.codes.length;j++) if(d.reel[j]) paires.push(d.rac ? [d.codes[j],d.z0[j],racInv(d.z[j]-d.mod.e[j],d.mod.q ? 1/d.mod.q[j] : 0)] : [d.codes[j],d.z[j],d.z[j]-d.mod.e[j]]); }
      else if(m1 && m1.e) for(var k=0;k<gm.codes1.length;k++) paires.push([gm.codes1[k],gm.z1[k],gm.z1[k]-m1.e[k]]);
      var a = 0;
      paires.forEach(function(q){ var e = q[2]-q[1], c20 = classe2020(p,q[1])===classe2020(p,Math.max(0,q[2])), c25 = classeAEE(p,q[1])===classeAEE(p,Math.max(0,q[2]));
        a += e*e; sb += e; if(c20) ok++; if(c25) ok25++; (series[q[0]] || (series[q[0]] = [])).push([q[1],Math.max(0,q[2])]);
        var ty = typeStation(stOf[q[0]]); if(ty){ var T = TY[ty] || (TY[ty] = {se:0, sb:0, n:0, ok:0, ok25:0, st:{}}); T.se += e*e; T.sb += e; T.n++; if(c20) T.ok++; if(c25) T.ok25++; T.st[q[0]] = 1; } });
      sm += a; cm += paires.length; s1 += a1; c1 += n1;
      parH.push({hk:hk, carte:paires.length ? Math.sqrt(a/paires.length) : null, seul:n1 ? Math.sqrt(a1/n1) : null, n:paires.length, derive:!!gm.drift, dnom:gm.drift ? deriveNom(gm.drift) : null, r2:gm.drift ? gm.drift.r2 : null});
    });
    // MQI de FAIRMODE (version 4.1) par station, sur ses heures du jour (au moins 6), puis 90e centile des stations. Seul le NO₂ s'évalue
    // heure par heure ; l'O₃ (maximum sur 8 h) et les particules (moyenne journalière) n'ont qu'une valeur par jour : périodes de 7 et 30 jours.
    var F = FAIRMODE, pts = [];
    if(p===0) Object.keys(series).forEach(function(code){
      var v = series[code], n = v.length; if(n<6) return;
      var mo = 0, mm = 0; v.forEach(function(x){ mo += x[0]; mm += x[1]; }); mo /= n; mm /= n;
      var so = 0, sM = 0, co = 0, se = 0, u2 = 0;
      v.forEach(function(x){ so += (x[0]-mo)*(x[0]-mo); sM += (x[1]-mm)*(x[1]-mm); co += (x[0]-mo)*(x[1]-mm); se += (x[1]-x[0])*(x[1]-x[0]);
        var u = uObs(p,x[0]); u2 += u*u; });
      so = Math.sqrt(so/n); sM = Math.sqrt(sM/n); var r = so>0 && sM>0 ? co/n/(so*sM) : 0, rmse = Math.sqrt(se/n), biais = mm-mo, den = Math.sqrt(1+F.beta[p]*F.beta[p])*Math.sqrt(u2/n);
      if(!(den>0)) return;
      var crmse = Math.sqrt(Math.max(0,rmse*rmse-biais*biais)), domR = Math.sqrt(Math.max(0,2*so*sM*(1-r)))>Math.abs(sM-so);
      var s = stOf[code] || {};
      pts.push({code:code, nom:s.nom||code, lon:s.lon, lat:s.lat, n:n, mqi:rmse/den, x:(domR ? -1 : 1)*crmse/den, y:biais/den, r:r, rmse:rmse, biais:biais});
    });
    var mqis = pts.map(function(q){ return q.mqi; }), m90 = mqi90(mqis);
    var p90 = null; pts.forEach(function(q){ if(m90!=null && (!p90 || Math.abs(q.mqi-m90)<Math.abs(p90.mqi-m90))) p90 = q; });
    R.pol[p] = ({p:p, rmse:cm ? Math.sqrt(sm/cm) : null, biais:cm ? sb/cm : null, n:cm, nst:Object.keys(series).length, classe20:cm ? ok/cm : null, classe25:cm ? ok25/cm : null,
      rmseSeul:c1 ? Math.sqrt(s1/c1) : null, parH:parH, pts:pts, mqi90:m90, p90:p90, unite:"h",
      types:TYPES_ST.map(function(t){ var T = TY[t]; return T ? {t:t, n:T.n, nst:Object.keys(T.st).length, rmse:Math.sqrt(T.se/T.n), biais:T.sb/T.n, classe20:T.ok/T.n, classe25:T.ok25/T.n} : {t:t, n:0, nst:0}; })});
  });
  return R;
}
function perfSuivi(){
  function lire(nom){ return fetch(SUIVI_URL+nom,{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.json(); }); }
  lire("journal.json").then(function(j){ PERF.journal = j; PERF.journalErr = null; }).catch(function(e){ PERF.journal = null; PERF.journalErr = e; })
    .then(function(){ return lire("lcsqa_arrivees.json").then(function(a){ PERF.arrivees = a; }).catch(function(){ PERF.arrivees = null; }); })
    .then(function(){ return lire("performances.json").then(function(a){ PERF.histo = perfUniques(a); }).catch(function(e){ PERF.histo = null; PERF.histoErr = e; }); })
    .then(function(){ return lire("mqi_fenetres.json").then(function(a){ PERF.fen = a; }).catch(function(){ PERF.fen = null; }); })
    .then(function(){ return lire("calage_jours.json").then(function(a){ PERF.cj = Array.isArray(a) ? a : null; PERF.cjErr = null; }).catch(function(e){ PERF.cj = null; PERF.cjErr = e; }); })
    .then(function(){ return lire("prevision_jours.json").then(function(a){ PERF.pj = a && Array.isArray(a.jours) ? a : null; PERF.pjErr = null; }).catch(function(e){ PERF.pj = null; PERF.pjErr = e; }); })
    .then(function(){ if(perfOuvert()) perfAfficher(); });
}
/* ---------- Affichage ---------- */
var COUL_POL = ["#72acdb","#9be36b","#ffb469","#c9a5ff"];
function tipAttr(t){ return ' data-tip="'+String(t).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;")+'"'; }
function perfAfficher(){
  if(!document.getElementById("perfKpi")) return;
  var p = PERF.pol, R = PERF.res, P = R ? R.pol[p] : null, nom = POL[p][1], per = PERF.per||0;
  document.querySelectorAll("#perfPol button").forEach(function(b){ b.classList.toggle("on",+b.getAttribute("data-p")===p); });
  document.querySelectorAll("#perfPer button").forEach(function(b){ b.classList.toggle("on",+b.getAttribute("data-per")===per); });
  document.querySelectorAll("#perf [data-per]").forEach(function(sec){ if(sec.tagName==="BUTTON") return; var v = sec.getAttribute("data-per"); sec.style.display = (v==="jour" ? per===0 : v==="histo" ? per>0 : true) ? "" : "none"; });
  var bx = document.getElementById("perfXlsxChoix"); if(bx) bx.textContent = ["NO₂","O₃","PM₁₀","PM₂,₅"][p]+", "+(per ? per+" derniers jours" : perfAuj());
  perfRetards(); perfAtyp(); perfTemps(); perfBatiG();
  perfPrevG();
  if(per>0){ perfHisto(nom); perfTypesH(nom); perfRouteG(); perfCalageG(); perfCopies(); return; }
  // Indicateurs de synthèse
  var j = PERF.journal, ok24 = null, debutJ = null;
  if(j && j.length){ var lim = Date.now()-864e5; var r = j.filter(function(x){ return new Date(x.t).getTime()>=lim; }); ok24 = r.filter(function(x){ return x.lcsqa==="success"; }).length; debutJ = new Date(j[0].t); }
  var dern = R && R.heures.length ? hk2h(R.heures[R.heures.length-1]) : null, hm = function(d){ return d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}); };
  var copie = GEO.copieMaj ? new Date(GEO.copieMaj) : null;
  var tuiles = [
    ["Erreur de krigeage", P && P.rmse!=null ? pfr(P.rmse,0)+" µg/m³" : "—", P ? "validation croisée · "+P.nst+" stations · "+R.n+" h · biais "+pfr(P.biais,0) : "", ""],
    ["Bonne classe", P && P[state.g25 ? "classe25" : "classe20"]!=null ? Math.round(100*P[state.g25 ? "classe25" : "classe20"])+" %" : "—", (state.g25 ? "grille européenne 2025" : "grille européenne 2020")+", valeurs horaires", ""],
    ["Indicateur MQI (90 %)", P && P.mqi90!=null ? pfr(P.mqi90,2) : "—", PERF.pol!==0 ? FAIRMODE.per[PERF.pol]+" : voir 7 et 30 jours" : P && P.mqi90!=null ? "objectif ≤ 1 (FAIRMODE 4.1) · "+P.pts.length+" stations" : "au moins 6 heures par station", P && P.mqi90!=null ? (P.mqi90<=1 ? "bon" : "mauvais") : ""],
    ["Fraîcheur des mesures", dern!=null ? dern+" h" : "—", (copie ? "copie de "+hm(copie) : "copie non lue")+(ok24!=null ? " · "+ok24+" copies sur 24 h"+(debutJ && Date.now()-debutJ<864e5 ? " (suivi depuis "+hm(debutJ)+")" : "") : ""), ""]];
  var tp = perfTuilePrev(); tuiles.splice(3,0,tp.tuile);
  document.getElementById("perfKpi").innerHTML = tuiles.map(function(t){ return '<div class="kpi"><div class="kl">'+t[0]+'</div><div class="kv '+t[3]+'">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("");
  var nuit = "Pas encore de mesures "+perfAuj()+" : les indicateurs arrivent avec les premières heures de la journée. Les périodes de 7 et 30 jours restent disponibles.";
  var c20 = P ? P[state.g25 ? "classe25" : "classe20"] : null;
  perfSynthese(P && P.rmse!=null ? {quand:perfAuj()+" ("+R.n+" heure"+(R.n>1?"s":"")+", "+P.nst+" stations)", rmse:P.rmse, classe:c20, mqi:PERF.pol===0 ? P.mqi90 : null} : null,tp,
    !GEO.stations || GEO.sim ? "Mesures du jour non lues : pas d'évaluation possible." : PERF.busy ? "Calcul des indicateurs en cours…" : R && !R.n ? nuit : "");
  var vide = !GEO.stations || GEO.sim ? "Mesures du jour non lues : les indicateurs portent sur les mesures réelles du jour." : !P ? (PERF.busy ? "Calcul en cours…" : "") : !R.n ? nuit : null;
  ["perfCible","perfHeuresG","perfTypes"].forEach(function(id){ if(vide!=null) document.getElementById(id).innerHTML = '<p class="muted">'+vide+'</p>'; });
  if(vide==null){ perfCible(P,nom); perfHeuresG(P,nom); perfTypes(P,nom); }
  perfRouteG(); perfCalageG();
  perfCopies();
}
/* Synthèse en tête de l'onglet (depuis le 14 décembre) : une phrase qui reprend les indicateurs principaux de la période choisie, et une
   tuile de plus pour la prévision du lendemain (dernier jour évalué, ou cumul de la période). Le détail est dans les rubriques repliées. */
function perfTuilePrev(){
  var J = PERF.pj && PERF.pj.jours ? PERF.pj.jours : [], K = ["NO2","O3","PM10","PM25"][PERF.pol], per = PERF.per||0, JJ = per ? J.slice(-per) : [], i;
  if(!per) for(i=J.length-1;i>=0;i--) if(J[i].pv && J[i].pv[K]){ JJ = [J[i]]; break; }
  var pv = prevSomme(JJ,function(d){ var v = d.pv && d.pv[K]; return v ? [v[0], v[5], v[6], v[8]] : null; },4), pc = function(a){ return Math.round(100*a/pv[0]); };
  if(!pv[0]) return {tuile:["Prévision du lendemain","—",PERF.pj ? "pas encore de jour évalué" : "suivi des prévisions non lu",""]};
  var quand = per ? "sur "+pv.nj+" jour"+(pv.nj>1?"s":"") : "pour le "+JJ[0].jour.slice(8,10)+"/"+JJ[0].jour.slice(5,7);
  return {qa:pc(pv[1]), pa:pc(pv[2]), quand:quand,
    tuile:["Prévision du lendemain",pc(pv[1])+" %","bonne classe de l'indice "+quand+" · Prev'air J+1 : "+pc(pv[2])+" %, persistance : "+pc(pv[3])+" % · "+pv[0]+(per ? " jours-stations" : " stations"),pv[1]>=pv[2] ? "bon" : ""]};
}
function perfSynthese(o,tp,msg){
  var el = document.getElementById("perfSynth"); if(!el) return;
  var nom = POL[PERF.pol][1], t = [];
  if(o){
    t.push("<b>"+nom+" "+o.quand+"</b>&nbsp;: erreur de krigeage de "+pfr(o.rmse,0)+"&nbsp;µg/m³"+(o.classe!=null ? ", bonne classe dans "+Math.round(100*o.classe)+"&nbsp;% des cas" : "")+
      (o.mqi!=null ? "&nbsp;; "+(o.mqi<=1 ? "objectif de FAIRMODE atteint" : "objectif de FAIRMODE non atteint")+" (MQI "+pfr(o.mqi,2)+")." : "."));
  } else if(msg) t.push(msg);
  if(tp && tp.qa!=null) t.push("Prévision du lendemain "+tp.quand+"&nbsp;: bonne classe dans "+tp.qa+"&nbsp;% des cas, contre "+tp.pa+"&nbsp;% pour Prev'air J+1.");
  el.innerHTML = t.join(" ");
}
// Rubriques détaillées : repliées par défaut, état gardé par le navigateur ; « Tout déplier » / « Tout replier »
function perfBlocsInit(){
  var et = {}; try{ et = JSON.parse(localStorage.getItem("qa_eval_rubriques")||"{}")||{}; }catch(e){}
  var bl = [].slice.call(document.querySelectorAll("#perf details.bloc")), bt = document.getElementById("perfTout"), garde = true;
  var maj = function(){ var tous = bl.every(function(d){ return d.open || d.closest("section") && d.closest("section").style.display==="none"; }); if(bt) bt.textContent = tous ? "Tout replier" : "Tout déplier"; };
  bl.forEach(function(d){
    d.open = et[d.getAttribute("data-bloc")]===true;
    d.addEventListener("toggle",function(){ if(!garde) return; et[d.getAttribute("data-bloc")] = d.open; try{ localStorage.setItem("qa_eval_rubriques",JSON.stringify(et)); }catch(e){} maj(); });
  });
  if(bt) bt.addEventListener("click",function(){ var ouvrir = bt.textContent==="Tout déplier"; bl.forEach(function(d){ d.open = ouvrir; }); setTimeout(maj,0); });
  PERF.blocsMaj = maj; PERF.blocsGarde = function(v){ garde = v; };
  maj();
}
function perfCible(P,nom,idEl){
  var el = document.getElementById(idEl||"perfCible"), W = 360, C = 180, S = 70;              // S pixels pour MQI = 1
  if(!idEl && PERF.pol!==0){ el.innerHTML = '<p class="muted">FAIRMODE évalue l\'ozone sur son maximum journalier des moyennes sur 8 heures et les particules sur leur moyenne journalière : une seule valeur par station et par jour, trop peu pour une journée. Le diagramme du '+nom+' est tracé sur 7 et 30 jours (choisir la période en haut de l\'onglet).</p>'; return; }
  if(!P.pts.length){ el.innerHTML = '<p class="muted">'+(idEl ? "Pas encore assez de jours archivés pour le "+nom+"." : "Pas assez d'heures par station pour le "+nom+" (6 au moins).")+'</p>'; return; }
  var h = '<svg viewBox="0 0 '+W+' '+W+'" width="100%" style="max-width:420px" role="img" aria-label="Diagramme cible">';
  h += '<circle cx="'+C+'" cy="'+C+'" r="'+S+'" fill="rgba(80,204,170,.10)" stroke="#50CCAA" stroke-width="1.5"/><circle cx="'+C+'" cy="'+C+'" r="'+(S/2)+'" fill="none" stroke="rgba(255,255,255,.25)" stroke-dasharray="3 3"/>';
  h += '<circle cx="'+C+'" cy="'+C+'" r="'+(2*S)+'" fill="none" stroke="rgba(255,255,255,.12)"/>';
  h += '<line x1="10" y1="'+C+'" x2="'+(W-10)+'" y2="'+C+'" stroke="rgba(255,255,255,.2)"/><line x1="'+C+'" y1="10" x2="'+C+'" y2="'+(W-10)+'" stroke="rgba(255,255,255,.2)"/>';
  h += '<text x="'+(C+S*0.72)+'" y="'+(C-S*0.72)+'" class="ax">MQI = 1</text><text transform="translate('+(C-6)+',14) rotate(-90)" class="ax" text-anchor="end">Surestimation</text><text transform="translate('+(C-6)+','+(W-14)+') rotate(-90)" class="ax">Sous-estimation</text>';
  h += '<text x="14" y="'+(C-6)+'" class="ax">Corrélation</text><text x="'+(W-14)+'" y="'+(C-6)+'" class="ax" text-anchor="end">Écart-type</text>';
  P.pts.forEach(function(q){
    var x = C+Math.max(-2.3,Math.min(2.3,q.x))*S, y = C-Math.max(-2.3,Math.min(2.3,q.y))*S, horsC = Math.abs(q.x)>2.3 || Math.abs(q.y)>2.3, cible = P.p90 && q.code===P.p90.code;
    h += '<circle class="pt" data-st="'+q.code+'" cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="'+(cible ? 6 : 3.6)+'" fill="'+(q.mqi<=1 ? COUL_POL[PERF.pol] : "#FF5050")+'" fill-opacity="'+(cible ? 1 : 0.75)+'"'+(cible ? ' stroke="#fff" stroke-width="2"' : '')+(horsC ? ' stroke="#FF5050"' : '')+
      tipAttr(q.nom+" ("+q.code+")\nMQI "+pfr(q.mqi,2)+" · erreur "+pfr(q.rmse,0)+" µg/m³ · biais "+pfr(q.biais,0)+" · corrélation "+pfr(q.r,2)+" · "+q.n+" "+(P.unite==="j" ? (q.n>1 ? "jours" : "jour") : "h")+(cible ? "\nstation du 90e centile" : "")+"\nClic : centrer la carte")+'/>';
  });
  h += '</svg>';
  var nOk = P.pts.filter(function(q){ return q.mqi<=1; }).length;
  el.innerHTML = h+'<p class="muted">'+nOk+' stations sur '+P.pts.length+' dans le cercle ('+Math.round(100*nOk/P.pts.length)+' %). Objectif de FAIRMODE : 90 % au moins, soit un MQI du 90e centile ≤ 1 (station entourée). À gauche, l\'erreur vient surtout d\'une corrélation imparfaite ; à droite, d\'un écart d\'amplitude.</p>';
}
function perfHeuresG(P,nom){
  var el = document.getElementById("perfHeuresG"), W = 640, Ht = 230, x0 = 44, y0 = 196, ym = 18, ph = P.parH.filter(function(q){ return q.carte!=null || q.seul!=null; });
  if(!ph.length){ el.innerHTML = '<p class="muted">Aucune heure exploitable.</p>'; return; }
  var mx = 0; ph.forEach(function(q){ mx = Math.max(mx,q.carte||0,q.seul||0); }); mx = Math.ceil(mx/4)*4 || 4;                                     // multiple de 4 : graduations entières
  var hs = ph.map(function(q){ return hk2h(q.hk); }), h0 = Math.min.apply(null,hs), h1 = Math.max(h0+6,Math.max.apply(null,hs));
  var X = function(h){ return x0+12+(W-x0-34)*(h-h0)/(h1-h0); }, Y = function(v){ return y0-(y0-ym)*v/mx; };
  var h = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Erreur heure par heure">';
  for(var g=0;g<=4;g++){ var v = mx*g/4; h += '<line x1="'+x0+'" x2="'+(W-14)+'" y1="'+Y(v)+'" y2="'+Y(v)+'" stroke="rgba(255,255,255,'+(g?0.08:0.3)+')"/><text x="'+(x0-6)+'" y="'+(Y(v)+4)+'" class="ax" text-anchor="end">'+pfr(v,0)+'</text>'; }
  for(var t=h0;t<=h1;t++) if((h1-h0)<=12 || t%2===0) h += '<text x="'+X(t)+'" y="'+(y0+18)+'" class="ax" text-anchor="middle">'+t+' h</text>';
  function ligne(k,c,da){ var pts = ph.filter(function(q){ return q[k]!=null; }).map(function(q){ return X(hk2h(q.hk)).toFixed(1)+","+Y(q[k]).toFixed(1); }); return pts.length>1 ? '<polyline fill="none" stroke="'+c+'" stroke-width="2.4"'+(da?' stroke-dasharray="5 4"':'')+' points="'+pts.join(" ")+'"/>' : ""; }
  h += ligne("seul","rgba(255,255,255,.45)",true)+ligne("carte",COUL_POL[PERF.pol],false);
  ph.forEach(function(q){
    var t = hk2h(q.hk), tx = t+" h : erreur "+pfr(q.carte,0)+" µg/m³ avec la méthode de la carte"+(q.derive ? " (dérive "+(q.dnom||"Prev'air")+", R² "+pfr(q.r2,2)+")" : " (krigeage seul, pas de dérive)")+" · krigeage seul "+pfr(q.seul,0)+" µg/m³ · "+q.n+" stations\nClic : afficher cette heure sur la carte";
    if(q.carte!=null) h += '<circle class="pt" data-hk="'+q.hk+'" cx="'+X(t)+'" cy="'+Y(q.carte)+'" r="4.5" fill="'+COUL_POL[PERF.pol]+'"'+tipAttr(tx)+'/>';
    if(q.seul!=null) h += '<circle class="pt" data-hk="'+q.hk+'" cx="'+X(t)+'" cy="'+Y(q.seul)+'" r="3.5" fill="rgba(255,255,255,.55)"'+tipAttr(tx)+'/>';
  });
  h += '<text transform="translate(14,'+((ym+y0)/2)+') rotate(-90)" class="ax" text-anchor="middle">µg/m³</text></svg>';     // unité le long de l'axe des ordonnées
  var gain = P.rmse!=null && P.rmseSeul ? 100*(1-P.rmse/P.rmseSeul) : null, avec = P.parH.some(function(q){ return q.derive; });
  el.innerHTML = '<div class="leg"><span><i style="background:'+COUL_POL[PERF.pol]+'"></i>méthode de la carte'+(avec ? " (krigeage avec dérive externe)" : "")+'</span><span><i class="tir"></i>krigeage seul</span></div>'+h+
    '<p class="muted">'+(avec ? "Apport de la dérive externe ("+derivesTxt(P.parH)+") sur la journée : erreur "+(gain>=0 ? "réduite" : "augmentée")+" de "+pfr(Math.abs(gain),0)+" % ("+pfr(P.rmse,0)+" contre "+pfr(P.rmseSeul,0)+" µg/m³)." : "Pas de dérive externe pour le "+nom+" aujourd'hui (Prev'air non lu, ou régression trop faible) : les deux courbes se confondent.")+'</p>';
}
// Erreur par type de station (depuis le 22/12/2026) : même validation croisée que le reste de l'onglet, regroupée selon l'implantation
function perfTypes(P,nom){
  var el = document.getElementById("perfTypes"); if(!el) return;
  var T = (P.types||[]).filter(function(x){ return x.n>0; }), g25 = state.g25;
  if(!T.length){ el.innerHTML = '<p class="muted">Type des stations inconnu dans les mesures lues.</p>'; return; }
  var pire = T.reduce(function(a,b){ return b.rmse>a.rmse ? b : a; });
  el.innerHTML = '<table><thead><tr><th>Type de station</th><th>Stations</th><th>Heures-stations</th><th>Erreur (µg/m³)</th><th>Biais (µg/m³)</th><th>Bonne classe ('+(g25 ? "grille 2025" : "grille 2020")+')</th></tr></thead><tbody>'+
    T.map(function(x){ return '<tr><td>'+x.t.charAt(0).toUpperCase()+x.t.slice(1)+'</td><td>'+x.nst+'</td><td>'+x.n.toLocaleString("fr-FR")+'</td><td>'+pfr(x.rmse,0)+'</td><td>'+(x.biais>0 && pfr(x.biais,0)!=="0" ? "+" : "")+pfr(x.biais,0)+'</td><td>'+Math.round(100*x[g25 ? "classe25" : "classe20"])+'&nbsp;%</td></tr>'; }).join("")+'</tbody></table>'+
    '<p class="muted">'+nom+' '+perfAuj()+', validation croisée de la méthode de la carte (chaque station retirée tour à tour), regroupée selon l\'implantation de la station dans le fichier du LCSQA (urbaine, périurbaine, rurale : régionale, nationale ou près des villes). Erreur la plus forte : stations '+(pire.t==="rurale" ? "rurales" : pire.t==="urbaine" ? "urbaines" : "périurbaines")+'. Biais : estimation moins mesure.</p>';
}
// Sur 7 et 30 jours (depuis le 22/12/2026) : répartition calculée chaque jour par la tâche GitHub (suivi/performances.json, clé « types »),
// krigeage ordinaire comme le reste de l'historique ; cumul pondéré par le nombre d'heures-stations de chaque jour
function perfTypesAgreger(J,K){
  var A = {}, nj = 0;
  var njc = 0;
  J.forEach(function(d){ var q0 = d.pol && d.pol[K], qc = perfQc(q0), T = qc && qc.types; if(!T) return; nj++; if(qc!==q0) njc++;
    TYPES_ST.forEach(function(t){ var x = T[t]; if(!x || !x.n) return; var a = A[t] || (A[t] = {t:t, n:0, se:0, sb:0, c20:0, c25:0, nst:0});
      a.n += x.n; a.se += x.n*x.rmse*x.rmse; a.sb += x.n*x.biais; a.c20 += x.n*x.classe20; a.c25 += x.n*x.classe; a.nst = Math.max(a.nst,x.nst); }); });
  return {nj:nj, njc:njc, types:TYPES_ST.map(function(t){ var a = A[t]; return a ? {t:t, n:a.n, nst:a.nst, rmse:Math.sqrt(a.se/a.n), biais:a.sb/a.n, classe20:a.c20/a.n, classe25:a.c25/a.n} : {t:t, n:0, nst:0}; })};
}
function perfTypesH(nom){
  var el = document.getElementById("perfTypes"); if(!el) return;
  var R = perfTypesAgreger(perfJours(),["NO2","O3","PM10","PM25"][PERF.pol]), T = R.types.filter(function(x){ return x.n>0; }), g25 = state.g25;
  if(!T.length){ el.innerHTML = '<p class="muted">Répartition par type de station pas encore calculée sur cette période : la tâche GitHub la calcule chaque jour pour les 30 derniers jours.</p>'; return; }
  var pire = T.reduce(function(a,b){ return b.rmse>a.rmse ? b : a; });
  el.innerHTML = '<table><thead><tr><th>Type de station</th><th>Stations</th><th>Heures-stations</th><th>Erreur (µg/m³)</th><th>Biais (µg/m³)</th><th>Bonne classe ('+(g25 ? "grille 2025" : "grille 2020")+')</th></tr></thead><tbody>'+
    T.map(function(x){ return '<tr><td>'+x.t.charAt(0).toUpperCase()+x.t.slice(1)+'</td><td>'+x.nst+'</td><td>'+x.n.toLocaleString("fr-FR")+'</td><td>'+pfr(x.rmse,0)+'</td><td>'+(x.biais>0 && pfr(x.biais,0)!=="0" ? "+" : "")+pfr(x.biais,0)+'</td><td>'+Math.round(100*x[g25 ? "classe25" : "classe20"])+' %</td></tr>'; }).join("")+'</tbody></table>'+
    '<p class="muted">'+nom+' sur les '+R.nj+' dernier'+(R.nj>1?"s":"")+' jour'+(R.nj>1?"s":"")+' archivé'+(R.nj>1?"s":"")+', validation croisée '+(R.njc===R.nj ? "avec la méthode de la carte" : R.njc ? "avec la méthode de la carte sur "+R.njc+" jour"+(R.njc>1?"s":"")+" (krigeage ordinaire sinon)" : "du krigeage ordinaire")+', regroupée selon l\'implantation de la station dans le fichier du LCSQA. Erreur la plus forte : stations '+(pire.t==="rurale" ? "rurales" : pire.t==="urbaine" ? "urbaines" : "périurbaines")+'. Biais : estimation moins mesure. Stations : nombre maximal sur un jour.</p>';
}
function derivesTxt(parH){ var u = {}; parH.forEach(function(q){ if(q.derive && q.dnom) u[q.dnom] = 1; }); return Object.keys(u).join(" ; ") || "Prev'air"; }
// Effet routier aux stations trafic documentées (NO₂) : incrément observé contre modèle calé
function perfRouteG(){
  var el = document.getElementById("perfRoute"); if(!el) return;
  var C = CALF;
  if(!C.pts || C.pts.length<12 || !C.loo){ el.innerHTML = '<p class="muted">'+(C.pts && C.pts.length ? C.pts.length+" stations documentées avec assez d'heures "+perfAuj()+" (12 au moins) : calage du jour impossible, référence des 17 et 18/11 appliquée (trafic^"+pfr(C.a,2)+", confinement c = "+pfr(C.c,2)+")." : "Mesures des stations trafic documentées non lues.")+'</p>'; return; }
  var L = C.loo, tu = [
    ["Exposant du trafic", pfr(C.a,2), "incrément ∝ TMJA^a"],
    ["Confinement", "c = "+pfr(C.c,2), "(1 + c·H/L) / (1 + c/3)"],
    ["Erreur, station retirée", pfr(L.cale,0)+" µg/m³", "modèle calé · constant "+pfr(L.constant,0), L.cale<=L.constant ? "bon" : ""]];
  var h = '<div class="kpis">'+tu.map(function(t){ return '<div class="kpi"><div class="kl">'+t[0]+'</div><div class="kv '+(t[3]||"")+'">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("")+'</div>';
  var W = 420, x0 = 46, y0 = 380, mx = 0; C.pts.forEach(function(p){ mx = Math.max(mx,p.d,p.m||0); }); mx = Math.ceil(mx/5)*5 || 5;
  var mn = Math.min(0,Math.floor(Math.min.apply(null,C.pts.map(function(p){ return p.d; }))/5)*5), X = function(v){ return x0+(W-x0-14)*(v-mn)/(mx-mn); }, Y = function(v){ return y0-(y0-14)*(v-mn)/(mx-mn); };
  var sv = '<svg viewBox="0 0 '+W+' '+(y0+34)+'" width="100%" style="max-width:460px" role="img" aria-label="Incrément observé et modélisé">';
  for(var g=mn;g<=mx;g+=5){ sv += '<line x1="'+x0+'" x2="'+(W-14)+'" y1="'+Y(g)+'" y2="'+Y(g)+'" stroke="rgba(255,255,255,'+(g===0?0.3:0.08)+')"/><text x="'+(x0-6)+'" y="'+(Y(g)+4)+'" class="ax" text-anchor="end">'+g+'</text><text x="'+X(g)+'" y="'+(y0+16)+'" class="ax" text-anchor="middle">'+g+'</text>'; }
  sv += '<line x1="'+X(mn)+'" y1="'+Y(mn)+'" x2="'+X(mx)+'" y2="'+Y(mx)+'" stroke="rgba(255,255,255,.35)" stroke-dasharray="4 4"/>';
  sv += '<text x="'+(W-14)+'" y="'+(y0+30)+'" class="ax" text-anchor="end">Incrément modélisé (µg/m³)</text><text transform="translate(14,'+((y0+14)/2)+') rotate(-90)" class="ax" text-anchor="middle">Incrément observé (µg/m³)</text>';
  C.pts.forEach(function(p){
    var tx = p.nom+" ("+p.code+")\nTMJA "+Math.round(p.q).toLocaleString("fr-FR")+" véh/j · H/L "+(p.Aconnu ? pfr(p.A,2) : "inconnu")+(p.f.dbord!=null ? " · à "+pfr(p.f.dbord)+" m de la bordure" : "")+"\nincrément observé "+pfr(p.d,0)+" µg/m³ ("+p.nh+" h) · modèle calé "+pfr(p.m,0)+"\nClic : centrer la carte";
    sv += '<circle class="pt" data-st="'+p.code+'" cx="'+X(p.m).toFixed(1)+'" cy="'+Y(p.d).toFixed(1)+'" r="5" fill="#72acdb"'+tipAttr(tx)+'/>';
  });
  sv += '</svg>';
  var tab = C.pts.slice().sort(function(a,b){ return Math.abs(b.d-b.m)-Math.abs(a.d-a.m); }).map(function(p){ return '<tr class="lien" data-st="'+p.code+'"><td'+(p.f.note ? ' title="'+String(p.f.note).replace(/"/g,"&quot;")+'"' : '')+'>'+p.nom+(p.f.note ? ' *' : '')+'</td><td>'+Math.round(p.q).toLocaleString("fr-FR")+'</td><td>'+(p.Aconnu ? pfr(p.A,2) : "—")+'</td><td>'+(p.f.dbord!=null ? pfr(p.f.dbord) : "—")+'</td><td>'+pfr(p.d,0)+'</td><td>'+pfr(p.m,0)+'</td></tr>'; }).join("");
  el.innerHTML = h+sv+
    '<p class="muted">NO₂, mesures du jour : incrément = station trafic − moyenne des stations de fond appariées (10 km au plus). Le modèle calé '+(C.cale ? "remplace" : "ne remplace pas")+' la référence : '+C.src+'. Sur '+Object.keys(FICHES).length+' dossiers reçus, les caractéristiques retenues sont le TMJA et le rapport hauteur / largeur de la rue (0 sans bâti riverain).</p>'+
    '<table><thead><tr><th>Station</th><th>TMJA</th><th>H/L</th><th>Bordure (m)</th><th>Observé</th><th>Calé</th></tr></thead><tbody>'+tab+'</tbody></table>'+
    (CALF.hist && CALH.fiches ? '<p class="muted">Valeurs appliquées à la carte : calage sur '+CALH.nj+' jours d\'archive ('+CALH.fiches.n+' stations) : exposant '+pfr(CALH.fiches.a,2)+', confinement '+pfr(CALH.fiches.c,2)+' ; erreur, station retirée : '+pfr(CALH.fiches.loo.cale,0)+' µg/m³ (modèle constant '+pfr(CALH.fiches.loo.constant,0)+'). Le nuage ci-dessus porte sur la seule journée.</p>' : "");
}
/* ---------- Progression du calage de la descente d'échelle (suivi/calage_jours.json, tâche GitHub) ----------
   Chaque jour J : paramètres calés sur les 30 jours précédant J, testés à l'aveugle sur les couples trafic / fond de J,
   contre le fond seul et les paramètres d'origine. Gain = 1 − erreur / erreur du fond seul. */
function perfCalageG(){
  var el = document.getElementById("perfCalage"); if(!el) return;
  var J = PERF.cj;
  if(!J || !J.length){ el.innerHTML = '<p class="muted">'+(PERF.cjErr===404 || !J ? "Progression du calage pas encore publiée : la tâche GitHub l'ajoute à son passage quotidien, après 4 h (fichier suivi/calage_jours.json)." : "Aucun jour testé pour l'instant.")+'</p>'; return; }
  var K = POLK[PERF.pol] || "NO2", nomK = {NO2:"NO₂",PM10:"PM₁₀",PM25:"PM₂,₅"}[K], autre = !POLK[PERF.pol];
  var dfr = function(j){ return j.slice(8,10)+"/"+j.slice(5,7); }, tj = function(j){ return Date.parse(j+"T12:00:00Z"); };
  // Gain jour par jour et sur 7 jours glissants (erreurs quadratiques regroupées, pondérées par le nombre de couples-heures)
  var G = J.map(function(e,i){
    var q = e.test && e.test[K], qh = e.ml && e.ml.test ? e.ml.test[K] : null, r = {e:e, q:q, qh:qh, g:null, gr:null, gh:null, g7:null, gr7:null, f7:null, c7:null};
    if(q && q.fond>0){ r.g = 100*(1-q.cale/q.fond); r.gr = 100*(1-q.ref/q.fond); if(qh) r.gh = 100*(1-qh.hyb/q.fond); }
    var sn = 0, sf = 0, sc = 0, sr = 0;
    for(var k=i;k>=0 && tj(e.jour)-tj(J[k].jour)<7*864e5;k--){ var t = J[k].test && J[k].test[K];
      if(t){ sn += t.n; sf += t.n*t.fond*t.fond; sc += t.n*t.cale*t.cale; sr += t.n*t.ref*t.ref; } }
    if(sn && sf>0){ r.f7 = Math.sqrt(sf/sn); r.c7 = Math.sqrt(sc/sn); r.g7 = 100*(1-Math.sqrt(sc/sf)); r.gr7 = 100*(1-Math.sqrt(sr/sf)); }
    return r; });
  var der = J[J.length-1], gd = null; for(var i=G.length-1;i>=0;i--) if(G[i].g7!=null){ gd = G[i]; break; }
  var g7av = null; if(gd){ for(var k2=G.length-1;k2>=0;k2--) if(G[k2].g7!=null && tj(gd.e.jour)-tj(G[k2].e.jour)>=7*864e5){ g7av = G[k2].g7; break; } }
  var nst30 = null; for(var k3=J.length-1;k3>=0;k3--) if(tj(der.jour)-tj(J[k3].jour)>=30*864e5){ nst30 = J[k3].nst; break; }
  var pleine = null; for(var k4=0;k4<J.length;k4++) if(J[k4].fen>=30){ pleine = k4; break; }
  var tu = [
    ["Fenêtre de calage", der.fen+" / 30", "jours d'archive avant le "+dfr(der.jour)+(der.fen<30 ? " · s'allonge d'un jour chaque jour" : " · fenêtre glissante"), der.fen>=30 ? "bon" : ""],
    ["Stations documentées", der.nst+(der.nst>1 ? " utilisées" : " utilisée"), "sur "+der.fiches+" dossiers"+(nst30!=null && der.nst!==nst30 ? " · "+(der.nst>nst30?"+":"")+(der.nst-nst30)+" en 30 jours" : ""), ""],
    ["Heures trafic / fond", der.nh && der.nh[K]!=null ? der.nh[K].toLocaleString("fr-FR") : "—", "couples-heures "+nomK+" de la fenêtre, "+der.paires+" stations trafic appariées", ""],
    ["Gain sur 7 jours", gd ? Math.round(gd.g7)+" %" : "—", gd ? "erreur "+pfr(gd.c7,0)+" µg/m³ contre "+pfr(gd.f7,0)+" pour le fond seul"+(g7av!=null ? (Math.round(gd.g7-g7av)===0 ? " · stable sur 7 jours" : " · "+(gd.g7>g7av?"+":"−")+Math.abs(Math.round(gd.g7-g7av))+" pts en 7 jours") : "") : "pas encore de jour testé", gd ? (gd.g7>0 ? "bon" : "mauvais") : ""]];
  // P5 : NO₂ calculé à partir des NOₓ (test à l'aveugle des 7 derniers jours, mêmes couples-heures que le modèle calé sur le NO₂)
  if(K==="NO2"){ var q5 = J.filter(function(e){ return tj(der.jour)-tj(e.jour)<7*864e5 && e.test && e.test.NO2 && e.test.NO2.p5!=null; }).map(function(e){ return e.test.NO2.p5; });
    var nt5 = q5.length, qm = q5.filter(function(q){ return q.meteo==null || q.meteo>=0.5; }); if(qm.length) q5 = qm;     // jours testés avec la météo AROME, comme la règle d'emploi
    if(q5.length){ var n5 = 0, e5 = 0, ec = 0, b5 = 0; q5.forEach(function(q){ n5 += q.n; e5 += q.n*q.p5*q.p5; ec += q.n*q.cale*q.cale; b5 += q.n*(q.biais||0); });
      e5 = Math.sqrt(e5/n5); ec = Math.sqrt(ec/n5); b5 /= n5; var rg = CALH && CALH.p5 ? CALH.p5.regle : null, act = !(rg && rg.actif===false);
      tu.push(["NO₂ par les NOₓ (P5)", pfr(e5,0)+" µg/m³", "erreur sur "+q5.length+" j"+(qm.length ? (nt5>q5.length ? " avec météo AROME ("+(nt5-q5.length)+" sans, écartés)" : "") : " (sans météo AROME)")+" contre "+pfr(ec,0)+" pour le modèle calé sur le NO₂ · biais "+(Math.round(Math.abs(b5))===0 ? "nul" : (b5>0 ? "+ " : "− ")+pfr(Math.abs(b5),0))+" · "+(act ? "actif sur la carte" : "suspendu (erreur > 5 % au-dessus)"), e5<=1.05*ec ? "bon" : "mauvais"]); } }
  var h = '<div class="kpis">'+tu.map(function(t){ return '<div class="kpi"><div class="kl">'+t[0]+'</div><div class="kv '+t[3]+'">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("")+'</div>';
  if(autre) h += '<p class="muted">L\'ozone et le SO₂ n\'ont pas d\'incrément routier calé : la progression est montrée pour le NO₂.</p>';
  if(!G.some(function(r){ return r.g!=null; })){ el.innerHTML = h+'<p class="muted">Pas encore de jour testé : le test à l\'aveugle d\'un jour demande au moins un jour d\'archive complet avant lui. Les courbes apparaissent au prochain passage quotidien de la tâche GitHub, après 4 h.</p>'; return; }
  // 1. Gain sur le fond seul
  var W = 640, Ht = 230, x0 = 46, y0 = 190, n = J.length, X = function(i){ return x0+14+(W-x0-30)*(n>1 ? i/(n-1) : 0.5); };
  var lo = 0, hi = 40; G.forEach(function(r){ [r.g,r.gr,r.g7,r.gr7].forEach(function(v){ if(v!=null){ lo = Math.min(lo,v); hi = Math.max(hi,v); } }); });
  lo = Math.floor(lo/10)*10; hi = Math.ceil(hi/10)*10; var Y = function(v){ return y0-(y0-16)*(v-lo)/(hi-lo); };
  var sv = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Gain de la descente d\'échelle sur le fond seul, jour par jour">';
  for(var g=lo;g<=hi;g+=10) sv += '<line x1="'+x0+'" x2="'+(W-16)+'" y1="'+Y(g)+'" y2="'+Y(g)+'" stroke="rgba(255,255,255,'+(g===0?0.35:0.08)+')"/><text x="'+(x0-6)+'" y="'+(Y(g)+4)+'" class="ax" text-anchor="end">'+g+' %</text>';
  if(pleine!=null && pleine>0) sv += '<line x1="'+X(pleine)+'" x2="'+X(pleine)+'" y1="16" y2="'+y0+'" stroke="rgba(255,255,255,.35)" stroke-dasharray="3 3"/><text x="'+(X(pleine)+4)+'" y="26" class="ax">fenêtre pleine</text>';
  var lc = [], lr = [];
  G.forEach(function(r,i){
    if(r.g7!=null) lc.push(X(i).toFixed(1)+","+Y(r.g7).toFixed(1));
    if(r.gr7!=null) lr.push(X(i).toFixed(1)+","+Y(r.gr7).toFixed(1));
    if(r.g!=null){ var q = r.q, tx = r.e.jour.split("-").reverse().join("/")+" · "+nomK+", fenêtre de "+r.e.fen+" jour"+(r.e.fen>1?"s":"")+"\nerreur du fond seul "+pfr(q.fond,0)+" µg/m³\nparamètres d'origine "+pfr(q.ref,0)+" (gain "+Math.round(r.gr)+" %)\nparamètres calés la veille "+pfr(q.cale,0)+" (gain "+Math.round(r.g)+" %), biais "+pfr(q.biais,0)+"\n"+(r.qh ? "corrigé par gradient boosting "+pfr(r.qh.hyb,0)+" (gain "+Math.round(r.gh)+" %)\n" : "")+(r.e.ml && r.e.ml.mlp && r.e.ml.mlp.test && r.e.ml.mlp.test[K] ? "corrigé par perceptron "+pfr(r.e.ml.mlp.test[K].hyb,0)+" (gain "+Math.round(100*(1-r.e.ml.mlp.test[K].hyb/q.fond))+" %)\n" : "")+q.n.toLocaleString("fr-FR")+" couples-heures"+(r.e.arome ? "" : " · vent AROME absent");
      sv += '<circle class="pt" cx="'+X(i).toFixed(1)+'" cy="'+Y(r.g).toFixed(1)+'" r="3.5" fill="rgba(114,172,219,.55)"'+tipAttr(tx)+'/>'; }
    if(n<=10 || (i%Math.ceil(n/8)===0 && n-1-i>=Math.ceil(n/8)/2) || i===n-1) sv += '<text x="'+X(i)+'" y="'+(y0+18)+'" class="ax" text-anchor="middle">'+dfr(r.e.jour)+'</text>';
  });
  if(lr.length>1) sv += '<polyline fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-dasharray="5 4" points="'+lr.join(" ")+'"/>';
  if(lc.length>1) sv += '<polyline fill="none" stroke="#72acdb" stroke-width="2.4" points="'+lc.join(" ")+'"/>';
  sv += '</svg><p class="axleg">Erreur évitée par rapport au fond seul</p>';
  h += '<h3>Gain sur le fond seul, '+nomK+', test à l\'aveugle</h3><div class="leg"><span><i style="background:#72acdb"></i>paramètres calés la veille, 7 jours glissants</span><span><i style="background:rgba(114,172,219,.55);width:8px;height:8px;border-radius:50%"></i>valeur du jour</span><span><i class="tir"></i>paramètres d\'origine, 7 jours glissants</span>'+'</div>'+sv;
  h += perfCorrectionG(J,G,K,nomK,n,X,dfr,pleine);
  // 2. Stabilité des paramètres : valeur, intervalle à 90 %, valeur d'origine
  var par = [
    {t:"Incrément moyen "+nomK+" (µg/m³)", v:function(e){ return e.p && e.p.D ? e.p.D[K] : null; }, ic:function(e){ return e.ic && e.ic.D ? e.ic.D[K] : null; }, ref:K==="NO2" ? 8.8 : null, d:0},
    {t:"Exposant du trafic", v:function(e){ return e.p ? e.p.a : null; }, ic:function(e){ return e.ic ? e.ic.a : null; }, ref:1, d:2},
    {t:"Confinement par le bâti", v:function(e){ return e.p ? e.p.c : null; }, ic:function(e){ return e.ic ? e.ic.c : null; }, ref:1, d:2},
    {t:"Exposant du vent", v:function(e){ return e.p ? e.p.vent : null; }, ic:function(e){ return e.ic ? e.ic.vent : null; }, ref:0.5, d:2},
    {t:"Effet de la pluie (PM₁₀), contrôle sur 30 jours", v:function(e){ return e.p ? e.p.pluie : null; }, ic:function(e){ return e.ic ? e.ic.pluie : null; }, ref:K_PLUIE, refTxt:"appliqué", d:2}];
  var mini = par.map(function(P){
    var w = 300, ht = 132, a0 = 40, b0 = 104, vals = [];
    J.forEach(function(e){ var v = P.v(e), c = P.ic(e); if(v!=null) vals.push(v); if(c){ vals.push(c[0],c[1]); } });
    if(!vals.length) return '<div><div class="kl">'+P.t+'</div><p class="muted">Pas encore calé.</p></div>';
    if(P.ref!=null) vals.push(P.ref);
    var mn = Math.min.apply(null,vals), mx = Math.max.apply(null,vals); if(mx-mn<1e-6){ mn -= 0.5; mx += 0.5; } var pad = (mx-mn)*0.12; mn -= pad; mx += pad;
    var xs = function(i){ return a0+6+(w-a0-14)*(n>1 ? i/(n-1) : 0.5); }, ys = function(v){ return b0-(b0-10)*(v-mn)/(mx-mn); };
    var s = '<svg viewBox="0 0 '+w+' '+ht+'" width="100%" role="img" aria-label="'+P.t+' jour par jour">';
    [mn+pad,(mn+mx)/2,mx-pad].forEach(function(v){ s += '<line x1="'+a0+'" x2="'+(w-8)+'" y1="'+ys(v)+'" y2="'+ys(v)+'" stroke="rgba(255,255,255,.08)"/><text x="'+(a0-5)+'" y="'+(ys(v)+4)+'" class="ax" text-anchor="end">'+pfr(v,P.d)+'</text>'; });
    if(pleine!=null && pleine>0) s += '<line x1="'+xs(pleine)+'" x2="'+xs(pleine)+'" y1="10" y2="'+b0+'" stroke="rgba(255,255,255,.3)" stroke-dasharray="3 3"/>';
    if(P.ref!=null) s += '<line x1="'+a0+'" x2="'+(w-8)+'" y1="'+ys(P.ref)+'" y2="'+ys(P.ref)+'" stroke="rgba(255,255,255,.5)" stroke-dasharray="5 4"/><text x="'+(w-8)+'" y="'+(ys(P.ref)-4)+'" class="ax" text-anchor="end">'+(P.refTxt||"origine")+' '+pfr(P.ref,P.d)+'</text>';
    var hautB = [], basB = [], ligne = [];
    J.forEach(function(e,i){ var c = P.ic(e), v = P.v(e); if(c){ hautB.push(xs(i).toFixed(1)+","+ys(c[1]).toFixed(1)); basB.unshift(xs(i).toFixed(1)+","+ys(c[0]).toFixed(1)); } if(v!=null) ligne.push(xs(i).toFixed(1)+","+ys(v).toFixed(1)); });
    if(hautB.length>1) s += '<polygon points="'+hautB.concat(basB).join(" ")+'" fill="rgba(114,172,219,.16)"/>';
    if(ligne.length>1) s += '<polyline fill="none" stroke="#72acdb" stroke-width="2" points="'+ligne.join(" ")+'"/>';
    J.forEach(function(e,i){ var v = P.v(e), c = P.ic(e); if(v==null) return; s += '<circle class="pt" cx="'+xs(i).toFixed(1)+'" cy="'+ys(v).toFixed(1)+'" r="'+(n>40?2:3)+'" fill="#72acdb"'+tipAttr(e.jour.split("-").reverse().join("/")+" · "+P.t+" : "+pfr(v,P.d)+(c ? " (intervalle à 90 % : "+pfr(c[0],P.d)+" à "+pfr(c[1],P.d)+")" : "")+" · fenêtre de "+e.fen+" jour"+(e.fen>1?"s":""))+'/>'; });
    s += '<text x="'+xs(0)+'" y="'+(b0+18)+'" class="ax">'+dfr(J[0].jour)+'</text><text x="'+xs(n-1)+'" y="'+(b0+18)+'" class="ax" text-anchor="end">'+dfr(der.jour)+'</text></svg>';
    return '<div><div class="kl">'+P.t+'</div>'+s+'</div>'; });
  h += '<h3>Stabilité des paramètres calés</h3><div class="leg"><span><i style="background:#72acdb"></i>valeur calée sur les 30 jours précédents</span><span><i style="background:rgba(114,172,219,.3);height:8px"></i>intervalle à 90 %</span><span><i class="tir"></i>valeur d\'origine</span></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px 18px">'+mini.join("")+'</div>';
  h += '<p class="muted">Calcul quotidien de la tâche GitHub, après 4 h : pour chaque jour, paramètres calés sur les 30 jours d\'archive qui le précèdent, puis notés sur ce jour, jamais sur les données qui ont servi à les caler. '+
    'Comme sur la carte, le vent, le trafic et le confinement calés ne s\'appliquent qu\'à partir de 7 jours d\'historique, et la pluie garde la valeur pluriannuelle k = 0,5. '+
    'Une fois la fenêtre pleine (30 jours), les variations traduisent surtout la saison. Fond apparié, paramètres d\'origine et intervalles à 90 % : méthodologie, § 6.</p>';
  el.innerHTML = h;
}
/* Correction apprise des résidus (tâche GitHub) : deux candidats, gradient boosting et perceptron multicouche, comparés au
   modèle calé, à l'aveugle (toutes stations) et par agglomération écartée (stations jamais vues). Seuls comptent les jours
   évalués avec les variables connues en chaque point de la carte (variante « carte ») ; verdict le ML_DECISION, par polluant */
var ML_DECISION = "2027-01-31";
function perfCorrectionG(J,G,K,nomK,n,X,dfr,pleine){
  var carte = function(e){ return e.ml && e.ml.variante==="carte" ? e.ml : null; };
  var CAND = [{k:"gbm", nom:"Gradient boosting", c:"#F0E641", src:function(e){ return carte(e); }},
              {k:"mlp", nom:"Perceptron multicouche", c:"#c9a5ff", src:function(e){ var m = carte(e); return m && m.mlp ? m.mlp : null; }}];
  var tj = function(j){ return Date.parse(j+"T12:00:00Z"); }, h = '<h3>Correction apprise des résidus : gradient boosting et perceptron</h3>';
  var dfrA = function(j){ return j.split("-").reverse().join("/"); };
  if(!J.some(carte)) return h+'<p class="muted">'+(J.some(function(e){ return e.ml; }) ? "Nouvelle série en cours : la tâche GitHub réévalue les derniers jours avec les seules variables connues en chaque point de la carte, quelques jours par passage." : "Pas encore évaluée : la correction demande au moins 7 jours d'archive avant le jour testé, et la bibliothèque scikit-learn dans la tâche GitHub.")+' Verdict le '+dfrA(ML_DECISION)+' (méthodologie, § 4.10).</p>';
  // Erreurs quadratiques regroupées (pondérées par le nombre de couples-heures) sur les jours d'indices [i0, i1] dont l'écart à J[i1] est dans [d0, d1[ jours
  var pool = function(i,cd,d0,d1){
    var hn = 0, hc = 0, hh = 0, vn = 0, vc = 0, vh = 0, nj = 0;
    for(var k=i;k>=0;k--){ var d = (tj(J[i].jour)-tj(J[k].jour))/864e5; if(d>=d1) break; if(d<d0) continue;
      var t = J[k].test && J[k].test[K], m = cd.src(J[k]), th = m && m.test ? m.test[K] : null, tv = m && m.cv ? m.cv[K] : null;
      if(t && th){ hn += t.n; hc += t.n*t.cale*t.cale; hh += t.n*th.hyb*th.hyb; }
      if(tv){ vn += tv.n; vc += tv.n*tv.cale*tv.cale; vh += tv.n*tv.hyb*tv.hyb; nj++; } }
    return {a: hn && hc>0 ? 100*(1-Math.sqrt(hh/hc)) : null, h: hn ? Math.sqrt(hh/hn) : null, hc: hn ? Math.sqrt(hc/hn) : null,
            v: vn && vc>0 ? 100*(1-Math.sqrt(vh/vc)) : null, vh: vn ? Math.sqrt(vh/vn) : null, vc: vn ? Math.sqrt(vc/vn) : null, nj: nj};
  };
  var P = CAND.map(function(cd){ return J.map(function(e,i){ return pool(i,cd,0,7); }); });
  var dern = function(ci,cle){ for(var i=J.length-1;i>=0;i--) if(P[ci][i][cle]!=null) return P[ci][i]; return null; };
  // Règle d'emploi (§ 4.10) : 4 semaines jusqu'au dernier jour évalué ; apport regroupé positif et 3 semaines positives au moins
  var regle = CAND.map(function(cd,ci){
    var iL = -1; for(var i=J.length-1;i>=0;i--){ var m = cd.src(J[i]); if(m && m.cv && m.cv[K]){ iL = i; break; } }
    if(iL<0) return null;
    var S = [0,1,2,3].map(function(w){ return pool(iL,cd,7*w,7*w+7); }), T = pool(iL,cd,0,28);
    var nw = S.filter(function(r){ return r.v!=null && r.nj>=5; }).length, np = S.filter(function(r){ return r.v!=null && r.nj>=5 && r.v>0; }).length;   // semaine comptée : 5 jours évalués sur 7
    return {S:S, T:T, nw:nw, np:np, ok: nw===4 && np>=3 && T.v>0, fin: J[iL].jour};
  });
  var sg = function(v){ var r = Math.round(v); return r===0 ? "0 %" : (r>0?"+":"−")+Math.abs(r)+" %"; }, cls = function(v){ var r = v==null ? 0 : Math.round(v); return r>0 ? "bon" : r<0 ? "mauvais" : ""; };
  var pl = function(k,mot){ return k+" "+mot+(k>1?"s":""); };
  var tu = CAND.map(function(cd,ci){ var dv = dern(ci,"v"), da = dern(ci,"a"), R = regle[ci];
    return [cd.nom, dv ? sg(dv.v) : "—", (dv ? "par agglomération écartée, "+nomK+", 7 jours : erreur "+pfr(dv.vh,0)+" µg/m³ contre "+pfr(dv.vc,0)+" pour le modèle calé" : "validation par agglomération pas encore calculée")+
      (da ? " · à l'aveugle : "+sg(da.a) : "")+(R && R.T.v!=null ? (R.nw===4 ? " · 4 semaines : "+sg(R.T.v)+", "+pl(R.np,"semaine")+" positive"+(R.np>1?"s":"")+" sur 4" : " · jours évalués : "+sg(R.T.v)+(R.nw ? ", "+pl(R.np,"semaine")+" positive"+(R.np>1?"s":"")+" sur "+R.nw : "")) : ""), cls(dv && dv.v), cd.c]; });
  var fini = Date.now() >= tj(ML_DECISION), okc = CAND.map(function(cd,ci){ return regle[ci] && regle[ci].ok ? ci : -1; }).filter(function(ci){ return ci>=0; });
  var best = okc.length ? okc.reduce(function(a,b){ return regle[b].T.v>regle[a].T.v ? b : a; }) : -1;
  var verdict, vs, vc = "";
  var semaines = regle.reduce(function(m,R){ return Math.max(m, R ? R.nw : 0); }, 0);
  if(best>=0){ verdict = fini ? "Adoptable : "+CAND[best].nom : CAND[best].nom;
    vs = (fini ? "règle d'emploi remplie" : "remplit à ce jour la règle d'emploi")+" : "+sg(regle[best].T.v)+" sur 4 semaines par agglomération écartée, "+regle[best].np+" semaines positives sur 4"; vc = "bon"; }
  else if(semaines<4){ verdict = fini ? "Aucun : essai arrêté" : "En cours"; vs = fini ? "pas assez de semaines évaluées" : pl(semaines,"semaine")+" évaluée"+(semaines>1?"s":"")+" sur les 4 de la règle"; vc = fini ? "mauvais" : ""; }
  else { verdict = fini ? "Aucun : essai arrêté" : "Aucun à ce jour"; vc = "mauvais";
    var bb = regle[0] && regle[1] ? (regle[0].T.v>=regle[1].T.v ? 0 : 1) : (regle[0] ? 0 : 1);
    vs = "ni l'un ni l'autre ne remplit la règle d'emploi (meilleur : "+CAND[bb].nom.toLowerCase()+", "+sg(regle[bb].T.v)+" sur 4 semaines, "+regle[bb].np+" semaines positives sur 4)"; }
  var avec = J.filter(carte), der = avec[avec.length-1].ml;
  tu.push([fini ? "Verdict du "+dfrA(ML_DECISION) : "Verdict le "+dfrA(ML_DECISION), verdict, vs+" · "+nomK+" · apprentissage sur "+der.jours+" jours", vc, null]);
  h += '<div class="kpis">'+tu.map(function(t){ return '<div class="kpi"'+(t[4] ? ' style="border-left:3px solid '+t[4]+'"' : '')+'><div class="kl">'+t[0]+'</div><div class="kv '+t[3]+'" style="font-size:22px">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("")+'</div>';
  // Apport jour par jour (7 jours glissants) : trait plein à l'aveugle, tirets par agglomération écartée
  var W = 640, Ht = 210, x0 = 46, y0 = 170, lo = -10, hi = 10;
  P.forEach(function(L){ L.forEach(function(r){ [r.a,r.v].forEach(function(v){ if(v!=null){ lo = Math.min(lo,v); hi = Math.max(hi,v); } }); }); });
  lo = Math.floor(lo/10)*10; hi = Math.ceil(hi/10)*10; var Y = function(v){ return y0-(y0-16)*(v-lo)/(hi-lo); };
  var sv = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Apport des deux corrections apprises sur le modèle calé">';
  for(var g=lo;g<=hi;g+=10) sv += '<line x1="'+x0+'" x2="'+(W-16)+'" y1="'+Y(g)+'" y2="'+Y(g)+'" stroke="rgba(255,255,255,'+(g===0?0.35:0.08)+')"/><text x="'+(x0-6)+'" y="'+(Y(g)+4)+'" class="ax" text-anchor="end">'+(g>0?"+":"")+g+' %</text>';
  if(pleine!=null && pleine>0) sv += '<line x1="'+X(pleine)+'" x2="'+X(pleine)+'" y1="16" y2="'+y0+'" stroke="rgba(255,255,255,.35)" stroke-dasharray="3 3"/>';
  CAND.forEach(function(cd,ci){
    var la = [], lv = [];
    P[ci].forEach(function(r,i){
      if(r.a!=null) la.push(X(i).toFixed(1)+","+Y(r.a).toFixed(1));
      if(r.v!=null){ lv.push(X(i).toFixed(1)+","+Y(r.v).toFixed(1)); sv += '<circle class="pt" cx="'+X(i).toFixed(1)+'" cy="'+Y(r.v).toFixed(1)+'" r="3" fill="'+cd.c+'"'+tipAttr(dfrA(J[i].jour)+" · "+cd.nom+", 7 jours glissants\npar agglomération écartée ("+nomK+") "+sg(r.v)+" : erreur "+pfr(r.vh,0)+" contre "+pfr(r.vc,0)+" µg/m³"+(r.a!=null ? "\nà l'aveugle "+sg(r.a)+" : erreur "+pfr(r.h,0)+" contre "+pfr(r.hc,0) : ""))+'/>'; }
    });
    if(la.length>1) sv += '<polyline fill="none" stroke="'+cd.c+'" stroke-width="1.6" stroke-opacity=".75" points="'+la.join(" ")+'"/>';
    if(lv.length>1) sv += '<polyline fill="none" stroke="'+cd.c+'" stroke-width="2.4" stroke-dasharray="7 4" points="'+lv.join(" ")+'"/>';
  });
  J.forEach(function(e,i){ if(n<=10 || (i%Math.ceil(n/8)===0 && n-1-i>=Math.ceil(n/8)/2) || i===n-1) sv += '<text x="'+X(i)+'" y="'+(y0+18)+'" class="ax" text-anchor="middle">'+dfr(e.jour)+'</text>'; });
  sv += '</svg><p class="axleg">Erreur évitée par rapport au modèle calé, '+nomK+'</p>';
  h += '<div class="leg">'+CAND.map(function(cd){ return '<span><i style="background:'+cd.c+'"></i>'+cd.nom+'</span>'; }).join("")+'<span><i style="background:rgba(255,255,255,.6)"></i>trait plein : à l\'aveugle</span><span><i class="tir"></i>tirets : par agglomération écartée</span></div>'+sv;
  // Importance des variables (NO₂, dernier jour évalué), barres groupées par variable
  var im = CAND.map(function(cd){ for(var k=avec.length-1;k>=0;k--){ var m = cd.src(avec[k]); if(m && m.imp && m.imp.NO2 && m.test && m.test.NO2 && m.test.NO2.hyb>0) return {v:impPct(m.imp.NO2,m.test.NO2.hyb), j:avec[k].jour}; } return null; });
  if(im[0] || im[1]){
    var noms = Object.keys((im[0]||im[1]).v), val = function(ci,c){ return im[ci] && im[ci].v[c]!=null ? im[ci].v[c] : null; };
    noms.sort(function(a,b){ return Math.max(val(0,b)||0,val(1,b)||0)-Math.max(val(0,a)||0,val(1,a)||0); });
    var mx = 0.1; noms.forEach(function(c){ mx = Math.max(mx,val(0,c)||0,val(1,c)||0); });
    var Wb = 560, x1 = 170, Hb = noms.length*30+8, sb = '<svg viewBox="0 0 '+Wb+' '+Hb+'" width="100%" style="max-width:600px" role="img" aria-label="Importance des variables pour les deux corrections">';
    noms.forEach(function(c,i){ var y = 6+i*30; sb += '<text x="'+(x1-8)+'" y="'+(y+15)+'" class="ax" text-anchor="end">'+esc(c)+'</text>';
      CAND.forEach(function(cd,ci){ var v = val(ci,c); if(v==null) return; var w = (Wb-x1-60)*Math.max(0,v)/mx;
        sb += '<rect x="'+x1+'" y="'+(y+ci*11)+'" width="'+w.toFixed(1)+'" height="10" rx="2" fill="'+cd.c+'"'+tipAttr(cd.nom+" · "+c+" : l'erreur augmente de "+pctTxt(v)+" % quand cette variable est mélangée")+'/><text x="'+(x1+w+6).toFixed(1)+'" y="'+(y+ci*11+9)+'" class="ax">'+pctTxt(v)+' %</text>'; }); });
    h += '<h3>Variables utiles à la correction (NO₂, '+dfr((im[0]||im[1]).j)+')</h3><div class="leg">'+CAND.map(function(cd){ return '<span><i style="background:'+cd.c+'"></i>'+cd.nom+'</span>'; }).join("")+'</div>'+sb+'</svg><p class="axleg">Hausse de l\'erreur quand la variable est mélangée (en % de l\'erreur du candidat ce jour-là)</p>';
  }
  h += '<p class="muted">Le modèle calé reste la base. Deux candidats, un gradient boosting et un perceptron, apprennent sur les 30 jours de la fenêtre l\'écart résiduel à la station trafic, avec les seules variables connues en chaque point de la carte ; ils sont évalués à l\'aveugle sur le jour suivant et sur des zones de surveillance écartées tour à tour, seule évaluation qui dise ce que la correction apporterait sur la carte. '+
    'Règle d\'emploi, polluant par polluant : apport par agglomération écartée positif sur les 4 dernières semaines et dans 3 semaines au moins ; verdict le '+dfrA(ML_DECISION)+'. Importance : hausse de l\'erreur quand la variable est mélangée entre les heures. La carte n\'applique aucune des deux corrections. Variables et réglages : méthodologie, § 4.10.</p>';
  return h;
}
/* ---------- Export Excel de l'onglet Évaluation : classeur .xlsx écrit dans la page (aucune bibliothèque), pour le polluant et la
   période choisis ; une feuille par rubrique, données et graphiques natifs d'Excel (DrawingML) ; archive ZIP sans compression ---------- */
var XLSX_ECR = (function(){
  var CRC = null, enc = new TextEncoder();
  function crc32(b){
    if(!CRC){ CRC = new Uint32Array(256); for(var n=0;n<256;n++){ var c = n; for(var k=0;k<8;k++) c = c&1 ? 0xEDB88320^(c>>>1) : c>>>1; CRC[n] = c>>>0; } }
    var c = 0xFFFFFFFF; for(var i=0;i<b.length;i++) c = CRC[(c^b[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0;
  }
  function zip(files){
    var parts = [], cd = [], off = 0, d = new Date();
    var tm = (d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1), dt = ((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate();
    files.forEach(function(f){
      var nom = enc.encode(f.n), data = enc.encode(f.d), crc = crc32(data), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true); h.setUint16(8,0,true); h.setUint16(10,tm,true); h.setUint16(12,dt,true);
      h.setUint32(14,crc,true); h.setUint32(18,data.length,true); h.setUint32(22,data.length,true); h.setUint16(26,nom.length,true); h.setUint16(28,0,true);
      c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x0800,true); c.setUint16(10,0,true); c.setUint16(12,tm,true); c.setUint16(14,dt,true);
      c.setUint32(16,crc,true); c.setUint32(20,data.length,true); c.setUint32(24,data.length,true); c.setUint16(28,nom.length,true);
      c.setUint16(30,0,true); c.setUint16(32,0,true); c.setUint16(34,0,true); c.setUint16(36,0,true); c.setUint32(38,0,true); c.setUint32(42,off,true);
      parts.push(new Uint8Array(h.buffer),nom,data); cd.push(new Uint8Array(c.buffer),nom); off += 30+nom.length+data.length;
    });
    var lcd = 0; cd.forEach(function(x){ lcd += x.length; });
    var e = new DataView(new ArrayBuffer(22)); e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true); e.setUint32(12,lcd,true); e.setUint32(16,off,true);
    return new Blob(parts.concat(cd,[new Uint8Array(e.buffer)]),{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  function x(s){ return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function col(i){ var s = ""; i++; while(i>0){ var m = (i-1)%26; s = String.fromCharCode(65+m)+s; i = Math.floor((i-1)/26); } return s; }
  function plage(f,c,r1,r2){ return "'"+f.replace(/'/g,"''")+"'!$"+col(c)+"$"+(r1+1)+(r2!=null && r2!==r1 ? ":$"+col(c)+"$"+(r2+1) : ""); }
  // Styles : 0 normal, 1 en-tête gras sur fond gris, 2 nombre 0,0, 3 nombre 0,00, 4 entier, 5 titre, 6 note (italique, renvoi à la ligne), 7 gras, 8 entier gras
  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>'+
    '<fonts count="4"><font><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font>'+
    '<font><b/><sz val="14"/><name val="Arial"/><family val="2"/></font><font><i/><sz val="9"/><color rgb="FF595959"/><name val="Arial"/><family val="2"/></font></fonts>'+
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7EEF0"/><bgColor indexed="64"/></patternFill></fill></fills>'+
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8EA3AB"/></bottom><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="9"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>'+
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>'+
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>'+
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="1" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  function cellule(v,r,c){
    if(v==null || v==="") return "";
    var s = 0, val = v;
    if(typeof v==="object" && v.f){ var a0 = col(c)+(r+1);                       // formule, avec sa valeur calculée pour les lecteurs qui ne recalculent pas
      return '<c r="'+a0+'"'+(v.s ? ' s="'+v.s+'"' : '')+'><f>'+x(v.f)+'</f>'+(typeof v.v==="number" && isFinite(v.v) ? '<v>'+v.v+'</v>' : '')+'</c>'; }
    if(typeof v==="object"){ s = v.s||0; val = v.v; if(val==null || val==="" || (typeof val==="number" && !isFinite(val))) return ""; }
    var a = col(c)+(r+1);
    if(typeof val==="number"){ if(!isFinite(val)) return ""; return '<c r="'+a+'"'+(s ? ' s="'+s+'"' : '')+'><v>'+val+'</v></c>'; }
    return '<c r="'+a+'"'+(s ? ' s="'+s+'"' : '')+' t="inlineStr"><is><t>'+x(val).trim()+'</t></is></c>';
  }
  function feuilleXml(F,aDessin){
    var h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
    h += '<sheetViews><sheetView workbookViewId="0"'+(F.premiere ? ' tabSelected="1"' : '')+'>'+(F.fige!=null ? '<pane ySplit="'+(F.fige+1)+'" topLeftCell="A'+(F.fige+2)+'" activePane="bottomLeft" state="frozen"/>' : '')+'</sheetView></sheetViews>';
    h += '<sheetFormatPr defaultRowHeight="13"/>';
    if(F.larg && F.larg.length) h += '<cols>'+F.larg.map(function(w,i){ return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; }).join("")+'</cols>';
    h += '<sheetData>'+F.lignes.map(function(L,r){ var cs = (L||[]).map(function(v,c){ return cellule(v,r,c); }).join(""), entete = (L||[]).some(function(v){ return v && typeof v==="object" && v.s===1; });
      return cs ? '<row r="'+(r+1)+'"'+(entete ? ' ht="40" customHeight="1"' : '')+'>'+cs+'</row>' : ''; }).join("")+'</sheetData>';      // en-têtes sur trois lignes au plus
    if(F.fusions && F.fusions.length) h += '<mergeCells count="'+F.fusions.length+'">'+F.fusions.map(function(m){ return '<mergeCell ref="'+m+'"/>'; }).join("")+'</mergeCells>';
    h += '<pageMargins left="0.6" right="0.6" top="0.7" bottom="0.7" header="0.3" footer="0.3"/>';
    if(aDessin) h += '<drawing r:id="rId1"/>';
    return h+'</worksheet>';
  }
  function valeur(F,c,r){ var v = (F.lignes[r]||[])[c]; if(v!=null && typeof v==="object") v = v.v; return v; }
  function texteRiche(t,taille,gras,rot){
    return '<c:tx><c:rich><a:bodyPr'+(rot ? ' rot="-5400000" vert="horz"' : '')+'/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="'+taille+'" b="'+(gras?1:0)+'"/></a:pPr><a:r><a:rPr lang="fr-FR" sz="'+taille+'" b="'+(gras?1:0)+'"/><a:t>'+x(t)+'</a:t></a:r></a:p></c:rich></c:tx>';
  }
  function cacheNum(F,c,r1,r2){ var h = '<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="'+(r2-r1+1)+'"/>';
    for(var r=r1;r<=r2;r++){ var v = valeur(F,c,r); if(typeof v==="number" && isFinite(v)) h += '<c:pt idx="'+(r-r1)+'"><c:v>'+v+'</c:v></c:pt>'; } return h+'</c:numCache>'; }
  function cacheTxt(F,c,r1,r2){ var h = '<c:strCache><c:ptCount val="'+(r2-r1+1)+'"/>';
    for(var r=r1;r<=r2;r++){ var v = valeur(F,c,r); if(v!=null && v!=="") h += '<c:pt idx="'+(r-r1)+'"><c:v>'+x(v)+'</c:v></c:pt>'; } return h+'</c:strCache>'; }
  function axe(type,id,croise,pos,titre,opt){
    opt = opt||{};
    var h = '<c:'+type+'><c:axId val="'+id+'"/><c:scaling><c:orientation val="'+(opt.inverse ? "maxMin" : "minMax")+'"/>'+(opt.min!=null ? '<c:min val="'+opt.min+'"/>' : '')+'</c:scaling><c:delete val="0"/><c:axPos val="'+pos+'"/>';
    if(type==="valAx" && !opt.sansGrille) h += '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>';
    if(titre) h += '<c:title>'+texteRiche(titre,900,false,pos==="l" || pos==="r")+'<c:overlay val="0"/></c:title>';
    h += '<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>';
    h += '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="fr-FR"/></a:p></c:txPr>';
    h += '<c:crossAx val="'+croise+'"/>'+(opt.croiseMax ? '<c:crosses val="max"/>' : '<c:crosses val="autoZero"/>');
    if(type==="catAx") h += '<c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/>';
    else h += '<c:crossBetween val="'+(opt.entre ? "between" : "midCat")+'"/>';
    return h+'</c:'+type+'>';
  }
  var COUL = ["1F9E89","E0A800","7F7F7F","8E6CC9","E8743B","4E79A7"];
  function graphiqueXml(G,F){
    var f = F.nom, h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
    h += '<c:roundedCorners val="0"/><c:chart><c:title>'+texteRiche(G.titre,1100,true)+'<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>';
    var ser = G.series.map(function(S,i){
      var cl = S.couleur || COUL[i%COUL.length], s = '<c:ser><c:idx val="'+i+'"/><c:order val="'+i+'"/><c:tx><c:strRef><c:f>'+plage(f,S.col,G.r0)+'</c:f>'+cacheTxt(F,S.col,G.r0,G.r0)+'</c:strRef></c:tx>';
      if(G.type==="line") s += '<c:spPr><a:ln w="22225" cap="rnd"><a:solidFill><a:srgbClr val="'+cl+'"/></a:solidFill>'+(S.tirets ? '<a:prstDash val="dash"/>' : '')+'<a:round/></a:ln></c:spPr>'+
        '<c:marker>'+(S.marqueur===false ? '<c:symbol val="none"/>' : '<c:symbol val="circle"/><c:size val="4"/><c:spPr><a:solidFill><a:srgbClr val="'+cl+'"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="'+cl+'"/></a:solidFill></a:ln></c:spPr>')+'</c:marker>';
      else if(G.type==="scatter") s += '<c:spPr><a:ln w="19050"><a:noFill/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill><a:srgbClr val="'+cl+'"><a:alpha val="80000"/></a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>';
      else s += '<c:spPr><a:solidFill><a:srgbClr val="'+cl+'"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>';
      if(G.type==="scatter") s += '<c:xVal><c:numRef><c:f>'+plage(f,S.xcol,G.r1,G.r2)+'</c:f>'+cacheNum(F,S.xcol,G.r1,G.r2)+'</c:numRef></c:xVal><c:yVal><c:numRef><c:f>'+plage(f,S.col,G.r1,G.r2)+'</c:f>'+cacheNum(F,S.col,G.r1,G.r2)+'</c:numRef></c:yVal><c:smooth val="0"/>';
      else { s += '<c:cat><c:strRef><c:f>'+plage(f,G.cat,G.r1,G.r2)+'</c:f>'+cacheTxt(F,G.cat,G.r1,G.r2)+'</c:strRef></c:cat><c:val><c:numRef><c:f>'+plage(f,S.col,G.r1,G.r2)+'</c:f>'+cacheNum(F,S.col,G.r1,G.r2)+'</c:numRef></c:val>';
        if(G.type==="line") s += '<c:smooth val="0"/>'; }
      return s+'</c:ser>';
    }).join("");
    if(G.type==="line") h += '<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>'+ser+'<c:marker val="1"/><c:axId val="5001"/><c:axId val="5002"/></c:lineChart>'+
      axe("catAx",5001,5002,"b",G.tx)+axe("valAx",5002,5001,"l",G.ty,{entre:true});
    else if(G.type==="scatter") h += '<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>'+ser+'<c:axId val="5001"/><c:axId val="5002"/></c:scatterChart>'+
      axe("valAx",5001,5002,"b",G.tx,{sansGrille:true})+axe("valAx",5002,5001,"l",G.ty);
    else { var hz = G.type==="barH";
      h += '<c:barChart><c:barDir val="'+(hz ? "bar" : "col")+'"/><c:grouping val="clustered"/><c:varyColors val="0"/>'+ser+'<c:gapWidth val="60"/>'+(G.series.length>1 ? '<c:overlap val="-10"/>' : '')+'<c:axId val="5001"/><c:axId val="5002"/></c:barChart>'+
        axe("catAx",5001,5002,hz ? "l" : "b",G.tx,{inverse:hz})+axe("valAx",5002,5001,hz ? "b" : "l",G.ty,{entre:true,croiseMax:hz}); }
    h += '<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr></c:plotArea>';
    if(G.series.length>1) h += '<c:legend><c:legendPos val="b"/><c:overlay val="0"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="fr-FR"/></a:p></c:txPr></c:legend>';
    h += '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="6350"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln></c:spPr></c:chartSpace>';
    return h;
  }
  function dessinXml(gs,premier){
    var h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">';
    gs.forEach(function(G,i){ var P = G.pos;
      h += '<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>'+P[0]+'</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+P[1]+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>'+P[2]+'</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>'+P[3]+'</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>'+
        '<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="'+(i+2)+'" name="Graphique '+(premier+i)+'"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>'+
        '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId'+(i+1)+'"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>';
    });
    return h+'</xdr:wsDr>';
  }
  // feuilles : [{nom, lignes, larg, fige, graphiques:[{type, titre, r0 (ligne des en-têtes), r1, r2, cat, series:[{col, xcol, couleur, tirets, marqueur}], tx, ty, pos:[c1,r1,c2,r2]}]}]
  function classeur(feuilles,titre){
    var files = [], ct = [], wbRels = [], sheets = [], ng = 0, nd = 0;
    feuilles.forEach(function(F,i){
      var n = i+1, gs = F.graphiques||[];
      if(gs.length){ nd++;
        files.push({n:"xl/worksheets/_rels/sheet"+n+".xml.rels", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing'+nd+'.xml"/></Relationships>'});
        var rels = gs.map(function(G,k){ ng++; files.push({n:"xl/charts/chart"+ng+".xml", d:graphiqueXml(G,F)}); ct.push('<Override PartName="/xl/charts/chart'+ng+'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>');
          return '<Relationship Id="rId'+(k+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart'+ng+'.xml"/>'; });
        files.push({n:"xl/drawings/drawing"+nd+".xml", d:dessinXml(gs,ng-gs.length+1)});
        files.push({n:"xl/drawings/_rels/drawing"+nd+".xml.rels", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rels.join("")+'</Relationships>'});
        ct.push('<Override PartName="/xl/drawings/drawing'+nd+'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>');
      }
      files.push({n:"xl/worksheets/sheet"+n+".xml", d:feuilleXml(F,gs.length>0)});
      ct.push('<Override PartName="/xl/worksheets/sheet'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
      wbRels.push('<Relationship Id="rId'+n+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+n+'.xml"/>');
      sheets.push('<sheet name="'+x(F.nom)+'" sheetId="'+n+'" r:id="rId'+n+'"/>');
    });
    var ns = feuilles.length;
    wbRels.push('<Relationship Id="rId'+(ns+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>');
    files.unshift({n:"[Content_Types].xml", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'+ct.join("")+'</Types>'},
      {n:"_rels/.rels", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'},
      {n:"docProps/core.xml", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>'+x(titre)+'</dc:title><dc:creator>Quel Air</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">'+new Date().toISOString().slice(0,19)+'Z</dcterms:created></cp:coreProperties>'},
      {n:"xl/workbook.xml", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'+sheets.join("")+'</sheets></workbook>'},
      {n:"xl/_rels/workbook.xml.rels", d:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+wbRels.join("")+'</Relationships>'},
      {n:"xl/styles.xml", d:STYLES});
    return zip(files);
  }
  return {classeur:classeur, zip:zip};
})();
// Contenu du classeur : rubriques de l'onglet Évaluation pour le polluant et la période choisis
function xlsxEvaluation(){
  var p = PERF.pol, per = +PERF.per||0, K = POLK[p], polsT = ["NO₂","O₃","PM₁₀","PM₂,₅"], nom = polsT[p], F = [];
  var n1 = function(v){ return v==null || !isFinite(v) ? null : {v:Math.round(v*10)/10, s:2}; }, n2 = function(v){ return v==null || !isFinite(v) ? null : {v:Math.round(v*100)/100, s:3}; };
  var ent = function(v){ return v==null || !isFinite(v) ? null : {v:Math.round(v), s:4}; }, H = function(t){ return {v:t, s:1}; }, dfr = function(j){ return j.split("-").reverse().join("/"); };
  var stNom = {}; (GEO.stations||[]).forEach(function(s){ stNom[s.code] = s.nom; }); var nomSt = function(c){ return stNom[c] || c; };
  var place = function(nc,k){ return [nc+1,1+k*19,nc+10,18+k*19]; };
  // Résumé : tuiles affichées dans l'onglet, rubrique par rubrique
  var R = [[{v:"Quel Air – Évaluation", s:5}],[],[{v:"Polluant",s:7}, nom],[{v:"Période",s:7}, per ? per+" derniers jours archivés" : "aujourd'hui, heures déjà mesurées"],
    [{v:"Édité le",s:7}, new Date().toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}).replace(" "," à ")],
    [{v:"Sources",s:7}, "Mesures temps réel du LCSQA (Geod'air, non validées), calculs de la page et de la tâche GitHub de Quel Air ; méthode : onglet Méthodologie."],[],
    [H("Rubrique"),H("Indicateur"),H("Valeur"),H("Détail")]];
  var art = document.querySelector("#perf article"), rub = "Synthèse";
  if(art) art.querySelectorAll("h2, h3, .kpi").forEach(function(el){
    if(el.offsetParent===null) return;
    if(el.tagName==="H2" || el.tagName==="H3"){ if(!el.closest(".kpi")) rub = el.textContent.trim(); return; }
    var q = function(s){ var e = el.querySelector(s); return e ? e.textContent.trim() : ""; };
    R.push([rub, q(".kl"), q(".kv"), q(".ks")]);
  });
  F.push({nom:"Résumé", lignes:R, larg:[44,30,18,100], premiere:true});
  if(per){                                                                          // types de station sur la période (historique, krigeage ordinaire)
    var RT = perfTypesAgreger(perfJours(),["NO2","O3","PM10","PM25"][p]);
    if(RT.types.some(function(x){ return x.n>0; })){
      var LTh = [[H("Type de station"),H("Stations (maximum sur un jour)"),H("Heures-stations"),H("Erreur (µg/m³)"),H("Biais (µg/m³)"),H("Bonne classe (%, grille "+(state.g25 ? "AEE 2025" : "2020")+")")]];
      RT.types.forEach(function(x){ if(x.n) LTh.push([x.t, ent(x.nst), ent(x.n), n1(x.rmse), n1(x.biais), n1(100*x[state.g25 ? "classe25" : "classe20"])]); });
      F.push({nom:"Types de station", lignes:LTh, larg:[18,14,16,14,14,22], fige:0, graphiques:[{type:"barH", titre:"Erreur de validation croisée (krigeage ordinaire) par type de station, "+nom+", "+RT.nj+" jours", r0:0, r1:1, r2:LTh.length-1, cat:0, series:[{col:3}], ty:"µg/m³", pos:place(6,0)}]});
    }
  }
  if(!per){
    var P = PERF.res ? PERF.res.pol[p] : null;
    if(P && P.parH && P.parH.length){
      var L = [[H("Heure"),H("Stations"),H("Erreur, méthode de la carte (µg/m³)"),H("Erreur, krigeage seul (µg/m³)"),H("Dérive externe"),H("R² de la dérive")]];
      P.parH.forEach(function(q){ L.push([hk2h(q.hk)+" h", ent(q.n), ent(q.carte), ent(q.seul), q.carte==null ? null : q.derive ? (q.dnom||"Prev'air") : "non", n2(q.r2)]); });
      F.push({nom:"Heures", lignes:L, larg:[10,10,22,22,14,14], fige:0, graphiques:[{type:"line", titre:"Erreur de krigeage heure par heure, "+nom+" (validation croisée)", r0:0, r1:1, r2:L.length-1, cat:0,
        series:[{col:2},{col:3, couleur:"7F7F7F", tirets:true}], ty:"µg/m³", pos:place(6,0)}]});
    }
    if(P && P.types && P.types.some(function(x){ return x.n>0; })){
      var LT = [[H("Type de station"),H("Stations"),H("Heures-stations"),H("Erreur (µg/m³)"),H("Biais (µg/m³)"),H("Bonne classe (%, grille "+(state.g25 ? "AEE 2025" : "2020")+")")]];
      P.types.forEach(function(x){ if(x.n) LT.push([x.t, ent(x.nst), ent(x.n), n1(x.rmse), n1(x.biais), n1(100*x[state.g25 ? "classe25" : "classe20"])]); });
      F.push({nom:"Types de station", lignes:LT, larg:[18,10,16,14,14,22], fige:0, graphiques:[{type:"barH", titre:"Erreur de validation croisée par type de station, "+nom+", aujourd'hui", r0:0, r1:1, r2:LT.length-1, cat:0, series:[{col:3}], ty:"µg/m³", pos:place(6,0)}]});
    }
    if(P && P.pts && P.pts.length){
      var L2 = [[H("Code"),H("Station"),H("Heures"),H("MQI"),H("Erreur (µg/m³)"),H("Biais (µg/m³)"),H("Corrélation"),H("Écart-type normé (x)"),H("Biais normé (y)")]];
      P.pts.slice().sort(function(a,b){ return b.mqi-a.mqi; }).forEach(function(q){ L2.push([q.code, q.nom, ent(q.n), n2(q.mqi), ent(q.rmse), ent(q.biais), n2(q.r), n2(q.x), n2(q.y)]); });
      F.push({nom:"Stations (MQI)", lignes:L2, larg:[10,28,8,8,12,12,11,14,12], fige:0, graphiques:[{type:"scatter", titre:"Diagramme cible FAIRMODE 4.1, "+nom+" (MQI ≤ 1 dans le cercle de rayon 1)", r0:0, r1:1, r2:L2.length-1,
        series:[{col:8, xcol:7}], tx:"Écart-type normé (corrélation < 0 à gauche)", ty:"Biais normé", pos:place(9,0)}]});
    }
  } else {
    var jj = perfJours();
    if(jj.length){
      var L4 = [[H("Date"),H("Erreur de krigeage (µg/m³)"),H("Biais (µg/m³)"),H("Bonne classe (%, grille "+(state.g25 ? "AEE 2025" : "2020")+")"),H("MQI90, 7 jours"),H("MQI90, 30 jours"),H("Stations"),H("Heures"),H("Copies complètes"),H("Méthode"),H("Erreur, krigeage seul (µg/m³)")]];
      jj.forEach(function(d){ var q0 = d.pol[["NO2","O3","PM10","PM25"][p]] || {}, q = perfQc(q0) || {}; L4.push([dfr(d.jour), ent(q.rmse), ent(q.biais), n1(q[state.g25 ? "classe" : "classe20"]!=null ? 100*q[state.g25 ? "classe" : "classe20"] : null), n2(q0.mqi90), n2(q0.mqi90_30), ent(q.nst), ent(d.heures), d.copies ? ent(d.copies.complets) : null, q!==q0 ? "carte" : "krigeage ordinaire", ent(q0.rmse)]); });
      F.push({nom:"Jours", lignes:L4, larg:[12,16,12,12,12,12,9,9,12,16,16], fige:0, graphiques:[
        {type:"line", titre:"Erreur de krigeage jour par jour, "+nom, r0:0, r1:1, r2:L4.length-1, cat:0, series:[{col:1},{col:10, couleur:"7F7F7F", tirets:true}], ty:"µg/m³", pos:place(11,0)},
        {type:"line", titre:"MQI du 90e centile (objectif ≤ 1), "+nom, r0:0, r1:1, r2:L4.length-1, cat:0, series:[{col:4, couleur:"E0A800"},{col:5, couleur:"8E6CC9", tirets:true}], ty:"MQI", pos:place(11,1)}]});
    }
    var Fw = PERF.fen && PERF.fen[String(per)] ? PERF.fen[String(per)][["NO2","O3","PM10","PM25"][p]] : null;
    if(Fw && Fw.pts && Fw.pts.length){
      var L5 = [[H("Code"),H("Station"),H("Valeurs"),H("MQI"),H("Erreur (µg/m³)"),H("Biais (µg/m³)"),H("Corrélation"),H("Écart-type normé (x)"),H("Biais normé (y)")]];
      Fw.pts.slice().sort(function(a,b){ return b[3]-a[3]; }).forEach(function(a){ L5.push([a[0], nomSt(a[0]), ent(a[4]), n2(a[3]), ent(a[5]), ent(a[6]), n2(a[7]), n2(a[1]), n2(a[2])]); });
      F.push({nom:"Stations (MQI)", lignes:L5, larg:[10,28,8,8,12,12,11,14,12], fige:0, graphiques:[{type:"scatter", titre:"Diagramme cible FAIRMODE 4.1, "+nom+", "+Fw.nd+" jours (MQI90 "+pfr(Fw.mqi90,2)+")", r0:0, r1:1, r2:L5.length-1,
        series:[{col:8, xcol:7}], tx:"Écart-type normé (corrélation < 0 à gauche)", ty:"Biais normé", pos:place(9,0)}]});
    }
  }
  // Effet routier aux stations documentées (NO₂, mesures du jour)
  if(CALF.pts && CALF.pts.length){
    var L6 = [[H("Station"),H("Code"),H("TMJA (véh/j)"),H("Rapport H/L"),H("Bordure (m)"),H("Incrément observé (µg/m³)"),H("Modèle calé (µg/m³)")]];
    CALF.pts.forEach(function(q){ L6.push([q.nom, q.code, ent(q.q), q.Aconnu ? n2(q.A) : null, q.f && q.f.dbord!=null ? n1(q.f.dbord) : null, ent(q.d), ent(q.m)]); });
    F.push({nom:"Effet routier NO2", lignes:L6, larg:[28,10,12,10,10,16,16], fige:0, graphiques:[{type:"scatter", titre:"Incrément du NO₂ observé contre modélisé, stations trafic documentées", r0:0, r1:1, r2:L6.length-1,
      series:[{col:5, xcol:6}], tx:"Incrément modélisé (µg/m³), modèle calé", ty:"Incrément observé (µg/m³)", pos:place(8,0)}]});
  }
  // Progression du calage et correction apprise (historique quotidien de la tâche GitHub)
  var J = PERF.cj || [], Kc = K || "NO2", nomK = {NO2:"NO₂",PM10:"PM₁₀",PM25:"PM₂,₅"}[Kc];
  var Jt = J.filter(function(e){ return e.test && e.test[Kc]; });
  if(Jt.length){
    var L7 = [[H("Date"),H("Fenêtre (jours)"),H("Erreur, fond seul (µg/m³)"),H("Erreur, paramètres d'origine (µg/m³)"),H("Erreur, paramètres calés (µg/m³)"),H("Gain, paramètres d'origine (%)"),H("Gain, paramètres calés (%)"),H("Biais calé (µg/m³)"),H("Couples-heures"),
      H("Incrément moyen (µg/m³)"),H("Exposant du trafic"),H("Confinement"),H("Exposant du vent"),H("Effet de la pluie")]];
    Jt.forEach(function(e){ var q = e.test[Kc], pp = e.p||{}; L7.push([dfr(e.jour), ent(e.fen), ent(q.fond), ent(q.ref), ent(q.cale), n1(100*(1-q.ref/q.fond)), n1(100*(1-q.cale/q.fond)), ent(q.biais), ent(q.n),
      ent(pp.D ? pp.D[Kc] : null), n2(pp.a), n2(pp.c), n2(pp.vent), n2(pp.pluie)]); });
    F.push({nom:"Calage", lignes:L7, larg:[12,10,14,16,15,15,15,12,12,13,11,11,11,11], fige:0, graphiques:[
      {type:"line", titre:"Gain de la descente d'échelle sur le fond seul, "+nomK+", test à l'aveugle", r0:0, r1:1, r2:L7.length-1, cat:0, series:[{col:6},{col:5, couleur:"7F7F7F", tirets:true}], ty:"Erreur évitée (%)", pos:place(14,0)},
      {type:"line", titre:"Exposant du trafic, confinement et exposant du vent calés", r0:0, r1:1, r2:L7.length-1, cat:0, series:[{col:10, couleur:"4E79A7"},{col:11, couleur:"E8743B"},{col:12, couleur:"1F9E89"}], ty:"Valeur (sans unité)", pos:place(14,1)}]});
  }
  var Jm = J.filter(function(e){ return e.ml && e.ml.test && e.ml.variante==="carte"; });   // variables connues de la carte (§ 4.10)
  if(Jm.length){
    var g = function(h,c){ return h!=null && c ? 100*(1-h/c) : null; };
    var L8 = [[H("Date"),H("Erreur, modèle calé ("+nomK+", µg/m³)"),H("Gradient boosting, à l'aveugle (µg/m³)"),H("Perceptron, à l'aveugle (µg/m³)"),H("Modèle calé, agglomérations écartées ("+nomK+", µg/m³)"),H("Gradient boosting, agglomérations écartées (µg/m³)"),H("Perceptron, agglomérations écartées (µg/m³)"),
      H("Apport du gradient boosting, à l'aveugle (%)"),H("Apport du perceptron, à l'aveugle (%)"),H("Apport du gradient boosting, agglomérations écartées (%)"),H("Apport du perceptron, agglomérations écartées (%)")]];
    Jm.forEach(function(e){ var t = e.test && e.test[Kc], gb = e.ml.test[Kc], mp = e.ml.mlp && e.ml.mlp.test ? e.ml.mlp.test[Kc] : null, cv = e.ml.cv ? e.ml.cv[Kc] : null, cm = e.ml.mlp && e.ml.mlp.cv ? e.ml.mlp.cv[Kc] : null;
      L8.push([dfr(e.jour), t ? ent(t.cale) : null, gb ? ent(gb.hyb) : null, mp ? ent(mp.hyb) : null, cv ? ent(cv.cale) : null, cv ? ent(cv.hyb) : null, cm ? ent(cm.hyb) : null,
        n1(g(gb && gb.hyb, t && t.cale)), n1(g(mp && mp.hyb, t && t.cale)), n1(g(cv && cv.hyb, cv && cv.cale)), n1(g(cm && cm.hyb, cm && cm.cale))]); });
    var r2 = L8.length-1, gr = [{type:"line", titre:"Apport des corrections apprises sur le modèle calé, "+nomK+" (jour par jour ; verdict le "+ML_DECISION.split("-").reverse().join("/")+")", r0:0, r1:1, r2:r2, cat:0,
      series:[{col:7, couleur:"E0A800"},{col:8, couleur:"8E6CC9"},{col:9, couleur:"E0A800", tirets:true},{col:10, couleur:"8E6CC9", tirets:true}], ty:"Erreur évitée (%)", pos:place(11,0)}];
    var e0 = function(r){ return r && r.test && r.test.NO2 && r.test.NO2.hyb>0 ? r.test.NO2.hyb : null; };
    var im = [null,null]; for(var k=Jm.length-1;k>=0;k--){ var ml = Jm[k].ml, mp = ml.mlp;
      if(!im[0] && ml.imp && ml.imp.NO2 && e0(ml)) im[0] = impPct(ml.imp.NO2,e0(ml)); if(!im[1] && mp && mp.imp && mp.imp.NO2 && e0(mp)) im[1] = impPct(mp.imp.NO2,e0(mp)); }
    if(im[0] || im[1]){
      var noms = Object.keys(im[0]||im[1]).sort(function(a,b){ return Math.max((im[0]||{})[b]||0,(im[1]||{})[b]||0)-Math.max((im[0]||{})[a]||0,(im[1]||{})[a]||0); });
      L8.push([]); var r0 = L8.length; L8.push([H("Variable (NO₂, dernier jour évalué)"),H("Gradient boosting : hausse de l'erreur (%)"),H("Perceptron : hausse de l'erreur (%)")]);
      noms.forEach(function(c){ L8.push([c, n1(im[0] ? im[0][c] : null), n1(im[1] ? im[1][c] : null)]); });
      gr.push({type:"barH", titre:"Importance des variables (NO₂) : hausse de l'erreur quand la variable est mélangée", r0:r0, r1:r0+1, r2:L8.length-1, cat:0, series:[{col:1, couleur:"E0A800"},{col:2, couleur:"8E6CC9"}], ty:"Hausse de l'erreur (%)", pos:place(11,1)});
    }
    F.push({nom:"Correction apprise", lignes:L8, larg:[24,14,15,15,17,17,17,14,14,16,16], fige:0, graphiques:gr});
  }
  // Justesse des prévisions émises (suivi/prevision_jours.json), jour par jour, pour le polluant choisi
  var Jp = prevJours(), Kp = ["NO2","O3","PM10","PM25"][p];
  if(Jp.length){
    var rq = function(v,i){ return v ? ent(Math.sqrt(v[1+i])) : null; }, pcx = function(a,b){ return b ? ent(100*a/b) : null; };
    var L10 = [[H("Date"),H("Jour même 8 h : erreur prévision (µg/m³)"),H("Référence (µg/m³)"),H("Climatologie (µg/m³)"),H("Persistance (µg/m³)"),H("Lendemain : erreur prévision (µg/m³)"),H("Référence (µg/m³)"),
      H("Indice du jour complété 8 h, bonne classe (%)"),H("Mesures seules (%)"),H("Indice du lendemain : Quel Air (%)"),H("Prev'air J+1 (%)"),H("Persistance (%)"),H("Jours-stations")]];
    Jp.forEach(function(d){ var a = d.jm && d.jm["8"] && d.jm["8"][Kp], b = d.ln && d.ln[Kp], c = d.ij && d.ij["8"] && d.ij["8"][Kp], v = d.pv && d.pv[Kp];
      L10.push([d.jour.split("-").reverse().join("/"), rq(a,0), rq(a,1), rq(a,2), rq(a,3), rq(b,0), rq(b,1), c ? pcx(c[2],c[0]) : null, c ? pcx(c[1],c[0]) : null,
        v ? pcx(v[5],v[0]) : null, v ? pcx(v[6],v[0]) : null, v ? pcx(v[8],v[0]) : null, v ? ent(v[0]) : null]); });
    F.push({nom:"Prévision", lignes:L10, larg:[12,16,12,12,12,16,12,16,12,14,12,12,12], fige:0, graphiques:[
      {type:"line", titre:"Erreur des prévisions émises, "+["NO₂","O₃","PM₁₀","PM₂,₅"][p]+" (jour même à 8 h et lendemain)", r0:0, r1:1, r2:L10.length-1, cat:0, series:[{col:1},{col:2, couleur:"7F7F7F", tirets:true},{col:5, couleur:"E8743B"}], ty:"µg/m³", pos:place(13,0)},
      {type:"line", titre:"Indice du lendemain dans la bonne classe : Quel Air et Prev'air J+1", r0:0, r1:1, r2:L10.length-1, cat:0, series:[{col:9},{col:10, couleur:"8E6CC9"},{col:11, couleur:"7F7F7F", tirets:true}], ty:"%", pos:place(13,1)}]});
  }
  // Délai de publication par AASQA (même calcul que la rubrique)
  var D = retardsCalc();
  if(D && D.orgs.length){
    var L9 = [[H("AASQA"),H("Délai médian (h)"),H("90e centile (h)"),H("Heures suivies")]];
    D.orgs.forEach(function(a){ L9.push([a.o, n2(a.med), n2(a.p90), ent(a.n)]); });
    F.push({nom:"Délais AASQA", lignes:L9, larg:[30,14,14,12], fige:0, graphiques:[{type:"barH", titre:"Délai de publication des mesures par AASQA, "+(per ? per+" derniers jours" : perfAuj()), r0:0, r1:1, r2:L9.length-1, cat:0,
      series:[{col:1, couleur:"1F9E89"},{col:2, couleur:"E0A800"}], ty:"Délai (h)", pos:place(4,0)}]});
  }
  // Valeurs atypiques écartées aujourd'hui (tous polluants)
  var LA = GEO.sim ? [] : atypListe(null);
  if(LA.length){
    var L11 = [[H("Heure (Paris)"),H("Station"),H("Code station"),H("AASQA"),H("Polluant"),H("Mesure (µg/m³)"),H("Médiane des voisines (µg/m³)"),H("Voisines")]];
    LA.forEach(function(x){ L11.push([(+x.hk.slice(11,13))+" h", x.s.nom, x.s.code, x.s.org||"", POL[x.p][1], ent(x.a.v), x.a.med!=null ? ent(x.a.med) : null, ent(x.a.n)]); });
    F.push({nom:"Valeurs atypiques", lignes:L11, larg:[12,28,12,30,10,14,22,10], fige:0});
  }
  // Liste des feuilles dans le résumé
  R.push([]); R.push([{v:"Feuilles",s:7}]);
  var desc = {"Heures":"erreur de krigeage heure par heure (validation croisée), avec et sans la dérive Prev'air", "Types de station":"erreur de validation croisée par type de station (urbaine, périurbaine, rurale) : méthode de la carte pour la journée, krigeage ordinaire sur 7 et 30 jours", "Stations (MQI)":"MQI de FAIRMODE 4.1 par station et diagramme cible", "Jours":"série quotidienne de la validation croisée (tâche GitHub)", "Effet routier NO2":"incrément du NO₂ aux stations trafic documentées, observé et modélisé (mesures du jour)", "Calage":"progression du calage de la descente d'échelle, test à l'aveugle jour après jour",
    "Correction apprise":"gradient boosting et perceptron : apport sur le modèle calé, importance des variables", "Prévision":"justesse des prévisions émises, jour par jour : erreur au jour même et au lendemain, bonne classe face à Prev'air", "Délais AASQA":"délai entre la fin de l'heure mesurée et sa publication par le LCSQA", "Valeurs atypiques":"mesures du jour écartées de la carte par le test des voisins, avec la médiane des stations voisines"};
  F.slice(1).forEach(function(f){ R.push([f.nom, desc[f.nom]||""]); });
  if(!K && F.some(function(f){ return f.nom==="Calage" || f.nom==="Correction apprise"; })) R.push([{v:"L'ozone n'a pas d'incrément routier calé : les feuilles Calage et Correction apprise portent sur le NO₂.", s:6}]);
  return F;
}
function xlsxTelecharger(){
  var b = document.getElementById("perfXlsx"), t0 = b ? b.textContent : "";
  try{
    var pols = ["NO2","O3","PM10","PM2.5"], per = +PERF.per||0, nomF = "Quel_Air_Evaluation_"+parisDate(0)+"_"+pols[PERF.pol]+(per ? "_"+per+"j" : "")+".xlsx";
    var blob = XLSX_ECR.classeur(xlsxEvaluation(), "Quel Air – Évaluation"), a = document.createElement("a"), u = URL.createObjectURL(blob);
    a.href = u; a.download = nomF; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(u); },4000);
    if(b){ b.textContent = "Fichier enregistré"; setTimeout(function(){ b.textContent = t0; },2500); }
  }catch(e){ if(b){ b.textContent = "Échec de l'export"; setTimeout(function(){ b.textContent = t0; },3000); } if(window.console) console.error(e); }
}
function perfCopies(){
  var el = document.getElementById("perfCopies"); if(!el) return;
  var j = PERF.journal;
  if(!j){ el.innerHTML = '<p class="muted">'+(PERF.journalErr===404 ? "Journal des copies pas encore publié : il apparaît au premier passage de la nouvelle tâche GitHub." : PERF.journalErr!=null ? "Journal des copies illisible." : "Lecture du journal…")+'</p>'; return; }
  var W = 640, Ht = 92, x0 = 10, fin = Date.now(), deb = fin-864e5, X = function(t){ return x0+(W-2*x0)*(t-deb)/864e5; };
  var h = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Chronologie des copies"><rect x="'+x0+'" y="26" width="'+(W-2*x0)+'" height="22" fill="rgba(255,255,255,.05)"/>';
  for(var k=0;k<=24;k+=6){ var t = deb+k*36e5, d = new Date(t); h += '<line x1="'+X(t)+'" x2="'+X(t)+'" y1="22" y2="52" stroke="rgba(255,255,255,.15)"/><text x="'+X(t)+'" y="68" class="ax" text-anchor="'+(k===0?"start":k===24?"end":"middle")+'">'+(k===24 ? "maintenant" : d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}))+'</text>'; }
  var trous = [], prec = null, nOk = 0, nPart = 0, durees = [];
  j.forEach(function(x){
    var t = new Date(x.t).getTime(); if(t<deb) { prec = t; return; }
    var tout = x.lcsqa==="success" && x.trafic==="success" && x.arome==="success", c = tout ? "#50CCAA" : x.lcsqa==="success" ? "#F0E641" : "#FF5050";
    if(tout) nOk++; else nPart++; durees.push(x.duree);
    if(prec!=null && t-prec>25*60000) trous.push([prec,t]);
    prec = t;
    h += '<rect x="'+(X(t)-1.2).toFixed(1)+'" y="28" width="2.4" height="18" fill="'+c+'"'+tipAttr(new Date(t).toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})+" · "+(x.evt==="schedule" ? "planification GitHub" : "déclencheur externe ou bouton")+" · "+x.duree+" s\nLCSQA "+x.lcsqa+" · trafic "+x.trafic+" · AROME "+x.arome)+'/>';
  });
  if(prec!=null && fin-prec>25*60000) trous.push([prec,fin]);
  trous.forEach(function(tr){ var a = Math.max(deb,tr[0]), b = tr[1]; if(X(b)-X(a)<6) return; h += '<rect x="'+X(a)+'" y="30" width="'+(X(b)-X(a))+'" height="14" fill="rgba(255,80,80,.25)"'+tipAttr("Aucun passage pendant "+Math.round((b-a)/60000)+" min")+'/>'; });
  h += '</svg>';
  var dm = durees.length ? centile(durees,0.5) : null;
  var arr = PERF.arrivees && PERF.arrivees[parisDate(0)], lignes = "";
  if(arr){
    var hs = Object.keys(arr).sort(), mx = 0; hs.forEach(function(k){ mx = Math.max(mx,arr[k].n); });
    lignes = hs.filter(function(k){ return arr[k].n>=0.4*mx; }).slice(-6).reverse().map(function(k){ var a = arr[k], t1 = new Date(a.t), t2 = new Date(a.tn);
      return '<tr><td>'+(+k)+' h</td><td>'+t1.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"})+'</td><td>'+t2.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"})+'</td><td>'+a.n+'</td><td>'+Object.keys(a.org||{}).length+'</td></tr>'; }).join("");
  }
  el.innerHTML = '<div class="leg"><span><i style="background:#50CCAA"></i>tout copié</span><span><i style="background:#F0E641"></i>copie partielle</span><span><i style="background:#FF5050"></i>mesures non copiées</span><span><i style="background:rgba(255,80,80,.35)"></i>aucun passage pendant plus de 25 min</span></div>'+h+
    '<p class="muted">'+(nOk+nPart)+' passages publiés sur les dernières 24 heures ('+nOk+' complets), pour 144 attendus ; durée médiane '+(dm!=null ? Math.round(dm)+" s" : "—")+'. Les passages dont aucune copie n\'a réussi ne sont pas publiés et apparaissent comme des trous.</p>'+
    (lignes ? '<p style="margin-top:14px"><b>Arrivée des heures du LCSQA</b> (heure du fichier, en temps universel pour la métropole, vue pour la première fois par la copie, puis complétée)</p><table><thead><tr><th>Heure du fichier (TU)</th><th>Première apparition</th><th>Dernier ajout de stations</th><th>Stations</th><th>Organismes</th></tr></thead><tbody>'+lignes+'</tbody></table>' : "");
}
// ---------- Périodes de 7 et 30 jours : performances quotidiennes calculées par la tâche GitHub (suivi/performances.json) ----------
// Un jour recalculé (changement de format) ne doit compter qu'une fois : la dernière entrée, au format le plus récent, l'emporte
function perfUniques(a){
  if(!Array.isArray(a)) return a;
  var u = {}; a.forEach(function(d,i){ var o = u[d.jour]; if(!o || (d.v||0) >= (o.d.v||0)) u[d.jour] = {d:d,i:i}; });
  return Object.keys(u).sort().map(function(j){ return u[j].d; });
}
function perfJours(){ var h = PERF.histo||[], n = PERF.per||7; return h.slice(-n); }
/* Historique (suivi/performances.json) : depuis le 22/12/2026, la tâche GitHub calcule aussi la validation croisée avec la méthode de la
   carte (clé « carte » de chaque polluant) ; elle est montrée en premier, le krigeage ordinaire seul restant la référence (tirets). */
function perfQc(q){ return q && q.carte && q.carte.n ? q.carte : q; }
function perfHisto(nom){
  var j = perfJours(), K = ["NO2","O3","PM10","PM25"][PERF.pol], hm = document.getElementById("perfKpi"), el = document.getElementById("perfJours");
  if(!j.length){
    perfSynthese(null,perfTuilePrev(),"Historique pas encore disponible pour cette période.");
    hm.innerHTML = ""; el.innerHTML = '<p class="muted">'+(PERF.histoErr===404 || !PERF.histo ? "Historique pas encore disponible : la tâche GitHub calcule chaque jour, après 4 h, les performances de la veille (fichier suivi/performances.json). Le premier jour complet apparaîtra demain matin." : "Aucun jour complet dans l'historique.")+'</p>';
    return;
  }
  var sn = 0, se = 0, sc = 0, scn = 0, scj = 0, mq = [], cp = 0, cn = 0, CK = state.g25 ? "classe" : "classe20", jc = 0, on = 0, oe = 0;   // bonne classe : grille 2025 (classe) ou 2020 (classe20, depuis le 2 décembre)
  j.forEach(function(d){ var q0 = d.pol[K], q = perfQc(q0); if(q && q.n){ sn += q.n; se += q.n*q.rmse*q.rmse; if(q[CK]!=null){ sc += q.n*q[CK]; scn += q.n; scj++; } if(q0.mqi90!=null) mq.push(q0.mqi90); if(q!==q0) jc++; }
    if(q0 && q0.n && q0.rmse!=null){ on += q0.n; oe += q0.n*q0.rmse*q0.rmse; } if(d.copies){ cp += d.copies.complets; cn += 144; } });
  var metTxt = jc===j.length ? "méthode de la carte, station retirée" : jc ? "méthode de la carte sur "+jc+" jour"+(jc>1?"s":"")+" sur "+j.length+" (rattrapage en cours), krigeage ordinaire sinon" : "krigeage ordinaire, station retirée";
  var stOf = {}; (GEO.stations||[]).forEach(function(s){ stOf[s.code] = s; }); Object.keys(STATIONS_REF||{}).forEach(function(c){ if(!stOf[c]){ var r = STATIONS_REF[c]; stOf[c] = {nom:r.nom||r[2]||c, lon:r.lon||r[0], lat:r.lat||r[1]}; } });
  var Fw = PERF.fen && PERF.fen[String(PERF.per)] ? PERF.fen[String(PERF.per)][K] : null, m90 = Fw ? Fw.mqi90 : (mq.length ? centile(mq,0.5) : null);
  var Pw = Fw && Fw.pts ? {pts:Fw.pts.map(function(a){ var s = stOf[a[0]] || {}; return {code:a[0], nom:s.nom||a[0], lon:s.lon, lat:s.lat, x:a[1], y:a[2], mqi:a[3], n:a[4], rmse:a[5], biais:a[6], r:a[7]}; }), unite:FAIRMODE.per[PERF.pol]==="valeurs horaires" ? "h" : "j"} : {pts:[], unite:"j"};
  Pw.p90 = null; Pw.pts.forEach(function(q){ if(m90!=null && (!Pw.p90 || Math.abs(q.mqi-m90)<Math.abs(Pw.p90.mqi-m90))) Pw.p90 = q; });
  var tuiles = [
    ["Erreur de krigeage", sn ? pfr(Math.sqrt(se/sn),0)+" µg/m³" : "—", metTxt+" · "+j.length+" jour"+(j.length>1?"s":"")+(jc && on ? " · krigeage seul "+pfr(Math.sqrt(oe/on),0)+" µg/m³" : ""), ""],
    ["Bonne classe", scn ? Math.round(100*sc/scn)+" %" : "—", (state.g25 ? "grille européenne 2025" : "grille européenne 2020")+", valeurs horaires"+(scj<j.length ? " · "+scj+" jour"+(scj>1?"s":"")+" sur "+j.length+" (calcul en cours de rattrapage)" : ""), ""],
    ["MQI du 90e centile", m90!=null ? pfr(m90,2) : "—", Fw ? FAIRMODE.per[PERF.pol]+" · "+Fw.ns+" stations · "+Fw.nd+" jour"+(Fw.nd>1?"s":"")+" · objectif ≤ 1" : "FAIRMODE 4.1 · pas encore calculé", m90!=null ? (m90<=1 ? "bon" : "mauvais") : ""],
    ["Copies complètes", cn ? Math.round(100*cp/cn)+" %" : "—", cn ? cp+" sur "+cn+" attendues (144 par jour)" : "journal antérieur au suivi", ""]];
  var tp = perfTuilePrev(); tuiles.splice(3,0,tp.tuile);
  perfSynthese(sn ? {quand:"sur les "+j.length+" dernier"+(j.length>1?"s":"")+" jour"+(j.length>1?"s":"")+" archivé"+(j.length>1?"s":""), rmse:Math.sqrt(se/sn), classe:scn ? sc/scn : null, mqi:m90} : null,tp,"");
  hm.innerHTML = tuiles.map(function(t){ return '<div class="kpi"><div class="kl">'+t[0]+'</div><div class="kv '+t[3]+'">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("");
  perfCible(Pw,nom,"perfCibleH");
  var elC = document.getElementById("perfCibleH"); if(elC && Pw.pts.length) elC.insertAdjacentHTML("beforeend",'<p class="muted">Sur les '+(Fw.nd)+' derniers jours archivés, '+FAIRMODE.per[PERF.pol]+', couverture d\'au moins 75 % de la station la mieux suivie. Calcul de la tâche GitHub, station retirée tour à tour, avec la méthode de la carte.</p>');
  // Courbes jour par jour : erreur (µg/m³) et MQI du 90e centile
  var W = 664, Ht = 220, x0 = 46, y0 = 180, xR = W-50, n = j.length, mx = 0, X = function(i){ return x0+14+(xR-x0-14)*(n>1 ? i/(n-1) : 0.5); };
  j.forEach(function(d){ var q = d.pol[K]; if(q && q.rmse!=null) mx = Math.max(mx,q.rmse); var qc = perfQc(q); if(qc && qc.rmse!=null) mx = Math.max(mx,qc.rmse); }); mx = Math.ceil(mx/4)*4 || 4;
  var Y = function(v){ return y0-(y0-16)*v/mx; }, Y2 = function(v){ return y0-(y0-16)*Math.min(2,v)/2; };
  var h = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Erreur et MQI jour par jour">';
  for(var g=0;g<=4;g++){ h += '<line x1="'+x0+'" x2="'+xR+'" y1="'+Y(mx*g/4)+'" y2="'+Y(mx*g/4)+'" stroke="rgba(255,255,255,'+(g?0.08:0.3)+')"/><text x="'+(x0-6)+'" y="'+(Y(mx*g/4)+4)+'" class="ax" text-anchor="end">'+pfr(mx*g/4,0)+'</text><text x="'+(xR+4)+'" y="'+(Y2(2*g/4)+4)+'" class="ax">'+pfr(2*g/4,1)+'</text>'; }
  h += '<line x1="'+x0+'" x2="'+xR+'" y1="'+Y2(1)+'" y2="'+Y2(1)+'" stroke="#50CCAA" stroke-dasharray="5 4"/>';
  var pr = [], pm = [], po = [];
  j.forEach(function(d,i){ var q0 = d.pol[K]; if(!q0) return; var q = perfQc(q0), tx = d.jour.split("-").reverse().join("/")+" : erreur "+pfr(q.rmse,0)+" µg/m³"+(q!==q0 ? " avec la méthode de la carte (krigeage seul "+pfr(q0.rmse,0)+")" : " (krigeage seul)")+", biais "+pfr(q.biais,0)+", bonne classe "+(q[state.g25 ? "classe" : "classe20"]!=null ? Math.round(100*q[state.g25 ? "classe" : "classe20"])+" %" : "—")+", MQI90 sur 7 jours glissants "+pfr(q0.mqi90,2)+" · "+q.nst+" stations, "+d.heures+" h"+(d.copies ? "\\ncopies : "+d.copies.complets+" complètes sur "+d.copies.n : "");
    if(q.rmse!=null){ pr.push(X(i).toFixed(1)+","+Y(q.rmse).toFixed(1)); h += '<circle class="pt" cx="'+X(i)+'" cy="'+Y(q.rmse)+'" r="4.5" fill="'+COUL_POL[PERF.pol]+'"'+tipAttr(tx)+'/>'; }
    if(q!==q0 && q0.rmse!=null) po.push(X(i).toFixed(1)+","+Y(q0.rmse).toFixed(1));
    if(q0.mqi90!=null){ pm.push(X(i).toFixed(1)+","+Y2(q0.mqi90).toFixed(1)); h += '<rect x="'+(X(i)-3.5)+'" y="'+(Y2(q0.mqi90)-3.5)+'" width="7" height="7" fill="#F0E641"'+tipAttr(tx)+'/>'; }
    if(n<=10 || i%Math.ceil(n/8)===0) h += '<text x="'+X(i)+'" y="'+(y0+18)+'" class="ax" text-anchor="middle">'+d.jour.slice(8,10)+'/'+d.jour.slice(5,7)+'</text>'; });
  if(po.length>1) h += '<polyline fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-dasharray="5 4" points="'+po.join(" ")+'"/>';     // krigeage seul (référence)
  if(pr.length>1) h += '<polyline fill="none" stroke="'+COUL_POL[PERF.pol]+'" stroke-width="2.4" points="'+pr.join(" ")+'"/>';
  if(pm.length>1) h += '<polyline fill="none" stroke="#F0E641" stroke-width="1.8" points="'+pm.join(" ")+'"/>';
  h += '<text transform="translate(14,'+((y0+16)/2)+') rotate(-90)" class="ax" text-anchor="middle">Erreur (µg/m³)</text><text transform="translate('+(W-4)+','+((y0+16)/2)+') rotate(-90)" class="ax" text-anchor="middle">MQI</text></svg>';
  el.innerHTML = '<div class="leg"><span><i style="background:'+COUL_POL[PERF.pol]+'"></i>erreur de krigeage, station retirée'+(jc ? " (méthode de la carte)" : "")+'</span>'+(po.length>1 ? '<span><i class="tir"></i>krigeage seul</span>' : '')+'<span><i style="background:#F0E641"></i>MQI du 90e centile, 7 jours glissants (axe de droite)</span><span><i class="tir" style="background:repeating-linear-gradient(90deg,#50CCAA 0 5px,transparent 5px 9px)"></i>objectif MQI = 1</span></div>'+h+
    '<p class="muted">Calculé chaque jour après 4 h par la tâche GitHub sur l\'archive des mesures du LCSQA (heures de Paris), pour la veille. Avec la méthode de la carte : valeurs fictives aux stations de fond qui ne mesurent pas le polluant, dérive externe (population ; relief et vent AROME de l\'heure pour l\'O₃ et les particules ; Prev\'air du jour quand sa grille est archivée, soit à partir du 22 décembre 2026), krigeage des résidus, valeurs atypiques et stations écartées retirées ; le krigeage ordinaire seul reste tracé en tirets pour référence. Les 30 derniers jours ont été recalculés ainsi ; le MQI suit la même méthode.</p>';
}
// ---------- Justesse des prévisions émises (suivi/prevision_jours.json, calculé chaque jour après 6 h par prevision.py) ----------
// Erreurs regroupées sur la période en pondérant l'erreur quadratique moyenne de chaque jour par son nombre de valeurs
function prevAgreger(J,get){
  var n = 0, s = [0,0,0,0], b = 0, nj = 0;
  J.forEach(function(d){ var v = get(d); if(!v || !v[0]) return; nj++; n += v[0]; for(var i=0;i<4;i++) s[i] += v[0]*v[1+i]; b += v[0]*v[5]; });
  return n ? {n:n, nj:nj, rmse:s.map(function(x){ return Math.sqrt(x/n); }), biais:b/n} : null;
}
function prevSomme(J,get,k){ var t = []; for(var i=0;i<k;i++) t.push(0); var nj = 0; J.forEach(function(d){ var v = get(d); if(!v) return; nj++; for(var i=0;i<k;i++) t[i] += v[i]||0; }); t.nj = nj; return t; }
function prevJours(){ var J = PERF.pj && PERF.pj.jours ? PERF.pj.jours : []; return J.slice(-(PERF.per||7)); }
function perfPrevG(){
  var el = document.getElementById("perfPrev"); if(!el) return;
  var J = prevJours(), K = ["NO2","O3","PM10","PM25"][PERF.pol], nomK = ["NO₂","O₃","PM₁₀","PM₂,₅"][PERF.pol];
  if(!J.length){ el.innerHTML = '<p class="muted">'+(PERF.pjErr===404 || !PERF.pj ? "Suivi pas encore publié : la tâche GitHub le calcule chaque jour après 6 h (suivi/prevision_jours.json), à partir des prévisions archivées depuis le 26 novembre." : "Lecture du suivi…")+'</p>'; return; }
  var g = function(a,b){ return a && b ? Math.round(100*(1-a/b)) : null; }, pc = function(a,n){ return n ? Math.round(100*a/n) : null; }, dfr = function(j){ return j.slice(8,10)+"/"+j.slice(5,7); };
  var jm = prevAgreger(J,function(d){ return d.jm && d.jm["8"] && d.jm["8"][K]; }), ln = prevAgreger(J,function(d){ return d.ln && d.ln[K]; });
  var jm12 = prevAgreger(J,function(d){ return d.jm && d.jm["12"] && d.jm["12"][K]; }), jm16 = prevAgreger(J,function(d){ return d.jm && d.jm["16"] && d.jm["16"][K]; });
  var ij = prevSomme(J,function(d){ return d.ij && d.ij["8"] && d.ij["8"][K]; },3), il = prevSomme(J,function(d){ return d.il && d.il[K]; },4);
  var pv = prevSomme(J,function(d){ var v = d.pv && d.pv[K]; return v ? [v[0], v[0]*v[1], v[0]*v[2], v[0]*v[3], v[0]*v[4], v[5], v[6], v[7], v[8]] : null; },9);
  var e = function(x){ return pv[0] ? Math.sqrt(x/pv[0]) : null; };
  var tuiles = [
    ["Jour même, émise à 8 h", jm ? pfr(jm.rmse[0],0)+" µg/m³" : "—", jm ? "référence "+pfr(jm.rmse[1],0)+" · "+g(jm.rmse[0],jm.rmse[1])+" % d'erreur en moins · biais "+pfr(jm.biais,0)+" · "+jm.nj+" j" : "", ""],
    ["Lendemain, émise la veille à 12 h", ln ? pfr(ln.rmse[0],0)+" µg/m³" : "—", ln ? "référence "+pfr(ln.rmse[1],0)+" · climatologie "+pfr(ln.rmse[2],0)+" · "+g(ln.rmse[0],ln.rmse[1])+" % d'erreur en moins · biais "+pfr(ln.biais,0) : "", ""],
    ["Indice du jour complété, 8 h", ij[0] ? pc(ij[2],ij[0])+" %" : "—", ij[0] ? "bonne classe ; mesures seules : "+pc(ij[1],ij[0])+" % · "+ij[0]+" jours-stations" : "", ""],
    ["Indice du lendemain", pv[0] ? pc(pv[5],pv[0])+" %" : "—", pv[0] ? "bonne classe ; Prev'air J+1 : "+pc(pv[6],pv[0])+" % · persistance : "+pc(pv[8],pv[0])+" % · "+pv[0]+" jours-stations" : "", pv[0] ? (pv[5]>=pv[6] ? "bon" : "") : ""]];
  // Après-demain (depuis le 08/12/2026) : indice journalier émis l'avant-veille à 12 h, face à la climatologie et, quand il est archivé, à Prev'air J+2
  var a2 = prevSomme(J,function(d){ var v = d.a2 && d.a2[K]; return v ? [v[0], v[0]*v[1], v[0]*v[2], v[3], v[4], v[0]*v[5]] : null; },6);
  var p2 = prevSomme(J,function(d){ var v = d.p2 && d.p2[K]; return v ? [v[0], v[0]*v[1], v[0]*v[2], v[3], v[4]] : null; },5);
  if(a2[0]){ var ea = Math.sqrt(a2[1]/a2[0]), ec = Math.sqrt(a2[2]/a2[0]);
    tuiles.push(["Indice d'après-demain (expérimental)", pc(a2[3],a2[0])+" %", "bonne classe ; climatologie : "+pc(a2[4],a2[0])+" % · erreur "+pfr(ea,0)+" µg/m³, "+g(ea,ec)+" % de moins que la climatologie · biais "+pfr(a2[5]/a2[0],0)+
      (p2[0] ? " · Prev'air J+2 : "+pc(p2[4],p2[0])+" % (Quel Air "+pc(p2[3],p2[0])+" % sur le même échantillon)" : "")+" · "+a2[0]+" jours-stations", a2[3]>=a2[4] ? "bon" : ""]); }
  if(K==="O3"){ var o = prevSomme(J,function(d){ return d.o3 && d.o3["12"]; },3);
    tuiles.push(["Alerte ozone > 130 µg/m³, 12 h", o.nj ? String(o[0]) : "—", o.nj ? (o[0] ? o[1]+" justes" : "aucune alerte")+" · "+o[2]+" dépassement"+(o[2]>1?"s":"")+" observé"+(o[2]>1?"s":"")+(o[2] ? ", "+o[1]+" annoncé"+(o[1]>1?"s":"") : "") : "", ""]); }
  var h = '<div class="kpis">'+tuiles.map(function(t){ return '<div class="kpi"><div class="kl">'+t[0]+'</div><div class="kv '+t[3]+'">'+t[1]+'</div><div class="ks">'+t[2]+'</div></div>'; }).join("")+'</div>';
  // Courbes jour par jour : erreur horaire au jour même (8 h) et au lendemain, contre la référence
  var n = J.length, W = 664, Ht = 210, x0 = 46, y0 = 172, xR = W-20, X = function(i){ return x0+14+(xR-x0-14)*(n>1 ? i/(n-1) : 0.5); }, mx = 0;
  var S = [["jm",0,COUL_POL[PERF.pol],"",2.4],["jm",1,"rgba(255,255,255,.55)","5 4",1.6],["ln",0,"#ffb469","",1.8]];
  var val = function(d,k,i){ var v = k==="jm" ? (d.jm && d.jm["8"] && d.jm["8"][K]) : (d.ln && d.ln[K]); return v ? Math.sqrt(v[1+i]) : null; };
  J.forEach(function(d){ S.forEach(function(sr){ var v = val(d,sr[0],sr[1]); if(v!=null) mx = Math.max(mx,v); }); }); mx = Math.ceil(mx/4)*4 || 4;
  var Y = function(v){ return y0-(y0-14)*v/mx; };
  var sv = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Erreur des prévisions émises, jour par jour">';
  for(var q=0;q<=4;q++) sv += '<line x1="'+x0+'" x2="'+xR+'" y1="'+Y(mx*q/4)+'" y2="'+Y(mx*q/4)+'" stroke="rgba(255,255,255,'+(q?0.08:0.3)+')"/><text x="'+(x0-6)+'" y="'+(Y(mx*q/4)+4)+'" class="ax" text-anchor="end">'+pfr(mx*q/4,0)+'</text>';
  S.forEach(function(sr){ var pts = [];
    J.forEach(function(d,i){ var v = val(d,sr[0],sr[1]); if(v==null) return; pts.push(X(i).toFixed(1)+","+Y(v).toFixed(1));
      if(sr[1]===0) sv += '<circle class="pt" cx="'+X(i).toFixed(1)+'" cy="'+Y(v).toFixed(1)+'" r="3.5" fill="'+sr[2]+'"'+tipAttr(dfr(d.jour)+" · "+nomK+(sr[0]==="jm" ? ", jour même (émise à 8 h)" : ", lendemain (émise la veille à 12 h)")+" : erreur "+pfr(v,0)+" µg/m³, référence "+pfr(val(d,sr[0],1),0))+'/>'; });
    if(pts.length>1) sv += '<polyline fill="none" stroke="'+sr[2]+'" stroke-width="'+sr[4]+'"'+(sr[3] ? ' stroke-dasharray="'+sr[3]+'"' : '')+' points="'+pts.join(" ")+'"/>'; });
  J.forEach(function(d,i){ if(n<=10 || (i%Math.ceil(n/8)===0 && n-1-i>=Math.ceil(n/8)/2) || i===n-1) sv += '<text x="'+X(i)+'" y="'+(y0+18)+'" class="ax" text-anchor="middle">'+dfr(d.jour)+'</text>'; });
  sv += '<text transform="translate(14,'+((y0+14)/2)+') rotate(-90)" class="ax" text-anchor="middle">Erreur (µg/m³)</text></svg>';
  h += '<div class="leg"><span><i style="background:'+COUL_POL[PERF.pol]+'"></i>jour même, émise à 8 h</span><span><i class="tir"></i>référence (climatologie + persistance de l\'écart)</span><span><i style="background:#ffb469"></i>lendemain, émise la veille à 12 h</span></div>'+sv;
  h += '<p class="muted">Prévisions telles qu\'émises par la tâche GitHub (météo AROME réellement prévue), comparées le lendemain matin aux mesures du LCSQA (non validées ; valeurs atypiques au test des voisins retirées, journée écartée si une valeur dépasse 1 000 µg/m³). Les particules prévues sont corrigées de leur biais des 7 derniers jours (en entier pour les PM₂,₅, à moitié pour les PM₁₀). '+
    'Jour même à 12 h : '+(jm12 ? pfr(jm12.rmse[0],0)+" µg/m³ (référence "+pfr(jm12.rmse[1],0)+")" : "—")+' ; à 16 h : '+(jm16 ? pfr(jm16.rmse[0],0)+" µg/m³ (référence "+pfr(jm16.rmse[1],0)+")" : "—")+'. '+
    'Indice du lendemain (maximum horaire pour le NO₂ et l\'ozone, moyenne pour les particules, grille 2020), même échantillon pour Quel Air, Prev\'air J+1 et la persistance : erreur '+(pv[0] ? pfr(e(pv[1]),0)+", "+pfr(e(pv[2]),0)+" et "+pfr(e(pv[4]),0)+" µg/m³" : "—")+
    (il[0] ? " ; climatologie seule : "+pc(il[1],il[0])+" % de bonne classe" : "")+'.</p>';
  el.innerHTML = h;
}
// ---------- Délai de publication par AASQA (suivi/lcsqa_arrivees.json) ----------
function retardsCalc(){
  var A = PERF.arrivees; if(!A) return null;
  var jours = Object.keys(A).sort(), per = PERF.per||0; jours = per ? jours.slice(-per) : jours.filter(function(j){ return j===parisDate(0); });
  var R = {}, ecart = 0;
  jours.forEach(function(j){
    var hs = Object.keys(A[j]).sort(), tmin = Infinity;
    hs.forEach(function(k){ var t = Date.parse(A[j][k].t); if(t<tmin) tmin = t; });
    var lot = hs.filter(function(k){ return Date.parse(A[j][k].t)===tmin; });              // heures déjà publiées au premier passage observé : retard inconnu
    hs.forEach(function(k){
      if(lot.length>1 && lot.indexOf(k)>=0){ ecart++; return; }
      Object.keys(A[j][k].org||{}).forEach(function(o){
        var fin = Date.UTC(+j.slice(0,4),+j.slice(5,7)-1,+j.slice(8,10),+k+1)-decalageOrg(o)*36e5, d = (Date.parse(A[j][k].org[o])-fin)/36e5;
        if(d>=0 && d<=24) (R[o] || (R[o] = [])).push(d);
      });
    });
  });
  var orgs = Object.keys(R).filter(function(o){ return R[o].length>=2; }).map(function(o){ return {o:o,med:centile(R[o],0.5),p90:centile(R[o],0.9),n:R[o].length}; }).sort(function(a,b){ return a.med-b.med; });
  return {orgs:orgs, jours:jours, ecart:ecart};
}
function perfRetards(){
  var el = document.getElementById("perfRetards"); if(!el) return;
  var D = retardsCalc(); if(!D){ el.innerHTML = '<p class="muted">Suivi des arrivées non lu.</p>'; return; }
  var orgs = D.orgs, jours = D.jours, ecart = D.ecart, per = PERF.per||0;
  if(!orgs.length){ el.innerHTML = '<p class="muted">Pas encore assez d\'heures suivies sur la période (le suivi a commencé le 18 novembre après-midi).</p>'; return; }
  var W = 640, lh = 22, x0 = 230, Ht = orgs.length*lh+30, mx = Math.max(4,Math.ceil(Math.max.apply(null,orgs.map(function(a){ return a.p90; }))));
  var X = function(v){ return x0+(W-x0-16)*v/mx; }, h = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Délai de publication par AASQA">';
  for(var g=0;g<=mx;g+=Math.max(1,Math.round(mx/6))) h += '<line x1="'+X(g)+'" x2="'+X(g)+'" y1="4" y2="'+(Ht-22)+'" stroke="rgba(255,255,255,.08)"/><text x="'+X(g)+'" y="'+(Ht-8)+'" class="ax" text-anchor="middle">'+g+' h</text>';
  orgs.forEach(function(a,i){ var y = 6+i*lh;
    h += '<text x="'+(x0-8)+'" y="'+(y+13)+'" class="ax" text-anchor="end">'+a.o+'</text><rect x="'+x0+'" y="'+(y+3)+'" width="'+Math.max(2,X(a.med)-x0)+'" height="13" rx="2" fill="#72acdb"'+tipAttr(a.o+" : délai médian "+pfr(a.med)+" h, 90e centile "+pfr(a.p90)+" h, sur "+a.n+" heures")+'/>'+
      '<line x1="'+X(a.p90)+'" x2="'+X(a.p90)+'" y1="'+(y+2)+'" y2="'+(y+18)+'" stroke="#F0E641" stroke-width="2"/>'; });
  h += '</svg>';
  el.innerHTML = '<div class="leg"><span><i style="background:#72acdb"></i>délai médian</span><span><i style="background:#F0E641"></i>90e centile</span></div>'+h+
    '<p class="muted">Délai entre la fin de l\'heure mesurée et sa première apparition dans le fichier du LCSQA, vue par la copie toutes les 10 minutes (précision de 10 minutes), '+(per ? "sur les "+jours.length+" derniers jours suivis" : "aujourd'hui")+'. Heures du fichier en temps universel pour la métropole, en heure locale pour les DROM.'+(ecart ? " "+ecart+" heures déjà publiées au premier passage suivi d'une journée sont écartées." : "")+'</p>';
}
// ---------- Valeurs atypiques écartées aujourd'hui (test des voisins, tous polluants et territoires) ----------
function perfAtyp(){
  var el = document.getElementById("perfAtyp"); if(!el) return;
  if(GEO.sim || !GEO.stations){ el.innerHTML = '<p class="muted">Mesures du jour non lues.</p>'; return; }
  var L = atypListe(null), corps = L.map(function(x){ var a = x.a;
    return '<tr><td>'+(+x.hk.slice(11,13))+' h</td><td>'+esc(x.s.nom)+'</td><td>'+esc(x.s.org||"—")+'</td><td>'+POL[x.p][1]+'</td><td>'+fr0(a.v)+(a.pic!=null ? ' (pic d\'une heure ; '+fr0(a.pic)+' au plus avant et après)' : '')+'</td><td>'+(a.med!=null ? fr0(a.med)+' ('+a.n+' stations)' : 'plafond de '+fr0(ATYP.PLAF[x.p])+', '+a.n+' voisine'+(a.n>1 ? 's' : ''))+'</td></tr>'; }).join("");
  el.innerHTML = (L.length ? '<table><thead><tr><th>Heure (Paris)</th><th>Station</th><th>AASQA</th><th>Polluant</th><th>Mesure (µg/m³)</th><th>Médiane des voisines (µg/m³)</th></tr></thead><tbody>'+corps+'</tbody></table>'
      : '<p>Aucune valeur écartée aujourd\'hui.</p>')+
    '<p class="muted">Test des voisins (méthodologie, § 5.1) : une mesure de fond nettement au-dessus des stations de fond voisines du même polluant est écartée de la carte, de même qu\'un pic d\'une heure que les voisines ne voient pas ; elle n\'est pas jugée fausse, seulement non représentative du fond. Aujourd\'hui, tous polluants et territoires, quel que soit le choix en haut de l\'onglet.</p>';
}
// ---------- Bâti livré par le Plan IGN selon le zoom : mesure au centre de la carte, pour vérifier le seuil de densité ----------
var BATIZ = {busy:false, res:null};
function batiMesurer(){
  if(BATIZ.busy) return; BATIZ.busy = true; BATIZ.res = null;
  var c0 = map.getCenter(), z0 = map.getZoom(), zs = [16,15,14,13,12], res = [], i = 0, el = document.getElementById("perfBati"), dx = null, dy = null;
  function attendre(cb){ var fini = false, t = setTimeout(function(){ if(!fini){ fini = true; cb(); } },15000);
    map.once("idle",function(){ if(!fini){ fini = true; clearTimeout(t); setTimeout(cb,300); } }); }
  function suivant(){
    if(i>=zs.length){ map.jumpTo({center:c0,zoom:z0}); BATIZ.busy = false; res.sort(function(a,b){ return a.z-b.z; }); BATIZ.res = {lieu:[c0.lng,c0.lat],z:res,cote:2*dy*110.57}; perfBatiG(); return; }
    var z = zs[i++]; el.innerHTML = '<p class="muted">Mesure au zoom '+z+'… (la carte se déplace en arrière-plan, puis revient)</p>';
    map.jumpTo({center:c0,zoom:z});
    attendre(function(){
      var b = map.getBounds(), kc = Math.cos(c0.lat*Math.PI/180), km2 = (b.getEast()-b.getWest())*111.32*kc*(b.getNorth()-b.getSouth())*110.57, vus = {}, n = 0, nc = 0;
      if(dx==null){ var h = 0.45*Math.min((b.getEast()-b.getWest())*111.32*kc,(b.getNorth()-b.getSouth())*110.57); h = Math.min(0.6,h); dx = h/(111.32*kc); dy = h/110.57; }   // carré central tenant dans la vue du zoom 16, le même à tous les zooms
      var fs = []; try{ fs = map.querySourceFeatures("plan",{sourceLayer:"bati_surf"}); }catch(e){}
      fs.forEach(function(f){ var g = f.geometry, p = g && (g.type==="Polygon" ? g.coordinates[0][0] : g.type==="MultiPolygon" ? g.coordinates[0][0][0] : null); if(!p) return;
        if(p[0]<b.getWest() || p[0]>b.getEast() || p[1]<b.getSouth() || p[1]>b.getNorth()) return;
        var k = f.id!=null ? "i"+f.id : p[0].toFixed(6)+","+p[1].toFixed(6); if(vus[k]) return; vus[k] = 1; n++;
        if(Math.abs(p[0]-c0.lng)<=dx && Math.abs(p[1]-c0.lat)<=dy) nc++; });
      res.push({z:z,n:n,km2:km2,dens:n/km2,nc:nc});
      suivant();
    });
  }
  suivant();
}
function perfBatiG(){
  var el = document.getElementById("perfBati"); if(!el || BATIZ.busy) return;
  var bouton = '<p><button type="button" id="batiMesure">Mesurer ici, au centre de la carte</button></p>';
  if(!BATIZ.res){ el.innerHTML = bouton+'<p class="muted">Parcourt les zooms 12 à 16 au centre de la carte et compte les bâtiments que le Plan IGN livre dans la vue. Aux petites échelles, les tuiles n\'en contiennent qu\'une partie : la carte n\'utilise le bâti qu\'à partir du zoom 15, ou plus tôt si la vue en contient au moins 20 par km². À lancer en ville dense (Paris) et en zone rurale pour vérifier ce seuil.</p>'; return; }
  var R = BATIZ.res.z, ref = Math.max.apply(null,R.map(function(r){ return r.nc; })) || 1, prem = null;
  R.forEach(function(r){ r.part = r.nc/ref; r.lu = r.z>=15 || r.dens>=20; if(prem==null && r.part>=0.9) prem = r.z; });
  var lignes = R.map(function(r){ return '<tr><td>'+r.z+'</td><td>'+r.nc.toLocaleString("fr-FR")+'</td><td>'+Math.round(100*r.part)+' %</td><td>'+r.n.toLocaleString("fr-FR")+' sur '+pfr(r.km2,1)+' km²</td><td>'+pfr(r.dens,1)+'</td><td>'+(r.lu ? "utilisé" : "neutre")+'</td></tr>'; }).join("");
  var mal = R.filter(function(r){ return (r.lu && r.part<0.9) || (!r.lu && r.part>=0.9); });
  el.innerHTML = bouton+'<p class="muted">Lieu : '+BATIZ.res.lieu[1].toFixed(4).replace(".",",")+' N, '+BATIZ.res.lieu[0].toFixed(4).replace(".",",")+' E.</p><table><thead><tr><th>Zoom</th><th>Bâtiments, carré central de '+pfr(BATIZ.res.cote,1)+' km</th><th>Part du maximum</th><th>Bâtiments dans la vue</th><th>Densité de la vue (par km²)</th><th>Bâti dans le calcul</th></tr></thead><tbody>'+lignes+'</tbody></table>'+
    '<p class="muted">'+(prem!=null ? "Dans le carré central, le Plan IGN livre au moins 90 % des bâtiments à partir du zoom "+prem+". " : "")+(mal.length ? "Le seuil actuel est mis en défaut au(x) zoom(s) "+mal.map(function(r){ return r.z; }).join(", ")+" : bâti utilisé alors que la livraison est incomplète, ou l'inverse." : "Le seuil actuel (zoom 15, ou 20 bâtiments par km²) est cohérent ici.")+'</p>';
}
// ---------- Chargement et calcul de la page ----------
function perfTemps(){
  var el = document.getElementById("perfTemps"); if(!el) return;
  var nav = null; try{ nav = performance.getEntriesByType("navigation")[0]; }catch(e){}
  var ev = PERFT.evts.slice(); if(nav) ev.unshift({nom:"Page (téléchargement et lecture)",t0:0,t1:nav.domContentLoadedEventEnd||nav.responseEnd,ok:true});
  var parNom = {}; ev.forEach(function(e){ if(!parNom[e.nom] || e.t0<parNom[e.nom].t0) parNom[e.nom] = e; });  // premier chargement de chaque source
  ev = Object.keys(parNom).map(function(k){ return parNom[k]; }).sort(function(a,b){ return a.t0-b.t0; });
  var W = 640, lh = 22, x0 = 250, Ht = ev.length*lh+30, mx = Math.max(2,Math.ceil(Math.max.apply(null,ev.map(function(e){ return e.t1; }).concat([1000]))/1000));
  var X = function(ms){ return x0+(W-x0-16)*ms/1000/mx; }, h = '<svg viewBox="0 0 '+W+' '+Ht+'" width="100%" role="img" aria-label="Chronologie du chargement">';
  for(var g=0;g<=mx;g+=Math.max(1,Math.round(mx/6))) h += '<line x1="'+X(g*1000)+'" x2="'+X(g*1000)+'" y1="4" y2="'+(Ht-22)+'" stroke="rgba(255,255,255,.08)"/><text x="'+X(g*1000)+'" y="'+(Ht-8)+'" class="ax" text-anchor="middle">'+g+' s</text>';
  ev.forEach(function(e,i){ var y = 6+i*lh;
    h += '<text x="'+(x0-8)+'" y="'+(y+13)+'" class="ax" text-anchor="end">'+e.nom+'</text><rect x="'+X(e.t0)+'" y="'+(y+3)+'" width="'+Math.max(2,X(e.t1)-X(e.t0))+'" height="13" rx="2" fill="'+(e.ok ? "#72acdb" : "#FF5050")+'"'+tipAttr(e.nom+" : de "+pfr(e.t0/1000)+" s à "+pfr(e.t1/1000)+" s après l'ouverture ("+pfr((e.t1-e.t0)/1000)+" s)"+(e.ok ? "" : " — échec ou données absentes"))+'/>'; });
  h += '</svg>';
  var calc = Object.keys(PERFT.calc).map(function(k){ var c = PERFT.calc[k]; return '<tr><td>'+k+'</td><td>'+c.n+'</td><td>'+pfr(c.tot/c.n,0)+' ms</td><td>'+pfr(c.max,0)+' ms</td><td>'+pfr(c.tot/1000)+' s</td></tr>'; }).join("");
  el.innerHTML = h+'<p class="muted">Chaque barre : lecture d\'une source, depuis l\'ouverture de la page sur ce poste (premier chargement seulement ; en rouge, échec ou données absentes).</p>'+
    (calc ? '<table><thead><tr><th>Calcul</th><th>Nombre</th><th>Moyenne</th><th>Maximum</th><th>Total</th></tr></thead><tbody>'+calc+'</tbody></table>' : "");
}
// Interactions : choix du polluant, infobulles, clic vers la carte
(function(){
  var box = document.getElementById("perf"); if(!box) return;
  document.getElementById("perfPol").addEventListener("click",function(e){ var b = e.target.closest("button"); if(!b) return; PERF.pol = +b.getAttribute("data-p"); perfAfficher(); });
  box.addEventListener("click",function(e){ if(e.target && e.target.id==="batiMesure") batiMesurer(); });
  document.getElementById("perfPdf").addEventListener("click",function(){                 // export : impression de l'onglet seul, « Enregistrer au format PDF »
    var pols = ["NO2","O3","PM10","PM2.5"], polsT = ["NO₂","O₃","PM₁₀","PM₂,₅"], per = +PERF.per||0, t = document.title, fait = false;
    document.getElementById("perfImpr").textContent = "Quel Air – Évaluation · polluant : "+polsT[PERF.pol]+" · période : "+(per ? per+" derniers jours" : perfAuj())+" · édité le "+
      new Date().toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}).replace(" "," à ");
    document.title = "Quel_Air_Evaluation_"+parisDate(0)+"_"+pols[PERF.pol]+(per ? "_"+per+"j" : "");
    var fin = function(){ if(fait) return; fait = true; document.body.classList.remove("impPerf"); document.title = t; window.removeEventListener("afterprint",fin); };
    var bl = [].slice.call(document.querySelectorAll("#perf details")), ouverts = bl.map(function(d){ return d.open; });   // l'export montre tout le détail
    if(PERF.blocsGarde) PERF.blocsGarde(false); bl.forEach(function(d){ d.open = true; });
    var fin0 = fin; fin = function(){ fin0(); bl.forEach(function(d,i){ d.open = ouverts[i]; }); setTimeout(function(){ if(PERF.blocsGarde) PERF.blocsGarde(true); if(PERF.blocsMaj) PERF.blocsMaj(); },0); };
    document.body.classList.add("impPerf"); window.addEventListener("afterprint",fin);
    setTimeout(function(){ window.print(); setTimeout(fin,500); },50);
  });
  document.getElementById("perfPer").addEventListener("click",function(e){ var b = e.target.closest("button"); if(!b) return; PERF.per = +b.getAttribute("data-per"); perfAfficher(); if(PERF.blocsMaj) PERF.blocsMaj(); });
  perfBlocsInit();
  document.getElementById("perfXlsx").addEventListener("click",xlsxTelecharger);
  var tip = document.getElementById("perfTip");
  box.addEventListener("mousemove",function(e){
    var t = e.target.closest && e.target.closest("[data-tip]");
    if(!t){ tip.style.display = "none"; return; }
    tip.textContent = t.getAttribute("data-tip"); tip.style.display = "block";
    var x = e.clientX+14, y = e.clientY+14, w = tip.offsetWidth, hh = tip.offsetHeight;
    if(x+w>innerWidth-8) x = e.clientX-w-14; if(y+hh>innerHeight-8) y = e.clientY-hh-14;
    tip.style.left = x+"px"; tip.style.top = y+"px";
  });
  box.addEventListener("mouseleave",function(){ tip.style.display = "none"; });
  box.addEventListener("click",function(e){
    var a = e.target.closest && e.target.closest("[data-st],[data-hk]"); if(!a) return;
    var code = a.getAttribute("data-st"), hk = a.getAttribute("data-hk");
    box.classList.remove("on"); tip.style.display = "none";
    if(hk){ if(heureDuJour(hk)) selectDay(0); var i = (GEO.hoursUse||[]).indexOf(hk); if(i>=0) state.geoI = i; }
    updateScale(); updateGeo(true); majAdresse();
    var pv = String(PERF.pol); if(state.pol!==pv) document.querySelector("#segPol button[data-v='"+pv+"']").click();
    if(code){ var s = (GEO.stations||[]).filter(function(x){ return x.code===code; })[0] || (GEO.traf && GEO.traf[code]); if(s) map.jumpTo({center:[s.lon,s.lat],zoom:Math.max(map.getZoom(),10.5)}); }
  });
})();
// Enveloppes de chronométrage (fonctions déclarées plus haut ; les appels passent par ces noms)
prevAuto = chronoP("Prévisions Prev'air",prevAuto);
lcsqaLire = chronoP("Mesures du LCSQA (copie GitHub)",lcsqaLire);
trafLire = chronoP("Trafic Bison Futé (copie GitHub)",trafLire);
aromeLire = chronoP("Vent et pluie AROME (copie GitHub)",aromeLire);
calhLire = chronoP("Calage sur l'historique (copie GitHub)",calhLire);
krigeModel = chronoF("Krigeage d'un polluant à une heure",krigeModel);
updateGeo = chronoF("Carte Quel Air (krigeage et peinture)",updateGeo,function(ms){ return ms>2; });
batiUpdate = chronoF("Lecture du bâti (Plan IGN)",batiUpdate,function(ms){ return ms>1; });
refresh = chronoF("Mise à jour de la carte et de la légende",refresh,function(ms){ return ms>5; });

