/* src/js/rendu.js */
/* ---------- Rendu ---------- */
var geoCanvas = document.createElement("canvas"), geoCanvasA = document.createElement("canvas"); geoCanvasA.width = geoCanvasA.height = 2;
var CMP = {on:false, vis:false, i:0, f:0.5, key:"", pret:"", t:0, raf:0, el:null, opts:"", auto:true, pire:null}, geoCanvasB = document.createElement("canvas");   // deux heures côte à côte   // image fixe ; canevas de l'animation
function masque(){
  var out = [], feats = map.querySourceFeatures("admin",{sourceLayer:"departement"});
  feats.forEach(function(f){
    var polys = f.geometry.type==="Polygon" ? [f.geometry.coordinates] : f.geometry.type==="MultiPolygon" ? f.geometry.coordinates : [];
    polys.forEach(function(p){
      var x0=1e9,y0=1e9,x1=-1e9,y1=-1e9, r=p[0];
      for(var i=0;i<r.length;i++){ if(r[i][0]<x0)x0=r[i][0]; if(r[i][0]>x1)x1=r[i][0]; if(r[i][1]<y0)y0=r[i][1]; if(r[i][1]>y1)y1=r[i][1]; }
      out.push({p:p,x0:x0,y0:y0,x1:x1,y1:y1});
    });
  });
  return out;
}
// Masque du territoire, tracé au pixel à partir des contours des départements (et non plus testé aux nœuds de calcul)
var masqueCanvas = document.createElement("canvas");
function masquePixels(pieces,g,F,W,H){
  masqueCanvas.width = W; masqueCanvas.height = H;
  var c = masqueCanvas.getContext("2d",{willReadFrequently:true}); c.clearRect(0,0,W,H); c.fillStyle = "#000"; c.strokeStyle = "#000"; c.lineWidth = 1.5; c.lineJoin = "round";
  pieces.forEach(function(pc){
    c.beginPath();
    pc.p.forEach(function(r){ for(var i=0;i<r.length;i++){ var x = (mx(r[i][0])/g.s-g.X0)*F, y = H-(my(r[i][1])/g.s-g.Y0)*F; if(i) c.lineTo(x,y); else c.moveTo(x,y); } c.closePath(); });
    c.fill("evenodd"); c.stroke();                                          // le trait élargit le masque d'un pixel : pas de liseré vide sur le littoral
  });
  return c.getImageData(0,0,W,H).data;
}
// Sur-échantillonnage bilinéaire des concentrations, classement pixel par pixel, découpe par le masque
var GP_FV = [null,null,null,null,null], GP_OUT = [0,0,0,0,0], GP_INC = [0,0,0,0,0], GP_MS = {n:0,moy:0,der:0,px:0}, GP_FT = 0;   // durée de peinture (tests)
/* Sur-échantillonnage de l'image de la carte principale (pixels d'image par maille) : environ un pixel d'image pour 3 pixels
   physiques de l'écran, entre 4 et 8, dans la limite d'environ 70 000 pixels colorés (50 000 sur smartphone), pour que chaque
   image de l'animation reste de l'ordre de quelques millisecondes ; 4 aux zooms de quartier, où l'effet routier est calculé
   pixel par pixel (depuis le 13/12/2026 ; 4 partout auparavant). */
