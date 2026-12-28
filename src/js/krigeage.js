/* src/js/krigeage.js */
/* ---------- Krigeage : calcul dans js/calcul/krigeage.js, ses fonctions gardent leur nom dans la page ---------- */
var KRIG = calculKrigeage(), solve = KRIG.solve, inverse = KRIG.inverse, variogramme = KRIG.variogramme, krigeModel0 = KRIG.krigeModel0, cholesky = KRIG.cholesky, cholSolve = KRIG.cholSolve,
    krigeSigma = KRIG.krigeSigma, krigePredict = KRIG.krigePredict, racT = KRIG.racT, racD2 = KRIG.racD2, racInv = KRIG.racInv, racSig2 = KRIG.racSig2;
function probClasse(p,q,v,sg,loi){ return probSelon(grilleIATMO()[p],q,v,sg,loi); }   // calcul : js/calcul/indice.js
/* ---------- Incertitude recalée (méthodologie § 5.6 et § 5.9) ----------
   σ de krigeage ordinaire des stations qui mesurent : juste pour ce krigeage (NO₂ : erreur 7,4 contre σ 7,8 µg/m³ sur 30 jours, station retirée),
   trop large pour la carte, que la dérive et la racine carrée rendent plus juste. Métropole, heures mesurées :
   σ' = f · σ · ((v + 0,5)/(v_réf + 0,5))^γ, v = fond estimé au point ; appris station retirée sur 608 776 couples (24/11 – 23/12/2026).
   Probabilité de la classe : loi de Laplace de même écart-type (erreurs à queues épaisses ; Brier − 3 à − 8 % pour l'O₃ et les particules).
   Heures prévues : σ = √(σ_prév² + σ'²), σ_prév selon l'échéance k (heures depuis la dernière mesure) et le niveau prévu, appris sur les
   prévisions émises à 8, 12 et 16 h du 26/11 au 24/12/2026 (tables lissées, croissantes avec k) ; O₃ prévu : loi gaussienne.
   Outre-mer : σ de krigeage tel quel (krigeage ordinaire), et erreur de la prévision outre-mer à l'échéance (DROM_ERR) ou, pour demain et après-demain, selon le niveau prévu ; loi gaussienne. */
var SIG_CAL = [{f:0.78,g:0.31,r:12.7}, {f:0.76,g:0,r:0}, {f:0.885,g:0.365,r:12.9}, {f:0.83,g:0.28,r:9.4}];   // NO₂, O₃, PM₁₀, PM₂,₅
var SIG_PREV = {j0:{b:[1,2,3,4,6,9,12,16,24], P:[{r:14.5,g:0.57,A:[3.6,4.5,5.2,5.7,6,6.4,6.7,7.2,7.2]}, {r:0,g:0,A:[6,8.1,9.4,10.5,11.2,12,12.6,13,13.5]},
    {r:13.2,g:0.53,A:[4.4,6.6,6.6,6.6,7,7.1,7.5,7.9,8.1]}, {r:9.2,g:0.47,A:[3.1,4.5,5.2,5.2,5.2,5.2,5.6,6.3,6.7]}]},
  j1:{b:[12,16,20,24,30,36,48], P:[{r:13.1,g:0.55,A:[6.1,6.1,6.1,6.1,6.2,6.6,7]}, {r:0,g:0,A:[13.5,13.5,13.5,13.5,14,14.7,15.1]},
    {r:12.7,g:0.6,A:[7.5,7.5,7.7,7.7,7.7,7.9,8.4]}, {r:9.3,g:0.55,A:[6.3,6.3,6.3,6.3,6.3,6.6,7]}]}};
