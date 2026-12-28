/* src/js/calcul/dates.js */
/* ================= Calcul : dates et heures =================
   Trois écritures : jour « AAAA-MM-JJ », clé d'heure « AAAA/MM/JJ HH » (heure de Paris), instant (millisecondes, temps universel).
   Même règle que js/calcul/indice.js : rien n'est lu dans la page ; l'heure qu'il est arrive en paramètre. */
function jourParis(instant,n){                     // jour de Paris à cet instant, décalé de n jours
  var p = new Intl.DateTimeFormat("fr-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit"}).format(instant);
  return plusJours(p,n);
}
function heureDeParis(instant){ var h = parseInt(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",hour:"2-digit",hourCycle:"h23"}).format(instant),10); return isNaN(h) ? 0 : h%24; }
function plusJours(iso,n){ var a = iso.split("-"); return new Date(Date.UTC(+a[0],+a[1]-1,+a[2]+n)).toISOString().slice(0,10); }
function frDate(iso){ var a = iso.split("-"); return a[2]+"/"+a[1]+"/"+a[0]; }
function jourCourt(j){ return new Date(j+"T12:00:00Z").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric",month:"numeric",timeZone:"UTC"}); }
function jourLong(j){ return new Date(j+"T12:00:00Z").toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}); }
/* Heures des fichiers du LCSQA (confirmé par le LCSQA le 18/11/2026) : temps universel en métropole, heure locale dans les DROM
   (sans heure d'été). Toutes les heures sont converties à la lecture en heure de Paris, clé « AAAA/MM/JJ HH ». */
var FMT_PARIS = new Intl.DateTimeFormat("fr-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}), CLES_PARIS = new Map();
function decalageOrg(org){
  var o = String(org||"").toUpperCase();
  return /MADININAIR|GWAD/.test(o) ? -4 : /GUYANE/.test(o) ? -3 : /R[EÉ]UNION/.test(o) ? 4 : /MAYOTTE|HAWA/.test(o) ? 3 : 0;
}
function cleParis(deb,dec){
  var k = deb.slice(0,13)+"|"+dec, c = CLES_PARIS.get(k); if(c) return c;
  var m = /^(\d{4})[\/-](\d{2})[\/-](\d{2})[ T](\d{2})/.exec(deb); if(!m) return deb.slice(0,13);
  var t = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4])-dec*36e5, pa = {};
  FMT_PARIS.formatToParts(new Date(t)).forEach(function(x){ pa[x.type] = x.value; });
  c = pa.year+"/"+pa.month+"/"+pa.day+" "+pa.hour; CLES_PARIS.set(k,c); return c;
}
function cleTU(hk){                                // clé de Paris « AAAA/MM/JJ HH » → instant TU (ms)
  var m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2})/.exec(hk||""); if(!m) return NaN;
  var b = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]), t = b;
  for(var k=0;k<2;k++){ var c = cleParis(new Date(t).toISOString().slice(0,13).replace("T"," "),0); t -= Date.UTC(+c.slice(0,4),+c.slice(5,7)-1,+c.slice(8,10),+c.slice(11,13))-b; }
  return t;
}
function hkDecale(hk,d){                           // clé d'heure « AAAA/MM/JJ HH » décalée de d heures
  var x = new Date(Date.UTC(+hk.slice(0,4),+hk.slice(5,7)-1,+hk.slice(8,10),+hk.slice(11,13)+d)), z = function(n){ return (n<10 ? "0" : "")+n; };
  return x.getUTCFullYear()+hk.charAt(4)+z(x.getUTCMonth()+1)+hk.charAt(4)+z(x.getUTCDate())+" "+z(x.getUTCHours());
}
var DEC_DROM = {"971":-4,"972":-4,"973":-3,"974":4,"976":3};                    // décalage de l'heure locale des DROM sur le temps universel
// Heure locale d'un territoire d'outre-mer pour une clé horaire de Paris : passage par le temps universel
function heureLocaleTxt(hk,dom){
  var dec = DEC_DROM[dom], t = cleTU(hk); if(dec==null || isNaN(t)) return "";
  var l = new Date(t+dec*36e5); return l.getUTCHours()+" h"+(l.getUTCDate()!==+hk.slice(8,10) ? " le "+String(l.getUTCDate()).padStart(2,"0")+"/"+String(l.getUTCMonth()+1).padStart(2,"0") : "");
}

