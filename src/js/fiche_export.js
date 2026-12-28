/* src/js/fiche_export.js */
/* Fiche redimensionnable et déplaçable (ordinateur, toutes les fiches depuis le 22/12/2026) : bord droit (largeur), bord bas (hauteur) et coin bas
   droit (les deux). Au premier glissement, la fiche garde son coin haut gauche à l'écran (ancre « haut gauche » avec un décalage) pour
   suivre le pointeur ; le texte défile à l'intérieur, et la courbe de la journée est redessinée à la nouvelle taille. */
function courbeRedessiner(c24){
  if(!c24) return;
  if(c24.__sta){ staDessiner(c24); return; }
  var d = c24.__crb, c = c24.querySelector(".c24c"); if(!d || !c) return;
  c.innerHTML = courbeSvg(d.res,d.p,d.tok,d.im,{W:Math.max(260,Math.round(c.clientWidth||300)), Hc:c24.__hc||0});
}
function ficheRedim(){
  var pp = popup, el = pp && pp.getElement(), ct = el && el.querySelector(".maplibregl-popup-content"); if(!ct || ct.querySelector(".redim")) return;
  [["redim","xy","Glisser pour redimensionner la fiche"],["redimD","x","Glisser pour élargir ou rétrécir la fiche"],["redimB","y","Glisser pour allonger ou raccourcir la fiche"]].forEach(function(t){
    var g = document.createElement("div"), mode = t[1]; g.className = t[0]; g.title = t[2]; g.setAttribute("aria-hidden","true"); ct.appendChild(g);
    g.addEventListener("pointerdown",function(ev){
      if(ev.button!==0 || pp!==popup) return; ev.preventDefault(); ev.stopPropagation();
      var m = map.getContainer().getBoundingClientRect();
      ficheLibre(pp,el,ct);
      var pc = ct.querySelector(".pp") || ct, c24 = ct.querySelector(".c24"), svg = c24 && c24.querySelector(".c24c svg");
      var w0 = ct.offsetWidth, h0 = ct.offsetHeight, X0 = ev.clientX, Y0 = ev.clientY, raf = 0;
      var autre = pc.scrollHeight+(ct.offsetHeight-pc.clientHeight)-(svg ? svg.getBoundingClientRect().height : 0);   // tout sauf la courbe
      try{ g.setPointerCapture(ev.pointerId); }catch(e){}
      g.classList.add("actif");
      function mv(e){
        var rr = ct.getBoundingClientRect();
        if(mode!=="y") ct.style.width = Math.round(Math.max(280,Math.min(m.right-rr.left-8,w0+e.clientX-X0)))+"px";
        if(mode!=="x"){ var hh = Math.max(160,Math.min(m.bottom-rr.top-8,h0+e.clientY-Y0)); ct.style.height = Math.round(hh)+"px"; if(c24) c24.__hc = Math.max(112,Math.round(hh-autre-4)); }
        if(c24 && !raf) raf = requestAnimationFrame(function(){ raf = 0; courbeRedessiner(c24); });
      }
      function up(){ g.classList.remove("actif"); g.removeEventListener("pointermove",mv); g.removeEventListener("pointerup",up); g.removeEventListener("pointercancel",up); }
      g.addEventListener("pointermove",mv); g.addEventListener("pointerup",up); g.addEventListener("pointercancel",up);
    });
  });
  // Déplacement (depuis le 22/12/2026) : on attrape la fiche par son titre ou sa ligne de source, et on la pose où l'on veut dans la
  // zone de la carte (hors panneau et bandeau du haut). Posée, elle reste à sa place à l'écran quand la carte bouge ou zoome.
  ct.classList.add("depl");
  var t3 = ct.querySelector(".pp>h3"); if(t3) t3.title = "Glisser pour déplacer la fiche";
  ct.addEventListener("pointerdown",function(ev){
    var t = ev.target;
    if(ev.button!==0 || pp!==popup || !t || !t.closest || !t.closest(".pp>h3,.pp>.src") || t.closest("a,button,input,select,label,summary")) return;
    ev.preventDefault();
    ficheLibre(pp,el,ct);
    var m = map.getContainer().getBoundingClientRect(), r0 = ct.getBoundingClientRect(), x0 = r0.left-m.left, y0 = r0.top-m.top, X0 = ev.clientX, Y0 = ev.clientY;
    if(!pp.__suit){                                                              // fiche posée : suit l'écran, pas le point de la carte
      pp.__suit = function(){ if(pp.__fixe && pp.isOpen()) ficheFixer(pp,pp.__fixe[0],pp.__fixe[1]); };
      map.on("move",pp.__suit); map.on("resize",pp.__suit);
      pp.on("close",function(){ map.off("move",pp.__suit); map.off("resize",pp.__suit); });
    }
    try{ ct.setPointerCapture(ev.pointerId); }catch(e){}
    document.body.classList.add("deplace");
    function mv(e){ ficheFixer(pp,x0+e.clientX-X0,y0+e.clientY-Y0); }
    function up(){ document.body.classList.remove("deplace"); ct.removeEventListener("pointermove",mv); ct.removeEventListener("pointerup",up); ct.removeEventListener("pointercancel",up); }
    ct.addEventListener("pointermove",mv); ct.addEventListener("pointerup",up); ct.addEventListener("pointercancel",up);
  });
}
// Fiche détachée de sa pointe (agrandie ou déplacée) : coin haut gauche gardé à l'écran, largeur fixée
function ficheLibre(pp,el,ct){
  if(el.classList.contains("libre")) return;
  var m = map.getContainer().getBoundingClientRect(), r = ct.getBoundingClientRect(), pt = map.project(pp.getLngLat()), w1 = ct.offsetWidth;
  el.classList.add("libre"); ct.style.width = w1+"px"; pp.setMaxWidth("none"); pp.options.anchor = "top-left";
  pp.setOffset([Math.round(r.left-m.left-pt.x), Math.round(r.top-m.top-pt.y)]);
}
// Pose le coin haut gauche de la fiche en (x, y), coordonnées dans la carte, bornées à la zone de la carte : à droite du panneau,
// sous le bandeau du haut, à 8 px des bords ; une fiche plus grande que la zone reste calée en haut à gauche
function ficheFixer(pp,x,y){
  var el = pp.getElement(), ct = el && el.querySelector(".maplibregl-popup-content"); if(!ct) return;
  var mc = map.getContainer(), m = mc.getBoundingClientRect(), sd = !MOBILE && document.getElementById("side"), sr = sd ? sd.getBoundingClientRect() : null;
  var g = sr && sr.width>0 && sr.right>m.left ? sr.right+8-m.left : 8, hm = INTEGRE ? 10 : 78;
  x = Math.max(g,Math.min(x,m.width-8-ct.offsetWidth)); y = Math.max(hm,Math.min(y,m.height-8-ct.offsetHeight));
  pp.__fixe = [x,y];
  var pt = map.project(pp.getLngLat()); pp.setOffset([Math.round(x-pt.x), Math.round(y-pt.y)]);
}
function ficheAgrandir(b){                                   // smartphone : fiche en plein écran, ou retour à la taille d'origine
  var el = popup && popup.getElement(); if(!el) return;
  var on = !el.classList.contains("plein"); el.classList.toggle("plein",on);
  b.textContent = on ? "Réduire" : "Agrandir"; b.title = on ? "Revenir à la fiche réduite" : "Agrandir la fiche";
  var c24 = el.querySelector(".c24"); if(c24){ c24.__hc = on ? Math.round(Math.min(360,window.innerHeight*0.34)) : 0; requestAnimationFrame(function(){ staDessiner(c24); }); }
}
function telechargerBlob(blob,nom){
  var a = document.createElement("a"), u = URL.createObjectURL(blob);
  a.href = u; a.download = nom; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(u); },4000);
}
/* Export Excel de la fiche d'une station : une ligne par heure sur la durée affichée (1 à 3 jours de Paris), avec le nom et le code
   de la station, ses mesures (archive du LCSQA, et mesures du jour déjà lues) et, aux heures prévues du jour, la prévision Quel Air
   en ce point ; un graphique de tous les polluants ; feuille « Informations » (station, sources, définitions). */
