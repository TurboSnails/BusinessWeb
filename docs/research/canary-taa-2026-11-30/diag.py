#!/usr/bin/env python3
"""L-089 冻结前诊断（不算任何候选组合收益）：数据覆盖、拼接来源、DAA 金丝雀「坏」个数的月份分布与切换次数，
以及对照 B（现行 v2.2 不借钱）与持有 H 在主窗口的读数（B / H 是已知对照，不是候选）。输出 diag.json。"""
import json
import sys
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import ctcommon as C  # noqa: E402

M = C.M
D, A = C.load()
WIN = M.months("1995-06", "2026-09")
sig = {M.add_month(t, -1): C.canary_bad(A, M.add_month(t, -1)) for t in WIN}
cnt = Counter(sig.values())
switch = sum(1 for a, b in zip(list(sig.values()), list(sig.values())[1:]) if a != b)
by_period = {}
for name, a, b in [("1995-06~2018-07", "1995-06", "2018-07"), ("2018-08~2026-09", "2018-08", "2026-09"),
                   ("2015-01~2026-09", "2015-01", "2026-09")]:
    ms = M.months(a, b)
    c = Counter(sig[M.add_month(t, -1)] for t in ms)
    by_period[name] = {str(k): c.get(k, 0) for k in (0, 1, 2)}
B = M.build_v22(D, WIN)
B_net = M.run_portfolio(WIN, lambda t: {"MKT": D.w(t), "CASH": 1 - D.w(t)}, D.sleeves)
out = {
    "window": [WIN[0], WIN[-1], len(WIN)],
    "yahoo": A.yf_meta,
    "firstMonth": {a: min(A.RET[a]) for a in C.CHAIN},
    "etfFrom": {a: min(m for m, c in A.SOURCE[a].items() if c == a) if any(c == a for c in A.SOURCE[a].values()) else None
                for a in C.CHAIN},
    "canaryBadCount": {str(k): cnt.get(k, 0) for k in (0, 1, 2)},
    "canaryBadByPeriod": by_period,
    "canarySwitches": switch,
    "B": M.stats(B_net, WIN, D.RF),
    "H": M.stats(D.MKT, WIN, D.RF),
    "B_gross_vs_net_cagr": [M.cagr([B[t] for t in WIN]), M.cagr([B_net[t] for t in WIN])],
}
(HERE / "diag.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(out, ensure_ascii=False, indent=1))