function geoF(g){
  if(GP_FT) return GP_FT;
  if(g.trafic) return 4;
  var mpp = 2*Math.PI*R/(512*Math.pow(2,map.getZoom())), spx = g.s/mpp*(window.devicePixelRatio||1);
  var mc = [geoCanvasA.__mk,geoCanvas.__mk].filter(function(m){ return m && m.s===g.s && m.X0===g.X0 && m.Y0===g.Y0 && m.nx===g.nx && m.ny===g.ny; })[0];
  var frac = mc ? Math.max(0.05,mc.frac) : 0.6, cellules = Math.max(1,(g.nx-1)*(g.ny-1));
  var F = Math.max(4,Math.min(8,Math.round(spx/3))), cap = Math.floor(Math.sqrt((MOBILE ? 50000 : 70000)/(frac*cellules)));
  return Math.max(4,Math.min(F,cap));
}
function geoPeindre(canvas,g,pieces,F){
  var t0 = performance.now(), res = geoPeindre0(canvas,g,pieces,F), dt = performance.now()-t0;
  GP_MS.n++; GP_MS.der = dt; GP_MS.moy = GP_MS.n===1 ? dt : 0.9*GP_MS.moy+0.1*dt; GP_MS.px = canvas.width*canvas.height; return res;
}
/* Masque du territoire, tracé une fois par cadre (et non à chaque image de l'animation) */
function geoMasque(canvas,g,pieces,F){
  var nx = g.nx, ny = g.ny, W = (nx-1)*F, H = (ny-1)*F, mc = canvas.__mk, N = W*H;
  if(!mc || mc.pieces!==pieces || mc.s!==g.s || mc.X0!==g.X0 || mc.Y0!==g.Y0 || mc.nx!==nx || mc.ny!==ny || mc.F!==F)
  { mc = canvas.__mk = {pieces:pieces,s:g.s,X0:g.X0,Y0:g.Y0,nx:nx,ny:ny,F:F,d:masquePixels(pieces,g,F,W,H)};
    var nin = 0; for(var kk=3;kk<mc.d.length;kk+=4) if(mc.d[kk]>=24) nin++; mc.frac = N ? nin/N : 1; }   // part des pixels colorés (choix du sur-échantillonnage)
  return mc;
}
function geoPeindre0(canvas,g,pieces,Fv){
  var F = Fv || 4, W = (g.nx-1)*F, H = (g.ny-1)*F, N = W*H, mk = geoMasque(canvas,g,pieces,F).d, hist = {};
  if(!canvas.__q || canvas.__q.length!==N){ canvas.__q = new Uint8Array(N); canvas.__u = new Float32Array(N); } else canvas.__q.fill(0);
  geoPasse(g,F,W,H,mk,canvas.__u,canvas.__q,hist);
  geoCouleurs(canvas,W,H,mk);
  return hist;
}
/* Passes 1 et 2 pour une heure : Q (classe) et U (position continue) de chaque pixel ; Q doit être à zéro en entrée */
function geoPasse(g,F,W,H,mk,U,Q,hist){
  var nx = g.nx, ny = g.ny, grille = grilleIATMO(), p;
  /* 1. Interpolation bicubique (Catmull-Rom, séparable, bornée par les quatre nœuds de la maille : pas de dépassement) des
        concentrations aux pixels ; depuis le 13/12/2026, au lieu de l'interpolation bilinéaire, dont les isolignes font des angles à chaque nœud */
  var Hs = geoBicubH(g,F,W);
  /* 2. Classe et « position continue dans la grille de l'indice » U (classe − 1 + fraction de la classe, maximum sur les polluants) */
  for(var py=0;py<H;py++){
    var gy = (H-py-0.5)/F, vy = geoBicubV(gy,ny);
    for(var px=0;px<W;px++){
      var o = py*W+px, oo = o*4, al = mk[oo+3]; U[o] = -1; if(al<24) continue;
      var gx = (px+0.5)/F, th = g.trafic ? Math.min(1,bilin(g.T,nx,ny,gx,gy)) : 0, K = th>0.02 ? locale((g.X0+gx)*g.s,(g.Y0+gy)*g.s,g.G,Math.min(ny-1,Math.round(gy))*nx+Math.min(nx-1,Math.round(gx))) : null;
      for(p=0;p<5;p++) GP_FV[p] = g.has[p] ? geoBicubVal(Hs[p],W,px,vy) : null;
      routierEcrit(GP_FV,th,K,GP_OUT,GP_INC);
      var q = 0, u = -1;
      for(p=0;p<5;p++){ if(!g.has[p]) continue; var vv = GP_OUT[p], gp = grille[p], cq = classeG(p,vv);
        var lo = cq>1 ? gp[cq-2] : 0, hi = cq<6 ? gp[cq-1] : lo+(gp[4]-gp[3]);
        var up = cq-1+Math.min(1,Math.max(0,(vv-lo)/(hi-lo))); if(cq===6 && up>5.999) up = 5.999;
        if(cq>q) q = cq; if(up>u) u = up; }
      if(!q) continue;
      Q[o] = q; U[o] = Math.max(q-1+1e-6,Math.min(q,u)); if(hist) hist[q] = (hist[q]||0)+1;
    }
  }
}
/* Passe 3 : couleur des pixels à partir de canvas.__q et canvas.__u, puis image du canevas */
function geoCouleurs(canvas,W,H,mk){
  if(canvas.width!==W) canvas.width = W; if(canvas.height!==H) canvas.height = H;               // pas de réallocation à chaque image de l'animation
  var ctx = canvas.getContext("2d"), img = canvas.__img, cols = [], k;
  if(!img || img.width!==W || img.height!==H) img = canvas.__img = ctx.createImageData(W,H); else img.data.fill(0);   // tampon réutilisé
  var d = img.data, Q = canvas.__q, U = canvas.__u;
  for(k=0;k<=6;k++) cols[k] = CLASSES[k] ? rgb(CLASSES[k].col) : [0,0,0];
  var filt = legActif() ? LEG.sel : null;                                         // légende cliquable : classes non choisies laissées transparentes
  /* 3. Couleur, avec des limites de classes adoucies sur un pixel (anticrénelage) : la distance à la limite se déduit de U et de
        son gradient ; près d'une limite, la couleur se mélange à celle de la classe voisine, à poids égal sur la limite elle-même */
  for(var y=0;y<H;y++) for(var x=0;x<W;x++){
    var o2 = y*W+x, q2 = Q[o2]; if(!q2 || (filt && !filt[q2])) continue;
    var uc = U[o2], a = x>0 ? U[o2-1] : -1, b = x<W-1 ? U[o2+1] : -1, c = y>0 ? U[o2-W] : -1, e = y<H-1 ? U[o2+W] : -1;
    var dx = a>=0 && b>=0 ? (b-a)/2 : b>=0 ? b-uc : a>=0 ? uc-a : 0, dy = c>=0 && e>=0 ? (e-c)/2 : e>=0 ? e-uc : c>=0 ? uc-c : 0;
    var gr = Math.sqrt(dx*dx+dy*dy), col = cols[q2], r = col[0], v = col[1], bl = col[2], af = 1;
    if(gr>1e-6){
      var wl = q2>1 ? 0.5-(uc-(q2-1))/gr : 0, wu = q2<6 ? 0.5-(q2-uc)/gr : 0;
      if(filt){ if(wl>0 && !filt[q2-1]){ af -= wl; wl = 0; } if(wu>0 && !filt[q2+1]){ af -= wu; wu = 0; } }   // bord d'une classe choisie : fondu vers le transparent
      if(wl>0){ var cl = cols[q2-1]; r += (cl[0]-r)*wl; v += (cl[1]-v)*wl; bl += (cl[2]-bl)*wl; }
      if(wu>0){ var cu = cols[q2+1]; r += (cu[0]-r)*wu; v += (cu[1]-v)*wu; bl += (cu[2]-bl)*wu; }
    }
    var oo2 = o2*4; d[oo2] = r; d[oo2+1] = v; d[oo2+2] = bl; d[oo2+3] = af<1 ? mk[oo2+3]*Math.max(0,af) : mk[oo2+3];   // bord extérieur lissé par la transparence du masque
  }
  ctx.putImageData(img,0,0);
}
/* Interpolation de Catmull-Rom en deux passes. Passe horizontale : pour chaque rangée de nœuds et chaque colonne de pixels,
   valeur interpolée le long de la rangée, bornée par les deux nœuds encadrants. */
