/* src/js/modeles.js */
/* Modèles d'une liste [p, hk, dom] : tours de collecte, ajustements en parallèle, puis geoModel rejoué (il range les modèles dans
   GEO.models). Rejette KW_ANNULE si les données ont changé entre-temps. */
function kwModeles(l,prio,groupe){
  var ver = GEO.version, garde = [], fini = false;
  function cle(m){ return m[1]+"|"+m[0]+"|"+m[2]; }
  function fin(){ fini = true; garde.forEach(function(c){ var e = KM.cache.get(c); if(e && !--e.ref) KM.cache.delete(c); }); garde = []; }
  function tour(k){
    if(GEO.version!==ver) throw KW_ANNULE;
    var dem = [], vus = {};
    KM.collecte = dem;
    try{ l.forEach(function(m){ if(GEO.models[cle(m)]!==undefined) return; try{ geoModel(m[0],m[1],m[2]); }catch(e){ if(e!==KM_MANQUE) throw e; } }); }
    finally{ KM.collecte = null; }
    dem = dem.filter(function(d){ if(vus[d.cle]) return false; vus[d.cle] = true; return true; });
    if(!dem.length) return true;
    if(k>=5){ l.forEach(function(m){ geoModel(m[0],m[1],m[2]); }); return true; }   // garde-fou : jamais atteint en principe
    return Promise.all(dem.map(function(d){
      return kwTache({type:"km", xs:d.xs, ys:d.ys, zs:d.zs, opt:d.opt},prio,[],groupe).then(function(rep){
        var r = rep.r; if(fini || GEO.version!==ver) return;                       // demande abandonnée entre-temps : rien à garder
        if(r){ r.xs = d.xs; r.ys = d.ys; if(r.simple) r.zs = d.zs; if(d.opt.vg && r.vg) r.vg = d.opt.vg; if(!r.simple && !r.constant) r.zc = d.opt.zc || null; }
        var e = KM.cache.get(d.cle);
        if(e) e.ref++; else KM.cache.set(d.cle,{r:r, xs:d.xs, ys:d.ys, zs:d.zs, ref:1, vus:0});
        garde.push(d.cle);
      });
    })).then(function(){ return tour(k+1); });
  }
  return Promise.resolve().then(function(){ return tour(0); }).then(function(x){ fin(); return x; },function(e){ fin(); throw e; });
}
function kwSlim(m){                                                              // ce qu'il faut d'un modèle pour prédire
  if(!m) return null;
  if(m.constant) return {constant:true, moy:m.moy};
  if(m.simple) return {simple:true, n:m.n, xs:m.xs, ys:m.ys, zs:m.zs};
  return {n:m.n, mu:m.mu, xs:m.xs, ys:m.ys, zc:m.zc||null, w:m.w, vg:{range:m.vg.range, sill:m.vg.sill, nug:m.vg.nug}};
}
function kwSpec(gm){ var d = gm.drift; return {mod:kwSlim(gm.mod), drift:d ? {a:d.a, b:d.b, c:d.c||0, um:d.um, uM:d.uM, mod:kwSlim(d.mod), lam:d.lam||0, rac:d.rac||0, pep:d.rac ? d.pep : null,
  e:d.e||null, V:d.e ? d.V : null, am:d.am, aM:d.aM, rm:d.rm, rM:d.rM, wm:d.wm, wM:d.wM, am0:d.am0, rm0:d.rm0, wm0:d.wm0, xm:d.xm, xM:d.xM, dm:d.dm, dM:d.dM, xb:d.xb, zM:d.zM} : null}; }
