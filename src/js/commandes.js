/* src/js/commandes.js */
/* ---------- Version smartphone : barre du haut et volet de réglages ---------- */
function tiroir(on){ document.getElementById("side").classList.toggle("open",on); }
if(MOBILE){
  var ms = document.getElementById("msearch");
  ms.appendChild(document.getElementById("searchRow")); ms.appendChild(document.getElementById("results"));
  document.getElementById("mopen").addEventListener("click",function(){ tiroir(true); });
  document.getElementById("mclose").addEventListener("click",function(){ tiroir(false); });
  map.on("click",function(){ tiroir(false); });
  document.getElementById("go").addEventListener("click",function(e){ if(e.target.tagName==="BUTTON") tiroir(false); });
  document.getElementById("goDrom").addEventListener("click",function(e){ if(e.target.tagName==="BUTTON") tiroir(false); });
  ["accBtn","methBtn","perfBtn","srcBtn"].forEach(function(id){ document.getElementById(id).addEventListener("click",function(){ tiroir(false); }); });   // les fiches s'ouvrent en plein écran
  // Curseur horaire, lecture et vitesse de l'animation : sortis du tiroir, sur une barre au-dessus de la légende, pour voir la carte s'animer
  document.getElementById("mheure").appendChild(document.getElementById("hourRow"));
  var vo = document.getElementById("vueOrdi"); if(vo) vo.addEventListener("click",function(e){ e.preventDefault(); location.href = location.pathname+"?vue=ordinateur"+location.hash; });
}
else { var vm = document.getElementById("vueOrdi"); if(vm) vm.parentNode.style.display = "none"; }

/* ---------- Commandes ---------- */
buildLegend();
press("segDay","0"); press("segPol","idx");
plisInit();
if(INTEGRATION){
  document.getElementById("integrerFixe").addEventListener("change",integrerCode);
  document.getElementById("integrerCopier").addEventListener("click",function(){
    var t = document.getElementById("integrerCode"), b = this; t.focus(); t.select();
    var ok = function(){ b.textContent = "Code copié ✓"; setTimeout(function(){ b.textContent = "Copier le code"; },2500); };
    if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t.value).then(ok,function(){ try{ if(document.execCommand("copy")) ok(); }catch(e){} });
    else try{ if(document.execCommand("copy")) ok(); }catch(e){}
  });                                                                            // le code s'écrit avec l'adresse de la page (majAdresse), une fois la carte prête
}
seg("segDay",function(v){ selectDay(+v); });
seg("segPol",function(v){ state.pol = v; refresh(); legPtsMaj(); });
document.getElementById("panHide").addEventListener("click",function(){ document.body.classList.add("nopan"); });
document.getElementById("panShow").addEventListener("click",function(){ document.body.classList.remove("nopan"); });
(function(){                                                // largeur du panneau réglable à la poignée de son bord droit (ordinateur, depuis le 12/12/2026)
  var side = document.getElementById("side"), g = document.getElementById("sideGrip");
  if(!side || !g) return;
  if(MOBILE){ g.hidden = true;                                // téléphone : pas de poignée ; le bandeau se place sous la barre du haut (13/12/2026)
    var mb = document.getElementById("mbar");
    var caleMbar = function(){ var r = mb.getBoundingClientRect(); if(!r.height) return;
      var y = Math.ceil(r.bottom) + 6; document.documentElement.style.setProperty("--mbarB", y+"px"); PAD.top = y + 40; };
    if(mb){ caleMbar(); if(window.ResizeObserver) new ResizeObserver(caleMbar).observe(mb); window.addEventListener("resize", caleMbar); }
    return; }
  var DEF = 480, MINW = 360, cle = "qa_largeur_panneau", x0 = 0, w0 = 0, tire = false, courant = LARG_PAN, voulu = LARG_PAN, rafFrise = 0;
  function maxW(){ return Math.max(MINW, Math.min(720, Math.round(window.innerWidth*0.6))); }
  function caler(){ g.style.height = side.offsetHeight+"px"; }
  function regler(w, garder){
    voulu = Math.round(Math.max(MINW, Math.min(720, w))); w = Math.max(MINW, Math.min(maxW(), voulu));   // fenêtre étroite : largeur réduite, reprise ensuite
    courant = w; document.documentElement.style.setProperty("--sideW", w+"px"); PAD.left = w-6;
    document.body.classList.toggle("panEtroit", w<430);
    if(!rafFrise) rafFrise = requestAnimationFrame(function(){ rafFrise = 0;                 // la frise des heures et le bandeau suivent le bord du panneau
      if(typeof FRISE!=="undefined" && FRISE && FRISE.on) frisePlace();
      var b = document.getElementById("ia-banner"); if(b && b.style.display!=="none" && typeof bandeauAjuste==="function") bandeauAjuste(b); });
    g.setAttribute("aria-valuenow", w); g.setAttribute("aria-valuemin", MINW); g.setAttribute("aria-valuemax", maxW());
    if(garder){ try{ if(w===DEF) localStorage.removeItem(cle); else localStorage.setItem(cle, String(w)); }catch(e){} }
    caler(); return w;
  }
  regler(LARG_PAN, false);
  g.addEventListener("pointerdown", function(e){ if(e.button!==0) return; tire = true; x0 = e.clientX; w0 = courant;
    try{ g.setPointerCapture(e.pointerId); }catch(er){} document.body.classList.add("redim"); e.preventDefault(); });
  g.addEventListener("pointermove", function(e){ if(tire) regler(w0 + e.clientX - x0, false); });
  function fin(){ if(!tire) return; tire = false; document.body.classList.remove("redim"); regler(courant, true); }
  g.addEventListener("pointerup", fin); g.addEventListener("pointercancel", fin); g.addEventListener("lostpointercapture", fin);
  g.addEventListener("dblclick", function(){ regler(DEF, true); });
  g.addEventListener("keydown", function(e){
    var d = e.key==="ArrowLeft" ? -20 : e.key==="ArrowRight" ? 20 : 0;
    if(e.key==="Home"){ regler(DEF, true); e.preventDefault(); }
    else if(d){ regler(courant + (e.shiftKey ? 3*d : d), true); e.preventDefault(); }
  });
  window.addEventListener("resize", function(){ regler(voulu, false); });
  if(window.ResizeObserver) new ResizeObserver(caler).observe(side); else setInterval(caler, 1000);
})();

var curDeb = 0;
