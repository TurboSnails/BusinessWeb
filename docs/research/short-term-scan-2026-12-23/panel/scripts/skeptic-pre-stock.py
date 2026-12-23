"""冻结前核对：只看信号、成交判断、价格口径；不输出任何信号之后的收益。"""
import sys
from pathlib import Path
import numpy as np, pandas as pd
sys.argv = ["x", "--blind"]
S = Path("../docs/research/short-term-scan-2026-12-23").resolve(); sys.path[:0] = [str(S), str(S.parent / "short-term-theme-2026-12-23"), "."]
import run_stock as R
from factorlab import store
C = R.Ctx(); E, P = C.E, C.E.P; T, N = C.T, C.N
print("last_exit", P.last_exit, "E.last", E.days[E.last].date(), "seg", E.days[C.seg[:, 0]][[0, -1]], "S.days", C.S.days[0], C.S.days[-1], "对齐", (C.S.days == E.days[E.pos([C.S.days[0]])[0]:][:len(C.S.days)]).all(), "open dtype", P.open.dtype)
x = store.load_panel("cn", ["ref_close", "close", "high", "limit_up", "limit_down", "limit_up_oneword"])
g = lambda k: x[k].reindex(index=P.days, columns=P.codes)
ref, cl, hi = (g(k).to_numpy(float) for k in ("ref_close", "close", "high"))
print("ref dtype", x["ref_close"].dtypes.iloc[0], x["high"].dtypes.iloc[0], x["close"].dtypes.iloc[0])
lim = lambda q: np.floor(np.round(ref * 100) * round((1 - q) * 100) / 100 + 1e-9) / 100     # 整数分
for q in (.02, .03):
    a = np.round(P.open * 100) <= np.round(lim(q) * 100)
    b = np.vstack([a[1:], np.zeros((1, N), bool)]) & np.isfinite(np.vstack([E.o[1:], np.full((1, N), np.nan)]))
    s = P.elig & C.seg
    print("限价口径不同的", q, int((b != C.low[q])[s].sum()), "首板里", int((b != C.low[q])[s & C.fb].sum()))
s = P.elig & C.seg
at_up = cl >= E.up - .0049
print("封涨停标记 vs 收盘≥涨停价：只标记", int((C.lu & ~at_up)[s].sum()), "只价格", int((at_up & ~C.lu)[s].sum()), "一致", int((at_up & C.lu)[s].sum()))
ldv = g("limit_down").fillna(False).astype(bool).to_numpy()
print("跌停标记 vs ld：只标记", int((ldv & ~C.ld)[s].sum()), "只 ld", int((C.ld & ~ldv)[s].sum()), "一致", int((C.ld & ldv)[s].sum()))
one = g("limit_up_oneword").fillna(False).astype(bool).to_numpy(); prev = np.vstack([np.zeros((1, N), bool), C.lu[:-1]])
f2 = C.lu & ~prev & ~one
print("首板 vs 自算：", int((C.fb & s).sum()), int((f2 & s).sum()), "差", int(((C.fb != f2) & s).sum()), "首板里开盘即涨停", int((C.fb & s & (P.open >= E.up - .0049)).sum()))
t2 = (hi >= E.up - .0049) & ~C.lu
print("炸板", int((C.touch & s).sum()), "自算", int((t2 & s).sum()), "次日高开≥2%", int((C.touch & C.high & s).sum()))
# 复权口径与参考价口径的隔夜差（不是收益，只是两种算法之差）
nx = lambda a: np.vstack([a[1:], np.full((1, N), np.nan)])
with np.errstate(all="ignore"):
    d = (nx(E.o) / P.close_adj) / (nx(P.open) / nx(ref)) - 1
m = s & (P.adv >= 2e8) & np.isfinite(d)
v = d[m]
print("复权 / 参考价 隔夜口径差（基点）：均值 %.3f，|差|>1bp 占 %.3f%%，>10bp 占 %.3f%%，最大 %.1f" % (v.mean() * 1e4, (abs(v) > 1e-4).mean() * 100, (abs(v) > 1e-3).mean() * 100, abs(v).max() * 1e4))
mm = s & np.isfinite(d); w = d[mm]
print("  全部合格：均值 %.3f，>10bp 占 %.3f%%" % (w.mean() * 1e4, (abs(w) > 1e-3).mean() * 100), "；首板低开里 >10bp", int((abs(d) > 1e-3)[C.fb & C.low[.02] & s].sum()))
# hold 对比逐笔走
t, j = np.where(C.fb & ~C.low[.02] & s)
h = C.hold(t, j)
def walk(a, b):
    for k in range(5):
        if not C.lu[a + 1 + k, b]: return k + 1
    return 5
print("hold 不符", int((h != np.array([walk(a, b) for a, b in zip(t, j)])).sum()), "/", len(t))
t, j = np.where(C.fb & C.low[.02] & s); h = C.hold(t, j)
susp = np.array([not np.isfinite(P.close_adj[a + h_, b]) for a, b, h_ in zip(t, j, h)])
print("T1 笔", len(t), "退出判断日停牌", int(susp.sum()), "买入判断能买", float(E.buy[t + 1, j].mean()))
print("T1 当天全部首板里 t+1 停牌的占比", float((~np.isfinite(nx(E.o)))[C.fb & s].mean()))
# B 的个数：各切面满足 ≥20 只的天数
codes = np.asarray(E.codes, str); sh = np.char.startswith(codes, "6"); szz = np.char.startswith(codes, "0") | np.char.startswith(codes, "3")
auc = szz[None] | (sh[None] & np.asarray(E.days >= "2018-08-20")[:, None])
big = s & (P.adv >= 2e8) & np.isfinite(C.r1) & auc
dn, up = big & (C.r1 <= -.01) & ~C.ld, big & (C.r1 >= .01) & ~C.lu
y = np.asarray(E.days < "2017-01-01")
for nm, k in (("全部", np.ones(N, bool)), ("探索", C.half), ("验证", ~C.half)):
    a, b = (dn & k).sum(1) >= 20, (up & k).sum(1) >= 20
    print("B", nm, "天数 2017 前/后", a[y].sum(), a[~y].sum(), "；两组都够", (a & b)[y].sum(), (a & b)[~y].sum())
