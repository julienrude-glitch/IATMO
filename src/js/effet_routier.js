/* src/js/effet_routier.js */
/* ================= Effet routier modulé : bâti, trafic, vent, pluie =================
   Le rapport fixe proximité trafic / fond urbain R (1,9 ; 1,3 ; 1,3) devient
       1 + (R − 1) · T̂ · f_bâti(x) · f_trafic(h) · f_vent(h) · f_pluie(h)
   Bâti : réel (Plan IGN, emprise et hauteur des bâtiments). Vent et pluie : réels (AROME de Météo-France, copie GitHub, aujourd'hui et demain en métropole et dans les DROM ; Open-Meteo au-delà et en secours).
   Trafic : profil horaire type, faute de comptages lisibles depuis un navigateur. Coefficients non calés. */
var BATI = {ok:false,n:0,key:"",version:0};
var batiCanvas = document.createElement("canvas"), bati2Canvas = document.createElement("canvas");
function batiUpdate(){
  var z = map.getZoom(), b = map.getBounds(), kc = Math.cos(map.getCenter().lat*Math.PI/180);
  var mpp = 2*Math.PI*R/(512*Math.pow(2,z)), c = 4*mpp;                       // une cellule pour quatre pixels d'écran
  var p2 = Math.pow(2,Math.ceil(Math.log(c)/Math.LN2)); c = p2;
  var X0 = Math.floor(mx(b.getWest())/c)-8, X1 = Math.ceil(mx(b.getEast())/c)+8, Y0 = Math.floor(my(b.getSouth())/c)-8, Y1 = Math.ceil(my(b.getNorth())/c)+8;
  var feats = []; if(z>=12){ try{ feats = map.querySourceFeatures("plan",{sourceLayer:"bati_surf"}); }catch(e){ feats = []; } }
  var key = [c,X0,X1,Y0,Y1,feats.length].join("|");
  if(key===BATI.key) return;
  BATI.key = key; BATI.version++; BATI.n = feats.length; BATI.ok = feats.length>0;
  // Aux petites échelles, les tuiles du Plan IGN ne livrent qu'une partie des bâtiments : on ne s'en sert qu'au-delà du zoom 15
  // ou si la densité lue est plausible (au moins 20 bâtiments par km² de vue) ; sinon le bâti reste neutre et le modèle de rue attend.
  var km2 = Math.max(1e-3,(b.getEast()-b.getWest())*111.32*kc*(b.getNorth()-b.getSouth())*110.57);
  BATI.dens = feats.length/km2; BATI.lu = BATI.ok && (z>=15 || BATI.dens>=20);
  if(!BATI.ok){ BATI.K = null; return; }
  var W = X1-X0, H = Y1-Y0; batiCanvas.width = W; batiCanvas.height = H;
  bati2Canvas.width = W; bati2Canvas.height = H;
  var ctx = batiCanvas.getContext("2d",{willReadFrequently:true}); ctx.clearRect(0,0,W,H); ctx.fillStyle = "#000";
  var ctx2 = bati2Canvas.getContext("2d",{willReadFrequently:true}); ctx2.clearRect(0,0,W,H); ctx2.fillStyle = "#000";   // emprise seule
  feats.forEach(function(f){
    var h = +f.properties.hauteur; if(!(h>0)) h = 6;                           // hauteur absente : un étage et demi
    var polys = f.geometry.type==="Polygon" ? [f.geometry.coordinates] : f.geometry.type==="MultiPolygon" ? f.geometry.coordinates : [];
    ctx.globalAlpha = Math.min(1,h/60);                                        // transparence = hauteur : le canal alpha cumule emprise × hauteur
    polys.forEach(function(pl){ ctx.beginPath(); ctx2.beginPath();
      pl.forEach(function(r){ for(var i=0;i<r.length;i++){ var x = mx(r[i][0])/c-X0, y = H-(my(r[i][1])/c-Y0); if(i){ ctx.lineTo(x,y); ctx2.lineTo(x,y); } else { ctx.moveTo(x,y); ctx2.moveTo(x,y); } } ctx.closePath(); ctx2.closePath(); });
      ctx.fill("evenodd"); ctx2.fill("evenodd"); });
  });
  var d = ctx.getImageData(0,0,W,H).data, d2 = ctx2.getImageData(0,0,W,H).data, S = new Float64Array((W+1)*(H+1)), S2 = new Float64Array((W+1)*(H+1)), x, y;
  for(y=0;y<H;y++){ var run = 0, run2 = 0; for(x=0;x<W;x++){ run += d[(y*W+x)*4+3]; run2 += d2[(y*W+x)*4+3]; S[(y+1)*(W+1)+x+1] = S[y*(W+1)+x+1]+run; S2[(y+1)*(W+1)+x+1] = S2[y*(W+1)+x+1]+run2; } }   // images intégrales
  var r = Math.max(1,Math.round(75/(c*kc))), K = new Float32Array(W*H), LB = new Float32Array(W*H);   // moyennes dans un carré d'environ 150 m de côté
  for(y=0;y<H;y++) for(x=0;x<W;x++){
    var x0 = Math.max(0,x-r), x1 = Math.min(W,x+r+1), y0 = Math.max(0,y-r), y1 = Math.min(H,y+r+1), ar = (x1-x0)*(y1-y0)*255;
    K[y*W+x] = (S[y1*(W+1)+x1]-S[y0*(W+1)+x1]-S[y1*(W+1)+x0]+S[y0*(W+1)+x0])/ar*6;   // K = part bâtie × hauteur moyenne / 10 m
    LB[y*W+x] = (S2[y1*(W+1)+x1]-S2[y0*(W+1)+x1]-S2[y1*(W+1)+x0]+S2[y0*(W+1)+x0])/ar;  // part bâtie
  }
  BATI.K = K; BATI.L = LB; BATI.c = c; BATI.X0 = X0; BATI.Y0 = Y0; BATI.W = W; BATI.H = H;
}
// Indice de bâti K au point (coordonnées Mercator) ; null si le bâti n'est pas lu à cet endroit
function batiK(x,y){
  if(!BATI.ok || !BATI.lu || !BATI.K) return null;
  var i = Math.floor(x/BATI.c)-BATI.X0, j = BATI.H-1-(Math.floor(y/BATI.c)-BATI.Y0);
  if(i<0 || j<0 || i>=BATI.W || j>=BATI.H) return null;
  return BATI.K[j*BATI.W+i];
}
function batiL(x,y){
  if(!BATI.ok || !BATI.L) return null;
  var i = Math.floor(x/BATI.c)-BATI.X0, j = BATI.H-1-(Math.floor(y/BATI.c)-BATI.Y0);
  return (i<0 || j<0 || i>=BATI.W || j>=BATI.H) ? null : BATI.L[j*BATI.W+i];
}

/* ---------- Modèle de rue simplifié, agglomérations de la liste « Aller à » ----------
   Ce n'est pas GRAL : ni champ de vent calculé, ni particules lagrangiennes, ni émissions. C'est un facteur géométrique inspiré
   des modèles de rue canyon (type OSPM), calculé à partir du bâti réel et du vent réel.
     A      = hauteur moyenne du bâti / largeur de rue estimée            (rapport d'aspect, plafonné à 1)
     f_rue  = (0,75 + 0,75·A) · [1 + 0,3·A·(2·|sin θ| − 1)] · [1 + 0,25·A·|sin θ|·c]
     θ      = angle entre le vent et l'axe de la rue ; c = +1 côté sous le vent du bâti amont, −1 côté opposé */
// Périmètres d'application : les agglomérations de la liste « Aller à ». Paris : ellipse approchant le boulevard périphérique, bois exclus ;
// ailleurs : disque centré sur la ville, de rayon approximatif couvrant le tissu urbain dense (km).
var PARIS = {nom:"Paris intra-muros",lon:2.3415,lat:48.8589,a:5.9,b:4.75};
var AGGLOS = [PARIS,{nom:"Lyon",lon:4.835,lat:45.758,a:7,b:7},{nom:"Marseille",lon:5.38,lat:43.3,a:8,b:8},{nom:"Toulouse",lon:1.444,lat:43.604,a:7,b:7},
  {nom:"Lille",lon:3.057,lat:50.629,a:7,b:7},{nom:"Strasbourg",lon:7.752,lat:48.573,a:5,b:5},{nom:"Bordeaux",lon:-0.579,lat:44.838,a:6,b:6},
  {nom:"Orléans",lon:1.909,lat:47.902,a:4,b:4},{nom:"Nantes",lon:-1.553,lat:47.218,a:6,b:6},{nom:"Rennes",lon:-1.678,lat:48.117,a:4.5,b:4.5},
  {nom:"Rouen",lon:1.099,lat:49.443,a:4.5,b:4.5},{nom:"Dijon",lon:5.041,lat:47.322,a:4,b:4},{nom:"Ajaccio",lon:8.737,lat:41.919,a:2.5,b:2.5}];
function dansAgglo(x,y){
  var lon = lonOf(x), lat = latOf(y);
  for(var i=0;i<AGGLOS.length;i++){ var g = AGGLOS[i];
    if(Math.abs(lat-g.lat)>0.12 || Math.abs(lon-g.lon)>0.18) continue;
    var dx = (lon-g.lon)*111.32*Math.cos(g.lat*Math.PI/180)/g.a, dy = (lat-g.lat)*110.57/g.b;
    if(dx*dx+dy*dy<=1) return g.nom; }
  return null;
}
function aspect(K,lam){
  if(K==null || lam==null || lam<0.02) return 0;
  var Hm = 10*K/lam, Wr = 15+60*(1-Math.min(1,lam/0.6));                       // largeur de rue estimée : 15 m en tissu dense, 75 m en terrain ouvert
  return Math.min(1,Hm/Wr);
}
// Facteur local : modèle de rue dans Paris, indice de bâti ailleurs. G : géométrie de l'axe le plus proche (direction, normale), o : indice du nœud
function locale(x,y,G,o){
  var K = batiK(x,y), r = {K:K,fb:fBati(K),rue:false,tr:(G && G.tr && o!=null && G.tr[o]>0) ? G.tr[o] : 1,ac:assimAt(x,y)}, ag = dansAgglo(x,y);
  if(!ag) return r;
  if(K==null){ r.agAttente = true; r.ag0 = ag; return r; }                                   // agglomération, mais bâtiments non lus à ce zoom
  var A = aspect(K,batiL(x,y)), f = fConf(A), d = DYN;
  r.rue = true; r.A = A; r.ag = ag;
  var dl = d.dir;
  if(d.mode==="heure"){ var aw = aromeAt(lonOf(x),latOf(y),d.h,d.iso); if(aw) dl = aw.d; }   // direction locale du vent AROME (aujourd'hui, demain, DROM)
  if(d.mode==="heure" && dl!=null && G && o!=null && (G[4*o] || G[4*o+1])){
    var wx = Math.sin(dl*Math.PI/180), wy = Math.cos(dl*Math.PI/180);          // vecteur unitaire vers l'origine du vent
    var sn = Math.abs(G[4*o]*wy-G[4*o+1]*wx), cote = G[4*o+2]*wx+G[4*o+3]*wy;  // |sin θ| ; côté du point par rapport à l'axe
    r.sin = sn; r.cote = cote>0.15 ? 1 : cote<-0.15 ? -1 : 0;
    f *= (1+0.3*A*(2*sn-1))*(1+0.25*A*sn*r.cote);
  }
  r.fb = f; return r;
}
// Géométrie de l'axe le plus proche d'un nœud : direction unitaire de l'axe, puis vecteur unitaire de l'axe vers le nœud
function geomAxe(px,py,sg,G,o){
  var dx = sg[2]-sg[0], dy = sg[3]-sg[1], l2 = dx*dx+dy*dy, t = l2 ? ((px-sg[0])*dx+(py-sg[1])*dy)/l2 : 0, l = Math.sqrt(l2)||1;
  t = Math.max(0,Math.min(1,t)); var nx = px-(sg[0]+t*dx), ny = py-(sg[1]+t*dy), ln = Math.sqrt(nx*nx+ny*ny)||1;
  G[4*o] = dx/l; G[4*o+1] = dy/l; G[4*o+2] = nx/ln; G[4*o+3] = ny/ln;
}
// Confinement : f = (1 + c·A) / (1 + c/3), A = indice de confinement (0 en terrain ouvert, 1 pour une rue aussi haute que large).
// c = 1 redonne l'ancienne formule 0,75 + 0,75·A ; c est calé chaque jour sur les stations trafic documentées (calageFiches).
function fConf(A){ var c = CALF.c; return (1+c*A)/(1+c/3); }
function fBati(K){ return K==null ? 1 : fConf(Math.min(1,K/0.8)); }       // 1 pour un tissu urbain moyen

