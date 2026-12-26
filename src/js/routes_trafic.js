/* src/js/routes_trafic.js */
/* ================= Effet routier au niveau quartier ================= */
function roadWeight(symbo){
  var s = String(symbo||"");
  if(s.indexOf("CONSTR")>=0) return 0;
  if(s.indexOf("AUTOROU")>=0) return 1.5;
  if(s.indexOf("BRET_AUTO")>=0) return 1.2;
  if(s.indexOf("PRINCIPALE")>=0) return 1.1;
  if(s.indexOf("REGIONALE")>=0) return 0.7;
  if(s.indexOf("LOCALE_1")>=0 || s.indexOf("LOCALE_2")>=0) return 0.3;
  return 0;
}
/* ================= Trafic réel du réseau national non concédé (Bison Futé, copie GitHub) =================
   Points de comptage : débit (véh/h) et vitesse (km/h), dernier état et moyennes horaires du jour.
   Chaque point est rattaché au tronçon IGN le plus proche (autoroute, bretelle ou route principale, à moins de 80 m) ;
   chaque tronçon de ces classes reçoit ensuite, par interpolation le long de l'axe entre le point amont et le point aval
   (10 km au plus de part et d'autre ; sinon le point le plus proche à moins de 2 km), un indicateur d'émissions E = débit × e(vitesse). Le facteur
   tr = E / médiane nationale de E à la même heure (borné entre 0,3 et 3) multiplie l'incrément routier près de cet axe. */
var TRAF_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/trafic/points.json";
var TRAF = {ok:false, pts:[], version:0, jour:null, maj:null, err:null, segs:[], info:null};
function emisV(v){ if(v==null || !(v>0)) return 1; v = Math.max(10,Math.min(140,v)); return 32.9/v+0.339+3.89e-5*v*v; }   // ≈ 1 à 70 km/h, 2 à 20 km/h, 1,25 à 130 km/h
function trafLire(){
  return fetchPre(TRAF_URL,{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.json(); }).then(function(j){
    var pts = (j.points||[]).filter(function(p){ return p.lon!=null && p.lat!=null && (p.q!=null || (p.qh && p.qh.some(function(v){ return v!=null; }))); });
    pts.forEach(function(p){ p.x = mx(p.lon); p.y = my(p.lat); p.cl = Math.cos(p.lat*Math.PI/180);
      p.cands = [[p.x,p.y]]; if(p.sec) p.cands.push([mx(p.sec[0]),my(p.sec[1])],[mx(p.sec[2]),my(p.sec[3])]); });   // milieu de section, puis ses extrémités
    pts = pts.concat(PTRAF.pts);                                               // capteurs de la Ville de Paris, s'ils sont déjà lus
    TRAF = {ok:pts.length>0, pts:pts, version:TRAF.version+1, jour:j.jour||null, maj:j.maj||null, err:null, segs:[], info:null};
    var src = map.getSource("comptages"); if(src) src.setData(trafGeo());
    updateGeo(true); legPtsMaj(); return true;
  }).catch(function(e){ TRAF.err = e; return false; });
}
/* Île-de-France : le jeu Bison Futé ne couvre pas encore le réseau de la DiRIF, dont les données ne sont pas encore diffusées sur le point d'accès national.
   On lit, quand la vue est à moins de 45 km de Paris, les capteurs permanents de la Ville de Paris (rues et boulevard
   périphérique, opendata.paris.fr, publiés en J-1) : profil type par jour de la semaine et par heure (médiane des 4 derniers jours
   de ce type publiés, hors jours fériés et vacances scolaires de la zone C), tiré d'une archive quotidienne de 56 jours,
   copié une fois par jour par la tâche GitHub. Chaque arc est rapporté à l'arc parisien médian de la même catégorie de route. */
