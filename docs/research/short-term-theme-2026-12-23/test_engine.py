"""引擎自检：手工边界用例 + 随机事件无超额 + 重抽样 p 在零假设下大致均匀。不碰任何信号。"""
import numpy as np
import pandas as pd
import engine

E = engine.Engine("explore")
P = E.P
rng = np.random.default_rng(3)
i, j = np.where(P.elig[1300:4400])
k = rng.choice(len(i), 20000, replace=False)
ev = pd.DataFrame({"code": E.codes[j[k]], "known_date": E.days[i[k] + 1300]})
for H in (1, 3, 60):
    s = engine.summary(E.run(ev, H), E.days, H)
    print(H, {q: round(s[q], 5) for q in ("ex_gross", "mean", "ex2", "t_hac", "p_boot", "fill_rate")})
    assert abs(s["ex_gross"]) < 0.0015 * max(H, 3) ** 0.5 and -0.012 < s["mean"] - s["ex_gross"] < -0.003
# 边界：最后一个合法信号日 t+1+H+20 = last 可用，再晚一天 past
t = E.last - 24
jj = int(np.where(P.elig[t] & E.buy[t + 1])[0][0])
assert E.legs(np.array([t]), np.array([jj]), np.array([t + 4]))[3][0] != 3 and E.legs(np.array([t + 1]), np.array([jj]), np.array([t + 5]))[3][0] == 3
# 开盘准入不受当日收盘影响：掩码只由 open / ref / 制度构成（改收盘重算 up / dn 不变，由构造保证）；涨停开盘必不可买
hit = np.isfinite(E.up) & (P.open >= E.up - 0.0049)
assert not (E.buy & hit).any()
cal = E.days[1300:4400]
ps = []
for r in range(60):
    d = cal[np.sort(rng.choice(len(cal), 100, replace=False))]
    ps.append(engine.boot(pd.Series(rng.normal(0, 0.05, 100), d), pd.Series(1.0, d), E.days, 3)["p_boot"])
print("零假设 p 分位", np.quantile(ps, [0.1, 0.5, 0.9]).round(2))
