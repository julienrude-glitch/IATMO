/* src/js/prevair.js */
/* ================= Prev'air : champs journaliers à 2 km (grilles réduites de la copie GitHub, ou data.gouv.fr en NetCDF 4) =================
   NetCDF : lecteur minimal, sans bibliothèque : les fichiers publiés contiennent un seul champ (temps, lat, lon) stocké d'un bloc.
   On repère les axes (suites arithmétiques de réels), puis l'adresse du bloc dans l'arbre des « chunks » HDF5. */
var PREVJ = {0:{}, 1:{}, 2:{}};                 // grilles Prev'air valables aujourd'hui (0), demain (1) et après-demain (2)
var PREV_VIDE = {};                             // rejeu d'une journée passée : pas de grille Prev'air
var PREV = PREVJ[0];                            // grilles en usage, par polluant : {nx,ny,lon0,dlon,lat0,dlat,data,date,nom,stat}
// Jour Prev'air voulu : demain quand la carte montre la prévision du lendemain, après-demain pour l'indice d'après-demain
function prevJourVoulu(){ return state.day===2 && apresDispo() ? 2 : state.day===1 && PREVH && PREVH.lendemain ? 1 : 0; }
var PREV_OCCJ = {1:false, 2:false}, PREV_TJ = {1:0, 2:0};
function prevChoisir(){                         // met en usage les grilles du jour affiché ; lit celles de demain à la demande
  if(GEO.rejeu){ var pr = REJEU.prev && REJEU.prev.jour===GEO.rejeu.jour ? REJEU.prev.g : PREV_VIDE;   // Prev'air archivé du jour rejoué, s'il existe
    if(PREV===pr) return false; PREV = pr; GEO.models = {}; GEO.version++; GEO.key = ""; setTimeout(function(){ prevInfo(); },0); return true; }
  var j = prevJourVoulu();
  if(j && !Object.keys(PREVJ[j]).length && !PREV_OCCJ[j] && PREV_ETAT==="ok" && Date.now()-PREV_TJ[j]>6e5){ PREV_TJ[j] = Date.now(); prevAuto(null,j); }   // un essai toutes les 10 min au plus
  var cible = Object.keys(PREVJ[j]).length ? PREVJ[j] : j===2 && Object.keys(PREVJ[1]).length ? PREVJ[1] : PREVJ[0];   // après-demain : J+1 à défaut de J+2
  if(cible===PREV) return false;
  PREV = cible; GEO.models = {}; GEO.version++; GEO.key = "";
  setTimeout(function(){ prevInfo(); },0);
  return true;
}
var PREV_POL = {NO2:0,O3:1,PM10:2,PM25:3};
function ncAxes(dv,n){
  var out = [], o = 0;
  while(o<n-24){
    var a = dv.getFloat64(o,true);
    if(a>=-30 && a<=60){
      var b = dv.getFloat64(o+8,true), st = b-a;
      if(st>1e-4 && st<1 && Math.abs(dv.getFloat64(o+16,true)-b-st)<1e-7){
        var len = 3, q = o+24; while(q<=n-8 && Math.abs(dv.getFloat64(q,true)-(a+len*st))<1e-6){ len++; q += 8; }
        if(len>=50){ out.push({o:o,len:len,v0:a,st:st}); o = q; continue; }
      }
    }
    o++;
  }
  return out;
}
function ncTexte(u8,re){                         // recherche d'un motif ASCII dans l'en-tête
  var s = "", n = u8.length, i; for(i=0;i<n;i++){ var c = u8[i]; s += (c>=32 && c<127) ? String.fromCharCode(c) : " "; if(s.length>200000){ var m = re.exec(s); if(m) return m; s = s.slice(-200); } }
  return re.exec(s);
}
function ncBloc(dv,u8,n,attendu){
  var repli = null;
  for(var o=0;o<n-80;o++){
    if(u8[o]!==0x54 || u8[o+1]!==0x52 || u8[o+2]!==0x45 || u8[o+3]!==0x45 || u8[o+4]!==1) continue;      // « TREE », nœud de chunks
    var nb = dv.getUint16(o+6,true); if(nb<1) continue;
    var taille = dv.getUint32(o+24,true);
    for(var r=1;r<=4;r++){
      var pa = o+24+8+8*(r+1); if(pa+8>n) break;
      var lo = dv.getUint32(pa,true), hi = dv.getUint32(pa+4,true); if(hi || lo<=0 || lo+taille>n) continue;
      var c = {adr:lo,taille:taille,plusieurs:nb>1 || u8[o+5]>0};
      if(taille===attendu*8 || taille===attendu*4) return c;                 // bloc non compressé, de la taille exacte du champ
      if(r===3 && taille>attendu/4 && taille<attendu*8 && (!repli || taille>repli.taille)) repli = c;   // sinon : plus gros bloc compressé
    }
  }
  return repli;
}
function ncInflate(bytes){
  if(typeof DecompressionStream==="undefined") return Promise.reject(new Error("fichier compressé, non lisible par ce navigateur"));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
}
function lirePrevair(buf,nom,dest){
  var dv = new DataView(buf), u8 = new Uint8Array(buf), n = buf.byteLength;
  if(!(u8[0]===0x89 && u8[1]===0x48 && u8[2]===0x44 && u8[3]===0x46)) return Promise.reject(new Error("ce n'est pas un fichier NetCDF 4"));
  var ax = ncAxes(dv,n), lon = null, lat = null;
  ax.forEach(function(a){ if(a.v0<20){ if(!lon || a.len>lon.len) lon = a; } else if(a.v0>=30){ if(!lat || a.len>lat.len) lat = a; } });
  if(!lon || !lat) return Promise.reject(new Error("axes de longitude et de latitude introuvables"));
  var nx = lon.len, ny = lat.len, bl = ncBloc(dv,u8,n,nx*ny);
  if(!bl) return Promise.reject(new Error("champ de concentrations introuvable"));
  if(bl.plusieurs) return Promise.reject(new Error("champ découpé en plusieurs blocs, non pris en charge"));
  var mv = ncTexte(u8,/(O3|NO2|PM10|PM25)_[A-Za-z]+/), mn = /\.(o3|no2|pm10|pm25)\./i.exec(nom||""), cle = mv ? mv[1] : mn ? mn[1].toUpperCase() : null;
  if(cle==null || PREV_POL[cle]==null) return Promise.reject(new Error("polluant non reconnu"));
  var md = ncTexte(u8,/days since (\d{4}-\d{2}-\d{2})/), mf = /\.(\d{4})(\d{2})(\d{2})\./.exec(nom||""), ms = /\.(moy|max)j(\d)\./i.exec(nom||"");
  var brut = u8.subarray(bl.adr,bl.adr+bl.taille);
  var pret = (bl.taille===nx*ny*8 || bl.taille===nx*ny*4) ? Promise.resolve(brut.buffer.slice(bl.adr,bl.adr+bl.taille)) : ncInflate(brut);
  return pret.then(function(ab){
    var N = nx*ny, d8 = ab.byteLength===N*8, src = new DataView(ab), data = new Float32Array(N), ok = 0;
    if(!d8 && ab.byteLength!==N*4) throw new Error("taille du champ inattendue");
    for(var i=0;i<N;i++){ var v = d8 ? src.getFloat64(8*i,true) : src.getFloat32(4*i,true); if(v>=0 && v<5000){ data[i] = v; ok++; } else data[i] = NaN; }
    if(ok<0.2*N) throw new Error("valeurs illisibles (compression non prise en charge ?)");
    var p = PREV_POL[cle], dJ = (mf && ms) ? plusJours(mf[1]+"-"+mf[2]+"-"+mf[3],+ms[2]) : "";
    if(!dest) dest = dJ && dJ===plusJours(parisDate(0),2) ? PREVJ[2] : dJ && dJ===plusJours(parisDate(0),1) ? PREVJ[1] : PREVJ[0];   // fichier chargé à la main : rangé selon le jour visé
    dest[p] = {nx:nx,ny:ny,lon0:lon.v0,dlon:lon.st,lat0:lat.v0,dlat:lat.st,data:data,nom:nom||"",
      date:(mf && ms) ? plusJours(mf[1]+"-"+mf[2]+"-"+mf[3],+ms[2]) : md ? md[1] : mf ? mf[1]+"-"+mf[2]+"-"+mf[3] : "",
      emis:mf ? mf[1]+"-"+mf[2]+"-"+mf[3] : (md ? md[1] : ""), stat:ms ? (ms[1].toLowerCase()==="max" ? "maximum horaire" : "moyenne")+" du jour J"+(ms[2]==="0" ? "" : "+"+ms[2]) : "champ journalier"};
    return p;
  });
}
// Valeur Prev'air au point (interpolation bilinéaire) ; null hors de la grille ou sans donnée
function prevVal(p,lon,lat){
  var g = PREV[p]; if(!g) return null;
  var fx = (lon-g.lon0)/g.dlon, fy = (lat-g.lat0)/g.dlat; if(fx<0 || fy<0 || fx>g.nx-1 || fy>g.ny-1) return null;
  var i = Math.min(g.nx-2,Math.floor(fx)), j = Math.min(g.ny-2,Math.floor(fy)), u = fx-i, v = fy-j, d = g.data;
  var a = d[j*g.nx+i], b = d[j*g.nx+i+1], c = d[(j+1)*g.nx+i], e = d[(j+1)*g.nx+i+1];
  if(a!==a || b!==b || c!==c || e!==e) return null;
  return (a*(1-u)+b*u)*(1-v)+(c*(1-u)+e*u)*v;
}

