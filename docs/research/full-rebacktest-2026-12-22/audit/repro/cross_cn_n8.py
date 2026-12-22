"""N8 二次核对：把「事后最后交易日 ≥ 10 天」换成「当时已公告的赎回登记日 / 发行时已知的到期日」。用 L-093 原引擎（与 cn 的引擎不同）。只读。"""
import importlib.util, sys, json
from pathlib import Path
import numpy as np
sys.dont_write_bytecode = True; B = Path(__file__).resolve().parents[3]; H = B / 'cbond-double-low-2026-11-30'; sys.path.insert(0, str(H))
import common_data as cd
sp = importlib.util.spec_from_file_location('l093', H / 'run.py'); m = importlib.util.module_from_spec(sp); sp.loader.exec_module(m); D = m.D
N = json.load(open(B / 'full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json'))['data']; cal = [str(x)[:10] for x in D.cal]
print('指数', {k: m.stats(m.H_NAV)[k] for k in ('cagr', 'mdd')}); first = [m.rule_c1(t) for t, _ in m.PTS_M]; print('旧规则', m.stats(m.backtest(first)[0])['cagr'])
def left(b, t, lead):
    c = D.codes[b]; x = N.get(c) or [None] * 3; o = 10 ** 9
    if x[0] and x[1] and x[0] <= cal[t]: o = min(o, np.searchsorted(cal, x[1], side='right') - 1 - t - (3 if x[1] >= '2022-08-01' else 0)) if x[1] <= cal[-1] else o
    e = (D.lst[c].get('EXPIRE_DATE') or '')[:10]
    if e and e <= cal[-1]: o = min(o, np.searchsorted(cal, e, side='right') - 1 - t - 3)
    return o >= lead
el = cd.__dict__; Data = type(D); orig = Data.eligible
for name, lead in (('只用当时已公告信息，≥ 10 天', 10), ('≥ 20 天', 20), ('不设限', None)):
    def f(self, i, lead=lead):
        el['FINAL_DAYS'] = 1; x = orig(self, i); el['FINAL_DAYS'] = 10
        return x if lead is None else np.array([b for b in x if left(b, i, lead)], int)
    Data.eligible = f; s = [m.rule_c1(t) for t, _ in m.PTS_M]; s = [x[(D.last[x] >= e) | D.alive_end[x]] for x, (_, e) in zip(s, m.PTS_M)]; r = m.stats(m.backtest(s)[0]); nw = sum(len(set(x) - set(o)) for x, o in zip(s, first)); print(name, r['cagr'], r['mdd'], '新入选', nw)
Data.eligible = orig
