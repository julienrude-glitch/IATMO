/* src/js/calcul/krigeage.js */
/* ================= Calcul : krigeage et variogramme =================
   Même règle que js/calcul/indice.js : rien n'est lu dans la page. Distances en km, coordonnées déjà projetées.
   Tout est dans une seule fonction, pour que la page et les fils de calcul (js/fils.js) reçoivent exactement le même texte :
   une fonction ajoutée ici, et rendue à la fin, est disponible des deux côtés sans autre changement. */
function calculKrigeage(){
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
  return {solve:solve, inverse:inverse, variogramme:variogramme, krigeModel0:krigeModel0, cholesky:cholesky, cholSolve:cholSolve, krigeSigma:krigeSigma, krigePredict:krigePredict, racT:racT, racD2:racD2, racInv:racInv, racSig2:racSig2};
}

