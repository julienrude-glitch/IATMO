#!/usr/bin/env python3
# Quel Air : apprentissage des modèles de prévision de métropole (prevision_modeles.npz, lu par prevision.py).
# Se lance à la main sur un ordinateur, jamais dans une tâche GitHub : les exports Geod'air ne sont pas dans le dépôt.
#
# Entrées
#   --mesures  dossier des exports Geod'air compactés par compacter_geodair.py : partiel_ANNEE_POLLUANT.parquet et partiel_stations_ANNEE_POLLUANT.csv
#              (NO2, O3, PM10, PM25 ; toutes les années présentes sont lues)
#   --meteo    copie de la branche « historique » du dépôt : meteo/ (AROME HD) et meteo_arome025/ (AROME 0,025°)
#   --actuel   fichier des modèles en ligne : ses modèles d'outre-mer (clés om_*), appris par un autre programme, sont recopiés tels quels
#   --cams     fichier où garder les PM10 et poussières de CAMS Europe aux stations ; absent ou incomplet, il est rempli depuis l'archive publique
#              d'Open-Meteo (sans clé ; premières 24 heures de chaque calcul, depuis 2022)
# Commandes (pip install numpy pandas pyarrow scikit-learn omfiles ; environ 6 Go de mémoire)
#   python3 apprentissage.py apprendre --mesures compact --meteo historique --cams cams.npz --actuel prevision_modeles.npz --sortie nouveaux.npz
#   python3 apprentissage.py tester    --mesures compact --meteo historique --annee 2026
#        apprend sur les années précédentes et juge l'année indiquée, que les modèles n'ont pas vue
#   python3 apprentissage.py comparer  --mesures compact --meteo historique --donnees donnees --actuel prevision_modeles.npz --nouveau nouveaux.npz
#        juge deux fichiers sur les mêmes heures, postérieures à l'apprentissage si --donnees (copie de la branche « donnees ») est donné
#
# Ce qui est appris, pour chaque polluant :
#   <POL>_clim, <POL>_j2_climd    moyenne de la station par mois × type de jour × heure de Paris ; même chose pour l'indice journalier
#   <POL>_alpha, <POL>_alpha48    part de l'écart à cette moyenne qui persiste k heures plus tard
#   <POL>_gbd, <POL>_gbd48        forêts du jour même (échéances de 1 à 24 h) et du lendemain (1 à 48 h), 23 entrées
#   <POL>_gbdc, <POL>_gbd48c      les mêmes avec les 6 entrées d'AROME 0,025° (inversions, rayonnement, nébulosité), depuis 2024
#   <POL>_gbj2                    forêt de l'indice journalier d'après-demain, 36 entrées
#   PM10_gbd48k, PM10_gbj2k       PM10 de demain et d'après-demain avec 5 entrées de CAMS Europe en plus (seulement avec --cams)
#   o3_130                        probabilité que l'ozone dépasse 130 µg/m³ dans la journée
# Les entrées sont calculées par les fonctions de prevision.py, les mêmes qu'en exploitation : ne pas les recopier ici.
import argparse, datetime as dt, glob, gzip, json, multiprocessing, os, sys, time, warnings
import numpy as np
import prevision as P

GRAINE = 20261128
HEURES_MIN = 8760                    # une station compte si elle a au moins un an de mesures
DIST_MAX = 3.0                       # distance maximale à un point météo (km)
VAL_MIN_JOUR = 24                    # première heure utilisable (les entrées remontent 24 h en arrière)
ECHANTILLON = 1_200_000              # exemples par forêt horaire
DEBUT_025 = dt.date(2024, 1, 3)      # premier jour visé avec AROME 0,025°
HEURES_130 = (6, 8, 10, 12, 14, 16)  # dernières heures mesurées (Paris) montrées au classifieur de l'ozone
SEUIL_130 = 130.0
# Réglages des forêts. « arret » : 10 % des exemples mis de côté, arrêt quand l'erreur n'y baisse plus.
HORAIRE = dict(learning_rate=0.08, max_leaf_nodes=63, min_samples_leaf=200)
JOURNALIER = dict(learning_rate=0.06, max_leaf_nodes=31, min_samples_leaf=100, max_iter=300, early_stopping=True)
CLASSIFIEUR = dict(learning_rate=0.06, max_leaf_nodes=15, min_samples_leaf=50, max_iter=300, early_stopping=True)
ARBRES = 600                                                  # forêts à 23 entrées, avec arrêt
ARBRES_025 = {"NO2": 900, "O3": 300, "PM10": 150, "PM25": 150}  # forêts à 29 entrées, sans arrêt : meilleur nombre sur 2026 mise de côté


