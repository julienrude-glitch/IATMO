# Quel Air : surveillance des sources de la carte (tâche .github/workflows/surveillance.yml ; à la racine du dépôt).
# Lance :  python3 surveillance.py
# Lit l'état de la branche « donnees » (raw.githubusercontent.com) et vérifie, à l'heure de Paris :
#   copie      : dernier passage de la tâche de copie (suivi/journal.json) ;
#   lcsqa      : dernière heure bien renseignée des mesures temps réel (au moins 40 % des stations de fond de métropole de l'heure
#                la plus fournie, fichiers compacts du jour et de la veille), retard compté depuis la fin de cette heure ;
#   prevair    : grilles Prev'air du jour (J0, dérive de la carte) et de J+1 (Demain), après 10 h 30 ;
#   arome      : météo AROME du jour (arome/meteo.json) et âge du dernier calcul ;
#   prevision  : âge de la dernière prévision Quel Air (prevision/derniere.json) ;
#   calage     : calage quotidien sur l'historique (calage/calage.json), après 8 h.
# Une source en défaut ouvre une issue « Surveillance : … » sur le dépôt (GitHub prévient le propriétaire, selon ses réglages de
# notification) ; tant qu'elle reste en défaut, l'issue est mise à jour sans nouvelle notification ; quand elle est rétablie,
# l'issue reçoit un commentaire et se ferme. Seuils avec une zone neutre, pour ne pas ouvrir et fermer sans cesse.
# Quand la copie elle-même est arrêtée, seules la copie est signalée (les autres retards en découlent).
# Essai sans toucher aux issues : SURVEILLANCE_ESSAI=1 python3 surveillance.py
import os, sys, io, csv, json, gzip, subprocess, datetime as dt, urllib.request, urllib.error
from zoneinfo import ZoneInfo

PA, UTC = ZoneInfo("Europe/Paris"), dt.timezone.utc
BASE = "https://raw.githubusercontent.com/%s/donnees/" % os.environ.get("GITHUB_REPOSITORY", "julienrude-glitch/IATMO")
ESSAI = os.environ.get("SURVEILLANCE_ESSAI") == "1"
MAINTENANT = dt.datetime.fromisoformat(os.environ["SURVEILLANCE_MAINTENANT"]) if os.environ.get("SURVEILLANCE_MAINTENANT") else dt.datetime.now(PA)
NOW = MAINTENANT.astimezone(PA)
DROM = ("REUNION", "RÉUNION", "MAYOTTE", "HAWA", "MADININAIR", "GWAD", "GUYANE")
ETIQUETTE = "surveillance"
NOMS = {"copie": "copie des données", "lcsqa": "mesures du LCSQA", "prevair": "Prev'air", "arome": "AROME (Météo-France)",
        "prevision": "prévision Quel Air", "calage": "calage quotidien"}


def lire(chemin, gz=False):
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + chemin, headers={"User-Agent": "quelair-surveillance", "Cache-Control": "no-cache"}), timeout=60) as r:
            b = r.read()
        return gzip.decompress(b) if gz else b
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise


def lire_json(chemin):
    b = lire(chemin); return json.loads(b) if b else None


def hm(t): return t.astimezone(PA).strftime("%d/%m %H h %M")
def age_h(t): return (NOW - t).total_seconds() / 3600


# Chaque contrôle renvoie (état, détail) : « defaut », « ok », ou « neutre » (entre les deux seuils : on ne change rien)
def c_copie():
    j = lire_json("suivi/journal.json")
    if not j: return "defaut", "Journal de la tâche de copie (suivi/journal.json) introuvable."
    der = j[-1]; t = dt.datetime.fromisoformat(der["t"]); a = age_h(t)
    etats = ", ".join("%s %s" % (k, v) for k, v in der.items() if k not in ("t", "duree", "evt"))
    txt = "Dernier passage de la tâche de copie : %s (il y a %.1f h ; %s)." % (hm(t), a, etats)
    return ("defaut" if a > 1.0 else "ok" if a <= 0.5 else "neutre"), txt


