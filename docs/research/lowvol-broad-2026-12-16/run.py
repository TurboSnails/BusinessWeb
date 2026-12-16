"""L-152 红利低波＋四宽基择时优化空间。从仓库根目录运行：
research-py/.venv/bin/python -I docs/research/lowvol-broad-2026-12-16/run.py
只输出汇总到 results.json，不写原始行情。方案见 SPEC.md。"""
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
sys.path.insert(0, str(R / 'execution-audit-cn-2026-11-30'))
import run as E  # L-108：512890 复权价、MACD 金叉死叉、比值牛熊

SPEC = hashlib.sha256((HERE / 'SPEC.md').read_bytes()).hexdigest()
assert SPEC == '70cb82dd8422c3c2bb8241be60f3c587719661695ff69ab3ffe29e50cf02b0bc', SPEC

CODES = ('510300', '510500', '512100', '159915')
COSTS = (.001, .002)
CASH_YIELD = .015
STRONG = ('2021-02-01', '2024-02-29')  # L-149 的红利低波强势期
VARIANTS = {
    'base': dict(w=.5, rebal=None, idle='cash'),
    'w33': dict(w=1/3, rebal=None, idle='cash'),
    'w67': dict(w=2/3, rebal=None, idle='cash'),
    'yearly': dict(w=.5, rebal='yearly', idle='cash'),
    'band': dict(w=.5, rebal='band', idle='cash'),
    'cash15': dict(w=.5, rebal=None, idle='cash15'),
    'yearCash': dict(w=.5, rebal='yearly', idle='cash15'),
    'idleLv': dict(w=.5, rebal=None, idle='lv'),
}
REFS = ('hold', 'timing', 'lv', 'lvHold')


def prices(raw, code):
    # 与 L-151 相同：L-088 现金分红以两套价格的差值还原，拆分日使用复权比值。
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


source = R / 'trend-offense-cn-2026-11-30/inputs-etf.json.gz'
RAW = json.loads(gzip.decompress(source.read_bytes()))
lv = E.ETF['512890']
LV_O = dict(zip(lv.dates, lv.Po))
LV_C = dict(zip(lv.dates, lv.Pc))
a, _, b = prices(RAW, '510300')
c_, _, d_ = prices(RAW, '510880')
BULL = E.ratio_timing(a, b, c_, d_)


def leg(code, cost, idle):
    """一个规则④子账户：收盘确认，次日开盘换仓。返回 (日期, 净值, 持仓)。"""
    dates, op, close = prices(RAW, code)
    gold, dead = E.macd_cross(close)
    n = len(close)
    pos = np.zeros(n)
    for i in range(121, n):
        pos[i] = (not dead[i-1]) if pos[i-1] else (gold[i-1] and BULL[dates[i-1]])
    lc = pd.Series([LV_C.get(d, np.nan) for d in dates]).ffill().to_numpy()
    lo = np.array([LV_O.get(d, np.nan) for d in dates])
    lo = np.where(np.isnan(lo), lc, lo)
    nav = np.ones(n)
    for i in range(1, n):
        was, now = pos[i-1], pos[i]
        night = was * (op[i] / close[i-1] - 1)
        day = now * (close[i] / op[i] - 1)
        fee = cost * abs(now - was)
        has_lv = idle == 'lv' and not np.isnan(lc[i-1])
        if idle == 'cash15':
            gap = (pd.Timestamp(dates[i]) - pd.Timestamp(dates[i-1])).days
            night += (1 - was) * ((1 + CASH_YIELD) ** (gap / 365.25) - 1)
        elif has_lv:
            night += (1 - was) * (lo[i] / lc[i-1] - 1)
            day += (1 - now) * (lc[i] / lo[i] - 1)
            fee *= 2
        nav[i] = nav[i-1] * (1 + night) * (1 - fee) * (1 + day)
    idx = pd.to_datetime(dates)
    return pd.Series(nav, idx), pd.Series(pos, idx)


LEGS = {(cost, idle): [leg(code, cost, idle) for code in CODES]
        for cost in COSTS for idle in ('cash', 'cash15', 'lv')}
HOLD = [pd.Series(prices(RAW, code)[2], pd.to_datetime(prices(RAW, code)[0])) for code in CODES]
LV = pd.Series(lv.Pc, pd.to_datetime(lv.dates))


def stats(nav):
    s = nav / nav.iloc[0]
    days = (s.index[-1] - s.index[0]).days
    return 100 * (s.iloc[-1] ** (365.25 / days) - 1), 100 * float((s / s.cummax() - 1).min())


def frame(start, end, cost, idle):
    legs = LEGS[(cost, idle)]
    cols = {f't{k}': s for k, (s, _) in enumerate(legs)}
    cols |= {f'p{k}': p for k, (_, p) in enumerate(legs)}
    cols |= {f'h{k}': s for k, s in enumerate(HOLD)}
    cols['lv'] = LV
    f = pd.DataFrame(cols).sort_index().ffill().loc[start:end]
    assert not f.isna().any().any() and f.index.is_unique
    return f


