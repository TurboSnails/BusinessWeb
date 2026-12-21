"""L-004 四宽基：用原研究 Python 引擎（build_P / macd_cross / ratio_timing 与 strategy-optimization-2026-12-16 funds() 同一循环）
独立复算每只 ETF 与四账户合计的年化、回撤，写成固定对照 scripts/strategy-kline/fixtures/l004-reference.json，
供 export-l004.mjs 的 JS 引擎（生产 timingGold）对账。只在引擎或输入变化时重跑。
用法（仓库根目录）：research-py/.venv/bin/python -I scripts/strategy-kline/py/l004_reference.py
"""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
R = ROOT / 'docs/research'
sys.dont_write_bytecode = True
sys.path.insert(0, str(R / 'execution-audit-cn-2026-11-30'))
import run as E  # noqa: E402  L-108：etf_events / build_P / macd_cross / ratio_timing / cb_stats

SRC = R / 'etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
CODES = ('510300', '510500', '512100', '159915')
COST = 0.001
START = '2018-01-02'


def adjusted(raw, code):
    k = raw['kline'][code + '_fqt0']  # [日, 开, 收, 高, 低]
    dates = [x[0] for x in k]
    assert dates == sorted(set(dates))
    op, close, hi, lo = np.array([x[1:5] for x in k], dtype=float).T
    divs, splits = E.etf_events(code, dates, op, close)
    po, ph, pl, pc, _, _ = E.build_P(op, hi, lo, close, divs, splits)
    return dates, po, pc


def main():
    blob = SRC.read_bytes()
    raw = json.loads(gzip.decompress(blob))
    a, _, ac = adjusted(raw, '510300')
    c, _, dc = adjusted(raw, '510880')
    bull = E.ratio_timing(a, ac, c, dc)
    hold, timing, out = [], [], {}
    for code in CODES:
        dates, op, close = adjusted(raw, code)
        gold, dead = E.macd_cross(close)
        pos = np.zeros(len(close))
        for i in range(121, len(close)):
            pos[i] = (not dead[i - 1]) if pos[i - 1] else (gold[i - 1] and bull[dates[i - 1]])
        before = np.roll(pos, 1)
        ret = (1 + before * (op / np.roll(close, 1) - 1)) * (1 - COST * abs(pos - before))
        ret *= 1 + pos * (close / op - 1)
        idx = pd.to_datetime(dates)
        t, h = pd.Series(ret.cumprod(), idx), pd.Series(close, idx)
        hold.append(h)
        timing.append(t)
        st, sh = E.cb_stats(t, START), E.cb_stats(h, START)
        out[code] = dict(timing=dict(cagr=st['ann'] / 100, mdd=st['mdd'] / 100), hold=dict(cagr=sh['ann'] / 100, mdd=sh['mdd'] / 100),
                         trades=int(np.abs(np.diff(pos)).sum()), firstBar=dates[0], lastBar=dates[-1])

    def equal(parts):
        frame = pd.concat(parts, axis=1).ffill().loc['2018-01':]
        assert not frame.isna().any().any()
        return (frame / frame.iloc[0]).mean(axis=1)

    t, h = equal(timing), equal(hold)
    st, sh = E.cb_stats(t, START), E.cb_stats(h, START)
    out['all'] = dict(timing=dict(cagr=st['ann'] / 100, mdd=st['mdd'] / 100), hold=dict(cagr=sh['ann'] / 100, mdd=sh['mdd'] / 100),
                      firstDay=str(t.index[0].date()), lastDay=str(t.index[-1].date()))
    res = dict(source='scripts/strategy-kline/py/l004_reference.py（原研究 run.py build_P / macd_cross / ratio_timing，strategy-optimization-2026-12-16 funds() 同一循环）',
               input=str(SRC.relative_to(ROOT)), inputSha256=hashlib.sha256(blob).hexdigest(), cost=COST, windowStart=START, results=out)
    dest = ROOT / 'scripts/strategy-kline/fixtures/l004-reference.json'
    dest.write_text(json.dumps(res, indent=1, ensure_ascii=False) + '\n')
    for k, v in out.items():
        print(k, {kk: (round(vv['cagr'] * 100, 4), round(vv['mdd'] * 100, 4)) if isinstance(vv, dict) else vv for kk, vv in v.items()})


if __name__ == '__main__':
    main()
