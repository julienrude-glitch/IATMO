/* src/js/mesures.js */
/* ================= Onglet « Geod'air » : concentrations de fond krigées à partir des mesures horaires aux stations =================
   Stations retenues : urbaines de fond, périurbaines de fond, rurales. Les stations ne sont pas dessinées.
   Source : fichiers « temps réel » du LCSQA (data.gouv.fr), qui alimentent Geod'air ; coordonnées dans le fichier, sinon dans le référentiel STATIONS_REF. */
var E2_DIR = "lcsqa/concentrations-de-polluants-atmospheriques-reglementes/temps-reel/";
// Copie horaire des fichiers temps réel du LCSQA, faite par une tâche GitHub Actions du dépôt Quel Air (branche « donnees ») :
// raw.githubusercontent.com autorise la lecture depuis n'importe quelle page, ce que files.data.gouv.fr ne fait pas.
var E2_COPIE = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/lcsqa/";
var E2_BASES = ["https://files.data.gouv.fr/ineris/"+E2_DIR,"https://object.infra.data.gouv.fr/ineris-prod/"+E2_DIR,"https://files.data.gouv.fr/"+E2_DIR];
var POLMAP = {"NO2":0,"O3":1,"PM10":2,"PM2.5":3,"PM25":3,"SO2":4};
// Référentiel des stations (export « station/export » de Geod'air du 16/11/2026, 512 sites) : coordonnées de secours
// pour les fichiers de mesures qui n'en contiennent pas, comme les fichiers temps réel du LCSQA.
var STATIONS_REF = DONNEE("stations_ref.json");
function coordDe(code){ return GEO.coords[code] || STATIONS_REF[code] || null; }
var GEO = {coords:{},ncoords:0,meas:null,hours:[],counts:{},sim:false,origine:"",version:0,models:{},stations:null,key:"",grid:null};
var REJEU = {busy:false, sauve:null, arome:null, prev:null};                  // journée passée rejouée (GEO.rejeu = {jour, nst, n, vent} pendant le rejeu)
function norm(v){ return String(v==null?"":v).toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g,""); }