def simulate(f, cost, w, rebal):
    """红利低波一腿 + 四个择时子账户，按需恢复目标权重。返回净值与股票暴露。"""
    rl = f['lv'].pct_change().fillna(0).to_numpy()
    rt = np.column_stack([f[f't{k}'].pct_change().fillna(0).to_numpy() for k in range(4)])
    pos = np.column_stack([f[f'p{k}'].to_numpy() for k in range(4)])
    dates = f.index
    vl, vt = w, np.full(4, (1 - w) / 4)
    nav, expo = np.ones(len(f)), np.zeros(len(f))
    pending = False
    for i in range(len(f)):
        if i:
            vl *= 1 + rl[i]
            vt = vt * (1 + rt[i])
        total = vl + vt.sum()
        due = pending or (rebal == 'yearly' and i and dates[i].year != dates[i-1].year)
        pending = False
        if due:
            trade = abs(w * total - vl)
            fee = cost * trade * (1 + (vt @ pos[i]) / vt.sum())
            total -= fee
            vt *= (1 - w) * total / vt.sum()
            vl = w * total
        if rebal == 'band' and (i + 1 == len(f) or dates[i+1].month != dates[i].month):
            pending = abs(vl / total - w) > .10
        nav[i] = total
        expo[i] = (vl + vt @ pos[i]) / total
    return pd.Series(nav, dates), expo


def series(start, end, cost):
    """一个窗口里的所有候选和对照（重新按目标权重起步）。"""
    out = {}
    base_f = frame(start, end, cost, 'cash')
    hold = pd.concat([base_f[f'h{k}'] / base_f[f'h{k}'].iloc[0] for k in range(4)], axis=1).mean(axis=1)
    timing = pd.concat([base_f[f't{k}'] / base_f[f't{k}'].iloc[0] for k in range(4)], axis=1).mean(axis=1)
    lvn = base_f['lv'] / base_f['lv'].iloc[0]
    out |= {'hold': hold, 'timing': timing, 'lv': lvn, 'lvHold': (lvn + hold) / 2}
    expo = None
    for key, v in VARIANTS.items():
        f = base_f if v['idle'] == 'cash' else frame(start, end, cost, 'cash15' if v['idle'] == 'cash15' else 'lv')
        out[key], e = simulate(f, cost, v['w'], v['rebal'])
        if key == 'base':
            expo = e
    # 不再平衡时，原方案应等于两腿净值各半。
    assert np.allclose(out['base'].to_numpy(), ((lvn + timing) / 2).to_numpy(), rtol=1e-12)
    return out, expo


def judge(x, y):
    dr, dd = x[0] - y[0], abs(x[1]) - abs(y[1])
    return dict(dR=round(dr, 3), dD=round(dd, 3), passed=bool(dr > dd and dr >= -1))


def table(navs, refs):
    st = {k: stats(s) for k, s in navs.items()}
    return {k: dict(ann=round(v[0], 3), dd=round(v[1], 3),
                    vs={r: judge(v, st[r]) for r in refs if r != k}) for k, v in st.items()}, st


def first_on_or_after(day):
    idx = LV.index
    return idx[idx >= pd.Timestamp(day)][0]


def reproduce():
    """L-151 口径：子账户 2018 年起等分漂移，2020 年起与 512890 各半。"""
    legs = LEGS[(.001, 'cash')]
    t = pd.concat([s for s, _ in legs], axis=1).ffill().loc['2018-01':]
    t = (t / t.iloc[0]).mean(axis=1)
    mix = pd.DataFrame({'t': t, 'lv': LV}).ffill().loc['2020-01':]
    mix = mix / mix.iloc[0]
    ann, dd = stats(((mix.lv + mix.t) / 2).loc['2020-01-01':])
    assert abs(ann - 9.95) < .01 and abs(dd + 12.42) < .01, (ann, dd)
    return dict(ann=round(ann, 3), dd=round(dd, 3), note='L-151 口径（子账户 2018 年起等分）')


