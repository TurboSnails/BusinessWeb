"""L-153 只读已公开的历史回测，补齐总览。Python 3.11+，仅标准库。"""
import csv
import json
import math
import runpy
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
R = HERE.parent
ROOT = R.parents[1]


def read(path):
    return json.loads((R / path).read_text())


def metrics(annual, drawdown, scale=100):
    assert math.isfinite(annual) and -100 <= scale * drawdown <= 0
    return dict(cagr=round(annual * scale, 2), mdd=round(drawdown * scale, 2))


def row(window, label, strategy, reference, source, note):
    assert window[0] < window[1]
    return dict(window=window, **strategy, hold=dict(label=label, **reference), source=source, note=note)


def stats(nav, years):
    peak, dd = 1, 0
    for value in nav:
        assert value > 0
        peak = max(peak, value)
        dd = min(dd, value / peak - 1)
    return metrics(nav[-1] ** (1 / years) - 1, dd)


def silver():
    # 读取原研究已发布的固定两月交易。信号外持有 SPY，收盘换仓后从下一日开始吃新资产收益。
    study = runpy.run_path(str(R / 'gsr-vix-event-2026-11-29/run.py'))
    data = json.loads(study['SITE_DATA'].read_text())
    spy = study['load_spy']()
    with study['SILVER'].open() as f:
        slv = {r['date']: float(r['adj_close']) for r in csv.DictReader(f)}
    days = sorted(d for d in spy if data['start'] <= d <= data['end'])
    assert (days[0], days[-1]) == (data['start'], data['end'])
    cost = study['COST']
    switches = {}
    multiple = 1
    last = days[0]
    for event in data['events']:
        fixed = event['exits']['fixed']
        buy, sell = event['buy'], fixed['sell']
        assert last < buy < sell <= days[-1] and days.index(sell) - days.index(buy) == fixed['sessions']
        for name, px in [('slv', slv), ('spy', spy)]:
            net = (px[sell] / px[buy] * (1 - cost)**2 - 1) * 100
            assert math.isclose(net, fixed[name]['return'], abs_tol=1e-7)
        switches[buy], switches[sell] = True, False
        multiple *= (slv[sell] / slv[buy]) / (spy[sell] / spy[buy]) * (1 - cost)**4
        last = sell
    assert len(switches) == 24
    nav, holding = [1], False
    for prev, day in zip(days, days[1:]):
        asset = slv if holding else spy
        value = nav[-1] * asset[day] / asset[prev]
        if day in switches:
            holding = switches[day]
            value *= (1 - cost)**2  # 卖旧、买新，各扣 0.1%
        nav.append(value)
    hold = [spy[d] / spy[days[0]] for d in days]
    assert not holding and math.isclose(nav[-1], hold[-1] * multiple, rel_tol=1e-10)
    years = (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days / 365.25
    return row([days[0], days[-1]], '标普500 ETF SPY', stats(nav, years), stats(hold, years),
               'L-069 / L-066 固定两个月', '重建全期净值。平时持有 SPY，12 次信号后换入 SLV 两个月。每次换仓卖出和买入各扣 0.1%，未计共同的初始建仓与期末清仓。')


def cn_factor():
    # 已公开的横截面验证区，未读取待确认区。按月复利，回撤只比较月末。
    ledger = ROOT / 'research-py/factor-ledger'
    trial = '20261127T203857392630-cn_multi4-8181f7-efc06e'
    record = next(json.loads(line) for line in (ledger / 'cn.jsonl').read_text().splitlines() if trial in line)
    assert record['zone'] == 'validate' and record['trial_id'] == trial
    with (ledger / record['series_path']).open() as f:
        rows = list(csv.DictReader(f))
    period = record['sample']
    assert len(rows) == period['n_periods'] == 224 and rows[-1]['date'] == period['last_period_end']
    paths = [[1], [1]]
    for r in rows:
        top, pool = float(r['top_ew']), float(r['univ_ew'])
        assert math.isclose(top - pool, float(r['tmu_ew']), abs_tol=1e-7)
        for path, ret in zip(paths, [top, pool]):
            path.append(path[-1] * (1 + ret))
    return row([period['first_period'], period['last_period_end']], 'A 股验证池等权',
               *(stats(p, len(rows) / 12) for p in paths), 'L-043 cn_multi4',
               'A 股横截面验证区，月度等权收益复利，未扣交易成本，月末回撤。与港股区间和费用不同，不合并。')


def build():
    out = {}
    audit = read('execution-audit-cn-2026-11-30/results.json')
    old = audit['rules']['A1b']['windows']['full']['S1']
    cases = read('strategy-optimization-2026-12-16/corrected.json')['cases']
    etf = next(c for c in cases if c['group'] == 'etf' and not c['stress'] and c['start'] == '2018-01-02')
    out['l004'] = row([etf['start'], etf['end']], '四宽基持有',
                      *(metrics(etf['rows'][k]['ann'], etf['rows'][k]['dd'], 1) for k in ['timing', 'hold']),
                      'L-151 / L-154 规则④', '按分红、份额折算事件复权，含 510500 在 2022 年的分拆。510300、510500、512100、159915 初始等分，次日开盘成交，单边成本 0.1%。'
                      f"另据 L-108，2012 年 7 月起仅用 510300、收盘调仓时年化 {old['ann']:.2f}%，低于持有的 {old['ctrlAnn']:.2f}%。")
    panic = audit['rules']['A3']['windows']['full']['S1']
    out['l087'] = row(['2012-07-02', '2023-10-31'], '沪深300 ETF 510300',
                      metrics(panic['ann'], panic['mdd'], 1), metrics(panic['ctrlAnn'], panic['ctrlMdd'], 1),
                      'L-108 A3 S1', '采用 510300 的实际交易价格和成交成本模拟，与同期持有同一 ETF 比较。')
    path = R / 'dividend-spread-variants-2026-11-30'
    ds = read(path / 'results.json')
    lv = read('three-strategies-2026-12-16/results.json')['lv']['normal']['2013-12-31']
    out['l110'] = row(['2014-01-02', ds['end']], '沪深300全收益',
                      *(metrics(lv[k]['ann'], lv[k]['dd'], 1) for k in ['base', 'hold']),
                      'L-154 LV-F2', '金叉买入与死叉卖出均在下一交易日收盘执行。按涨跌后实际仓位与目标仓位的差额计费。原 L-110 前推单独保留。')
    out['spread'] = row(ds['windows']['full'], '沪深300全收益',
                        *(metrics(ds['strategies'][k]['full']['annual'], ds['strategies'][k]['full']['mdd']) for k in ['S0', 'HOLD']),
                        'L-109 S0', '沿用 L-064 股息差原规则和全期窗口，不按回测收益挑选变体。')
    style = read('style-rotation-2026-11-28/results.json')
    m = style['markets']['dxus']
    out['l042'] = row(style['windows']['dxus'], '发达市场（除美）', metrics(m['R2']['cagr'], m['R2']['maxDd']),
                      metrics(m['MKT']['cagr'], m['MKT']['maxDd']), 'L-042 R2',
                      '美国以外发达市场主样本，按月选择各因子的强势一侧。回撤按月末计算，原确认检验看夏普差。')
    hk = read('factorlab-confirm-2026Q4/confirm-hk_vqs52.json')
    bt = hk['backtests']['equal']
    out['factors'] = row([bt['start'], hk['summary']['last_period_end']], '港股池等权',
                         *(metrics(bt[k]['cagr'], bt[k]['maxdd']) for k in ['top', 'universe']),
                         'L-045 hk_vqs52', '仅港股，按因子得分选前 20% 等权持有。采用已公布的扣费回测，起点为首次调仓基准日。')
    out['factors']['cn'] = cn_factor()
    out['l069'] = silver()
    return out


if __name__ == '__main__':
    (HERE / 'results.json').write_text(json.dumps(build(), indent=2, ensure_ascii=False, allow_nan=False) + '\n')
