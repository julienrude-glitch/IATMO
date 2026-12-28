/* src/js/calcul/atypiques.js */
/* ================= Calcul : valeurs atypiques et pics isolés =================
   Même règle que js/calcul/indice.js : rien n'est lu dans la page. S : réglages (ATYP dans js/mesures.js, tirés de
   src/donnees/reglages.json), listes dans l'ordre NO₂, O₃, PM₁₀, PM₂,₅, SO₂ ; p : numéro du polluant.

   Test des voisins, à chaque heure.
   Une mesure de fond est écartée de la carte (krigeage, population exposée, prévision affichée) quand elle dépasse nettement
   celles des stations de fond voisines du même polluant : au moins 3 voisines ayant une valeur à cette heure, à moins de 150 km
   et sur le même territoire (les 20 plus proches au plus), écart à leur médiane supérieur à D et rapport
   (valeur + 5) / (médiane + 5) supérieur à F. Moins de 3 voisines : seul un plafond de vraisemblance s'applique.
   Seuils calés sur l'archive temps réel du 21 octobre au 8 décembre 2026 (40 valeurs écartées sur 914 000, dont les PM₁₀
   de Bastia Montesoro à 2 748 µg/m³ et l'ozone de Robert Bourg à 318 µg/m³), puis vérifiés sur 2023-2025 : aucune valeur
   d'ozone écartée en trois ans, 0,000 4 à 0,005 % des valeurs horaires pour les autres polluants. Le test ne juge pas la
   mesure fausse : une source très locale (feu, chantier, panache industriel) peut aussi l'expliquer ; elle n'est simplement
   pas représentative du fond. La valeur reste dans la fiche de la station, signalée comme écartée. */
function mediane(a){ a.sort(function(x,y){ return x-y; }); var n = a.length, m = n>>1; return n%2 ? a[m] : (a[m-1]+a[m])/2; }   // trie a
function valeurAtypique(S,p,v,vals){               // {v, med, n} si v est atypique face aux valeurs des voisines, sinon null
  if(vals.length>=S.NMIN){ var med = mediane(vals); return v-med>S.D[p] && (v+S.C)/(med+S.C)>S.F[p] ? {v:v,med:med,n:vals.length} : null; }
  return v>S.PLAF[p] ? {v:v,med:null,n:vals.length} : null;
}
/* Pic isolé d'une heure : mesure de fond au moins 3 fois plus forte que l'heure d'avant et l'heure d'après (les deux connues) et au moins
   2 fois la médiane des stations voisines, avec un écart d'au moins S.PIC.T µg/m³ aux deux (NO₂, O₃, PM₁₀ : 40 ; PM₂,₅ : 25 ; SO₂ non testé).
   Archive temps réel du 21 octobre au 23 décembre 2026 : 56 valeurs (0,9 par jour, surtout des PM₁₀) que le test des voisins laissait
   passer ; à moins de 50 km, elles relevaient la carte de 7 µg/m³ en moyenne (41 au plus) pendant l'heure du pic, et leur retrait divise
   par deux l'erreur aux stations voisines à cette heure (14 → 7 µg/m³). La dernière heure n'est pas testée, faute d'heure suivante : sans
   elle, deux valeurs signalées sur trois ne sont pas des pics d'une heure. */
function picIsole(S,p,v,vp,vn,vals){               // vp, vn : valeurs de l'heure d'avant et d'après ; {v, med, n, pic} si v est un pic isolé, sinon null
  var P = S.PIC; if(!P.T[p] || vp==null || vn==null || vals.length<S.NMIN) return null;
  var b = Math.max(vp,vn); if(!(v-b>P.T[p] && v>P.F*b)) return null;
  var med = mediane(vals); return v-med>P.T[p] && v>P.FV*med ? {v:v,med:med,n:vals.length,pic:b} : null;
}
// Les deux tests à la suite ; pic isolé cherché en métropole seulement
function valeurEcartee(S,p,v,dom,vp,vn,vals){ return valeurAtypique(S,p,v,vals) || (dom==="metro" ? picIsole(S,p,v,vp,vn,vals) : null); }
function voisines(S,list,s){                       // indices des voisines de s dans list : même territoire, à S.R km au plus, les S.K plus proches
  var d = [];
  for(var j=0;j<list.length;j++){ var t = list[j]; if(t===s || t.code===s.code || t.dom!==s.dom) continue; var dx = s.x-t.x, dy = s.y-t.y, dd = Math.sqrt(dx*dx+dy*dy); if(dd<=S.R) d.push([dd,j]); }
  d.sort(function(a,b){ return a[0]-b[0]; }); return Array.from(d.slice(0,S.K),function(x){ return x[1]; });
}
// Marque les valeurs atypiques de list aux heures données : retirées de s.h, gardées dans s.at[heure][polluant] ; renvoie leur nombre
function marquerAtypiques(S,list,hours){
  var N = list.length, vois = Array.from(list,function(s){ return voisines(S,list,s); }), n = 0;
  hours.forEach(function(hk){
    var hkA = hkDecale(hk,-1), hkS = hkDecale(hk,1);
    for(var p=0;p<5;p++){
      var marques = [];                             // décisions prises sur les valeurs d'origine, puis appliquées
      for(var i=0;i<N;i++){
        var o = list[i].h[hk]; if(!o || o[p]==null) continue;
        var vals = []; vois[i].forEach(function(k){ var q = list[k].h[hk]; if(q && q[p]!=null) vals.push(q[p]); });
        var oa = list[i].h[hkA], os = list[i].h[hkS], r = valeurEcartee(S,p,o[p],list[i].dom,oa ? oa[p] : null,os ? os[p] : null,vals);
        if(r) marques.push([i,r]);
      }
      marques.forEach(function(m){ var s = list[m[0]], at = s.at || (s.at = {}); (at[hk] || (at[hk] = []))[p] = m[1]; s.h[hk][p] = null; n++; });
    }
  });
  return n;
}

