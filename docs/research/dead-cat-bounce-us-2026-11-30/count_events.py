#!/usr/bin/env python3
"""L-070 预注册前计数：只数事件个数与信号月数，不计算任何收益。

用法：cd research-py && .venv/bin/python ../docs/research/dead-cat-bounce-us-2026-11-30/count_events.py
输出：counts.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import usdata  # noqa: E402
from l051 import L, patch_layers, relayer  # noqa: E402


def main():
    patch_layers()
    D = usdata.build(with_mcap=False)
    out = {"snapshot": D.snapshot, "n_codes": int(len(D.codes)),
           "pool_size_by_year": {}, "pools": {}}
    for name in ("broad", "large"):
        U = D.pools[name][2]
        me = D.dates[D.me_pos]
        out["pool_size_by_year"][name] = {int(y): int(U[(me.year == y)].sum(1).mean()) for y in sorted(set(me.year))}
        E = usdata.use_pool(D, name)
        evs, sigs, skips = L.detect_events(E)
        evs = relayer(evs, D.dates)
        lay = pd.Series([e["layer"] for e in evs]).value_counts().to_dict()
        yrs = pd.Series([D.dates[e["s"]].year for e in evs]).value_counts().sort_index().to_dict()
        months = {}
        for layer in ("explore", "validate"):
            months[layer] = len({D.dates[e["s"]].strftime("%Y-%m") for e in evs if e["layer"] == layer})
        out["pools"][name] = {"layers": {k: int(v) for k, v in lay.items()}, "signal_months": months,
                              "by_year": {int(k): int(v) for k, v in yrs.items()},
                              "skips": {("low_price_lt1" if k == "no_limit_inferred" else k): int(v) for k, v in skips.items()}}
        print(name, out["pools"][name], flush=True)
    (HERE / "counts.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
