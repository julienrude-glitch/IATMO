# IATMO : prévision horaire jusqu'à minuit aux stations de fond de métropole (note méthodologique, § 8, étape 4).
# Lancé à chaque passage de la tâche de copie (.github/workflows/copie_lcsqa.yml), dans le dossier de la branche « donnees » :
#   python3 prevision.py prevision_modeles.npz
# Entrées (branche donnees) : archive/lcsqa/AAAA-MM-JJ.csv.gz (mesures horaires, heure TU), arome/AAAA-MM-JJ.bin et ta-AAAA-MM-JJ.bin
# (AROME de Météo-France sur la grille de 0,1°, heures de Paris), et le fichier des modèles appris sur l'historique Geod'air 2023-2026
# (histo/analyses/prevision_production.py) : climatologie de chaque station (mois × type de jour × heure de Paris), coefficients de
# persistance de l'écart α(k), gradient boosting « GBd » qui corrige la référence, classifieur des jours où l'ozone dépasse 130 µg/m³.
# Méthode : Ĉ(t+k) = max(0, Clim(t+k) + α(k)·[C(t) − Clim(t)] + correction apprise), t = dernière heure mesurée, k ≤ 24 h.
# Lendemain (expérimental, depuis le 26/11/2026) : même méthode avec le modèle appris jusqu'à 48 h d'échéance (<POL>_gbd48, α à 48 h), heures 0 à 23 du
# lendemain, clé « lendemain » de la sortie.
# Après-demain (expérimental, depuis le 08/12/2026) : indice journalier (maximum horaire pour NO2 et O3, moyenne pour les particules) prévu pour J+2,
# Î = climatologie journalière + correction apprise <POL>_gbj2 (écarts de l'indice de la veille et de l'avant-veille, écart du matin, niveau des 30 jours,
# calendrier, météo ARPEGE Europe de Météo-France lue sur l'API d'Open-Meteo, gardée dans prevision/arpege.json) ; clé « apres » de la sortie.
# PM10 de demain et d'après-demain en métropole : forêts <POL>_gbd48k et <POL>_gbj2k, qui ajoutent les PM10 et les poussières désertiques prévus par
# CAMS Europe (branche cams), voir cams_metropole ; sans calcul CAMS récent, les forêts précédentes servent.
# Outre-mer (expérimental) : moyenne journalière des PM10 de demain et d'après-demain en Guadeloupe, en Martinique et en Guyane, avec les poussières
# désertiques de CAMS mondial (branche cams), voir prevoir_outremer ; clé « outremer » de la sortie.
# Sortie : prevision/derniere.json (lu par la carte) et prevision/archive/AAAA-MM-JJ-HH.json.gz (prévisions telles qu'émises, 60 jours) ;
# une fois par jour, suivi/prevision_jours.json (justesse des prévisions émises, lue par l'onglet Évaluation).
# Seul numpy est nécessaire : les arbres sont parcourus ici, sans scikit-learn.
import sys, os, json, gzip, glob, csv, io, warnings, datetime as dt
import numpy as np
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris"); UTC = dt.timezone.utc
POLS = ("NO2", "O3", "PM10", "PM25"); K = 24
H0_CLASSIFIEUR = (6, 16)            # dernière heure mesurée (heure de Paris) pour laquelle le classifieur de l'ozone a été appris


