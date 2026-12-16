"""带记忆的三因子回测（双高预警 + 跌破均线确认）。
用法（在任意目录）: python3 -B -I memory/backtest.py
只读 ../triple/monthly.csv（相对本脚本），先跑单元测试与复现校验，再写出 memory/ 下的 CSV。
spy_fwd12 不读取；*_net 列只用于校验复现，不参与计算。
"""
import csv
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'triple')
COST = 0.001
LS = (3, 6, 12)
MAIN_L = 6
CAL = {  # 口径: (趋势列, 年龄偏移)。main: 预警行之后第1..L行; s1: 同行年龄1
    'main': ('below_200', 0),
    's1': ('below_prev', 1),
}
SEGS = (('all', None, None), ('pre2017', None, '2017-01'), ('from2017', '2017-01', None))
YEARS = ('2008', '2020', '2022')


# ---------------- 核心 ----------------
def memory_weights(dual, trend, L, offset):
    """返回 (权重列表, 每行状态列表, 事件列表)。事件: dict(warn=i, cut=i, age=a, restore=k或None)。
    规则顺序（每行）: 已减仓 -> 趋势为0则恢复(当行双高可重新预警)，否则维持并忽略双高；
    未减仓 -> 双高则刷新预警 -> 计算年龄 age=i-warn+offset，>L 作废，1<=age<=L 且趋势=1 则减仓并消耗预警。"""
    w, st, ev = [], [], []
    warn, reduced = None, False
    for i in range(len(dual)):
        s = ''
        if reduced:
            if trend[i] == 0:
                reduced = False
                ev[-1]['restore'] = i
                s = 'restore'
                if dual[i]:
                    warn = i
                    s += '+warn'
            else:
                s = 'hold' + ('(ignore_dual)' if dual[i] else '')
        else:
            if dual[i]:
                warn = i
                s = 'warn'
            if warn is not None:
                age = i - warn + offset
                if age > L:
                    warn = None
                    s = (s + ' ' if s else '') + 'expired'
                elif age >= 1:
                    s = (s + ' ' if s else '') + 'age%d' % age
                    if trend[i]:
                        reduced = True
                        ev.append({'warn': warn, 'cut': i, 'age': age, 'restore': None})
                        warn = None
                        s += ' cut'
        w.append(0.5 if reduced else 1.0)
        st.append(s)
    return w, st, ev


def simulate(w, spy, bill):
    """月度回测：期初现金建仓(换手1)，此后每月末按漂移后权重再平衡到目标，成本=COST*买卖金额。"""
    net, turn, wd = [], [], None
    for i in range(len(w)):
        T = 1.0 if wd is None else 2 * abs(w[i] - wd)
        g = w[i] * (1 + spy[i]) + (1 - w[i]) * (1 + bill[i])
        net.append((1 - COST * T) * g - 1)
        turn.append(T)
        wd = w[i] * (1 + spy[i]) / g
    return net, turn


def runs(w):
    return sum(1 for i, x in enumerate(w) if x < 1 and (i == 0 or w[i - 1] >= 1))


def metrics(net, turn, w, months):
    nav, peak, mdd = 1.0, 1.0, 0.0
    for r in net:
        nav *= 1 + r
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    n = len(net)
    d = {'months': n, 'cagr': nav ** (12 / n) - 1, 'mdd': mdd,
         'reduced_months': sum(1 for x in w if x < 1), 'reduced_runs': runs(w),
         'traded_per_year': sum(turn) / (n / 12), 'avg_spy': sum(w) / n}
    for y in YEARS:
        idx = [i for i, m in enumerate(months) if m.startswith(y)]
        d['ret_' + y] = math.prod(1 + net[i] for i in idx) - 1 if len(idx) == 12 else ''
    return d


