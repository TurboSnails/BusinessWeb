#!/usr/bin/env python3
"""红利低波穿透估值：只依据规格第 2–5 节的独立重算（不参考 model.mjs / build.mjs）。

用法：
  python3 scripts/dividend-lowvol/verify.py            # 重算，写 .dev-team/runs/divlv/verify-out.json
  python3 scripts/dividend-lowvol/verify.py --compare  # 重算后与 public/data 的产物对账
  python3 scripts/dividend-lowvol/verify.py --stress   # 重算后做参数敏感性与口径变体
"""
import bisect
import json
import math
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'data-raw/dividend-lowvol'
CLASSES = ROOT / 'scripts/dividend-lowvol/classes.json'
OUT = ROOT / '.dev-team/runs/divlv/verify-out.json'
PRODUCT = ROOT / 'public/data/dividend-lowvol-lookthrough.json'

START = '2018-12-28'
LAMBDAS = (0.0, 0.5, 1.0)

# 冻结参数；--stress 时复制一份再改
PARAMS = dict(
    erp=0.05, npl_mult=1.5, npl_cover=1.5, npl_tax=0.75, roe_years=2, roe_drop_cap=0.01,
    roe_floor=0.5, cyc_years=8, cyc_cap=1.3, cash_floor=0.5, vp_lo=0.2, vp_hi=3.0, rf_days=250,
    snapshot='nearest',   # 区间内最近一期持仓；past=只用不晚于当天的（仅敏感性用）
    roe_base_lag=3,       # 「三年前年报」= 最新报告期年份减 3
    implied_clip=True,    # 隐含 ERP 求解时 V/P 是否仍截断
)
NO_CASH_TEST = ('证券', '保险', '多元金融')


def load(p):
    return json.loads(Path(p).read_text())


def clamp(x, lo, hi):
    return max(lo, min(hi, x))


def day(s):
    return date.fromisoformat(s[:10])


def mean(xs):
    return sum(xs) / len(xs)


def deadline(period):
    y, md = int(period[:4]), period[5:10]
    return {'03-31': f'{y}-04-30', '06-30': f'{y}-08-31',
            '09-30': f'{y}-10-31', '12-31': f'{y + 1}-04-30'}[md]


def avail(row):
    n = (row.get('notice') or '')[:10]
    d = deadline(row['period'])
    return min(n, d) if n else d


def prev_year(period):
    return f'{int(period[:4]) - 1}{period[4:]}'