function sigNiv(c,v){ return c.g ? Math.pow((Math.max(0,v||0)+0.5)/(c.r+0.5),c.g) : 1; }
function sigCal(p,s,v){ var c = SIG_CAL[p]; return s==null || !c ? s : c.f*s*sigNiv(c,v); }
function sigPrevMetro(p,hk,v){                     // erreur de la prévision aux stations, à l'heure hk (métropole)
  if(p>3) return null;
  if(GEO.prevApres){ var e2 = PREVH_ERR2[["NO2","O3","PM10","PM25"][p]]; return e2 || null; }
  var b = PREVH && PREVH.base && PREVH.base[["NO2","O3","PM10","PM25"][p]], k = b ? Math.max(1,Math.round((cleTU(hk)-cleTU(b))/36e5)) : 6;
  var T = GEO.prevDemain ? SIG_PREV.j1 : SIG_PREV.j0, c = T.P[p], i = 0; while(i<T.b.length-1 && k>T.b[i]) i++;
  return c.A[i]*sigNiv(c,v);
}
// Écart-type affiché au point (fiche) et loi de la probabilité de classe
function sigFiche(p,hk,hd,r,prv,dpv){
  if(prv && p>3) return null;                                                     // SO₂ : ni prévu en métropole, ni incertain outre-mer (dernière mesure)
  var gm = geoModelSig(p,hk,r.dom), mm = gm && gm.m1, s = mm && (mm.L || mm.Q) ? krigeSigma(mm,r.x,r.y) : null;
  var v = r.fond && r.fond[p]!=null ? r.fond[p] : r.val[p];
  if(s!=null && r.dom==="metro") s = sigCal(p,s,v);
  if(!prv) return s;
  var sf = dpv ? domErrPrev(r.dom,hd,p,v) : sigPrevMetro(p,hd,v); if(sf==null) return null;
  return Math.sqrt(sf*sf+(s!=null ? s*s : 0));
}
function loiFiche(dom,p,prv){ return dom!=="metro" || (prv && (p===1 || GEO.prevApres)) ? "G" : "L"; }
// Valeur de fond en un point : dérive Prev'air + résidu krigé si la dérive existe et couvre le point, krigeage ordinaire sinon
function geoVal(gm,p,x,y,lon,lat){
  var d = gm.drift;
  if(d){ var P = d.b ? prevVal(p,lon,lat) : 0, D;
    if(P!=null){ if(d.rac && d.b) P = racT(P);                                     // racine carrée : Prev'air transformé comme les mesures
      D = d.a+d.b*P+(d.c ? d.c*Math.min(d.uM,Math.max(d.um,urbVal(lon,lat))) : 0);
      var zz = d.lam && d.mod && d.mod.zc ? d.lam*(reliefVal(lon,lat) ? REL_V[0] : 0)/1000 : 0;   // altitude du point (mer : 0)
      var k = krigePredict(d.mod,x,y,zz,true), v;                                    // résidu krigé, positif ou négatif
      if(!d.e) v = D+k;
      else{ v = Math.min(d.dM,Math.max(d.dm,D+driftExt(d,lon,lat)))+k;              // relief et vent : dérive bornée à celle des stations (île ventée, crête)
        if(v>d.zM) v = Math.max(d.zM,Math.min(v,Math.min(d.dM,Math.max(d.dm,D+d.xb))+k)); }   // relief et vent ne portent pas la carte au-dessus de la station la plus haute de l'heure
      return d.rac ? racInv(v,racSig2(d.mod,d.pep,x,y,zz)) : Math.max(0,v); } }
  return krigePredict(gm.mod,x,y);
}
/* ================= Dérive d'urbanisation (depuis le 17 décembre 2026) =================
   Variable : log10(1 + population pondérée par un noyau gaussien de 5 km), tirée de la grille de population intégrée à la page (POPU).
   Ajoutée à la régression sur Prev'air (z = a + b·P + c·U), ou seule quand Prev'air manque (z = a + c·U) ; sur la carte, U est borné
   à la plage des stations de la régression (pas d'extrapolation dans les zones vides, montagne, littoral). Validation croisée station
   retirée, 24/11-10/12/2026 : avec Prev'air, erreur −4 % (O₃) et −1 % (PM₁₀) sur l'ensemble des stations de fond, −8 % aux stations
   rurales ; sans Prev'air, 21/10-15/12/2026 : −7 % (O₃) et −3 % (PM₁₀), −15 et −19 % aux stations rurales.
   NO₂ et PM₂,₅ : population seule quand Prev'air manque ou ne convient pas (même test : −9 % et −2 % sur l'ensemble, −46 et −20 %
   aux stations rurales) ; avec Prev'air, l'ajout n'apportait rien (+1 % et 0 %) : Prev'air seul. */
