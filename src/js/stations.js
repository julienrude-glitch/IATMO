/* src/js/stations.js */
/* ================= Stations de fond (option, depuis le 5 décembre) =================
   Pastille colorée par la classe de la mesure à l'heure affichée ; étiquette (zoom 8 et plus) : la mesure, puis la valeur krigée
   au même point. La carte ne passe pas exactement par les mesures : le variogramme a un effet de pépite (variabilité à très courte
   distance, erreur de mesure). Fiche au clic : la mesure de chaque polluant (aux heures prévues : la prévision Quel Air en ce point,
   valeur krigée des prévisions aux stations), puis la courbe de la mesure heure par heure, prolongée en tirets par la prévision.
   En mode « Indice », l'étiquette compare mesure et valeur krigée sur les seuls polluants mesurés à la station. Heures prévues :
   pastille grise, pas de mesure. */
var STA = {on:false, lien:false, cle:""};
function staCouches(){
  if(map.getSource("stations")) return;
  map.addSource("stations",{type:"geojson",data:{type:"FeatureCollection",features:[]}});
  var col = colorExpr(["get","q"]); col[col.length-1] = "rgba(150,165,175,0.6)";
  map.addLayer({id:"stations",type:"circle",source:"stations",layout:{visibility:"none"},
    paint:{"circle-radius":["interpolate",["linear"],["zoom"],5,3.5,8,6,12,8],"circle-color":col,
      "circle-stroke-color":"#ffffff","circle-stroke-width":["interpolate",["linear"],["zoom"],5,1,9,1.6]}},"reg-nom");
  map.addLayer({id:"stations-lbl",type:"symbol",source:"stations",minzoom:8,layout:{visibility:"none",
      "text-field":["case",["==",["get","m"],""],["format",["get","c"],{"font-scale":0.82}],["format",["get","m"],{},"\n",{},["get","c"],{"font-scale":0.82}]],
      "text-font":["Source Sans Pro Regular"],"text-size":13.5,"text-anchor":"top","text-offset":[0,0.7],"text-optional":true},
    paint:{"text-color":"#ffffff","text-halo-color":"rgba(7,18,26,0.92)","text-halo-width":1.5}},"reg-nom");
  map.on("mouseenter","stations",function(){ map.getCanvas().style.cursor = "pointer"; });
  map.on("mouseleave","stations",function(){ map.getCanvas().style.cursor = ""; });
}
function staMesure(s,hk,p){ var v = s.h[hk]; return v && v[p]!=null ? v[p] : null; }
function staPolsMesures(s){                                                      // polluants mesurés au moins une heure
  if(s.__pm && s.__pmv===GEO.version) return s.__pm;
  var pm = [false,false,false,false,false];
  (GEO.hoursHier||GEO.hoursMes||[]).forEach(function(h){ var v = s.h[h]; if(v) for(var p=0;p<5;p++) if(v[p]!=null) pm[p] = true; });
  s.__pm = pm; s.__pmv = GEO.version; return pm;
}
// Vue journée : pire classe mesurée de la journée à la station ; étiquette : maximum horaire mesuré (ou classe en mode Indice) et son heure
function staJourMax(s){
  var r = [null,null,null,null,null];
  (GEO.hoursUse||[]).forEach(function(hk){ if(estPrev(hk)) return; for(var p=0;p<5;p++){ var v = staMesure(s,hk,p); if(v!=null && (!r[p] || v>r[p].v)) r[p] = {v:v, hk:hk, q:classeG(p,v)}; } });
  return r;
}
// Aucune heure mesurée ce jour-là (Demain, ou juste après minuit) : pastille grise, comme aux heures prévues ; la fiche donne le maximum prévu
function staJourMaxPrev(s){
  var r = [null,null,null,null,null], pm = staPolsMesures(s);
  (GEO.hoursUse||[]).forEach(function(hk){ if(!domHour(s.dom,hk)) return; for(var p=0;p<5;p++){ var gm = pm[p] ? geoModel(p,hk,s.dom) : null, v = gm ? geoVal(gm,p,s.x,s.y,s.lon,s.lat) : null; if(v!=null && (!r[p] || v>r[p].v)) r[p] = {v:v, hk:hk, q:classeG(p,v)}; } });
  return r;
}
function staDonneesJour(){
  var out = [], P = state.pol==="idx" ? -1 : +state.pol, hs = GEO.hoursUse||[], vus = {};
  if(!jourHeures().mes){
    GEO.stations.forEach(function(s){
      var v = vus[s.dom] || (vus[s.dom] = {hd:hs.map(function(h){ return domHour(s.dom,h); }).filter(Boolean)[0]}), pm = staPolsMesures(s);
      if(!v.hd || !pm.some(function(m,p){ return m && (P<0 || p===P) && (p===2 || !domJour(s.dom,v.hd)); })) return;      // outre-mer, demain : PM₁₀ seuls
      out.push({type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{code:s.code,q:0,m:"",c:"pas encore de mesure"}});
    });
    return out;
  }
  GEO.stations.forEach(function(s){
    var mx = staJourMax(s), q = 0, hk = null, m = "";
    if(P>=0){ if(!mx[P]) return; q = mx[P].q; hk = mx[P].hk; m = fr0(mx[P].v); }
    else{ for(var p=0;p<5;p++) if(mx[p] && (mx[p].q>q || (mx[p].q===q && mx[p].hk<hk))) { q = mx[p].q; hk = mx[p].hk; } if(!q) return; m = lib(q); }
    out.push({type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{code:s.code,q:q,m:m,c:"max. à "+(+hk.slice(11,13))+" h"}});
  });
  return out;
}
function staDonnees(){
  var hk = geoHour(), out = [], P = state.pol==="idx" ? -1 : +state.pol, mods = {};
  if(!GEO.stations || !hk) return out;
  if(jourActif()) return staDonneesJour();
  GEO.stations.forEach(function(s){
    var cm = mods[s.dom];
    if(!cm){ cm = mods[s.dom] = {hd:domHour(s.dom,hk),gm:[]}; for(var p0=0;p0<5;p0++) cm.gm[p0] = cm.hd ? geoModel(p0,hk,s.dom) : null; }
    if(!cm.hd) return;
    var prv = estPrevD(s.dom,cm.hd), pm = staPolsMesures(s), mes = [], krg = [], p;
    for(p=0;p<5;p++){ mes[p] = prv ? null : staMesure(s,cm.hd,p); krg[p] = cm.gm[p] ? geoVal(cm.gm[p],p,s.x,s.y,s.lon,s.lat) : null; }
    var q = 0, k = 0, m = "", c = "";
    if(P>=0){
      var atP = !prv && mes[P]==null && atypDe(s,cm.hd,P);                         // valeur atypique : pastille grise, « écartée »
      if(!atP && (prv ? !pm[P] : mes[P]==null)) return;                            // station qui ne mesure pas ce polluant
      if(krg[P]==null) return;
      if(atP){ q = 0; m = fr0(atP.v)+" ⚠ écartée"; }
      else if(!prv){ q = classeG(P,mes[P]); m = fr0(mes[P])+(ecarteKrig(s,P) ? " · hors carte" : ""); }
      c = "krigé "+fr0(krg[P]);
    } else {
      var une = false;
      for(p=0;p<5;p++){
        var vu = prv ? pm[p] : mes[p]!=null; if(!vu || krg[p]==null) continue; une = true;
        if(!prv) q = Math.max(q,classeG(p,mes[p])); k = Math.max(k,classeG(p,krg[p]));
      }
      if(!une) return;
      if(!prv) m = lib(q);
      c = "krigé : "+lib(k);
    }
    out.push({type:"Feature",geometry:{type:"Point",coordinates:[s.lon,s.lat]},properties:{code:s.code,q:q,m:m,c:c}});
  });
  return out;
}
function staMaj(force){
  if(!STA || !staVisible() || !map.getSource("stations")) return;
  var cle = [GEO.version,jourActif() ? "J"+GEO.hoursUse.length : geoHour(),state.pol,state.g25,GEO.stations ? GEO.stations.length : 0].join("|");
  if(!force && cle===STA.cle) return;
  STA.cle = cle;
  map.getSource("stations").setData({type:"FeatureCollection",features:staDonnees()});
}
function staActiver(on){
  STA.on = on; staCouches(); staAffichage(); majAdresse();
}
// Stations affichées : case cochée, sauf dans « Après-demain » (indice journalier, sans mesure ni heure : ni pastilles ni case)
function staVisible(){ return !!(STA && STA.on) && !GEO.prevApres; }
function staAffichage(){
  var vu = staVisible(); STA.vu = vu;
  if(map.getLayer("stations")){ map.setLayoutProperty("stations","visibility",vu ? "visible" : "none"); map.setLayoutProperty("stations-lbl","visibility",vu ? "visible" : "none"); }
  if(vu) staMaj(true); else STA.cle = "";
  legPtsMaj();
}
function staFiche(code,ll){
  if(GEO.prevApres) return false;                                                // après-demain : pas de stations
  var s = GEO.stations && GEO.stations.filter(function(a){ return a.code===code; })[0]; if(!s) return false;
  var hk = geoHour(), hd = hk && domHour(s.dom,hk); if(!hd) return false;
  var prv = estPrevD(s.dom,hd), lignes = [], pmj = staPolsMesures(s);
  var atyp = [];
  for(var p=0;p<5;p++){                                                          // mesure ; aux heures prévues, prévision Quel Air (valeur krigée)
    var v = null;
    if(!prv) v = staMesure(s,hd,p);
    else if(pmj[p]){ var gm = geoModel(p,hk,s.dom); v = gm ? geoVal(gm,p,s.x,s.y,s.lon,s.lat) : null; }
    if(v==null){
      var at = !prv && atypDe(s,hd,p);                                            // valeur atypique : montrée, mais écartée de la carte
      if(at){ atyp.push(atypTxt(at,p)); lignes.push('<tr class="atyp"><td>'+POL[p][1]+'</td><td title="Valeur atypique, écartée de la carte">'+sw(-1)+fr0(at.v)+' ⚠</td></tr>'); }
      continue;
    }
    var sv = prv && p<4 ? (s.dom==="metro" ? sigPrevMetro(p,hd,v) : domErrPrev(s.dom,hd,p,v)) : null;   // heure prévue : erreur de la prévision à la station
    lignes.push("<tr><td>"+POL[p][1]+"</td><td>"+sw(classeG(p,v))+fr0(v)+(sv!=null ? " <small>± "+frSig(sv)+"</small>" : "")+swNom(classeG(p,v))+"</td></tr>");
  }
  var dj = domJour(s.dom,hd), vjr = jourActif() && !dj, vjp = vjr && !jourHeures().mes, prt = vjr ? vjp : prv;   // vjp : journée sans mesure encore ; prt : la fiche montre des valeurs prévues
                           // dj : outre-mer, moyenne prévue des PM₁₀ sur la journée
  if(vjr){                                                                       // vue journée : maximum horaire mesuré de chaque polluant et son heure
    var mx = vjp ? staJourMaxPrev(s) : staJourMax(s); lignes = []; atyp = [];
    for(p=0;p<5;p++) if(mx[p]) lignes.push("<tr><td>"+POL[p][1]+"</td><td>"+sw(mx[p].q)+fr0(mx[p].v)+" <small>à "+(+mx[p].hk.slice(11,13))+" h</small>"+swNom(mx[p].q)+"</td></tr>");
  }
  var impl = s.type ? s.type.split(" · ")[0].toLowerCase() : "";
  var h = '<div class="pp"><h3>'+esc(s.nom)+'</h3><div class="src">Station de fond'+(impl && impl!=="fond" ? " "+esc(impl) : "")+(s.org ? " · "+esc(s.org) : "")+"<br>"+
    (vjp ? "Vue journée du "+jourHeures().jour.slice(0,5)+" : maximum horaire prévu, pas encore de valeurs aux stations" : vjr ? "Geod'air · vue journée du "+jourHeures().jour.slice(0,5)+" : maximum horaire mesuré"+(jourHeures().fin ? " (mesures jusqu'à "+(+jourHeures().fin.slice(11,13))+" h)" : "")
      : (dj ? "Prévision expérimentale des PM₁₀, moyenne de la journée du "+frDate(hd.slice(0,10).replace(/\//g,"-"))+" (heure locale)" : prv ? "Heure prévue ("+geoHeureTxt(hd)+") : pas encore de mesure"+(s.dom!=="metro" && GEO.domPrev[s.dom] ? " ; prévision à partir des mesures de "+(+GEO.domPrev[s.dom].fin.slice(11,13))+" h" : "") : "Geod'air · mesure du "+geoHeureTxt(hd))+(hd!==hk ? " (dernière heure disponible pour ce territoire)" : ""))+"</div>"+
    (lignes.length ? '<table class="sta"><tr><th></th><th>'+(vjp ? "Maximum prévu" : vjr ? "Maximum mesuré" : prv ? "Prévu" : "Mesuré")+'</th></tr>'+lignes.join("")+"</table>" : '<p class="muted">'+(vjp ? "Pas de prévision à cette station." : vjr ? "Pas de mesure aujourd'hui." : "Pas de mesure à cette heure.")+'</p>')+
    (ECART_KRIG[s.code] ? '<p class="atypNote">⊘ <b>Station écartée du krigeage '+ECART_KRIG[s.code].p.map(function(q){ return POL_ART[q] ? POL_ART[q].replace(/^le |^l'|^les /,function(x){ return x==="le " ? "du " : x==="les " ? "des " : "de l'"; }) : POL[q][1]; }).join(", ")+"</b> – mesures horaires au comportement de station trafic, niveau élevé et environnement routier ("+ECART_KRIG[s.code].motif+") : la mesure reste affichée, la carte s'en passe (méthodologie § 5.1).</p>" : "")+
    (atyp.length ? '<p class="atypNote">⚠ <b>Valeur'+(atyp.length>1 ? "s atypiques, écartées" : " atypique, écartée")+' de la carte</b> – '+atyp.join(" ; ")+". Défaut de mesure ou source très locale : "+(atyp.length>1 ? "elles ne sont pas représentatives" : "elle n'est pas représentative")+" du fond (test des voisins, méthodologie § 5.1).</p>" : "");
  var pj = staPolJour(s,hd,prv);
  var idj = "sta24_"+(++C24.n);
  h += '<div class="maj">µg/m³ · '+((prt ? "Prévu : prévision Quel Air en ce point (valeur krigée des prévisions aux stations), en attendant la mesure"+(vjp ? ". Courbe : " : " ; ± : erreur typique de la prévision aux stations "+(dj ? "à ce niveau. Mesures de départ : " : "à cette échéance. Courbe : ")) : "")+
    (GEO.sim ? "valeurs fictives de démonstration." : "mesures temps réel de Geod'air, non validées.").replace(/^./,function(c){ return prt ? c : c.toUpperCase(); })+"</div>");
  var courbe = pj>=0 && !dj && GEO.hoursUse && GEO.hoursUse.length>1, passe = courbe && staPasseDispo();
  if(!passe) STA.nj = 1;
  if(courbe)
    h += '<div class="c24" id="'+idj+'"><div class="c24h"><div class="lbl">'+staTitreCourbe(pj)+'</div>'+
      '<div class="c24o">'+(passe ? '<div class="c24j" role="group" aria-label="Durée affichée">'+[[1,"Aujourd'hui"],[2,"24 h"],[3,"48 h"]].map(function(b){
        return '<button type="button" data-j="'+b[0]+'"'+(STA.nj===b[0] ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"')+' title="'+(b[0]===1 ? "La journée en cours" : b[0]===2 ? "La veille et la journée en cours" : "L'avant-veille, la veille et la journée en cours")+'">'+b[1]+'</button>'; }).join("")+'</div>' : '')+
      '<button type="button" class="c24x" title="Exporter les mesures horaires de la station au format Excel (.xlsx)">Excel</button>'+
      (MOBILE ? '<button type="button" class="c24g" title="Agrandir la fiche">Agrandir</button>' : '')+'</div></div>'+
      '<div class="c24c">Calcul des heures de la journée…</div><div class="c24t"></div><div class="c24e" aria-live="polite"></div></div>';
  if(!GEO.sim) h += ficheBoutonPartage();
  h += "</div>";
  ficheMontrer(ll,h,"360px");
  ficheBrancherPartage(ll,{s:s.code, texte:s.nom+" (station de mesure), "+(vjr ? "journée du "+jourHeures().jour : dj ? "journée du "+frDate(hd.slice(0,10).replace(/\//g,"-")) : geoHeureTxt(hd))});
  if(courbe){ staCourbeLancer(idj,s,pj); staFicheOutils(idj,s,pj); }
  return true;
}
/* ---------- Fiche d'une station : veille et avant-veille, export Excel, fiche redimensionnable ----------
   Archive des mesures du LCSQA sur la branche de données (un fichier compressé par jour, lignes de validité négative ou nulle
   écartées par la tâche GitHub ; heures des fichiers : temps universel en métropole, heure locale dans les DROM), lue à la demande.
   Un jour de Paris s'étend sur les fichiers de la veille et du lendemain (décalage horaire, DROM) : trois à quatre fichiers d'environ
   50 à 110 Ko pour 48 h. Veille et avant-veille : mesures seules (les prévisions Prev'air passées ne sont pas archivées). */
var ARCH_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/archive/lcsqa/", ARCH = {};
var ARCH_COLS = ["NO","NO2","NOX","O3","PM10","PM25","SO2"], ARCH_POL = [1,3,4,5,6];     // colonne de l'archive pour NO₂, O₃, PM₁₀, PM₂,₅, SO₂
STA.nj = 1;
function staJourAff(){ var h = GEO.hoursUse && GEO.hoursUse[0]; return h ? h.slice(0,10).replace(/\//g,"-") : parisDate(0); }
function staPasseDispo(){ return !GEO.sim && !!((GEO.hoursMes && GEO.hoursMes.length) || nuitActive()) && !(GEO.prevDemain && state.day===1); }
function staTitreCourbe(p){ return (STA.nj===3 ? "Depuis avant-hier" : STA.nj===2 ? "Depuis hier" : "La journée")+" en ce point de mesure · "+POL[p][1]+" (µg/m³)"; }
function archJour(j){                                       // promesse : Map code → [[heure du fichier, [NO, NO₂, NOₓ, O₃, PM₁₀, PM₂,₅, SO₂]], …]
  if(ARCH[j]) return ARCH[j];
  ARCH[j] = fetch(ARCH_URL+j+".csv.gz").then(function(r){ if(!r.ok) throw new Error("HTTP "+r.status); return r.arrayBuffer(); }).then(function(buf){
    var b = new Uint8Array(buf);
    if(b[0]===0x1f && b[1]===0x8b){                                              // gzip : décompressé par le navigateur
      if(typeof DecompressionStream==="undefined") throw new Error("décompression gzip non prise en charge par ce navigateur");
      return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    }
    return new TextDecoder().decode(b);                                          // déjà décompressé en route
  }).then(function(t){
    var m = new Map(), L = t.split("\n"), H = L[0].split(";"), ix = ARCH_COLS.map(function(c){ return H.indexOf(c); });
    if(H[0]!=="code") throw new Error("format inattendu");
    for(var i=1;i<L.length;i++){
      var x = L[i].split(";"); if(x.length<3) continue;
      var v = ix.map(function(k){ var s = k>=0 ? x[k] : ""; if(s==null || s==="") return null; var f = parseFloat(s); return isFinite(f) ? Math.max(0,f) : null; });
      var l = m.get(x[0]); if(!l){ l = []; m.set(x[0],l); } l.push([x[1],v]);
    }
    return m;
  }).catch(function(e){ delete ARCH[j]; throw e; });
  return ARCH[j];
}
