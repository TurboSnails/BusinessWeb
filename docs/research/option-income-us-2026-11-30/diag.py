#!/usr/bin/env python3
"""L-091 预注册前诊断：只数覆盖月份、拼接来源与档位分布，不计算任何收益统计。→ diag.json"""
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
R, S = C.cboe_returns()
main = M.months("1986-07", "2026-09")
out = {
    "kf_mkt_end": max(D.MKT), "tiers_end": max(D.TIER),
    "main_window": [main[0], main[-1], len(main)],
    "cboe_coverage": {k: [min(v), max(v), len(v)] for k, v in R.items()},
    "cboe_source_counts_main": {k: dict(Counter(S[k][t] for t in main if t in S[k])) for k in S},
    "cboe_missing_in_main": {k: [t for t in main if t not in R[k]][:12] for k in R},
    "tier_counts_main": dict(Counter(D.TIER[M.add_month(t, -1)] for t in main)),
    "avg_equity_share_main": sum(D.w(t) for t in main) / len(main),
    "rf_zero_months_main": sum(1 for t in main if D.RF[t] * 12 < 0.0025),
    "etf_first_trade_month": {},
}
for s in ["JEPI", "QYLD", "XYLD", "SPY"]:
    r, first = C.etf_monthly(s)
    out["etf_first_trade_month"][s] = [first, min(r), max(r), len(r)]
(HERE / "diag.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
print(json.dumps(out, ensure_ascii=False, indent=1))
