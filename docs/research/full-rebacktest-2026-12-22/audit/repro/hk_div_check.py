"""L-098：核对 3110 / 2800 用后复权减不复权还原的分红，和总收益口径。"""
import gzip, json, pandas as pd, numpy as np
from pathlib import Path
R = Path(__file__).resolve().parents[3]
D = json.loads(gzip.open(R / 'hk-dividend-2026-11-30/inputs.json.gz').read())
print(list(D))
def s(r): return pd.Series({pd.Timestamp(x[0]): float(x[1]) for x in r}).sort_index()
for c in ('3110', '2800'):
    a, b = s(D[f'em_{c}_fqt0']), s(D[f'em_{c}_fqt2'])
    j = (b - a).dropna().diff(); j = j[j.abs() > 1e-6]
    y = (j / a.shift(1).reindex(j.index)).groupby(j.index.year).sum()
    print(c, len(j), a.index[0].date(), a.index[-1].date(), (y * 100).round(2).to_dict(), '负值', (j < 0).sum())
    print(j.tail(6).round(4).to_dict())
for k in D:
    if 'yahoo' in k or 'yh' in k:
        print(k, len(D[k]), D[k][:1], D[k][-1:])
