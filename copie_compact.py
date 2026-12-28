"""Quel Air : versions allégées des fichiers du LCSQA, lues en premier par la carte.

Lancé par la tâche de copie (.github/workflows/copie_lcsqa.yml), après copie_mesures.py. En cas d'échec, la carte lit les fichiers bruts.
Usage : python3 copie_compact.py [dossier, out/lcsqa par défaut]. Écrit compact/ dans ce dossier et complète etat.json.
"""
import json, os, re, sys, unicodedata

POL = {"NO2", "O3", "PM10", "PM2.5", "PM25", "SO2"}
NUM = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
def norm(v): return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(v).lower()))
def nombre(s):                                                              # comme parseFloat
    m = NUM.match(s.lstrip()); return float(m.group(0)) if m else float("nan")
def alleger(src, dst, veille):
    with open(src, encoding="utf-8", errors="replace", newline="") as f: lignes = f.read().split("\n")
    tete = [norm(c.replace('"', "")) for c in lignes[0].lstrip("\ufeff").rstrip("\r").split(";")]
    def col(t):
        for i, c in enumerate(tete):
            if t(c): return i
        return -1
    I = [col(lambda c: re.match(r"^datede.*but$", c)), col(lambda c: c == "organisme"), col(lambda c: c == "codesite"), col(lambda c: c == "nomsite"),
         col(lambda c: "implantation" in c), col(lambda c: c == "polluant"), col(lambda c: "influence" in c), col(lambda c: c == "valeur"),
         col(lambda c: c.startswith("validit"))]
    if min(I[0], I[2], I[5], I[7]) < 0: raise ValueError("colonnes attendues absentes")
    out, vues, gardees = [], {}, set()
    for l in lignes[1:]:
        l = l.rstrip("\r")
        if not l: continue
        c = l.split(";"); r = [c[i].replace('"', "").strip() if 0 <= i < len(c) else "" for i in I]
        if r[5].upper() not in POL: continue
        vues.setdefault(r[2], r)
        v = nombre(r[7].replace(",", "."))
        if v != v or abs(v) == float("inf"): continue
        if I[8] >= 0 and not nombre(r[8]) > 0: continue                     # mesures invalides écartées, quelle qu'en soit la raison
        if veille and re.match(r"^\d{4}[/-]\d{2}[/-]\d{2}[ T]\d{2}", r[0]) and int(r[0][11:13]) < 17: continue
        out.append(r); gardees.add(r[2])
    for code, r in vues.items():
        if code not in gardees: out.append(r[:7] + ["", ""])
    with open(dst, "w", encoding="utf-8", newline="") as f:
        f.write("Date de début;Organisme;code site;nom site;type d'implantation;Polluant;type d'influence;valeur;validité\n")
        f.write("".join(";".join(r) + "\n" for r in out))
    return len(lignes) - 1, len(out)


def main():
    # Versions allégées des fichiers du LCSQA (lcsqa/compact/, même nom de fichier), lues en premier par la carte ; le fichier brut reste le secours.
    # Gardés : les colonnes lues par la carte, les polluants affichés (NO2, O3, PM10, PM2,5, SO2) et les mesures valides (validité > 0) ; pour la
    # veille, seulement les heures à partir de 17 h (la carte n'en garde que celles qui tombent le jour même à Paris, DROM compris). Une station dont
    # aucune ligne n'est gardée en garde une, sans valeur, pour que la carte l'écarte encore si elle n'est pas de fond. Les lignes sont découpées
    # comme le fait la carte (point-virgule, guillemets retirés), pour qu'elle lise la version allégée exactement comme le fichier brut.
    DOS = sys.argv[1] if len(sys.argv) > 1 else "out/lcsqa"
    etat = json.load(open(DOS + "/etat.json", encoding="utf-8")); compacts = {}
    os.makedirs(DOS + "/compact", exist_ok=True)
    jours = sorted(etat.get("fichiers", {}))
    for d in jours:
        nom = etat["fichiers"][d]
        try:
            n, k = alleger(DOS + "/" + nom, DOS + "/compact/" + nom, d != jours[-1])
            compacts[d] = "compact/" + nom
            print("version allégée", nom, ":", n, "→", k, "lignes,", os.path.getsize(DOS + "/" + nom) // 1024, "→", os.path.getsize(DOS + "/compact/" + nom) // 1024, "Ko")
        except Exception as e: print("version allégée impossible :", nom, str(e)[:120])
    if compacts:
        etat["compacts"] = compacts
        json.dump(etat, open(DOS + "/etat.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