# ---------- 单只股票 ----------
class Stock:
    def __init__(self, raw, cls):
        self.raw, self.cls = raw, cls
        self.code, self.name, self.board = raw['code'], raw['name'], raw.get('board')
        self.fin = sorted(({**r, 'period': r['period'][:10], 'avail': avail(r)} for r in raw['fin']),
                          key=lambda r: r['period'])
        self.cash = sorted(({**r, 'period': r['period'][:10], 'avail': avail(r)} for r in raw.get('cash') or []),
                           key=lambda r: r['period'])
        self.div = raw.get('div') or []
        self.mv = {r[0]: r[1] for r in raw['mv'] if r[1]}
        self.mv_dates = sorted(self.mv)

    def mv_at(self, d):
        """不晚于 d 的最近一个市值。"""
        i = bisect.bisect_right(self.mv_dates, d)
        return self.mv[self.mv_dates[i - 1]] if i else None

    def base(self, t, P):
        """与 rf、ERP、λ 无关的中间量；数据不足返回 None。"""
        fin = [r for r in self.fin if r['avail'] <= t]
        by = {r['period']: r for r in fin}
        fys = [r for r in fin if r['period'].endswith('12-31') and r['profit'] is not None]
        flows = [r for r in fin if r['profit'] is not None]
        if not fys or not flows:
            return None
        flags = []
        fy, cur = fys[-1], flows[-1]

        if cur['period'].endswith('12-31'):
            ttm = cur['profit']
        else:
            last_fy = by.get(f"{int(cur['period'][:4]) - 1}-12-31")
            same = by.get(prev_year(cur['period']))
            if last_fy and same and last_fy['profit'] is not None and same['profit'] is not None:
                ttm = cur['profit'] + last_fy['profit'] - same['profit']
            else:
                ttm = fy['profit']
                flags.append('ttm-fallback')

        books = [r for r in fin if r['bps'] and r['shares']]
        if not books:
            return None
        bk = books[-1]
        B = bk['bps'] * bk['shares']
        last3 = [r['profit'] for r in fys[-3:]]
        avg3 = mean(last3)
        gap = 0.0
        roe_t = None

        if self.cls == 'bank':
            c = 1.0
            if fy['epsBasic'] is not None and fy['shares'] and fy['profit']:
                c = min(1.0, fy['epsBasic'] * fy['shares'] / fy['profit'])
            else:
                flags.append('no-eps')
            prev = by.get(prev_year(bk['period']))
            b_prev = prev['bps'] * prev['shares'] if prev and prev['bps'] and prev['shares'] else B
            if b_prev is B:
                flags.append('no-prev-book')
            roe_t = ttm * c / mean([B, b_prev])
            old = by.get(f"{int(cur['period'][:4]) - P['roe_base_lag']}-12-31")
            if old and old['roe'] is not None:
                d = clamp((old['roe'] / 100 - roe_t) / 3, 0, P['roe_drop_cap'])
            else:
                d = 0.0
                flags.append('no-old-roe')
            s = max(roe_t - P['roe_years'] * d, P['roe_floor'] * roe_t)
            loans = [r for r in fin if all(r.get(k) is not None for k in ('grossLoans', 'npl', 'coverage'))]
            if loans:
                ln = loans[-1]
                need = P['npl_mult'] * P['npl_cover']
                gap = ln['grossLoans'] * ln['npl'] / 100 * max(0.0, need - ln['coverage'] / 100)
                if ln['period'] != cur['period']:
                    flags.append('loan-old')
            else:
                flags.append('no-loan')
            E = (B - P['npl_tax'] * gap) * s
        elif self.cls == 'cyclical':
            roes = [r['roe'] for r in fys[-P['cyc_years']:] if r['roe'] is not None]
            if len(roes) < 5:
                flags.append('roe-short')
            if not roes:
                return None
            s = mean(roes) / 100
            E = B * s
            cap = P['cyc_cap'] * max(ttm, avg3)
            if E > cap:
                E = cap
                s = E / B
                flags.append('cyc-capped')
        else:
            E = min(ttm, (ttm + avg3) / 2)
            s = E / B

        # 分红率：每个财年各期方案之和 / 该财年利润
        ratios = []
        for r in fys[-3:]:
            y = r['period'][:4]
            paid = sum(x['per10'] / 10 * x['shares'] for x in self.div
                       if x['period'][:4] == y and x['per10'] and x['shares']
                       and x['planNotice'] and x['planNotice'][:10] <= t)
            if r['profit'] <= 0:
                flags.append('loss-year')
                ratios.append(0.0)
            else:
                ratios.append(paid / r['profit'])
        p = clamp(mean(ratios), 0, 1)

        k = 1.0
        if self.cls != 'bank' and not any(w in (self.board or '') for w in NO_CASH_TEST):
            ys = {r['period'] for r in fys[-3:]}
            cs = [r for r in self.cash if r['avail'] <= t and r['period'] in ys
                  and None not in (r['cfo'], r['capex'], r['distPaid'])]
            if len(cs) < 3:
                flags.append('cash-short')
            dist = sum(r['distPaid'] for r in cs)
            if cs and dist > 0:
                fcf = sum(r['cfo'] - r['capex'] for r in cs)
                k = clamp(fcf / dist, P['cash_floor'], 1)
            else:
                flags.append('no-cash')

        return dict(ttm=ttm, B=B, E=E, s=s, p=p, k=k, gap=gap, roeT=roe_t,
                    fy=fy['period'], period=cur['period'], flags=flags)

    def dps12(self, t):
        """近 12 个月除息的分红总额（元）。"""
        d = day(t)
        lo = (d.replace(year=d.year - 1) if (d.month, d.day) != (2, 29)
              else date(d.year - 1, 2, 28)).isoformat()
        return sum(x['per10'] / 10 * x['shares'] for x in self.div
                   if x.get('exDate') and x['per10'] and x['shares'] and lo < x['exDate'][:10] <= t)


def value(b, rf, erp, lam):
    """戈登公式，返回 (V, g)。"""
    E, s, p, k = b['E'], b['s'], b['p'], b['k']
    if E <= 0 or s <= 0:
        return 0.0, 0.0
    pk = p * k
    g = clamp(s * (1 - pk), 0, rf)
    excess = max(0.0, 1 - g / s - pk)
    return E * (pk + lam * k * excess) / (rf + erp - g), g


# ---------- 指数 ----------
def second_friday(y):
    d = date(y, 12, 1)
    d += timedelta((4 - d.weekday()) % 7)
    return d + timedelta(7)


