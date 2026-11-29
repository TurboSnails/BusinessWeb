"""L-054 检验力粗估（不读任何价格或收益）。

读 events-e1.csv / events-e2.csv 与交易日历（prices.parquet 的 date 列，≤ 2023-10-31），按 PREREG 的持有期与样本窗口
得到每月平均在持事件数 N_m，然后：
  TE_m² = σ²_特质 / N_m + s²（σ_特质 = 每月 10%，s = 1%：事先假定的量级，与 SCOPE 第五节相同，没有用价格估计）
  TE = sqrt(mean_m TE_m²)，T = 有持仓的月数
  MDE = (z_α + z_0.8) × TE / √T；单边 α = 0.05（乘数 2.487），Holm 两个候选最严一档 α = 0.025（乘数 2.802）
  检验力(δ) = Φ(δ·√T / TE − z_α)
另给「验证均值 ≥ ½ 探索均值」一条在真实效应 δ 下的近似通过率（两组独立正态近似）。
输出同目录 power.json。
"""
import json
import math
import os

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
CN = os.path.join(ROOT, "research-py", "factor-data", "cn")
cal = pq.read_table(os.path.join(CN, "prices.parquet"), columns=["date"],
                    filters=[("date", "<=", pd.Timestamp("2023-10-31"))]).column("date").to_pandas()
TD = np.array(sorted(set(cal.dt.strftime("%Y-%m-%d"))))
idx = {d: i for i, d in enumerate(TD)}
SIG, S = 0.10, 0.01
Z05, Z025, Z80 = 1.6449, 1.9600, 0.8416


def phi(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def monthly_n(ev, hold, start, end, last_exit):
    cnt = np.zeros(len(TD))
    for d in ev.entry_day.dropna():
        i = idx[d]
        if i + hold < len(TD) and TD[i + hold] <= last_exit:
            cnt[i:i + hold] += 1
    sel = (TD >= start) & (TD <= end)
    s = pd.Series(cnt[sel], index=pd.to_datetime(TD[sel]))
    m = s.groupby(s.index.to_period("M")).mean()
    return m[m > 0]


def stats(nm):
    T = len(nm)
    te = math.sqrt(float(np.mean(SIG ** 2 / nm.values + S ** 2)))
    out = {"months_with_positions": T, "mean_N": round(float(nm.mean()), 2), "TE_monthly": round(te, 4),
           "MDE_single": round((Z05 + Z80) * te / math.sqrt(T), 4), "MDE_holm": round((Z025 + Z80) * te / math.sqrt(T), 4)}
    out["power_holm_at"] = {f"{d:.4f}": round(phi(d * math.sqrt(T) / te - Z025), 3) for d in (0.0025, 0.004, 0.005, 0.0075, 0.01)}
    return out, te, T


res = {"assumptions": {"sigma_idio_monthly": SIG, "style_residual_s": S, "note": "事先假定，没有用价格估计"}}
for name, f, hold, start, end in (("E1", "events-e1.csv", 121, "2010-01-01", "2023-09-30"),
                                   ("E2", "events-e2.csv", 242, "2019-01-01", "2023-09-30")):
    ev = pd.read_csv(os.path.join(HERE, f), dtype={"code": str})
    r = {}
    tes = {}
    for sp in ("all", "explore", "validate"):
        sub = ev if sp == "all" else ev[ev.split == sp]
        nm = monthly_n(sub, hold, start, end, "2023-09-28")
        r[sp], te, T = stats(nm)
        tes[sp] = (te, T)
    # 「验证均值 > 0 且 Holm 显著 且 ≥ ½ 探索均值 且 探索均值 > 0」在效应 δ 下的近似联合通过率（蒙特卡罗，两组独立）
    rng = np.random.default_rng(20261129)
    (te_e, T_e), (te_v, T_v) = tes["explore"], tes["validate"]
    joint = {}
    for d in (0.0, 0.0025, 0.004, 0.005, 0.0075, 0.01):
        me = rng.normal(d, te_e / math.sqrt(T_e), 200000)
        mv = rng.normal(d, te_v / math.sqrt(T_v), 200000)
        ok = (me > 0) & (mv >= 0.5 * me) & (mv / (te_v / math.sqrt(T_v)) > Z025)
        joint[f"{d:.4f}"] = round(float(ok.mean()), 3)
    r["P_R1_and_R2_holm_worst_case"] = joint
    r["window"] = [start, end]
    res[name] = r
json.dump(res, open(os.path.join(HERE, "power.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps(res, ensure_ascii=False, indent=1))
