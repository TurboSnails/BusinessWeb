#!/usr/bin/env python3
"""QQQ 200 日均线风险管理回测（标准库 + numpy）。
用法（在数据目录下）: python3 -I defense/qqq_defense.py [数据目录，默认=本脚本上一级]
只读 QQQ.json SPY.json GLD.json ff.zip prices.csv；只写本脚本所在目录。"""
import sys, os, json, csv, math, zipfile, datetime as dt
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
COST = 0.001
AS = ['QQQ', 'SPY', 'GLD', 'RF']
ON = np.array([1.0, 0, 0, 0])
OFF = {'QQQ': ON, 'A': np.array([.5, 0, 0, .5]), 'B': np.array([.25, 0, 0, .75]),
       'C': np.array([0, 0, 0, 1.0]), 'D': np.array([0, .5, 0, .5]), 'E': np.array([0, 0, .5, .5])}
SCH = list(OFF)
GLD_FIRST = '2004-12'
INTERVALS = [('full', '2000-04', '2026-11'), ('early_start', '2000-01', '2026-11'),
             ('seg_2000_2009', '2000-04', '2009-12'), ('seg_2010_2019', '2010-01', '2019-12'),
             ('seg_2020_2026', '2020-01', '2026-11'), ('since_2013_07', '2013-07', '2026-11'),
             ('common', '2004-12', '2026-11')]
SENS = [('cost_0.3%', dict(cost=0.003)), ('adjclose_signal', dict(kind='adj')), ('sma250', dict(L=250))]
CRISES = [('2000-04~2002-12', '2000-04', '2002-12'), ('2007-01~2009-12', '2007-01', '2009-12'),
          ('2020', '2020-01', '2020-12'), ('2022', '2022-01', '2022-12')]


def ym(d): return '%04d-%02d' % (d.year, d.month)


def prev_ym(s):
    y, m = int(s[:4]), int(s[5:])
    return '%04d-%02d' % ((y, m - 1) if m > 1 else (y - 1, 12))


class Data:
    def __init__(self, ddir):
        raw = {}
        for s in AS[:3]:
            with open(os.path.join(ddir, s + '.json')) as f:
                r = json.load(f)['chart']['result'][0]
            off = r['meta']['gmtoffset']
            dates = [dt.datetime.fromtimestamp(t + off, dt.timezone.utc).date() for t in r['timestamp']]
            c = np.array(r['indicators']['quote'][0]['close'], float)
            a = np.array(r['indicators']['adjclose'][0]['adjclose'], float)
            assert all(x < y for x, y in zip(dates, dates[1:])), s + ' 日期未严格递增'
            assert np.isfinite(c).all() and np.isfinite(a).all() and (a > 0).all(), s + ' 有缺失价格'
            raw[s] = (dates, c, a)
        self.cal = raw['QQQ'][0]
        ix = {d: i for i, d in enumerate(self.cal)}
        n = len(self.cal)
        self.P = np.full((3, n), np.nan)        # adjclose 对齐 QQQ 交易日，上市前为 nan（不拼接）
        for k, s in enumerate(AS[:3]):
            dates, _, a = raw[s]
            inr = [d for d in dates if d >= self.cal[0]]
            assert set(inr) == {d for d in self.cal if d >= dates[0]}, s + ' 交易日与 QQQ 不一致'
            for d, v in zip(dates, a):
                if d in ix: self.P[k, ix[d]] = v
        self.qclose, self.qadj = raw['QQQ'][1], raw['QQQ'][2]
        self.first = {s: raw[s][0][0] for s in AS[:3]}
        self.me = {}
        for i, d in enumerate(self.cal): self.me[ym(d)] = i          # 每月最后交易日
        assert self.cal[-1] == dt.date(2026, 11, 30)
        # RF: French 月表 /100 至 202610；202611 = BIL adj 末两行比值-1
        with zipfile.ZipFile(os.path.join(ddir, 'ff.zip')) as z:
            txt = z.read(z.namelist()[0]).decode('latin-1').splitlines()
        h = next(i for i, l in enumerate(txt) if l.replace(' ', '').startswith(',Mkt-RF'))
        self.rf = {}
        for l in txt[h + 1:]:
            p = [x.strip() for x in l.split(',')]
            if len(p) < 5 or len(p[0]) != 6 or not p[0].isdigit(): break
            self.rf[p[0][:4] + '-' + p[0][4:]] = float(p[4]) / 100
        assert max(self.rf) == '2026-10', max(self.rf)
        with open(os.path.join(ddir, 'prices.csv')) as f:
            self.prices = list(csv.DictReader(f))
        b0, b1 = self.prices[-2], self.prices[-1]
        assert b0['date'] == str(self.cal[self.me['2026-10']]) and b1['date'] == str(self.cal[self.me['2026-11']])
        self.rf['2026-11'] = float(b1['bil_adj']) / float(b0['bil_adj']) - 1

    def months(self, a, b):
        return [m for m in sorted(self.me) if a <= m <= b]

    def signal(self, m, kind='close', L=200):
        """收益月 m 的信号：在 m 前一月最后交易日 T 收盘成交，用 T-1 日 close 与含 T-1 的 L 日 SMA。"""
        T = self.me[prev_ym(m)]
        s = T - 1
        if s - L + 1 < 0: return None
        x = self.qclose if kind == 'close' else self.qadj
        sma = math.fsum(x[s - L + 1:s + 1]) / L
        return bool(x[s] < sma), self.cal[s], float(x[s]), sma


