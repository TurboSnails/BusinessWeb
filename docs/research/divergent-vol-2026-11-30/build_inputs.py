#!/usr/bin/env python3
"""L-074 冻结输入：只复制仓库里已入库的数据，不计算任何收益。

标普日线 / 月收益 / v2.2 档位 / VIX / 白银：直接复用两份已冻结输入（run.py 开头核对 SHA-256）：
- docs/research/gsr-vix-bottom-2026-11-29/inputs.json
- docs/research/return-objective-2026-11-28/inputs.json
本脚本只把以下「新用到」的序列复制进本目录 inputs.json（来源文件会被站内自动任务刷新，所以冻结一份）：
- data-raw/market-radar/ixic.json   纳斯达克综合指数日收盘（Yahoo ^IXIC，价格指数，1971-02 起）
- data-raw/market-radar/rut.json    罗素 2000 日收盘（Yahoo ^RUT，价格指数，1987-09 起）
- data-raw/market-radar/VXVCLS.json FRED VXVCLS（VIX3M 旧名，2007-12 起）
- data-raw/market-radar/VIX3M.json  Cboe VIX3M（2009-09 起）
- data-raw/market-radar/VVIX.json   Cboe VVIX（2006-03 起）
- data-raw/sp500-backtest/shiller.csv 席勒月表（P、E、CPI），用于 CAPE
用法：python3 -I docs/research/divergent-vol-2026-11-30/build_inputs.py
"""
import csv
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SRC = {
    'ixic': ROOT / 'data-raw/market-radar/ixic.json',
    'rut': ROOT / 'data-raw/market-radar/rut.json',
    'vxv': ROOT / 'data-raw/market-radar/VXVCLS.json',
    'vix3m': ROOT / 'data-raw/market-radar/VIX3M.json',
    'vvix': ROOT / 'data-raw/market-radar/VVIX.json',
    'shiller': ROOT / 'data-raw/sp500-backtest/shiller.csv',
}


def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def load(k):
    return [[d, float(v)] for d, v in json.loads(SRC[k].read_text()) if v is not None]


shiller = []
with SRC['shiller'].open() as f:
    for r in csv.DictReader(f):
        shiller.append([r['date'], float(r['P']), float(r['E']) if r['E'] else None, float(r['CPI']) if r['CPI'] else None])

out = {
    'note': 'L-074 冻结输入：只复制已入库数据，不含任何收益计算。daily.* = [日期, 收盘]；shiller = [月, P, E, CPI]（E 缺失为 null）。'
            '其余序列来自 gsr-vix-bottom 与 return-objective 的冻结输入，run.py 直接读取并核对 SHA-256。',
    'sources': {k: {'path': str(p.relative_to(ROOT)), 'sha256': sha(p)} for k, p in SRC.items()},
    'daily': {k: load(k) for k in ('ixic', 'rut', 'vxv', 'vix3m', 'vvix')},
    'shiller': shiller,
}
(HERE / 'inputs.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
print({k: (len(v), v[0][0], v[-1][0]) for k, v in out['daily'].items()}, len(shiller))
print('inputs.json sha256', sha(HERE / 'inputs.json'))