# ---------------- 单元测试 ----------------
def tests():
    def W(d, t, L=3, off=0):
        return memory_weights(d, t, L, off)[0]
    H = 0.5
    # 预警当月保持满仓；第1..L行可触发；第L行含
    assert W([1], [1]) == [1]
    assert W([1, 0, 0, 1], [0, 0, 0, 1]) == [1, 1, 1, 1]          # 当行刷新, age0 不触发
    assert W([1, 0, 0, 0], [0, 0, 0, 1]) == [1, 1, 1, H]          # age=L=3 触发
    # 过期作废
    assert W([1, 0, 0, 0, 0], [0, 0, 0, 0, 1]) == [1] * 5          # age4>3
    assert W([1, 0, 0, 0, 0, 0], [0, 0, 0, 0, 1, 1]) == [1] * 6
    # 连续双高刷新
    assert W([1, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 1]) == [1] * 5 + [H]
    assert W([1, 1, 1, 1, 1, 0], [0, 0, 0, 0, 0, 1]) == [1] * 5 + [H]
    # 消耗：恢复后无新预警不再减仓
    assert W([1, 0, 0, 0, 0], [0, 1, 0, 1, 1]) == [1, H, 1, 1, 1]
    # 触发后即使超过 L 仍维持半仓直到趋势恢复
    assert W([1, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 1, 1, 1, 0]) == [1, 1, 1, H, H, H, H, 1]
    # 减仓期间忽略新双高
    assert W([1, 0, 1, 0, 0], [0, 1, 1, 0, 1]) == [1, H, H, 1, 1]
    # 恢复当行双高可重新预警
    assert W([1, 0, 1, 0], [0, 1, 0, 1]) == [1, H, 1, H]
    # s1 偏移: 同行年龄1，第L行(年龄L)为最后有效
    assert W([1], [1], 3, 1) == [H]
    assert W([1, 0, 0], [0, 0, 1], 3, 1) == [1, 1, H]
    assert W([1, 0, 0, 0], [0, 0, 0, 1], 3, 1) == [1] * 4
    assert W([1, 0, 1, 0], [0, 1, 0, 1], 3, 1) == [1, H, 1, H]     # 恢复行重新预警(年龄1)
    # 事件记录
    _, _, ev = memory_weights([1, 0, 0, 0, 0], [0, 0, 1, 1, 0], 3, 0)
    assert ev == [{'warn': 0, 'cut': 2, 'age': 2, 'restore': 4}]
    _, _, ev = memory_weights([1, 0], [0, 1], 3, 0)
    assert ev[0]['restore'] is None                                 # 期末未恢复
    # 成本: 建仓换手1；满仓->半仓换手1；半仓按漂移再平衡
    net, turn = simulate([1, 0.5, 0.5], [0.1, 0.0, 0.0], [0.0, 0.0, 0.0])
    assert turn[0] == 1 and abs(turn[1] - 1) < 1e-12 and turn[2] == 0
    assert abs(net[0] - (0.999 * 1.1 - 1)) < 1e-12 and abs(net[1] + 0.001) < 1e-12
    net, turn = simulate([0.5, 0.5], [0.1, 0.0], [0.0, 0.0])
    assert abs(turn[1] - 2 * abs(0.5 - 0.55 / 1.05)) < 1e-12
    # 跨期维持: 分段只切片全期状态路径并独立建仓
    full, _, _ = memory_weights([1, 0, 0, 0, 0], [0, 1, 1, 1, 0], 3, 0)
    seg = full[2:]
    assert seg[0] == H and simulate(seg, [0] * 3, [0] * 3)[1][0] == 1.0
    print('单元测试通过')


# ---------------- 主流程 ----------------
def fmt(x):
    return '%.10f' % x if isinstance(x, float) else x


def write(path, rows, cols):
    with open(os.path.join(HERE, path), 'w', newline='') as f:
        wr = csv.writer(f)
        wr.writerow(cols)
        for r in rows:
            wr.writerow([fmt(r.get(c, '')) for c in cols])


