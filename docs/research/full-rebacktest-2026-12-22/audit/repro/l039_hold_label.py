"""F1：L-142 把 L-039 的「等波动每月调仓参照 M」当成「一直持有 BTC」。按 results.json 里的真持有 B0 重新打分。只读。"""
import csv, json
from pathlib import Path
R = Path(__file__).resolve().parents[3]
row = next(r for r in csv.DictReader(open(R / 'objective-rescore-2026-12-06/outputs/按新目标复算.csv', encoding='utf-8')) if r['study'] == 'L-039' and r['cand_key'] == 'K1')
H = json.loads((R / 'crypto-trend-2026-11-27/results.json').read_text())['history']
def judge(k, h):
    dr, dd = (k['cagr'] - h['cagr']) * 100, (k['mdd'] - h['mdd']) * 100
    ok = dr > dd
    return round(dr, 2), round(dd, 2), 'pass' if ok and dr >= -1 else 'guard' if ok else 'fail'
print('L-142 原行：', row['hold_label'], row['hold_cagr'], row['hold_mdd'], row['dR'], row['dD'], row['status'])
b = H['base']
print('对 M（原）', judge(b['K1'], b['M'])); print('对 B0（真持有，仓位', b['B0']['exposure'], '）', judge(b['K1'], b['B0']))
for s in ('lateOneDay', 'doubleCost'):
    x = H[s]
    if 'B0' in x and 'K1' in x: print(s, judge(x['K1'], x['B0']))
