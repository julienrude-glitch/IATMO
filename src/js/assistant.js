/* src/js/assistant.js */
/* ================= Assistant Quel Air (en bas à droite) =================
   Assistant local, sans IA générative : il cherche dans la méthodologie affichée par la page (recherche plein texte BM25,
   français simplifié, synonymes) et dans une liste de questions fréquentes, puis cite le passage et propose de l'ouvrir.
   Rien ne quitte le navigateur. Il apparaît 5 s après l'ouverture (une fois la barre de chargement terminée) ; la bulle
   d'invitation, fermée, ne revient pas de la journée. */
var BOT = {idx:null, faq:null, pret:false};
var BOT_STOP = {};
("a ai au aux avec ce ces cet cette ceux dans de des du elle elles en est et etre il ils je la le les leur leurs lui ma mais me meme mes moi mon ne ni nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te tes toi ton tu un une vos votre vous y d l j n s c t m est sont ont a ete etait comment pourquoi quoi quel quelle quels quelles combien quand faire fait faut peut peux puis dois doit veux voudrais savoir ca cela ceci si plus moins tres bien aussi donc alors comme entre sans sous chez vers depuis avoir y a-t-il t-il est-ce ce-que svp merci bonjour iatmo carte page prise prises pris compte comptes veut veulent dire signifie signifient utilise utilisee utilisees utilises utiliser prend prendre tient fonctionne fonctionnes fonctionnent fonctionner marche marches marcher existe existent voir trouver trouve vraiment toujours encore deja tout toute tous toutes chose quelque possible il elle est-il est-elle aujourd hui connaitre connais disent viennent vient")
  .split(" ").forEach(function(w){ BOT_STOP[w] = 1; });
var BOT_SYN = {no2:["azote","dioxyde"],dioxyde:["no2"],azote:["no2","nox"],ozone:["o3"],o3:["ozone"],particule:["pm10","pm25"],particules:["pm10","pm25"],
  pm:["pm10","pm25"],fines:["pm25"],fine:["pm25"],valide:["invalide","temps"],validee:["invalide","temps"],validees:["invalide","temps"],meteo:["vent","pluie","arome"],temps:["meteo"],demain:["lendemain","j+1"],lendemain:["demain"],fiable:["erreur","evaluation","validation","incertitude"],
  fiabilite:["erreur","evaluation","validation","incertitude"],precision:["erreur","validation"],couleur:["classe","grille","legende"],couleurs:["classe","grille","legende"],
  seuil:["grille","classe"],seuils:["grille","classe"],donnee:["source"],donnees:["source"],officiel:["aasqa","arrete"],animation:["animer","heure","curseur"],
  animer:["animation"],video:["animation"],voiture:["trafic","routier"],route:["routier","trafic","axe"],routes:["routier","trafic","axe"],rue:["routier","bati"],
  quartier:["maille","estimation"],telephone:["smartphone"],portable:["smartphone"],mobile:["smartphone"],outre:["drom"],dom:["drom"],reunion:["drom"],
  martinique:["drom"],guadeloupe:["drom"],guyane:["drom"],mayotte:["drom"],prevoir:["prevision"],prevu:["prevision"],interpolation:["krigeage"],
  ia:["apprentissage","gradient"],partager:["lien"],pdf:["note","synthese"],station:["mesure"],stations:["mesure"],mesure:["station"],mesures:["station"]};