var PTRAF_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/trafic/paris.json";
var PTRAF = {ok:false,busy:false,err:null,pts:[],dernier:null,jours:[],ty:null};
function parisProche(){ var c = map.getCenter(), kc = Math.cos(c.lat*Math.PI/180); return Math.hypot((c.lng-2.35)*111.32*kc,(c.lat-48.86)*110.57)<45; }
function parisLire(){
  if(PTRAF.ok || PTRAF.busy || PTRAF.err!=null) return null;
  PTRAF.busy = true; var t0 = performance.now();
  return fetch(PTRAF_URL,{cache:"no-store"}).then(function(r){ if(!r.ok) throw r.status; return r.json(); }).then(function(j){
    var auj = parisDate(0), w = new Date(auj+"T12:00:00Z").getUTCDay(), iso = w===0 ? 7 : w, v2 = j.format===2, cal = j.calendrier||{};
    var fer = v2 && (cal.feries||[]).indexOf(auj)>=0, vac = v2 && (cal.vacances_zone_c||[]).some(function(p){ return auj>=p[0] && auj<=p[1]; });
    var ty = v2 ? String(fer ? 7 : iso) : (w===0 ? "d" : w===6 ? "s" : "o");                // format 2 : jour de la semaine (férié : dimanche)
    var ordre = v2 ? [ty].concat(+ty<=5 ? ["2","3","4","1","5"] : ty==="6" ? ["7"] : ["6"], ["1","2","3","4","5","6","7"]) : [ty,"o","s","d"];
    var nty = 0, pts = (j.arcs||[]).map(function(a){ if(a.p[ty]) nty++; var qh = null; for(var k=0;k<ordre.length && !qh;k++) qh = a.p[ordre[k]]; if(!qh || !a.sec) return null;
      var p = {id:"paris-"+a.id, lon:a.lon, lat:a.lat, route:a.lib, paris:true, qh:qh, q:null, v:null, sec:a.sec};
      p.x = mx(p.lon); p.y = my(p.lat); p.cl = Math.cos(p.lat*Math.PI/180); p.cands = [[p.x,p.y],[mx(a.sec[0]),my(a.sec[1])],[mx(a.sec[2]),my(a.sec[3])]]; return p; }).filter(Boolean);
    PTRAF = {ok:pts.length>0,busy:false,err:pts.length ? null : "aucun arc",pts:pts,dernier:j.dernier||null,jours:j.jours||[],ty:v2 || nty ? ty : "o",v2:v2,types:j.types||null,ferie:fer,vac:vac};
    TRAF.pts = TRAF.pts.filter(function(p){ return !p.paris; }).concat(pts); TRAF.ok = TRAF.pts.length>0; TRAF.version++;
    var src = map.getSource("comptages"); if(src) src.setData(trafGeo());
    tLoad("Trafic Ville de Paris (copie GitHub)",t0,true); updateGeo(true); legPtsMaj(); return true;
  }).catch(function(e){ PTRAF.busy = false; PTRAF.err = e; tLoad("Trafic Ville de Paris (copie GitHub)",t0,false); return false; });
}
/* TMJA du réseau routier national (ministère de la Transition écologique, data.gouv.fr, Licence Ouverte) : 2024 pour le réseau concédé,
   2019 pour le non concédé (dernier millésime publié pour ce réseau), sections échantillonnées tous les 500 m par la tâche
   tmja_rrn.yml (branche analyses). Sur les autoroutes et routes principales sans trafic de Bison Futé ni de la Ville de Paris,
   l'incrément est pondéré par (TMJA / 30 000)^a, la forme calée sur les dossiers stations (§ 4.8). Sans le fichier, rien ne change. */