var URB_POL = regVrai(REGLAGES.derive.population), URB_SEC = regVrai(REGLAGES.derive.population_sans_prevair), URB_SIG = 5, URB_PTS = null, URB_IX = null, URB_MEMO = new Map();
function urbPts(){
  if(!URB_PTS){ URB_PTS = []; POPU.m.forEach(function(m){ URB_PTS.push(m[0]/100, m[1]/100, m[2]); }); }
  return URB_PTS;
}
function urbVal(lon,lat){                                                      // mémorisée au 1/10 000 de degré : la population ne change pas d'une heure à l'autre
  var cle = (Math.round(lon*1e4)+2e6)*2e6+Math.round(lat*1e4)+1e6, v = URB_MEMO.get(cle); if(v!==undefined) return v;
  if(URB_MEMO.size>3e5) URB_MEMO.clear();
  var P = URB_PTS || urbPts(), i, j, k, l, o, dx, dy, d2, s = 0, s2 = 2*URB_SIG*URB_SIG, cl = Math.cos(lat*Math.PI/180), gx = Math.floor(lon*10), gy = Math.floor(lat*10);
  if(!URB_IX){ URB_IX = {}; for(i=0;i<P.length;i+=3){ k = Math.floor(P[i]*10)+":"+Math.floor(P[i+1]*10); (URB_IX[k] || (URB_IX[k] = [])).push(i); } }
  for(i=gx-3;i<=gx+3;i++) for(j=gy-2;j<=gy+2;j++){
    l = URB_IX[i+":"+j]; if(!l) continue;
    for(k=0;k<l.length;k++){ o = l[k]; dx = (P[o]-lon)*111.32*cl; dy = (P[o+1]-lat)*110.57; d2 = dx*dx+dy*dy; if(d2<900) s += P[o+2]*Math.exp(-d2/s2); }
  }
  v = Math.log10(1+s); URB_MEMO.set(cle,v); return v;
}
function deriveNom(d){ return (d.b && d.c ? "Prev'air et population" : d.b ? "Prev'air" : "population")+(d.e ? ", relief et vent" : ""); }
/* ================= Dérive de relief et de vent pour l'ozone et les particules (depuis le 22 décembre 2026) =================
   Trois variables s'ajoutent à Prev'air et à la population (ou à la population seule sans Prev'air) pour l'O₃ en métropole, puis
   (22/12 après-midi) pour les PM₁₀ (avec la population) et les PM₂,₅ (Prev'air sans la population, comme leur dérive habituelle) :
   A = altitude moyenne de la maille de 0,01° (Copernicus DEM GLO-90, interpolation bilinéaire), R = A − altitude moyenne de la
   maille de 0,05° (relief relatif : > 0 sur une crête, < 0 dans une vallée), W = ln(vent AROME à 10 m de l'heure + 0,5 m/s).
   Validation croisée station retirée, 22/11-21/12/2026, 552 heures, environ 255 stations : avec Prev'air, erreur −8,6 % (−10,3 % la
   nuit), bonne classe la nuit au seuil de 50 µg/m³ 91,3 → 92,2 % (maille de 0,025° : −7,3 %) ; sans Prev'air (testé à 0,025°),
   −18,6 % par rapport au krigeage seul (population seule : −8,0 %). Maille de 0,01° depuis le 22/12 après-midi (1,6 Mo à lire). Sur la carte, A, R et W sont bornés à la plage des stations de la régression, puis leur somme pondérée à celle des
   stations (une crête à la fois haute et ventée n'ajoute pas plus que la station la plus favorisée), et la dérive entière à la plage de
   ses valeurs aux stations (pas d'île ventée et peu peuplée au-dessus de toutes les stations) ; enfin, relief et vent ne portent pas
   la valeur au-dessus de la station la plus haute de l'heure (zM ; au-delà : max(zM, valeur avec le terme moyen des stations xb)) ; une valeur absente au point est
   remplacée par la moyenne des stations. Grilles : tâche relief.yml (branche analyses), lues à l'ouverture. */
