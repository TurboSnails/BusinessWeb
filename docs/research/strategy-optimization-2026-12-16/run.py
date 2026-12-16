"""从仓库根目录运行 research-py/.venv/bin/python -I docs/research/strategy-optimization-2026-12-16/run.py"""
import gzip
import hashlib
import json
import sys
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
sys.path.insert(0, str(R / 'execution-audit-cn-2026-11-30'))
import run as E  # L-108
sys.path.insert(0, str(R / 'strategy-optimize-r2-2026-11-30'))
import r2common as C

SPEC = hashlib.sha256((HERE / 'SPEC.md').read_bytes()).hexdigest()
assert SPEC == '4ae1d73eee925f4a55b5eb31478dd368875fe8a2e9c8a2dc183b08b381feba32'
out = {'spec': SPEC, 'cases': []}


def record(group, stress, start, end, stats, refs):
    rows = {}
    for key, (ann, dd) in stats.items():
        assert np.isfinite(ann) and -100 <= dd <= 0
        comparisons = {}
        for ref in refs:
            dr = ann - stats[ref][0]
            dm = abs(dd) - abs(stats[ref][1])
            comparisons[ref] = dict(dR=round(dr, 3), dD=round(dm, 3),
                                    passed=bool(dr > dm and dr >= -1))
        rows[key] = dict(ann=round(ann, 3), dd=round(dd, 3), vs=comparisons)
    out['cases'].append(dict(group=group, stress=stress, start=str(start), end=str(end), rows=rows))


def us():
    d, x = C.load()
    m = C.M
    for lag in (1, 2):
        refill = C.window_set(x['S'], lag, lag + 5)

        def target(t, kind):
            w = d.w(t, lag)
            if kind == 'fixed':
                w = .7
            if kind == 'soft':
                w = (w + .7) / 2
            if kind in ('refill', 'R2', 'half') and t in refill and x['T'][m.add_month(t, -lag)]:
                w += (1 - w) * (.5 if kind == 'half' else 1)
            mf = min(.15, 1 - w) if kind in ('mf', 'R2', 'half') else 0
            return {'MKT': w, 'MF': mf, 'CASH': 1 - w - mf}

        for group, first, last, kinds, refs in [
            ('macro', '1973-03', m.END, ['base', 'fixed', 'soft'], ['hold', 'base']),
            ('refill', '1987-01', m.MF_END, ['base', 'refill', 'mf', 'R2', 'half'], ['hold', 'base', 'R2']),
        ]:
            months = m.months(first, last)
            series = {'hold': d.MKT}
            for kind in kinds:
                series[kind] = m.run_portfolio(months, lambda t: target(t, kind), d.sleeves)
            for start in [first, '2010-01', '2020-01']:
                dates = m.months(start, last)
                stats = {}
                for key, returns in series.items():
                    values = [returns[t] for t in dates]
                    stats[key] = (100 * m.cagr(values), 100 * m.mdd(values))
                if group == 'refill' and lag == 1 and first == start:
                    assert np.allclose(stats['R2'], [12.40, -20.55], atol=.01)
                record(group, lag == 2, start, last, stats, refs)


def daily(group, stress, navs, starts, refs):
    frame = pd.DataFrame(navs).sort_index().ffill().dropna()
    if group == 'lowvol':
        # 事后诊断：每月末滚动 36 个月，窗口重叠，不能看作独立验证。
        ends = frame.groupby(frame.index.to_period('M')).tail(1).index
        wins = {k: 0 for k in refs}
        for left, right in zip(ends, ends[36:]):
            segment = frame.loc[left:right]
            stats = {k: E.cb_stats(segment[k], left) for k in segment}
            for k in refs:
                dr = stats['lvTiming']['ann'] - stats[k]['ann']
                dm = stats[k]['mdd'] - stats['lvTiming']['mdd']
                wins[k] += int(dr > dm and dr >= -1)
        out.setdefault('rolling', []).append(dict(stress=stress, windows=len(ends)-36, passes=wins))
        starts = [*starts, '2025-01-01']
    for start in starts:
        part = frame.loc[start:]
        assert part.index[0].year == int(start[:4]) and part.index.is_unique
        stats = {}
        for key in part:
            s = E.cb_stats(part[key], start)
            stats[key] = s['ann'], s['mdd']
        record(group, stress, part.index[0].date(), part.index[-1].date(), stats, refs)


def bonds():
    pool, buffer = [], []
    previous = []
    for (t, _), original in zip(E.PTS, E.SELS, strict=True):
        d = E.D
        eligible = d.eligible(t)
        ranked = sorted(eligible, key=lambda j: (d.close[t, j] + d.prem[t, j], d.codes[j]))
        assert list(original) == ranked[:20]
        keep = [j for j in previous if j in ranked[:30]]
        previous = (keep + [j for j in ranked if j not in keep])[:20]
        assert len(set(previous)) == 20
        buffer.append(previous)
        pool.append(ranked)
    for stress, size in enumerate(E.SIZES['A2']):
        navs = {'index': E.H_NAV}
        for label, selections in [('original', E.SELS), ('buffer', buffer), ('pool', pool)]:
            navs[label] = E.cb_backtest_real(selections, size, s2=bool(stress))
        daily('bonds', bool(stress), navs, ['2018-01-02', '2023-01-03'], ['index', 'original', 'pool'])
    fixed = {k: E.cb_backtest_orig(seq) for k, seq in
             [('pool', pool), ('original', E.SELS), ('buffer', buffer)]}
    out['fixedCostBonds'] = {k: E.cb_stats(s, '2018-01-02') for k, s in fixed.items()}
    assert abs(out['fixedCostBonds']['pool']['ann'] - 8.56) < .02
    out['monthlyReplacements'] = {
        k: round(float(np.mean([len(set(b) - set(a)) for a, b in zip(seq, seq[1:])])), 2)
        for k, seq in [('original', E.SELS), ('buffer', buffer)]}