var TMJA_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/analyses/trafic/tmja.json";
var TMJA_REF = 30000;                                                    // véh/j : référence du calage sur les dossiers stations
var TMJA = {ok:false, pts:[], maj:null, n:0, err:null, info:null};
function tmjaLire(){
  var t0 = performance.now();
  return fetchPre(TMJA_URL).then(function(r){ if(!r.ok) throw r.status; return r.json(); }).then(function(j){
    var e = j.echelle||1e4, pts = [];
    (j.sections||[]).forEach(function(s,k){
      var c = s[5]; if(!c || c.length<2 || !(s[1]>0)) return;
      var x = c[0], y = c[1], i0 = pts.length;
      for(var i=0;i<c.length;i+=2){
        if(i){ x += c[i]; y += c[i+1]; }
        var lon = x/e, lat = y/e;
        pts.push({k:k, lon:lon, lat:lat, q:s[1], pl:s[2], an:s[3], conc:s[4]==="C", route:s[0]||"", x:mx(lon), y:my(lat), cl:Math.cos(lat*Math.PI/180), ux:0, uy:0});
      }
      for(var m=i0;m<pts.length;m++){                                          // direction locale de la section (rattachement : pas aux routes qui la croisent)
        var a = pts[Math.max(i0,m-1)], b = pts[Math.min(pts.length-1,m+1)], dx = b.x-a.x, dy = b.y-a.y, l = Math.sqrt(dx*dx+dy*dy);
        if(l>0){ pts[m].ux = dx/l; pts[m].uy = dy/l; }
      }
    });
    TMJA = {ok:pts.length>0, pts:pts, maj:j.maj||null, n:(j.sections||[]).length, err:pts.length ? null : "aucune section", info:null};
    TRAF.version++; tLoad("TMJA du réseau national (copie GitHub)",t0,true); updateGeo(true); return true;
  }).catch(function(e){ TMJA.err = e; tLoad("TMJA du réseau national (copie GitHub)",t0,false); return false; });
}
/* Rattachement des points TMJA aux autoroutes et routes principales (hors bretelles) à moins de 80 m, puis, pour chaque tronçon
   encore sans trafic, interpolation entre le point amont et le point aval du même axe (orientation à 30° près, écart latéral faible,
   1,2 km au plus), ou le point le plus proche à moins de 1 km : tr = TMJA / 30 000, borné entre 0,1 et 10. */