def solve(V, h, w, c):
    """精确求解交易后净值 x：x = V - c*sum|w*x - h|（分段线性、严格递增）。返回 (x, 交易额)。"""
    if np.abs(w * V - h).sum() == 0: return V, 0.0       # 已在目标仓位，无交易
    f = lambda x: x + c * np.abs(w * x - h).sum() - V
    pts = sorted({0.0, V} | {h[i] / w[i] for i in range(4) if w[i] > 0 and 0 < h[i] / w[i] < V})
    a = pts[0]
    for b in pts[1:]:
        if f(b) >= 0: break
        a = b
    s = np.sign(w * (a + b) / 2 - h)
    x = (V + c * (s * h).sum()) / (1 + c * (s * w).sum())
    assert abs(f(x)) <= 1e-13 * V, ('solver', f(x))
    return x, float(np.abs(w * x - h).sum())


def run(D, sch, a, b, cost=COST, kind='close', L=200, fixed=None, daily=True):
    """各区间独立建仓：期初现金 1，于 a 前一月末收盘按目标买入。返回月度记录与日线净值。"""
    assert can(sch, a) and (fixed is None or fixed[2] == 0 or a >= GLD_FIRST), 'GLD 上市前不适用'
    ms = D.months(a, b)
    T0 = D.me[prev_ym(a)]
    h = np.zeros(4); V = 1.0
    recs = []; dd = [D.cal[T0]]; dv = [1.0]
    for m in ms:
        T1 = D.me[m]
        if fixed is None:
            sg = D.signal(m, kind, L)
            if sg is None: return None
            off, sd, sx, sma = sg
            w = OFF[sch] if off else ON
        else:
            off, sd, sx, sma = None, None, None, None
            w = fixed
        need = [i for i in range(3) if w[i] > 0]
        assert all(np.isfinite(D.P[i, T0]) for i in need), (sch, m, '资产未上市')
        Vpost, traded = solve(V, h, w, cost)
        hp = w * Vpost
        rf = D.rf[m]; n = T1 - T0

        def val(d, j):
            v = sum(hp[i] * (D.P[i, d] / D.P[i, T0]) for i in need)
            return v + hp[3] * (1 + rf) ** (j / n)      # RF 按交易日等比摊分，月内份额不变
        if daily:
            for j, d in enumerate(range(T0 + 1, T1 + 1), 1):
                dd.append(D.cal[d]); dv.append(val(d, j))
        g = np.array([D.P[i, T1] / D.P[i, T0] if i in need else 1.0 for i in range(3)] + [(1 + rf) ** (n / n)])
        h = hp * g
        Vn = val(T1, n)
        assert abs(Vn - h.sum()) <= 1e-14 * Vn
        recs.append(dict(month=m, trade_date=D.cal[T0], end_date=D.cal[T1], off=off, sig_date=sd, sig_x=sx,
                         sma=sma, w=w, Vpre=V, Vpost=Vpost, traded=traded, cost=V - Vpost, Vend=Vn,
                         ret=Vn / V - 1))
        V = Vn; T0 = T1
    return dict(sch=sch, a=a, b=b, recs=recs, dd=dd, dv=np.array(dv), cost=cost)


def mdd(vals, dates):
    pk = vals[0]; pi = 0; best = (0.0, 0, 0)
    for i, v in enumerate(vals):
        if v > pk: pk, pi = v, i
        dd_ = v / pk - 1
        if dd_ < best[0]: best = (dd_, pi, i)
    d, p, t = best
    if d == 0: return 0.0, '', '', ''
    rec = next((dates[k] for k in range(t + 1, len(vals)) if vals[k] >= vals[p]), '未恢复')
    return d, dates[p], dates[t], rec