def main():
    end = LV.index[-1]
    out = dict(spec=SPEC, etfSha256=hashlib.sha256(source.read_bytes()).hexdigest(), end=str(end.date()),
               variants={k: v | {'w': round(v['w'], 4)} for k, v in VARIANTS.items()},
               reproduce=reproduce(), cases=[])
    keys = [*REFS, *VARIANTS]
    paths = {}
    for cost in COSTS:
        for year in range(2020, 2026):
            start = first_on_or_after(f'{year}-01-01')
            navs, expo = series(start, end, cost)
            rows, _ = table(navs, [*REFS, 'base'])
            role = 'main' if year in (2020, 2023) else 'diag' if year == 2025 else 'start'
            out['cases'].append(dict(start=str(start.date()), end=str(end.date()), cost=cost, role=role, rows=rows))
            if year == 2020:
                paths[cost] = navs, expo

    # 滚动 36 个月：每月首个交易日重新起步。
    months = LV.loc['2020-01-01':].groupby(LV.loc['2020-01-01':].index.to_period('M')).head(1).index
    rolling = {}
    for cost in COSTS:
        wins = {k: {r: 0 for r in [*REFS, 'base']} for k in VARIANTS}
        n = 0
        for left in months:
            right = left + pd.DateOffset(months=36)
            if right > end:
                break
            navs, _ = series(left, LV.index[LV.index <= right][-1], cost)
            st = {k: stats(s) for k, s in navs.items()}
            n += 1
            for k in VARIANTS:
                for r in [*REFS, 'base']:
                    if r != k:
                        wins[k][r] += judge(st[k], st[r])['passed']
        rolling[str(cost)] = dict(windows=n, passes=wins)
    out['rolling'] = rolling

    # 剔除红利强势期：去掉 2021-02～2024-02 的日收益后拼接（2020 年起的路径）。
    navs, expo = paths[.001]
    keep = ~((navs['base'].index >= STRONG[0]) & (navs['base'].index <= STRONG[1]))
    chained = {k: (1 + s.pct_change().fillna(0)[keep]).cumprod() for k, s in navs.items()}
    # 剔除的日收益对应 (前收盘, 当日收盘]，年化分母也要扣除这段日历时间。
    idx = navs['base'].index
    removed = idx[~keep][-1] - idx[idx < STRONG[0]][-1]
    for path in chained.values():
        path.index = path.index.where(path.index < STRONG[0], path.index - removed)
        assert path.index.is_monotonic_increasing and path.index.is_unique
    ex_rows, _ = table(chained, [*REFS, 'base'])
    out['exStrong'] = dict(cut=list(STRONG), calendarDays=(chained['base'].index[-1] - idx[0]).days, days=int(keep.sum()), rows=ex_rows)

    # 逐年收益（2020 年起的路径，普通成本）。
    years = {}
    for k in keys:
        s = navs[k]
        ye = s.groupby(s.index.year).last()
        prev = pd.concat([pd.Series([1.0], [ye.index[0] - 1]), ye.iloc[:-1]])
        years[k] = {str(y): round(100 * (ye[y] / prev.iloc[i] - 1), 2) for i, y in enumerate(ye.index)}
    out['years'] = years

    # 诊断：择时是否只是降低了仓位。
    f = frame(navs['base'].index[0], end, .001, 'cash')
    timing_pos = pd.concat([f[f'p{k}'] for k in range(4)], axis=1)
    e = float(np.mean(expo))
    lv_cash = e * navs['lv'] + (1 - e)
    rl = navs['lv'].pct_change().dropna()
    rt = navs['timing'].pct_change().dropna()
    out['diagnostics'] = dict(
        baseAvgExposure=round(e, 4),
        timingAvgPosition={c: round(float(timing_pos[f'p{k}'].mean()), 4) for k, c in enumerate(CODES)},
        corrLvTiming=round(float(rl.corr(rt)), 4),
        corrLvHold=round(float(rl.corr(navs['hold'].pct_change().dropna())), 4),
        lvCash=dict(zip(('ann', 'dd'), map(lambda x: round(x, 3), stats(lv_cash)))),
        baseVsLvCash=judge(stats(navs['base']), stats(lv_cash)),
    )
    last = timing_pos.iloc[-1]
    out['current'] = dict(asOf=str(f.index[-1].date()), bull=bool(BULL.get(str(f.index[-1].date()))),
                          lvWeight=round(float(.5 * navs['lv'].iloc[-1] / navs['base'].iloc[-1]), 6),
                          positions={c: int(last[f'p{k}']) for k, c in enumerate(CODES)})

    # 按 SPEC 四条筛选。
    main_cases = [c for c in out['cases'] if c['role'] == 'main']
    base_roll = rolling['0.001']['passes']['base']['timing']
    screen = {}
    for k in VARIANTS:
        if k == 'base':
            continue
        c1 = all(c['rows'][k]['vs']['base']['passed'] for c in main_cases)
        c2 = all(c['rows'][k]['vs'][r]['passed'] for c in main_cases for r in ('timing', 'hold'))
        c3 = rolling['0.001']['passes'][k]['timing'] >= base_roll
        c4 = ex_rows[k]['vs']['base']['passed']
        screen[k] = dict(vsBase=c1, vsRefs=c2, rolling=c3, exStrong=c4, qualified=c1 and c2 and c3 and c4)
    out['screen'] = screen
    out['qualified'] = [k for k, v in screen.items() if k != 'yearCash' and v['qualified']]
    assert out['qualified'] == ['yearly', 'cash15'], '组合仅适用于这两项单项合格时'
    (HERE / 'results.json').write_text(json.dumps(out, indent=2, ensure_ascii=False, allow_nan=False) + '\n')
    print(json.dumps(dict(reproduce=out['reproduce'], screen=screen, diagnostics=out['diagnostics'],
                          current=out['current']), ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