def c_lcsqa():
    cnt = {}
    for jour in (NOW.date() - dt.timedelta(days=1), NOW.date()):
        b = lire("lcsqa/compact/FR_E2_%s.csv" % jour.isoformat())
        if not b: continue
        for r in csv.DictReader(io.StringIO(b.decode("utf-8-sig")), delimiter=";"):
            if "fond" not in (r.get("type d'influence") or "").lower() or any(d in (r.get("Organisme") or "").upper() for d in DROM): continue
            try:
                if float(r.get("validité") or 1) <= 0: continue                # ligne invalide ou non valide : jamais prise en compte
            except ValueError: pass
            t = dt.datetime.strptime(r["Date de début"][:13], "%Y/%m/%d %H").replace(tzinfo=UTC)   # métropole : temps universel
            cnt.setdefault(t, set()).add(r["code site"])
    if not cnt: return "defaut", "Aucun fichier compact du LCSQA pour aujourd'hui ni hier (lcsqa/compact/)."
    mx = max(len(s) for s in cnt.values()); bonnes = [t for t, s in cnt.items() if len(s) >= 0.4 * mx]
    t = max(bonnes); retard = age_h(t + dt.timedelta(hours=1))
    txt = ("Dernière heure bien renseignée : %s (%d stations de fond de métropole ; heure la plus fournie : %d), soit %.1f h après la fin de cette heure. "
           "D'ordinaire, la moitié des AASQA de métropole publient une heure 1,5 h après sa fin, toutes en 2,5 h au plus." % (hm(t), len(cnt[t]), mx, retard))
    return ("defaut" if retard > 4.0 else "ok" if retard <= 3.0 else "neutre"), txt


def c_prevair():
    if NOW.hour * 60 + NOW.minute < 10 * 60 + 30: return "neutre", "Avant 10 h 30 : grilles du jour pas encore attendues (publication vers 9 h)."
    ix = lire_json("prevair/grilles/index.json") or {}; g = ix.get("grilles", {}); j = NOW.date().isoformat()
    manque = [n for n, k in (("J0 (carte du jour)", j + "_j0"), ("J+1 (Demain)", j + "_j1")) if k not in g]
    txt = "Grilles Prev'air émises le %s : %s ; dernière vérification de la copie : %s." % (
        NOW.strftime("%d/%m"), "toutes présentes" if not manque else "manquent " + ", ".join(manque), ix.get("verif", "inconnue"))
    if manque: txt += " Sans J0, la carte du jour prend la grille J+1 de la veille (mention « Prev'air du … » sous le curseur) ; sans grille, elle krige sans Prev'air."
    return ("defaut" if manque else "ok"), txt


def c_arome():
    m = lire_json("arome/meteo.json") or {}; e = lire_json("arome/etat.json") or {}
    cal = sorted(e.get("calculs") or m.get("calculs") or [])
    dern = dt.datetime.fromisoformat(cal[-1].replace("Z", "+00:00")) if cal else None
    a = age_h(dern) if dern else 99; jour_ok = m.get("jour") == NOW.date().isoformat()
    rem = (e.get("heures_remplies_par_boite") or {}).get(NOW.date().isoformat() + "|METRO")
    txt = "Météo AROME du jour : %s ; dernier calcul : %s (il y a %.1f h) ; heures remplies aujourd'hui en métropole : %s/24." % (
        "présente" if jour_ok else "absente (fichier du %s)" % m.get("jour"), hm(dern) if dern else "inconnu", a, rem if rem is not None else "?")
    if NOW.hour < 1: return "neutre", txt + " (Peu après minuit : fichier du jour pas encore attendu.)"
    defaut = not jour_ok or a > 10 or (rem is not None and rem < 20)
    return ("defaut" if defaut else "ok" if a <= 8 else "neutre"), txt


