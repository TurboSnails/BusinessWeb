"""L-093：资格里「不在最后 10 个交易日」用的是事后才知道的最后交易日 L_b。去掉这条、或只留 0/5 日，重算 C1。只读。"""
import importlib.util, sys
from pathlib import Path
import numpy as np
sys.dont_write_bytecode = True
H = Path(__file__).resolve().parents[3] / 'cbond-double-low-2026-11-30'
sys.path.insert(0, str(H))
import common_data as cd
sp = importlib.util.spec_from_file_location('l093', H / 'run.py'); m = importlib.util.module_from_spec(sp); sp.loader.exec_module(m)
D = m.D; base = m.stats(m.H_NAV); print('指数', base)
orig = [m.rule_c1(t) for t, _ in m.PTS_M]
for fd in (10, 5, 1):
    cd.FINAL_DAYS = fd
    s = [m.rule_c1(t) for t, _ in m.PTS_M]
    # 已在成交日前停止交易的不能买
    s = [x[(D.last[x] >= e) | D.alive_end[x]] for x, (_, e) in zip(s, m.PTS_M)]
    nav, to = m.backtest(s); r = m.stats(nav)
    new = [(str(D.cal[t].date()), D.lst[D.codes[b]]['SECURITY_NAME_ABBR'], round(float(D.close[t, b]), 1), int(D.last[b] - t)) for (t, _), x, o in zip(m.PTS_M, s, orig) for b in x if b not in set(o)]
    print('FINAL_DAYS', fd, {k: r[k] for k in ('cagr', 'mdd', 'sharpe')}, 'Δ年化', round(r['cagr'] - base['cagr'], 2), '新入选', len(new), new[:14])
cd.FINAL_DAYS = 10
for q in (0.003, 0.005):
    r = m.stats(m.backtest(orig, kappa=q)[0]); print('单边成本', q, r['cagr'], r['mdd'])