def metrics(R):
    r = R['recs']
    nav = np.array([1.0] + [x['Vend'] for x in r])
    dts = [r[0]['trade_date']] + [x['end_date'] for x in r]
    n = len(r); yrs = n / 12
    rets = np.array([x['ret'] for x in r])
    md = mdd(nav, dts); dm = mdd(R['dv'], R['dd']) if len(R['dv']) > 1 else (None,) * 4
    offs = [x['off'] for x in r]
    eps = sum(1 for i, o in enumerate(offs) if o and (i == 0 or not offs[i - 1])) if offs[0] is not None else ''
    return dict(months=n, CAGR=nav[-1] ** (1 / yrs) - 1, final_nav=nav[-1], ann_vol=rets.std(ddof=1) * math.sqrt(12),
                mdd_month=md[0], mdd_m_peak=md[1], mdd_m_trough=md[2], mdd_m_recovery=md[3],
                mdd_daily=dm[0], mdd_d_peak=dm[1], mdd_d_trough=dm[2], mdd_d_recovery=dm[3],
                turnover_ann=sum(x['traded'] / x['Vpre'] for x in r[1:]) / yrs,
                total_cost=sum(x['cost'] for x in r),
                off_months=sum(1 for o in offs if o) if offs[0] is not None else '', off_episodes=eps)


def avg_w(R): return np.mean([x['w'] for x in R['recs']], axis=0)


def fmt(v):
    if isinstance(v, float): return '%.6f' % v
    return '' if v is None else str(v)


