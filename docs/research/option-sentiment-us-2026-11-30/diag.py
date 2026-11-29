#!/usr/bin/env python3
"""L-080 预注册前的计数（只数信号月份与档位，不计算任何收益）→ diag.json。"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parents[0] / "strategy-optimize-r2-2026-11-30"))
import signals as S  # noqa: E402

ROOT = HERE.parents[2]
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
TIER = {r["d"]: r["pageFinal"] for r in json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())["realtime"]}

X = S.build()
ms = [m for m in X["months"] if m <= "2026-08"]
ret_ms = [S.add_month(m, 1) for m in ms if S.add_month(m, 1) <= "2026-09"]
hi = {m: X["HI"][m] for m in ms}
neg = {m: X["NEG"][m] for m in ms}
refill = sorted(S.window_months(hi, 1, 3) & set(ret_ms))
w = {t: SHARE[TIER[S.add_month(t, -1)]] for t in ret_ms}
neg_ret = sorted(S.add_month(m, 1) for m in ms if neg[m] and S.add_month(m, 1) in w)


def runs(xs):
    out = []
    for t in sorted(xs):
        if out and out[-1][-1] == S.add_month(t, -1):
            out[-1].append(t)
        else:
            out.append([t])
    return [[r[0], r[-1], len(r)] for r in out]


# L-074 信号与 L-078 回补月（只读信号，不读收益）
import r2common as R2  # noqa: E402
D, XX = R2.load()
l074 = set(XX["S"])
l078_refill = {t for t in ret_ms if any(S.add_month(t, -k) in l074 for k in range(1, 7)) and XX["T"][S.add_month(t, -1)]}

out = {
    "note": "只计数，不含任何收益。",
    "vrpMonths": [ms[0], ms[-1], len(ms)],
    "hiMonths": sum(hi.values()), "hiFirst": min(m for m in ms if hi[m]),
    "negMonths": sum(neg.values()),
    "vrpQuantiles": {q: round(float(S.np.quantile([X["vrp"][m] for m in ms], q)), 1) for q in (0.05, 0.2, 0.5, 0.8, 0.95)},
    "refillMonths": len(refill), "refillMonthsWithW<1": sum(w[t] < 1 for t in refill),
    "avgWAll": round(sum(w.values()) / len(w), 4), "avgWInRefill": round(sum(w[t] for t in refill) / len(refill), 4),
    "refillRuns": runs(refill),
    "negReturnMonths": neg_ret, "negReturnMonthsWithW>0.5": [t for t in neg_ret if w[t] > 0.5],
    "overlap": {
        "hiSignalMonthsAlsoL074S": sorted(m for m in ms if hi[m] and m in l074),
        "l074SInVrpWindow": len([m for m in l074 if ms[0] <= m <= ms[-1]]),
        "refillAlsoL078Refill": len(set(refill) & l078_refill), "l078RefillInWindow": len(l078_refill),
    },
    "termStructure": {"months": [min(X["ts"]), max(X["ts"]), len(X["ts"])], "inverted(VIX/VIX3M>=1)": sum(v >= 1 for v in X["ts"].values())},
    "skew": {"months": [min(X["skew"]), max(X["skew"]), len(X["skew"])]},
    "vxo": {"months": [min(X["vrp_vxo"]), max(X["vrp_vxo"]), len(X["vrp_vxo"])]},
}
(HERE / "diag.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(out, ensure_ascii=False)[:3000])