/* ================= Calage de l'effet routier sur les couples de stations trafic / fond =================
   Chaque station trafic urbaine est appariée aux stations de fond urbaines ou périurbaines situées à moins de 10 km (trois au plus).
   R_p     = somme des concentrations trafic / somme des concentrations de fond appariées, sur les heures lues
   g_p(h)  = (R_p(h) − 1) / (R_p − 1) : profil horaire observé de la part routière (remplace le profil type de trafic)
   a       = exposant du vent, ajusté sur le NO₂ par classes de vitesse (vent AROME aux stations trafic) */
var CAL = {ok:false,R:[null,null,null,null,null],D:[null,null,null,null,null],g:[{},{},{},{},{}],n:[0,0,0,0,0],a:null,unat:{},pairs:[]};
// Référence sans mesures du jour ni historique : NO₂, 77 couples, lundi 16/11/2026 de 0 h à 10 h. Incrément moyen trafic − fond
// 8,8 µg/m³ ; profil horaire de l'incrément g(h) = Δ(h) / Δ
var CAL_REF = {D:8.8,g:[null,0.33,0.32,0.37,0.55,0.88,1.34,1.55,1.61,1.33,1.40,1.39]};   // indice = heure de Paris (fichier en TU + 1 h)
function calage(){
  CAL = {ok:false,R:[null,null,null,null,null],D:[null,null,null,null,null],g:[{},{},{},{},{}],n:[0,0,0,0,0],a:null,unat:{},pairs:[],key:""};
  if(GEO.sim || !GEO.traf || !GEO.stations) return;
  var fonds = GEO.stations.filter(function(s){ return norm(s.type).indexOf("urbain")>=0; }), pairs = [];
  Object.keys(GEO.traf).forEach(function(code){
    var t = GEO.traf[code], dom = domaine(t.lon,t.lat); if(!dom) return;
    var x = kmX(dom,t.lon), y = kmY(dom,t.lat);
    var near = fonds.filter(function(f){ return f.dom===dom; }).map(function(f){ return {f:f,d:Math.sqrt((f.x-x)*(f.x-x)+(f.y-y)*(f.y-y))}; })
      .filter(function(a){ return a.d<=10; }).sort(function(a,b){ return a.d-b.d; }).slice(0,3).map(function(a){ return a.f; });
    if(near.length) pairs.push({code:code,t:t,near:near});
  });
  CAL.pairs = pairs;
  [0,2,3].forEach(function(p){
    var H = {}, sT = 0, sF = 0, n = 0, used = {};
    pairs.forEach(function(pr,i){ Object.keys(pr.t.h).forEach(function(hk){
      var v = pr.t.h[hk][p]; if(v==null) return;
      var fv = pr.near.map(function(f){ return f.h[hk] && !ecarteKrig(f,p) ? f.h[hk][p] : null; }).filter(function(a){ return a!=null; }); if(!fv.length) return;   // fond de référence : sans les stations écartées
      var fb = fv.reduce(function(a,b){return a+b;},0)/fv.length, o = H[hk] || (H[hk] = {T:0,F:0,n:0});
      o.T += v; o.F += fb; o.n++; sT += v; sF += fb; n++; used[i] = 1;
    }); });
    CAL.n[p] = Object.keys(used).length; CAL["nh"+p] = n;
    if(n<60 || sF<=0) return;
    var Rm = sT/sF, Dm = (sT-sF)/n; CAL["brut"+p] = Rm; CAL.R[p] = Math.max(1,Math.min(3,Rm)); CAL.D[p] = Math.max(0,Dm);
    // profil horaire de l'incrément : g(h) = Δ(h) / Δ
    if(Dm>0.2) Object.keys(H).forEach(function(hk){ var o = H[hk]; if(o.n>=15) CAL.g[p][hk] = Math.max(0.2,Math.min(2.5,((o.T-o.F)/o.n)/Dm)); });
    CAL.ok = true;
  });
  if(CAL.ok) calageVent();
  calageFiches();
}
/* ================= Calage sur les stations trafic documentées (dossiers stations) =================
   Pour chaque station trafic dont le dossier est intégré (FICHES) : incrément observé du NO₂, Δ = moyenne sur les heures du jour de
   (trafic − moyenne des stations de fond appariées), avec 6 heures au moins. Modèle : Δ = D · (Q / 30 000)^a · (1 + c·A) / (1 + c/3),
   Q = TMJA, A = hauteur / largeur de la rue (0 en terrain ouvert, 1/3 si inconnu). a et c par recherche sur une grille, D par moindres carrés.
   Comparaison par validation croisée (station retirée) avec un incrément constant et avec l'ancien modèle (a = 1, c = 1).
   Les valeurs calées remplacent la référence si elles font mieux que le modèle proportionnel ; sinon la référence des 17 et 18/11 est gardée. */