function staExporter(el,s,p,btn){
  var D = el.__sta; if(!D || btn.disabled) return;
  var t0 = btn.textContent, nj = STA.nj||1, jour = staJourAff(), jours = [], pm = staPolsMesures(s), hs = GEO.hoursUse||[];
  for(var k=nj-1;k>=0;k--) jours.push(plusJours(jour,-k));
  btn.disabled = true; btn.textContent = "Export…";
  (GEO.sim ? Promise.resolve(new Map()) : staArchive(s,jours).catch(function(){ return new Map(); })).then(function(arch){
    var pv = {}, i = 0, pols = [0,1,2,3,4].filter(function(q){ return pm[q]; });
    return new Promise(function(res){
      (function pas(){                                                           // prévision aux heures prévues du jour (valeur krigée en ce point)
        if(GEO.version!==D.ver){ res(null); return; }
        var t = performance.now();
        while(i<hs.length && performance.now()-t<12){
          var hk = hs[i];
          if(estPrevD(s.dom,hk) && !domJour(s.dom,hk) && domHour(s.dom,hk)===hk){ var o = pv[hk] = []; pols.forEach(function(q){ var gm = geoModel(q,hk,s.dom); if(gm) o[q] = geoVal(gm,q,s.x,s.y,s.lon,s.lat); }); }
          i++;
        }
        if(i<hs.length){ btn.textContent = "Export… "+Math.round(100*i/hs.length)+" %"; setTimeout(pas,0); return; }
        res({arch:arch, pv:pv});
      })();
    });
  }).then(function(R){
    if(!R) throw new Error("données rechargées pendant l'export");
    var nomF = "Quel_Air_station_"+s.code+"_"+jour+(nj>1 ? "_"+(24*(nj-1))+"h" : "")+".xlsx";
    telechargerBlob(XLSX_ECR.classeur(staClasseur(s,jours,R),"Quel Air – "+s.nom),nomF);
    btn.textContent = "Fichier enregistré"; setTimeout(function(){ btn.textContent = t0; btn.disabled = false; },2500);
  }).catch(function(e){
    btn.textContent = "Échec de l'export"; setTimeout(function(){ btn.textContent = t0; btn.disabled = false; },3000); if(window.console) console.error(e);
  });
}
function staClasseur(s,jours,R){
  var ent = function(v){ return v==null || !isFinite(v) ? null : {v:Math.round(v), s:4}; }, Hd = function(t){ return {v:t, s:1}; };
  // colonnes de mesure (archive : NO, NO₂, NOₓ, O₃, PM₁₀, PM₂,₅, SO₂ ; NOₓ non exporté) et couleur de chaque polluant dans le graphique
  var MES = [[0,"NO","8C8C8C"],[1,"NO₂","D1495B"],[3,"O₃","2E86AB"],[4,"PM₁₀","E0A800"],[5,"PM₂,₅","6A4C93"],[6,"SO₂","3BB273"]];
  var auj = jours[jours.length-1], hs = GEO.hoursUse||[], dernier = hs.length ? hs[hs.length-1] : null, lignes = [];
  jours.forEach(function(j){
    var jk = j.replace(/-/g,"/");
    for(var h=0;h<24;h++){
      var hk = jk+" "+(h<10 ? "0" : "")+h, a7 = R.arch.get ? R.arch.get(hk) : null, v = a7 ? a7.slice() : [null,null,null,null,null,null,null], prv = false;
      if(j===auj){
        if(dernier && hk>dernier) break;                                         // pas d'heure au-delà de la dernière heure calculée
        prv = hs.indexOf(hk)>=0 && estPrevD(s.dom,hk);
        var m = s.h[hk]; if(m) for(var q=0;q<5;q++) if(m[q]!=null) v[ARCH_POL[q]] = m[q];       // mesures du jour déjà lues (heures de Paris)
      }
      // valeurs atypiques (test des voisins) : hors des colonnes de mesure, comme sur la carte, et citées dans une colonne à part
      var at = (j===auj && s.at && s.at[hk]) || (R.arch.at && R.arch.at[hk]) || null, ex = [];
      if(at) at.forEach(function(a,q){ if(!a) return; v[ARCH_POL[q]] = null; ex.push(atypTxt(a,q)); });
      lignes.push({j:j, h:h, v:v, prv:prv, pv:j===auj ? R.pv[hk] : null, ex:ex.join(" ; ")});
    }
  });
  var vide = function(L){ return !MES.some(function(c){ return L.v[c[0]]!=null; }) && !(L.pv && L.pv.some(function(x){ return x!=null; })); };
  while(lignes.length && lignes[lignes.length-1].j===auj && vide(lignes[lignes.length-1])) lignes.pop();      // heures sans donnée en fin de journée
  var cols = MES.filter(function(c){ return lignes.some(function(L){ return L.v[c[0]]!=null; }); });
  var pcols = [0,1,2,3,4].filter(function(q){ return lignes.some(function(L){ return L.pv && L.pv[q]!=null; }); });
  var entete = [Hd("Station"), Hd("Code station"), Hd("Date et heure (heure de Paris)"), Hd("Statut")].concat(cols.map(function(c){ return Hd(c[1]+" mesuré (µg/m³)"); }));
  pcols.forEach(function(q){ entete.push(Hd(POL[q][1]+" prévu (µg/m³)")); });
  var exCol = lignes.some(function(L){ return L.ex; });
  if(exCol) entete.push(Hd("Valeurs atypiques, écartées de la carte"));
  var T = [entete];
  lignes.forEach(function(L){
    var a = cols.some(function(c){ return L.v[c[0]]!=null; });
    var row = [s.nom, s.code, frDate(L.j)+" "+(L.h<10 ? "0" : "")+L.h+" h", L.prv ? (a ? "mesure et prévision" : "prévision") : a ? "mesure" : L.ex ? "valeur atypique" : ""];
    cols.forEach(function(c){ row.push(ent(L.v[c[0]])); });
    pcols.forEach(function(q){ row.push(ent(L.pv ? L.pv[q] : null)); });
    if(exCol) row.push(L.ex || "");
    T.push(row);
  });
  var nc = 4+cols.length+pcols.length+(exCol ? 1 : 0), series = [], gs = [];
  cols.forEach(function(c,i){ series.push({col:4+i, couleur:c[2], marqueur:false}); });
  pcols.forEach(function(q,i){ var c = MES.filter(function(m){ return m[0]===ARCH_POL[q]; })[0]; series.push({col:4+cols.length+i, couleur:c ? c[2] : "7F7F7F", tirets:true, marqueur:false}); });
  if(series.length) gs.push({type:"line", titre:"Mesures horaires à "+s.nom+" ("+s.code+")"+(pcols.length ? ", puis prévision Quel Air (tirets)" : ""), r0:0, r1:1, r2:T.length-1, cat:2, series:series, ty:"µg/m³", pos:[nc+1,1,nc+15,26]});
  var larg = [22,11,17,18].concat(cols.map(function(){ return 9.5; })); pcols.forEach(function(){ larg.push(9.5); }); if(exCol) larg.push(60);
  var I = [[{v:"Quel Air – mesures horaires d'une station de fond", s:5}],[],
    [{v:"Station",s:7}, s.nom], [{v:"Code station",s:7}, s.code], [{v:"Typologie",s:7}, s.type||"—"], [{v:"Organisme",s:7}, s.org||"—"],
    [{v:"Période",s:7}, (jours.length>1 ? "du "+frDate(jours[0])+" au "+frDate(auj) : "le "+frDate(auj))+" (heure de Paris, heure de début de la mesure)"],
    [{v:"Édité le",s:7}, new Date().toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}).replace(" "," à ")],
    [{v:"Mesures",s:7}, GEO.sim ? "Valeurs fictives de démonstration." : "Mesures temps réel du LCSQA (Geod'air), non validées ; lignes de validité négative ou nulle écartées. Jours précédents : archive de la tâche GitHub de Quel Air ; jour en cours : fichier du jour."],
    [{v:"Prévision",s:7}, "Heures du jour après la dernière heure bien renseignée par l'ensemble des stations : colonnes « prévu », prévision Quel Air en ce point (valeur krigée des prévisions aux stations). Une mesure de la station déjà publiée à ces heures figure dans les colonnes « mesuré » (statut « mesure et prévision »)."],
    [{v:"Valeurs atypiques",s:7}, "Mesure nettement au-dessus des stations de fond voisines (test des voisins, méthodologie § 5.1) : retirée des colonnes de mesure et du graphique, comme de la carte, et citée dans la dernière colonne avec la médiane des stations voisines. Défaut de mesure ou source très locale, elle n'est pas représentative du fond."],
    [{v:"Unités",s:7}, "µg/m³, arrondis à l'entier."],
    [{v:"Méthode",s:7}, "Onglet Méthodologie de Quel Air."]];
  return [{nom:"Mesures", lignes:T, larg:larg, fige:0, graphiques:gs, premiere:true}, {nom:"Informations", lignes:I, larg:[18,110]}];
}
document.getElementById("geoSta").addEventListener("change",function(){ staActiver(this.checked); });