/* ---------- Lecture des fichiers ---------- */
// Fichier de mesures (export « moyenne horaire » de l'API Geod'air, ou fichier temps réel du LCSQA) :
// une ligne par station, polluant et heure ; séparateur point-virgule ; champs éventuellement entre guillemets.
// Seules les lignes d'influence « fond » sont retenues. fusion = true : ajoute aux mesures déjà lues (un fichier par polluant).
function parseE2(text,fusion,garder){                                         // garder(hk) : filtre facultatif sur l'heure de Paris
  var lines = text.split(/\r?\n/), head = lines[0].replace(/^﻿/,"").split(";").map(function(c){ return norm(c.replace(/"/g,"")); });
  function col(test){ for(var i=0;i<head.length;i++) if(test(head[i])) return i; return -1; }
  var iDeb = col(function(c){ return /^datede.*but$/.test(c); }), iCode = col(function(c){ return c==="codesite"; }),
      iNom = col(function(c){ return c==="nomsite"; }), iPol = col(function(c){ return c==="polluant"; }),
      iVal = col(function(c){ return c==="valeur"; }), iOk = col(function(c){ return c.indexOf("validit")===0; }),
      iOrg = col(function(c){ return c==="organisme"; }), iImp = col(function(c){ return c.indexOf("implantation")>=0; }),
      iInf = col(function(c){ return c.indexOf("influence")>=0; }), iLat = col(function(c){ return c==="latitude"; }), iLon = col(function(c){ return c==="longitude"; });
  if(iDeb<0||iCode<0||iPol<0||iVal<0) throw new Error("colonnes attendues absentes");
  function cell(c,i){ return i>=0 && c[i]!=null ? String(c[i]).replace(/"/g,"").trim() : ""; }
  var meas = fusion && GEO.meas ? GEO.meas : {}, hours = fusion && GEO.meas ? GEO.counts : {}, exclus = fusion && GEO.exclus ? GEO.exclus : {}, traf = fusion && GEO.traf ? GEO.traf : {}, n = 0, nc = 0;
  for(var k=1;k<lines.length;k++){
    if(!lines[k]) continue;
    var c = lines[k].split(";"), p = POLMAP[cell(c,iPol).toUpperCase()];
    if(p==null) continue;
    var code = cell(c,iCode), horsFond = iInf>=0 && !estFond(cell(c,iImp),cell(c,iInf));
    if(horsFond) exclus[code] = 1;                                           // trafic, industrielle : écartée du krigeage
    var v = parseFloat(cell(c,iVal).replace(",","."));
    if(!isFinite(v)) continue;
    if(iOk>=0 && !(parseFloat(cell(c,iOk))>0)) continue;                    // mesures invalides ou manquantes écartées
    var hk = cleParis(cell(c,iDeb),decalageOrg(cell(c,iOrg)));        // heure de Paris
    if(garder && !garder(hk)) continue;
    if(horsFond){                                                            // stations trafic urbaines : gardées à part, pour le calage de l'effet routier
      if(norm(cell(c,iInf)).indexOf("trafic")>=0 && norm(cell(c,iImp)).indexOf("urbain")>=0){
        var tla = iLat>=0 ? parseFloat(cell(c,iLat)) : NaN, tlo = iLon>=0 ? parseFloat(cell(c,iLon)) : NaN;
        if(!(isFinite(tla) && isFinite(tlo))){ var cr = coordDe(code); if(cr){ tlo = cr[0]; tla = cr[1]; } }
        if(isFinite(tla) && isFinite(tlo)){ var ts = traf[code] || (traf[code] = {nom:cell(c,iNom)||code,lon:tlo,lat:tla,h:{}}); (ts.h[hk] || (ts.h[hk] = [null,null,null,null,null]))[p] = Math.max(0,v); }
      }
      continue;
    }
    var st = meas[code] || (meas[code] = {nom:cell(c,iNom)||code,org:cell(c,iOrg),impl:cell(c,iImp),infl:cell(c,iInf),h:{}});
    (st.h[hk] || (st.h[hk] = [null,null,null,null,null]))[p] = Math.max(0,v);
    hours[hk] = (hours[hk]||0)+1; n++;
    if(iLat>=0 && iLon>=0){ var la = parseFloat(cell(c,iLat)), lo = parseFloat(cell(c,iLon)); if(isFinite(la) && isFinite(lo)){ if(!GEO.coords[code]) nc++; GEO.coords[code] = [lo,la]; } }
  }
  if(!n) throw new Error("aucune mesure de fond exploitable");
  GEO.meas = meas; GEO.hours = Object.keys(hours).sort(); GEO.counts = hours; GEO.exclus = exclus; GEO.traf = traf; GEO.sim = false; GEO.nuit = null;
  if(nc) GEO.ncoords = Object.keys(GEO.coords).length;
  geoReset(); return n;
}
/* Nuit : entre 0 h et l'arrivée des premières mesures du jour en métropole (délai du LCSQA), le fichier du jour ne contient au mieux que l'outre-mer.
   La page garde alors les mesures de la soirée de la veille, d'où partent les prévisions, et montre le jour en cours en heures prévues (GEO.nuit). */
var NUIT = {MIN:100, H0:18};                                                     // stations de fond de métropole à une même heure pour ouvrir le jour ; première heure de la veille gardée
function metroHeures(meas,jour){                                                 // stations de fond de métropole ayant une mesure, par heure du jour donné (AAAA/MM/JJ)
  var n = {};
  Object.keys(meas||{}).forEach(function(c){ var s = meas[c]; if(decalageOrg(s.org)) return; Object.keys(s.h).forEach(function(h){ if(h.slice(0,10)===jour) n[h] = (n[h]||0)+1; }); });
  return n;
}
function maxVal(o){ var m = 0; Object.keys(o).forEach(function(k){ if(o[k]>m) m = o[k]; }); return m; }
// Coordonnées : tableau quelconque contenant un code station (FRxxxxx), une latitude et une longitude
function parseCoordRows(rows){
  var n = 0;
  for(var h=0;h<Math.min(rows.length,15);h++){
    var r = rows[h] || [], la = -1, lo = -1;
    for(var i=0;i<r.length;i++){ var c = norm(r[i]); if(la<0 && /^lat/.test(c)) la = i; if(lo<0 && /^lon/.test(c)) lo = i; }
    if(la<0||lo<0) continue;
    for(var k=h+1;k<rows.length;k++){
      var row = rows[k] || [], code = null;
      for(var j=0;j<row.length && !code;j++){ var m = /^(FR\d{5})$/.exec(String(row[j]==null?"":row[j]).trim()); if(m) code = m[1]; }
      var lat = parseFloat(String(row[la]).replace(",",".")), lon = parseFloat(String(row[lo]).replace(",","."));
      if(code && isFinite(lat) && isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 && (lat||lon)){ GEO.coords[code] = [lon,lat]; n++; }
    }
    break;
  }
  return n;
}
function parseWorkbook(buf){
  if(typeof XLSX==="undefined") throw new Error("les fichiers Excel ne sont plus lus ; exportez en CSV");
  var wb = XLSX.read(buf,{type:"array"}), n = 0;
  wb.SheetNames.forEach(function(name){ n += parseCoordRows(XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,defval:""})); });
  return n;
}
function saveCoords(){
  GEO.ncoords = Object.keys(GEO.coords).length; geoReset();
  try{ localStorage.setItem("iatmo-stations-v1",JSON.stringify(GEO.coords)); }catch(e){}
}
/* Lecture des mesures horaires sur data.gouv.fr (fichiers « temps réel » du LCSQA, actualisés toutes les heures).
   1. Liste du dossier de l'année, si le navigateur peut la lire : on y prend les fichiers .csv datés du jour, sinon de la veille.
   2. À défaut, noms attendus FR_E2_AAAA-MM-JJ.csv. Chaque échec est noté, pour savoir s'il vient du nom ou du navigateur. */
function lcsqaLire(silencieux){
  if(GEO.busy || GEO.rejeu) return Promise.resolve(false);                       // pas pendant le rejeu d'une journée passée
  GEO.busy = true; if(!silencieux) geoInfo("Lecture des mesures horaires sur data.gouv.fr…");
  var journal = [], an = parisDate(0).slice(0,4), jours = [parisDate(0),parisDate(-1)];
  function court(u){ return u.indexOf(E2_COPIE)===0 ? "copie GitHub, "+u.slice(E2_COPIE.length) : u.replace(/^https:\/\//,"").replace(/\/lcsqa\/concentrations-de-polluants-atmospheriques-reglementes\/temps-reel/,"/…"); }
  var textes = {};                                                         // fichiers de la copie déjà lus à ce passage
  function lire(u){
    if(textes[u]!=null) return Promise.resolve(textes[u]);
    var ctl = new AbortController(), t = setTimeout(function(){ ctl.abort(); },45000);
    return fetchPre(u,{cache:"no-store",signal:ctl.signal}).then(function(r){ clearTimeout(t);
      if(!r.ok){ journal.push(court(u)+" : code "+r.status); throw 0; } return r.text().then(function(x){ if(u.indexOf(E2_COPIE)===0) textes[u] = x; return x; }); },
      function(){ clearTimeout(t); journal.push(court(u)+" : refusé par le navigateur ou injoignable"); throw 0; });
  }
  var copie = null, luDu = "";                                             // état de la copie GitHub : {maj, fichiers:{date: nom}} ; fichier lu
  var jourParis = function(hk){ return hk.slice(0,10)===jours[0].replace(/-/g,"/"); };
  // 0 h de Paris = 23 h TU de la veille : cette heure est dans le fichier de la veille, lu ensuite et limité au jour de Paris
  // (sans lui, le curseur et l'animation commençaient à 1 h). Facultatif : son absence ne bloque rien.
  function veille(){
    var d = jours[1], c = copie && copie.compacts && copie.compacts[d], n = copie && copie.fichiers && copie.fichiers[d],
        us = luDu.indexOf(E2_COPIE)===0 ? [c,n].filter(Boolean).map(function(x){ return E2_COPIE+x; }) : [E2_BASES[0]+an+"/FR_E2_"+d+".csv"];
    if(!luDu || luDu.indexOf(d)>=0 || !GEO.meas || !us.length) return Promise.resolve();
    return us.reduce(function(ch,u){ return ch.then(function(fait){ if(fait) return true;          // version allégée d'abord, fichier brut en secours
      return lire(u).then(function(txt){ try{ parseE2(txt,true,jourParis); }catch(e){} return true; }).catch(function(){ return false; }); }); },Promise.resolve(false));
  }
  // Premières mesures du jour pas encore publiées en métropole : mesures de la soirée de la veille (et celles du jour déjà arrivées outre-mer).
  // Échoue seulement si aucune mesure n'est lisible : la page montre alors les stations de démonstration.
  function nuit(){
    var auj = jours[0].replace(/-/g,"/"), hier = jours[1].replace(/-/g,"/"), nj = luDu ? maxVal(metroHeures(GEO.meas,auj)) : 0;
    if(nj>=NUIT.MIN) return Promise.resolve();
    var S = {meas:GEO.meas, hours:GEO.hours, counts:GEO.counts, exclus:GEO.exclus, traf:GEO.traf, sim:GEO.sim, nuit:GEO.nuit}, lus = 0;
    var garder = function(hk){ return hk.slice(0,10)===auj || (hk.slice(0,10)===hier && +hk.slice(11,13)>=NUIT.H0); };
    return [jours[1],jours[0]].reduce(function(ch,d){ return ch.then(function(){
      var us = [copie && copie.compacts && copie.compacts[d], copie && copie.fichiers && copie.fichiers[d]].filter(Boolean).map(function(x){ return E2_COPIE+x; });
      return us.reduce(function(c2,u){ return c2.then(function(fait){ if(fait) return true;
        return lire(u).then(function(txt){ parseE2(txt,lus>0,garder); lus++; return true; }).catch(function(){ return false; }); }); },Promise.resolve(false));
    }); },Promise.resolve()).then(function(){
      var nh = lus ? metroHeures(GEO.meas,hier) : {}, mx = maxVal(nh);
      if(mx<NUIT.MIN || mx<=nj){                                             // veille illisible ou moins fournie : on garde ce qui avait été lu
        Object.keys(S).forEach(function(k){ GEO[k] = S[k]; }); geoReset();
        if(!luDu) throw 0; return;
      }
      GEO.nuit = {jour:auj, fin:Object.keys(nh).filter(function(h){ return nh[h]>=0.4*mx; }).sort().pop()};
      GEO.copieMaj = copie && copie.maj || null; GEO.origine = "data.gouv.fr (mesures de la veille), par la copie GitHub";
    });
  }
  var depuisCopie = lire(E2_COPIE+"etat.json").then(function(txt){
    var j = JSON.parse(txt), out = []; copie = j;
    jours.forEach(function(d){ var c = j.compacts && j.compacts[d], n = j.fichiers && j.fichiers[d]; if(c) out.push(E2_COPIE+c); if(n) out.push(E2_COPIE+n); });   // version allégée d'abord, fichier brut en secours
    if(!out.length) journal.push("copie GitHub lue, mais sans fichier du "+frDate(jours[0])+" ni de la veille");
    return out;
  }).catch(function(e){ if(e!==0) journal.push("copie GitHub : état illisible"); return []; });
  var liste = depuisCopie.then(function(c){ return c.length ? c : lire(E2_BASES[0]+an+"/").then(function(html){
    var noms = {}; (html.match(/[A-Za-z0-9_.\-]+\.csv/g)||[]).forEach(function(n){ noms[n] = 1; });
    var out = [];
    jours.forEach(function(d){ var d2 = d.replace(/-/g,""); Object.keys(noms).sort().reverse().forEach(function(n){ if(n.indexOf(d)>=0 || n.indexOf(d2)>=0) out.push(E2_BASES[0]+an+"/"+n); }); });
    if(!out.length) journal.push("liste du dossier lue, mais aucun fichier .csv daté du "+frDate(jours[0])+" ou de la veille");
    return out;
  }).catch(function(){ return []; }); });
  return liste.then(function(urls){
    jours.forEach(function(d){ E2_BASES.forEach(function(b){ var u = b+an+"/FR_E2_"+d+".csv"; if(urls.indexOf(u)<0) urls.push(u); }); });
    function suivant(i){
      if(i>=urls.length) return Promise.reject(0);
      return lire(urls[i]).then(function(txt){
        try{ parseE2(txt,false,jourParis); }catch(e){ journal.push(court(urls[i])+" : "+e.message); throw 0; }
        luDu = urls[i];
        var hm = function(d){ return d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}); };
        if(urls[i].indexOf(E2_COPIE)===0){
          var dm = copie && copie.maj ? new Date(copie.maj) : null, vieux = dm && !isNaN(dm) && Date.now()-dm>3*36e5; GEO.copieMaj = copie && copie.maj || null;
          GEO.origine = "data.gouv.fr ("+urls[i].split("/").pop()+"), par la copie GitHub"+(dm && !isNaN(dm) ? " de "+hm(dm)+(vieux ? " (ancienne de plus de 3 h)" : "") : "")+", lu à "+hm(new Date());
        }else GEO.origine = "data.gouv.fr ("+urls[i].split("/").pop()+"), lu à "+hm(new Date());
      }).catch(function(){ return suivant(i+1); });
    }
    return suivant(0);
  }).then(function(){ return veille(); },function(){}).then(function(){ return nuit(); }).then(function(){ return prevhLire(); }).then(function(){
    GEO.busy = false; GEO.msg = ""; GEO.msgDetail = null; GEO.ajout = false; geoLireMontrer(false); geoCache(); geoPrepare(); refresh(); return true;
  },function(){
    GEO.busy = false; GEO.lcsqaJournal = journal; geoLireMontrer(true);
    if(!silencieux){
      var dg = journal.filter(function(l){ return !/^copie GitHub/.test(l); }), cg = journal.filter(function(l){ return /^copie GitHub/.test(l); });
      var refus = dg.length && dg.every(function(l){ return /refusé/.test(l); }), absent = dg.some(function(l){ return /code 404/.test(l); });
      GEO.msg = "Mesures non lues : "+(cg.some(function(l){ return /code 404/.test(l); }) ? "copie GitHub absente (tâche de copie non installée ou pas encore passée) ; " : cg.length ? "copie GitHub illisible ; " : "")+
        "data.gouv.fr : "+(refus ? "lecture refusée par le navigateur (autorisation absente sur files.data.gouv.fr)." : absent ? "fichier du jour introuvable." : "échec de lecture.");
      GEO.msgDetail = journal; geoPrepare(); refresh();
    }
    return false;
  });
}
// Bouton « Lire Geod'air » et lien « Autres sources » : masqués quand la lecture automatique réussit, montrés en cas d'échec
function geoLireMontrer(on){
  var el = document.getElementById("geoLire"); if(el) el.style.display = on ? "" : "none";
  if(!on){ var a = document.getElementById("geoAutres"); if(a) a.style.display = "none"; }
}
function readFiles(files){
  var premier = true, ncLus = 0, autres = 0;
  var jobs = [].map.call(files,function(f){
    if(/\.nc$/i.test(f.name)) return new Promise(function(res){
      var rn = new FileReader();
      rn.onload = function(){ lirePrevair(rn.result,f.name).then(function(){ ncLus++; res(""); },function(e){ res(f.name+" : "+e.message); }); };
      rn.onerror = function(){ res(f.name+" : lecture impossible"); }; rn.readAsArrayBuffer(f);
    });
    autres++;
    return new Promise(function(res){
      var rd = new FileReader(), isCsv = /\.csv$/i.test(f.name);
      rd.onload = function(){
        var msg = "";
        try{
          if(isCsv){
            var t = rd.result;
            if(/polluant/i.test(t.slice(0,600))){ parseE2(t,!premier || GEO.ajout); premier = false; GEO.origine = "fichiers chargés à la main"; }
            else{ var sep = t.indexOf(";")>=0 ? ";" : ","; if(parseCoordRows(t.split(/\r?\n/).map(function(l){ return l.split(sep); }))) saveCoords(); else msg = f.name+" : format non reconnu"; }
          }else{ if(parseWorkbook(new Uint8Array(rd.result))) saveCoords(); else msg = f.name+" : aucune coordonnée de station trouvée"; }
        }catch(e){ msg = f.name+" : "+e.message; }
        res(msg);
      };
      rd.onerror = function(){ res(f.name+" : lecture impossible"); };
      if(isCsv) rd.readAsText(f); else rd.readAsArrayBuffer(f);
    });
  });
  Promise.all(jobs).then(function(msgs){
    var m = msgs.filter(Boolean).join(" ; ");
    if(!autres){ prevApplique(m); return; }                                    // seulement des fichiers Prev'air
    GEO.msg = m; GEO.ajout = true; geoCache(); geoPrepare(); prevInfo(""); refresh();
  });
}


function geoInfo(t){ var el = document.getElementById("geoStatus"); if(el) el.innerHTML = t; }
function geoCache(){
  try{ localStorage.setItem("iatmo-geodair-v2",JSON.stringify({jour:parisDate(0),nuit:GEO.nuit||null,a:Date.now(),origine:GEO.origine,meas:GEO.meas,counts:GEO.counts,exclus:GEO.exclus,traf:GEO.traf,coords:GEO.coords})); }catch(e){}
}

/* ---------- Stations de fond ---------- */
// Stations urbaines, périurbaines ou rurales, d'influence « fond » (les rurales sous influence industrielle sont écartées)
function estFond(impl,infl){
  var i = norm(impl), f = norm(infl);
  return (i.indexOf("rural")>=0 || i.indexOf("urbain")>=0) && f.indexOf("fond")>=0;
}
function domaine(lon,lat){
  for(var i=0;i<DROM.length;i++){ var b = DROM[i][2]; if(lon>=b[0]-1 && lon<=b[2]+1 && lat>=b[1]-1 && lat<=b[3]+1) return DROM[i][0]; }
  return (lon>-8 && lon<12 && lat>40 && lat<53) ? "metro" : null;
}
var DOM0 = {metro:[2.5,46.5]}; DROM.forEach(function(d){ DOM0[d[0]] = [(d[2][0]+d[2][2])/2,(d[2][1]+d[2][3])/2]; });
function kmX(dom,lon){ return (lon-DOM0[dom][0])*111.32*Math.cos(DOM0[dom][1]*Math.PI/180); }
function kmY(dom,lat){ return (lat-DOM0[dom][1])*110.57; }
// Stations fictives de démonstration, utilisées tant que les fichiers réels ne sont pas lus
function simFond(){
  var meas = {}, coords = {}, n = 0, hNow = +new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",hour12:false}).format(new Date()).slice(0,2);
  var d = parisDate(0).replace(/-/g,"/"), hours = [], counts = {};
  for(var h=0;h<=hNow;h++){ var hk = d+" "+(h<10?"0":"")+h; hours.push(hk); counts[hk] = 0; }
  function add(nom,lon,lat,impl,base){
    var code = "SIM"+(1000+n), i = n++, st = {nom:nom,org:"",impl:impl,infl:"Fond",h:{}}, urb = 0;
    CITIES.forEach(function(c){ var dx=(lon-c[0])*73, dy=(lat-c[1])*111; urb += c[2]*Math.exp(-(dx*dx+dy*dy)/(2*c[3]*c[3])); });
    var manque = [i%5===2, i%4===1, i%9===4, i%3===0, i%6!==0];            // polluants non mesurés par cette station
    hours.forEach(function(hk,hh){
      var f = 0.8+0.5*noise(lon*1.1+3,lat*1.7+hh*0.07), v = [
        (base[0]+22*urb)*profil(0,hh)*f, (base[1]-7*urb)*profil(1,hh)*(0.85+0.3*noise(lon*0.8,lat*0.9+hh*0.05)),
        (base[2]+9*urb)*profil(2,hh)*f*(0.7+0.9*noise(lon*0.35+9,lat*0.45)), (base[3]+6*urb)*profil(3,hh)*f*(0.6+1.1*noise(lon*0.35+9,lat*0.45)), 2+1.5*noise(lon*2,lat*2)];
      st.h[hk] = v.map(function(x,p){ return manque[p] ? null : Math.round(Math.max(0,x)*10)/10; }); counts[hk] += 4;
    });
    meas[code] = st; coords[code] = [lon,lat];
  }
  VILLES_GEO.forEach(function(v){ add("Station fictive – "+v[0]+" (urbaine)",v[1]+0.01,v[2]+0.012,"Urbaine",[20,55,17,9]);
    add("Station fictive – "+v[0]+" (périurbaine)",v[1]-0.09,v[2]+0.07,"Périurbaine",[13,62,14,7]); });
  for(var lo=-4.2;lo<8.3;lo+=1.45) for(var la=42.7;la<51;la+=1.05) add("Station fictive rurale "+n,lo+0.5*hash2(n,1),la+0.4*hash2(n,2),"Rurale régionale",[6,68,11,6]);
  DROM.forEach(function(dd){ var b = dd[2]; add("Station fictive – "+dd[1]+" (urbaine)",b[0]+0.45*(b[2]-b[0]),b[1]+0.5*(b[3]-b[1]),"Urbaine",[10,35,22,8]);
    add("Station fictive – "+dd[1]+" (périurbaine)",b[0]+0.6*(b[2]-b[0]),b[1]+0.42*(b[3]-b[1]),"Périurbaine",[6,38,20,7]); });
  return {meas:meas,coords:coords,hours:hours,counts:counts};
}
var VILLES_AASQA = ["Paris","Lyon","Marseille","Toulouse","Bordeaux","Nantes","Rennes","Lille","Strasbourg","Dijon","Orléans","Rouen","Ajaccio",   // capitales régionales, métropole et DROM
  "Fort-de-France","Basse-Terre","Cayenne","Saint-Denis","Mamoudzou"];
var VILLES_GEO = [["Paris",2.3488,48.8534],["Lyon",4.835,45.758],["Marseille",5.38,43.3],["Toulouse",1.444,43.604],["Lille",3.057,50.629],
  ["Strasbourg",7.752,48.573],["Bordeaux",-0.579,44.838],["Orléans",1.909,47.902],["Nantes",-1.553,47.218],["Rennes",-1.678,48.117],
  ["Rouen",1.099,49.443],["Dijon",5.041,47.322],["Ajaccio",8.737,41.919]];
/* ---------- Prévision jusqu'à minuit (prevision/derniere.json de la branche donnees, calculée à chaque passage de la tâche de copie) ----------
   Valeurs prévues aux stations de fond de métropole : climatologie de la station, persistance de l'écart et correction apprise avec la météo AROME
   (note méthodologique, § 6). Elles sont krigées comme les mesures ; une mesure déjà arrivée pour une heure prévue est gardée. */
var PREVH = null, PREVH_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/prevision/derniere.json";
var PREVH_ERR = {NO2:6, O3:13, PM10:10, PM25:5};             // écart quadratique jusqu'à minuit aux stations (test 2026, ZAS écartées, affichage 8 h)
function prevhLire(){
  return fetch(PREVH_URL,{cache:"no-store"}).then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
    var L = j && j.lendemain;                                                    // juste après minuit, prévision du nouveau jour pas encore calculée : celle émise la veille pour ce jour
    if(j && j.jour===parisDate(-1) && L && L.jour===parisDate(0)) j = {jour:L.jour, emis:j.emis, base:j.base, heures:L.heures, stations:L.stations};
    PREVH = j && j.jour===parisDate(0) && j.heures && j.heures.length && j.stations ? j : null;
  }).catch(function(){});
}
function estPrev(hk){ return !!(hk && GEO.prevSet && GEO.prevSet[hk]); }
// Après-demain (depuis le 08/12/2026) : indice journalier prévu aux stations (clé « apres » de la prévision), krigé comme une heure unique
function apresDispo(){ var A = PREVH && PREVH.apres; return !!(A && A.jour && A.stations && Object.keys(A.stations).length>=10); }
function geoPrevAjout(src,list){
  GEO.prevSet = {}; GEO.prevSt = null; GEO.prevFin = null; GEO.prevEmis = PREVH ? PREVH.emis : ""; GEO.prevJour = state.day||0; GEO.prevDemain = false; GEO.prevApres = false;
  if(GEO.sim || !PREVH || PREVH.jour!==parisDate(0)) return null;
  var mx0 = 0, k; for(k in src.counts) if(src.counts[k]>mx0) mx0 = src.counts[k];
  var fin = null; for(var j=src.hours.length-1;j>=0;j--) if((src.counts[src.hours[j]]||0)>=0.4*mx0){ fin = src.hours[j]; break; }
  if(!fin) return null;
  // Après-demain : l'indice journalier prévu (maximum horaire pour NO₂ et O₃, moyenne pour les particules), posé sur une heure fictive de midi
  var A2 = PREVH.apres;
  if(state.day===2 && A2 && A2.jour && A2.stations){
    var hk2 = A2.jour.replace(/-/g,"/")+" 12", st2 = [];
    list.forEach(function(s){
      var v = s.dom==="metro" && A2.stations[s.code]; if(!v || !v.some(function(a){ return a!=null; })) return;
      var h = {}; h[hk2] = [v[0],v[1],v[2],v[3],null]; st2.push(Object.assign({},s,{h:h,prev:true,at:null}));
    });
    if(st2.length>=10){ GEO.prevSet[hk2] = 1; GEO.prevSt = st2; GEO.prevFin = fin; GEO.prevApres = true; return {hours:[hk2]}; }
  }
  // Lendemain (« Demain ») : les 24 heures prévues, expérimentales, sans mesure
  var L = PREVH.lendemain;
  if(state.day===1 && L && L.heures && L.stations){
    var st1 = [];
    list.forEach(function(s){
      var pv = s.dom==="metro" && L.stations[s.code]; if(!pv) return;
      var h = {}; L.heures.forEach(function(hk,i){ var v = pv[i]; if(v && v.some(function(a){ return a!=null; })) h[hk] = [v[0],v[1],v[2],v[3],null]; });
      st1.push(Object.assign({},s,{h:h,prev:true,at:null}));
    });
    var ok1 = L.heures.filter(function(hk){ return st1.filter(function(s){ return s.h[hk]; }).length>=10; });
    if(ok1.length){ ok1.forEach(function(h){ GEO.prevSet[h] = 1; }); GEO.prevSt = st1; GEO.prevFin = fin; GEO.prevDemain = true; return {hours:ok1}; }
  }
  var ix = {}, hs = [];
  var jourP = nuitActive() ? GEO.nuit.jour : fin.slice(0,10);                     // nuit : dernière mesure la veille, heures prévues du jour en cours
  PREVH.heures.forEach(function(h,i){ if(h>fin && h.slice(0,10)===jourP){ ix[h] = i; hs.push(h); } });
  if(!hs.length) return null;
  var st = [];
  list.forEach(function(s){
    var pv = s.dom==="metro" && PREVH.stations[s.code]; if(!pv) return;
    var h = {};
    hs.forEach(function(hk){
      var v = pv[ix[hk]], m = s.h[hk], o = [null,null,null,null,m ? m[4] : null], n = 0;
      for(var p=0;p<4;p++){ var x = m && m[p]!=null ? m[p] : (v ? v[p] : null); if(x!=null){ o[p] = x; n++; } }
      if(n) h[hk] = o;
    });
    st.push(Object.assign({},s,{h:h,prev:true,at:null}));
  });
  var ok = hs.filter(function(hk){ return st.filter(function(s){ return s.h[hk]; }).length>=10; });
  if(!ok.length) return null;
  ok.forEach(function(h){ GEO.prevSet[h] = 1; }); GEO.prevSt = st; GEO.prevFin = fin;
  return {hours:src.hours.filter(function(h){ return !GEO.prevSet[h] && h.slice(0,10)===jourP; }).concat(ok).sort()};
}
function nuitActive(){ return !!(GEO.nuit && !GEO.sim && !GEO.rejeu); }
var PREVH_ERR1 = {NO2:6, O3:15, PM10:8, PM25:5.5};           // lendemain : écart quadratique sur les 24 heures aux stations (test 2026, ZAS écartées, météo de l'archive ; PM10 avec CAMS : 7,4 sur 2026 tenue à l'écart, majoré pour l'échéance réelle)
var PREVH_ERR2 = {NO2:11, O3:14, PM10:5, PM25:3};           // après-demain : écart quadratique de l'indice journalier aux stations (9 août-23 novembre 2026, météo ARPEGE prévue 2 à 3 jours avant ; PM10 avec CAMS : 2025-2026 et automne 2026, calculs émis la veille)
function prevhErrTxt(){ var e = GEO.prevApres ? PREVH_ERR2 : GEO.prevDemain ? PREVH_ERR1 : PREVH_ERR; return "NO₂ ≈ "+frSig(e.NO2)+", O₃ ≈ "+frSig(e.O3)+", PM₁₀ ≈ "+frSig(e.PM10)+", PM₂,₅ ≈ "+frSig(e.PM25)+" µg/m³"; }
function prevhEmisTxt(){ var d = PREVH && new Date(PREVH.emis); return d && !isNaN(d) ? d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).replace(":"," h ") : "—"; }
/* ---------- Prévision outre-mer : de la dernière heure mesurée d'un territoire jusqu'à 24 h plus tard ----------
   Les mesures des DROM arrivent avec plusieurs heures de retard. Au lieu de garder la dernière heure mesurée, la carte krige une valeur
   prévue à chaque station de fond : Ĉ(t+k) = max(0, Clim(t+k) + α(k)·[C(t) − Clim(t)]), t = dernière mesure de la station (k ≤ 24 h),
   Clim = médiane de la station par type de jour (semaine, week-end) et heure locale (Geod'air 2023 – novembre 2026, lignes invalides écartées),
   α(k) appris sur les mêmes données ; SO₂ : dernière mesure gardée. Pas de correction météo : elle n'a pas été apprise outre-mer.
   Test 2026 (appris sur 2025) : écart quadratique réduit, par rapport à la dernière mesure gardée, de 12 à 34 % pour le NO₂, de 6 à 32 % pour l'O₃,
   de 2 à 12 % pour les particules selon l'échéance (1 à 24 h). Désactivable par ?prevom=0. */
var DROM_PREV = {on:!/[?&]prevom=0(&|$)/.test(location.search), K:24};
var DROM_CLIM = DONNEE("src/donnees/climatologie_drom.json");   // station → NO₂, O₃, PM₁₀, PM₂,₅ : 48 médianes (semaine 0 à 23 h, puis week-end 0 à 23 h, heure locale), null si non mesuré
var DROM_ALPHA = [[0.81,0.66,0.58,0.52,0.48,0.45,0.43,0.42,0.42,0.42,0.42,0.42,0.41,0.4,0.39,0.39,0.4,0.4,0.41,0.43,0.46,0.49,0.54,0.56],[0.94,0.9,0.85,0.82,0.79,0.76,0.74,0.72,0.71,0.7,0.69,0.69,0.68,0.68,0.68,0.68,0.69,0.69,0.7,0.71,0.72,0.73,0.74,0.75],[0.95,0.91,0.88,0.85,0.83,0.8,0.78,0.76,0.74,0.72,0.7,0.69,0.68,0.66,0.65,0.64,0.63,0.62,0.61,0.6,0.59,0.58,0.57,0.56],[0.92,0.86,0.83,0.8,0.78,0.75,0.73,0.71,0.69,0.67,0.66,0.64,0.62,0.61,0.59,0.58,0.57,0.56,0.54,0.53,0.52,0.52,0.51,0.5]];   // α(k), k = 1 à 24 h
var DROM_ERR = [[2.6,3.3,3.6,3.8,3.9,4.0,4.0,4.0,4.1,4.0,4.0,4.0,4.1,4.1,4.1,4.1,4.1,4.1,4.1,4.0,4.0,3.9,3.7,3.6],[5.1,6.8,7.9,8.6,9.1,9.6,9.9,10.2,10.4,10.5,10.6,10.7,10.7,10.8,10.8,10.7,10.6,10.6,10.5,10.3,10.1,10.0,9.8,9.7],[5.3,7.0,8.2,9.1,9.8,10.4,10.9,11.4,11.7,12.1,12.4,12.6,12.9,13.2,13.4,13.6,13.8,13.9,14.1,14.2,14.3,14.4,14.6,14.7],[2.5,3.1,3.5,3.8,4.0,4.2,4.4,4.5,4.6,4.7,4.8,4.9,5.0,5.1,5.2,5.3,5.3,5.4,5.4,5.5,5.5,5.6,5.6,5.7]];   // écart quadratique aux stations à k h d'échéance (appris sur 2025, test 2026, µg/m³)
function prevDom(dom,hk){ var d = GEO.domPrev && GEO.domPrev[dom]; return !!(d && hk && d.set[hk]); }
function estPrevD(dom,hk){ return !dom || dom==="metro" ? estPrev(hk) : prevDom(dom,hk); }   // heure prévue sur ce territoire
function domClim(code,p,t,dom){                    // climatologie de la station à l'instant t (TU), en heure locale
  var c = DROM_CLIM[code], v = c && c[p], dec = DEC_DROM[dom]; if(!v || dec==null) return null;
  var l = new Date(t+dec*36e5), we = l.getUTCDay()===0 || l.getUTCDay()===6 ? 1 : 0; return v[we*24+l.getUTCHours()];
}
/* ---------- Demain et Après-demain outre-mer : PM₁₀ seuls, moyenne de la journée (heure locale) ----------
   Valeurs prévues par prevision.py aux stations de Guadeloupe, de Martinique et de Guyane (clé « outremer » : dernières mesures, saison et poussières
   désertiques du modèle CAMS mondial), krigées comme les mesures. Une seule valeur par jour : la même à toutes les heures de « Demain ».
   Erreur : écart quadratique aux stations selon le niveau prévu, car les pics sont plus mal prévus que les jours ordinaires. */
function geoDomJour(list){
  var O = PREVH && PREVH.outremer, hs = GEO.hoursUse||[], V = O && O.jours && hs.length ? O.jours[hs[0].slice(0,10).replace(/\//g,"-")] : null;
  if(!V || !O.erreur || !O.erreur.bornes) return;
  DROM.forEach(function(d){
    var err = O.erreur[d[0]], set = {}; if(!err) return;
    var st = list.filter(function(s){ return s.dom===d[0] && V[s.code]!=null; }).map(function(s){
      var h = {}; hs.forEach(function(hk){ h[hk] = [null,null,V[s.code],null,null]; }); return Object.assign({},s,{h:h,prev:true,at:null}); });
    if(!st.length) return;
    hs.forEach(function(hk){ set[hk] = 1; });
    GEO.domPrev[d[0]] = {set:set, st:st, jour:true, err:err, bornes:O.erreur.bornes};
  });
}
function omHint(){ return DROM.some(function(d){ return domJour(d[0],geoHour()); }) ? " Guadeloupe, Martinique et Guyane : PM₁₀ seuls, moyenne de la journée, avec les poussières désertiques du modèle CAMS." : ""; }
function domJour(dom,hk){ return prevDom(dom,hk) && !!GEO.domPrev[dom].jour; }       // territoire dont seule la moyenne journalière des PM₁₀ est prévue
function domErrPrev(dom,hk,p,v){                   // écart quadratique de la prévision outre-mer aux stations : selon le niveau (jour) ou l'échéance (heure)
  var d = GEO.domPrev && GEO.domPrev[dom]; if(!d) return null;
  if(!d.jour) return DROM_ERR[p][domPrevEch(dom,hk)-1];
  if(p!==2 || v==null) return null;
  var i = 0; while(i<d.bornes.length && v>=d.bornes[i]) i++; return d.err[i];
}
var AASQA_OM = {"971":["de Gwad'Air","https://www.gwadair.fr"], "972":["de Madininair","https://www.madininair.fr"], "973":["d'Atmo Guyane","https://www.atmo-guyane.org"]};
function geoDomPrev(list){
  GEO.domPrev = {};
  if((GEO.prevDemain || GEO.prevApres) && DROM_PREV.on && !GEO.sim && !GEO.rejeu) geoDomJour(list);
  if(!DROM_PREV.on || GEO.sim || GEO.prevDemain || GEO.prevApres || GEO.rejeu) return;
  var hs = GEO.hoursUse||[];
  if(nuitActive()) hs = (GEO.hoursHier||[]).concat(hs).filter(function(h,i,a){ return a.indexOf(h)===i; }).sort();   // nuit : la dernière mesure du territoire peut être de la veille
  if(hs.length<2) return;
  var T = hs.map(cleTU), KM = DROM_PREV.K*36e5;
  DROM.forEach(function(d){
    var dom = d[0], st = list.filter(function(s){ return s.dom===dom; }); if(!st.length) return;
    var fin = -1;                                  // dernière heure où une station de fond du territoire mesure (comme domHour)
    for(var i=hs.length-1;i>=0 && fin<0;i--) if(st.some(function(s){ var v = s.h[hs[i]]; return v && v.some(function(a){ return a!=null; }); })) fin = i;
    if(fin<0 || fin===hs.length-1) return;
    var X = st.map(function(s){                    // dernière mesure de chaque polluant à la station (24 h au plus avant cette heure)
      var b = [];
      for(var p=0;p<5;p++) for(var j=fin;j>=0 && T[fin]-T[j]<=KM;j--){ var v = s.h[hs[j]]; if(v && v[p]!=null){ b[p] = {v:v[p], t:T[j]}; break; } }
      return {s:s, b:b, c:Object.assign({},s,{h:{},prev:true,at:null})};
    });
    var set = {}, n = 0;
    for(var j=fin+1;j<hs.length;j++){
      if(!isFinite(T[j]) || T[j]-T[fin]>KM) break;
      var ok = false;
      X.forEach(function(x){
        var o = [null,null,null,null,null], m = 0;
        for(var p=0;p<5;p++){
          var b = x.b[p]; if(!b) continue; var k = Math.round((T[j]-b.t)/36e5); if(k<1 || k>DROM_PREV.K) continue;
          if(p===4){ o[4] = b.v; m++; continue; }                                  // SO₂ : dernière mesure gardée
          var c1 = domClim(x.s.code,p,T[j],dom), c0 = domClim(x.s.code,p,b.t,dom);
          o[p] = c1==null || c0==null ? b.v : Math.max(0,c1+DROM_ALPHA[p][k-1]*(b.v-c0)); m++;   // station sans climatologie : dernière mesure
        }
        if(m){ x.c.h[hs[j]] = o; ok = true; }
      });
      if(ok){ set[hs[j]] = 1; n++; }
    }
    if(n) GEO.domPrev[dom] = {set:set, st:X.map(function(x){ return x.c; }), fin:hs[fin]};
  });
}
function domPrevEch(dom,hk){ var d = GEO.domPrev && GEO.domPrev[dom]; return d ? Math.max(1,Math.min(DROM_PREV.K,Math.round((cleTU(hk)-cleTU(d.fin))/36e5))) : 0; }
function domPrevTxt(dom,hk){                        // détail de la fiche : méthode et erreur à l'échéance
  var d = GEO.domPrev && GEO.domPrev[dom]; if(!d) return "";
  if(d.jour) return "Prévision outre-mer : moyenne des PM₁₀ sur la journée (heure locale), calculée par Quel Air à chaque station à partir des mesures des derniers jours, de la saison et des poussières désertiques prévues par le modèle mondial CAMS (Copernicus), puis krigée. Les autres polluants ne sont pas prévus. Test sur 2023-2026 : environ un épisode de poussières sur deux annoncé, et des pics souvent sous-estimés ; l'erreur affichée (±) croît donc avec le niveau prévu."+(dom==="973" ? " En Guyane, les prévisions réelles de l'automne 2026 n'ont presque rien apporté de plus que les seules mesures : prévision à lire avec prudence jusqu'à la saison des poussières." : "")+" Méthodologie § 5.9.";
  var k = domPrevEch(dom,hk), e = function(p){ return frSig(DROM_ERR[p][k-1]); };
  return "Heure prévue outre-mer : valeurs aux stations calculées par Quel Air à partir de la dernière mesure de chaque station (mesures du territoire jusqu'à "+(+d.fin.slice(11,13))+" h, heure de Paris) : climatologie de la station selon le type de jour et l'heure locale, plus l'écart de la dernière mesure à cette climatologie, qui s'atténue avec l'échéance ; puis krigées. SO₂ : dernière mesure gardée. Erreur quadratique aux stations à "+k+" h d'échéance (test 2026) : NO₂ ≈ "+e(0)+", O₃ ≈ "+e(1)+", PM₁₀ ≈ "+e(2)+", PM₂,₅ ≈ "+e(3)+" µg/m³.";
}
// Ozone : stations où le classifieur donne une probabilité d'au moins 0,9 que le maximum horaire du jour dépasse 130 µg/m³
function prevhOzone(){
  var o = PREVH && PREVH.o3_130 && PREVH.o3_130.probabilites; if(!o) return [];
  return Object.keys(o).filter(function(c){ return o[c]>=0.9; }).map(function(c){ var m = GEO.meas && GEO.meas[c]; return {code:c,nom:m ? m.nom : c,p:o[c]}; })
    .sort(function(a,b){ return b.p-a.p; });
}
function geoReset(){ GEO.version++; GEO.models = {}; GEO.domH = {}; GEO.stations = null; GEO.key = ""; }
/* Relance de la carte à l'arrivée d'une donnée (calage historique, relief, AROME, vent du calage) : des arrivées rapprochées
   (moins de 80 ms) ne refont les modèles qu'une fois ; entre-temps, les mises à jour non forcées (carte au repos) attendent.
   complet : refresh() (fiche ouverte refermée, légende), sinon updateGeo(true) ; refresh() l'emporte si les deux sont demandés. */
var RELANCE = {t:0, complet:false};
function relanceCarte(modeles,complet){
  if(modeles){ GEO.models = {}; GEO.version++; GEO.key = ""; }
  if(complet) RELANCE.complet = true;
  if(RELANCE.t) return;
  RELANCE.t = setTimeout(function(){ var c = RELANCE.complet; RELANCE.t = 0; RELANCE.complet = false; if(c) refresh(); else updateGeo(true); },80);
}
/* ---------- Valeurs atypiques : test des voisins, à chaque heure ----------
   Une mesure de fond est écartée de la carte (krigeage, population exposée, prévision affichée) quand elle dépasse nettement
   celles des stations de fond voisines du même polluant : au moins 3 voisines ayant une valeur à cette heure, à moins de 150 km
   et sur le même territoire (les 20 plus proches au plus), écart à leur médiane supérieur à D et rapport
   (valeur + 5) / (médiane + 5) supérieur à F. Moins de 3 voisines : seul un plafond de vraisemblance s'applique.
   Seuils calés sur l'archive temps réel du 21 octobre au 8 décembre 2026 (40 valeurs écartées sur 914 000, dont les PM₁₀
   de Bastia Montesoro à 2 748 µg/m³ et l'ozone de Robert Bourg à 318 µg/m³), puis vérifiés sur 2023-2025 : aucune valeur
   d'ozone écartée en trois ans, 0,000 4 à 0,005 % des valeurs horaires pour les autres polluants. Le test ne juge pas la
   mesure fausse : une source très locale (feu, chantier, panache industriel) peut aussi l'expliquer ; elle n'est simplement
   pas représentative du fond. La valeur reste dans la fiche de la station, signalée comme écartée. */
/* ---------- Stations écartées du krigeage d'un polluant (classement des stations de fond, 8 décembre 2026) ----------
   Mesures horaires 2023-2026 au comportement de station trafic (deux méthodes de classement), niveau de NO₂ au-dessus de 90 % des
   stations urbaines de fond à la pointe du matin et environnement routier (BD TOPO et orthophotographie de l'IGN). La mesure reste
   affichée (fiche, étiquette, courbe, export) ; seule la carte krigée, et ce qui en dépend, s'en passe. */
var ECART_KRIG = {};
Object.keys(REGLAGES.ecart_krigeage).forEach(function(c){ var e = REGLAGES.ecart_krigeage[c]; ECART_KRIG[c] = {p:regNumeros(e.polluants), motif:e.motif}; });
function ecarteKrig(s,p){ var e = s && ECART_KRIG[s.code]; return !!(e && e.p.indexOf(p)>=0); }
var ATYP = (function(a){ return {R:a.rayon_km, K:a.voisines_max, NMIN:a.voisines_min, C:a.constante, D:regListe(a.ecart), F:regListe(a.rapport), PLAF:regListe(a.plafond)}; })(REGLAGES.atypiques);   // NO₂, O₃, PM₁₀, PM₂,₅, SO₂
function atypMed(a){ a.sort(function(x,y){ return x-y; }); var n = a.length, m = n>>1; return n%2 ? a[m] : (a[m-1]+a[m])/2; }
function atypTest(p,v,vals){                       // {med, n} si la valeur est atypique, sinon null
  if(vals.length>=ATYP.NMIN){ var med = atypMed(vals); return v-med>ATYP.D[p] && (v+ATYP.C)/(med+ATYP.C)>ATYP.F[p] ? {v:v,med:med,n:vals.length} : null; }
  return v>ATYP.PLAF[p] ? {v:v,med:null,n:vals.length} : null;
}
/* Pic isolé d'une heure : mesure de fond au moins 3 fois plus forte que l'heure d'avant et l'heure d'après (les deux connues) et au moins
   2 fois la médiane des stations voisines, avec un écart d'au moins PIC.T µg/m³ aux deux (NO₂, O₃, PM₁₀ : 40 ; PM₂,₅ : 25 ; SO₂ non testé).
   Archive temps réel du 21 octobre au 23 décembre 2026 : 56 valeurs (0,9 par jour, surtout des PM₁₀) que le test des voisins laissait
   passer ; à moins de 50 km, elles relevaient la carte de 7 µg/m³ en moyenne (41 au plus) pendant l'heure du pic, et leur retrait divise
   par deux l'erreur aux stations voisines à cette heure (14 → 7 µg/m³). La dernière heure n'est pas testée, faute d'heure suivante : sans
   elle, deux valeurs signalées sur trois ne sont pas des pics d'une heure. */
var PIC = {T:regListe(REGLAGES.pic_isole.ecart), F:REGLAGES.pic_isole.rapport_heures, FV:REGLAGES.pic_isole.rapport_voisines};
function picTest(p,v,vp,vn,vals){                  // {v, med, n, pic} si la valeur est un pic isolé, sinon null
  if(!PIC.T[p] || vp==null || vn==null || vals.length<ATYP.NMIN) return null;
  var b = Math.max(vp,vn); if(!(v-b>PIC.T[p] && v>PIC.F*b)) return null;
  var med = atypMed(vals); return v-med>PIC.T[p] && v>PIC.FV*med ? {v:v,med:med,n:vals.length,pic:b} : null;
}
function atypVoisins(list,s){                      // indices des voisines de s dans list (même territoire, 150 km, 20 au plus)
  var d = [];
  for(var j=0;j<list.length;j++){ var t = list[j]; if(t===s || t.code===s.code || t.dom!==s.dom) continue; var dx = s.x-t.x, dy = s.y-t.y, dd = Math.sqrt(dx*dx+dy*dy); if(dd<=ATYP.R) d.push([dd,j]); }
  d.sort(function(a,b){ return a[0]-b[0]; }); return d.slice(0,ATYP.K).map(function(x){ return x[1]; });
}
// Marque les valeurs atypiques de list aux heures données : retirées de s.h, gardées dans s.at[heure][polluant] ; renvoie leur nombre
function atypMarquer(list,hours){
  var N = list.length, vois = list.map(function(s){ return atypVoisins(list,s); }), n = 0;
  hours.forEach(function(hk){
    var hkA = hkDecale(hk,-1), hkS = hkDecale(hk,1);
    for(var p=0;p<5;p++){
      var marques = [];                             // décisions prises sur les valeurs d'origine, puis appliquées
      for(var i=0;i<N;i++){
        var o = list[i].h[hk]; if(!o || o[p]==null) continue;
        var vals = []; vois[i].forEach(function(k){ var q = list[k].h[hk]; if(q && q[p]!=null) vals.push(q[p]); });
        var r = atypTest(p,o[p],vals);
        if(!r && list[i].dom==="metro"){ var oa = list[i].h[hkA], os = list[i].h[hkS]; r = picTest(p,o[p],oa ? oa[p] : null,os ? os[p] : null,vals); }   // pic isolé d'une heure
        if(r) marques.push([i,r]);
      }
      marques.forEach(function(m){ var s = list[m[0]], at = s.at || (s.at = {}); (at[hk] || (at[hk] = []))[p] = m[1]; s.h[hk][p] = null; n++; });
    }
  });
  return n;
}
function atypDe(s,hk,p){ var a = s && s.at && s.at[hk]; return a && a[p] || null; }
function atypListe(hk){                            // valeurs écartées du jour (ou de l'heure hk), dans l'ordre des heures
  var out = [];
  (GEO.stations||[]).forEach(function(s){ if(!s.at) return; Object.keys(s.at).forEach(function(h){ if(hk ? h!==hk : nuitActive() && h.slice(0,10)!==GEO.nuit.jour) return; s.at[h].forEach(function(a,p){ if(a) out.push({s:s,hk:h,p:p,a:a}); }); }); });
  return out.sort(function(x,y){ return x.hk<y.hk ? -1 : x.hk>y.hk ? 1 : x.s.nom<y.s.nom ? -1 : 1; });
}
function atypTxt(a,p){ return POL[p][1]+" : "+fr0(a.v)+" µg/m³"+(a.pic!=null ? " pendant une heure, contre "+fr0(a.pic)+" au plus l'heure d'avant et l'heure d'après, et "+fr0(a.med)+" en médiane pour les "+a.n+" stations voisines" : a.med!=null ? ", contre "+fr0(a.med)+" en médiane pour les "+a.n+" stations voisines" : ", au-delà du plafond de vraisemblance ("+fr0(ATYP.PLAF[p])+"), sans assez de stations voisines pour comparer"); }
// Jours archivés (veille, avant-veille) : même test, les voisines étant lues dans les mêmes fichiers d'archive
function atypArchive(s,out,ms,garde){
  if(GEO.sim || !GEO.stations) return;
  var vo = atypVoisins(GEO.stations,s).map(function(k){ return GEO.stations[k]; }), idx = vo.map(function(t){
    var mm = new Map(), dec = decalageOrg(t.org);
    ms.forEach(function(m){ if(!m || m.err) return; (m.get(t.code)||[]).forEach(function(r){ var hk = cleParis(r[0],dec); if(garde[hk.slice(0,10)]) mm.set(hk,r[1]); }); });
    return mm;
  });
  out.at = {};
  out.forEach(function(v,hk){
    for(var p=0;p<5;p++){
      var c = ARCH_POL[p], x = v[c]; if(x==null) continue;
      var vals = []; idx.forEach(function(mm){ var w = mm.get(hk); if(w && w[c]!=null) vals.push(w[c]); });
      var r = atypTest(p,x,vals);
      if(!r && s.dom==="metro"){ var va = out.get(hkDecale(hk,-1)), vs = out.get(hkDecale(hk,1)); r = picTest(p,x,va ? va[c] : null,vs ? vs[c] : null,vals); }
      if(r){ (out.at[hk] || (out.at[hk] = []))[p] = r; v[c] = null; }
    }
  });
}
// Constitue la liste des stations de fond utilisables (réelles si les deux fichiers sont lus, fictives sinon)
function geoPrepare(){
  var R = GEO.relecture;
  if(R && R.sig===JSON.stringify(GEO.counts||{}) && !GEO.sim && GEO.stations && GEO.prevEmis===(PREVH ? PREVH.emis : "") && GEO.prevJour===(state.day||0)){ return; }   // relecture sans nouvelle mesure ni nouvelle prévision : rien à recalculer
  var src;
  if(GEO.meas && Object.keys(GEO.meas).some(coordDe)){ GEO.sim = false; src = {meas:GEO.meas,coords:null,hours:GEO.hours,counts:GEO.counts}; }
  else if(!GEO.lu1){ GEO.sim = false; GEO.stations = null; setTimeout(statutVue,0); return; }   // première lecture en cours : « Lecture des mesures horaires… »
  else{ GEO.sim = true; src = GEO.demo || (GEO.demo = simFond()); }               // lecture impossible : valeurs de démonstration
  // Heures de tête trop peu renseignées écartées (garde-fou) : le fichier du jour est limité au jour de Paris et 0 h est reprise
  // du fichier de la veille (depuis le 27 novembre) ; si ce dernier manque, le curseur et l'animation commencent à 1 h.
  if(!GEO.sim && src.hours.length>1){
    var mxT = 0; src.hours.forEach(function(h){ if((src.counts[h]||0)>mxT) mxT = src.counts[h]; });
    var i0 = 0; while(i0<src.hours.length-1 && (src.counts[src.hours[i0]]||0)<0.4*mxT) i0++;
    if(i0) src = {meas:src.meas,coords:src.coords,hours:src.hours.slice(i0),counts:src.counts};
  }
  var list = [], sans = 0, ecart = 0;
  Object.keys(src.meas).forEach(function(code){
    var st = src.meas[code];
    var c = src.coords ? src.coords[code] : coordDe(code); if(!c){ sans++; return; }
    var dom = domaine(c[0],c[1]); if(!dom) return;
    list.push({code:code,nom:st.nom,org:st.org,type:[st.impl,st.infl].filter(Boolean).join(" · "),lon:c[0],lat:c[1],dom:dom,x:kmX(dom,c[0]),y:kmY(dom,c[1]),h:st.h,at:st.at || (st.at = {})});
  });
  if(!GEO.sim && GEO.exclus) Object.keys(GEO.exclus).forEach(function(c){ if(!src.meas[c]) ecart++; });
  if(!GEO.sim) atypMarquer(list,src.hours);                                         // valeurs atypiques (test des voisins) retirées avant tout calcul
  var pv = geoPrevAjout(src,list);                                                  // prévision jusqu'à minuit, après la dernière heure bien mesurée
  if(!GEO.sim && GEO.prevSt) atypMarquer(GEO.prevSt,Object.keys(GEO.prevSet));     // même test sur les valeurs prévues aux stations
  var nuit = nuitActive(), hMes = nuit ? src.hours.filter(function(h){ return h<=GEO.nuit.fin; }) : src.hours;   // nuit sans prévision : dernières heures mesurées, la veille
  GEO.stations = list; GEO.sans = sans; GEO.ecart = ecart; GEO.hoursUse = pv ? pv.hours : hMes; GEO.countsUse = src.counts;
  GEO.hoursMes = nuit ? [] : src.hours; GEO.hoursHier = nuit ? src.hours : null;    // hoursMes : heures mesurées du jour ; hoursHier : soirée de la veille, la nuit
  geoDomPrev(list);                                                                 // outre-mer : valeurs prévues après la dernière heure mesurée du territoire
  GEO.models = {}; GEO.domH = {}; GEO.version++; GEO.key = "";
  if(typeof perfOuvert==="function" && perfOuvert() && !GEO.sim) setTimeout(perfOuvrir,50);
  else if(typeof perfFond==="function" && !GEO.sim) setTimeout(perfFond,5000);       // calcul d'avance de l'onglet Évaluation, quand le navigateur est libre
  // Heure par défaut à revoir quand la liste des heures change, ou quand on passe des stations fictives aux mesures (mêmes heures)
  var HS = GEO.hoursUse, cleH = (GEO.sim ? "fictif|" : "mesures|")+HS.join();             // heures mesurées, puis heures prévues
  if(state.geoI==null || state.geoI>=HS.length || GEO.hoursKey!==cleH || R){
    var mx0 = 0, k; for(k in src.counts) if(src.counts[k]>mx0) mx0 = src.counts[k];
    state.geoI = HS.length-1;
    for(var j=HS.length-1;j>=0;j--) if(!estPrev(HS[j]) && src.counts[HS[j]]>=0.4*mx0){ state.geoI = j; break; }   // dernière heure suffisamment renseignée
    if(nuit && pv && !GEO.prevDemain && !GEO.prevApres) state.geoI = Math.max(0,HS.indexOf(GEO.nuit.jour+" "+("0"+heureParis()).slice(-2)));   // nuit : heure en cours, prévue
    if(GEO.prevDemain) state.geoI = Math.max(0,HS.findIndex(function(h){ return h.slice(11,13)==="00"; }));   // lendemain : à partir de 0 h
    if(R && R.hk && !R.derniere){ var qk = HS.indexOf(R.hk); if(qk>=0) state.geoI = qk; }        // relecture : l'heure choisie est gardée
    if(ADR_GEOH!=null && !GEO.sim && !ADR_JOUR && !ADR_REJEU){ for(var q=0;q<HS.length;q++) if(HS[q]===ADR_GEOH.j+" "+(ADR_GEOH.h<10?"0":"")+ADR_GEOH.h){ state.geoI = q; break; } ADR_GEOH = null; }   // heure et date demandées par le lien
    GEO.hoursKey = cleH;
  }
  calage();
}
function geoHour(){ return GEO.hoursUse ? GEO.hoursUse[state.geoI] : null; }
var GEO_RELU = Date.now();
function geoRelire(){
  if(document.visibilityState!=="visible" || GEO.busy || !GEO.lu1 || GEO.rejeu || REJEU.busy || (!GEO.copieMaj && !GEO.sim) || Date.now()-GEO_RELU<9.5*60e3) return;
  GEO_RELU = Date.now();
  if(state.dates[0]!==parisDate(0)){                                              // page restée ouverte après minuit : météo et Prev'air du nouveau jour
    state.dates = [parisDate(0),parisDate(1)]; aromeLire();
    PREVJ[0] = {}; PREVJ[1] = {}; PREVJ[2] = {}; PREV_TJ = {1:0, 2:0}; PREV = PREVJ[0]; prevAuto(null,0);
  }
  var cle = GEO.hoursKey, sig = JSON.stringify(GEO.countsUse||{}), hk = geoHour(), surDerniere = hk && hk===mesuresFin();
  GEO.relecture = {cle:cle, sig:sig, hk:GEO.sim ? null : hk, derniere:surDerniere};
  lcsqaLire(true).then(function(ok){ if(ok) GEO.relu = new Date(); GEO.relecture = null; geoStatus(); });
}
setInterval(geoRelire,60e3);
document.addEventListener("visibilitychange",geoRelire);

