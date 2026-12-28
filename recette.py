# Quel Air : recette automatique de la page, à chaque dépôt de index.html sur la branche principale
# (tâche .github/workflows/recette.yml ; à la racine du dépôt). Lance :  python3 recette.py
#
# 1. Charge la page déposée dans Chromium sans fenêtre (Playwright), avec les données du jour de la branche « donnees »,
#    lues une seule fois et servies à l'identique aux deux versions comparées.
# 2. Vérifie : aucune erreur JavaScript ; stations et carte calculées (pas de stations fictives) ; valeurs de la grille finies et
#    positives ; calcul des fils (Web Workers) identique au calcul de la page ; heure prévue, « Demain », « Après-demain »,
#    fiche d'une commune (métropole et Martinique), onglets Méthodologie et Évaluation ; affichage smartphone.
# 3. Compare à la version précédente de index.html (même heure, mêmes données) : part des nœuds de la grille qui changent de classe,
#    écart maximal, erreur station retirée (validation croisée) à l'heure affichée. Information seulement : un changement voulu
#    de méthode modifie la carte.
# Résultat : résumé dans l'onglet Actions (GITHUB_STEP_SUMMARY), captures d'écran en pièces jointes de la tâche ; la tâche échoue
# (courriel de GitHub à l'auteur du dépôt) si un contrôle bloquant échoue. Elle n'empêche pas la publication de la page.
# Essai hors de GitHub : CHROME=/chemin/vers/chrome python3 recette.py (dépôt git avec au moins deux versions de index.html).
import os, sys, json, math, shutil, pathlib, subprocess, threading, functools, http.server, socketserver, urllib.request, urllib.error, time

RACINE = pathlib.Path(__file__).resolve().parent
TRAVAIL = pathlib.Path(os.environ.get("RUNNER_TEMP", "/tmp")) / "recette"
SORTIE = pathlib.Path(os.environ.get("RECETTE_SORTIE", str(RACINE / "recette_sortie")))
RESUME = os.environ.get("GITHUB_STEP_SUMMARY")
CHROME = os.environ.get("CHROME") or None
ACCROCHE = "window.__iatmo = {"
FONCTIONS = ["geoModel", "geoVal", "geoHour", "domHour", "geoPopup", "updateGeo", "perfAgreger", "classeG", "estPrev", "staFiche"]
VARIABLES = ["GEO", "KW", "state", "CALH", "RELIEF", "AROME", "PREVH"]
BLOQUES = ("gc.zgo.at", "goatcounter.com", "accounts.google.com")          # mesure d'audience : jamais comptée par la recette
CACHE, VERROU = {}, threading.Lock()


def accrocher(html):
    """Insère window.__t (fonctions et variables internes) juste avant window.__iatmo ; chaque nom absent vaut null."""
    if ACCROCHE not in html: return html, False
    f = ", ".join("%s:(typeof %s!=='undefined' ? %s : null)" % (n, n, n) for n in FONCTIONS)
    v = ", ".join("%s:function(){ return typeof %s!=='undefined' ? %s : null; }" % (n, n, n) for n in VARIABLES)
    return html.replace(ACCROCHE, "window.__t={" + f + ", " + v + "};\n" + ACCROCHE, 1), True


def git(*a):
    return subprocess.run(["git", *a], cwd=RACINE, capture_output=True, text=True).stdout


def preparer():
    """Deux dossiers servis : la version déposée et la version précédente de index.html (mêmes autres fichiers)."""
    shutil.rmtree(TRAVAIL, ignore_errors=True)
    ign = shutil.ignore_patterns(".git", "recette_sortie", "*.pdf", "*.npz", "restauration")
    shutil.copytree(RACINE, TRAVAIL / "actuelle", ignore=ign)
    h, ok = accrocher((RACINE / "index.html").read_text(encoding="utf-8")); (TRAVAIL / "actuelle" / "index.html").write_text(h, encoding="utf-8")
    versions = git("log", "-n", "2", "--format=%H %cI", "--", "index.html").split("\n")
    versions = [v.split() for v in versions if v.strip()]
    prec = None
    if len(versions) >= 2:
        ancien = git("show", versions[1][0] + ":index.html")
        if ancien:
            shutil.copytree(TRAVAIL / "actuelle", TRAVAIL / "precedente")
            h2, _ = accrocher(ancien); (TRAVAIL / "precedente" / "index.html").write_text(h2, encoding="utf-8"); prec = versions[1]
    return ok, (versions[0] if versions else None), prec


