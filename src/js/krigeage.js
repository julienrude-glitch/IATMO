/* src/js/krigeage.js */
/* ---------- Krigeage ordinaire ---------- */
function solve(A,b){                       // élimination de Gauss avec pivot partiel ; A (n×n, tableau à plat) et b sont modifiés
  var n = b.length, i, j, k;
  for(k=0;k<n;k++){
    var piv = k, mxv = Math.abs(A[k*n+k]);
    for(i=k+1;i<n;i++){ var a = Math.abs(A[i*n+k]); if(a>mxv){ mxv = a; piv = i; } }
    if(mxv<1e-12) return null;
    if(piv!==k){ for(j=k;j<n;j++){ var t = A[k*n+j]; A[k*n+j] = A[piv*n+j]; A[piv*n+j] = t; } var tb = b[k]; b[k] = b[piv]; b[piv] = tb; }
    for(i=k+1;i<n;i++){ var f = A[i*n+k]/A[k*n+k]; if(!f) continue; for(j=k;j<n;j++) A[i*n+j] -= f*A[k*n+j]; b[i] -= f*b[k]; }
  }
  var x = new Float64Array(n);
  for(i=n-1;i>=0;i--){ var s = b[i]; for(j=i+1;j<n;j++) s -= A[i*n+j]*x[j]; x[i] = s/A[i*n+i]; }
  return x;
}
// Inverse d'une matrice N×N (tableau à plat) par Gauss-Jordan avec pivot partiel ; null si singulière
function inverse(M,N){
  var A = Float64Array.from(M), I = new Float64Array(N*N), i, j, k;
  for(i=0;i<N;i++) I[i*N+i] = 1;
  for(k=0;k<N;k++){
    var piv = k, mxv = Math.abs(A[k*N+k]);
    for(i=k+1;i<N;i++){ var a = Math.abs(A[i*N+k]); if(a>mxv){ mxv = a; piv = i; } }
    if(mxv<1e-12) return null;
    if(piv!==k) for(j=0;j<N;j++){ var t = A[k*N+j]; A[k*N+j] = A[piv*N+j]; A[piv*N+j] = t; t = I[k*N+j]; I[k*N+j] = I[piv*N+j]; I[piv*N+j] = t; }
    var d = 1/A[k*N+k];
    for(j=0;j<N;j++){ A[k*N+j] *= d; I[k*N+j] *= d; }
    for(i=0;i<N;i++){
      if(i===k) continue; var f = A[i*N+k]; if(!f) continue;
      var ri = i*N, rk = k*N;
      for(j=0;j<N;j++){ A[ri+j] -= f*A[rk+j]; I[ri+j] -= f*I[rk+j]; }
    }
  }
  return I;
}
// Variogramme exponentiel ajusté sur le variogramme expérimental (pas de 15 km, jusqu'à 300 km)
function variogramme(xs,ys,zs,zc){                                              // zc : troisième coordonnée (altitude × λ, km), facultative
  var n = zs.length, m = 0, i, j; for(i=0;i<n;i++) m += zs[i]; m /= n;
  var v = 0; for(i=0;i<n;i++) v += (zs[i]-m)*(zs[i]-m); v = n>1 ? v/(n-1) : 0;
  var def = {nug:0.1*v,sill:0.9*v,range:100,v:v,ajuste:false};
  if(n<12 || v<=0) return def;
  var NB = 20, W = 15, g = new Float64Array(NB), c = new Float64Array(NB);
  for(i=0;i<n;i++) for(j=i+1;j<n;j++){
    var dx = xs[i]-xs[j], dy = ys[i]-ys[j], dz = zc ? zc[i]-zc[j] : 0, h = Math.sqrt(dx*dx+dy*dy+dz*dz), b = Math.floor(h/W);
    if(b<NB){ g[b] += 0.5*(zs[i]-zs[j])*(zs[i]-zs[j]); c[b]++; }
  }
  var best = null, cands = [];
  // Portée plafonnée à 120 km depuis le 21/12/2026 (180, 250 et 350 km retirés) : au-delà, l'influence d'une station s'étendait à plus de 100 km
  // et dessinait des auréoles sur la carte ; validation croisée station retirée, 26/11-21/12/2026 : erreur +0,1 à +1,1 % selon le polluant
  [30,50,80,120].forEach(function(a){ [0.02,0.1,0.25,0.4].forEach(function(nr){
    // palier total estimé par moindres carrés pondérés, la part de pépite étant fixée
    var num = 0, den = 0, b2, f;
    for(b2=0;b2<NB;b2++){ if(c[b2]<5) continue; f = nr+(1-nr)*(1-Math.exp(-3*(b2+0.5)*W/a)); num += c[b2]*f*(g[b2]/c[b2]); den += c[b2]*f*f; }
    if(!den) return;
    var tot = num/den, sse = 0;
    for(b2=0;b2<NB;b2++){ if(c[b2]<5) continue; f = tot*(nr+(1-nr)*(1-Math.exp(-3*(b2+0.5)*W/a))); sse += c[b2]*(g[b2]/c[b2]-f)*(g[b2]/c[b2]-f); }
    if(tot>0){ var cnd = {sse:sse,nug:nr*tot,sill:(1-nr)*tot,range:a,v:v,ajuste:true}; cands.push(cnd); if(!best || sse<best.sse) best = cnd; }
  }); });
  if(!best) return def;
  cands.sort(function(x,y){ return x.sse-y.sse; }); best.cands = cands.slice(0,3);   // départagés ensuite par validation croisée
  return best;
}
/* Krigeage ordinaire, forme duale. Avec valider : validation croisée « station retirée tour à tour » par la formule de Dubrule
   (erreur e_i = w_i / Q_ii, où Q est l'inverse de la matrice de krigeage et w = Q·[z ; 0]), qui départage les trois meilleurs
   variogrammes ajustés par moindres carrés ; vg impose un variogramme ; reel[i] = false exclut un point fictif du score ;
   vgc : variogramme ajusté sur une partie des points (ses candidats sont départagés ici) ; pep[i] : pépite propre au point i,
   ajoutée à celle du variogramme (stations trafic des particules, depuis le 24/12/2026) ; zc[i] : troisième coordonnée du point
   (altitude × λ, en km), qui allonge la distance entre deux points d'altitudes différentes (ozone et PM₁₀, depuis le 24/12/2026). */
