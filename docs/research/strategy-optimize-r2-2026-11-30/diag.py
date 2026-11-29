#!/usr/bin/env python3
"""L-078 SPEC 之前的计数（不读任何收益、不算任何组合业绩）。

只数：回补窗口有几段、几个月、每段窗口前 v2.2 的股票比例（即回补要补多少）、「续持」条件（月末站在十个月均线上）
砍掉了哪些月；以及各探索信号的月数。输出 diag.json。
用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-r2-2026-11-30/diag.py
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import r2common as C  # noqa: E402

M = C.M
D, X = C.load()
MAIN = M.months("1987-01", M.MF_END)
LONG = M.months("1973-02", M.END)


def refill_months(sig, lo, hi, cont, ms, lag_t=1):
    win = C.window_set(sig, lo, hi)
    keep = [t for t in ms if t in win and (not cont or X["T"][M.add_month(t, -lag_t)])]
    cut = [t for t in ms if t in win and cont and not X["T"][M.add_month(t, -lag_t)]]
    return keep, cut


def describe(keep, cut, ms):
    rr = C.runs(set(keep), ms)
    return {
        "months": len(keep), "windows": len(rr),
        "list": [{"from": r[0], "to": r[-1], "n": len(r), "w_before": D.w(r[0]),
                  "avg_add": sum(1 - D.w(t) for t in r) / len(r)} for r in rr],
        "cutByTrend": cut,
        "avgAddAll": sum(1 - D.w(t) for t in keep) / max(1, len(keep)),
    }


out = {"note": "SPEC 之前的计数；不含任何收益。w_before = 窗口第一个月 v2.2 股票比例；avg_add = 回补平均补上的股票比例（1 − w）。"}
for name, ms in (("main", MAIN), ("long", LONG)):
    k, c = refill_months(X["S"], 1, 6, True, ms)
    out[f"R1_{name}"] = describe(k, c, ms)
    k, c = refill_months(X["S"], 1, 6, False, ms)
    out[f"R1_noCont_{name}"] = describe(k, c, ms)
out["signals"] = {"S": X["S"], "PDF_count": len(X["PDF"]), "X5": X["X5"]}
out["tierCounts_main"] = {t: sum(1 for m in MAIN if D.tier(m) == t) for t in C.TIERS}
# 宏观偏进攻时被趋势降档的月份数（X6 会改动的月份）
out["X6_changed_main"] = sum(1 for t in MAIN if C.TIERS.index(X["regime"][M.add_month(t, -1)]) <= 1 and X["regime"][M.add_month(t, -1)] != D.tier(t))
out["X7_quiet_main"] = sum(1 for t in MAIN if (not X["trendUp"][M.add_month(t, -1)]) and X["cracks"][M.add_month(t, -1)] <= 2)
(HERE / "diag.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps({k: (v if not isinstance(v, dict) or "list" not in v else {kk: v[kk] for kk in ("months", "windows", "cutByTrend", "avgAddAll")}) for k, v in out.items() if k != "signals"}, ensure_ascii=False, indent=1))
for r in out["R1_long"]["list"]:
    print(r)