function kwCadre(cad){                                                           // nœuds (grille de la vue, mailles de population)
  var r = KW_IDS.get(cad); if(r) return r;
  var N = cad.dom.length, noms = [], ix = {}, dc = new Int8Array(N);
  for(var o=0;o<N;o++){ var d = cad.dom[o]; if(!d){ dc[o] = -1; continue; } if(ix[d]===undefined){ ix[d] = noms.length; noms.push(d); } dc[o] = ix[d]; }
  r = {genre:"cad", id:"c"+(++KW.seq), d:{X:cad.X, Y:cad.Y, LO:cad.LO, LA:cad.LA, dc:dc, noms:noms}, noms:noms}; KW_IDS.set(cad,r); return r;
}
function kwPrev(pl){
  var res = [], ids = {};
  pl.forEach(function(p){ var g = PREV[p]; if(!g) return; var r = KW_IDS.get(g);
    if(!r){ r = {genre:"prev", id:"p"+(++KW.seq), d:{nx:g.nx, ny:g.ny, lon0:g.lon0, dlon:g.dlon, lat0:g.lat0, dlat:g.dlat, data:g.data}}; KW_IDS.set(g,r); }
    res.push(r); ids[p] = r.id; });
  return {res:res, ids:ids};
}
// Valeurs krigées de tous les nœuds d'un cadre, découpés en tranches réparties entre les fils ; f64 : réels doubles et NaN sans valeur
function kwValeurs(cad,sp,pl,f64,prio,groupe){
  var C = kwCadre(cad), N = C.d.dc.length, pv = kwPrev(pl), S = {genre:"spec", id:"s"+(++KW.seq), d:sp}, res = [C,S].concat(pv.res);
  var nb = Math.max(1,Math.min(3*KW.nb,Math.ceil(N/1500))), pas = Math.ceil(N/nb), jobs = [], o0;
  for(o0=0;o0<N;o0+=pas) jobs.push(kwTache({type:"val", cad:C.id, spec:S.id, prev:pv.ids, o0:o0, o1:Math.min(N,o0+pas), pl:pl, f64:f64},prio,res,groupe));
  return Promise.all(jobs).then(function(rs){
    var out = [null,null,null,null,null], has = [false,false,false,false,false];
    rs.forEach(function(r,k){ for(var p=0;p<5;p++){ if(r.has[p]) has[p] = true;
      if(r.out[p]){ if(!out[p]) out[p] = f64 ? new Float64Array(N).fill(NaN) : new Float32Array(N); out[p].set(r.out[p],k*pas); } } });
    return {C:out, has:has};
  });
}
// Grille d'une heure pour un cadre de la carte : mêmes valeurs que grilleTravail + grilleAvance
function kwGrille(cad,hk,prio,groupe){
  var pl = cad.sel>=0 ? [cad.sel] : [0,1,2,3,4], ver = GEO.version, l = [];
  if(!cad.doms){ var u = {}; for(var k=0;k<cad.dom.length;k++) if(cad.dom[k]) u[cad.dom[k]] = 1; cad.doms = Object.keys(u); }
  cad.doms.forEach(function(dm){ pl.forEach(function(p){ l.push([p,hk,dm]); }); });
  return kwModeles(l,prio,groupe).then(function(){
    if(GEO.version!==ver) throw KW_ANNULE;
    var sp = {};
    l.forEach(function(m){ var gm = GEO.models[m[1]+"|"+m[0]+"|"+m[2]]; if(gm) (sp[m[0]] || (sp[m[0]] = {}))[m[2]] = kwSpec(gm); });
    return kwValeurs(cad,sp,pl,false,prio,groupe);
  });
}
// Modèles préparés en arrière-plan avant un calcul fait dans la page (courbes de la journée, onglet Évaluation) ; f appelée dans tous les cas
function kwAvant(l,prio,groupe,f){
  if(!l.length || !kwDispo()){ f(); return; }
  kwModeles(l,prio,groupe).then(function(){ f(); },function(e){ f(); });
}
/* Modèle d'un polluant, d'une heure et d'un domaine. Une station de fond active qui ne mesure pas le polluant reçoit une
   valeur fictive : rapport PM2,5/PM10 médian des autres stations si l'autre fraction est mesurée, sinon krigeage des stations qui mesurent. */