function krigeModel0(xs,ys,zs,opt){
  opt = opt || {};
  var n = zs.length, pe = opt.pep || null, zc = opt.zc || null;
  if(!n) return null;
  var m = 0, i, j; for(i=0;i<n;i++) m += zs[i]; m /= n;
  if(n<4) return {n:n,moy:m,simple:true,xs:xs,ys:ys,zs:zs};                 // trop peu de stations : moyenne pondérée par l'inverse de la distance
  var vg0 = opt.vg ? opt.vg : opt.vgc ? opt.vgc : variogramme(xs,ys,zs,zc);
  if(vg0.v<=0 && !opt.vg) return {n:n,moy:m,constant:true};
  var N = n+1;
  function matrice(vg){
    var A = new Float64Array(N*N);
    for(i=0;i<n;i++){
      for(j=0;j<n;j++){ var dx = xs[i]-xs[j], dy = ys[i]-ys[j], dz = zc ? zc[i]-zc[j] : 0; A[i*N+j] = vg.sill*Math.exp(-3*Math.sqrt(dx*dx+dy*dy+dz*dz)/vg.range)+(i===j?vg.nug+(pe?pe[i]:0):0); }
      A[i*N+n] = 1; A[n*N+i] = 1;
    }
    return A;
  }
  if(!opt.valider){
    var A0 = matrice(vg0), b0 = new Float64Array(N); for(i=0;i<n;i++) b0[i] = zs[i];
    var w0 = solve(A0,b0); if(!w0) return {n:n,moy:m,constant:true};
    return {n:n,moy:m,xs:xs,ys:ys,zc:zc,w:w0,mu:w0[n],vg:vg0};
  }
  var essais = (!opt.vg && vg0.cands) ? vg0.cands : [vg0], meil = null;
  essais.forEach(function(vg){
    var r = dubrule(vg) || dubruleGJ(vg); if(!r) return;
    var w = r.w, q = r.q, e = new Float64Array(n), sc = 0, sb = 0, sa = 0, nr = 0;
    for(i=0;i<n;i++){ e[i] = w[i]/q[i]; if(opt.reel && !opt.reel[i]) continue; sc += e[i]*e[i]; sb += e[i]; sa += Math.abs(e[i]); nr++; }
    if(!nr) return;
    var cv = {rmse:Math.sqrt(sc/nr),biais:-sb/nr,mae:sa/nr,n:nr,moyz:m};
    if(!meil || cv.rmse<meil.cv.rmse) meil = {vg:vg,r:r,w:w,cv:cv,e:e};
  });
  if(!meil) return {n:n,moy:m,constant:true};
  return {n:n,moy:m,xs:xs,ys:ys,zc:zc,w:meil.w,mu:meil.w[n],vg:meil.vg,L:meil.r.L,u:meil.r.u,su:meil.r.su,Q:meil.r.Q,cv:meil.cv,e:meil.e,q:meil.r.q,nessais:essais.length};
  /* Validation croisée de Dubrule par la factorisation de Cholesky de la matrice de covariance C (définie positive : covariance
     exponentielle et pépite) : avec u = C⁻¹·1 et s = 1ᵀ·u, l'inverse de la matrice bordée de krigeage ordinaire est
     Q = [[C⁻¹ − u·uᵀ/s, u/s], [uᵀ/s, −1/s]] ; on n'en forme que la diagonale et Q·z. Environ six fois moins d'opérations
     que l'inversion de Gauss-Jordan, gardée en secours si la factorisation échoue. */
  function dubrule(vg){
    var C = new Float64Array(n*n), a, b, k;
    for(a=0;a<n;a++){ var ra = a*n; for(b=0;b<=a;b++){ var dx = xs[a]-xs[b], dy = ys[a]-ys[b], dz = zc ? zc[a]-zc[b] : 0, c = vg.sill*Math.exp(-3*Math.sqrt(dx*dx+dy*dy+dz*dz)/vg.range)+(a===b?vg.nug+(pe?pe[a]:0):0); C[ra+b] = c; C[b*n+a] = c; } }
    var L = cholesky(C,n); if(!L) return null;
    var X = new Float64Array(n*n);                                            // X[j·n+i] = (L⁻¹)ᵢⱼ : colonnes de L⁻¹ rangées en lignes
    for(b=0;b<n;b++){ var rb = b*n; X[rb+b] = 1/L[rb+b];
      for(a=b+1;a<n;a++){ var ra2 = a*n, t = 0; for(k=b;k<a;k++) t += L[ra2+k]*X[rb+k]; X[rb+a] = -t/L[ra2+a]; } }
    var dC = new Float64Array(n); for(a=0;a<n;a++){ var t2 = 0, r = a*n; for(k=a;k<n;k++) t2 += X[r+k]*X[r+k]; dC[a] = t2; }   // diagonale de C⁻¹
    var u = cholSolve(L,n,null), x = cholSolve(L,n,zs), su = 0, uz = 0;
    for(a=0;a<n;a++){ su += u[a]; uz += u[a]*zs[a]; }
    if(!(Math.abs(su)>1e-300)) return null;
    var w = new Float64Array(n+1), q = new Float64Array(n);
    for(a=0;a<n;a++){ w[a] = x[a]-u[a]*uz/su; q[a] = dC[a]-u[a]*u[a]/su; if(!(q[a]>0)) return null; }
    w[n] = uz/su;
    return {w:w,q:q,L:L,u:u,su:su};
  }
  function dubruleGJ(vg){                                                     // secours : inversion complète de la matrice bordée
    var Q = inverse(matrice(vg),N); if(!Q) return null;
    var w = new Float64Array(N), q = new Float64Array(n);
    for(i=0;i<N;i++){ var t = 0; for(j=0;j<n;j++) t += Q[i*N+j]*zs[j]; w[i] = t; }
    for(i=0;i<n;i++) q[i] = Q[i*N+i];
    return {w:w,q:q,Q:Q};
  }
}
function cholesky(A,n){                     // A = L·Lᵀ (A symétrique définie positive, à plat) ; null si un pivot n'est pas positif
  var L = new Float64Array(n*n), i, j, k;
  for(j=0;j<n;j++){
    var rj = j*n, s = A[rj+j]; for(k=0;k<j;k++) s -= L[rj+k]*L[rj+k];
    if(!(s>1e-12)) return null;
    var d = Math.sqrt(s); L[rj+j] = d;
    for(i=j+1;i<n;i++){ var ri = i*n, t = A[ri+j]; for(k=0;k<j;k++) t -= L[ri+k]*L[rj+k]; L[ri+j] = t/d; }
  }
  return L;
}
function cholSolve(L,n,b){                  // résout L·Lᵀ·x = b (b = 1 si null)
  var y = new Float64Array(n), x = new Float64Array(n), i, k;
  for(i=0;i<n;i++){ var t = b ? b[i] : 1, ri = i*n; for(k=0;k<i;k++) t -= L[ri+k]*y[k]; y[i] = t/L[ri+i]; }
  for(i=n-1;i>=0;i--){ var t2 = y[i]; for(k=i+1;k<n;k++) t2 -= L[k*n+i]*x[k]; x[i] = t2/L[i*n+i]; }
  return x;
}
// Probabilité que la vraie valeur soit dans la classe q, pour une estimation v d'écart-type σ (erreur supposée gaussienne)
function phi(x){ var t = 1/(1+0.2316419*Math.abs(x)), d = 0.3989423*Math.exp(-x*x/2), pr = d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274)))); return x>0 ? 1-pr : pr; }
function lapl(x){ return x<0 ? 0.5*Math.exp(Math.SQRT2*x) : 1-0.5*Math.exp(-Math.SQRT2*x); }   // loi de Laplace d'écart-type 1
function probClasse(p,q,v,sg,loi){                 // loi : "L" (Laplace, queues plus épaisses) ou gaussienne par défaut
  if(!(sg>0)) return 1;
  var g = grilleIATMO()[p], lo = q>1 ? g[q-2] : null, hi = q<6 ? g[q-1] : null, F = loi==="L" ? lapl : phi;
  return (hi==null ? 1 : F((hi-v)/sg))-(lo==null ? 0 : F((lo-v)/sg));
}
/* ---------- Incertitude recalée (méthodologie § 5.6 et § 5.9) ----------
   σ de krigeage ordinaire des stations qui mesurent : juste pour ce krigeage (NO₂ : erreur 7,4 contre σ 7,8 µg/m³ sur 30 jours, station retirée),
   trop large pour la carte, que la dérive et la racine carrée rendent plus juste. Métropole, heures mesurées :
   σ' = f · σ · ((v + 0,5)/(v_réf + 0,5))^γ, v = fond estimé au point ; appris station retirée sur 608 776 couples (24/11 – 23/12/2026).
   Probabilité de la classe : loi de Laplace de même écart-type (erreurs à queues épaisses ; Brier − 3 à − 8 % pour l'O₃ et les particules).
   Heures prévues : σ = √(σ_prév² + σ'²), σ_prév selon l'échéance k (heures depuis la dernière mesure) et le niveau prévu, appris sur les
   prévisions émises à 8, 12 et 16 h du 26/11 au 24/12/2026 (tables lissées, croissantes avec k) ; O₃ prévu : loi gaussienne.
   Outre-mer : σ de krigeage tel quel (krigeage ordinaire), et erreur de la prévision outre-mer à l'échéance (DROM_ERR) ; loi gaussienne. */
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
  var sf = dpv ? DROM_ERR[p][domPrevEch(r.dom,hd)-1] : sigPrevMetro(p,hd,v); if(sf==null) return null;
  return Math.sqrt(sf*sf+(s!=null ? s*s : 0));
}
function loiFiche(dom,p,prv){ return dom!=="metro" || (prv && (p===1 || GEO.prevApres)) ? "G" : "L"; }
// Écart-type de krigeage au point (forme duale : σ² = C(0) − vᵀ Q v, avec v = [k(x) ; 1]) ; null sans matrice inverse
function krigeSigma(mod,x,y){
  if(mod && mod.L){                          // forme de Cholesky : σ² = C(0) − kᵀC⁻¹k + (uᵀk − 1)²/s, avec kᵀC⁻¹k = ‖L⁻¹k‖²
    var n0 = mod.n, kk = 3/mod.vg.range, sl0 = mod.vg.sill, yv = new Float64Array(n0), a, b, q2 = 0, uk = 0;
    for(a=0;a<n0;a++){ var dx0 = x-mod.xs[a], dy0 = y-mod.ys[a], ka = sl0*Math.exp(-kk*Math.sqrt(dx0*dx0+dy0*dy0)), t = ka, ra = a*n0;
      uk += mod.u[a]*ka; for(b=0;b<a;b++) t -= mod.L[ra+b]*yv[b]; yv[a] = t/mod.L[ra+a]; q2 += yv[a]*yv[a]; }
    var s20 = sl0+mod.vg.nug-q2+(uk-1)*(uk-1)/mod.su; return Math.sqrt(Math.max(0,s20));
  }
  if(!mod || !mod.Q) return null;
  var n = mod.n, N = n+1, k = 3/mod.vg.range, sl = mod.vg.sill, v = new Float64Array(N), i, j, s = 0;
  for(i=0;i<n;i++){ var dx = x-mod.xs[i], dy = y-mod.ys[i]; v[i] = sl*Math.exp(-k*Math.sqrt(dx*dx+dy*dy)); }
  v[n] = 1;
  for(i=0;i<N;i++){ var t = 0, ri = i*N; for(j=0;j<N;j++) t += mod.Q[ri+j]*v[j]; s += v[i]*t; }
  var s2 = sl+mod.vg.nug-s; return Math.sqrt(Math.max(0,s2));
}
function krigePredict(mod,x,y,z,brut){                                         // z : troisième coordonnée du point (modèle avec zc) ; brut : résidu, non borné à 0
  if(!mod) return null;
  if(mod.constant) return mod.moy;
  var i, dx, dy, s;
  if(mod.simple){ var num = 0, den = 0; for(i=0;i<mod.n;i++){ dx = x-mod.xs[i]; dy = y-mod.ys[i]; var wi = 1/(dx*dx+dy*dy+1); num += wi*mod.zs[i]; den += wi; } return num/den; }
  s = mod.mu; var k = 3/mod.vg.range, sl = mod.vg.sill, xs = mod.xs, ys = mod.ys, w = mod.w, zc = mod.zc, z0 = z||0, dz = 0;
  for(i=0;i<mod.n;i++){ dx = x-xs[i]; dy = y-ys[i]; if(zc) dz = z0-zc[i]; s += w[i]*sl*Math.exp(-k*Math.sqrt(dx*dx+dy*dy+dz*dz)); }
  return s<0 && !brut ? 0 : s;
}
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
/* Krigeage sur la racine carrée (NO₂, PM₁₀, PM₂,₅, métropole) : les mesures, les valeurs complétées et Prev'air sont transformés
   (y = √(z + 0,5)) avant la dérive et le krigeage des résidus ; la carte revient aux concentrations par l'espérance conditionnelle
   z = y² + σ² − 0,5, σ² étant la variance de krigeage au point (krigeage ordinaire avec les 12 points les plus proches : sur la grille de
   population, écart à la variance complète de 0,006 à 0,01 µg/m³ en moyenne avec 16 et 8 points, 0,1 et 0,26 au plus). Stations trafic des particules : pépite
   convertie par la méthode delta, (k·σ)² / (4 (z + 0,5)). ?racine=0 dans l'adresse : sans la transformation (comparaison). */
