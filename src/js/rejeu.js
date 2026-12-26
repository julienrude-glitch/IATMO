/* src/js/rejeu.js */
/* ---------- Rejouer une journée passée (depuis le 22 décembre 2026) ----------
   La carte refait une journée de Paris passée à partir de l'archive des mesures du LCSQA (un fichier par jour depuis le 21 octobre 2026,
   lignes invalides écartées) et de la liste des stations de l'archive (implantation, influence, organisme) : les mêmes calculs qu'aujourd'hui
   (valeurs atypiques, krigeage et sa validation croisée, effet routier calé sur les stations trafic du jour, vue journée, animation, fiches,
   population exposée), sans Prev'air (grilles passées non archivées) : la dérive externe se limite à la population et, quand AROME du jour
   est archivé (30 derniers jours), au relief et au vent. Lue en trois fichiers (veille, jour, lendemain : décalage horaire et DROM).
   Les mesures du jour restent en mémoire et reviennent d'un clic, sans nouvelle lecture. */
var REJEU_DEBUT = "2026-10-21", ARCH_STA = null;                 // REJEU : déclaré avec GEO
// Première journée rejouable : début de l'archive (21/10/2026), ou 178 jours en arrière, l'archive du LCSQA ne gardant que 180 jours
// (la veille de la journée doit encore y être, pour 0 h)
function rejeuMin(){ var j = parisDate(-178); return j>REJEU_DEBUT ? j : REJEU_DEBUT; }
function jourLong(j){ return new Date(j+"T12:00:00Z").toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}); }
function archStations(){                                     // promesse : Map code → {nom, org, impl, infl} (archive/lcsqa/stations.csv)
  if(ARCH_STA) return ARCH_STA;
  ARCH_STA = fetch(ARCH_URL+"stations.csv").then(function(r){ if(!r.ok) throw new Error("liste des stations : HTTP "+r.status); return r.text(); }).then(function(t){
    var m = new Map(), L = t.split(/\r?\n/), H = L[0].replace(/^\uFEFF/,"").split(";"), ix = function(n){ return H.indexOf(n); };
    var ic = ix("code"), inom = ix("nom"), iorg = ix("organisme"), iimp = ix("implantation"), iinf = ix("influence");
    if(ic<0 || iimp<0 || iinf<0) throw new Error("liste des stations : format inattendu");
    for(var i=1;i<L.length;i++){ var x = L[i].split(";"); if(!x[ic]) continue; m.set(x[ic],{nom:x[inom]||x[ic], org:iorg>=0 ? x[iorg]||"" : "", impl:x[iimp]||"", infl:x[iinf]||""}); }
    return m;
  }).catch(function(e){ ARCH_STA = null; throw e; });
  return ARCH_STA;
}
// Grilles Prev'air valables le jour rejoué (prevair/grilles/archive/AAAA-MM-JJ.bin.gz, gardées 60 jours par la tâche de copie depuis le
// 22/12/2026 : prévision émise le jour même, à défaut la veille) ; absentes avant : la dérive se passe alors de Prev'air
function rejeuPrevair(j){
  if(typeof DecompressionStream==="undefined") return Promise.resolve(null);
  return fetch(PREV_COPIE+"archive/"+j+".bin.gz").then(function(r){ if(!r.ok) throw r.status; return r.arrayBuffer(); }).then(function(b){
    var u = new Uint8Array(b); if(!(u[0]===0x1f && u[1]===0x8b)) return b;
    return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  }).then(function(ab){ var g = {}, lus = prevDecode(ab,g,{O3:1,NO2:1,PM10:1,PM25:1}); return lus.length ? {jour:j, g:g, lus:lus} : null; })
    .catch(function(){ return null; });
}
// Vent, pluie, température et humidité AROME archivés du jour rejoué (copie GitHub, 30 derniers jours) ; facultatif
function rejeuArome(j){
  var g0 = AROME.g ? Promise.resolve({g:AROME.g, e:AROME.ta ? AROME.ta.e : 0.5})
    : fetch(AROME_URL+"meteo.json",{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.json(); }).then(function(m){ return {g:m.grille, e:m.ta && m.ta.echelle_temperature || 0.5}; });
  return g0.then(function(G){
    var g = G.g, n = g.ni*g.nj, lire = function(f,t){ return fetch(AROME_URL+f).then(function(r){ if(!r.ok) throw r.status; return r.arrayBuffer(); }).then(function(b){ if(b.byteLength!==t) throw "taille inattendue"; return b; }); };
    return Promise.all([lire(j+".bin",24*3*n), lire("ta-"+j+".bin",24*2*n).catch(function(){ return null; })]).then(function(b){
      var hs = []; for(var k=0;k<24;k++) hs.push("archive");
      REJEU.arome = {jour:j, J:{d:new Int8Array(b[0]),u8:new Uint8Array(b[0]),h:hs}, T:b[1] ? {d:new Int8Array(b[1]),u8:new Uint8Array(b[1])} : null, g:g, n:n, e:G.e};
      return true;
    });
  }).catch(function(){ REJEU.arome = null; return false; });
}
function rejeuAromeMettre(){                                 // aussi après une relecture d'AROME, qui refait l'objet AROME
  var R = REJEU.arome; if(!R || !GEO.rejeu || R.jour!==GEO.rejeu.jour) return;
  if(!AROME.g){ AROME.g = R.g; AROME.n = R.n; }
  AROME.jours[R.jour] = R.J;
  if(R.T){ if(!AROME.ta) AROME.ta = {e:R.e, dec:{}, j:{}, om:{}}; AROME.ta.j[R.jour] = R.T; }
  AROME.version++;
}
function rejeuAromeOter(){
  var R = REJEU.arome; REJEU.arome = null; if(!R) return;
  if(R.jour!==parisDate(0) && R.jour!==parisDate(1)){ if(AROME.jours[R.jour]===R.J) delete AROME.jours[R.jour]; if(AROME.ta && AROME.ta.j[R.jour]===R.T) delete AROME.ta.j[R.jour]; }
  AROME.version++;
}
function rejeuLire(jour){
  if(!REJEU_ON) return Promise.resolve(false);
  var dI = document.getElementById("rejeuDate");
  if(REJEU.busy) return Promise.resolve(false);
  if(GEO.busy){ rejeuInfo("Lecture des mesures en cours : réessayez dans un instant."); return Promise.resolve(false); }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(jour||"") || jour<rejeuMin() || jour>=parisDate(0)){ rejeuInfo("Choisissez une journée entre le "+frDate(rejeuMin())+" et hier."); return Promise.resolve(false); }
  REJEU.busy = true; GEO.busy = true; if(dI) dI.value = jour;
  if(typeof animActif==="function" && animActif()) animStop(false);
  rejeuInfo("Lecture de l'archive du "+frDate(jour)+"…");
  var cle = jour.replace(/-/g,"/"), fichiers = [jourDecale(jour,-1),jour,jourDecale(jour,1)].filter(function(f){ return f<=parisDate(0); });
  return Promise.all([archStations()].concat(fichiers.map(function(f){ return archJour(f).catch(function(e){ return {err:e}; }); }))).then(function(r){
    var meta = r[0], ms = r.slice(1);
    if(!ms[1] || ms[1].err) throw new Error("archive du "+frDate(jour)+" introuvable");
    var meas = {}, counts = {}, exclus = {}, traf = {}, n = 0;
    ms.forEach(function(m){ if(!m || m.err) return;
      m.forEach(function(rows,code){
        var st = meta.get(code); if(!st) return;
        var fond = estFond(st.impl,st.infl), dec = decalageOrg(st.org), cr = null;
        if(!fond){ exclus[code] = 1; if(!(norm(st.infl).indexOf("trafic")>=0 && norm(st.impl).indexOf("urbain")>=0) || !(cr = coordDe(code))) return; }   // stations trafic urbaines : calage de l'effet routier
        rows.forEach(function(rw){
          var hk = cleParis(rw[0],dec); if(hk.slice(0,10)!==cle) return;
          if(fond){
            var s = meas[code] || (meas[code] = {nom:st.nom,org:st.org,impl:st.impl,infl:st.infl,h:{}}), o = s.h[hk] || (s.h[hk] = [null,null,null,null,null]);
            ARCH_POL.forEach(function(c,p){ var x = rw[1][c]; if(x!=null && o[p]==null){ o[p] = x; counts[hk] = (counts[hk]||0)+1; n++; } });
          }else{
            var t = traf[code] || (traf[code] = {nom:st.nom,lon:cr[0],lat:cr[1],h:{}}), q = t.h[hk] || (t.h[hk] = [null,null,null,null,null]);
            ARCH_POL.forEach(function(c,p){ var x = rw[1][c]; if(x!=null) q[p] = x; });
          }
        });
      });
    });
    if(!n) throw new Error("aucune mesure de fond le "+frDate(jour));
    if(!GEO.rejeu) REJEU.sauve = {meas:GEO.meas, hours:GEO.hours, counts:GEO.counts, exclus:GEO.exclus, traf:GEO.traf, origine:GEO.origine, copieMaj:GEO.copieMaj, sim:GEO.sim, prevh:PREVH};
    rejeuAromeOter();
    return Promise.all([rejeuArome(jour), rejeuPrevair(jour)]).then(function(r2){ var vent = r2[0]; REJEU.prev = r2[1];
      if(popup){ popup.remove(); popup = null; }
      GEO.meas = meas; GEO.hours = Object.keys(counts).sort(); GEO.counts = counts; GEO.exclus = exclus; GEO.traf = traf; GEO.sim = false;
      GEO.copieMaj = null; GEO.relecture = null; GEO.msg = ""; GEO.msgDetail = null;
      GEO.origine = "archive des mesures du LCSQA (copie GitHub), journée du "+frDate(jour)+" rejouée";
      PREVH = null; GEO.rejeu = {jour:jour, nst:Object.keys(meas).length, n:n, vent:!!vent, prev:!!REJEU.prev};
      rejeuAromeMettre();
      if(state.day){ state.day = 0; press("segDay","0"); }
      var aH = ADR_REJEU===jour ? ADR_GEOH : null; ADR_REJEU = null; ADR_GEOH = null;     // heure d'un lien partagé (j=, h=)
      state.geoI = null; geoReset(); geoPrepare();
      var qk = aH && aH.j===cle ? GEO.hoursUse.indexOf(cle+" "+(aH.h<10?"0":"")+aH.h) : -1;
      state.geoI = qk>=0 ? qk : 0;                                                // sinon : 0 h (première heure de la journée)
      REJEU.busy = false; GEO.busy = false;
      rejeuInfo(); refresh(); METEO.key = ""; meteoUpdate(); CAL.key = ""; if(typeof calageVent==="function") calageVent(); ventMaj();
      annoncer("Journée du "+jourLong(jour)+" rejouée à partir des mesures archivées.",true);
      return true;
    });
  }).catch(function(e){
    REJEU.busy = false; GEO.busy = false; ADR_REJEU = null;
    rejeuInfo("Rejeu impossible : "+(e && e.message ? e.message : "archive illisible")+".");
    return false;
  });
}
function rejeuQuitter(){
  if(!GEO.rejeu || REJEU.busy) return;
  var S = REJEU.sauve; REJEU.sauve = null;
  if(typeof animActif==="function" && animActif()) animStop(false);
  if(popup){ popup.remove(); popup = null; }
  rejeuAromeOter(); REJEU.prev = null; GEO.rejeu = null;
  if(S){ GEO.meas = S.meas; GEO.hours = S.hours; GEO.counts = S.counts; GEO.exclus = S.exclus; GEO.traf = S.traf; GEO.origine = S.origine; GEO.copieMaj = S.copieMaj; GEO.sim = S.sim; PREVH = S.prevh; }
  else{ GEO.meas = null; GEO.sim = true; }
  state.geoI = null; GEO.hoursKey = ""; geoReset(); geoPrepare();
  rejeuInfo(); refresh(); METEO.key = ""; meteoUpdate(); CAL.key = ""; if(typeof calageVent==="function") calageVent(); ventMaj();
  if(!S || !S.meas) lcsqaLire(false);                                            // mesures du jour jamais lues (rejeu ouvert par un lien) : lecture
  else{ GEO_RELU = 0; setTimeout(geoRelire,1500); }                             // copie relue si elle a vieilli pendant le rejeu
  annoncer("Retour aux mesures d'aujourd'hui.",true);
}
// Lien avec r= : rejeu lancé dès que la première lecture des mesures du jour est finie (réussie ou non)
function rejeuAttendre(){
  var t0 = Date.now(), iv = setInterval(function(){
    if(!ADR_REJEU || Date.now()-t0>60000){ clearInterval(iv); ADR_REJEU = null; return; }
    if(!GEO.lu1 || !GEO.stations || GEO.busy) return;
    clearInterval(iv); rejeuLire(ADR_REJEU);
  },500);
}
function rejeuInfo(msg){
  var el = document.getElementById("rejeuInfo"), dI = document.getElementById("rejeuDate"); if(!el) return;
  if(dI){ dI.min = rejeuMin(); dI.max = parisDate(-1); if(GEO.rejeu) dI.value = GEO.rejeu.jour; else if(!dI.value) dI.value = parisDate(-1); }
  if(msg){ el.textContent = msg; return; }
  if(GEO.rejeu){
    var R = GEO.rejeu;
    el.innerHTML = "<b>Journée du "+esc(jourLong(R.jour))+" rejouée</b> : mesures archivées de "+R.nst+" stations de fond, "+(R.prev ? "Prev'air du jour" : "sans Prev'air (non archivé ce jour-là)")+", "+(R.vent ? "relief et vent AROME" : "sans vent AROME (non archivé)")+". La carte s'ouvre à 0 h ; ▶ anime la journée.<br><button type='button' class='mini' id='rejeuFin'>Revenir à aujourd'hui</button>";
    document.getElementById("rejeuFin").addEventListener("click",rejeuQuitter);
  }else{
    el.innerHTML = "Journées rejouables à partir du "+(rejeuMin()===REJEU_DEBUT ? "21 octobre 2026" : jourLong(rejeuMin()).replace(/^\S+ /,""))+" (l'archive garde 180 jours). Exemple : <a href='#' id='rejeuEx'>épisode de particules fines du 4 décembre 2026</a>.";
    document.getElementById("rejeuEx").addEventListener("click",function(e){ e.preventDefault(); rejeuLire("2026-12-04"); });
  }
}
(function(){
  var row = document.getElementById("rejeuRow"), info = document.getElementById("rejeuInfo"), b = document.getElementById("rejeuGo"), dI = document.getElementById("rejeuDate");
  if(INTEGRE || !REJEU_ON){ var bx = document.getElementById("rejeuBox"); if(bx) bx.hidden = true; return; }
  if(b) b.addEventListener("click",function(){ rejeuLire(dI.value); });
  if(dI) dI.addEventListener("keydown",function(e){ if(e.key==="Enter"){ e.preventDefault(); rejeuLire(dI.value); } });
  rejeuInfo();
})();
function staArchive(s,jours){                               // promesse : Map clé de Paris « AAAA/MM/JJ HH » → mesures des jours de Paris demandés
  var fs = {}, garde = {}, dec = decalageOrg(s.org);
  jours.forEach(function(j){ garde[j.replace(/-/g,"/")] = 1; [-1,0,1].forEach(function(k){ fs[jourDecale(j,k)] = 1; }); });
  var noms = Object.keys(fs).filter(function(f){ return f<=parisDate(0); });
  return Promise.all(noms.map(function(f){ return archJour(f).then(function(m){ return m; },function(e){ return {err:e}; }); })).then(function(ms){
    var out = new Map(), lus = 0, err = null;
    ms.forEach(function(m){ if(!m || m.err){ err = m && m.err; return; } lus++;
      (m.get(s.code)||[]).forEach(function(r){ var hk = cleParis(r[0],dec); if(garde[hk.slice(0,10)]) out.set(hk,r[1].slice()); }); });   // copie : l'archive lue reste intacte
    atypArchive(s,out,ms,garde);                                                   // valeurs atypiques des jours archivés, même test qu'aujourd'hui
    out.lus = lus; out.err = lus ? null : err; return out;
  });
}
function staFicheOutils(id,s,p){
  var el = document.getElementById(id); if(!el) return;
  el.querySelectorAll(".c24j button").forEach(function(b){ b.addEventListener("click",function(){
    STA.nj = +b.dataset.j;
    el.querySelectorAll(".c24j button").forEach(function(x){ var on = x===b; x.classList.toggle("on",on); x.setAttribute("aria-pressed",on ? "true" : "false"); });
    el.querySelector(".lbl").textContent = staTitreCourbe(p);
    staDessiner(el);
  }); });
  el.querySelector(".c24x").addEventListener("click",function(){ staExporter(el,s,p,this); });
  var g = el.querySelector(".c24g"); if(g) g.addEventListener("click",function(){ ficheAgrandir(this); });
}
// La journée en ce point de mesure : mesure Geod'air et valeur krigée au même point, heure par heure (calcul par tranches de 12 ms)
function staCourbeLancer(id,s,p){
  var tok = ++C24.tok, hs = GEO.hoursUse || [], res = [], i = 0, ver = GEO.version, g25 = state.g25, l = [];
  hs.forEach(function(hk){ if(estPrevD(s.dom,hk) && domHour(s.dom,hk)===hk) l.push([p,hk,s.dom]); });
  kwAvant(l,1,"c24",function pas(){
    var el = document.getElementById(id);
    if(!el || tok!==C24.tok || GEO.version!==ver || state.g25!==g25) return;
    var t0 = performance.now();
    while(i<hs.length && performance.now()-t0<12){
      var hk = hs[i], prv = estPrevD(s.dom,hk), m = prv ? null : staMesure(s,hk,p), k = null;
      if(prv && domHour(s.dom,hk)===hk){ var gm = geoModel(p,hk,s.dom); if(gm) k = geoVal(gm,p,s.x,s.y,s.lon,s.lat); }      // prévision seulement
      res.push({hk:hk, h:+hk.slice(11,13), prev:prv, m:m, k:k, i:i});
      i++;
    }
    if(i<hs.length){ el.querySelector(".c24c").textContent = "Calcul des heures de la journée… "+Math.round(100*i/hs.length)+" %"; setTimeout(pas,0); return; }
    el.__sta = {s:s, p:p, res:res, tok:tok, ver:ver};
    staDessiner(el);
  });
}
function staDessiner(el){                                   // courbe sur 1 à 3 jours, à la largeur de la fiche
  var D = el && el.__sta; if(!D) return;
  var nj = STA.nj||1, jour = staJourAff(), jours = []; for(var k=nj-1;k>=0;k--) jours.push(jourDecale(jour,-k));
  var c = el.querySelector(".c24c"), fin = function(passe){
    if(!el.isConnected || el.__sta!==D) return;
    c.innerHTML = staCourbeSvg(D.res,D.p,D.tok,{jours:jours, passe:passe, W:Math.max(260,Math.round(c.clientWidth||300)), Hc:el.__hc||0});
    var ex = [], ajout = function(at,hk){ if(at && at[hk] && at[hk][D.p]) ex.push(hk); };      // heures de valeur atypique, écartées (trous de la courbe)
    if(D.s.at) Object.keys(D.s.at).forEach(function(hk){ if(GEO.hoursMes && GEO.hoursMes.indexOf(hk)>=0) ajout(D.s.at,hk); });
    if(passe && passe.at) Object.keys(passe.at).forEach(function(hk){ ajout(passe.at,hk); });
    ex.sort();
    var exTxt = ex.length ? "Heure"+(ex.length>1 ? "s" : "")+" de valeur atypique, écartée"+(ex.length>1 ? "s" : "")+" de la carte et de la courbe : "+ex.map(function(hk){
      var a = (D.s.at && D.s.at[hk] && D.s.at[hk][D.p]) || passe.at[hk][D.p]; return (nj>1 ? jourCourt(hk.slice(0,10).replace(/\//g,"-"))+" " : "")+(+hk.slice(11,13))+" h ("+fr0(a.v)+")"; }).join(", ")+"." : "";
    el.querySelector(".c24e").textContent = (passe && passe.err ? "Archive des jours précédents illisible ("+passe.err.message+") : seule la journée en cours est tracée." :
      passe && nj>1 && !passe.size ? "Pas de mesure archivée pour cette station "+(nj===2 ? "la veille." : "la veille ni l'avant-veille.") : "")+(exTxt ? " "+exTxt : "");
    ficheVisible();
  };
  if(nj===1){ fin(null); return; }
  if(!D.passe || D.passeN<nj){ c.innerHTML = '<span class="muted">Lecture de l\'archive des mesures…</span>';
    staArchive(D.s,jours.slice(0,-1)).then(function(m){ D.passe = m; D.passeN = nj; fin(m); },function(e){ fin({err:e,size:0}); }); }
  else fin(D.passe);
}
function staCourbeSvg(res,p,tok,o){
  o = o||{}; var jours = o.jours || [staJourAff()], nj = jours.length, passe = o.passe, W = o.W||300;
  var H = Math.round(Math.max(112,Math.min(440,o.Hc ? o.Hc : W*0.37)))+(nj>1 ? 10 : 0);
  var x0 = 26, x1 = W-4, yS = 2, hS = 11, yT = 20, yB = H-(nj>1 ? 30 : 20), N = 24*nj, cw = (x1-x0)/N, g = grilleIATMO()[p], pts = [];
  jours.forEach(function(j,d){
    if(d===nj-1){ res.forEach(function(r){ pts.push({s:d*24+r.h, h:r.h, m:r.m, k:r.k, prev:r.prev, auj:true, i:r.i}); }); return; }
    var jk = j.replace(/-/g,"/");
    for(var h=0;h<24;h++){ var v = passe && passe.get ? passe.get(jk+" "+(h<10 ? "0" : "")+h) : null, m = v ? v[ARCH_POL[p]] : null; pts.push({s:d*24+h, h:h, m:m, k:null, prev:false}); }
  });
  var vs = []; pts.forEach(function(r){ if(r.m!=null) vs.push(r.m); if(r.k!=null) vs.push(r.k); });
  if(!vs.length) return '<span class="muted">Pas de mesure ni de prévision en ce point.</span>';
  var vmax = Math.max.apply(null,vs), top = Math.max(vmax*1.18,g[0]*1.05), pasY = top>150 ? 50 : top>60 ? 20 : top>25 ? 10 : 5; top = Math.ceil(top/pasY)*pasY;
  var X = function(sl){ return x0+(sl+0.5)*cw; }, Y = function(v){ return yB-Math.min(v,top)/top*(yB-yT); }, out = [];
  out.push('<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" role="img" aria-label="Mesure heure par heure à la station, et prévision'+(function(){ var t = classesTxt(pts.filter(function(r){ return r.auj; }).map(function(r){ var v = r.m!=null ? r.m : r.k; return {h:r.h, q:v!=null ? classeG(p,v) : 0, prev:r.m==null}; })); return t ? ". Classes de la journée : "+t : ""; })()+'"><defs><pattern id="s24h'+tok+'" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="2" height="5" fill="rgba(13,27,36,.55)"/></pattern></defs>');
  for(var c=1;c<=6;c++){
    var lo = c>1 ? g[c-2] : 0, hi = c<6 ? g[c-1] : top; if(lo>=top) break;
    out.push('<rect x="'+x0+'" y="'+Y(Math.min(hi,top)).toFixed(1)+'" width="'+(x1-x0).toFixed(1)+'" height="'+(Y(lo)-Y(Math.min(hi,top))).toFixed(1)+'" fill="'+CLASSES[c].col+'" fill-opacity=".14"/>');
  }
  var gr = [0,top/2,top];                                                         // graduations : multiples du pas quand la courbe est haute
  if(H>200){ var np = Math.round(top/pasY), sk = Math.ceil(np/Math.max(2,Math.floor((yB-yT)/40))); gr = []; for(var t=0;t<=np;t+=sk) gr.push(t*pasY); if(gr[gr.length-1]!==top) gr.push(top); }
  gr.forEach(function(vt){ if(H>200 && vt>0 && vt<top) out.push('<path d="M'+x0+' '+Y(vt).toFixed(1)+'H'+x1.toFixed(1)+'" stroke="rgba(255,255,255,.07)" stroke-width="1"/>');
    out.push('<text x="'+(x0-4)+'" y="'+(Y(vt)+3).toFixed(1)+'" font-size="9" fill="#9db2bc" text-anchor="end">'+fr0(vt)+'</text>'); });
  var lb = Math.max(0.6,Math.min(1,cw-0.6));
  pts.forEach(function(r){                                                        // bandeau : classe mesurée, ou krigée (hachurée) aux heures prévues
    var v = r.m!=null ? r.m : r.k, q = v!=null ? classeG(p,v) : 0, x = x0+r.s*cw+(cw>2.5 ? 0.5 : 0);
    out.push('<rect x="'+x.toFixed(1)+'" y="'+yS+'" width="'+(cw>2.5 ? cw-1 : cw).toFixed(2)+'" height="'+hS+'" rx="'+(cw>4 ? 1.5 : 0)+'" fill="'+(q ? CLASSES[q].col : "rgba(255,255,255,.08)")+'"><title>'+r.h+' h : '+(q ? lib(q)+" ("+fr0(v)+" µg/m³"+(r.m==null ? ", prévision" : "")+")" : "pas de valeur")+'</title></rect>');
    if(r.m==null && q) out.push('<rect x="'+x.toFixed(1)+'" y="'+yS+'" width="'+(cw>2.5 ? cw-1 : cw).toFixed(2)+'" height="'+hS+'" fill="url(#s24h'+tok+')"/>');
  });
  for(var d=1;d<nj;d++) out.push('<path d="M'+(x0+d*24*cw).toFixed(1)+' '+yS+'V'+yB+'" stroke="rgba(255,255,255,.35)" stroke-width="1" stroke-dasharray="3 3"/>');
  var trace = function(cle,filtre){ var dd = "", der = null;
    pts.forEach(function(r){ var v = r[cle]; if(v==null || !filtre(r)){ der = null; return; } dd += (der && r.s===der.s+1 ? "L" : "M")+X(r.s).toFixed(1)+" "+Y(v).toFixed(1); der = r; });
    return dd; };
  var kPrv = "", derK = null;                                                     // prévision, raccordée à la dernière mesure
  pts.forEach(function(r){ var v = r.prev ? r.k : r.m; if(v==null){ derK = null; return; } if(r.prev) kPrv += (derK && r.s===derK.s+1 ? "M"+X(derK.s).toFixed(1)+" "+Y(derK.prev ? derK.k : derK.m).toFixed(1)+"L" : "M")+X(r.s).toFixed(1)+" "+Y(v).toFixed(1); derK = r; });
  var mes = trace("m",function(){ return true; });
  if(kPrv) out.push('<path d="'+kPrv+'" fill="none" stroke="#ffb469" stroke-width="1.6" stroke-dasharray="3 2.5"/>');
  if(mes) out.push('<path d="'+mes+'" fill="none" stroke="#eef4f6" stroke-width="'+(nj>1 && cw<5 ? 1.4 : 1.8)+'" stroke-linejoin="round"/>');
  if(cw>=5) pts.forEach(function(r){ if(r.m!=null) out.push('<circle cx="'+X(r.s).toFixed(1)+'" cy="'+Y(r.m).toFixed(1)+'" r="1.6" fill="#eef4f6"/>'); });
  var cur = null; pts.forEach(function(r){ if(r.auj && r.i===state.geoI) cur = r; });
  var vc = cur ? (cur.m!=null ? cur.m : cur.k) : null;
  if(vc!=null){ out.push('<path d="M'+X(cur.s).toFixed(1)+' '+yT+'V'+yB+'" stroke="#9db2bc" stroke-width="1" stroke-dasharray="2 2"/>');
    out.push('<circle cx="'+X(cur.s).toFixed(1)+'" cy="'+Y(vc).toFixed(1)+'" r="3.2" fill="'+(cur.m!=null ? "#eef4f6" : "#ffb469")+'" stroke="#0d1b24" stroke-width="1"/>'); }
  var yH = H-(nj>1 ? 16 : 6);
  var heures = nj===1 ? [0,6,12,18,23] : 24*cw>=110 ? [0,6,12,18] : 24*cw>=60 ? [0,12] : [];
  jours.forEach(function(j,d){
    heures.forEach(function(h){ out.push('<text x="'+X(d*24+h).toFixed(1)+'" y="'+yH+'" font-size="9" fill="#9db2bc" text-anchor="middle">'+h+' h</text>'); });
    if(nj>1) out.push('<text x="'+(x0+(d*24+12)*cw).toFixed(1)+'" y="'+(H-3)+'" font-size="9.5" fill="#cfdde3" text-anchor="middle">'+(d===nj-1 ? "aujourd'hui" : jourCourt(j))+'</text>');
  });
  out.push('<path d="M'+x0+' '+yB+'H'+x1.toFixed(1)+'" stroke="rgba(255,255,255,.25)" stroke-width="1"/></svg>');
  out.push('<div class="c24l"><span><i style="border-color:#eef4f6"></i>mesure</span>'+(kPrv ? '<span><i style="border-color:#ffb469;border-top-style:dashed"></i>prévision Quel Air</span>' : "")+'</div>');
  return out.join("");
}
// Polluant de la courbe : celui choisi ; en mode Indice, celui de la plus mauvaise classe mesurée à l'heure affichée
// (aux heures prévues : de la plus mauvaise classe krigée parmi les polluants mesurés dans la journée)
function staPolJour(s,hd,prv){
  var pm = staPolsMesures(s);
  if(state.pol!=="idx"){ var P = +state.pol; return pm[P] ? P : -1; }
  var best = -1, bq = -1, br = -1;
  for(var p=0;p<5;p++){
    if(!pm[p]) continue;
    var v = prv ? null : staMesure(s,hd,p);
    if(v==null){ var gm = geoModel(p,geoHour(),s.dom); v = gm ? geoVal(gm,p,s.x,s.y,s.lon,s.lat) : null; }
    if(v==null) continue;
    var q = classeG(p,v), r = v/grilleIATMO()[p][0];
    if(q>bq || (q===bq && r>br)){ best = p; bq = q; br = r; }
  }
  return best;
}