var FICHES = {"FR03044":{"nom":"Marseille Plombières 2","tmja":94000,"pl":3.2,"largeur":40,"hauteur":10,"A":0.25,"canyon":false,"dbord":4,"dbat":2,"ouvert":false,"source":"03044_MarseillePlombieres2_18032024.xls"},"FR04012":{"nom":"Paris Place Victor Basch","tmja":null,"pl":null,"largeur":30,"hauteur":21,"A":0.7,"canyon":false,"dbord":1,"dbat":25,"ouvert":false,"source":"04012_Basch_im_lcsqa_021aa_fichier_descriptif_station_20251024.xlsx"},"FR04031":{"nom":"Paris Champs-Élysées","tmja":22695,"pl":0,"largeur":26,"hauteur":null,"A":null,"canyon":false,"dbord":1.9,"dbat":90,"ouvert":false,"source":"04031_Elysées_im_lcsqa_021aa_fichier_descriptif_station_20230623.xlsx"},"FR04071":{"nom":"Paris Rue Bonaparte","tmja":9100,"pl":null,"largeur":11,"hauteur":20,"A":1.5,"canyon":true,"dbord":0.5,"dbat":1,"ouvert":false,"source":"04071_Bonaparte_im_lcsqa_021aa_fichier_descriptif_station_20240202.xlsx"},"FR04118":{"nom":"Paris Place de l'Opéra","tmja":52351,"pl":null,"largeur":45,"hauteur":20,"A":0.44,"canyon":false,"dbord":0.5,"dbat":null,"ouvert":false,"source":"04118_Place_de_l_Opéra_im_lcsqa_021aa_fichier_descriptif_station_20240624.xlsx"},"FR04131":{"nom":"Paris Boulevard Haussmann","tmja":34447,"pl":null,"largeur":20,"hauteur":20,"A":1.0,"canyon":true,"dbord":1.8,"dbat":null,"ouvert":false,"source":"04131_fichier_type_descriptif_station_Haussmann_29092021.xlsx"},"FR04141":{"nom":"Paris Quai des Célestins","tmja":34060,"pl":null,"largeur":12,"hauteur":10,"A":0.83,"canyon":false,"dbord":null,"dbat":null,"ouvert":false,"source":"04141_celestins_im_lcsqa_021aa_fichier_descriptif_station_20251025.xlsx"},"FR12054":{"nom":"Toulouse Route d'Albi","tmja":28494,"pl":null,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":3.2,"dbat":null,"ouvert":true,"source":"12054_fichier type descriptif station_Tlse Route Albi_02092025.xls"},"FR12085":{"nom":"Toulouse Port de l'Embouchure","tmja":110253,"pl":null,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":8,"dbat":null,"ouvert":true,"source":"12085_fchier type descriptif station_Embouchure_01092025.xlsx"},"FR16034":{"nom":"Strasbourg Clemenceau","tmja":29000,"pl":null,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":4,"dbat":null,"ouvert":true,"source":"16034_03032026.xlsx"},"FR16215":{"nom":"Strasbourg A35 Remparts","tmja":163592,"pl":8.4,"largeur":30,"hauteur":null,"A":0.0,"canyon":false,"dbord":6,"dbat":130,"ouvert":true,"source":"16215_03032026.xls"},"FR19002":{"nom":"Rennes Laennec","tmja":14058,"pl":1.7,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":3.46,"dbat":0.95,"ouvert":false,"source":"19002_fichier_descriptif_station_Laennec_030426.xlsx"},"FR19007":{"nom":"Rennes Les Halles","tmja":16028,"pl":1.9,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":4.3,"dbat":0.5,"ouvert":false,"source":"19007_Fichier descriptif station_Les Halles_030426.xlsx"},"FR20013":{"nom":"A7 Sud Lyonnais","tmja":103718,"pl":7.5,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":5,"dbat":42,"ouvert":true,"source":"20013_fichier_descriptif_station_A7SudLyonnais_13092024_V12.xlsx"},"FR20069":{"nom":"Lyon Périphérique","tmja":131493,"pl":4.7,"largeur":40,"hauteur":10,"A":0.25,"canyon":false,"dbord":8,"dbat":10,"ouvert":false,"source":"20069_fichier_descriptif_station_LyonPeripherique_04092024_V12.xlsx"},"FR20070":{"nom":"Lyon Trafic Jaurès","tmja":8429,"pl":1.8,"largeur":25,"hauteur":25,"A":1.0,"canyon":false,"dbord":9,"dbat":19,"ouvert":false,"source":"20070_fichier_descriptif_station_LyonTraficJaures_18072024_V12.xlsx"},"FR23251":{"nom":"Nantes Frères Goncourt","tmja":22392,"pl":2.3,"largeur":19,"hauteur":9,"A":0.47,"canyon":false,"dbord":1,"dbat":4,"ouvert":false,"source":"23251_Fichier descriptif station_Frères Goncourt_15052006.xlsm"},"FR26094":{"nom":"Dijon Ardennes","tmja":30465,"pl":8.8,"largeur":32,"hauteur":5,"A":0.16,"canyon":false,"dbord":6,"dbat":45,"ouvert":false,"source":"26094_fichier descriptif station_Ardennes_03052024.xls"},"FR31045":{"nom":"Bordeaux Gautier","tmja":39912,"pl":5.0,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":3,"dbat":2,"ouvert":true,"source":"31045_fichier_descriptif_station_Gautier_31082023.xls"},"FR31057":{"nom":"Floirac Branne","tmja":28021,"pl":5.4,"largeur":20,"hauteur":0,"A":0.0,"canyon":false,"dbord":5,"dbat":29,"ouvert":true,"source":"31057_Fiche_descriptif_station_Floirac-Branne.xlsx"},"FR34013":{"nom":"Orléans Gambetta","tmja":45410,"pl":2.0,"largeur":11,"hauteur":10,"A":0.91,"canyon":false,"dbord":4,"dbat":12,"ouvert":false,"source":"34013_fichier descriptif station_Gambetta_08122025.xlsx"},"FR50064":{"nom":"Toulouse Arcole","tmja":24608,"pl":3.0,"largeur":36,"hauteur":25,"A":0.69,"canyon":false,"dbord":1,"dbat":10,"ouvert":false,"source":"50064_Ficher descriptif station_Toulouse Arcole_02072025.xlsx"},"FR25053":{"nom":"Rouen Quai de Paris","tmja":78840,"pl":null,"largeur":9,"hauteur":13.3,"A":1.48,"canyon":false,"dbord":1,"dbat":22,"ouvert":false,"source":"FR25053_fiche_station_Rouen_QuaideParis_19-02-2025.xlsx"},"FR41073":{"nom":"Ajaccio Napoléon","tmja":12978,"pl":0.8,"largeur":10,"hauteur":15,"A":1.5,"canyon":false,"dbord":1,"dbat":5,"ouvert":false,"source":"FR41073_231_im_lcsqa_021aa_fichier_descriptif_station_V12_AJACCIO NAPOLEON_09092025_exFR41064.xls"},"FR04058":{"nom":"Saint-Denis Autoroute A1","tmja":null,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":2,"dbat":20,"ouvert":false,"source":"04058_Autoroute_A1_im_lcsqa_021aa_fichier_descriptif_station_20240202.xlsx","note":"TMJA déclaré 20 253 (source CG93-DVD), largeur et hauteur 10 m : incohérents avec une autoroute à 2 × 3 voies (20 à 24 m) ; à confirmer par Airparif"},"FR04329":{"nom":"Paris Boulevard périphérique Est","tmja":242370,"pl":null,"largeur":32.5,"hauteur":null,"A":null,"canyon":false,"dbord":5,"dbat":null,"ouvert":false,"source":"04329_BP_EST_im_lcsqa_021aa_fichier_descriptif_station_20230629.xlsx"},"FR07053":{"nom":"Clermont-Ferrand Édouard Michelin","tmja":14151,"pl":4.9,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":2.3,"dbat":16,"ouvert":false,"source":"07053_fichier_descriptif_station_EdouardMichelin_15112024_V12.xlsx"},"FR15046":{"nom":"Grenoble Boulevards","tmja":20436,"pl":5.6,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":1,"dbat":8.7,"ouvert":false,"source":"15046_fichier_descriptif_station_Grenoble_Boulevard_12072024_V12.xlsx"},"FR15053":{"nom":"Eybens Rocade Sud","tmja":85859,"pl":5,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":9,"dbat":34,"ouvert":true,"source":"15053_fichier_descriptif_station_RocadeSud_Eybens_11122024_V12.xlsx"},"FR19037":{"nom":"Lorient Boulevard de Normandie","tmja":12060,"pl":5.8,"largeur":17.5,"hauteur":17.5,"A":1.0,"canyon":false,"dbord":6,"dbat":6.8,"ouvert":false,"source":"19037_Fichier descriptif station_Air Breizh_Lorient-Normandie_291222.xlsx"},"FR23242":{"nom":"Angers Boulevard du Roi René","tmja":24099,"pl":6.6,"largeur":34.5,"hauteur":14,"A":0.41,"canyon":false,"dbord":3,"dbat":7,"ouvert":false,"source":"23242_Fichier descriptif station_Roi René-11042022_2.xlsx"},"FR23252":{"nom":"Laval La Paix","tmja":12000,"pl":null,"largeur":19.5,"hauteur":15.8,"A":0.81,"canyon":false,"dbord":1,"dbat":7.5,"ouvert":false,"source":"23252_Fichier descriptif station_Air PL_La_Paix_24102023.xlsx"},"FR27011":{"nom":"A7 Salaise Ouest","tmja":71138,"pl":17,"largeur":25,"hauteur":10,"A":0.0,"canyon":false,"dbord":8,"dbat":30,"ouvert":true,"source":"27011_fichier_descriptif_station_A7SalaiseOuest_26032025_V12.xlsx"},"FR29441":{"nom":"Saint-Étienne Boulevard urbain","tmja":17640,"pl":3.7,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":8,"dbat":6,"ouvert":false,"source":"29441_fichier_descriptif_station_ST_Etienne_Bd_Urbain_02082024_V12.xlsx"},"FR33105":{"nom":"Chambéry Trafic","tmja":12261,"pl":1.9,"largeur":15,"hauteur":15,"A":1.0,"canyon":false,"dbord":8,"dbat":8,"ouvert":false,"source":"33105_fichier_descriptif_station_Chambery_Trafic_18072024_V12.xlsx"},"FR33203":{"nom":"Annecy Rocade","tmja":39886,"pl":2.1,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":7.3,"dbat":13,"ouvert":false,"source":"33203_fichier_descriptif_station_AnnecyRocade_08072024_V12.xlsx"},"FR33232":{"nom":"Chamonix Les Bossons","tmja":19760,"pl":10.3,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":6,"dbat":35,"ouvert":true,"source":"33232_fichier_descriptif_station_Bossons_23052025_V12.xlsx"},"FR36032":{"nom":"A7 Valence Est","tmja":64254,"pl":20.7,"largeur":24,"hauteur":0,"A":0.0,"canyon":false,"dbord":8,"dbat":50,"ouvert":true,"source":"36032_fichier_descriptif_station_Air RA_A7ValenceEst_29032024_V12.xlsx"},"FR39010":{"nom":"Martinique Concorde","tmja":70000,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":6,"dbat":null,"ouvert":false,"source":"39010_Fichier descriptif station_Madininair_Concorde_05102017.xls"},"FR39011":{"nom":"Martinique Renéville","tmja":92000,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":9,"dbat":null,"ouvert":false,"source":"39011_Fichier descriptif station_Madininair_Réneville_07072016.xls"},"FR03068":{"nom":"Toulon Foch","tmja":35400,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":3,"dbat":null,"ouvert":false,"source":"IM027aa_03068_Atmo Sud_Toulon Foch_08112018.xls"},"FR05089":{"nom":"Le Havre Lafaurie","tmja":4984,"pl":3.4,"largeur":8,"hauteur":8.5,"A":1.06,"canyon":false,"dbord":1,"dbat":9,"ouvert":false,"source":"IM027aa_05089_Atmo Normandie_Le_Havre_Lafaurie P_29092020.xlsx"},"FR09106":{"nom":"Angoulême Gambetta","tmja":7917,"pl":5.6,"largeur":10,"hauteur":10,"A":1.0,"canyon":true,"dbord":2,"dbat":0.7,"ouvert":false,"source":"IM027aa_09106_Atmo Nouvelle Aquitaine_Gambetta_16032021.xlsx"},"FR09402":{"nom":"Poitiers Libération","tmja":23700,"pl":null,"largeur":9,"hauteur":10,"A":1.11,"canyon":false,"dbord":1,"dbat":null,"ouvert":false,"source":"IM027aa_09402_Atmo Nouvelle Aquitaine_LIBERATION Poitiers Trafic_17032016.xls"},"FR11034":{"nom":"Roubaix Serres","tmja":42179,"pl":1.2,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":3,"dbat":null,"ouvert":false,"source":"IM027aa_11034_Atmo Hauts de France_Roubaix Serres_25052016.xls"},"FR24035":{"nom":"Nice Promenade des Anglais","tmja":65900,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":3.5,"dbat":null,"ouvert":false,"source":"IM027aa_24035_Atmo Sud_Nice Promenade des Anglais_08112018_0.xls"},"FR24038":{"nom":"Gap Jean Jaurès","tmja":27629,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":null,"dbat":null,"ouvert":false,"source":"IM027aa_24038_Atmo Sud_Gap Jaures_08112018_0.xls"},"FR31006":{"nom":"Mérignac","tmja":13188,"pl":5.3,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":2,"dbat":30,"ouvert":true,"source":"IM027aa_31006_Atmo Nouvelle Aquitaine_Merignac_07102020.xlsx","note":"giratoire : avenue de l'Yser 13 188 véh./j retenu, rue J. Curie 2 200"},"FR31017":{"nom":"Anglet","tmja":20000,"pl":9.6,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":10,"dbat":23,"ouvert":false,"source":"IM027aa_31017_Atmo Nouvelle Aquitaine_Anglet_22102020.xlsx"},"FR31039":{"nom":"Pau Tourasse","tmja":7410,"pl":5.4,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":2.5,"dbat":25,"ouvert":false,"source":"IM027aa_31039_Atmo Nouvelle Aquitaine_Pau_Tourasse_22102020.xlsx"},"FR35010":{"nom":"Limoges Aine","tmja":12470,"pl":6,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":4,"dbat":15,"ouvert":false,"source":"IM027aa_35010_Atmo Nouvelle Aquitaine_Aine_25022020.xls"},"FR38018":{"nom":"Le Port Centre pénitentiaire","tmja":null,"pl":null,"largeur":null,"hauteur":5,"A":null,"canyon":false,"dbord":null,"dbat":1,"ouvert":false,"source":"IM027aa_38018_Atmo Reunion_Centre Penitentiaire_12062020.xls","note":"station à environ 400 m de la RN1 (65 500 véh./j) : pas de trafic au droit de la station"},"FR38023":{"nom":"Saint-Pierre Boulevard Banks","tmja":52400,"pl":null,"largeur":15,"hauteur":6,"A":0.0,"canyon":false,"dbord":null,"dbat":110,"ouvert":true,"source":"IM027aa_38023_Atmo Reunion_Boulevard Bank_28092020.xls"},"FR38098":{"nom":"La Réunion Sarda Garriga","tmja":null,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":null,"dbat":null,"ouvert":false,"source":"IM027aa_38098_Atmo Reunion_Sardagarriga_27072017.xlsx","note":"station à environ 1 km de la RN1 : caractéristiques routières non concernées"},"FR41060":{"nom":"Bastia Fango","tmja":20000,"pl":null,"largeur":null,"hauteur":null,"A":0.0,"canyon":false,"dbord":7,"dbat":null,"ouvert":true,"source":"IM027aa_41060_Qualitair Corse_Bastia Fango_31102018.xls","note":"TMJA de 32 944 au tunnel ; estimation de l'AASQA au droit de la station retenue (environ 20 000)"},"FR34028":{"nom":"Tours Pompidou","tmja":14000,"pl":3,"largeur":15,"hauteur":10,"A":0.67,"canyon":false,"dbord":5,"dbat":27,"ouvert":false,"source":"fr34028_fichier-descriptif-station_pompidou.xlsx"},"FR34030":{"nom":"Bourges Baffier","tmja":9379,"pl":5.3,"largeur":5,"hauteur":7,"A":1.4,"canyon":false,"dbord":4,"dbat":20,"ouvert":false,"source":"fr34030_fichier-descriptif-station_bourges_baffier.xlsx","note":"largeur de 5 m tirée de la BD TOPO (chaussée) : le rapport H/L est probablement surestimé"},"FR34047":{"nom":"Saint-Rémy-sur-Avre","tmja":27804,"pl":18.4,"largeur":14,"hauteur":4,"A":0.29,"canyon":false,"dbord":3,"dbat":6,"ouvert":false,"source":"fr34047_fichier-descriptif-station_saint_remy_sur_avre.xlsx"},"FR34063":{"nom":"Blois Trafic","tmja":7260,"pl":5,"largeur":10,"hauteur":15,"A":1.5,"canyon":false,"dbord":3,"dbat":12,"ouvert":false,"source":"fr34063_fichier-descriptif-station_blois_trafic.xlsx"},"FR34064":{"nom":"Montargis Trafic","tmja":12500,"pl":null,"largeur":20,"hauteur":10,"A":0.5,"canyon":false,"dbord":6,"dbat":18,"ouvert":false,"source":"fr34064_fichier-descriptif-station_montargis_trafic.xlsx"},"FR03021":{"nom":"Aix-en-Provence Roy René","tmja":12478,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":null,"dbat":null,"ouvert":false,"source":"FR03021_Aix Roy Rene_17022025_vu fm.xls"},"FR03091":{"nom":"Avignon Rocade De Gaulle","tmja":65490,"pl":null,"largeur":50,"hauteur":null,"A":null,"canyon":false,"dbord":null,"dbat":null,"ouvert":false,"source":"FR03091_Avignon De Gaulle_28102022_vu fm.xls","note":"hauteur du bâti déclarée variable (1 à 6 étages) : non retenue"},"FR09305":{"nom":"Niort Tassigny","tmja":20150,"pl":6.5,"largeur":10,"hauteur":null,"A":null,"canyon":false,"dbord":4,"dbat":15,"ouvert":false,"source":"FR09305_Fiche_descriptif_station_Niort_Tassigny_vu fm.xlsx"},"FR14011":{"nom":"Reims Doumer","tmja":22790,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":5,"dbat":null,"ouvert":false,"source":"FR14011_03032026_vu fm.xls","note":"TMJA de la 2 × 2 voies (2019) ; boulevard Doumer : 4 289 véhicules par jour"},"FR16069":{"nom":"Mulhouse Briand","tmja":14900,"pl":null,"largeur":20,"hauteur":12,"A":0.6,"canyon":true,"dbord":3,"dbat":null,"ouvert":false,"source":"FR16069_03032026_vu fm.xls","note":"hauteur du bâti : 9 m côté station, 15 m en face ; moyenne retenue"},"FR21039":{"nom":"Cherbourg PMF","tmja":26452,"pl":null,"largeur":18,"hauteur":null,"A":null,"canyon":false,"dbord":2,"dbat":15,"ouvert":false,"source":"FR21039_fiche_station-Cherbourg-PMF_08-02-2023_vu fm.xlsx"},"FR21042":{"nom":"Caen Fleury","tmja":11924,"pl":3,"largeur":16.7,"hauteur":9.4,"A":0.56,"canyon":false,"dbord":1,"dbat":25,"ouvert":false,"source":"FR21042_fiche_station-Caen_Fleury_20012025_vu fm.xlsx"},"FR30036":{"nom":"Nancy Libération","tmja":20709,"pl":null,"largeur":null,"hauteur":null,"A":null,"canyon":false,"dbord":2,"dbat":null,"ouvert":false,"source":"FR30036_03032026_vu fm.xls"},"FR32001":{"nom":"Chalon-sur-Saône Centre","tmja":16120,"pl":null,"largeur":30.1,"hauteur":null,"A":0.0,"canyon":false,"dbord":9,"dbat":null,"ouvert":true,"source":"FR32001 - Chalon centre - 30012024_vu fm.xlsx","note":"pas de bâtiment à proximité (déclaré)"},"FR37040":{"nom":"Les Abymes RN1","tmja":82391,"pl":0.8,"largeur":23,"hauteur":6,"A":0.26,"canyon":false,"dbord":2.6,"dbat":23,"ouvert":false,"source":"FR37040_Abymes_RN1_26112020_vu fm.xlsx"},"FR50224":{"nom":"Perpignan Boulevard des Pyrénées","tmja":29376,"pl":6,"largeur":23,"hauteur":10,"A":0.43,"canyon":false,"dbord":1,"dbat":4,"ouvert":false,"source":"FR50224_Perpignan Pyrénées_02072025_vu fm.xlsx"},"FR50225":{"nom":"Montpellier Liberté","tmja":37626,"pl":2,"largeur":14,"hauteur":null,"A":null,"canyon":false,"dbord":1,"dbat":10,"ouvert":false,"source":"FR50225_Montpellier Liberté_24092025_vu fm.xls"},"FR50227":{"nom":"Montpellier Antigone","tmja":14953,"pl":7.3,"largeur":15,"hauteur":null,"A":null,"canyon":false,"dbord":2,"dbat":4,"ouvert":false,"source":"FR50227_Montpellier Antigone_24102023_vu fm.xls"},"FR50232":{"nom":"Nîmes Allende","tmja":46466,"pl":4,"largeur":14,"hauteur":5,"A":0.36,"canyon":false,"dbord":5,"dbat":28,"ouvert":false,"source":"FR50232_Nîmes_Allende_18062025_vu fm.xlsx"},"FR82001":{"nom":"Besançon Mégevand","tmja":810,"pl":29,"largeur":8,"hauteur":30,"A":3.75,"canyon":true,"dbord":2,"dbat":0,"ouvert":false,"source":"FR82001_fichier descriptif station_Mégevand_06052024_vu fm.xls","note":"TMJA de 810 véhicules par jour, rue à sens unique très fréquentée par les bus (29 % de poids lourds) ; hauteur de 30 m pour 8 m de largeur (H/L 3,75) : à confirmer"},"FR82020":{"nom":"Belfort Octroi","tmja":6658,"pl":6.3,"largeur":14,"hauteur":null,"A":null,"canyon":false,"dbord":5,"dbat":23,"ouvert":false,"source":"FR82020_fichier_descriptif_station_Belfort Octroi_17052024_vu fm.xls"},"FR01064":{"nom":"Metz Pont des Grilles","tmja":19590,"pl":null,"largeur":20,"hauteur":null,"A":0.0,"canyon":false,"dbord":4,"dbat":20,"ouvert":true,"source":"FR01064_Metz_Pont_des_Grilles_03032026_vu_fm.xls","note":"D603 en 2 × 2 voies (2 voies côté station, 3 en face, 20 m de large) ; TMJA de 2019 (le descriptif cite aussi 31 364 véhicules par jour, valeur plus ancienne) ; dispersion locale déclarée « terrain plat sans bâtiments ou arbres à proximité », premier bâtiment à 20 m au nord : site ouvert retenu"}};
var CALF_REF = {a:0.2,c:0,src:"référence des 17 et 18/11 (23 stations)"};
var CALF = {a:CALF_REF.a,c:CALF_REF.c,src:CALF_REF.src,n:0,pts:[],loo:null,cale:false};
function trEff(tr){ return Math.pow(Math.max(0.1,Math.min(10,tr)),CALF.a); }   // bornes : Bison Futé et Ville de Paris 0,3 à 3 (fixées à l'affectation), TMJA 0,1 à 10 (§ 4.7)
function calageFiches(){
  var pts = [];
  (CAL.pairs||[]).forEach(function(pr){
    var f = FICHES[pr.code]; if(!f || !f.tmja) return;
    var s = 0, n = 0;
    Object.keys(pr.t.h).forEach(function(hk){ var v = pr.t.h[hk][0]; if(v==null) return;
      var fv = pr.near.map(function(b){ return b.h[hk] ? b.h[hk][0] : null; }).filter(function(a){ return a!=null; }); if(!fv.length) return;
      s += v-fv.reduce(function(a,b){ return a+b; },0)/fv.length; n++; });
    if(n>=6) pts.push({code:pr.code, nom:f.nom, q:f.tmja, A:f.A!=null ? f.A : 1/3, Aconnu:f.A!=null, d:s/n, nh:n, lon:pr.t.lon, lat:pr.t.lat, f:f});
  });
  function pred(p,a,c){ return Math.pow(p.q/30000,a)*(1+c*p.A)/(1+c/3); }
  // Pour chaque couple (a, c), prédictions m calculées une fois, puis sommes N = Σ m·d, Q = Σ m², T = Σ d² sur toutes les stations.
  // Ajustement : D = N / Q, erreur T − N² / Q. Station i retirée : mêmes formules avec les sommes privées de son terme (validation
  // croisée exacte, sans refaire l'ajustement sur les n − 1 autres stations).
  function grilleSommes(grille){
    return grille.map(function(g){ var m = new Float64Array(pts.length), N = 0, Q = 0, T = 0;
      pts.forEach(function(p,j){ var v = pred(p,g[0],g[1]); m[j] = v; N += v*p.d; Q += v*v; T += p.d*p.d; });
      return {a:g[0], c:g[1], m:m, N:N, Q:Q, T:T}; });
  }
  function ajuste(S,i){                                                          // i : station retirée (ou −1)
    var best = null;
    S.forEach(function(s){ var N = s.N, Q = s.Q, T = s.T;
      if(i>=0){ var mi = s.m[i], di = pts[i].d; N -= mi*di; Q -= mi*mi; T -= di*di; }
      if(Q<=0) return; var e = T-N*N/Q;
      if(!best || e<best.e) best = {e:e, D:N/Q, a:s.a, c:s.c, s:s}; });
    return best;
  }
  function loo(grille){ var S = grilleSommes(grille), e = 0; pts.forEach(function(p,i){ var b = ajuste(S,i), r = b.D*b.s.m[i]-p.d; e += r*r; }); return Math.sqrt(e/pts.length); }
  var G = []; for(var ia=0;ia<=20;ia++) for(var ic=0;ic<=15;ic++) G.push([ia/20,ic/10]);
  CALF = {a:CALF_REF.a,c:CALF_REF.c,src:CALF_REF.src,n:pts.length,pts:pts,loo:null,cale:false};
  if(pts.length>=12){
    var SG = grilleSommes(G), b = ajuste(SG,-1), lc = loo([[0,0]]), la = loo([[1,1]]), lf = 0;   // la : modèle a = 1, c = 1, seuil d'adoption du calage du jour
    pts.forEach(function(p,i){ var bi = ajuste(SG,i), r = bi.D*bi.s.m[i]-p.d; lf += r*r; }); lf = Math.sqrt(lf/pts.length);
    CALF.fit = {e:b.e, D:b.D, a:b.a, c:b.c}; CALF.loo = {constant:lc,cale:lf};
    if(lf<=la){ CALF.a = b.a; CALF.c = b.c; CALF.cale = true; CALF.src = "calé sur "+pts.length+" stations documentées, mesures du jour"; }
    pts.forEach(function(p,i){ p.m = b.D*b.s.m[i]; });
  }
  // Dès HIST_MIN jours d'archive, le calage sur l'historique (plus de stations-heures) remplace celui du jour
  if(calhOk(HIST_MIN) && CALH.fiches && CALH.fiches.n>=12){ CALF.a = CALH.fiches.a; CALF.c = CALH.fiches.c; CALF.cale = true; CALF.hist = true; CALF.src = "calé sur "+CALH.nj+" jours d'archive ("+CALH.fiches.n+" stations documentées)"; }
}
// Exposant du vent : incrément trafic − fond du NO₂ par quart de vitesse de vent, puis droite de régression en log-log
function calageVent(){
  var pts = CAL.pairs.map(function(pr){ return pr.t; }).slice(0,100), key = pts.length+"|"+GEO.version;
  if(!pts.length || CAL.key===key) return;
  if(!AROME.ok && AROME.enCours && !GEO.rejeu) return;                          // AROME en cours de lecture : le calage attend son vent (aromeLire relance)
  CAL.key = key;
  var seq = CAL.ventSeq = (CAL.ventSeq||0)+1, paires = CAL.pairs.slice(0,100);  // une réponse tardive d'un appel précédent est ignorée
  var source = AROME.ok ? Promise.resolve(pts.map(function(t){                 // vent AROME du jour aux stations trafic, sinon Open-Meteo
      var tm = [], ws = []; for(var hh=0;hh<24;hh++){ var a = aromeAt(t.lon,t.lat,hh,AROME.jour,true); if(a){ tm.push(AROME.jour+"T"+(hh<10?"0":"")+hh+":00"); ws.push(a.u); } }
      return {hourly:{time:tm,wind_speed_10m:ws}}; })) :
    fetch("https://api.open-meteo.com/v1/forecast?latitude="+pts.map(function(t){ return t.lat.toFixed(2); }).join(",")+"&longitude="+pts.map(function(t){ return t.lon.toFixed(2); }).join(",")+
    "&hourly=wind_speed_10m&models=meteofrance_seamless&wind_speed_unit=ms&timezone=auto&past_days=1&forecast_days=1")
    .then(function(r){ if(!r.ok) throw 0; return r.json(); });
  source
    .then(function(j){
      if(seq!==CAL.ventSeq) return;
      var arr = Array.isArray(j) ? j : [j], obs = [], parH = {};
      paires.forEach(function(pr,i){
        var m = arr[i]; if(!m || !m.hourly) return;
        var W = {}; m.hourly.time.forEach(function(t,k){ W[t.slice(0,13).replace("T"," ")] = m.hourly.wind_speed_10m[k]; });
        Object.keys(pr.t.h).forEach(function(hk){
          var u = W[hk.replace(/\//g,"-")], v = pr.t.h[hk][0]; if(u==null) return;
          (parH[hk] || (parH[hk] = [])).push(u);
          if(v==null) return;
          var fv = pr.near.map(function(f){ return f.h[hk] ? f.h[hk][0] : null; }).filter(function(a){ return a!=null; }); if(!fv.length) return;
          obs.push([Math.max(0.3,u),v,fv.reduce(function(a,b){return a+b;},0)/fv.length]);
        });
      });
      Object.keys(parH).forEach(function(hk){ var a = parH[hk].sort(function(x,y){return x-y;}); CAL.unat[hk] = a[Math.floor(a.length/2)]; });
      CAL.nvent = obs.length;
      if(obs.length<200) return;
      obs.sort(function(a,b){ return a[0]-b[0]; });
      var X = [], Y = [], q = Math.floor(obs.length/4);
      for(var b=0;b<4;b++){ var g = obs.slice(b*q,b===3?obs.length:(b+1)*q), su = 0, sT = 0, sF = 0; g.forEach(function(o){ su += o[0]; sT += o[1]; sF += o[2]; });
        var dg = (sT-sF)/g.length; if(dg>0.2){ X.push(Math.log(su/g.length)); Y.push(Math.log(dg)); } }      // incrément moyen par classe de vent
      if(X.length<3) return;
      var mxx = X.reduce(function(a,b){return a+b;},0)/X.length, myy = Y.reduce(function(a,b){return a+b;},0)/Y.length, num = 0, den = 0;
      X.forEach(function(x,i){ num += (x-mxx)*(Y[i]-myy); den += (x-mxx)*(x-mxx); });
      if(den>1e-6){ CAL.pente = -num/den; CAL.a = Math.max(0,Math.min(1,CAL.pente)); }
    })
    .catch(function(){ if(seq===CAL.ventSeq) CAL.ventErr = true; })
    .then(function(){ if(seq===CAL.ventSeq) relanceCarte(false); });
}
function rapportBase(p){ return CAL.ok && CAL.R[p]!=null ? CAL.R[p] : RATIO_TRAFIC[p]; }

/* Profil horaire de la part routière : observé le jour même si le calage existe, sinon référence (NO₂, jours ouvrés, 0 h à 10 h), sinon neutre */
/* Calage sur l'historique (calage/calage.json, calculé chaque jour par la tâche GitHub sur les 30 derniers jours complets) :
   profil horaire et incrément en secours des mesures du jour ; exposant du vent, effet de la pluie, exposant du trafic et confinement
   à la place des valeurs du jour dès que l'archive couvre HIST_MIN jours. */
var CALH = null, HIST_MIN = 7, CALH_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/calage/calage.json", POLK = ["NO2",null,"PM10","PM25",null];
function calhOk(n){ return !!(CALH && CALH.nj>=(n||1)); }
function calhLire(){
  return fetchPre(CALH_URL,{cache:"no-store"}).then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
    CALH = j && j.nj!=null ? j : null;
    if(CALH){ if(GEO.stations && !GEO.sim){ calage(); relanceCarte(true); } else{ calageFiches(); relanceCarte(false); } }   // modèles refaits : incrément des stations trafic (particules)
  }).catch(function(){});
}
function fTrafic(iso,h,p){
  var hk = iso+" "+(h<10?"0":"")+h, hk2 = iso.replace(/-/g,"/")+" "+(h<10?"0":"")+h;
  if(CAL.ok){ var g = CAL.g[p][hk]; if(g==null) g = CAL.g[p][hk2]; if(g!=null) return {v:g,src:"mesuré"}; }
  var j = new Date(iso+"T12:00:00Z").getUTCDay();
  if(calhOk(1) && POLK[p]){ var pr = CALH.g[(j===0 || j===6) ? "weekend" : "ouvre"][POLK[p]]; if(pr && pr[h]!=null) return {v:pr[h],src:"historique, "+CALH.nj+" j"}; }
  if(p===0 && j!==0 && j!==6 && CAL_REF.g[h]!=null) return {v:CAL_REF.g[h],src:"référence du 16/11"};
  return {v:1,src:"non observé, neutre"};
}

/* Vent et pluie, heure par heure : AROME de Météo-France, extrait par la tâche GitHub pour aujourd'hui et demain :
   paquets 0,01° sur la métropole (grille de 0,1°, heures de Paris) et AROME Outre-Mer 0,025° sur les DROM (carrés de 0,05°,
   0,1° en Guyane, heures locales). Open-Meteo (modèle meteofrance_seamless) pour les autres jours, hors des grilles et en secours. */
var AROME_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/arome/";
var AROME = {ok:false,jour:null,g:null,n:0,jours:{},om:null,err:null,version:0,enCours:true};   // enCours : lecture prévue ou en cours
function aromeFichiers(m,J){                                                   // fichiers que aromeLire demandera (téléchargement anticipé)
  var met = [{jour:m.jour,h:m.heures}].concat(m.lendemain ? [m.lendemain] : []).filter(function(x){ return J.indexOf(x.jour)>=0 && (x.h||x.heures||[]).some(Boolean); });
  var om = m.om || null, omj = om ? Object.keys(om.jours||{}).filter(function(j){ return J.indexOf(j)>=0; }) : [], ta = m.ta || null, tOMta = 0, f = [];
  if(ta && om) Object.keys(om.boites).forEach(function(b){ var x = om.boites[b]; tOMta = Math.max(tOMta,(ta.decalages_om||{})[b]+24*2*x.ni*x.nj); });
  met.forEach(function(x){ f.push(x.jour+".bin"); }); omj.forEach(function(j){ f.push("om-"+j+".bin"); });
  if(ta){ J.forEach(function(j){ f.push("ta-"+j+".bin"); }); if(om && tOMta) omj.forEach(function(j){ f.push("om-ta-"+j+".bin"); }); }
  return f;
}
function aromeLire(){
  var J = [parisDate(0),parisDate(1)];
  AROME.enCours = true;
  return fetchPre(AROME_URL+"meteo.json",{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.json(); }).then(function(m){
    var g = m.grille, n = g.ni*g.nj, met = [{jour:m.jour,h:m.heures}].concat(m.lendemain ? [m.lendemain] : []).filter(function(x){ return J.indexOf(x.jour)>=0 && (x.h||x.heures||[]).some(Boolean); });
    var om = m.om || null, omj = om ? Object.keys(om.jours||{}).filter(function(j){ return J.indexOf(j)>=0; }) : [];
    if(!met.length && !omj.length) throw "fichier AROME du "+m.jour;
    var tOM = 0; if(om) Object.keys(om.boites).forEach(function(b){ var x = om.boites[b]; tOM = Math.max(tOM,x.decalage+24*3*x.ni*x.nj); });
    var lire = function(f,taille){ return fetchPre(AROME_URL+f,{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.arrayBuffer(); }).then(function(b){ if(b.byteLength!==taille) throw "taille inattendue"; return b; }); };
    var jours = {}, omJours = {}, ta = m.ta || null, taJ = {}, taOM = {}, tOMta = 0;
    if(ta && om) Object.keys(om.boites).forEach(function(b){ var x = om.boites[b]; tOMta = Math.max(tOMta,(ta.decalages_om||{})[b]+24*2*x.ni*x.nj); });
    var lireTA = ta ? J.map(function(j){ return lire("ta-"+j+".bin",24*2*n).then(function(b){ taJ[j] = {d:new Int8Array(b),u8:new Uint8Array(b)}; }).catch(function(){}); })
      .concat(om && tOMta ? omj.map(function(j){ return lire("om-ta-"+j+".bin",tOMta).then(function(b){ taOM[j] = {d:new Int8Array(b),u8:new Uint8Array(b)}; }).catch(function(){}); }) : []) : [];
    return Promise.all(met.map(function(x){ return lire(x.jour+".bin",24*3*n).then(function(b){ jours[x.jour] = {d:new Int8Array(b),u8:new Uint8Array(b),h:x.h||x.heures}; }).catch(function(){}); })
      .concat(omj.map(function(j){ return lire("om-"+j+".bin",tOM).then(function(b){ omJours[j] = {d:new Int8Array(b),u8:new Uint8Array(b),h:om.jours[j]}; }).catch(function(){}); })).concat(lireTA))
      .then(function(){
        if(!Object.keys(jours).length && !Object.keys(omJours).length) throw "fichiers AROME illisibles";
        AROME = {ok:!!jours[J[0]],jour:J[0],g:g,n:n,jours:jours,om:om ? {boites:om.boites,jours:omJours} : null,maj:m.maj,err:null,version:AROME.version+1,
                 ta:ta ? {e:ta.echelle_temperature||0.5,dec:ta.decalages_om||{},j:taJ,om:taOM} : null};
        rejeuAromeMettre(); METEO.key = ""; meteoUpdate(); CAL.key = ""; calageVent(); ventMaj();
        if(RELIEF.ok) relanceCarte(true,true);                                    // dérive de relief et de vent de l'ozone : modèles refaits avec le vent
        return true;
      });
  }).catch(function(e){ AROME.err = e; AROME.enCours = false; CAL.key = ""; calageVent(); return false; });   // AROME illisible : vent d'Open-Meteo pour le calage
}
function aromeGrille(J,g,dec,n,lon,lat,h){
  var fx = (lon-g.lon0)/g.pas-0.5, fy = (g.lat0-lat)/g.pas-0.5;
  if(fx<0 || fy<0 || fx>g.ni-1 || fy>g.nj-1) return null;
  var i = Math.floor(fx), j = Math.floor(fy), ax = fx-i, ay = fy-j, i1 = Math.min(g.ni-1,i+1), j1 = Math.min(g.nj-1,j+1), b = dec+h*3*n, D = J.d;
  var k00 = j*g.ni+i, k01 = j*g.ni+i1, k10 = j1*g.ni+i, k11 = j1*g.ni+i1;
  if(D[b+k00]===-128 || D[b+k01]===-128 || D[b+k10]===-128 || D[b+k11]===-128) return null;
  var bil = function(o){ return (D[o+k00]*(1-ax)+D[o+k01]*ax)*(1-ay)+(D[o+k10]*(1-ax)+D[o+k11]*ax)*ay; };
  var ev = g.echelle_vent||0.25, u = bil(b)*ev, v = bil(b+n)*ev, p = J.u8[b+2*n+Math.round(fy)*g.ni+Math.round(fx)];
  return {u:Math.sqrt(u*u+v*v), d:(Math.atan2(-u,-v)*180/Math.PI+360)%360, p:p===255 ? null : p*(g.echelle_pluie||0.1), src:"AROME de Météo-France"};
}
// Température (°C) et humidité relative (%) AROME au même point : fichiers ta-*.bin (2 octets par case et par heure), facultatifs
function aromeTA(T,g,dec,n,lon,lat,h,e){
  if(!T) return null;
  var fx = (lon-g.lon0)/g.pas-0.5, fy = (g.lat0-lat)/g.pas-0.5;
  if(fx<0 || fy<0 || fx>g.ni-1 || fy>g.nj-1) return null;
  var i = Math.floor(fx), j = Math.floor(fy), ax = fx-i, ay = fy-j, i1 = Math.min(g.ni-1,i+1), j1 = Math.min(g.nj-1,j+1), b = dec+h*2*n, D = T.d;
  var k = [j*g.ni+i, j*g.ni+i1, j1*g.ni+i, j1*g.ni+i1];
  if(k.some(function(x){ return D[b+x]===-128; })) return null;
  var t = ((D[b+k[0]]*(1-ax)+D[b+k[1]]*ax)*(1-ay)+(D[b+k[2]]*(1-ax)+D[b+k[3]]*ax)*ay)*e, r = T.u8[b+n+Math.round(fy)*g.ni+Math.round(fx)];
  return {t:t, rh:r===255 ? null : r};
}
// Vent (vitesse, direction d'où il vient) et pluie AROME en un point, à une heure d'un jour (aujourd'hui par défaut) ; null hors grille
// ou heure absente. Métropole : heure de Paris ; DROM : heure locale (comme Open-Meteo). metroSeul : ignore les DROM.
function aromeAt(lon,lat,h,iso,metroSeul){
  iso = iso || parisDate(0); if(!(h>=0 && h<=23)) return null;
  var J = AROME.jours[iso], A = AROME.ta, x;
  if(J && J.h[h]){ var r = aromeGrille(J,AROME.g,0,AROME.n,lon,lat,h);
    if(r){ x = A ? aromeTA(A.j[iso],AROME.g,0,AROME.n,lon,lat,h,A.e) : null; if(x){ r.t = x.t; r.rh = x.rh; } return r; } }
  if(metroSeul || !AROME.om || !AROME.om.jours[iso]) return null;
  var O = AROME.om.jours[iso];
  for(var b in AROME.om.boites){ var g = AROME.om.boites[b]; if(!O.h[b] || !O.h[b][h]) continue;
    var q = aromeGrille(O,g,g.decalage,g.ni*g.nj,lon,lat,h);
    if(q){ q.src = "AROME Outre-Mer de Météo-France"; x = A && A.dec[b]!=null ? aromeTA(A.om[iso],g,A.dec[b],g.ni*g.nj,lon,lat,h,A.e) : null; if(x){ q.t = x.t; q.rh = x.rh; } return q; } }
  return null;
}
/* ---------- Filets de vent AROME (depuis le 5 décembre) ----------
   Des particules suivent le vent à 10 m d'AROME (copie GitHub, grille de 0,1° sur la métropole) à l'heure
   affichée et, pendant l'animation, interpolé entre deux heures. Chaque filet prend la couleur de la classe affichée par la carte là
   où il passe (image de la carte, fixe ou animée ; couleur franche, liseré sombre sous les filets assez longs), en blanc hors de la
   zone colorée. Simple visualisation du vent : le krigeage, lui,
   ne transporte pas la pollution. Canevas posé sur la carte, sous les repères et les fiches ; effacé pendant les déplacements. */
var VENT = {on:true, cv:null, ctx:null, P:null, n:0, raf:0, last:0, bouge:false, dpr:1, W:0, H:0}, VENT_UV = [0,0];
var VENT_TEINTE = null, VENT_CLE = null;                                          // couleurs des filets : classe de la carte, trois opacités selon la vitesse
function ventTeintes(){
  if(VENT_TEINTE) return VENT_TEINTE;
  VENT_TEINTE = {0:["rgba(255,255,255,.38)","rgba(255,255,255,.62)","rgba(255,255,255,.88)"]}; VENT_CLE = new Map();
  Object.keys(CLASSES).forEach(function(q){ var c = rgb(CLASSES[q].col), t = c.map(function(v){ return Math.round(v+(255-v)*(+q>=5 ? 0.3 : 0)); });   // couleur franche de la classe (éclaircie pour les deux classes les plus sombres)
    VENT_CLE.set((c[0]<<16)|(c[1]<<8)|c[2],+q);
    VENT_TEINTE[q] = [0.8,0.92,1].map(function(al){ return "rgba("+t.join(",")+","+al+")"; }); });
  return VENT_TEINTE;
}
if(MOBILE && !INTEGRE) VENT.on = false;                                         // téléphone : filets décochés à chaque ouverture (21 décembre)
else try{ VENT.on = localStorage.getItem("iatmo-vent")!=="0"; }catch(e){}
function ventUV(lon,lat,J,h){
  var g = AROME.g, fx = (lon-g.lon0)/g.pas-0.5, fy = (g.lat0-lat)/g.pas-0.5;
  if(!(fx>=0 && fy>=0 && fx<=g.ni-1 && fy<=g.nj-1)) return null;
  var i = fx|0, j = fy|0, ax = fx-i, ay = fy-j, i1 = Math.min(g.ni-1,i+1), j1 = Math.min(g.nj-1,j+1), n = AROME.n, b = h*3*n, D = J.d;
  var k00 = j*g.ni+i, k01 = j*g.ni+i1, k10 = j1*g.ni+i, k11 = j1*g.ni+i1;
  if(D[b+k00]===-128 || D[b+k01]===-128 || D[b+k10]===-128 || D[b+k11]===-128) return null;
  var ev = g.echelle_vent||0.25, w00 = (1-ax)*(1-ay), w01 = ax*(1-ay), w10 = (1-ax)*ay, w11 = ax*ay, c = b+n;
  VENT_UV[0] = (D[b+k00]*w00+D[b+k01]*w01+D[b+k10]*w10+D[b+k11]*w11)*ev;             // composante vers l'est (m/s)
  VENT_UV[1] = (D[c+k00]*w00+D[c+k01]*w01+D[c+k10]*w10+D[c+k11]*w11)*ev;             // composante vers le nord
  return VENT_UV;
}
function ventTemps(){                                                             // heure affichée (et suivante, pendant la lecture)
  var hs = GEO.hoursUse; if(!hs || !AROME.g) return null;
  var lect = ANIM.lecture && ANIM.cache, i = lect ? ANIM.i : (state.geoI||0), f = lect ? ANIM.f : 0, a = hs[i], b = hs[i+1]; if(!a) return null;
  var J0 = AROME.jours[a.slice(0,10).replace(/\//g,"-")], h0 = +a.slice(11,13); if(!J0 || !J0.h[h0]) return null;
  var J1 = J0, h1 = h0;
  if(b && f>0){ var Jb = AROME.jours[b.slice(0,10).replace(/\//g,"-")], hb = +b.slice(11,13); if(Jb && Jb.h[hb]){ J1 = Jb; h1 = hb; } else f = 0; }
  return {J0:J0, h0:h0, J1:J1, h1:h1, f:f};
}
function ventActif(){ return VENT.on && AROME.ok && !!AROME.g && !document.hidden && !GEO.prevApres && !jourActif(); }   // après-demain (indice journalier) et vue journée : pas d'heure, pas de filets
function ventTaille(){
  if(!VENT.cv){
    VENT.cv = document.createElement("canvas"); VENT.cv.id = "ventCv"; VENT.cv.setAttribute("aria-hidden","true");
    VENT.cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
    map.getCanvas().insertAdjacentElement("afterend",VENT.cv);                    // sous les repères et les fiches, ajoutés ensuite au même conteneur
    VENT.ctx = VENT.cv.getContext("2d");
  }
  var el = map.getCanvas(), W = el.clientWidth, H = el.clientHeight, d = Math.min(1.25,window.devicePixelRatio||1);   // 1,5 jusqu'au 6/12 : un tiers de pixels en moins à effacer à chaque image
  VENT.W = W; VENT.H = H; VENT.dpr = d;
  VENT.cv.width = Math.round(W*d); VENT.cv.height = Math.round(H*d); VENT.cv.style.width = W+"px"; VENT.cv.style.height = H+"px";
  VENT.n = Math.round(Math.min(MOBILE ? 700 : 2200,W*H/(MOBILE ? 420 : 620)));
  VENT.P = new Float32Array(VENT.n*4); ventSemer();
}
function ventSemer(){ var P = VENT.P; if(!P) return; for(var k=0;k<VENT.n;k++) ventNaitre(k,true); if(VENT.ctx) VENT.ctx.clearRect(0,0,VENT.cv.width,VENT.cv.height); }
function ventNaitre(k,debut){ var P = VENT.P, o = 4*k; P[o] = Math.random()*VENT.W; P[o+1] = Math.random()*VENT.H; P[o+3] = 40+Math.random()*80; P[o+2] = debut ? Math.random()*P[o+3] : 0; }
function ventEffacer(){ if(VENT.ctx) VENT.ctx.clearRect(0,0,VENT.cv.width,VENT.cv.height); }
function ventMaj(){                                                               // à chaque changement d'heure ou de réglage
  var cb = document.getElementById("geoVent"); if(cb){ cb.checked = VENT.on; cb.disabled = !(AROME.ok && AROME.g); }
  if(!ventActif()){ if(VENT.raf){ cancelAnimationFrame(VENT.raf); VENT.raf = 0; } ventEffacer(); return; }
  if(!VENT.cv) ventTaille();
  if(!VENT.raf){ VENT.last = 0; VENT.raf = requestAnimationFrame(ventBoucle); }
}
function ventBoucle(ts){
  VENT.raf = 0;
  if(!ventActif()){ ventEffacer(); return; }
  VENT.raf = requestAnimationFrame(ventBoucle);
  var pas = ANIM.prep ? 66 : 40;                                                   // 25 images par seconde (33 jusqu'au 6/12) ; calcul de l'animation en cours : moitié moins
  var now = ts || performance.now(); if(VENT.last && now-VENT.last<pas) return;
  var dt = VENT.last ? Math.min(0.1,(now-VENT.last)/1000) : 0.03; VENT.last = now;
  if(VENT.bouge) return;
  var T = ventTemps(), ctx = VENT.ctx, d = VENT.dpr; if(!T){ ventEffacer(); return; }
  var z = map.getZoom(), plat = !map.getBearing() && !map.getPitch(), ws = 512*Math.pow(2,z), c = map.getCenter();
  var cx = (c.lng+180)/360*ws, cy = (0.5-Math.log(Math.tan(Math.PI/4+c.lat*Math.PI/360))/(2*Math.PI))*ws, W2 = VENT.W/2, H2 = VENT.H/2;
  var K = Math.max(6,Math.min(12,5+0.45*z))*dt, P = VENT.P, f = T.f, segs = {0:[[],[],[]]}, teintes = ventTeintes(), liser = [];
  var GC = ANIM.canvas ? geoCanvasA : geoCanvas, gi = GC.__img, gk = GC.__mk, gq = GC.__q, gd = null, gw = 0, gh = 0, D2R = Math.PI/180;   // image de la carte affichée
  if(gi && gk && map.getLayer("geo") && (ANIM.canvas || map.getLayoutProperty("geo","visibility")!=="none")){ gd = gi.data; gw = gi.width; gh = gi.height; }
  ctx.globalCompositeOperation = "destination-in"; ctx.fillStyle = "rgba(0,0,0,"+Math.pow(0.9,dt/0.03).toFixed(3)+")"; ctx.fillRect(0,0,VENT.cv.width,VENT.cv.height);   // traînées qui s'effacent, à la même vitesse quel que soit le nombre d'images
  ctx.globalCompositeOperation = "source-over";
  for(var k=0;k<VENT.n;k++){
    var o = 4*k, x = P[o], y = P[o+1];
    if(P[o+2]++>P[o+3]){ ventNaitre(k,false); continue; }
    var lon, lat;
    if(plat){ lon = (x-W2+cx)/ws*360-180; lat = 360/Math.PI*Math.atan(Math.exp((0.5-(y-H2+cy)/ws)*2*Math.PI))-90; }
    else{ var ll = map.unproject([x,y]); lon = ll.lng; lat = ll.lat; }
    var a = ventUV(lon,lat,T.J0,T.h0); if(!a){ P[o+2] = P[o+3]+1; continue; }
    var u = a[0], v = a[1];
    if(f>0){ var b = ventUV(lon,lat,T.J1,T.h1); if(b){ u += (b[0]-u)*f; v += (b[1]-v)*f; } }
    var x2 = x+u*K, y2 = y-v*K, sp = Math.sqrt(u*u+v*v);
    if(x2<0 || y2<0 || x2>VENT.W || y2>VENT.H){ ventNaitre(k,false); continue; }
    var cq = 0;
    if(gd){ var gx = (R*lon*D2R/gk.s-gk.X0)*gk.F, gy = gh-(R*Math.log(Math.tan(Math.PI/4+lat*D2R/2))/gk.s-gk.Y0)*gk.F;
      if(gx>=0 && gy>=0 && gx<gw && gy<gh){ var go = (gy|0)*gw+(gx|0); if(gd[go*4+3]>=24) cq = gq ? gq[go] : 0; } }   // classe du pixel (tableau des classes : la couleur peut être mélangée au bord)
    var sg = segs[cq] || (segs[cq] = [[],[],[]]);
    sg[sp<3 ? 0 : sp<7 ? 1 : 2].push(x*d,y*d,x2*d,y2*d);
    if(cq && (x2-x)*(x2-x)+(y2-y)*(y2-y)>=4) liser.push(x*d,y*d,x2*d,y2*d);        // filets assez longs : liseré sombre, pour détacher la couleur de celle de la carte
    P[o] = x2; P[o+1] = y2;
  }
  ctx.lineCap = "round";
  var trace = function(L){ ctx.beginPath(); for(var m=0;m<L.length;m+=4){ ctx.moveTo(L[m],L[m+1]); ctx.lineTo(L[m+2],L[m+3]); } ctx.stroke(); };
  if(liser.length){ ctx.lineWidth = 3.4*d; ctx.strokeStyle = "rgba(4,12,18,.5)"; trace(liser); }
  Object.keys(segs).forEach(function(cq){ var col = teintes[cq]; ctx.lineWidth = (+cq ? 1.9 : 1.15)*d;
    segs[cq].forEach(function(L,v){ if(!L.length) return; ctx.strokeStyle = col[v]; trace(L); }); });
}
document.addEventListener("visibilitychange",function(){ ventMaj(); });
var METEO = {key:"",h:{},ok:false,busy:false,err:false,arome:0};
function meteoUpdate(){
  if(map.getZoom()<IA_ZOOM-0.4) return;
  var c = map.getCenter(), key = c.lat.toFixed(1)+"|"+c.lng.toFixed(1)+"|"+parisDate(0)+(GEO.rejeu ? "|"+GEO.rejeu.jour : "");
  if(key===METEO.key || METEO.busy) return;
  METEO.busy = true;
  fetch("https://api.open-meteo.com/v1/forecast?latitude="+c.lat.toFixed(2)+"&longitude="+c.lng.toFixed(2)+
    "&hourly=wind_speed_10m,wind_direction_10m,precipitation,temperature_2m,relative_humidity_2m&models=meteofrance_seamless&wind_speed_unit=ms&timezone=auto&past_days=1&forecast_days=2")
    .then(function(r){ if(!r.ok) throw 0; return r.json(); })
    .then(function(j){ var t = j.hourly.time, u = j.hourly.wind_speed_10m, pr = j.hourly.precipitation, h = {};
      var wd = j.hourly.wind_direction_10m||[], tt = j.hourly.temperature_2m||[], rh = j.hourly.relative_humidity_2m||[];
      for(var i=0;i<t.length;i++) if(u[i]!=null) h[t[i].slice(0,13)] = {u:u[i],p:pr[i]||0,d:wd[i]!=null?wd[i]:null,t:tt[i]!=null?tt[i]:null,rh:rh[i]!=null?rh[i]:null,src:"Open-Meteo, AROME"};
      METEO.h = h; METEO.err = false; })
    .catch(function(){ METEO.h = {}; METEO.err = true; })
    .then(function(){
      var n = 0, src = null;                                                  // aujourd'hui et demain : AROME extrait par la tâche GitHub, s'il couvre le point
      [parisDate(0),parisDate(1)].concat(GEO.rejeu ? [GEO.rejeu.jour] : []).forEach(function(jour){ for(var hh=0;hh<24;hh++){ var a = aromeAt(c.lng,c.lat,hh,jour); if(!a) continue;
        var k = jour+"T"+(hh<10?"0":"")+hh, o = METEO.h[k]; if(a.p==null) a.p = o ? o.p : 0; if(a.t==null && o){ a.t = o.t; a.rh = o.rh; } METEO.h[k] = a; n++; src = a.src; } });
      METEO.arome = n; METEO.aromeSrc = src; METEO.ok = Object.keys(METEO.h).length>0; if(METEO.ok) METEO.err = false;
      METEO.busy = false; METEO.key = key; updateGeo(true); });
}
function fVent(u){ return Math.max(0.6,Math.min(1.6,Math.sqrt(3/Math.max(u,0.3)))); }   // dilution : référence 3 m/s
// Effet de la pluie sur l'incrément de PM₁₀ : valeur pluriannuelle (exports Geod'air 2023-2026 et AROME HD, k annulant le biais sur les heures de pluie) ;
// le calage sur 30 jours de calage.json n'est qu'un contrôle (il surcorrige). Avant le 24/11/2026 : hypothèse k = 0,25, puis calage sur 30 jours.
var K_PLUIE = 0.5;
function kPluie(){ return CALH && CALH.pluie && CALH.pluie.k!=null ? CALH.pluie.k : K_PLUIE; }
function fPluie(p){ return 1-Math.min(0.5,kPluie()*p); }                                     // chaussée mouillée : remise en suspension des PM₁₀ seulement (k calé sur les PM₁₀)
/* P5 (depuis le 24/11/2026) : l'incrément de NO₂ est calculé à partir de l'incrément de NOₓ (en équivalent NO₂), converti selon
   l'ozone de fond : ΔNO₂ = ΔNOₓ · [f₀ + (1 − f₀) · (1 − exp(−O₃ / O₃*))]. ΔNOₓ = D_NOₓ · T̂ · profil horaire · vent · température · pluie.
   Valeurs par défaut : historique Geod'air 2023-2025 et AROME HD (calage 2023-2024, test à l'aveugle 2025, confirmé sur 2026) ; l'incrément,
   son profil, l'exposant du vent et le coefficient de température sont recalés chaque jour sur les 30 derniers jours (calage.json, clé p5). */
var P5_DEF = {vent:0.2, temp:0.02, pluie:0.1, f0:0.10, o3s:185};
// Vent et température rapportés à leurs moyennes sur la fenêtre de calage de D_NOₓ (u0, t0) ; exposant et coefficient calés dès HIST_MIN jours
function p5Par(){ var p = calhOk(1) && CALH.p5 ? CALH.p5 : {}, h = calhOk(HIST_MIN), v = p.vent || {}, t = p.temp || {};
  return {a:h && v.a!=null ? v.a : P5_DEF.vent, u0:v.u0 || 3, g:h && t.g!=null ? t.g : P5_DEF.temp, t0:t.t0!=null ? t.t0 : 12,
          k:P5_DEF.pluie, f0:P5_DEF.f0, o3s:P5_DEF.o3s, ventCale:!!(h && v.a!=null), tempCale:!!(h && t.g!=null)}; }
// P5 actif : effet routier modulé, incrément de NOₓ calé sur l'historique, et règle d'emploi respectée (calage.json, p5.regle)
function p5Actif(){ return !!(calhOk(1) && CALH.D && CALH.D.NOX>0 && !(CALH.p5 && CALH.p5.regle && CALH.p5.regle.actif===false)); }
function p5Conv(o3){ var P = P5_DEF; return P.f0+(1-P.f0)*(1-Math.exp(-Math.max(0,o3)/P.o3s)); }
function fTraficNOx(iso,h){
  var j = new Date(iso+"T12:00:00Z").getUTCDay(), pr = calhOk(1) && CALH.g ? CALH.g[(j===0 || j===6) ? "weekend" : "ouvre"].NOX : null;
  if(pr && pr[h]!=null) return {v:pr[h],src:"historique NOₓ, "+CALH.nj+" j"};
  var t = fTrafic(iso,h,0); return {v:t.v,src:t.src+", profil du NO₂"};
}
// Facteurs dynamiques d'une heure : NO₂ et PM₂,₅ = trafic × vent ; PM₁₀ = trafic × vent × pluie ; NOₓ (P5) = trafic × vent × température × pluie
function dynHeure(iso,h){
  var hh = (h<10?"0":"")+h, w = METEO.ok ? METEO.h[iso+"T"+hh] : null, un = CAL.unat[iso.replace(/-/g,"/")+" "+hh], fv = 1, fp = w ? fPluie(w.p) : 1, cale = false;
  var aV = calhOk(HIST_MIN) && CALH.vent && CALH.vent.a!=null ? CALH.vent.a : CAL.a;        // exposant du vent : historique dès HIST_MIN jours
  if(w){ if(aV!=null && un!=null){ fv = Math.max(0.6,Math.min(1.6,Math.pow(Math.max(un,0.3)/Math.max(w.u,0.3),aV))); cale = true; } else fv = fVent(w.u); }
  var c = function(v){ return Math.max(0.3,Math.min(2.5,v)); }, t0 = fTrafic(iso,h,0), t2 = fTrafic(iso,h,2), t3 = fTrafic(iso,h,3);
  var P = p5Par(), tx = fTraficNOx(iso,h), fvx = w ? Math.max(0.6,Math.min(1.6,Math.pow(P.u0/Math.max(w.u,0.3),P.a))) : 1,
      ftp = w && w.t!=null ? Math.max(0.6,Math.min(1.6,Math.exp(-P.g*(w.t-P.t0)))) : 1, fpx = w && w.p!=null ? Math.exp(-P.k*Math.min(w.p,5)) : 1;
  return {ft:t0.v,ftSrc:t0.src,fv:fv,fvCale:cale,un:un,fp:fp,u:w?w.u:null,dir:w?w.d:null,p:w?w.p:null,t:w?w.t:null,rh:w?w.rh:null,src:w?w.src:null,m:[c(t0.v*fv),1,c(t2.v*fv*fp),c(t3.v*fv),1],
          ftx:tx.v,ftxSrc:tx.src,fvx:fvx,ftp:ftp,fpx:fpx,mx:c(tx.v*fvx*ftp*fpx)};
}
// Facteurs de la vue courante : l'heure affichée, sinon la moyenne de la journée
function dyn(){
  var iso = state.dates[state.day] || parisDate(state.day), h = null, i, d;
  var hk = geoHour(); if(hk){ iso = hk.slice(0,10).replace(/\//g,"-"); h = +hk.slice(11,13); }
  if(h!=null){ d = dynHeure(iso,h); d.mode = "heure"; d.h = h; d.iso = iso; return d; }
  var all = []; for(i=0;i<24;i++) all.push(dynHeure(iso,i));
  var m = [1,1,1,1,1], vx = all.map(function(a){ return a.mx; });
  [0,2,3].forEach(function(p){ var v = all.map(function(a){ return a.m[p]; }); m[p] = v.reduce(function(x,y){return x+y;},0)/24; });
  var tj = all.filter(function(a){ return a.t!=null; }).map(function(a){ return a.t; });
  return {m:m,mx:vx.reduce(function(x,y){return x+y;},0)/24,mode:"jour",iso:iso,t:tj.length ? tj.reduce(function(x,y){return x+y;},0)/tj.length : null};
}
var DYN = {m:[1,1,1,1,1],mx:1,mode:"fixe"};
// Multiplicateur appliqué au fond : proximité routière T̂, bâti K, facteurs dynamiques
/* Effet routier additif : C = fond + Δ_p · T̂ · F_p, où Δ_p est l'incrément trafic − fond calé sur les couples de stations
   (référence du 16/11 pour le NO₂ sans mesures du jour ; pour les particules non calées, incrément additif de la première journée d'archive, 18/11/2026).
   Titration de l'ozone : l'oxydant total O₃ + NO₂ (en ppb) est conservé, hormis la part du NO₂ émise directement :
   ΔO₃ = −(1 − φ) · ΔNO₂, en ppb, avec φ = 0,25. Case « Effet routier modulé » décochée : rapports fixes du bilan 2024. */
var PHI_NO2 = 0.25, PPB_NO2 = 1.91, PPB_O3 = 2.00;                       // µg/m³ par ppb à 20 °C
// Repli des particules sans calage : incrément additif (µg/m³) de la première journée d'archive, 18/11/2026, 87 couples trafic / fond (calage/calage.json).
// Remplace l'ancien repli multiplicatif fond × (1,3 − 1), qui gonflait l'incrément les jours de fond élevé (chauffage au bois).
var CAL_REF_PM = {2:4.7, 3:0.57};
function incrementBase(p){
  if(CAL.ok && CAL.D[p]!=null) return CAL.D[p];
  if(calhOk(1) && POLK[p] && CALH.D[POLK[p]]!=null) return CALH.D[POLK[p]];
  if(p===0) return CAL_REF.D;
  if(CAL_REF_PM[p]!=null) return CAL_REF_PM[p];
  return null;
}
function facteurRoute(p,loc){ return Math.max(0.3,Math.min(2,(loc ? loc.fb : 1)*DYN.m[p])); }
function facteurNOx(loc){ return Math.max(0.3,Math.min(2,(loc ? loc.fb : 1)*(DYN.mx!=null ? DYN.mx : 1))); }
/* Erreur horaire typique de l'incrément routier au droit d'un grand axe (µg/m³), pondérée par T̂ et ajoutée en variance à l'écart-type
   de krigeage dans la fiche (depuis le 22/12/2026). Estimée sur l'archive (23/11 au 22/12/2026, stations trafic urbaines et périurbaines
   de métropole, fond = moyenne des fonds à 10 km au plus, incrément recalé chaque jour sur les 30 jours précédents) : erreur horaire
   NO₂ 10,1, PM₁₀ 8,8, PM₂,₅ 5,1 µg/m³, dont l'écart dû à l'appariement du fond (fond contre fonds voisins : 7,5 ; 7,1 ; 5,4) est retiré :
   NO₂ 7, PM₁₀ 5, PM₂,₅ 2 (écart robuste : 2,5). L'erreur de la titration de l'ozone suit celle du NO₂. */
var SIG_INC = [7,7,5,2,0];
/* Portée de la proximité routière et passage de l'incrément « aux stations » à l'incrément « au droit de l'axe » (depuis le 23/12/2026).
   Profils annuels du NO₂ en travers des autoroutes et routes nationales (cartes annuelles d'Atmo Auvergne-Rhône-Alpes, 10 m, et
   d'AtmoSud, 25 m ; 2022 à 2025 ; environ 150 sites par région) : avec les poids w de T̂ (autoroute 1,5, route principale 1,1), portée
   la mieux ajustée de 26 à 35 m, contre 80 m auparavant (profil trop large). L = 35 m : profil normalisé d'une route nationale 0,61 à
   20 m, 0,25 à 50 m (cartes : 0,56 à 0,60 et 0,11 à 0,25). Les incréments calés chaque jour sur les couples de stations trafic / fond
   (et l'incrément de NOₓ de l'historique) sont mesurés aux stations, à 14 m de l'axe en médiane (dossiers stations : distance au bord
   + demi-largeur de la rue) : T̂ moyen 0,74 avec L = 35 m et w = 1,1. La carte applique donc Δ / 0,74 au droit de l'axe, ce qui
   redonne en moyenne aux stations l'incrément calé (avec L = 80 m, T̂ moyen 0,92 : la carte y restait 8 % sous l'incrément calé) ; validation croisée sur les 71 stations documentées : 5,48 µg/m³ contre 5,30 sans
   décroissance (la portée ne se discerne pas aux stations, toutes à moins de 30 m de l'axe). Pic comparable aux cartes (fond à
   ±145 m), 30 000 véh/j : 12,5 µg/m³ (Atmo AURA 12,8 ; AtmoSud 11,2). L'exposant du trafic (0,3) est gardé : les stations le
   confirment (0,4 : 5,40 ; 0,8 : 6,85). Aux zooms où le pas de calcul dépasse 70 m, L = pas / 2 comme avant. */
var ROUTE_L = 35, T_STATIONS = 0.74;
var O3_DEFAUT = 50;                                                         // ozone de fond supposé si aucune valeur n'est connue au point (µg/m³)
// fv : valeurs de fond (null si absente) ; écrit les valeurs au point dans out et les suppléments dans inc
function routierEcrit(fv,th,loc,out,inc){
  for(var p=0;p<5;p++){ out[p] = fv[p]; inc[p] = 0; }
  if(!(th>0)) return;
  var p5 = p5Actif() && fv[0]!=null; inc.nox = null;
  for(var k=0;k<3;k++){
    var q = k===0 ? 0 : k+1, f = fv[q]; if(f==null) continue;
    var tr = loc && loc.tr ? trEff(loc.tr) : 1;
    if(q===0 && p5){                                                          // P5 : NOₓ, puis conversion selon l'ozone de fond au point
      var nox = CALH.D.NOX/T_STATIONS*th*facteurNOx(loc)*tr, o3 = fv[1]!=null ? fv[1] : O3_DEFAUT;   // incrément aux stations → au droit de l'axe
      inc.nox = nox; inc.conv = p5Conv(o3); inc[0] = nox*inc.conv; out[0] = f+inc[0]; continue;
    }
    var D = incrementBase(q), F = facteurRoute(q,loc)*tr;
    inc[q] = (D!=null ? D*th*F : f*(rapportBase(q)-1)*th*F)/T_STATIONS;      // incrément calé aux stations → au droit de l'axe
    out[q] = f+inc[q];
  }
  // Assimilation des stations trafic voisines (NO₂, heures mesurées) : correction × T̂, incrément corrigé positif ou nul
  if(loc && loc.ac && fv[0]!=null){ inc.ac = Math.max(-inc[0],th*loc.ac/T_STATIONS); inc[0] += inc.ac; out[0] = fv[0]+inc[0]; }   // écart aux stations → au droit de l'axe
  // Titration : l'oxydant total O₃ + NO₂ (en ppb) est conservé, hormis le NO₂ émis directement (P5 : f₀ · ΔNOₓ ; sinon φ · ΔNO₂)
  var oxyde = inc.nox!=null ? Math.max(0,inc[0]-P5_DEF.f0*inc.nox) : (1-PHI_NO2)*inc[0];
  if(fv[1]!=null && inc[0]>0){ inc[1] = -Math.min(fv[1],oxyde/PPB_NO2*PPB_O3); out[1] = fv[1]+inc[1]; }
}
function routier(fv,th,loc){ var out = [], inc = []; routierEcrit(fv,th,loc,out,inc); return {val:out,inc:inc}; }
/* ================= Assimilation des stations trafic (NO₂, heures mesurées), depuis le 21/12/2026 =================
   Analyse de type BLUE (piste de Fabrice Dugay, Airparif). Écart de chaque station trafic appariée (§ 4.5) à l'incrément du modèle :
     e_s = (C_trafic − fond apparié) − Δ_modèle(s),  Δ_modèle = incrément au droit d'un grand axe à cette heure (P5 ou NO₂ direct,
     facteurs dynamiques de l'heure, TMJA du dossier de la station s'il est connu), borné à ± 50 µg/m³.
   Krigeage simple des écarts : corrélation c · exp(−d / L) entre deux points distincts (c = 0,5, L = 5 km ; 1 sur la diagonale),
   stations à 20 km au plus de la vue (40 au plus) ; α = K⁻¹ e ; correction au point x : a(x) = c · Σ exp(−d(x,s) / L) · α_s.
   La carte ajoute T̂(x) · a(x) à l'incrément de NO₂ : seulement aux abords des routes, jamais au fond ; incrément corrigé ≥ 0.
   Test du 21/12/2026 (NO₂, 71 stations trafic, 20/11 au 21/12, chaque station retirée tour à tour) : erreur − 19 % pour une station
   à moins de 2 km d'une autre station trafic, − 4 % de 2 à 5 km, rien au-delà de 10 km ; − 2 % en tout.
   Heures prévues (depuis le 22/12/2026) : écarts de la dernière heure mesurée, avec ses facteurs dynamiques, × 0,9 par heure d'échéance
   (test du 22/12 sur les 25 stations trafic ayant une voisine à 20 km : 1 h après, − 4 % station retirée et − 31 % à la station ;
   jamais moins bon que sans correction ; 0,9 meilleur que la persistance pure, qui dégrade au-delà de 6 h). */
var ASSIM_C = 0.5, ASSIM_L = 5000, ASSIM_R = 20000, ASSIM_MAX = 40, ASSIM_LAMBDA = 0.9;   // heures prévues : correction de la dernière heure mesurée × 0,9 par heure (test du 22/12/2026)
var ASSIM = {dyn:null, A:null};
function assimHeure(){
  if(ASSIM.dyn===DYN) return ASSIM.A;
  ASSIM.dyn = DYN; ASSIM.A = null;
  try{
    if(!DYN || DYN.mode!=="heure" || GEO.sim || !CAL.pairs || !CAL.pairs.length || typeof map==="undefined" || !map.getBounds) return null;
    var hk = DYN.iso.replace(/-/g,"/")+" "+(DYN.h<10?"0":"")+DYN.h, lam = 1, kh = 0, dh = DYN;
    if(estPrev(hk)){                                                              // heure prévue : écarts de la dernière heure mesurée, décroissants
      var hm = GEO.prevFin || mesuresFin(); if(!hm || estPrev(hm)) return null;
      var tms = function(k){ return Date.parse(k.slice(0,10).replace(/\//g,"-")+"T"+k.slice(11,13)+":00:00Z"); };
      kh = Math.round((tms(hk)-tms(hm))/36e5); if(!(kh>0)) return null;
      lam = Math.pow(ASSIM_LAMBDA,kh); if(lam<0.02) return null;
      dh = dynHeure(hm.slice(0,10).replace(/\//g,"-"),+hm.slice(11,13)); dh.mode = "heure"; dh.h = +hm.slice(11,13); dh.iso = hm.slice(0,10).replace(/\//g,"-");
      hk = hm;
    }
    var DYNv = DYN; DYN = dh;                                                     // facteurs de l'heure des mesures (rétablis plus bas)
    try{
    var b = map.getBounds(), cx = mx(map.getCenter().lng), cy = my(map.getCenter().lat), cl = Math.cos(map.getCenter().lat*Math.PI/180), m = ASSIM_R/cl;
    var x0 = mx(b.getWest())-m, x1 = mx(b.getEast())+m, y0 = my(b.getSouth())-m, y1 = my(b.getNorth())+m, p5 = p5Actif(), st = [];
    CAL.pairs.forEach(function(pr){
      var t = pr.t, v = t.h && t.h[hk] ? t.h[hk][0] : null; if(v==null || ecarteKrig({code:pr.code},0)) return;
      var sx = mx(t.lon), sy = my(t.lat); if(sx<x0 || sx>x1 || sy<y0 || sy>y1) return;
      var fb = [], fo = [];
      pr.near.forEach(function(f){ var w = f.h && f.h[hk]; if(!w) return; if(w[0]!=null && !ecarteKrig(f,0)) fb.push(w[0]); if(w[1]!=null && !ecarteKrig(f,1)) fo.push(w[1]); });
      if(!fb.length) return;
      var B = fb.reduce(function(a,c){ return a+c; },0)/fb.length, o3 = fo.length ? fo.reduce(function(a,c){ return a+c; },0)/fo.length : O3_DEFAUT;
      var fi = FICHES[pr.code], trS = fi && fi.tmja ? trEff(fi.tmja/TMJA_REF) : 1, D;
      if(p5) D = CALH.D.NOX*facteurNOx(null)*trS*p5Conv(o3);
      else { var D0 = incrementBase(0); if(D0==null) return; D = D0*facteurRoute(0,null)*trS; }
      st.push({code:pr.code, x:sx, y:sy, e:Math.max(-50,Math.min(50,(v-B)-D)), obs:v-B, mod:D, d:Math.hypot((sx-cx)*cl,(sy-cy)*cl)});
    });
    } finally { DYN = DYNv; }
    if(!st.length) return null;
    st.sort(function(a,c){ return a.d-c.d; }); st = st.slice(0,ASSIM_MAX);
    var n = st.length, K = new Float64Array(n*n), e = new Float64Array(n);
    for(var i=0;i<n;i++){ e[i] = st[i].e; for(var j=0;j<n;j++) K[i*n+j] = i===j ? 1 : ASSIM_C*Math.exp(-Math.hypot((st[i].x-st[j].x)*cl,(st[i].y-st[j].y)*cl)/ASSIM_L); }
    var al = solve(K,e); if(!al) return null;
    for(i=0;i<n;i++) st[i].al = al[i]*lam;
    ASSIM.A = {hk:hk, cl:cl, st:st, lam:lam, kh:kh};
  }catch(err){ ASSIM.A = null; }
  return ASSIM.A;
}
function assimAt(x,y){
  var A = assimHeure(); if(!A) return 0;
  var s = 0, st = A.st, cl = A.cl, rmax = ASSIM_R/cl;
  for(var i=0;i<st.length;i++){ var dx = x-st[i].x, dy = y-st[i].y; if(Math.abs(dx)>rmax || Math.abs(dy)>rmax) continue; s += Math.exp(-Math.hypot(dx,dy)*cl/ASSIM_L)*st[i].al; }
  return ASSIM_C*s;
}
function f2(v){ return v.toFixed(2).replace(".",","); }
function incTxt(inc){
  var sg = function(v){ return (Math.round(v)>=0 ? "+ " : "− ")+fr0(Math.abs(v))+" µg/m³"; }, t = [];
  if(inc[0]) t.push("NO₂ "+sg(inc[0])+(inc.nox!=null ? " (NOₓ + "+fr0(inc.nox)+", converti à "+Math.round(100*inc.conv)+" % par l'ozone de fond"+(inc.ac && Math.round(inc.ac) ? " ; dont "+sg(inc.ac)+" par les stations trafic voisines" : "")+")" : (inc.ac && Math.round(inc.ac) ? " (dont "+sg(inc.ac)+" par les stations trafic voisines)" : ""))); if(Math.round(inc[2]||0)) t.push("PM₁₀ "+sg(inc[2])); if(Math.round(inc[3]||0)) t.push("PM₂,₅ "+sg(inc[3])); if(Math.round(inc[1]||0)) t.push("O₃ "+sg(inc[1])+" (titration)");   // incréments arrondis à 0 : omis
  return t.length ? t.join(", ") : "effet négligeable";
}
function effetTxt(K){
  var dd = function(p){ if(p===0 && p5Actif()) return "par les NOₓ (+ "+fr0(CALH.D.NOX/T_STATIONS)+" µg/m³, converti selon l'ozone de fond)"; var D = incrementBase(p); return D!=null ? "+ "+fr0(D/T_STATIONS)+" µg/m³" : "× "+f2(1+(rapportBase(p)-1)/T_STATIONS); };
  var d = DYN, t = (CAL.ok ? "Incréments calés sur "+CAL.n[0]+" couples de stations trafic / fond du jour"+(p5Actif() ? " (NOₓ : historique de "+CALH.nj+" j)" : "") :
      calhOk(1) ? "Incréments de l'historique, sur "+CALH.nj+" jours de couples trafic / fond" : "Incrément de référence du 16/11 pour le NO₂, rapport du bilan 2024 pour les particules")+
    " (au droit d'un grand axe : NO₂ "+dd(0)+", PM₁₀ "+dd(2)+", PM₂,₅ "+dd(3)+"), modulés : "+(K && K.rue ? "modèle de rue ("+K.ag+") × "+f2(K.fb)+", rapport d'aspect "+f2(K.A)+(K.sin!=null ? ", vent "+(K.sin>0.7 ? "en travers" : K.sin<0.35 ? "dans l'axe" : "oblique")+(K.cote>0 ? ", côté sous le vent" : K.cote<0 ? ", côté au vent" : "") : ", orientation non prise en compte") :
      K && K.agAttente ? "modèle de rue ("+K.ag0+") non appliqué : bâtiments non lus à ce zoom, zoomez au niveau de la rue" :
      K && K.K==null && BATI.ok && !BATI.lu ? "bâti neutre (× 1), bâtiments non lus à ce zoom" :
      "bâti × "+f2(K ? K.fb : 1)+(!K || K.K==null ? " (non lu)" : ""));
  if(d.mode==="heure") t += ", profil horaire × "+f2(d.ft)+" ("+d.ftSrc+")"+(d.u!=null ? ", vent "+f2(d.u)+" m/s × "+f2(d.fv)+", pluie "+f2(d.p)+" mm/h × "+f2(d.fp)+" (PM₁₀)" : ", vent et pluie non lus")+
    (p5Actif() ? " ; NOₓ (P5) : profil × "+f2(d.ftx)+", vent × "+f2(d.fvx)+(d.t!=null ? ", température "+fr1(d.t)+" °C × "+f2(d.ftp) : ", température non lue")+", pluie × "+f2(d.fpx) : "");
  else t += ", trafic et météo en moyenne sur la journée";
  var A = assimHeure(); if(A && A.st.length) t += " ; NO₂ corrigé par "+A.st.length+" station"+(A.st.length>1 ? "s" : "")+" trafic à moins de 20 km de la vue (assimilation, § 4.5"+(A.lam<1 ? " ; heure prévue : écarts mesurés à "+(+A.hk.slice(11,13))+" h, × "+f2(A.lam)+" après "+A.kh+" h" : "")+")";
  return t+".";
}
// Ligne d'information P5 : état, incrément de NOₓ, facteurs (calés ou par défaut), conversion, règle d'emploi
function p5Txt(){
  var R = CALH && CALH.p5 ? CALH.p5.regle : null, P = p5Par();
  if(!(calhOk(1) && CALH.D && CALH.D.NOX>0)) return "NO₂ calculé directement (P5 en attente de l'incrément de NOₓ de l'historique)";
  if(R && R.actif===false) return "P5 suspendu : sur les "+R.jours+" derniers jours testés avec la météo AROME, son erreur ("+fr0(R.p5)+" µg/m³) dépasse de plus de 5 % celle du modèle calé sur le NO₂ ("+fr0(R.cale)+"), utilisé à la place";
  return "NO₂ par P5 : incrément de NOₓ + "+fr0(CALH.D.NOX)+" µg/m³ aux stations trafic ("+CALH.nj+" j ; "+fr0(CALH.D.NOX/T_STATIONS)+" au droit de l'axe), vent (exposant "+f2(P.a)+(P.ventCale ? ", calé" : ", pluriannuel")+", rapporté à "+f2(P.u0)+" m/s), "+
    (P.g>0 ? Math.round(100*P.g)+" % par °C sous "+fr1(P.t0)+" °C" : "sans effet de la température")+(P.tempCale ? " (calé)" : " (pluriannuel)")+", conversion en NO₂ f₀ = "+f2(P.f0)+", O₃* = "+P.o3s+" µg/m³"+
    (DYN.t!=null ? ", température "+fr1(DYN.t)+" °C" : "")+(R && R.jours ? " ; test à l'aveugle sur "+R.jours+" j avec la météo AROME : "+fr0(R.p5)+" µg/m³ contre "+fr0(R.cale)+" pour le modèle calé" : R && R.sans_meteo ? " ; test à l'aveugle en attente de jours avec la météo AROME" : "");
}

// Concentrations et indice en un point : fond krigé, puis rapport trafic si la proximité routière T est fournie
function geoPoint(lon,lat,T,geom){
  var dom = domaine(lon,lat), hk = geoHour(); if(!dom || !hk || !GEO.stations) return null;     // clic avant la lecture des mesures : pas de fiche
  var x = kmX(dom,lon), y = kmY(dom,lat), fond = [null,null,null,null,null], val = [null,null,null,null,null], subs = [0,0,0,0,0], th = Math.min(1,T||0), derive = [], K = th>0 ? locale(mx(lon),my(lat),geom,geom?0:null) : null;
  for(var p=0;p<5;p++){
    var gm = geoModel(p,hk,dom); if(!gm) continue;
    fond[p] = geoVal(gm,p,x,y,lon,lat); if(gm.drift && (!gm.drift.b || prevVal(p,lon,lat)!=null)) derive.push(POL[p][1]+" ("+deriveNom(gm.drift)+", R² "+f2(gm.drift.r2)+")");
  }
  var rt = routier(fond,th,K), inc = rt.inc;
  for(p=0;p<5;p++){ if(fond[p]==null) continue; val[p] = rt.val[p]; subs[p] = classeG(p,val[p]); }
  var q = 0, domp = -1;
  if(state.pol==="idx"){ for(p=0;p<5;p++) if(subs[p]>q){ q = subs[p]; domp = p; } } else { q = subs[+state.pol]; domp = +state.pol; }
  return {dom:dom,x:x,y:y,fond:fond,val:val,subs:subs,q:q,domp:domp,th:th,inc:inc,K:K,derive:derive};
}