var GB_H = [null,null,null,null,null], GB_V = {j:[0,0,0,0],w:[0,0,0,0],j0:0,j1:0};
function crPoids(t,w){ var t2 = t*t, t3 = t2*t; w[0] = -0.5*t3+t2-0.5*t; w[1] = 1.5*t3-2.5*t2+1; w[2] = -1.5*t3+2*t2+0.5*t; w[3] = 0.5*t3-0.5*t2; }
var CR_W = [0,0,0,0];
function geoBicubH(g,F,W){
  var nx = g.nx, ny = g.ny, n = ny*W;
  for(var p=0;p<5;p++){
    if(!g.has[p]){ GB_H[p] = null; continue; }
    var A = GB_H[p]; if(!A || A.length<n) A = GB_H[p] = new Float32Array(n);
    var C = g.C[p];
    for(var px=0;px<W;px++){
      var gx = (px+0.5)/F, i = Math.floor(gx), t = gx-i; crPoids(t,CR_W);
      var i0 = i-1<0 ? 0 : i-1>nx-1 ? nx-1 : i-1, i1 = i<0 ? 0 : i>nx-1 ? nx-1 : i, i2 = i+1>nx-1 ? nx-1 : i+1, i3 = i+2>nx-1 ? nx-1 : i+2;
      var w0 = CR_W[0], w1 = CR_W[1], w2 = CR_W[2], w3 = CR_W[3];
      for(var j=0;j<ny;j++){
        var b = j*nx, c1 = C[b+i1], c2 = C[b+i2], v = w0*C[b+i0]+w1*c1+w2*c2+w3*C[b+i3];
        var mn = c1<c2 ? c1 : c2, mxv = c1<c2 ? c2 : c1; A[j*W+px] = v<mn ? mn : v>mxv ? mxv : v;
      }
    }
  }
  return GB_H;
}
function geoBicubV(gy,ny){                                     // poids verticaux d'une rangée de pixels
  var j = Math.floor(gy), t = gy-j, V = GB_V; crPoids(t,V.w);
  V.j[0] = j-1<0 ? 0 : j-1>ny-1 ? ny-1 : j-1; V.j[1] = j<0 ? 0 : j>ny-1 ? ny-1 : j; V.j[2] = j+1>ny-1 ? ny-1 : j+1; V.j[3] = j+2>ny-1 ? ny-1 : j+2;
  return V;
}
function geoBicubVal(A,W,px,V){
  var a1 = A[V.j[1]*W+px], a2 = A[V.j[2]*W+px], v = V.w[0]*A[V.j[0]*W+px]+V.w[1]*a1+V.w[2]*a2+V.w[3]*A[V.j[3]*W+px];
  var mn = a1<a2 ? a1 : a2, mxv = a1<a2 ? a2 : a1; return v<mn ? mn : v>mxv ? mxv : v;
}
function masqueDe(m){
  var out = [];
  m.querySourceFeatures("admin",{sourceLayer:"departement"}).forEach(function(f){
    var polys = f.geometry.type==="Polygon" ? [f.geometry.coordinates] : f.geometry.type==="MultiPolygon" ? f.geometry.coordinates : [];
    polys.forEach(function(p){ out.push({p:p}); });
  });
  return out;
}
/* Vignettes des DROM : même fond krigé, sans effet de proximité routière. Chaque image est gardée en mémoire avec sa clé
   (version des données, heure, polluant) ; pendant l'animation, celles de l'heure suivante sont calculées d'avance, une par
   image, si bien que le passage d'heure n'a plus qu'à les afficher (depuis le 5 décembre). */
function insetCle(m,hk){ return [GEO.version,hk,state.pol,state.g25 ? 25 : 20,(m.__pieces||[]).length,legCle()].join("|"); }   // filtre de la légende compris   // la grille de classes fait partie de la clé
// Vue journée : heures du territoire (heure utilisée par domHour, sans doublon) ; maximum de chaque polluant sur ces heures, nœud par nœud
function insetHeures(d){ var u = {}; (GEO.hoursUse||[]).forEach(function(h){ var hd = domHour(d[0],h); if(hd) u[hd] = 1; }); return Object.keys(u).sort(); }
function insetCalc(m,d,hk,hks){
  var sel = state.pol==="idx" ? -1 : +state.pol, pieces = m.__pieces || [];
  var b = d[2], ny = 22, s = (my(b[3]+0.05)-my(b[1]-0.05))/(ny-2), X0 = Math.floor(mx(b[0]-0.05)/s), Y0 = Math.floor(my(b[1]-0.05)/s);
  var nx = Math.ceil(mx(b[2]+0.05)/s)+1-X0; ny = Math.ceil(my(b[3]+0.05)/s)+1-Y0;
  var N = nx*ny, C = [0,1,2,3,4].map(function(){ return new Float32Array(N); }), has = [false,false,false,false,false];
  for(var j=0;j<ny;j++) for(var i=0;i<nx;i++){
    var lon = lonOf((X0+i)*s), la = latOf((Y0+j)*s), x = kmX(d[0],lon), y = kmY(d[0],la);
    for(var p=0;p<5;p++){
      if(sel>=0 && p!==sel) continue;
      if(!hks){ var gm = geoModel(p,hk,d[0]); if(!gm) continue; C[p][j*nx+i] = krigePredict(gm.mod,x,y); has[p] = true; continue; }
      var vmax = null; for(var a=0;a<hks.length;a++){ var gma = geoModel(p,hks[a],d[0]); if(!gma) continue; var va = krigePredict(gma.mod,x,y); if(vmax==null || va>vmax) vmax = va; }
      if(vmax!=null){ C[p][j*nx+i] = vmax; has[p] = true; }
    }
  }
  var r = {any:has.some(Boolean), prev:!!((GEO.prevDemain || GEO.prevApres) && (hks ? !hks.length : estPrev(hk))), dprev:!hks && prevDom(d[0],hk), url:null, coords:null};
  if(r.any && pieces.length){
    var g = {s:s,X0:X0,Y0:Y0,nx:nx,ny:ny,T:null,C:C,has:has,trafic:false};
    geoPeindre(m.__canvas,g,pieces);
    r.url = m.__canvas.toDataURL("image/png");
    r.coords = [[lonOf(X0*s),latOf((Y0+ny-1)*s)],[lonOf((X0+nx-1)*s),latOf((Y0+ny-1)*s)],[lonOf((X0+nx-1)*s),latOf(Y0*s)],[lonOf(X0*s),latOf(Y0*s)]];
  }
  return r;
}
function insetGarder(m,key,r){ var c = m.__cache || (m.__cache = {}), k = Object.keys(c); if(k.length>60) delete c[k[0]]; c[key] = r; }
/* Les vignettes ne reçoivent un réglage que s'il change : MapLibre redessine une carte à chaque setPaintProperty, même pour une
   valeur identique, et chaque vignette relance la mise à jour de toutes quand elle a fini de se dessiner. Jusqu'au 6 décembre, cette
   boucle redessinait les cinq vignettes en continu (environ 30 images par seconde chacune), d'où une charge permanente du processeur. */