def main():
    tests()
    R = list(csv.DictReader(open(os.path.join(SRC, 'monthly.csv'))))
    n = len(R)
    months = [r['return_month'] for r in R]
    assert n == 240 and months[0] == '2006-12' and months[-1] == '2026-11'
    for a, b in zip(R, R[1:]):  # 月份连续
        y, m = map(int, a['return_month'].split('-'))
        assert b['return_month'] == '%04d-%02d' % (y + m // 12, m % 12 + 1)
    spy = [float(r['spy_ret']) for r in R]
    bill = [float(r['bill_ret']) for r in R]
    dual = [int(r['dual_high']) for r in R]
    # 本数据中 dual_high 与 below_200 从不同行（故 main 的“当行刷新不触发”无实际影响）
    assert not any(d and int(r['below_200']) for d, r in zip(dual, R))

    strat = {}   # name -> 全期权重
    states, events = {}, []
    for cal, (col, off) in CAL.items():
        tr = [int(r[col]) for r in R]
        strat[cal + '_trend_only'] = [0.5 if t else 1.0 for t in tr]
        for L in LS:
            w, st, ev = memory_weights(dual, tr, L, off)
            name = '%s_mem_L%d' % (cal, L)
            strat[name], states[name] = w, st
            assert all(t == 1 for x, t in zip(w, tr) if x < 1)  # 减仓行趋势必为1
            net, turn = simulate(w, spy, bill)
            for e in ev:
                i, k = e['cut'], e['restore']
                end = k if k is not None else n
                sp = math.prod(1 + spy[j] for j in range(i, end)) - 1
                pf = math.prod(1 + net[j] for j in range(i, end))
                if k is not None:
                    pf *= 1 - COST * turn[k]
                pf -= 1
                events.append({
                    'strategy': name, 'latest_warning_signal': R[e['warn']]['signal_month'],
                    'confirm_signal': R[i]['signal_month'], 'age': e['age'],
                    'cut_trade_date': R[i]['entry_date'],
                    'restore_signal': R[k]['signal_month'] if k is not None else '',
                    'restore_trade_date': R[k]['entry_date'] if k is not None else '(未恢复)',
                    'half_months': end - i, 'spy_ret': sp, 'port_ret': pf, 'net_contrib': pf - sp})
    strat['buy_hold'] = [1.0] * n

    # 逐月表（全期路径）
    mrows = []
    nets = {k: simulate(v, spy, bill)[0] for k, v in strat.items()}
    for i, r in enumerate(R):
        d = {c: r[c] for c in ('return_month', 'signal_month', 'entry_date', 'end_date',
                               'dual_high', 'below_200', 'below_prev')}
        d['spy_ret'], d['bill_ret'] = spy[i], bill[i]
        for k in strat:
            d['w_' + k], d['net_' + k] = strat[k][i], nets[k][i]
            if k in states:
                d['state_' + k] = states[k][i]
        mrows.append(d)
    mcols = list(mrows[0].keys())

    # 汇总：分段独立建仓，状态沿用全期路径；静态组合用本段对应记忆策略的平均仓位
    srows = []
    for seg, lo, hi in SEGS:
        idx = [i for i in range(n) if (lo is None or months[i] >= lo) and (hi is None or months[i] < hi)]
        sm = [months[i] for i in idx]
        ss, bb = [spy[i] for i in idx], [bill[i] for i in idx]
        segw = {k: [v[i] for i in idx] for k, v in strat.items()}
        for cal in CAL:
            for L in LS:
                avg = sum(segw['%s_mem_L%d' % (cal, L)]) / len(idx)
                segw['%s_static_L%d' % (cal, L)] = [avg] * len(idx)
        order = [k for cal in CAL for k in
                 ['%s_mem_L%d' % (cal, L) for L in LS] + ['%s_trend_only' % cal] +
                 ['%s_static_L%d' % (cal, L) for L in LS]] + ['buy_hold']
        for k in order:
            net, turn = simulate(segw[k], ss, bb)
            d = {'period': seg, 'strategy': k, 'start': R[idx[0]]['entry_date'],
                 'end': R[idx[-1]]['end_date']}
            d.update(metrics(net, turn, segw[k], sm if seg == 'all' else []))
            if '_static_' in k:
                d['reduced_months'] = d['reduced_runs'] = ''
            srows.append(d)
    scols = list(srows[0].keys())

    # 复现校验：纯趋势、买持与 triple 结果一致
    for k, col in (('main_trend_only', 'trend_only_net'), ('buy_hold', 'buy_hold_net')):
        assert max(abs(a - float(r[col])) for a, r in zip(nets[k], R)) < 1e-9, k
    ref = {(r['period'], r['strategy']): r for r in csv.DictReader(open(os.path.join(SRC, 'strategies.csv')))}
    for mine, theirs in (('main_trend_only', 'trend_only'), ('s1_trend_only', 's1_trend_prevday'),
                         ('buy_hold', 'buy_hold')):
        for s in srows:
            if s['strategy'] == mine:
                t = ref[(s['period'], theirs)]
                for c in ('cagr', 'mdd', 'traded_per_year', 'avg_spy', 'reduced_months', 'reduced_runs'):
                    assert abs(float(s[c]) - float(t[c])) < 1e-8, (mine, s['period'], c)
    # 静态平均仓位 = 记忆策略；事件表与逐月减仓月数一致
    for s in srows:
        if '_static_' in s['strategy']:
            m = next(x for x in srows if x['period'] == s['period'] and
                     x['strategy'] == s['strategy'].replace('static', 'mem'))
            assert abs(s['avg_spy'] - m['avg_spy']) < 1e-12
    for k in strat:
        if '_mem_' in k:
            assert sum(e['half_months'] for e in events if e['strategy'] == k) == \
                sum(1 for x in strat[k] if x < 1)
    print('复现校验通过（纯趋势/买持与 triple 一致）')

    write('monthly_out.csv', mrows, mcols)
    write('summary.csv', srows, scols)
    write('events.csv', events, list(events[0].keys()) if events else ['strategy'])

    for s in srows:
        print('%-9s %-17s CAGR %7.2f%% MDD %7.2f%% 换手/年 %.3f 减仓 %s月/%s段 仓位 %.3f %s' % (
            s['period'], s['strategy'], 100 * s['cagr'], 100 * s['mdd'], s['traded_per_year'],
            s['reduced_months'], s['reduced_runs'], s['avg_spy'],
            ' '.join('%s:%.1f%%' % (y, 100 * s['ret_' + y]) for y in YEARS) if s['period'] == 'all' else ''))
    for e in events:
        print('%-11s 预警%s 确认%s(age%d) 成交%s 恢复%s %d月 SPY%+.2f%% 组合%+.2f%% 净贡献%+.2f%%' % (
            e['strategy'], e['latest_warning_signal'], e['confirm_signal'], e['age'], e['cut_trade_date'],
            e['restore_trade_date'], e['half_months'], 100 * e['spy_ret'], 100 * e['port_ret'],
            100 * e['net_contrib']))


if __name__ == '__main__':
    sys.exit(main())