def c_prevision():
    d = lire_json("prevision/derniere.json")
    if not d: return "defaut", "Fichier prevision/derniere.json introuvable."
    t = dt.datetime.fromisoformat(d["emis"]); a = age_h(t)
    txt = "Dernière prévision émise : %s (il y a %.1f h), pour le %s." % (hm(t), a, d.get("jour"))
    if d.get("jour") != NOW.date().isoformat() and NOW.hour >= 1: return "defaut", txt
    return ("defaut" if a > 1.5 else "ok" if a <= 0.75 else "neutre"), txt


def c_calage():
    c = lire_json("calage/calage.json") or {}; t = dt.datetime.fromisoformat(c["maj"]) if c.get("maj") else None
    txt = "Dernier calage sur l'historique : %s." % (hm(t) if t else "inconnu")
    if NOW.hour < 8: return "neutre", txt + " (Calculé chaque jour après 4 h.)"
    return ("ok" if t and t.astimezone(PA).date() == NOW.date() else "defaut"), txt


CONTROLES = [("copie", c_copie), ("lcsqa", c_lcsqa), ("prevair", c_prevair), ("arome", c_arome), ("prevision", c_prevision), ("calage", c_calage)]


def gh(*a):
    r = subprocess.run(["gh", *a], capture_output=True, text=True)
    if r.returncode: print("gh", a[:2], "→", r.stderr.strip()[:300])
    return r.stdout


def issues_ouvertes():
    if ESSAI: return {}
    out = gh("issue", "list", "--label", ETIQUETTE, "--state", "open", "--json", "number,title", "--limit", "50")
    try: return {i["title"]: i["number"] for i in json.loads(out or "[]")}
    except ValueError: return {}


def main():
    res = []
    for cle, f in CONTROLES:
        try: etat, txt = f()
        except Exception as e: etat, txt = "neutre", "Contrôle impossible : %s" % str(e)[:200]
        res.append((cle, etat, txt))
    copie_ko = res[0][1] == "defaut"
    if not ESSAI: gh("label", "create", ETIQUETTE, "--color", "D93F0B", "--description", "Source de données en défaut (tâche Surveillance des sources)", "--force")
    ouv = issues_ouvertes(); lignes = ["## Surveillance des sources — %s" % NOW.strftime("%d/%m/%Y %H h %M"), "", "| Source | État | Détail |", "|---|---|---|"]
    for cle, etat, txt in res:
        titre = "Surveillance : %s" % NOMS[cle]; num = ouv.get(titre)
        if copie_ko and cle != "copie" and etat == "defaut": etat, txt = "neutre", txt + " (Conséquence probable de l'arrêt de la copie : pas d'alerte séparée.)"
        lignes.append("| %s | %s | %s |" % (NOMS[cle], {"defaut": "❌ en défaut", "ok": "✅", "neutre": "…"}[etat], txt.replace("|", "/")))
        corps = "%s\n\nConstat de la tâche « Surveillance des sources » du %s.\n\nCette issue se fermera d'elle-même quand la source sera rétablie." % (txt, NOW.strftime("%d/%m/%Y à %H h %M"))
        if ESSAI: print("[essai]", cle, etat, "|", txt); continue
        if etat == "defaut" and not num: gh("issue", "create", "--title", titre, "--label", ETIQUETTE, "--body", corps)
        elif etat == "defaut" and num: gh("issue", "edit", str(num), "--body", corps)
        elif etat == "ok" and num:
            gh("issue", "comment", str(num), "--body", "Rétabli le %s. %s" % (NOW.strftime("%d/%m/%Y à %H h %M"), txt))
            gh("issue", "close", str(num))
    txt = "\n".join(lignes) + "\n"
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f: f.write(txt)
    print(txt)


if __name__ == "__main__":
    main()
