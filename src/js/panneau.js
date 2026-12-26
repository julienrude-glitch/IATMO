/* src/js/panneau.js */
/* Rubriques repliables du panneau (depuis le 14 décembre) : Options, Rejouer une journée (22/12), Mes lieux, Mon trajet, Télécharger la grille (22/12,
   fermée par défaut), Aller à, Outre-mer ; ouvertes par défaut, état gardé par le navigateur */
function plisInit(){
  var et = {}; try{ et = JSON.parse(localStorage.getItem("qa_rubriques")||"{}")||{}; }catch(e){}
  document.querySelectorAll("#side h2.pli").forEach(function(h){
    var k = h.getAttribute("data-pli"), b = h.querySelector("button"), c = b && document.getElementById(b.getAttribute("aria-controls")); if(!c) return;
    var regler = function(ouvert){ c.classList.toggle("replie",!ouvert); b.setAttribute("aria-expanded",String(ouvert)); h.classList.toggle("ferme",!ouvert); };
    regler(et[k]!==undefined ? et[k]!==false : h.getAttribute("data-defaut")!=="ferme");      // « Télécharger la grille » : fermée par défaut
    b.addEventListener("click",function(){
      var ouvert = c.classList.contains("replie"); regler(ouvert); et[k] = ouvert;
      try{ localStorage.setItem("qa_rubriques",JSON.stringify(et)); }catch(e){}
    });
  });
}
/* Carte intégrable (depuis le 14 décembre) : ?integre=1 masque le panneau, les vignettes des DROM, le bandeau et l'assistant ; un
   cartouche rappelle l'heure, la légende et les sources, avec un lien vers la carte complète. Lieu, zoom, polluant et grille viennent
   de l'adresse (#p=…&z=…&c=…) ; l'heure est toujours la dernière disponible, relue toutes les 10 minutes. Le code d'intégration se
   prépare dans la page complète ouverte avec ?integration (encart en bas du panneau). */
function integreMaj(){
  var el = document.getElementById("integre");
  if(!el){
    el = document.createElement("div"); el.id = "integre"; el.className = "panel";
    el.innerHTML = '<div class="i1"><span class="brand">Quel <span>Air</span></span><span id="integreEtat">Chargement…</span></div><div class="ileg"></div>'+
      '<div class="i2"><span>Données LCSQA, Ineris, IGN</span><a id="integreLien" href="#" target="_blank" rel="noopener">Carte complète ↗</a></div>';
    document.body.appendChild(el);
    var a = el.querySelector("#integreLien");
    a.addEventListener("click",function(){ a.href = location.href.split(/[?#]/)[0]+"#"+adresseParams(map.getCenter(),map.getZoom(),true).join("&"); });
    var etroit = function(){ document.body.classList.toggle("etroit",window.innerWidth<360 || window.innerHeight<300); };
    window.addEventListener("resize",etroit); etroit();
  }
  var hk = geoHour(), pol = state.pol==="idx" ? "Indice" : POL[+state.pol][1];
  el.querySelector("#integreEtat").textContent = GEO.sim ? "stations fictives (mesures non lues)" : !hk ? "lecture des mesures…" :
    pol+" · "+(estPrev(hk) ? "prévision, " : "mesures, ")+geoHeureTxt(hk);
  el.querySelector(".ileg").innerHTML = Object.keys(CLASSES).map(function(k){ return '<span><i style="background:'+CLASSES[k].col+'"></i>'+COURTS[k]+'</span>'; }).join("");
}
// Encart « Intégrer cette vue dans un site » de la page complète, affiché avec ?integration : code de l'iframe pour la vue affichée
var INTEGRATION = !INTEGRE && /[?&]integration(=|&|$)/.test(location.search);
function integrerCode(){
  if(!INTEGRATION || typeof map==="undefined") return;
  var box = document.getElementById("integrerBox"); if(!box) return;
  box.hidden = false;
  var fixe = document.getElementById("integrerFixe").checked, base = location.href.split(/[?#]/)[0];
  var url = base+"?integre=1"+(fixe ? "&fixe=1" : "")+"#"+adresseParams(map.getCenter(),map.getZoom(),true).join("&");
  document.getElementById("integrerCode").value = '<iframe src="'+url.replace(/&/g,"&amp;")+'" width="100%" height="480" style="border:0;border-radius:8px;max-width:100%" loading="lazy" title="Quel Air : qualité de l\'air" allow="web-share; clipboard-write"></iframe>';
  document.getElementById("integrerVoir").href = url;
}
function classe2020(p,v){ var c=1, g=GRILLE_2020[p]; while(c<6 && v>g[c-1]) c++; return c; }
function classeAEE(p,v){ var c=1, g=GRILLE_AEE[p]; while(c<6 && v>g[c-1]) c++; return c; }
/* Grille de Quel Air : grille européenne de l'AEE de 2020 par défaut ; grille révisée en 2025 avec l'option « Bornes 2025 de l'AEE » */
function grilleIATMO(){ return state.g25 ? GRILLE_AEE : GRILLE_2020; }
function classeG(p,v){ var c=1, g=grilleIATMO()[p]; while(c<6 && v>g[c-1]) c++; return c; }