function insetProp(m,quoi,couche,prop,val){
  var k = quoi+"|"+couche+"|"+prop; m.__props = m.__props || {};
  if(m.__props[k]===val) return;
  m.__props[k] = val;
  if(quoi==="p") m.setPaintProperty(couche,prop,val); else m.setLayoutProperty(couche,prop,val);
}
var INS_T = 0;
function insetsPlusTard(){ if(!INS_T) INS_T = setTimeout(function(){ INS_T = 0; if(!ANIM.lecture) updateGeoInsets(); },50); }   // une seule mise à jour pour plusieurs vignettes au repos
function updateGeoInsets(){
  DROM.forEach(function(d){
    var m = insets[d[0]]; if(!m) return;
    if(!m.getLayer("geo")){
      m.addSource("geo",{type:"image",url:VIDE,coordinates:[[0,0.001],[0.001,0.001],[0.001,0],[0,0]]});
      m.addLayer({id:"geo",type:"raster",source:"geo",layout:{visibility:"none"},paint:{"raster-opacity":0.78,"raster-fade-duration":0,"raster-resampling":"linear"}},"commune-line");
      m.__canvas = document.createElement("canvas");
      m.on("idle",insetsPlusTard);                                                     // pendant la lecture, c'est le passage d'heure qui les met à jour
    }
    var on = state.mode!=="loading" && GEO.stations;
    var note = m.__card.querySelector(".nodata");
    if(!on){ insetProp(m,"l","geo","visibility","none"); m.__geoKey = ""; return; }
    var hk = geoHour(), pieces = masqueDe(m), vj = jourActif();
    if(!m.__pieces || m.__pieces.length!==pieces.length) m.__pieces = pieces;
    var key = insetCle(m,vj ? "J|"+GEO.hoursUse[0]+"|"+GEO.hoursUse.length : hk);
    if(key===m.__geoKey) return; m.__geoKey = key;
    var r = m.__cache && m.__cache[key];
    if(!r && vj){                                                                // vue journée : modèles de toutes les heures préparés en arrière-plan
      if(m.__jEnCours===key) return; m.__jEnCours = key;
      var hks = insetHeures(d), sel = state.pol==="idx" ? -1 : +state.pol, l = [];
      hks.forEach(function(h){ for(var p=0;p<5;p++) if(sel<0 || p===sel) l.push([p,h,d[0]]); });
      setTimeout(function(){ kwAvant(l,2,"insJ",function(){
        if(m.__jEnCours!==key) return; m.__jEnCours = null;
        if(m.__geoKey!==key || insetCle(m,"J|"+(GEO.hoursUse||[])[0]+"|"+(GEO.hoursUse||[]).length)!==key) return;
        insetGarder(m,key,insetCalc(m,d,null,hks)); m.__geoKey = ""; insetsPlusTard();
      }); },0);
      return;
    }
    if(!r){ r = insetCalc(m,d,hk); insetGarder(m,key,r); }
    note.textContent = r.prev ? "Pas de prévision outre-mer" : "Aucune mesure de fond disponible"; note.style.display = r.any ? "none" : "flex";
    var nm = m.__card.querySelector(".nm"), dp = r.dprev && r.any && GEO.domPrev[d[0]], lb = d[1]+(dp ? " · prév." : "");    // heure prévue sur ce territoire
    if(nm && nm.textContent!==lb){ nm.textContent = lb; nm.title = dp ? "Prévision Quel Air à partir des mesures de "+(+dp.fin.slice(11,13))+" h (heure de Paris)" : ""; }
    if(!r.url){ insetProp(m,"l","geo","visibility","none"); if(!m.__pieces.length) m.__geoKey = ""; return; }
    m.getSource("geo").updateImage({url:r.url,coordinates:r.coords});
    insetProp(m,"l","geo","visibility","visible");
  });
}
function insetsAvance(i){                                                        // calcul d'avance d'une vignette de l'heure i (au plus une par appel)
  if(!ANIM.insVis) return;
  var hk = ANIM.cache && ANIM.cache.hs[i]; if(!hk) return;
  for(var k=0;k<DROM.length;k++){
    var d = DROM[k], m = insets[d[0]]; if(!m || !m.__canvas || !m.__pieces) continue;
    var key = insetCle(m,hk); if(m.__cache && m.__cache[key]) continue;
    insetGarder(m,key,insetCalc(m,d,hk)); return;
  }
}
function updateGeo(force){
  updateGeoInsets();
  if(!map.getLayer("geo")) return;
  if(state.mode==="loading"){ if(GEO.grid){ GEO.grid = null; GEO.key = ""; map.setLayoutProperty("geo","visibility","none"); } return; }
  if(RELANCE.t && !force) return;                                                // relance imminente (données arrivées) : un seul calcul
  if(!GEO.stations){
    if(GEO.busy && !GEO.rejeu) return;                                           // lecture des mesures en cours : la carte affichée attend la fin de la lecture
    geoPrepare(); if(!GEO.stations) return;                                      // première lecture pas encore finie : pas de stations fictives
  }
  var z = map.getZoom(), b = map.getBounds(), k = Math.cos(map.getCenter().lat*Math.PI/180);
  var mpp = 2*Math.PI*R/(512*Math.pow(2,z)), s = 12*mpp;                    // un nœud de calcul tous les 12 pixels
  var p2 = Math.pow(2,Math.ceil(Math.log(s)/Math.LN2)); s = p2;             // pas arrondi à une puissance de deux, pour une grille stable
  var X0=Math.floor(mx(b.getWest())/s), X1=Math.ceil(mx(b.getEast())/s)+1, Y0=Math.floor(my(b.getSouth())/s), Y1=Math.ceil(my(b.getNorth())/s)+1;
  var trafic = z>=IA_ZOOM-0.4 && !GEO.prevApres; if(trafic){ batiUpdate(); meteoUpdate(); if(parisProche()) parisLire(); } DYN = dyn();
  var pieces = masque(), bucket = Math.max(300,s), roads = trafic ? roadIndex(bucket) : {idx:new Map(),n:0};
  // Cadre de calcul : tout ce qui ne dépend pas de l'heure (sert aussi au calcul d'avance de l'animation)
  var cle = [s,X0,X1,Y0,Y1,GEO.version,state.pol,trafic,pieces.length,roads.n,BATI.version,TRAF.version].join("|");
  var vj = jourActif(), key = vj ? cle+"|J|"+GEO.hoursUse[0]+"|"+GEO.hoursUse.length : cle+"|"+state.geoI+"|"+DYN.m.join();   // vue journée : toutes les heures du jour
  GEO.cle = cle;
  if(!force && key===GEO.key) return;
  GEO.key = key;
  var cad = (GEO.cadre && GEO.cadre.cle===cle) ? GEO.cadre : geoCadre(cle,s,X0,Y0,X1-X0,Y1-Y0,trafic,pieces,roads,bucket,Math.max(ROUTE_L,0.5*s*k)/k);
  cad.pieces = pieces; GEO.cadre = cad;
  if(vj){ if(kwDispo()) kwAnnuler("vue"); jourLancer(cad,key); return; }
  jourAnnuler();
  var hk = geoHour(), dy = DYN;
  function afficher(C,has){
    var d0 = DYN; DYN = dy;
    try{ GEO.grid = geoGrille(cad,C,has,hk); GEO.hist = geoImage(GEO.grid,cad.pieces); } finally{ DYN = d0; }
    GEO.vide = cad.pieces.length>0 && !Object.keys(GEO.hist).length;
    geoStatus();
  }
  function dansLaPage(){ var w0 = grilleTravail(cad,hk); grilleAvance(w0,Infinity); afficher(w0.C,w0.has); }
  if(!kwDispo()){ dansLaPage(); return; }
  kwAnnuler("vue");                                                              // la vue a changé : les calculs pas encore partis sont inutiles
  kwGrille(cad,hk,0,"vue").then(function(r){ if(GEO.key===key && !ANIM.lecture) afficher(r.C,r.has); },
    function(e){ if(e!==KW_ANNULE && GEO.key===key && !ANIM.lecture) dansLaPage(); });
}
/* ================= Vue journée (option, depuis le 18 décembre) =================
   En chaque pixel, la classe de la pire heure de la journée affichée (heures mesurées, puis heures prévues), comme l'indice
   journalier. Chaque heure est calculée exactement comme la carte horaire (krigeage, dérive, effet routier avec les facteurs
   de cette heure), puis peinte en mémoire ; on garde en chaque pixel la position la plus haute dans la grille de l'indice
   (classe et fraction de classe), ce qui revient à prendre, polluant par polluant, la concentration horaire maximale. Les
   grilles des heures sont rangées dans la réserve de l'animation (ANIM.cache) : revenir à la vue horaire ou lancer
   l'animation ne les recalcule pas. Le curseur des heures, l'animation et les filets de vent sont suspendus. */
