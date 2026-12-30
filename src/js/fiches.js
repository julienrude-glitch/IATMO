/* src/js/fiches.js */
/* Concentrations et incertitudes affichées à l'entier (depuis le 2 décembre) */
function fr0(v){ var r = Math.round(v); return (r===0 ? 0 : r).toLocaleString("fr-FR"); }
function frSig(v){ var r = Math.round(v); return r<1 ? "< 1" : r.toLocaleString("fr-FR"); }
// Demain et Après-demain, territoire sans prévision (La Réunion, Mayotte ; Antilles et Guyane si les poussières de CAMS manquent) : le dire, sans parler de mesures
function ficheSansPrevision(e){
  var dm = domaine(e.lngLat.lng,e.lngLat.lat); if(!(GEO.prevDemain || GEO.prevApres) || !dm || dm==="metro" || domHour(dm,geoHour())) return false;
  var fs = map.queryRenderedFeatures(e.point,{layers:["commune-fill"]}); if(!fs.length) return true;
  var nom = fs[0].properties.nom_officiel||"Commune", jj = frDate(geoHour().slice(0,10).replace(/\//g,"-")), d = DROM.filter(function(x){ return x[0]===dm; })[0];
  ficheMontrer(e.lngLat,'<div class="pp"><h3>'+esc(nom)+'</h3><div class="src">Quel Air · journée du '+jj+"</div>"+badge(0,"Pas de prévision")+
    '<p class="muted">Pas de prévision pour ce territoire'+(d ? " ("+esc(d[1])+")" : "")+" ce jour-là. Les valeurs du jour sont dans « Aujourd'hui ».</p>"+ficheBoutonPartage()+"</div>","340px");
  ficheBrancherPartage(e.lngLat,{texte:nom+", journée du "+jj+" : pas de prévision"});
  return true;
}
function geoPopup(e){
  var g = GEO.grid, T = 0;
  if(g && g.trafic){ var gx = mx(e.lngLat.lng)/g.s-g.X0, gy = my(e.lngLat.lat)/g.s-g.Y0; if(gx>=0 && gy>=0 && gx<=g.nx-1 && gy<=g.ny-1) T = bilin(g.T,g.nx,g.ny,gx,gy); }
  var geom = null; if(g && g.trafic && g.G){ var oi = Math.min(g.ny-1,Math.max(0,Math.round(my(e.lngLat.lat)/g.s-g.Y0)))*g.nx+Math.min(g.nx-1,Math.max(0,Math.round(mx(e.lngLat.lng)/g.s-g.X0))); geom = g.G.subarray(4*oi,4*oi+4); geom.tr = g.G.tr ? [g.G.tr[oi]] : null; }
  if(ficheSansPrevision(e)) return;
  if(jourActif() && !domJour(domaine(e.lngLat.lng,e.lngLat.lat),geoHour())){ jourFiche(e,T,geom); return; }                               // vue journée : pire heure en ce point
  var r = geoPoint(e.lngLat.lng,e.lngLat.lat,T,geom), fs = map.queryRenderedFeatures(e.point,{layers:["commune-fill"]});
  if(!r || !fs.length) return;
  var hk = geoHour(), hd = domHour(r.dom,hk), det = [];
  var dpv = r.dom!=="metro" && prevDom(r.dom,hd), prv = estPrevD(r.dom,hd);      // dpv : heure prévue outre-mer
  var dj = dpv && domJour(r.dom,hd), jj = dj ? frDate(hd.slice(0,10).replace(/\//g,"-")) : "";      // dj : PM₁₀ seuls, moyenne de la journée
  var h = '<div class="pp"><h3>'+esc(fs[0].properties.nom_officiel||"Commune")+'</h3><div class="src">'+(dj ? "Quel Air · prévision expérimentale pour la journée du "+jj+" (heure locale), calculée à "+prevhEmisTxt() : dpv ? "Quel Air · prévision pour le "+geoHeureTxt(hd) : prv ? "Quel Air · prévision "+(GEO.prevDemain || GEO.prevApres ? "expérimentale " : "")+"pour le "+geoHeureTxt(hd)+", calculée à "+prevhEmisTxt() : 'Geod\'air · mesures du '+geoHeureTxt(hd)+(GEO.rejeu ? " (journée rejouée)" : ""))+(r.dom!=="metro" && hd && !dj ? " à Paris, "+heureLocaleTxt(hd,r.dom)+" heure locale" : "")+
    (hd && hd!==hk ? " (dernière heure disponible pour ce territoire)" : "")+(dpv && !dj ? ", à partir des mesures de "+(+GEO.domPrev[r.dom].fin.slice(11,13))+" h" : "")+(GEO.sim ? " · stations fictives" : "")+"</div>";
  var qi = Math.max.apply(null,r.subs);
  h += badge(qi,qi ? (dj ? "Indice PM₁₀ prévu, journée : " : GEO.prevApres && prv ? "Indice journalier prévu : " : "Indice horaire : ")+lib(qi) : "Aucune mesure exploitable");
  var sig = POL.map(function(a,p){ return sigFiche(p,hk,hd,r,prv,dpv); });   // krigeage recalé (§ 5.6) ; heure prévue : erreur de prévision ajoutée (§ 5.9)
  var sigInc = false;                                                             // près d'un axe : erreur de l'incrément routier ajoutée (en variance), § 4.2
  if(r.th>0.02) sig = sig.map(function(s,p){ if(s==null || !SIG_INC[p] || Math.abs(r.inc[p]||0)<0.05) return s; sigInc = true; var e = Math.min(1,r.th)/T_STATIONS*SIG_INC[p]; return Math.sqrt(s*s+e*e); });   // erreur aux stations, ramenée à l'axe comme l'incrément
  var pc = r.domp>=0 && sig[r.domp]!=null ? Math.round(100*probClasse(r.domp,r.q,r.val[r.domp],sig[r.domp],loiFiche(r.dom,r.domp,prv))) : null;
  if(qi && r.domp>=0) h += '<div class="resp">Polluant déterminant : <b>'+POL[r.domp][1]+"</b>"+(pc!=null ? " · probabilité de la classe : "+pc+" %" : "")+"</div>";
  h += "<table>"+POL.map(function(a,p){ return "<tr><td>"+a[1]+"</td><td>"+(r.val[p]==null ? "non disponible" : sw(r.subs[p])+fr0(r.val[p])+" µg/m³"+(sig[p]!=null ? " <small>± "+frSig(sig[p])+"</small>" : "")+swNom(r.subs[p]))+"</td></tr>"; }).join("")+"</table>";
  if(dj){
    var p40 = r.val[2]!=null && sig[2]!=null ? Math.round(100*(1-probSelon([40],1,r.val[2],sig[2],"G"))) : null, aq = AASQA_OM[r.dom];
    h += '<p class="muted omj">'+(p40!=null ? "Probabilité que la moyenne du jour dépasse 40 µg/m³ : <b>"+(p40<1 ? "moins de 1" : p40)+" %</b>. " : "")+"PM₁₀ seuls. En cas de brume de sable, un pic peut être sous-estimé ou manqué"+(aq ? " : voir aussi la prévision officielle <a href='"+aq[1]+"' target='_blank' rel='noopener'>"+aq[0]+"</a>" : "")+".</p>";
  }
  var pc24 = state.pol==="idx" ? r.domp : +state.pol, id24 = "c24_"+(++C24.n);
  if(dj || !(GEO.hoursUse && GEO.hoursUse.length>1)) pc24 = -1;                     // après-demain : un seul indice journalier, pas de courbe
  if(pc24>=0)
    h += '<div class="c24" id="'+id24+'"><div class="lbl">La journée en ce point · '+POL[pc24][1]+' (µg/m³)</div><div class="c24c">Calcul des heures de la journée…</div><div class="c24t"></div></div>';
  if(r.th>0.02) h += '<div class="ia"><div class="lbl">Près d\'un axe routier</div>'+incTxt(r.inc)+"</div>";
  if(r.th>0.02){
    var fv = []; POL.forEach(function(a,p){ if(r.fond[p]!=null && Math.abs(r.inc[p])>0.05) fv.push(a[1]+" "+fr0(r.fond[p])+" µg/m³"); });
    det.push("Fond krigé avant effet routier : "+fv.join(", ")+". "+effetTxt(r.K)+" SO₂ inchangé.");
    var tp = trafPres(e.lngLat.lng,e.lngLat.lat); if(tp) det.push(trafTxt(tp));
  }
  if(pc!=null) det.push("Probabilité de la classe : calculée pour le polluant déterminant"+(loiFiche(r.dom,r.domp,prv)==="L" ? ", avec une loi de Laplace (erreurs à queues plus épaisses que la loi normale, constat sur 30 jours aux stations)" : ", en supposant l'erreur gaussienne")+". ± : écart-type de l'erreur"+(r.dom==="metro" ? ", tiré du krigeage et recalé sur l'erreur réelle de la carte, station retirée (30 jours ; il croît avec la concentration pour le NO₂ et les particules)" : " de krigeage")+(prv ? ", plus l'erreur de la prévision aux stations à cette échéance ("+(dj ? "selon le niveau prévu, test 2023-2026" : dpv ? "test 2026 de la prévision outre-mer" : GEO.prevApres ? "indice journalier, prévisions d'après-demain évaluées" : "prévisions émises du 26 novembre au 24 décembre 2026")+")" : "")+(sigInc ? ", augmenté près de l'axe de l'erreur typique de l'incrément routier (au droit d'un grand axe : NO₂ et O₃ "+SIG_INC[0]+", PM₁₀ "+SIG_INC[2]+", PM₂,₅ "+SIG_INC[3]+" µg/m³, mesurée aux stations trafic)" : "")+".");
  if(pc24>=0) det.push("Courbe de la journée : même calcul que la carte, refait pour chaque heure au point cliqué (effet routier compris) ; trait plein pour les heures mesurées, tirets et cases hachurées pour les heures prévues ; bandes de couleur : classes du polluant tracé. Heures les plus favorables : plus longue suite d'heures dans la meilleure classe, d'ici minuit (toute la journée pour demain).");
  if(dpv) det.push(domPrevTxt(r.dom,hd));
  else if(prv && GEO.prevApres) det.push("Indice journalier prévu : valeurs aux stations calculées par Quel Air (climatologie de l'indice journalier de la station, correction apprise avec les écarts des derniers jours et la météo ARPEGE de Météo-France prévue pour après-demain ; PM₁₀ prévus par CAMS Europe en plus pour les PM₁₀ ; prévision expérimentale), puis krigées comme une heure ; maximum horaire pour le NO₂ et l'ozone, moyenne de la journée pour les particules. Erreur quadratique de l'indice journalier aux stations (automne 2026, météo ARPEGE prévue) : "+prevhErrTxt()+".");
  else if(prv) det.push("Heure prévue : valeurs aux stations calculées par Quel Air (climatologie de la station, persistance de l'écart, correction apprise avec la météo AROME"+(GEO.prevDemain ? " du lendemain, jusqu'à 48 h d'échéance ; prévision expérimentale" : "")+"), puis krigées. Erreur quadratique aux stations ("+(GEO.prevDemain ? "24 heures du lendemain, 2026, borne haute" : "jusqu'à minuit, 2026")+") : "+prevhErrTxt()+".");
  // station de fond la plus proche et polluants qui y sont estimés de façon fictive
  var gm0 = null, pp; for(pp=0;pp<5 && !gm0;pp++) gm0 = geoModel(pp,hk,r.dom);
  if(gm0 && gm0.act.length){
    var best = null, bd = 1e9; gm0.act.forEach(function(s){ var dd = Math.sqrt((s.x-r.x)*(s.x-r.x)+(s.y-r.y)*(s.y-r.y)); if(dd<bd){ bd = dd; best = s; } });
    var fic = [], abs = [];
    for(pp=0;pp<5;pp++){ var gmp = geoModel(pp,hk,r.dom); if(!gmp){ abs.push(POL[pp][1]); continue; } var f = gmp.fict[best.code]; if(f) fic.push(POL[pp][1]+" : "+fr0(f.z)+" µg/m³, "+f.how); }
    det.push("Station de fond la plus proche : <b>"+esc(best.nom)+"</b> ("+esc(best.type.toLowerCase())+"), à "+Math.round(bd)+" km. "+
      (fic.length ? "Estimation fictive à cette station, faute de mesure — "+fic.join(" ; ")+"." : dj ? "" : "Tous les polluants disponibles y sont mesurés."));
    if(abs.length && !dj) det.push("Aucune station de fond ne mesure à cette heure : "+abs.join(", ")+".");
  }
  det.push((r.derive.length ? "Krigeage avec dérive externe : "+r.derive.join(", ")+(r.derive.some(function(t){ return /Prev'air/.test(t); }) ? " ; Prev'air "+prevEchTxt() : "")+". Autres polluants : krigeage ordinaire." : "Krigeage ordinaire, sans dérive externe.")+((GEO.prevApres || dj) && prv ? " Indice journalier ; "+(state.g25 ? "grille européenne révisée en 2025 (option)." : "grille européenne de l'AEE de 2020 (celle de l'indice ATMO), appliquée aux valeurs journalières.")
    : " Heure de Paris ; "+(state.g25 ? "grille européenne révisée en 2025 (option)." : "grille européenne de l'AEE de 2020, appliquée aux valeurs horaires.")));
  h += '<div class="maj">'+(GEO.sim ? "Valeurs fictives de démonstration." : prv ? (GEO.prevDemain || GEO.prevApres ? "Prévision expérimentale, " : "Prévision, ")+"à partir de données temps réel non validées." : "Données temps réel, non validées.")+"</div>"+
    (GEO.sim ? "" : ficheBoutonPartage())+details(det)+"</div>";
  ficheMontrer(e.lngLat,h,"340px");
  ficheBrancherPartage(e.lngLat,{texte:(fs[0].properties.nom_officiel||"Commune")+", "+(dj ? "journée du "+jj+" (PM₁₀)" : geoHeureTxt(hd))+" : "+(qi ? "air "+lib(qi).toLowerCase() : "pas d'indice")});
  if(pc24>=0) courbeLancer(id24,e.lngLat.lng,e.lngLat.lat,T,geom,pc24);
}
/* Courbe de la journée dans la fiche au clic (depuis le 5 décembre) : pour chaque heure lue, le même calcul que la carte (krigeage,
   effet routier avec les facteurs de l'heure) au point cliqué, par tranches de 12 ms ; puis les heures les plus favorables. */
var C24 = {n:0, tok:0};
function courbeLancer(id,lon,lat,T,geom,p){
  var tok = ++C24.tok, hs = GEO.hoursUse || [], res = [], i = 0, ver = GEO.version, pol = state.pol, g25 = state.g25, dm = domaine(lon,lat), l = [];
  if(dm) hs.forEach(function(hk){ for(var q=0;q<5;q++) l.push([q,hk,dm]); });
  kwAvant(l,1,"c24",function pas(){
    var el = document.getElementById(id);
    if(!el || tok!==C24.tok || GEO.version!==ver || state.pol!==pol || state.g25!==g25) return;
    var t0 = performance.now();
    while(i<hs.length && performance.now()-t0<12){
      var sv = state.geoI, d0 = DYN, r = null, hk = hs[i];
      try{ state.geoI = i; DYN = dyn(); r = geoPoint(lon,lat,T,geom); } finally{ state.geoI = sv; DYN = d0; }
      var ok = !!(r && domHour(r.dom,hk)===hk && r.val[p]!=null);
      res.push({hk:hk, h:+hk.slice(11,13), prev:estPrevD(dm,hk), v:ok ? r.val[p] : null, q:ok ? r.q : 0, i:i});
      i++;
    }
    if(i<hs.length){ el.querySelector(".c24c").textContent = "Calcul des heures de la journée… "+Math.round(100*i/hs.length)+" %"; setTimeout(pas,0); return; }
    el.querySelector(".c24c").innerHTML = courbeSvg(res,p,tok);
    el.querySelector(".c24t").innerHTML = courbeConseil(res,p);
    el.__crb = {res:res, p:p, tok:tok}; if(el.closest(".maplibregl-popup.libre")) courbeRedessiner(el);
    ficheVisible();
  });
}
/* Fiche au clic en vue journée : chaque heure calculée au point comme la carte horaire (krigeage, effet routier avec les facteurs de
   l'heure), puis la pire classe de la journée, ses heures, et pour chaque polluant le maximum horaire et son heure ; courbe de la journée. */
function jourFiche(e,T,geom){
  var fs = map.queryRenderedFeatures(e.point,{layers:["commune-fill"]}), lon = e.lngLat.lng, lat = e.lngLat.lat, dm = domaine(lon,lat);
  if(!fs.length || !dm) return;
  var nom = fs[0].properties.nom_officiel||"Commune", J = jourHeures(), id = "jf_"+(++C24.n);
  var det = ["Vue journée : pour chacune des heures de la journée ("+jourHeuresTxt(J)+"), même calcul que la carte horaire en ce point (krigeage, effet routier compris) ; pour chaque polluant, la valeur horaire maximale et son heure ; la classe affichée est celle de la pire heure, comme pour l'indice journalier. Particules : maximum horaire, et non moyenne de la journée comme dans l'indice ATMO.",
    "Courbe de la journée : trait plein pour les heures mesurées, tirets pour les heures prévues ; bandes de couleur : classes du polluant tracé ; trait vertical : heure du maximum.",
    (J.prev ? "Heures prévues : prévision Quel Air"+(GEO.prevDemain ? " expérimentale" : "")+" (valeurs prévues aux stations, krigées). " : "")+"Heure de Paris ; "+(state.g25 ? "grille européenne révisée en 2025 (option)." : "grille européenne de l'AEE de 2020, appliquée aux valeurs horaires.")];
  var h = '<div class="pp"><h3>'+esc(nom)+'</h3><div class="src">Quel Air · vue journée du '+J.jour+" : pire heure en ce point"+(GEO.sim ? " · stations fictives" : "")+'</div>'+
    '<div id="'+id+'"><p class="muted jfc">Calcul des heures de la journée…</p></div>'+
    '<div class="maj">'+(GEO.sim ? "Valeurs fictives de démonstration." : J.mes && J.prev ? "Données temps réel non validées, puis prévision à partir de ces données." : J.prev ? "Prévision expérimentale, à partir de données temps réel non validées." : "Données temps réel, non validées.")+"</div>"+
    (GEO.sim ? "" : ficheBoutonPartage())+details(det)+"</div>";
  ficheMontrer(e.lngLat,h,"340px");
  ficheBrancherPartage(e.lngLat,{texte:nom+", journée du "+J.jour+" (pire heure)"});
  jourFicheLancer(id,lon,lat,T,geom,dm);
}
function jourFicheLancer(id,lon,lat,T,geom,dm){
  var tok = ++C24.tok, hs = GEO.hoursUse||[], res = [], i = 0, ver = GEO.version, pol = state.pol, g25 = state.g25, l = [];
  hs.forEach(function(hk){ for(var q=0;q<5;q++) l.push([q,hk,dm]); });
  kwAvant(l,1,"c24",function pas(){
    var el = document.getElementById(id);
    if(!el || tok!==C24.tok || GEO.version!==ver || state.pol!==pol || state.g25!==g25 || !jourActif()) return;
    var t0 = performance.now();
    while(i<hs.length && performance.now()-t0<12){
      var sv = state.geoI, d0 = DYN, r = null, hk = hs[i];
      try{ state.geoI = i; DYN = dyn(); r = geoPoint(lon,lat,T,geom); } finally{ state.geoI = sv; DYN = d0; }
      res.push({hk:hk, h:+hk.slice(11,13), prev:estPrevD(dm,hk), r:r && domHour(r.dom,hk)===hk ? r : null, i:i});
      i++;
    }
    if(i<hs.length){ var c = el.querySelector(".jfc"); if(c) c.textContent = "Calcul des heures de la journée… "+Math.round(100*i/hs.length)+" %"; setTimeout(pas,0); return; }
    el.innerHTML = jourFicheHtml(res,tok);
    var cj = el.querySelector(".c24"); if(cj && JF_CRB){ cj.__crb = JF_CRB; if(cj.closest(".maplibregl-popup.libre")) courbeRedessiner(cj); } JF_CRB = null;
    ficheVisible();
  });
}
function plagesTxt(L){                                                           // « de 13 h à 15 h et à 18 h (prévision) »
  var runs = [], c = null;
  L.forEach(function(e){ if(c && e.i===c.i+1 && c.prev===e.prev){ c.h1 = e.h; c.i = e.i; } else { c = {h0:e.h, h1:e.h, i:e.i, prev:e.prev}; runs.push(c); } });
  var t = runs.map(function(r){ return (r.h0===r.h1 ? "à "+r.h0+" h" : "de "+r.h0+" h à "+r.h1+" h")+(r.prev ? " (prévision)" : ""); });
  return t.length>1 ? t.slice(0,-1).join(", ")+" et "+t[t.length-1] : t[0]||"";
}
var JF_CRB = null;                                                               // courbe de la dernière fiche journée, pour la redessiner
function jourFicheHtml(res,tok){
  var ok = res.filter(function(e){ return e.r; }), P = state.pol==="idx" ? -1 : +state.pol, p;
  if(!ok.length) return '<p class="muted">Aucune valeur calculable sur la journée en ce point.</p>';
  var qi = 0; ok.forEach(function(e){ if(e.r.q>qi) qi = e.r.q; });
  var pires = ok.filter(function(e){ return e.r.q===qi; }), domp = qi ? pires[0].r.domp : -1, mx = [];
  for(p=0;p<5;p++){ var b = null; ok.forEach(function(e){ var v = e.r.val[p]; if(v!=null && (!b || v>b.r.val[p])) b = e; }); mx[p] = b; }
  var h = badge(qi,qi ? (P<0 ? "Pire heure de la journée : " : POL[P][1]+", pire heure : ")+lib(qi) : "Aucune mesure exploitable");
  if(qi) h += '<div class="resp">'+(pires.length===ok.length ? "Toutes les heures de la journée" : "Atteinte "+plagesTxt(pires))+(P<0 && domp>=0 ? " · polluant déterminant : <b>"+POL[domp][1]+"</b>" : "")+"</div>";
  h += '<table><tr><th></th><th>Maximum horaire</th></tr>'+POL.map(function(a,p){ var e = mx[p]; if(!e) return "<tr><td>"+a[1]+"</td><td>non disponible</td></tr>";
    var v = e.r.val[p], q = classeG(p,v); return "<tr><td>"+a[1]+"</td><td>"+sw(q)+fr0(v)+" µg/m³ <small>à "+e.h+" h"+(e.prev ? ", prév." : "")+"</small>"+swNom(q)+"</td></tr>"; }).join("")+"</table>";
  var pc = P>=0 ? P : domp;
  if(pc>=0 && res.length>1){
    var rc = res.map(function(e){ var v = e.r ? e.r.val[pc] : null; return {hk:e.hk, h:e.h, prev:e.prev, v:v, q:v!=null ? e.r.q : 0, i:e.i}; });
    var im = mx[pc] ? mx[pc].i : null; JF_CRB = {res:rc, p:pc, tok:tok, im:im};
    h += '<div class="c24"><div class="lbl">La journée en ce point · '+POL[pc][1]+' (µg/m³)</div><div class="c24c">'+courbeSvg(rc,pc,tok,im)+'</div><div class="c24t">'+courbeConseil(rc,pc)+"</div></div>";
  }
  return h;
}
// Accessibilité : classes heure par heure résumées en texte (« Bon de 0 h à 9 h, Moyen de 10 h à 12 h (prévision) »)
function classesTxt(L){
  var runs = [], c = null;
  L.forEach(function(e,i){ if(!e.q){ c = null; return; } if(c && c.q===e.q && c.prev===!!e.prev && c.i===i-1){ c.h1 = e.h; c.i = i; } else { c = {q:e.q, prev:!!e.prev, h0:e.h, h1:e.h, i:i}; runs.push(c); } });
  return runs.map(function(r){ return lib(r.q)+(r.h0===r.h1 ? " à "+r.h0+" h" : " de "+r.h0+" h à "+r.h1+" h")+(r.prev ? " (prévision)" : ""); }).join(", ");
}
function courbeSvg(res,p,tok,im,opt){                                             // im : heure marquée (par défaut, l'heure affichée) ; opt : {W, Hc} fiche redimensionnée
  var W = opt && opt.W ? opt.W : 300, H = opt && opt.W ? Math.round(Math.max(112,Math.min(440,opt.Hc ? opt.Hc : W*0.37))) : 112, x0 = 26, x1 = W-4, yS = 2, hS = 11, yT = 20, yB = H-20, cw = (x1-x0)/24, g = grilleIATMO()[p];
  var vs = res.filter(function(r){ return r.v!=null; }).map(function(r){ return r.v; }); if(!vs.length) return '<span class="muted">Pas de valeur calculable sur la journée en ce point.</span>';
  var vmax = Math.max.apply(null,vs), top = Math.max(vmax*1.18,g[0]*1.05), pasY = top>150 ? 50 : top>60 ? 20 : top>25 ? 10 : 5; top = Math.ceil(top/pasY)*pasY;
  var X = function(h){ return x0+(h+0.5)*cw; }, Y = function(v){ return yB-Math.min(v,top)/top*(yB-yT); }, o = [];
  o.push('<svg viewBox="0 0 '+W+' '+H+'" '+(opt && opt.W ? 'width="'+W+'" height="'+H+'"' : 'width="100%"')+' role="img" aria-label="Concentration heure par heure au point cliqué'+(function(){ var t = classesTxt(res.map(function(r){ return {h:r.h, q:r.q, prev:r.prev}; })); return t ? ". Classes : "+t : ""; })()+'"><defs><pattern id="c24h'+tok+'" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><rect width="2" height="5" fill="rgba(13,27,36,.55)"/></pattern></defs>');
  for(var c=1;c<=6;c++){                                                         // bandes des classes du polluant tracé
    var lo = c>1 ? g[c-2] : 0, hi = c<6 ? g[c-1] : top; if(lo>=top) break;
    o.push('<rect x="'+x0+'" y="'+Y(Math.min(hi,top)).toFixed(1)+'" width="'+(x1-x0)+'" height="'+(Y(lo)-Y(Math.min(hi,top))).toFixed(1)+'" fill="'+CLASSES[c].col+'" fill-opacity=".14"/>');
  }
  [0,top/2,top].forEach(function(v){ o.push('<text x="'+(x0-4)+'" y="'+(Y(v)+3).toFixed(1)+'" font-size="9" fill="#9db2bc" text-anchor="end">'+fr0(v)+'</text>'); });
  res.forEach(function(r){                                                       // bandeau des classes, heure par heure
    var x = x0+r.h*cw+0.5, col = r.q ? CLASSES[r.q].col : "rgba(255,255,255,.08)";
    o.push('<rect x="'+x.toFixed(1)+'" y="'+yS+'" width="'+(cw-1).toFixed(1)+'" height="'+hS+'" rx="1.5" fill="'+col+'"><title>'+r.h+' h : '+(r.q ? lib(r.q)+(r.v!=null ? " ("+fr0(r.v)+" µg/m³)" : "")+(r.prev ? ", prévision" : "") : "pas de valeur")+'</title></rect>');
    if(r.prev && r.q) o.push('<rect x="'+x.toFixed(1)+'" y="'+yS+'" width="'+(cw-1).toFixed(1)+'" height="'+hS+'" rx="1.5" fill="url(#c24h'+tok+')"/>');
  });
  var mes = "", prv = "", der = null;                                            // courbe : trait plein mesuré, tirets prévus (raccordés)
  res.forEach(function(r){
    if(r.v==null){ der = null; return; }
    var pt = X(r.h).toFixed(1)+" "+Y(r.v).toFixed(1);
    if(!r.prev){ mes += (der && !der.prev ? "L" : "M")+pt; }
    else{ prv += (der ? "M"+X(der.h).toFixed(1)+" "+Y(der.v).toFixed(1)+"L" : "M")+pt; }
    der = r;
  });
  if(mes) o.push('<path d="'+mes+'" fill="none" stroke="#eef4f6" stroke-width="1.8" stroke-linejoin="round"/>');
  if(prv) o.push('<path d="'+prv+'" fill="none" stroke="#ffb469" stroke-width="1.8" stroke-dasharray="3 2.5"/>');
  var cur = res[im!=null ? im : state.geoI];                                     // heure affichée sur la carte (vue journée : heure du maximum)
  if(cur && cur.v!=null){ o.push('<path d="M'+X(cur.h).toFixed(1)+' '+yT+'V'+yB+'" stroke="#9db2bc" stroke-width="1" stroke-dasharray="2 2"/>');
    o.push('<circle cx="'+X(cur.h).toFixed(1)+'" cy="'+Y(cur.v).toFixed(1)+'" r="3.2" fill="'+(cur.prev ? "#ffb469" : "#eef4f6")+'" stroke="#0d1b24" stroke-width="1"/>'); }
  [0,6,12,18,23].forEach(function(h){ o.push('<text x="'+X(h).toFixed(1)+'" y="'+(H-6)+'" font-size="9" fill="#9db2bc" text-anchor="middle">'+h+' h</text>'); });
  o.push('<path d="M'+x0+' '+yB+'H'+x1+'" stroke="rgba(255,255,255,.25)" stroke-width="1"/></svg>');
  return o.join("");
}
function courbeConseil(res,p){
  var dem = !!GEO.prevDemain, h0 = dem ? 0 : heureParis(), jour = GEO.hoursUse && GEO.hoursUse[0] ? GEO.hoursUse[0].slice(0,10).replace(/\//g,"-") : "";
  if(!dem && jour && jour!==parisDate(0)) return "";                             // autre jour que celui d'aujourd'hui : pas de conseil
  var cand = res.filter(function(r){ return r.q>0 && r.h>=h0; }); if(!cand.length) return "";
  var qmin = Math.min.apply(null,cand.map(function(r){ return r.q; })), best = null, run = null;
  cand.forEach(function(r){
    if(r.q===qmin && run && r.h===run.fin+1){ run.fin = r.h; run.prev = run.prev || r.prev; }
    else if(r.q===qmin){ run = {deb:r.h, fin:r.h, prev:r.prev}; }
    else run = null;
    if(run && (!best || run.fin-run.deb>best.fin-best.deb)) best = {deb:run.deb, fin:run.fin, prev:run.prev};
  });
  var lib2 = (state.pol==="idx" || p<0 ? "indice" : "sous-indice "+POL[p][1])+" « "+lib(qmin)+" »", quand = dem ? "demain" : "d'ici minuit";
  if(cand.every(function(r){ return r.q===qmin; })) return "Toutes les heures "+(dem ? "de demain" : "restantes d'ici minuit")+" : "+lib2+".";
  return "Heures les plus favorables "+quand+(best.prev ? ", d'après la prévision" : "")+" : <b>de "+best.deb+" h à "+(best.fin+1)+" h</b> ("+lib2+").";
}
function initGeo(){
  try{ localStorage.removeItem("iatmo-geodair-cle"); }catch(e){}                 // plus aucune clé n'est gardée dans la page
  try{ var c = JSON.parse(localStorage.getItem("iatmo-stations-v1")||"null"); if(c){ GEO.coords = c; GEO.ncoords = Object.keys(c).length; } }catch(e){}
  // Mesures du jour gardées par ce navigateur : affichées tout de suite, mais la copie GitHub est relue à chaque ouverture et les remplace
  // si elle répond (auparavant, la mémoire du navigateur était gardée toute la journée et figeait l'onglet sur l'heure de la première lecture).
  var memoire = false;
  try{
    var m = JSON.parse(localStorage.getItem("iatmo-geodair-v2")||"null"); try{ localStorage.removeItem("iatmo-geodair-v1"); }catch(e){}
    if(m && m.meas && m.jour===parisDate(0)){
      GEO.meas = m.meas; GEO.counts = m.counts||{}; GEO.hours = Object.keys(GEO.counts).sort(); GEO.exclus = m.exclus||{}; GEO.traf = m.traf||{}; GEO.nuit = m.nuit||null;
      GEO.coords = m.coords||GEO.coords; GEO.ncoords = Object.keys(GEO.coords).length; GEO.origine = (m.origine||"mesures")+" (mémoire du navigateur, relecture en cours)"; GEO.ajout = true;
      geoPrepare(); refresh(); memoire = true;
    }
  }catch(e){}
  lcsqaLire(true).then(function(ok){
    GEO.lu1 = true;                                                              // première lecture faite (pour un lien vers une journée rejouée)
    if(ok) return;
    if(memoire){ GEO.origine = GEO.origine.replace("relecture en cours","copie GitHub injoignable"); GEO.version++; refresh(); }
    else{ geoPrepare(); refresh(); }
  });
}
document.getElementById("geoLcsqa").addEventListener("click",function(){ lcsqaLire(false); });
document.getElementById("geoVent").addEventListener("change",function(){ VENT.on = this.checked; try{ localStorage.setItem("iatmo-vent",VENT.on ? "1" : "0"); }catch(e){} ventMaj(); });
map.on("movestart",function(){ VENT.bouge = true; ventEffacer(); });
map.on("moveend",function(){ VENT.bouge = false; ventSemer(); });
map.on("resize",function(){ if(VENT.cv) ventTaille(); });
document.getElementById("geoAutresLnk").addEventListener("click",function(e){ e.preventDefault(); var b = document.getElementById("geoAutres"); b.style.display = b.style.display==="none" ? "" : "none"; });
document.getElementById("geoLoad").addEventListener("click",function(){ document.getElementById("geoFile").click(); });
document.getElementById("prevAuto").addEventListener("click",function(){ prevAuto(); });
document.getElementById("prevLoad").addEventListener("click",function(){ document.getElementById("geoFile").click(); });
prevInfo("");
document.getElementById("geoFile").addEventListener("change",function(){ if(this.files.length) readFiles(this.files); this.value = ""; });
window.addEventListener("dragover",function(e){ e.preventDefault(); });
window.addEventListener("drop",function(e){ e.preventDefault(); if(e.dataTransfer && e.dataTransfer.files.length) readFiles(e.dataTransfer.files); });