def wcsv(name, rows):
    keys = list(rows[0])
    with open(os.path.join(HERE, name), 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(keys)
        for r in rows: w.writerow([fmt(r.get(k)) for k in keys])


def can(sch, a): return sch != 'E' or a >= GLD_FIRST


def main(ddir):
    D = Data(ddir)
    runs = {}; summ = []
    wstr = lambda w: ' '.join('%s=%.4f' % (AS[i], w[i]) for i in range(4) if w[i] > 1e-12)

    def add(iv, var, sch, a, b, R, note=''):
        row = dict(interval=iv, variant=var, scheme=sch, start=a, end=b)
        if R is None:
            row['note'] = note or '历史不足/不适用'; summ.append(row); return
        row.update(metrics(R)); row['avg_target_w'] = wstr(avg_w(R)); row['note'] = note
        summ.append(row)
    for iv, a, b in INTERVALS:
        for s in SCH:
            if not can(s, a):
                add(iv, 'base', s, a, b, None, 'GLD 上市前不适用（E 见 common）'); continue
            R = run(D, s, a, b); runs[(iv, s)] = R
            add(iv, 'base', s, a, b, R, '' if R else '200日历史不足')
            if R and s != 'QQQ':
                add(iv, 'fixed_avg_w', s, a, b, run(D, s, a, b, fixed=avg_w(R)), '区间平均目标仓位固定组合（事后对照）')
    for iv, a, b in [x for x in INTERVALS if x[0] in ('full', 'common')]:
        for var, kw in SENS:
            for s in SCH:
                if not can(s, a): add(iv, var, s, a, b, None, 'GLD 上市前不适用'); continue
                add(iv, var, s, a, b, run(D, s, a, b, **kw))
    # 补全列
    keys = []
    for r in summ:
        for k in r:
            if k not in keys: keys.append(k)
    summ = [{k: r.get(k) for k in keys} for r in summ]
    wcsv('summary.csv', summ)

    # 逐月（全期 run；E 取 common run）
    full = {s: runs[('full', s)] for s in SCH if ('full', s) in runs}; full['E'] = runs[('common', 'E')]
    emap = {x['month']: x for x in full['E']['recs']}
    rows = []
    for k, x in enumerate(full['QQQ']['recs']):
        m = x['month']; T0, T1 = D.me[prev_ym(m)], D.me[m]
        row = dict(month=m, trade_date=x['trade_date'], end_date=x['end_date'], signal_date=x['sig_date'],
                   qqq_close_signal=x['sig_x'], sma200=x['sma'], risk_off=int(x['off']),
                   r_QQQ=D.P[0, T1] / D.P[0, T0] - 1, r_SPY=D.P[1, T1] / D.P[1, T0] - 1,
                   r_GLD=(D.P[2, T1] / D.P[2, T0] - 1) if np.isfinite(D.P[2, T0]) else None, RF=D.rf[m])
        for s in SCH:
            y = emap.get(m) if s == 'E' else full[s]['recs'][k]
            row['ret_' + s] = y['ret'] if y else None
            row['nav_' + s] = y['Vend'] if y else None
            row['cost_' + s] = y['cost'] if y else None
        rows.append(row)
    wcsv('monthly.csv', rows)

    # 逐段减仓事件：扣进出费相对 QQQ 贡献
    q = {x['month']: x for x in full['QQQ']['recs']}
    offs = [(x['month'], x['off']) for x in full['QQQ']['recs']]
    eps = []; cur = None
    for m, o in offs:
        if o and cur is None: cur = [m, m]
        elif o: cur[1] = m
        elif cur: eps.append(cur); cur = None
    if cur: eps.append(cur)
    erows = []; tot = {s: 1.0 for s in SCH if s != 'QQQ'}
    for i, (m0, m1) in enumerate(eps, 1):
        for s in SCH[1:]:
            R = full[s]; mm = {x['month']: (j, x) for j, x in enumerate(R['recs'])}
            if m0 not in mm:
                erows.append(dict(episode=i, first_off=m0, last_off=m1, scheme=s, note='GLD 未上市/不在区间')); continue
            j0, x0 = mm[m0]; j1, x1 = mm[m1]
            nxt = R['recs'][j1 + 1] if j1 + 1 < len(R['recs']) else None
            Vend = nxt['Vpost'] if nxt else x1['Vend']
            exit_c = nxt['cost'] / nxt['Vpre'] if nxt else 0.0
            entry_c = x0['cost'] / x0['Vpre']
            Gs = Vend / x0['Vpre']
            Gq = q[m1]['Vend'] / q[m0]['Vpre']             # QQQ 持有期内无交易
            if j0 == 0 and R['a'] != full['QQQ']['a']: Gq /= 1 + R['cost']  # E 若始于建仓月，QQQ 对照同计建仓费
            rel = Gs / Gq - 1
            gross = Gs / ((1 - entry_c) * (1 - exit_c)) / Gq - 1
            erows.append(dict(episode=i, first_off=m0, last_off=m1, months=j1 - j0 + 1, exited=int(nxt is not None),
                              scheme=s, qqq_cum=Gq - 1, strat_cum_net=Gs - 1, entry_cost=entry_c, exit_cost=exit_c,
                              rel_contrib_net=rel, rel_contrib_ex_entry_exit=gross, note=''))
            tot[s] *= 1 + rel
    for s in tot:
        erows.append(dict(episode='ALL', scheme=s, rel_contrib_net=tot[s] - 1,
                          note='各事件净相对贡献连乘' + ('（E 自 2004-12）' if s == 'E' else '')))
    keys = []
    for r in erows:
        for k in r:
            if k not in keys: keys.append(k)
    wcsv('segments.csv', [{k: r.get(k) for k in keys} for r in erows])

    # 危机窗口：取连续全期净收益（E 取 2004-12 起），含期初
    crows = []
    for name, a, b in CRISES:
        for s in SCH:
            R = full[s]; mm = {x['month']: x for x in R['recs']}
            if a not in mm:
                crows.append(dict(window=name, start=a, end=b, scheme=s, note='GLD 未上市')); continue
            ws = [mm[m] for m in D.months(a, b)]
            nav = [ws[0]['Vpre']] + [x['Vend'] for x in ws]
            dts = [ws[0]['trade_date']] + [x['end_date'] for x in ws]
            d = mdd(np.array(nav), dts)
            crows.append(dict(window=name, start=a, end=b, scheme=s, cum_return=nav[-1] / nav[0] - 1,
                              mdd_month=d[0], mdd_peak=d[1], mdd_trough=d[2], off_months=sum(1 for x in ws if x['off']),
                              note=''))
    wcsv('crisis.csv', crows)
    return D, runs, summ, erows, crows


if __name__ == '__main__':
    ddir = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(HERE)
    D, runs, summ, erows, crows = main(ddir)
    for r in summ:
        if r['variant'] in ('base', 'fixed_avg_w') and r.get('CAGR') is not None:
            print('%-15s %-11s %-3s CAGR=%7.2f%% MDDm=%7.2f%% MDDd=%7.2f%% vol=%6.2f%% NAV=%8.3f off=%s/%s' % (
                r['interval'], r['variant'], r['scheme'], r['CAGR'] * 100, r['mdd_month'] * 100,
                r['mdd_daily'] * 100, r['ann_vol'] * 100, r['final_nav'], r['off_months'], r['off_episodes']))
