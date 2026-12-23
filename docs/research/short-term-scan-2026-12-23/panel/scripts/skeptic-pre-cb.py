"""run_cb 用合成面板逐笔重算；含摘牌、停牌顺延、涨跌停、数据末。"""
import sys
from pathlib import Path
import numpy as np, pandas as pd
S = Path("../docs/research/short-term-scan-2026-12-23").resolve(); sys.path[:0] = [str(S), str(S.parent / "short-term-theme-2026-12-23"), "."]
import cb_signal as B, run_cb as R, judge as J, common_scan as cs
from test_cb_signal import panel
p = panel(); T, N = p.close.shape; print("合成面板", T, N, p.days[0].date(), p.days[-1].date())
rng = np.random.default_rng(3)
V = p.volume.to_numpy(float).copy(); O = p.open.to_numpy(float).copy(); K = p.close.to_numpy(float).copy()
for j in range(0, N, 6):                                    # 摘牌：之后价格为空
    d = rng.integers(120, T - 10); V[d:, j] = 0; O[d:, j] = np.nan; K[d:, j] = np.nan
for _ in range(N * 3):
    a, j = rng.integers(110, T - 8), rng.integers(0, N); V[a:a + rng.integers(1, 9), j] = 0
p.volume = pd.DataFrame(V, p.days, p.codes); p.open = pd.DataFrame(O, p.days, p.codes); p.close = pd.DataFrame(K, p.days, p.codes)
sig = B.signals(p, str(p.days[65].date()))
print("信号", len(sig), "信号日", sig.t.nunique(), "最后信号行", sig.t.max(), "/", T)
e = R.trades(p, sig); print("状态", e.status.value_counts().to_dict(), "丢掉 past", len(sig) - len(e))
prev = p.close.shift(1).to_numpy()
def one(t, j):
    def ok(i, side):
        if not (V[i, j] > 0 and np.isfinite(O[i, j]) and np.isfinite(K[i, j])): return False
        if p.days[i] >= pd.Timestamp("2022-08-01") and np.isfinite(prev[i, j]):
            if side == 1 and O[i, j] >= prev[i, j] * 1.2 - .005: return False
            if side == -1 and O[i, j] <= prev[i, j] * .8 + .005: return False
        return True
    if t + 6 >= T: return np.nan
    if not ok(t + 1, 1): return 0.0
    for i in range(t + 6, min(t + 27, T)):
        if ok(i, -1): return O[i, j] / O[t + 1, j] - 1
    if t + 26 >= T: return np.nan
    q = [i for i in range(t + 1, t + 27) if V[i, j] > 0][-1]
    return K[q, j] / O[t + 1, j] - 1
bad = 0
for r in e.itertuples():
    bad += not np.isclose(r.gross, one(r.t, r.j), equal_nan=True)
print("毛收益不符", bad, "/", len(e))
bad = 0
for t, g in e.groupby("t"):
    f = B.features(p, t); pool = np.where(f["eligible"])[0]; ch = set(sig[sig.t == t].j); lab = B.groups(p, t).to_numpy(); pr = pd.Series(f["score"][pool]).rank(pct=True).to_numpy()
    for r in g.itertuples():
        a = [one(t, x) for x, l in zip(pool, lab) if x not in ch and l == lab[list(pool).index(r.j)]]
        m = sorted([x for x, q in zip(pool, pr) if x not in ch and .3 <= q <= .7], key=lambda x: abs(f["r5_cb"][x] - f["r5_cb"][r.j]))[:10]
        w1 = np.nanmean(a) if len(a) >= 3 else np.nan; w2 = np.nanmean([one(t, x) for x in m]) if len(m) == 10 else np.nan
        bad += not (np.isclose(r.ctrl_near, w1, equal_nan=True) and np.isclose(r.ctrl_mid, w2, equal_nan=True))
print("对照不符", bad)
cal = p.days[p.days >= sig.date.min()]
rep = R.report(e, cal); print({k: rep["near"][k] for k in ("n", "missing", "n_days", "t_hac", "p_boot")})
# 期末效应：T-26 之后的信号，卖不掉的被删、卖得掉的保留
late = sig[(sig.t + 26 >= T) & (sig.t + 6 < T)]; f = B.fills(p, late); print("期末信号", len(late), f.status.value_counts().to_dict())
# stats 切面与 HAC：独立重算
cal = pd.bdate_range("2015-01-01", periods=400)
d = pd.DataFrame({"day": np.repeat(cal[:200:2], 5), "exp": np.tile([True, True, False, True, False], 100)}); d["v"] = rng.normal(.001, .02, 500); d["v2"] = d.v - .003
s = cs.stats(d, "v", cal, 5, "v2", split=cal[100]); a = d.groupby("day").v.mean()
c2 = cal[(cal >= a.index[0]) & (cal <= a.index[-1])]; u = (a - a.mean()).reindex(c2).fillna(0).to_numpy(); L = 25
var = u @ u + 2 * sum((1 - q / (L + 1)) * (u[q:] @ u[:-q]) for q in range(1, L + 1)); print("t 自算 %.6f 代码 %.6f" % (a.mean() / np.sqrt(var) * len(a), s["t_hac"]))
print("切面", np.isclose(s["before"], a[a.index < cal[100]].mean()), np.isclose(s["after"], a[a.index >= cal[100]].mean()), np.isclose(s["exp"], d[d.exp].groupby("day").v.mean().mean()), np.isclose(s["val"], d[~d.exp].groupby("day").v.mean().mean()), np.isclose(s["slip2"], a.mean() - .003), np.isclose(s["pooled"], d.v.mean()))
# judge：只过第一项的判语；NaN
from test_run import good
st, cb = good(); st["B"]["diff"]["t_hac"] = 1.0; st["B"]["control"] = -.001; _, g = J.gates(st, cb); print("上涨股等开盘反而更贵时的判语：", J.verdict("B", g["B"]))
st, cb = good(); st["B"]["save"]["p_boot"] = .9; st["B"]["diff"]["p_boot"] = .9; _, g = J.gates(st, cb); print("B 的 Holm 不过时：", J.verdict("B", g["B"]), g["B"])
st, cb = good(); st["T1"]["low"]["val"] = float("nan"); _, g = J.gates(st, cb); print("NaN 切面：", J.verdict("T1", g["T1"]))