// Heure utilisée pour un territoire : l'heure demandée, sinon la dernière heure antérieure où une station de fond y mesure
// (outre-mer, les mesures arrivent avec plusieurs heures de décalage) ; outre-mer, les heures suivantes sont prévues (geoDomPrev)
function domHour(dom,hk){
  if(!GEO.domH) GEO.domH = {};
  var key = dom+"|"+hk; if(GEO.domH[key]!==undefined) return GEO.domH[key];
  if(dom==="metro" && estPrev(hk)){ GEO.domH[key] = GEO.prevSt.some(function(s){ return s.h[hk]; }) ? hk : null; return GEO.domH[key]; }
  if(dom!=="metro" && prevDom(dom,hk)){ GEO.domH[key] = hk; return hk; }        // outre-mer : heure prévue (geoDomPrev)
  var hs = GEO.hoursUse||[], i = hs.indexOf(hk), st = GEO.stations.filter(function(s){ return s.dom===dom; }), res = null;
  for(var n=0;i>=0 && n<24 && !res;i--,n++){ var h = hs[i]; if(st.some(function(s){ var v = s.h[h]; return v && v.some(function(a){ return a!=null; }); })) res = h; }
  GEO.domH[key] = res; return res;
}
function geoModel(p,hk0,dom){
  var key = hk0+"|"+p+"|"+dom; if(GEO.models[key]!==undefined) return GEO.models[key];
  var hk = domHour(dom,hk0); if(!hk){ GEO.models[key] = null; return null; }
  var LST = dom==="metro" && estPrev(hk) ? GEO.prevSt : dom!=="metro" && prevDom(dom,hk) ? GEO.domPrev[dom].st : GEO.stations;   // heure de prévision : valeurs prévues aux stations (métropole : mesure gardée si déjà arrivée)
  var act = LST.filter(function(s){ var v = s.h[hk]; return s.dom===dom && v && v.some(function(a){ return a!=null; }); });
  var mes = act.filter(function(s){ return s.h[hk][p]!=null && !ecarteKrig(s,p); });   // stations écartées de ce polluant : hors krigeage
  var res = null;
  if(mes.length){
    var m1 = krigeModel(mes.map(function(s){return s.x;}),mes.map(function(s){return s.y;}),mes.map(function(s){return s.h[hk][p];}),{valider:true});
    var ratio = null;
    if(p===2 || p===3){
      var rs = act.filter(function(s){ return s.h[hk][2]>0 && s.h[hk][3]!=null; }).map(function(s){ return s.h[hk][3]/s.h[hk][2]; }).sort(function(a,b){return a-b;});
      if(rs.length>=5) ratio = rs[Math.floor(rs.length/2)];
    }
    var fict = {}, pts = mes.map(function(s){ return {x:s.x,y:s.y,z:s.h[hk][p],lon:s.lon,lat:s.lat,reel:true,code:s.code}; });
    act.forEach(function(s){
      if(s.h[hk][p]!=null || ecarteKrig(s,p)) return;
      var o = s.h[hk], z, how;
      if(ratio!=null && p===3 && o[2]!=null){ z = o[2]*ratio; how = "rapport PM₂,₅/PM₁₀ médian ("+ratio.toFixed(2).replace(".",",")+")"; }
      else if(ratio!=null && p===2 && o[3]!=null){ z = o[3]/ratio; how = "rapport PM₂,₅/PM₁₀ médian ("+ratio.toFixed(2).replace(".",",")+")"; }
      else{ z = krigePredict(m1,s.x,s.y); how = "krigeage des stations qui le mesurent"; }
      fict[s.code] = {z:z,how:how}; pts.push({x:s.x,y:s.y,z:z,lon:s.lon,lat:s.lat,reel:false,code:s.code});
    });
    // Avec stations fictives : même variogramme que les seules stations qui mesurent, score calculé sur celles-ci
    var m2 = Object.keys(fict).length ? krigeModel(pts.map(function(a){return a.x;}),pts.map(function(a){return a.y;}),pts.map(function(a){return a.z;}),
      m1 && m1.vg ? {valider:true,vg:m1.vg,reel:pts.map(function(a){ return a.reel; })} : {}) : m1;
    res = {hk:hk,mod:m2||m1,m1:m1,codes1:mes.map(function(s){ return s.code; }),z1:mes.map(function(s){ return s.h[hk][p]; }),codes2:pts.map(function(a){ return a.code; }),z2:pts.map(function(a){ return a.z; }),nmes:mes.length,nfict:Object.keys(fict).length,fict:fict,act:act,vg:(m2||m1).vg||null,cv:(m2||m1).cv||null};
    // Dérive externe (métropole) : z = a + b · Prev'air (+ c · urbanisation pour l'O₃ et les PM₁₀), ou z = a + c · urbanisation sans Prev'air, puis krigeage ordinaire des résidus
    if(dom==="metro" && (PREV[p] || URB_SEC[p])){
      var rac = !!(KRIG_RAC.on && KRIG_RAC.pol[p]);                                // NO₂, PM₁₀, PM₂,₅ : krigeage sur la racine carrée (valeur d'origine dans z0)
      var dv = deriveAjuster(p,rac ? pts.map(function(a){ return Object.assign({},a,{z:racT(a.z),z0:a.z}); }) : pts,hk,rac);
      if(dv){
        var q = dv.q; dv.um = Infinity; dv.uM = -Infinity; q.forEach(function(a){ if(a.U<dv.um) dv.um = a.U; if(a.U>dv.uM) dv.uM = a.U; });   // pas d'extrapolation au-delà des stations
        var ex = function(a){ return dv.e ? dv.e[0]*a.A+dv.e[1]*a.R+dv.e[2]*a.W : 0; };
        var qx = q.map(function(a){return a.x;}), qy = q.map(function(a){return a.y;}), qr = q.map(function(a){ return a.z-(dv.a+dv.b*a.P+dv.c*a.U+ex(a)); }), qreel = q.map(function(a){ return a.reel; });
        var tr = estPrev(hk) ? [] : traficKrig(p,hk,dv,ex,rac), mr, pepT = null;    // particules : stations trafic corrigées de l'incrément routier (heures mesurées)
        var lam = krigeAltLam(p), zq = lam ? krigeAltZ(q,lam) : null, zt = zq && tr.length ? krigeAltZ(tr,lam) : null;   // distance allongée par l'altitude (O₃, PM₁₀)
        if(zq && tr.length && !zt) zq = null; if(!zq) lam = 0;
        if(tr.length){ var pk = TR_KRIG.k*SIG_INC[p]; pepT = q.map(function(){ return 0; }).concat(tr.map(function(a){ return pk*pk*(rac ? racD2(a.v-a.inc) : 1); }));
          mr = krigeModel(qx.concat(tr.map(function(a){ return a.x; })),qy.concat(tr.map(function(a){ return a.y; })),qr.concat(tr.map(function(a){ return a.r; })),
            {valider:true,reel:qreel.concat(tr.map(function(){ return false; })),pep:pepT,vgc:variogramme(qx,qy,qr,zq),zc:zq ? zq.concat(zt) : undefined}); }
        else mr = krigeModel(qx,qy,qr,zq ? {valider:true,reel:qreel,zc:zq} : {valider:true,reel:qreel});
        if(mr){ res.drift = {a:dv.a,b:dv.b,c:dv.c,um:dv.um,uM:dv.uM,r2:dv.r2,n:q.length,mod:mr,codes:q.map(function(a){ return a.code; }),z:q.map(function(a){ return a.z; }),reel:qreel,ntr:tr.length,tr:tr,lam:lam,
            rac:rac ? 1 : 0, z0:rac ? q.map(function(a){ return a.z0; }) : null, pep:rac ? pepT : null};
          if(dv.e){ var mm = function(k){ var v = q.map(function(a){ return a[k]; }); return [Math.min.apply(null,v), Math.max.apply(null,v), v.reduce(function(s,x){ return s+x; },0)/v.length]; }, A = mm("A"), R = mm("R"), W = mm("W");
            var X = q.map(ex), D = q.map(function(a){ return dv.a+dv.b*a.P+dv.c*a.U+ex(a); }), Zr = q.filter(function(a){ return a.reel; }).map(function(a){ return a.z; });
            Object.assign(res.drift,{xb:X.reduce(function(s,x){ return s+x; },0)/X.length, zM:Math.max.apply(null,Zr.length ? Zr : q.map(function(a){ return a.z; })), dm:Math.min.apply(null,D), dM:Math.max.apply(null,D), e:dv.e, V:dv.V, am:A[0], aM:A[1], am0:A[2], rm:R[0], rM:R[1], rm0:R[2], wm:W[0], wM:W[1], wm0:W[2], xm:Math.min.apply(null,X), xM:Math.max.apply(null,X)}); }
          if(mr.cv) res.cv = mr.cv;
          if(rac && mr.e && mr.q){ var sc = 0, sb = 0, sa = 0, nr = 0;                // score en concentrations : retour y² + σ² − 0,5 de l'estimation station retirée
            for(var j=0;j<q.length;j++){ if(!qreel[j]) continue; var er = racInv(q[j].z-mr.e[j],1/mr.q[j])-q[j].z0; sc += er*er; sb += er; sa += Math.abs(er); nr++; }
            if(nr) res.cv = {rmse:Math.sqrt(sc/nr),biais:sb/nr,mae:sa/nr,n:nr}; } }
      }
    }
  }
  GEO.models[key] = res; return res;
}
/* Stations trafic dans le krigeage des particules (depuis le 24/12/2026). Les stations trafic urbaines de métropole mesurant les PM₁₀
   ou les PM₂,₅ entrent dans le krigeage des résidus de la dérive, avec leur mesure moins l'incrément routier calé à la station
   (incrément aux stations × profil horaire × vent × pluie pour les PM₁₀, comme la carte), les variables de la dérive à leur position
   et une pépite supplémentaire (k · σ)², σ étant l'erreur typique de l'incrément (SIG_INC : PM₁₀ 5, PM₂,₅ 2 µg/m³) et k = 2.
   Elles ne comptent pas dans le score (validation croisée aux seules stations de fond) ; le variogramme est ajusté sur les points de fond.
   Test du 24/12/2026 (24/11 au 23/12, méthode complète de la carte, 207 stations de fond PM₁₀ et 174 PM₂,₅, 65 et 51 stations trafic
   par heure en médiane) : erreur aux stations de fond − 1,9 % (PM₁₀) et − 1,8 % (PM₂,₅), − 5 % à moins de 5 km d'une station trafic,
   neutre au-delà de 5 km ; les 5 semaines gagnantes ; k = 1 : − 2,6 % et − 1,4 %, mais + 2,4 % en PM₁₀ de 5 à 15 km.
   ?trkrig=0 dans l'adresse : sans les stations trafic (comparaison). */
