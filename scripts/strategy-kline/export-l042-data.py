"""只读导出 L-042 R2（除美发达市场）主样本与锁箱的逐月目标权重、腿收益、换手、净收益，供 export-l042.mjs 使用。

导入研究 run.py（有 __main__ 保护，不写 results.json），直接调用它的 weights(df,'R2',months)、simulate、sharpe、maxdd、cagr；
主样本读 inputs/legs_dxus.csv（run.py 内校验 SHA-256），锁箱读 confirm/legs_dxus_full.csv（对 confirm/MANIFEST.json 校验 SHA-256）。
用法：research-py/.venv/bin/python -I -B scripts/strategy-kline/export-l042-data.py  → stdout JSON
"""
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / 'docs/research/style-rotation-2026-11-28'
spec = importlib.util.spec_from_file_location('l042_run', HERE / 'run.py')
R = importlib.util.module_from_spec(spec)
sys.modules['l042_run'] = R
spec.loader.exec_module(R)

LEGS, PAIRS = R.LEGS, R.PAIRS
HOLD = ('2023-11', '2026-09')


def dump(df, ms, kind='R2'):
    W = R.weights(df, kind, ms)
    net, to = R.simulate(W, df)
    Wb = R.weights(df, 'B0', ms)
    bnet, bto = R.simulate(Wb, df)
    idx = list(df.index)
    pairs = []
    for h in ms:
        j = idx.index(h)
        win = df[LEGS].iloc[j - 12:j]
        pairs.append({f'{a[0]}': round(float((win[a] - win[b]).sum()), 10) for a, b in PAIRS})
    rf = df.loc[ms, 'RF'].to_numpy()
    return {
        'months': ms,
        'signal': [idx[idx.index(h) - 1] for h in ms],
        'weights': [{c: float(W.loc[h, c]) for c in LEGS} for h in ms],
        'legRet': [{c: float(df.loc[h, c]) for c in LEGS} for h in ms],
        'pairDiff': pairs,
        'net': [float(x) for x in net], 'turnover': [float(x) for x in to],
        'baseNet': [float(x) for x in bnet], 'baseTurnover': [float(x) for x in bto],
        'mkt': [float(x) for x in df.loc[ms, 'MKT'].to_numpy()],
        'sharpe': R.sharpe(net, rf), 'baseSharpe': R.sharpe(bnet, rf),
        'cagr': R.cagr(net), 'maxDd': R.maxdd(net), 'baseCagr': R.cagr(bnet), 'baseMaxDd': R.maxdd(bnet),
    }


df = R.load('dxus')
ms = R.months_of(df, *R.WIN['dxus'])
main = dump(df, ms)

p = HERE / 'confirm/legs_dxus_full.csv'
want = json.load(open(HERE / 'confirm/MANIFEST.json'))['legs_dxus_full.csv']
assert hashlib.sha256(p.read_bytes()).hexdigest() == want, 'legs_dxus_full.csv SHA-256 不符'
full = pd.read_csv(p, index_col='month')
lms = R.months_of(full, *HOLD)
assert len(lms) == 35
lock = dump(full, lms)
# 全量文件与主样本文件在主样本月份上的腿收益相同（锁箱文件是主样本文件的延长）
cmp = full.loc[ms, R.LEGS].to_numpy() - df.loc[ms, R.LEGS].to_numpy()
out = {
    'window': list(R.WIN['dxus']), 'hold': list(HOLD),
    'main': main, 'lock': lock,
    'fullVsMainMaxAbs': float(np.nanmax(np.abs(cmp))),
    'lockSha': want, 'mainSha': R.SHA['legs_dxus.csv'],
}
json.dump(out, sys.stdout, ensure_ascii=False)