class Silencieux(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def servir(dossier):
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Silencieux, directory=str(dossier)))
    srv.daemon_threads = True; threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def relais(route):
    """Données de la branche « donnees » : lues une fois, servies à l'identique aux deux versions."""
    u = route.request.url
    try:
        with VERROU:
            r = CACHE.get(u)
        if r is None:
            try:
                with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "quelair-recette"}), timeout=90) as x: r = (x.status, x.read())
            except urllib.error.HTTPError as e: r = (e.code, b"")
            with VERROU: CACHE[u] = r
        route.fulfill(status=r[0], body=r[1], headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/octet-stream"})
    except Exception:
        route.abort()


J_PRET = "(function(){ var G=__t.GEO(); return !!(G && G.grid && G.stations && G.stations.length && !G.sim && !G.busy && G.cadre); })()"
J_SOURCES = "(function(){ var C=__t.CALH(), R=__t.RELIEF(), A=__t.AROME(); return {calage:!!C, relief:!!(R && R.ok), arome:!!(A && A.ok)}; })()"
J_CALME = "(function(){ try{ var k = __iatmo.kw(); return !k.file && !k.occupes; }catch(e){ return true; } })()"


def attendre(pg, js, secondes, pas=1000):
    for _ in range(int(secondes * 1000 / pas)):
        pg.wait_for_timeout(pas)
        try: pg.evaluate("try{ __iatmo.map.triggerRepaint(); }catch(e){}")
        except Exception: pass
        try:
            if pg.evaluate(js): return True
        except Exception: pass
    return False


def stabiliser(pg):
    """Attend les données d'appoint (calage, relief, AROME), refait tous les modèles, puis attend la fin des calculs."""
    attendre(pg, "(function(){ var s=%s; return s.calage && s.relief && s.arome; })()" % J_SOURCES, 60)
    src = pg.evaluate(J_SOURCES)
    pg.evaluate("(function(){ var G=__t.GEO(); G.models={}; G.version++; G.key=''; __t.updateGeo(true); })()")
    pg.wait_for_timeout(1500); attendre(pg, J_PRET, 60); attendre(pg, J_CALME, 60); pg.wait_for_timeout(2500)
    return src


J_GRILLE = """(function(){ var T=__t, G=T.GEO(), g=G.grid, cad=G.cadre, hk=T.geoHour(), out={hk:hk, n:cad.X.length, C:[], cl:[], dom:[]};
  for(var p=0;p<5;p++){ var a=g.C[p]; out.C.push(a && a.length===cad.X.length ? Array.prototype.map.call(a,function(v){ return Math.round(v*100)/100; }) : null); }
  for(var p2=0;p2<5;p2++){ var b=out.C[p2]; out.cl.push(b ? b.map(function(v,o){ return cad.dom[o] ? T.classeG(p2,v) : 0; }) : null); }
  out.dom = Array.prototype.map.call(cad.dom,function(d){ return d||""; });
  return out; })()"""
J_FILS = """(function(){ var T=__t, G=T.GEO(), g=G.grid, cad=G.cadre, hk=g.hk||T.geoHour(), r=[];
  for(var p=0;p<5;p++){ var gm=T.geoModel(p,hk,'metro'), mx=0, n=0; if(!gm || !g.C[p] || g.C[p].length!==cad.X.length){ r.push(null); continue; }
    for(var o=0;o<cad.X.length;o+=5){ if(cad.dom[o]!=='metro') continue; var v=T.geoVal(gm,p,cad.X[o],cad.Y[o],cad.LO[o],cad.LA[o]); if(v==null) continue; mx=Math.max(mx,Math.abs(v-g.C[p][o])); n++; }
    r.push({noeuds:n, ecart:mx}); }
  return {kw:!!(T.KW() && T.KW().ok), pol:r}; })()"""
J_LOO = """(function(){ var T=__t, hk=T.geoHour(); if(!T.perfAgreger) return null; try{ var R=T.perfAgreger([hk],[0,1,2,3]);
  return R.pol.map(function(x){ return x ? {rmse:x.rmse, biais:x.biais, n:x.n} : null; }); }catch(e){ return String(e); } })()"""
J_STATIONS = "(function(){ var G=__t.GEO(); var d={}; G.stations.forEach(function(s){ d[s.dom]=(d[s.dom]||0)+1; }); return {total:G.stations.length, dom:d, heures:G.hoursUse.length, premiere:G.hoursUse[0], derniere:G.hoursUse[G.hoursUse.length-1], prevues:Object.keys(G.prevSet||{}).length}; })()"


def ouvrir(pw, dossier, mobile=False):
    srv, port = servir(dossier)
    br = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    opts = {"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2} if mobile else {"viewport": {"width": 1400, "height": 900}}
    ctx = br.new_context(service_workers="block", **opts)
    ctx.route("https://raw.githubusercontent.com/**", relais)
    for h in BLOQUES: ctx.route("https://%s/**" % h, lambda r: r.abort()); ctx.route("https://*.%s/**" % h, lambda r: r.abort())
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
    pg.add_init_script("try{ localStorage.setItem('iatmo-accueil','vu'); }catch(e){}")
    t0 = time.time(); pg.goto("http://127.0.0.1:%d/index.html" % port, timeout=180000)
    pret = attendre(pg, J_PRET, 150)
    return srv, br, pg, errs, pret, time.time() - t0


def fermer(srv, br):
    try: br.close()
    except Exception: pass
    srv.shutdown()


def capture(pg, nom, info):
    """Capture d'écran, pour information : le rendu sans carte graphique dépasse parfois 30 s chez GitHub (échec du 28/12/2026). Deux essais
    d'une minute, puis une simple remarque : les contrôles, eux, continuent."""
    for _ in range(2):
        try: pg.screenshot(path=str(SORTIE / nom), timeout=60000); return
        except Exception as e: err = str(e).split("\n")[0][:200]
        pg.wait_for_timeout(2000)
    info.append("Capture « %s » impossible : %s" % (nom, err))


def heure(pg, hk):
    pg.evaluate("(function(){ var G=__t.GEO(), i=G.hoursUse.indexOf(%s); if(i<0) return; var e=document.getElementById('hour'); e.value=i; e.dispatchEvent(new Event('input')); })()" % json.dumps(hk))
    pg.wait_for_timeout(1500); attendre(pg, J_CALME, 40); pg.wait_for_timeout(1500)


def fiche(pg, lon, lat):
    try: return fiche0(pg, lon, lat)
    except Exception as e: return None


def fiche0(pg, lon, lat):
    pg.evaluate("(function(){ try{ __iatmo.map.queryRenderedFeatures = function(){ return [{properties:{nom_officiel:'Commune de contrôle'}}]; }; }catch(e){} })()")
    pg.evaluate("__t.geoPopup({lngLat:{lng:%s,lat:%s}, point:{x:10,y:10}})" % (lon, lat)); pg.wait_for_timeout(2000)
    return pg.evaluate("(function(){ var p=document.querySelector('.maplibregl-popup .pp'); return p ? p.innerText.split('\\n').slice(0,4).join(' / ') : null; })()")


def main():
    accroche_ok, cur, prec = preparer()
    SORTIE.mkdir(parents=True, exist_ok=True)
    from playwright.sync_api import sync_playwright
    bloq, info, res = [], [], {}
    def ko(msg): bloq.append(msg)
    if not accroche_ok: ko("Repère « window.__iatmo = { » introuvable dans index.html : contrôles internes impossibles.")
    with sync_playwright() as pw:
        # ---------- version déposée ----------
        srv, br, pg, errs, pret, dt = ouvrir(pw, TRAVAIL / "actuelle")
        res["chargement_s"] = round(dt)
        if not pret:
            ko("Carte non calculée après 150 s (stations : %s)." % pg.evaluate("(function(){ try{ var G=__t.GEO(); return G.stations ? G.stations.length+(G.sim?' fictives':'') : 'aucune'; }catch(e){ return 'inconnu'; } })()"))
        else:
          try:
            res["sources"] = stabiliser(pg); res["stations"] = pg.evaluate(J_STATIONS)
            for k, v in res["sources"].items():
                if not v: info.append("Donnée d'appoint absente pendant la recette : %s (la carte s'en passe)." % k)
            G = pg.evaluate(J_GRILLE); res["grille"] = G
            for p, a in enumerate(G["C"]):
                if a is None: continue
                mauvais = sum(1 for v, d in zip(a, G["dom"]) if d and (v is None or not math.isfinite(v) or v < 0))
                if mauvais: ko("Grille : %d valeurs non finies ou négatives (polluant %d)." % (mauvais, p))
            F = pg.evaluate(J_FILS); res["fils"] = F
            for p, x in enumerate(F["pol"]):
                if x and x["ecart"] > 0.01: ko("Fils de calcul et page différents : écart de %.3f µg/m³ (polluant %d)." % (x["ecart"], p))
            res["loo"] = pg.evaluate(J_LOO)
            capture(pg, "carte_ordinateur.png", info)
            res["fiches"] = {"Paris": fiche(pg, 2.35, 48.85), "Fort-de-France": fiche(pg, -61.07, 14.61)}
            for k, v in res["fiches"].items():
                if not v: ko("Fiche d'une commune non ouverte (%s)." % k)
            st = res["stations"]
            if st.get("prevues"):                                          # dernière heure prévue de la journée
                heure(pg, st["derniere"]); res["heure_prevue"] = pg.evaluate("(function(){ var G=__t.GEO(); return {hk:__t.geoHour(), prevue:__t.estPrev(__t.geoHour()), grille:!!G.grid}; })()")
                if not res["heure_prevue"]["grille"]: ko("Heure prévue : carte non calculée.")
            else: info.append("Pas d'heure prévue au moment de la recette (prévision absente ou journée finie).")
            for v, nom, cle in (("1", "Demain", "prevDemain"), ("2", "Après-demain", "prevApres")):
                dispo = pg.evaluate("(function(){ var b=document.querySelector('#segDay [data-v=\"%s\"]'); return !!(b && !b.hidden && !b.disabled); })()" % v)
                if not dispo: info.append("« %s » indisponible au moment de la recette." % nom); continue
                pg.evaluate("document.querySelector('#segDay [data-v=\"%s\"]').click()" % v)
                ok = attendre(pg, "(function(){ var G=__t.GEO(); return !!(G.%s && G.grid && G.stations && !G.busy); })()" % cle, 90)
                res[nom] = ok
                if not ok: ko("« %s » : carte non calculée après 90 s." % nom)
                else: capture(pg, "carte_" + ("demain" if v == "1" else "apres_demain") + ".png", info)
            pg.evaluate("document.querySelector('#segDay [data-v=\"0\"]').click()"); attendre(pg, J_PRET, 90)
            for onglet in ("Méthodologie", "Évaluation"):
                pg.evaluate("(function(){ var b=[].slice.call(document.querySelectorAll('button')).filter(function(x){ return x.textContent.trim()===%s; })[0]; if(b) b.click(); })()" % json.dumps(onglet))
                pg.wait_for_timeout(6000)
                pg.evaluate("(function(){ var b=[].slice.call(document.querySelectorAll('.sheetClose')).filter(function(x){ return x.offsetParent; })[0]; if(b) b.click(); })()")
          except Exception as e:
            ko("Contrôle interrompu : " + str(e).split("\n")[0][:300])
        res["erreurs"] = list(errs)
        for e in errs: ko("Erreur JavaScript : " + e)
        fermer(srv, br)
        # ---------- smartphone ----------
        srv, br, pg, errs_m, pret_m, dt_m = ouvrir(pw, TRAVAIL / "actuelle", mobile=True)
        res["mobile"] = {"pret": pret_m, "s": round(dt_m)}
        if pret_m: pg.wait_for_timeout(4000); capture(pg, "carte_smartphone.png", info)
        else: ko("Smartphone : carte non calculée après 150 s.")
        for e in errs_m: ko("Erreur JavaScript (smartphone) : " + e)
        fermer(srv, br)
        # ---------- version précédente : même heure, mêmes données ----------
        if prec and pret and "grille" in res:
            G = res["grille"]
            srv, br, pg, errs_p, pret_p, _ = ouvrir(pw, TRAVAIL / "precedente")
            if pret_p:
                stabiliser(pg)
                if pg.evaluate("__t.geoHour()") != G["hk"]: heure(pg, G["hk"])
                Gp = pg.evaluate(J_GRILLE); res["loo_prec"] = pg.evaluate(J_LOO)
                if Gp["n"] == G["n"]:
                    cmp = []
                    for p in range(5):
                        a, b, ca, cb = G["C"][p], Gp["C"][p], G["cl"][p], Gp["cl"][p]
                        if not a or not b: cmp.append(None); continue
                        idx = [o for o, d in enumerate(G["dom"]) if d]
                        cmp.append({"classe_change": 100.0 * sum(1 for o in idx if ca[o] != cb[o]) / max(1, len(idx)),
                                    "ecart_max": max(abs(a[o] - b[o]) for o in idx), "ecart_moyen": sum(a[o] - b[o] for o in idx) / max(1, len(idx))})
                    res["comparaison"] = cmp
                else: info.append("Grilles non comparables (cadres différents : %d et %d nœuds)." % (G["n"], Gp["n"]))
                res["erreurs_prec"] = list(errs_p)
            else: info.append("La version précédente n'a pas calculé de carte : pas de comparaison.")
            fermer(srv, br)
    ecrire(cur, prec, res, bloq, info)
    (SORTIE / "recette.json").write_text(json.dumps({"bloquants": bloq, "infos": info, "res": {k: v for k, v in res.items() if k != "grille"}}, ensure_ascii=False, indent=1), encoding="utf-8")
    print("\n".join(["BLOQUANT : " + b for b in bloq] + ["info : " + i for i in info]) or "Recette réussie.")
    sys.exit(1 if bloq else 0)


def ecrire(cur, prec, res, bloq, info):
    POL = ["NO₂", "O₃", "PM₁₀", "PM₂,₅", "SO₂"]; L = []
    L.append("## Recette de la page " + ("❌ à revoir" if bloq else "✅ réussie"))
    if cur: L.append("Version déposée : `%s` (%s)%s" % (cur[0][:7], cur[1], "" if not prec else " ; comparée à `%s` (%s)" % (prec[0][:7], prec[1])))
    st = res.get("stations") or {}
    if st: L.append("Données : %d stations de fond (%s), heures %s → %s, dont %d prévues ; chargement %s s." % (st["total"], ", ".join("%s %d" % (k, v) for k, v in sorted(st["dom"].items())), st["premiere"], st["derniere"], st["prevues"], res.get("chargement_s")))
    if bloq: L += ["", "### Contrôles en échec"] + ["- " + b for b in bloq]
    if info: L += ["", "### Remarques"] + ["- " + i for i in info]
    G = res.get("grille")
    if G:
        L += ["", "### Carte à %s (heure affichée)" % G["hk"], "", "| Polluant | Fils = page (écart max, µg/m³) | Erreur station retirée | Version précédente | Nœuds qui changent de classe | Écart max (µg/m³) | Écart moyen (µg/m³) |", "|---|---|---|---|---|---|---|"]
        loo, lp, cmp = res.get("loo") or [], res.get("loo_prec") or [], res.get("comparaison") or []
        for p in range(4):
            f = (res.get("fils") or {}).get("pol", [None] * 5)[p]
            a = loo[p] if isinstance(loo, list) and p < len(loo) else None; b = lp[p] if isinstance(lp, list) and p < len(lp) else None; c = cmp[p] if p < len(cmp) else None
            v = lambda fm, *a: (fm % a).replace(".", ",")              # décimales à la française
            L.append("| %s | %s | %s | %s | %s | %s | %s |" % (POL[p], v("%.3f", f["ecart"]) if f else "—", v("%.2f µg/m³ (%d stations-heures)", a["rmse"], a["n"]) if a and a.get("rmse") is not None else "—",
                     v("%.2f µg/m³", b["rmse"]) if b and b.get("rmse") is not None else "—", v("%.1f %%", c["classe_change"]) if c else "—", v("%.1f", c["ecart_max"]) if c else "—", v("%+.2f", c["ecart_moyen"]) if c else "—"))
    fi = res.get("fiches")
    if fi: L += ["", "### Fiches au clic"] + ["- %s : %s" % (k, v) for k, v in fi.items()]
    L += ["", "Captures : pièce jointe « recette » de cette tâche (carte ordinateur, Demain, Après-demain, smartphone)."]
    txt = "\n".join(L) + "\n"
    if RESUME:
        with open(RESUME, "a", encoding="utf-8") as f: f.write(txt)
    (SORTIE / "resume.md").write_text(txt, encoding="utf-8")


if __name__ == "__main__":
    main()
