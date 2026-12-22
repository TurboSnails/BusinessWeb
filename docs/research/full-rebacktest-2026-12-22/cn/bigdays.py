"""单日与基准差 > 8 个百分点的日期：列出当日持仓、标的自己的原始开收盘、当日有无分红拆分、对应指数涨跌、是否当日换仓，判断是真实行情还是复权错误。输出 bigdays.json。"""
import sys, os, glob, csv, json, warnings; warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B, daily as D
from lib import *
ALT = {'510300': 'H00300', '159915': '399606', '510500': 'H00905', '512100': 'H00852'}; NAME = {'510300': '沪深300ETF', '159915': '创业板ETF', '513100': '纳指ETF', '518880': '黄金ETF', '511010': '国债ETF'}
P = D.l092_prices(); PZ = D.l092_prices(True); Q = pd.DataFrame({c: B.E(c).P.reindex(B.E(c).P.index.union(B.CAL)).ffill().reindex(B.CAL) for c in D.ETF5}); PX = list(P.columns)
def sel(f, X): s = f(X); return s[0] if isinstance(s, tuple) else s
SEL = {'L-092_C1': (sel(D.sig_C1, P), P), 'L-092_C2': (sel(D.sig_C2, P), P), 'L-092_C1-zz500': (sel(D.sig_C1, PZ), PZ), 'L-092_C2-zz500': (sel(D.sig_C2, PZ), PZ), 'L-092_C1-etf': (sel(D.sig_C1, P), None), 'L-092_C2-etf': (sel(D.sig_C2, P), None), 'L-092_C1-etf-ownsig': (sel(D.sig_C1, Q), None), 'L-092_C2-etf-ownsig': (sel(D.sig_C2, Q), None)}
out = []
for f in sorted(glob.glob(f'{HERE}/series/*.csv')):
    k = os.path.basename(f)[:-4]; r = list(csv.DictReader(open(f)))
    for a, b in zip(r, r[1:]):
        s, m = float(b['strategy']) / float(a['strategy']) - 1, float(b['benchmark']) / float(a['benchmark']) - 1
        if abs(s - m) <= .08: continue
        t = pd.Timestamp(b['date']); e = dict(series=k, date=b['date'], s=round(100 * s, 2), bench=round(100 * m, 2), w_prev=a['weight'], w=b['weight'])
        if k in SEL:
            S, X = SEL[k]; i = B.CAL.get_loc(t); h = [int(S.iloc[j]) for j in (i - 2, i - 1)]      # 指数版：t 日收益属于 t−2 日信号（t−1 收盘成交）；ETF 版：t 日开盘按 t−1 日信号换
            e['prev'], e['now'] = PX[h[0]], PX[h[1]]
            if X is not None: e['asset_ret'] = round(100 * float(X.iloc[i, h[0]] / X.iloc[i - 1, h[0]] - 1), 2); e['traded'] = h[0] != h[1]
            else: codes = [D.ETF5[j] for j in dict.fromkeys(h)]
        else: codes = [k.split('_')[1]] if k.split('_')[1] in ALT else []
        if not (k in SEL and SEL[k][1] is not None):
            q = []
            for c in codes:
                x = B.E(c); j = x.index.get_loc(t); ev = [v for v in etf_events(c)[0] + etf_events(c)[1] if str(v[0])[:10] == b['date']]
                q.append(dict(code=c, prev_close=float(x.C.iloc[j - 1]), open=float(x.O.iloc[j]), close=float(x.C.iloc[j]), raw_cc=round(100 * float(x.C.iloc[j] / x.C.iloc[j - 1] - 1), 2), adj_cc=round(100 * float(x.on.iloc[j] * x.id.iloc[j] - 1), 2), oc=round(100 * float(x.id.iloc[j] - 1), 2), on=round(100 * float(x.on.iloc[j] - 1), 2), event=ev, index=round(100 * float(idx(ALT[c]).pct_change()[t]), 2) if c in ALT else None))
            e['etf'] = q; e['traded'] = len(codes) > 1
        out.append(e)
json.dump(out, open(f'{HERE}/bigdays.json', 'w'), ensure_ascii=False, indent=1, default=str)
for e in out: print(e['series'], e['date'], e['s'], e['bench'], e.get('prev'), '→', e.get('now'), 'asset', e.get('asset_ret'), 'w', e['w_prev'], e['w'], '换仓' if e.get('traded') else '', [(q['code'], q['prev_close'], q['open'], q['close'], 'raw', q['raw_cc'], 'adj', q['adj_cc'], 'on/oc', q['on'], q['oc'], 'idx', q['index'], q['event']) for q in e.get('etf', [])])
print(len(out), '有分红拆分的', sum(bool(q['event']) for e in out for q in e.get('etf', [])), '原始与复权不同的', sum(q['raw_cc'] != q['adj_cc'] for e in out for q in e.get('etf', [])))