def dire(*a): print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------------------------------------------------------------- lecture
def lire_mesures(dossier, pol, codes_ref):
    """Mesures horaires (heure TU) des stations de fond de métropole : (codes, premier instant, matrice station × heure)."""
    import pandas as pd
    noms = {"PM25": ("PM25", "PM2.5")}.get(pol, (pol,)); mes, sta = [], []
    for n in noms:
        mes += glob.glob(os.path.join(dossier, "partiel_[0-9]*_%s.parquet" % n)); sta += glob.glob(os.path.join(dossier, "partiel_stations_*_%s.csv" % n))
    annees = [os.path.basename(f).split("_")[1] for f in mes]
    if not mes or not sta: raise SystemExit("Aucun export %s dans %s" % (pol, dossier))
    if len(set(annees)) != len(annees): raise SystemExit("Export %s en double dans %s : %s" % (pol, dossier, sorted(annees)))
    st = pd.concat([pd.read_csv(f) for f in sorted(sta)])
    trafic = set(st[st.influence == "Trafic"].code)                                                      # classée « trafic » au moins une fois : écartée
    fond = {c for c in st[st.influence == "Fond"].code if c not in trafic and c in codes_ref and codes_ref[c][1] > 40}      # latitude > 40° : métropole
    d = pd.concat([pd.read_parquet(f, columns=["code", "t", "valeur"], filters=[("code", "in", sorted(fond))]) for f in sorted(mes)])
    X = d.drop_duplicates(["code", "t"], keep="last").pivot(index="code", columns="t", values="valeur").sort_index()
    X = X[X.notna().sum(axis=1) >= HEURES_MIN]; t = X.columns
    X = X.reindex(columns=pd.date_range(t.min(), t.max(), freq="h"))
    return list(X.index), X.columns[0].to_pydatetime().replace(tzinfo=P.UTC), X.values.astype(np.float32)

