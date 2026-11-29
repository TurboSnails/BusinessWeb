#!/usr/bin/env python3
"""L-081 预注册前诊断：只数覆盖月份与档位分布，不计算任何收益。→ diag.json"""
import json
import sys
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common as C  # noqa: E402

M = C.M
D = C.load_modules()
L = C.load_legs()
main = M.months("1973-02", "2023-10")
tiers = Counter(D.TIER[M.add_month(t, -1)] for t in main)
out = {
    "legs_coverage": {k: [min(v), max(v), len(v)] for k, v in L.items()},
    "tiers_months": min(D.TIER), "tiers_months_end": max(D.TIER),
    "kf_mkt_end": max(D.MKT),
    "main_window": [main[0], main[-1], len(main)],
    "tier_counts_main": dict(tiers),
    "avg_equity_share_main": sum(D.w(t) for t in main) / len(main),
    "etf_first_full_month": {},
}
for s in ["MTUM", "QUAL", "SPY"]:
    r, first = C.etf_monthly(s)
    out["etf_first_full_month"][s] = [min(r), max(r), len(r), "first trade month " + first]
(HERE / "diag.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
print(json.dumps(out, ensure_ascii=False))
