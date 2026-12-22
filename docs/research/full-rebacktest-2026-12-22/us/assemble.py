"""合并 part_a/b/c → results.json；数字校验（无 NaN、必填字段齐全）。"""
import json, math; from pathlib import Path
H = Path(__file__).resolve().parent; T = Path('/private/tmp/bwrb/us'); R = sum((json.load(open(T / f'part_{k}.json')) for k in 'abc'), [])
NEED = 'id name window freq strategy benchmark alt_benchmarks same_exposure d_cagr d_mdd pass crisis segments robust placebo_p boot_p_pass avg_exposure turnover_per_year notes'.split()
def clean(x):
    if isinstance(x, dict): return {k: clean(v) for k, v in x.items()}
    if isinstance(x, list): return [clean(v) for v in x]
    if isinstance(x, float): assert math.isfinite(x), x; return round(x, 6)
    return x
for r in R:
    assert all(k in r for k in NEED), r['id']
    if r['id'] == 'HOLD/SPX': r['pass'] = None; r['boot_p_pass'] = None; r['notes'] += '；基准自身，不判定'
json.dump(clean(R), open(H / 'results.json', 'w'), ensure_ascii=False, indent=1); print(len(R), 'rows')
