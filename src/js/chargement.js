/* src/js/chargement.js */
/* ================= Barre de chargement à l'ouverture : carte, puis Prev'air ================= */
var CH = {actif:true, t0:Date.now(), etapes:[{cle:"carte",lib:"Chargement du fond de carte de l'IGN…",f:0,etat:"cours"},{cle:"prev",lib:"Chargement de Prev'air…",f:0,etat:"attente"}]};
function chMaj(cle,f,etat){
  if(!CH.actif) return;
  CH.etapes.forEach(function(e){ if(e.cle!==cle) return; if(f!=null) e.f = Math.max(e.f,Math.min(1,f)); if(etat) e.etat = etat; });
  var el = document.getElementById("chargeur"); if(!el) return;
  if(etat && etat!=="attente"){ var ml = el.querySelector(".ch-lent"); if(ml) ml.textContent = ""; }          // étape suivante : message de lenteur effacé
  var cours = CH.etapes.filter(function(e){ return e.etat==="cours"; })[0], tot = 0;
  CH.etapes.forEach(function(e){ tot += (e.etat==="fini" || e.etat==="echec") ? 1 : e.f; });
  if(cours) el.querySelector(".ch-titre").textContent = cours.lib+(cours.det ? " "+cours.det : "");
  el.querySelector(".ch-barre i").style.width = Math.round(100*tot/CH.etapes.length)+"%";
  el.querySelector(".ch-etapes").innerHTML = CH.etapes.map(function(e){
    var lib = e.cle==="carte" ? "Fond de carte" : "Prévisions Prev'air";
    return "<span class='"+e.etat+"'>"+(e.etat==="fini" ? "✓ " : e.etat==="echec" ? "✗ " : "")+lib+"</span>"; }).join("");
  if(CH.etapes.every(function(e){ return e.etat==="fini" || e.etat==="echec"; })){
    CH.actif = false; el.classList.add("termine");
    var ko = CH.etapes.filter(function(e){ return e.etat==="echec"; });
    el.querySelector(".ch-titre").textContent = ko.length ? "Chargement terminé, avec "+(ko.length>1 ? ko.length+" sources non lues" : (ko[0].cle==="carte" ? "le fond de carte" : "Prev'air")+" non lu") : "Chargement terminé";
    setTimeout(function(){ el.classList.add("fin"); setTimeout(function(){ el.style.display = "none"; },450); },CH.etapes.some(function(e){ return e.etat==="echec"; }) ? 1600 : 500);
  }
}
(function(){
  var el = document.getElementById("chargeur"); if(el){ el.style.display = "block"; chMaj("carte",0.1); }
  state.dates = [parisDate(0),parisDate(1)];
  // Lenteurs : message sous la barre, pour savoir quelle étape attend
  var lent = function(){ if(!CH.actif || !el) return; var c = CH.etapes.filter(function(e){ return e.etat==="cours"; })[0], s = Math.round((Date.now()-CH.t0)/1000), m = el.querySelector(".ch-lent");
    if(!m){ m = document.createElement("div"); m.className = "ch-lent"; el.appendChild(m); }
    m.textContent = !c ? "" : c.cle==="carte" ? "Fond de carte toujours attendu après "+s+" s : réseau lent, serveurs de l'IGN injoignables ou accélération graphique (WebGL) refusée par le navigateur."
      : "";
    setTimeout(lent,5000); };
  setTimeout(lent,15000);
  setTimeout(function(){ if(CH.actif){ CH.etapes.forEach(function(e){ if(e.etat!=="fini") e.etat = "echec"; }); chMaj("prev"); } },120000);   // garde-fou
  // Erreur de la page pendant le chargement : affichée dans l'encadré (utile sur téléphone, sans console)
  window.addEventListener("error",function(ev){ if(!CH.actif || !el) return; var m = el.querySelector(".ch-err"); if(!m){ m = document.createElement("div"); m.className = "ch-err"; el.appendChild(m); }
    m.textContent = "Erreur de la page : "+((ev && ev.message) || "inconnue")+(ev && ev.lineno ? " (ligne "+ev.lineno+")" : ""); });
})();
function chPrev(){ chMaj("prev",0,"cours"); prevAuto(function(f){ chMaj("prev",f); }).then(function(ok){ chMaj("prev",1,ok ? "fini" : "echec"); }); }

