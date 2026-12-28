/* src/js/calcul/derives.js */
/* ================= Calcul : dérives (Prev'air, population, relief, vent) et valeur de fond en un point =================
   Même règle que js/calcul/krigeage.js : une seule fonction, donnée telle quelle à la page et aux fils de calcul, et rien n'est lu dans la page.
   K : fonctions du krigeage (calculKrigeage). S : données de l'heure, {prev : grille Prev'air du polluant ou null, urb : urbPrepare(…),
   relief : {ok, a, b}}. V : vent AROME de l'heure (ventHeure, js/krigeage.js). Dans la page, deriveSources(p) prépare S. */
function calculDerives(K){
  var solve = K.solve, krigePredict = K.krigePredict, racT = K.racT, racInv = K.racInv, racSig2 = K.racSig2, AR = [0,0];   // AR : dernier relief lu
  // Valeur Prev'air au point (interpolation bilinéaire) ; null hors de la grille ou sans donnée
  function prevairAu(g,lon,lat){
    if(!g) return null;
    var fx = (lon-g.lon0)/g.dlon, fy = (lat-g.lat0)/g.dlat; if(fx<0 || fy<0 || fx>g.nx-1 || fy>g.ny-1) return null;
    var i = Math.min(g.nx-2,Math.floor(fx)), j = Math.min(g.ny-2,Math.floor(fy)), u = fx-i, v = fy-j, d = g.data;
    var a = d[j*g.nx+i], b = d[j*g.nx+i+1], c = d[(j+1)*g.nx+i], e = d[(j+1)*g.nx+i+1];
    if(a!==a || b!==b || c!==c || e!==e) return null;
    return (a*(1-u)+b*u)*(1-v)+(c*(1-u)+e*u)*v;
  }
  /* ================= Dérive d'urbanisation (depuis le 17 décembre 2026) =================
     Variable : log10(1 + population pondérée par un noyau gaussien de 5 km), tirée de la grille de population.
     Ajoutée à la régression sur Prev'air (z = a + b·P + c·U), ou seule quand Prev'air manque (z = a + c·U) ; sur la carte, U est borné
     à la plage des stations de la régression (pas d'extrapolation dans les zones vides, montagne, littoral). Validation croisée station
     retirée, 24/11-10/12/2026 : avec Prev'air, erreur −4 % (O₃) et −1 % (PM₁₀) sur l'ensemble des stations de fond, −8 % aux stations
     rurales ; sans Prev'air, 21/10-15/12/2026 : −7 % (O₃) et −3 % (PM₁₀), −15 et −19 % aux stations rurales.
     NO₂ et PM₂,₅ : population seule quand Prev'air manque ou ne convient pas (même test : −9 % et −2 % sur l'ensemble, −46 et −20 %
     aux stations rurales) ; avec Prev'air, l'ajout n'apportait rien (+1 % et 0 %) : Prev'air seul. */
  function urbPrepare(points,sigma){ return {pts:points, sig:sigma, ix:null, memo:new Map()}; }   // points : [lon, lat, habitants, lon, lat, habitants…] ; sigma en km
  function urbAu(G,lon,lat){                                                     // mémorisée au 1/10 000 de degré : la population ne change pas d'une heure à l'autre
    var cle = (Math.round(lon*1e4)+2e6)*2e6+Math.round(lat*1e4)+1e6, v = G.memo.get(cle); if(v!==undefined) return v;
    if(G.memo.size>3e5) G.memo.clear();
    var P = G.pts, I = G.ix, i, j, k, l, o, dx, dy, d2, s = 0, s2 = 2*G.sig*G.sig, cl = Math.cos(lat*Math.PI/180), gx = Math.floor(lon*10), gy = Math.floor(lat*10);
    if(!I){ I = G.ix = {}; for(i=0;i<P.length;i+=3){ k = Math.floor(P[i]*10)+":"+Math.floor(P[i+1]*10); (I[k] || (I[k] = [])).push(i); } }
    for(i=gx-3;i<=gx+3;i++) for(j=gy-2;j<=gy+2;j++){
      l = I[i+":"+j]; if(!l) continue;
      for(k=0;k<l.length;k++){ o = l[k]; dx = (P[o]-lon)*111.32*cl; dy = (P[o+1]-lat)*110.57; d2 = dx*dx+dy*dy; if(d2<900) s += P[o+2]*Math.exp(-d2/s2); }
    }
    v = Math.log10(1+s); G.memo.set(cle,v); return v;
  }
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
  function reliefAu(R,lon,lat,ar){                                                 // ar = [A, R] ; R : les deux grilles {ok, a, b} ; faux hors grille ou sans donnée
    if(!R.ok) return false;
    var f = function(g,pas,ni,nj){ var fx = (lon+5.5)/pas-0.5, fy = (51.5-lat)/pas-0.5, i = Math.floor(fx), j = Math.floor(fy);
      if(i<0) i = 0; else if(i>ni-2) i = ni-2; if(j<0) j = 0; else if(j>nj-2) j = nj-2;
      var ax = fx-i, ay = fy-j, k = j*ni+i, a = g[k], b = g[k+1], c = g[k+ni], d = g[k+ni+1];
      if(a===-32768 || b===-32768 || c===-32768 || d===-32768) return NaN;
      return (a*(1-ax)+b*ax)*(1-ay)+(c*(1-ax)+d*ax)*ay; };
    var A = f(R.a,0.01,1550,1050), B = f(R.b,0.05,310,210);
    if(!(A===A) || !(B===B)) return false;
    ar[0] = A; ar[1] = A-B; return true;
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
  function driftExt(d,rel,lon,lat){                                                // terme ajouté par le relief et le vent, borné à la plage des stations
    var A = d.am0, R = d.rm0, W = d.wm0, w;
    if(reliefAu(rel,lon,lat,AR)){ A = AR[0]; R = AR[1]; }
    w = ventLog(d.V,lon,lat); if(w!=null) W = w;
    A = Math.min(d.aM,Math.max(d.am,A)); R = Math.min(d.rM,Math.max(d.rm,R)); W = Math.min(d.wM,Math.max(d.wm,W));
    return Math.min(d.xM,Math.max(d.xm,d.e[0]*A+d.e[1]*R+d.e[2]*W));             // somme bornée elle aussi : pas de crête ventée plus haute que la station la plus haute
  }
  // Valeur de fond en un point : dérive Prev'air + résidu krigé si la dérive existe et couvre le point, krigeage ordinaire sinon ; gm : modèle de geoModel (js/modeles.js)
  function fondAu(gm,x,y,lon,lat,S){
    var d = gm.drift;
    if(d){ var P = d.b ? prevairAu(S.prev,lon,lat) : 0, D;
      if(P!=null){ if(d.rac && d.b) P = racT(P);                                     // racine carrée : Prev'air transformé comme les mesures
        D = d.a+d.b*P+(d.c ? d.c*Math.min(d.uM,Math.max(d.um,urbAu(S.urb,lon,lat))) : 0);
        var zz = d.lam && d.mod && d.mod.zc ? d.lam*(reliefAu(S.relief,lon,lat,AR) ? AR[0] : 0)/1000 : 0;   // altitude du point (mer : 0)
        var k = krigePredict(d.mod,x,y,zz,true), v;                                    // résidu krigé, positif ou négatif
        if(!d.e) v = D+k;
        else{ v = Math.min(d.dM,Math.max(d.dm,D+driftExt(d,S.relief,lon,lat)))+k;              // relief et vent : dérive bornée à celle des stations (île ventée, crête)
          if(v>d.zM) v = Math.max(d.zM,Math.min(v,Math.min(d.dM,Math.max(d.dm,D+d.xb))+k)); }   // relief et vent ne portent pas la carte au-dessus de la station la plus haute de l'heure
        return d.rac ? racInv(v,racSig2(d.mod,d.pep,x,y,zz)) : Math.max(0,v); } }
    return krigePredict(gm.mod,x,y);
  }
  // Coefficients de la dérive. Prev'air : pente positive et R² ≥ 0,05 (sinon pas de dérive Prev'air). O₃ et PM₁₀ : urbanisation ajoutée
  // (régression à deux variables, gardée si la pente de Prev'air y reste positive). NO₂, O₃, PM₁₀ et PM₂,₅ : urbanisation seule quand
  // Prev'air manque ou ne convient pas.
  // pts : {x, y, z, z0, lon, lat, reel, code} ; o : urb (population avec Prev'air), sec (population seule en secours), V (vent de l'heure, ou null : sans relief
  // ni vent), rac (valeurs et Prev'air sur la racine carrée). Rend {a, b, c, e, V, r2, q}, q étant les points retenus, ou null.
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
  function deriveRelief(q,S,V){
    if(!V || !S.relief.ok) return null;
    var ok = q.filter(function(a){ if(!reliefAu(S.relief,a.lon,a.lat,AR)) return false; var w = ventLog(V,a.lon,a.lat); if(w==null) return false; a.A = AR[0]; a.R = AR[1]; a.W = w; return true; });
    return ok.length>=10 ? {q:ok, V:V} : null;
  }
  function ajusterDerive(pts,S,o){
    var urb = !!o.urb, rac = o.rac, dP = null, q, pv = function(a){ var v = prevairAu(S.prev,a.lon,a.lat); return v==null ? null : rac ? racT(v) : v; };
    if(S.prev){
      q = pts.map(function(a){ return {x:a.x,y:a.y,z:a.z,z0:a.z0,P:pv(a),U:urb ? urbAu(S.urb,a.lon,a.lat) : 0,reel:a.reel,code:a.code,lon:a.lon,lat:a.lat}; }).filter(function(a){ return a.P!=null; });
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
      var xr = deriveRelief(dP.q,S,o.V);                                            // O₃, PM₁₀ : Prev'air + population + relief + vent ; PM₂,₅ : Prev'air + relief + vent (gardée si la pente de Prev'air reste positive)
      if(xr){ var m3 = deriveMco(xr.q,true,3,!urb); if(m3 && m3.b>0) return {a:m3.a,b:m3.b,c:m3.c,e:m3.e,V:xr.V,r2:m3.r2,q:xr.q}; }
      if(!urb) return dP;
      var m = deriveMco(dP.q,true); return m && m.b>0 ? {a:m.a,b:m.b,c:m.c,r2:m.r2,q:dP.q} : dP;
    }
    if(!o.sec) return null;
    q = pts.map(function(a){ return {x:a.x,y:a.y,z:a.z,z0:a.z0,P:0,U:urbAu(S.urb,a.lon,a.lat),reel:a.reel,code:a.code,lon:a.lon,lat:a.lat}; });
    if(q.length<10) return null;
    var xs = deriveRelief(q,S,o.V);                                                 // O₃, PM₁₀, PM₂,₅ sans Prev'air : population + relief + vent
    if(xs){ var m4 = deriveMco(xs.q,false,3); if(m4) return {a:m4.a,b:0,c:m4.c,e:m4.e,V:xs.V,r2:m4.r2,q:xs.q}; }
    var m2 = deriveMco(q,false); return m2 ? {a:m2.a,b:0,c:m2.c,r2:m2.r2,q:q} : null;
  }
  return {prevairAu:prevairAu, urbPrepare:urbPrepare, urbAu:urbAu, reliefAu:reliefAu, ventLog:ventLog, driftExt:driftExt, fondAu:fondAu, deriveMco:deriveMco, deriveRelief:deriveRelief, ajusterDerive:ajusterDerive};
}