def placer(source, debut, t0, N):
    """Recale des séries (… × heures) commençant à debut sur les N heures qui suivent t0."""
    o = int((debut - t0).total_seconds() // 3600); R = np.full(source.shape[:-1] + (N,), np.nan, np.float32)
    a, b = max(0, o), min(N, o + source.shape[-1])
    if b > a: R[..., a:b] = source[..., a - o:b - o]
    return R

def lire_point(fichier, noms, t0, N):
    with gzip.open(fichier, "rt", encoding="utf-8") as g: q = json.load(g)
    V = np.array([[np.nan if x is None else x for x in q["valeurs"][n]] for n in noms], np.float32)
    return placer(V, dt.datetime.fromisoformat(q["t0"].replace("Z", "+00:00")), t0, N)

def lire_meteo(dossier, ids, t0, N):
    """Météo aux points : M (T, vent, pluie, HR, u, v) et Q (écarts de température 50, 100 et 200 m − 2 m, rayonnement, nébulosité)."""
    M = np.full((len(ids), 6, N), np.nan, np.float32); Q = np.full((len(ids), 5, N), np.nan, np.float32); absents = []
    for i, c in enumerate(ids):
        T, W, R, H, D = lire_point(os.path.join(dossier, "meteo", c + ".json.gz"), P.OM_VARS, t0, N); a = np.radians(D)
        M[i] = np.stack([T, W, R, H, -W * np.sin(a), -W * np.cos(a)])
        f = os.path.join(dossier, "meteo_arome025", c + ".json.gz")
        if os.path.exists(f): Q[i] = P.derive_cl(lire_point(f, P.OM025_VARS, t0, N)[None])[0]
        else: absents.append(c)
    if absents: dire("sans AROME 0,025° :", absents)
    return M, Q

def lire_cams(D, fichier):
    """PM10 et poussières de CAMS Europe (0,1°) aux stations de PM10 pour les heures de D : deux tableaux station × heure."""
    codes, H = D.codes["PM10"], 193                                                                     # l'archive est découpée en blocs de 193 heures
    h0 = int(D.t0.timestamp() // 3600); b0, b1 = h0 // H, (h0 + D.N - 1) // H
    if os.path.exists(fichier):
        with np.load(fichier) as c:
            if list(c["codes"]) == codes and c["blocs"][0] <= b0 and c["blocs"][1] >= b1:
                t = dt.datetime.fromtimestamp(int(c["blocs"][0]) * H * 3600, P.UTC); return placer(c["pm10"], t, D.t0, D.N), placer(c["dust"], t, D.t0, D.N)
    import concurrent.futures, tempfile, urllib.error, urllib.request, omfiles
    y, x = np.round((71.95 - D.lat["PM10"]) / 0.1).astype(int), np.round((D.lon["PM10"] + 24.95) / 0.1).astype(int); R = {}
    def bloc(v, k):
        for essai in range(4):
            try:
                with urllib.request.urlopen("https://openmeteo.s3.amazonaws.com/data/cams_europe/%s/chunk_%d.om" % (v, k), timeout=120) as r: corps = r.read()
                break
            except urllib.error.HTTPError as e:
                if e.code == 404: return np.full((len(codes), H), np.nan, np.float32)                       # bloc pas encore publié
                if essai == 3: raise
            except OSError:
                if essai == 3: raise
            time.sleep(2 ** essai)
        with tempfile.TemporaryDirectory() as tmp:
            nom = os.path.join(tmp, "bloc.om")
            with open(nom, "wb") as g: g.write(corps)
            o = omfiles.OmFileReader(nom); return np.stack([np.asarray(o[int(a):int(a) + 1, int(b):int(b) + 1, :]).reshape(-1) for a, b in zip(y, x)]).astype(np.float32)
    for v in ("pm10", "dust"):
        dire("CAMS Europe :", v, b1 - b0 + 1, "blocs à lire")
        with concurrent.futures.ThreadPoolExecutor(8) as ex: R[v] = np.concatenate(list(ex.map(lambda k: bloc(v, k), range(b0, b1 + 1))), 1)
    np.savez_compressed(fichier, codes=np.array(codes), blocs=np.array([b0, b1]), **R); t = dt.datetime.fromtimestamp(b0 * H * 3600, P.UTC)
    return placer(R["pm10"], t, D.t0, D.N), placer(R["dust"], t, D.t0, D.N)

def meteo_journaliere(M, HL, start, stop):
    """Les 9 grandeurs de prevision.meteo_jour, pour tous les points et tous les jours de Paris : points × jours × 9."""
    R = np.full((len(M), len(start), 9), np.nan, np.float32)
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        for d, (a, b) in enumerate(zip(start, stop)):
            T, W, Pl, H, U, V = (M[:, i, a:b] for i in range(6)); nuit = HL[a:b] <= 6
            ok = (np.isfinite(T).sum(1) >= 18) & (np.isfinite(W).sum(1) >= 18)
            v = np.stack([np.nanmean(T, 1), np.nanmax(T, 1), np.nanmin(T, 1), np.nanmean(W, 1), np.nanmean(W[:, nuit], 1), np.nansum(Pl, 1),
                          np.nanmean(H, 1), np.nanmean(U, 1), np.nanmean(V, 1)], 1)
            R[ok, d] = v[ok]
    return R

def distances(lon1, lat1, lon2, lat2):
    """Distances en km, une ligne par point du premier groupe."""
    x = (np.asarray(lon1)[:, None] - np.asarray(lon2)[None]) * 111.2 * np.cos(np.radians(np.asarray(lat1)))[:, None]
    return np.hypot(x, (np.asarray(lat1)[:, None] - np.asarray(lat2)[None]) * 111.2)


class Donnees:
    """Mesures et météo alignées sur les mêmes heures, stations retenues et leur point météo."""
    def __init__(self, mesures, meteo, stations, codes=None, pols=P.POLS, fin=None):
        ref = json.load(open(stations, encoding="utf-8")); L = {p: lire_mesures(mesures, p, ref) for p in pols}
        debut = min(l[1] for l in L.values())
        dernier = min((l[1] + dt.timedelta(hours=l[2].shape[1] - 1)).date() for l in L.values())             # dernier jour présent pour tous les polluants
        if fin: dernier = min(dernier, fin)
        fin = dt.datetime.combine(dernier + dt.timedelta(days=1), dt.time(0), P.UTC)
        self.preparer(L, debut, fin, meteo, ref, codes, pols)

    def preparer(self, L, debut, fin, meteo, ref, codes, pols):
        """L : {polluant : (codes, premier instant, matrice)} ; codes : stations imposées (celles d'un fichier de modèles), sinon choisies ici."""
        self.pols = pols
        j0 = debut.astimezone(P.PARIS).date(); self.t0 = dt.datetime.combine(j0, dt.time(0), P.PARIS).astimezone(P.UTC)     # minuit à Paris
        self.N = int((fin - self.t0).total_seconds() // 3600)
        self.loc, self.HL, self.TY, self.DOY, self.KEY = P.calendrier(self.t0, self.N)
        self.jours, self.start, self.stop = P.jours_paris(self.loc); fer = P.feries(range(self.jours[0].year, self.jours[-1].year + 1))
        self.dkey = np.array([P.cle_jour(d, fer) for d in self.jours]); self.jdoy = self.DOY[self.start]
        self.annee = np.array([t.year for t in self.loc]); self.jannee = np.array([d.year for d in self.jours])
        pts = [q for q in json.load(open(os.path.join(meteo, "meteo", "points.json"), encoding="utf-8"))["points"]
               if not q["drom"] and os.path.exists(os.path.join(meteo, "meteo", q["id"] + ".json.gz"))]
        self.codes, self.X, self.lon, self.lat, proche = {}, {}, {}, {}, {}
        for p in pols:
            cs, t1, X = L[p]; lo, la = np.array([ref[c] for c in cs], float).T
            D = distances(lo, la, [q["lon"] for q in pts], [q["lat"] for q in pts]); g = D.min(1) <= DIST_MAX
            if codes: g = np.isin(cs, codes[p])
            self.codes[p] = [c for c, k in zip(cs, g) if k]; self.X[p] = placer(X[g], t1, self.t0, self.N)
            self.lon[p], self.lat[p], proche[p] = lo[g], la[g], D.argmin(1)[g]
        utiles = sorted({pts[i]["id"] for p in pols for i in proche[p]}); par = {q["id"]: q for q in pts}
        self.pts = utiles; self.pts_lon = np.array([par[c]["lon"] for c in utiles]); self.pts_lat = np.array([par[c]["lat"] for c in utiles])
        self.pt = {p: np.array([utiles.index(pts[i]["id"]) for i in proche[p]], np.int16) for p in pols}
        self.cams = None                                                     # PM10 et poussières de CAMS Europe, remplis par lire_cams
        self.M, self.Q = lire_meteo(meteo, utiles, self.t0, self.N); self.MJ = meteo_journaliere(self.M, self.HL, self.start, self.stop)
        dire("données :", self.jours[0], "→", self.loc[-1].astimezone(P.UTC).date(), "| stations", {p: len(self.codes[p]) for p in pols}, "| points météo", len(utiles))


# ---------------------------------------------------------------- climatologies et persistance
def moyenne_par_cle(X, cle, n):
    """Moyenne de chaque ligne par clé ; une case sans mesure prend la moyenne des stations, décalée du niveau de la station."""
    R = np.full((len(X), n), np.nan)
    for k in range(n):
        s = X[:, cle == k].astype(np.float64); c = np.isfinite(s).sum(1); R[c > 0, k] = np.nansum(s, 1)[c > 0] / c[c > 0]
    if np.isnan(R).any():
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning); ref = np.nanmean(R, 0); dec = np.nanmean(R - ref, 1)
        R = np.where(np.isfinite(R), R, ref + dec[:, None])
    return R.astype(np.float32)

def persistance(A, kmax):
    """α(k) : pente, sans constante, de l'écart à t + k en fonction de l'écart à t ; α(0) = 0, valeur non utilisée."""
    al = np.zeros(kmax + 1, np.float32)
    for k in range(1, kmax + 1):
        u, v = A[:, :-k], A[:, k:]; ok = np.isfinite(u) & np.isfinite(v); u, v = u[ok].astype(np.float64), v[ok].astype(np.float64)
        al[k] = (u * v).sum() / (u * u).sum()
    return al


# ---------------------------------------------------------------- exemples d'apprentissage
class Polluant:
    """Séries d'un polluant et grandeurs dérivées, pour un jeu de climatologies z (celui qu'on apprend, ou un fichier existant)."""
    def __init__(self, D, p, z, X=None):
        self.D, self.p = D, p; self.X = D.X[p] if X is None else X; self.CL = z[p + "_clim"][:, D.KEY].astype(np.float32); self.A = self.X - self.CL
        self.L30 = P.niveau30(self.A); self.alpha = z[p + "_alpha48"]; self.pt = D.pt[p].astype(int); self.M = D.M[self.pt]; self.Q = D.Q[self.pt]

    def horaire(self, s, t, k, avec025):
        D = self.D; F = P.entrees(s, t, k, D.HL, D.TY, D.DOY, self.CL, self.A, self.L30, self.M)
        return np.hstack([F, P.entrees_cl(s, t, k, self.Q)]) if avec025 else F

    def reference(self, s, t, k): return self.CL[s, t + k] + self.alpha[k] * self.A[s, t]

    def tirer(self, rng, n, kmax, visee, avec025):
        """n exemples (station, heure de base, échéance) tirés au hasard parmi ceux où les deux mesures existent et où l'heure visée est permise."""
        S, N = self.X.shape; morceaux, reste = [], n
        perm = np.flatnonzero(visee); a, b = perm[0], perm[-1] + 1
        while reste > 0:
            m = int(reste * 1.6) + 1000; s = rng.integers(0, S, m); k = rng.integers(1, kmax + 1, m); tt = rng.integers(a, b, m); t = tt - k
            ok = visee[tt] & (t >= VAL_MIN_JOUR); s, t, k = s[ok], t[ok], k[ok]
            ok = np.isfinite(self.A[s, t]) & np.isfinite(self.A[s, t + k])
            if avec025: ok &= np.isfinite(P.entrees_cl(s, t, k, self.Q)).all(1)
            s, t, k = s[ok][:reste], t[ok][:reste], k[ok][:reste]; morceaux.append((s, t, k)); reste -= len(s)
        return tuple(np.concatenate(x) for x in zip(*morceaux))

    def journalier(self, climd, h=2):
        """36 entrées du modèle d'après-demain pour toutes les stations et tous les jours visés, indice mesuré et climatologie (stations × jours)."""
        D = self.D; I = P.indice_jour(self.X, self.p, D.start, D.stop); S, J = I.shape; C = climd[:, D.dkey]; E = I - C
        AM = P.ecart_matin(self.A, D.HL, D.start, D.stop); L = P.niveau30_jour(E); m = D.MJ[self.pt]
        def av(A, n): return np.concatenate([np.full((S, n) + A.shape[2:], np.nan, np.float32), A[:, :-n]], 1)      # n jours plus tôt
        plat = lambda A: A.reshape((S * J,) + A.shape[2:])
        F = P.entrees_j2(plat(av(E, h + 1)), plat(av(E, h + 2)), plat(av(AM, h)), plat(av(L, h)), np.tile(D.jdoy, S), np.tile(D.dkey % 2, S),
                         plat(C), plat(av(C, h + 1)), plat(av(m, h + 1)), plat(m), plat(av(m, 1)))
        return F, I, C

    def cams_h(self, s, t, k): return P.entrees_cams_h(s, t, k, *self.D.cams)

    def cams_j(self):
        """5 entrées CAMS d'après-demain, pour toutes les stations et tous les jours visés."""
        D = self.D; Pm, Du = (P.indice_jour(a, "PM10", D.start, D.stop) for a in D.cams)
        av = lambda A, n: np.concatenate([np.full((len(A), n), np.nan, np.float32), A[:, :-n]], 1).reshape(-1)
        return P.entrees_cams_j(Du.reshape(-1), av(Du, 1), Pm.reshape(-1), av(Pm, 1), av(Pm, 3))

    def depassement(self, visee_j, heures=HEURES_130):
        """Exemples du classifieur : entrées et « maximum du jour au-dessus de 130 » pour chaque heure de base."""
        D = self.D; I = P.indice_jour(self.X, "O3", D.start, D.stop); FF, Y = [], []
        for h in heures:
            t = np.array([a + h if a + h < b else a for a, b in zip(D.start, D.stop)])
            s, j = np.nonzero(np.isfinite(I) & np.isfinite(self.A[:, t]) & visee_j)
            FF.append(P.entrees_jour(s, t[j], h, self.X, self.A, self.CL, self.L30, self.M, D.TY, D.DOY)); Y.append(I[s, j] > SEUIL_130)
        return np.concatenate(FF), np.concatenate(Y)


# ---------------------------------------------------------------- apprentissage
def controler(modele, sortie, nom, F, brut):
    """Le parcours des arbres de prevision.py doit rendre les mêmes valeurs que scikit-learn."""
    e = float(np.abs(P.foret(sortie, nom, F) - brut(F)).max())
    if e > 1e-6: raise SystemExit("%s : écart de %.2g avec scikit-learn, export à revoir" % (nom, e))

def ajuster(sortie, nom, F, y, reglages, classer=False):
    from sklearn.ensemble import HistGradientBoostingRegressor as Reg, HistGradientBoostingClassifier as Cla
    t = time.time()
    m = Cla(class_weight="balanced", random_state=GRAINE, **reglages).fit(F, y) if classer else Reg(random_state=GRAINE, **reglages).fit(F, y)
    sortie.update(P.exporter(m, nom)); controler(m, sortie, nom, F[::max(1, len(F) // 20000)], m.decision_function if classer else m.predict)
    dire("  %-12s %8d exemples, %d arbres, %.0f s" % (nom, len(y), len(m._predictors), time.time() - t))

def apprendre(D, avant=None, echantillon=ECHANTILLON):
    """Tous les modèles de métropole ; avant : n'utiliser que les heures des années antérieures (essai à l'aveugle)."""
    vus = np.ones(D.N, bool) if avant is None else D.annee < avant; vusj = np.ones(len(D.jours), bool) if avant is None else D.jannee < avant
    pj = np.repeat(np.array(D.jours), D.stop - D.start); vus025 = vus & (pj >= DEBUT_025); z = {}
    for ip, p in enumerate(D.pols):
        X = D.X[p]; Xv = np.where(vus, X, np.nan); z[p + "_codes"] = np.array(D.codes[p]); z[p + "_lon"], z[p + "_lat"] = D.lon[p], D.lat[p]
        z[p + "_clim"] = moyenne_par_cle(Xv, D.KEY, 576); a48 = persistance(Xv - z[p + "_clim"][:, D.KEY], 48)
        z[p + "_alpha"], z[p + "_alpha48"] = a48[:P.K + 1], a48; z[p + "_j2_pt"] = z[p + "_cl_pt"] = D.pt[p]
        dire(p, ":", len(X), "stations"); S = Polluant(D, p, z)
        for i, (suffixe, kmax, c) in enumerate((("_gbd", 24, False), ("_gbd48", 48, False), ("_gbdc", 24, True), ("_gbd48c", 48, True))):
            rng = np.random.default_rng([GRAINE, ip, i]); s, t, k = S.tirer(rng, echantillon, kmax, vus025 if c else vus, c)
            regl = dict(HORAIRE, max_iter=ARBRES_025[p], early_stopping=False) if c else dict(HORAIRE, max_iter=ARBRES, early_stopping=True)
            ajuster(z, p + suffixe, S.horaire(s, t, k, c), S.X[s, t + k] - S.reference(s, t, k), regl)
        I = P.indice_jour(Xv, p, D.start, D.stop); z[p + "_j2_climd"] = moyenne_par_cle(I, D.dkey, 24)
        F, I, C = S.journalier(z[p + "_j2_climd"]); y = (I - C).reshape(-1); ok = np.isfinite(F).all(1) & np.isfinite(y) & np.tile(vusj, len(X))
        ajuster(z, p + "_gbj2", F[ok], y[ok], JOURNALIER); del F
        if p == "PM10" and D.cams is not None:                               # avec CAMS : valeurs atypiques retirées, mêmes climatologies
            Xk = Xv.astype(np.float32); Xk[P.atypiques(Xk, P.voisines(D.lon[p], D.lat[p]), p)] = np.nan; S = Polluant(D, p, z, Xk); rng = np.random.default_rng([GRAINE, ip, 4])
            s, t, k = S.tirer(rng, echantillon, 48, vus025, True); F = np.hstack([S.horaire(s, t, k, True), S.cams_h(s, t, k)]); y = S.X[s, t + k] - S.reference(s, t, k)
            ok = np.isfinite(F[:, 29:]).all(1); ajuster(z, p + "_gbd48k", F[ok], y[ok], dict(HORAIRE, max_iter=ARBRES_025[p], early_stopping=False))
            F, I, C = S.journalier(z[p + "_j2_climd"]); F = np.hstack([F, S.cams_j()]); y = (I - C).reshape(-1); ok = np.isfinite(F).all(1) & np.isfinite(y) & np.tile(vusj, len(X))
            ajuster(z, p + "_gbj2k", F[ok], y[ok], JOURNALIER); del F
        if p == "O3":
            F, y = S.depassement(vusj); ajuster(z, "o3_130", F, y, CLASSIFIEUR, classer=True); dire("  jours au-dessus de 130 :", int(y.sum()), "exemples sur", len(y)); del F
    for q in ("j2", "cl"): z[q + "_pts_id"], z[q + "_pts_lon"], z[q + "_pts_lat"] = np.array(D.pts), D.pts_lon, D.pts_lat
    return z


# ---------------------------------------------------------------- jugement
def rmse(a, b): return float(np.sqrt(np.mean((np.asarray(a, np.float64) - b) ** 2)))

def prevoir(z, S, s, t, k, nom):
    """Prévision horaire comme dans prevision.py : forêt avec CAMS Europe (PM10 de demain), sinon avec AROME 0,025°, sinon forêt d'origine,
    selon les entrées qui existent."""
    r = np.zeros(len(s)); c = np.isfinite(P.entrees_cl(s, t, k, S.Q)).all(1)
    if c.any(): r[c] = P.foret(z, nom + "c", S.horaire(s[c], t[c], k[c], True))
    if (~c).any(): r[~c] = P.foret(z, nom, S.horaire(s[~c], t[~c], k[~c], False))
    if nom + "k_f" in z and S.D.cams is not None:
        F = S.cams_h(s, t, k); g = c & np.isfinite(F).all(1)
        if g.any(): r[g] = P.foret(z, nom + "k", np.hstack([S.horaire(s[g], t[g], k[g], True), F[g]]))
    return np.maximum(0, S.reference(s, t, k) + r)

def juger(modeles, D, visee_j, bases=((6, "jour même, 8 h"), (10, "jour même, 12 h"), (10, "lendemain, 12 h")), pas=1, parallele=False):
    """Erreurs quadratiques de plusieurs fichiers de modèles sur les mêmes lignes ; visee_j : jours jugés ; pas : un jour sur « pas ».
    Rend une liste de lignes {polluant, cible, n, observe, référence et erreur par modèle, écart entre les deux premiers}."""
    global _PARTAGE
    if parallele and "fork" in multiprocessing.get_all_start_methods():                              # un processus par polluant, données partagées sans copie
        _PARTAGE = (modeles, D, visee_j, bases, pas)
        with multiprocessing.get_context("fork").Pool(min(len(D.pols), os.cpu_count() or 1)) as g: return [l for L in g.map(_juger_un, D.pols) for l in L]
    return [l for p in D.pols for l in juger_un(modeles, D, visee_j, bases, pas, p)]

_PARTAGE = None
def _juger_un(p): return juger_un(*_PARTAGE, p)

def juger_un(modeles, D, visee_j, bases, pas, p):
    out = []; J = np.flatnonzero(visee_j)[::pas]; noms = list(modeles)
    SS = {n: Polluant(D, p, z) for n, z in modeles.items()}; X = D.X[p]
    def ligne(cible, obs, ref, pred, **plus):
        L = {"polluant": p, "cible": cible, "n": int(len(obs)), "reference": rmse(ref, obs)}
        for n in noms: L[n] = rmse(pred[n], obs); L[n + "_biais"] = float(np.mean(pred[n] - obs))
        if len(noms) > 1: L["ecart_median"] = float(np.median(np.abs(pred[noms[0]] - pred[noms[1]]))); L["ecart_quadratique"] = rmse(pred[noms[0]], pred[noms[1]])
        out.append(dict(L, **plus))
    for h0, cible in bases:
        lend = cible.startswith("lendemain"); s, t, k = [], [], []
        for j in J:
            j0 = j - 1 if lend else j
            if j0 < 1 or D.start[j0] + h0 >= D.N: continue
            b = D.start[j0] + h0; tt = np.arange(D.start[j], D.stop[j]) if lend else np.arange(b + 1, D.stop[j]); i, m = np.nonzero(np.isfinite(X[:, tt]) & np.isfinite(X[:, b])[:, None])
            s.append(i); t.append(np.full(len(i), b)); k.append(tt[m] - b)
        s, t, k = (np.concatenate(x) for x in (s, t, k)); obs = X[s, t + k]
        pred = {n: np.concatenate([prevoir(z, SS[n], s[a:a + 200000], t[a:a + 200000], k[a:a + 200000], p + ("_gbd48" if lend else "_gbd")) for a in range(0, len(s), 200000)]) for n, z in modeles.items()}
        ligne(cible, obs, SS[noms[0]].reference(s, t, k), pred)
    def jour(z, S, F):
        r = P.foret(z, p + "_gbj2", F[commun])
        if p + "_gbj2k_f" in z and D.cams is not None:
            Fk = S.cams_j()[commun]; g = np.isfinite(Fk).all(1); r[g] = P.foret(z, p + "_gbj2k", np.hstack([F[commun][g], Fk[g]]))
        return r
    pred, commun = {}, None
    for n, z in modeles.items():
        F, I, C = SS[n].journalier(z[p + "_j2_climd"]); ok = np.isfinite(F).all(1) & np.isfinite(I).reshape(-1) & np.tile(visee_j, len(I)); commun = ok if commun is None else commun & ok
        pred[n] = (F, C.reshape(-1)); obs = I.reshape(-1)
    cl = pred[noms[0]][1][commun]
    if commun.any(): ligne("après-demain (indice du jour)", obs[commun], cl, {n: np.maximum(0, C[commun] + jour(modeles[n], SS[n], F)) for n, (F, C) in pred.items()})
    if p == "O3":
        for n, z in modeles.items():
            F, y = SS[n].depassement(visee_j, (10,)); a = P.foret(z, "o3_130", F) >= np.log(9)                    # probabilité de 0,9 au moins, comme l'alerte
            out.append({"polluant": p, "cible": "alerte ozone > 130, 12 h : " + n, "n": int(len(y)), "depassements": int(y.sum()), "alertes": int(a.sum()), "justes": int((a & y).sum())})
    dire("jugé :", p)
    return out

def afficher(L, noms):
    print("%-5s %-32s %8s %9s " % ("", "cible", "n", "référence") + " ".join("%9s %6s" % (n[:9], "biais") for n in noms) + ("   écart médian / quadratique entre les deux" if len(noms) > 1 else ""))
    for l in L:
        if "alertes" in l: print("%-5s %-40s jours-stations %d, dépassements %d, alertes %d, justes %d" % (l["polluant"], l["cible"], l["n"], l["depassements"], l["alertes"], l["justes"])); continue
        print("%-5s %-32s %8d %9.2f " % (l["polluant"], l["cible"], l["n"], l["reference"]) + " ".join("%9.2f %+6.2f" % (l[n], l[n + "_biais"]) for n in noms) +
              ("   %.2f / %.2f" % (l["ecart_median"], l["ecart_quadratique"]) if len(noms) > 1 else ""))

def donnees_recentes(donnees, meteo, z, ref):
    """Mesures de l'archive du LCSQA (branche « donnees ») aux stations d'un fichier de modèles, au format de Donnees ; valeurs atypiques retirées."""
    f = sorted(glob.glob(os.path.join(donnees, "archive", "lcsqa", "*.csv.gz"))); d0, d1 = (dt.date.fromisoformat(os.path.basename(x)[:10]) for x in (f[0], f[-1]))
    t0 = dt.datetime.combine(d0, dt.time(0), P.UTC); N = ((d1 - d0).days + 1) * 24; codes = {p: [str(c) for c in z[p + "_codes"]] for p in P.POLS}
    tous = sorted({c for v in codes.values() for c in v}); ici = os.getcwd()
    try: os.chdir(donnees); X = P.lire_archive(d0.isoformat(), t0, N, tous)
    finally: os.chdir(ici)
    vo = P.voisines([ref[c][0] for c in tous], [ref[c][1] for c in tous]); L = {}
    for p in P.POLS:
        x = X[p]; x[P.atypiques(x, vo, p)] = np.nan; i = [tous.index(c) for c in codes[p]]; L[p] = (codes[p], t0, x[i])
    D = Donnees.__new__(Donnees); D.preparer(L, t0, t0 + dt.timedelta(hours=N), meteo, ref, codes, P.POLS); return D


def charger(f):
    with np.load(f, allow_pickle=False) as z: return {k: z[k] for k in z.files}

def main(argv=None):
    a = argparse.ArgumentParser(description="Apprentissage des modèles de prévision de Quel Air (métropole)"); a.add_argument("commande", choices=("apprendre", "tester", "comparer"))
    ici = os.path.dirname(os.path.abspath(__file__))
    a.add_argument("--mesures"); a.add_argument("--meteo", required=True); a.add_argument("--stations", default=os.path.join(ici, "stations_ref.json"))
    a.add_argument("--cams"); a.add_argument("--actuel"); a.add_argument("--nouveau"); a.add_argument("--sortie"); a.add_argument("--donnees"); a.add_argument("--annee", type=int)
    a.add_argument("--apres", help="comparer : premier jour jugé (AAAA-MM-JJ)"); a.add_argument("--echantillon", type=int, default=ECHANTILLON); a.add_argument("--bilan", help="fichier JSON des résultats")
    a.add_argument("--fin", type=dt.date.fromisoformat, help="apprendre, tester : dernier jour de mesures utilisé (AAAA-MM-JJ) ; par défaut, dernier jour commun à tous les polluants")
    a.add_argument("--pas", type=int, default=1, help="tester, comparer : ne juger qu'un jour sur « pas »"); o = a.parse_args(argv)
    if o.commande == "comparer":
        if not (o.actuel and o.nouveau): a.error("comparer demande --actuel et --nouveau")
        m = {"actuel": charger(o.actuel), "nouveau": charger(o.nouveau)}; ref = json.load(open(o.stations, encoding="utf-8"))
        for p in P.POLS:
            if list(m["actuel"][p + "_codes"]) != list(m["nouveau"][p + "_codes"]): raise SystemExit("%s : les deux fichiers n'ont pas les mêmes stations" % p)
        D = donnees_recentes(o.donnees, o.meteo, m["actuel"], ref) if o.donnees else Donnees(o.mesures, o.meteo, o.stations, {p: list(m["actuel"][p + "_codes"]) for p in P.POLS})
        if o.cams: D.cams = lire_cams(D, o.cams)
        L = juger(m, D, np.array([d >= dt.date.fromisoformat(o.apres or "1900-01-01") for d in D.jours]), pas=o.pas, parallele=True); noms = list(m)
    else:
        if not o.mesures: a.error("--mesures manque")
        if o.commande == "tester" and not o.annee: a.error("tester demande --annee")
        if o.commande == "apprendre" and not (o.sortie and o.actuel): a.error("apprendre demande --sortie et --actuel (modèles d'outre-mer à recopier)")
        if o.commande == "apprendre" and not o.cams and "PM10_gbd48k_f" in charger(o.actuel): a.error("--cams manque : les modèles en ligne utilisent CAMS pour les PM10")
        D = Donnees(o.mesures, o.meteo, o.stations, fin=o.fin); D.cams = lire_cams(D, o.cams) if o.cams else None; z = apprendre(D, o.annee if o.commande == "tester" else None, o.echantillon)
        if o.commande == "tester": noms = ["modele"]; L = juger({"modele": z}, D, D.jannee == o.annee, pas=o.pas, parallele=True)
        else:
            z.update({k: v for k, v in charger(o.actuel).items() if k.startswith("om_")})
            z["version"] = np.array("métropole : mesures Geod'air du %s au %s, appris le %s par apprentissage.py" % (D.t0.astimezone(P.PARIS).strftime("%d/%m/%Y"), D.loc[-1].astimezone(P.UTC).strftime("%d/%m/%Y"), dt.date.today().strftime("%d/%m/%Y")))
            with open(o.sortie, "wb") as g: np.savez_compressed(g, **z)
            dire("écrit :", o.sortie, "%.1f Mo" % (os.path.getsize(o.sortie) / 1e6)); return
    afficher(L, noms)
    if o.bilan: json.dump(L, open(o.bilan, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__": main()
