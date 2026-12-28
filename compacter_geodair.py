"""Quel Air : copie compacte des exports horaires de Geod'air, pour apprentissage.py. Se lance à la main, avant l'apprentissage.

Usage : python3 compacter_geodair.py <dossier de sortie> <fichier> [<fichier> ...]      (pip install pandas pyarrow)
Un fichier = un export d'un seul polluant et d'une seule année (CSV de Geod'air, ou zip de ce CSV) : NO2, O3, PM10, PM2.5.
Écrit partiel_ANNEE_POLLUANT.parquet et partiel_stations_ANNEE_POLLUANT.csv (« PM25 » pour les PM2,5) ; un nouvel export de la même année remplace l'ancien.
Garde les mesures valides (validité 1 ou plus, code qualité autre que N) ; la colonne « brute » signale celles qui ne sont pas encore validées.
Heures : temps universel en métropole, heure locale outre-mer, comme dans les exports.
"""
import os, sys, zipfile
import pandas as pd, pyarrow as pa, pyarrow.csv as pc, pyarrow.parquet as pq

COL = {'date de début': 't', 'organisme': 'organisme', 'code zas': 'zas', 'code site/modèle': 'code',
       'nom site/modèle': 'nom', "type d'implantation": 'implantation', 'polluant': 'polluant',
       "type d'influence": 'influence', 'type de valeur': 'type_valeur', 'valeur': 'valeur',
       'unité de mesure': 'unite', 'code qualité': 'qualite', 'validité': 'validite'}
TEXTE = pa.dictionary(pa.int32(), pa.string())
types = {k: TEXTE for k, v in COL.items() if v not in ('valeur', 'validite')} | {'valeur': pa.float64(), 'validité': pa.int64()}


def lire(f):
    return pc.read_csv(f, parse_options=pc.ParseOptions(delimiter=';'),
                       convert_options=pc.ConvertOptions(include_columns=list(COL), column_types=types))


sortie = sys.argv[1]
for chemin in sys.argv[2:]:
    if zipfile.is_zipfile(chemin):
        with zipfile.ZipFile(chemin) as z:
            csv = [i for i in z.infolist() if i.filename.lower().endswith('.csv')]
            assert len(csv) == 1, csv
            with z.open(csv[0]) as f:
                tb = lire(f)
    else:
        tb = lire(chemin)
    d = tb.unify_dictionaries().to_pandas().rename(columns=COL)
    d['t'] = pd.to_datetime(d.t.astype(str), format='%Y/%m/%d %H:%M:%S').astype('datetime64[ms]')
    n, codes = len(d), d.validite.value_counts().to_dict()
    d = d[(d.validite >= 1) & (d.qualite.astype(str) != 'N') & d.valeur.notna()]
    d['brute'] = d.type_valeur.astype(str) != 'Moyenne horaire validée'
    assert set(d.type_valeur.astype(str).unique()) <= {'Moyenne horaire validée', 'Moyenne horaire brute'}
    pol, ans = d.polluant.astype(str).unique(), d.t.dt.year.mode()
    assert len(pol) == 1 and (d.t.dt.year == ans[0]).mean() > .99, (pol, ans)
    nom = f'{ans[0]}_{pol[0]}'.replace('PM2.5', 'PM25')
    s = (d[['code', 'nom', 'organisme', 'zas', 'implantation', 'influence', 'polluant']].astype(str)
         .value_counts().rename('heures').reset_index().sort_values('code'))
    o = d[['t', 'code', 'polluant', 'valeur', 'brute']].astype({'code': str, 'polluant': str, 'valeur': 'float32'}).sort_values(['code', 't'], ignore_index=True)
    pq.write_table(pa.Table.from_pandas(o, preserve_index=False), os.path.join(sortie, f'partiel_{nom}.parquet'), compression='zstd')
    s.to_csv(os.path.join(sortie, f'partiel_stations_{nom}.csv'), index=False)
    print(nom, 'lignes', n, 'valides', len(o), round(len(o) / n, 4), 'codes', codes, 'stations', o.code.nunique(), 'fond', s[s.influence == 'Fond'].code.nunique(),
          'doublons', int(o.duplicated(['t', 'code']).sum()), o.t.min(), o.t.max(), 'jours', o.t.dt.normalize().nunique(), 'max', o.valeur.max(), 'négatifs', int((o.valeur < 0).sum()), 'brutes', int(o.brute.sum()), 'par mois', o.t.dt.month.value_counts().sort_index().to_dict())
