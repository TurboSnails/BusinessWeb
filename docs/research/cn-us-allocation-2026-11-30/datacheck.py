"""L-102 冻结前单序列数据质量核对（不算任何候选、对照、单持的收益 / 回撤 / 夏普，也不算任何信号）。
用法：<venv python> -I datacheck.py  → 打印并写 DATA-CHECK.json"""
import gzip, json, sys
from pathlib import Path
import numpy as np, pandas as pd
D = Path(__file__).resolve().parent
raw = json.loads(gzip.open(D / "inputs.json.gz").read())
def daily(k, col=1):
    s = pd.Series({pd.Timestamp(r[0]): r[col] for r in raw[k] if r[col] is not None}).sort_index().astype(float)
    return s
def me(s):
    return s.groupby(s.index.to_period("M")).last()
out = {}
# 1 乐咕滚动 PE vs 中证官网 peg（2011-06 起）
lg = pd.Series({pd.Period(r[0][:7], "M"): r[1] for r in raw["lg_pe_csi300"]})
cs = me(pd.Series({pd.Timestamp(r[0]): float(r[2]) for r in raw["csi_000300"] if r[2] not in (None, "", "-")}))
j = pd.concat([lg, cs], axis=1, keys=["lg", "cs"]).dropna()
out["pe_lg_vs_csindex"] = {"months": len(j), "first": str(j.index[0]), "corr": round(j.corr().iloc[0, 1], 4),
                          "mean_ratio_lg_over_cs": round((j.lg / j.cs).mean(), 4), "max_abs_rel_diff": round((j.lg / j.cs - 1).abs().max(), 4)}
out["lg_pe_range"] = {"min": min(lg), "max": max(lg), "n": len(lg), "first": str(lg.index[0]), "last": str(lg.index[-1]),
                      "missing_months": int(len(pd.period_range(lg.index[0], lg.index[-1], freq="M")) - len(lg))}
# 2 股息部分水平（年均，单序列）
tr, px = me(daily("csi_h00300")), me(daily("csi_000300"))
dy = ((tr / tr.shift(1)) / (px / px.shift(1)) - 1).dropna()
out["csi300_implied_div_yield_pct_per_yr_mean"] = round(dy.mean() * 1200, 3)
str_, spx = me(daily("yh_sp500tr")), me(daily("yh_gspc"))
dy2 = ((str_ / str_.shift(1)) / (spx / spx.shift(1)) - 1).dropna()
out["spx_implied_div_yield_pct_per_yr_mean"] = round(dy2.mean() * 1200, 3)
# 3 席勒 P（月均）与 ^GSPC 月均对齐
sh = pd.DataFrame(raw["shiller"], columns=["m", "P", "D", "E", "CPI"]); sh.index = pd.PeriodIndex(sh.m, freq="M")
g = daily("yh_gspc"); gm = g.groupby(g.index.to_period("M")).mean()
jj = pd.concat([sh.P, gm], axis=1, keys=["sh", "yh"]).dropna()
out["shiller_P_vs_gspc_monthly_mean"] = {"months": len(jj), "max_abs_rel_diff": round((jj.sh / jj.yh - 1).abs().max(), 5)}
out["shiller_E_last"] = str(sh.E.dropna().index[-1])
# 4 汇率覆盖
fx = daily("fred_dexchus"); fxm = me(fx)
out["dexchus"] = {"first_month": str(fxm.index[0]), "last_month": str(fxm.index[-1]), "missing_months": int(len(pd.period_range(fxm.index[0], fxm.index[-1], freq="M")) - len(fxm))}
ir = pd.Series({pd.Period(r[0][:7], "M"): r[1] for r in raw["fred_ir3tib01cnm156n"]})
out["cn_3m_rate_last"] = str(ir.index[-1])
# 5 513500 场内溢价（成本假设用）
p5, n5 = daily("em_513500_px"), daily("em_513500_nav")
pr = (pd.concat([p5, n5], axis=1, keys=["px", "nav"]).dropna().eval("px/nav-1"))
out["etf513500_premium_pct_by_year"] = {str(y): {"mean": round(v.mean() * 100, 2), "p90": round(v.quantile(.9) * 100, 2), "max": round(v.max() * 100, 2)}
                                        for y, v in pr.groupby(pr.index.year)}
print(json.dumps(out, ensure_ascii=False, indent=1))
json.dump(out, open(D / "DATA-CHECK.json", "w"), ensure_ascii=False, indent=1)
