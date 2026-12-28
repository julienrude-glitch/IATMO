/* src/js/calcul/indice.js */
/* ================= Calcul : indice et classes =================
   Les morceaux du dossier js/calcul/ ne lisent ni l'écran, ni le réseau, ni l'état de la page (GEO, state…) : tout arrive en paramètre.
   Ils se testent donc sans ouvrir la page (tests/test_calcul_isole.py).
   bornes : bornes hautes des classes 1 à 5 d'un polluant, en µg/m³ ; une valeur égale à la borne reste dans la classe basse. */
function classeSelon(bornes,v){ var c = 1; while(c<6 && v>bornes[c-1]) c++; return c; }
// Indice : pire classe des polluants (0 : polluant absent), et premier polluant qui l'atteint, dans l'ordre de POL (-1 : aucun)
function indicePire(subs){ var q = 0, domp = -1; for(var p=0;p<subs.length;p++) if(subs[p]>q){ q = subs[p]; domp = p; } return {q:q, domp:domp}; }
// Probabilité que la vraie valeur soit dans la classe q, pour une estimation v d'écart-type σ (erreur supposée gaussienne)
function phi(x){ var t = 1/(1+0.2316419*Math.abs(x)), d = 0.3989423*Math.exp(-x*x/2), pr = d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274)))); return x>0 ? 1-pr : pr; }
function lapl(x){ return x<0 ? 0.5*Math.exp(Math.SQRT2*x) : 1-0.5*Math.exp(-Math.SQRT2*x); }   // loi de Laplace d'écart-type 1
function probSelon(bornes,q,v,sg,loi){             // loi : "L" (Laplace, queues plus épaisses) ou gaussienne par défaut
  if(!(sg>0)) return 1;
  var lo = q>1 ? bornes[q-2] : null, hi = q<6 ? bornes[q-1] : null, F = loi==="L" ? lapl : phi;
  return (hi==null ? 1 : F((hi-v)/sg))-(lo==null ? 0 : F((lo-v)/sg));
}