function racT(v){ return Math.sqrt((v>0 ? v : 0)+0.5); }
function racD2(v){ return 1/(4*((v>0 ? v : 0)+0.5)); }                          // (dy/dz)² : pépite des stations trafic
function racInv(y,s2){ if(y<0) y = 0; var v = y*y+(s2>0 ? s2 : 0)-0.5; return v>0 ? v : 0; }
function racSig2(mod,pep,x,y,z){                                                 // variance de krigeage ordinaire au point, avec les 12 points les plus proches
  if(!mod || mod.constant || mod.simple || !mod.vg || mod.vg.nug==null) return 0;
  var n = mod.n, m = n<12 ? n : 12, xs = mod.xs, ys = mod.ys, zc = mod.zc, vg = mod.vg, k = 3/vg.range, z0 = z||0, i, j, a, c, C = mod.racC;
  var B = racSig2.buf || (racSig2.buf = {A:new Float64Array(169), b:new Float64Array(13), b0:new Float64Array(13), di:new Float64Array(12), ix:new Int32Array(12)});   // tampons réutilisés
  if(!C){                                                                        // covariances entre points, calculées une fois par modèle (réels simples)
    C = mod.racC = new Float32Array(n*n);
    for(a=0;a<n;a++) for(c=0;c<=a;c++){ var ex = xs[a]-xs[c], ey = ys[a]-ys[c], ez = zc ? zc[a]-zc[c] : 0;
      C[a*n+c] = C[c*n+a] = vg.sill*Math.exp(-k*Math.sqrt(ex*ex+ey*ey+ez*ez))+(a===c ? vg.nug+(pep ? pep[a] : 0) : 0); }
  }
  var di = B.di, ix = B.ix; for(a=0;a<m;a++) di[a] = Infinity;
  for(i=0;i<n;i++){ var dx = x-xs[i], dy = y-ys[i], dz = zc ? z0-zc[i] : 0, d2 = dx*dx+dy*dy+dz*dz;
    if(d2<di[m-1]){ j = m-1; while(j>0 && di[j-1]>d2){ di[j] = di[j-1]; ix[j] = ix[j-1]; j--; } di[j] = d2; ix[j] = i; } }
  var N = m+1, A = m===12 ? B.A : new Float64Array(N*N), b = m===12 ? B.b : new Float64Array(N), b0 = m===12 ? B.b0 : new Float64Array(N);
  for(a=0;a<m;a++){ var ra = ix[a]*n;
    for(c=0;c<m;c++) A[a*N+c] = C[ra+ix[c]];
    A[a*N+m] = 1; A[m*N+a] = 1; b[a] = b0[a] = vg.sill*Math.exp(-k*Math.sqrt(di[a])); }
  A[m*N+m] = 0; b[m] = b0[m] = 1;
  var w = solve(A,b); if(!w) return 0;
  var s2 = vg.sill+vg.nug; for(a=0;a<N;a++) s2 -= w[a]*b0[a];
  return s2>0 ? s2 : 0;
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