var PREV_OCC = false;
function prevCles(){ return Object.keys(PREV); }
function prevEchTxt(P){                                  // « J+1 émis le 02/12/2026 » : échéance et date d'émission des grilles en usage
  P = P || PREV; var k = Object.keys(P); if(!k.length) return "";
  var g = P[k[0]], n = g.date && g.emis ? Math.round((Date.parse(g.date)-Date.parse(g.emis))/864e5) : 0;
  return "J"+(n>0 ? "+"+n : "0")+(g.emis ? " émis le "+frDate(g.emis) : "");
}
function plusJours(iso,n){ var a = iso.split("-"); return new Date(Date.UTC(+a[0],+a[1]-1,+a[2]+n)).toISOString().slice(0,10); }
function prevTxt(){
  var k = prevCles(); if(!k.length) return "";
  var g = PREV[k[0]], d = g.date||parisDate(0);
  return k.map(function(p){ return POL[p][1]; }).join(", ")+" pour le "+frDate(d)+(g.emis && g.emis!==d ? " (prévision émise le "+frDate(g.emis)+")" : "");
}
var prevMsg = "";
function prevInfo(msg){
  if(msg!==undefined) prevMsg = msg;
  var el = document.getElementById("prevInfo"); if(!el) return;
  var k = prevCles(), t;
  if(k.length) t = "Prev'air chargé : "+esc(prevTxt())+". Il sert de dérive externe au krigeage pour ces polluants ; les autres sont krigés sans dérive.";
  else t = "Prev'air non chargé : krigeage sans dérive externe.";
  var jr = geoHour() ? geoHour().slice(0,10).replace(/\//g,"-") : (state.dates[state.day]||parisDate(0)), dv = k.length ? PREV[k[0]].date : "";
  if(dv && dv!==jr) t += "<br><b style='color:#ffb469'>Attention : cette prévision vaut pour le "+frDate(dv)+", pas pour le "+frDate(jr)+".</b>";
  el.innerHTML = t+(prevMsg ? "<br><b style='color:#ffb469'>"+esc(prevMsg)+"</b>" : "");
}
function prevApplique(msg){ GEO.models = {}; GEO.version++; GEO.key = ""; prevInfo(msg); refresh(); }
// Lecture directe sur data.gouv.fr : liste des ressources du jeu, puis un fichier du jour par polluant (maximum pour O₃ et NO₂, moyenne pour les particules)
var PREV_JEU = "https://www.data.gouv.fr/api/1/datasets/prevair-previsions-de-la-qualite-de-lair-pour-la-france-air-quality-forecasts-for-france/";
var PREV_COPIE = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/prevair/grilles/";
/* Grilles Prev'air réduites par la tâche de copie (branche donnees, prevair/grilles/) : un fichier gzip par émission et échéance, avec les quatre
   polluants au dixième de µg/m³ (entiers de 16 bits, 65535 = sans valeur), codés par écart à la maille précédente de la ligne (zigzag), octets
   forts puis octets faibles ; environ 0,4 Mo au lieu de 13 Mo de NetCDF. Lues seulement si les quatre polluants valables le jour voulu y sont ;
   sinon, ou si le navigateur ne sait pas décompresser, lecture directe sur data.gouv.fr. */
function prevDecode(buf,dest,garder){
  var u8 = new Uint8Array(buf); if(!(u8[0]===0x51 && u8[1]===0x41 && u8[2]===0x50 && u8[3]===0x56)) throw new Error("grille réduite illisible");
  var n = new DataView(buf).getUint32(4,true), t = JSON.parse(new TextDecoder().decode(u8.subarray(8,8+n))), o = 8+n, lus = [];
  (t.champs||[]).forEach(function(c){
    var N = c.nx*c.ny, hi = u8.subarray(o,o+N), lo = u8.subarray(o+N,o+2*N); o += 2*N;
    if(hi.length<N || lo.length<N) throw new Error("grille réduite tronquée");
    if(!garder[c.pol] || PREV_POL[c.pol]==null) return;
    var data = new Float32Array(N), k = 0;
    for(var j=0;j<c.ny;j++){ var q = 0; for(var i=0;i<c.nx;i++,k++){ var z = (hi[k]<<8)|lo[k]; q = (q+((z>>>1)^-(z&1)))&0xFFFF; data[k] = q===65535 ? NaN : q/10; } }
    dest[PREV_POL[c.pol]] = {nx:c.nx,ny:c.ny,lon0:c.lon0,dlon:c.dlon,lat0:c.lat0,dlat:c.dlat,data:data,nom:c.nom,date:t.cible,emis:t.emis,copie:true,
      stat:(c.stat==="max" ? "maximum horaire" : "moyenne")+" du jour J"+(t.ech ? "+"+t.ech : "")};
    lus.push(c.pol);
  });
  return lus;
}
function prevCopie(voulu,dest,prog){
  if(typeof DecompressionStream==="undefined") return Promise.reject(new Error("décompression non prise en charge"));
  var ctl = new AbortController(), t = setTimeout(function(){ ctl.abort(); },30000);
  return fetch(PREV_COPIE+"index.json",{cache:"no-store",signal:ctl.signal}).then(function(r){ if(!r.ok) throw new Error("index absent"); return r.json(); }).then(function(ix){
    var gr = ix.grilles||{}, choix = {}, parFichier = {};
    Object.keys(gr).forEach(function(k){ var g = gr[k]; if(g.cible!==voulu) return;                 // la plus récemment émise, par polluant
      Object.keys(g.pols||{}).forEach(function(p){ if(!choix[p] || g.emis>gr[choix[p]].emis) choix[p] = k; }); });
    if(Object.keys(PREV_POL).some(function(p){ return !choix[p]; })) throw new Error("grilles incomplètes");
    Object.keys(choix).forEach(function(p){ (parFichier[choix[p]] || (parFichier[choix[p]] = {}))[p] = 1; });
    var ks = Object.keys(parFichier), tmp = {}, lus = 0; prog(0.08);
    return ks.reduce(function(ch,k){ return ch.then(function(){
      return fetch(PREV_COPIE+gr[k].fichier,{signal:ctl.signal}).then(function(r){ if(!r.ok) throw new Error("code "+r.status); return r.arrayBuffer(); })
        .then(function(b){ var u = new Uint8Array(b);
          if(!(u[0]===0x1f && u[1]===0x8b)) return b;                                                   // déjà décompressé en route
          return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); })
        .then(function(ab){ prevDecode(ab,tmp,parFichier[k]); lus++; prog(0.08+0.92*lus/ks.length); });
    }); },Promise.resolve()).then(function(){
      clearTimeout(t);
      if(Object.keys(tmp).length<Object.keys(PREV_POL).length) throw new Error("grilles incomplètes");
      Object.keys(tmp).forEach(function(p){ dest[p] = tmp[p]; });
      return true;
    });
  }).catch(function(e){ clearTimeout(t); throw e; });
}
// Lecture de Prev'air : grilles réduites de la copie GitHub d'abord, data.gouv.fr sinon. prog(f) : avancement entre 0 et 1, pour la barre de chargement.
// Les champs lus sont gardés dans le navigateur (IndexedDB) pour la journée : la page ne les retélécharge pas à chaque ouverture.
var PREV_ETAT = "";
// jour : 0 (valable aujourd'hui, à l'ouverture), 1 (valable demain) ou 2 (valable après-demain), lus à la demande quand la carte montre ce jour
function prevAuto(prog,jour){
  jour = jour===2 ? 2 : jour ? 1 : 0;
  if(jour ? PREV_OCCJ[jour] : PREV_OCC) return Promise.resolve(false);
  if(jour) PREV_OCCJ[jour] = true; else PREV_OCC = true;
  prog = prog || function(){};
  var auj = parisDate(0), voulu = plusJours(auj,jour), dest = PREVJ[jour];
  if(!jour) prevInfo("Lecture de Prev'air…");
  var fin = function(msg,ok){
    if(jour){ PREV_OCCJ[jour] = false; if(ok && prevChoisir()) refresh(); else prevInfo(); return ok; }
    PREV_OCC = false; PREV_ETAT = ok ? "ok" : "echec"; prog(1);
    if(PREV===dest) prevApplique(msg); else prevInfo(msg);
    if(ok && prevJourVoulu()>0) prevChoisir();
    return ok;
  };
  var garde = function(){ var champs = {}; Object.keys(dest).forEach(function(p){ champs[p] = dest[p]; });
    if(Object.keys(champs).length) memo("set","prev"+(jour ? String(jour) : "")+"-"+auj,{a:Date.now(),champs:champs}); return champs; };
  return memo("get","prev"+(jour ? String(jour) : "")+"-"+auj).then(function(m){
    var ks = m && m.champs ? Object.keys(m.champs) : [];
    var frais = ks.length && ks.every(function(p){ var g = m.champs[p]; return g.date===voulu && (g.emis===auj || Date.now()-m.a<3*3600000); });
    if(frais){ ks.forEach(function(p){ dest[p] = m.champs[p]; }); return fin("",true); }
    return prevCopie(voulu,dest,prog).then(function(){ garde(); return fin("",true); },function(){ return dataGouv(); });
  }).catch(function(){ return fin(jour ? "" : "Lecture de Prev'air impossible depuis ce navigateur.",false); });
  function dataGouv(){
    return fetch(PREV_JEU).then(function(r){ if(!r.ok) throw 0; return r.json(); }).then(function(j){
      prog(0.08);
      // Pour chaque polluant : la prévision valable aujourd'hui (émise le jour J pour J0, la veille pour J+1, etc.), la plus récemment émise ;
      // à défaut, la plus récente valable avant aujourd'hui. Statistique préférée : maximum horaire pour O₃ et NO₂, moyenne pour les particules.
      var choix = {}, re = /prevision\.(\d{8})\.(moy|max)j(\d)\.(o3|no2|pm10|pm25)\./i;
      (j.resources||[]).forEach(function(r){
        var mm = re.exec(r.title||"") || re.exec(r.url||""); if(!mm) return;
        var emis = mm[1].slice(0,4)+"-"+mm[1].slice(4,6)+"-"+mm[1].slice(6,8), cible = plusJours(emis,+mm[3]); if(cible>voulu || (jour && cible!==voulu)) return;
        var pol = mm[4].toUpperCase(), pref = (pol==="O3" || pol==="NO2") ? "max" : "moy";
        var note = (cible===voulu ? "1" : "0")+cible+emis+(mm[2].toLowerCase()===pref ? "1" : "0");
        if(!choix[pol] || note>choix[pol].note) choix[pol] = {note:note,url:r.url,nom:"prevair.prevision."+mm[1]+"."+mm[2].toLowerCase()+"j"+mm[3]+"."+mm[4].toLowerCase()+".nc",cible:cible};
      });
      var pols = Object.keys(choix); if(!pols.length) throw 0;
      var errs = [], lus = 0;
      return pols.reduce(function(ch,pol){ return ch.then(function(){
        return fetch(choix[pol].url).then(function(r){ if(!r.ok) throw new Error("code "+r.status); return r.arrayBuffer(); })
          .then(function(b){ return lirePrevair(b,choix[pol].nom,dest); })
          .catch(function(e){ errs.push(pol+" ("+(e && e.message || "échec")+")"); })
          .then(function(){ lus++; prog(0.08+0.92*lus/pols.length); });
      }); },Promise.resolve()).then(function(){
        var vieux = pols.filter(function(p){ return choix[p].cible!==voulu; }), champs = garde();
        return fin((errs.length ? "Non lu : "+errs.join(" ; ")+". " : "")+(vieux.length ? "Aucune prévision pour aujourd'hui sur data.gouv.fr pour "+vieux.join(", ")+" : prévision la plus récente utilisée." : ""),Object.keys(champs).length>0);
      });
    });
  }
}