var RELIEF_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/analyses/relief/";
var RELIEF = {ok:false, a:null, b:null, err:null, maj:null}, REL_V = [0,0], VLOG = {cle:"", m:new Map()};
function reliefVal(lon,lat){                                                     // REL_V = [A, R] ; faux hors grille ou sans donnée
  if(!RELIEF.ok) return false;
  var f = function(g,pas,ni,nj){ var fx = (lon+5.5)/pas-0.5, fy = (51.5-lat)/pas-0.5, i = Math.floor(fx), j = Math.floor(fy);
    if(i<0) i = 0; else if(i>ni-2) i = ni-2; if(j<0) j = 0; else if(j>nj-2) j = nj-2;
    var ax = fx-i, ay = fy-j, k = j*ni+i, a = g[k], b = g[k+1], c = g[k+ni], d = g[k+ni+1];
    if(a===-32768 || b===-32768 || c===-32768 || d===-32768) return NaN;
    return (a*(1-ax)+b*ax)*(1-ay)+(c*(1-ax)+d*ax)*ay; };
  var A = f(RELIEF.a,0.01,1550,1050), B = f(RELIEF.b,0.05,310,210);
  if(!(A===A) || !(B===B)) return false;
  REL_V[0] = A; REL_V[1] = A-B; return true;
}
function ventLog(V,lon,lat){                                                     // ln(vitesse + 0,5) du vent AROME de l'heure ; null hors grille
  var fx = (lon-V.lon0)/V.pas-0.5, fy = (V.lat0-lat)/V.pas-0.5;
  if(!(fx>=0 && fy>=0 && fx<=V.ni-1 && fy<=V.nj-1)) return null;
  var i = Math.floor(fx), j = Math.floor(fy), ax = fx-i, ay = fy-j, i1 = Math.min(V.ni-1,i+1), j1 = Math.min(V.nj-1,j+1);
  var k00 = j*V.ni+i, k01 = j*V.ni+i1, k10 = j1*V.ni+i, k11 = j1*V.ni+i1, U = V.u, W = V.v;
  if(U[k00]===-128 || U[k01]===-128 || U[k10]===-128 || U[k11]===-128) return null;
  var u = ((U[k00]*(1-ax)+U[k01]*ax)*(1-ay)+(U[k10]*(1-ax)+U[k11]*ax)*ay)*V.ev, v = ((W[k00]*(1-ax)+W[k01]*ax)*(1-ay)+(W[k10]*(1-ax)+W[k11]*ax)*ay)*V.ev;
  return Math.log(Math.sqrt(u*u+v*v)+0.5);
}
function driftExt(d,lon,lat){                                                    // terme ajouté par le relief et le vent, borné à la plage des stations
  var A = d.am0, R = d.rm0, W = d.wm0, w;
  if(reliefVal(lon,lat)){ A = REL_V[0]; R = REL_V[1]; }
  w = ventLog(d.V,lon,lat); if(w!=null) W = w;
  A = Math.min(d.aM,Math.max(d.am,A)); R = Math.min(d.rM,Math.max(d.rm,R)); W = Math.min(d.wM,Math.max(d.wm,W));
  return Math.min(d.xM,Math.max(d.xm,d.e[0]*A+d.e[1]*R+d.e[2]*W));             // somme bornée elle aussi : pas de crête ventée plus haute que la station la plus haute
}
function ventHeure(hk){                                                          // vent AROME d'une heure « AAAA/MM/JJ HH » (heure de Paris), copié pour les fils
  if(!AROME.g || !hk) return null;                                               // jour absent : null (aujourd'hui, demain, ou journée rejouée)
  var iso = hk.slice(0,10).replace(/\//g,"-"), hh = +hk.slice(11,13), J = AROME.jours[iso];
  if(!J || !J.h || !J.h[hh]) return null;
  if(VLOG.cle!==String(AROME.version)){ VLOG.cle = String(AROME.version); VLOG.m = new Map(); }
  var c = iso+" "+hh, V = VLOG.m.get(c); if(V) return V;
  var g = AROME.g, n = AROME.n, b = hh*3*n;
  V = {lon0:g.lon0, lat0:g.lat0, pas:g.pas, ni:g.ni, nj:g.nj, ev:g.echelle_vent||0.25, u:J.d.slice(b,b+n), v:J.d.slice(b+n,b+2*n)};
  VLOG.m.set(c,V); return V;
}
function reliefLire(){
  var t0 = performance.now();
  if(typeof DecompressionStream==="undefined"){ RELIEF.err = "décompression gzip non prise en charge"; return Promise.resolve(false); }
  var lire = function(f,taille){ return fetchPre(RELIEF_URL+f).then(function(r){ if(!r.ok) throw r.status; return r.arrayBuffer(); })
    .then(function(b){ return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); })
    .then(function(b){ if(b.byteLength!==taille) throw "taille inattendue"; return new Int16Array(b); }); };     // petit-boutiste, comme les navigateurs courants
  return Promise.all([lire("relief_001.bin.gz",1550*1050*2), lire("relief_005.bin.gz",310*210*2)]).then(function(r){
    RELIEF = {ok:true, a:r[0], b:r[1], err:null, maj:null};
    KW.fils.forEach(function(f){ f.w.postMessage({type:"relief", d:{ok:true, a:RELIEF.a, b:RELIEF.b}}); });
    tLoad("Relief Copernicus DEM (copie GitHub)",t0,true);
    relanceCarte(true,true); return true;
  }).catch(function(e){ RELIEF.err = e; tLoad("Relief Copernicus DEM (copie GitHub)",t0,false); return false; });
}