function botNorm(s){
  return String(s||"").toLowerCase().replace(/[₀-₉]/g,function(c){ return "0123456789".charAt("₀₁₂₃₄₅₆₇₈₉".indexOf(c)); }).replace(/ₓ/g,"x").replace(/œ/g,"oe")
    .normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/pm2[,.]5/g,"pm25").replace(/[’']/g," ");
}
var BOT_SUF = ["issements","issement","ations","ation","ements","ement","ments","ment","euses","euse","eurs","eur","eux","ances","ance","ites","ite","ives","ive","ifs","if","ees","ee","es","er","ez","e","s","x"];
function botRacine(w){
  if(w.length<=3 || /\d/.test(w)) return w;
  for(var i=0;i<BOT_SUF.length;i++){ var s = BOT_SUF[i]; if(w.length-s.length>=3 && w.slice(-s.length)===s) return w.slice(0,-s.length); }
  return w;
}
function botMots(s){ return botNorm(s).split(/[^a-z0-9+]+/).filter(function(w){ return w && !BOT_STOP[w]; }); }
function botJetons(s){ return botMots(s).map(botRacine); }
function botRequete(s){                                                          // jetons de la question (fautes de frappe corrigées), synonymes à demi-poids
  var q = {}, mots = botMots(s).map(botCorrige);
  mots.forEach(function(w){ q[botRacine(w)] = 1; });
  mots.forEach(function(w){ (BOT_SYN[w]||[]).forEach(function(v){ var r = botRacine(v); if(!q[r]) q[r] = 0.5; }); });
  return q;
}
function botIndexer(){
  var art = document.querySelector("#methodo article"); if(!art) return;
  var h2 = "", h3 = "", blocs = [], df = {}, tot = 0;
  art.querySelectorAll("h1,h2,h3,p,li,tr").forEach(function(el){
    var t = (el.textContent||"").replace(/\s+/g," ").trim();
    if(el.tagName==="H1") return;
    if(el.tagName==="H2"){ h2 = t; h3 = ""; return; }
    if(el.tagName==="H3"){ h3 = t; return; }
    if(t.length<30 || el.closest(".sheetClose") || /^10\. R/.test(h2)) return;    // références bibliographiques écartées
    var titre = h3 || h2, tf = {}, n = 0;
    botJetons(t).forEach(function(w){ tf[w] = (tf[w]||0)+1; n++; });
    botJetons(titre).forEach(function(w){ tf[w] = (tf[w]||0)+1.5; });            // le titre de la section compte aussi
    Object.keys(tf).forEach(function(w){ df[w] = (df[w]||0)+1; });
    blocs.push({el:el, txt:t, titre:titre, tf:tf, n:n}); tot += n;
  });
  BOT.idx = {blocs:blocs, df:df, moy:tot/Math.max(1,blocs.length), N:blocs.length};
  BOT.faq = BOT_FAQ.map(function(f){ var tf = {}; botJetons(f.k).forEach(function(w){ tf[w] = 0.7; }); botJetons(f.q).forEach(function(w){ tf[w] = 1; }); return {f:f, tf:tf}; });   // mots de la question : poids plein
  var voc = {};                                                                  // mots connus (méthodologie et questions fréquentes), pour corriger les fautes de frappe
  blocs.forEach(function(b){ botMots(b.txt).forEach(function(w){ voc[w] = (voc[w]||0)+1; }); });
  BOT_FAQ.forEach(function(f){ botMots(f.q+" "+f.k+" "+f.r.replace(/<[^>]+>/g," ")).forEach(function(w){ voc[w] = (voc[w]||0)+2; }); });
  Object.keys(BOT_SYN).forEach(function(w){ voc[w] = (voc[w]||0)+2; BOT_SYN[w].forEach(function(v){ voc[v] = (voc[v]||0)+1; }); });
  BOT.voc = voc; BOT.vocK = Object.keys(voc); BOT.cor = {};
  BOT.faq.forEach(function(e,i){                                                 // questions proches : mots communs pondérés par leur rareté
    var n1 = botNormeTf(e.tf), sc = [];
    if(e.f.soc || e.f.seul) { e.voisins = []; return; }
    if(e.f.v){ e.voisins = e.f.v.slice(0,2); return; }                           // voisins choisis à la main
    BOT.faq.forEach(function(o,j){ if(j===i || o.f.soc || o.f.seul) return; var p = 0;
      Object.keys(e.tf).forEach(function(w){ if(o.tf[w]) p += e.tf[w]*o.tf[w]*Math.pow(botIdf(w),2); });
      if(p>0) sc.push([j,p/(n1*botNormeTf(o.tf))]); });
    sc.sort(function(a,b){ return b[1]-a[1]; });
    e.voisins = sc.filter(function(x){ return x[1]>=0.25; }).slice(0,2).map(function(x){ return BOT.faq[x[0]].f.q; });
  });
}
function botNormeTf(tf){ var n = 0; Object.keys(tf).forEach(function(w){ n += Math.pow(tf[w]*botIdf(w),2); }); return Math.sqrt(n)||1; }
function botDist(a,b,max){                                                      // distance d'édition (Damerau-Levenshtein), arrêtée au-delà de max
  var la = a.length, lb = b.length, d = [], i, j;
  if(Math.abs(la-lb)>max) return max+1;
  for(i=0;i<=la;i++) d[i] = [i];
  for(j=1;j<=lb;j++) d[0][j] = j;
  for(i=1;i<=la;i++){ var mn = max+1;
    for(j=1;j<=lb;j++){
      var v = Math.min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+(a[i-1]===b[j-1] ? 0 : 1));
      if(i>1 && j>1 && a[i-1]===b[j-2] && a[i-2]===b[j-1]) v = Math.min(v, d[i-2][j-2]+1);
      d[i][j] = v; if(v<mn) mn = v; }
    if(mn>max) return max+1; }
  return d[la][lb];
}
function botCorrige(w){                                                          // mot inconnu : le mot connu le plus proche (1 lettre d'écart, 2 au-delà de 8 lettres)
  if(!BOT.voc || BOT.voc[w] || BOT_STOP[w] || w.length<5 || /\d/.test(w)) return w;
  if(BOT.cor[w]!==undefined) return BOT.cor[w];
  var max = w.length>8 ? 2 : 1, best = w, bd = max+1, bf = 0;
  BOT.vocK.forEach(function(v){ if(v.length<4 || Math.abs(v.length-w.length)>max) return; var d = botDist(w,v,max);
    if(d<bd || (d===bd && BOT.voc[v]>bf)){ bd = d; bf = BOT.voc[v]; best = v; } });
  return (BOT.cor[w] = bd<=max ? best : w);
}
function botTexteCorrige(s){ return botNorm(s).replace(/[a-z0-9+]+/g,function(w){ return botCorrige(w); }); }
function botIdf(w){ var I = BOT.idx, d = I.df[w]||0; return Math.log(1+(I.N-d+0.5)/(d+0.5)); }
function botChercher(q){
  var I = BOT.idx, res = [];
  I.blocs.forEach(function(b){
    var s = 0, m = 0;
    Object.keys(q).forEach(function(w){ var f = b.tf[w]; if(!f) return; if(q[w]===1) m++; s += q[w]*botIdf(w)*f*2.2/(f+1.2*(0.25+0.75*b.n/I.moy)); });
    if(s>0) res.push({b:b, s:s, m:m});
  });
  res.sort(function(a,c){ return c.s-a.s; });
  var vus = {}, out = [];                                                        // pas deux passages de la même section
  for(var i=0;i<res.length && out.length<2;i++){ if(vus[res[i].b.titre]) continue; vus[res[i].b.titre] = 1; out.push(res[i]); }
  return out;
}
function botIntention(texte){                                                   // question reconnue par sa forme (expression régulière de la question fréquente)
  var t = botNorm(texte), t2 = botTexteCorrige(texte), r = null;
  [t,t2].forEach(function(x,k){ if(r || (k && x===t)) return;
    BOT_FAQ.forEach(function(e){ if(!r && e.re && e.re.test(x) && !(e.nre && e.nre.test(x))) r = e; }); });
  return r;
}
function botFaq(q){                                                              // part (pondérée par la rareté des mots) de la question couverte par une question fréquente
  var tot = 0, best = null, bs = 0;
  Object.keys(q).forEach(function(w){ tot += q[w]*botIdf(w); });
  if(!tot) return null;
  BOT.faq.forEach(function(e){
    var s = 0; Object.keys(q).forEach(function(w){ if(e.tf[w]) s += q[w]*botIdf(w)*e.tf[w]; });
    if(s>bs){ bs = s; best = e.f; }
  });
  return best && bs/tot>=0.45 ? best : null;
}
function botProches(q,n){                                                        // questions fréquentes partiellement couvertes, pour les suggestions
  var tot = 0, sc = [];
  Object.keys(q).forEach(function(w){ tot += q[w]*botIdf(w); });
  if(!tot) return [];
  BOT.faq.forEach(function(e){ if(e.f.soc) return; var s = 0; Object.keys(q).forEach(function(w){ if(e.tf[w]) s += q[w]*botIdf(w)*e.tf[w]; }); if(s/tot>=0.25) sc.push([e.f.q,s]); });
  sc.sort(function(a,b){ return b[1]-a[1]; });
  return sc.slice(0,n||3).map(function(x){ return x[0]; });
}
function botExtrait(b,q){                                                        // phrase(s) les plus pertinentes du passage, mots trouvés surlignés
  var ph = b.txt.match(/[^.;!?]+[.;!?]?/g) || [b.txt], best = 0, bi = 0;
  ph.forEach(function(p,i){ var s = 0; botJetons(p).forEach(function(w){ if(q[w]) s += q[w]; }); if(s>best){ best = s; bi = i; } });
  var t = ph[bi].trim(); if(t.length<140 && ph[bi+1]) t += " "+ph[bi+1].trim();
  if(t.length>320) t = t.slice(0,317).replace(/\s+\S*$/,"")+"…";
  return esc(t).replace(/[A-Za-zÀ-ÿœŒ₀-₉ₓ0-9][A-Za-zÀ-ÿœŒ₀-₉ₓ0-9,'’\-]*/g,function(m){ var r = botRacine(botNorm(m).replace(/[^a-z0-9+]/g,"")); return q[r]===1 ? "<mark>"+m+"</mark>" : m; });
}
function botOuvrir(el){                                                          // ouvre la méthodologie sur le passage, brièvement surligné
  var box = document.getElementById("methodo"); if(!box || !el) return;
  if(MOBILE) botPanneau(false);                                                  // smartphone : la conversation masquerait le passage ; elle reste dans le fil (avatar)
  if(!box.classList.contains("on")) document.getElementById("methBtn").click();
  box.classList.add("plein");                                                    // rendu complet : position exacte du passage
  setTimeout(function(){ el.scrollIntoView({block:"center"}); el.classList.add("botVu"); setTimeout(function(){ el.classList.remove("botVu"); },2600); },60);
}
function botSection(prefixe){
  if(!prefixe) return null; var p = botNorm(prefixe), h = null;
  document.querySelectorAll("#methodo article h2, #methodo article h3").forEach(function(e){ if(!h && botNorm(e.textContent).trim().indexOf(p)===0) h = e; });
  return h;
}
var BOT_EXEMPLES = ["Quelle est la qualité de l'air aujourd'hui ?","Quel air à Lyon ?","Comment est faite la prévision de demain ?","D'où viennent les données ?"];
function botMsg(html,qui){
  var fil = document.getElementById("botFil"), d = document.createElement("div");
  d.className = "botMsg "+(qui||"b"); d.innerHTML = html; fil.appendChild(d); fil.scrollTop = fil.scrollHeight; return d;
}
function botPuces(liste){
  return "<div class='botPuces'>"+liste.map(function(t){ return "<button type='button' class='botPuce'>"+esc(t)+"</button>"; }).join("")+"</div>";
}
/* Réponses en direct (depuis le 5 décembre) : indice Quel Air à l'heure affichée pour une commune (krigeage au point, et toutes les heures
   du jour pour la plus mauvaise heure et les heures favorables) ou pour la France (classes aux stations de fond), à partir des seules
   données déjà chargées par la page.
   Rien n'est envoyé ailleurs : une commune inconnue de la page est proposée à la recherche, que l'utilisateur lance lui-même. */
var BOT_VILLES = [["Paris","75056",2.3488,48.8534],["Lyon","69123",4.835,45.758],["Marseille","13055",5.38,43.3],["Toulouse","31555",1.444,43.604],
  ["Lille","59350",3.057,50.629],["Strasbourg","67482",7.752,48.573],["Bordeaux","33063",-0.579,44.838],["Orléans","45234",1.909,47.902],
  ["Nantes","44109",-1.553,47.218],["Rennes","35238",-1.678,48.117],["Rouen","76540",1.099,49.443],["Dijon","21231",5.041,47.322],
  ["Ajaccio","2A004",8.737,41.919],["Nice","06088",7.262,43.703],["Montpellier","34172",3.877,43.611],["Grenoble","38185",5.724,45.188],
  ["Toulon","83137",5.93,43.125],["Clermont-Ferrand","63113",3.087,45.777],["Tours","37261",0.689,47.394],["Metz","57463",6.176,49.12],
  ["Nancy","54395",6.184,48.692],["Reims","51454",4.034,49.258],["Le Havre","76351",0.107,49.494],["Saint-Étienne","42218",4.387,45.434],
  ["Brest","29019",-4.486,48.39],["Limoges","87085",1.261,45.835],["Amiens","80021",2.296,49.894],["Perpignan","66136",2.895,42.699],
  ["Besançon","25056",6.024,47.238],["Caen","14118",-0.37,49.183],["Poitiers","86194",0.34,46.58],["Pau","64445",-0.37,43.295],
  ["Avignon","84007",4.806,43.949],["Angers","49007",-0.554,47.473],["Le Mans","72181",0.199,48.004],["Nîmes","30189",4.36,43.837],
  ["Annecy","74010",6.129,45.899],["Mulhouse","68224",7.338,47.75],["Fort-de-France","97209",-61.073,14.607],["Basse-Terre","97105",-61.726,15.998],
  ["Pointe-à-Pitre","97120",-61.536,16.241],["Cayenne","97302",-52.326,4.933],["Saint-Denis (La Réunion)","97411",55.451,-20.879],
  ["Saint-Denis (Seine-Saint-Denis)","93066",2.357,48.936],["Mamoudzou","97611",45.227,-12.781]];
function botNomNorm(s){ return botNorm(s).replace(/\([^)]*\)/g," ").replace(/[^a-z0-9]+/g," ").trim(); }
var BOT_TEMPS = /\b(aujourd hui|demain|apres[ -]demain|maintenant|en ce moment|actuellement|ce matin|ce midi|ce soir|cet apres midi|cette nuit|du jour|ce jour|en direct)\b/;
function botLieu(texte){
  var t = " "+botNomNorm(texte)+" ", out = [];
  BOT_VILLES.forEach(function(v){ var n = botNomNorm(v[0]); if(t.indexOf(" "+n+" ")>=0) out.push({nom:v[0],code:v[1],c:[v[2],v[3]],n:n}); });
  if(out.length){ var lmax = Math.max.apply(null,out.map(function(o){ return o.n.length; }));
    return {villes:out.filter(function(o){ return o.n.length===lmax; })}; }
  if(/\b(chez moi|ici|ma commune|ma ville|mon village|mon quartier|autour de moi|au centre de la carte|sur la carte affichee)\b/.test(t)) return {ici:true};
  var m = t.replace(BOT_TEMPS," ").replace(/\s+/g," ").match(/ (?:a|au|aux|sur|pour|dans|vers|pres de|autour de|du cote de) ((?:[a-z0-9]+ ?){1,5})$/);
  if(!m) return null;
  var mots = m[1].trim().split(" ").filter(function(w){ return !/^(l|la|le|les|svp|stp|merci|ce|cette|d|de|du|des|est|il|elle|t)$/.test(w) || false; });
  var cand = m[1].trim(); if(!cand || cand.length<3 || /^(l air|la carte|la campagne|la maison|la ville|la mer|la montagne|cote|l ecole|l exterieur|dehors|velo|pied)$/.test(cand)) return null;
  var idx = botCommunesChargees(), trouves = idx[cand] || [];
  if(trouves.length) return {communes:trouves.slice(0,3), cand:cand};
  var brut = String(texte).replace(/[?!.;]+\s*$/,"").replace(/\s+(aujourd['’]hui|demain|maintenant|en ce moment|actuellement|ce (matin|soir|midi)|cet après-midi)\s*$/i,"")
    .match(/(?:^|\s)(?:à|a|au|aux|sur|pour|dans|vers|près de|autour de)\s+([^,;?!]{2,60})$/i);
  var court = /^(la )?(pollution|qualite de l air|qualite d air|indice( atmo)?|air) (a|au|aux|en|sur|pour|dans) /.test(t.trim());
  return mots.length && brut && (court || /^[A-ZÀ-Ý]/.test(brut[1].trim())) ? {inconnu:brut[1].trim()} : null;   // lieu inconnu : seulement un nom propre (majuscule)
}
function botCommunesChargees(){                                                  // communes des tuiles affichées, par nom normalisé
  var idx = {}, vus = {};
  try{ map.querySourceFeatures("admin",{sourceLayer:"commune"}).forEach(function(f){
    var id = f.id, p = f.properties||{}; if(id==null || vus[id] || !p.nom_officiel) return; vus[id] = 1;
    var n = botNomNorm(p.nom_officiel); (idx[n] || (idx[n] = [])).push({nom:p.nom_officiel,code:String(id),siren:p.codes_siren_des_epci||"",c:firstCoord(f.geometry)});
  }); }catch(e){}
  return idx;
}
function botPastille(q){ return "<span class='botQ' style='background:"+(CLASSES[q]?CLASSES[q].col:"#667")+";color:"+(q>=1 && q<=4 ? "#111" : "#fff")+"'>"+esc(lib(q))+"</span>"; }
function centreGeom(g){                                                         // centre de l'emprise d'une géométrie (polygone ou multipolygone)
  var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  (function v(a){ if(typeof a[0]==="number"){ if(a[0]<x0) x0 = a[0]; if(a[0]>x1) x1 = a[0]; if(a[1]<y0) y0 = a[1]; if(a[1]>y1) y1 = a[1]; } else a.forEach(v); })(g.coordinates);
  return x0<1e9 ? [(x0+x1)/2,(y0+y1)/2] : null;
}
function botJourTxt(d){ var j = new Date((d===2 ? plusJours(parisDate(0),2) : state.dates[d])+"T12:00:00Z"); return (d===2 ? "après-demain" : d ? "demain" : "aujourd'hui")+" ("+j.toLocaleDateString("fr-FR",{timeZone:"UTC",weekday:"long",day:"numeric",month:"long"})+")"; }
function botDeterminant(subs,q){ var o = []; if(q>1) for(var p=0;p<5;p++) if(subs[p]===q) o.push(POL[p][1]); return o.length>2 ? [] : o; }
// Toutes les heures lues en un point (fond krigé, sans effet routier), par tranches de 12 ms ; rappel avec les heures calculées
function botPointJour(lon,lat,cb){
  var hs = GEO.hoursUse || [], res = [], i = 0, ver = GEO.version;
  (function pas(){
    if(GEO.version!==ver){ cb(null); return; }
    var t0 = performance.now();
    while(i<hs.length && performance.now()-t0<12){
      var sv = state.geoI, d0 = DYN, r = null, hk = hs[i];
      try{ state.geoI = i; DYN = dyn(); r = geoPoint(lon,lat,0,null); } finally{ state.geoI = sv; DYN = d0; }
      if(r && domHour(r.dom,hk)===hk){ var q = Math.max.apply(null,r.subs); if(q) res.push({i:i, h:+hk.slice(11,13), prev:estPrevD(r.dom,hk), q:q, subs:r.subs, val:r.val}); }
      i++;
    }
    if(i<hs.length){ setTimeout(pas,0); return; }
    cb(res);
  })();
}
function botLive(texte){
  texte = String(texte||"").replace(/\bdans (deux|2) jours\b/ig,"après-demain");          // « dans deux jours » : après-demain
  var t = botNorm(texte).replace(/\bcomment (est|sera|va) (l air|la qualite de l air|la pollution)\b/,"qualite de l air");
  if(!/\b(qualite de l air|qualite d air|qualite de l atmosphere|pollution|pollue\w*|indice|l air|air)\b/.test(t)) return false;
  if(/\b(comment|pourquoi|qu est ce|c est quoi|d ou vien\w*|origine\w*|provien\w*|causes?|explique\w*|calcul\w*|method\w*|definition|signifi\w*|veut dire|veulent dire|difference|fiab\w*|precis\w*|sources?|mis a jour|mise a jour|publie\w*|sante|asthm\w*|sport|courir|enfants?|bebe|masque|aerer|fenetres?|dangereu\w*|differ\w*|couleur\w*|rouge|violet|gris\w*|carte grise|seuils?|grille|classes?|sous indices?|onglet|krig\w*|prev ?air|geod ?air|aasqa|horaire|heures?|incertitude|station\w*|interieur|maison)\b/.test(t)) return false;
  var lieu = botLieu(texte), jour = /\bapres[ -]demain\b/.test(t) ? 2 : /\bdemain\b/.test(t) ? 1 : 0, t0 = t.replace(/[?!.]+/g," ").replace(/\s+/g," ").trim();
  if(!lieu && !BOT_TEMPS.test(t) && !/^(l air est (il |elle )?(bon|pur|sain|respirable|pollue)|l air est il de bonne qualite|y a t il de la pollution|quelle est la qualite de l air|quel est l indice( atmo)?|l air est bon)$/.test(t0)) return false;
  if(lieu && lieu.ici && !(map.getZoom()>=9)) return false;                     // « chez moi » sans lieu affiché : la question fréquente explique la recherche
  if(jour===2 && !(PREVH && PREVH.apres && PREVH.apres.stations)){ botMsg("<p>La prévision d'après-demain (indice journalier, expérimental) n'est pas disponible pour l'instant : elle est recalculée à chaque copie des données, avec la météo ARPEGE de Météo-France.</p>"); return true; }
  if(!GEO.stations || !GEO.hoursUse || !GEO.hoursUse.length){ botMsg("<p>Les mesures horaires sont en cours de lecture : reposez la question dans un instant.</p>"); return true; }
  var affiche = GEO.prevApres ? 2 : GEO.prevDemain ? 1 : 0, nj = ["aujourd'hui","demain","après-demain"], bj = ["« Aujourd'hui »","« Demain »","« Après-demain » (onglet Indice Quel Air)"];
  if(jour!==affiche){                                                            // jour demandé différent du jour affiché : proposer de basculer
    if(jour===1 && !(PREVH && PREVH.lendemain)){ botMsg("<p>La prévision de demain n'est pas encore disponible : elle est recalculée à chaque copie des données.</p>"); return true; }
    var d = botMsg("<p>La carte montre "+nj[affiche]+". Pour "+["les mesures du jour","la prévision de demain","l'indice prévu pour après-demain"][jour]+", affichez "+bj[jour]+", puis reposez la question.</p><button type='button' class='botLien'>Afficher "+nj[jour]+" ↗</button>");
    d.querySelector(".botLien").addEventListener("click",function(){ selectDay(jour); setTimeout(function(){ botRepondre(texte); },1500); });
    return true;
  }
  botLiveRepondre(jour,lieu);
  return true;
}
function botLiveRepondre(jour,lieu){
  var hk = geoHour(), ap = jour===2 && GEO.prevApres, hTxt = ap ? "indice journalier prévu" : hk ? (+hk.slice(11,13))+" h"+(estPrev(hk) ? " (prévision)" : "") : "", quand = botJourTxt(jour)+(hTxt ? ", "+hTxt : ""), boutons = [];
  function fin(html){
    var d = botMsg(html+boutons.map(function(b,i){ return "<button type='button' class='botLien' data-i='"+i+"'>"+esc(b[0])+" ↗</button>"; }).join("")+
      (!jour && PREVH && PREVH.lendemain && !(lieu && lieu.inconnu) ? botPuces([lieu && (lieu.villes||lieu.communes) ? "Qualité de l'air demain à "+((lieu.villes||lieu.communes)[0].nom.replace(/ \(.*\)$/,""))+" ?" : "Qualité de l'air demain ?"]) : ""));
    d.querySelectorAll(".botLien").forEach(function(b){ b.addEventListener("click",function(){ var x = boutons[+b.dataset.i];
      if(x[1]){ map.flyTo({center:x[1],zoom:11.5,speed:1.5}); if(MOBILE) botPanneau(false); }
      else { var se = document.getElementById("search"); se.value = x[2]; runSearch(x[2]); if(MOBILE) botPanneau(false); else se.focus(); } }); });
  }
  function point(nom,c){                                                         // une commune : heure affichée, plus mauvaise heure, heures favorables
    if(!c || !domaine(c[0],c[1])){ fin("<p><b>"+esc(nom)+"</b> : hors du territoire couvert par Quel Air.</p>"); return; }
    var att = botMsg("<p>Je calcule la journée à "+esc(nom)+"…</p>");
    botPointJour(c[0],c[1],function(res){
      att.remove();
      if(jour && res && res.length && domJour(domaine(c[0],c[1]),hk)){             // outre-mer : PM₁₀ seuls, moyenne de la journée
        fin("<p><b>"+esc(nom)+"</b>, "+botJourTxt(jour)+" : indice PM₁₀ prévu "+botPastille(res[0].q)+(res[0].val[2]!=null ? " ("+fr0(res[0].val[2])+" µg/m³ en moyenne sur la journée)" : "")+".</p><p class='botPlus'>Prévision expérimentale des PM₁₀ seuls, avec les poussières désertiques du modèle CAMS ; un pic de brume de sable peut être sous-estimé ou manqué : voyez aussi la prévision de votre AASQA.</p>"); return; }
      if(!res || !res.length){ fin("<p><b>"+esc(nom)+"</b>, "+quand+" : "+(jour ? "pas de prévision ici" : "pas de mesure exploitable à proximité")+".</p>"); return; }
      var cur = res.filter(function(r){ return r.i===state.geoI; })[0], html = "";
      if(cur){ var dt = botDeterminant(cur.subs,cur.q);
        html += "<p><b>"+esc(nom)+"</b>, "+quand+" : indice Quel Air "+botPastille(cur.q)+(dt.length ? " ; polluant déterminant : "+dt.join(", ") : "")+".</p>"; }
      else html += "<p><b>"+esc(nom)+"</b>, "+botJourTxt(jour)+" : pas de valeur à l'heure affichée.</p>";
      var pire = res.reduce(function(a,b){ return b.q>a.q ? b : a; }), mn = Math.min.apply(null,res.map(function(r){ return r.q; }));
      if(ap){ html += "<p class='botPlus'>Indice journalier (maximum horaire pour le NO₂ et l'ozone, moyenne de la journée pour les particules), krigé à partir des valeurs prévues aux stations de fond avec la météo ARPEGE et, pour les PM₁₀, CAMS Europe ; prévision expérimentale, hors effet des axes routiers.</p>"; fin(html); return; }
      html += "<p>Sur la journée : "+(mn===pire.q ? botPastille(mn)+" à toutes les heures calculées" : "de "+botPastille(mn)+" à "+botPastille(pire.q)+" ; plus mauvaise heure : "+pire.h+" h"+(pire.prev ? " (prévision)" : "")+(botDeterminant(pire.subs,pire.q).length ? ", "+botDeterminant(pire.subs,pire.q).join(", ") : ""))+".</p>";
      var cons = courbeConseil(res.map(function(r){ return {h:r.h, q:r.q, prev:r.prev, v:1}; }),-1); if(cons) html += "<p>"+cons+"</p>";
      html += "<p class='botPlus'>Fond krigé à partir des stations, hors effet des axes routiers ; un clic sur la carte donne le détail et la courbe de la journée.</p>";
      fin(html);
    });
  }
  if(lieu && lieu.villes){ var v = lieu.villes[0]; boutons.push(["Centrer la carte sur "+v.nom.replace(/ \(.*\)$/,""),v.c]); point(v.nom,v.c); return; }
  if(lieu && lieu.communes){ var cm = lieu.communes[0], nm = cm.nom+(lieu.communes.length>1 ? " ("+(cm.code.slice(0,2)==="97" ? cm.code.slice(0,3) : cm.code.slice(0,2))+")" : "");
    var cc = cm.c; try{ var fsx = map.querySourceFeatures("admin",{sourceLayer:"commune",filter:["==",["id"],cm.code]}); if(fsx.length) cc = centreGeom(fsx[0].geometry) || cc; }catch(e){}
    if(cc) boutons.push(["Centrer la carte sur "+nm,cc]); point(nm+(lieu.communes.length>1 ? " (plusieurs communes portent ce nom : la première est retenue)" : ""),cc); return; }
  if(lieu && lieu.ici){ var ce = map.getCenter(), fs = map.queryRenderedFeatures(map.project(ce),{layers:["commune-fill"]});
    point(fs.length ? (fs[0].properties||{}).nom_officiel||"Centre de la carte" : "Centre de la carte",[ce.lng,ce.lat]); return; }
  if(lieu && lieu.inconnu){
    boutons.push(["Chercher « "+lieu.inconnu+" »",null,lieu.inconnu]);
    fin("<p>Je ne trouve pas « "+esc(lieu.inconnu)+" » parmi les communes affichées. Cherchez-la : la carte s'y centrera, et un clic donnera son indice.</p>"); return; }
  // France entière : classes aux stations de fond, à l'heure affichée
  var n = {}, tot = 0, pol = [0,0,0,0,0], prv = estPrev(hk);
  (GEO.stations||[]).forEach(function(s0){
    var s = s0; if(prv && s0.dom==="metro"){ s = (GEO.prevSt||[]).filter(function(x){ return x.code===s0.code; })[0]; if(!s) return; }
    var v = s.h && s.h[hk]; if(!v) return;
    var subs = v.map(function(x,p){ return x==null ? 0 : classeG(p,x); }), q = Math.max.apply(null,subs); if(!q) return;
    n[q] = (n[q]||0)+1; tot++;
    if(q>=3) botDeterminant(subs,q).forEach(function(lb){ for(var p=0;p<5;p++) if(POL[p][1]===lb) pol[p]++; });
  });
  if(!tot){ fin("<p>Aucune station de fond ne mesure à l'heure affichée.</p>"); return; }
  var parts = Object.keys(n).sort().map(function(q){ var pc = 100*n[q]/tot; return botPastille(+q)+" "+(pc<1 ? "moins de 1" : Math.round(pc).toLocaleString("fr-FR"))+" %"; });
  var html = "<p>En France, "+quand+", aux "+tot.toLocaleString("fr-FR")+" stations de fond "+(prv ? "(valeurs prévues)" : "qui mesurent")+" : "+parts.join(", ")+".</p>";
  var ip = pol.indexOf(Math.max.apply(null,pol)); if(pol[ip]) html += "<p>Polluant le plus souvent déterminant là où l'indice est « Dégradé » ou pire : "+POL[ip][1]+".</p>";
  if((n[4]||0)+(n[5]||0)+(n[6]||0)) html += "<p>En cas d'épisode, ce sont la préfecture et l'AASQA qui informent et recommandent.</p>";
  html += "<p class='botPlus'>Pour une commune, demandez par exemple « Qualité de l'air à Lyon ? », ou cliquez sur la carte.</p>";
  fin(html);
}
function botRepondre(texte){
  texte = (texte||"").trim(); if(!texte) return;
  botMsg(esc(texte),"u");
  if(!BOT.idx) botIndexer();
  if(!BOT.idx || !BOT.idx.N){ botMsg("La méthodologie n'est pas encore chargée : réessayez dans un instant."); return; }
  if(botLive(texte)) return;
  var q = botRequete(texte), vide = !Object.keys(q).length, f = botIntention(texte) || (vide ? null : botFaq(q));
  if(vide && !f){ botMsg("Pouvez-vous préciser votre question ? Par exemple :"+botPuces(BOT_EXEMPLES)); return; }
  var pass = vide ? [] : botChercher(q), html = "", liens = [];
  if(f){
    html += "<p>"+f.r.replace(/ ([:;!?»])/g,"&nbsp;$1").replace(/« /g,"«&nbsp;")+"</p>";   // espaces insécables de la typographie française
    var h = botSection(f.s); if(h) liens.push({el:h, lib:"Lire « "+h.textContent.replace(/\s+/g," ").trim()+" »"});
    pass = f.seul ? [] : pass.filter(function(p){ return !h || p.b.titre!==h.textContent.replace(/\s+/g," ").trim(); }).slice(0,1);
    if(pass.length && pass[0].s>4 && (pass[0].m>=2 || pass[0].s>8)) html += "<p class='botPlus'>Pour aller plus loin :</p>";   // passage de complément : au moins deux mots de la question
    else pass = [];
  }
  else if(!pass.length || pass[0].s<2.5){
    var pr = botProches(q,3);
    botMsg(pr.length ? "Je n'ai pas de réponse précise. Peut-être l'une de ces questions :"+botPuces(pr)
                     : "Je n'ai rien trouvé de précis dans la méthodologie. Essayez avec d'autres mots (par exemple «\u00a0prévision\u00a0», «\u00a0krigeage\u00a0», «\u00a0sources\u00a0»), ou choisissez une question :"+botPuces(BOT_EXEMPLES));
    return;
  }
  else html += "<p>Voici ce que dit la méthodologie :</p>";
  pass.forEach(function(p){
    html += "<blockquote><b>"+esc(p.b.titre)+"</b><br>"+botExtrait(p.b,q)+"</blockquote>";
    liens.push({el:p.b.el, lib:"Ouvrir ce passage"});
  });
  var vois = f && !f.seul && !f.soc ? ((BOT.faq.filter(function(e){ return e.f===f; })[0]||{}).voisins||[]) : [];
  if(!f){ var pr2 = botProches(q,2); if(pr2.length) vois = pr2; }
  var d = botMsg(html+liens.map(function(l,i){ return "<button type='button' class='botLien' data-i='"+i+"'>"+esc(l.lib)+" ↗</button>"; }).join("")+
    (vois.length ? "<p class='botPlus'>Questions proches :</p>"+botPuces(vois) : ""));
  d.querySelectorAll(".botLien").forEach(function(b){ b.addEventListener("click",function(){ botOuvrir(liens[+b.dataset.i].el); }); });
}
function botPanneau(on){
  var p = document.getElementById("botPanneau"), bu = document.getElementById("botBulle");
  p.hidden = !on; if(bu) bu.hidden = true; document.getElementById("bot").classList.toggle("ouvert",on);   // au-dessus des barres du bas
  document.getElementById("botAvatar").setAttribute("aria-expanded",on ? "true" : "false");
  if(on){
    if(!BOT.pret){ BOT.pret = true;
      botMsg("<p>Bonjour ! Je suis l'assistant de Quel Air. Posez-moi une question sur la carte, ses données ou ses calculs : je réponds à partir de la méthodologie, et je vous indique le passage à lire.</p>"+botPuces(BOT_EXEMPLES)); }
    setTimeout(function(){ document.getElementById("botQ").focus(); },30);
  }
}
function botFermeAujourdhui(){ try{ return localStorage.getItem("iatmo-bot-bulle")===parisDate(0); }catch(e){ return false; } }
(function(){
  var bot = document.getElementById("bot"); if(!bot) return;
  var tete = document.getElementById("botTete"); if(tete) tete.src = document.querySelector("#botAvatar img").src;   // même image, une seule fois dans la page
  var t0 = Date.now();
  (function guetter(){                                                           // 5 s après l'ouverture, une fois le chargement terminé
    if(Date.now()-t0<5000 || (CH && CH.actif) || document.getElementById("accueil").classList.contains("on")){ setTimeout(guetter,1000); return; }   // pas pendant la présentation
    bot.hidden = false;
    var bu = document.getElementById("botBulle");
    if(bu && !MOBILE && !botFermeAujourdhui() && document.getElementById("botPanneau").hidden) bu.hidden = false;
  })();
  document.getElementById("botAvatar").addEventListener("click",function(){ botPanneau(document.getElementById("botPanneau").hidden); });
  document.getElementById("botBulleTexte").addEventListener("click",function(){ botPanneau(true); });
  document.getElementById("botBulleX").addEventListener("click",function(e){
    e.stopPropagation(); document.getElementById("botBulle").hidden = true;
    try{ localStorage.setItem("iatmo-bot-bulle",parisDate(0)); }catch(er){}
  });
  document.getElementById("botX").addEventListener("click",function(){ botPanneau(false); document.getElementById("botAvatar").focus(); });
  document.getElementById("botForm").addEventListener("submit",function(e){ e.preventDefault(); var i = document.getElementById("botQ"); botRepondre(i.value); i.value = ""; });
  document.getElementById("botFil").addEventListener("click",function(e){ var b = e.target.closest(".botPuce"); if(b) botRepondre(b.textContent); });
  document.getElementById("botPanneau").addEventListener("keydown",function(e){ if(e.key==="Escape"){ e.stopPropagation(); botPanneau(false); document.getElementById("botAvatar").focus(); } });
})();
prechargement();