def prices(raw, code):
    # L-088 现金分红以两套价格的差值变动还原，拆分日使用复权比值。
    a, b = raw[code + '_fqt0'], raw[code + '_fqt1']
    dates = [r[0] for r in a]
    assert dates == [r[0] for r in b]
    o, c = np.array([r[1:] for r in a]).T
    ao, ac = np.array([r[1:] for r in b]).T
    div = -np.diff(c - ac)
    div = np.where((div > .0015) & (code in ('510300', '510880', '159915')), div, 0)
    split = abs(c[1:] / c[:-1] - 1) > .25
    close = np.r_[1, np.cumprod(np.where(split, ac[1:] / ac[:-1], (c[1:] + div) / c[:-1]))]
    op = np.r_[o[0] / c[0], close[:-1] * np.where(split, ao[1:] / ac[:-1], (o[1:] + div) / c[:-1])]
    return dates, op, close


def funds():
    source = R / 'trend-offense-cn-2026-11-30/inputs-etf.json.gz'
    raw = json.loads(gzip.decompress(source.read_bytes()))
    out['etfSha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
    a, _, b = prices(raw, '510300')
    c, _, d = prices(raw, '510880')
    bull = E.ratio_timing(a, b, c, d)
    for stress, cost in [(False, .001), (True, .002)]:
        hold, timing = [], []
        for code in ('510300', '510500', '512100', '159915'):
            dates, op, close = prices(raw, code)
            gold, dead = E.macd_cross(close)
            pos = np.zeros(len(close))
            for i in range(121, len(close)):
                pos[i] = (not dead[i-1]) if pos[i-1] else (gold[i-1] and bull[dates[i-1]])
            # 昨日持仓取得隔夜收益，今日开盘换仓，新持仓取得日内收益。
            before = np.roll(pos, 1)
            ret = (1 + before * (op / np.roll(close, 1) - 1)) * (1 - cost * abs(pos - before))
            ret *= 1 + pos * (close / op - 1)
            if not stress:
                # 同一输入逐日对照生产 JS 执行引擎，包含开盘跳空和离场日。
                payload = [list(zip(dates, op.tolist(), close.tolist())), list(bull.items())]
                js = """
                import {timingGold} from './scripts/research/etf-strategy-oos/strategies.mjs'
                import {readFileSync} from 'node:fs'
                const [prices, signal] = JSON.parse(readFileSync(0, 'utf8'))
                const bars = prices.map(([date,open,close]) => ({date,open,close}))
                console.log(JSON.stringify(timingGold(bars, new Map(signal)).eq))
                """
                expected = subprocess.check_output(['node', '--input-type=module', '-e', js],
                    input=json.dumps(payload, default=bool), text=True, cwd=R.parents[1])
                np.testing.assert_allclose(ret.cumprod(), json.loads(expected), rtol=1e-10)
            idx = pd.to_datetime(dates)
            hold.append(pd.Series(close, idx))
            timing.append(pd.Series(ret.cumprod(), idx))
        def equal(parts, start):
            frame = pd.concat(parts, axis=1).ffill().loc[start:]
            assert not frame.isna().any().any()
            return (frame / frame.iloc[0]).mean(axis=1)
        h, t = equal(hold, '2018-01'), equal(timing, '2018-01')
        daily('etf', stress, {'hold': h, 'timing': t, 'half': (h+t)/2},
              ['2018-01-01', '2023-01-01'], ['hold', 'timing'])
        lv = E.ETF['512890']
        mix = pd.DataFrame({'hold': h, 'timing': t, 'lv': pd.Series(lv.Pc, pd.to_datetime(lv.dates))}).ffill().loc['2020-01':]
        mix = mix / mix.iloc[0]
        mix['lvHold'] = (mix.lv + mix.hold) / 2
        mix['lvTiming'] = (mix.lv + mix.timing) / 2
        daily('lowvol', stress, mix, ['2020-01-01', '2023-01-01'], ['hold', 'timing', 'lvHold', 'lv'])


if __name__ == '__main__':
    us()
    funds()
    bonds()
    assert len(out['cases']) == 26
    out['screen'] = {}
    for group, key, refs in [('macro', 'soft', ['hold', 'base']),
                             ('refill', 'half', ['hold', 'base', 'R2']),
                             ('etf', 'half', ['hold', 'timing']),
                             ('bonds', 'buffer', ['index', 'original']),
                             ('lowvol', 'lvTiming', ['hold', 'timing'])]:
        tests = [c['rows'][key]['vs'] for c in out['cases']
                 if c['group'] == group and not c['start'].startswith('2025')]
        out['screen'][group] = dict(key=key, refs=refs, cases=len(tests),
                                    passes=sum(all(t[r]['passed'] for r in refs) for t in tests))
    (HERE / 'results.json').write_text(json.dumps(out, indent=2, allow_nan=False) + '\n')