var JOUR = {job:null};
function jourActif(){ return !!state.vj && !!GEO.hoursUse && GEO.hoursUse.length>1 && !GEO.prevApres; }
function jourAnnuler(){
  var j = JOUR.job; if(!j) return;
  j.mort = true; if(j.t) clearTimeout(j.t); JOUR.job = null;
  if(KW.ok) kwAnnuler("jour");
}
function jourLancer(cad,key){
  jourAnnuler();
  if(!(ANIM.cache && ANIM.cache.cle===GEO.cle && ANIM.cache.cad===cad && ANIM.cache.hs===GEO.hoursUse)) ANIM.cache = {cle:GEO.cle, cad:cad, hs:GEO.hoursUse, g:{}};
  var c = ANIM.cache, hs = c.hs, n = hs.length, i0 = state.geoI||0;
  if(GEO.grid && !GEO.grid.jour && GEO.grid.T===cad.T && GEO.grid.hk===hs[i0] && !c.g[i0])          // heure affichée déjà calculée
    c.g[i0] = {C:GEO.grid.C.map(function(a,p){ return GEO.grid.has[p] ? a : null; }),has:GEO.grid.has,dyn:animDyn(i0)};
  var gg = {s:cad.s,X0:cad.X0,Y0:cad.Y0,nx:cad.nx,ny:cad.ny,trafic:cad.trafic}, F = geoF(gg), W = (cad.nx-1)*F, H = (cad.ny-1)*F, N = W*H;
  var mk = geoMasque(geoCanvas,gg,cad.pieces,F).d;
  if(!JOUR.tU || JOUR.tU.length!==N){ JOUR.tU = new Float32Array(N); JOUR.tQ = new Uint8Array(N); }
  var job = JOUR.job = {key:key, cad:cad, c:c, F:F, W:W, H:H, N:N, mk:mk, U:new Float32Array(N).fill(-1), Q:new Uint8Array(N),
    fait:0, n:n, mort:false, t:0, kw:kwDispo(), enCours:0, prochain:0, w:null, t0:performance.now(), ver:GEO.version};
  jourProgres(job);
  function vivant(){ return JOUR.job===job && !job.mort; }
  function perime(){ return !GEO.stations || state.mode==="loading" || GEO.version!==job.ver || GEO.hoursUse!==hs || GEO.cle!==c.cle || GEO.cadre!==cad || ANIM.cache!==c; }   // données relues ou vue changée : updateGeo relance
  function demander(){                                                          // fils de calcul : deux heures en cours à la fois
    while(job.kw && job.enCours<2 && job.prochain<n){
      var h = job.prochain++; if(c.g[h]) continue;
      job.enCours++;
      (function(h){ kwGrille(cad,hs[h],0,"jour").then(function(r){
          job.enCours--; if(!vivant()) return;
          if(!c.g[h]) c.g[h] = {C:r.C,has:r.has,dyn:animDyn(h)};
          relancer();
        },function(e){ job.enCours--; if(!vivant()) return; if(perime()){ jourRelancer(); return; } if(e===KW_ANNULE) return; job.kw = false; relancer(); }); })(h);   // fil en panne : dans la page
    }
  }
  function relancer(){ if(vivant() && !job.t) job.t = setTimeout(tic,0); }
  function tic(){
    job.t = 0; if(!vivant()) return;
    if(perime()){ jourRelancer(); return; }
    var t0 = performance.now();
    while(job.fait<n && performance.now()-t0<20){
      var i = job.fait;
      if(c.g[i]){ jourFondre(job,i); job.fait++; continue; }
      if(job.kw) break;                                                           // heure en cours dans un fil : on attend
      if(!job.w || job.w.i!==i){ job.w = grilleTravail(cad,hs[i]); job.w.i = i; }     // sans fil : dans la page, par tranches
      if(grilleAvance(job.w,25)){ c.g[i] = {C:job.w.C,has:job.w.has,dyn:animDyn(i)}; job.w = null; }
      break;
    }
    demander(); jourProgres(job);
    if(job.fait>=n){ jourFinir(job); return; }
    if(!job.kw || c.g[job.fait]) job.t = setTimeout(tic,0);
  }
  demander(); relancer();
}
// Calcul abandonné (données relues, vue changée) : relancé un peu plus tard si personne ne l'a fait entre-temps
function jourRelancer(){
  jourAnnuler(); clearTimeout(JOUR.relance);
  JOUR.relance = setTimeout(function(){
    if(!jourActif() || JOUR.job || !GEO.stations || state.mode==="loading") return;
    if(GEO.grid && GEO.grid.jour && GEO.key && GEO.grid.key===GEO.key) return;
    GEO.key = ""; updateGeo(false);
  },800);
}
// Une heure peinte en mémoire, puis maximum pixel par pixel (position dans la grille de l'indice)
function jourFondre(job,i){
  var e = job.c.g[i], g = geoGrille(job.cad,e.C,e.has,job.c.hs[i]), d0 = DYN, U = job.U, Q = job.Q, tU = JOUR.tU, tQ = JOUR.tQ, N = job.N;
  tQ.fill(0); DYN = e.dyn;
  try{ geoPasse(g,job.F,job.W,job.H,job.mk,tU,tQ,null); } finally{ DYN = d0; }
  for(var o=0;o<N;o++){ var q = tQ[o]; if(q && tU[o]>U[o]){ U[o] = tU[o]; Q[o] = q; } }
}
function jourFinir(job){
  var cad = job.cad, hist = {}, Q = job.Q;
  JOUR.job = null;
  for(var o=0;o<job.N;o++){ var q = Q[o]; if(q) hist[q] = (hist[q]||0)+1; }
  geoCanvas.__q = Q; geoCanvas.__u = job.U;
  geoCouleurs(geoCanvas,job.W,job.H,job.mk);
  var g = geoGrille(cad,[null,null,null,null,null],[false,false,false,false,false],geoHour()); g.jour = true; g.key = job.key;
  geoPoser(g);
  GEO.grid = g; GEO.hist = hist; GEO.vide = cad.pieces.length>0 && !Object.keys(hist).length;
  JOUR.ms = performance.now()-job.t0;
  jourProgres(null); geoStatus();
}
function jourPct(job){ return Math.min(99,Math.round(100*job.fait/Math.max(1,job.n))); }
function jourProgres(job){                                                       // étiquette du curseur des heures et ligne d'état
  var el = document.getElementById("hourLbl"); if(!el || !jourActif()) return;
  el.textContent = job ? "Journée · "+jourPct(job)+" %" : "Journée";
  var sp = job && document.querySelector("#geoStatus .jpct"); if(sp) sp.textContent = jourPct(job);
  else if(job && job.fait===0) geoStatus0();
}
function jourHeures(){                                                           // heures mesurées et prévues de la journée affichée
  var hs = GEO.hoursUse||[], np = hs.filter(function(h){ return estPrev(h); }).length;
  return {n:hs.length, prev:np, mes:hs.length-np, jour:hs.length ? frDate(hs[0].slice(0,10).replace(/\//g,"-")) : "",
    fin:hs.length-np ? hs.filter(function(h){ return !estPrev(h); }).pop() : null};
}
function jourHeuresTxt(J){
  var pl = function(n,m){ return n+" heure"+(n>1 ? "s" : "")+" "+m+(n>1 ? "s" : ""); };
  return (J.mes ? pl(J.mes,"mesurée")+(J.fin ? " (jusqu'à "+(+J.fin.slice(11,13))+" h)" : "") : "")+(J.mes && J.prev ? " et " : "")+(J.prev ? pl(J.prev,"prévue") : "");
}
function jourStatut(){                                                           // ligne d'état de la vue journée
  var J = jourHeures(), job = JOUR.job;
  return "<b style='color:var(--accent)'>Vue journée du "+J.jour.slice(0,5)+"</b> · pire heure en chaque point, sur "+jourHeuresTxt(J)+
    (job ? " · <b>calcul des heures : <span class='jpct'>"+jourPct(job)+"</span> %</b>" : "")+(GEO.prevDemain ? " · prévision expérimentale" : "");
}
function jourHint(){
  var J = jourHeures();
  return "Vue journée du "+J.jour+" (heure de Paris) : en chaque point, la classe de la pire heure, sur "+jourHeuresTxt(J)+". Chaque heure est calculée comme la carte horaire (effet routier compris), puis on garde, polluant par polluant, la valeur horaire maximale."+
    (state.g25 ? " Indice calculé avec la grille européenne révisée en 2025 (option)." : " Indice calculé avec la grille européenne de l'AEE de 2020, appliquée aux valeurs horaires.")+
    (state.pol==="idx" || state.pol==="2" || state.pol==="3" ? " Particules : maximum horaire, et non moyenne de la journée comme dans l'indice ATMO." : "");
}
// Nœuds de la vue (domaine, coordonnées) et proximité routière : indépendants de l'heure
function geoCadre(cle,s,X0,Y0,nx,ny,trafic,pieces,roads,bucket,L){
  var N = nx*ny, T = new Float32Array(N), G = new Float32Array(4*N), dom = new Array(N), X = new Float64Array(N), Y = new Float64Array(N), LO = new Float64Array(N), LA = new Float64Array(N);
  G.tr = new Float32Array(N).fill(1);
  for(var j=0;j<ny;j++) for(var i=0;i<nx;i++){
    var cx=(X0+i)*s, cy=(Y0+j)*s, lon=lonOf(cx), la=latOf(cy), o=j*nx+i;
    var dm = domaine(lon,la); dom[o] = dm; if(!dm) continue;
    X[o] = kmX(dm,lon); Y[o] = kmY(dm,la); LO[o] = lon; LA[o] = la;
    if(trafic){
      var t = 0, bs = null, bi=Math.floor(cx/bucket), bj=Math.floor(cy/bucket);
      for(var u=-1;u<=1;u++) for(var v=-1;v<=1;v++){ var arr = roads.idx.get((bi+u)+":"+(bj+v)); if(!arr) continue;
        for(var a=0;a<arr.length;a++){ var e = arr[a][4]*Math.exp(-distSeg(cx,cy,arr[a])/L); if(e>t){ t = e; bs = arr[a]; } } }
      T[o] = t; if(bs){ geomAxe(cx,cy,bs,G,o); G.tr[o] = bs[5]||1; }
    }
  }
  return {cle:cle,s:s,X0:X0,Y0:Y0,nx:nx,ny:ny,trafic:trafic,pieces:pieces,T:T,G:G,dom:dom,X:X,Y:Y,LO:LO,LA:LA,sel:state.pol==="idx" ? -1 : +state.pol};
}
// Concentrations krigées d'une heure, calculées par rangées (budget en ms) pour ne pas figer la page
function grilleTravail(cad,hk){ return {cad:cad,hk:hk,j:0,C:[null,null,null,null,null],has:[false,false,false,false,false],U:null,fini:false}; }
function grilleAvance(w,budget){
  var cad = w.cad, nx = cad.nx, ny = cad.ny, N = nx*ny, hk = w.hk, t0 = performance.now(), gms = {};
  while(w.j<ny){
    for(var i=0;i<nx;i++){
      var o = w.j*nx+i, dm = cad.dom[o]; if(!dm) continue;
      for(var p=0;p<5;p++){
        if(cad.sel>=0 && p!==cad.sel) continue;
        var kk = p+dm, gm = gms[kk]; if(gm===undefined) gm = gms[kk] = geoModel(p,hk,dm); if(!gm) continue;
        if(!w.C[p]) w.C[p] = new Float32Array(N);
        w.C[p][o] = geoVal(gm,p,cad.X[o],cad.Y[o],cad.LO[o],cad.LA[o]); w.has[p] = true;
      }
    }
    w.j++;
    if(performance.now()-t0>budget) return false;
  }
  if(!w.fini) w.fini = true;
  return true;
}
var C_VIDE = new Float32Array(0);
function geoGrille(cad,C,has,hk){
  return {s:cad.s,X0:cad.X0,Y0:cad.Y0,nx:cad.nx,ny:cad.ny,T:cad.T,G:cad.G,C:C.map(function(a){ return a||C_VIDE; }),has:has,trafic:cad.trafic,hk:hk};
}
// Peint une grille et l'envoie à la carte ; rend l'histogramme des classes
function geoImage(g,pieces){
  var hist = geoPeindre(geoCanvas,g,pieces,geoF(g));
  geoPoser(g);
  return hist;
}
function geoPoser(g){                                                            // image du canevas fixe envoyée à la carte, au cadre de la grille
  var w = lonOf(g.X0*g.s), e2 = lonOf((g.X0+g.nx-1)*g.s), so = latOf(g.Y0*g.s), no = latOf((g.Y0+g.ny-1)*g.s);
  map.getSource("geo").updateImage({url:geoCanvas.toDataURL("image/png"),coordinates:[[w,no],[e2,no],[e2,so],[w,so]]});
  map.setLayoutProperty("geo","visibility",ANIM.canvas || CMP.vis ? "none" : "visible");      // pendant la lecture ou la comparaison, c'est le canevas « geoA » qui s'affiche
  if(CMP.on && !g.jour) cmpApres();
}
// Heure locale d'un territoire d'outre-mer pour une clé horaire de Paris (« AAAA/MM/JJ HH ») : passage par le temps universel
function heureLocaleTxt(hk,dom){
  var dec = DEC_DROM[dom], m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2})/.exec(hk||""); if(dec==null || !m) return "";
  var t = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]); for(var k=0;k<2;k++){ var c = cleParis(new Date(t).toISOString().slice(0,13).replace("T"," "),0); var d = Date.UTC(+c.slice(0,4),+c.slice(5,7)-1,+c.slice(8,10),+c.slice(11,13))-Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]); t -= d; }
  var l = new Date(t+dec*36e5); return l.getUTCHours()+" h"+(l.getUTCDate()!==+m[3] ? " le "+String(l.getUTCDate()).padStart(2,"0")+"/"+String(l.getUTCMonth()+1).padStart(2,"0") : "");
}
/* Journal de la tâche GitHub (suivi/journal.json) : lu au plus toutes les 10 minutes, seulement quand la copie des mesures a plus de 3 h */
var JOURNAL_COPIE = null, JOURNAL_LU = 0;
function journalCopie(){
  if(Date.now()-JOURNAL_LU < 6e5) return; JOURNAL_LU = Date.now();
  fetch(SUIVI_URL+"journal.json",{cache:"no-store"}).then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){ if(j && j.length){ JOURNAL_COPIE = j; geoStatus(); } }).catch(function(){});
}
function echecsLcsqa(){                                   // dernier passage, et premier échec de la série en cours pour la lecture du LCSQA
  var j = JOURNAL_COPIE || (PERF && PERF.journal); if(!j || !j.length) return null;
  var dern = j[j.length-1], debut = null, n = 0;
  for(var i = j.length-1; i>=0; i--){ if(j[i].lcsqa==="success") break; if(j[i].lcsqa){ debut = j[i].t; n++; } }
  return {dern:dern.t, ok:dern.lcsqa==="success", debut:debut, n:n};
}
function geoHeureTxt(h0){ var hk = h0||geoHour(); if(hk && GEO.prevApres && estPrev(hk)) return frDate(hk.slice(0,10).replace(/\//g,"-"))+" (indice journalier)";
  return hk ? frDate(hk.slice(0,10).replace(/\//g,"-"))+" à "+hk.slice(11,13)+" h" : "—"; }
function geoStatus(){ setTimeout(statutVue,0); geoStatus0(); staMaj(); expoMaj(); lieuxMaj(); trajetMaj(); }
function geoStatus0(){
  var el = document.getElementById("geoStatus"); if(!el || !GEO.stations) return;
  var hk = geoHour(), pr = estPrev(hk), n = (pr ? GEO.prevSt : GEO.stations).filter(function(s){ return s.h[hk]; }).length, fin = mesuresFin(), t = "";
  var hm = function(x){ return x.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).replace(":"," h "); };
  if(GEO.sim) t = "<b style='color:#ffb469'>Stations fictives.</b> "+(!GEO.meas ? "Mesures horaires non lues" : "Coordonnées des stations non lues")+" : cliquez sur « Lire Geod'air ».";
  else{
    var cm = GEO.copieMaj ? new Date(GEO.copieMaj) : null, vieux = cm && !isNaN(cm) && Date.now()-cm>3*36e5;
    // Copie de plus de 3 h : le journal de la tâche GitHub dit si elle tourne encore et depuis quand la lecture du LCSQA échoue
    var ech = vieux ? echecsLcsqa() : null; if(vieux) journalCopie();
    var alerte = !vieux ? "" : ech && !ech.ok && ech.debut ? "LCSQA en échec depuis "+hm(new Date(ech.debut))
      : ech && Date.now()-new Date(ech.dern) > 36e5 ? "copie arrêtée depuis "+hm(new Date(ech.dern)) : "plus de 3 h";
    var fx = pr ? (GEO.prevFin || fin) : fin;                                      // prévision : dernière heure mesurée dont elle part
    t = (GEO.rejeu ? "<b style='color:var(--accent)'>Rejeu du "+frDate(GEO.rejeu.jour)+"</b> · " : "")+(jourActif() ? jourStatut() : (pr ? "<b style='color:var(--accent)'>Prévision"+(GEO.prevApres ? " pour après-demain</b> (indice journalier, expérimental)" : GEO.prevDemain ? " pour demain</b> (expérimentale)" : "</b>")+" · " : "")+"<b>"+n+" stations"+(pr ? " prévues" : "")+"</b>"+(fx ? (pr ? " · à partir des mesures jusqu'à " : " · mesures jusqu'à ")+(nuitActive() ? "hier " : "")+fx.slice(11,13)+" h" : "")+(cm && !isNaN(cm) ? " · copie de "+hm(cm)+(alerte ? " <b style='color:#ffb469'>("+alerte+")</b>" : "") : ""));
    var ax = pr || jourActif() ? [] : atypListe(hk);                                                // valeurs atypiques écartées à l'heure affichée
    if(ax.length) t += "<br>⚠ "+(ax.length===1 ? "Valeur atypique écartée de la carte : "+POL[ax[0].p][1]+" à "+esc(ax[0].s.nom)
      : ax.length+" valeurs atypiques écartées de la carte : "+ax.slice(0,3).map(function(x){ return POL[x.p][1]+" à "+esc(x.s.nom); }).join(", ")+(ax.length>3 ? "…" : ""))+" (détail dans la fiche de la station)";
    var oz = PREVH && !GEO.prevDemain && !GEO.prevApres ? prevhOzone() : [];
    if(oz.length) t += "<br><b style='color:#ffb469'>Ozone : dépassement de 130 µg/m³ probable aujourd'hui à "+oz.length+" station"+(oz.length>1?"s":"")+"</b>";
    if(Object.keys(PREV).length){ var dv = PREV[Object.keys(PREV)[0]].date, jr = hk ? hk.slice(0,10).replace(/\//g,"-") : ""; if(dv && jr && dv!==jr) t += " · <b style='color:#ffb469'>Prev'air du "+frDate(dv).slice(0,5)+"</b>"; }
  }
  if(GEO.vide) t += "<br><b style='color:#ffb469'>"+(estPrev(geoHour()) ? "Pas de prévision outre-mer." : "Aucune mesure de fond disponible sur le territoire affiché.")+"</b>";
  if(GEO.msg) t += "<br><b style='color:#ffb469'>"+esc(GEO.msg)+"</b>";
  if(GEO.msg && GEO.msgDetail && GEO.msgDetail.length) t += "<br><small class='muted'>"+GEO.msgDetail.map(esc).join("<br>")+"</small>";
  // Depuis le 6 décembre, plus de détails repliés sous la ligne d'état (source, stations écartées, validation croisée,
  // Prev'air, relecture) : ces informations restent dans les onglets Évaluation et Sources.
  el.innerHTML = t;
  annonceVue();
}
function fr1(v){ return (Math.round(v*10)/10).toLocaleString("fr-FR"); }
