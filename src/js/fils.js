/* src/js/fils.js */
/* ================= Calcul en arrière-plan (Web Workers, depuis le 14 décembre 2026) =================
   Les deux calculs lourds du krigeage partent dans des fils d'exécution séparés, pour que la page ne se fige pas : l'ajustement des
   modèles (variogramme et validation croisée de Dubrule) et les valeurs aux nœuds de la grille ou aux mailles de population. Les fils
   reçoivent le code même de la page (js/calcul/krigeage.js en entier, puis les fonctions de dérive et geoVal) : les résultats sont
   identiques au bit près. geoModel reste le chef d'orchestre : appelé en mode « collecte », il note l'ajustement qui lui manque au lieu
   de le faire ; les ajustements notés sont calculés en parallèle et gardés, puis geoModel est rejoué (trois tours au plus : stations qui
   mesurent, stations fictives ajoutées, dérive Prev'air). Sans Web Worker (ou avec ?fils=0 dans l'adresse), ou en cas d'erreur d'un
   fil, tout est calculé comme avant, dans la page. */
var KM = {cache:new Map(), collecte:null, MIN:30}, KM_MANQUE = {manque:true}, KM_F = new Float64Array(1), KM_U = new Uint32Array(KM_F.buffer);
function kmCle(xs,ys,zs,opt){                                                   // empreinte de 64 bits des données d'un ajustement
  var h1 = -2128831035, h2 = -1756908916, n = zs.length, i;
  function a(v){ KM_F[0] = v; var lo = KM_U[0], hi = KM_U[1];
    h1 = Math.imul(h1^lo,16777619); h1 = Math.imul(h1^hi,16777619);
    h2 = Math.imul(h2^lo,1540483477); h2 ^= h2>>>15; h2 = Math.imul(h2^hi,1540483477); h2 ^= h2>>>13; }
  a(n); for(i=0;i<n;i++){ a(xs[i]); a(ys[i]); a(zs[i]); }
  opt = opt||{}; a(opt.valider ? 1 : 0); a(opt.reel ? opt.reel.length : -1); if(opt.reel) for(i=0;i<opt.reel.length;i++) a(opt.reel[i] ? 1 : 0);
  if(opt.vg){ a(opt.vg.sill); a(opt.vg.range); a(opt.vg.nug); a(opt.vg.v); } else a(-1);
  if(opt.pep){ a(-3); for(i=0;i<opt.pep.length;i++) a(opt.pep[i]); }
  if(opt.zc){ a(-5); for(i=0;i<opt.zc.length;i++) a(opt.zc[i]); }
  if(opt.vgc) (opt.vgc.cands || [opt.vgc]).forEach(function(v){ a(-4); a(v.sill); a(v.range); a(v.nug); });
  return (h1>>>0).toString(36)+"."+(h2>>>0).toString(36);
}
function kmMeme(e,xs,ys,zs){ var n = zs.length, i; if(e.zs.length!==n) return false; for(i=0;i<n;i++) if(e.xs[i]!==xs[i] || e.ys[i]!==ys[i] || e.zs[i]!==zs[i]) return false; return true; }
// Ajustement d'un modèle : déjà calculé par un fil (même empreinte, mêmes données), noté en mode collecte, ou calculé ici
function krigeModel(xs,ys,zs,opt){
  if(KM.cache.size || KM.collecte){
    var c = kmCle(xs,ys,zs,opt), e = KM.cache.get(c);
    if(e && kmMeme(e,xs,ys,zs)) return e.vus++ ? Object.assign({},e.r) : e.r;     // copie pour un second modèle aux mêmes données
    if(KM.collecte && opt && opt.valider && zs.length>=KM.MIN){ KM.collecte.push({cle:c,xs:xs,ys:ys,zs:zs,opt:opt}); throw KM_MANQUE; }
  }
  return krigeModel0(xs,ys,zs,opt);
}
var KW = {fils:[], file:[], seq:0, ok:null, nb:0}, KW_ANNULE = {annule:true}, KW_CAP = {cad:3, spec:8, prev:12}, KW_IDS = new WeakMap();
function kwFil(){                                                                // code exécuté dans chaque fil
  self.onmessage = function(ev){
    var m = ev.data, p, k;
    if(m.type==="res"){ RES[m.genre].set(m.id,m.d); return; }
    if(m.type==="oublie"){ RES[m.genre].delete(m.id); return; }
    if(m.type==="relief"){ RELIEF = m.d; return; }
    try{
      if(m.type==="km"){
        var r = krigeModel0(m.xs,m.ys,m.zs,m.opt), tr = [];
        if(r){ r.xs = null; r.ys = null; if(r.simple) r.zs = null;
          ["w","L","u","e","Q","q"].forEach(function(c){ var b = r[c] && r[c].buffer; if(b && tr.indexOf(b)<0) tr.push(b); }); }
        self.postMessage({id:m.id, r:r}, tr); return;
      }
      if(m.type==="val"){
        var cad = RES.cad.get(m.cad), sp = RES.spec.get(m.spec), n = m.o1-m.o0, out = [null,null,null,null,null], has = [false,false,false,false,false], tr2 = [];
        if(!cad || !sp) throw new Error("ressource absente");
        PREV = {}; for(p in m.prev) PREV[p] = RES.prev.get(m.prev[p]);
        for(var o=m.o0;o<m.o1;o++){
          var d = cad.dc[o]; if(d<0) continue; var dm = cad.noms[d];
          for(k=0;k<m.pl.length;k++){
            p = m.pl[k]; var gm = sp[p] && sp[p][dm]; if(!gm) continue;
            if(!out[p]) out[p] = m.f64 ? new Float64Array(n).fill(NaN) : new Float32Array(n);
            var v = geoVal(gm,p,cad.X[o],cad.Y[o],cad.LO[o],cad.LA[o]);
            out[p][o-m.o0] = (m.f64 && v==null) ? NaN : v; has[p] = true;
          }
        }
        out.forEach(function(a){ if(a) tr2.push(a.buffer); });
        self.postMessage({id:m.id, out:out, has:has}, tr2); return;
      }
      throw new Error("message inconnu");
    }catch(e){ self.postMessage({id:m.id, err:String(e && e.message || e)}); }
  };
}
function kwDispo(){
  if(KW.ok!==null) return KW.ok;
  KW.ok = false;
  try{
    if(typeof Worker==="undefined" || typeof Blob==="undefined" || typeof URL==="undefined" || /[?&]fils=0(&|$)/.test(location.search)) return false;
    var src = '"use strict";\nvar KRIG = ('+String(calculKrigeage)+")(), "+Object.keys(KRIG).map(function(k){ return k+" = KRIG."+k; }).join(", ")+";\n"+   // krigeage : le même texte que la page
      [prevVal,urbVal,reliefVal,ventLog,driftExt,geoVal].map(String).join("\n")+                                                                      // dérives
      "\nvar RES = {cad:new Map(), spec:new Map(), prev:new Map()}, PREV = {}, URB_SIG = "+URB_SIG+", URB_IX = null, URB_MEMO = new Map(), URB_PTS = "+JSON.stringify(urbPts())+", RELIEF = {ok:false}, REL_V = [0,0];\n("+String(kwFil)+")();\n";
    var url = URL.createObjectURL(new Blob([src],{type:"text/javascript"})), n = Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)-1));
    for(var i=0;i<n;i++){
      var f = {w:new Worker(url), libre:true, t:null, res:{cad:[], spec:[], prev:[]}};
      f.w.onmessage = kwRecu.bind(null,f); f.w.onerror = kwPanne; KW.fils.push(f);
    }
    KW.ok = true; KW.nb = n;
    if(RELIEF.ok) KW.fils.forEach(function(f){ f.w.postMessage({type:"relief", d:{ok:true, a:RELIEF.a, b:RELIEF.b}}); });
  }catch(e){ kwPanne(e); }
  return KW.ok;
}
function kwPanne(e){                                                             // un fil en erreur : retour au calcul dans la page
  if(window.console) console.warn("calcul en arrière-plan abandonné :",e && (e.message||e));
  KW.ok = false;
  var t = KW.file.slice(); KW.file = [];
  KW.fils.forEach(function(f){ try{ f.w.terminate(); }catch(x){} if(f.t) t.push(f.t); f.t = null; });
  KW.fils = []; t.forEach(function(x){ x.rej(new Error("calcul en arrière-plan indisponible")); });
}
function kwTache(msg,prio,res,groupe){
  return new Promise(function(ok,rej){
    if(!KW.ok){ rej(new Error("calcul en arrière-plan indisponible")); return; }
    KW.file.push({msg:msg, prio:prio||0, res:res||[], groupe:groupe||"", ok:ok, rej:rej, seq:++KW.seq});
    KW.file.sort(function(a,b){ return a.prio-b.prio || a.seq-b.seq; });
    kwDistribuer();
  });
}
function kwAnnuler(groupe){                                                      // tâches pas encore parties d'un groupe
  KW.file = KW.file.filter(function(t){ if(t.groupe!==groupe) return true; t.rej(KW_ANNULE); return false; });
}
function kwDistribuer(){
  KW.fils.forEach(function(f){
    if(!f.libre || !KW.file.length) return;
    var t = KW.file.shift();
    t.res.forEach(function(r){ kwRessource(f,r); });
    t.msg.id = t.seq; f.libre = false; f.t = t; f.w.postMessage(t.msg);
  });
}
function kwRessource(f,r){                                                       // données envoyées une fois par fil (cadre, modèles, Prev'air)
  var l = f.res[r.genre], i = l.indexOf(r.id);
  if(i>=0){ l.splice(i,1); l.push(r.id); return; }
  f.w.postMessage({type:"res", genre:r.genre, id:r.id, d:r.d}); l.push(r.id);
  while(l.length>KW_CAP[r.genre]) f.w.postMessage({type:"oublie", genre:r.genre, id:l.shift()});
}
function kwRecu(f,ev){
  var m = ev.data, t = f.t; f.t = null; f.libre = true;
  if(t){ if(m.err) t.rej(new Error(m.err)); else t.ok(m); }
  kwDistribuer();
}