class Index:
    def __init__(self):
        self.classes = load(CLASSES)
        daily = load(RAW / 'index-daily.json')['rows']
        self.days = [r[0] for r in daily]
        self.daily = {r[0]: r for r in daily}
        cg = [r for r in load(RAW / 'cgb10y.json')['rows'] if r[1] is not None]
        self.cg_days, self.cg_y = [r[0][:10] for r in cg], [r[1] for r in cg]
        self.stocks = {}
        for f in sorted((RAW / 'stocks').glob('*.json')):
            raw = load(f)
            st = self.stocks[raw['code']] = Stock(raw, self.class_of(raw))
            if raw.get('em2016') in self.classes['em2016']:
                st.board = raw['em2016'].split('-')[-1]
        # 每周最后一个交易日
        last = {}
        for d in self.days:
            last[day(d).isocalendar()[:2]] = d
        self.weeks = [d for d in sorted(last.values()) if d >= START]
        # 调样日 = 12 月第二个周五之后的下一交易日
        self.rebal = []
        for y in range(2018, day(self.days[-1]).year + 1):
            f = second_friday(y).isoformat()
            nxt = [d for d in self.days if d > f]
            if nxt:
                self.rebal.append(nxt[0])
        self.snaps = [(r['date'][:10], {x['code']: x['weight'] for x in r['rows'] if x['weight'] >= 0.2})
                      for r in load(RAW / 'holdings.json')['reports']]
        self.snaps.sort(key=lambda s: s[0])
        iw = load(RAW / 'index-weights.json')
        self.official = (iw['date'][:10], {x['code']: x['weight'] for x in iw['rows']})
        self.basket = None
        if (RAW / 'basket.json').exists():
            bk = load(RAW / 'basket.json')
            self.basket = (bk['date'][:10], {x['code']: x['weight'] for x in bk['rows']})

    def class_of(self, raw):
        # 按「口径补充」的映射，不看 orgType：江苏金租 orgType 是银行，实为金融租赁
        em, board = raw.get('em2016'), raw.get('board')
        v = self.classes['em2016'].get(em) or self.classes['boards'].get(board)
        if v is None:
            raise SystemExit(f"classes.json 缺映射：{em} / {board}（{raw['code']}）")
        return v

    def rf(self, t, n):
        i = bisect.bisect_right(self.cg_days, t)
        return mean(self.cg_y[max(0, i - n):i]) / 100

    def cgb(self, t):
        return self.cg_y[bisect.bisect_right(self.cg_days, t) - 1] / 100

    def snapshot(self, t, P):
        lo = max((r for r in self.rebal if r <= t), default='0000')
        hi = min((r for r in self.rebal if r > t), default='9999')
        latest = hi == '9999'
        if latest and self.official[0] >= lo:
            return self.official, lo, hi
        cand = [s for s in self.snaps if lo <= s[0] < hi]
        if P['snapshot'] == 'past':
            cand = [s for s in cand if s[0] <= t] or cand
        if cand:   # min 取第一个最小值，持仓已升序，同距离即取较早
            return min(cand, key=lambda s: abs((day(s[0]) - day(t)).days)), lo, hi
        if latest and self.basket and self.basket[0] >= lo:
            return self.basket, lo, hi
        return None, lo, hi

    def weights(self, t, P):
        """漂移后的归一权重，及有市值的权重占比。"""
        snap, lo, hi = self.snapshot(t, P)
        if not snap:
            return None, 0, {}
        sd, ws = snap
        inside = [d for d in self.weeks if lo <= d < hi]
        anchor = max((d for d in inside if d <= sd), default=inside[0])
        total = sum(ws.values())
        out, miss = {}, 0.0
        for c, w in ws.items():
            st = self.stocks.get(c)
            m0 = st and st.mv_at(anchor)
            m1 = st and st.mv_at(t)
            if not m0 or not m1:
                miss += w
                continue
            out[c] = w * m1 / m0
        return sd, 1 - miss / total, out

    def week(self, t, P, detail=False):
        sd, cover, ws = self.weights(t, P)
        if not ws:
            return None
        rf = self.rf(t, P['rf_days'])
        tot = sum(ws.values())
        rows, lost = [], 0.0
        for c, w in ws.items():
            st = self.stocks[c]
            b = st.base(t, P)
            if b is None:
                lost += w
                continue
            rows.append((c, w, st, b, st.mv_at(t)))
        cover *= 1 - lost / tot
        if cover < 0.95:
            return dict(date=t, cover=cover, snapshot=sd, vp=None)
        tot = sum(r[1] for r in rows)

        def agg(erp, lam, clip=True):
            s = 0.0
            for _, w, _, b, mv in rows:
                x = value(b, rf, erp, lam)[0] / mv
                s += w / tot * (clamp(x, P['vp_lo'], P['vp_hi']) if clip else x)
            return s

        vp = [agg(P['erp'], l) for l in LAMBDAS]
        pe = 1 / sum(w / tot * b['ttm'] / mv for _, w, _, b, mv in rows)
        pen = 1 / sum(w / tot * b['E'] / mv for _, w, _, b, mv in rows)
        # 官方 PE 的加总方式：总市值合计 ÷ TTM 利润合计，只用于对账
        pe_sum = sum(r[4] for r in rows) / sum(r[3]['ttm'] for r in rows)
        dy = sum(w / tot * st.dps12(t) / mv for _, w, st, _, mv in rows)
        out = dict(date=t, snapshot=sd, cover=cover, close=self.daily[t][1], peOfficial=self.daily[t][2],
                   rf=rf, vp=vp, score=[clamp(50 + 30 * math.log(v) / math.log(1 / 0.7), 0, 100) for v in vp],
                   pe=pe, peSum=pe_sum, peNorm=pen, dy=dy, spread=dy - self.cgb(t), cgb=self.cgb(t))
        if detail:
            def solve(lam):
                lo, hi = 0.001, 0.30
                f = lambda e: agg(e, lam, P['implied_clip']) - 1
                if f(lo) < 0 or f(hi) > 0:
                    return None
                for _ in range(80):
                    mid = (lo + hi) / 2
                    lo, hi = (mid, hi) if f(mid) > 0 else (lo, mid)
                return (lo + hi) / 2
            out['impliedErp'] = [solve(l) for l in LAMBDAS]
            out['stocks'] = {}
            for c, w, st, b, mv in rows:
                vs = [value(b, rf, P['erp'], l) for l in LAMBDAS]
                out['stocks'][c] = dict(
                    name=st.name, board=st.board, cls=st.cls, weight=w / tot, mv=mv, g=vs[1][1],
                    vpRaw=[v[0] / mv for v in vs],
                    vp=[clamp(v[0] / mv, P['vp_lo'], P['vp_hi']) for v in vs],
                    fairPb=vs[1][0] / b['B'], pb=mv / b['B'], pe=mv / b['ttm'] if b['ttm'] > 0 else None,
                    dy=st.dps12(t) / mv, **b)
        return out

    def run(self, P):
        weekly = [self.week(t, P) for t in self.weeks]
        return [w for w in weekly if w]