# ---------------------------------------------------------------- calendrier (identique à l'apprentissage)
def paques(a):
    g = a % 19; c = a // 100; h = (c - c // 4 - (8 * c + 13) // 25 + 19 * g + 15) % 30
    i = h - (h // 28) * (1 - (h // 28) * (29 // (h + 1)) * ((21 - g) // 11)); j = (a + a // 4 + i + 2 - c + c // 4) % 7
    l = i - j; m = 3 + (l + 40) // 44; return dt.date(a, m, l + 28 - 31 * (m // 4))

def feries(annees):
    F = set()
    for a in annees:
        p = paques(a); F |= {dt.date(a, 1, 1), dt.date(a, 5, 1), dt.date(a, 5, 8), dt.date(a, 7, 14), dt.date(a, 8, 15), dt.date(a, 11, 1),
                             dt.date(a, 11, 11), dt.date(a, 12, 25), p + dt.timedelta(days=1), p + dt.timedelta(days=39), p + dt.timedelta(days=50)}
    return F

def calendrier(t0, n):
    """Heure de Paris, type de jour (1 = samedi, dimanche ou férié), jour de l'année et clé de climatologie de chaque heure TU depuis t0."""
    loc = [(t0 + dt.timedelta(hours=k)).astimezone(PARIS) for k in range(n)]
    fer = feries(range(loc[0].year, loc[-1].year + 1))
    HL = np.array([t.hour for t in loc], np.int16); MO = np.array([t.month for t in loc], np.int16)
    TY = np.array([1 if (t.weekday() >= 5 or t.date() in fer) else 0 for t in loc], np.int16)
    DOY = np.array([t.timetuple().tm_yday for t in loc], np.float32)
    return loc, HL, TY, DOY, (MO - 1) * 48 + TY * 24 + HL


# ---------------------------------------------------------------- entrées des modèles (les mêmes fonctions servent à l'apprentissage)
def niveau30(A):
    """Moyenne de l'écart à la climatologie sur les 720 dernières heures (24 valeurs au moins)."""
    S, N = A.shape; v = np.nan_to_num(A); n = np.isfinite(A).astype(np.float32)
    cs = np.concatenate([np.zeros((S, 1)), np.cumsum(v, 1)], 1); cn = np.concatenate([np.zeros((S, 1)), np.cumsum(n, 1)], 1)
    idx = np.arange(N); lo = np.maximum(0, idx + 1 - 720); cnt = cn[:, idx + 1] - cn[:, lo]
    return np.where(cnt >= 24, (cs[:, idx + 1] - cs[:, lo]) / np.maximum(cnt, 1), np.nan).astype(np.float32)

def entrees(s, t, k, HL, TY, DOY, CL, A, L30, M):
    """23 entrées de la correction GBd : échéance, calendrier de l'heure visée, climatologie, écarts récents, niveau des 30 jours,
    météo (0 T, 1 vent, 2 pluie, 3 HR, 4 u, 5 v) à l'heure visée et à l'heure de base, température maximale des 24 heures suivantes."""
    N = A.shape[1]; tt = t + k
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        tmax = np.nanmax(np.stack([M[s, 0, np.minimum(t + j, N - 1)] for j in range(1, K + 1)]), 0)
    F = [k, HL[tt], TY[tt], np.sin(2 * np.pi * DOY[tt] / 365.25), np.cos(2 * np.pi * DOY[tt] / 365.25), CL[s, tt], CL[s, t],
         A[s, t], A[s, t - 1], A[s, t - 2], A[s, np.maximum(tt - 24, 0)], L30[s, t],
         M[s, 0, tt], M[s, 1, tt], M[s, 2, tt], M[s, 3, tt], M[s, 0, t], M[s, 1, t], tmax, M[s, 4, tt], M[s, 5, tt], M[s, 4, t], M[s, 5, t]]
    return np.column_stack(F).astype(np.float32)

def entrees_jour(s, t, h0, X, A, CL, L30, M, TY, DOY):
    """Entrées du classifieur journalier de l'ozone : maximum déjà mesuré, écarts à l'heure de base t (heure de Paris h0), niveau des 30 jours,
    climatologie du jour, calendrier, météo du reste de la journée (Tmax, vent, humidité et vent u, v de 12 à 18 h, pluie) ; h0 en dernière entrée."""
    N = A.shape[1]; jt = t - h0
    col = lambda arr, j: arr[s, np.clip(jt + j, 0, N - 1)]
    passe = np.stack([col(X, j) for j in range(h0 + 1)], 1); clj = np.stack([col(CL, j) for j in range(24)], 1)
    reste = lambda v, a, b: np.stack([M[s, v, np.clip(jt + j, 0, N - 1)] for j in range(a, b)], 1)
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        F = [np.nanmax(passe, 1), X[s, t], A[s, t], A[s, t - 1], L30[s, t], clj.max(1), CL[s, t],
             np.sin(2 * np.pi * DOY[t] / 365.25), np.cos(2 * np.pi * DOY[t] / 365.25), TY[t],
             np.nanmax(reste(0, h0 + 1, 24), 1), np.nanmean(reste(1, 12, 19), 1), np.nanmean(reste(3, 12, 19), 1), np.nanmin(reste(3, h0 + 1, 24), 1),
             np.nanmean(reste(4, 12, 19), 1), np.nanmean(reste(5, 12, 19), 1), np.nansum(reste(2, h0 + 1, 24), 1), M[s, 0, t], np.full(len(s), h0)]
    return np.column_stack(F).astype(np.float32)


# ---------------------------------------------------------------- après-demain : indice journalier (les mêmes fonctions servent à l'apprentissage)
def jours_paris(loc):
    """Dates des jours de Paris couverts par les heures loc, première heure de chaque jour et fin (exclue)."""
    d0 = loc[0].date(); DAY = np.array([(t.date() - d0).days for t in loc]); ND = int(DAY.max()) + 1
    start = np.searchsorted(DAY, np.arange(ND)); stop = np.append(start[1:], len(loc))
    return [d0 + dt.timedelta(days=d) for d in range(ND)], start, stop

def cle_jour(d, fer):
    """Clé de la climatologie journalière : mois × type de jour (1 = samedi, dimanche ou férié)."""
    return (d.month - 1) * 2 + (1 if (d.weekday() >= 5 or d in fer) else 0)

def indice_jour(X, pol, start, stop):
    """Indice journalier : maximum horaire (NO2, O3) ou moyenne (particules) du jour de Paris, 18 heures valides au moins."""
    I = np.full((X.shape[0], len(start)), np.nan, np.float32)
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        for d in range(len(start)):
            seg = X[:, start[d]:stop[d]]; ok = np.isfinite(seg).sum(1) >= 18
            if ok.any(): I[ok, d] = (np.nanmax(seg, 1) if pol in ("NO2", "O3") else np.nanmean(seg, 1))[ok]
    return I

def ecart_matin(A, HL, start, stop):
    """Écart moyen à la climatologie horaire de 0 à 6 h (heure de Paris), 4 heures valides au moins."""
    AM = np.full((A.shape[0], len(start)), np.nan, np.float32)
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        for d in range(len(start)):
            h = start[d] + np.nonzero(HL[start[d]:stop[d]] <= 6)[0]; a = A[:, h]; ok = np.isfinite(a).sum(1) >= 4
            if ok.any(): AM[ok, d] = np.nanmean(a, 1)[ok]
    return AM

def niveau30_jour(E):
    """Écart moyen de l'indice journalier sur les 30 jours précédents (veille comprise), 10 jours au moins."""
    S, ND = E.shape; v = np.nan_to_num(E); n = np.isfinite(E).astype(np.float32)
    cs = np.concatenate([np.zeros((S, 1)), np.cumsum(v, 1)], 1); cn = np.concatenate([np.zeros((S, 1)), np.cumsum(n, 1)], 1)
    dd = np.arange(ND); lo = np.maximum(0, dd - 30); cnt = cn[:, dd] - cn[:, lo]
    return np.where(cnt >= 10, (cs[:, dd] - cs[:, lo]) / np.maximum(cnt, 1), np.nan).astype(np.float32)

NOMS_MJ = ("T moy", "T max", "T min", "vent moy", "vent nuit (0-6 h)", "pluie", "HR moy", "u moy", "v moy")
def meteo_jour(T, W, R, H, Dd, hl):
    """9 grandeurs météo d'un jour de Paris à partir des séries horaires (température °C, vent m/s, pluie mm, humidité %, direction du vent °)
    et des heures de Paris hl ; None si moins de 18 heures de température ou de vent."""
    T, W, R, H, Dd, hl = (np.asarray(x, np.float32) for x in (T, W, R, H, Dd, hl))
    if np.isfinite(T).sum() < 18 or np.isfinite(W).sum() < 18: return None
    d = np.radians(Dd); U, V = -W * np.sin(d), -W * np.cos(d); nuit = hl <= 6
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        return [float(np.nanmean(T)), float(np.nanmax(T)), float(np.nanmin(T)), float(np.nanmean(W)), float(np.nanmean(W[nuit])), float(np.nansum(R)),
                float(np.nanmean(H)), float(np.nanmean(U)), float(np.nanmean(V))]

def entrees_j2(e1, e2, am, l30, doy_t, ty_t, c_t, c_d1, wk, wt, wt1):
    """36 entrées du modèle de l'indice d'après-demain (émission le jour D) : écarts de l'indice de la veille et de l'avant-veille,
    écart du matin (0-6 h), niveau des 30 jours, calendrier et climatologie du jour visé, climatologie de la veille,
    météo du jour d'avant l'émission (wk), du jour visé (wt) et de sa veille (wt1), 9 grandeurs chacune (NOMS_MJ)."""
    return np.column_stack([e1, e2, am, l30, np.sin(2 * np.pi * doy_t / 365.25), np.cos(2 * np.pi * doy_t / 365.25), ty_t, c_t, c_d1,
                            wk, wt, wt1]).astype(np.float32)


# ---------------------------------------------------------------- CAMS Europe : entrées des PM10 de métropole (les mêmes fonctions servent à l'apprentissage)
def moyenne_glissante(A, a, b):
    """Moyenne de A (station × heure) de l'heure t + a à l'heure t + b comprises, trois quarts des heures au moins."""
    S, N = A.shape; i = np.arange(N); lo, hi = np.clip(i + a, 0, N), np.clip(i + b + 1, 0, N)
    cs = np.concatenate([np.zeros((S, 1)), np.cumsum(np.nan_to_num(A), 1, dtype=np.float64)], 1); cn = np.concatenate([np.zeros((S, 1)), np.cumsum(np.isfinite(A), 1)], 1)
    n = cn[:, hi] - cn[:, lo]
    return np.where(n >= (b - a + 1) * .75, (cs[:, hi] - cs[:, lo]) / np.maximum(n, 1), np.nan).astype(np.float32)

def entrees_cams_h(s, t, k, P, D):
    """5 entrées de la prévision horaire de demain : PM10 de CAMS à l'heure visée et en moyenne sur les 24 heures qui l'entourent, poussières à l'heure
    visée, PM10 de CAMS à l'heure de base et en moyenne sur les 24 heures qui y mènent (P, D : PM10 et poussières, station × heure)."""
    tt = t + k; M, V = moyenne_glissante(P, -12, 11), moyenne_glissante(P, -23, 0)
    return np.column_stack([P[s, tt], M[s, tt], D[s, tt], P[s, t], V[s, t]]).astype(np.float32)

def entrees_cams_j(d_t, d_t1, p_t, p_t1, p_k):
    """5 entrées de l'indice d'après-demain, en moyennes par jour de Paris : poussières du jour visé et de sa veille, PM10 du jour visé, de sa veille et du
    dernier jour écoulé avant l'émission."""
    return np.column_stack([d_t, d_t1, p_t, p_t1, p_k]).astype(np.float32)


# ---------------------------------------------------------------- forêts d'arbres (export de HistGradientBoosting, parcours numpy)
def exporter(modele, nom):
    """Tableaux d'un modèle HistGradientBoosting de scikit-learn (régression, ou classification à deux classes)."""
    f, s, g, d, m, v, o = [], [], [], [], [], [], []; n = 0
    for arbre in modele._predictors:
        nd = arbre[0].nodes; o.append(n); n += len(nd)
        f.append(np.where(nd["is_leaf"] == 1, -1, nd["feature_idx"]).astype(np.int16)); s.append(nd["num_threshold"].astype(np.float64))
        g.append(nd["left"].astype(np.int32)); d.append(nd["right"].astype(np.int32)); m.append(nd["missing_go_to_left"].astype(np.int8)); v.append(nd["value"].astype(np.float64))
    return {nom + "_f": np.concatenate(f), nom + "_s": np.concatenate(s), nom + "_g": np.concatenate(g), nom + "_d": np.concatenate(d),
            nom + "_m": np.concatenate(m), nom + "_v": np.concatenate(v), nom + "_o": np.array(o, np.int32),
            nom + "_b": np.array([float(np.ravel(modele._baseline_prediction)[0])])}

def foret(z, nom, F):
    """Somme brute des arbres (avant sigmoïde pour un classifieur), comme scikit-learn : x ≤ seuil à gauche, valeur absente selon l'arbre."""
    f, s, g, d, m, v, o = (z[nom + x] for x in ("_f", "_s", "_g", "_d", "_m", "_v", "_o"))
    F = np.asarray(F, np.float64); n = len(F); out = np.full(n, float(z[nom + "_b"][0])); lignes = np.arange(n)
    for o0 in o:
        nd = np.zeros(n, np.int64)
        while True:
            fi = f[o0 + nd]; actif = fi >= 0
            if not actif.any(): break
            x = F[lignes, np.maximum(fi, 0)]
            gauche = np.where(np.isnan(x), m[o0 + nd] == 1, x <= s[o0 + nd])
            nd = np.where(actif, np.where(gauche, g[o0 + nd], d[o0 + nd]), nd)
        out += v[o0 + nd]
    return out


# ---------------------------------------------------------------- calcul en exploitation
# ---------------------------------------------------------------- valeurs atypiques (depuis le 09/12/2026) : même test des voisines que la carte
# Une valeur horaire est écartée quand elle dépasse la médiane des stations voisines (20 au plus, à moins de 150 km, 3 valeurs au moins)
# à la fois de D µg/m³ et d'un rapport (valeur + 5) / (médiane + 5) supérieur à F ; avec moins de 3 voisines, seul un plafond s'applique.
ATYP_R, ATYP_K, ATYP_NMIN, ATYP_C = 150.0, 20, 3, 5.0
ATYP_D = {"NO2": 100, "O3": 150, "PM10": 150, "PM25": 100}
ATYP_F = {"NO2": 4, "O3": 3, "PM10": 5, "PM25": 5}
ATYP_PLAF = {"NO2": 400, "O3": 360, "PM10": 1000, "PM25": 600}

def voisines(lon, lat):
    """Indices des 20 stations les plus proches à moins de 150 km (−1 : pas de voisine), distance sur la sphère."""
    lo, la = np.radians(np.asarray(lon, float)), np.radians(np.asarray(lat, float))
    d = 12742 * np.arcsin(np.sqrt(np.sin((la[:, None] - la[None]) / 2) ** 2 + np.cos(la[:, None]) * np.cos(la[None]) * np.sin((lo[:, None] - lo[None]) / 2) ** 2))
    np.fill_diagonal(d, np.inf); o = np.argsort(d, 1)[:, :ATYP_K]
    return np.where(np.take_along_axis(d, o, 1) <= ATYP_R, o, -1)

def atypiques(V, vo, p, pas=240):
    """Masque des valeurs atypiques de V (station × heure) ; décisions prises sur les valeurs d'origine, par tranches de 240 heures."""
    S, T = V.shape; m = np.zeros((S, T), bool); idx = np.where(vo >= 0, vo, S)
    for a in range(0, T, pas):
        B = V[:, a:a + pas]; W = np.vstack([B, np.full((1, B.shape[1]), np.nan, B.dtype)])[idx]   # station × voisine × heure
        n = np.isfinite(W).sum(1)
        with warnings.catch_warnings(), np.errstate(all="ignore"):
            warnings.simplefilter("ignore", RuntimeWarning); med = np.nanmedian(W, 1)
            t = np.where(n >= ATYP_NMIN, (B - med > ATYP_D[p]) & ((B + ATYP_C) / (med + ATYP_C) > ATYP_F[p]), B > ATYP_PLAF[p])
        m[:, a:a + pas] = t & np.isfinite(B)
    return m

# ---------------------------------------------------------------- correction du biais des particules (depuis le 09/12/2026)
# Les prévisions de particules sous-estiment en hiver (≈ −2 à −4 µg/m³ en décembre 2026, aux trois horizons). On retire une part du biais
# moyen des 7 derniers jours suivis (14 jours au plus en arrière, 4 jours au moins), plafonné à 6 µg/m³, calculé sur la prévision brute :
# biais brut = biais de la prévision émise + correction qu'elle avait reçue (cb du suivi), pour que la correction ne s'efface pas elle-même.
# Essai du 26/11 au 8/12/2026 (sans regarder en avant) : erreur PM2,5 − 2 % (jour même) à − 17 % (après-demain), bonne classe + 2 à + 3 points ;
# correction entière défavorable à la classe des PM10 (stations poussées au-dessus de 20 µg/m³), d'où la moitié seulement. Sans gain pour NO2 et O3.
CORR_PART = {"PM10": 0.5, "PM25": 1.0}
CORR_JOURS, CORR_RECUL, CORR_NMIN, CORR_MAX = 7, 14, 4, 6.0

def correction_biais(J0, f="suivi/prevision_jours.json"):
    """Corrections à retirer des prévisions émises le jour J0 : {"j0" | "j1" | "j2": {polluant: µg/m³}} ; {} si le suivi manque."""
    try: S = json.load(open(f, encoding="utf-8")).get("jours", [])
    except (OSError, ValueError): return {}
    a, b = (J0 - dt.timedelta(days=CORR_RECUL)).isoformat(), J0.isoformat()
    S = sorted((e for e in S if a <= e.get("jour", "") < b), key=lambda e: e["jour"])
    def biais(e, prod, p):
        cb = (e.get("cb") or {}).get(prod) or {}
        if prod == "jm": L = [(v[0], v[5] + (cb.get(th) or {}).get(p, 0)) for th, bl in (e.get("jm") or {}).items() for v in [bl.get(p)] if v]
        else:
            v = (e.get(prod) or {}).get(p); L = [(v[0], v[5] + cb.get(p, 0))] if v else []
        n = sum(x[0] for x in L)
        return (n, sum(x[0] * x[1] for x in L) / n) if n else None
    out = {}
    for cle, prod in (("j0", "jm"), ("j1", "ln"), ("j2", "a2")):
        for p, part in CORR_PART.items():
            r = [x for x in (biais(e, prod, p) for e in S) if x][-CORR_JOURS:]
            if len(r) < CORR_NMIN: continue
            c = part * sum(n * v for n, v in r) / sum(n for n, v in r)
            out.setdefault(cle, {})[p] = round(max(-CORR_MAX, min(CORR_MAX, c)), 1)
    return out

def lire_archive(debut, t0, N, codes):
    """Mesures horaires de l'archive du LCSQA (heure TU) depuis la date debut : {polluant: matrice station × heure}."""
    ix = {c: i for i, c in enumerate(codes)}; X = {p: np.full((len(codes), N), np.nan, np.float32) for p in POLS}
    for f in sorted(glob.glob("archive/lcsqa/*.csv.gz")):
        if os.path.basename(f)[:10] < debut: continue
        with gzip.open(f, "rt", encoding="utf-8") as fi:
            for r in csv.DictReader(fi, delimiter=";"):
                i = ix.get(r["code"])
                if i is None: continue
                try: h = dt.datetime.strptime(r["heure"], "%Y-%m-%d %H").replace(tzinfo=UTC)
                except ValueError: continue
                k = int((h - t0).total_seconds() // 3600)
                if not 0 <= k < N: continue
                for p in POLS:
                    v = r.get(p, "")
                    if v not in ("", None):
                        try: X[p][i, k] = float(v)
                        except ValueError: pass
    return X

def lire_arome(loc, lon, lat):
    """Météo AROME (grille de 0,1°) aux stations, heure par heure : tableau station × (T, vent, pluie, HR, u, v) × heure."""
    g = json.load(open("arome/meteo.json", encoding="utf-8"))["grille"]; ni, nj, T = g["ni"], g["nj"], g["ni"] * g["nj"]
    jj = ((g["lat0"] - np.asarray(lat)) / g["pas"]).astype(int); ii = ((np.asarray(lon) - g["lon0"]) / g["pas"]).astype(int)
    dedans = (jj >= 0) & (jj < nj) & (ii >= 0) & (ii < ni); cell = np.where(dedans, jj * ni + ii, 0)
    M = np.full((len(lon), 6, len(loc)), np.nan, np.float32); cache = {}
    def tampon(nom, taille):
        if nom not in cache:
            b = None
            if os.path.exists(nom):
                x = np.frombuffer(open(nom, "rb").read(), np.uint8)
                if x.size == taille: b = x
            cache[nom] = b
        return cache[nom]
    for i, t in enumerate(loc):
        j, h = t.strftime("%Y-%m-%d"), t.hour
        w = tampon(f"arome/{j}.bin", 24 * 3 * T); ta = tampon(f"arome/ta-{j}.bin", 24 * 2 * T)
        if w is not None:
            base = h * 3 * T; u = w[base + cell].view(np.int8).astype(np.float32); v = w[base + T + cell].view(np.int8).astype(np.float32); p = w[base + 2 * T + cell].astype(np.float32)
            ok = (u != -128) & (v != -128) & dedans; u, v = np.where(ok, u / 4, np.nan), np.where(ok, v / 4, np.nan)
            M[:, 1, i] = np.hypot(u, v); M[:, 4, i] = u; M[:, 5, i] = v; M[:, 2, i] = np.where((p != 255) & dedans, p / 10, np.nan)
        if ta is not None:
            base = h * 2 * T; tt = ta[base + cell].view(np.int8).astype(np.float32); hr = ta[base + T + cell].astype(np.float32)
            M[:, 0, i] = np.where((tt != -128) & dedans, tt / 2, np.nan); M[:, 3, i] = np.where((hr != 255) & dedans, hr, np.nan)
    return M

def cle_paris(t): return t.astimezone(PARIS).strftime("%Y/%m/%d %H")


# ---------------------------------------------------------------- après-demain (J+2, depuis le 08/12/2026)
# Météo : ARPEGE Europe (0,1°) de Météo-France par l'API de prévision d'Open-Meteo (sans clé, licence CC BY 4.0), aux points météo des stations
# de fond (j2_pts_* du fichier des modèles), en lots de 50 points ; agrégée par jour de Paris (meteo_jour) et gardée dans prevision/arpege.json,
# relue toutes les 6 heures (nouvel essai au plus une fois par heure en cas d'échec). Un cache d'un jour précédent qui couvre encore les jours utiles
# sert de repli. Modèle : <POL>_gbj2 (prevision_production_j2.py), appris avec la météo observée et validé avec les prévisions ARPEGE passées.
OM_URL = "https://api.open-meteo.com/v1/forecast"
OM_VARS = ("temperature_2m", "wind_speed_10m", "precipitation", "relative_humidity_2m", "wind_direction_10m")

def arpege_telecharger(lon, lat, lot=50):
    """Météo ARPEGE agrégée par jour de Paris, de l'avant-veille à J+3 : {date : [9 grandeurs ou None par point]}."""
    import urllib.request, urllib.parse, time
    n = len(lon); agr = {}; debut = time.time()
    for i0 in range(0, n, lot):
        if time.time() - debut > 60: raise TimeoutError("lecture d'ARPEGE trop longue")   # l'étape de la tâche de copie dispose de 4 minutes
        q = {"latitude": ",".join("%.4f" % x for x in lat[i0:i0 + lot]), "longitude": ",".join("%.4f" % x for x in lon[i0:i0 + lot]),
             "hourly": ",".join(OM_VARS), "models": "meteofrance_arpege_europe", "past_days": 2, "forecast_days": 4, "timezone": "GMT", "wind_speed_unit": "ms"}
        req = urllib.request.Request(OM_URL + "?" + urllib.parse.urlencode(q), headers={"User-Agent": "IATMO (prévision de la qualité de l'air)"})
        with urllib.request.urlopen(req, timeout=20) as r: js = json.loads(r.read())
        js = js if isinstance(js, list) else [js]
        if len(js) != len(lat[i0:i0 + lot]): raise ValueError("réponse incomplète (%d points sur %d)" % (len(js), len(lat[i0:i0 + lot])))
        for k, o in enumerate(js):
            h = o["hourly"]; ts = [dt.datetime.fromisoformat(t).replace(tzinfo=UTC).astimezone(PARIS) for t in h["time"]]
            serie = {v: np.array([np.nan if x is None else x for x in h.get(v, [None] * len(ts))], np.float32) for v in OM_VARS}
            par = {}
            for j, t in enumerate(ts): par.setdefault(t.date(), []).append(j)
            for d, ij in par.items():
                ij = np.array(ij); m = meteo_jour(serie["temperature_2m"][ij], serie["wind_speed_10m"][ij], serie["precipitation"][ij],
                                                  serie["relative_humidity_2m"][ij], serie["wind_direction_10m"][ij], [ts[j].hour for j in ij])
                agr.setdefault(d.isoformat(), [None] * n)[i0 + k] = None if m is None else [round(x, 2) for x in m]
        time.sleep(1)
    return agr

def arpege(z, J0, fichier="prevision/arpege.json"):
    """Météo ARPEGE agrégée par jour : {date : tableau points × 9 (NaN si absente)}, ou None."""
    lon, lat = z["j2_pts_lon"], z["j2_pts_lat"]; n = len(lon); maint = dt.datetime.now(UTC)
    try: c = json.load(open(fichier, encoding="utf-8"))
    except (OSError, ValueError): c = {}
    def age(cle):
        try: return (maint - dt.datetime.fromisoformat(c[cle])).total_seconds() / 3600
        except (KeyError, TypeError, ValueError): return 1e9
    frais = c.get("n") == n and c.get("jour") == J0.isoformat() and age("lu") < 6
    if not frais and age("essai") >= 1 and not os.environ.get("IATMO_SANS_RESEAU"):
        c["essai"] = maint.isoformat(timespec="seconds")
        try:
            jours = arpege_telecharger(lon, lat)
            c = {"version": 1, "source": "ARPEGE Europe 0,1° (Météo-France), API de prévision d'Open-Meteo (CC BY 4.0), modèle meteofrance_arpege_europe",
                 "jour": J0.isoformat(), "n": n, "lu": maint.isoformat(timespec="seconds"), "essai": c["essai"], "grandeurs": list(NOMS_MJ), "jours": jours}
            print("ARPEGE lu :", n, "points,", ", ".join(sorted(jours)))
        except Exception as e: print("ARPEGE : échec de la lecture", repr(e)[:200])
        os.makedirs(os.path.dirname(fichier), exist_ok=True)
        with open(fichier, "w", encoding="utf-8") as g: json.dump(c, g, ensure_ascii=False, separators=(",", ":"))
    if c.get("n") != n or not c.get("jours"): return None
    out = {}
    for d, v in c["jours"].items(): out[d] = np.array([[np.nan] * 9 if x is None else x for x in v], np.float32)
    return out, c.get("lu", "")

# ---------------------------------------------------------------- AROME 0,025° via Open-Meteo (depuis le 10/12/2026) : inversion, rayonnement, nébulosité
# Mêmes points et même source qu'à l'apprentissage (archive des prévisions d'Open-Meteo, histo/meteo_arome025/) : écarts de température
# 50, 100 et 200 m − 2 m (inversions), rayonnement solaire, nébulosité. Forêts « _gbdc » (jour même) et « _gbd48c » (lendemain) ; les forêts
# d'origine servent pour les lignes où ces données manquent. Test à l'aveugle 2024-2025 → 2026 : erreur − 4 à − 5 % (NO2), − 3 % (O3).
OM025_VARS = ("temperature_2m", "temperature_50m", "temperature_100m", "temperature_200m", "shortwave_radiation", "cloud_cover")

def entrees_cl(s, t, k, Q):
    """6 entrées AROME 0,025° : ΔT50, ΔT100, ΔT200, rayonnement, nébulosité à l'heure visée, ΔT100 à l'heure de base (Q : lignes × 5 × heures)."""
    tt = t + k
    return np.column_stack([Q[s, 0, tt], Q[s, 1, tt], Q[s, 2, tt], Q[s, 3, tt], Q[s, 4, tt], Q[s, 1, t]]).astype(np.float32)

def derive_cl(V):
    """Grandeurs d'Open-Meteo (points × 6 × heures : T2, T50, T100, T200, rayonnement, nébulosité) → ΔT50, ΔT100, ΔT200, rayonnement, nébulosité."""
    return np.stack([V[:, 1] - V[:, 0], V[:, 2] - V[:, 0], V[:, 3] - V[:, 0], V[:, 4], V[:, 5]], 1)

def arome025_telecharger(lon, lat, lot=50, delai=100):
    """Série horaire (TU) d'AROME France 0,025° de l'avant-veille au surlendemain, lots de 50 points ; s'arrête au premier échec ou au bout de
    `delai` secondes et rend ce qui est lu : (première heure ou None, tableau points × 6 × heures, erreur ou None)."""
    import urllib.request, urllib.parse, urllib.error, time
    n = len(lon); debut = time.time(); h0 = V = None; err = None
    for i0 in range(0, n, lot):
        if time.time() - debut > delai: err = "délai de %d s atteint après %d points sur %d" % (delai, i0, n); break
        q = {"latitude": ",".join("%.4f" % x for x in lat[i0:i0 + lot]), "longitude": ",".join("%.4f" % x for x in lon[i0:i0 + lot]),
             "hourly": ",".join(OM025_VARS), "models": "meteofrance_arome_france", "past_days": 2, "forecast_days": 3, "timezone": "GMT"}
        req = urllib.request.Request(OM_URL + "?" + urllib.parse.urlencode(q), headers={"User-Agent": "IATMO (prévision de la qualité de l'air)"})
        t1 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=30) as r: js = json.loads(r.read())
        except urllib.error.HTTPError as e:
            err = "HTTP %d au lot %d : %s" % (e.code, i0 // lot + 1, e.read().decode("utf-8", "replace")[:200]); break
        except Exception as e: err = "lot %d : %s (%.0f s)" % (i0 // lot + 1, repr(e)[:150], time.time() - t1); break
        js = js if isinstance(js, list) else [js]
        if len(js) != len(lat[i0:i0 + lot]): err = "réponse incomplète (%d points sur %d)" % (len(js), len(lat[i0:i0 + lot])); break
        for k, o in enumerate(js):
            h = o.get("hourly") or {}
            if not h.get("time"): continue
            if h0 is None: h0 = h["time"][0]; V = np.full((n, len(OM025_VARS), len(h["time"])), np.nan, np.float32)
            if h["time"][0] != h0: continue
            for vi, v in enumerate(OM025_VARS):
                x = np.array([np.nan if y is None else y for y in h.get(v, [])], np.float32)[:V.shape[2]]; V[i0 + k, vi, :len(x)] = x
        time.sleep(1)
    return h0, V, err

def arome025(z, t0, N, fichier="prevision/arome025.json.gz"):
    """Entrées AROME 0,025° aux points « cl_pts » pour les N heures depuis t0 (TU) : (tableau points × 5 × N, NaN si absent ; heure de lecture), ou None.
    Lecture d'Open-Meteo toutes les 3 heures (un calcul AROME) ; lecture partielle (délai, erreur) gardée et complétée 10 minutes plus tard pour les
    points manquants ; nouvel essai une heure après un échec complet. Cache sur la branche donnees, avec la dernière erreur (« erreur »)."""
    if "cl_pts_lon" not in z.files: return None
    lon, lat = z["cl_pts_lon"], z["cl_pts_lat"]; n = len(lon); maint = dt.datetime.now(UTC)
    try:
        with gzip.open(fichier, "rt", encoding="utf-8") as g: c = json.load(g)
    except (OSError, ValueError, EOFError): c = {}
    def age(cle):
        try: return (maint - dt.datetime.fromisoformat(c[cle])).total_seconds() / 3600
        except (KeyError, TypeError, ValueError): return 1e9
    V0 = None
    if c.get("n") == n and c.get("valeurs"):
        V0 = np.array(c["valeurs"], np.float32); V0[V0 == -9999] = np.nan; V0 /= 10
    lus = np.isfinite(V0[:, 0]).any(1) if V0 is not None else np.zeros(n, bool)
    frais = V0 is not None and age("lu") < 3; complet = bool(lus.all())
    if not (frais and complet) and age("essai") >= (0.15 if frais else 1) and not os.environ.get("IATMO_SANS_RESEAU"):
        c["essai"] = maint.isoformat(timespec="seconds")
        cibles = np.flatnonzero(~lus) if frais else np.arange(n)
        h0, Vn, err = arome025_telecharger(lon[cibles], lat[cibles])
        if h0 is not None:
            if frais and h0 == c.get("t0") and Vn.shape[2] == V0.shape[2]: V = V0; lu = c["lu"]
            else: V = np.full((n, len(OM025_VARS), Vn.shape[2]), np.nan, np.float32); lu = c["essai"]
            ok = np.isfinite(Vn[:, 0]).any(1); V[cibles[ok]] = Vn[ok]
            nl = int(np.isfinite(V[:, 0]).any(1).sum())
            c = {"version": 1, "source": "AROME France 0,025° (Météo-France), API de prévision d'Open-Meteo (CC BY 4.0), modèle meteofrance_arome_france",
                 "n": n, "lu": lu, "essai": c["essai"], "t0": h0, "points_lus": nl, "erreur": err, "grandeurs": list(OM025_VARS),
                 "format": "valeurs[point][grandeur][heure] × 10, entiers, -9999 si absent ; heures TU depuis t0",
                 "valeurs": np.where(np.isfinite(V), np.round(V * 10), -9999).astype(np.int32).tolist()}
            V0 = V
            print("AROME 0,025° (Open-Meteo) :", nl, "points lus sur", n, "depuis", h0, "| erreur :", err or "aucune")
        else:
            c["erreur"] = err; print("AROME 0,025° (Open-Meteo) : échec de la lecture", err)
        os.makedirs(os.path.dirname(fichier), exist_ok=True)
        with gzip.open(fichier, "wt", encoding="utf-8") as g: json.dump(c, g, separators=(",", ":"))
    if V0 is None or not c.get("t0"): return None
    D = derive_cl(V0); off = int((dt.datetime.fromisoformat(c["t0"]).replace(tzinfo=UTC) - t0).total_seconds() // 3600)
    Q = np.full((n, 5, N), np.nan, np.float32); a, b = max(0, off), min(N, off + D.shape[2])
    if b > a: Q[:, :, a:b] = D[:, :, a - off:b - off]
    return Q, c.get("lu", "")

# ---------------------------------------------------------------- CAMS Europe (PM10 de demain et d'après-demain en métropole)
# PM10 et poussières désertiques au sol prévus par l'ensemble CAMS Europe (0,1°, calcul de 0 h TU, 96 heures), copiés aux stations sur la branche
# « cams » du dépôt (cams_archive.py), sans clé. À chaque heure, le calcul le plus récent l'emporte ; quatre calculs gardés dans
# prevision/cams_metropole.json.gz, relus au plus une fois par heure. Le calcul du jour n'arrive qu'en début d'après-midi : le matin, celui de la veille sert.
CAMS_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/cams/cams/"

def cams_lire(nom):
    """Contenu d'un fichier de la branche cams."""
    import urllib.request
    base = os.environ.get("IATMO_CAMS_URL") or CAMS_URL
    with urllib.request.urlopen(urllib.request.Request(base + nom, headers={"User-Agent": "IATMO (prévision de la qualité de l'air)"}), timeout=15) as r: return r.read()

def cams_metropole(codes, J0, t0, N, fichier="prevision/cams_metropole.json.gz"):
    """(PM10, poussières, dernier calcul) de CAMS Europe aux stations, heure par heure depuis t0 (TU) : deux tableaux station × N, NaN si absent ;
    None si le dernier calcul date d'avant la veille de J0 (après-demain n'y serait pas couvert)."""
    maint = dt.datetime.now(UTC); veille = (J0 - dt.timedelta(days=1)).isoformat() + "-00"
    try:
        with gzip.open(fichier, "rt", encoding="utf-8") as g: c = json.load(g)
    except (OSError, ValueError, EOFError): c = {}
    C = c.get("calculs") or {}
    try: age = (maint - dt.datetime.fromisoformat(c["essai"])).total_seconds() / 3600
    except (KeyError, TypeError, ValueError): age = 1e9
    if age >= 1 and not os.environ.get("IATMO_SANS_RESEAU"):
        try:
            dernier = json.loads(cams_lire("etat.json"))["europe"]["dernier"]; voulus = set(codes)
            for d in range(4):
                n = (J0 - dt.timedelta(days=d)).isoformat() + "-00"
                if n in C or n > dernier: continue
                try:
                    j = json.loads(gzip.decompress(cams_lire("europe/%s.json.gz" % n)))
                    C[n] = {v: {k: x for k, x in j["valeurs"][v].items() if k in voulus} for v in ("pm10", "poussiere")}
                except Exception as e: print("CAMS Europe", n, ": échec", repr(e)[:120])
        except Exception as e: print("CAMS Europe : échec de la lecture", repr(e)[:150])
        lim = (J0 - dt.timedelta(days=4)).isoformat(); C = {n: v for n, v in C.items() if n[:10] >= lim}
        os.makedirs(os.path.dirname(fichier) or ".", exist_ok=True)
        with gzip.open(fichier, "wt", encoding="utf-8") as g:
            json.dump({"version": 1, "source": "PM10 et poussières désertiques au sol, CAMS Europe (Copernicus), par Open-Meteo et la branche cams ; heure par heure depuis "
                       "0 h TU du jour du calcul, µg/m³", "essai": maint.isoformat(timespec="seconds"), "calculs": C}, g, ensure_ascii=False, separators=(",", ":"))
    C = {n: v for n, v in C.items() if n[:10] <= J0.isoformat()}
    if max(C, default="") < veille: return None
    R = {v: np.full((len(codes), N), np.nan, np.float32) for v in ("pm10", "poussiere")}
    for n in sorted(C):                                                      # du plus ancien au plus récent
        h0 = int((dt.datetime.fromisoformat(n[:10]).replace(tzinfo=UTC) - t0).total_seconds() // 3600)
        for v, T in R.items():
            for i, code in enumerate(codes):
                x = C[n][v].get(code)
                if not x: continue
                x = np.array([np.nan if u is None else u for u in x], np.float32); a, b = max(0, h0), min(N, h0 + len(x))
                if a < b: y = x[a - h0:b - h0]; T[i, a:b] = np.where(np.isfinite(y), y, T[i, a:b])
    return R["pm10"], R["poussiere"], max(C)

def prevoir_j2(z, J0, loc, HL, KEY, X, ix, corr=None, cams=None):
    """Indice journalier prévu pour après-demain (J0 + 2) aux stations de fond de métropole : {code : [NO2, O3, PM10, PM2,5]} ;
    corr : correction de biais retirée par polluant ; cams : résultat de cams_metropole aux stations des PM10, depuis la première heure de loc."""
    corr = corr or {}
    if "j2_pts_lon" not in z.files: return None
    r = arpege(z, J0)
    if not r: return None
    met, lu = r; D2 = J0 + dt.timedelta(days=2); Dm1, D1 = J0 - dt.timedelta(days=1), J0 + dt.timedelta(days=1)
    if not all(d.isoformat() in met for d in (Dm1, D1, D2)): print("ARPEGE : jours utiles absents du cache"); return None
    jours, start, stop = jours_paris(loc); iD = jours.index(J0); fer = feries(range(jours[0].year, D2.year + 1))
    dkey = np.array([cle_jour(d, fer) for d in jours]); kt = cle_jour(D2, fer)
    out = {"jour": D2.isoformat(), "experimental": True, "meteo": "ARPEGE Europe (Météo-France) via Open-Meteo, lue le " + lu,
           "methode": "indice journalier = climatologie du jour + correction apprise (écarts des derniers jours, météo ARPEGE prévue)",
           "format": "stations : code → indice journalier prévu [NO2 maximum horaire, O3 maximum horaire, PM10 moyenne, PM2,5 moyenne] en µg/m³, null si non prévu",
           "stations_par_polluant": {}, "stations": {}}
    for pi, p in enumerate(POLS):
        if p + "_gbj2_f" not in z.files: continue
        codes = [str(c) for c in z[p + "_codes"]]; rows = np.array([ix[c] for c in codes]); Xp = X[p][rows]
        A = Xp - z[p + "_clim"][:, KEY].astype(np.float32); I = indice_jour(Xp, p, start, stop)
        CD = z[p + "_j2_climd"].astype(np.float32); E = I - CD[:, dkey]; AM = ecart_matin(A, HL, start, stop); L30 = niveau30_jour(E)
        pt = z[p + "_j2_pt"].astype(int); S = len(codes)
        wk, wt, wt1 = met[Dm1.isoformat()][pt], met[D2.isoformat()][pt], met[D1.isoformat()][pt]
        F = entrees_j2(E[:, iD - 1], E[:, iD - 2], AM[:, iD], L30[:, iD], np.full(S, D2.timetuple().tm_yday, np.float32), np.full(S, kt % 2, np.float32),
                       CD[:, kt], CD[:, dkey[iD - 1]], wk, wt, wt1)
        ok = np.isfinite(E[:, iD - 1]) & np.isfinite(E[:, iD - 2]) & np.isfinite(wk).all(1) & np.isfinite(wt).all(1) & np.isfinite(wt1).all(1)
        if ok.sum() < 10: continue
        brut = np.full(S, np.nan)
        if cams and p == "PM10" and p + "_gbj2k_f" in z.files:               # PM10 : forêt avec CAMS Europe, là où ses entrées existent
            t0 = loc[0].astimezone(UTC); hc = [(t0 + dt.timedelta(hours=k)).astimezone(PARIS) for k in range(cams[0].shape[1])]
            jc, dc, fc = jours_paris(hc); PJ, DJ = (indice_jour(a, "PM10", dc, fc) for a in cams[:2]); a, b, c = (jc.index(d) for d in (D2, D1, Dm1))
            Fk = entrees_cams_j(DJ[:, a], DJ[:, b], PJ[:, a], PJ[:, b], PJ[:, c]); k = ok & np.isfinite(Fk).all(1)
            if k.any(): brut[k] = foret(z, p + "_gbj2k", np.hstack([F[k], Fk[k]])); out["cams"] = {"calcul": cams[2], "stations": int(k.sum())}
        reste = ok & ~np.isfinite(brut)
        if reste.any(): brut[reste] = foret(z, p + "_gbj2", F[reste])
        pred = np.maximum(0, CD[ok, kt] + brut[ok] - corr.get(p, 0))
        for s, v in zip(np.flatnonzero(ok), pred): out["stations"].setdefault(codes[s], [None] * 4)[pi] = round(float(v), 1)
        out["stations_par_polluant"][p] = int(ok.sum())
    return out if out["stations"] else None

# ---------------------------------------------------------------- outre-mer : PM10 de demain et d'après-demain
# Moyenne journalière des PM10 (jour local) aux stations de Guadeloupe, de Martinique et de Guyane : moyenne de la station + écart prévu par une
# forêt (om_gb1 : demain ; om_gb2 : après-demain) à partir de 10 entrées : écarts de la veille et de l'avant-veille de l'émission, niveau des
# 30 derniers jours, saison, moyenne de la station, territoire, et poussières désertiques au sol du modèle CAMS mondial (jour visé, sa veille,
# dernier jour écoulé). Apprise sur 2023 - novembre 2026 (Geod'air 2025-2026 ; OpenAQ 2023-2024, sans la Guadeloupe). Mesures absentes : la forêt
# prévoit quand même, avec les seules poussières. Poussières : branche « cams » du dépôt (cams_archive.py), sans clé ; moyennes journalières gardées dans
# prevision/cams_outremer.json, relues au plus une fois par heure. Heures des mesures d'outre-mer dans l'archive : heure locale.
OM_TERRITOIRES = (("971", -4), ("972", -4), ("973", -3))                     # ordre des codes om_ter ; décalage de l'heure locale sur le temps universel

def cams_jours(calcul, dec):
    """Poussières d'un calcul CAMS mondial en moyennes par jour local : {date : {station : µg/m³}}, jours entièrement couverts seulement ;
    dec : décalage horaire de chaque station voulue."""
    t0 = dt.datetime.fromisoformat(calcul["calcul"].replace("Z", "+00:00")); t0 = t0 if t0.tzinfo else t0.replace(tzinfo=UTC)
    pas = calcul["pas_h"]["poussiere"]; out = {}
    for c, v in calcul["valeurs"]["poussiere"].items():
        if c not in dec: continue
        par = {}
        for i, x in enumerate(v): par.setdefault((t0 + dt.timedelta(hours=i * pas + dec[c])).date().isoformat(), []).append(x)
        for d, l in par.items():
            if len(l) == 24 // pas and None not in l: out.setdefault(d, {})[c] = round(sum(l) / len(l), 3)
    return out

def cams_poussieres(dec, J0, fichier="prevision/cams_outremer.json"):
    """({date : {station : poussières}}, nom du dernier calcul) : pour chaque jour, le calcul le plus récent qui le couvre en entier."""
    maint = dt.datetime.now(UTC)
    try: c = json.load(open(fichier, encoding="utf-8"))
    except (OSError, ValueError): c = {}
    C = c.get("calculs") or {}; veille = (J0 - dt.timedelta(days=1)).isoformat() + "-00"
    try: age = (maint - dt.datetime.fromisoformat(c["essai"])).total_seconds() / 3600
    except (KeyError, TypeError, ValueError): age = 1e9
    if age >= 1 and not os.environ.get("IATMO_SANS_RESEAU"):
        try:
            dernier = json.loads(cams_lire("etat.json"))["monde"]["dernier"]
            for n in (dernier, dernier[:10] + "-00", veille):
                if n in C or n > dernier: continue
                try: C[n] = cams_jours(json.loads(gzip.decompress(cams_lire("monde/%s.json.gz" % n))), dec)
                except Exception as e: print("CAMS", n, ": échec", repr(e)[:120])
        except Exception as e: print("CAMS outre-mer : échec de la lecture", repr(e)[:150])
        lim = (J0 - dt.timedelta(days=4)).isoformat(); C = {n: v for n, v in C.items() if n[:10] >= lim}
        os.makedirs(os.path.dirname(fichier) or ".", exist_ok=True)
        with open(fichier, "w", encoding="utf-8") as g:
            json.dump({"version": 1, "source": "poussières désertiques au sol, CAMS mondial (Copernicus), par Open-Meteo et la branche cams ; moyenne du jour local, µg/m³",
                       "essai": maint.isoformat(timespec="seconds"), "calculs": C}, g, ensure_ascii=False, separators=(",", ":"))
    out = {}
    for n in sorted(C):
        for d, v in C[n].items(): out.setdefault(d, {}).update(v)            # le plus récent l'emporte
    return out, max(C, default="")

def mesures_outremer(codes, J0, nj=33):
    """Moyenne journalière des PM10 (jour local, 18 heures valides au moins) des nj jours avant J0 : station × jour, le dernier étant la veille."""
    ix = {c: i for i, c in enumerate(codes)}; S = np.zeros((len(codes), nj)); n = np.zeros((len(codes), nj), int)
    for k in range(nj):
        j = (J0 - dt.timedelta(days=nj - k)).isoformat(); f = "archive/lcsqa/%s.csv.gz" % j
        if not os.path.exists(f): continue
        with gzip.open(f, "rt", encoding="utf-8") as fi:
            for r in csv.DictReader(fi, delimiter=";"):
                i = ix.get(r["code"])
                if i is None or r["heure"][:10] != j: continue
                try: v = float(r.get("PM10") or "nan")
                except ValueError: continue
                if -5 <= v <= 1000: S[i, k] += v; n[i, k] += 1
    return np.where(n >= 18, S / np.maximum(n, 1), np.nan).astype(np.float32)

def prevoir_outremer(z, J0):
    """PM10 (moyenne du jour local) prévues pour J0 + 1 et J0 + 2 aux stations de Guadeloupe, de Martinique et de Guyane, ou None."""
    if "om_gb1_f" not in z.files: return None
    codes = [str(c) for c in z["om_codes"]]; ter = z["om_ter"].astype(int); moy = z["om_moy"].astype(np.float32); S = len(codes)
    P, calcul = cams_poussieres({c: OM_TERRITOIRES[t][1] for c, t in zip(codes, ter)}, J0)
    if calcul[:10] < (J0 - dt.timedelta(days=2)).isoformat(): return None    # poussières trop anciennes (copie de CAMS arrêtée) : pas de prévision
    def pous(d): v = P.get((J0 + dt.timedelta(days=d)).isoformat(), {}); return np.array([v.get(c, np.nan) for c in codes], np.float32)
    I = mesures_outremer(codes, J0); E = I - moy[:, None]
    L30 = niveau30_jour(np.column_stack([E, np.full(S, np.nan, np.float32)]))[:, -1]; jours = {}
    for h in (1, 2):
        D = J0 + dt.timedelta(days=h); a = 2 * np.pi * D.timetuple().tm_yday / 365.25
        F = np.column_stack([E[:, -1], E[:, -2], L30, np.full(S, np.sin(a)), np.full(S, np.cos(a)), moy, ter, pous(h), pous(h - 1), pous(-1)])
        ok = np.isfinite(F[:, 7]) & np.isfinite(F[:, 8])                     # pas de prévision sans les poussières du jour visé et de sa veille
        if ok.any():
            v = np.maximum(0, moy[ok] + foret(z, "om_gb%d" % h, F[ok]))
            jours[D.isoformat()] = {codes[s]: round(float(x), 1) for s, x in zip(np.flatnonzero(ok), v)}
    if not jours: return None
    return {"experimental": True, "polluant": "PM10", "cams": calcul, "stations_mesurees_veille": int(np.isfinite(E[:, -1]).sum()),
            "methode": "moyenne de la station + écart prévu par une forêt (mesures des derniers jours, saison, poussières désertiques de CAMS mondial)",
            "format": "jours : date → code → moyenne journalière prévue des PM10 (jour local, µg/m³) ; erreur : écart quadratique selon le niveau prévu (bornes)",
            "erreur": dict({t: [float(x) for x in z["om_sig"][i]] for i, (t, _) in enumerate(OM_TERRITOIRES)}, bornes=[float(x) for x in z["om_bornes"]]),
            "jours": jours}

def main(fichier):
    z = np.load(fichier, allow_pickle=False)
    maint = dt.datetime.now(PARIS); J0 = maint.date()
    if os.environ.get("IATMO_MAINTENANT"):                                  # essais sur un jour passé (heure de Paris, AAAA-MM-JJTHH:MM)
        maint = dt.datetime.fromisoformat(os.environ["IATMO_MAINTENANT"]).replace(tzinfo=PARIS); J0 = maint.date()
    t0 = dt.datetime.combine(J0 - dt.timedelta(days=32), dt.time(0), PARIS).astimezone(UTC)
    tf = dt.datetime.combine(J0 + dt.timedelta(days=2), dt.time(0), PARIS).astimezone(UTC)
    N = int((tf - t0).total_seconds() // 3600); loc, HL, TY, DOY, KEY = calendrier(t0, N)
    now_i = int((maint.astimezone(UTC) - t0).total_seconds() // 3600)
    fin_i = int((dt.datetime.combine(J0, dt.time(23), PARIS).astimezone(UTC) - t0).total_seconds() // 3600)   # 23 h de Paris
    tous = sorted({str(c) for p in POLS for c in z[p + "_codes"]})
    X = lire_archive((J0 - dt.timedelta(days=33)).isoformat(), t0, N, tous); ix = {c: i for i, c in enumerate(tous)}
    co = {}
    for p in POLS:
        for c, lo, la in zip(z[p + "_codes"], z[p + "_lon"], z[p + "_lat"]): co[str(c)] = (float(lo), float(la))
    vo = voisines([co[c][0] for c in tous], [co[c][1] for c in tous]); ecart = {}
    for p in POLS:                                                           # valeurs atypiques retirées avant tout calcul
        m = atypiques(X[p], vo, p); X[p][m] = np.nan
        if m.any(): ecart[p] = int(m.sum())
    CB = correction_biais(J0)
    Mt = lire_arome(loc, [co[c][0] for c in tous], [co[c][1] for c in tous])
    try: RCL = arome025(z, t0, N)
    except Exception as e: RCL = None; print("AROME 0,025° : entrées indisponibles", repr(e)[:150])
    try: CAM = cams_metropole([str(c) for c in z["PM10_codes"]], J0, t0, N + 48) if "PM10_gbd48k_f" in z.files else None
    except Exception as e: CAM = None; print("CAMS Europe : entrées indisponibles", repr(e)[:150])
    nb_cams = [0, 0]                                                         # lignes de PM10 de demain prévues avec / sans CAMS Europe
    nb_cl = [0, 0]                                                           # lignes prévues avec / sans les entrées AROME 0,025°
    sortie = {"version": 1, "modele": str(z["version"]), "emis": maint.isoformat(timespec="seconds"), "jour": J0.isoformat(),
              "heures": [], "base": {}, "stations_par_polluant": {}, "stations": {},
              "methode": "Clim(t+k) + α(k)·[C(t) − Clim(t)] + correction GBd ; météo AROME de la copie (grille de 0,1°)",
              "format": "stations : code → valeurs [NO2, O3, PM10, PM2,5] en µg/m³ pour chaque heure de « heures » (heure de Paris), null si non prévue"}
    if CB: sortie["correction"] = dict(CB, methode="biais moyen des 7 derniers jours suivis (prévision brute), retiré des valeurs prévues : "
                                       "moitié pour les PM10, entier pour les PM2,5 ; j0 jour même, j1 lendemain, j2 après-demain (µg/m³)")
    if ecart: sortie["valeurs_atypiques"] = dict(ecart, texte="valeurs horaires des 33 derniers jours retirées par le test des stations voisines")
    if RCL: sortie["meteo_arome025"] = {"lu": RCL[1], "texte": "écarts de température 50, 100 et 200 m − 2 m, rayonnement et nébulosité d'AROME 0,025° "
                                        "(Open-Meteo), entrées des forêts _gbdc et _gbd48c"}
    val, val1 = {}, {}                                                       # jour même ; lendemain (modèle à 48 h, si présent)
    J1 = J0 + dt.timedelta(days=1)
    deb1_i = int((dt.datetime.combine(J1, dt.time(0), PARIS).astimezone(UTC) - t0).total_seconds() // 3600)
    fin1_i = int((dt.datetime.combine(J1, dt.time(23), PARIS).astimezone(UTC) - t0).total_seconds() // 3600)
    for pi, p in enumerate(POLS):
        codes = [str(c) for c in z[p + "_codes"]]; rows = np.array([ix[c] for c in codes])
        Xp = X[p][rows]; M = Mt[rows]; CL = z[p + "_clim"][:, KEY].astype(np.float32); A = Xp - CL; L30 = niveau30(A); ALK = z[p + "_alpha"]
        Qs = RCL[0][z[p + "_cl_pt"].astype(int)] if (RCL and p + "_cl_pt" in z.files) else None
        n_h = np.isfinite(Xp).sum(0); recent = n_h[max(0, now_i - 48):now_i + 1]
        if not len(recent) or recent.max() < 10: continue
        seuil = 0.4 * recent.max(); h0 = max(i for i in range(max(0, now_i - 48), now_i + 1) if n_h[i] >= seuil)
        h0 = int(h0); sortie["base"][p] = cle_paris(t0 + dt.timedelta(hours=h0))
        ts_st = {}
        for s in range(len(codes)):
            fin_mes = [i for i in range(h0 - 3, h0 + 1) if np.isfinite(A[s, i])]
            if fin_mes: ts_st[s] = fin_mes[-1]
        def prevoir(deb, fin, kmax, nom_gbd, alpha, dest, corr=0.0):
            S, T, Kk = [], [], []
            for s, ts in ts_st.items():
                for tt in range(deb, fin + 1):
                    if 1 <= tt - ts <= kmax: S.append(s); T.append(ts); Kk.append(tt - ts)
            if not S: return 0
            S, T, Kk = np.array(S), np.array(T), np.array(Kk)
            F = entrees(S, T, Kk, HL, TY, DOY, CL, A, L30, M); brut = np.zeros(len(S)); okc = np.zeros(len(S), bool)
            if Qs is not None and nom_gbd + "c_f" in z.files:                 # forêt avec les entrées AROME 0,025°, là où elles existent
                Fc = entrees_cl(S, T, Kk, Qs); okc = np.isfinite(Fc).all(1)
                if okc.any(): brut[okc] = foret(z, nom_gbd + "c", np.hstack([F[okc], Fc[okc]]))
            if (~okc).any(): brut[~okc] = foret(z, nom_gbd, F[~okc])
            if nom_gbd == "PM10_gbd48":                                      # PM10 de demain : forêt avec CAMS Europe en plus, là où ses entrées existent
                okk = np.zeros(len(S), bool)
                if CAM is not None and Qs is not None:
                    Fk = entrees_cams_h(S, T, Kk, CAM[0], CAM[1]); okk = okc & np.isfinite(Fk).all(1)
                    if okk.any(): brut[okk] = foret(z, nom_gbd + "k", np.hstack([F[okk], Fc[okk], Fk[okk]]))
                nb_cams[0] += int(okk.sum()); nb_cams[1] += int((~okk).sum())
            nb_cl[0] += int(okc.sum()); nb_cl[1] += int((~okc).sum())
            pred = np.maximum(0, CL[S, T + Kk] + alpha[Kk] * A[S, T] + brut - corr)
            for s, tt, v in zip(S, T + Kk, pred):
                if np.isfinite(v): dest.setdefault(codes[s], {}).setdefault(int(tt), [None] * 4)[pi] = round(float(v), 1)
            return int(len(set(S.tolist())))
        n0 = prevoir(h0 + 1, fin_i, K, p + "_gbd", ALK, val, CB.get("j0", {}).get(p, 0.0))
        if n0: sortie["stations_par_polluant"][p] = n0
        if p + "_gbd48_f" in z.files:
            n1 = prevoir(deb1_i, fin1_i, 48, p + "_gbd48", z[p + "_alpha48"], val1, CB.get("j1", {}).get(p, 0.0))
            if n1: sortie.setdefault("lendemain", {"jour": J1.isoformat(), "experimental": True, "stations_par_polluant": {}})["stations_par_polluant"][p] = n1
        if p == "O3" and "o3_130_f" in z.files:
            hl0 = int(HL[h0])
            if H0_CLASSIFIEUR[0] <= hl0 <= H0_CLASSIFIEUR[1]:
                ok = np.array([s for s in range(len(codes)) if np.isfinite(A[s, h0])])
                if len(ok):
                    Fj = entrees_jour(ok, np.full(len(ok), h0), hl0, Xp, A, CL, L30, M, TY, DOY)
                    pr = 1 / (1 + np.exp(-foret(z, "o3_130", Fj)))
                    sortie["o3_130"] = {"base": sortie["base"][p], "stations": int(len(ok)),                 # probabilités de 0,01 au moins
                                        "probabilites": {codes[s]: round(float(q), 2) for s, q in zip(ok, pr) if q >= 0.01}}
    heures = sorted({i for r in val.values() for i in r}); sortie["heures"] = [cle_paris(t0 + dt.timedelta(hours=i)) for i in heures]
    if "meteo_arome025" in sortie: sortie["meteo_arome025"]["lignes_avec_sans"] = nb_cl
    for c, r in val.items(): sortie["stations"][c] = [r.get(i) for i in heures]
    if val1:                                                                 # lendemain, 0 h à 23 h de Paris : même format que le jour même
        h1 = list(range(deb1_i, fin1_i + 1)); L = sortie["lendemain"]
        L["heures"] = [cle_paris(t0 + dt.timedelta(hours=i)) for i in h1]; L["stations"] = {c: [r.get(i) for i in h1] for c, r in val1.items()}
        if nb_cams[0]: L["cams"] = {"calcul": CAM[2], "lignes_avec_sans": nb_cams}
    try:                                                                     # après-demain : indice journalier (expérimental), un échec n'empêche pas le reste
        ap = prevoir_j2(z, J0, loc, HL, KEY, X, ix, CB.get("j2"), CAM)
        if ap: sortie["apres"] = ap
    except Exception as e: print("après-demain : échec", repr(e)[:200])
    try:                                                                     # outre-mer : PM10 de demain et d'après-demain (expérimental), idem
        om = prevoir_outremer(z, J0)
        if om: sortie["outremer"] = om
    except Exception as e: print("outre-mer : échec", repr(e)[:200])
    os.makedirs("prevision/archive", exist_ok=True)
    txt = json.dumps(sortie, ensure_ascii=False, separators=(",", ":"))
    open("prevision/derniere.json", "w", encoding="utf-8").write(txt)
    fa = f"prevision/archive/{J0.isoformat()}-{maint.hour:02d}.json.gz"
    if not os.path.exists(fa):
        with gzip.open(fa, "wt", encoding="utf-8") as g: g.write(txt)
    lim = (J0 - dt.timedelta(days=60)).isoformat()
    for f in glob.glob("prevision/archive/*.json.gz"):
        if os.path.basename(f)[:10] < lim: os.remove(f)
    print("prévision :", {p: (sortie["base"].get(p), sortie["stations_par_polluant"].get(p)) for p in POLS}, "| heures", (sortie["heures"] or ["—"])[0], "→", (sortie["heures"] or ["—"])[-1],
          "| ozone > 130 :", len((sortie.get("o3_130") or {}).get("probabilites", {})), "stations",
          "| lendemain :", (sortie.get("lendemain") or {}).get("stations_par_polluant"),
          "| après-demain :", (sortie.get("apres") or {}).get("jour"), (sortie.get("apres") or {}).get("stations_par_polluant"),
          "| PM10 avec CAMS Europe :", (sortie.get("lendemain") or {}).get("cams"), (sortie.get("apres") or {}).get("cams"),
          "| outre-mer (PM10) :", {d: len(v) for d, v in (sortie.get("outremer") or {}).get("jours", {}).items()}, (sortie.get("outremer") or {}).get("cams"),
          "| correction :", CB or "aucune", "| valeurs atypiques retirées :", ecart or 0, "| lignes avec / sans AROME 0,025° :", nb_cl)
    try: suivi_prevision(z, maint)                                           # une fois par jour ; un échec n'empêche pas la prévision
    except Exception as e: print("suivi des prévisions : échec", repr(e))

# ---------------------------------------------------------------- suivi des prévisions émises (depuis le 07/12/2026)
# Une fois par jour après 6 h (heure de Paris), compare les prévisions archivées (prevision/archive/) aux mesures de l'archive du LCSQA
# pour chaque jour complet des 60 derniers jours ; écrit suivi/prevision_jours.json, lu par l'onglet Évaluation de la carte.
# Jour même : fichiers émis à 8, 12 et 16 h, heures prévues jusqu'à minuit. Lendemain : fichier émis la veille à 12 h, 24 heures.
# Références : climatologie, climatologie + persistance de l'écart (α), persistance de la dernière mesure. Indices journaliers (grille 2020) :
# maximum horaire pour NO2 et O3, moyenne pour les particules, 18 heures mesurées au moins ; comparaison avec Prev'air J+1 et J0 (prevair/).
# Une journée station-polluant dont une valeur horaire dépasse 1 000 µg/m³ (mesure non validée manifestement fausse) est écartée ;
# depuis le 09/12/2026, les valeurs horaires atypiques au test des stations voisines (celui de la carte) sont aussi retirées.
# cb : correction de biais qu'avaient reçue les prévisions évaluées (biais brut = biais émis + cb), lue par correction_biais().
SEUILS_2020 = {"NO2": [40, 90, 120, 230, 340], "O3": [50, 100, 130, 240, 380], "PM10": [20, 40, 50, 100, 150], "PM25": [10, 20, 25, 50, 75]}
STAT_JOUR = {"NO2": "max", "O3": "max", "PM10": "moy", "PM25": "moy"}

def suivi_prevision(z, maint, force=False):
    f_out = "suivi/prevision_jours.json"
    if not force and not os.environ.get("IATMO_SUIVI"):
        if maint.hour < 6: return
        try:
            if json.load(open(f_out, encoding="utf-8")).get("maj", "")[:10] == maint.date().isoformat(): return
        except (OSError, ValueError): pass
    J0 = maint.date(); hier = J0 - dt.timedelta(days=1)
    emis = {}
    for f in glob.glob("prevision/archive/*.json.gz"):
        b = os.path.basename(f)[:13]
        try: emis[(b[:10], int(b[11:13]))] = f
        except ValueError: pass
    if not emis: return
    jours = sorted({j for j, _ in emis}); debut = max(dt.date.fromisoformat(jours[0]), J0 - dt.timedelta(days=60))
    cibles = [debut + dt.timedelta(days=i) for i in range((hier - debut).days + 1)]
    if not cibles: return
    # mesures horaires (heure TU), du jour avant la première cible à la dernière
    X = {}
    for d in range((hier - debut).days + 3):
        f = "archive/lcsqa/%s.csv.gz" % (debut - dt.timedelta(days=2) + dt.timedelta(days=d)).isoformat()
        if not os.path.exists(f): continue
        with gzip.open(f, "rt", encoding="utf-8") as fi:
            for r in csv.DictReader(fi, delimiter=";"):
                try: t = dt.datetime.strptime(r["heure"], "%Y-%m-%d %H").replace(tzinfo=UTC)
                except ValueError: continue
                for p in POLS:
                    v = r.get(p, "")
                    if v not in ("", None):
                        try: X.setdefault((p, r["code"]), {})[t] = float(v)
                        except ValueError: pass
    exclu = {(p, c, t.astimezone(PARIS).date()) for (p, c), d in X.items() for t, v in d.items() if v > 1000}
    lo, la = {}, {}                                                          # test des voisines sur les stations des modèles
    for p in POLS:
        for c, x, y in zip(z[p + "_codes"], z[p + "_lon"], z[p + "_lat"]): lo[str(c)], la[str(c)] = float(x), float(y)
    codes = sorted(lo); vo = voisines([lo[c] for c in codes], [la[c] for c in codes]); natyp = {}
    hs = sorted({t for d in X.values() for t in d}); iht = {t: i for i, t in enumerate(hs)}
    for p in POLS:
        V = np.full((len(codes), len(hs)), np.nan, np.float32)
        for i, c in enumerate(codes):
            for t, v in X.get((p, c), {}).items(): V[i, iht[t]] = v
        for i, k in zip(*np.nonzero(atypiques(V, vo, p))):
            del X[(p, codes[i])][hs[k]]; d = hs[k].astimezone(PARIS).date(); natyp[d] = natyp.get(d, 0) + 1
    IX = {p: {str(c): i for i, c in enumerate(z[p + "_codes"])} for p in POLS}
    CL = {p: z[p + "_clim"] for p in POLS}; AL = {p: z[p + "_alpha"] for p in POLS}
    AL48 = {p: (z[p + "_alpha48"] if p + "_alpha48" in z.files else None) for p in POLS}
    fer = feries(range(debut.year, J0.year + 1))
    def mes(p, c, t): return X.get((p, c), {}).get(t)
    def kp(k): return dt.datetime.strptime(k, "%Y/%m/%d %H").replace(tzinfo=PARIS).astimezone(UTC)
    def clim(p, c, t):
        l = t.astimezone(PARIS); ty = 1 if (l.weekday() >= 5 or l.date() in fer) else 0
        return float(CL[p][IX[p][c], (l.month - 1) * 48 + ty * 24 + l.hour])
    def heures_jour(d): return [dt.datetime(d.year, d.month, d.day, h, tzinfo=PARIS).astimezone(UTC) for h in range(24)]
    def classe(p, v): return 1 + sum(v > s for s in SEUILS_2020[p])
    def stat(p, v):
        v = [x for x in v if x is not None]
        return None if not v else (max(v) if STAT_JOUR[p] == "max" else sum(v) / len(v))
    def vrai(p, c, d):
        if (p, c, d) in exclu: return None
        v = [mes(p, c, t) for t in heures_jour(d)]
        return stat(p, v) if sum(x is not None for x in v) >= 18 else None
    cache = {}
    def charger(cle):
        if cle not in cache:
            f = emis.get(cle); cache[cle] = None
            if f:
                try: cache[cle] = json.load(gzip.open(f, "rt", encoding="utf-8"))
                except (OSError, ValueError): pass
        return cache[cle]
    def lignes(F, bloc, p, alpha):
        """(code, t, GBd, référence, climatologie, persistance, observé), observé None si non mesuré."""
        B = F if bloc == "jour" else F.get("lendemain")
        if not B or alpha is None or p not in F.get("base", {}): return []
        h0 = kp(F["base"][p]); pi = POLS.index(p); hs = [kp(h) for h in B["heures"]]; out = []
        for c, vals in B["stations"].items():
            if c not in IX[p]: continue
            ts = next((h0 - dt.timedelta(hours=j) for j in range(4) if mes(p, c, h0 - dt.timedelta(hours=j)) is not None), None)
            if ts is None: continue
            a = mes(p, c, ts) - clim(p, c, ts)
            for t, v in zip(hs, vals):
                if v is None or v[pi] is None: continue
                k = int((t - ts).total_seconds() // 3600)
                if not 1 <= k < len(alpha): continue
                cl = clim(p, c, t); o = mes(p, c, t)
                if o is not None and (p, c, t.astimezone(PARIS).date()) in exclu: o = None
                out.append((c, t, v[pi], max(0.0, cl + float(alpha[k]) * a), cl, mes(p, c, ts), o))
        return out
    def scores(L):
        L = [l for l in L if l[6] is not None]
        if not L: return None
        n = len(L); m = lambda i: round(sum((l[i] - l[6]) ** 2 for l in L) / n, 3)
        return [n, m(2), m(3), m(4), m(5), round(sum(l[2] - l[6] for l in L) / n, 3)]
    def prevair(d):
        try: return json.load(gzip.open("prevair/%s.json.gz" % d.isoformat(), "rt", encoding="utf-8")).get("valeurs", {})
        except (OSError, ValueError): return {}
    res = []
    for D in cibles:
        Ds = D.isoformat(); veille = D - dt.timedelta(days=1); e = {"jour": Ds, "jm": {}, "ij": {}}
        for th in (8, 12, 16):
            F = charger((Ds, th))
            if not F: continue
            cj = (F.get("correction") or {}).get("j0")
            if cj: e.setdefault("cb", {}).setdefault("jm", {})[str(th)] = cj
            for p in POLS:
                L = lignes(F, "jour", p, AL[p]); sc = scores(L)
                if sc: e["jm"].setdefault(str(th), {})[p] = sc
                if p not in F.get("base", {}): continue
                h0 = kp(F["base"][p]); h0l = h0.astimezone(PARIS).hour; T = heures_jour(D); n = okm = okc = 0
                parst = {}
                for l in L:
                    if l[1] > h0 and l[1].astimezone(PARIS).date() == D: parst.setdefault(l[0], []).append(l[2])
                for c, prev in parst.items():
                    vt = vrai(p, c, D)
                    if vt is None: continue
                    passe = [mes(p, c, t) for t in T[:h0l + 1]]
                    if sum(x is not None for x in passe) < 0.75 * h0l: continue
                    sm, sc2 = stat(p, passe), stat(p, passe + prev)
                    if sm is None: continue
                    n += 1; okm += classe(p, sm) == classe(p, vt); okc += classe(p, sc2) == classe(p, vt)
                if n: e["ij"].setdefault(str(th), {})[p] = [n, okm, okc]
        for th in (9, 12):                                                   # alerte ozone : le classifieur tourne à partir d'une dernière heure mesurée de 6 h
            F = charger((Ds, th)); o3 = F.get("o3_130") if F else None
            if not o3: continue
            pr = o3.get("probabilites", {}); al = ju = dep = 0
            for c in IX["O3"]:
                vt = vrai("O3", c, D)
                if vt is None: continue
                a_ = pr.get(c, 0) >= 0.9; d_ = vt > 130
                al += a_; ju += a_ and d_; dep += d_
            e.setdefault("o3", {})[str(th)] = [al, ju, dep]
        F1 = charger((veille.isoformat(), 12))
        if F1 and F1.get("lendemain"):
            V1, V0 = prevair(veille), prevair(D); e["ln"] = {}; e["il"] = {}; e["pv"] = {}
            cj = (F1.get("correction") or {}).get("j1")
            if cj: e.setdefault("cb", {})["ln"] = cj
            for p in POLS:
                L = lignes(F1, "lendemain", p, AL48[p]); sc = scores(L)
                if sc: e["ln"][p] = sc
                par = {}
                for l in L: par.setdefault(l[0], []).append(l)
                il = [0, 0, 0, 0]; pv = []
                for c, ll in par.items():
                    if len(ll) < 24: continue
                    vt = vrai(p, c, D)
                    if vt is None: continue
                    q, r_, cl = stat(p, [l[2] for l in ll]), stat(p, [l[3] for l in ll]), stat(p, [l[4] for l in ll])
                    il[0] += 1; il[1] += classe(p, cl) == classe(p, vt); il[2] += classe(p, r_) == classe(p, vt); il[3] += classe(p, q) == classe(p, vt)
                    k1 = V1.get(c, {}).get(p + "_" + STAT_JOUR[p] + "_j1"); k0 = V0.get(c, {}).get(p + "_" + STAT_JOUR[p] + "_j0"); ps = vrai(p, c, veille)
                    if None not in (k1, k0, ps): pv.append((q, k1, k0, ps, vt))
                if il[0]: e["il"][p] = il
                if pv:
                    n = len(pv); m = lambda i: round(sum((x[i] - x[4]) ** 2 for x in pv) / n, 3)
                    ok = lambda i: sum(classe(p, x[i]) == classe(p, x[4]) for x in pv)
                    e["pv"][p] = [n, m(0), m(1), m(2), m(3), ok(0), ok(1), ok(2), ok(3), round(sum(x[0] - x[4] for x in pv) / n, 3), round(sum(x[1] - x[4] for x in pv) / n, 3)]
        F2 = charger(((D - dt.timedelta(days=2)).isoformat(), 12))             # après-demain : émis l'avant-veille à 12 h (depuis le 08/12/2026)
        A2 = F2.get("apres") if F2 else None
        if A2 and A2.get("jour") == Ds and all(p + "_j2_climd" in z.files for p in POLS):
            V2 = prevair(D - dt.timedelta(days=2)); kd = cle_jour(D, fer); e["a2"] = {}; e["p2"] = {}
            cj = (F2.get("correction") or {}).get("j2")
            if cj: e.setdefault("cb", {})["a2"] = cj
            for pi, p in enumerate(POLS):
                CDp = z[p + "_j2_climd"]; L2 = []; P2 = []
                for c, v in A2.get("stations", {}).items():
                    if c not in IX[p] or v[pi] is None: continue
                    vt = vrai(p, c, D)
                    if vt is None: continue
                    cl = float(CDp[IX[p][c], kd]); L2.append((v[pi], cl, vt))
                    k2 = V2.get(c, {}).get(p + "_" + STAT_JOUR[p] + "_j2")
                    if k2 is not None: P2.append((v[pi], k2, vt))
                if L2:
                    n = len(L2); m = lambda i: round(sum((x[i] - x[2]) ** 2 for x in L2) / n, 3)
                    e["a2"][p] = [n, m(0), m(1), sum(classe(p, x[0]) == classe(p, x[2]) for x in L2), sum(classe(p, x[1]) == classe(p, x[2]) for x in L2),
                                  round(sum(x[0] - x[2] for x in L2) / n, 3)]
                if P2:
                    n = len(P2); m = lambda i: round(sum((x[i] - x[2]) ** 2 for x in P2) / n, 3)
                    e["p2"][p] = [n, m(0), m(1), sum(classe(p, x[0]) == classe(p, x[2]) for x in P2), sum(classe(p, x[1]) == classe(p, x[2]) for x in P2)]
        e["exclu"] = sum(1 for (p, c, d) in exclu if d == D)
        if natyp.get(D): e["atyp"] = natyp[D]
        if e["jm"] or e.get("ln") or e.get("a2"): res.append(e)
    sortie = {"version": 1, "maj": maint.isoformat(timespec="minutes"), "modele": str(z["version"]),
              "format": "jm[heure d'émission][polluant] et ln[polluant] (lendemain émis la veille à 12 h) : [n, eqm prévision, eqm référence, eqm climatologie, "
                        "eqm persistance, biais prévision] (erreurs quadratiques moyennes, µg/m³²) ; ij[heure][polluant] : [jours-stations, bonne classe mesuré seul, "
                        "bonne classe jour complété] ; il[polluant] : [jours-stations, bonne classe climatologie, référence, prévision] ; pv[polluant] : [n, eqm Quel Air J+1, "
                        "Prev'air J+1, Prev'air J0, persistance, bonne classe des quatre, biais Quel Air J+1, biais Prev'air J+1] ; o3[heure] : [alertes p ≥ 0,9, alertes justes, "
                        "dépassements de 130 µg/m³] ; a2[polluant] (indice d'après-demain émis l'avant-veille à 12 h) : [jours-stations, eqm Quel Air J+2, "
                        "eqm climatologie, bonne classe Quel Air J+2, bonne classe climatologie, biais Quel Air J+2] ; p2[polluant] : [n, eqm Quel Air J+2, "
                        "eqm Prev'air J+2, bonne classe des deux] ; exclu : journées station-polluant écartées (valeur > 1 000 µg/m³) ; atyp : valeurs "
                        "horaires retirées par le test des stations voisines ; cb : correction de biais qu'avaient reçue les prévisions évaluées "
                        "(jm[heure][polluant], ln[polluant], a2[polluant], µg/m³ ; biais brut = biais émis + cb)",
              "jours": res}
    os.makedirs("suivi", exist_ok=True)
    with open(f_out, "w", encoding="utf-8") as g: json.dump(sortie, g, ensure_ascii=False, separators=(",", ":"))
    print("suivi des prévisions :", len(res), "jours", (res[0]["jour"] + " → " + res[-1]["jour"]) if res else "")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "prevision_modeles.npz")
