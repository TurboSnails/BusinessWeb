#!/usr/bin/env python3
"""L-085 计算前诊断（SPEC 之前跑，不算任何候选组合收益）：

1. 两个状态变量在主窗口信号月（1986-12 至 2026-04）的分布、分段、两者重叠；
2. 现行 B 的回撤段与段内股票比例（B 已在 L-077 公布），用来判断「防守型」D1 是否在结构上可达。

用法：research-py/.venv/bin/python -I docs/research/defensive-sleeve-us-2026-11-30/diag.py → diag.json
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import dscommon as C  # noqa: E402

M = C.M
D, X = C.load()
SIG = M.months("1986-12", "2026-04")
MAIN = M.months("1987-01", M.MF_END)

neg = {m: X["RHO"][m] < 0 for m in SIG}
hot = {m: X["PI"][m] > C.PI_TH for m in SIG}
out = {"signalMonths": [SIG[0], SIG[-1], len(SIG)],
       "rho36": {"negShare": sum(neg.values()) / len(SIG), "runs": C.runs_of(neg, SIG),
                 "min": min(X["RHO"][m] for m in SIG), "max": max(X["RHO"][m] for m in SIG)},
       "pi": {"hotShare": sum(hot.values()) / len(SIG), "runs": C.runs_of(hot, SIG),
              "min": min(X["PI"][m] for m in SIG), "max": max(X["PI"][m] for m in SIG)},
       "overlap": {"neg_and_cool": sum(neg[m] and not hot[m] for m in SIG), "neg_and_hot": sum(neg[m] and hot[m] for m in SIG),
                   "pos_and_cool": sum((not neg[m]) and not hot[m] for m in SIG), "pos_and_hot": sum((not neg[m]) and hot[m] for m in SIG)}}
for n in (24, 60):
    nn = {m: X[f"RHO{n}"][m] < 0 for m in SIG}
    out[f"rho{n}"] = {"negShare": sum(nn.values()) / len(SIG), "switches": len(C.runs_of(nn, SIG)) - 1}

# 现行 B 的回撤段（B 本身已在 L-077 公布）
B = M.run_portfolio(MAIN, lambda t: {"MKT": D.w(t), "CASH": 1 - D.w(t)}, D.sleeves)
w = pk = 1.0
pkm, cur, eps = None, None, []
for t in MAIN:
    w *= 1 + B[t]
    if w >= pk:
        if cur and cur[2] < -0.10:
            eps.append(cur)
        pk, pkm, cur = w, t, None
    else:
        d = w / pk - 1
        if cur is None or d < cur[2]:
            cur = [pkm, t, d]
if cur and cur[2] < -0.10:
    eps.append(cur)
out["B_drawdowns"] = [{"peak": a, "trough": b, "dd": d,
                       "stockShares": [D.w(t) for t in M.months(M.add_month(a, 1), b)]} for a, b, d in sorted(eps, key=lambda e: e[2])]
out["B_avgNonStock"] = sum(1 - D.w(t) for t in MAIN) / len(MAIN)
(HERE / "diag.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({k: v for k, v in out.items() if k not in ("B_drawdowns",)}, ensure_ascii=False)[:3000])
for e in out["B_drawdowns"]:
    print(e)
