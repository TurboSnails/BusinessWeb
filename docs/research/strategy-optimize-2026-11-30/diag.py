#!/usr/bin/env python3
"""L-077 第 1 步诊断（SPEC 之前运行）：现行 v2.2（不借钱）对持有大盘逐段比较，以及各模块**单独**在每段的表现。

不计算任何新组合。输出 diag.json（只含汇总统计）。
用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-2026-11-30/diag.py
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import modules as M  # noqa: E402

sys.path.insert(0, str(M.R / "portfolio-modules-2026-11-29"))
from crisis_list import crisis_windows  # noqa: E402

D = M.load()
MKT, RF = D.MKT, D.RF
ALL = M.months("1973-02", M.END)
V22 = M.build_v22(D, ALL)
S = D.sleeves

rows = [(m, MKT[m]) for m in M.months("1926-07", M.END)]
cw = crisis_windows(rows)

# 段：熊段（峰→谷，≥15%）与其间的牛段（谷后 → 下一个峰）
segs = []
prev_trough = None
for c in cw:
    if prev_trough is not None:
        segs.append(("bull", M.add_month(prev_trough, 1), c["peak"]))
    segs.append(("bear", c["first"], c["trough"]))
    prev_trough = c["trough"]
segs.append(("bull", M.add_month(prev_trough, 1), M.END))


def seg_stats(kind, a, b):
    a2 = max(a, "1973-02")
    if b < a2:
        return None
    ms = M.months(a2, b)
    out = {"kind": kind, "first": a2, "last": b, "months": len(ms), "partial": a2 != a}
    out["MKT"] = M.cum([MKT[t] for t in ms])
    out["V22"] = M.cum([V22[t] for t in ms])
    out["V22_minus_MKT"] = out["V22"] - out["MKT"]
    out["V22_ann_gap"] = (1 + out["V22"]) ** (12 / len(ms)) - (1 + out["MKT"]) ** (12 / len(ms))
    out["avg_w"] = sum(D.w(t) for t in ms) / len(ms)
    out["CASH"] = M.cum([RF[t] for t in ms])

    def rel(code, base):
        if not all(t in S[code] for t in ms) or not all(t in base for t in ms):
            return None
        return (1 + M.cum([S[code][t] for t in ms])) / (1 + M.cum([base[t] for t in ms])) - 1

    out["SEC_rel"] = rel("SEC", MKT)
    out["TILT_rel"] = rel("TILT", S["TILT_M"])
    out["STY_rel"] = rel("STY", S["STY_M"])
    for k in ["MF", "BOND", "GOLD", "SILVER"]:
        out[k] = M.cum([S[k][t] for t in ms]) if all(t in S[k] for t in ms) else None
    return out


table = [x for x in (seg_stats(*s) for s in segs) if x]

# 日历年：v2.2 落后大盘的年份
years = {}
for t in ALL:
    years.setdefault(t[:4], []).append(t)
yr = []
for y, ms in years.items():
    if len(ms) < 12:
        continue
    yr.append({"year": y, "MKT": M.cum([MKT[t] for t in ms]), "V22": M.cum([V22[t] for t in ms]),
               "avg_w": sum(D.w(t) for t in ms) / 12})
lag_years = [r for r in yr if r["V22"] - r["MKT"] <= -0.05]

# 滚动 36 个月：v2.2 年化低于大盘的比例
roll = []
for i in range(36, len(ALL) + 1):
    ms = ALL[i - 36:i]
    roll.append(M.cagr([V22[t] for t in ms]) - M.cagr([MKT[t] for t in ms]))
win36 = sum(1 for x in roll if x < 0) / len(roll)

# 全期与共同窗口
def summ(ms):
    return {"V22": M.stats(V22, ms, RF), "MKT": M.stats(MKT, ms, RF)}


res = {
    "study": "L-077 诊断（SPEC 前）", "note": "只比较现行 v2.2 与大盘，并列出各模块单独表现；不含任何新组合",
    "reconcile": {"s1_rebuild_maxdiff": D.extra["s1_rebuild_maxdiff"], "l061_maxdiff": D.extra["reconcile"]["maxDiff"]},
    "full_1973": summ(ALL), "common_1987": summ(M.months("1987-01", M.MF_END)),
    "segments": table, "lag_years": lag_years, "rolling36_share_v22_below_mkt": win36,
    "bull_total": {
        "months": sum(s["months"] for s in table if s["kind"] == "bull"),
        "ann_gap_weighted": sum(s["V22_ann_gap"] * s["months"] for s in table if s["kind"] == "bull") / sum(s["months"] for s in table if s["kind"] == "bull"),
    },
}
(HERE / "diag.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")

pc = lambda x: "—" if x is None else f"{x * 100:+.1f}%"
print("段 | 起 | 止 | 月 | 大盘 | v2.2 | 差 | 平均仓位 | 板块超额 | 防守超额 | 管理期货 | 国债 | 黄金 | 白银 | 现金")
for s in table:
    print(f"{s['kind']} | {s['first']} | {s['last']} | {s['months']} | {pc(s['MKT'])} | {pc(s['V22'])} | {pc(s['V22_minus_MKT'])} | {s['avg_w']:.2f} | {pc(s['SEC_rel'])} | {pc(s['TILT_rel'])} | {pc(s['MF'])} | {pc(s['BOND'])} | {pc(s['GOLD'])} | {pc(s['SILVER'])} | {pc(s['CASH'])}")
print("落后 ≥5pp 的年份:", [(r["year"], round((r["V22"] - r["MKT"]) * 100, 1), round(r["avg_w"], 2)) for r in lag_years])
print("滚动36月 v2.2 落后比例", round(win36, 3))
print(json.dumps({k: res[k] for k in ["full_1973", "common_1987", "bull_total"]}, ensure_ascii=False)[:1200])