def pct_cheaper(vals, now, cheap_low):
    n = sum(1 for v in vals if (v < now if cheap_low else v > now))
    return 100 * n / len(vals)


def build(ix, P):
    weekly = ix.run(P)
    ok = [w for w in weekly if w['vp']]
    cur = ix.week(ok[-1]['date'], P, detail=True)
    cur['pct'] = dict(pe=pct_cheaper([w['pe'] for w in ok], cur['pe'], True),
                      dy=pct_cheaper([w['dy'] for w in ok], cur['dy'], False),
                      spread=pct_cheaper([w['spread'] for w in ok], cur['spread'], False),
                      vp=pct_cheaper([w['vp'][1] for w in ok], cur['vp'][1], False))
    dev = sorted(abs(w['peSum'] / w['peOfficial'] - 1) for w in ok if w['peOfficial'])
    return dict(params=P, rebal=ix.rebal, weekly=weekly, current=cur,
                peVsOfficial=dict(median=dev[len(dev) // 2], max=dev[-1]))


def compare(res):
    prod = load(PRODUCT)
    prod = prod.get('payload', prod)
    mine = {w['date']: w for w in res['weekly'] if w['vp']}
    theirs = {r[0]: r for r in prod['weekly']}
    print('周数 本脚本/产物', len(mine), len(theirs), '只在一边', sorted(set(mine) ^ set(theirs))[:10])
    cols = [('close', lambda w: w['close'], 1), ('score', lambda w: w['score'][1], 2),
            ('vpLow', lambda w: w['vp'][0], 3), ('vpMid', lambda w: w['vp'][1], 4),
            ('vpHigh', lambda w: w['vp'][2], 5), ('pe', lambda w: w['pe'], 6),
            ('dyPct', lambda w: w['dy'] * 100, 7), ('spreadPct', lambda w: w['spread'] * 100, 8),
            ('peNorm', lambda w: w['peNorm'], 9)]
    both = sorted(set(mine) & set(theirs))
    for name, f, i in cols:
        # 评分、股息率、利差比绝对差，其余比相对差
        absd = name in ('score', 'dyPct', 'spreadPct')
        ds = [(abs(f(mine[d]) - theirs[d][i]) if absd else abs(f(mine[d]) / theirs[d][i] - 1), d) for d in both]
        lim = 0.05 if absd else 0.001
        worst = max(ds)
        print(f'{name:10s} 最大差 {worst[0]:.6f} @ {worst[1]}  超限周数 {sum(x[0] > lim for x in ds)}')
    c, m = prod['current'], res['current']
    print('现值 日期', c['date'], m['date'])
    for k_, a, b in [('vp', c['vp'], m['vp']), ('score', c['score'], m['score']),
                     ('impliedErp', c['impliedErp'], m['impliedErp']),
                     ('pct', c['pct'], m['pct'])]:
        print(' ', k_, a, b)
    ps = {x['code']: x for x in prod['constituents']}
    ms = m['stocks']
    print('  PE 对账 中位/最大（产物是 %）', prod['checks']['peVsOfficial'], res['peVsOfficial'])
    print('成分只在一边', sorted(set(ps) ^ set(ms)))
    pairs = [('weight', 'weight'), ('mv', 'mv'), ('ttm', 'ttm'), ('normProfit', 'E'), ('sustainRoe', 's'),
             ('payout', 'p'), ('cashCover', 'k'), ('growth', 'g'), ('fairPb', 'fairPb'), ('pb', 'pb'), ('dy', 'dy')]
    bad = 0
    for code in sorted(set(ps) & set(ms)):
        a, b = ps[code], ms[code]
        diff = [f'vp[{i}] {a["vp"][i]:.5f}/{b["vp"][i]:.5f}' for i in range(3)
                if abs(a['vp'][i] - b['vp'][i]) > 0.001 * b['vp'][i]]
        diff += [f'{x} {a[x]}/{b[y]}' for x, y in pairs
                 if a.get(x) is not None and b[y] is not None and abs(a[x] - b[y]) > 0.001 * max(abs(b[y]), 1e-9)]
        if a['cls'] != b['cls']:
            diff.append(f'cls {a["cls"]}/{b["cls"]}')
        if diff:
            bad += 1
            print(' ', code, b['name'], b['cls'], '; '.join(diff))
    print('逐股有差异', bad, '/', len(ps))


def stress(ix, res):
    base = {w['date']: w['vp'][1] for w in res['weekly'] if w['vp']}
    last = max(base)
    tests = [('ERP 4%', dict(erp=0.04)), ('ERP 6%', dict(erp=0.06)), ('ERP 7%', dict(erp=0.07)),
             ('rf 用单日', dict(rf_days=1)), ('银行 ROE 不顺延', dict(roe_years=0)),
             ('银行 ROE 顺延 4 年', dict(roe_years=4)), ('坏账 1.0 倍', dict(npl_mult=1.0)),
             ('坏账 2.0 倍', dict(npl_mult=2.0)), ('周期 ROE 5 年', dict(cyc_years=5)),
             ('周期 ROE 10 年', dict(cyc_years=10)), ('周期不设 1.3 倍上限', dict(cyc_cap=99)),
             ('现金检验不设下限', dict(cash_floor=0.0)), ('现金检验关闭', dict(cash_floor=1.0)),
             ('不截 V/P', dict(vp_lo=0.0, vp_hi=99)), ('只用当时已披露的持仓期', dict(snapshot='past')),
             ('ROE 基期取前两年年报', dict(roe_base_lag=2))]
    print(f'基准 {last} vp={base[last]:.4f}')
    for name, ch in tests:
        w = {x['date']: x['vp'][1] for x in ix.run({**PARAMS, **ch}) if x['vp']}
        rel = [w[d] / base[d] - 1 for d in base]
        print(f'{name:14s} 最新 {w[last]:.4f} ({w[last] / base[last] - 1:+.1%})  全程均值 {mean(rel):+.1%}'
              f'  最大 {max(rel, key=abs):+.1%}')


def main():
    ix = Index()
    res = build(ix, PARAMS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=1))
    c = res['current']
    print(c['date'], 'vp', [round(x, 4) for x in c['vp']], '评分', [round(x, 1) for x in c['score']],
          'PE', round(c['pe'], 3), '官方', c['peOfficial'], 'PE 偏差中位/最大',
          round(res['peVsOfficial']['median'], 4), round(res['peVsOfficial']['max'], 4))
    if '--compare' in sys.argv:
        compare(res)
    if '--stress' in sys.argv:
        stress(ix, res)


if __name__ == '__main__':
    main()
