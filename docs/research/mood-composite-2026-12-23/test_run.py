"""合成数据自检（不读真实行情）：python test_run.py。"""
import numpy as np
import pandas as pd
import run as R

rng = np.random.default_rng(7)
cal = pd.bdate_range("2010-01-04", periods=1500)
R.HI = cal[-3]
w0 = lambda: pd.Series(np.repeat(rng.choice([0, .5, 1.0], 300), 5), cal)
R.L.DRAWS = 499
# H1：无效时假阳性率接近 5%；缺一成篮子的日子也不变；真有效时检出
bad = []
for _ in range(150):
    b = pd.Series(rng.normal(0, .02, 1500), cal)
    b = (b + b.shift(1).fillna(0) + b.shift(2).fillna(0)).where(rng.random(1500) > .1)      # 三日重叠
    o = R.h1(w0(), b, cal, shift=len(bad) < 40)
    bad.append((o["p_boot"], o.get("p_shift", np.nan)))
bad = np.array(bad)
print("H1 无效时 p<0.05：重抽样", (bad[:, 0] < .05).mean(), "平移", (bad[:40, 1] < .05).mean())
assert (bad[:, 0] < .05).mean() < .13
w = w0(); o = R.h1(w, pd.Series(rng.normal(0, .02, 1500), cal) + (w - w.mean()) * .01, cal)
print("H1 有效时", o["gain"], o["t"], o["p_boot"], o["p_shift"]); assert o["p_boot"] < .01 and o["p_shift"] < .01
x, y = w.to_numpy(), pd.Series(rng.normal(0, .02, 1500), cal)
assert abs(R.h1(w, y, cal, False)["gain"] - np.cov(x, y, bias=True)[0, 1] / x.mean()) < 1e-12
# H2：手算一段账；换仓费按当天费率收；满仓不动时两臂相同
M = pd.DataFrame({"r": rng.normal(0, .015, 1500), "cb": .001, "cs": .002, "slip": .0005}, index=cal)
one = R.h2(pd.Series(1.0, cal), M, shift=False)
assert abs(one["gain_ann"]) < 1e-9, one["gain_ann"]
w = w0(); o = R.h2(w, M)
v = w.shift(1); vb = v.shift(1).rolling(250).mean(); f = lambda z: z.diff().clip(lower=0) * .001 + (-z.diff()).clip(lower=0) * .002
d = (v * M.r - f(v) - vb * M.r + f(vb)).dropna(); d = d[d.index <= cal[-2]]
assert abs(o["gain_ann"] - d.mean() * 242) < 1e-9 and o["n_days"] == len(d), (o["n_days"], len(d))
# 真有效时检出
w = w0(); M2 = M.assign(r=M.r + (w.shift(1).fillna(.5) - .5) * .01); o = R.h2(w, M2)
print("H2 有效时", o["t"], o["p_boot"], o["p_shift"]); assert o["p_boot"] < .01 and o["p_shift"] < .01


# 市场腿：停牌前最后一天的涨跌与复牌跳变都要计入
class P: pass
T, N = 6, 150
E = P(); E.P = P(); E.days = pd.bdate_range("2020-01-01", periods=T); E.last = T - 1
E.o = np.full((T, N), 10.0); E.close_ff = np.full((T, N), 10.0); E.P.elig = np.ones((T, N), bool)
E.close_ff[1, 0] = 11; E.o[2:4, 0] = np.nan; E.close_ff[2:4, 0] = 11; E.P.elig[2:4, 0] = False; E.o[4:, 0] = 13; E.close_ff[4:, 0] = 13
E.slip = np.full((T, N), .001); E.rb = E.rs = np.zeros(T)
r = R.market(E)["r"].to_numpy() * N
assert np.allclose(r[1:5], [.1, 0, 13 / 11 - 1, 0]), r
print("ok")
