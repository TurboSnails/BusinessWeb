"""冻结后追加：网站上 15 指数 2015 年起中位数（4.71% / −30.85%，持有 3.49% / −59.98%）是哪种卖出口径。"""
import sys, os, warnings; warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
d, p = window(B.CAL, '2015-01-05', '2026-11-27')
for tag, mode, rate in (('死叉当日收盘卖，空仓 0%', 'old', 0.0), ('次日收盘卖，空仓 0%', 'next', 0.0), ('当日卖，1.5%', 'old', CASH), ('次日卖，1.5%', 'next', CASH)):
    A = []; H = []
    for c in IDX15:
        s = idx(c); q = hold_state(s, B.BULL, mode=mode); q = q.pos if mode == 'old' else q; r = (s / s.shift(1)).reindex(d).fillna(1).values
        f = sub_close(q.reindex(d).ffill().values.astype(float), r - 1, cash_leg(d, p, rate), .001, float(q[p])); a, h = stats(f, d, p), stats(r, d, p); A.append((a['cagr'], a['mdd'])); H.append((h['cagr'], h['mdd']))
    m = 100 * np.median(np.array(A), 0); n = 100 * np.median(np.array(H), 0); print(tag, '规则中位 %.2f%% / %.2f%%，持有中位 %.2f%% / %.2f%%' % (*m, *n))