function tmjaAppliquer(segs){
  TMJA.info = null;
  var libres = segs.filter(function(sg){ return !sg[6] && sg[4]!==1.2; }); if(!libres.length) return;
  var cell = 500, grille = new Map(), x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  segs.forEach(function(sg){
    if(sg[4]===1.2) return;                                                    // bretelles : le TMJA est celui de la section courante
    var a0 = Math.min(sg[0],sg[2]), a1 = Math.max(sg[0],sg[2]), b0 = Math.min(sg[1],sg[3]), b1 = Math.max(sg[1],sg[3]);
    if(a0<x0)x0=a0; if(a1>x1)x1=a1; if(b0<y0)y0=b0; if(b1>y1)y1=b1;
    for(var gi=Math.floor(a0/cell);gi<=Math.floor(a1/cell);gi++) for(var gj=Math.floor(b0/cell);gj<=Math.floor(b1/cell);gj++){
      var key = gi+":"+gj, arr = grille.get(key); if(!arr){ arr = []; grille.set(key,arr); } arr.push(sg); }
  });
  var marge = 2500, cs = 1000, snaps = new Map(), ns = 0;
  TMJA.pts.forEach(function(p){
    if(p.x<x0-marge || p.x>x1+marge || p.y<y0-marge || p.y>y1+marge) return;
    var best = null, bd = 80/p.cl, gi = Math.floor(p.x/cell), gj = Math.floor(p.y/cell);
    for(var u=-1;u<=1;u++) for(var v=-1;v<=1;v++){ var arr = grille.get((gi+u)+":"+(gj+v)); if(!arr) continue;
      for(var a=0;a<arr.length;a++){ var sg = arr[a], d = distSeg(p.x,p.y,sg); if(d>=bd) continue;
        if(p.ux || p.uy){ var ex = sg[2]-sg[0], ey = sg[3]-sg[1], el = Math.sqrt(ex*ex+ey*ey)||1; if(Math.abs(p.ux*ex+p.uy*ey)/el<0.866) continue; }   // même direction que la section, à 30° près
        bd = d; best = sg; } }
    if(!best) return;
    var dx = best[2]-best[0], dy = best[3]-best[1], l = Math.sqrt(dx*dx+dy*dy)||1;
    p.snap = {w:best[4], ux:dx/l, uy:dy/l};
    var key = Math.floor(p.x/cs)+":"+Math.floor(p.y/cs), arr2 = snaps.get(key); if(!arr2){ arr2 = []; snaps.set(key,arr2); } arr2.push(p); ns++;
  });
  if(!ns) return;
  var nseg = 0;
  libres.forEach(function(sg){
    var cxs = (sg[0]+sg[2])/2, cys = (sg[1]+sg[3])/2, dx = sg[2]-sg[0], dy = sg[3]-sg[1], l = Math.sqrt(dx*dx+dy*dy)||1, ux = dx/l, uy = dy/l,
        cl = Math.cos(latOf(cys)*Math.PI/180), av = null, ar = null, gi = Math.floor(cxs/cs), gj = Math.floor(cys/cs);
    for(var u=-2;u<=2;u++) for(var v=-2;v<=2;v++){ var arr = snaps.get((gi+u)+":"+(gj+v)); if(!arr) continue;
      for(var q=0;q<arr.length;q++){
        var p = arr[q]; if(p.snap.w!==sg[4]) continue;
        if(Math.abs(p.snap.ux*ux+p.snap.uy*uy)<0.866) continue;                  // orientation à moins de 30° près
        var rx = (p.x-cxs)*cl, ry = (p.y-cys)*cl, le = rx*ux+ry*uy, la = Math.abs(-rx*uy+ry*ux);
        if(Math.abs(le)>1200 || la>Math.max(80,0.08*Math.abs(le))) continue;    // même axe : écart latéral faible, 1,2 km au plus
        if(le>=0){ if(!av || le<av.d) av = {p:p,d:le}; } else { if(!ar || -le<ar.d) ar = {p:p,d:-le}; }
      } }
    var q2 = null, o = null, src = null;
    if(av && ar){ var wa = ar.d/(av.d+ar.d); q2 = wa*av.p.q+(1-wa)*ar.p.q; o = av.d<=ar.d ? av : ar; src = av.p.k===ar.p.k ? "sur la section" : "interpolé entre deux sections"; }
    else{ o = av || ar; if(o && o.d<=1000){ q2 = o.p.q; src = "section à "+(o.d<150 ? "moins de 150 m" : (Math.round(o.d/100)/10).toLocaleString("fr-FR")+" km"); } }
    if(q2==null) return;
    var tr = Math.max(0.1,Math.min(10,q2/TMJA_REF));
    sg[5] = tr; sg[6] = {tmja:true, q:q2, pl:o.p.pl, an:o.p.an, conc:o.p.conc, route:o.p.route, src:src, d:o.d, tr:tr}; nseg++;
  });
  TMJA.info = {pts:ns, segs:nseg};
}
function trafGeo(){
  return {type:"FeatureCollection",features:TRAF.pts.map(function(p){ return {type:"Feature",properties:{id:p.id,paris:!!p.paris},geometry:{type:"Point",coordinates:[p.lon,p.lat]}}; })};
}
// Heure de trafic à retenir : heure affichée, sinon moyenne du jour (-1)
function trafHeure(){
  var hk = geoHour(); return hk && hk.slice(0,10).replace(/\//g,"-")===TRAF.jour ? +hk.slice(11,13) : -1;
}
function trafVal(p,h){
  var q = null, v = null, i, n = 0, sq = 0, sv = 0, nv = 0;
  if(h>=0 && p.qh && p.qh[h]!=null){ q = p.qh[h]; v = p.vh ? p.vh[h] : null; }
  else if(p.qh){ for(i=0;i<24;i++){ if(p.qh[i]!=null){ sq += p.qh[i]; n++; } if(p.vh && p.vh[i]!=null){ sv += p.vh[i]; nv++; } } if(n){ q = sq/n; v = nv ? sv/nv : null; } }
  if(q==null){ q = p.q; v = p.v; }
  return q==null ? null : {q:q, v:v, e:q*emisV(v)};
}
function trafAppliquer(segs){
  TRAF.segs = segs; TRAF.info = null;
  if(!segs.length) return;
  if(TRAF.ok) trafDyn(segs);                                                // trafic mesuré : Bison Futé et Ville de Paris
  if(TMJA.ok) tmjaAppliquer(segs);                                          // ailleurs : TMJA du réseau national
}
function trafDyn(segs){
  var h = trafHeure(), es = [], i, k;
  TRAF.pts.forEach(function(p){ p.val = trafVal(p,h); p.snap = null; if(p.val && !p.paris) es.push(p.val.e); });   // médiane nationale : points Bison Futé
  es.sort(function(a,b){ return a-b; }); var med = es.length>=5 ? es[Math.floor(es.length/2)] : null;
  if(!(med>0) && !PTRAF.ok) return;
  // grille des tronçons (500 m) pour le rattachement des points
  var cell = 500, grille = new Map(), x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  segs.forEach(function(sg){
    var a0 = Math.min(sg[0],sg[2]), a1 = Math.max(sg[0],sg[2]), b0 = Math.min(sg[1],sg[3]), b1 = Math.max(sg[1],sg[3]);
    if(a0<x0)x0=a0; if(a1>x1)x1=a1; if(b0<y0)y0=b0; if(b1>y1)y1=b1;
    for(var gi=Math.floor(a0/cell);gi<=Math.floor(a1/cell);gi++) for(var gj=Math.floor(b0/cell);gj<=Math.floor(b1/cell);gj++){
      var key = gi+":"+gj, arr = grille.get(key); if(!arr){ arr = []; grille.set(key,arr); } arr.push(sg); }
  });
  var marge = 10000/Math.cos(46*Math.PI/180), snaps = [];
  TRAF.pts.forEach(function(p){
    if(!p.val || (!p.paris && !(med>0)) || p.x<x0-marge || p.x>x1+marge || p.y<y0-marge || p.y>y1+marge) return;
    var best = null, bd = 80/p.cl, bc = null;
    for(var c=0;c<p.cands.length;c++){                                           // milieu de la section, sinon l'une de ses extrémités, à moins de 80 m d'un grand axe
      var cxp = p.cands[c][0], cyp = p.cands[c][1], gi = Math.floor(cxp/cell), gj = Math.floor(cyp/cell);
      for(var u=-1;u<=1;u++) for(var v=-1;v<=1;v++){ var arr = grille.get((gi+u)+":"+(gj+v)); if(!arr) continue;
        for(var a=0;a<arr.length;a++){ var d = distSeg(cxp,cyp,arr[a]); if(d<bd){ bd = d; best = arr[a]; bc = p.cands[c]; } } }
      if(best && c===0) break;
    }
    if(!best) return;
    p.sx = bc[0]; p.sy = bc[1];
    var dx = best[2]-best[0], dy = best[3]-best[1], l = Math.sqrt(dx*dx+dy*dy)||1;
    p.snap = {w:best[4], ux:dx/l, uy:dy/l, d:bd*p.cl}; snaps.push(p);
  });
  // émissions relatives : Bison Futé, par rapport à l'axe national médian ; Ville de Paris, par rapport à l'arc parisien médian de la même catégorie
  var mediane = function(a){ a = a.slice().sort(function(x,y){ return x-y; }); return a.length ? a[Math.floor(a.length/2)] : null; }, pc = {}, pa = [], np = 0;
  snaps.forEach(function(p){ if(p.paris){ (pc[p.snap.w] = pc[p.snap.w]||[]).push(p.val.e); pa.push(p.val.e); np++; } else p.r = p.val.e/med; });
  var pmed = {}, pg = mediane(pa); Object.keys(pc).forEach(function(w){ pmed[w] = pc[w].length>=5 ? mediane(pc[w]) : pg; });
  snaps.forEach(function(p){ if(p.paris) p.r = pmed[p.snap.w]>0 ? p.val.e/pmed[p.snap.w] : 1; });
  TRAF.info = {h:h, med:med, n:snaps.length, np:np};
  if(!snaps.length) return;
  segs.forEach(function(sg){
    var cxs = (sg[0]+sg[2])/2, cys = (sg[1]+sg[3])/2, dx = sg[2]-sg[0], dy = sg[3]-sg[1], l = Math.sqrt(dx*dx+dy*dy)||1, ux = dx/l, uy = dy/l,
        cl = Math.cos(latOf(cys)*Math.PI/180), av = null, ar = null;
    for(var q=0;q<snaps.length;q++){
      var p = snaps[q]; if(p.snap.w!==sg[4]) continue;
      if(Math.abs(p.snap.ux*ux+p.snap.uy*uy)<0.866) continue;                    // orientation à moins de 30° près
      var rx = (p.sx-cxs)*cl, ry = (p.sy-cys)*cl, le = rx*ux+ry*uy, la = Math.abs(-rx*uy+ry*ux);
      if(Math.abs(le)>10000 || la>Math.max(80,0.08*Math.abs(le))) continue;        // même axe : écart latéral faible, 10 km au plus
      if(le>=0){ if(!av || le<av.d) av = {p:p,d:le}; } else { if(!ar || -le<ar.d) ar = {p:p,d:-le}; }
    }
    var E = null, info = null;
    if(av && ar){ var wa = ar.d/(av.d+ar.d); E = wa*av.p.r+(1-wa)*ar.p.r;
      info = {q:wa*av.p.val.q+(1-wa)*ar.p.val.q, v:(av.p.val.v!=null && ar.p.val.v!=null) ? wa*av.p.val.v+(1-wa)*ar.p.val.v : (av.p.val.v!=null ? av.p.val.v : ar.p.val.v), src:"interpolé entre deux points de comptage", d:Math.min(av.d,ar.d), paris:av.p.paris && ar.p.paris}; }
    else{ var o = av || ar; if(o && o.d<=(o.p.paris ? 500 : 2000)){ E = o.p.r; info = {q:o.p.val.q, v:o.p.val.v, src:o.d<150 ? "mesuré au point de comptage" : "point de comptage à "+(Math.round(o.d/100)/10).toLocaleString("fr-FR")+" km", d:o.d, paris:o.p.paris, lib:o.p.paris ? o.p.route : null}; } }
    if(E!=null){ sg[5] = Math.max(0.3,Math.min(3,E)); info.tr = sg[5]; sg[6] = info; }
  });
}
// Trafic de l'axe national le plus proche d'un point (fiche au clic), à moins de 300 m
function trafPres(lon,lat){
  if(!TRAF.segs.length) return null;
  var x = mx(lon), y = my(lat), cl = Math.cos(lat*Math.PI/180), best = null, bd = 300/cl;
  for(var i=0;i<TRAF.segs.length;i++){ var sg = TRAF.segs[i]; if(!sg[6]) continue; var d = distSeg(x,y,sg); if(d<bd){ bd = d; best = sg; } }
  return best ? best[6] : null;
}
// Couverture du trafic réel autour de la vue : le jeu Bison Futé ne couvre qu'une partie du réseau national non concédé
// Période réellement couverte par le fichier de la Ville : jours publiés et retard éventuel de publication
var NOMS_J = ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"], PLUR_J = ["lundis","mardis","mercredis","jeudis","vendredis","samedis","dimanches"];
function parisPeriode(){
  var J = PTRAF.jours||[], f = function(d){ return d.slice(8,10)+"/"+d.slice(5,7); }, ty = {o:"jour ouvré",s:"samedi",d:"dimanche"}[PTRAF.ty]||"";
  if(PTRAF.v2){                                                                          // profil type par jour de la semaine (format 2)
    var T = (PTRAF.types||{})[PTRAF.ty]||{}, i = +PTRAF.ty-1, Jt = T.jours||[];
    var p = (PTRAF.ferie ? "jour férié, profil du " : "")+NOMS_J[i]+" type : "+(Jt.length>1 ? "médiane des "+Jt.length+" derniers "+PLUR_J[i]+" publiés (du "+f(Jt[0])+" au "+f(Jt[Jt.length-1])+")" : Jt.length ? "seul "+NOMS_J[i]+" publié ("+f(Jt[0])+")" : "pas de "+NOMS_J[i]+" publié, profil d'un jour voisin")+
      (T.vacances ? ", vacances scolaires comprises" : ", hors jours fériés et vacances scolaires")+(PTRAF.vac ? " ; vacances scolaires en cours : trafic sans doute surestimé" : "");
    if(!PTRAF.dernier) return p;
    return PTRAF.dernier<parisDate(-2) ? p+" ; publication de la Ville arrêtée au "+f(PTRAF.dernier) : p+" ; publication en J-1, jusqu'au "+f(PTRAF.dernier);
  }
  if(!PTRAF.dernier || !J.length) return ty+" moyen";
  var p = ty+" moyen, "+(J.length>1 ? "sur les "+J.length+" jours publiés du "+f(J[0])+" au "+f(J[J.length-1]) : "sur le seul jour publié, le "+f(J[0]));
  return PTRAF.dernier<parisDate(-2) ? p+" ; publication de la Ville arrêtée au "+f(PTRAF.dernier) : p+", publié en J-1";
}
function routeNom(r){ return String(r||"").replace(/^([A-Z]+)0*(\d)/,"$1$2"); }
function trafTxt(t){
  if(!t) return "";
  if(t.tmja) return "Trafic de l'axe le plus proche (TMJA "+t.an+" du réseau routier national "+(t.conc ? "concédé" : "non concédé")+", ministère de la Transition écologique"+(t.route ? ", "+routeNom(t.route) : "")+") : "+
    (Math.round(t.q/100)*100).toLocaleString("fr-FR")+" véh/j"+(t.pl!=null && t.conc ? ", dont "+fr1(t.pl)+" % de poids lourds" : "")+", "+t.src+" ; trafic × "+f2(t.tr)+" par rapport à la référence de 30 000 véh/j, incrément × "+f2(trEff(t.tr))+" (exposant "+f2(CALF.a)+", § 4.8).";
  if(t.paris) return "Trafic de l'axe le plus proche (capteurs permanents de la Ville de Paris"+(t.lib ? ", "+t.lib.replace(/_/g," ") : "")+", "+parisPeriode()+", "+(TRAF.info && TRAF.info.h>=0 ? TRAF.info.h+" h" : "moyenne du jour")+") : "+
    Math.round(t.q).toLocaleString("fr-FR")+" véh/h, "+t.src+" ; émissions × "+f2(t.tr)+" par rapport à l'arc parisien médian de la même catégorie de route, incrément × "+f2(trEff(t.tr))+" (exposant "+f2(CALF.a)+", § 4.8).";
  return "Trafic de l'axe national le plus proche (Bison Futé, "+(TRAF.info && TRAF.info.h>=0 ? TRAF.info.h+" h" : "moyenne du jour")+") : "+
    Math.round(t.q).toLocaleString("fr-FR")+" véh/h"+(t.v!=null ? " à "+Math.round(t.v)+" km/h" : "")+", "+t.src+" ; émissions × "+f2(t.tr)+" par rapport à un axe national médian, incrément × "+f2(trEff(t.tr))+" (exposant "+f2(CALF.a)+", § 4.8).";
}
function roadIndex(bucket){
  var idx = new Map(), n = 0, hauts = [];
  ["routier_route","routier_route_sup"].forEach(function(layer){
    var feats; try{ feats = map.querySourceFeatures("plan",{sourceLayer:layer}); }catch(e){ feats = []; }
    feats.forEach(function(f){
      var w = roadWeight(f.properties.symbo); if(!w) return;
      var lines = f.geometry.type==="LineString" ? [f.geometry.coordinates] : f.geometry.type==="MultiLineString" ? f.geometry.coordinates : [];
      lines.forEach(function(l){
        var pts2 = [];                                                           // tronçons des grands axes recoupés tous les 500 m environ (interpolation du trafic)
        for(var i0=0;i0<l.length;i0++){
          if(i0>0 && w>=1.1){ var lA = l[i0-1], lB = l[i0], lg = Math.hypot((lB[0]-lA[0])*Math.cos(lA[1]*Math.PI/180),lB[1]-lA[1])*111195, nc = Math.min(50,Math.floor(lg/500));
            for(var c=1;c<=nc;c++){ var fr = c/(nc+1); pts2.push([lA[0]+fr*(lB[0]-lA[0]),lA[1]+fr*(lB[1]-lA[1])]); } }
          pts2.push(l[i0]);
        }
        l = pts2;
        for(var i=1;i<l.length;i++){
          var ax=mx(l[i-1][0]), ay=my(l[i-1][1]), bx=mx(l[i][0]), by=my(l[i][1]), seg=[ax,ay,bx,by,w,1,null];
          if(w>=1.1) hauts.push(seg);
          var i0=Math.floor(Math.min(ax,bx)/bucket), i1=Math.floor(Math.max(ax,bx)/bucket),
              j0=Math.floor(Math.min(ay,by)/bucket), j1=Math.floor(Math.max(ay,by)/bucket);
          if((i1-i0)*(j1-j0)>400) continue;
          for(var bi=i0;bi<=i1;bi++) for(var bj=j0;bj<=j1;bj++){
            var key=bi+":"+bj, arr=idx.get(key); if(!arr){ arr=[]; idx.set(key,arr); } arr.push(seg);
          }
          n++;
        }
      });
    });
  });
  trafAppliquer(hauts);
  return {idx:idx,n:n};
}
function distSeg(px,py,s){
  var dx=s[2]-s[0], dy=s[3]-s[1], l2=dx*dx+dy*dy, t=l2?((px-s[0])*dx+(py-s[1])*dy)/l2:0;
  t=Math.max(0,Math.min(1,t)); var x=s[0]+t*dx-px, y=s[1]+t*dy-py; return Math.sqrt(x*x+y*y);
}