var TR_KRIG = {pol:regVrai(REGLAGES.krigeage_trafic.polluants), k:REGLAGES.krigeage_trafic.k, on:!/[?&]trkrig=0(&|$)/.test(location.search)};
var KRIG_RAC = {pol:regVrai(REGLAGES.krigeage_racine), on:!/[?&]racine=0(&|$)/.test(location.search)};   // krigeage sur la racine carrée (voir racT)
/* Distance allongée par l'altitude dans le krigeage des résidus (depuis le 24/12/2026), métropole : d = √(dx² + dy² + (λ · Δz)²), Δz en km
   (altitude moyenne de la maille de 0,01°, Copernicus DEM, aux stations comme aux nœuds de la carte ; 0 en mer) ; λ = 100 pour l'O₃ et 50 pour
   les PM₁₀ : 1 000 m de dénivelé comptent comme 100 et 50 km. Distance euclidienne en trois dimensions : la covariance reste définie positive.
   Validation croisée, station de fond retirée (24/11 au 23/12/2026, méthode de la carte) : O₃ − 1,8 % (− 3,4 % au-dessus de 500 m ; chaque
   semaine entre − 1,2 et − 2,0 % ; λ = 150 : − 1,9 %, 300 : − 0,9 %), PM₁₀ − 0,4 % (− 3,0 % au-dessus de 500 m, − 4,1 % dans les Alpes ; une
   semaine sur cinq + 0,3 %) ; NO₂ et PM₂,₅ sans gain (0 à + 0,3 % ; PM₂,₅ − 2 % dans les Alpes mais deux semaines dégradées) : non retenus.
   Distance majorée par la crête entre deux points (h + μ · hauteur de la crête au-dessus du plus haut des deux) : moins bonne pour l'O₃ et
   le NO₂ (+ 0,7 à + 2,8 %), et covariance parfois non définie positive : non retenue. ?kalt=0 dans l'adresse : sans l'altitude (comparaison). */
