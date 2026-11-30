"""L-109 附录 3（探索，已见）：底仓换红利低波 H20269，影子择时腿仍做沪深 300。
口径（计算前定）：底仓 b 持 H20269，(1 − b) × 影子择时持 H00300，其余现金 1.5%；两腿年费 0.20%（敏感性 H20269 0.60%）；
按仓位变化量单边 0.1%；信号 t 日收盘读、t+1 日收盘调仓。H20269 2013-12-19 发布，之前为回填，主看 2014 起。"""
import contextlib, io, json
import numpy as np
import pandas as pd
with contextlib.redirect_stdout(io.StringIO()):
    import erp_channel as E
from _base import ROOT, metric_values

lv = json.loads((ROOT / "docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json").read_text())["lowvol"]["rows"]
LVs = pd.Series([float(r[1]) for r in lv], index=pd.to_datetime([r[0] for r in lv]))
LVs = LVs[~LVs.index.duplicated(keep="last")]
LVs = LVs[LVs.index.strftime("%m-%d") != "01-01"]
LV = LVs.reindex(E.CAL).ffill().to_numpy(float)
assert not np.isnan(LV[E.FIRST:]).any()
RLV = np.concatenate([[0.0], LV[1:] / LV[:-1] - 1])
RHS = E.RET
T = E.T
zc = E.zc.to_numpy()

def lag(x):
    return np.concatenate([[np.nan], x[:-1]])

def run(w_lv, w_hs, fee_lv=0.002, cost=0.001):
    w_lv, w_hs = np.nan_to_num(w_lv), np.nan_to_num(w_hs)
    w_lv[:E.FIRST] = 0; w_hs[:E.FIRST] = 0
    nav = np.ones(E.N); pos = w_lv + w_hs
    for i in range(E.FIRST, E.N):
        if i > E.FIRST:
            a, h = w_lv[i-1], w_hs[i-1]
            nav[i] = nav[i-1] * (1 + a*(RLV[i]-fee_lv/252) + h*(RHS[i]-E.FEE) + (1-a-h)*E.RF)
        nav[i] *= 1 - (abs(w_lv[i]-w_lv[i-1]) + abs(w_hs[i]-w_hs[i-1])) * cost
    return {"nav": nav, "lv": w_lv, "hs": w_hs, "pos": pos}

ones, zeros = np.ones(E.N), np.zeros(E.N)
b_f2 = lag(np.nan_to_num(np.where(zc >= 1, 0.7, np.where(zc > -1, 0.5, 0.3)), nan=0.5))
b_half = np.full(E.N, 0.5)
RUNS = {
    "一直持有沪深300": run(zeros.copy(), ones.copy()),
    "一直持有红利低波": run(ones.copy(), zeros.copy()),
    "原 MIX50（底仓沪深300）": run(zeros.copy(), b_half + (1-b_half)*T),
    "原 F2（底仓沪深300）": run(zeros.copy(), b_f2 + (1-b_f2)*T),
    "LV-MIX50：50% 红利低波 + 50% 影子做沪深300": run(b_half.copy(), (1-b_half)*T),
    "LV-F2：红利低波 30/50/70% + 其余影子": run(b_f2.copy(), (1-b_f2)*T),
    "对照 50% 红利低波 + 50% 现金": run(b_half.copy(), zeros.copy()),
    "对照 50% 红利低波 + 50% 沪深300": run(b_half.copy(), b_half.copy()),
}
SENS = {
    "LV-MIX50（红利低波年费 0.6%）": run(b_half.copy(), (1-b_half)*T, fee_lv=0.006),
    "LV-F2（红利低波年费 0.6%）": run(b_f2.copy(), (1-b_f2)*T, fee_lv=0.006),
    "LV-MIX50（成本 0.2%）": run(b_half.copy(), (1-b_half)*T, cost=0.002),
}
END = E.END
WIN = {"2008 起（回填段）": ("2008-01-02", END), "2014 起": ("2014-01-02", END), "2015 起": ("2015-01-05", END),
       "2020 起": ("2020-01-02", END), "2023 起": ("2023-01-03", END),
       "前半 2014-01～2020-06": ("2014-01-02", "2020-06-30"), "后半 2020-07 起": ("2020-07-01", END)}
CR = {"2008": ("2008-01-02", "2008-11-04"), "2015–16": ("2015-06-08", "2016-01-28"),
      "2018": ("2018-01-24", "2019-01-03"), "2021–24": ("2021-02-10", "2024-02-02")}
POS_ = E.POS

def ev(r, a, b):
    i0, i1 = POS_[pd.Timestamp(a)], POS_[pd.Timestamp(b)]
    rets = r["nav"][i0:i1+1] / r["nav"][i0-1:i1] - 1
    m = metric_values(rets, r["pos"][i0-1:i1], E.CAL[i0-1:i1+1], 0)
    return {"annual": m["annual"], "mdd": m["mdd"], "vol": m["vol"], "sharpe": m["sharpe"], "total": m["total"],
            "lvW": float(r["lv"][i0-1:i1].mean()), "hsW": float(r["hs"][i0-1:i1].mean())}

res = {k: {w: ev(r, *WIN[w]) for w in WIN} for k, r in {**RUNS, **SENS}.items()}
cr = {k: {c: ev(r, *CR[c])["total"] for c in CR} for k, r in RUNS.items()}
(E.HERE / "lv-fuse-results.json").write_text(json.dumps({"status": "探索（已见）", "windows": res, "crashes": cr}, ensure_ascii=False, indent=2) + "\n")
for w in WIN:
    print("==", w)
    for k in res:
        m = res[k][w]
        print(f"  {k:34} {m['annual']*100:6.2f}% {m['mdd']*100:7.1f}%  夏普 {m['sharpe']:.2f}  红利低波 {m['lvW']*100:3.0f}% 沪深300 {m['hsW']*100:3.0f}%")
print("== 危机段累计")
for k in cr:
    print(f"  {k:34} " + " | ".join(f"{c} {cr[k][c]*100:6.1f}" for c in CR))
