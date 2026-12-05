"""L-137 预注册前可行性统计：只计每月资格品种数与转债 C1 资格券数，不计算任何收益。"""
import json
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import fut_data  # noqa: E402

by_date, pairs = fut_data.load()
res = [(m, S, E, fut_data.month_signals(by_date, S, E)) for m, S, E in pairs]  # 只有资格与 carry，不碰持有收益
counts = {m: len(sig) for m, S, E, sig in res}
first = next(m for m, n in counts.items() if n >= fut_data.MIN_N)
by_year = {}
for m, n in counts.items():
    by_year.setdefault(m[:4], []).append(n)
varieties = sorted({v for *_, sig in res for v in sig})
out = {
    "futures": {
        "first_month_n_ge_9": first,
        "months": len(counts),
        "months_below_9_after_first": [m for m, n in counts.items() if m >= first and n < fut_data.MIN_N],
        "per_year_min_median_max": {y: [min(v), int(np.median(v)), max(v)] for y, v in sorted(by_year.items())},
        "varieties_ever": varieties,
    }
}
(HERE / "feasibility.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(json.dumps(out["futures"], ensure_ascii=False)[:1500])