var KRIG_ALT = {lam:regListe(REGLAGES.krigeage_altitude), on:!/[?&]kalt=0(&|$)/.test(location.search)};
function krigeAltLam(p){ return KRIG_ALT.on && RELIEF.ok && KRIG_ALT.lam[p] ? KRIG_ALT.lam[p] : 0; }
function krigeAltZ(L,lam){                                                       // λ · altitude (km) des points ; null si l'un est hors de la grille du relief
  var z = []; for(var i=0;i<L.length;i++){ if(!reliefVal(L[i].lon,L[i].lat)) return null; z.push(lam*REL_V[0]/1000); } return z; }
function traficInc(p,t,hk){                                                      // incrément routier calé à une station trafic, à cette heure
  var D = incrementBase(p); if(D==null) return null;
  var iso = hk.slice(0,10).replace(/\//g,"-"), h = +hk.slice(11,13), f = fTrafic(iso,h,p).v, w = aromeAt(t.lon,t.lat,h,iso,true);
  if(w){ var V = calhOk(HIST_MIN) && CALH.vent && CALH.vent.a!=null ? CALH.vent : null;
    if(V && w.u!=null) f *= Math.max(0.6,Math.min(1.6,Math.pow((V.u0||3)/Math.max(w.u,0.3),V.a)));
    if(p===2 && w.p!=null) f *= fPluie(w.p); }
  return D*Math.max(0.3,Math.min(2.5,f));
}
function traficKrig(p,hk,dv,ex,rac){
  var out = []; if(!TR_KRIG.on || !TR_KRIG.pol[p] || GEO.sim || !GEO.traf) return out;
  Object.keys(GEO.traf).forEach(function(code){
    var t = GEO.traf[code], o = t.h[hk], v = o ? o[p] : null;
    if(v==null || v>ATYP.PLAF[p] || ecarteKrig({code:code},p) || domaine(t.lon,t.lat)!=="metro") return;
    var a = {code:code, lon:t.lon, lat:t.lat, x:kmX("metro",t.lon), y:kmY("metro",t.lat), P:0, U:0, v:v};
    if(dv.b){ a.P = prevVal(p,t.lon,t.lat); if(a.P==null) return; if(rac) a.P = racT(a.P); }
    if(dv.c) a.U = urbVal(t.lon,t.lat);
    if(dv.e){ if(!reliefVal(t.lon,t.lat)) return; var W = ventLog(dv.V,t.lon,t.lat); if(W==null) return; a.A = REL_V[0]; a.R = REL_V[1]; a.W = W; }
    var inc = traficInc(p,t,hk); if(inc==null) return;
    a.inc = inc; a.r = (rac ? racT(v-inc) : v-inc)-(dv.a+dv.b*a.P+dv.c*a.U+ex(a)); out.push(a);
  });
  return out;
}
// Coefficients de la dérive. Prev'air : pente positive et R² ≥ 0,05 (sinon pas de dérive Prev'air). O₃ et PM₁₀ : urbanisation ajoutée
// (régression à deux variables, gardée si la pente de Prev'air y reste positive). NO₂, O₃, PM₁₀ et PM₂,₅ : urbanisation seule quand
// Prev'air manque ou ne convient pas (URB_SEC).
function deriveMco(q,avecP,nx,sansU){                                           // moindres carrés z = a (+ b·P) (+ c·U) (+ relief, vent : nx variables) ; null si mal posé
  nx = nx||0; var ks = (avecP ? ["P"] : []).concat(sansU ? [] : ["U"],["A","R","W"].slice(0,nx)), k = ks.length+1, A = new Array(k*k).fill(0), B = new Array(k).fill(0), i, j, n = q.length, sz = 0, szz = 0;
  var vec = function(a){ return [1].concat(ks.map(function(c){ return a[c]; })); };
  q.forEach(function(a){ var v = vec(a); for(i=0;i<k;i++){ B[i] += v[i]*a.z; for(j=0;j<k;j++) A[i*k+j] += v[i]*v[j]; } sz += a.z; szz += a.z*a.z; });
  var co = solve(A,B); if(!co) return null; for(i=0;i<k;i++) if(!isFinite(co[i])) return null;
  var sse = 0; q.forEach(function(a){ var v = vec(a), e = a.z; for(i=0;i<k;i++) e -= co[i]*v[i]; sse += e*e; });
  var st = szz-sz*sz/n; if(!(st>1e-6)) return null;
  var o = avecP ? 1 : 0, u = sansU ? 0 : 1, r = {a:co[0], b:avecP ? co[1] : 0, c:sansU ? 0 : co[1+o], r2:1-sse/st};
  if(nx===3) r.e = [co[1+o+u], co[2+o+u], co[3+o+u]];
  return r;
}
// Relief et vent de l'heure aux points de la régression (O₃, métropole) ; null si les grilles ou le vent de l'heure manquent
var REL_POL = regVrai(REGLAGES.derive.relief_vent);                                          // O₃ (22/12 matin), PM₁₀ et PM₂,₅ (22/12 après-midi) ; NO₂ : gain faible et irrégulier, non retenu
function deriveRelief(p,q,hk){
  if(!REL_POL[p] || !RELIEF.ok) return null;
  var V = ventHeure(hk); if(!V) return null;
  var ok = q.filter(function(a){ if(!reliefVal(a.lon,a.lat)) return false; var w = ventLog(V,a.lon,a.lat); if(w==null) return false; a.A = REL_V[0]; a.R = REL_V[1]; a.W = w; return true; });
  return ok.length>=10 ? {q:ok, V:V} : null;
}
function deriveAjuster(p,pts,hk,rac){                                         // rac : valeurs et Prev'air sur la racine carrée
  var urb = !!URB_POL[p], dP = null, q, pv = function(a){ var v = prevVal(p,a.lon,a.lat); return v==null ? null : rac ? racT(v) : v; };
  if(PREV[p]){
    q = pts.map(function(a){ return {x:a.x,y:a.y,z:a.z,z0:a.z0,P:pv(a),U:urb ? urbVal(a.lon,a.lat) : 0,reel:a.reel,code:a.code,lon:a.lon,lat:a.lat}; }).filter(function(a){ return a.P!=null; });
    var n = q.length;
    if(n>=10){
      var sP = 0, sz = 0, sPP = 0, sPz = 0, szz = 0; q.forEach(function(a){ sP += a.P; sz += a.z; sPP += a.P*a.P; sPz += a.P*a.z; szz += a.z*a.z; });
      var vP = sPP/n-(sP/n)*(sP/n), cv = sPz/n-(sP/n)*(sz/n), vz = szz/n-(sz/n)*(sz/n);
      if(vP>1e-6 && vz>1e-6){
        var bb = cv/vP, aa = sz/n-bb*sP/n, r2 = cv*cv/(vP*vz);
        if(bb>0 && r2>=0.05) dP = {a:aa,b:bb,c:0,r2:r2,q:q};
      }
    }
  }
  if(dP){
    var xr = deriveRelief(p,dP.q,hk);                                            // O₃, PM₁₀ : Prev'air + population + relief + vent ; PM₂,₅ : Prev'air + relief + vent (gardée si la pente de Prev'air reste positive)
    if(xr){ var m3 = deriveMco(xr.q,true,3,!urb); if(m3 && m3.b>0) return {a:m3.a,b:m3.b,c:m3.c,e:m3.e,V:xr.V,r2:m3.r2,q:xr.q}; }
    if(!urb) return dP;
    var m = deriveMco(dP.q,true); return m && m.b>0 ? {a:m.a,b:m.b,c:m.c,r2:m.r2,q:dP.q} : dP;
  }
  if(!URB_SEC[p]) return null;
  q = pts.map(function(a){ return {x:a.x,y:a.y,z:a.z,z0:a.z0,P:0,U:urbVal(a.lon,a.lat),reel:a.reel,code:a.code,lon:a.lon,lat:a.lat}; });
  if(q.length<10) return null;
  var xs = deriveRelief(p,q,hk);                                                 // O₃, PM₁₀, PM₂,₅ sans Prev'air : population + relief + vent
  if(xs){ var m4 = deriveMco(xs.q,false,3); if(m4) return {a:m4.a,b:0,c:m4.c,e:m4.e,V:xs.V,r2:m4.r2,q:xs.q}; }
  var m2 = deriveMco(q,false); return m2 ? {a:m2.a,b:0,c:m2.c,r2:m2.r2,q:q} : null;
}
var RATIO_TRAFIC = [1.9,1,1.3,1.3,1];        // proximité du trafic / fond urbain, moyennes annuelles (bilan de la qualité de l'air extérieur en France 2024)
