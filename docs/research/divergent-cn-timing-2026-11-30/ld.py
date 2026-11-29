"""L-075 第 1 步：导出 A 股全市场跌停占比 LD（2005-01 至 2023-10-31），口径与 L-047 run.py 的 market_series 逐字相同。

    research-py/.venv/bin/python docs/research/divergent-cn-timing-2026-11-30/ld.py [prices.parquet 路径]

只读 2023-10-31 及以前（factorlab cn 锁箱 2023-11-01 起，不碰）。输出本目录 ld-series.json：
[日期, LD, 全市场流通市值加权日收益 M]，并记录 parquet 的 SHA-256（与 MANIFEST 对照）。
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CUT = pd.Timestamp("2023-10-31")
AGE_MIN = 60
MANIFEST_SHA = "a14e30c0a1c1b0feccbd114c76f56d415c8a3cd8db34db2b861c571ca75758f6"


def find_parquet() -> Path:
    if len(sys.argv) > 1:
        return Path(sys.argv[1])
    for base in (ROOT, ROOT.parents[2] if ".claude" in ROOT.parts else ROOT):
        p = base / "research-py/factor-data/cn/prices.parquet"
        if p.exists():
            return p
    raise SystemExit("找不到 prices.parquet，请把路径作为参数传入")


def main():
    src = find_parquet()
    h = hashlib.sha256()
    with open(src, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 24), b""):
            h.update(chunk)
    sha = h.hexdigest()
    assert sha == MANIFEST_SHA, f"parquet SHA-256 与 MANIFEST 不符：{sha}"
    cols = ["date", "code", "close_adj", "amount", "mcap_float", "limit_down", "is_st", "is_suspended"]
    d = pd.read_parquet(src, columns=cols, filters=[("date", "<=", CUT)])
    assert d.date.max() <= CUT
    w = {c: d.pivot(index="date", columns="code", values=c) for c in cols[2:]}
    # ---- 以下与 L-047 run.py market_series 相同 ----
    px = w["close_adj"].astype(float)
    amt = w["amount"].astype(float)
    cap = w["mcap_float"].astype(float)
    age = px.notna().cumsum()
    elig = (w["is_st"].fillna(False).astype(bool) == False) & (w["is_suspended"].fillna(False).astype(bool) == False) \
        & (amt > 0) & (age > AGE_MIN)
    r = px / px.shift(1) - 1
    wprev = cap.shift(1).where(elig & r.notna() & (cap.shift(1) > 0))
    M = (r * wprev).sum(1) / wprev.sum(1)
    ld = (w["limit_down"].fillna(False).astype(bool) & elig).sum(1) / elig.sum(1)
    out = [[ix.strftime("%Y-%m-%d"), None if pd.isna(a) else round(float(a), 10), None if pd.isna(b) else round(float(b), 12)]
           for ix, a, b in zip(ld.index, ld.values, M.values)]
    res = {
        "note": "L-075 派生：A 股全市场跌停占比 LD 与流通市值加权日收益 M，口径同 L-047 run.py market_series；只含 2023-10-31 及以前",
        "source": "research-py/factor-data/cn/prices.parquet",
        "sourceSha256": sha,
        "rows": out,
    }
    (HERE / "ld-series.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")) + "\n")
    n5 = sum(1 for x in out if x[1] is not None and x[1] >= 0.05)
    print(len(out), out[0][0], out[-1][0], "LD>=5% 天数", n5)


if __name__ == "__main__":
    main()
