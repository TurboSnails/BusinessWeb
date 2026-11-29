#!/usr/bin/env python3
"""L-080 冻结输入：只整理数据，不计算任何收益。

新取（Cboe 官网免费历史 CSV，2026-11-30 下载）：
- SKEW   https://cdn.cboe.com/api/global/us_indices/daily_prices/SKEW_History.csv   （1990-01 起）
- VIX3M  https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX3M_History.csv  （2009-09 起）
- VIX    https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv    （只用来核对 FRED VIXCLS）
复用（run.py 直接读取并核对 SHA-256，不复制）：
- docs/research/gsr-vix-bottom-2026-11-29/inputs.json：标普 500 日收盘（1960 起）、FRED VIXCLS（1990 起）、FRED VXOCLS（1986–2021-09）
- docs/research/divergent-vol-2026-11-30/inputs.json：FRED VXVCLS（VIX3M 旧名，2007-12 起）
原始 CSV 只放在本机临时目录（--raw 参数），这里记录其 SHA-256；inputs.json 只含日期与收盘。
用法：python3 -I build_inputs.py --raw <目录>（目录内须有上述三个 CSV）
"""
import csv
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
raw = Path(sys.argv[sys.argv.index('--raw') + 1])


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def read(name, col):
    out = []
    with (raw / f'{name}_History.csv').open(newline='') as f:
        for r in csv.DictReader(f):
            d = dt.datetime.strptime(r['DATE'], '%m/%d/%Y').strftime('%Y-%m-%d')
            v = r[col].strip()
            if v and float(v) > 0:
                out.append([d, round(float(v), 4)])
    out.sort()
    return out


skew = read('SKEW', 'SKEW')
vix3m = read('VIX3M', 'CLOSE')
vix_cboe = read('VIX', 'CLOSE')

G = json.loads((ROOT / 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json').read_text())
fred = dict(G['daily']['vix'])
vc = dict(vix_cboe)
common = [d for d in vc if d in fred]
diffs = [abs(vc[d] - fred[d]) for d in common]
check = {'commonDays': len(common), 'maxAbsDiff': round(max(diffs), 6), 'daysDiffOver0.05': sum(x > 0.05 for x in diffs)}

out = {
    'note': 'L-080 冻结输入：只整理数据，不含任何收益计算。daily.* = [日期, 收盘]。标普、VIX、VXO、VXV 见 reuse，run.py 核对 SHA-256。',
    'downloaded': '2026-11-30',
    'rawSha256': {n: sha(raw / f'{n}_History.csv') for n in ('SKEW', 'VIX3M', 'VIX')},
    'reuse': {
        'gsr': {'path': 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json',
                'sha256': sha(ROOT / 'docs/research/gsr-vix-bottom-2026-11-29/inputs.json')},
        'dvol': {'path': 'docs/research/divergent-vol-2026-11-30/inputs.json',
                 'sha256': sha(ROOT / 'docs/research/divergent-vol-2026-11-30/inputs.json')},
    },
    'vixCboeVsFred': check,
    'daily': {'skew': skew, 'vix3m': vix3m},
}
(HERE / 'inputs.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
print({k: (len(v), v[0][0], v[-1][0]) for k, v in out['daily'].items()}, check)
print('inputs.json sha256', sha(HERE / 'inputs.json'))
